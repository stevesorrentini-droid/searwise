import type { Metadata, Viewport } from 'next';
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
  title: 'Searwise · Know what every plate costs',
  description:
    'Free plate costing calculator for kitchens. Cost any dish, test your yields, and get the menu price that hits your food cost target.',
  openGraph: {
    type: 'website',
    siteName: 'Searwise',
    url: '/',
    title: 'Searwise · Know what every plate costs',
    description: 'Free plate costing calculator. Cost any dish, test your yields, and price to your target food cost %.',
  },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#0e0d0c',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${cormorant.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
