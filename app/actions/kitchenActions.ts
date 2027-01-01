"use server";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { revalidateLocalized } from "@/lib/revalidate";
import { syncKitchenAfterSave } from "@/lib/rag/syncAfterSave";
import { getSessionUser, isOrgRole } from "@/lib/auth";
import { getServerMessages } from "@/lib/i18n";
import { getCapacityLimit, parseCapacity, validateCapacityInput } from "@/lib/capacity";
import { getReservationTargetDate } from "@/lib/dates";
import { parseImageUrl } from "@/lib/imageUrl";
import { asLocalized, asLocalizedField, type KitchenView, type Lang } from "@/lib/types";
import { KITCHEN_FIELD_LIMITS, NO_CONTACT, type KitchenFieldName } from "@/lib/validations/kitchen";

const REGION_MAP: Record<string, { ar: string; en: string }> = {
  "North": { ar: "الشمال", en: "North" },
  "Gaza": { ar: "غزة", en: "Gaza" },
  "Middle": { ar: "الوسطى", en: "Middle" },
  "Khan Younis": { ar: "خانيونس", en: "Khan Younis" },
  "Rafah": { ar: "رفح", en: "Rafah" },
};

// Kitchen pages that must be refreshed after a change.
const KITCHEN_PATHS = ["/dashboard/organization", "/gaza-kitchen"];

async function getIsAuthorized(): Promise<boolean> {
  const user = await getSessionUser();
  return isOrgRole(user?.role);
}

// Text field from a form (empty string when missing or not text). Runs of spaces and newlines collapse to one.
function field(formData: FormData, key: KitchenFieldName | "regionId"): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

// The message key for text fields that are missing or too long, or null when they are fine.
function textProblem(formData: FormData): "nameRequired" | "kitchenFieldsRequired" | "kitchenFieldTooLong" | null {
  if (!field(formData, "nameAr") || !field(formData, "nameEn")) return "nameRequired";
  const tooLong = (Object.keys(KITCHEN_FIELD_LIMITS) as KitchenFieldName[]).some(
    (key) => field(formData, key).length > KITCHEN_FIELD_LIMITS[key],
  );
  if (tooLong) return "kitchenFieldTooLong";
  const required = ["mealAr", "mealEn", "timeAr", "timeEn"] as const;
  return required.every((key) => field(formData, key)) ? null : "kitchenFieldsRequired";
}

// A number is added only when a kitchen with exactly this Arabic name exists ("مطبخ" does not clash with "مطبخ الأمل").
async function nextFreeNumber(nameAr: string): Promise<number | null> {
  const rows = await prisma.kitchen.findMany({
    where: { name: { path: ["ar"], string_starts_with: nameAr } },
    select: { name: true },
  });
  const taken = new Set(rows.map((row) => asLocalized(row.name).ar));
  if (!taken.has(nameAr)) return null;
  let n = 2;
  while (taken.has(`${nameAr} ${n}`)) n++;
  return n;
}

const MAX_PAGE = 10_000;
const MAX_PAGE_SIZE = 50;

// 3. جلب المطابخ (مع Pagination)
export async function getKitchensAction(page: number = 1, limit: number = 5, lang?: Lang) {
  try {
    // Callable by anyone with any arguments: keep the page positive and the size bounded.
    page = Math.min(Math.max(1, Math.floor(Number(page)) || 1), MAX_PAGE);
    limit = Math.min(Math.max(1, Math.floor(Number(limit)) || 5), MAX_PAGE_SIZE);
    const skip = (page - 1) * limit;

    const [kitchens, totalCount] = await Promise.all([
      prisma.kitchen.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: skip,
        take: limit,
      }),
      prisma.kitchen.count()
    ]);

    // Meals already reserved for tomorrow and the numeric capacity, so the UI matches the server check.
    const reserved = await prisma.mealOrder.groupBy({
      by: ["kitchenId"],
      where: {
        kitchenId: { in: kitchens.map((k) => k.id) },
        targetDate: getReservationTargetDate(),
      },
      _sum: { quantity: true },
    });
    const reservedByKitchen = new Map(reserved.map((r) => [r.kitchenId, r._sum.quantity || 0]));

    return {
      success: true,
      kitchens: kitchens.map((k): KitchenView => ({
        id: k.id,
        name: asLocalizedField(k.name),
        region: asLocalizedField(k.region),
        location: asLocalizedField(k.location),
        accessInfo: asLocalizedField(k.accessInfo),
        distributionTime: asLocalizedField(k.distributionTime),
        todaysMeal: asLocalizedField(k.todaysMeal),
        contact: k.contact,
        image: k.image,
        capacity: k.capacity,
        capacityLimit: getCapacityLimit(k.capacity),
        reservedTomorrow: reservedByKitchen.get(k.id) || 0,
      })),
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
    };
  } catch (error) {
    console.error("Fetch Kitchens Error:", error);
    return { success: false, error: (await getServerMessages(lang)).kitchensLoadFailed };
  }
}

