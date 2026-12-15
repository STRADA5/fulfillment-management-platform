'use server';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {QuoteAcceptanceStatus} from '@/lib/fulfillment-quotes/acceptance-contracts';
import {notifyQuoteAcceptance} from '@/lib/fulfillment-quotes/acceptance';
const input=z.strictObject({tenant:z.uuid(),quote:z.uuid(),retry:z.boolean(),unconfirmed_ack:z.boolean()});
export async function checkQuoteAcceptance(raw:unknown){const p=input.safeParse(raw);if(!p.success)return null;try{const {client}=await getFulfillmentAccessSession(),v=p.data;const read=async()=>{const r=await client.rpc('read_fulfillment_quote_acceptance',{p_tenant:v.tenant,p_quote:v.quote}),s=QuoteAcceptanceStatus.safeParse(r.data);return !r.error&&s.success&&s.data.tenant_id===v.tenant&&s.data.quote_id===v.quote?s.data:null;};const before=await read();if(!before)return null;if(v.retry&&before.state==='accepted'){await notifyQuoteAcceptance(v.quote,true,v.unconfirmed_ack);return await read();}return before;}catch{return null;}}
