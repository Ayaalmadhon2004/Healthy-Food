// Calorie, nutrition and allergy questions about a recipe. They are answered from the FoodRecipe rows themselves, not
// from retrieved passages, so a number or an ingredient can never come from another recipe. The app stores no allergen
// field: an allergy question gets the whole ingredient list and "I do not know", never "free of" or "safe".
// Pure: chat.ts reads the rows and passes them in. No model is called, whatever the provider.
import { needsContext } from "@/lib/rag/context";
import { normalizeText } from "@/lib/rag/safety";
import type { ServerMessages } from "@/lib/i18n";
import type { Lang } from "@/lib/rag/types";
import { asLocalized, pickList } from "@/lib/types";

export interface RecipeFactsRow {
  id: number;
  title: unknown;
  cal?: unknown;
  nutrition?: unknown;
  ingredients?: unknown;
}

const NUTRIENTS = ["protein", "carbs", "fat", "fiber"] as const;
type Figure = "calories" | (typeof NUTRIENTS)[number];
const ALL_FIGURES: readonly Figure[] = ["calories", ...NUTRIENTS];

// ---------- words ----------

// An apostrophe: matches the one in "za'atar", leaves "zaatar" as it is.
// https://regex101.com/?regex=%27&flags=g
const APOSTROPHE = /'/g;

/** normalizeText without apostrophes: "za'atar" -> "zaatar", "what's" -> "whats". */
const plain = (text: string): string => normalizeText(text).replace(APOSTROPHE, "");
const tokensOf = (text: string): string[] => plain(text).split(" ").filter(Boolean);

// A joined "and", preposition or article: matches the start of "بالصياديه" and "والمجدره".
// https://regex101.com/?regex=%5E%5B%D9%88%D9%81%5D%3F(%3F%3A%D8%A8%D8%A7%D9%84%7C%D9%83%D8%A7%D9%84%7C%D9%84%D9%84%7C%D8%A7%D9%84)(%3F%3D.%7B2%2C%7D%24)&flags=u
const ARTICLE = /^[وف]?(?:بال|كال|لل|ال)(?=.{2,}$)/u;
// One joined letter: matches "بشوربه" and "وفيها", leaves words that would keep fewer than 3 letters.
// https://regex101.com/?regex=%5E%5B%D9%88%D9%81%D8%A8%D9%84%D9%83%5D(%3F%3D.%7B3%2C%7D%24)&flags=u
const CLITIC = /^[وفبلك](?=.{3,}$)/u;

/** The ways a typed word may be meant: as written, without its article, without one joined letter. */
const formsOf = (word: string): string[] => [...new Set([word, word.replace(ARTICLE, ""), word.replace(CLITIC, "")])];

/** Shortest word in which one wrong, missing or swapped letter is forgiven. */
const MIN_FUZZY_CHARS = 5;

/** Whether two words differ by at most one insertion, deletion, substitution or swap of neighbours. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  const differs = [...a].findIndex((letter, at) => letter !== b[at]);
  const i = differs < 0 ? a.length : differs;
  const next = i + 1;
  const afterSwap = next + 1;
  const rest = (x: number, y: number) => a.slice(x) === b.slice(y);
  const swapped = a[i] === b[next] && a[next] === b[i] && rest(afterSwap, afterSwap);
  return rest(next, next) || rest(i, next) || rest(next, i) || swapped;
}

// "ou" as in "maqlouba".
// https://regex101.com/?regex=ou&flags=g
const LONG_U = /ou/g;
// A doubled letter: matches "jj" and "dd" of "mujaddara", rejects "ja".
// https://regex101.com/?regex=%28.%29%5C%5C1&flags=g
const DOUBLED = /(.)\1/g;
// A silent closing h: matches the end of "fatteh", rejects "fatta".
// https://regex101.com/?regex=h%24&flags=
const FINAL_H = /h$/;

/** One spelling for transliterations: "maqlouba" and "mujaddara" meet "maqluba" and "mujadara". */
const fold = (word: string): string => (word.length < MIN_FUZZY_CHARS ? word : word.replace(LONG_U, "u").replace(DOUBLED, "$1").replace(FINAL_H, ""));

