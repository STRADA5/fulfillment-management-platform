import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import iconAssets from "./src/lib/pwa/icon-assets.json" with { type: "json" };
const config: NextConfig = {
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  turbopack: { root: dirname(fileURLToPath(import.meta.url)) },
  poweredByHeader: false,
  serverExternalPackages: ['nodemailer'],
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" }
    ] },
    // These URLs carry short-lived codes or payment tokens. Next's configured
    // headers can override route response headers, so keep the stricter rule here.
    { source: "/api/payments/square/oauth/:environment/callback", headers: [
      { key: "Referrer-Policy", value: "no-referrer" }
    ] },
    { source: "/pos/pay/:token", headers: [
      { key: "Referrer-Policy", value: "no-referrer" }
    ] },
    // These exact checked-in files contain public branding only. Do not make
    // /brand/* generally public: unknown assets keep the default no-store rule.
    { source: "/brand/fulfillment-dna.png", headers: [
      { key: "Cache-Control", value: "public, max-age=3600" }
    ] },
    ...Object.values(iconAssets.icons).map(icon => ({ source: icon.src, headers: [
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" }
    ] }))];
  }
};
export default config;
