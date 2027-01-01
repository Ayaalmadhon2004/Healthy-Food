"use client";

import { useState, memo, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";

export interface NewMealInput {
  name: string;
  calories: number;
  option: string;
}

const AddMealForm = memo(({ onAdd }: { onAdd: (meal: NewMealInput) => Promise<boolean> }) => {
  const { lang } = useLanguage();
  // "Log this meal" on a recipe links here with ?meal=…&cal=… ; the visitor still confirms with Add.
  const params = useSearchParams();
  const [mealName, setMealName] = useState(() => (params.get("meal") ?? "").slice(0, 200));
  const [calories, setCalories] = useState(() => params.get("cal")?.match(/\d+/)?.[0] ?? "");
  const [option, setOption] = useState("Lunch");

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!mealName || !calories || Number(calories) <= 0) return;

    const name = mealName;
    const cal = calories;
    setMealName("");
    setCalories("");
    void onAdd({ name, calories: Number(cal), option: option }).then((saved) => {
      // Not saved: give the input back, unless something new has been typed meanwhile.
      if (saved) return;
      setMealName((current) => current || name);
      setCalories((current) => current || cal);
    });
  };

  return (
    <div className="surface p-6">
      <h2 className="text-lg font-semibold mb-5 text-ink pb-2 border-b border-line">
        {lang === 'ar' ? "أضف وجبة" : "Add a meal"}
      </h2>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* حقل اسم الطعام */}
        <div>
          <label htmlFor="foodName" className="label">
            {lang === 'ar' ? "اسم الطعام" : "Food"}
          </label>
          <input
            id="foodName"
            type="text"
            required
            maxLength={200}
            pattern=".*\S.*"
            title={lang === 'ar' ? "اكتب اسم الطعام" : "Enter the food's name"}
            value={mealName}
            onChange={(e) => setMealName(e.target.value)}
            placeholder={lang === 'ar' ? "مثلاً: شوربة عدس" : "e.g. Lentil soup"}
            className="field"
          />
        </div>

        <div className="flex gap-4">
          {/* حقل السعرات */}
          <div className="flex-1">
            <label htmlFor="calInput" className="label">
              {lang === 'ar' ? "السعرات" : "Calories"}
            </label>
            <input
              id="calInput"
              type="number"
              inputMode="numeric"
              required
              min="1"
              step="1"
              max="20000"
              value={calories}
              onChange={(e) => setCalories(e.target.value)}
              placeholder="0"
              className="field"
            />
          </div>

          {/* قائمة النوع */}
          <div className="flex-1">
            <label htmlFor="mealType" className="label">
              {lang === 'ar' ? "الوجبة" : "Meal"}
            </label>
            <select
              id="mealType"
              value={option}
              onChange={(e) => setOption(e.target.value)}
              className="field"
            >
              <option value="Breakfast">{lang === 'ar' ? "فطور" : "Breakfast"}</option>
              <option value="Lunch">{lang === 'ar' ? "غداء" : "Lunch"}</option>
              <option value="Dinner">{lang === 'ar' ? "عشاء" : "Dinner"}</option>
              <option value="Snack">{lang === 'ar' ? "سناك" : "Snack"}</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          className="btn btn-primary w-full !py-3 mt-2"
        >
          {lang === 'ar' ? "أضف" : "Add"}
        </button>
      </form>
    </div>
  );
});

AddMealForm.displayName = "AddMealForm";
export default AddMealForm;
