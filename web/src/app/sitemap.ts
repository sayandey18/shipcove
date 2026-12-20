import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { getLatestRelease } from "@/lib/github";
import { getPrivacyContent } from "@/lib/wordpress/queries";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = env().siteUrl;
  const [release, privacy] = await Promise.all([getLatestRelease(), getPrivacyContent()]);
  const released = release.publishedAt ? new Date(release.publishedAt) : undefined;
  return [
    { url: `${site}/`, lastModified: released, changeFrequency: "weekly", priority: 1 },
    { url: `${site}/download`, lastModified: released, changeFrequency: "weekly", priority: 0.9 },
    { url: `${site}/about`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${site}/contact`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${site}/privacy`, lastModified: privacy.modified ? new Date(privacy.modified) : undefined, changeFrequency: "yearly", priority: 0.3 },
  ];
}
