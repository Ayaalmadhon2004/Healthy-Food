"use client";

import { useState, type FormEvent } from "react";
import type { Localized } from "@/lib/types";
import { formatCapacity, parseCapacity } from "@/lib/capacity";
import ImagePreview from "@/components/dashboard/ImagePreview";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";
import { updateKitchenAction } from "@/app/actions/kitchenActions";
import { KITCHEN_LIMITS, NO_CONTACT } from "@/lib/validations/kitchen";
import { Save, Utensils, MapPin, Clock, Globe, Users, Phone, ChevronDown, ImageIcon } from "lucide-react";

// نفس المصفوفة الموحدة للمناطق
const REGION_OPTIONS = [
  { id: "North", en: "North", ar: "الشمال" },
  { id: "Gaza", en: "Gaza", ar: "غزة" },
  { id: "Middle", en: "Middle", ar: "الوسطى" },
  { id: "Khan Younis", en: "Khan Younis", ar: "خانيونس" },
  { id: "Rafah", en: "Rafah", ar: "رفح" },
];

export interface EditableKitchen {
  id: number;
  name?: Partial<Localized> | null;
  region?: Partial<Localized> | null;
  todaysMeal?: Partial<Localized> | null;
  distributionTime?: Partial<Localized> | null;
  location?: Partial<Localized> | null;
  accessInfo?: Partial<Localized> | null;
  contact?: string;
  image?: string | null;
  capacity?: unknown;
}

