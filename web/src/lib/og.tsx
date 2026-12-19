import { ImageResponse } from "next/og";

/** The 1200 x 630 share image for a page, in the dark design. Made at build time. */
export const ogSize = { width: 1200, height: 630 };

export function ogImage({ kicker, title, accent }: { kicker: string; title: string; accent?: string }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "radial-gradient(900px 520px at 50% -10%, rgba(99,102,241,.55), rgba(7,8,13,0) 70%), #07080d",
          color: "#f4f5f8",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="64" height="64" viewBox="0 0 512 512">
            <rect width="512" height="512" rx="116" fill="#4f46e5" />
            <path d="M242 84Q156 170 132 292H242Z" fill="#fff" fillOpacity=".78" />
            <path d="M270 84Q356 170 380 292H270Z" fill="#fff" />
            <path d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z" fill="#fff" />
          </svg>
          <span style={{ fontSize: 40, fontWeight: 600, letterSpacing: "-0.02em" }}>Shipcove</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <span style={{ fontSize: 24, letterSpacing: "0.1em", textTransform: "uppercase", color: "#a5b4fc" }}>{kicker}</span>
          <span style={{ fontSize: 78, lineHeight: 1.04, fontWeight: 600, letterSpacing: "-0.04em", display: "flex", flexWrap: "wrap" }}>
            {title}
            {accent ? <span style={{ color: "#c4b5fd", marginLeft: 20 }}>{accent}</span> : null}
          </span>
        </div>
        <span style={{ fontSize: 24, color: "#8f96a5" }}>Free for Windows and Linux · Open source · GPL-2.0-or-later</span>
      </div>
    ),
    ogSize,
  );
}
