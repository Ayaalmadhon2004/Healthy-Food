"use client";

import { useEffect, useState, useMemo, useSyncExternalStore } from "react";
import { MapPin, Clock, Phone } from "lucide-react";
import MealRegistration from "@/components/kitchen/MealRegistration";
import SafeImage from "@/components/SafeImage";
import { pickText, type KitchenView, type Lang } from "@/lib/types";
import { arabicCount, KITCHEN_NOUN, MEAL_NOUN } from "@/lib/countLabel";
import { cancelMealAction, getMyReservationsAction } from "@/app/actions/mealActions";
import { useUserData } from "@/hooks/useUserData";
import { NO_CONTACT } from "@/lib/validations/kitchen";

const REGIONS = [
  { id: "ALL", en: "All", ar: "الكل" },
  { id: "North", en: "North", ar: "الشمال" },
  { id: "Gaza", en: "Gaza", ar: "غزة" },
  { id: "Middle", en: "Middle", ar: "الوسطى" },
  { id: "Khan Younis", en: "Khan Younis", ar: "خانيونس" },
  { id: "Rafah", en: "Rafah", ar: "رفح" },
];

// The chosen region lives in the URL (?region=Rafah), so it survives Back, reload and sharing the link.
const REGION_EVENT = "nf-region-change";

function subscribeToRegion(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(REGION_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(REGION_EVENT, onChange);
  };
}

const readRegion = (): string => new URLSearchParams(window.location.search).get("region") ?? "ALL";

function selectRegion(id: string): void {
  const url = new URL(window.location.href);
  if (id === "ALL") url.searchParams.delete("region");
  else url.searchParams.set("region", id);
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(REGION_EVENT));
}

type Reservation = Awaited<ReturnType<typeof getMyReservationsAction>>["reservations"][number];

