import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

/**
 * Search and AI crawlers may read the site only where SITE_INDEXABLE is
 * "true" (production). Everywhere else (previews, staging, local) nothing is
 * indexed.
 */
export default function robots(): MetadataRoute.Robots {
  const { siteUrl, indexable } = env();
  if (!indexable) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/api/"] },
      { userAgent: ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "PerplexityBot", "Google-Extended"], allow: "/", disallow: ["/api/"] },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