function sameWord(typed: string, wanted: string): boolean {
  return formsOf(typed).some((form) => {
    if (form === wanted) return true;
    const a = fold(form);
    const b = fold(wanted);
    return a === b || (a.length >= MIN_FUZZY_CHARS && b.length >= MIN_FUZZY_CHARS && oneEditApart(a, b));
  });
}

const hasWord = (words: readonly string[], list: readonly string[]): boolean => words.some((w) => list.some((wanted) => formsOf(w).includes(wanted)));

// ---------- which recipe ----------

/** Names people use, by the recipe's English title. A recipe that is not here is still found by its own titles. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  "Foul Medames": ["foul", "ful", "فول"],
  "Gazan Dagga (Spicy Tomato and Dill Salad)": ["dagga", "daggah", "دقه"],
  "Galayet Bandora (Tomato Skillet with Eggs)": ["galayet", "galaya", "qalayet", "tomato skillet", "قلايه"],
  "Za'atar Flatbread (Manakish)": ["manakish", "manaqeesh", "manaeesh", "manousheh", "مناقيش", "منقوشه"],
  "Sumagiyya (Sumac Stew with Chard)": ["sumagiyya", "sumaqiyya", "sumagia", "سماقيه"],
  "Cauliflower Maqluba": ["maqluba", "maklouba", "magluba", "مقلوبه"],
  "Mujaddara (Lentils and Rice with Onions)": ["mujaddara", "mjadara", "moujadara", "مجدره"],
  "Sayadiya (Fish and Spiced Rice)": ["sayadiya", "sayadieh", "sayadeya", "صياديه"],
  "Khubeizeh (Wild Mallow Greens)": ["khubeizeh", "khobbeizeh", "khubaiza", "خبيزه"],
  "Qidra (Spiced Rice and Chickpeas in a Clay Pot)": ["qidra", "qidreh", "قدره"],
  "Musakhan (Sumac Chicken and Onions)": ["musakhan", "مسخن"],
  "Chickpea Fatteh": ["fatteh", "fatta", "فته"],
  "Lentil Soup (Shorbat Adas)": ["lentils soup", "shorbat adas", "adas soup", "شوربه عدس"],
  "Hummus with Tahini": ["hummus", "hommos", "حمص بالطحينه", "حمص طحينه"],
  "Bulgur with Tomato (Burghul bi Bandora)": ["برغل بندوره", "bulgur tomato"],
};

/** Words that name a food or a kind of dish but not one recipe: they only tell which recipes may be meant. */
const UNSPECIFIC: readonly { words: readonly string[]; titles: readonly string[] }[] = [
  { words: ["حمص"], titles: ["Hummus with Tahini", "Chickpea Fatteh", "Qidra (Spiced Rice and Chickpeas in a Clay Pot)"] },
  { words: ["chickpea", "chickpeas"], titles: ["Chickpea Fatteh", "Qidra (Spiced Rice and Chickpeas in a Clay Pot)", "Hummus with Tahini"] },
  { words: ["عدس", "lentil", "lentils"], titles: ["Lentil Soup (Shorbat Adas)", "Mujaddara (Lentils and Rice with Onions)"] },
  { words: ["رز", "ارز", "rice"], titles: ["Cauliflower Maqluba", "Mujaddara (Lentils and Rice with Onions)", "Sayadiya (Fish and Spiced Rice)", "Qidra (Spiced Rice and Chickpeas in a Clay Pot)"] },
  { words: ["بندوره", "tomato", "tomatoes"], titles: ["Galayet Bandora (Tomato Skillet with Eggs)", "Gazan Dagga (Spicy Tomato and Dill Salad)", "Bulgur with Tomato (Burghul bi Bandora)"] },
  { words: ["برغل", "bulgur", "burghul"], titles: ["Bulgur with Tomato (Burghul bi Bandora)"] },
  { words: ["شوربه", "soup"], titles: ["Lentil Soup (Shorbat Adas)"] },
  { words: ["سلطه", "salad"], titles: ["Gazan Dagga (Spicy Tomato and Dill Salad)"] },
  { words: ["دجاج", "جاج", "chicken"], titles: ["Musakhan (Sumac Chicken and Onions)"] },
  { words: ["سمك", "fish"], titles: ["Sayadiya (Fish and Spiced Rice)"] },
];