export default function EditKitchenForm({ kitchen, lang }: { kitchen: EditableKitchen; lang: string }) {
  const router = useRouter();
  const { path } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isAr = lang === "ar";
  const [imageValue, setImageValue] = useState(kitchen.image ?? "");

  const t = {
    ar: {
      kitchenName: "اسم المطبخ",
      region: "المنطقة",
      meal: "وجبة اليوم",
      time: "وقت التوزيع",
      capacity: "السعة (عدد الوجبات)",
      capacityKept: "يبقى النص المحفوظ ما لم تغيّر الرقم:",
      address: "العنوان (اختياري)",
      access: "كيفية الحصول على وجبة (اختياري)",
      offline: "تعذّر الحفظ. تحقّق من الاتصال وحاول مرة أخرى.",
      contact: "رقم التواصل",
      save: "حفظ التعديلات",
      cancel: "إلغاء",
      arabic: "بالعربية",
      english: "بالإنجليزية",
      selectRegion: "اختر المنطقة من القائمة...",
      phNameAr: "أدخل اسم المطبخ بالعربي...",
      phNameEn: "Enter name in English...",
      phMealAr: "وصف الوجبة بالعربي...",
      phMealEn: "Meal in English...",
      phCapacity: "مثلاً: 500",
      phContact: "059XXXXXXXX",
      photo: "رابط الصورة (اختياري)",
      photoHint: "رابط https:// أو مسار يبدأ بـ /assets/. اتركه فارغاً لعرض الرسم التوضيحي.",
      photoPreview: "معاينة الصورة"
    },
    en: {
      kitchenName: "Kitchen Name",
      region: "Region",
      meal: "Today's Meal",
      time: "Distribution Time",
      capacity: "Capacity (Meals)",
      capacityKept: "The saved text is kept unless you change the number:",
      address: "Address (optional)",
      access: "How to get a meal (optional)",
      offline: "Could not save. Check your connection and try again.",
      contact: "Contact Number",
      save: "Save Changes",
      cancel: "Cancel",
      arabic: "In Arabic",
      english: "In English",
      selectRegion: "Select a region...",
      phNameAr: "Enter name in Arabic...",
      phNameEn: "Enter name in English...",
      phMealAr: "Meal description in Arabic...",
      phMealEn: "Meal in English...",
      phCapacity: "e.g. 500",
      phContact: "059XXXXXXXX",
      photo: "Photo link (optional)",
      photoHint: "An https:// link or a path starting with /assets/. Leave empty to show the illustration.",
      photoPreview: "Photo preview"
    }
  }[lang as "ar" | "en"];

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    try {
      const result = await updateKitchenAction(kitchen.id, formData);
      if (result.success) {
        router.push(path("/dashboard/organization"));
        router.refresh();
        return;
      }
      setError(result.error || t.offline);
    } catch {
      setError(t.offline);
    }
    setLoading(false);
  }

  // A stored label that says more than the number, such as "350-500 families".
  const savedCapacity = formatCapacity(kitchen.capacity, lang);
  const capacityLabel = savedCapacity === String(parseCapacity(kitchen.capacity) ?? "") ? "" : savedCapacity;

  // An address that was never filled in is stored as the region's name; show it as empty.
  const addressValue = (language: "ar" | "en") =>
    kitchen.location?.[language] === kitchen.region?.[language] ? "" : kitchen.location?.[language];

  return (
    <form onSubmit={handleSubmit} className="p-4 md:p-8 space-y-8 bg-white" dir={isAr ? "rtl" : "ltr"}>
      
      {/* قسم الاسم */}
      <section className="space-y-4">
        <h3 className="flex items-center gap-2 font-bold text-gray-700 border-b pb-2">
          <Utensils size={18} className="text-clay-600" />
          {t.kitchenName}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="edit-kitchen-nameAr" className="text-xs text-ink-mute font-bold">{t.arabic}</label>
            <input id="edit-kitchen-nameAr" name="nameAr" defaultValue={kitchen.name?.ar} placeholder={t.phNameAr} required maxLength={KITCHEN_LIMITS.name} className="field" />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-kitchen-nameEn" className="text-xs text-ink-mute font-bold">{t.english}</label>
            <input id="edit-kitchen-nameEn" name="nameEn" defaultValue={kitchen.name?.en} placeholder={t.phNameEn} required maxLength={KITCHEN_LIMITS.name} className="field text-left" dir="ltr" />
          </div>
        </div>
      </section>

      {/* قسم السعة والتواصل (تصميم مميز) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-emerald-50/30 p-6 rounded-xl border border-emerald-100/50">
        <div className="space-y-2">
          <label htmlFor="edit-kitchen-capacity" className="flex items-center gap-2 font-bold text-gray-600 text-sm">
            <Users size={16} className="text-olive-700" />
            {t.capacity}
          </label>
          <input 
            type="number" 
            id="edit-kitchen-capacity" name="capacity" 
            defaultValue={parseCapacity(kitchen.capacity) ?? ""} min="1" max="100000" step="1" required 
            placeholder={t.phCapacity} 
            aria-describedby={capacityLabel ? "edit-kitchen-capacity-hint" : undefined}
            className="field" 
          />
          {capacityLabel && (
            <p id="edit-kitchen-capacity-hint" className="text-xs text-ink-mute">
              {t.capacityKept} <bdi>{capacityLabel}</bdi>
            </p>
          )}
        </div>
        <div className="space-y-2">
          <label htmlFor="edit-kitchen-contact" className="flex items-center gap-2 font-bold text-gray-600 text-sm">
            <Phone size={16} className="text-sea-700" />
            {t.contact}
          </label>
          <input 
            type="text" 
            id="edit-kitchen-contact" name="contact" 
            defaultValue={kitchen.contact === NO_CONTACT ? "" : kitchen.contact} 
            maxLength={KITCHEN_LIMITS.contact}
            placeholder={t.phContact} 
            className="field text-left" 
            dir="ltr"
          />
        </div>
      </section>

      {/* الصورة */}
      <section className="space-y-2">
        <label htmlFor="edit-kitchen-image" className="flex items-center gap-2 font-bold text-gray-600 text-sm">
          <ImageIcon size={16} className="text-sea-700" aria-hidden="true" />
          {t.photo}
        </label>
        <input
          type="text"
          id="edit-kitchen-image" name="image"
          value={imageValue}
          onChange={(e) => setImageValue(e.target.value)}
          maxLength={500}
          aria-describedby="edit-kitchen-image-hint"
          placeholder="https://..."
          className="field text-left"
          dir="ltr"
        />
        <p id="edit-kitchen-image-hint" className="text-xs text-ink-mute">{t.photoHint}</p>
        <ImagePreview value={imageValue} alt={t.photoPreview} />
      </section>

      {/* قسم المنطقة والوجبة والوقت */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
         {/* المنطقة - Dropdown */}
         <div className="space-y-3">
            <h4 className="font-bold text-gray-700 flex items-center gap-2"><MapPin size={16}/> {t.region}</h4>
            <div className="relative group">
              <select 
                name="regionId" 
                aria-label={t.region}
                required 
                className="field appearance-none cursor-pointer pr-10"
                defaultValue={kitchen.region?.en} // نفترض أن الـ ID المخزن هو القيمة الإنجليزية
              >
                <option value="">{t.selectRegion}</option>
                {REGION_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>
                    {isAr ? opt.ar : opt.en}
                  </option>
                ))}
              </select>
              <ChevronDown size={18} className={`absolute ${isAr ? 'left-4' : 'right-4'} top-1/2 -translate-y-1/2 text-ink-mute pointer-events-none group-hover:text-olive-700 transition-colors`} />
            </div>
         </div>

         {/* الوجبة */}
         <div className="space-y-3">
            <h4 className="font-bold text-gray-700 flex items-center gap-2"><Globe size={16}/> {t.meal}</h4>
            <input name="mealAr" defaultValue={kitchen.todaysMeal?.ar} aria-label={`${t.meal} (${t.arabic})`} required maxLength={KITCHEN_LIMITS.meal} placeholder={t.phMealAr} className="field mb-2" />
            <input name="mealEn" defaultValue={kitchen.todaysMeal?.en} aria-label={`${t.meal} (${t.english})`} required maxLength={KITCHEN_LIMITS.meal} placeholder={t.phMealEn} className="field text-left" dir="ltr" />
         </div>

         {/* الوقت */}
         <div className="space-y-3">
            <h4 className="font-bold text-gray-700 flex items-center gap-2"><Clock size={16}/> {t.time}</h4>
            <input aria-label={`${t.time} (${t.arabic})`} required maxLength={KITCHEN_LIMITS.time} name="timeAr" defaultValue={kitchen.distributionTime?.ar} placeholder={isAr ? "مثلاً: 1:00 ظهرًا" : "e.g. 1:00 PM"} className="field mb-2" />
            <input aria-label={`${t.time} (${t.english})`} required maxLength={KITCHEN_LIMITS.time} name="timeEn" defaultValue={kitchen.distributionTime?.en} placeholder="e.g. 1:00 PM" className="field text-left" dir="ltr" />
         </div>
      </div>

      <fieldset className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <legend className="font-bold text-gray-700 mb-2">{t.address}</legend>
        <div className="space-y-1">
          <label htmlFor="edit-kitchen-locationAr" className="text-xs text-ink-mute font-bold">{t.arabic}</label>
          <input id="edit-kitchen-locationAr" name="locationAr" defaultValue={addressValue("ar")} maxLength={KITCHEN_LIMITS.location} dir="rtl" className="field" />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-kitchen-locationEn" className="text-xs text-ink-mute font-bold">{t.english}</label>
          <input id="edit-kitchen-locationEn" name="locationEn" defaultValue={addressValue("en")} maxLength={KITCHEN_LIMITS.location} dir="ltr" className="field" />
        </div>
      </fieldset>

      <fieldset className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <legend className="font-bold text-gray-700 mb-2">{t.access}</legend>
        <div className="space-y-1">
          <label htmlFor="edit-kitchen-accessAr" className="text-xs text-ink-mute font-bold">{t.arabic}</label>
          <input id="edit-kitchen-accessAr" name="accessAr" defaultValue={kitchen.accessInfo?.ar} maxLength={KITCHEN_LIMITS.access} dir="rtl" className="field" />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-kitchen-accessEn" className="text-xs text-ink-mute font-bold">{t.english}</label>
          <input id="edit-kitchen-accessEn" name="accessEn" defaultValue={kitchen.accessInfo?.en} maxLength={KITCHEN_LIMITS.access} dir="ltr" className="field" />
        </div>
      </fieldset>

      {error && <p role="alert" className="text-sm font-bold text-brick-700">{error}</p>}

      {/* الأزرار */}
      <div className="flex items-center gap-4 pt-8 border-t">
        <button 
          type="submit" 
          disabled={loading}
          className="flex-1 bg-emerald-600 text-white py-4 rounded-lg font-black flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all shadow-sm shadow-emerald-100 disabled:opacity-50"
        >
          <Save size={20} />
          {loading ? "..." : t.save}
        </button>
        <button 
          type="button"
          onClick={() => router.push(path("/dashboard/organization"))}
          className="px-8 py-4 bg-gray-100 text-ink-mute rounded-lg font-bold hover:bg-gray-200 transition-all"
        >
          {t.cancel}
        </button>
      </div>

    </form>
  );
}