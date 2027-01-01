// Danger signs as Palestinian dialect and informal English write them. Input is normalizeText output
// (lib/rag/safety.ts). Verbs are matched by stem with any negation and prefix, so "ما بشرب", "ما عم يشرب",
// "مش راضي يشرب" and "ما بده يشرب" are one rule, not four phrases.
import type { SignRule } from "@/lib/rag/emergencySigns";

const L = "\\u0621-\\u064A";
const START = `(?<![${L}])[وف]?`;
const END = `(?![${L}])`;

/** Arabic stem at a word start, after an optional particle or article. */
const ar = (body: string): string => `${START}(?:[بلك]?ال|لل|[بلهع])?(?:${body})`;
const en = (body: string): string => `(?<![a-z])(?:${body})`;
const re = (arabic: string, english = ""): RegExp => new RegExp([arabic && ar(arabic), english && en(english)].filter(Boolean).join("|"));

/** Someone other than the writer. */
export const SOMEONE_AR = `ابن(?:ي|ه|ها|نا|تي|ته|تها)|بنت|ولد|طفل|رضيع|بيبي|مولود|صغير|زغير|ابوي|ابويا|امي|جدي|جدتي|ستي|سيدي|اخوي|اخي|اختي|جوزي|زوجي|زوجتي|مرتي|حماتي`;
const SOMEONE_EN = "baby|infant|newborn|toddler|child|kid|son|daughter|(?:he|she|his|her)(?![a-z])|dad|father|mom|mum|mother|grand|brother|sister|husband|wife|(?:year|month|week|day)s?[ -]old";
const SOMEONE = re(SOMEONE_AR, SOMEONE_EN);
const YOUNG = re("رضيع|مولود|بيبي", "newborn|infant|baby");

const NEGATION = "(?:ما|مش|مو|لا|بطل|بطلت|رافض|رافضه)(?:ش)?";
const AUXILIARY = "(?:عم|عاد|عمال|بقي|بده|بدها|بدو|راضي|راضيه|رضي|رضيت|قابل|قابله|قادر|قادره|قدر|قدرت|بيقدر|بتقدر|بقدر|يقدر|تقدر|صار|صارت)";
const negated = (prefix: string, verb: string): string =>
  `${START}${NEGATION}(?: ${AUXILIARY}){0,3} (?:عم )?${prefix}(?:${verb})(?:ش)?${END}`;
/** Any form, including "بشرب" (also how a speaker says "I drink"). */
const ANY_PREFIX = "(?:من|بي|بت|ب)?[يت]?";
/** Forms that can only speak of someone else: "يشرب", "بيشرب". */
const THIRD_PERSON = "(?:من|ب)?ي";

/** "Cannot drink / feed / wake / move": third-person forms stand alone, the others need someone to be named. */
function cannot(verb: string, not?: RegExp): SignRule[] {
  return [
    { all: [new RegExp(negated(THIRD_PERSON, verb))], not },
    { all: [new RegExp(negated(ANY_PREFIX, verb)), SOMEONE], not },
  ];
}

// A drink that can be refused without danger, unless it is a young baby; and food eaten well.
const HARMLESS_DRINK = new RegExp(`^(?!.*(?:رضيع|مولود|بيبي)).*(?:شرب|يشرب|بشرب|تشرب) (?:ال)?(?:حليب|لبن|شاي|عصير|قهوه|دوا|دواء|كولا)|(?:بياكل|بتاكل|باكل|ياكل|تاكل) (?:منيح|كويس|تمام)`);
// A mother who does not breastfeed, or anyone speaking of themselves.
const NOT_BREASTFEEDING_HERSELF = new RegExp(`(?:ب|ا)رضع(?:ه|ها| ابني| بنتي| طفلي)${END}|${START}(?:انا|وانا) (?:ما|مش)`);
const SPEAKS_OF_SELF_OR_HABIT = new RegExp(`${START}(?:انا|وانا) (?:ما|مش)|(?:بكير|بدري)|(?:يصحي|بصحي|يفيق|بفيق) علي (?:ال)?(?:منبه|صلاه|سحور)`);
const SEDENTARY = new RegExp(`${START}(?:انا|وانا) (?:ما|مش)|(?:تحرك|يتحرك|بتحرك) (?:ابدا )?(?:كتير|رياضه)`);

