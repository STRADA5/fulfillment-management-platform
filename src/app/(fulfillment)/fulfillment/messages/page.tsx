import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { canSwitchFulfillmentWorkspaces, isClientWorkspaceView } from "@/lib/fulfillment-access/client-capabilities";
import { MessageComposer, RefreshMessages } from "./composer";

import {MarkVisibleMessagesRead} from '@/components/fulfillment-operations/message-alerts';
const path = "/fulfillment/messages";
const cursor = z.string().refine((value) =>
  /^[1-9][0-9]{0,18}$/.test(value) && (value.length < 19 || value <= "9223372036854775807"));
const boardSchema = z.object({
  tenant_id: z.uuid(), tenant_name: z.string(),
  relationship_id: z.uuid().nullable(), provider_name: z.string().nullable(),
});
const messageSchema = z.object({
  id: cursor, body: z.string(), created_at: z.iso.datetime({ offset: true }),
  author_code: z.string(), author_side: z.enum(["client", "provider"]), mine: z.boolean(),
});
type Board = z.infer<typeof boardSchema>;
const messageDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function boardUrl(board: Pick<Board, "tenant_id" | "relationship_id">, before?: string) {
  const query = new URLSearchParams({ client: board.tenant_id, board: board.relationship_id ?? "team" });
  if (before) query.set("before", before);
  return `${path}?${query}`;
}

export default async function MessagesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const selected = z.object({
    client: z.uuid().optional(),
    board: z.union([z.literal("team"), z.uuid()]).optional(),
    before: cursor.optional(),
  }).safeParse(query);
  if (!selected.success) notFound();
  const { client: clientId, board: boardId, before } = selected.data;
  if ((!clientId && boardId) || (before && !boardId)) notFound();

  const { client, user } = await getFulfillmentSession();
  const [{ data, error }, workspaces, contexts] = await Promise.all([
    client.rpc("list_fulfillment_message_boards"),
    listFulfillmentWorkspaces().catch(() => []),
    listFulfillmentAccessContexts().catch(() => null),
  ]);
  const listed = boardSchema.array().safeParse(data);
  const boards = error || !listed.success ? null : listed.data;
  const selectedBoard = clientId
    ? boards?.find((board) => board.tenant_id === clientId && (!boardId || (board.relationship_id ?? "team") === boardId))
    : boards?.[0];
  const workspace = workspaces.find((candidate) => candidate.id === (clientId ?? selectedBoard?.tenant_id)) ?? null;
  if (boards && clientId && !selectedBoard && (boardId || !workspace)) notFound();

  const history = selectedBoard ? await client.rpc("read_fulfillment_messages", {
    p_tenant: selectedBoard.tenant_id, p_relationship: selectedBoard.relationship_id, p_before: before ?? null,
  }) : null;
  const parsed = messageSchema.array().max(51).safeParse(history?.data);
  const messages = history && !history.error && parsed.success ? parsed.data.slice(0, 50) : null;
  const hasOlder = messages && parsed.success && parsed.data.length > messages.length;

  return (
    <OperationsShell clientView={contexts?isClientWorkspaceView(contexts,workspace?.id):false} email={user.email ?? ""} workspace={workspace} workspaces={workspaces}
      canSwitchWorkspaces={contexts ? canSwitchFulfillmentWorkspaces(contexts) : false}
      platformAdmin={contexts?.platform_admin}>
      <div className="mx-auto max-w-4xl">
        <h1 className="text-3xl font-semibold">Messages</h1>
        {!boards ? <p className="mt-4" role="alert">Messages are unavailable. Refresh to try again.</p> : null}
        {boards?.length === 0 ? <p className="mt-4">You don’t have any message boards yet.</p> : null}
        {boards && boards.length > 0 && !selectedBoard && (
          <p className="mt-4">No boards are available in this workspace. <Link href={path} className="underline">View your other boards</Link></p>
        )}
        {boards && boards.length > 0 && selectedBoard && (
          <div className="mt-6 grid gap-6 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <nav aria-label="Message boards" className="grid content-start gap-2">
              {boards.map((board) => (
                <Link key={boardUrl(board)} href={boardUrl(board)}
                  aria-current={board === selectedBoard ? "page" : undefined}
                  className="rounded-lg border border-slate-600 bg-slate-900 p-3 text-slate-100 aria-[current=page]:border-cyan-300">
                  <span className="block font-semibold">{board.relationship_id ? "Fulfillment Support" : "Team"}</span>
                  <span className="block break-words text-sm text-slate-300">
                    {board.provider_name ? `${board.tenant_name} · ${board.provider_name}` : board.tenant_name}
                  </span>
                </Link>
              ))}
            </nav>
            <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4 text-slate-100 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">{selectedBoard.relationship_id ? "Fulfillment Support" : "Team"}</h2>
                {before ? (
                  <Link prefetch={false} href={boardUrl(selectedBoard)} className="text-sm text-cyan-200 underline">Latest messages</Link>
                ) : (
                  <RefreshMessages />
                )}
              </div>
              <p className="mt-1 text-sm text-slate-300">
                {selectedBoard.provider_name ? `${selectedBoard.tenant_name} and ${selectedBoard.provider_name}` : `${selectedBoard.tenant_name} staff`}
              </p>
              {messages === null ? <p role="alert" className="mt-5">This board couldn’t be loaded. Reopen it to try again.</p> : (
                <>
                  {hasOlder && (
                    <Link href={boardUrl(selectedBoard, messages.at(-1)?.id)} className="mt-5 inline-block text-sm text-cyan-200 underline">Older messages</Link>
                  )}
                  {!before&&messages[0]?<MarkVisibleMessagesRead tenant={selectedBoard.tenant_id} relationship={selectedBoard.relationship_id} message={messages[0].id}/>:null}
                  <ol className="mt-5 grid gap-3" aria-label="Conversation">
                    {messages.slice().reverse().map((message) => (
                      <li key={message.id} className={`min-w-0 rounded-lg border p-3 ${message.mine ? "border-cyan-600 bg-slate-800" : "border-slate-700 bg-slate-950"}`}>
                        <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-300">
                          <span>{message.mine ? "You" : `${message.author_side === "provider" ? selectedBoard.provider_name : selectedBoard.tenant_name} · ${message.author_code}`}</span>
                          <time dateTime={message.created_at}>{messageDate.format(new Date(message.created_at))} UTC</time>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{message.body}</p>
                      </li>
                    ))}
                  </ol>
                  {!messages.length && <p className="mt-3 text-sm text-slate-300">No messages yet.</p>}
                  {!before && (
                    <MessageComposer key={`${user.id}/${boardUrl(selectedBoard)}`} actor={user.id} tenant={selectedBoard.tenant_id}
                      relationship={selectedBoard.relationship_id} request={crypto.randomUUID()} />
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
