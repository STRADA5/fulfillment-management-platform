// Fictional policy/catalog evidence only; never copied from the private source.
export const mixedKitId=n=>`e1000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function mixedKitInput(){
 const context={owner_tenant_id:mixedKitId(1),account_id:mixedKitId(2),source_location_id:mixedKitId(3),account_version:'9007199254740993',source_version:'12'};
 const policy={...context,policy_id:mixedKitId(4),policy_version:'1',kind:'mixed_kit_minimum_v1',minimum_total_kits:1,additional_kit_increment:1,eligible_pack_sizes:[6,10,12]};
 const catalog=[6,10,12].map((size,i)=>({...Object.fromEntries(Object.entries(context).filter(([k])=>!k.endsWith('_version'))),
  variant_id:mixedKitId(10+i),batch_id:mixedKitId(20+i),product_id:mixedKitId(30+i),units_per_pack:size,pack_price_event_id:mixedKitId(40+i)}));
 const lines=catalog.map((item,i)=>({variant_id:item.variant_id,batch_id:item.batch_id,quantity:i===2?2:1}));
 return {policy,context,catalog,lines};
}
export function mixedKitCases(){
 const cases=[];
 const add=(name,status,change=()=>{})=>{const value=mixedKitInput();change(value);cases.push({name,status,...value});};
 add('four mixed kits','minimum_met');
 add('three kits despite twenty-eight contents','minimum_met',v=>v.lines.forEach(l=>l.quantity=1));
 for(const size of [6,10,12])for(const count of [1,2,3,4,5,6,9,100000])add(`${count} physical kits of ${size}`,count>=1?'minimum_met':'below_minimum',v=>{
  const at=v.catalog.findIndex(item=>item.units_per_pack===size);v.catalog=[v.catalog[at]];v.lines=[{...v.lines[at],quantity:count}];
 });
 add('same product different registered sizes','minimum_met',v=>v.catalog.forEach(item=>item.product_id=mixedKitId(90)));
 add('case-insensitive identities','minimum_met',v=>{for(const obj of [v.context,v.policy,...v.catalog,...v.lines])for(const key of Object.keys(obj))if(key.endsWith('_id'))obj[key]=obj[key].toUpperCase();});
 add('line order preserved','minimum_met',v=>v.lines.reverse());
 add('no reviewed policy','unavailable',v=>v.policy=null);
 add('no actual context','unavailable',v=>v.context=null);
 for(const field of ['owner_tenant_id','account_id','source_location_id']){
  add(`policy ${field} mismatch`,'unavailable',v=>v.policy[field]=mixedKitId(99));
  add(`catalog ${field} mismatch`,'unavailable',v=>v.catalog[1][field]=mixedKitId(99));
 }
 for(const field of ['account_version','source_version'])add(`stale ${field}`,'unavailable',v=>v.context[field]='13');
 for(const value of ['',0,null,'0','01','-1','1.1','1e3','9223372036854775808','x'.repeat(100)])add(`invalid version ${String(value)}`,'unavailable',v=>v.policy.policy_version=value);
 add('largest exact bigint version','minimum_met',v=>v.policy.policy_version='9223372036854775807');
 for(const field of ['account_version','source_version'])add(`genuine zero ${field}`,'minimum_met',v=>{v.context[field]='0';v.policy[field]='0';});
 for(const field of ['policy_id','policy_version','kind','minimum_total_kits','additional_kit_increment','eligible_pack_sizes'])add(`missing policy ${field}`,'unavailable',v=>delete v.policy[field]);
 add('unknown policy field','unavailable',v=>v.policy.shopper_override=true);
 add('unknown context field','unavailable',v=>v.context.account_name='Fictional irrelevant label');
 add('wrong policy minimum','unavailable',v=>v.policy.minimum_total_kits=4);
 add('wrong policy increment','unavailable',v=>v.policy.additional_kit_increment=5);
 add('wrong size order','unavailable',v=>v.policy.eligible_pack_sizes=[12,10,6]);
 add('Singles cannot be added to eligible policy','unavailable',v=>v.policy.eligible_pack_sizes=[1,6,10,12]);
 add('empty lines','invalid_lines',v=>{v.lines=[];v.catalog=[];});
 add('non-array lines','invalid_lines',v=>v.lines={});
 for(const value of [0,-1,1.5,'4',true,null,100001,1e30])add(`invalid quantity ${String(value)}`,'invalid_lines',v=>v.lines[0].quantity=value);
 add('shopper-supplied pack size','invalid_lines',v=>v.lines[0].units_per_pack=6);
 add('duplicate variant','invalid_lines',v=>v.lines.push({...v.lines[0]}));
 add('same variant another lot','invalid_lines',v=>v.lines.push({...v.lines[0],batch_id:mixedKitId(98)}));
 add('case-aliased duplicate','invalid_lines',v=>v.lines.push({...v.lines[0],variant_id:v.lines[0].variant_id.toUpperCase()}));
 add('invalid line UUID','invalid_lines',v=>v.lines[0].variant_id='fake-k6');
 add('missing catalog','unavailable',v=>v.catalog=null);
 add('empty catalog','unavailable',v=>v.catalog=[]);
 add('unrelated extra catalog row','unavailable',v=>v.catalog.push({...v.catalog[0],variant_id:mixedKitId(95)}));
 add('wrong catalog batch','unavailable',v=>v.catalog[0].batch_id=mixedKitId(94));
 add('unregistered quantity context','unavailable',v=>delete v.catalog[0].units_per_pack);
 add('string size','unavailable',v=>v.catalog[0].units_per_pack='6');
 add('unknown size','unavailable',v=>v.catalog[0].units_per_pack=8);
 add('catalog duplicate','unavailable',v=>v.catalog[1]={...v.catalog[0]});
 add('missing price event identity','unavailable',v=>delete v.catalog[0].pack_price_event_id);
 add('Singles remain undecided','unsupported_package',v=>v.catalog[0].units_per_pack=1);
 add('catalog unknown property','unavailable',v=>v.catalog[0].eligible=true);
 add('fifty independent lines','minimum_met',v=>{
  v.catalog=Array.from({length:50},(_,i)=>({...v.catalog[0],variant_id:mixedKitId(100+i),batch_id:mixedKitId(200+i)}));
  v.lines=v.catalog.map(item=>({variant_id:item.variant_id,batch_id:item.batch_id,quantity:1}));
 });
 add('fifty-one lines exceed existing input boundary','invalid_lines',v=>v.lines=Array.from({length:51},(_,i)=>({variant_id:mixedKitId(100+i),batch_id:mixedKitId(200+i),quantity:1})));
 // Deterministic combinations verify package counts, not a vial-content sum.
 for(let a=1;a<=5;a++)for(let b=1;b<=5;b++)for(let c=1;c<=5;c++)add(`mixed quantities ${a}/${b}/${c}`,a+b+c>=1?'minimum_met':'below_minimum',v=>v.lines.forEach((line,i)=>line.quantity=[a,b,c][i]));
 return cases;
}

