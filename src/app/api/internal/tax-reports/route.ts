import {timingSafeEqual} from "node:crypto";
import {drainTaxReports} from "@/lib/fulfillment-tax/reporting";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:Request){
 const key=process.env.CRON_SECRET?.trim(),actual=request.headers.get("authorization")??"",expected=key?`Bearer ${key}`:"";
 if(!key||key.length<32||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return new Response(null,{status:401});
 try{const result=await drainTaxReports();return Response.json(result,{status:result.remaining?503:200});}catch{return Response.json({error:"Tax reporting requires reconciliation"},{status:503});}
}
