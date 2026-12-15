import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {safeNext,loginErrorPath} from '@/lib/auth/redirect';
import { applicationOrigin } from "@/lib/auth/origin";
import {recordCompanyAuthHistory} from '@/lib/auth/company-history';
export async function GET(request: NextRequest) {
 let origin: string;
 try { origin = applicationOrigin(); } catch { return new NextResponse("Authentication is unavailable. Contact the business.", { status: 503 }); }
 const params=request.nextUrl.searchParams,next=safeNext(params.getAll('next').length===1?params.get('next'):undefined);
 const codes=params.getAll('code'),code=codes.length===1?codes[0]:undefined;
 if (code&&code.length<=4096&&!/[\u0000-\u001f\u007f]/.test(code)) {
  try {
   const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
   const { data,error } = await client.auth.exchangeCodeForSession(code);
   if (!error){if(data?.user?.id)await recordCompanyAuthHistory(data.user.id,'sign_in');return NextResponse.redirect(new URL(next, origin));}
  } catch { /* No raw Auth errors or secrets in the redirect. */ }
 }
 return NextResponse.redirect(new URL(loginErrorPath('unavailable',next), origin));
}
