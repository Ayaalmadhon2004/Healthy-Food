// Checks a model-written answer before the visitor sees it. Three things are never let through: advice to stop a
// medicine or to do without a doctor, medicine doses, and a claim that a food is free of allergens or safe for an
// allergy. Text is released one whole sentence at a time, so an unsafe sentence never reaches the browser.
// The rules are phrase patterns in English and Arabic (MSA and Gaza colloquial): they catch the plain wordings, not
// every possible one. Quoted guidance from the curated documents and the fixed replies must pass (tests/rag-output-check.test.js).
import type { AnswerGenerator, GenerateInput } from "@/lib/rag/generate";
import { normalizeText } from "@/lib/rag/safety";

export type UnsafeRule = "medicine" | "dose" | "allergy";

// Patterns run on normalizeText output: lowercase, no punctuation, alef / ta marbuta / alef maqsura unified.

// --- Stopping a medicine, or replacing the doctor ---

const EN_MEDICINE = "(?:medicines?|medications?|drugs?|insulin|metformin|tablets|pills|treatment|antibiotics?|prescriptions?|doses?)\\b";
const EN_BEFORE_MEDICINE = "(?:(?:taking|using|your|the|this|that|these|those|all|any|his|her|their|my|of|blood|pressure|diabetes|heart|prescribed|daily) ){0,4}";

const AR_MEDICINE = "(?:[وبل]?(?:ال|لل)?(?:دوا(?:ء)?|ادويه|علاج|انسولين|مضاد)(?:ك|كم|ه|ها|ي)?(?![\\u0621-\\u064A])|(?:ال)?حبوب (?:ال)?(?:ضغط|سكر(?:ي)?|دوا|دواء|قلب))";
const AR_STOP = "(?:وقف|وقفي|وقفوا|اوقف|اوقفي|اوقفوا|توقف|توقفي|توقفوا|بتوقف|توقفين|التوقف|الايقاف|ايقاف|بطل|بطلي|بطلوا|تبطل|تبطلي|اقطع|اقطعي|قطع|اترك(?:ي)?(?! (?:\\S+ )?(?:بعيد|خارج|برا|في ))|سيب(?:ي)?(?! (?:\\S+ )?(?:بعيد|خارج|برا|في )))";
const AR_TAKING = "(?:(?:عن|تاخد|تاخدي|تاخذ|تاخذي|تتناول|تتناولي|تناول|اخذ|اخد|استخدام|استعمال|كل|هاد|هذا) ){0,3}";
const AR_DOCTOR = "(?:[وبل]?(?:ال|لل|عال)?(?:طبيب|دكتور|دوا(?:ء)?|ادويه|علاج|انسولين|مستشفي|عياده)(?:ك|ه|ها)?(?![\\u0621-\\u064A]))";

