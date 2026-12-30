"use client";

import { useEffect, type ReactNode } from "react";
import Link from "@/components/LocaleLink";
import Sidebar from "@/components/dashboard/Sidebar";
import { useLanguage } from "@/context/LanguageContext";
import { useUserData } from "@/hooks/useUserData"; // استيراد الهوك الحقيقي

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { lang } = useLanguage();
  const { user, fetchUser, loading, error } = useUserData(); // جلب البيانات والحالة

  useEffect(() => {
    // Only when nobody has been loaded yet; the store shares a request that is already on its way.
    if (!useUserData.getState().user) void fetchUser();
  }, [fetchUser]);

  const realRole = user?.role || null;

  return (
    <div 
      className="flex flex-col md:flex-row md:h-screen bg-paper" 
      dir={lang === "ar" ? "rtl" : "ltr"}
    >
      <Sidebar userRole={realRole} lang={lang} />
      
      <div className="flex-1 min-w-0 md:overflow-y-auto" tabIndex={0}>
        {/* The page stays mounted once the user is known, so typed input survives a refresh of the session. */}
        {user ? (
          children
        ) : loading ? (
          <div role="status" className="flex items-center justify-center h-full min-h-[50vh]">
            <div aria-hidden="true" className="animate-spin rounded-full h-8 w-8 border-b-2 border-olive-600"></div>
            <span className="sr-only">{lang === "ar" ? "جارٍ التحميل..." : "Loading..."}</span>
          </div>
        ) : error ? (
          <div role="alert" className="max-w-xl mx-auto px-5 py-16 text-center">
            <p className="text-clay-700 font-medium">
              {lang === "ar" ? "تعذّر تحميل حسابك. تأكد من الاتصال ثم حاول مرة أخرى." : "Could not load your account. Check your connection and try again."}
            </p>
            <button type="button" className="btn btn-primary min-h-11 mt-4" onClick={() => void fetchUser()}>
              {lang === "ar" ? "حاول مرة أخرى" : "Try again"}
            </button>
          </div>
        ) : (
          // Signed out, e.g. after going Back following a log out.
          <div role="alert" className="max-w-xl mx-auto px-5 py-16 text-center">
            <p className="text-ink font-medium">{lang === "ar" ? "أنت غير مسجّل الدخول." : "You are signed out."}</p>
            <Link href="/login" className="btn btn-primary min-h-11 mt-4">{lang === "ar" ? "تسجيل الدخول" : "Sign in"}</Link>
          </div>
        )}
      </div>
    </div>
  );
}