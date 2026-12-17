import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SupportWidget } from "@/components/SupportWidget";
import { I18nProvider } from "@/i18n/client";
import { dictFor } from "@/i18n/dict";
import { getLocale } from "@/i18n/server";
import "./globals.css";

const inter = Inter({ subsets: ["latin", "vietnamese"], variable: "--font-inter", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const t = dictFor(await getLocale());
  return { title: t.meta.title, description: t.meta.description };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={inter.variable}>
      <body>
        <I18nProvider locale={locale}>
          <div className="app">
            <Header />
            <main className="app__main">{children}</main>
            <Footer />
          </div>
          <SupportWidget />
        </I18nProvider>
      </body>
    </html>
  );
}