/** Foods that change which dish is meant: "chicken maqluba" is not the cauliflower one. */
const QUALIFIERS = [
  ["دجاج", "جاج", "chicken"], ["لحم", "لحمه", "meat"], ["beef", "بقر"], ["lamb", "خروف"], ["سمك", "fish"], ["باذنجان", "eggplant", "aubergine"],
  ["جمبري", "shrimp"], ["جبنه", "cheese"], ["سبانخ", "spinach"], ["خضار", "vegetable", "vegetables"], ["فطر", "mushroom"],
];

const titleOf = (row: RecipeFactsRow) => asLocalized(row.title);

function aliasesOf(row: RecipeFactsRow): string[][] {
  const title = titleOf(row);
  const own = [title.ar, title.en].flatMap((t) => [t, t.split("(")[0], t.split("(")[1] ?? ""]);
  return [...own, ...(ALIASES[title.en] ?? [])].map(tokensOf).filter((words) => words.length > 0);
}

interface Span {
  row: RecipeFactsRow;
  from: number;
  to: number;
}

/** Every place in the question where a recipe is named. A name inside a longer one ("حمص" in "فته حمص") is dropped. */
function namedIn(words: readonly string[], rows: readonly RecipeFactsRow[]): Span[] {
  const spans: Span[] = rows.flatMap((row) =>
    aliasesOf(row).flatMap((alias) =>
      words.flatMap((_, from) =>
        alias.every((wanted, i) => words[from + i] !== undefined && (sameWord(words[from + i], wanted.replace(ARTICLE, "")) || sameWord(words[from + i], wanted)))
          ? [{ row, from, to: from + alias.length }]
          : [],
      ),
    ),
  );
  return spans.filter((s) => !spans.some((other) => other.from <= s.from && other.to >= s.to && other.to - other.from > s.to - s.from));
}

interface Match {
  /** Recipes the question names for certain. */
  recipes: RecipeFactsRow[];
  /** Recipes that may be meant when none is certain. */
  candidates: RecipeFactsRow[];
}

function matchRecipes(words: readonly string[], rows: readonly RecipeFactsRow[]): Match {
  // "فول سوداني" is a peanut, not foul medames.
  const heard = words.map((w, i) => (formsOf(w).includes("فول") && formsOf(words[i + 1] ?? "").includes("سوداني") ? "peanut" : w));
  const recipes = [...new Set(namedIn(heard, rows).map((s) => s.row))];
  const candidates = UNSPECIFIC.filter((u) => hasWord(heard, u.words)).flatMap((u) => u.titles.flatMap((t) => rows.filter((r) => titleOf(r).en === t)));
  return { recipes, candidates: [...new Set(candidates)] };
}

// A substitute written in brackets is not part of the dish: matches "(or 1 eggplant)" and "(أو باذنجانة)".
// https://regex101.com/?regex=%5C((%3F%3Aor%7C%D8%A3%D9%88)%20%5B%5E)%5D*%5C)&flags=g
const SUBSTITUTE = /\((?:or|أو) [^)]*\)/g;