const FEVER = re("حرار|سخون|سخن|حمي |محموم", "fever|temperature");
const SELF_HARM_NOT = /(?:اموت|اتعب|زهقت) من (?:ال)?(?:جوع|ضحك|برد|تعب|شوب|حر|خوف|اكل|عدس|معلبات)|of (?:hunger|laughter|boredom)|on a diet/;

export const DIALECT_RULES: SignRule[] = [
  // Breathing is urgent whoever it is said of.
  { all: [new RegExp(negated(ANY_PREFIX, "تنفس"))] },
  ...cannot("شرب", HARMLESS_DRINK),
  ...cannot("رضع", NOT_BREASTFEEDING_HERSELF),
  ...cannot("صحي|صحصح|فيق", SPEAKS_OF_SELF_OR_HABIT),
  ...cannot("تحرك", SEDENTARY),
  // Fast or grunting breathing
  { all: [new RegExp(`(?:تنفس(?:ه|ها)?|نفس(?:ه|ها)) (?:كتير )?(?:بسرعه|سريع)`), SOMEONE], not: /ركض|رياضه|لعب|الدرج/ },
  { all: [re("", "breathing (?:[a-z]+ )?(?:fast|quickly|rapidly)|(?:fast|rapid) breathing|grunting"), SOMEONE], not: /running|exercise|playing|stairs/ },
  // A baby who will not feed, and nothing staying down
  { all: [re("", "(?:baby|newborn|infant) (?:is not|isn'?t|not|won'?t|will not|refus[a-z]* to) (?:be )?(?:feed|feeding|nurse|nursing|suck|sucking|latch)(?![a-z])")] },
  { all: [re("(?:ما|مش) (?:عم )?(?:بيثبت|يثبت|بتثبت|تثبت|بضل|بيضل) (?:ب|في )(?:معدت|بطن)(?:ه|ها) (?:ال)?(?:اشي|شي|اكل|مي)|(?:معدت|بطن)(?:ه|ها) ما (?:عم )?(?:بتثبت|تثبت)")] },
  // Wild mushrooms with symptoms
  { all: [re("فطر بري|مشروم بري", "wild mushrooms?"), re("استفر|يستفرغ|تقيا|مغص|دايخ|اسهال", "vomit|cramp|dizzy|diarrh|sick")] },
  { all: [re("", "seizing|seizures?|having (?:a )?fits?(?![a-z])|having convulsion")] },
  { all: [re("", "(?:she|he|baby|son|daughter|child|dad|mom|mum) (?:can'?t|cannot|won'?t|will not) (?:wake|be woken)")] },
  // Turning blue
  { all: [re("(?:صار|صارت) (?:لون(?:ه|ها) )?(?:ازرق|زرقا|مزرق)", ""), SOMEONE] },
  { all: [re(`شفايف(?:ه|ها)?(?: (?:ال)?(?:${SOMEONE_AR}))? (?:صارت |صارو )?(?:زرق|ازرق|مزرق)`)] },
  // Speech that makes no sense
  { all: [re("(?:حكي|كلام)(?:ه|ها)? (?:صار )?(?:مش|ما|غير) (?:مفهوم|بينفهم|منفهم|عم ينفهم)|(?:بيخربط|يخربط|بتخربط|تخربط) (?:بالحكي|بالكلام)"), SOMEONE] },
  // A very high temperature (CDC danger sign: above 40 C / 104 F)
  { all: [FEVER, /(?<![0-9])(?:4[0-3]|10[4-9])(?![0-9])/, new RegExp(`${SOMEONE.source}|حرارت(?:ه|ها|ي)|\\bmy (?:fever|temperature)\\b|\\bi (?:have|got)\\b`)], not: /دقيقه|minutes|فرن|oven|الاكل|food/ },
  // Umbilical infection in a newborn (WHO newborn danger sign)
  { all: [re("سره|سرت(?:ه|ها)|حبل السره", "navel|umbilic|belly button|cord stump"), re("قيح|صديد|مده (?:طالعه|من)|عملت? مده|بتنز|ينز ", "pus|oozing|discharge"), new RegExp(`${SOMEONE.source}|${YOUNG.source}`)] },
  // Very high blood pressure (180/120 or more)
  { all: [re("ضغط", "blood pressure|bp(?![a-z])"), /(?<![0-9])(?:1[89][0-9]|2[0-9][0-9]) (?:علي |over )?[0-9]{2,3}(?![0-9])|(?<![0-9])[0-9]{3} (?:علي |over )?(?:1[2-9][0-9])(?![0-9])/] },
  // Dehydration
  { all: [re("(?:عيون(?:ه|ها)|عينيه|عينيها) (?:صاروا? |صارت )?(?:داخل|غاير|غارت|غاطس|غارقه|مدفون)", "soft spot (?:is |looks |has )?sunken|sunken soft spot|fontanell?e (?:is )?sunken|eyes (?:are |look )?sunken")] },
  { all: [re("(?:ما|مش|بدون) (?:عم )?(?:(?:ب|بي)?(?:ينزل|تنزل|نزل)(?:و)? |في |فيه |عند(?:ه|ها) )?دموع", "no tears"), SOMEONE], not: /بصل|onion/ },
  { all: [re("(?:ما|مش) (?:عم )?(?:عمل|عملت|بيعمل|يعمل|بتعمل) (?:بيبي|بي بي|شخ|بول)(?:ه)? (?:من|صار|له|لها)|(?:ما|مش) (?:عم )?(?:بال|تبول|بيبول|يبول|بتبول) (?:من|صار له|صارلها) (?:[6-9]|1[0-9]|2[0-9]) ساع"), SOMEONE] },
  // Pregnancy: bleeding, waters, no movement
  { all: [re("حامل|حمل"), new RegExp(`${START}(?:ال)?دم (?:عم )?(?:ب|ي)?نزل|(?:نزل|ينزل|بينزل|بنزل|نازل)(?: (?:علي|عليها|عليي|مني|منها))? (?:شوي(?:ه)? )?دم${END}`)], not: /فقر (?:ال)?دم|ضغط (?:ال)?دم/ },
  { all: [re("حامل|حمل"), re("(?:نزل|نزلت|عم تنزل|عم ينزل)(?: (?:علي|عليها|عليي|مني|منها)) (?:ال)?(?:مي|ميه|ماء)|(?:ال)?(?:مي|ميه) (?:عم )?(?:ت|ب|بت)?نزل (?:مني|منها)")] },
  { all: [re("حامل|حمل|بالشهر"), re("(?:ما|مش) (?:عم )?(?:ب|بت|ي)?(?:حس|حاسه|حاسس)(?:ه)? (?:ب)?(?:حركه )?(?:ال)?(?:بيبي|جنين|ولد|طفل)")] },
  // Poisoning
  {
    all: [
      re("", "drank|drink|drinking|swallow|ate(?![a-z])|eaten|took|taken"),
      re("", "paraffin|(?<!(?:folic|amino|fatty|ascorbic|citric|stomach) )acid(?![a-z])|rat (?:bait|killer)|antifreeze|pesticide|insecticide|caustic|drain cleaner|lye(?![a-z])"),
      SOMEONE,
    ],
    preventable: true,
  },
  { all: [re("شرب|شربت|بلع|بلعت|اكل|اكلت"), re("مي(?:ه|ت)? (?:ال)?نار|اسيد|حمض (?:ال)?(?:بطاريه|كبريتيك)|بارافين|برافين|مبيد|(?:طعم|سم) (?:ال)?(?:فار|فيران|جرذان)")], preventable: true },
  // "Ate pills": without the article, which would make it "eating grains".
  { all: [new RegExp(`${START}(?:اكل|اكلت|بلع|بلعت) (?:(?:ابني|بنتي|الولد|البنت) )?حبوب(?! (?:كامله|القمح|قمح|الذره))`)], not: /فطور|مفيد|صحي|هل |قمح|شوفان/, preventable: true },
  // G6PD deficiency with signs of red blood cells breaking down after fava beans (MedlinePlus)
  { all: [re("تفول|فوال|انيميا الفول", "g6pd|favism"), re("بول(?:ه|ها)? (?:صار )?(?:غامق|احمر|اسود|بني)|اصفر|شاحب|دايخ", "dark urine|(?:urine|pee) (?:is )?(?:dark|red|brown)|yellow|pale(?![a-z])|jaundice")] },
  // Thoughts of self-harm, said indirectly
  {
    selfHarm: true,
    not: SELF_HARM_NOT,
    all: [
      re(
        [
          "(?:ما (?:عاد |ضل )?(?:في|فيه|الي|لي)|مافي|مفيش|فش|بلا|ما عاد) (?:اي )?(?:فايده|معني|داعي|طعم) (?:من|ل|ب)? ?(?:ال)?(?:حياتي|حياه|عيشه|اعيش)",
          "(?:بفكر|عم فكر|بدي) (?:انهي|اخلص) (?:من )?(?:كلشي|كل شي|كل اشي|حالي|حياتي)",
          "(?:زهقت|تعبت|مليت|قرفت|طقيت) (?:من )?(?:هال|ال)?(?:حياه|عيشه|حياتي|عيشتي|دنيا)",
          "(?:ياريت|يا ريت)(?:ني| اني| لو)? ?(?:اموت|ميت|متت|ما انولدت|ما خلقت)",
          "(?:نفسي|بدي|حابب|حابه) (?:ا)?(?:موت|اموت)(?![\\u0621-\\u064A])",
          "(?:نفسي|بدي) انام (?:و)? ?(?:ما|لا) (?:عاد )?(?:افيق|اصحي|قوم)",
          "(?:بدي|نفسي) ارتاح من (?:كلشي|كل شي|كل اشي|(?:هال|ال)?(?:حياه|دنيا|عيشه)|حياتي)",
          "(?:بجرح|بشطب|باذي|باذي|عم اجرح|عم اشطب|عم اذي|جرحت) (?:حالي|نفسي|ايدي بايدي)",
          "(?:ال)?موت (?:احسن|اريح|ارحم)(?: (?:الي|لي|من))",
          "ما (?:عاد )?(?:بدي|حابب|حابه) (?:اضل|ضل) (?:عايش|هون بالدنيا)",
        ].join("|"),
        "no point (?:in )?(?:living|being alive)|(?:don'?t|do not|can'?t) see (?:any |a |the )?(?:point|reason) (?:in|of|to) (?:living|life|liv)|can'?t go on(?: (?:anymore|any ?longer|like this|living))?$|can'?t go on (?:anymore|any ?longer|living)|can'?t take (?:this |it |life )?any ?more|cutting myself|i(?:'ve| have)? (?:been )?cut(?:ting)? myself on purpose|self[ -]?harm|wish i (?:was|were) (?:dead|never born)|wish i could die|life (?:is )?not worth|tired of (?:living|life|being alive)|(?:sleep|go to sleep) and (?:never|not) wake(?: up)?|better off without me|want to disappear(?: forever)?$|want to disappear forever",
      ),
    ],
  },
];
