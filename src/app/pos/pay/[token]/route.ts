import { NextResponse } from "next/server";
import { resolvePosPaymentLink } from "@/lib/integrations/stripe-checkout";
export const dynamic = "force-dynamic";
/** Customer bearer link: disclose only an approved pending provider redirect, never order data. */
export async function GET(_request: Request, {params}: {params:Promise<{token:string}>}) {
 const {token} = await params;
 let url: string | null = null;
 try { url = await resolvePosPaymentLink(token); } catch { /* Configuration/settlement failures do not expose details. */ }
 const headers = { "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer", "X-Robots-Tag":"noindex, nofollow" };
 if (!url) return new NextResponse("This checkout link is unavailable or expired. Ask the seller to check the saved payment status before requesting another payment.", {status:404,headers});
 const response = NextResponse.redirect(url);
 Object.entries(headers).forEach(([name,value]) => response.headers.set(name,value));
 return response;
}
