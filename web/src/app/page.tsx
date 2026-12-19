import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { HomeBody } from "@/components/home/sections";
import { JsonLd } from "@/components/JsonLd";
import { env } from "@/lib/env";
import { getLatestRelease } from "@/lib/github";
import { faqPage, organization, softwareApplication, website } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/metadata";
import { getHomeContent, getSettings } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [c, settings] = await Promise.all([getHomeContent(), getSettings()]);
  return pageMetadata({ seo: c.seo, path: "/", settings });
}

export default async function HomePage() {
  const { isEnabled: draft } = await draftMode();
  const [c, settings, release] = await Promise.all([getHomeContent(draft), getSettings(draft), getLatestRelease()]);
  const site = env().siteUrl;
  return (
    <>
      <JsonLd things={[organization(settings, site), website(settings, site), softwareApplication(settings, release, site), faqPage(c.faqs)]} />
      <HomeBody c={c} settings={settings} />
    </>
  );
}
