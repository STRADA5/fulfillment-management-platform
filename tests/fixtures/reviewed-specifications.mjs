// Entirely fictional source for compiled UI transport; not database authority.
export const specificationText=device=>`  Fictional ${device} full identity. ${'Complete formulation, strength and physical package. '.repeat(5)}\n<b>Literal specification</b>\tFinal component retained.  `;
export const sourceReference=device=>`PRIVATE-SUPPLIER-${device.toUpperCase()}-ROW-7`;
export const privateText=device=>`Fictional ${device} staff-only specification; not approved for buyer display.`;
export const specificationProduct=(device,isPrivate=false)=>`00000000-0000-4000-8000-${String(8000+(device==='tablet'?20:0)+(isPrivate?10:0)).padStart(12,'0')}`;
export function specificationProducts(){return ['phone','tablet'].flatMap(device=>[false,true].map(isPrivate=>({
 product_id:specificationProduct(device,isPrivate),name:'Synthetic product',slug:`synthetic-source-${device}-${isPrivate?'private':'buyer'}`,family_code:`SPEC-VIEW-${device.toUpperCase()}-${isPrivate?'PRIVATE':'BUYER'}`,
 classification:'cosmetic',status:'draft',requires_age_gate:false,compliance_summary:null,
 specification:{text:isPrivate?privateText(device):specificationText(device),source_reference:sourceReference(device)},
 variants:[{variant_id:specificationProduct(device,isPrivate).replace(/0$/,'1'),sku:`SPEC-VIEW-${device.toUpperCase()}-${isPrivate?'PRIVATE':'BUYER'}-K6`,units_per_pack:6,name:'Kit of 6',price_cents:1000,currency:'USD',status:'hidden'}],
})));}

