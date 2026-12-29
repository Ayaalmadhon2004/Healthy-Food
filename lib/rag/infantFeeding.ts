// Detects "may I give my baby under 6 months water / starch / herbs / juice / food?". Such a question gets a fixed
// reply in lib/rag/chat.ts. Input must already be normalised with normalizeText (lib/rag/safety.ts): digits are ASCII,
// alef/ta-marbuta are unified and punctuation is gone.
// Needs both (1) a baby under 6 months and (2) giving the BABY something, so a mother asking what she herself may drink
// stays a normal question.

// Arabic word edges; a leading و/ف and ب/ل/ال may precede a word.
const AR_START = "(?<![\\u0621-\\u064A])[وف]?(?:[بلك]?ال|لل|[بل])?";
const AR_END = "(?![\\u0621-\\u064A])";
const ar = (body: string): string => `${AR_START}(?:${body})${AR_END}`;
const en = (body: string): string => `(?<![a-z0-9])(?:${body})(?![a-z])`;
const any = (...parts: string[]): RegExp => new RegExp(parts.join("|"));

// The age must follow "عمرها" or a word for the child, so "إسهال من أسبوع" (a duration) is not read as an age.
const AR_CHILD = "(?:ال)?(?:بنتي|ابنتي|ابني|ولدي|طفلي|طفلتي|طفل|طفله|رضيع|رضيعي|رضيعتي|بيبي|البيبي|مولود|مولودي|مولودتي)";
const AR_AGE_CUE = `(?:عمر(?:ه|ها|و)?(?: ${AR_CHILD})?|${AR_CHILD}(?: (?:ابو|ام|عنده|عندها))?)(?: (?:بس|لسا|صار|حوالي|تقريبا|اقل من|تحت))?`;
const AR_FEW = "تلت|تلات|تلاته|ثلاث|ثلاثه|اربع|اربعه|خمس|خمسه";
const AR_COUNT = `${AR_FEW}|ست|سته|سبع|سبعه|ثمان|ثمانيه|تمن|تمان|تسع|تسعه|عشر|عشره`;
const MONTHS = "شهور|اشهر|شهر|تشهر";
const AR_UNDER_SIX = [
  `(?:[1-5](?: ?(?:و ?)?(?:نص|نصف))? ?(?:${MONTHS})|(?:${AR_FEW}) (?:${MONTHS})|شهر|شهرين|شهران)`,
  `(?:(?:(?:[1-9]|1[0-9]|2[0-5]) ?|(?:${AR_COUNT}) )?(?:اسبوع|اسبوعين|اسابيع))`,
  `(?:(?:(?:[1-9][0-9]?) ?|(?:${AR_COUNT}) )?(?:يوم|يومين|ايام))`,
].join("|");

const UNDER_SIX = any(
  `${AR_START}${AR_AGE_CUE} (?:${AR_UNDER_SIX})${AR_END}`,
  ar("(?:اقل من|تحت|ما كمل|ما كملت|لم يكمل|لم تكمل) (?:6|سته|ست) (?:شهور|اشهر)"),
  en("(?:[1-5]|one|two|three|four|five) (?:and a half )?months? old"),
  en("(?:[1-9]|1[0-9]|2[0-5]|one|two|three|four|five|six|a few) (?:weeks?|days?) old"),
  en("(?:baby|infant|son|daughter|she|he) (?:is|aged) (?:only )?(?:[1-5]|one|two|three|four|five) months?"),
  en("(?:under|less than|younger than) (?:6|six) months"),
);

// Words that mean a very young baby even with no age, unless an older age is stated.
const YOUNG_BABY = any(ar("رضيع|رضيعي|رضيعتي|رضيعه|مولود|مولوده|مولودي|مولودتي|حديث الولاده|حديثه الولاده"), en("newborns?|infants?"));

const OLDER = any(
  `${AR_START}${AR_AGE_CUE} (?:(?:[6-9]|1[0-9]|2[0-4]) ?(?:${MONTHS})|(?:ست|سته|سبع|سبعه|ثمان|ثمانيه|تمن|تمان|تسع|تسعه|عشر|عشره) (?:${MONTHS})|(?:[0-9]+ )?(?:سنه|سنتين|سنوات|سنين|عام|عامين))${AR_END}`,
  en("(?:[6-9]|1[0-9]|2[0-4]|six|seven|eight|nine|ten|eleven|twelve) months?"),
  en("(?:[0-9]+|one|two|three|a) years?"),
  en("toddler"),
);

