// The last meal filter on the recipe list, so that "Back to recipes" on a recipe returns to it.
const KEY = "nf-recipe-filter";

export function rememberRecipeFilter(filter: string): void {
  try {
    window.sessionStorage.setItem(KEY, filter);
  } catch {
    // storage unavailable: the link just shows every recipe
  }
}

export function recipesHref(): string {
  try {
    const filter = window.sessionStorage.getItem(KEY);
    return filter && filter !== "All" ? `/recipes?type=${encodeURIComponent(filter)}` : "/recipes";
  } catch {
    return "/recipes";
  }
}
