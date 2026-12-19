import { env } from "@/lib/env";
import { getLatestRelease } from "@/lib/github";
import { getHomeContent, getSettings } from "@/lib/wordpress/queries";

/** /llms.txt: a short plain-text guide to the site for AI assistants (llmstxt.org). */
export const revalidate = 3600;

export async function GET() {
  const site = env().siteUrl;
  const [settings, home, release] = await Promise.all([getSettings(), getHomeContent(), getLatestRelease()]);
  const text = `# ${settings.site_name}

> ${settings.description}

${home.hero.lead}

Current version: ${release.version} (Windows 64-bit, Debian/Ubuntu .deb, AppImage). Receiver plugin: ${release.pluginVersion || "see the release"}. Free and open source under GPL-2.0-or-later.

## Pages

- [Home](${site}/): what Shipcove does, how a publish works, security and requirements
- [Download](${site}/download): the desktop app and the Shipcove Receiver plugin
- [About](${site}/about): why the project exists and who builds it
- [Contact](${site}/contact): bug reports, feature requests, security reports and messages
- [Privacy](${site}/privacy): what the app, plugin and website collect

## Docs

- [Setup guide](${settings.docs_url})
- [Source code and releases](${settings.github_url})

## FAQ

${home.faqs.map((f) => `- ${f.question} ${f.answer}`).join("\n")}
`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
