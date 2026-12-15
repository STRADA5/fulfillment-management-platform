import {NextResponse} from 'next/server';
import {applicationOrigin} from '@/lib/auth/origin';
import {finishGoogleMailAuthorization} from '@/lib/fulfillment-access/google-mail-authorization';
export const runtime='nodejs';
export async function GET(request:Request){
 const result=await finishGoogleMailAuthorization(new URL(request.url).searchParams);
 // Never redirect using a caller's Host, next URL or Google error description.
 const destination=new URL('/fulfillment/access/email',applicationOrigin());destination.searchParams.set('google',result);
 const response=NextResponse.redirect(destination,303);response.headers.set('Cache-Control','no-store');response.headers.set('Referrer-Policy','no-referrer');return response;
}
