"use client";

import { useState, useEffect } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { useUserData } from "@/hooks/useUserData";
import Link from "@/components/LocaleLink";
import { ArrowRight, CheckCircle, Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import CountUp from "@/components/CountUp";
import Reveal from "@/components/Reveal";
import { getRecentReportsAction } from "@/app/actions/reportActions";
import { getDashboardStatsAction, getDoctorStatsAction } from "@/app/actions/statsActions";
import type { DashboardStats } from "@/lib/dashboardStats";
import type { DoctorStats } from "@/lib/appointments";

interface StatCardProps {
  title: string;
  value: number | undefined;
  suffix?: string;
  isAr: boolean;
}

interface AreaReportRow {
  id: number;
  areaName: string;
  description: string;
  status: string;
}

function reportStatusLabel(status: string, isAr: boolean): string {
  if (status === "seen") return isAr ? "تمت المشاهدة" : "Seen";
  if (status === "investigated") return isAr ? "تم التحقق" : "Investigated";
  return isAr ? "قيد المراجعة" : "Pending";
}

const StatCard = ({ title, value, suffix, isAr }: StatCardProps) => (
  <div className="border-t-2 border-ink pt-3" dir={isAr ? "rtl" : "ltr"}>
    <p className="text-sm text-ink-soft font-medium">{title}</p>
    <p className="text-4xl font-medium text-ink mt-1 tabular-nums font-display">
      {value === undefined ? "—" : <CountUp value={value} locale={isAr ? "ar" : "en"} suffix={suffix} />}
    </p>
  </div>
);

export default function DashboardHome() {
  const { lang } = useLanguage();
  const { user, loading } = useUserData();
  const isAr = lang === "ar";
  const searchParams = useSearchParams();
  // Read once, then dropped from the address, so reloading does not announce the report again.
  const [isReportSuccess] = useState(() => searchParams.get("success") === "true");
  useEffect(() => {
    if (isReportSuccess) window.history.replaceState(null, "", window.location.pathname);
  }, [isReportSuccess]);

  const [reports, setReports] = useState<AreaReportRow[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsFailed, setReportsFailed] = useState(false);
  const [orgStats, setOrgStats] = useState<DashboardStats | null>(null);
  const [doctorStats, setDoctorStats] = useState<DoctorStats | null>(null);

  // تأمين استخراج البيانات
  const userRole = user?.role?.toUpperCase()?.trim(); 
  const userName = user?.name || (isAr ? "بك" : "there");

  useEffect(() => {
    if (userRole === "ORG" || userRole === "ADMIN") {
      const fetchReports = async () => {
        setReportsLoading(true);
        setReportsFailed(false);
        try {
          const [result, statsResult] = await Promise.all([getRecentReportsAction(), getDashboardStatsAction()]);
          if (result.success && result.reports) setReports(result.reports);
          else setReportsFailed(true);
          if (statsResult.success) setOrgStats(statsResult.stats);
        } catch (error) {
          console.error(error);
          setReportsFailed(true);
        }
        setReportsLoading(false);
      };
      void fetchReports();
    }
    if (userRole === "DOCTOR") {
      void getDoctorStatsAction()
        .then((r) => {
          if (r.success) setDoctorStats(r.stats);
        })
        // The cards keep their dash.
        .catch((error) => console.error(error));
    }
  }, [userRole]);

  // 1. حماية التحميل (تمنع أي ظهور مفاجئ للواجهات)
  if (loading && !user) {
    return (
      <div role="status" className="min-h-[80vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="animate-spin text-olive-700" size={28} />
        <p className="text-ink-mute">{isAr ? "جارٍ تحميل بياناتك..." : "Loading your data..."}</p>
      </div>
    );
  }

  // 2. واجهة الأدوار الإدارية (ORG / ADMIN / DOCTOR)
  if (userRole === "ORG" || userRole === "ADMIN" || userRole === "DOCTOR") {
    const stats = userRole === "DOCTOR" ? [
      { title: isAr ? "عدد المرضى" : "Patients", value: doctorStats?.patients },
      { title: isAr ? "مواعيد مؤكدة قادمة" : "Confirmed upcoming", value: doctorStats?.upcoming },
      { title: isAr ? "طلبات تنتظر ردك" : "Waiting for your answer", value: doctorStats?.pending },
    ] : [
      { title: isAr ? "وجبات محجوزة لغد" : "Meals reserved for tomorrow", value: orgStats?.reservedTomorrow },
      { title: isAr ? "السعة المحجوزة لغد" : "Capacity reserved for tomorrow", value: orgStats?.capacityUsedPercent ?? undefined, suffix: "%" },
      { title: isAr ? "بلاغات المناطق" : "Area reports", value: orgStats?.areaReports },
    ];

    return (
      <div className="p-4 md:p-8 max-w-6xl mx-auto" dir={isAr ? "rtl" : "ltr"}>
        <header className="mb-8 text-start">
          <h1 className="text-3xl md:text-4xl font-medium text-ink">
            {isAr ? `لوحة التحكم: ${userName}` : `${userName}'s dashboard`}
          </h1>
          <p className="text-ink-soft text-lg mt-2">
            {isAr ? "ملخص سريع للوضع الحالي." : "A quick summary of where things stand."}
          </p>
        </header>

        {stats.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-6 mb-14">
            {stats.map((stat, index) => (
              <Reveal key={index} step={index}>
                <StatCard {...stat} isAr={isAr} />
              </Reveal>
            ))}
          </div>
        )}

        {userRole === "DOCTOR" && (
          <Link href="/dashboard/patients" className="text-link inline-flex items-center gap-2">
            {isAr ? "افتح قائمة المرضى والمواعيد" : "Open patients and appointments"}
            <ArrowRight size={18} strokeWidth={1.75} className={isAr ? "rotate-180" : ""} aria-hidden="true" />
          </Link>
        )}

        {(userRole === "ORG" || userRole === "ADMIN") && (
          <div className="space-y-6 text-start">
            <div className="flex justify-between items-center">
              <h2 className="text-2xl font-medium text-ink">{isAr ? "آخر بلاغات الاحتياج" : "Recent area reports"}</h2>
              <Link href="/dashboard/reports" className="text-link text-sm">{isAr ? "عرض الكل" : "View all"}</Link>
            </div>
            <div className="surface overflow-hidden">
              {reportsLoading ? (
                <div role="status" className="p-10 flex justify-center">
                  <Loader2 aria-hidden="true" className="animate-spin text-ink-mute" />
                  <span className="sr-only">{isAr ? "جارٍ تحميل البلاغات..." : "Loading reports..."}</span>
                </div>
              ) : reportsFailed ? (
                <div role="alert" className="p-10 text-center text-clay-700">{isAr ? "تعذّر تحميل البلاغات. أعد تحميل الصفحة." : "Could not load the reports. Reload the page."}</div>
              ) : reports.length === 0 ? (
                <div className="p-10 text-center text-ink-mute">{isAr ? "لا توجد بلاغات حالياً" : "No reports available"}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table role="table" className="stack-table w-full border-collapse">
                    <thead role="rowgroup" className="bg-paper-deep border-b border-line">
                      <tr role="row">
                        <th className="px-5 py-3 text-start text-sm font-medium text-ink-mute">{isAr ? "المنطقة" : "Area"}</th>
                        <th className="px-5 py-3 text-start text-sm font-medium text-ink-mute">{isAr ? "الوصف" : "Description"}</th>
                        <th className="px-5 py-3 text-start text-sm font-medium text-ink-mute">{isAr ? "الحالة" : "Status"}</th>
                        <td role="cell" className="p-3"></td>
                      </tr>
                    </thead>
                    <tbody role="rowgroup" className="divide-y divide-line">
                      {reports.map((report) => (
                        <tr key={report.id} role="row" className="hover:bg-paper transition-colors">
                          <td role="cell" className="px-5 py-4 font-medium text-ink min-w-32 max-w-56 [overflow-wrap:anywhere]">{report.areaName}</td>
                          <td role="cell" className="px-5 py-4 text-ink-soft md:max-w-xs md:truncate [overflow-wrap:anywhere]" dir="auto">{report.description}</td>
                          <td role="cell" className="px-5 py-4">
                            <span className="text-sm font-medium text-clay-700">{reportStatusLabel(report.status, isAr)}</span>
                          </td>
                          <td role="cell" className="hidden md:table-cell px-5 py-4 text-end">
                            <ArrowRight size={18} strokeWidth={1.75} className={`text-ink-mute ${isAr ? "rotate-180" : ""}`} aria-hidden="true" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. واجهة المستخدم العادي (USER) - محددة بشرط صريح
  if (userRole === "USER") {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto" dir={isAr ? "rtl" : "ltr"}>
        <header className="mb-10 text-start">
          <h1 className="text-3xl md:text-4xl font-medium text-ink">
            {isAr ? `أهلاً ${userName}` : `Hello, ${userName}`}
          </h1>
          <p className="text-ink-soft text-lg mt-2">
            {isAr ? "ماذا أكلت اليوم؟" : "What have you eaten today?"}
          </p>
        </header>

        {isReportSuccess && (
          <div role="status" className="bg-olive-50 border border-olive-200 px-4 py-3 rounded-lg mb-8 text-start flex items-center gap-3 text-olive-900">
            <CheckCircle className="text-olive-700 shrink-0" size={20} strokeWidth={1.75} />
            <p className="font-medium">{isAr ? "وصلنا بلاغك عن المنطقة. شكراً لك." : "We got your area report. Thank you."}</p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-6 text-start">
          <Link href="/tracker" className="group">
            <div className="bg-olive-800 text-white p-7 md:p-8 rounded-xl h-full min-h-[240px] flex flex-col justify-between">
              <div>
                <h2 className="text-2xl md:text-3xl font-medium text-white mb-2">{isAr ? "سجّل وجباتك" : "Log your meals"}</h2>
                <p className="text-olive-100 text-lg">{isAr ? "دوّن ما أكلته اليوم وتابع سعراتك." : "Write down what you ate today and keep an eye on your calories."}</p>
              </div>
              <span className="inline-flex items-center gap-2 font-semibold underline underline-offset-[6px] decoration-clay-400 decoration-2">
                {isAr ? "افتح المتابعة اليومية" : "Open the daily tracker"} <ArrowRight size={18} strokeWidth={1.75} className={isAr ? "rotate-180" : ""} aria-hidden="true" />
              </span>
            </div>
          </Link>
          <Link href="/dashboard/tracker/monthly" className="group">
            <div className="surface p-7 md:p-8 h-full min-h-[240px] flex flex-col justify-between group-hover:border-line-strong">
              <div>
                <h2 className="text-2xl font-medium text-ink mb-2">{isAr ? "هذا الشهر" : "This month"}</h2>
                <p className="text-ink-soft">{isAr ? "راجع كيف سار الشهر: عدد الوجبات ومتوسط السعرات." : "See how the month went: meals logged and average calories."}</p>
              </div>
              <span className="inline-flex items-center gap-2 font-semibold text-olive-800">
                {isAr ? "عرض الملخص" : "View summary"} <ArrowRight size={18} strokeWidth={1.75} className={isAr ? "rotate-180" : ""} aria-hidden="true" />
              </span>
            </div>
          </Link>
        </div>
      </div>
    );
  }

  // 4. الحصن النهائي: إذا لم يتحقق أي شرط (لمنع ظهور الـ Tracker بالخطأ)
  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <Loader2 className="animate-spin text-ink-mute" size={26} />
    </div>
  );
}