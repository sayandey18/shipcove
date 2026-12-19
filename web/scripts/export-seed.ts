/**
 * Writes wordpress/seed/content.json from the approved copy in
 * src/content/defaults.ts, so a fresh WordPress shows exactly the approved
 * text. Run after changing defaults.ts:  npm run seed:export
 * (A unit test fails if the committed file is out of date.)
 */
import { writeFileSync } from "node:fs";
import { buildSeed } from "./seed-data.ts";

const out = new URL("../wordpress/seed/content.json", import.meta.url);
writeFileSync(out, JSON.stringify(buildSeed(), null, 2) + "\n");
console.log(`wrote ${out.pathname}`);
