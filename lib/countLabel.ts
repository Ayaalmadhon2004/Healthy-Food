// Arabic nouns change with the number: 1 and 2 have their own words, 3-10 take the plural,
// 11-99 the singular accusative, and round hundreds the plain singular.
export interface ArabicNoun {
  one: string;
  two: string;
  few: string;
  many: string;
  other: string;
}

export const KITCHEN_NOUN: ArabicNoun = { one: "مطبخ واحد", two: "مطبخان", few: "مطابخ", many: "مطبخاً", other: "مطبخ" };
export const RECIPE_NOUN: ArabicNoun = { one: "وصفة واحدة", two: "وصفتان", few: "وصفات", many: "وصفة", other: "وصفة" };

const rules = new Intl.PluralRules("ar");

export function arabicCount(count: number, noun: ArabicNoun): string {
  if (count === 1) return noun.one;
  if (count === 2) return noun.two;
  const form = rules.select(count);
  // "zero" reads like the plural: «0 مطابخ».
  return `${count} ${form === "few" || form === "zero" ? noun.few : form === "many" ? noun.many : noun.other}`;
}
