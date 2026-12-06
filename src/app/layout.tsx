import type { Metadata, Viewport } from "next";
import {
  Aref_Ruqaa,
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
import { PwaProvider } from "@/components/layout/PwaProvider";
import { PinLockProvider } from "@/components/layout/PinLockProvider";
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

const arefRuqaa = Aref_Ruqaa({
  variable: "--font-aref-ruqaa",
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sabr · صبر",
  description: "Personal daily discipline, diary & notes.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Sabr",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2eee6" },
    { media: "(prefers-color-scheme: dark)", color: "#100f0d" },
  ],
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
        arefRuqaa.variable,
        jetbrainsMono.variable,
      ].join(" ")}
    >
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <PwaProvider>
            <PinLockProvider>
              <JournalProvider>{children}</JournalProvider>
            </PinLockProvider>
          </PwaProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
