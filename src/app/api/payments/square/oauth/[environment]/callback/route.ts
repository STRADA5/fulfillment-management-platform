import {NextResponse} from 'next/server';
import {cookies} from 'next/headers';
import {applicationOrigin} from '@/lib/auth/origin';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {finishSquareAuthorization,squareOAuthConfig} from '@/lib/integrations/square-oauth';
import {sameSquareOAuthState} from '@/lib/integrations/square-oauth-core';
export async function GET(request:Request,{params}:{params:Promise<{environment:string}>}){
 let origin:string;try{origin=applicationOrigin();}catch{return new Response('Payment connection is unavailable.',{status:503,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});}
 const target=new URL('/fulfillment/payments',origin);target.searchParams.set('square','unavailable');
 try{
  const{environment}=await params;if(environment!=='test'&&environment!=='live')throw Error('Invalid environment');
  const config=squareOAuthConfig(environment),query=new URL(request.url).searchParams,jar=await cookies(),values=jar.getAll(config.cookieName);
  if(query.getAll('state').length!==1||values.length!==1||!sameSquareOAuthState(values[0].value,query.get('state')??''))throw Error('Invalid callback');
  // Clear only this matching intent; a forged callback cannot cancel a real one.
  jar.set(config.cookieName,'',{httpOnly:true,sameSite:'lax',secure:new URL(origin).protocol==='https:',path:config.callbackPath,maxAge:0});
  const client=await createSupabaseServerClient({cookieWriteMode:'required'}),auth=await client.auth.getUser();
  if(auth.error||!auth.data.user)throw Error('Sign in required');
  const result=await finishSquareAuthorization(client,query,values[0].value,environment);
  target.searchParams.set('client',result.tenantId);target.searchParams.set('square',result.status==='pending_review'?'authorized':result.status);
 }catch{ /* Provider descriptions, codes and credentials never enter the redirect. */ }
 const response=NextResponse.redirect(target);response.headers.set('Cache-Control','private, no-store');response.headers.set('Referrer-Policy','no-referrer');return response;
}
