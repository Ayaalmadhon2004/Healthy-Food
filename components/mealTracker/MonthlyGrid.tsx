"use client";

import { CALORIE_UNIT, arabicUnit } from "@/lib/countLabel";

interface MonthlyGridProps {
  dailyTotals: Record<number, number>;
  year?: number;
  month?: number;
  lang: string;
  goal?: number;
}

export default function MonthlyGrid({ dailyTotals, year, month, lang, goal = 2000 }: MonthlyGridProps) {
    const currentYear = year || new Date().getFullYear();
    const currentMonth = month || (new Date().getMonth() + 1);
    
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();

  const isAr = lang === 'ar';
  const num = (n: number) => n.toLocaleString(lang);
  const monthName = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(currentYear, currentMonth - 1, 1)));

  return (
    <div className="surface p-5 md:p-6">
      <h2 className="text-xl font-semibold mb-2 text-ink">
        {isAr ? `سجل الشهر: ${monthName}` : `Daily log: ${monthName}`}
      </h2>
      {/* The mark, not only the colour, tells a day over the goal apart. */}
      <p className="mb-5 text-sm text-ink-soft">
        {isAr ? `▲ يوم تجاوز هدفك (${num(goal)} سعرة)` : `▲ a day over your goal (${num(goal)} cal)`}
      </p>

      <ul className="grid grid-cols-7 gap-1 sm:gap-2">
        {[...Array(daysInMonth)].map((_, i) => {
          const day = i + 1;
          const total = dailyTotals[day] || 0;
          const over = total > goal;
          const statusColor = total === 0 ? "bg-paper text-ink-soft" :
                              over ? "bg-clay-100 text-clay-800" :
                              "bg-olive-100 text-olive-900";
          const spoken = total === 0
            ? (isAr ? `يوم ${num(day)}: لا وجبات` : `Day ${day}: no meals`)
            : (isAr
              ? `يوم ${num(day)}: ${num(total)} ${arabicUnit(total, CALORIE_UNIT)}${over ? "، تجاوز الهدف" : ""}`
              : `Day ${day}: ${num(total)} cal${over ? ", over your goal" : ""}`);

          return (
            <li key={day} className={`aspect-square min-w-0 flex flex-col items-center justify-center rounded-md border border-line ${statusColor}`}>
              <span className="sr-only">{spoken}</span>
              <span aria-hidden="true" className="text-xs">{num(day)}</span>
              <span aria-hidden="true" className="text-xs font-semibold tabular-nums">{total > 0 ? total : '-'}</span>
              {over && <span aria-hidden="true" className="text-[0.625rem] leading-none">▲</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
