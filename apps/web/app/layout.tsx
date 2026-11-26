import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import {
  Noto_Sans,
  Noto_Sans_Devanagari,
  Noto_Serif_Devanagari,
  Playfair_Display,
} from "next/font/google";
import "./globals.css";
import messages from "@/messages/en.json";

const playfairDisplay = Playfair_Display({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-playfair",
  display: "swap",
  preload: true,
});

const notoSans = Noto_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans",
  display: "swap",
  preload: true,
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans-devanagari",
  display: "swap",
  preload: false,
});

const notoSerifDevanagari = Noto_Serif_Devanagari({
  subsets: ["devanagari"],
  weight: ["600", "700", "800"],
  variable: "--font-noto-serif-devanagari",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: `${messages.appName} — ${messages.appSubtitle}`,
  description: messages.tagline,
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
      </body>
    </html>
  );
}
