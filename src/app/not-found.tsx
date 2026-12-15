import Link from "next/link";
export default function NotFound() { return <main className="p-8"><h1 className="text-2xl">Workspace unavailable</h1><p className="mt-3">The requested workspace or record is not available to this account.</p><Link className="mt-4 inline-block underline" href="/fulfillment">Choose a workspace</Link></main>; }
