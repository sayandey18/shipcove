import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { JsonLd } from "@/components/JsonLd";
import { ContactPage } from "@/components/pages/ContactPage";
import { env } from "@/lib/env";
import { webPage } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/metadata";
import { getContactContent, getSettings } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [c, settings] = await Promise.all([getContactContent(), getSettings()]);
  return pageMetadata({ seo: c.seo, path: "/contact", settings });
}

export default async function Page() {
  const { isEnabled: draft } = await draftMode();
  const [c, settings] = await Promise.all([getContactContent(draft), getSettings(draft)]);
  const site = env().siteUrl;
  return (
    <>
      <JsonLd things={[webPage("ContactPage", c.seo.title, `${site}/contact`, site)]} />
      <ContactPage c={c} settings={settings} />
    </>
  );
}