export default function KitchensFilterClient({ kitchens, lang, loadFailed = false }: { kitchens: KitchenView[]; lang: Lang; loadFailed?: boolean }) {
  const regionParam = useSyncExternalStore(subscribeToRegion, readRegion, () => "ALL");
  const isAr = lang === "ar";
  const { user, hint } = useUserData();
  const [reservationList, setReservationList] = useState<Reservation[]>([]);
  const [cancelFailed, setCancelFailed] = useState(false);
  const [cancelling, setCancelling] = useState<number | null>(null);
  // Hidden as soon as the person signs out.
  const reservations = user || hint ? reservationList : [];
  const userId = user?.id;

  // One request for all cards: server actions run one after another, which is slow on a weak network.
  useEffect(() => {
    if (!userId) return;
    let ignore = false;
    getMyReservationsAction()
      .then((result) => {
        if (!ignore && result.success) setReservationList(result.reservations);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [userId]);

  const markReserved = (kitchenId: number, quantity: number): void => {
    setReservationList((list) => [
      ...list.filter((r) => !(r.kitchenId === kitchenId && r.day === "tomorrow")),
      { kitchenId, quantity, day: "tomorrow" },
    ]);
  };

  // Returns how many meals were given back, or null when the cancellation did not happen.
  const cancelReservation = async (kitchenId: number): Promise<number | null> => {
    try {
      const result = await cancelMealAction(null, kitchenId);
      if (!result.success) return null;
      setReservationList((list) => list.filter((r) => !(r.kitchenId === kitchenId && r.day === "tomorrow")));
      return result.quantity ?? 0;
    } catch {
      return null;
    }
  };

  const cancelFromList = async (kitchenId: number): Promise<void> => {
    setCancelFailed(false);
    setCancelling(kitchenId);
    if ((await cancelReservation(kitchenId)) === null) setCancelFailed(true);
    setCancelling(null);
  };

  // Regions that appear in the data but not in the fixed list still get a chip.
  const regions = useMemo(() => {
    const known = new Set(REGIONS.map((r) => r.id.toLowerCase()));
    const extra: typeof REGIONS = [];
    for (const k of kitchens) {
      const en = pickText(k.region, "en");
      if (en && !known.has(en.toLowerCase())) {
        known.add(en.toLowerCase());
        extra.push({ id: en, en, ar: pickText(k.region, "ar") || en });
      }
    }
    return [...REGIONS, ...extra];
  }, [kitchens]);

  // A region in a link that no chip has shows everything.
  const selectedRegion = regions.some((r) => r.id === regionParam) ? regionParam : "ALL";

  const filteredKitchens = useMemo(() => {
    if (selectedRegion === "ALL") return kitchens;

    return kitchens.filter((k) => {
      const kitchenRegion = pickText(k.region, "en").toLowerCase();
      const targetRegion = selectedRegion.toLowerCase();
      return kitchenRegion === targetRegion;
    });
  }, [selectedRegion, kitchens]);

  const countLabel = isAr
    ? arabicCount(filteredKitchens.length, KITCHEN_NOUN)
    : `${filteredKitchens.length} ${filteredKitchens.length === 1 ? "kitchen" : "kitchens"}`;

  if (loadFailed) {
    return (
      <div role="alert" dir={isAr ? "rtl" : "ltr"} className="text-center py-16 px-4 border border-dashed border-line-strong rounded-lg">
        <p className="text-ink text-lg">
          {isAr ? "تعذّر تحميل المطابخ. تحقّق من الاتصال ثم حاول مرة أخرى." : "We could not load the kitchens. Check your connection and try again."}
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn btn-quiet mt-4">
          {isAr ? "حاول مرة أخرى" : "Try again"}
        </button>
      </div>
    );
  }

  return (
    <div className="w-full" dir={isAr ? "rtl" : "ltr"}>

      {reservations.length > 0 && (
        <section aria-labelledby="my-reservations" className="surface p-5 mb-8">
          <h2 id="my-reservations" className="font-semibold text-xl text-ink">
            {isAr ? "حجوزاتك" : "Your reservations"}
          </h2>
          <ul className="mt-2 divide-y divide-line">
            {reservations.map((reservation) => {
              const kitchen = kitchens.find((k) => k.id === reservation.kitchenId);
              if (!kitchen) return null;
              const day = reservation.day === "tomorrow" ? (isAr ? "غداً" : "Tomorrow") : (isAr ? "اليوم" : "Today");
              const meals = isAr
                ? arabicCount(reservation.quantity, MEAL_NOUN)
                : `${reservation.quantity} ${reservation.quantity === 1 ? "meal" : "meals"}`;
              return (
                <li key={`${reservation.day}-${reservation.kitchenId}`} className="py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <p className="text-ink">
                    <span className="font-semibold">{pickText(kitchen.name, lang)}</span>
                    <span className="block text-sm text-ink-soft">
                      {[day, meals, pickText(kitchen.distributionTime, lang), pickText(kitchen.location, lang)].filter(Boolean).join(" · ")}
                    </span>
                  </p>
                  {reservation.day === "tomorrow" && (
                    <button
                      type="button"
                      onClick={() => cancelFromList(reservation.kitchenId)}
                      disabled={cancelling !== null}
                      aria-label={isAr ? `إلغاء الحجز في ${pickText(kitchen.name, lang)}` : `Cancel reservation at ${pickText(kitchen.name, lang)}`}
                      className="btn btn-quiet !text-brick-700 !border-brick-300"
                    >
                      {cancelling === reservation.kitchenId ? "..." : (isAr ? "إلغاء الحجز" : "Cancel reservation")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {cancelFailed && (
            <p role="alert" className="mt-2 text-sm font-medium text-brick-700">
              {isAr ? "تعذّر إلغاء الحجز. حاول مرة أخرى." : "Could not cancel the reservation. Try again."}
            </p>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-8">
        <div className="flex flex-wrap gap-2" role="group" aria-label={isAr ? "تصفية حسب المنطقة" : "Filter by region"}>
          {regions.map((region) => (
            <button
              key={region.id}
              type="button"
              onClick={() => selectRegion(region.id)}
              aria-pressed={selectedRegion === region.id}
              className="chip"
            >
              {isAr ? region.ar : region.en}
            </button>
          ))}
        </div>
        <p className="text-sm text-ink-mute" aria-live="polite">{countLabel}</p>
      </div>

      {filteredKitchens.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-line-strong rounded-lg">
          <p className="text-ink-soft text-lg">
            {isAr ? "لا توجد مطابخ في هذه المنطقة حالياً." : "No kitchens listed in this region yet."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredKitchens.map((kitchen, index) => {
            const name = pickText(kitchen.name, lang);
            const address = pickText(kitchen.location, lang);
            const access = pickText(kitchen.accessInfo, lang);
            return (
              <article
                key={kitchen.id}
                className="surface card-lift flex flex-col overflow-hidden"
              >
                <div className="relative aspect-[16/9] bg-paper-deep border-b border-line">
                  <SafeImage
                    src={kitchen.image}
                    kind="kitchen"
                    seed={kitchen.id}
                    alt={isAr ? `مطبخ ${name}` : `${name} kitchen`}
                    fill
                    priority={index < 2}
                    fetchPriority={index === 0 ? "high" : undefined}
                    sizes="(min-width: 1280px) 30vw, (min-width: 768px) 45vw, 100vw"
                    className="object-cover"
                  />
                </div>

                <div className="p-5 flex flex-col flex-1">
                  <h2 className="font-semibold text-xl text-ink leading-snug">{name}</h2>

                  <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft">
                    <MapPin size={15} strokeWidth={1.75} className="text-clay-600 shrink-0" aria-hidden="true" />
                    {pickText(kitchen.region, lang)}
                  </p>

                  <dl className="mt-5 space-y-3 text-[0.9375rem]">
                    {address && address !== pickText(kitchen.region, lang) && (
                      <div>
                        <dt className="text-xs text-ink-mute">{isAr ? "العنوان" : "Address"}</dt>
                        <dd className="text-ink font-medium break-words">{address}</dd>
                      </div>
                    )}
                    {access && (
                      <div>
                        <dt className="text-xs text-ink-mute">{isAr ? "كيف تحصل على وجبة" : "How to get a meal"}</dt>
                        <dd className="text-ink break-words">{access}</dd>
                      </div>
                    )}
                    <div className="grid grid-cols-[1.0625rem_1fr] gap-x-3">
                      <Clock size={17} strokeWidth={1.75} className="text-ink-mute mt-1 row-span-2" aria-hidden="true" />
                      <dt className="text-xs text-ink-mute">{isAr ? "وقت التوزيع" : "Served at"}</dt>
                      <dd className="text-ink font-medium">{pickText(kitchen.distributionTime, lang)}</dd>
                    </div>

                    <div className="border-s-2 border-ochre-400 ps-3">
                      <dt className="text-xs text-ink-mute">{isAr ? "وجبة اليوم" : "On the menu today"}</dt>
                      <dd className="text-ink font-semibold text-lg leading-snug">{pickText(kitchen.todaysMeal, lang)}</dd>
                    </div>
                  </dl>

                  <div className="mt-auto pt-6">
                    <div className="pt-5 border-t border-line">
                      <MealRegistration
                        kitchenId={kitchen.id}
                        capacity={kitchen.capacityLimit}
                        initialCount={kitchen.reservedTomorrow || 0}
                        lang={lang}
                        reserved={reservations.some((r) => r.kitchenId === kitchen.id && r.day === "tomorrow")}
                        onReserved={(quantity) => markReserved(kitchen.id, quantity)}
                        onCancel={() => cancelReservation(kitchen.id)}
                      />
                    </div>

                    {kitchen.contact !== NO_CONTACT && /\d/.test(kitchen.contact) && (
                      <a
                        href={`tel:${kitchen.contact}`}
                        className="mt-4 flex items-center gap-2 min-h-11 text-sm text-ink-soft hover:text-olive-800"
                      >
                        <Phone size={15} strokeWidth={1.75} aria-hidden="true" />
                        <span dir="ltr">{kitchen.contact}</span>
                      </a>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
