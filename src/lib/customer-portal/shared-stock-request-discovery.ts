import 'server-only';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const id = z.uuid();
const buyerRequest = z.object({
  request_id: id,
  created_at: z.string(),
  total_cents: z.number().int().nonnegative(),
  order_number: z.string().nullable(),
  closed: z.boolean(),
});
const staffRequest = z.object({
  owner_id: id,
  account_id: id,
  request_id: id,
  hold_id: id,
  product: z.string(),
  location: z.string(),
  phase: z.enum(['assemble', 'inspect', 'assign']),
});

async function readRequests<T>(actor: string, account: string | null, owner: string | null, item: z.ZodType<T>) {
  const client = await createSupabaseServerClient();
  const { data, error } = await client.rpc('list_shared_stock_requests', { p_account: account, p_owner: owner });
  const parsed = z.object({ actor_id: id, account_id: id.nullable(), owner_id: id.nullable(), items: z.array(item).max(30) }).safeParse(data);
  if (error || !parsed.success || parsed.data.actor_id !== actor || parsed.data.account_id !== account || parsed.data.owner_id !== owner) {
    throw new Error('Kit requests unavailable');
  }
  return parsed.data.items;
}

export function listBuyerKitRequests(actor: string, account: string) {
  return readRequests(actor, account, null, buyerRequest);
}

export async function listStaffKitRequests(actor: string, owner: string | null) {
  const items = await readRequests(actor, null, owner, staffRequest);
  if (owner && items.some(item => item.owner_id !== owner)) throw new Error('Assembly workspace changed');
  return items;
}
