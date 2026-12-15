-- Exact source checked gate patch from 20260827010031_support_direct_stripe_native_payment_intents.sql


-- Preserve the current proof-writing implementation while extending its
-- signature-verified provider allowlist to the tenant-owned direct Stripe
-- webhook. Fail closed if the expected predecessor definition is absent.
do $$
declare
  function_definition text;
  expected_gate constant text :=
    'target_provider_type not in (''square'', ''stripe_connect'')';
  applied_gate constant text :=
    'target_provider_type not in (''square'', ''stripe_connect'', ''stripe_direct'')';
begin
  function_definition := pg_catalog.pg_get_functiondef(
    'public.process_verified_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text,text)'::pg_catalog.regprocedure
  );
  if pg_catalog.strpos(function_definition, expected_gate) > 0
    and pg_catalog.strpos(function_definition, applied_gate) = 0 then
    execute pg_catalog.replace(
      function_definition,
      expected_gate,
      applied_gate
    );
  elsif pg_catalog.strpos(function_definition, expected_gate) = 0
    and pg_catalog.strpos(function_definition, applied_gate) > 0 then
    null;
  else
    raise exception 'verified_payment_webhook_provider_gate_unexpected_state';
  end if;
end;
$$;