import type { Release } from "@/lib/github";

/** The newest Shipcove release when this file was written; used only if GitHub can't be reached. */
export const fallbackRelease: Release = {
  version: "0.8.0",
  tag: "v0.8.0",
  url: "https://github.com/sayandey18/shipcove/releases/tag/v0.8.0",
  publishedAt: "2026-12-21T05:14:19Z",
  pluginVersion: "1.2.0",
  assets: {
    windows: { name: "Shipcove-Setup-0.8.0.exe", url: "https://github.com/sayandey18/shipcove/releases/download/v0.8.0/Shipcove-Setup-0.8.0.exe", size: 122452241, sha256: "" },
    deb: { name: "Shipcove-0.8.0-amd64.deb", url: "https://github.com/sayandey18/shipcove/releases/download/v0.8.0/Shipcove-0.8.0-amd64.deb", size: 102267080, sha256: "" },
    appimage: { name: "Shipcove-0.8.0-x86_64.AppImage", url: "https://github.com/sayandey18/shipcove/releases/download/v0.8.0/Shipcove-0.8.0-x86_64.AppImage", size: 126433267, sha256: "" },
    plugin: { name: "shipcove-receiver-1.2.0.zip", url: "https://github.com/sayandey18/shipcove/releases/download/v0.8.0/shipcove-receiver-1.2.0.zip", size: 107652, sha256: "" },
    sums: { name: "SHA256SUMS", url: "https://github.com/sayandey18/shipcove/releases/download/v0.8.0/SHA256SUMS", size: 633, sha256: "" },
  },
};
