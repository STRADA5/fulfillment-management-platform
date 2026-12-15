import {z} from 'zod';
const text=z.string().max(254).refine(v=>!/[\x00-\x1f\x7f]/.test(v));
export const CustomerAddressSchema=z.object({line1:text.nullable().optional(),line2:text.nullable().optional(),city:text.nullable().optional(),region:text.nullable().optional(),postal_code:text.nullable().optional(),country:z.literal('US').optional()}).strict();
export const SaleCustomerDetailsSchema=z.object({name:text.trim().min(1).max(200),email:z.union([z.email().max(200),z.literal(''),z.null()]),phone:text.nullable(),address:CustomerAddressSchema.nullable()}).strict();
export const SaleCustomerCardSchema=z.object({tenant_id:z.uuid(),customer_id:z.uuid(),name:text.nullable(),email:text.nullable(),phone:text.nullable(),address:CustomerAddressSchema.extend({country:z.string().regex(/^[A-Z]{2}$/)}).nullable(),updated_at:z.iso.datetime({offset:true}),status:z.enum(['active','blocked','archived'])}).strict();
export const SaleCustomerSearchSchema=z.object({tenant_id:z.uuid(),customers:SaleCustomerCardSchema.array().max(25),next_after:z.uuid().nullable()}).strict().superRefine((v,c)=>{if(new Set(v.customers.map(x=>x.customer_id)).size!==v.customers.length||v.customers.some(x=>x.tenant_id!==v.tenant_id))c.addIssue({code:'custom',message:'Customer scope changed'});});
export const SaleCustomerSaveSchema=z.object({tenant_id:z.uuid(),request_id:z.uuid(),entered_details:SaleCustomerDetailsSchema,customer:SaleCustomerCardSchema}).strict().superRefine((v,c)=>{if(v.customer.tenant_id!==v.tenant_id||v.customer.status!=='active')c.addIssue({code:'custom',message:'Customer scope changed'});});
export type SaleCustomerDetails=z.infer<typeof SaleCustomerDetailsSchema>;
export type SaleCustomerCard=z.infer<typeof SaleCustomerCardSchema>;
const attempt=z.object({id:z.uuid(),status:z.enum(['pending','authorized','paid','failed','refunded','voided']),amount_cents:z.number().int().nonnegative(),refunded_amount_cents:z.number().int().nonnegative(),currency:z.string().regex(/^[A-Z]{3}$/),created_at:z.iso.datetime({offset:true})}).strict().refine(v=>v.refunded_amount_cents<=v.amount_cents,'Refund cannot exceed the original payment');
const recorded=z.object({id:z.uuid(),record_type:z.enum(['payment','reversal']),payment_method:z.string().max(40),amount_cents:z.number().int().positive(),currency:z.string().regex(/^[A-Z]{3}$/),received_at:z.string().min(1).max(80)}).strict();
const order=z.object({order_id:z.uuid(),order_number:z.string().max(200),created_at:z.string().min(1).max(80),status:z.string().max(40),payment_status:z.string().max(40),currency:z.string().regex(/^[A-Z]{3}$/),total_cents:z.number().int().nonnegative(),payment_attempts:attempt.array(),recorded_payments:recorded.array()}).strict();
export const CustomerHistorySchema=z.object({tenant_id:z.uuid(),customer:SaleCustomerCardSchema,orders:order.array().max(25),next_after:z.object({created_at:z.string().min(1).max(80),order_id:z.uuid()}).strict().nullable()}).strict().superRefine((v,c)=>{
 const last=v.orders.at(-1);if(v.customer.tenant_id!==v.tenant_id||new Set(v.orders.map(o=>o.order_id)).size!==v.orders.length||(v.next_after&&(!last||v.next_after.created_at!==last.created_at||v.next_after.order_id!==last.order_id)))c.addIssue({code:'custom',message:'Customer history scope changed'});
});

export function validCustomerContact(phone:string,email:string){
 const number=phone.trim(),mail=email.trim();
 return Boolean(number||mail)&&(!mail||z.email().safeParse(mail).success)&&(!number||/^\+?[\d ().-]+$/.test(number)&&[10,11,12,13,14,15].includes(number.replace(/\D/g,'').length));
}