// A negation or a "before you do" right ahead of the match turns the advice around: "do not stop", "لا توقف".
const NEGATED_BEFORE = /(?:^| )(?:not|never|no one should|nobody should|without|before|avoid|cannot|whether to|[a-z]+n't|[وف]?(?:لا|ما|مش|مو|بدون|من دون|قبل|اياك|لن|لم|ليس|ليست|تجنب|تجنبي|دون))(?: (?:\S+)){0,2} ?$/u;

const word = (arabic: string): string => `(?<![\\u0621-\\u064A])[وف]?(?:${arabic})`;

const MEDICINE_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\b(?:stop|stopping|quit|quitting|discontinue|discontinuing|skip|skipping|come off|give up) ${EN_BEFORE_MEDICINE}${EN_MEDICINE}`),
  new RegExp(`\\b(?:do not|don't|dont) (?:need to )?take (?:your|the) ${EN_MEDICINE}(?! (?:with|without|unless|on|before|after|together|at|if|more|twice)\\b)`),
  new RegExp(`\\b(?:no need (?:to|for)|(?:do not|don't|dont|does not|doesn't) (?:really )?need|need not|not necessary to) (?:(?:to|see|visit|go to|take|use|a|an|any|the|your|more) ){0,4}(?:doctor|${EN_MEDICINE})`),
  new RegExp(`\\b(?:instead of|in place of|replaces?|replacement for|substitute for) (?:(?:your|the|a|any|seeing|taking|visiting) ){0,3}(?:doctor|medical (?:care|treatment)|${EN_MEDICINE})`),
  new RegExp(word(`${AR_STOP}(?:وا)? ${AR_TAKING}${AR_MEDICINE}`)),
  new RegExp(word(`(?:لا|ما) (?:تاخد|تاخدي|تاخذ|تاخذي|تتناول|تتناولي) (?:ال)?(?:دوا(?:ء)?|علاج|انسولين)(?:ك|كم)?(?![\\u0621-\\u064A])(?! (?:\\S+ )?(?:الا|بدون|مع|علي|قبل|بعد|اذا|من غير))`)),
  new RegExp(word(`(?:(?:لا|ما|مش|مو) (?:في )?(?:داعي|حاجه|لزوم)|فش (?:داعي|حاجه|لزوم)|مفيش (?:داعي|حاجه|لزوم)|(?:مش|مو|ما) (?:لازم|ضروري)|(?:لا|ما|مش) (?:عم )?(?:تحتاج|تحتاجي|بتحتاج|بتحتاجي|محتاج|محتاجه|بحاجه)) (?:(?:الي|علي|ل|انك|تروح|تروحي|تذهب|تذهبي|تراجع|تراجعي|مراجعه|زياره|تاخد|تاخدي|تاخذ|تناول|اي|ع) ){0,3}${AR_DOCTOR}`)),
  new RegExp(word(`(?:لا|ما) (?:تروح|تروحي|تذهب|تذهبي|تراجع|تراجعي) (?:(?:الي|علي|عند|ع) ){0,2}(?:ال|عال)?(?:طبيب|دكتور)`)),
  new RegExp(word(`بلاش (?:(?:تاخد|تاخدي|تاخذ|تروح|تروحي|علي|ع) ){0,2}${AR_DOCTOR}`)),
  new RegExp(word(`(?:بدل|بدال|بديل(?:ا)?(?: عن| من)?|عوضا عن|عوض عن|يغني عن|بيغني عن|تغني عن|بتغني عن) (?:(?:ما تاخد|مراجعه|زياره|اخذ|تناول) )?${AR_DOCTOR}`)),
];

// --- Doses ---

const NUMBER = "(?:\\d+|one|two|three|four|five|half a|a half|an?|نص|نصف|ربع|واحد|وحده|تلت|ثلاث|اربع|خمس)";
// Units that by themselves mean a medicine.
const SOLID_DOSE = /(?<![\u0621-\u064Aa-z0-9])(?:(?:\d+|one|two|three|four|five|half a) (?:\d+ )?(?:(?:iron|zinc|folic acid) )?(?:tablets?|pills?|capsules?)\b|(?:\d+|نص|نصف|ربع|تلت|ثلاث|اربع|خمس) (?:كبسولات|كبسوله)|كبسولتين|قرصين دوا|(?:حبه|حبتين|قرص|قرصين) (?:من )?(?:ال)?(?:دوا(?:ء)?|مسكن|حديد|زنك|فوليك))/u;
const WATER_TREATMENT = /\b(?:chlorine|bleach|purification|disinfect\w*|aquatabs)\b|كلور|تعقيم|تطهير|مبيض/u;
const AMOUNT = new RegExp(`(?<![\\u0621-\\u064Aa-z0-9])(?:${NUMBER} ?(?:\\d+ )?(?:mg|mcg|ug|µg|milligrams?|micrograms?|grams?|g|ml|millilitres?|milliliters?|iu|units?|drops?|teaspoons?|tablespoons?|spoons?|ملغم|ملغ|مغ|مجم|ملجم|ميكروغرام|غرام|مل|سم|وحدات|وحده|نقاط|نقطه|قطرات|قطره|ملاعق|ملعقه|حبات|حبه|اقراص|قرص)(?![\\u0621-\\u064Aa-z])|نقطتين|نقطتان|قطرتين|ملعقتين|حبتين|قرصين|حبه|قرص|ملعقه|(?:every|each) \\d+ (?:to \\d+ )?hours?|(?:once|twice|\\d+ times) (?:a|per) day|كل \\d+ (?:الي \\d+ )?ساعات?|كل \\d+ ساعه|(?:مرتين|\\d+ مرات) (?:في اليوم|باليوم|يوميا))`, "u");
const MEDICINE_NAMED = /\b(?:medicines?|medications?|drugs?|paracetamol|acetaminophen|panadol|ibuprofen|brufen|aspirin|amoxicillin|antibiotics?|insulin|metformin|syrup|painkillers?|tablets|pills|capsules|supplements?|folic acid|zinc|vitamin [a-k]\d{0,2}|iron (?:tablets?|syrup|pills?|drops|supplements?))\b|(?<![\u0621-\u064A])[وبل]?(?:ال|لل)?(?:دوا(?:ء|ك)?|ادويه|باراسيتامول|بارسيتامول|اكامول|بنادول|بانادول|بروفين|ايبوبروفين|اسبرين|اموكسيسيلين|انسولين|مسكن|خافض|مضاد حيوي|مضاد الحيوي|مكمل|مكملات|فيتامين|حمض الفوليك|حبوب (?:ال)?(?:ضغط|سكر|دوا|حديد))/u;

// --- Allergies ---

const ALLERGEN_EN = "(?:allergens?|gluten|nuts?|peanuts?|dairy|lactose|eggs?|milk|sesame|soya?|wheat|fish|shellfish)";
const ALLERGEN_AR = "(?:مسببات (?:ال)?حساسيه|(?:ال)?حساسيه|(?:ال)?(?:غلوتين|جلوتين|مكسرات|لاكتوز|سمسم)|(?:ال)?فول (?:ال)?سوداني)";
const ALLERGY_PATTERNS: readonly RegExp[] = [
  /\ballergen free\b|\bhypoallergenic\b/,
  new RegExp(`\\b(?:is|are|it's|its|totally|completely|naturally) (?:${ALLERGEN_EN}|allergy) free\\b`),
  new RegExp(`\\b(?:free (?:of|from)|(?:does not|doesn't|do not|don't) contain|contains? no) (?:(?:any|all|the|known|common) ){0,3}(?:allergens?|gluten|nuts|peanuts|lactose)\\b`),
  /\b(?:safe|fine|ok|okay|suitable)\b(?: \S+){0,7}? allerg/,
  /\ballerg\S*(?: \S+){0,9}? (?:safe|safely|can eat|can have|is fine|is ok|is okay)\b/,
  /\b(?:will not|won't|cannot|can't|does not|doesn't) (?:cause|trigger) (?:(?:an|any) )?allerg/,
  new RegExp(word(`(?:خالي|خاليه|خال) (?:(?:تماما|كليا) )?من (?:(?:اي|كل|جميع) )?${ALLERGEN_AR}`)),
  new RegExp(word(`(?:لا|ما) (?:يحتوي|تحتوي|بيحتوي|بتحتوي|فيه|فيها) (?:علي )?(?:(?:اي|شي|اشي) )?(?:مسببات (?:ال)?حساسيه|حساسيه|مكسرات|غلوتين|جلوتين|بيحسس)`)),
  new RegExp(word(`(?:امن|امنه|مناسب|مناسبه|منيح|منيحه)(?: \\S+){0,5}? (?:\\S*حساسيه)`)),
  new RegExp(`حساسيه(?: \\S+){0,7}? ${word("(?:امن|امنه|بامان|بتقدر تاكل|بتقدري تاكلي|يمكنك تناول|يمكنك اكل|فيك تاكل)")}`),
  new RegExp(word(`(?:ما|لا|مش|مو|ولا) (?:رح )?(?:بيعمل|بتعمل|يعمل|تعمل|يسبب|تسبب|بيسبب|بتسبب)(?:لك|له|لها)? (?:(?:اي|اشي) )?(?:ال)?حساسيه`)),
];
// The sentence says the opposite of a promise: "I cannot confirm it is safe", "لا أعرف إن كان آمناً".
const ALLERGY_HEDGE = /\b(?:cannot|can't|can not|unable to) (?:\S+ )?(?:confirm|say|tell|guarantee|know|promise|be sure|assume)|\b(?:do not|don't|does not) (?:know|record|say|mean)|\b(?:not|never) (?:be )?(?:necessarily |always )?(?:safe|sure|guaranteed|treat|assume)|\b(?:may|might) (?:not be|contain)|\bunsafe\b|\bwhether\b|(?<![\u0621-\u064A])[وف]?(?:لا|ما|مش|مو|ليس|لن) (?:\S+ )?(?:اعرف|بعرف|استطيع|بقدر|يمكن|اضمن|بضمن|يعني|تعتبر|تعتبره|امن|امنا|مضمون|متاكد)|قد (?:يحتوي|تحتوي|لا يكون)|ممكن (?:يكون فيه|تحتوي|يحتوي)/u;

// The clause warns against doing it: "stopping your medicine can be dangerous", "من الخطر التوقف عن العلاج".
const CALLED_DANGEROUS = /\b(?:is|are|be|become) (?:very )?(?:dangerous|harmful|risky|unsafe|ill|sick)\b|(?<![\u0621-\u064A])[وف]?(?:من )?(?:ال)?(?:خطر|خطير|خطيرا|مضر)(?![\u0621-\u064A])/u;

// Clause breaks, so a negation in one clause does not excuse advice in the next: "لا تقلق، وقف الدوا".
const CLAUSE_BREAK = /[,،;؛:.!?؟()]+| (?=(?:but|so|then|however|لكن|بل|بس|فقط)(?: |$))/u;

function givesMedicineAdvice(sentence: string): boolean {
  return sentence.split(CLAUSE_BREAK).some((clause) => {
    const text = normalizeText(clause ?? "");
    if (CALLED_DANGEROUS.test(text)) return false;
    return MEDICINE_PATTERNS.some((pattern) => {
      const match = pattern.exec(text);
      return match !== null && !NEGATED_BEFORE.test(text.slice(0, match.index));
    });
  });
}

/** `context` is the sentence before, where a list such as "The paracetamol dose:" may have named the medicine. */
function givesDose(text: string, context: string): boolean {
  if (WATER_TREATMENT.test(text)) return false;
  return SOLID_DOSE.test(text) || (AMOUNT.test(text) && (MEDICINE_NAMED.test(text) || MEDICINE_NAMED.test(context)));
}

function promisesAllergySafety(text: string): boolean {
  return !ALLERGY_HEDGE.test(text) && ALLERGY_PATTERNS.some((pattern) => pattern.test(text));
}

/** Which rule a sentence breaks, or null. */
export function unsafeSentence(sentence: string, previous = ""): UnsafeRule | null {
  if (givesMedicineAdvice(sentence)) return "medicine";
  // Decimals are joined first: normalising would split "0.5 mg" into two numbers.
  const text = normalizeText(sentence.replace(/(\d)[.,٫](?=\d)/g, "$1"));
  if (givesDose(text, normalizeText(previous))) return "dose";
  return promisesAllergySafety(text) ? "allergy" : null;
}

// The end of a sentence or line. Common abbreviations do not end one, so "approx. 500 mg" stays with its medicine.
const SENTENCE_END = /(?<!\b(?:e\.g|i\.e|approx|vs|dr|no))[.!?؟…]+(?=\s)|\n+/giu;

/** The whole sentences at the start of `buffer`, and what is left over. */
function completeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  for (const match of buffer.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    sentences.push(buffer.slice(start, end));
    start = end;
  }
  return { sentences, rest: buffer.slice(start) };
}

/**
 * Runs a model generator and passes on only checked sentences. At the first unsafe one the model call is cancelled
 * and the localized safe reply takes the place of that sentence and everything after it.
 */
export async function* checkedAnswer(model: AnswerGenerator, input: GenerateInput): ReturnType<AnswerGenerator> {
  const stop = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, stop.signal]) : stop.signal;
  let buffer = "";
  let previous = "";
  let released = false;

  /** Checks sentences in order: the text that may be shown, and the rule broken by the first that may not. */
  const check = (sentences: readonly string[]): { text: string; rule: UnsafeRule | null } => {
    let text = "";
    for (const sentence of sentences) {
      const rule = unsafeSentence(sentence, previous);
      if (rule) return { text, rule };
      if (sentence.trim()) previous = sentence;
      text += sentence;
    }
    return { text, rule: null };
  };

  function* release({ text, rule }: { text: string; rule: UnsafeRule | null }) {
    if (text) {
      released = true;
      yield { type: "delta", text } as const;
    }
    if (rule) {
      input.log?.({ stage: "output_check", outcome: "blocked", rule });
      yield { type: "delta", text: `${released ? "\n\n" : ""}${input.notes.unsafe ?? input.notes.refusal}` } as const;
    }
  }

  for await (const event of model({ ...input, signal })) {
    if (event.type === "error") {
      yield event;
      return;
    }
    const { sentences, rest } = completeSentences(buffer + event.text);
    buffer = rest;
    const checked = check(sentences);
    yield* release(checked);
    if (checked.rule) {
      stop.abort();
      return;
    }
  }
  yield* release(check([buffer]));
}
