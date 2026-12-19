import "server-only";
import { z } from "zod";

/**
 * Server-side settings, read once and checked. Secrets live only in the host's
 * environment settings (Vercel), never in the repository. "server-only" makes
 * importing this file from client code a build error.
 *
 * Without WORDPRESS_URL the site builds from the approved copy in
 * src/content (local work, CI). On Vercel production every value marked
 * "production" below must be set, or the build stops with a clear message.
 */
const optionalUrl = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v.replace(/\/+$/, "")))
  .pipe(z.url({ protocol: /^https?$/ }).optional());

const optionalSecret = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .pipe(z.string().min(32, "must be at least 32 characters").optional());

const schema = z.object({
  WORDPRESS_URL: optionalUrl.optional(),
  WORDPRESS_HOSTNAME: z.string().trim().optional(),
  REVALIDATE_SECRET: optionalSecret.optional(),
  PREVIEW_SECRET: optionalSecret.optional(),
  WORDPRESS_PREVIEW_USER: z.string().trim().optional(),
  WORDPRESS_PREVIEW_APP_PASSWORD: z.string().trim().optional(),
  CF7_FORM_ID: z.coerce.number().int().positive().optional().catch(undefined),
  CONTACT_FORWARD_SECRET: optionalSecret.optional(),
  SITE_URL: optionalUrl.optional(),
  SITE_INDEXABLE: z.enum(["true", "false"]).optional(),
  GITHUB_REPO: z
    .string()
    .regex(/^[\w.-]+\/[\w.-]+$/)
    .default("sayandey18/shipcove"),
  GITHUB_TOKEN: z.string().trim().optional(),
  VERCEL_ENV: z.string().optional(),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),
  VERCEL_URL: z.string().optional(),
});

export type Env = {
  wordpressUrl: string | undefined;
  wordpressHostname: string | undefined;
  revalidateSecret: string | undefined;
  previewSecret: string | undefined;
  previewAuth: { user: string; password: string } | undefined;
  cf7FormId: number | undefined;
  contactForwardSecret: string | undefined;
  siteUrl: string;
  indexable: boolean;
  githubRepo: string;
  githubToken: string | undefined;
  isProduction: boolean;
};

const PRODUCTION_REQUIRED = ["WORDPRESS_URL", "REVALIDATE_SECRET", "PREVIEW_SECRET", "SITE_URL"] as const;

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Shipcove website settings are not valid:\n${lines.join("\n")}`);
  }
  const e = parsed.data;
  const isProduction = e.VERCEL_ENV === "production";
  if (isProduction) {
    const missing = PRODUCTION_REQUIRED.filter((k) => !e[k]);
    if (missing.length) {
      throw new Error(`Shipcove website: these settings are required on production and missing: ${missing.join(", ")}. See web/.env.example.`);
    }
  }
  const vercelHost = e.VERCEL_PROJECT_PRODUCTION_URL || e.VERCEL_URL;
  const siteUrl = e.SITE_URL ?? (vercelHost ? `https://${vercelHost}` : "http://localhost:3000");
  let hostname = e.WORDPRESS_HOSTNAME || undefined;
  if (!hostname && e.WORDPRESS_URL) hostname = new URL(e.WORDPRESS_URL).hostname;
  return {
    wordpressUrl: e.WORDPRESS_URL,
    wordpressHostname: hostname,
    revalidateSecret: e.REVALIDATE_SECRET,
    previewSecret: e.PREVIEW_SECRET,
    previewAuth:
      e.WORDPRESS_PREVIEW_USER && e.WORDPRESS_PREVIEW_APP_PASSWORD
        ? { user: e.WORDPRESS_PREVIEW_USER, password: e.WORDPRESS_PREVIEW_APP_PASSWORD }
        : undefined,
    cf7FormId: e.CF7_FORM_ID,
    contactForwardSecret: e.CONTACT_FORWARD_SECRET,
    siteUrl,
    indexable: e.SITE_INDEXABLE === "true",
    githubRepo: e.GITHUB_REPO,
    githubToken: e.GITHUB_TOKEN,
    isProduction,
  };
}

let cached: Env | undefined;
export function env(): Env {
  cached ??= readEnv();
  return cached;
}
