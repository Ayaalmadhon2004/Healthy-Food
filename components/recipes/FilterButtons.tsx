"use client";
import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import RecipeCard from "./RecipeCard";
import { useLanguage } from "@/context/LanguageContext";
import type { Localized, Recipe } from "@/lib/types";
import { arabicCount, RECIPE_NOUN } from "@/lib/countLabel";
import { rememberRecipeFilter } from "@/lib/recipeFilter";

interface Props {
  initialRecipes: Recipe[];
  loading?: boolean;
}

// The chosen meal lives in the URL (?type=Lunch), so Back and a shared link keep it. useSearchParams
// needs a Suspense boundary for the page to stay static; the fallback is the full, unfiltered list.
export default function FilterButtons(props: Props) {
  return (
    <Suspense fallback={<FilteredRecipes {...props} type={null} />}>
      <RecipesFromUrl {...props} />
    </Suspense>
  );
}

function RecipesFromUrl(props: Props) {
  return <FilteredRecipes {...props} type={useSearchParams().get("type")} />;
}

function FilteredRecipes({ initialRecipes, loading = false, type }: Props & { type: string | null }) {
  const { lang } = useLanguage();

  const categories: (Localized & { id: string })[] = [
    { id: "All", en: "All", ar: "الكل" },
    { id: "Breakfast", en: "Breakfast", ar: "فطور" },
    { id: "Lunch", en: "Lunch", ar: "غداء" },
    { id: "Dinner", en: "Dinner", ar: "عشاء" },
    { id: "Snacks", en: "Snacks", ar: "سناك" },
  ];

  const filter = categories.some((c) => c.id === type) ? (type as string) : "All";

  useEffect(() => {
    rememberRecipeFilter(filter);
  }, [filter]);

  // replaceState: choosing a filter should not add a step to the Back button.
  const setFilter = (id: string) => {
    const url = new URL(window.location.href);
    if (id === "All") url.searchParams.delete("type");
    else url.searchParams.set("type", id);
    window.history.replaceState(null, "", url);
  };

  const filtered =
    filter === "All"
      ? initialRecipes
      : initialRecipes.filter((r) => r.type.en === filter);

  const skeletonCount = 8;

  const count = filtered.length;
  const countLabel = lang === "ar"
    ? arabicCount(count, RECIPE_NOUN)
    : `${count} ${count === 1 ? "recipe" : "recipes"}`;

  return (
    <>
      <div
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-8"
        dir={lang === "ar" ? "rtl" : "ltr"}
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label={lang === "ar" ? "تصفية حسب الوجبة" : "Filter by meal"}>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              aria-pressed={filter === cat.id}
              className="chip"
            >
              {cat[lang]}
            </button>
          ))}
        </div>
        {!loading && <p className="text-sm text-ink-mute" aria-live="polite">{countLabel}</p>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 md:gap-6">
        {loading
          ? Array.from({ length: skeletonCount }).map((_, i) => (
              <div
                key={i}
                className="h-72 bg-paper-deep rounded-lg"
              ></div>
            ))
          : filtered.map((meal, index) => (
              <RecipeCard key={meal.id} meal={meal} lang={lang} index={index} />
            ))}
      </div>

      {!loading && filtered.length === 0 && (
        <div className="text-center py-16 text-ink-soft">
          {lang === "ar" ? "لا توجد وصفات في هذا القسم حالياً." : "No recipes in this category yet."}
        </div>
      )}
    </>
  );
}
