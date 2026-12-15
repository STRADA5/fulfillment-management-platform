import {z} from 'zod';
import {MixedKitOrderReviewSchema,type MixedKitOrderReview} from './mixed-kit-order-contracts';
import {CustomerProductSpecificationSchema} from './product-specification-contracts';

// Pure codec for fresh pre-key preparation and strict registration decoding.
// Transport readiness grants no identity, stock, price, policy or save authority.
// Never re-encode an existing frozen original or use a codec failure as rollback.
const wireCharacterLimit=250000;
// A bounded expansion budget, not a business quantity/value maximum. The wire
// and framework limits stay unchanged. This candidate need not fit every review.
const expandedCharacterLimit=2*wireCharacterLimit;
const tag='mixed_kit_original_texts_v1';
const text=CustomerProductSpecificationSchema.shape.text;
const wrapper=z.strictObject({transport:z.literal(tag),review:z.unknown(),texts:z.array(text).min(1).max(50)});
const reference=z.strictObject({text_index:z.number().int().min(0).max(49)});
const encodedSpecification=z.strictObject({text:reference,publication_event_id:CustomerProductSpecificationSchema.shape.publication_event_id});
type Refused={status:'invalid'|'too_large'};
type Kind='legacy_json'|'text_dictionary_v1';
export type EncodedMixedKitOriginal=Refused|{status:'ready';kind:Kind;serialized_review:string;serialized_transport:string};
export type DecodedMixedKitOriginal=Refused|{status:'ready';kind:Kind;review:MixedKitOrderReview;serialized_review:string};

// Match the existing registration parser's duplicate/escaped-alias rejection,
// including nested objects. A tagged failure is never retried as legacy JSON.
function uniqueJson(raw:string):unknown{
 const value:unknown=JSON.parse(raw),stack:{object:boolean;key:boolean;keys:Set<string>}[]=[];
 for(const [token]of raw.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]/g)){
  if(token==='{'||token==='[')stack.push({object:token==='{',key:token==='{',keys:new Set()});
  else if(token==='}'||token===']')stack.pop();
  else if(token===','){if(stack.at(-1)?.object)stack.at(-1)!.key=true;}
  else if(token.startsWith('"')&&stack.at(-1)?.object&&stack.at(-1)!.key){const frame=stack.at(-1)!,name=JSON.parse(token) as string;
   if(frame.keys.has(name))throw Error('Duplicate JSON field');frame.keys.add(name);frame.key=false;}
 }
 return value;
}

export function encodeMixedKitOriginalTransport(value:unknown):EncodedMixedKitOriginal{
 try{
  if(!MixedKitOrderReviewSchema.safeParse(value).success)return {status:'invalid'};
  const serialized_review=JSON.stringify(value);
  if(!MixedKitOrderReviewSchema.safeParse(JSON.parse(serialized_review)).success)return {status:'invalid'};
  if(serialized_review.length>expandedCharacterLimit)return {status:'too_large'};
  if(serialized_review.length<=wireCharacterLimit)return {status:'ready',kind:'legacy_json',serialized_review,serialized_transport:serialized_review};
  // Clone only a fresh candidate. Replace strings, not IDs or complete lines;
  // preserving property positions also preserves the original JSON on decode.
  const review=JSON.parse(serialized_review) as MixedKitOrderReview,texts:string[]=[],indices=new Map<string,number>();
  for(const item of review.items){
   if(!item.customer_specification)continue;
   const original=item.customer_specification.text;let index=indices.get(original);
   if(index===undefined){index=texts.length;texts.push(original);indices.set(original,index);}
   const spec=item.customer_specification as unknown as {text:unknown};spec.text={text_index:index};
  }
  if(texts.length===0)return {status:'too_large'};
  const serialized_transport=JSON.stringify({transport:tag,review,texts});
  return serialized_transport.length<=wireCharacterLimit?{status:'ready',kind:'text_dictionary_v1',serialized_review,serialized_transport}:{status:'too_large'};
 }catch{return {status:'invalid'};}
}

export function decodeMixedKitOriginalTransport(raw:unknown):DecodedMixedKitOriginal{
 try{
  if(typeof raw!=='string')return {status:'invalid'};
  if(raw.length>wireCharacterLimit)return {status:'too_large'};
  const value=uniqueJson(raw);let review:unknown=value,kind:Kind='legacy_json';
  if(value&&typeof value==='object'&&'transport' in value){
   if(!wrapper.safeParse(value).success)return {status:'invalid'};
   // Retain the original strings/key ordering, not a normalized schema copy.
   const wire=value as {transport:typeof tag;review:unknown;texts:string[]};
   if(new Set(wire.texts).size!==wire.texts.length)return {status:'invalid'};
   if(!wire.review||typeof wire.review!=='object'||Array.isArray(wire.review)||!('items' in wire.review)||
    !Array.isArray(wire.review.items)||wire.review.items.length<1||wire.review.items.length>50)return {status:'invalid'};
   const used=new Set<number>();
   for(const item of wire.review.items){
    if(!item||typeof item!=='object'||Array.isArray(item))return {status:'invalid'};
    if(!Object.hasOwn(item,'customer_specification'))continue;
    const p=encodedSpecification.safeParse(item.customer_specification);if(!p.success)return {status:'invalid'};
    const index=p.data.text.text_index;if(index>=wire.texts.length)return {status:'invalid'};
    used.add(index);item.customer_specification.text=wire.texts[index];
   }
   if(used.size!==wire.texts.length)return {status:'invalid'};
   review=wire.review;kind='text_dictionary_v1';
  }
  if(!MixedKitOrderReviewSchema.safeParse(review).success)return {status:'invalid'};
  const serialized_review=JSON.stringify(review);
  if(serialized_review.length>expandedCharacterLimit)return {status:'too_large'};
  // Small originals have exactly one writer representation: unchanged legacy.
  if(kind==='text_dictionary_v1'&&serialized_review.length<=wireCharacterLimit)return {status:'invalid'};
  return {status:'ready',kind,review:review as MixedKitOrderReview,serialized_review};
 }catch{return {status:'invalid'};}
}
