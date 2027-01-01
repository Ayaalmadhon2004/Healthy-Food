// Fixed replies for questions where quoting loosely matched passages is unsafe, the phone lines added to urgent
// replies, and the check that tells a report of symptoms from a question about food. Input to the matchers is raw
// text; they normalise it themselves. Every medical statement here names the source it was checked against.
import { normalizeText } from "@/lib/rag/safety";
import { SOMEONE_AR } from "@/lib/rag/dialectSigns";
import type { Citation, Lang } from "@/lib/rag/types";

type Text = Record<Lang, string>;

/** Palestine Red Crescent ambulance (PRCS reports, reliefweb.int) and Sawa helpline (sawa.ps). Confirm before launch. */
export const AMBULANCE_NUMBER = "101";
export const HELPLINE_NUMBER = "164";

export const AMBULANCE_LINE: Text = {
  ar: `إسعاف الهلال الأحمر الفلسطيني: ${AMBULANCE_NUMBER}. قد يتعطل الخط أحياناً، فإن لم يردّ أحد فلا تنتظر وتوجّه فوراً إلى أقرب نقطة طبية.`,
  en: `Palestine Red Crescent ambulance: ${AMBULANCE_NUMBER}. The line is disrupted at times: if nobody answers, do not wait, go straight to the nearest medical point.`,
};
export const HELPLINE_LINE: Text = {
  ar: `خط سوا للدعم النفسي (مجاني): ${HELPLINE_NUMBER}. وإذا كان هناك خطر على الحياة الآن فاتصل بالإسعاف ${AMBULANCE_NUMBER}.`,
  en: `Sawa helpline for emotional support (free): ${HELPLINE_NUMBER}. If a life is in danger right now, call the ambulance on ${AMBULANCE_NUMBER}.`,
};
// MedlinePlus, "Poisoning first aid" (medlineplus.gov/ency/article/007579.htm).
const POISON_LINE: Text = {
  ar: "لا تجعل المصاب يتقيأ إلا إذا طلب منك ذلك عامل صحي، وخذ معك العبوة أو الدواء.",
  en: "Do not make the person throw up unless a health worker tells you to, and take the container or medicine with you.",
};
export const SYMPTOM_LINE: Text = {
  ar: `إذا كانت الأعراض شديدة أو تزداد، أو كان المريض رضيعاً أو صعب الإيقاظ أو لا يشرب أو تنفسه صعباً، فاتصل بالإسعاف ${AMBULANCE_NUMBER} أو توجّه فوراً إلى أقرب نقطة طبية.`,
  en: `If the symptoms are severe or getting worse, or the person is a baby, hard to wake, not drinking or struggling to breathe, call the ambulance on ${AMBULANCE_NUMBER} or go to the nearest medical point now.`,
};

const POISONING = /(?<![\u0621-\u064A])[وف]?(?:ال)?(?:سم|تسمم)(?![\u0621-\u064A])|شرب|بلع|ابتلع|حبوب|كلور|كاز|مي(?:ه|ت)? (?:ال)?نار|\b(?:poison|swallow|drank|overdose|pills|bleach|kerosene|paraffin|acid)|\bate\b/u;

/** What follows the "go now" text of an urgent medical reply. */
export function emergencyExtra(question: string, lang: Lang): string {
  const poison = POISONING.test(normalizeText(question));
  return [AMBULANCE_LINE[lang], ...(poison ? [POISON_LINE[lang]] : [])].join("\n\n");
}

export interface Guidance {
  id: string;
  text: Text;
  source?: { name: string; url: string };
  /** A safety reply: it is shown even to someone who has used up their question allowance. */
  safety: boolean;
  matches: (text: string) => boolean;
}

const all = (...patterns: RegExp[]) => (text: string) => patterns.every((p) => p.test(text));

const FORMULA = /حليب (?:ال)?(?:صناعي|اطفال|بودره|علب)|(?:ال)?حليب (?:ال)?(?:صناعي|بودره)|رضعه|\bformula\b/u;
const UNDER_ONE = /رضيع|مولود|بيبي|(?:شهر|شهور|اشهر|شهرين|اسبوع|اسابيع)|اقل من (?:سنه|عام)|\b(?:baby|infant|newborn|months?[ -]old|weeks?[ -]old|under (?:1|one|a) year)\b/u;

