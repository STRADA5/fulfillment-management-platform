import Link from 'next/link';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {GoogleMailConnectionForm} from '@/components/fulfillment-access/google-mail-connection-form';
import {MailDisconnectForm} from '@/components/fulfillment-access/mail-disconnect-form';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {canConnectStaffMail} from '@/lib/fulfillment-access/staff-mail-contracts';
import {GoogleMailConnection} from '@/lib/fulfillment-access/google-mail-contracts';
import {googleMailApplicationAvailable} from '@/lib/fulfillment-access/google-mail-configuration';
import {staffMailServiceAvailable} from '@/lib/fulfillment-access/staff-mail';
export default async function StaffMailPage({searchParams}:{searchParams:Promise<{google?:string}>}){
 const [q,session,contexts,workspaces]=await Promise.all([searchParams,getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
 const provider=canConnectStaffMail(contexts)?contexts.providers.find(p=>p.tenant_id==='8174278e-afa5-46e7-b57a-01a1c618a182'&&p.role==='provider_manager'&&p.status==='active'):undefined;
 let connection:null|ReturnType<typeof GoogleMailConnection.parse>=null;
 if(provider)try{const r=await session.client.rpc('read_google_mail_connection');const p=GoogleMailConnection.safeParse(r.data);if(!r.error&&p.success)connection=p.data;}catch{/* Never show a connection without its current server proof. */}
 const notices:Record<string,string>={cancelled:'Google connection was cancelled. Your saved workspaces and invitations are unchanged.',temporary_permission:'Google returned a temporary sender permission. The production sender setup still needs to be completed.',unavailable:'Google sender connection could not be completed. Try again or contact your platform administrator.',uncertain:'The sender save could not be confirmed. Check the connection shown below before trying again.',denied:'Google sender approval expired or no longer matches your sign-in. Start a new connection.'};
 const notice=typeof q.google==='string'&&Object.hasOwn(notices,q.google)?notices[q.google]:undefined;
 return <OperationsShell providerWorkspace={provider} workspace={null} workspaces={workspaces} email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={workspaces.length>1}>
  <main className="mx-auto min-w-0 max-w-2xl text-slate-100"><Link className="inline-block min-h-11 py-3 text-cyan-200 underline" href={provider?`/fulfillment/access?provider=${provider.id}`:'/fulfillment'}>Back to access and teams</Link><h1 className="text-3xl font-semibold">Invitation email</h1><p className="mt-3 text-slate-300">Connect the mailbox that sends workspace and staff invitations across SolSeal. Only Strada Fulfillment controls this sender.</p>
  {notice?<p role="alert" className="mt-4 rounded-lg border border-amber-600 p-4">{notice}</p>:null}
  {connection?<section className="mt-6 grid gap-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><p role="status">{connection.configured?`${connection.method==='google_oauth'?'Sender connected and verified.':'Existing sender connected.'} ${connection.sender}`:'No automatic sender is connected yet.'}</p>{staffMailServiceAvailable()&&googleMailApplicationAvailable()?<GoogleMailConnectionForm sender={connection.sender??session.user.email??''} version={connection.version}/>:<p role="alert">Google sender setup is being completed. Your existing invitations remain saved.</p>}{connection.configured?<MailDisconnectForm version={connection.version}/>:null}</section>:<p role="alert" className="mt-6 rounded-xl border border-amber-700 p-5">{provider?'Email connection settings are unavailable. Refresh or contact your platform administrator.':'Strada Fulfillment manager access is required.'}</p>}
  </main>
 </OperationsShell>;
}
