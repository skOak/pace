import type { Metadata, Viewport } from "next";
import { Nunito, DM_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";
import { MobileNav } from "@/components/MobileNav";
import { MobileTopBar } from "@/components/MobileTopBar";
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`${nunito.variable} ${dmSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-dvh flex flex-col" suppressHydrationWarning>
        <AuthProvider>
          <VisitorTracker />
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[120] focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-glow"
          >
            跳到主要内容
          </a>
          <Sidebar />
          <MobileTopBar />
          <div className="flex flex-1 flex-col md:pl-[280px]">
            <main
              id="main-content"
              className="mx-auto w-full max-w-[1180px] flex-1 px-4 pt-4 pb-28 sm:px-6 md:px-8 md:pb-12 md:pt-8"
            >
              {children}
            </main>
          </div>
          <MobileNav />
        </AuthProvider>
      </body>
    </html>
  );
}