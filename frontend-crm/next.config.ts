import type { NextConfig } from "next";
import { execSync } from "node:child_process";

/**
 * Identifies this build to the browser (NEXT_PUBLIC_CRM_BUILD_ID): the configuration kept across reloads
 * (src/lib/queryPersistence.ts, CRM-158) is discarded when it changes, and open tabs compare it with the server's
 * (`/build-id.json`) to offer "Update available · Refresh" after a deploy (CRM-554). CRM_BUILD_ID wins (set it in CI /
 * deploys); otherwise the git commit, else the package version plus the start time. Works the same for `next dev`
 * (read when the dev server starts) and `next build`.
 *
 * The result is written back to CRM_BUILD_ID: Next.js loads this file in more than one process, and every one of them
 * must agree (a time-based id would otherwise differ between them).
 */
function buildId(): string {
  if (!process.env.CRM_BUILD_ID) {
    let id: string;
    try {
      id = execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      // No git (e.g. a Docker build without .git): the package version alone rarely changes between deploys, so the
      // time is added; a stale copy from the previous deploy must never meet new code.
      // Next.js takes only letters, digits, hyphens and underscores in a deploymentId.
      id = `${(process.env.npm_package_version || "dev").replace(/[^\w-]/g, "-")}-${Date.now().toString(36)}`;
    }
    process.env.CRM_BUILD_ID = id;
  }
  return process.env.CRM_BUILD_ID;
}
const CRM_BUILD_ID = buildId();

/**
 * Same-origin API (CRM-154): the browser calls `/api/...` on this app's own origin and the Next.js server forwards
 * it to the backend, so requests need no CORS preflight. `BACKEND_URL` is read when `next build` / `next dev` loads
 * this file (rewrites are written into the build), so set it at build time. Unset, it is the API on this machine.
 */
const BACKEND_URL = (
  process.env.BACKEND_URL || `http://localhost:${process.env.NEXT_PUBLIC_API_PORT || "8008"}`
).replace(/\/+$/, "");

/**
 * Security headers on every page (code review S4). Framing is refused everywhere except the public web forms, which a
 * company website embeds through their embed code (an iframe), so no other site can lay the CRM under a fake button
 * (clickjacking). HSTS only takes effect once the CRM is served over https; browsers ignore it on plain http.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // The camera (My Profile › photo) and the location (Pulse › Location) stay available to this site; the rest is off.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=()" },
];
const NO_FRAMING = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];
const PAGE_CACHE_HEADERS = [{ key: "Cache-Control", value: "no-cache" }];
/** A web form page (`/web-forms/<slug>`) may be framed by any site; everything else may not. */
const WEB_FORM_PAGE = "/web-forms/:slug";

/** Longest wait for a forwarded API response (Next's default of 30 s is shorter than a large PDF or export). */
const API_PROXY_TIMEOUT_MS = Number(process.env.API_PROXY_TIMEOUT_MS) || 300_000;

const nextConfig: NextConfig = {
  /* config options here */
  env: {
    NEXT_PUBLIC_CRM_BUILD_ID: CRM_BUILD_ID,
  },
  // Version skew protection (CRM-554): asset URLs carry `?dpl=<id>`, and a tab still running an earlier deploy makes a
  // full page load instead of a client-side navigation, so it never mixes old code with new pages.
  deploymentId: CRM_BUILD_ID,
  experimental: {
    agentFeedback: true,
    agentUpgrade: "security",
    proxyTimeout: API_PROXY_TIMEOUT_MS,
    // Forwarded request bodies: Next keeps only the first 10 MB by default (and cuts the rest off silently). The
    // largest body the API takes is a 25 MB development project file (a multipart form, code review P3), so allow a
    // little more than that.
    proxyClientMaxBodySize: "26mb",
  },
  cacheComponents: true,
  // React Compiler (babel-plugin-react-compiler): memoizes components and hooks at build time, so fewer
  // re-renders without hand-written useMemo / useCallback. Components it can't prove safe are skipped, not failed.
  reactCompiler: true,
  partialPrefetching: true,
  turbopack: {
    // exceljs's unzipper (0.12, pinned by the package.json override for its security fixes) has an S3 reader that
    // requires '@aws-sdk/client-s3' only when called. The CRM never calls it, but the bundler resolves the require
    // anyway and fails, so it resolves to an empty module instead.
    resolveAlias: {
      "@aws-sdk/client-s3": "./src/lib/emptyModule.ts",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  allowedDevOrigins: ['103.30.73.127', '10.0.32.127'],
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Every path but a web form page; `/` on its own, since the pattern below needs at least one character.
      { source: "/", headers: NO_FRAMING },
      { source: "/:path((?!web-forms/).+)", headers: NO_FRAMING },
      { source: WEB_FORM_PAGE, headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      // Page HTML (CRM-554): prerendered pages otherwise go out as `s-maxage=31536000`, which a caching proxy in front of
      // the CRM would keep for a year, serving the previous deploy's page (and its removed scripts) after an update.
      // `no-cache` makes every cache check with this server first; an unchanged page is still a quick 304. Hashed
      // files under /_next/static keep Next's `public, max-age=31536000, immutable` (it can't be overridden).
      { source: "/", headers: PAGE_CACHE_HEADERS },
      { source: "/:path((?!_next/|api/).+)", headers: PAGE_CACHE_HEADERS },
    ];
  },
  // Forward every browser API call to the backend (before any page). Calls made straight to NEXT_PUBLIC_API_URL skip this.
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/api/:path*",
          destination: `${BACKEND_URL}/api/:path*`,
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    return [
      {
        // Currencies became a tab of Company Formats (CRM-294).
        source: '/admin/currencies',
        destination: '/admin/company-formats?tab=currencies',
        permanent: true,
      },
      {
        // One person's Pulse was a page of its own until CRM-733: the links of older emails still open it.
        source: '/pulse/:username',
        destination: '/pulse?person=:username',
        permanent: true,
      },
      {
        source: '/contact',
        destination: '/contacts',
        permanent: true,
      },
      {
        source: '/contact/:path*',
        destination: '/contacts/:path*',
        permanent: true,
      },
      {
        source: '/organisation',
        destination: '/organizations',
        permanent: true,
      },
      {
        source: '/organisation/:path*',
        destination: '/organizations/:path*',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
