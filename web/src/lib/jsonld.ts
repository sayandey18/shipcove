import type { Faq, Settings } from "@/content/types";
import type { Release } from "./github";

/** Structured data (schema.org JSON-LD) for search engines and AI assistants. */

type Thing = Record<string, unknown>;

export function organization(settings: Settings, siteUrl: string): Thing {
  return {
    "@type": "Organization",
    "@id": `${siteUrl}/#organization`,
    name: settings.site_name,
    url: siteUrl,
    logo: `${siteUrl}/icon.svg`,
    sameAs: [settings.github_url],
  };
}

export function website(settings: Settings, siteUrl: string): Thing {
  return {
    "@type": "WebSite",
    "@id": `${siteUrl}/#website`,
    name: settings.site_name,
    url: siteUrl,
    description: settings.description,
    publisher: { "@id": `${siteUrl}/#organization` },
    inLanguage: "en",
  };
}

export function softwareApplication(settings: Settings, release: Release, siteUrl: string): Thing {
  return {
    "@type": "SoftwareApplication",
    "@id": `${siteUrl}/#app`,
    name: settings.site_name,
    description: settings.description,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Windows 10, Windows 11, Linux",
    softwareVersion: release.version,
    ...(release.publishedAt ? { datePublished: release.publishedAt.slice(0, 10) } : {}),
    downloadUrl: `${siteUrl}/download`,
    license: "https://spdx.org/licenses/GPL-2.0-or-later.html",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    publisher: { "@id": `${siteUrl}/#organization` },
  };
}

export function faqPage(faqs: Faq[]): Thing {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };
}

export function webPage(type: "AboutPage" | "ContactPage" | "WebPage", name: string, url: string, siteUrl: string): Thing {
  return { "@type": type, name, url, isPartOf: { "@id": `${siteUrl}/#website` } };
}

/** Serialises a graph for a script tag. "<" is escaped so text can never close the tag. */
export function jsonLdScript(things: Thing[]): string {
  return JSON.stringify({ "@context": "https://schema.org", "@graph": things }).replace(/</g, "\\u003c");
}
