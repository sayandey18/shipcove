/**
 * The content a page falls back to when WordPress can't answer: the approved
 * copy (defaults.ts) with the last known good WordPress content laid over it
 * (fallback.json, refreshed by `npm run fallback:refresh` before a release).
 */
import { mergeWithDefaults } from "@/lib/wordpress/merge";
import { defaultAbout, defaultContact, defaultDownload, defaultHome, defaultMenus, defaultPrivacy, defaultSettings } from "./defaults";
import saved from "./fallback.json";
import type { Release } from "@/lib/github";
import { fallbackRelease } from "./release";

const defaults = {
  settings: defaultSettings,
  menus: defaultMenus,
  home: defaultHome,
  download: defaultDownload,
  about: defaultAbout,
  contact: defaultContact,
  privacy: defaultPrivacy,
};

export type FallbackContent = typeof defaults & { release: Release };

export const fallback: FallbackContent = {
  ...mergeWithDefaults(defaults, saved),
  release: mergeWithDefaults(fallbackRelease, (saved as { release?: unknown }).release),
};
