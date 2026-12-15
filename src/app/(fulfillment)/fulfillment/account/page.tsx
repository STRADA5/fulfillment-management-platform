import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {AccountPasswordForm} from '@/components/account/password-form';
export const dynamic='force-dynamic';
export default async function AccountPage(){
 const {user}=await getFulfillmentSession();
 const date=(value:string|undefined)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('en-US',{timeZone:'America/Chicago',timeZoneName:'short'}):'Not recorded';
 return <OperationsShell email={user.email??''} workspace={null} workspaces={[]}><div className="mx-auto max-w-2xl text-slate-100"><h1 className="text-3xl font-semibold">Account</h1><p className="mt-2 text-sm text-slate-300">Your personal sign-in information applies across your workspaces.</p><section className="mt-6 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Account information</h2><dl className="mt-4 grid gap-4"><div><dt className="text-sm text-slate-400">Email</dt><dd className="break-all">{user.email??'Not recorded'}</dd></div><div><dt className="text-sm text-slate-400">Email confirmed</dt><dd>{user.email_confirmed_at?'Yes':'Pending'}</dd></div><div><dt className="text-sm text-slate-400">Account created</dt><dd>{date(user.created_at)}</dd></div><div><dt className="text-sm text-slate-400">Latest sign-in</dt><dd>{date(user.last_sign_in_at)}</dd></div></dl></section><section className="mt-6 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Change password</h2><AccountPasswordForm/></section></div></OperationsShell>;
}
