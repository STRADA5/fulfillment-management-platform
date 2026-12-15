import {z} from 'zod';
export const MessageNotificationSummary=z.strictObject({total:z.number().int().nonnegative().max(2147483647),boards:z.array(z.strictObject({tenant_id:z.uuid(),tenant_name:z.string().max(200),relationship_id:z.uuid().nullable(),provider_name:z.string().max(200).nullable(),unread_count:z.number().int().positive()})).max(50)});
export const MessageReadInput=z.strictObject({tenant:z.uuid(),relationship:z.uuid().nullable(),message:z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>v.length<19||v<='9223372036854775807')});
export function messageBoardHref(tenant:string,relationship:string|null){return '/fulfillment/messages?'+new URLSearchParams({client:z.uuid().parse(tenant),board:relationship===null?'team':z.uuid().parse(relationship)}).toString();}
