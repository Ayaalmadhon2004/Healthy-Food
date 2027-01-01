"use client";

import { useCallback, useEffect, useState } from "react";
import { loadAllKitchens } from "@/lib/kitchens";
import OrgKitchenTable from "@/components/dashboard/OrgKitchenTable";
import AddKitchenModal from "@/components/dashboard/AddKitchenModal";
import type { KitchenView } from "@/lib/types";
import { useLanguage } from "@/context/LanguageContext"; 
// استيراد أيقونات إضافية لتمييز القسم الجديد
import { Users, Info } from "lucide-react";

export default function OrganizationClient({ currentPage }: { currentPage: number }) {
  const { lang } = useLanguage(); 
  const [kitchens, setKitchens] = useState<KitchenView[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const isAr = lang === "ar";

  // The table stays on screen while the list is fetched again, so the search text survives a delete.
  const refreshData = useCallback(async () => {
    try {
      const result = await loadAllKitchens(lang);
      if (result.success) setKitchens(result.kitchens);
      setLoadFailed(!result.success);
    } catch {
      setLoadFailed(true);
    }
    setIsLoading(false);
  }, [lang]);

  useEffect(() => {
    // Deferred so the state updates inside refreshData are not synchronous in the effect body.
    void Promise.resolve().then(refreshData);
  }, [refreshData]);

  const t = {
    ar: { 
      title: "إدارة المطابخ", 
      desc: "إضافة المطابخ المجتمعية وتعديلها وحذفها.",
      statsTitle: "نظرة عامة على البيانات",
      capacityLabel: "إجمالي السعة"
    },
    en: { 
      title: "Kitchen Management", 
      desc: "Add, edit and delete community kitchens.",
      statsTitle: "Data Overview",
      capacityLabel: "Total Capacity"
    }
  };
  
  const currentT = t[lang];

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8" dir={isAr ? "rtl" : "ltr"}>
      
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-white p-6 rounded-xl border border-gray-100 shadow-sm">
        <div>
          <h1 className="text-3xl font-black text-gray-900">{currentT.title}</h1>
          <p className="text-ink-mute text-sm mt-1">{currentT.desc}</p>
        </div>

        <AddKitchenModal 
          lang={lang} 
          kitchens={kitchens} 
          onSuccess={refreshData} 
        />
      </div>

      {/* 2. قسم معلومات التواصل والسعة السريع (اختياري كـ Dashboard Cards) */}
      {!isLoading && (
        <div className="grid grid-cols-1 gap-4">
          <div className="bg-emerald-50 border border-emerald-100 p-5 rounded-3xl flex items-center gap-4">
            <div className="bg-emerald-600 p-3 rounded-lg text-white">
              <Users size={24} />
            </div>
            <div>
              <p className="text-emerald-800 text-xs font-bold uppercase">{currentT.statsTitle}</p>
              <p className="text-emerald-900 font-black">
                {isAr ? "يتم عرض السعة والاتصال لكل مطبخ في الجدول أدناه" : "Capacity and contact are listed in the table below"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. جدول البيانات الرئيسي */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden transition-all duration-500">
        {isLoading ? (
          <div className="p-32 text-center flex flex-col items-center gap-4">
             <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
             <p className="text-ink-mute font-bold">{isAr ? "جارٍ جلب بيانات المطابخ..." : "Fetching kitchen data..."}</p>
          </div>
        ) : loadFailed ? (
          <div role="alert" className="p-10 text-center">
            <p className="text-ink font-medium">{isAr ? "تعذّر تحميل المطابخ. تحقّق من الاتصال ثم حاول مرة أخرى." : "We could not load the kitchens. Check your connection and try again."}</p>
            <button type="button" onClick={() => { setIsLoading(true); void refreshData(); }} className="btn btn-quiet mt-4">
              {isAr ? "حاول مرة أخرى" : "Try again"}
            </button>
          </div>
        ) : (
          <OrgKitchenTable 
            kitchens={kitchens} 
            currentPage={currentPage}
            lang={lang} 
            onChanged={refreshData}
          />
        )}
      </div>

      {/* 4. قسم ملاحظات إدارة السعة */}
      <footer className="bg-gray-50 p-6 rounded-3xl border border-dashed border-gray-200 flex items-start gap-3">
        <Info size={20} className="text-ink-mute mt-1 shrink-0" />
        <p className="text-sm text-ink-mute leading-relaxed">
          {isAr 
            ? "تأكد من تحديث أرقام التواصل وسعة الوجبات بشكل دوري لضمان وصول المساعدات للأهالي بدقة." 
            : "Ensure contact numbers and meal capacities are updated regularly to guarantee accurate aid delivery."}
        </p>
      </footer>

    </div>
  );
}