"use client";

import { useEffect, type ReactNode } from "react";
import Sidebar from "@/components/dashboard/Sidebar";
import { useLanguage } from "@/context/LanguageContext";
import { useUserData } from "@/hooks/useUserData"; // استيراد الهوك الحقيقي

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { lang } = useLanguage();
  const { user, fetchUser, loading } = useUserData(); // جلب البيانات والحالة

  useEffect(() => {
    // جلب بيانات المستخدم فور تحميل الداشبورد لضمان تحديث الـ Role
    fetchUser();
  }, [fetchUser]);

  const realRole = user?.role || null;

  return (
    <div 
      className="flex flex-col md:flex-row md:h-screen bg-paper" 
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <Sidebar userRole={realRole} lang={lang} />
      
      <div className="flex-1 min-w-0 md:overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center h-full min-h-[50vh]">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-olive-600"></div>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}