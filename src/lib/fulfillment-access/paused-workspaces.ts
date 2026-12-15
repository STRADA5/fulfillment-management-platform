import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from './data';
const Paused=z.strictObject({id:z.uuid(),name:z.string().min(1).max(200)}).array().max(1000);
export async function readMyPausedWorkspaces(){
 try{const {client}=await getFulfillmentAccessSession(),r=await client.rpc('read_my_paused_workspaces'),p=Paused.safeParse(r.data);return !r.error&&p.success?{status:'ready' as const,workspaces:p.data}:{status:'unavailable' as const,workspaces:[]};}
 catch{return{status:'unavailable' as const,workspaces:[]};}
}
