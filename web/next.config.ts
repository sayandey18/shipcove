import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
const wordpressHost = process.env.WORDPRESS_HOSTNAME || (process.env.WORDPRESS_URL ? new URL(process.env.WORDPRESS_URL).hostname : "");
const indexable = process.env.SITE_INDEXABLE === "true";
// Only over HTTPS: on http://localhost, Safari would "upgrade" the site's own files to https and fail to load them.
const httpsSite = (process.env.SITE_URL ?? (process.env.VERCEL ? "https://" : "")).startsWith("https://");

/**
 * Content Security Policy: everything comes from this site, apart from
 * images on the WordPress host. No third-party scripts, frames or fonts.
 * Next.js needs inline scripts for static pages ('unsafe-inline'; a nonce
 * would make every page dynamic), and React's dev tools need 'unsafe-eval'
 * in development only.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${wordpressHost ? ` https://${wordpressHost}` : ""}`,
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(httpsSite ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Previews, staging and local builds never show up in search results.
  ...(indexable ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  trailingSlash: false,
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: wordpressHost ? [{ protocol: "https", hostname: wordpressHost, pathname: "/wp-content/uploads/**" }] : [],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      { source: "/home", destination: "/", permanent: true },
      { source: "/downloads", destination: "/download", permanent: true },
      { source: "/privacy-policy", destination: "/privacy", permanent: true },
      { source: "/contact-us", destination: "/contact", permanent: true },
      { source: "/about-us", destination: "/about", permanent: true },
    ];
  },
};

export default nextConfig;
