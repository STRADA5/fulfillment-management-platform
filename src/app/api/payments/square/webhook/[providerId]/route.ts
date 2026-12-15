import { boundedWebhookBody } from "@/lib/integrations/stripe-body";
import { configuredSquareBindings, squareRequest, verifiedSquareProvider } from "@/lib/integrations/square";
import { reconcileSquarePayment, verifySquareSignature, type SquareEvent, type SquareOrder, type SquarePayment } from "@/lib/integrations/square-core";
import {reconcileSquareFinancialEvent,squareFinancialEvents,type SquareFinancialEvent,type SquareRefund,type SquareDispute} from '@/lib/integrations/square-financial';

export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const { providerId } = await params;
  let binding;
  try { binding = configuredSquareBindings().find(b => b.providerId === providerId); }
  catch { return Response.json({ error: "Square configuration unavailable" }, { status: 503 }); }
  if (!binding) return Response.json({ error: "Square merchant unavailable" }, { status: 503 });
  const body = await boundedWebhookBody(request);
  if (body === null) return new Response(null, { status: 413 });
  if (!await verifySquareSignature(body, request.headers.get("x-square-hmacsha256-signature") ?? "", binding)) return Response.json({ error: "Invalid Square signature" }, { status: 400 });
  let event: SquareEvent;
  try { event = JSON.parse(body); }
  catch { return Response.json({ error: "Invalid Square event" }, { status: 400 }); }
  // Financial and authorization events need their own handlers; never falsely acknowledge them.
  if (!["payment.created", "payment.updated"].includes(event?.type)&&!squareFinancialEvents.has(event?.type)) return Response.json({ error: "Event requires separate reconciliation" }, { status: 422 });
  try {
    const { client } = await verifiedSquareProvider(providerId);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))), b => b.toString(16).padStart(2, "0")).join("");
    if(squareFinancialEvents.has(event.type)){
      const result=await reconcileSquareFinancialEvent(event as unknown as SquareFinancialEvent,binding,hash,{
        retrieveRefund:async id=>(await squareRequest<{refund:SquareRefund}>(binding,`/v2/refunds/${id}`)).refund,
        retrieveDispute:async id=>(await squareRequest<{dispute:SquareDispute}>(binding,`/v2/disputes/${id}`)).dispute,
        retrievePayment:async id=>(await squareRequest<{payment:SquarePayment}>(binding,`/v2/payments/${id}`)).payment,
        retrieveOrder:async id=>(await squareRequest<{order:SquareOrder}>(binding,`/v2/orders/${id}`)).order,
        findTransaction:async externalId=>{
          const r=await client.from('payment_transactions').select('id,order_id,external_id,amount_cents,currency').eq('tenant_id',binding.tenantId).eq('provider_id',binding.providerId).eq('provider_type','square').eq('external_id',externalId).maybeSingle();
          if(r.error)throw Error('Square financial correlation unavailable.');return r.data;
        },
        commit:async evidence=>{
          const r=await client.rpc('process_square_financial_event',{p_evidence:evidence});
          if(r.error||!r.data?.reason)throw Error('Square financial evidence was not committed.');return r.data;
        },
      });
      return Response.json({received:true,...(result.reason==='unrelated-payment'?{ignored:'unrelated-payment'}:{})});
    }
    const result = await reconcileSquarePayment(event, binding, hash, {
      retrievePayment: async id => (await squareRequest<{ payment: SquarePayment }>(binding, `/v2/payments/${id}`)).payment,
      retrieveOrder: async id => (await squareRequest<{ order: SquareOrder }>(binding, `/v2/orders/${id}`)).order,
      findTransaction: async externalId => {
        const result = await client.from("payment_transactions").select("id,order_id,external_id,amount_cents,currency")
          .eq("tenant_id", binding.tenantId).eq("provider_id", binding.providerId).eq("provider_type", "square").eq("external_id", externalId).maybeSingle();
        if (result.error) throw new Error("Square correlation unavailable.");
        return result.data;
      },
      commit: async args => {
        const result = await client.rpc("process_verified_payment_webhook", args).maybeSingle<{ reason: string }>();
        if (result.error || !result.data) throw new Error("Square settlement was not committed.");
        return result.data;
      },
      reconcile: async (transactionId, evidence, status, payloadHash) => {
        const attempt = await client.from("pos_payment_attempts").select("id,client_tenant_id,payment_provider_id")
          .eq("payment_transaction_id", transactionId).maybeSingle();
        if (attempt.error || !attempt.data || attempt.data.client_tenant_id !== binding.tenantId || attempt.data.payment_provider_id !== binding.providerId) throw new Error("Square POS correlation unavailable.");
        const result = await client.rpc("reconcile_pos_payment_attempt", {
          p_attempt: attempt.data.id, p_event_id: evidence.event_id, p_event_at: evidence.created_at, p_status: status,
          p_evidence: { source: "square_signed_webhook", event_id: evidence.event_id, account_id: binding.accountId, payload_sha256: payloadHash },
        });
        if (result.error) throw new Error("Square POS settlement was not committed.");
      },
    });
    return Response.json({ received: true, ...(result.reason === "unrelated-payment" ? { ignored: "unrelated-payment" } : {}) });
  } catch { return Response.json({ error: "Square settlement requires reconciliation" }, { status: 503 }); }
}
