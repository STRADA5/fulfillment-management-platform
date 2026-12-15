import {z} from 'zod';
export const GoogleMailStartInput=z.strictObject({sender:z.string().trim().max(254).pipe(z.email()).transform(value=>value.toLowerCase()),version:z.number().int().nonnegative().max(2147483646)});
export const GoogleMailConnection=z.strictObject({configured:z.boolean(),sender:z.email().nullable(),version:z.number().int().nonnegative(),verified_at:z.iso.datetime({offset:true}).nullable(),method:z.enum(['none','google_oauth','google_app_password'])}).refine(value=>value.configured?value.sender!==null&&value.verified_at!==null&&value.version>0&&value.method!=='none':value.method==='none');
export type GoogleMailStartResult={status:'redirect';url:string}|{status:'invalid'|'denied'|'changed'|'unavailable'};
export type GoogleMailCallbackResult='connected'|'cancelled'|'temporary_permission'|'unavailable'|'uncertain'|'denied';
