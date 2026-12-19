import type { Release } from "@/lib/github";

/** The newest Shipcove release when this file was written; used only if GitHub can't be reached. */
export const fallbackRelease: Release = {
  version: "0.6.1",
  tag: "v0.6.1",
  url: "https://github.com/sayandey18/shipcove/releases/tag/v0.6.1",
  publishedAt: "2026-12-19T07:53:09Z",
  pluginVersion: "1.1.1",
  assets: {
    windows: { name: "Shipcove-Setup-0.6.1.exe", url: "https://github.com/sayandey18/shipcove/releases/download/v0.6.1/Shipcove-Setup-0.6.1.exe", size: 122340354, sha256: "" },
    deb: { name: "Shipcove-0.6.1-amd64.deb", url: "https://github.com/sayandey18/shipcove/releases/download/v0.6.1/Shipcove-0.6.1-amd64.deb", size: 102042932, sha256: "" },
    appimage: { name: "Shipcove-0.6.1-x86_64.AppImage", url: "https://github.com/sayandey18/shipcove/releases/download/v0.6.1/Shipcove-0.6.1-x86_64.AppImage", size: 126289639, sha256: "" },
    plugin: { name: "shipcove-receiver-1.1.1.zip", url: "https://github.com/sayandey18/shipcove/releases/download/v0.6.1/shipcove-receiver-1.1.1.zip", size: 102465, sha256: "" },
    sums: { name: "SHA256SUMS", url: "https://github.com/sayandey18/shipcove/releases/download/v0.6.1/SHA256SUMS", size: 373, sha256: "" },
  },
};
