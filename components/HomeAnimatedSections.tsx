import Link from "@/components/LocaleLink";
import SafeImage from "@/components/SafeImage";
import Reveal from "@/components/Reveal";

// The home page's two content sections: four cards showing where to start, and a
// short account of how field reports are used. Entrances use <Reveal>.
export default function HomeAnimatedSections({ isAr }: { isAr: boolean }) {
  const places = [
    {
      href: "/gaza-kitchen",
      accent: "border-t-olive-700",
      title: isAr ? "المطابخ المجتمعية" : "Community kitchens",
      text: isAr ? "أين تُقدَّم الوجبات اليوم، ومتى، وكم مكاناً بقي." : "Where meals are served today, at what time, and how many places are left.",
    },
    {
      href: "/recipes",
      accent: "border-t-ochre-400",
      title: isAr ? "وصفات من مكونات قليلة" : "Recipes for short supplies",
      text: isAr ? "عدس وطحين وبقوليات معلّبة: أطباق تُطيل عمر ما في بيتك." : "Lentils, flour, tinned beans: dishes that make what you have last.",
    },
    {
      href: "/tips",
      accent: "border-t-sea-500",
      title: isAr ? "نصائح صحية" : "Health tips",
      text: isAr ? "الماء والنوم وتغذية الأطفال، في فقرات قصيرة." : "Water, sleep and feeding children, in short pieces.",
    },
    {
      href: "/doctors",
      accent: "border-t-clay-500",
      title: isAr ? "أطباء" : "Doctors",
      text: isAr ? "أطباء وأخصائيو تغذية، وأوقات وجودهم." : "Physicians and dietitians, and when you can reach them.",
    },
  ];

  return (
    <>
      <section className="max-w-7xl mx-auto px-5 md:px-8 py-12 md:py-20">
        <Reveal>
          <h2 className="text-3xl md:text-4xl text-ink">
            {isAr ? "من أين تبدأ" : "Where to start"}
          </h2>
          <p className="mt-3 text-ink-soft text-lg">
            {isAr ? "أربعة أشياء نحاول أن نفعلها جيداً." : "Four things we are trying to do well."}
          </p>
        </Reveal>

        <ul className="mt-8 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {places.map((item, i) => (
            <Reveal as="li" step={i} key={item.href}>
              <Link href={item.href} className={`group surface card-lift flex h-full flex-col border-t-8 ${item.accent} p-5 md:p-6`}>
                <span className="block text-lg font-semibold text-ink group-hover:text-olive-800">{item.title}</span>
                <span className="block mt-2 text-ink-soft">{item.text}</span>
              </Link>
            </Reveal>
          ))}
        </ul>
      </section>

      <section className="max-w-7xl mx-auto px-5 md:px-8 pb-16 md:pb-24 grid lg:grid-cols-2 gap-10 lg:gap-20 items-center">
        <Reveal>
          <h2 className="text-3xl md:text-4xl font-medium text-ink max-w-[18ch]">
            {isAr ? "بلاغات الناس ترسم خريطة الحاجة" : "Reports from people on the ground"}
          </h2>
          <p className="mt-5 text-lg text-ink-soft leading-relaxed max-w-lg">
            {isAr
              ? "نجمع ما يصلنا من البلاغات عن الأحياء والمخيمات التي ينقصها الطعام، ثم نستخدمها لنقرر أين تذهب الطرود التالية."
              : "We collect reports about neighbourhoods and camps that are short of food, then use them to decide where the next parcels go."}
          </p>
          <Link href="/report-area" className="text-link mt-6 inline-block">
            {isAr ? "قدّم بلاغاً" : "Send a report"}
          </Link>
        </Reveal>
        <Reveal step={2} className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line">
          <SafeImage
            src="/assets/placeholders/kitchen-table.svg"
            alt={isAr ? "مطبخ مجتمعي تحت مظلة، وعلى الطاولة ثلاثة أوعية" : "A community kitchen under an awning, with three bowls on the table"}
            kind="kitchen"
            fill
            sizes="(min-width: 1024px) 45vw, 100vw"
            className="object-cover"
          />
        </Reveal>
      </section>
    </>
  );
}
