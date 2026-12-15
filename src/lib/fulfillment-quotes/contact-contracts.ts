import{z}from'zod';
export const QuoteContact=z.strictObject({id:z.uuid(),tenant_id:z.uuid(),name:z.string().trim().min(2).max(120),email:z.email().max(254)});
export const QuoteContactSearch=z.strictObject({tenant_id:z.uuid(),contacts:z.array(QuoteContact).max(10)}).superRefine((v,c)=>{if(v.contacts.some(x=>x.tenant_id!==v.tenant_id)||new Set(v.contacts.map(x=>x.email)).size!==v.contacts.length)c.addIssue({code:'custom',message:'Customer scope changed'});});
export const QuoteContactInput=z.strictObject({tenant:z.uuid(),request:z.uuid(),name:z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/),email:z.email().max(254)});
export const QuoteContactReceipt=z.strictObject({tenant_id:z.uuid(),request_id:z.uuid(),contact:QuoteContact});
export type QuoteContact= z.infer<typeof QuoteContact>;
