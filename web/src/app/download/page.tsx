import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { JsonLd } from "@/components/JsonLd";
import { DownloadPage } from "@/components/pages/DownloadPage";
import { env } from "@/lib/env";
import { getLatestRelease } from "@/lib/github";
import { softwareApplication } from "@/lib/jsonld";
import { pageMetadata } from "@/lib/metadata";
import { getDownloadContent, getSettings } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [c, settings] = await Promise.all([getDownloadContent(), getSettings()]);
  return pageMetadata({ seo: c.seo, path: "/download", settings });
}

export default async function Page() {
  const { isEnabled: draft } = await draftMode();
  const [c, settings, release] = await Promise.all([getDownloadContent(draft), getSettings(draft), getLatestRelease()]);
  return (
    <>
      <JsonLd things={[softwareApplication(settings, release, env().siteUrl)]} />
      <DownloadPage c={c} release={release} settings={settings} />
    </>
  );
}
