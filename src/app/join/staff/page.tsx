import {z} from 'zod';
import {RegisterInvitedStaff} from './register-form';
export default async function JoinStaffPage({searchParams}:{searchParams:Promise<{invitation?:string}>}){
 const invitation=z.uuid().safeParse((await searchParams).invitation),signIn='/login?next=%2Ffulfillment%2Finvitations';
 return <main className="min-h-screen bg-[#031221] px-5 py-12 text-slate-100"><div className="mx-auto max-w-lg"><h1 className="text-3xl font-semibold">Join your team on SolSeal</h1>{!invitation.success?<p role="alert" className="mt-6">Open the complete invitation link from your company administrator.</p>:<><p className="mt-4 text-slate-300">Use the exact email address that received the invitation. Confirm your email before accepting team access.</p><RegisterInvitedStaff invitation={invitation.data} signIn={signIn}/></>}</div></main>;
}
