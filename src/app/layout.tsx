import type { Metadata } from "next";
import {
  Atma,
  Hind_Siliguri,
  Inter,
  JetBrains_Mono,
  Kalam,
  Lora,
  Newsreader,
  Noto_Serif_Bengali,
  Tiro_Bangla,
} from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { JournalProvider } from "@/hooks/useJournal";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
});

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin"],
  display: "swap",
  style: ["normal", "italic"],
});

const kalam = Kalam({
  variable: "--font-kalam",
  subsets: ["latin"],
  weight: ["400"],
  display: "swap",
});

const tiroBangla = Tiro_Bangla({
  variable: "--font-tiro-bangla",
  subsets: ["bengali", "latin"],
  weight: ["400"],
  display: "swap",
});

const atma = Atma({
  variable: "--font-atma",
  subsets: ["bengali", "latin"],
  weight: ["400", "500"],
  display: "swap",
});

const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const notoSerifBengali = Noto_Serif_Bengali({
  variable: "--font-noto-bengali",
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "My 30-Day Reset",
  description: "Personal daily checklist and diary.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={[
        inter.variable,
        newsreader.variable,
        lora.variable,
        kalam.variable,
        tiroBangla.variable,
        atma.variable,
        hindSiliguri.variable,
        notoSerifBengali.variable,
        jetbrainsMono.variable,
      ].join(" ")}
    >
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <JournalProvider>{children}</JournalProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
