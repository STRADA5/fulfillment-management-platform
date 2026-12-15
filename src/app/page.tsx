import Link from "next/link";
import { z } from "zod";
import { PLATFORM_NAME } from "@/lib/platform-brand";

export const dynamic = "force-dynamic";

export default function Home() {
  const inbox = z.email().max(200).safeParse(process.env.CLIENT_ONBOARDING_EMAIL?.trim());
  const recipient = inbox.success ? inbox.data.split("@").map(encodeURIComponent).join("@") : null;
  const subject = encodeURIComponent(`${PLATFORM_NAME} client onboarding`);
  const body = encodeURIComponent("Company name:\r\nYour name:\r\nWhat do you need help fulfilling?\r\n");

  return (
    <main className="min-h-screen bg-[#031221] px-5 py-16 text-slate-100">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-semibold tracking-wide text-cyan-200">{PLATFORM_NAME}</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">Fulfillment for your business</h1>
        <p className="mt-4 max-w-xl text-lg text-slate-300">
          Manage warehouse inventory, orders, and shipments in one workspace.
        </p>
        <section aria-labelledby="onboarding-heading" className="mt-10 rounded-xl border border-slate-700 bg-slate-900 p-6">
          <h2 id="onboarding-heading" className="text-xl font-semibold">New fulfillment clients</h2>
          {recipient ? (
            <>
              <p className="mt-2 text-slate-300">Tell us about your business and what you need to ship. Our team will review your request and contact you about setup.</p>
              <a href={`mailto:${recipient}?subject=${subject}&body=${body}`} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950">
                Email an onboarding request
              </a>
            </>
          ) : (
            <p className="mt-2 text-slate-300">Contact your fulfillment provider to request a workspace.</p>
          )}
        </section>
        <nav aria-label="Existing clients and customers" className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-cyan-200">
          <Link href="/fulfillment" className="inline-flex min-h-11 items-center underline underline-offset-4">Open your workspace</Link>
          <Link href="/app" className="inline-flex min-h-11 items-center underline underline-offset-4">Customer ordering</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">Privacy policy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center underline underline-offset-4">Platform terms</Link>
        </nav>
      </div>
    </main>
  );
}
