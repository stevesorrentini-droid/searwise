import type { MetadataRoute } from 'next';

/** Add to Home Screen: opens full screen with its own icon, like an app (no app store). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Searwise',
    short_name: 'Searwise',
    description: 'Free food cost calculator and kitchen inventory app.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0e0d0c',
    theme_color: '#0e0d0c',
    categories: ['business', 'food', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
