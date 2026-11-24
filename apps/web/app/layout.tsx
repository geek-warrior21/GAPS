import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Baloo_2, Mukta } from "next/font/google";
import "./globals.css";
import messages from "@/messages/en.json";

const baloo2 = Baloo_2({
  subsets: ["latin", "devanagari"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const mukta = Mukta({
  subsets: ["latin", "devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${messages.appName} — ${messages.appSubtitle}`,
  description: messages.tagline,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${baloo2.variable} ${mukta.variable}`}>
      <body className="antialiased font-body text-text bg-ground min-h-screen selection:bg-primary-soft selection:text-primary-deep">
        {children}
      </body>
    </html>
  );
}
