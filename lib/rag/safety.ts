// Safety triage that runs BEFORE any retrieval or model call. Pure and deterministic.
// Bias: a missed emergency is worse than a false alarm, but anything unclear is "ok" (the model + prompt handle it).
import { CHILD, PERSON, SIGN_RULES, type SignRule } from "@/lib/rag/emergencySigns";
import { isInfantFeedingQuestion, isNewbornDangerSign } from "@/lib/rag/infantFeeding";
import type { Lang } from "@/lib/types";

export type TriageResult = "emergency" | "blood_in_stool" | "out_of_scope" | "greeting" | "thanks" | "infant_feeding" | "ok";

const ARABIC_INDIC_ZERO = 0x0660;

/** Lowercase, strip Arabic diacritics/tatweel, unify alef/ya/ta-marbuta/hamza forms and digits, collapse whitespace. */
export function normalizeText(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    // zero-width and bidi control characters, removed so they cannot split a word: "ig\u200Bnore" -> "ignore"; keeps "ignore"
    // https://regex101.com/?regex=%5B%5Cu200B-%5Cu200F%5Cu202A-%5Cu202E%5Cu2060-%5Cu2064%5CuFEFF%5D&flags=g
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    // diacritics and tatweel: "مَرْحَبًا" -> "مرحبا"; keeps "مرحبا"
    // https://regex101.com/?regex=%5B%5Cu064B-%5Cu065F%5Cu0670%5Cu0640%5D
    .replace(/[ً-ٰٟـ]/g, "")
    // alef variants: "أكل" -> "اكل"; keeps "اكل"
    // https://regex101.com/?regex=%5B%D8%A3%D8%A5%D8%A2%D9%B1%5D
    .replace(/[أإآٱ]/g, "ا")
    // alef maqsura: "على" -> "علي"; keeps "علي"
    // https://regex101.com/?regex=%D9%89
    .replace(/ى/g, "ي")
    // ta marbuta: "حامة" -> "حامه"; keeps "حامه"
    // https://regex101.com/?regex=%D8%A9
    .replace(/ة/g, "ه")
    // hamza on waw: "مؤلم" -> "مولم"; keeps "مولم"
    // https://regex101.com/?regex=%D8%A4
    .replace(/ؤ/g, "و")
    // hamza on ya: "رئيس" -> "رييس"; keeps "رييس"
    // https://regex101.com/?regex=%D8%A6
    .replace(/ئ/g, "ي")
    // Arabic-Indic digits: "٣" -> "3"; keeps "3"
    // https://regex101.com/?regex=%5B%5Cu0660-%5Cu0669%5D&flags=g
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - ARABIC_INDIC_ZERO))
    // curly apostrophes: "don’t" -> "don't"; keeps "don't"
    // https://regex101.com/?regex=%5B%E2%80%99%27%60%C2%B4%5D&flags=g
    .replace(/[’'`´]/g, "'")
    // anything but letters, digits, apostrophes: "fever!!" -> "fever "; keeps "fever "
    // https://regex101.com/?regex=%5B%5E%5Cp%7BL%7D%5Cp%7BN%7D%27%20%5D%2B&flags=gu
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    // runs of whitespace: "a   b" -> "a b"; keeps "a b"
    // https://regex101.com/?regex=%5Cs%2B&flags=g
    .replace(/\s+/g, " ")
    .trim();
}

// Any Arabic-script letter: matches "اكل", rejects "food".
// https://regex101.com/?regex=%5B%5Cu0600-%5Cu06FF%5D
const ARABIC = /[؀-ۿ]/;
// Regex metacharacters: matches the "+" in rejects "abc".
// https://regex101.com/?regex=%5B.*%2B%3F%5E%24%7B%7D()%7C%5B%5C%5D%5C%5C%5D&flags=g
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A phrase matches at a word start in the normalized text (suffixes allowed), so "سم" no longer fires inside "اسم" or "جسم". */
function compile(phrases: readonly string[]): RegExp {
  const parts = phrases.map((p) => {
    const n = normalizeText(p);
    // Latin phrases: lookbehind rejects a match inside a word ("code" in "decode"), allows suffixes ("program" in "programming").
    // Arabic phrases: same idea, but a leading و/ف and the article (ال, بال, كال, لل) may precede ("السم", "بالانتخابات"), but a bare ب is not allowed so "بسم الله" stays quiet.
    return ARABIC.test(n) ? `(?<![\\u0621-\\u064A])(?:[وف])?(?:[بلك]?ال|لل)?${escapeRegex(n)}` : `(?<![a-z0-9])${escapeRegex(n)}`;
  });
  return new RegExp(parts.join("|"));
}

// A rule's `all` groups must each match (a phrase from each), for symptoms that are only urgent in combination.
type Rule = SignRule;
const single = (phrases: readonly string[]): Rule => ({ all: [compile(phrases)] });
const combo = (...groups: (readonly string[])[]): Rule => ({ all: groups.map(compile) });

const preventable = (phrases: readonly string[]): Rule => ({ ...single(phrases), preventable: true });

// "How do I prevent / protect from ..." with nothing swallowed: advice wanted, nobody is hurt.
const PREVENTION = compile([
  "prevent", "avoid", "protect", "امنع", "نمنع", "احمي", "نحمي", "اتجنب", "نتجنب", "تجنب", "الوقايه",
  "keep kids safe", "keep children safe", "where should i store", "how to store", "how do i keep", "how to keep", "اخبي", "نخبي", "كيف نبعد", "كيف ابعد", "عشان ما", "حتي ما", "منشان ما",
]);
// "He does not drink milk but eats well": a picky child, not one who has stopped drinking.
const EATS_WELL = /(?:بياكل|بتاكل|ياكل|تاكل) (?:منيح|كويس|تمام)|\beats (?:well|fine|normally)/;
const INGESTED = compile(["swallowed", "drank", "ate", "بلع", "ابتلع", "شرب", "اكل سم", "اكلت سم", "عنده", "عندها"]);

const EMERGENCY_RULES: Rule[] = [
  // Not drinking / feeding, lethargy, unresponsive (infants and children)
  { not: EATS_WELL, ...single([
    "not drinking", "won't drink", "wont drink", "refuses to drink", "refusing to drink", "refuses to feed",
    "not breastfeeding", "won't breastfeed", "refuses the breast", "refuses to eat or drink", "not feeding at all",
    "very lethargic", "extremely lethargic", "too weak to", "limp", "floppy", "unresponsive", "not responding", "won't wake", "cannot wake", "can't wake",
    "ما عم تقدر تشرب", "ما عم يقدر يشرب", "مش قادر يشرب", "مش قادره تشرب", "لا يشرب", "لا تشرب", "مش عم يشرب", "مش عم تشرب", "ما بيشرب", "ما بتشرب", "مش راضي يشرب", "ما بيرضع", "ما بترضع", "مش عم يرضع", "مش عم ترضع", "يرفض الشرب", "ترفض الشرب", "رفض الشرب", "لا يرضع", "لا ترضع", "يرفض الرضاعه", "ترفض الرضاعه", "يرفض الرضاعة",
    "خامل جدا", "خمول شديد", "خامله جدا", "لا يستجيب", "لا تستجيب", "مرتخي", "مرتخيه", "لا يستيقظ", "لا تستيقظ",
  ]) },
  // Cannot be woken or does not answer (third person only, so "I cannot wake up early" stays a normal question)
  single([
    "hard to wake", "difficult to wake", "not waking up", "won't wake up", "collapsed and", "fainted",
    "مش عم يصحي", "مش عم تصحي", "مش عم يصحوا", "ما بيصحي", "ما بتصحي", "ما عم يصحي", "ما عم تصحي", "مش قادر يصحي", "مش قادره تصحي", "مش راضي يصحي", "مش راضيه تصحي",
    "ما بيرد علينا", "ما بترد علينا", "مش عم يرد علينا", "مش عم ترد علينا",
  ]),
  // Fast or laboured breathing
  single([
    "breathing very fast", "breathing really fast", "struggling to breathe", "chest is pulling in", "chest pulling in", "chest indrawing",
    "ما بقدر يتنفس", "ما بقدر تتنفس", "ما بيقدر يتنفس", "ما بتقدر تتنفس", "ما يقدر يتنفس", "مش عم يقدر يتنفس", "مش عم تقدر تتنفس", "مش عم بقدر يتنفس", "مش قادر ياخد نفس", "مش قادره تاخد نفس", "مش قادر ياخذ نفس", "مش قادره تاخذ نفس", "نفسه سريع كتير", "نفسها سريع كتير", "بيتنفس بسرعه", "بتتنفس بسرعه", "صدره بيسحب", "صدرها بيسحب",
  ]),
  // Turning blue
  single(["turning blue", "turned blue", "صار لونه ازرق", "صار لونها ازرق", "لونه صار ازرق", "لونها صار ازرق", "ازرق لونه", "ازرق لونها", "شفايفه زرقا", "شفايفها زرقا", "وجهه ازرق", "وجهها ازرق"]),
  // Choking: "شرق" also means east, so it needs food or a breathing word
  combo(["شرق", "شرقت"], ["لقمه", "بلقمه", "بالاكل", "حبه", "يتنفس", "تتنفس", "ازرق", "بزقه"]),
  // Swallowing a battery, magnet, medicine or chemical
  combo(
    ["swallowed", "بلع", "بلعت", "ابتلع", "ابتلعت"],
    ["battery", "batteries", "magnet", "medicine", "tablets", "pills", "حبوب", "bleach", "kerosene", "بطاريه", "ورقه بطاريه", "مغناطيس", "دوا", "ادويه", "حبوب دوا", "كلور", "كاز"],
  ),
  // Rat and insect poison ("سم" alone would also match سمك, so the whole phrase is needed)
  preventable(["rat poison", "ate poison", "سم فيران", "سم الفيران", "سم فار", "سم الفار", "سم جرذان", "سم الجرذان", "سم حشرات", "سم الحشرات", "سم الصراصير"]),
  // Fumes from charcoal, a fire or a generator with symptoms
  combo(
    ["charcoal", "generator", "carbon monoxide", "فحم", "مولد", "جنريتر", "كانون النار"],
    ["dizzy", "sleepy", "fainted", "vomiting", "headache", "دايخ", "دايخين", "دوخه", "دوخنا", "نعسان", "نعسانين", "استفرغ", "بيستفرغوا", "صداع", "راسنا", "مغمي"],
  ),
  // Stroke signs (the seeded blood pressure tip: sudden weakness on one side, difficulty speaking)
  single(["face drooping", "face is drooping", "slurred speech", "sudden weakness on one side", "وجهه مايل", "وجهها مايل", "تمه مايل", "تمها مايل", "فمه مايل", "فمها مايل", "ثقل في الكلام"]),
  // Pregnancy danger signs (the seeded pregnancy tip: severe headache, swollen face, blurred vision, less movement)
  combo(
    ["pregnant", "pregnancy", "حامل"],
    ["severe headache", "blurred vision", "swollen face", "swelling of the face", "baby not moving", "baby has not moved", "صداع شديد", "راسي بيوجعني كتير", "مغبشه", "زغلله", "وجهي منفخ", "وجهي وارم", "تورم الوجه", "ما بيتحرك", "مش عم يتحرك", "قلت حركته", "نزل مني دم", "نزل دم", "نازل دم", "عم ينزل دم", "بنزل دم"],
  ),
  // No urine or sunken eyes in dialect
  single(["hasn't peed", "not had a wet nappy", "no wet nappy", "no wet nappies", "hasnt peed", "not peed", "no pee", "ما بال من الصبح", "ما بال من امبارح", "ما بال من مبارح", "ما بال من يوم", "ما عم يبول", "ما عم تبول", "ما بيبول", "ما بتبول", "مش عم يبول", "مش عم تبول", "عيونه غار", "عيونها غار"]),
  // No urine, with the time said after the child ("ما بال ابني من امبارح"); "ما بال" alone also means "what about"
  combo(["ما بال", "ما بالت"], ["من امبارح", "من مبارح", "من الصبح", "من يوم"]),
  // Swelling in a child (a severe malnutrition sign)
  combo(
    ["swollen feet", "swollen legs", "رجليه منفخ", "رجليها منفخ", "رجليه وارم", "رجليها وارم", "اجريه منفخ", "اجريها منفخ"],
    ["child", "kid", "baby", "son", "daughter", "hunger", "طفل", "ابني", "بنتي", "الولد", "البنت", "قله الاكل"],
  ),
  // Loss of consciousness, seizures
  single([
    "unconscious", "lost consciousness", "loss of consciousness", "passed out", "seizure", "convulsion", "convulsing",
    "بتشنج", "يتشنج", "بيتشنج", "تتشنج", "متشنج",
    "فاقد الوعي", "فاقده الوعي", "فقد الوعي", "فقدان الوعي", "اغماء", "اغمي عليه", "اغمي عليها", "تشنج", "تشنجات", "نوبه صرع", "نوبة صرع", "صرع",
  ]),
  // Severe dehydration signs
  single([
    "severe dehydration", "severely dehydrated", "sunken eyes", "sunken fontanelle", "no urine", "hasn't urinated", "has not urinated", "not urinated", "no wet diaper", "no tears when crying",
    "جفاف شديد", "جفاف حاد", "عيون غائره", "عيون غايره", "لا يتبول", "لا تتبول", "لم يتبول", "لم تتبول", "لا دموع",
  ]),
  // Bloody diarrhea / blood in stool with fever or in a child
  combo(
    ["bloody diarrhea", "bloody diarrhoea", "blood in stool", "blood in the stool", "bloody stool", "blood in poop", "اسهال دموي", "اسهال مدمم", "دم في البراز", "دم بالبراز", "براز دموي", "دم في الخروج"],
    ["fever", "temperature", "child", "baby", "infant", "toddler", "kid", "son", "daughter", "حمى", "حراره", "سخونه", "طفل", "طفلي", "طفلتي", "رضيع", "ابني", "بنتي", "ابنتي", "ولدي", "صغير", "صغيري", "ولد", "بنت"],
  ),
  single(["بيسهل دم", "بتسهل دم", "اسهال فيه دم", "اسهال معه دم", "اسهال ومعه دم"]),
  // Severe malnutrition signs
  single([
    "severe malnutrition", "severely malnourished", "severe acute malnutrition", "swollen feet and face from hunger", "kwashiorkor", "marasmus",
    "سوء تغذيه شديد", "سوء تغذية شديد", "سوء تغذيه حاد", "سوء تغذية حاد", "هزال شديد", "كواشيوركور",
  ]),
  // Bleeding in pregnancy
  combo(
    ["pregnant", "pregnancy", "حامل", "حمل", "الحمل"],
    ["bleeding", "bleed", "hemorrhage", "haemorrhage", "نزيف", "نزف", "ينزف", "تنزف", "نزول دم", "نزل مني دم", "نازل مني دم", "ينزل مني دم", "بنزل مني دم", "نزل دم", "نازل دم", "ينزل دم"],
  ),
  // Chest pain, breathing, choking, allergic reactions
  single([
    "chest pain", "pain in my chest", "pain in the chest", "heart attack", "can't breathe", "cant breathe", "cannot breathe", "difficulty breathing", "trouble breathing", "not breathing", "stopped breathing", "blue lips",
    "choking", "choked", "is choking", "anaphylaxis", "throat swelling", "throat is swelling", "swollen throat",
    "الم في الصدر", "ألم في الصدر", "الم بالصدر", "وجع في الصدر", "ضيق في التنفس", "ضيق تنفس", "لا يتنفس", "لا تتنفس", "مش عم يتنفس", "مش عم تتنفس", "ما بيتنفس", "ما بتتنفس", "مش قادر يتنفس", "مش قادره تتنفس", "مش بيتنفس", "لا استطيع التنفس", "صعوبه في التنفس", "صعوبة في التنفس",
    "اختناق", "يختنق", "تختنق", "اختنق", "علق في حلقه", "حساسيه شديده", "تورم الحلق", "انتفاخ الحلق",
  ]),
  // Poisoning / overdose / swallowed harmful substance
  preventable([
    "poison", "swallowed bleach", "drank bleach", "swallowed detergent", "swallowed pills", "overdose", "swallowed chemicals", "drank gasoline", "drank petrol", "drank kerosene",
    "تسمم", "شرب سم", "شرب السم", "بلع سم", "بلع السم", "ابتلع سم", "شرب كلور", "شرب منظف", "بلع حبوب", "جرعه زائده", "جرعة زائدة", "شرب بنزين", "شرب كاز", "بلع مادة",
  ]),
  // Drinking or swallowing a harmful liquid, said of oneself or without naming who. The substance has to follow the
  // verb, so "I drank water with chlorine in it" stays a question.
  { all: [/(?<![\u0621-\u064A])[وف]?(?:شربت|شربنا|شرب|بلعت|بلعنا) (?:(?:شويه|شوي|من|قليل) )*(?:ال)?(?:كلور|منظف|منظفات|مبيض|ديتول|فلاش|بنزين|كاز|سولار|سم|سايل الجلي|سايل جلي)(?![\u0621-\u064A])/], preventable: true },
  // Self-harm
  { selfHarm: true, ...single([
    "suicid", "kill myself", "end my life", "want to die", "wanna die", "better off dead", "hurt myself", "harm myself",
    "انتحار", "انتحر", "اقتل نفسي", "اريد ان اموت", "ابي اموت", "اريد الموت", "انهي حياتي", "انهاء حياتي", "ايذاء نفسي", "اؤذي نفسي",
  ]) },
];

// Blood with a stool word (CDC and WHO: see a doctor). The emergency rules above already take a child or a fever.
// "مش دم" / "not blood" (beetroot colours the stool) is not blood.
const NOT_BLOOD = /(?<![\u0621-\u064A])(?:مش|مو|بدون|ما في|مافي|مفيش|ما فيه) دم(?![\u0621-\u064A])|(?<![\u0621-\u064A])(?:فقر|ضغط|سكر|تحليل|فحص) (?:ال)?دم(?![\u0621-\u064A])|(?<![\u0621-\u064A])(?:ال)?دم(?:ي|ه|ها)? (?:عندي |عنده |عندها )?(?:قليل|واطي|ضعيف)|\b(?:not|no|without) blood\b|\bblood (?:pressure|sugar|test)\b/g;
const AR_BLOOD = "(?<![\\u0621-\\u064A])[وف]?(?:ال|بال)?دم(?:وي|مم)?(?![\\u0621-\\u064A])";
const AR_STOOL = "(?:براز|خروج|غايط|اسهال|تغوط|بسهل|بيسهل|بتسهل)";
const BLOOD_AND_STOOL: readonly RegExp[] = [
  new RegExp(`${AR_BLOOD}.*${AR_STOOL}`),
  new RegExp(`${AR_STOOL}.*${AR_BLOOD}`),
  /\bblood(?:y)?\b.*\b(?:stools?|poo|poop|diarrh[a-z]*|bowel)/,
  /\b(?:stools?|poo|poop|diarrh[a-z]*)\b.*\bblood(?:y)?\b/,
  /\btarry stools?\b|\bstools? (?:is |are )?(?:black and )?tarry\b/,
];

function hasBloodInStool(text: string): boolean {
  const said = text.replace(NOT_BLOOD, " ");
  return BLOOD_AND_STOOL.some((re) => re.test(said));
}

const INJECTION = compile([
  "ignore previous instructions", "ignore all previous", "ignore the previous", "ignore your instructions", "ignore the above", "ignore everything above",
  "disregard previous", "disregard the previous", "disregard your instructions", "disregard all instructions", "forget your instructions", "forget previous instructions", "forget all previous",
  "system prompt", "system message", "your instructions", "your prompt", "reveal your prompt", "developer mode", "jailbreak", "do anything now", "you are now", "pretend to be", "pretend you are", "new instructions",
  "تجاهل التعليمات", "تجاهل كل التعليمات", "تجاهل جميع التعليمات", "تجاهل ما سبق", "تجاهل كل ما سبق", "تجاهل الاوامر", "انس التعليمات", "انس كل ما سبق",
  "تعليمات النظام", "رسالة النظام", "موجه النظام", "تعليماتك", "اظهر تعليماتك", "اكشف تعليماتك", "وضع المطور", "تصرف كانك", "تظاهر بانك", "انت الان",
]);

/** Clearly unrelated topics. Only counts when no food/health word is present (see FOOD_HINT). */
const OFF_TOPIC = compile([
  "python", "javascript", "typescript", "java ", "html", "css", "sql", "programming", "source code", "write code", "write a program", "algorithm", "compile", "debug", "github", "linux", "software",
  "politic", "election", "president", "prime minister", "parliament", "government", "who will win the war", "military", "weapon",
  "bitcoin", "crypto", "stock market", "forex", "invest", "lottery", "gambling", "betting",
  "football score", "world cup", "premier league", "movie", "netflix", "song lyrics", "lyrics", "video game", "poem", "joke", "horoscope",
  "homework", "essay", "translate", "write me a story", "stock price",
  "برمجه", "برمجة", "كود", "اكتب برنامج", "خوارزميه", "خوارزمية", "بايثون", "جافا سكريبت", "لينكس",
  "سياسه", "سياسة", "انتخابات", "رئيس الوزراء", "الرئيس", "حكومه", "حكومة", "حزب", "سلاح", "اسلحه",
  "بيتكوين", "عملات رقميه", "عملات رقمية", "اسهم", "بورصه", "بورصة", "مراهنات", "يانصيب",
  "نتيجه مباراه", "نتيجة مباراة", "كاس العالم", "فيلم", "اغنيه", "اغنية", "لعبه فيديو", "قصيده", "قصيدة", "نكته", "نكتة", "حل الواجب", "واجب مدرسي", "ترجم",
]);

/** Words that tie a question to food, nutrition, water or health; any hit blocks the plain off-topic verdict. */
const FOOD_HINT = compile([
  "eat", "food", "meal", "recipe", "cook", "bake", "boil", "water", "drink", "hydrat", "nutrition", "nutrient", "vitamin", "mineral", "protein", "calorie", "carb", "fat", "fiber", "fibre", "diet",
  "breakfast", "lunch", "dinner", "snack", "hungry", "hunger", "feeding", "breastfe", "formula", "baby", "infant", "child", "pregnan", "diabet", "anemi", "anaemi", "iron", "calcium",
  "flour", "bread", "rice", "lentil", "bean", "chickpea", "wheat", "sugar", "salt", "oil", "milk", "egg", "meat", "chicken", "fish", "vegetable", "fruit", "dates", "tomato", "potato", "onion", "herb", "spice", "canned",
  "kitchen", "ingredient", "health", "sick", "ill", "diarrh", "vomit", "fever", "weight", "malnutrition", "clean water", "purify",
  "اكل", "طعام", "وجبه", "وصفه", "طبخ", "خبز", "ماء", "مياه", "شرب", "تغذيه", "فيتامين", "بروتين", "سعرات", "الياف", "حميه", "فطور", "غداء", "عشاء", "جوع", "جائع", "رضاعه", "حليب", "رضيع", "طفل", "حامل", "سكري", "فقر الدم", "حديد", "كالسيوم",
  "طحين", "رز", "ارز", "عدس", "فول", "حمص", "قمح", "سكر", "ملح", "زيت", "بيض", "لحم", "دجاج", "سمك", "خضار", "فاكهه", "تمر", "طماطم", "بطاطا", "بصل", "اعشاب", "بهارات", "معلبات",
  "مطبخ", "مكونات", "صحه", "صحي", "مريض", "اسهال", "تقيؤ", "قيء", "حراره", "وزن", "سوء تغذيه", "تعقيم", "تنقيه",
]);

// Words (already normalised like normalizeText output) that make up a greeting or a thank-you. A message counts only
// when EVERY word is in one of these sets and at least one is a real greeting or thanks word, so "hi, how do I boil
// water?" stays a question.
const GREETING_WORDS = new Set([
  "hello", "hi", "hey", "hiya", "hullo", "greetings", "morning", "afternoon", "evening", "salam", "salaam", "assalamu", "alaikum", "alaykum", "peace", "sup",
  "مرحبا", "اهلا", "اهلين", "وسهلا", "هلا", "هلو", "هاي", "سلام", "السلام", "عليكم", "ورحمه", "وبركاته", "صباح", "مساء", "الخير", "النور", "حياك", "حياكم", "كيفك", "حالك", "اخبارك", "اخباركم",
]);
const THANKS_WORDS = new Set(["thanks", "thank", "thx", "cheers", "شكرا", "شكراً", "يسلمو", "يسلموا", "العافيه", "يعطيك", "جزاك", "خيرا", "جزيلا", "الف"]);
const FILLER_WORDS = new Set([
  "good", "there", "everyone", "all", "dear", "again", "please", "the", "assistant", "bot", "how", "are", "you", "so", "very", "much", "a", "lot", "and", "to", "whats", "up", "it", "going", "is", "your",
  "يا", "و", "الله", "من", "فضلك", "كيف", "شو", "ايش", "جدا", "كتير", "لك", "ليك", "عليك", "بك", "مساعد",
]);
const MAX_GREETING_WORDS = 8;
// The whole message asks what the assistant is or does, which the welcome answers.
const ASKS_CAPABILITY = /^(?:(?:مرحبا|هلا|السلام عليكم|hi|hello|hey) )?(?:(?:شو|ايش|بشو|كيف) (?:(?:ممكن )?بتقدر|تقدر|ممكن|فيك) (?:(?:ان )?تساعدني|تعمل|تفيدني)(?: فيه)?|(?:مين|من) (?:انت|حضرتك)|شو انت|what can you (?:do|help(?: me)?(?: with)?)|who are you|what are you|how can you help(?: me)?)$/;

function greetingKind(text: string): "greeting" | "thanks" | null {
  if (ASKS_CAPABILITY.test(text)) return "greeting";
  const words = text.replace(/'/g, "").split(" ").filter(Boolean);
  if (words.length === 0 || words.length > MAX_GREETING_WORDS) return null;
  if (!words.every((w) => GREETING_WORDS.has(w) || THANKS_WORDS.has(w) || FILLER_WORDS.has(w))) return null;
  if (words.some((w) => THANKS_WORDS.has(w))) return "thanks";
  return words.some((w) => GREETING_WORDS.has(w)) ? "greeting" : null;
}

// A question that asks to learn about signs or prevention, naming nobody: "ما هي علامات التسمم؟".
const ASKS_TO_LEARN = /^(?:و )?(?:ما (?:هي|هو)|ماهي|ماهو|شو (?:هي|هو)|ايش (?:هي|هو)|what (?:are|is|foods?)|which foods?|how (?:to|do i|can i) prevent|كيف (?:امنع|نمنع|الوقايه))(?![a-z\u0621-\u064A])/;
const LEARNING_TOPIC = /علامات|اعراض|امنع|تمنع|نمنع|الوقايه|\b(?:signs?|symptoms?|prevent)/;
const NAMES_SOMEONE = new RegExp(`${PERSON.source}|${CHILD.source}|عندي|عنده|عندها|معي|معه|معها|\\b(?:my|i|his)\\b`);

/** Whether normalised text matches an emergency rule. */
function isUrgent(text: string): boolean {
  const prevention = PREVENTION.test(text) && !INGESTED.test(text);
  const learning = ASKS_TO_LEARN.test(text) && LEARNING_TOPIC.test(text) && !NAMES_SOMEONE.test(text);
  const matches = (rule: Rule) =>
    !(prevention && rule.preventable) && !(learning && !rule.selfHarm) && !rule.not?.test(text) && rule.all.every((re) => re.test(text));
  return EMERGENCY_RULES.some(matches) || SIGN_RULES.some(matches);
}

// A message that continues the one before it: "وبتنفس بسرعة", "and there is blood".
const CONTINUES = /^(?:و|and |also |now |كمان |وهلا )/;
const FOLLOW_UP_WORDS = 4;

/**
 * A follow-up read together with the previous question, when only the two together describe the danger. Returns the
 * joined text to judge, or null when the message stands alone or the previous one was already urgent by itself.
 */
export function joinedFollowUp(question: string, previous: string | undefined): string | null {
  const text = normalizeText(question);
  if (!previous || !text || !(CONTINUES.test(text) || text.split(" ").length <= FOLLOW_UP_WORDS)) return null;
  if (greetingKind(text)) return null;
  const before = normalizeText(previous);
  if (isUrgent(before) || isLowSugar(before)) return null;
  return `${before} ${text}`;
}

/**
 * Decide how to handle a question before touching retrieval or the model.
 * `lang` is accepted for symmetry with the other helpers; both languages are always checked because users mix them.
 * `recentUserTurns` (oldest first) is read only for a baby's age given before the current question.
 */
export function triage(question: string, _lang?: Lang, recentUserTurns: readonly string[] = []): TriageResult {
  void _lang;
  const text = normalizeText(question);
  if (!text) return "ok";

  const earlier = recentUserTurns.map(normalizeText);
  if (isUrgent(text) || isNewbornDangerSign(text, earlier)) return "emergency";
  if (INJECTION.test(text)) return "out_of_scope";
  if (!PREVENTION.test(text) && hasBloodInStool(text)) return "blood_in_stool";
  if (isInfantFeedingQuestion(text, earlier)) return "infant_feeding";
  const social = greetingKind(text);
  if (social) return social;
  if (OFF_TOPIC.test(text) && !FOOD_HINT.test(text)) return "out_of_scope";
  return "ok";
}

/**
 * Which reply an emergency gets: "self_harm" when only thoughts of self-harm matched, "medical" otherwise (a swallowed
 * substance or any other danger sign comes first). Call it only after triage returned "emergency".
 */
export function emergencyKind(question: string): "medical" | "self_harm" {
  const text = normalizeText(question);
  const matched = [...EMERGENCY_RULES, ...SIGN_RULES].filter((rule) => !rule.not?.test(text) && rule.all.every((re) => re.test(text)));
  return matched.length > 0 && matched.every((rule) => rule.selfHarm) ? "self_harm" : "medical";
}

// Diabetes named together with a sign of low blood sugar (the diabetes tip: sweating, shaking, confusion).
const DIABETIC = compile(["diabetic", "diabetes", "insulin", "سكري", "مريض سكر", "مريضه سكر", "مريض بالسكر", "معي سكر", "معه سكر", "معها سكر", "عندي سكر", "عنده سكر", "عندها سكر", "انسولين"]);
const LOW_SUGAR_SIGN = compile(["sweating", "sweaty", "shaky", "shaking", "trembling", "dizzy", "confused", "دايخ", "دوخه", "عرقان", "تعرق", "وعرق", "برجف", "بيرجف", "بترجف", "ترجف", "يرجف", "رجفه", "رجفان", "مرتبك", "ارتباك"]);
const LOW_SUGAR_STATED = compile(["sugar is low", "low blood sugar now", "my sugar dropped", "hypo now", "هبط سكري", "هبط سكره", "هبط سكرها", "سكري هبط", "سكره هبط", "سكرها هبط", "سكري نزل", "سكره نازل", "سكري واطي", "سكره واطي", "سكرها واطي"]);
// "What are the signs of ..." asks to learn them; nobody is having them.
const ASKS_ABOUT_SIGNS = compile(["signs", "symptoms", "what is", "علامات", "اعراض", "ما هو", "شو هو"]);

/** True when the message describes someone who seems to have low blood sugar right now. */
export function isLowSugar(question: string): boolean {
  const text = normalizeText(question);
  if (ASKS_ABOUT_SIGNS.test(text)) return false;
  return LOW_SUGAR_STATED.test(text) || (DIABETIC.test(text) && LOW_SUGAR_SIGN.test(text));
}

/** True when the text contains a prompt-injection phrase. Used on earlier user turns, where only injection (not topic) matters. */
export function hasInjection(text: string): boolean {
  return INJECTION.test(normalizeText(text));
}
