import {z} from 'zod';
export const StaffMailState=z.enum(['not_sent','sending','sent','failed','unconfirmed','setup_required','rate_limited','denied','changed']);
export const StaffMailSummary=z.object({state:StaffMailState,attempt_id:z.uuid().optional(),sent_at:z.string().nullable().optional()});
export const StaffMailInput=z.strictObject({invitation:z.uuid(),version:z.number().int().positive(),request:z.uuid(),resend:z.boolean(),unconfirmedAck:z.boolean()});
export const StaffMailEnvelope=z.strictObject({version:z.literal(1),iv:z.string().regex(/^[A-Za-z0-9_-]{16}$/),tag:z.string().regex(/^[A-Za-z0-9_-]{22}$/),ciphertext:z.string().regex(/^[A-Za-z0-9_-]{22,1024}$/)});
export const StaffMailConnection=z.strictObject({configured:z.boolean(),sender:z.email().nullable(),version:z.number().int().nonnegative(),verified_at:z.string().nullable()});
export const StaffMailConnectInput=z.strictObject({sender:z.email().max(254).transform(s=>s.toLowerCase()),appPassword:z.string().max(32).transform(s=>s.replaceAll(' ','')).pipe(z.string().regex(/^[A-Za-z0-9]{16}$/)),version:z.number().int().nonnegative().max(2147483646),request:z.uuid(),authorized:z.literal(true)});
export type MailSummary=z.infer<typeof StaffMailSummary>;
export type MailConnectionState={status:'idle'|'saved'|'invalid'|'denied'|'changed'|'unavailable'|'uncertain'};
export const STRADA_OPERATOR_TENANT='8174278e-afa5-46e7-b57a-01a1c618a182';
export function canConnectStaffMail(contexts:{providers:{tenant_id:string;role:string|null;status:string}[]}){return contexts.providers.some(p=>p.tenant_id===STRADA_OPERATOR_TENANT&&p.role==='provider_manager'&&p.status==='active');}
export function canControlStradaRelationship(contexts:{providers:{id:string;tenant_id:string;role:string|null;status:string}[]},scope:{scope_kind:string;scope_id:string}|null){return scope?.scope_kind==='provider'&&contexts.providers.some(p=>p.id===scope.scope_id&&p.tenant_id===STRADA_OPERATOR_TENANT&&p.role==='provider_manager'&&p.status==='active');}
