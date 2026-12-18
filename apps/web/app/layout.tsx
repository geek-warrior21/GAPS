import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";
import { ClientErrorReporter } from "@/components/errors/ClientErrorReporter";
import { PwaManager } from "@/components/pwa/PwaManager";
import messages from "@/messages/en.json";
import { APP_VERSION } from "@/server/env";

const playfairDisplay = localFont({
  src: "./fonts/playfair-display-latin.woff2",
  weight: "600 800",
  variable: "--font-playfair",
  display: "swap",
  preload: true,
});

const notoSans = localFont({
  src: "./fonts/noto-sans-latin.woff2",
  weight: "400 700",
  variable: "--font-noto-sans",
  display: "swap",
  preload: true,
});

const notoSansDevanagari = localFont({
  src: "./fonts/noto-sans-devanagari.woff2",
  weight: "400 700",
  variable: "--font-noto-sans-devanagari",
  display: "swap",
  preload: false,
});

const notoSerifDevanagari = localFont({
  src: "./fonts/noto-serif-devanagari.woff2",
  weight: "600 800",
  variable: "--font-noto-serif-devanagari",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: `${messages.appName} — ${messages.appSubtitle}`,
  description: messages.tagline,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: messages.appName,
  },
  icons: {
    icon: [
      { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  // Session 10: the pilot is invite-only; no page should appear in search results.
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${playfairDisplay.variable} ${notoSans.variable} ${notoSansDevanagari.variable} ${notoSerifDevanagari.variable}`}
    >
      <body className="antialiased font-body text-text bg-ground min-h-screen selection:bg-primary-soft selection:text-primary-deep">
        {children}
        <ClientErrorReporter appVersion={APP_VERSION} />
        <PwaManager />
      </body>
    </html>
  );
}
