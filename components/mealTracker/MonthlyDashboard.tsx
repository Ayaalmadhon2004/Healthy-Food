"use client";
import MonthlyGrid from "@/components/mealTracker/MonthlyGrid";
import CountUp from "@/components/CountUp";
import { CALORIE_UNIT, DAY_UNIT, MEAL_UNIT, arabicUnit } from "@/lib/countLabel";

export interface MonthlyStats {
    avgCalories?: number;
    commitmentDays?: number;
    totalMeals?: number;
    goal?: number;
}

export default function MonthlyDashboard({ data = {}, stats = {}, lang, year, month }: {
    year: number;
    month: number;
    data?: Record<string, number>;
    stats?: MonthlyStats;
    lang: string;
}) { 
    const isRtl = lang === "ar";
    
    const formattedGridData = Object.entries(data).reduce<Record<number, number>>((acc, [key, value]) => {
        acc[parseInt(key)] = value;
        return acc;
    }, {});

    const avg = stats?.avgCalories || 0;
    const commitment = stats?.commitmentDays || 0;
    const total = stats?.totalMeals || 0;

    return (
        <section className="w-full settle">
        <h1 className="text-3xl font-medium text-ink mb-8">
            {isRtl ? "ملخص الشهر" : "This month"}
        </h1>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-6 mb-10">
            <StatCard label={isRtl ? "متوسط الاستهلاك" : "Average intake"} value={avg} unit={isRtl ? arabicUnit(avg, CALORIE_UNIT) : "cal"} lang={lang} />
            <StatCard label={isRtl ? "أيام الالتزام" : "Days on track"} value={commitment} unit={isRtl ? arabicUnit(commitment, DAY_UNIT) : commitment === 1 ? "day" : "days"} lang={lang} />
            <StatCard label={isRtl ? "إجمالي الوجبات" : "Meals logged"} value={total} unit={isRtl ? arabicUnit(total, MEAL_UNIT) : total === 1 ? "meal" : "meals"} lang={lang} />
        </div>

        <MonthlyGrid 
            dailyTotals={formattedGridData}
            year={year} 
            month={month} 
            lang={lang} 
            goal={stats?.goal || 2000}
        />
        </section>
    );
    }

function StatCard({ label, value, unit, lang }: {
    lang: string;
    label: string;
    value: number;
    unit: string;
}) {
    return (
        <div className="border-t-2 border-ink pt-3">
        <p className="text-sm text-ink-soft font-medium">{label}</p>
        <p className="mt-1 flex items-baseline gap-2">
            <span className="text-4xl font-medium font-display tabular-nums text-ink"><CountUp value={value} locale={lang} /></span>
            <span className="text-sm text-ink-mute">{unit}</span>
        </p>
        </div>
    );
}
