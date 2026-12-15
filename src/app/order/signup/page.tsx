import Link from "next/link";
import {signUpCustomerAction} from '@/app/order/actions';
import {CustomerPortalCodeSchema} from '@/lib/customer-portal/access-input';

export const dynamic = "force-dynamic";

export default async function CustomerSignupPage({searchParams}:{searchParams:Promise<{portal?:unknown;error?:unknown;notice?:unknown}>}){
  const query=await searchParams,parsed=CustomerPortalCodeSchema.safeParse(query.portal);
  const portal=parsed.success?parsed.data:'',orderPath=`/order${portal?`?portal=${encodeURIComponent(portal)}`:''}`;
  const errors:Record<string,string>={
    invalid:'Enter a valid name, email, portal code, and a password with at least eight characters.',
    signup:'Signup could not be confirmed. Check your email or sign in before trying signup again.',
    'signup-unverified':'The signup outcome could not be confirmed. Check your email or sign in before trying signup again. Do not create a second login just to retry business access.',
    portal:'Business access could not be confirmed. Sign in and check the current portal before sending another request.',
    configuration:'Customer signup is being configured. Please contact the business.',
  };
  const error=typeof query.error==='string'&&Object.hasOwn(errors,query.error)?errors[query.error]:undefined;
  const checkEmail=query.notice==='check-email',recovery=checkEmail||Boolean(error&&query.error!=='invalid');
  const field='min-h-11 rounded border border-slate-600 bg-slate-950 px-3';
  return <main className="min-h-screen bg-[#031221] px-6 py-12 text-slate-100"><div className="mx-auto max-w-md">
    <Link href={orderPath} className="text-sm text-cyan-300">← Back to customer ordering</Link>
    <h1 className="mt-8 text-3xl font-semibold">Create a customer account</h1>
    <p className="mt-3 text-sm leading-relaxed text-slate-300">Your account still needs business approval before it can see products or submit orders.</p>
    {error?<p role="alert" className="mt-6 rounded-lg border border-red-400/60 bg-red-950/40 p-4 text-sm text-red-100">{error}</p>:null}
    {checkEmail?<p role="status" className="mt-6 rounded-lg border border-emerald-400/60 bg-emerald-950/40 p-4 text-sm text-emerald-100">If signup was accepted, check your email for the confirmation link. Then sign in to request business access. Email confirmation does not approve business access.</p>:null}
    {recovery?<section aria-label="Check existing signup" className="mt-8 grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
      <p className="text-sm leading-relaxed text-slate-300">No signup or access request is sent by opening these links. The current portal will check your signed-in access.</p>
      <Link href={`/login?next=${encodeURIComponent(orderPath)}`} className="inline-flex min-h-12 items-center text-cyan-200 underline">Sign in to check your account</Link>
      <Link href={orderPath} className="inline-flex min-h-12 items-center text-cyan-200 underline">Check business access</Link>
    </section>:<form action={signUpCustomerAction} aria-label="Create customer account" className="mt-8 grid gap-5">
      <label className="grid gap-1 text-sm">Business portal code<input name="portal" required minLength={3} maxLength={63} pattern="[a-z0-9][a-z0-9-]*" defaultValue={portal} className={field}/><span className="text-xs text-slate-400">Use the code supplied by the business.</span></label>
      <label className="grid gap-1 text-sm">Your name<input name="name" required minLength={2} maxLength={120} autoComplete="name" className={field}/></label>
      <label className="grid gap-1 text-sm">Email<input name="email" required type="email" maxLength={254} autoComplete="email" className={field}/></label>
      <label className="grid gap-1 text-sm">Password<input name="password" required type="password" minLength={8} maxLength={1024} autoComplete="new-password" className={field}/></label>
      <button type="submit" className="min-h-12 rounded bg-cyan-300 px-4 font-bold text-slate-950">Create account</button>
    </form>}
  </div></main>;
}