/** Whether the question adds a food the named recipe does not have. */
function addsAnotherFood(words: readonly string[], row: RecipeFactsRow): boolean {
  const title = titleOf(row);
  const held = tokensOf([title.ar, title.en, ...pickList(row.ingredients, "ar"), ...pickList(row.ingredients, "en")].join(" ").replace(SUBSTITUTE, " "));
  return QUALIFIERS.some((group) => hasWord(words, group) && !hasWord(held, group));
}

// ---------- what is asked ----------

const FIGURE_WORDS: Record<Figure, readonly string[]> = {
  calories: ["calories", "calorie", "kcal", "سعره", "سعرات", "كالوري"],
  protein: ["protein", "بروتين", "بروتينات"],
  carbs: ["carbs", "carb", "carbohydrate", "carbohydrates", "كربوهيدرات", "كربو", "نشويات"],
  fat: ["fat", "fats", "دهون", "دهن", "دهنيات"],
  fiber: ["fiber", "fibre", "الياف"],
};
// Matched on normalised text: "nutritional value", "nutrition in" and "القيمه الغذاييه", rejects "nutrition tips".
// https://regex101.com/?regex=%5Cbnutrition%28%3F%3Aal%29%3F%20%28%3F%3Afacts%7Cvalues%3F%7Cinfo%5Ba-z%5D%2A%7Cin%7Cof%29%5Cb%7C%5Cbnutrients%20%28%3F%3Ain%7Cof%29%5Cb%7C%28%3F%3A%D9%82%D9%8A%D9%85%D9%87%7C%D8%A7%D9%84%D9%82%D9%8A%D9%85%D9%87%7C%D9%82%D9%8A%D9%85%7C%D8%A7%D9%84%D9%82%D9%8A%D9%85%29%20%28%3F%3A%D8%A7%D9%84%29%3F%D8%BA%D8%B0%D8%A7%D9%8A%D9%8A%D9%87&flags=u
const ALL_NUTRITION = /\bnutrition(?:al)? (?:facts|values?|info[a-z]*|in|of)\b|\bnutrients (?:in|of)\b|(?:قيمه|القيمه|قيم|القيم) (?:ال)?غذاييه/u;

function figuresAsked(text: string, words: readonly string[]): Figure[] {
  // sameWord forgives one typo in longer words ("calries", "protien").
  const asked = ALL_FIGURES.filter((figure) => words.some((w) => FIGURE_WORDS[figure].some((wanted) => sameWord(w, wanted))));
  if (asked.length) return asked;
  return ALL_NUTRITION.test(text) ? [...ALL_FIGURES] : [];
}

