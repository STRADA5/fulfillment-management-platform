import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {CustomerHistorySchema,SaleCustomerSearchSchema} from './contracts';

export async function readCompanyCustomers(tenant:string,after?:string){
 if(!z.uuid().safeParse(tenant).success||(after!==undefined&&!z.uuid().safeParse(after).success))throw Error('Customer list is unavailable.');
 const {client}=await getFulfillmentAccessSession();
 const {data,error}=await client.rpc('search_fulfillment_sale_customers',{p_tenant:tenant,p_query:'',p_after:after??null});
 const checked=SaleCustomerSearchSchema.safeParse(data);if(error||!checked.success||checked.data.tenant_id!==tenant)throw Error('Customer list is unavailable.');return checked.data;
}
export async function readCustomerHistory(tenant:string,customer:string,after?:string,afterId?:string){
 if(!z.uuid().safeParse(tenant).success||!z.uuid().safeParse(customer).success||(after!==undefined)!==(afterId!==undefined)||(after!==undefined&&!z.iso.datetime({offset:true}).safeParse(after).success)||(afterId!==undefined&&!z.uuid().safeParse(afterId).success))throw Error('Customer history is unavailable.');
 const {client}=await getFulfillmentAccessSession();
 const {data,error}=await client.rpc('read_fulfillment_customer_history',{p_tenant:tenant,p_customer:customer,p_after:after??null,p_after_id:afterId??null});
 const checked=CustomerHistorySchema.safeParse(data);if(error||!checked.success||checked.data.tenant_id!==tenant||checked.data.customer.customer_id!==customer)throw Error('Customer history is unavailable.');return checked.data;
}
