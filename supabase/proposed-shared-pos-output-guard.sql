-- Extend only the exact installed output fence; existing buyer paths retain
-- their original transaction-bound validation and closure rules.
begin;
do $$begin
 if md5(replace(pg_get_functiondef('app_private.guard_shared_stock_assembly_outputs()'::regprocedure),E'\r\n',E'\n'))<>'3369efe16db1a6bd98c359da1317af24'then raise exception 'shared_pos_output_guard_predecessor_changed';end if;
end $$;
CREATE OR REPLACE FUNCTION app_private.guard_shared_stock_assembly_outputs()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ids uuid[]:='{}'; output record; operation text;
begin
  if tg_table_name='batches' then ids:=array[old.id];
  else
    if tg_op<>'INSERT' then ids:=array_append(ids,old.batch_id); end if;
    if tg_op<>'DELETE' then ids:=array_append(ids,new.batch_id); end if;
    perform 1 from public.batches where id=any(ids) order by id for share nowait;
  end if;
  for output in select o.batch_id,o.packages,h.owner_id,h.location_id,h.custodian_id,a.account_id,a.request_id
    from app_private.shared_stock_assembly_outputs o join app_private.shared_stock_assembly_holds h on h.id=o.hold_id
    left join app_private.shared_stock_order_lot_approvals a on a.batch_id=o.batch_id where o.batch_id=any(ids) loop
    if tg_table_name='batches' and tg_op='UPDATE' then
      if new.status in ('quarantined','held','recalled','expired')
      and (old.status in ('quarantined','available','depleted') or old.status=new.status)
      and to_jsonb(new)-array['status','updated_at']=to_jsonb(old)-array['status','updated_at'] then
        new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond'); continue;
      end if;
    end if;
    if app_private.shared_pos_output_operation_allowed(output.batch_id,tg_table_name,tg_op,to_jsonb(new),to_jsonb(old)) then continue;end if;
    select x.operation into operation from app_private.shared_stock_order_operations x where x.account_id=output.account_id and
      x.request_id=output.request_id and x.transaction_id=pg_current_xact_id_if_assigned() and not exists(
        select 1 from app_private.shared_stock_order_operation_closures c where (c.account_id,c.request_id,c.operation)=(x.account_id,x.request_id,x.operation))
      order by x.operation limit 1;
    if operation is null or tg_op='DELETE' or tg_table_name='fulfillment_transfer_lines' then
      raise exception 'shared_stock_assembly_output_quarantined' using errcode='23514'; end if;
    if tg_table_name='batches' then
      if to_jsonb(new)-array['status','quantity_available','updated_at']<>to_jsonb(old)-array['status','quantity_available','updated_at'] or
        new.quantity_available not between 0 and output.packages then raise exception 'shared_stock_output_identity_changed' using errcode='23514'; end if;
    elsif tg_table_name in ('fulfillment_stock_balances','fulfillment_stock_ledger') then
      if (new.stock_owner_tenant_id,new.custodian_provider_id,new.location_id) is distinct from (output.owner_id,output.custodian_id,output.location_id) then
        raise exception 'shared_stock_output_identity_changed' using errcode='23514'; end if;
      if tg_table_name='fulfillment_stock_ledger' then
        if not ((operation='confirm' and new.event_type in ('opening_balance','bulk_order_reserve')) or
          (operation='cancel' and new.event_type='bulk_order_release')) then raise exception 'shared_stock_output_ledger_invalid' using errcode='23514'; end if;
      end if;
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $function$
;
commit;
