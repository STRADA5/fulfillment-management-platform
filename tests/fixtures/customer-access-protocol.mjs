// Fictional request/portal UI protocol only; never an Auth or permission grant.
export function customerAccessProtocol(){
  const requests=new Map();
  return{handle(name,payload){
    const slug=payload.p_portal_slug;
    if(typeof slug!=='string'||!/^synthetic-onboarding-(pending|lost|expiry)-(phone|tablet)$/.test(slug))return null;
    if(name==='read_bulk_buyer_portal')return{body:{status:requests.has(slug)?'pending':'needs_request',portal:{slug,name:'Synthetic access review'}}};
    if(name!=='request_bulk_buyer_access')return null;
    if(typeof payload.p_name!=='string'||!payload.p_name.trim())return{status:400,body:{code:'22023',message:'Synthetic invalid request'}};
    if(!requests.has(slug))requests.set(slug,`00000000-0000-4000-8000-${String(600+requests.size).padStart(12,'0')}`);
    return{body:slug.includes('-lost-')?null:{status:'pending',request_id:requests.get(slug),portal_name:'Synthetic access review'}};
  }};
}

