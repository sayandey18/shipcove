import type { Metadata } from "next";
import type { Seo, Settings } from "@/content/types";
import { env } from "./env";

/**
 * Page metadata from the WordPress SEO fields, after next-wp's
 * lib/metadata.ts: title, description, canonical URL, Open Graph and
 * Twitter tags. Pages are kept out of search engines unless SITE_INDEXABLE
 * is "true" (production only), or when an editor ticks "Hide from search".
 */
export function pageMetadata({ seo, path, settings }: { seo: Seo; path: string; settings: Settings }): Metadata {
  const { siteUrl, indexable } = env();
  const image = seo.image ?? settings.default_share_image;
  const url = new URL(path, siteUrl).toString();
  const index = indexable && !seo.noindex;
  return {
    title: { absolute: seo.title },
    description: seo.description,
    alternates: { canonical: url },
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: "website",
      url,
      siteName: settings.site_name,
      title: seo.title,
      description: seo.description,
      locale: "en_US",
      // Without an image from WordPress, Next.js uses the page's generated opengraph-image.
      ...(image ? { images: [{ url: image.url, width: image.width, height: image.height, alt: image.alt || seo.title }] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
      ...(image ? { images: [image.url] } : {}),
    },
  };
}