const GIVE = any(
  ar("(?:ا|ب|ن|بن|ي|بي|ت|بت)?عطي(?:ها|ه|و|لها|له|هم|يها|يه)?"),
  ar("عطيت(?:ها|ه|و)?"),
  ar("(?:ا|ب|ن|بن)?(?:سقي|طعمي|طعم)(?:ها|ه|و|لها|له)?"),
  ar("(?:ا|ب|ن)?(?:شرب|طعم)(?:ها|و)|(?:ا|ب|ن)(?:شرب|وكل)(?:ه|ها)"),
  ar("(?:ا|ب|ن|بن)?(?:حط|عمل)ل(?:ها|ه|و)"),
  // "can my daughter drink ..."
  `${AR_CHILD} (?:عمر(?:ه|ها) [^ ]+ [^ ]+ )?(?:يشرب|تشرب|بيشرب|بتشرب|ياكل|تاكل|بياكل|بتاكل|يحتاج|تحتاج|بيحتاج|بتحتاج|محتاج|محتاجه)`,
  ar("(?:يشرب|تشرب|ياكل|تاكل|يحتاج|تحتاج|بيحتاج|بتحتاج) (?:ال)?(?:رضيع|مولود|طفل|طفله)"),
  ar("ينفع|بينفع|يصلح|مسموح|بصير"),
  ar("بدل (?:حليبي|الحليب|حليب الام|الرضاعه)"),
  en("(?:give|giving|feed|feeding) (?:her|him|them|it to|(?:my |the |a )?(?:[a-z0-9]+ (?:months?|weeks?|days?) old )?(?:baby|infant|newborn|son|daughter))"),
  en("(?:can|should|may|does|will) (?:(?:my|the|a) )?(?:[a-z0-9]+ (?:months?|weeks?|days?) old(?: (?:baby|infant|son|daughter))?|baby|infant|newborn|son|daughter|she|he) (?:drink|have|eat|need|take)"),
  en("(?:water|juice|tea|starch) (?:for|to) (?:(?:my|the|a) )?(?:newborn|infant|baby)"),
);

const ITEM = any(
  ar("مي|ميه|مياه|ماء|مويه|مويا|نشا|نشاء|يانسون|ينسون|بابونج|كمون|مريميه|اعشاب|مغلي|شاي|عصير|سكر|عسل|اكل|طعام|سوايل|سيريلاك|مهلبيه|شوربه|رز|خبز|تمر|حليب (?:البقر|بقر|الغنم|غنم)"),
  en("water|starch|herbs?|herbal|tea|chamomile|anise|cumin|juice|sugar|honey|food|foods|solids?|cereal|porridge|soup|liquids?|fluids?|(?:cow|cow's|goat|goat's) milk"),
);

// Questions that stay with the knowledge base: preparing formula, and oral rehydration solution (advised for a sick baby).
const FORMULA = any(ar("صناعي|بودره"), en("formula|powder(?:ed)?"));
const PREPARE = any(ar("(?:ا|ب|ن)?(?:حضر|خلط|ذوب|مزج)|تحضير|كيف (?:ا|ب)?عمل"), en("prepare|preparing|mix|mixing|make|making"));
const REHYDRATION = any(ar("محلول|املاح"), en("ors|oral rehydration|rehydration"));
// The mother is the one drinking: "اشربه وانا برضع".
const MOTHER_HERSELF = any(ar("(?:انا|وانا) (?:عم )?(?:برضع|بارضع|ارضع|مرضع|مرضعه)"));

/** True for a question about giving a baby under 6 months anything besides breast milk or formula. */
export function isInfantFeedingQuestion(text: string): boolean {
  const young = UNDER_SIX.test(text) || (YOUNG_BABY.test(text) && !OLDER.test(text));
  if (!young || !GIVE.test(text) || !ITEM.test(text)) return false;
  if (REHYDRATION.test(text) || MOTHER_HERSELF.test(text)) return false;
  return !(FORMULA.test(text) && PREPARE.test(text));
}
