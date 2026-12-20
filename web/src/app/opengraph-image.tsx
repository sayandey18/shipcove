import { ogImage, ogSize } from "@/lib/og";
import { getHomeContent } from "@/lib/wordpress/queries";

export const size = ogSize;
export const contentType = "image/png";
export const alt = "Shipcove";

export default async function Image() {
  const c = await getHomeContent();
  return ogImage({ kicker: "Publish WordPress Studio sites", title: c.hero.title, accent: c.hero.title_accent });
}
