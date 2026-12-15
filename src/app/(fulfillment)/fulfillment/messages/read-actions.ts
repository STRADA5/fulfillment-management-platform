"use server";
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {MessageReadInput} from '@/lib/fulfillment-messages/notifications';
export async function markMessagesRead(input:unknown){
 const parsed=MessageReadInput.safeParse(input);if(!parsed.success)return false;const p=parsed.data;
 try{const client=await createSupabaseServerClient(),identity=await client.auth.getUser();if(identity.error||!identity.data.user)return false;const r=await client.rpc('mark_fulfillment_messages_read',{p_tenant:p.tenant,p_relationship:p.relationship,p_message:p.message});return !r.error&&r.data?.tenant_id===p.tenant&&r.data?.relationship_id===p.relationship&&typeof r.data?.last_read_id==='string'&&BigInt(r.data.last_read_id)>=BigInt(p.message);}
 catch{return false;}
}
