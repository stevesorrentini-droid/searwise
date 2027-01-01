import type { NextConfig } from "next";

// HeyCatch short links: one letter or digit per channel (searwise.app/i for Instagram), each sent to
// the home page with what HeyCatch reads to credit the visit. First match wins.
const CATCH_PLATFORMS: Record<string, string> = {
  x: 'x',
  f: 'facebook',
  i: 'instagram',
  r: 'reddit',
  l: 'linkedin',
  t: 'tiktok',
  y: 'youtube',
  h: 'threads',
  p: 'pinterest',
};

const nextConfig: NextConfig = {
  // Tests build into their own folder, so they can run while `npm run dev` is running.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The local test server hides Next's dev badge: on phone screens it sits over buttons at the bottom
  // of the page (the Contact sheet's Send). `npm run dev` keeps it; the live site never has it.
  ...(process.env.NEXT_DIST_DIR === '.next-test' ? { devIndicators: false as const } : {}),
  cacheComponents: true,
  // The first address, searwise.vercel.app, forwards to the real one, so everyone signs in (and
  // keeps their work) on one site. Only that exact address: previews keep their own URLs.
  // A #fragment (an email sign-in link, a switch from Shakewise) survives the redirect.
  // Security headers on every response (the same set as Shakewise). The Content-Security-Policy only
  // covers what the site never does (being framed by another site, changing <base>, plugins), so it
  // can't block the site's own scripts. The microphone stays on for dictation, on this site only.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Short link for social bios: Instagram shows the address itself on the profile, so the link in
      // bio is searwise.app/ig rather than a long tracking address. Temporary (307), so it can change.
      {
        source: '/ig',
        destination: '/?utm_source=ig&utm_medium=social&utm_content=link_in_bio',
        permanent: false,
      },
      ...Object.entries(CATCH_PLATFORMS).map(([letter, platform]) => ({
        source: `/${letter}`,
        destination: `/?utm_source=${platform}&utm_campaign=heycatch&utm_content=${letter}`,
        permanent: false,
      })),
      {
        source: '/:l([a-z0-9])',
        destination: '/?utm_campaign=heycatch&utm_content=:l',
        permanent: false,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'searwise.vercel.app' }],
        destination: 'https://www.searwise.app/:path*',
        permanent: true,
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
