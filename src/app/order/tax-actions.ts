"use server";
import {parseCustomerOrderForm} from "@/lib/customer-portal/order-confirmation-contracts";
import {getCustomerPortalSession} from "@/lib/customer-portal/data";
import {prepareTaxReview} from "@/lib/fulfillment-tax/review";
import type {PublicTaxReview} from "@/lib/fulfillment-tax/review-contracts";
import {StripeTaxError} from "@/lib/fulfillment-tax/stripe-tax";
export async function prepareCustomerTaxReviewAction(form:FormData):Promise<{review?:PublicTaxReview;error?:string;uncertain?:boolean}>{
 const input=parseCustomerOrderForm(form);if(!input?.actorId)return {error:"Review the original account and products first."};
 const {client,user}=await getCustomerPortalSession(input.portal);
 if(user.id!==input.actorId)return {error:"The signed-in account changed. Return to your original account."};
 try{return {review:await prepareTaxReview(client,{actor:user.id,kind:"supplier",scope:input.accountId,request:input.requestId},{lines:input.lines,notes:input.notes??"",portal:input.portal})};}
 catch(error){return {error:error instanceof StripeTaxError?error.message:"Tax review is unconfirmed. Retry this original review.",uncertain:true};}
}
