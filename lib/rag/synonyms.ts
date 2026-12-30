// A small, reviewed table that maps colloquial Gaza/Levantine Arabic and informal English to the words the curated
// documents (data/knowledge) really use, so "الأكل المبرّد تعفّن، أرميه؟" can meet "تلف ... تخلّص ... بدون كهرباء".
// Rules of the table:
//  - Query side only. The stored text is never rewritten, and a match through a synonym counts less than a match on
//    the word the visitor typed (see SYNONYM_WEIGHT in memoryIndex.ts).
//  - Same meaning only: spelling, plural, gender and dialect variants of the SAME word. A symptom is never mapped to a
//    different symptom or to a condition (no مغص -> اسهال, no نحيف -> سوء التغذية), and a word with a second common
//    meaning is left out or made conditional (`whenAny`).
//  - Every rule carries a reason and a worked example; tests/rag-synonyms.test.js checks both.
//
// Deliberately NOT mapped (each would change the medical meaning or match something else):
//  - مغص, بطنه بتوجعه: cramps are not diarrhoea.
//  - نحيف, ضعيف, هزيل: thin is a sign, not the diagnosis "سوء التغذية".
//  - مسهل: in standard Arabic it means a laxative (a drug); only the colloquial مسهول is mapped.
//  - سكر alone: sugar or diabetes; see the conditional rule below.
//  - ضو: light or electricity; قطع: cut or cut-off; براد: also a tea pot (it is a TARGET here, never a source).
import { normalizeArabic, stripArabicArticle } from "@/lib/rag/normalize";

export interface SynonymRule {
  /** Colloquial words or short phrases (space separated), written naturally; they are normalised when the table loads. */
  readonly from: readonly string[];
  /** The words the documents use. Same meaning as `from`, never a different symptom. */
  readonly to: readonly string[];
  /** Why this is safe: what the colloquial word means and which document word it meets. */
  readonly reason: string;
  /** A question that must expand to every word of `to` (checked by the tests). */
  readonly example: string;
  /** Only applies when one of these words is also in the question (for words with a second meaning). */
  readonly whenAny?: readonly string[];
  /** Never applies when one of these words is in the question. */
  readonly unlessAny?: readonly string[];
}

const WATER_WORDS = ["مي", "المي", "للمي", "ماي", "الماي", "ميه", "المية", "ماء", "الماء", "مياه", "المياه"] as const;

/** A child, as parents here write it; some rules only apply next to one. */
const CHILD_WORDS = ["ابني", "ابنتي", "بنتي", "ولدي", "طفلي", "طفلتي", "طفل", "الطفل", "الولد", "البنت", "البيبي", "kid", "child", "baby", "son", "daughter"] as const;

const FOOD_CAN_WORDS = ["تونة", "التونة", "تونا", "سردين", "السردين", "معلبات", "المعلبات", "فول", "الفول", "لحمة", "أكلها", "آكلها", "بآكلها", "باكلها"] as const;

/** Repairing an appliance is not a food-safety question, so fridge and "broken" words stay unexpanded next to these. */
const REPAIR_WORDS = ["أصلح", "نصلح", "أصلحها", "تصليح", "إصلاح", "fix", "repair"] as const;

