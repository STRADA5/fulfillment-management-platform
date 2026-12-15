import type {FulfillmentWorkspace} from '../fulfillment-operations/routing';

type SourceProvider={id:string;tenant_id:string;name:string;status:string;role:string|null};

// A source manager can open their existing operator's receiving workflow without
// inventing a client workspace or granting a membership. The receiving and quality
// RPCs still enforce current actor, stock capability and location assignments.
export function receivingOwner(owner:string|null,workspaces:FulfillmentWorkspace[],providers:SourceProvider[]){
 const workspace=workspaces.find(item=>item.id===owner)??null;
 const provider=providers.find(item=>item.tenant_id===owner&&item.status==='active'&&item.role==='provider_manager')??null;
 return {ownerId:workspace?.id??provider?.tenant_id??null,workspace,provider:workspace?null:provider};
}
