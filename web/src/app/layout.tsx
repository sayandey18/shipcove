import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { draftMode } from "next/headers";
import { Footer } from "@/components/layout/Footer";
import { Nav } from "@/components/layout/Nav";
import { Motion } from "@/components/Motion";
import { env } from "@/lib/env";
import { getMenus, getSettings } from "@/lib/wordpress/queries";
import "./globals.css";

// Self-hosted fonts: no request leaves the site for them.
const inter = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});
const mono = localFont({
  src: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  return {
    metadataBase: new URL(env().siteUrl),
    applicationName: settings.site_name,
    title: { default: settings.site_name, template: `%s · ${settings.site_name}` },
    description: settings.description,
  };
}

export const viewport: Viewport = { themeColor: "#07080d", colorScheme: "dark" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { isEnabled: draft } = await draftMode();
  const [settings, menus] = await Promise.all([getSettings(draft), getMenus(draft)]);
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`} data-scroll-behavior="smooth">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {draft ? (
          <p role="status" style={{ margin: 0, padding: "8px 16px", background: "#4f46e5", color: "#fff", fontSize: "13px", textAlign: "center" }}>
            Preview of unpublished changes. <a href="/api/preview/exit" style={{ color: "#fff", fontWeight: 600 }}>Leave preview</a>
          </p>
        ) : null}
        <div className="page">
          <Nav items={menus.primary} settings={settings} />
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <Footer groups={menus.footer} settings={settings} />
        </div>
        <Motion />
      </body>
    </html>
  );
}