export const SYNONYM_RULES: readonly SynonymRule[] = [
  // --- A child's fever ---
  {
    from: ["دوا الحرارة", "دوا للحرارة", "دوا حرارة", "دواء الحرارة", "خافض حرارة", "خافض الحرارة"],
    to: ["خافض", "حمى", "محموم", "دواء"],
    reason: "Fever medicine: حرارة alone is also the temperature of food, so the medicine phrase names the fever document's words.",
    example: "دوا الحرارة",
  },
  {
    from: ["حرارته", "حرارتها", "مسخن", "مسخنة", "سخونة", "سخونه"],
    to: ["حمى", "حرارة", "محموم"],
    whenAny: CHILD_WORDS,
    reason: "A child running a temperature: حرارته / سخونة is what the fever document calls الحمى. Only next to a child word.",
    example: "ابني حرارته عالية",
  },
  // --- Food safety ---
  {
    from: ["تعفن", "تعفنت", "متعفن", "متعفنة", "معفن", "فسد", "فسدت", "فاسد", "فاسدة", "خربان", "خربانة", "بايت", "بايتة"],
    to: ["تلف", "تالفة"],
    unlessAny: REPAIR_WORDS,
    reason: "Spoiled food. The document says التلف / الأطعمة التالفة and tells the reader to discard it.",
    example: "الأكل المبرّد تعفّن",
  },
  {
    from: ["ثلاجة", "مبرد", "مبردة", "مبردات"],
    to: ["براد", "تبريد"],
    unlessAny: REPAIR_WORDS,
    reason: "Refrigerator and refrigerated. The documents call the fridge البراد and the cold chain التبريد; ثلاجة (Gaza: تلاجة) never appears.",
    example: "الأكل المبرّد",
  },
  {
    from: ["تلاجة"],
    to: ["براد", "تبريد", "ثلاجة"],
    unlessAny: REPAIR_WORDS,
    reason: "Gaza pronunciation of ثلاجة, the spelling the insulin document uses; also the البراد and التبريد of the others.",
    example: "ما في تلاجة",
  },
  {
    from: ["أرمي", "نرمي", "أرميه", "أرميها", "ارميهم", "نرميه", "نرميها", "ترميه", "برميه", "برميها", "رميه", "رميها", "أتخلص", "نتخلص"],
    to: ["تخلص", "تتخلص"],
    reason: "Throw it away. The document says تخلّص منه (when in doubt, throw it out); these are the dialect verb forms.",
    example: "أرميه؟",
  },
  {
    from: ["لحمة", "لحمه"],
    to: ["لحم"],
    reason: "Gaza colloquial لحمة is the meat the document calls اللحم (same noun, ta-marbuta form).",
    example: "اللحمة ضلت",
  },
  {
    from: ["ضل", "بتضل", "بيضل", "تضل", "ضلت", "ضلو", "ظلت", "بقي"],
    to: ["بقيت"],
    reason: "Stayed/remained: the document counts how long food has stayed (إذا بقيت 4 ساعات) without power.",
    example: "اللحمة ضلت بدون كهربا",
  },
  {
    from: ["كهربا"],
    to: ["كهرباء"],
    reason: "Gaza colloquial spelling of كهرباء, the word used by the documents.",
    example: "الكهربا قطعت",
  },
  {
    from: ["علبة"],
    to: ["علب"],
    reason: "Singular of العلب, the form the document uses for cans.",
    example: "علبة التونة",
  },
  {
    from: ["منفوخ", "منفوخة", "منفوخات", "منتفخ"],
    to: ["منتفخة", "تالفة"],
    whenAny: FOOD_CAN_WORDS,
    reason: "Bulging can: the document lists المنتفخة next to التالفة among the cans to discard. Only next to a food or eating word.",
    example: "علبة التونة منفوخة",
  },
  {
    from: ["منفوخ", "منفوخة", "منفوخات", "منتفخ"],
    to: ["منتفخة"],
    reason: "Bulging/swollen: dialect and gender variants of المنتفخة.",
    example: "الكيس منفوخ",
  },
  {
    from: ["رز", "ورز", "الرز", "والرز", "بالرز", "للرز"],
    to: ["أرز"],
    reason: "Gaza colloquial رز is the rice the recipes and documents call الأرز; the joined forms are listed because a two-letter word keeps its article.",
    example: "ما عندي الا عدس ورز",
  },
  {
    from: ["وعدس"],
    to: ["عدس"],
    reason: "And lentils, written as one word; there is no stemmer, so the joined form never meets the ingredient عدس.",
    example: "رز وعدس",
  },
  {
    from: ["تونة", "تونا", "سردين", "معلب", "معلبة"],
    to: ["علب", "معلبات"],
    reason: "Tuna and sardines are sold in cans here, and the documents speak of العلب / المعلبات.",
    example: "علبة التونة",
  },
  {
    from: ["fridge"],
    to: ["refrigerator", "refrigerated"],
    unlessAny: REPAIR_WORDS,
    reason: "Same appliance as the refrigerator / refrigerated of the insulin document.",
    example: "insulin without a fridge",
  },
  // --- Spoilage, contaminated water, small injuries, a child's weight ---
  {
    from: ["ريحة", "ريحه", "ريحته", "ريحتها", "حامض", "حامضة", "محمض"],
    to: ["رائحة", "برائحة", "تالفة"],
    reason: "Smell or sourness: the food-safety tips say رائحة غريبة / رائحة عفن.",
    example: "ريحته مش منيحة",
  },
  {
    from: ["عفن", "عفنة"],
    to: ["تلف", "تالفة", "رائحة"],
    reason: "Mould: spoiled food; the flour tip says رائحة عفن.",
    example: "ريحته عفنة",
  },
  {
    from: ["خبز", "الخبز"],
    to: ["خبزا", "متعفنا", "تأكل"],
    whenAny: ["عفن", "معفن", "متعفن"],
    reason: "Mouldy bread: the tip has the accusative خبزاً متعفناً.",
    example: "الخبز عليه عفن",
  },
  {
    from: ["طول الليل", "بايت من امبارح"],
    to: ["التالي", "تحتفظ", "الأرز", "الطعام", "المطبوخ"],
    whenAny: ["رز", "الرز", "أرز", "لحمة", "لحم", "بيض", "طبيخ", "طبخ", "طبخت", "أكل"],
    reason: "Left all night: the food tip says not to keep rice, meat or eggs إلى اليوم التالي.",
    example: "الرز ضل برا طول الليل",
  },
  {
    from: ["all night"],
    to: ["overnight"],
    reason: "Same period of time; the food tip says overnight.",
    example: "the rice sat out all night",
  },
  {
    from: ["sour", "smells", "smelly"],
    to: ["smell"],
    reason: "A food that smells off: the tips say strange smell.",
    example: "the beans smell sour",
  },
  {
    from: ["بحر", "البحر"],
    to: ["مالح"],
    whenAny: WATER_WORDS,
    reason: "Sea water is salty water; the water tip says الماء المالح is for washing only.",
    example: "مي البحر",
  },
  {
    from: ["sea", "seawater"],
    to: ["salty"],
    reason: "Sea water is salty water; the water tip says salty water is for washing only.",
    example: "water from the sea",
  },
  {
    from: ["بنزين", "سولار", "مازوت"],
    to: ["وقود"],
    reason: "Petrol and diesel are fuel; the boiling document says boiling does not make fuel-contaminated water safe.",
    example: "المي فيها بنزين",
  },
  {
    from: ["petrol", "gasoline", "diesel"],
    to: ["fuel"],
    reason: "Petrol and diesel are fuel, the word of the boiling document.",
    example: "water smells of petrol",
  },
  {
    from: ["مجاري"],
    to: ["مجهول"],
    whenAny: WATER_WORDS,
    reason: "Water smelling of sewage is water of unknown safety; the tip says مجهول المصدر is for washing only.",
    example: "المي ريحتها مجاري",
  },
  {
    from: ["حرق", "حرقت", "انحرق", "انحرقت"],
    to: ["حروق"],
    reason: "A burn: the wound tip speaks of الحروق.",
    example: "حرقت ايده",
  },
  {
    from: ["عضه", "عضة"],
    to: ["عضات"],
    reason: "A bite: the wound tip says عضّات الحيوانات.",
    example: "عضه كلب",
  },
  {
    from: ["نحيف", "نحيفة", "نحفان", "نحفانة", "نحف"],
    to: ["محيط", "ذراع", "muac"],
    whenAny: CHILD_WORDS,
    reason: "A thin child: not a diagnosis, only the way to check one, the arm measurement (MUAC).",
    example: "ابني نحيف",
  },
  {
    from: ["skinny", "thin"],
    to: ["muac", "arm", "circumference"],
    whenAny: CHILD_WORDS,
    reason: "A thin child: not a diagnosis, only the way to check one, the arm measurement (MUAC).",
    example: "my kid is skinny",
  },
  {
    from: ["وزنه", "وزنها"],
    to: ["محيط", "ذراع", "الشهية"],
    whenAny: CHILD_WORDS,
    reason: "A child's weight: checked with the arm measurement; the warning-signs tip also names loss of appetite.",
    example: "ابني نزل وزنه",
  },
  {
    from: ["يعرق", "بيعرق", "بتعرق"],
    to: ["التعرق"],
    reason: "Sweating: the diabetes tip lists التعرق among the low-sugar signs.",
    example: "صار يعرق",
  },
  {
    from: ["يرجف", "بيرجف", "ترجف", "بترجف"],
    to: ["الرجفة"],
    reason: "Shaking: the diabetes tip lists الرجفة among the low-sugar signs.",
    example: "صار يرجف",
  },
  {
    from: ["مش مركز", "مش مركزة", "ملخبط"],
    to: ["الارتباك"],
    reason: "Confused: the diabetes tip lists الارتباك among the low-sugar signs.",
    example: "صار مش مركز",
  },
  {
    from: ["يستفرغ", "ويستفرغ", "وبيستفرغ", "بيستفرغ", "تستفرغ", "بتستفرغ", "استفراغ", "ترجيع"],
    to: ["قيء"],
    reason: "Vomiting, the same symptom; the documents say قيء.",
    example: "الولد بيستفرغ",
  },
  {
    from: ["يسهل", "ويسهل", "بيسهل", "وبيسهل", "تسهل", "بتسهل"],
    to: ["اسهال"],
    whenAny: CHILD_WORDS,
    reason: "Having diarrhoea. Without a child word يسهل also means it makes easy.",
    example: "ابني بيسهل",
  },
  {
    from: ["مي", "المي", "ماي", "الماي", "ميه"],
    to: ["ماء", "مياه", "سوائل"],
    whenAny: ["اسهال", "الاسهال"],
    reason: "Water asked about during diarrhoea is about fluids for the sick person, the word of the diarrhoea documents.",
    example: "عنده اسهال وكم بعطيه مي",
  },
  {
    from: ["حليبي"],
    to: ["حليبك", "الحليب", "حليب", "بقلة", "قلة", "قليلا", "زيادته"],
    reason: "My milk: the breastfeeding tip addresses the mother as حليبك and speaks of قلة الحليب.",
    example: "حليبي قليل",
  },
  {
    from: ["حليب كفاية", "حليب كافي"],
    to: ["حليبك", "قليلا", "قلة"],
    reason: "Not enough milk: the breast milk documents say قلة حليب and حليبك قليلاً.",
    example: "ما عندي حليب كفاية",
  },
  // --- Water ---
  {
    from: ["ماي", "ميه", "مي", "المي", "والمي", "بالمي", "للمي"],
    to: ["ماء", "مياه"],
    reason: "Dialect spellings of water (مي, ماي, ميه). المي is listed on its own because the article is not stripped from a two-letter word. ماي is also the month May, but a question that means the month matches nothing else.",
    example: "الماي عكرة",
  },
  {
    from: ["عالمي", "عالماي"],
    to: ["ماء", "مياه"],
    whenAny: ["كلور", "بحط", "أحط", "نحط"],
    reason: "Spoken على المي written as one word (on the water). Alone, عالمي means global, so it needs chlorine or a verb of adding.",
    example: "كم نقطة كلور بحط عالمي",
  },
  {
    from: ["نضيف", "نضيفة", "نضيفين"],
    to: ["نظيف", "نظيفة"],
    reason: "Levantine ض for ظ: the same word as نظيف (clean), which the water and hand-hygiene documents use.",
    example: "ماي نضيفة",
  },
  {
    from: ["أخزن", "نخزن", "بخزن", "بنخزن"],
    to: ["تخزين"],
    reason: "I/we store: verb forms of التخزين, the noun the storage documents use.",
    example: "وين أخزن المي",
  },
  {
    from: ["أعقم", "نعقم", "بعقم", "بنعقم", "أعقمها", "نعقمها", "بعقمها"],
    to: ["تعقيم"],
    reason: "I/we sterilise: verb forms of التعقيم, the noun the documents use. Bare عقم is left out (it also means infertility).",
    example: "كيف اعقم المي",
  },
  {
    from: ["بغلي", "نغلي", "بنغلي", "بغليها", "نغليها", "بنغليها", "غليها", "غليه", "أغليها", "اغليه"],
    to: ["غلي", "اغل", "غليان"],
    reason: "Boil: prefixed or object-suffixed verb forms of الغلي / اغلِ / غليان in the water documents.",
    example: "كم بغلي الماي",
  },
  {
    from: ["أغلي"],
    to: ["غلي", "غليان"],
    whenAny: ["مي", "المي", "ماي", "الماي", "ميه", "المية", "ماء", "الماء", "مياه", "المياه"],
    reason: "I boil. Normalised, أغلي also spells أغلى (more expensive), so it only expands next to a word for water.",
    example: "قديش لازم أغلي المي",
  },
  {
    from: ["عكر"],
    to: ["عكرا"],
    reason: "Cloudy water: the document has the accusative form عكرًا.",
    example: "الماي عكر",
  },
  {
    from: ["عكرة"],
    to: ["عكرا", "عكر"],
    reason: "Cloudy water: the document has the accusative form عكرًا (إذا كان الماء عكرًا).",
    example: "الماي عكرة",
  },
  {
    from: ["نقطة"],
    to: ["نقاط", "نقطتان"],
    whenAny: ["كلور", "الكلور"],
    reason: "Drop: the chlorine document counts نقطتان and 10 نقاط. Only next to chlorine, since نقطة is also a health point.",
    example: "كم نقطة كلور",
  },
  {
    from: ["كم", "قديش", "اديش"],
    to: ["نقاط", "نقطتان"],
    whenAny: ["كلور", "الكلور"],
    reason: "Asking how much chlorine: the chlorine document states the amounts as نقطتان and 10 نقاط.",
    example: "قديش كلور",
  },
  {
    from: ["how much", "how many"],
    to: ["drops", "litre"],
    whenAny: ["bleach", "chlorine"],
    reason: "Asking the amount of bleach: the chlorine document states it as drops per litre.",
    example: "how much bleach",
  },
  {
    from: ["ما في غاز", "مافي غاز", "ما فيش غاز", "فش غاز", "بدون غاز", "بلا غاز"],
    to: ["تعذر", "كلور"],
    whenAny: WATER_WORDS,
    reason: "No cooking gas next to a water question means the water cannot be boiled; the chlorine document opens with إذا تعذّر الغلي.",
    example: "ما في غاز للمي",
  },
  {
    from: ["no gas", "without gas", "cannot boil", "cant boil"],
    to: ["chlorine", "bleach"],
    whenAny: ["water"],
    reason: "No way to boil water: the chlorine document is the one for when you cannot boil.",
    example: "no gas to boil water",
  },
  {
    from: ["اعطي", "نعطي", "اعطيه", "نعطيه", "اعطيها", "نعطيها", "بعطيه", "بنعطيه"],
    to: ["اعطاء"],
    whenAny: WATER_WORDS,
    reason: "I/we give: verb forms of الإعطاء, as in دون إعطاء ماء in the breastfeeding documents.",
    example: "نعطيه مي",
  },
  // --- Time and places ---
  {
    from: ["شهور"],
    to: ["أشهر"],
    reason: "The other plural of شهر (month); the infant-feeding documents count in أشهر.",
    example: "من كم شهور",
  },
  {
    from: ["تكية", "تكايا", "تكيات"],
    to: ["مطبخ", "مطابخ"],
    reason: "Gaza تكية is a community kitchen handing out cooked meals, the app's مطبخ; تكيات are the same places.",
    example: "وين أقرب تكية",
  },
  // --- People ---
  {
    from: ["بيبي", "بيبه", "بيبيه"],
    to: ["رضيع"],
    reason: "Baby. In the documents the baby is الرضيع, the child under the age of exclusive breastfeeding.",
    example: "البيبي ما بيرضع",
  },
  {
    from: ["ابني", "ابنتي", "بنتي", "ولدي", "ولد", "بنت", "ابنك", "ابنتك", "بنتك", "صغيري", "صغيرتي", "طفلي", "طفلتي"],
    to: ["طفل", "اطفال"],
    reason: "My son/daughter/child. The documents speak of الطفل and الأطفال; the possessive and dialect forms never meet them.",
    example: "ابني نحيف",
  },
  {
    from: ["اولادي", "عيالي", "اطفالي", "اولاد", "عيال", "ولادي", "صغاري"],
    to: ["اطفال", "طفل"],
    reason: "My children/kids: plural of the rule above.",
    example: "عيالي بيسهلوا",
  },
  {
    from: ["حامل", "حبلى"],
    to: ["حوامل", "الحمل", "الصحي"],
    whenAny: ["اكل", "آكل", "أكل", "الأكل", "تغذية", "غذاء", "تاكل", "آكله"],
    reason: "A pregnant woman asking what to eat. The diet document is titled الغذاء الصحي أثناء الحمل.",
    example: "انا حامل شو لازم آكل",
  },
  {
    from: ["التسمم", "تسمم"],
    to: ["الجراثيم", "أمانا"],
    whenAny: ["الغذائي", "غذائي", "الأكل", "الطعام"],
    reason: "Food poisoning prevention: the food safety documents speak of germs and safer food (غذاء أكثر أمانا).",
    example: "كيف أمنع التسمم الغذائي",
  },
  {
    from: ["حامل", "حاملة", "حاملات", "حبلى"],
    to: ["حوامل"],
    reason: "Pregnant woman. The documents use the plural الحوامل only, so singular, feminine and plural forms must meet it.",
    example: "الحامل شو تاكل",
  },
  {
    from: ["مرضعة", "مرضع"],
    to: ["مرضعات", "ترضعين", "النساء"],
    whenAny: ["اكل", "الأكل", "تغذية", "تغذيتي", "غذاء"],
    reason: "A nursing mother asking about her own food. The maternal documents say النساء المرضعات and إذا كنتِ ترضعين.",
    example: "انا مرضعة شو اكل",
  },
  {
    from: ["مرضعة"],
    to: ["مرضعات", "مرضعين"],
    reason: "Singular nursing mother; the maternal-nutrition document says الحوامل والمرضعات.",
    example: "الحامل والمرضعة",
  },
  {
    from: ["مرضعات"],
    to: ["مرضعة"],
    reason: "Plural nursing mothers meets the singular المرضعة (wet nurse) in the formula guidance.",
    example: "المرضعات",
  },
  {
    from: ["ارضع", "بارضع", "نرضع", "بنرضع", "ترضع", "بترضع", "ارضعه", "ارضعها"],
    to: ["رضاعة", "ارضاع"],
    reason: "I/we breastfeed: verb forms of الرضاعة / الإرضاع, which carry the breastfeeding documents.",
    example: "كم شهر بنرضع",
  },
  {
    from: ["ايدي", "ايد", "ايدين", "ايديه", "ايديها", "ايديك", "ايدينا"],
    to: ["يدين"],
    reason: "Colloquial hands: the hand-hygiene document says اليدين / غسل اليدين.",
    example: "بغسل ايدي",
  },
  {
    from: ["صابونة"],
    to: ["صابون"],
    reason: "One bar of soap: the same noun as صابون in the hand-hygiene document.",
    example: "بالصابونة",
  },
  {
    from: ["ذراعه", "ذراعي", "ذراعها", "ذراعك"],
    to: ["ذراع"],
    reason: "Possessive forms of ذراع (arm); the MUAC document measures the upper arm.",
    example: "كيف بقيس ذراعه",
  },
  {
    from: ["اقيس", "بقيس", "نقيس", "بنقيس"],
    to: ["قياس", "يقاس"],
    reason: "I/we measure: verb forms of القياس / يقاس, which the arm-measurement document uses.",
    example: "كيف بقيس ذراعه",
  },
  // --- Cooking and energy ---
  {
    from: ["جنريتر", "جنراتور", "جنريتور", "جنيراتور", "جنراتر", "مولد"],
    to: ["مولدات"],
    reason: "Generator. The carbon-monoxide document says المولدات; مولد is the singular of the same word.",
    example: "الجنريتر جوا الخيمة",
  },
  {
    from: ["حطب"],
    to: ["وقود"],
    reason: "Firewood is a solid fuel, the term the smoke document uses (الوقود الصلب); narrower to broader, same domain.",
    example: "دخان الحطب",
  },
  {
    from: ["كاز"],
    to: ["كيروسين"],
    reason: "Gaza colloquial كاز is kerosene, which the smoke document lists as a cooking fuel.",
    example: "الطبخ على الكاز",
  },
  // --- Illness (same condition only) ---
  {
    from: ["مسهول", "مسهولة", "سهال"],
    to: ["اسهال"],
    reason: "Colloquial for having diarrhoea (the same condition as الإسهال). مسهل alone is a laxative and is not mapped.",
    example: "الولد مسهول",
  },
  {
    from: ["سكر"],
    to: ["سكري"],
    whenAny: ["مريض", "مريضة", "مصاب", "مصابة", "انسولين", "دواء", "ادوية", "علاج"],
    reason: "مريض سكر is a diabetic. Alone, سكر is sugar and must keep meaning sugar, so it only expands next to an illness word.",
    example: "جدي مريض سكر",
  },
  {
    from: ["مسهلة"],
    to: ["اسهال"],
    whenAny: ["ابني", "ابنتي", "بنتي", "ولدي", "طفلي", "طفلتي", "البنت", "الولد", "البيبي"],
    unlessAny: ["دواء", "حبوب", "مادة", "شراب"],
    reason: "Gaza بنتي مسهلة means my daughter has diarrhoea. Next to a medicine word مسهلة is a laxative, so it stays.",
    example: "بنتي مسهلة",
  },
  {
    from: ["ضغطي", "ضغطه", "ضغطها"],
    to: ["ضغط"],
    reason: "My/his/her blood pressure: possessive forms of ضغط, the word of the hypertension document.",
    example: "ضغطي عالي",
  },
  {
    from: ["مي", "المي"],
    to: ["ماء", "مياه"],
    reason: "Dialect for water, the same word as ماي and ميه above.",
    example: "كيف أنقي المي",
  },
  {
    from: ["انقي", "ننقي", "بنقي", "انضف"],
    to: ["تنقيه", "تعقيم"],
    reason: "I purify: verb forms of تنقية, which the water passages call تعقيم as well.",
    example: "كيف أنقي المي",
  },
  {
    from: ["سخن", "سخنه"],
    to: ["حراره", "حمي"],
    whenAny: ["ابني", "بنتي", "ولد", "الولد", "البنت", "طفل", "طفلي", "طفلتي", "رضيع", "البيبي", "جسمه", "جسمها"],
    reason: "A child who is سخن has a fever. Alone, سخن is also hot water or food, so it needs a child word.",
    example: "الولد سخن",
  },
  {
    from: ["عالي"],
    to: ["مرتفع", "ارتفاع"],
    whenAny: ["ضغط", "ضغطي", "ضغطه", "ضغطها", "الضغط"],
    reason: "High blood pressure: the document says مرتفع. Only next to a pressure word.",
    example: "ضغطي عالي",
  },
  // --- English ---
  {
    from: ["mujadara", "mujadarah", "mejadra", "mujaddarah"],
    to: ["mujaddara"],
    reason: "Other English spellings of the same dish name.",
    example: "calories in mujadara",
  },
  {
    from: ["diarrhea", "the runs", "loose stool", "loose stools", "loose motions"],
    to: ["diarrhoea"],
    reason: "US spelling and the informal phrases for the same condition; the documents use the British spelling.",
    example: "my kid has the runs",
  },
  {
    from: ["kid", "kids"],
    to: ["child", "children"],
    reason: "Informal everyday word for a child; the documents say child and children.",
    example: "my kid is sick",
  },
  {
    from: ["baby", "babies"],
    to: ["infant", "infants"],
    reason: "The infant-feeding documents say infant; baby is the everyday word for the same age group.",
    example: "my baby wont feed",
  },
  {
    from: ["mum", "mom", "mommy", "mummy"],
    to: ["mother", "mothers"],
    reason: "Informal everyday word for mother; the documents say mother and mothers.",
    example: "mum has high blood pressure",
  },
  {
    from: ["boiled", "boils"],
    to: ["boil", "boiling"],
    reason: "Verb forms of boil; the documents say boil and boiling and there is no stemmer.",
    example: "should the water be boiled",
  },
  {
    from: ["generator"],
    to: ["generators"],
    reason: "Singular of generators, the only form in the carbon-monoxide document.",
    example: "a generator in the tent",
  },
  {
    from: ["chuck", "toss", "ditch", "dump", "trash"],
    to: ["discard", "throw"],
    reason: "Informal throw away; the food-safety document says discard and throw it out.",
    example: "should i chuck the chicken",
  },
  {
    from: ["spoiled", "spoilt", "rotten"],
    to: ["unsafe"],
    reason: "Spoiled food is unsafe food, the term of the when-in-doubt document.",
    example: "the rice is spoiled",
  },
  {
    from: ["refrigerator", "refrigerated"],
    to: ["fridge", "refrigerate"],
    reason: "Same appliance and action as the fridge / refrigerate of the food-temperature document.",
    example: "refrigerated food",
  },
  {
    from: ["pills", "meds", "tablets"],
    to: ["medicines", "medicine"],
    reason: "Everyday words for medicines in the hypertension and diabetes documents. No dose words are involved.",
    example: "ran out of pills",
  },
  {
    from: ["diabetic"],
    to: ["diabetes"],
    reason: "Adjective of the same condition: a diabetic person is a person with diabetes.",
    example: "my dad is diabetic",
  },
  {
    from: ["sanitiser"],
    to: ["sanitizer"],
    reason: "British spelling of the word used by the hand-hygiene document.",
    example: "hand sanitiser",
  },
];

