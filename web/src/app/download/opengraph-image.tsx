import { ogImage, ogSize } from "@/lib/og";
import { getDownloadContent } from "@/lib/wordpress/queries";

export const size = ogSize;
export const contentType = "image/png";
export const alt = "Shipcove";

export default async function Image() {
  const c = await getDownloadContent();
  return ogImage({ kicker: c.hero.kicker, title: c.hero.title, accent: c.hero.title_accent });
}