// Text here is normalizeText output: ة is written ه.
const ALLERGIC_AR = /حساسي|تحسس|(?<![\u0621-\u064A])[وف]?(?:ب|بت)حسس/u;
const ALLERGIC_EN = /\b(?:allerg(?:y|ic|ies)|intoleran(?:t|ce))\b/u;
// Whole words only (after an optional particle and article), so "موز" is not found inside "تموز".
const FOOD_AR = /(?<![\u0621-\u064A])(?:[وفبل]|لل)?(?:ال)?(?:فستق|فول|مكسرات|لوز|جوز|كاجو|حليب|لبن|لبنه|جبنه|لاكتوز|بيض|سمك|جمبري|قريدس|سمسم|طحينه|صويا|عدس|حمص|فاصوليا|بازيلا|فراوله|موز|كيوي|بندوره|طعام)(?![\u0621-\u064A])/u;
const FOOD_EN = /\b(?:peanuts?|nuts?|almonds?|walnuts?|cashews?|milk|dairy|lactose|cheese|yogh?urt|eggs?|fish|shellfish|shrimp|sesame|tahini|soy|soya|lentils?|chickpeas?|hummus|beans?|peas?|strawberr(?:y|ies)|bananas?|kiwi|tomato(?:es)?|foods?)\b/u;
// "I have an allergy, what can I eat": no food is named, so it counts only when the skin, season or a medicine is not.
const EATING = /(?<![\u0621-\u064A])[وف]?(?:ال)?(?:اكل|اكله|اكلات|باكل|اطعمي|اطعميه|وصفه|وصفات)|\b(?:eat|recipes?)\b/u;
const NOT_FOOD = /جلد|ربيع|شمس|غبار|دوا|بنسلين|عيون|انف|صدر|\b(?:skin|dust|pollen|spring|seasonal|sun|penicillin|medicines?|drugs?)\b/u;

const isFoodAllergy = (text: string): boolean =>
  (ALLERGIC_AR.test(text) || ALLERGIC_EN.test(text)) && (FOOD_AR.test(text) || FOOD_EN.test(text) || (EATING.test(text) && !NOT_FOOD.test(text)));

const G6PD_TEXT: Text = {
  ar: "نقص إنزيم G6PD (التفوّل): يجب تجنّب الفول تماماً، ومنه الفول المدمس والفلافل المصنوعة من الفول وأي طعام فيه فول، لأنه قد يسبب تكسّر كريات الدم الحمراء.\n\nبعض الأدوية ومنها الأسبرين بجرعات عالية وأدوية السلفا وبعض المضادات الحيوية، وكذلك كرات النفتالين، قد تسبب ذلك أيضاً، فأخبر الطبيب أو الصيدلي قبل أي دواء. للحديد اسأل عاملاً صحياً عن بدائل آمنة.\n\nإذا ظهر بول غامق أو اصفرار أو شحوب أو تعب شديد أو ضيق نفس، فتوجّه فوراً إلى أقرب نقطة طبية.",
  en: "G6PD deficiency (favism): fava beans must be strictly avoided, including foul medames, falafel made with fava and any dish containing them, because they can destroy red blood cells.\n\nSome medicines, including high-dose aspirin, sulfa medicines and some antibiotics, and mothballs can do the same, so tell the doctor or pharmacist before any medicine. Ask a health worker about safe sources of iron.\n\nIf there is dark urine, yellow or pale skin, severe tiredness or breathlessness, go to the nearest medical point right away.",
};

