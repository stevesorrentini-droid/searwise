import type { Metadata, Viewport } from 'next';
import { ARRIVAL_SCRIPT } from '@/lib/arrival';
import { Cormorant_Garamond, Geist } from 'next/font/google';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const cormorant = Cormorant_Garamond({
  variable: '--font-cormorant',
  subsets: ['latin'],
  weight: ['500', '600'],
  style: ['normal', 'italic'],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://www.searwise.app'),
  alternates: { canonical: '/' },
  title: 'Searwise · Free food cost calculator and kitchen inventory app',
  description:
    'Free food cost and plate cost calculator for restaurants: cost every dish and recipe, test yields, count kitchen inventory, scan invoices, log temps and price your menu to your target food cost %.',
  keywords: ['food cost calculator', 'plate cost calculator', 'recipe costing', 'kitchen inventory app', 'menu pricing', 'restaurant food cost', 'yield test'],
  applicationName: 'Searwise',
  // On the home screen (iPhone): opens full screen, with its own name under the icon.
  appleWebApp: { capable: true, title: 'Searwise', statusBarStyle: 'black-translucent' },
  // The preview card wherever the link is shared; the picture is opengraph-image.png.
  openGraph: {
    type: 'website',
    siteName: 'Searwise',
    url: '/',
    title: 'Searwise · Free food cost calculator and kitchen inventory app',
    description: 'Cost any plate, see your food cost %, count your kitchen, and get the menu price that hits your target.',
  },
  // Google Search Console's ownership check: the code from its "HTML tag" option, set as an environment variable in Vercel.
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#0e0d0c',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // suppressHydrationWarning: the arrival script below may add data-arrival before the app loads.
    <html lang="en" className={`${geistSans.variable} ${cormorant.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Before the first paint: visitors from Instagram open on the plate cost answer (lib/arrival.ts). */}
        <script dangerouslySetInnerHTML={{ __html: ARRIVAL_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
