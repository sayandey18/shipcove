import { describe, expect, it } from "vitest";
import { parseSha256Sums, toRelease } from "@/lib/github";

const asset = (name: string, size = 100) => ({ name, size, browser_download_url: `https://github.com/o/r/releases/download/v0.6.1/${name}` });
const release = (tag: string, extra: object = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/o/r/releases/tag/${tag}`,
  draft: false,
  published_at: "2026-12-19T07:53:09Z",
  assets: [asset(`Shipcove-Setup-${tag.slice(1)}.exe`), asset(`Shipcove-${tag.slice(1)}-amd64.deb`), asset(`Shipcove-${tag.slice(1)}-x86_64.AppImage`), asset("shipcove-receiver-1.1.1.zip"), asset("SHA256SUMS")],
  ...extra,
});

describe("toRelease", () => {
  it("reads the newest published release, pre-releases included, and skips drafts", () => {
    const r = toRelease([release("v0.7.0", { draft: true }), release("v0.6.1", { prerelease: true }), release("v0.6.0")]);
    expect(r?.version).toBe("0.6.1");
    expect(r?.pluginVersion).toBe("1.1.1");
    expect(r?.assets.windows?.name).toBe("Shipcove-Setup-0.6.1.exe");
    expect(r?.assets.appimage?.url).toMatch(/x86_64\.AppImage$/);
  });

  it("adds checksums when SHA256SUMS was read", () => {
    const sums = parseSha256Sums(`${"a".repeat(64)}  Shipcove-Setup-0.6.1.exe\n${"b".repeat(64)} *shipcove-receiver-1.1.1.zip\nnot a line`);
    const r = toRelease([release("v0.6.1")], sums);
    expect(r?.assets.windows?.sha256).toBe("a".repeat(64));
    expect(r?.assets.plugin?.sha256).toBe("b".repeat(64));
  });

  it("returns null for anything that isn't a release list with app files", () => {
    expect(toRelease({ message: "rate limited" })).toBeNull();
    expect(toRelease([{ ...release("v1.0.0"), assets: [asset("notes.txt")] }])).toBeNull();
  });
});
