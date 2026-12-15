import type { MetadataRoute } from "next";
import {PWA_ICON_PATHS} from '@/lib/pwa/icons';
import { PLATFORM_NAME } from "@/lib/platform-brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: PLATFORM_NAME,
    short_name: PLATFORM_NAME,
    description: "Customer ordering and fulfillment operations.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#090e18",
    theme_color: "#090e18",
    icons: [
      {
        src: PWA_ICON_PATHS.small,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: PWA_ICON_PATHS.large,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      { src: PWA_ICON_PATHS.large, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
