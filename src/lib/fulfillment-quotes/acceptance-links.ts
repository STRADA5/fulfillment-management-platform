import 'server-only';
import {createHash,createHmac} from 'node:crypto';
import {z} from 'zod';
import {applicationOrigin} from '@/lib/auth/origin';
import {QuoteOfferToken} from './acceptance-contracts';
// Purpose-separated HMAC is a recoverable 256-bit bearer; only its SHA-256 is stored.
export function quoteOfferToken(attempt:string,key:Uint8Array){return createHmac('sha256',key).update('solseal-quote-offer-v1\0'+z.uuid().parse(attempt)).digest('base64url');}
export function quoteOfferHash(token:string){return createHash('sha256').update(QuoteOfferToken.parse(token)).digest('hex');}
export function quoteOfferUrl(token:string){return new URL('/quote/'+QuoteOfferToken.parse(token),applicationOrigin()).href;}
