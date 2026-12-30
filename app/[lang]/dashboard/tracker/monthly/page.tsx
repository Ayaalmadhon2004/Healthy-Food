"use client";

import { useEffect, useState, useCallback } from "react";
import { getGazaDateParts } from "@/lib/dates";
import MonthlyDashboard from "@/components/mealTracker/MonthlyDashboard";
import { 
  getMonthlyGridDataAction, 
  getMonthlyStatsAction 
} from "@/app/actions/mealActions";
import { useLanguage } from "@/context/LanguageContext";

export default function MonthlyAnalyticsPage() {
  const { lang } = useLanguage();
  const [monthlyData, setMonthlyData] = useState<Record<string, number>>({});
  const [stats, setStats] = useState<{ avgCalories: number; commitmentDays: number; totalMeals: number; goal?: number }>({ avgCalories: 0, commitmentDays: 0, totalMeals: 0 });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [{ year, month }] = useState(() => getGazaDateParts());

  const fetchMonthlyData = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [gridRes, statsRes] = await Promise.all([
        getMonthlyGridDataAction(null, year, month),
        getMonthlyStatsAction(null, year, month)
      ]);
      if (!gridRes.success || !statsRes.success) {
        setFailed(true);
      } else {
        setMonthlyData(gridRes.dailyTotals ?? {});
        if (statsRes.stats) setStats(statsRes.stats);
      }
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    setLoading(false);
  }, [year, month]);

  useEffect(() => {
    // Deferred so the state updates inside fetchMonthlyData are not synchronous in the effect body.
    void Promise.resolve().then(fetchMonthlyData);
  }, [fetchMonthlyData]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--color-primary-light)]">
        <div role="status" className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-ink-mute font-bold">
            {lang === 'ar' ? "جارٍ تحميل الإحصائيات..." : "Loading Analytics..."}
          </p>
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div role="alert" className="max-w-xl mx-auto px-5 py-16 text-center">
        <p className="text-clay-700 font-medium">
          {lang === 'ar' ? "تعذّر تحميل ملخص الشهر. تأكد من الاتصال ثم حاول مرة أخرى." : "Could not load this month. Check your connection and try again."}
        </p>
        <button type="button" className="btn btn-primary min-h-11 mt-4" onClick={() => void fetchMonthlyData()}>
          {lang === 'ar' ? "حاول مرة أخرى" : "Try again"}
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-4 md:p-10 bg-[var(--color-primary-light)]">
      <div className="max-w-6xl mx-auto">
        <MonthlyDashboard 
          data={monthlyData} 
          stats={stats} 
          lang={lang} 
          year={year}
          month={month}
        />
      </div>
    </div>
  );
}