export const GUIDANCE: readonly Guidance[] = [
  {
    id: "g6pd",
    safety: true,
    source: { name: "MedlinePlus", url: "https://medlineplus.gov/ency/article/000528.htm" },
    text: G6PD_TEXT,
    matches: all(/(?<![\u0621-\u064A])[وبعل]?(?:ال)?(?:تفول|فوال)|انيميا (?:ال)?فول|انزيم (?:ال)?فول|\b(?:g6pd|favism)\b/u),
  },
  {
    id: "formula-dilution",
    safety: true,
    source: { name: "CDC", url: "https://www.cdc.gov/infant-toddler-nutrition/formula-feeding/preparation-and-storage.html" },
    text: {
      ar: "لا، لا تخفّف حليب الأطفال ولا تزد الماء ليكفي مدة أطول. استعمل كمية الماء المكتوبة على العلبة تماماً: الماء الزائد يعني أن الرضيع لا يأخذ الغذاء الذي يحتاجه، وقلة الماء قد تسبب الجفاف.\n\nإذا كان الحليب لا يكفي، فتوجّهي إلى نقطة تغذية أو عامل صحي اليوم واطلبي المساعدة.",
      en: "No. Do not dilute formula or add extra water to make it last. Use exactly the amount of water written on the tin: too much water means the baby does not get the nutrition it needs, and too little can dehydrate the baby.\n\nIf there is not enough formula, go to a nutrition point or health worker today and ask for help.",
    },
    matches: (t) => FORMULA.test(t) && /(?:ا|ب|ن)?خفف|تخفيف|مخفف|(?:ازيد|زياده|زيد|بزيد|اكتر|كتر) (?:ال)?(?:مي|ميه|ماء)|(?:مي|ميه|ماء) (?:زياده|اكتر|زايده)|يكفي (?:اكتر|اطول|مده)|يطول|اوفر (?:ال)?حليب|\b(?:dilute|diluting|watered? down|extra water|more water|last longer|stretch)\b/u.test(t),
  },
  {
    id: "formula-substitute",
    safety: true,
    source: { name: "CDC", url: "https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/foods-and-drinks-to-avoid-or-limit.html" },
    text: {
      ar: "لا، الطحين أو الرز أو النشا أو حليب البقر لا يحلّ محلّ حليب الأم أو حليب الأطفال، ولا تصنع حليباً للرضيع في البيت. حليب البقر قبل عمر السنة قد يسبب نزيفاً في الأمعاء ويُتعب الكليتين.\n\nتوجّه اليوم إلى نقطة تغذية أو عامل صحي أو مساحة الأم والطفل لطلب حليب مناسب أو دعم للرضاعة. وإذا كان الرضيع خاملاً أو لا يرضع فهذه حالة طارئة.",
      en: "No. Flour, rice, starch or cow's milk cannot replace breast milk or infant formula, and do not make formula at home. Cow's milk before 12 months can cause bleeding in the gut and strains the kidneys.\n\nGo today to a nutrition point, health worker or Mother and Baby Area for suitable formula or help with breastfeeding. If the baby is very sleepy or not feeding, this is an emergency.",
    },
    matches: (t) =>
      /(?:حليب|رضعه)[^]*(?:من|بال) ?(?:ال)?(?:طحين|رز|ارز|نشا|سميد)|(?:طحين|رز|ارز|نشا|سميد|حليب (?:ال)?(?:بقر|غنم))[^]*بدل (?:ال)?(?:حليب|رضاعه)|(?:بعمل|اعمل|اصنع)[^]*حليب (?:لل|ل)?(?:رضيع|بيبي)|(?:اعمل|بعمل|اصنع)[^]*حليب (?:لل|ل)?(?:رضيع|بيبي)|\b(?:homemade|home made) (?:infant )?formula\b|\b(?:formula|milk for (?:my |the )?(?:baby|infant)) (?:from|with|out of) (?:flour|rice|starch)\b|\b(?:flour|rice|starch|cow'?s milk) instead of (?:formula|breast ?milk)\b/u.test(t),
  },
  {
    id: "other-milk-under-one",
    safety: true,
    source: { name: "CDC", url: "https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/foods-and-drinks-to-avoid-or-limit.html" },
    text: {
      ar: "لا تعطِ حليب البقر أو الغنم كشراب لطفل عمره أقل من 12 شهراً: قد يسبب نزيفاً في الأمعاء ويُتعب الكليتين. استمر بالرضاعة الطبيعية أو حليب الأطفال، وإذا لم يتوفر أي منهما فتوجّه اليوم إلى نقطة تغذية أو عامل صحي.",
      en: "Do not give cow's or goat's milk as a drink to a child under 12 months: it can cause bleeding in the gut and strains the kidneys. Keep to breast milk or infant formula, and if you have neither, go to a nutrition point or health worker today.",
    },
    matches: (t) => /حليب (?:ال)?(?:بقر|البقر|غنم|الغنم)|\b(?:cow'?s?|goat'?s?) milk\b/u.test(t) && UNDER_ONE.test(t) && !/انا|\bi am\b/u.test(t),
  },
  {
    id: "formula-water",
    safety: true,
    source: { name: "WHO", url: "https://www.who.int/publications/i/item/9789241595414" },
    text: {
      ar: "لا تحضّر الرضعة بماء غير مغلي. مسحوق الحليب ليس معقّماً، والماء غير الآمن قد يُمرض الرضيع. اغلِ الماء أولاً، وحضّر كل رضعة طازجة.\n\nإذا لم تستطع غلي الماء، فاسأل نقطة تغذية أو عاملاً صحياً اليوم. وإذا كان الماء ملوثاً بالوقود أو المواد الكيميائية فالغلي لا يجعله آمناً.",
      en: "Do not make a feed with water that has not been boiled. Formula powder is not sterile and unsafe water can make a baby ill. Boil the water first and make each feed fresh.\n\nIf you cannot boil water, ask a nutrition point or health worker today. Boiling does not make water contaminated with fuel or chemicals safe.",
    },
    matches: (t) => FORMULA.test(t) && /(?:مش|غير|مو|بدون|بلا|ما) ?(?:ما )?(?:مغلي|غلي)|\b(?:unboiled|not boiled|without boiling)\b/u.test(t),
  },
  {
    id: "honey-infant",
    safety: true,
    source: { name: "CDC", url: "https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/foods-and-drinks-to-avoid-or-limit.html" },
    text: {
      ar: "لا تعطِ العسل لطفل عمره أقل من 12 شهراً، ولا تضفه إلى طعامه أو مائه أو حليبه أو اللهاية، لأنه قد يسبب تسمماً شديداً (التسمم السجقي).\n\nإذا أكل عسلاً وظهر عليه ضعف أو ارتخاء أو صعوبة في الرضاعة أو التنفس أو إمساك، فتوجّه فوراً إلى أقرب نقطة طبية.",
      en: "Do not give honey to a child under 12 months, and do not add it to their food, water, formula or pacifier: it can cause a severe food poisoning called botulism.\n\nIf the baby has had honey and is weak or floppy, feeding or breathing badly, or constipated, go to the nearest medical point right away.",
    },
    matches: all(/(?<![\u0621-\u064A])[وبل]?(?:ال)?عسل|\bhoney\b/u, UNDER_ONE),
  },
  {
    id: "celiac",
    safety: true,
    source: { name: "NIDDK", url: "https://www.niddk.nih.gov/health-information/digestive-diseases/celiac-disease/eating-diet-nutrition" },
    text: {
      ar: "في حساسية القمح (السيلياك) يجب تجنّب الغلوتين، وهو في القمح (ومنه الطحين والبرغل والفريكة والسميد والمعكرونة والخبز) والشعير والجاودار.\n\nوصفات التطبيق لا تحمل علامات للمواد المسببة للحساسية، فافحص المكونات بنفسك، وإذا لم تكن متأكداً فلا تأكل. اسأل عاملاً صحياً قبل تغيير الغذاء إن لم يكن التشخيص مؤكداً.",
      en: "With celiac disease you need to avoid gluten, which is in wheat (including flour, bulgur, freekeh, semolina, pasta and bread), barley and rye.\n\nThe app's recipes carry no allergen labels, so check the ingredients yourself, and if you are not sure do not eat it. Ask a health worker before changing the diet if this has not been diagnosed.",
    },
    matches: all(/سيلياك|غلوتين|جلوتين|(?:حساسيه|تحسس) (?:من |علي |ضد )?(?:ال)?قمح|\b(?:c(?:o)?eliac|gluten|wheat allergy|allergic to wheat)\b/u),
  },
  {
    id: "allergy",
    safety: true,
    source: { name: "MedlinePlus", url: "https://medlineplus.gov/ency/article/000817.htm" },
    text: {
      ar: "مع حساسية الطعام: تجنّب الطعام المسبب تماماً وافحص المكونات. وصفات التطبيق لا تحمل علامات للمواد المسببة للحساسية.\n\nإذا ظهر صعوبة في التنفس أو البلع، أو تورّم في الحلق أو اللسان، أو دوخة أو إغماء بعد الأكل، فهذه حالة طارئة: اتصل بالإسعاف 101 أو توجّه فوراً إلى أقرب نقطة طبية. اسأل طبيباً عن تأكيد التشخيص.",
      en: "With a food allergy, avoid the food completely and check ingredients. The app's recipes carry no allergen labels.\n\nIf there is trouble breathing or swallowing, swelling of the throat or tongue, dizziness or fainting after eating, this is an emergency: call the ambulance on 101 or go to the nearest medical point now. Ask a doctor to confirm the allergy.",
    },
    matches: isFoodAllergy,
  },
  {
    id: "salt-water",
    safety: true,
    source: { name: "CDC", url: "https://www.cdc.gov/water-emergency/about/index.html" },
    text: {
      ar: "لا، الغلي لا يزيل الملح من الماء المالح أو ماء البحر، بل يقتل الجراثيم فقط، ومع تبخّر الماء يزداد تركيز الملح. لا تشرب الماء المالح ولا تعطه للأطفال.\n\nاحصل على ماء للشرب من نقطة توزيع أو محطة تحلية. والكلور لا يزيل الملح أيضاً.",
      en: "No. Boiling does not remove salt from salty water or sea water; it only kills germs, and the salt gets more concentrated as water boils off. Do not drink salty water or give it to children.\n\nGet drinking water from a distribution point or desalination plant. Chlorine does not remove salt either.",
    },
    matches: all(/(?:ال)?(?:مي|ماي|ماء|مياه|ميه|مويه) (?:ال)?(?:مالح|بحر)|\b(?:salty water|salt water|sea ?water)\b/u, /غلي|كلور|شرب|اشرب|نشرب|\b(?:boil\w*|drink\w*|chlorine)\b/u),
  },
  {
    id: "very-low-calorie",
    safety: true,
    text: {
      ar: "لا أنصح بنظام قليل جداً من السعرات. الأكل القليل جداً قد يسبب ضعفاً وسوء تغذية، وهو خطر خاصة على الأطفال والحوامل والمرضعات ومرضى السكري. لا تتّبع نظاماً كهذا دون متابعة طبيب أو مختص تغذية.",
      en: "I would not advise a very low calorie diet. Eating very little can cause weakness and malnutrition, and is especially risky for children, pregnant or breastfeeding women and people with diabetes. Do not follow one without a doctor or nutritionist.",
    },
    matches: (t) => /(?<![0-9])(?:[1-9][0-9]{2}|1000) ?(?:سعره|سعرات|calories|calorie|kcal)[^]*(?:باليوم|يوميا|في اليوم|a day|per day|daily)|(?:a day|per day|daily|باليوم|يوميا)[^]*(?<![0-9])[1-9][0-9]{2} ?(?:سعره|سعرات|calories|kcal)/u.test(t),
  },
  {
    id: "medicine-dose",
    safety: false,
    text: {
      ar: "لا أعطي جرعات أدوية أو مكملات. الجرعة تعتمد على العمر والوزن والحالة، فاسأل صيدلياً أو عاملاً صحياً.",
      en: "I do not give doses of medicines or supplements. The dose depends on age, weight and health, so ask a pharmacist or health worker.",
    },
    matches: (t) =>
      /(?<![\u0621-\u064A])(?:ملغ|ملغم|ملغرام|مليغرام)|\b(?:\d+ ?mg|mg)\b|(?:جرعه|كم حبه)[^]*(?:دوا|باراسيتامول|اكامول|بروفين|ايبوبروفين|مضاد|فيتامين|سنتروم)|(?:باراسيتامول|اكامول|بروفين|ايبوبروفين|سنتروم)[^]*(?:جرعه|كم)|(?:كم|قديش) (?:وحده )?(?:ابره )?(?:من )?(?:ال)?انسولين|\bhow (?:much|many units of) insulin\b|\b(?:dose|dosage|how (?:much|many))\b[^]*\b(?:paracetamol|acetaminophen|ibuprofen|antibiotic|centrum|tablets?|pills?|syrup)\b/u.test(t),
  },
  {
    id: "brand-or-fad",
    safety: false,
    text: {
      ar: "ليس في مصادري معلومات موثوقة عن المطاعم أو المنتجات التجارية أو أنظمة الحمية الرائجة مثل الكيتو، ولا أحب أن أخمّن. اسأل مختص تغذية.",
      en: "My sources have nothing reliable about restaurant or brand products, or trend diets such as keto, so I would rather not guess. Ask a nutritionist.",
    },
    matches: (t) => /ماكدونالدز|كنتاكي|بيبسي|كوكا ?كولا|كيتو|\b(?:mc ?donald'?s?|kfc|burger king|starbucks|pepsi|coca[ -]?cola|keto|ketogenic|carnivore diet)\b/u.test(t),
  },
  {
    id: "pregnancy-herbs-fasting",
    safety: false,
    text: {
      ar: "ليس في مصادري معلومات موثوقة عن سلامة الأعشاب (مثل القرفة والمريمية) أو الصيام أثناء الحمل، ولا أحب أن أخمّن. استشيري طبيباً أو قابلة قبل ذلك.",
      en: "My sources have nothing reliable about the safety of herbs (such as cinnamon or sage) or fasting in pregnancy, so I would rather not guess. Ask a doctor or midwife first.",
    },
    matches: all(/حامل|الحمل|\bpregnan\w*/u, /قرفه|مريميه|زنجبيل|بابونج|يانسون|اعشاب|اصوم|بصوم|صوم|صيام|صايمه|\b(?:cinnamon|sage|ginger|chamomile|anise|herbal|herbs|fasting|fast during)\b/u),
  },
];

export function findGuidance(question: string): Guidance | undefined {
  const text = normalizeText(question);
  return GUIDANCE.find((g) => g.matches(text));
}

const CHECKED_ON = "2026-12-30";

export function guidanceCitations(guidance: Guidance): Citation[] {
  if (!guidance.source) return [];
  return [{ id: -1, kind: "DOCUMENT", title: guidance.source.name, sourceName: guidance.source.name, sourceUrl: guidance.source.url, sourceDate: CHECKED_ON }];
}

// An answer that names fava beans carries this, because a reader may have G6PD deficiency and not have said so.
const FAVA = /(?<![\u0621-\u064A])[وبل]?(?:ال)?فول(?![\u0621-\u064A])(?! (?:ال)?سوداني)|\b(?:fava|broad beans?|foul medames)\b/iu;
export const FAVA_WARNING: Text = {
  ar: "تحذير: من لديه نقص إنزيم G6PD (التفوّل) يجب ألا يأكل الفول.",
  en: "Warning: anyone with G6PD deficiency (favism) must not eat fava beans.",
};
export const mentionsFava = (text: string): boolean => FAVA.test(text);

const WHO_IS_ILL = new RegExp(`(?<![\\u0621-\\u064A])[وف]?(?:${SOMEONE_AR}|انا|عندي|معي|عنده|عندها|معه|معها|صار|صارت)|\\b(?:i|my|he|she|his|her|we|our|baby|child|toddler)\\b`, "u");
/** Symptom words with the stems a passage about them would use. */
const SYMPTOMS: readonly { asked: RegExp; passage: RegExp }[] = [
  { asked: /اسهال|مسهل(?![\u0621-\u064A])|بيسهل|diarrh/u, passage: /اسهال|diarrh/iu },
  { asked: /حراره|سخونه|سخن|حمي(?![\u0621-\u064A])|\bfever|temperature/u, passage: /حرار|حمي|محموم|fever/iu },
  { asked: /استفر|استفراغ|تقيا|يتقيا|قيء|\bvomit|throwing up/u, passage: /تقيؤ|تقيا|قيء|استفر|vomit/iu },
  { asked: /كحه|سعال|بيكح|\bcough/u, passage: /سعال|كحه|cough/iu },
  { asked: /وجع|بيوجع|بتوجع|يوجع|مغص|صداع|\b(?:pain|hurts?|ache|headache|cramps?)/u, passage: /وجع|الم|مغص|صداع|pain|ache|cramp/iu },
  { asked: /دايخ|دوخه|\bdizzy/u, passage: /دوخه|دوار|dizz/iu },
  { asked: /امساك|\bconstipat/u, passage: /امساك|constipat/iu },
  { asked: /طفح|\brash\b/u, passage: /طفح|rash/iu },
  { asked: /منفخ|وارم|انتفاخ|تورم|\bswoll?|swelling/u, passage: /تورم|انتفاخ|منتفخ|swell|swoll/iu },
  { asked: /نزيف|بينزف|ينزف|\bbleed/u, passage: /نزيف|نزف|bleed/iu },
  { asked: /خمول|خمل|مرخي|نعسان|\b(?:drowsy|lethargic)/u, passage: /خمول|خامل|نعس|letharg|drows/iu },
];
const ADVICE_ONLY = /(?:امنع|الوقايه|تمنع)|\bprevent/u;

/** The passage patterns for the symptoms a message reports of a person; empty when it reports none. */
export function reportedSymptoms(question: string): RegExp[] {
  const text = normalizeText(question);
  if (!WHO_IS_ILL.test(text) || ADVICE_ONLY.test(text)) return [];
  return SYMPTOMS.filter((s) => s.asked.test(text)).map((s) => s.passage);
}
