import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { JsonLd } from "@/components/JsonLd";
import { AboutPage } from "@/components/pages/AboutPage";
import { env } from "@/lib/env";
import { webPage } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/metadata";
import { getAboutContent, getSettings } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [c, settings] = await Promise.all([getAboutContent(), getSettings()]);
  return pageMetadata({ seo: c.seo, path: "/about", settings });
}

export default async function Page() {
  const { isEnabled: draft } = await draftMode();
  const c = await getAboutContent(draft);
  const site = env().siteUrl;
  return (
    <>
      <JsonLd things={[webPage("AboutPage", c.seo.title, `${site}/about`, site)]} />
      <AboutPage c={c} />
    </>
  );
}
