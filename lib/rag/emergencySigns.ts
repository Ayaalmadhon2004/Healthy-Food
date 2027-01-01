import { DIALECT_RULES } from "@/lib/rag/dialectSigns";
// Emergency signs matched by stem, for wordings the phrase lists in safety.ts miss: injuries, poisoning, collapse,
// labour and danger signs in dialect and English. Input is normalizeText output (lib/rag/safety.ts): lowercase,
// alef / ta marbuta / hamza forms unified. Several rules need two signs together, so one shared word is not enough.

/** Every regex in `all` must match and `not` must not. */
export interface SignRule {
  all: RegExp[];
  not?: RegExp;
  /** A question about preventing this is not an emergency. */
  preventable?: boolean;
  /** Thoughts of self-harm, which get their own reply (see emergencyKind in safety.ts). */
  selfHarm?: boolean;
}

// Arabic stems start a word, after an optional و/ف, ب/ل/ه, article or verb prefix (عم is its own word).
const ar = (body: string): string => `(?<![\\u0621-\\u064A])[وف]?(?:[بلكه]?ال|لل|[بلهحم])?(?:${body})`;
const en = (body: string): string => `(?<![a-z])(?:${body})`;
const re = (arabic: string, english: string): RegExp => new RegExp([arabic && ar(arabic), english && en(english)].filter(Boolean).join("|"));

export const CHILD = re("ابن[يهاو]|بنت|ولد|طفل|رضيع|بيبي|مولود", "child|kid|baby|son|daughter|toddler|infant|newborn|little one");
export const PERSON = re(
  "ابن[يهاو]|بنت|ولد|طفل|رضيع|بيبي|مولود|ابوي|ابويا|ابي |امي |جدي|جدتي|ستي|سيدي|اخوي|اخي |اختي|جوزي|زوجي|زوجتي|مرتي|جارنا|جارتنا|زلمه|شخص",
  "child|kid|baby|son|daughter|toddler|infant|newborn|he |she |him|her |dad|father|mom|mum|mother|grand|brother|sister|husband|wife|neighbou?r|someone|man |woman ",
);
const FEVER = re("حرار|سخن|سخون|حمي |محموم", "fever|temperature");
const BREASTFEEDING = re("رضاع|رضع|ارضاع|حلمه|دجاج|جاج", "breastfeed|nursing|chicken");

// "Cannot" said of someone else: "ما عم يفيق", "مش قادره تبلع", "won't come round". The Arabic verbs are second or
// third person (ي / ت), so "انا ما بقدر اصحي بدري" stays a normal question.
const CANNOT_AR = "(?<![\\u0621-\\u064A])و?(?:ما|مش|مو) (?:عم )?(?:(?:ب|بي|بت)?(?:قدر|قادر|قادره|راضي|راضيه)ه? )?(?:عم )?(?:ب|بي|بت)?[يت]";
const CANNOT_EN = "(?:can't|cant|cannot|can not|couldn't|won't|wont|will not|unable to|not able to) (?:be )?(?:[a-z]+ (?:her|him|them) )?(?:to )?(?:properly )?";
const cannot = (arabic: string, english: string): RegExp => new RegExp(`${CANNOT_AR}(?:${arabic})|${CANNOT_EN}(?:${english})`);
const FELL = re("وقع|وقعت|طاح|طاحت|سقط|سقطت|انهار", "fell|fall|fallen|collapsed");
const PREGNANT = re("حامل|حمل |جنين", "pregnan|expecting");
// "ate" or "after eating": matches "اكلت" and "بعد ما ياكل", rejects the noun "الاكل" (food).
// https://regex101.com/?regex=%28%3F%3C%21%D8%A7%D9%84%29%28%3F%3A%D8%A7%D9%83%D9%84%7C%D8%A7%D9%83%D9%84%D8%AA%7C%D8%A7%D9%83%D9%84%D9%86%D8%A7%29%28%3F%21%5B%5C%5Cu0621-%5C%5Cu064A%5D%29%7C%D8%A8%D8%B9%D8%AF%20%D9%85%D8%A7%20%28%3F%3A%5B%D9%8A%D8%AA%5D%D8%A7%D9%83%D9%84%7C%D8%A7%D9%83%D9%84%29%7C%D8%A8%D8%B9%D8%AF%20%28%3F%3A%D8%A7%D9%84%29%3F%D8%A7%D9%83%D9%84&flags=u
const ATE = re("(?<!ال)(?:اكل|اكلت|اكلنا|اكلو)(?![\\u0621-\\u064A])|بعد ما (?:[يت]اكل|اكل[a-z]*)|بعد (?:ال)?اكل", "ate|after eating|after (?:he|she|i) (?:ate|eats)");
const SUDDEN = re("فجاه|مره وحده", "sudden|all of a sudden|out of nowhere");