// Letters and digits: matches the words of "boil, then drink", rejects punctuation.
// https://regex101.com/?regex=%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&flags=gu
const WORD = /[\p{L}\p{N}]+/gu;

/** The form a word has in the index: normalised and without its Arabic article. */
const indexForm = (word: string): string => stripArabicArticle(normalizeArabic(word));

const wordsOf = (text: string): string[] => (normalizeArabic(text).match(WORD) ?? []).map(stripArabicArticle);

interface CompiledRule {
  readonly phrase: readonly string[];
  readonly to: readonly string[];
  readonly whenAny: ReadonlySet<string> | undefined;
  readonly unlessAny: readonly string[];
}

/** Rules by their first word, longest phrase first, so "the runs" is tried before any single-word rule. */
const COMPILED: ReadonlyMap<string, readonly CompiledRule[]> = (() => {
  const byFirst = new Map<string, CompiledRule[]>();
  for (const rule of SYNONYM_RULES) {
    const to = [...new Set(rule.to.map(indexForm))];
    const whenAny = rule.whenAny ? new Set(rule.whenAny.map(indexForm)) : undefined;
    const unlessAny = (rule.unlessAny ?? []).map(indexForm);
    for (const from of rule.from) {
      const phrase = wordsOf(from);
      const list = byFirst.get(phrase[0]) ?? [];
      list.push({ phrase, to, whenAny, unlessAny });
      byFirst.set(phrase[0], list);
    }
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.phrase.length - a.phrase.length);
  return byFirst;
})();

/**
 * Document words that stand for what the visitor typed, in order, without duplicates and without any word the
 * question already contains. Empty for a question that uses no colloquial word of the table.
 */
export function expandSynonyms(question: string): string[] {
  const words = wordsOf(question);
  const present = new Set(words);
  const expanded: string[] = [];
  for (let i = 0; i < words.length; i++) {
    // "ونحيف" is "and thin": a joined و is dropped when the word as typed has no rule.
    const first = COMPILED.has(words[i]) || !/^و.{3,}$/u.test(words[i]) ? words[i] : words[i].slice(1);
    for (const rule of COMPILED.get(first) ?? []) {
      if (!rule.phrase.every((word, offset) => (offset ? words[i + offset] : first) === word)) continue;
      if (rule.whenAny && ![...rule.whenAny].some((word) => present.has(word))) continue;
      if (rule.unlessAny.some((word) => present.has(word))) continue;
      for (const word of rule.to) if (!present.has(word) && !expanded.includes(word)) expanded.push(word);
      break;
    }
  }
  return expanded;
}
