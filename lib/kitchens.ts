import { getKitchensAction } from "@/app/actions/kitchenActions";
import type { KitchenView, Lang } from "@/lib/types";

// The action hands out at most 50 kitchens a call; the kitchen list and the organisers' table need all of them.
export async function loadAllKitchens(lang?: Lang): Promise<{ success: boolean; kitchens: KitchenView[] }> {
  const kitchens: KitchenView[] = [];
  for (let page = 1; ; page++) {
    const result = await getKitchensAction(page, 50, lang);
    if (!result.success) return { success: false, kitchens: [] };
    kitchens.push(...(result.kitchens ?? []));
    if (page >= (result.totalPages ?? 1)) return { success: true, kitchens };
  }
}
