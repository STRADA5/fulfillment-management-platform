import Link from "next/link";
export function ConfirmationRequired({ invitation, kind, uncertain = false }: { invitation: string; kind: "client" | "staff"; uncertain?: boolean }) {
  const href = `/join/confirm?${new URLSearchParams({ invitation, kind })}`;
  return <section role="status" className="mt-8 rounded-xl border border-slate-600 p-5">
    <h2 className="text-xl font-semibold">{uncertain ? "Registration could not be confirmed" : "Confirm your email to continue"}</h2>
    <p className="mt-3 text-slate-300">{uncertain ? "Check your inbox before trying to create another account. No account creation or email delivery has been confirmed." : "Your next step is email confirmation. Open the confirmation message sent to your invited email address and follow its verification link."}</p>
    <Link prefetch={false} href={href} className="mt-5 inline-flex min-h-12 items-center justify-center rounded bg-cyan-300 px-5 font-semibold text-slate-950">Confirm your email</Link>
  </section>;
}
