"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/*
 * The site's only motion script (about 1 KB). It does two small things, and does
 * nothing at all when the visitor asks for reduced motion:
 *
 * 1. Scroll reveals. Blocks below the fold fade and rise in as they come into
 *    view, a few at a time. Blocks already on screen are left alone, so nothing
 *    that has been painted ever disappears, and without JavaScript every block is
 *    simply visible. The look is in motion.css (.mo, .rv, .in).
 * 2. A soft light on the dark cards that follows the pointer (desktop only).
 *
 * It re-runs after each client navigation, since a new page brings new blocks.
 */

/** What reveals on scroll. Heroes are left out: they have their own CSS entrance. */
const REVEAL = [
  ".phead > *",
  ".bento > *",
  ".g2 > *",
  ".g3 > *",
  ".g4 > *",
  ".stats > *",
  ".secgrid > *",
  ".steps3 > *",
  ".plat",
  ".split > *",
  ".pfaq",
  ".tl > li",
  ".psect",
  ".spec",
  ".gc",
  ".scr",
  ".warn",
].join(",");

/** Blocks this big move a little less and skip the blur, which is costly on big areas. */
const LARGE_AREA = 90_000;
/** Pause between blocks that come into view together. */
const STAGGER_MS = 80;
const MAX_STAGGER = 5;

/**
 * Blocks that need no more work: shown by a reveal, or on screen when the script
 * first saw them. A block that is tagged but not shown yet is not in here, so a
 * re-run of the effect picks it up again. (React runs effects twice in
 * development, and a re-run used to skip tagged blocks, which left them blank.)
 */
const done = new WeakSet<Element>();

function reduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Motion() {
  const pathname = usePathname();

  useEffect(() => {
    if (reduced() || !("IntersectionObserver" in window)) return;
    const html = document.documentElement;
    const main = document.getElementById("main");
    if (!main) return;

    const found = Array.from(main.querySelectorAll<HTMLElement>(REVEAL)).filter(
      (el) => !done.has(el) && !el.closest(".hero, .shero"),
    );
    // Reveal a block once: skip anything inside another block that reveals.
    const set = new Set(found);
    const blocks = found.filter((el) => {
      for (let p = el.parentElement; p && p !== main; p = p.parentElement) if (set.has(p)) return false;
      return true;
    });

    const below: HTMLElement[] = [];
    const fold = window.innerHeight;
    for (const el of blocks) {
      // Tagged by an earlier run and still waiting: observe it again.
      if (el.classList.contains("rv")) {
        below.push(el);
        continue;
      }
      const box = el.getBoundingClientRect();
      // Already on screen (or above it): leave it exactly as painted.
      if (box.top < fold * 0.92) {
        done.add(el);
        continue;
      }
      if (box.width * box.height > LARGE_AREA) el.classList.add("rv-lg");
      el.classList.add("rv");
      below.push(el);
    }
    html.classList.add("mo");

    // How it works: hold the connecting line back until the steps are in view,
    // then let motion.css draw it from step to step.
    const sequences = Array.from(main.querySelectorAll<HTMLElement>(".steps3")).filter(
      (el) => !done.has(el) && (el.classList.contains("seq") || el.getBoundingClientRect().top >= fold * 0.92),
    );
    sequences.forEach((el) => el.classList.add("seq"));
    const lines = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          lines.unobserve(e.target);
          done.add(e.target);
          e.target.classList.add("go");
        }
      },
      { rootMargin: "100000px 0px -12% 0px", threshold: 0.35 },
    );
    sequences.forEach((el) => lines.observe(el));
    if (below.length === 0) return () => lines.disconnect();

    const io = new IntersectionObserver(
      (entries) => {
        const showing = entries
          .filter((e) => e.isIntersecting)
          .map((e) => e.target as HTMLElement)
          .sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return ra.top - rb.top || ra.left - rb.left;
          });
        showing.forEach((el, i) => {
          io.unobserve(el);
          done.add(el);
          el.style.setProperty("--d", `${Math.min(i, MAX_STAGGER) * STAGGER_MS}ms`);
          el.classList.add("in");
          // Once shown, hand the block back to its own hover styles.
          window.setTimeout(() => {
            el.classList.remove("rv", "rv-lg", "in");
            el.style.removeProperty("--d");
          }, 1800 + Math.min(i, MAX_STAGGER) * STAGGER_MS);
        });
      },
      // The huge top margin counts everything above the screen as seen, so a
      // block skipped by a fast jump (a link to a section, the End key) still
      // shows when the visitor scrolls back up.
      { rootMargin: "100000px 0px -8% 0px", threshold: 0.08 },
    );
    below.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      lines.disconnect();
    };
  }, [pathname]);

  useEffect(() => {
    if (reduced() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      frame = 0;
      const e = last;
      if (!e || !(e.target instanceof Element)) return;
      const card = e.target.closest<HTMLElement>(".gc");
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - box.left}px`);
      card.style.setProperty("--my", `${e.clientY - box.top}px`);
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = window.requestAnimationFrame(paint);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
