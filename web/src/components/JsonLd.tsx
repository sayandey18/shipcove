import { jsonLdScript } from "@/lib/jsonld";

export function JsonLd({ things }: { things: Record<string, unknown>[] }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(things) }} />;
}
