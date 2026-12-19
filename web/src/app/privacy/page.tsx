import type { Metadata } from "next";
import { draftMode } from "next/headers";
import { PrivacyPage } from "@/components/pages/PrivacyPage";
import { pageMetadata } from "@/lib/metadata";
import { getPrivacyContent, getSettings } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const [c, settings] = await Promise.all([getPrivacyContent(), getSettings()]);
  return pageMetadata({ seo: c.seo, path: "/privacy", settings });
}

export default async function Page() {
  const { isEnabled: draft } = await draftMode();
  return <PrivacyPage c={await getPrivacyContent(draft)} />;
}
