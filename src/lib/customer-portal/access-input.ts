import {z} from 'zod';

const text=z.string().refine(value=>!/[\u0000-\u001f\u007f]/.test(value));
export const CustomerPortalCodeSchema=text.trim().min(3).max(63).regex(/^[a-z0-9][a-z0-9-]*$/);
const name=text.trim().min(2).max(120);
const access=z.object({portal:CustomerPortalCodeSchema,name}).strict();
const signup=access.extend({email:text.trim().email().max(254),password:z.string().min(8).max(1024)});

function fields(form:FormData,names:string[]){
  if([...form.keys()].some(key=>!names.includes(key)&&!key.startsWith('$ACTION_'))||names.some(key=>form.getAll(key).length!==1))return null;
  const values=Object.fromEntries(names.map(key=>[key,form.get(key)]));
  return Object.values(values).every(value=>typeof value==='string')?values:null;
}
export function parseCustomerAccessForm(form:FormData){const parsed=access.safeParse(fields(form,['portal','name']));return parsed.success?parsed.data:null;}
export function parseCustomerSignupForm(form:FormData){const parsed=signup.safeParse(fields(form,['portal','name','email','password']));return parsed.success?parsed.data:null;}
export function customerPortalFromForm(form:FormData){
  if(form.getAll('portal').length!==1)return '';
  const parsed=CustomerPortalCodeSchema.safeParse(form.get('portal'));return parsed.success?parsed.data:'';
}
export function customerPortalLoginPath(portalCode:unknown){
  const portal=CustomerPortalCodeSchema.safeParse(portalCode);
  return portal.success?`/login?next=${encodeURIComponent(`/order?portal=${encodeURIComponent(portal.data)}`)}`:'/login?next=/order';
}

// These are the actual two shapes returned by request_bulk_buyer_access.
// Neither one grants membership; only the guarded server routine can observe
// existing membership or record a pending request.
const accessResult=z.discriminatedUnion('status',[
  z.object({status:z.literal('pending'),request_id:z.uuid(),portal_name:name}).strict(),
  z.object({status:z.literal('approved'),portal_name:name}).strict(),
]);
export function parseCustomerAccessResult(value:unknown){const parsed=accessResult.safeParse(value);return parsed.success?parsed.data:null;}
