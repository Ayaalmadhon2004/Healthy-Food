import type { Metadata } from "next";
import { LOCALES, localePath } from "@/lib/i18n-routing";
import { SITE_NAME } from "@/lib/site";
import type { Lang } from "@/lib/types";

type Copy = { title: string; description: string };

const OG_LOCALE: Record<Lang, string> = { ar: "ar_AR", en: "en_US" };

// Canonical URL of this language's page plus hreflang links to every language (and x-default, which
// is the English page). `path` is the page's path without a locale, e.g. "/recipes/3".
export function localizedAlternates(lang: Lang, path: string): NonNullable<Metadata["alternates"]> {
  return {
    canonical: localePath(lang, path),
    languages: {
      ...Object.fromEntries(LOCALES.map((l) => [l, localePath(l, path)])),
      "x-default": localePath("en", path),
    },
  };
}

// The site-wide share card (app/opengraph-image.png).
const SHARE_IMAGE = { url: "/opengraph-image.png", width: 1200, height: 630, alt: SITE_NAME };

// Open Graph and Twitter fields of one page. A page's `openGraph` replaces the layout's as a whole, so
// everything a share preview needs has to be repeated here. `image` is used only when it is a raster
// picture: WhatsApp, Facebook and X do not draw SVG.
export function socialMetadata(input: {
  lang: Lang;
  path: string;
  title: string;
  description: string;
  type?: "website" | "article";
  image?: string | null;
}): Pick<Metadata, "openGraph" | "twitter"> {
  const { lang, path, title, description, type = "website", image } = input;
  const images = [image && !/\.svg(\?|$)/i.test(image) ? { url: image, alt: title } : SHARE_IMAGE];
  return {
    openGraph: { type, siteName: SITE_NAME, title, description, url: localePath(lang, path), locale: OG_LOCALE[lang], images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

// Metadata for a route whose title/description exist in both languages.
export function localizedMetadata(
  lang: Lang,
  path: string,
  copy: Record<Lang, Copy>,
  extra: Metadata = {},
): Metadata {
  const { title, description } = copy[lang];
  return {
    title,
    description,
    alternates: localizedAlternates(lang, path),
    ...socialMetadata({ lang, path, title, description }),
    ...extra,
  };
}

export const NO_INDEX: Metadata = { robots: { index: false, follow: false } };
