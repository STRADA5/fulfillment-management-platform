import { loadPublishedClientLogo } from "@/lib/fulfillment-access/logo-storage";
export async function GET(_request: Request, { params }: { params: Promise<{ tenant: string; logo: string }> }) {
  const { tenant, logo } = await params;
  try {
    const image = await loadPublishedClientLogo(tenant, logo);
    if (!image) return new Response(null, { status: 404 });
    return new Response(Uint8Array.from(image), { headers: { "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "public, max-age=3600", "Content-Length": String(image.byteLength) } });
  } catch { return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
