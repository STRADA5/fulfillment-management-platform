import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {ClientControlState} from '@/lib/fulfillment-access/client-control-contracts';
import {ClientControlForm} from './client-control-form';
export async function ClientRelationshipControl({relationship}:{relationship:string}){
 try{const {user,client}=await getFulfillmentAccessSession(),r=await client.rpc('read_strada_client_control',{p_relationship:relationship}),p=ClientControlState.safeParse(r.data);
 if(r.error||!p.success||p.data.relationship_id!==relationship)return <p role="status" className="mt-3 text-sm text-amber-200">Company pause controls are not available. Existing access is unchanged.</p>;
 return <ClientControlForm initial={p.data} actor={user.id}/>;
 }catch{return <p role="status" className="mt-3 text-sm text-amber-200">Company pause controls could not be read. Existing access is unchanged.</p>;}
}
