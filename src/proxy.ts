import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { requireSupabasePublicConfig } from "@/lib/supabase/env";
export async function proxy(request: NextRequest) {
 let response = NextResponse.next({ request });
 response.headers.set("Cache-Control", "private, no-store");
 let config: ReturnType<typeof requireSupabasePublicConfig>;
 try { config = requireSupabasePublicConfig(); } catch { return response; }
 const client = createServerClient(config.url, config.key, { cookies: {
  getAll: () => request.cookies.getAll(),
  setAll(cookies, headers) {
   cookies.forEach(({name, value}) => request.cookies.set(name, value));
   response = NextResponse.next({ request });
   cookies.forEach(({name,value,options}) => response.cookies.set(name,value,options));
   Object.entries(headers ?? {}).forEach(([name,value]) => response.headers.set(name,value));
   response.headers.set("Cache-Control", "private, no-store");
  },
 }});
 await client.auth.getUser();
 return response;
}
export const config = { matcher: ["/fulfillment/:path*", "/order/:path*", "/login", "/auth/:path*"] };
