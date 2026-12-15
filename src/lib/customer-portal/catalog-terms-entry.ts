import {BuyerCatalogTermsSchema,type BuyerCatalogTerms} from './catalog-confirmation-contracts';

export type CatalogTermsEntry={price:string;minimum:string;increment:string;maximum:string;
 discounts:''|'none'|'supplied';tiers:{minimum:string;price:string}[]};
export function emptyCatalogTermsEntry():CatalogTermsEntry {
 return {price:'',minimum:'',increment:'',maximum:'',discounts:'',tiers:[]};
}
function count(value:string) {
 return value.trim()===value&&/^[1-9]\d{0,5}$/.test(value)&&Number(value)<=100000?Number(value):null;
}
function cents(value:string) {
 if(value.trim()!==value||!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.'),amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return amount>0&&amount<=100000000?amount:null;
}
// No Number coercion of blank/exponent/whitespace input, no price or count defaults.
export function parseCatalogTermsEntry(entry:CatalogTermsEntry):BuyerCatalogTerms|null {
 if(!['none','supplied'].includes(entry.discounts)||!Array.isArray(entry.tiers)||entry.tiers.length>20||
  (entry.discounts==='none'&&entry.tiers.length!==0)||(entry.discounts==='supplied'&&entry.tiers.length===0))return null;
 const parsed=BuyerCatalogTermsSchema.safeParse({unit_price_cents:cents(entry.price),minimum_quantity:count(entry.minimum),
  quantity_increment:count(entry.increment),maximum_quantity:count(entry.maximum),
  price_tiers:entry.tiers.map(t=>({minimum_quantity:count(t.minimum),unit_price_cents:cents(t.price)}))});
 return parsed.success?parsed.data:null;
}