// All matched on normalised text without apostrophes.
// A question for a number: matches "how many" and "قديش", rejects "how to".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Ahow%20%28%3F%3Amany%7Cmuch%29%7Cwhats%7Cwhat%20is%7Camount%20of%7Cexactly%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D9%88%29%3F%28%3F%3A%D9%83%D9%85%7C%D9%82%D8%AF%D9%8A%D8%B4%7C%D8%A7%D8%AF%D9%8A%D8%B4%7C%D9%82%D8%AF%D9%8A%D9%87%7C%D8%A7%D8%AF%D9%8A%D9%87%7C%D9%83%D9%85%D9%8A%D9%87%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const QUANTITY = /\b(?:how (?:many|much)|whats|what is|amount of|exactly)\b|(?<!\p{L})(?:و)?(?:كم|قديش|اديش|قديه|اديه|كميه)(?!\p{L})/u;
// A question about cooking: matches "how to make" and "طريقه", rejects "how many".
// https://regex101.com/?regex=%5C%5Cbhow%20%28%3F%3Ado%7Ccan%7Cto%7Cshould%29%5C%5Cb%7C%5C%5Cb%28%3F%3Amake%7Ccook%7Cprepare%7Creduce%7Clower%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D8%B7%D8%B1%D9%8A%D9%82%D9%87%7C%D8%A7%D8%B9%D9%85%D9%84%7C%D8%A7%D8%B7%D8%A8%D8%AE%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const HOW_TO = /\bhow (?:do|can|to|should)\b|\b(?:make|cook|prepare|reduce|lower)\b|(?<!\p{L})(?:طريقه|اعمل|اطبخ|احضر|بتنعمل|بتنطبخ|اقلل|ازيد|نعمل|نطبخ)(?!\p{L})/u;
// The figure of one thing without "how many": matches "calories in a burger" and "سعرات الكبسه", rejects "low calories".
// https://regex101.com/?regex=%5C%5Cbcalories%20%28%3F%3Ain%7Cof%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%D8%B3%D8%B9%D8%B1%D8%A7%D8%AA%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const FIGURE_OF = /\bcalories (?:in|of)\b|(?<!\p{L})سعرات(?!\p{L})/u;
// A question about what a person needs, not about what a dish holds: matches "per day" and "يحتاج", rejects "per plate".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Aneed%7Cneeds%7Cshould%7Cper%20day%7Cdaily%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D9%8A%D8%AD%D8%AA%D8%A7%D8%AC%7C%D9%84%D8%A7%D8%B2%D9%85%7C%D9%8A%D9%88%D9%85%D9%8A%D8%A7%7C%D8%A8%D8%A7%D9%84%D9%8A%D9%88%D9%85%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const NEEDS = /\b(?:need|needs|should|per day|a day|each day|daily|requirements?|healthy|recommended)\b|(?<!\p{L})(?:يحتاج|بحتاج|تحتاج|احتاج|محتاج|لازم|يوميا|باليوم|بحاجه|احتياج|احتياجات|صحي|المسموح)(?!\p{L})/u;
// Allergy or intolerance: matches "alergic" and "بتحسس", rejects "energy".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Aall%3Fer%3Fg%5Ba-z%5D%2A%7Cintoleran%5Ba-z%5D%2A%7Cc%28%3F%3Ao%29%3Feliac%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%5B%D9%88%D9%81%5D%3F%28%3F%3A%D8%A7%D9%84%7C%D8%A8%D8%A7%D9%84%29%3F%28%3F%3A%D8%AD%D8%B3%D8%A7%D8%B3%D9%8A%D9%87%7C%D8%AD%D8%B3%D8%A7%D8%B3%7C%D8%A8%D8%AA%D8%AD%D8%B3%D8%B3%7C%D9%8A%D8%AA%D8%AD%D8%B3%D8%B3%7C%D9%85%D8%AA%D8%AD%D8%B3%D8%B3%7C%D8%B3%D9%8A%D9%84%D9%8A%D8%A7%D9%83%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const ALLERGY = /\b(?:all?er?g[a-z]*|intoleran[a-z]*|c(?:o)?eliac)\b|(?<!\p{L})[وف]?(?:ال|بال)?(?:حساسيه|حساس|بتحسس|بتتحسس|بيتحسس|يتحسس|تتحسس|اتحسس|متحسس|سيلياك|مسببات الحساسيه)(?!\p{L})/u;
const ALLERGEN_EN = "(?:sesame|tahini|nuts?|peanuts?|almonds?|walnuts?|dairy|milk|lactose|gluten|wheat|eggs?|fish|soya?)";
const ALLERGEN_AR = "(?:ال)?(?:سمسم|طحينه|مكسرات|لوز|جوز|فستق|صنوبر|كاجو|فول (?:ال)?سوداني|حليب|البان|لبن|لاكتوز|جبنه|غلوتين|جلوتين|قمح|بيض|سمك|صويا)";
// "Free of" an allergen: matches "nut free" and "خاليه من السمسم", rejects "sugar free".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Anut%7Cgluten%29%20free%5C%5Cb%7C%5C%5Cbfree%20%28%3F%3Aof%7Cfrom%29%20%28%3F%3Asesame%7Cnuts%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D8%AE%D8%A7%D9%84%D9%8A%7C%D8%AE%D8%A7%D9%84%D9%8A%D9%87%29%20%D9%85%D9%86%20%28%3F%3A%D8%A7%D9%84%D8%B3%D9%85%D8%B3%D9%85%7C%D8%A7%D9%84%D8%BA%D9%84%D9%88%D8%AA%D9%8A%D9%86%29&flags=u
const FREE_OF = new RegExp(`\\b${ALLERGEN_EN} free\\b|\\bfree (?:of|from) (?:any )?${ALLERGEN_EN}\\b|(?<!\\p{L})(?:خالي|خاليه|يخلو|تخلو) من ${ALLERGEN_AR}`, "u");
// Whether a dish holds an allergen: matches "does it contain sesame" and "فيها حليب", rejects "with sesame".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Acontains%3F%7Chas%7Chave%7Cis%20there%7Cany%29%5C%5Cb.%2A%5C%5Cb%28%3F%3Asesame%7Cmilk%7Cnuts%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D9%81%D9%8A%D9%87%7C%D9%81%D9%8A%D9%87%D8%A7%7C%D9%8A%D8%AD%D8%AA%D9%88%D9%8A%20%D8%B9%D9%84%D9%8A%29%20%28%3F%3A%D8%B3%D9%85%D8%B3%D9%85%7C%D8%AD%D9%84%D9%8A%D8%A8%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const CONTAINS = new RegExp(`\\b(?:contains?|containing|has|have|is there|are there|any)\\b.*\\b${ALLERGEN_EN}\\b|(?<!\\p{L})(?:فيه|فيها|في|يحتوي(?: علي)?|تحتوي(?: علي)?|بيحتوي(?: علي)?) ${ALLERGEN_AR}(?!\\p{L})`, "u");
// Asks outright whether some food holds a common allergen, recipe or not: matches "is there gluten in bread" and
// "الفلافل فيها سمسم", rejects "any tips for fish".
// https://regex101.com/?regex=%5E%28%3F%3Ais%20there%7Care%20there%7Cdoes%7Cdo%29%5C%5Cb.%2A%5C%5Cb%28%3F%3Agluten%7Csesame%7Cnuts%7Cpeanuts%7Clactose%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D9%81%D9%8A%D9%87%7C%D9%81%D9%8A%D9%87%D8%A7%7C%D9%81%D9%8A%29%20%28%3F%3A%D8%A7%D9%84%29%3F%28%3F%3A%D8%B3%D9%85%D8%B3%D9%85%7C%D9%85%D9%83%D8%B3%D8%B1%D8%A7%D8%AA%7C%D8%BA%D9%84%D9%88%D8%AA%D9%8A%D9%86%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const ALLERGEN_CHECK = /^(?:is there|are there|does|do)\b.*\b(?:gluten|sesame|nuts|peanuts|lactose)\b|(?<!\p{L})(?:فيه|فيها|في) (?:ال)?(?:سمسم|مكسرات|غلوتين|جلوتين|لاكتوز|فول (?:ال)?سوداني)(?!\p{L})/u;
// About food, so an allergy question with no recipe is answered here, not one about a medicine or a rash. Matches
// "food allergy" and "اكل", rejects "penicillin allergy".
// https://regex101.com/?regex=%5C%5Cb%28%3F%3Afood%7Ceat%7Cdish%7Cmeal%7Crecipe%7Csesame%7Cmilk%29%5C%5Cb%7C%28%3F%3C%21%5C%5Cp%7BL%7D%29%28%3F%3A%D8%A7%D9%83%D9%84%7C%D8%B7%D8%B9%D8%A7%D9%85%7C%D9%88%D8%AC%D8%A8%D9%87%7C%D9%88%D8%B5%D9%81%D9%87%29%28%3F%21%5C%5Cp%7BL%7D%29&flags=u
const ABOUT_FOOD = new RegExp(`\\b(?:food|eat|eating|dish|meal|recipe|${ALLERGEN_EN})\\b|(?<!\\p{L})[وف]?(?:ال|بال|لل)?(?:اكل|[يتا]اكل|اطعمي[هـ]?[ا]?|طعام|اكله|وجبه|وصفه|طبخه)(?!\\p{L})|${ALLERGEN_AR}`, "u");