// 4. إضافة مطبخ جديد
export async function addKitchenAction(formData: FormData) {
  try {
    const isAuthorized = await getIsAuthorized();
    if (!isAuthorized) return { success: false, error: (await getServerMessages()).unauthorized };

    const problem = textProblem(formData);
    if (problem) return { success: false, error: (await getServerMessages())[problem] };
    const nameAr = field(formData, "nameAr");
    const nameEn = field(formData, "nameEn");

    const regionData = REGION_MAP[field(formData, "regionId")] || { ar: "غير محدد", en: "Unspecified" };

    const capacity = validateCapacityInput(formData.get("capacity"));
    if (capacity === null) return { success: false, error: (await getServerMessages()).invalidCapacity };

    const image = parseImageUrl(formData.get("image"));
    if (image === undefined) return { success: false, error: (await getServerMessages()).invalidImage };

    // منطق الترقيم التلقائي للأسماء المكررة
    const number = await nextFreeNumber(nameAr);
    const suffix = number === null ? "" : ` ${number}`;

    const newKitchen = await prisma.kitchen.create({
      data: {
        name: { ar: `${nameAr}${suffix}`, en: `${nameEn}${suffix}` },
        region: { ar: regionData.ar, en: regionData.en },
        location: {
          ar: field(formData, "locationAr") || regionData.ar,
          en: field(formData, "locationEn") || regionData.en,
        },
        todaysMeal: { ar: field(formData, "mealAr"), en: field(formData, "mealEn") },
        distributionTime: { ar: field(formData, "timeAr"), en: field(formData, "timeEn") },
        contact: field(formData, "contact") || NO_CONTACT,
        capacity,
        image,
        accessInfo: { ar: field(formData, "accessAr"), en: field(formData, "accessEn") },
      },
    });

    syncKitchenAfterSave(newKitchen.id);
    KITCHEN_PATHS.forEach((path) => revalidateLocalized(path));
    return { success: true, kitchen: newKitchen };
  } catch (error) {
    console.error("Prisma Create Error:", error);
    return { success: false, error: (await getServerMessages()).kitchenSaveFailed };
  }
}

// 5. تحديث مطبخ موجود
export async function updateKitchenAction(kitchenId: number | string, formData: FormData) {
  try {
    const isAuthorized = await getIsAuthorized();
    if (!isAuthorized) return { success: false, error: (await getServerMessages()).unauthorized };

    const regionData = REGION_MAP[field(formData, "regionId")];

    const capacity = validateCapacityInput(formData.get("capacity"));
    if (capacity === null) return { success: false, error: (await getServerMessages()).invalidCapacity };

    const problem = textProblem(formData);
    if (problem) return { success: false, error: (await getServerMessages())[problem] };
    const nameAr = field(formData, "nameAr");
    const nameEn = field(formData, "nameEn");

    const image = parseImageUrl(formData.get("image"));
    if (image === undefined) return { success: false, error: (await getServerMessages()).invalidImage };

    const updatedData: Prisma.KitchenUpdateInput = {
      name: { ar: nameAr, en: nameEn },
      todaysMeal: { ar: field(formData, "mealAr"), en: field(formData, "mealEn") },
      distributionTime: { ar: field(formData, "timeAr"), en: field(formData, "timeEn") },
      contact: field(formData, "contact") || NO_CONTACT,
      image,
    };

    const current = await prisma.kitchen.findUnique({ where: { id: Number(kitchenId) } });
    if (!current) return { success: false, error: (await getServerMessages()).kitchenSaveFailed };

    // Saving without touching the number keeps a stored label such as "350-500 families".
    if (parseCapacity(current.capacity) !== capacity) updatedData.capacity = capacity;

    // An address that was never filled in is just the region's name, so it follows a change of region.
    const oldRegion = asLocalized(current.region);
    const oldLocation = asLocalized(current.location);
    const newRegion = regionData ?? oldRegion;
    if (formData.has("locationAr") || formData.has("locationEn")) {
      updatedData.location = {
        ar: field(formData, "locationAr") || newRegion.ar,
        en: field(formData, "locationEn") || newRegion.en,
      };
    } else if (oldLocation.ar === oldRegion.ar && oldLocation.en === oldRegion.en) {
      updatedData.location = { ar: newRegion.ar, en: newRegion.en };
    }
    if (formData.has("accessAr") || formData.has("accessEn")) {
      updatedData.accessInfo = { ar: field(formData, "accessAr"), en: field(formData, "accessEn") };
    }

    if (regionData) {
      updatedData.region = { ar: regionData.ar, en: regionData.en };
    }

    const updatedKitchen = await prisma.kitchen.update({
      where: { id: Number(kitchenId) },
      data: updatedData
    });

    syncKitchenAfterSave(updatedKitchen.id);
    KITCHEN_PATHS.forEach((path) => revalidateLocalized(path));
    return { success: true, kitchen: updatedKitchen };
  } catch (error) {
    console.error("Update Kitchen Error:", error);
    return { success: false, error: (await getServerMessages()).kitchenSaveFailed };
  }
}

// 6. حذف مطبخ
export async function deleteKitchenAction(kitchenId: number | string) {
  try {
    const isAuthorized = await getIsAuthorized();
    if (!isAuthorized) return { success: false, error: (await getServerMessages()).unauthorized };

    await prisma.kitchen.delete({
      where: { id: Number(kitchenId) }
    });

    syncKitchenAfterSave(Number(kitchenId));
    KITCHEN_PATHS.forEach((path) => revalidateLocalized(path));
    return { success: true };
  } catch (error) {
    console.error("Delete Error:", error);
    return { success: false, error: (await getServerMessages()).kitchenDeleteFailed };
  }
}
