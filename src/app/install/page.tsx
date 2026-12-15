import Link from "next/link";
import { PLATFORM_NAME } from "@/lib/platform-brand";

export default function InstallPage() {
  return <main className="min-h-screen bg-[#031221] px-5 py-12 text-slate-100"><div className="mx-auto max-w-xl">
    <Link href="/app" className="inline-flex min-h-11 items-center text-cyan-200">← Back to {PLATFORM_NAME}</Link>
    <h1 className="mt-5 text-3xl font-semibold">Install {PLATFORM_NAME}</h1>
    <p className="mt-3 text-slate-300">Open your business’s app link in your device’s browser to add it to your home screen.</p>
    <section className="mt-8 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">iPhone or iPad</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-slate-300"><li>Open the link in Safari.</li><li>Tap Share, then Add to Home Screen. You may need to scroll down in the Share menu.</li><li>Keep Open as Web App enabled if shown, then tap Add.</li></ol></section>
    <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Android phone or tablet</h2><ol className="mt-4 list-decimal space-y-3 pl-5 text-slate-300"><li>Open the link in Chrome.</li><li>Tap the browser menu, then Install app or Add to Home screen.</li><li>Confirm installation.</li></ol></section>
    <p className="mt-6 text-sm text-slate-400">An internet connection is required for sign-in, inventory and orders. Installation becomes available once the business publishes its secure app link.</p>
  </div></main>;
}
