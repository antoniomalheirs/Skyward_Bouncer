import type { Metadata, Viewport } from 'next';
import './globals.css'; // Global styles
import { Analytics } from "@vercel/analytics/next"

export const metadata: Metadata = {
  title: 'Skyward Bouncer',
  description: 'An endless jumping arcade game.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Skyward Bouncer',
  },
};

export const viewport: Viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">

      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
        <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7148227280973433" crossOrigin="anonymous"></script>
      </head>
      <body suppressHydrationWarning className="overscroll-none">{children}</body>
      <Analytics />
    </html>


  );
}
