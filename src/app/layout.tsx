import type { ReactNode } from "react";
import "./globals.css";
import { PwaRegister } from "@/components/pwa-register";
import {PWA_ICON_PATHS} from '@/lib/pwa/icons';
import { PLATFORM_NAME } from "@/lib/platform-brand";

export const metadata = {
  title: PLATFORM_NAME,
  description: "Independent fulfillment operations",
  robots: { index: false, follow: false },
  applicationName: PLATFORM_NAME,
  appleWebApp: { capable: true, title: PLATFORM_NAME, statusBarStyle: "default" },
  icons: { apple: PWA_ICON_PATHS.apple },
};

export const viewport = { themeColor: "#031221" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><PwaRegister />{children}</body></html>;
}