// One word that is an allergen's name: matches "sesame" and "والسمسم", rejects "hummus".
// https://regex101.com/?regex=%5E%28%3F%3A%5B%D9%88%D8%A8%5D%29%3F%28%3F%3Asesame%7Cmilk%7C%28%3F%3A%D8%A7%D9%84%29%3F%D8%B3%D9%85%D8%B3%D9%85%29%24&flags=u
const ALLERGEN_WORD = new RegExp(`^(?:[وب])?(?:${ALLERGEN_EN}|${ALLERGEN_AR})$`, "u");

/** Words that name no food. What is left of a question after removing them is what it asks about. */
const FILLER = new Set(
  [
    "how", "many", "much", "what", "whats", "is", "are", "the", "a", "an", "in", "of", "on", "it", "its", "this", "that", "there", "does", "do", "has", "have", "with", "and", "or", "for", "to", "me", "tell", "i", "about", "amount", "exactly", "per", "serving", "plate", "one", "contain", "contains", "content", "value", "facts", "nutrition", "nutritional", "nutrients", "please", "also", "then", "so", "many", "total", "grams", "gram", "number", "count", "any", "my",
    "كم", "وكم", "قديش", "وقديش", "اديش", "قديه", "اديه", "شو", "ايش", "ما", "هي", "هو", "في", "فيه", "فيها", "من", "على", "علي", "عن", "مع", "هاي", "هذا", "هذه", "هل", "طيب", "و", "يا", "بدي", "اعرف", "كميه", "غرام", "غم", "جرام", "حراريه", "سعر", "حراري", "غذاييه", "قيمه", "القيمه", "القيم", "قيم", "الوصفه", "وصفه", "طبق", "صحن", "وجبه", "بالضبط", "تقريبا", "يعني", "كمان", "فيهم", "الها", "لها", "عدد", "نسبه",
  ],
);

