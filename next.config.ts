import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Tests build into their own folder, so they can run while `npm run dev` is running.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  cacheComponents: true,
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
