import { pwaIconPath } from '@/lib/pwa/icons';

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: value } = await params;
  const path=pwaIconPath(value);
  if (!path) return new Response('Not found', {status:404});
  // Existing installations keep their old URL. The relative Location cannot
  // turn forwarded host/protocol headers into an external redirect.
  return new Response(null,{status:307,headers:{Location:path,'Cache-Control':'private, no-store'}});
}