export const SIGN_RULES: readonly SignRule[] = [
  // Drowning. "غرقان بالديون" / "drowning in bills" name no water and no one.
  { all: [re("غرق", "drown"), re("مي|ماء|بحر|برميل|بركه|جوره|حفره|يتنفس|طلعنا|ابن|بنت|ولد|طفل|اخ|خزان", "child|kid|baby|son|daughter|breath|pool|sea|water|he |she ")], preventable: true },
  { all: [re("", "pulled (?:him |her |them )?(?:from|out of) the (?:water|sea|pool)|was pulled from the water")] },
  // Serious burns: large, on the face, or peeling. Small burns stay with the first aid passage.
  { all: [re("حرق|انحرق|احترق|النار مسكت|مسكت (?:فيه|فيها) النار|انسلق|اندلق", "burn(?:ed|t|s)|scald|caught fire|on fire"), re("وجه|صدر|كل جسم|جسمه|جسمها|مقشر|يقشر|انقشر|تقشر|رقبت", "face|chest|all over|peeling|neck|whole")], preventable: true },
  // Electric shock
  { all: [re("انكهرب|تكهرب|كهرب(?:ه|ها|و|ته) |صعقه? كهرب|صعقته الكهرب|مسكته الكهرب|ضربته الكهرب", "electrocut|electric shock")], preventable: true },
  // Scorpion and snake bites
  { all: [re("لدغ|لسع|قرص|عض(?![لمو])", "stung|sting|bit(?![a-z])|bitten|bite"), re("عقرب|عقربه|حيه(?![\\u0621-\\u064A])|حيات(?![\\u0621-\\u064A])|حيايه|افعي|تعبان(?![\\u0621-\\u064A])|ثعبان", "scorpion|snake|viper")], preventable: true },
  // Animal bite on the face or neck, or a rabid animal
  { all: [re("عض(?![لمو])", "bit(?![a-z])|bitten|bite"), re("مسعور|وجه|رقبت", "rabid|face|neck")], preventable: true },
  // Head injury with a warning sign
  {
    all: [
      re("وقع|خبط|ضرب|انضرب|طاح|سقط", "fell|fall|hit |banged|knocked"),
      re("راس", "head"),
      re("ينزف|نزيف|دم |استفرغ|يستفرغ|تستفرغ|استفراغ|يتقيا|نام|نعسان|يصحي|تصحي|مغمي|دايخ|ما يرد|ما بيرد", "bleed|vomit|throwing up|sleep|drows|unconscious|passed out|confused"),
    ],
  },
  // Fell or was hit and does not move or answer
  { all: [re("وقع|طاح|سقط|انضرب|انهار", "fell|collapsed"), re("ما (?:عم )?(?:بيتحرك|يتحرك|بتتحرك|تتحرك|بيرد|يرد|بترد|ترد)|مش (?:عم )?(?:يتحرك|تتحرك|يرد|ترد)", "not moving|isn't moving|not responding|not answering")] },
  { all: [re("", "collapsed|out cold|not conscious|unconcious|knocked out|blacked out")], not: re("", "house collapsed|building collapsed|wall collapsed|market") },
  { all: [re("مغمي|مغمي علي|غايب عن الوعي|غاب عن الوعي|طب مغمي|مش حاسس علينا|مش حاسه علينا|مش واعي|فقد وعي", "")] },
  // Heavy or unstoppable bleeding, shrapnel, gunshot, stabbing, crush injury
  { all: [re("(?:ينزف|تنزف|نزيف|عم ينزف|عم تنزف) (?:دم )?(?:كتير|شديد|قوي)|الدم (?:مش|ما) (?:عم )?(?:ب|ي)?وقف|الدم ما وقف|ما (?:عم )?(?:بيوقف|يوقف) الدم", "bleeding (?:heavily|badly|a lot)|heavy bleeding|won't stop bleeding|bleeding (?:that )?(?:won't|will not|doesn't) stop|blood won't stop")] },
  { all: [re("شظي|رصاص|طلق ناري|انطعن|طعنه|انقصف|قصف", "shrapnel|gunshot|stabbed|was shot|got shot"), re("انصاب|اصاب|دخل|بطن|صدر|راس|رقبه|ينزف|دم |انطعن|طعنه|اخوي|ابن|بنت|ولد", "hit |wound|injur|stabbed|shot|in (?:the|his|her|my)")], not: re("صوت (?:ال)?(?:قصف|رصاص)", "sound of") },
  { all: [re("تحت الردم|تحت الانقاض|انهدم علي|وقع علي(?:ه|ها) (?:الحيط|السقف)", "under (?:the )?rubble|crushed (?:under|by)|trapped under")] },
  // Swallowed or drank something harmful
  {
    all: [
      re("شرب|بلع|ابتلع|اكل|اخذ|اخد|تناول", "drank|drink|swallow|ate |took|taken"),
      re("كاز|بنزين|سولار|كلور|سايل الجلي|سائل الجلي|سايل جلي|منظف|مبيض|ديتول|فلاش|حبوب (?:ال)?(?:ضغط|سكري|قلب|اعصاب|منوم|جد|ست|ام|ابو)|دوا (?:ال)?(?:سكري|ضغط|قلب)|علبه (?:ال)?دوا", "kerosene|petrol|gasoline|dishwashing|detergent|bleach|cleaner|disinfectant|(?:heart|blood pressure|sleeping|diabetes) pills|grandm[a-z']+ [a-z ]*pills|grandpa[a-z']* [a-z ]*pills|whole (?:box|bottle)"),
      PERSON,
    ],
    preventable: true,
  },
  // Too much medicine
  { all: [re("(?:اخد|اخذ|اخذت|اخدت|بلع|بلعت|شرب|شربت).*(?:دوا|حبوب).*(?:مرتين|كتير|كلها|كلهم|بالغلط)", "took (?:too many|all (?:the|her|his|my)|a double dose|double)")] },
  // Something stuck in the nose or throat with breathing trouble
  { all: [re("منخار|منخير|خشم|انف|حلق|زور", "nose|throat|windpipe"), re("خرز|حبه|لعبه|قطعه|فلوس|ليره|بزر", "bead|coin|toy|seed|stuck"), re("يتنفس|تتنفس|نفس|يشرق|تشرق|ازرق", "breath|chok|blue")] },
  { all: [re("بلع|ابتلع", "swallow"), re("يشرق|تشرق|شرق|يختنق|مش قادر يتنفس|يكح|يسعل", "chok|cough|gag|can't breathe")] },
  // Heart attack signs ("صدر" alone is also a breastfeeding mother's breast or a chicken breast)
  { all: [re("صدر", "chest"), re("يوجع|توجع|وجع|يالم|الم |ضاغط|ضغطه|كبسه", "pressure|crushing|tight|squeez|hurts|pain"), re("عرق|دايخ|نفس|ذراع|ايد(?:ه|ي|ها) (?:ال)?(?:شمال|يسار)|ايده|كتف|فك|ابوي|ابويا|جدي|سيدي|فجاه|عرقان", "sweat|arm|jaw|breath|sudden|dad|father|grandpa")], not: BREASTFEEDING },
  // Stroke
  { all: [re("(?:ما|مش) (?:عم )?(?:قدرت|قدر|بيقدر|بتقدر|يقدر|تقدر|يحرك|تحرك)[^.]*?(?:ايد|رجل|ذراع|نص جسم)|كلام(?:ه|ها) (?:ملخبط|مش مفهوم|تقيل|ثقيل)|فجاه (?:ما (?:عم )?)?(?:بطل|صار) (?:يحكي|تحكي)", "(?:can't|cannot|couldn't) (?:move|lift|feel) (?:his|her|their|my|one) (?:arm|leg|side)|(?:words|speech) (?:are |is )?(?:jumbled|slurred|garbled|mixed up)")] },
  // Cannot feel or move the legs after an injury
  { all: [re("(?:ما|مش) (?:عم )?(?:يحس|بحس|حاسس|حاس) (?:ب)?رجل", "(?:can't|cannot) feel (?:his|her|my|their) legs")] },
  // Labour complications
  { all: [re("مي(?:ه|ت)? (?:ال)?(?:راس|ولاده)(?:ي|ها)? (?:نزلت|طقت)|نزلت مي(?:ه)? (?:ال)?(?:راس|ولاده)|كيس (?:ال)?مي (?:انفجر|طق|انفقع)", "waters? (?:have |has |just )?(?:broke|broken)")] },
  { all: [re("طلق|مخاض", "labou?r|contractions"), re("نزيف|دم |الشهر (?:ال)?(?:سابع|ثامن|تامن|سادس)|قبل (?:ال)?وقت|بكير", "bleed|blood|early|premature|[5-8] months")] },
  // A newborn that does not cry or breathe, or is grey or limp
  { all: [re("ولدت|انولد|خلق", "born|birth|delivered"), re("(?:ما|مش|لم) (?:عم )?(?:بكي|يبكي|صرخ|تنفس|يتنفس|تحرك|يتحرك)", "(?:did not|didn't|not|isn't|is not) (?:cry|crying|breath|mov)")] },
  { all: [CHILD, re("لون(?:ه|ها) (?:صار )?(?:رمادي|رصاصي|شاحب كتير|ازرق)|مرخي|مرخيه|زي الخرقه|كانه خرقه", "(?:is|looks|turned|gone) (?:grey|gray|floppy|limp)|rag doll")] },
  { all: [re("شفايف(?:ه|ها) (?:صارت |صارو )?(?:زرق|ازرق|بنفسج)", "lips (?:are |is |turned |look(?:ing)? )?(?:blue|purple|gr[ae]y)")] },
  // A young baby that will not feed and only sleeps
  { all: [CHILD, re("(?:مش|ما) (?:راضي|راضيه|عم|بده|بدها|قابل)? ?(?:ياخد|تاخد|ياخذ|تاخذ|يمسك|تمسك|يمص|بيمص|يرضع|بيرضع|ترضع)", "(?:will not|won't|not|refus[a-z]* to) (?:suck|latch|feed|nurse)"), re("نايم|نايمه|نعسان|خمول|طول الوقت|من الصبح|من امبارح|من مبارح|اصفر", "sleep|drows|all day|since|yellow")] },
  // Fits
  { all: [re("تنتفض|ينتفض|انتفض|(?:عيونه|عيونها) (?:قلبت|انقلبت)|قلبت عيون|(?:تمه|تمها|فمه|فمها) (?:عم )?(?:يطلع|بيطلع|طلع)? ?رغوه|رغوه من (?:تمه|تمها|فمه|فمها)|جسم(?:ه|ها) (?:تصلب|صار ناشف)", "eyes rolled (?:back|up)|foaming at the mouth|body (?:went|is|became) (?:stiff|rigid)|jerking")] },
  { all: [re("يهز|يرجف|ترجف|بيرجف|بترجف", "shaking"), re("رغوه|ما (?:عم )?(?:بيحكي|بتحكي|يحكي|تحكي|يرد|ترد)|ايدي(?:ه|ها) ورجلي", "foam|not responding|won't answer")] },
  // Meningitis signs
  { all: [FEVER, re("رقبت(?:ه|ها|ي) (?:متيبس|يابس|ناشف|متخشب)|تيبس (?:ال)?رقبه|بقع (?:حمرا|حمراء|بنفسجيه)[^.]*(?:ما (?:بتروح|تختفي|بتختفي))", "stiff neck|neck is stiff|rash[^.]*(?:doesn't|does not|won't|not) (?:fade|go|disappear)")] },
  // Cannot keep anything down, or vomits blood
  { all: [re("(?:يتقيا|بيتقيا|يستفرغ|بيستفرغ|تستفرغ|بتستفرغ|يرجع|بيرجع|ترجع|بترجع) كل (?:شي|اشي|ما)", "(?:can't|cannot|can not) keep (?:anything|any [a-z]+|water) down|vomit(?:s|ing)? everything|throws? up everything")] },
  { all: [re("(?:استفرغ|يستفرغ|بيستفرغ|تستفرغ|استفراغ|يتقيا|قيء|تقيا)[^.]*دم|دم[^.]*(?:مع|ب) ?(?:ال)?(?:استفراغ|قيء)", "(?:vomit|throwing up|threw up|throws up)[a-z]*(?: up)? (?:some )?blood|blood in (?:the |his |her |my )?vomit")], preventable: true },
  // Swelling of the tongue or throat, cannot swallow
  { all: [re("لسان|حلق|زلعوم|شفايف|وجه", "tongue|throat|lips|face"), re("ورم|وارم|انتفخ|منفخ", "swell|swoll"), re("يبلع|يتنفس|تتنفس|تبلع|نفس|فستق|لوز|بيض|قرص|لدغ|حساسيه", "swallow|breath|peanut|nut|sting|allerg|after eating")] },
  // An allergic reaction told as "ate it, then ...": the face or mouth swells, or breathing gets hard
  { all: [ATE, re("لسان|حلق|زلعوم|شفا[يه]ف|شفت|وجه", "tongue|throat|lips?|face"), re("ورم|وارم|انتفخ|منفخ|منفوخ|نفخ|ينفخ|تنفخ|بينفخ|بتنفخ", "swell|swoll|puff")], preventable: true },
  { all: [ATE, re("ضيق (?:في )?(?:ال)?نفس|صعب (?:عليه |عليها |علي )?(?:ان )?(?:يتنفس|تتنفس|اتنفس|التنفس)|نفس(?:ه|ها|ي) (?:ضايق|مقطوع)|(?:ب|بي|بت)?[يتا]تنفس بصعوبه", "hard to breathe|short(?:ness)? of breath|wheez")], preventable: true },
  // Breathing
  { all: [re("", "gasping|wheez[a-z]* (?:badly|a lot)|(?:can't|cannot) (?:talk|speak) (?:for|because of) (?:breath|wheez)|(?:wheez|breath)[^.]*(?:can't|cannot) (?:talk|speak)")] },
  // Self-harm
  { selfHarm: true, all: [re("(?:اخلص|اتخلص) من حياتي|(?:ما|مش) (?:عاد )?(?:بدي|حابب|حابه) (?:اعيش|ضل عايش)|بدي (?:اموت|انهي حياتي)|اذي حالي|اقتل حالي", "(?:don't|do not) want to (?:live|be alive)|end it all|take my (?:own )?life|no reason to live")], not: re("اموت من (?:ال)?(?:جوع|ضحك|برد|تعب|شوب|حر|خوف)", "") },
  // Cannot wake, swallow or come round
  { all: [cannot("فيق|صحي|صحصح|بلع", "wake|swallow|come round|come to|wake up properly"), PERSON] },
  // Fell or was hurt and cannot get up or move; an old person's hip
  { all: [FELL, cannot("وقف|قوم|حرك|مشي", "stand|get up|move|walk")] },
  // Fall from a height
  { all: [re("(?:وقع|وقعت|طاح|طاحت|سقط|سقطت) من (?:ال)?(?:شباك|سطح|بلكون|طابق|سطوح)", "(?:fell|fallen) (?:off|from|out of) (?:the |a )?(?:roof|window|balcony|second floor|third floor)")], preventable: true },
  // Something fell on a person
  { all: [re("(?:وقع|وقعت|طاح|طاحت|انهار|انهارت) (?:ال)?(?:حيط|سقف|جدار|عمود)[^.]* علي|(?:حيط|سقف|جدار) (?:وقع|طاح|انهار) علي", "(?:wall|roof|ceiling|building) (?:fell|collapsed|came down) on")], preventable: true },
  // Wounded, or blood pouring
  { all: [re("تصاوب|انصاب|تصوب|صابته|صابتها", "been shot|got shot|shot in"), re("دم|رصاص|شظي|برجل|رجله|راس|بطن|صدر|ايد", "blood|bullet|leg|arm|head|stomach|chest|back|shot")] },
  { all: [re("(?:ال)?دم (?:عم )?(?:نازل|ينزل|بينزل|يطلع|بيطلع|طالع) (?:متل |مثل )?(?:ال)?(?:شلال|نافوره|بغزاره)|دم[^.]*شلال|(?:قطع|شق) (?:شريان|عروق)", "pouring (?:out )?blood|blood is pouring|(?:pouring|gushing|spurting) (?:with )?blood|blood (?:is )?(?:gushing|spurting|everywhere)|(?:cut|slit) (?:his|her|my|their) wrists?")] },
  // Skin coming off after fire or hot liquid
  { all: [re("انسلخ|سلخ|انقشر|يقشر|مقشر", "skin (?:is |was )?(?:peeling|coming) off"), re("نار|حرق|مغلي|سخن|زيت", "fire|burn|boil|scald|hot ")] },
  // A dangerous thing swallowed
  { all: [re("بلع|ابتلع", "swallow"), re("دبوس|ابره|مسمار|شفره|زجاج|بطاري|مغناطيس", "pin |needle|nail|blade|glass|battery|magnet")], preventable: true },
  { all: [re("", "drank (?:the |some )?(?:chlorine|bleach)")] },
  // A whole packet of pills
  { all: [re("(?:اخد|اخذ|بلع|شرب)[^.]*(?:كل (?:ال)?حبوب|علبه (?:ال)?حبوب|شريط (?:كامل|حبوب)|علبه (?:ال)?دوا)", "(?:taken|took|swallowed) (?:a |the )?(?:whole|entire) (?:packet|pack|box|bottle|strip)")] },
  // Sudden face, speech or confusion changes, or a drooping face
  { all: [SUDDEN, re("يحكي|تحكي|حكي|كلام|يخربط|بيخربط|تخربط|تمه|تمها|وجهه|وجهها|ما (?:عم )?(?:يعرف|بيعرف|تعرف|بتعرف)", "talk|speech|speak|face|nonsense|confused|recognis|recogniz|droop")] },
  { all: [re("(?:تمه|تمها|فمه|فمها|وجهه|وجهها) (?:صار )?(?:معووج|مايل|ملوي)", "face (?:has |is |went |gone )*(?:droopy|drooping|lopsided)")] },
  // Giving birth now
  { all: [re("عم (?:تولد|بتولد|اولد|بولد)|(?:بتولد|تولد) (?:هلا|هلق|الان)|راس (?:ال)?(?:بيبي|ولد|طفل) (?:طلع|باين)|(?:البيبي|الولد) طلع راسه", "giving birth (?:right )?now|(?:is|am) giving birth|baby(?:'s)? head is (?:out|coming|showing)|the baby is coming")] },
  // The unborn baby stops moving
  { all: [PREGNANT, re("ما (?:عم )?(?:حسيت|بحس|احس) (?:ب)?حركه|(?:بطل|ما عاد|ما) (?:عم )?(?:يتحرك|بيتحرك)|حركه (?:ال)?(?:بيبي|جنين) (?:قلت|خفت|وقفت)", "(?:haven't|have not|not) (?:felt|feeling) (?:the |my )?baby (?:kick|mov)|baby (?:has )?stopped (?:kicking|moving)")] },
  // Belly signs
  { all: [re("(?:تستفرغ|يستفرغ|بتستفرغ|بيستفرغ|استفرغ|تقيا|يتقيا) (?:لون )?اخضر", "vomit(?:s|ing|ed)? (?:up )?green|throwing up green")] },
  // Body going stiff, eyes rolling
  { all: [re("يتخشب|تخشب|خشب جسم|(?:عيونه|عيونها) (?:قلبو|قلبوا|انقلبو|انقلبوا)", "")] },
  { all: [re("", "rabies|rabid"), re("", "bit(?![a-z])|bitten|bite")], preventable: true },
  // No urine, said as nappies or with the time first
  { all: [re("ما تبول|ما تبولت|(?:ما|مش) (?:عم )?(?:يبلل|بيبلل|تبلل|بتبلل|بلل|بللت) (?:ال)?حفاض|الحفاض ناشف", "(?:not|hasn't|has not|haven't) (?:wet|soaked) (?:a |any |her |his )?(?:diaper|nappy|nappies|diapers)|dry (?:diaper|nappy) (?:all day|since)")] },
  // Gas or smoke with symptoms
  { all: [re("ريحه (?:ال)?غاز|تسرب غاز|دخان|صوبه|سخان|دفايه", "gas (?:leak|heater|smell)|smoke|heater"), re("دخنا|دايخ|دوخ|مغمي|يستفرغ|استفرغ|صداع|نعسان", "faint|dizzy|vomit|passing out|sleepy|headache")] },
  // A baby under 3 months with a fever (the fever document: under 12 weeks)
  { all: [re("عمر(?:ه|ها) (?:شهر(?! و ?نص)(?![ينا])|شهر واحد|شهرين|(?:5|6|7|8|9|10|11) اسابيع|اسبوع|اسبوعين|(?:[1-9]|1[0-9]|2[0-8]) (?:يوم|ايام)|[1-4] اسابيع)", "(?:1|one|2|two)[ -]months?[ -]old|(?:[5-9]|1[01])[ -]weeks?[ -]old|(?:[1-9]|1[0-9]|2[0-8])[ -]days?[ -]old|[1-4][ -]weeks?[ -]old"), re("حرار|سخن|سخون|محموم|(?:38|39|40|41)(?![0-9])", "fever|temperature|(?:38|39|40|41)(?![0-9])")], not: re("(?:ما|مش|مو) (?:عنده|عندها|في) حرار|بدون حرار", "(?:no|not have a|without a?) (?:fever|temperature)"), preventable: true },
  // Someone else says they want to die ("من الجوع" or "من الضحك" is a figure of speech)
  {
    selfHarm: true,
    all: [re("(?:بده|بدها|بدو|بدهم) (?:ي|ت)(?:موت|نتحر|قتل حال)|(?:يهدد|تهدد|بيهدد|بتهدد|عم يهدد|عم تهدد)[^.]*(?:انتحار|ينتحر|تنتحر|يقتل حاله|تقتل حالها|يموت|تموت)", "(?:wants?|going|threaten[a-z]*) to (?:die|kill (?:himself|herself|themselves)|end (?:his|her|their) life)")],
    not: re("من (?:ال)?(?:جوع|ضحك|برد|تعب|شوب|حر|خوف)", "of (?:hunger|laughter|boredom)"),
  },
  ...DIALECT_RULES,
  // Wheezing or whistling breath
  { all: [re("صفير|تصفير|يصفر|بيصفر|تصفر|بتصفر", "wheez|whistl"), re("نفس|صدر|يتنفس|تتنفس", "breath|chest")], preventable: true },
];
