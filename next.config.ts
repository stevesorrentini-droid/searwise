import type { NextConfig } from "next";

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
  async redirects() {
    return [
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