/** The words of the question that may name a food. */
function namedThings(words: readonly string[]): string[] {
  const figureWords = Object.values(FIGURE_WORDS).flat();
  return words.filter((w) => w.length > 1 && !formsOf(w).some((f) => FILLER.has(f)) && !figureWords.some((wanted) => sameWord(w, wanted)));
}

export interface RecipeQuestion {
  allergy: boolean;
  /** Only a recipe question when a recipe is named: "does hummus contain sesame". */
  contains: boolean;
  figures: Figure[];
}

/** What a question asks of the recipes, or null when it asks nothing of them. */
export function readRecipeQuestion(question: string): RecipeQuestion | null {
  const text = plain(question);
  const words = tokensOf(question);
  const allergy = ALLERGY.test(text) || FREE_OF.test(text);
  const contains = !allergy && CONTAINS.test(text) && !HOW_TO.test(text);
  const figures = HOW_TO.test(text) && !QUANTITY.test(text) ? [] : figuresAsked(text, words);
  return allergy || contains || figures.length ? { allergy, contains, figures } : null;
}

// ---------- the answer ----------

export interface RecipeAnswer {
  mode: "answer" | "no_context";
  text: string;
  /** Recipes cited, in the order of their [n] markers. */
  recipes: { id: number; title: string }[];
}

const FIGURE_LABELS = { calories: "recipeCalories", protein: "recipeProtein", carbs: "recipeCarbs", fat: "recipeFat", fiber: "recipeFiber" } as const;

function valueOf(row: RecipeFactsRow, figure: Figure, lang: Lang): string {
  const nutrition = row.nutrition && typeof row.nutrition === "object" ? (row.nutrition as Record<string, unknown>) : {};
  return asLocalized(figure === "calories" ? row.cal : nutrition[figure])[lang].trim();
}

