import 'server-only';
import {applicationOrigin} from '@/lib/auth/origin';
import {validateGoogleMailApp} from './google-mail-core';
export function googleMailConfiguration(){
 const origin=applicationOrigin();
 // The consent client is registered only to the production callback.
 if(origin!=='https://solsealos.com')throw Error('Google mail configuration is unavailable.');
 return validateGoogleMailApp({clientId:process.env.FULFILLMENT_GMAIL_CLIENT_ID??'',clientSecret:process.env.FULFILLMENT_GMAIL_CLIENT_SECRET??'',redirectUri:origin+'/api/mail/google/callback'});
}
export function googleMailApplicationAvailable(){try{googleMailConfiguration();return true;}catch{return false;}}
