import { ogImage, ogSize } from "@/lib/og";
import { getContactContent } from "@/lib/wordpress/queries";

export const size = ogSize;
export const contentType = "image/png";
export const alt = "Shipcove";

export default async function Image() {
  const c = await getContactContent();
  return ogImage({ kicker: c.hero.kicker, title: c.hero.title, accent: c.hero.title_accent });
}
