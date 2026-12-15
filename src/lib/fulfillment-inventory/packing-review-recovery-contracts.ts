import {z} from 'zod';
const scope={client:z.uuid(),order:z.uuid()};
const query=z.union([
 z.strictObject({...scope,reviewer:z.uuid().optional(),after:z.uuid().optional()}).refine(q=>!q.after||!!q.reviewer),
 z.strictObject({...scope,request:z.uuid(),reviewer:z.uuid()})
]);
export function parsePackingReviewRecoveryQuery(raw:unknown){const p=query.safeParse(raw);return p.success?p.data:null;}
export type PackingReviewRecoveryQuery=z.infer<typeof query>;
export function packingReviewRecoveryUrl(q:PackingReviewRecoveryQuery){
 const v=query.parse(q),p=new URLSearchParams({client:v.client,order:v.order});
 if(v.reviewer)p.set('reviewer',v.reviewer);
 if('request' in v)p.set('request',v.request);else if(v.after)p.set('after',v.after);
 return '/fulfillment/packing/reviews?'+p.toString();
}
export const packingReviewRecoveryWarning='A saved review is not proof that packing failed or that nothing is in flight. Missing or unavailable history never permits a replacement scan. These reads cannot pack, retry, abandon a review, close a request or release inventory.';