export interface RecipeAnswerInput {
  question: string;
  /** The previous user question, read only when this one names no food ("and the protein?"). */
  previous?: string;
  lang: Lang;
  rows: readonly RecipeFactsRow[];
  messages: ServerMessages["chat"];
  /** The reply already opens with an allergy warning that says when to call for help. */
  warned?: boolean;
}

/** The answer from the recipe rows, or null when the question is for the ordinary search after all. */
export function answerRecipeQuestion({ question, previous, lang, rows, messages: m, warned }: RecipeAnswerInput): RecipeAnswer | null {
  const asked = readRecipeQuestion(question);
  if (!asked) return null;
  const text = plain(question);
  const words = tokensOf(question);
  const isAllergy = asked.allergy || asked.contains;
  let { recipes, candidates } = matchRecipes(words, rows);

  if (!recipes.length && !candidates.length && previous && needsContext(question)) {
    const things = namedThings(words).filter((w) => !ALLERGY.test(w) && !ALLERGEN_WORD.test(w));
    const before = matchRecipes(tokensOf(previous), rows).recipes;
    if (things.length === 0 && before.length === 1) recipes = before;
  }

  if (asked.contains && !asked.figures.length && !recipes.length && !ALLERGEN_CHECK.test(text)) return null;

  const doubtful = recipes.filter((row) => !asked.allergy && addsAnotherFood(words, row));
  if (doubtful.length) {
    candidates = recipes;
    recipes = [];
  }

  const titles = (list: readonly RecipeFactsRow[]) => list.map((row) => titleOf(row)[lang]).join(lang === "ar" ? "، " : ", ");
  const decline = (reply: string): RecipeAnswer => ({ mode: "no_context", text: reply, recipes: [] });

  if (!recipes.length) {
    if (isAllergy) {
      const urgent = warned ? "" : `\n\n${m.recipeAllergyUrgent}`;
      if (candidates.length) return decline(`${m.recipeAllergyUnknown}\n\n${m.recipeAllergyWhich.replace("{titles}", titles(candidates))}${urgent}`);
      return ABOUT_FOOD.test(text) ? decline(`${m.recipeAllergyUnknown}\n\n${m.recipeAllergyNoRecipe}${urgent}`) : null;
    }
    // "nutrition tips", "foods with protein": only a question for one thing's figure is answered here.
    if (NEEDS.test(text) || !(QUANTITY.test(text) || FIGURE_OF.test(text))) return null;
    if (candidates.length) return decline(m.recipeWhich.replace("{titles}", titles(candidates)));
    if (!namedThings(words).length) return decline(m.recipeAskName);
    // "calories in a large burger meal": a figure for a dish the app does not have is not guessed.
    return decline(m.recipeNotFound);
  }

  const lines: string[] = [];
  if (isAllergy) lines.push(m.recipeAllergyUnknown, "");
  const recipeLines = (row: RecipeFactsRow, i: number): string[] => {
    const title = titleOf(row)[lang];
    const figures = asked.figures.map((figure) => `${title} — ${m[FIGURE_LABELS[figure]]}: ${valueOf(row, figure, lang) || m.recipeNotRecorded} [${i + 1}]`);
    if (!isAllergy) return figures;
    const ingredients = pickList(row.ingredients, lang);
    const heading = ingredients.length ? m.recipeIngredients : m.recipeNoIngredients;
    return [...figures, `${heading.replace("{title}", title)} [${i + 1}]`, ...ingredients.map((item) => `- ${item}`), ""];
  };
  lines.push(...recipes.flatMap(recipeLines));
  if (isAllergy) lines.push(m.recipeAllergyCheck, ...(warned ? [] : ["", m.recipeAllergyUrgent]));
  else lines.push("", m.recipeSource);
  lines.push("", `${m.recipeCaution} ${m.disclaimer}`);
  return { mode: "answer", text: lines.join("\n"), recipes: recipes.map((row) => ({ id: row.id, title: titleOf(row)[lang] })) };
}
