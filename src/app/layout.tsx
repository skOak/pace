import { connection } from 'next/server';
import { headers } from 'next/headers';
import { homeOriginFor } from '@/lib/home-origin';
import type { Metadata, Viewport } from "next";
import { Nunito, DM_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppFrame } from "@/components/AppFrame";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { VisitorTracker } from "@/components/providers/VisitorTracker";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Pace | 找到你的节奏",
  description: "建立对物理时间与认知时间的强映射",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f6fc",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const homeOrigin = process.env.PACE_DEPLOYMENT === 'home'
    ? homeOriginFor((await headers()).get('host')) ?? process.env.PACE_HOME_ORIGIN ?? 'disabled'
    : null;
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`${nunito.variable} ${dmSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col" suppressHydrationWarning>
        <AuthProvider homeOrigin={homeOrigin}>
          {!homeOrigin && <VisitorTracker />}
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[120] focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-glow"
          >
            跳到主要内容
          </a>
          <AppFrame>{children}</AppFrame>
        </AuthProvider>
      </body>
    </html>
  );
}
