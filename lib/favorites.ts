// The shape of a saved recipe as the API returns it, shared by /api/favorites and the login route.

// recipeData is stored as JSON; older rows may hold it as a JSON string.
export function parseRecipeData(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function formatFavorite(f: { recipeId: number; recipeData: unknown }): Record<string, unknown> & { id: number } {
  return { ...parseRecipeData(f.recipeData), id: f.recipeId };
}

const MAX_DB_INT = 2147483647;

// A recipe id from a request body, or null. Rejects booleans and numbers the database column cannot hold.
export function toRecipeId(value: unknown): number | null {
  const id = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(id) && id > 0 && id <= MAX_DB_INT ? id : null;
}
