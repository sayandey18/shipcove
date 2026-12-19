import { describe, expect, it } from "vitest";
import { cleanHtml, splitSections } from "@/lib/html";

describe("cleanHtml", () => {
  it("keeps text formatting and safe links only", () => {
    const out = cleanHtml(
      '<h2 id="a" class="x" onclick="evil()">A</h2><p style="color:red">Hi <a href="javascript:alert(1)">x</a> <a href="https://e.com">y</a><script>alert(1)</script><iframe src="x"></iframe></p><p class="wp-block-paragraph"></p>',
    );
    expect(out).toBe('<h2 id="a">A</h2><p>Hi <a>x</a> <a href="https://e.com" rel="noopener noreferrer">y</a></p>');
  });
});

describe("splitSections", () => {
  it("makes one numbered section per heading, with stable anchors", () => {
    const s = splitSections('<p>intro</p><h2 id="p-who">Who we are</h2><p>A</p><h2>Your rights &amp; choices</h2><p>B</p><h2>Your rights &amp; choices</h2>');
    expect(s.map((x) => [x.id, x.title])).toEqual([
      ["p-who", "Who we are"],
      ["your-rights-choices", "Your rights & choices"],
      ["your-rights-choices-2", "Your rights & choices"],
    ]);
    expect(s[0]?.html).toBe("<p>A</p>");
  });
});
