"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, ArrowLeft, Search } from "lucide-react";
import { findManualSections, manualAppHref, manualRoles, manualSections, manualUpdated } from "@/lib/fulfillment-operations/manual";

const textLink = "font-medium text-blue-600 underline underline-offset-4";
function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
function hashSnapshot() { return window.location.hash; }
function serverHash() { return ""; }

function Inline({ text, workspaceId, sectionNumber }: { text: string; workspaceId?: string | null; sectionNumber: number }) {
  const parts = text.split(/(\*\*.+?\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i): ReactNode => {
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`")) return <code className="break-words text-[0.9em]" key={i}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = manualAppHref(link[2], workspaceId, sectionNumber);
      return href.startsWith("#")
        ? <a key={i} className={textLink} href={href}>{link[1]}</a>
        : <Link prefetch={false} key={i} className={textLink} href={href}>{link[1]}</Link>;
    }
    return part;
  });
}

/** Render only the small, reviewed Markdown vocabulary used by the guide. No raw HTML. */
function LessonBody({ body, workspaceId, sectionNumber }: { body: string; workspaceId?: string | null; sectionNumber: number }) {
  const inline = (text: string) => <Inline text={text} workspaceId={workspaceId} sectionNumber={sectionNumber} />;
  return <div className="space-y-5 text-base leading-7">{body.split(/\n\s*\n/).map((block, index) => {
    if (block.startsWith("![")) {
      const images = [...block.matchAll(/!\[([^\]]+)\]\(assets\/([^)]+)\)/g)];
      return <div key={index} className={`grid items-start gap-4 ${images.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {images.map(([, alt, file]) => <figure key={file} className="max-w-xl">
          <Image className="h-auto max-w-full rounded-lg border border-slate-200" src={`/help/fulfillment/${file}`} alt={alt} width={600} height={600} unoptimized />
          <figcaption className="mt-2 text-sm text-slate-600">{alt}</figcaption>
        </figure>)}
      </div>;
    }
    if (block.startsWith("|")) {
      const rows = block.split("\n").filter((line) => !/^\|[\s|:-]+\|$/.test(line)).map((line) => line.slice(1, -1).split("|").map((cell) => cell.trim()));
      return <div key={index} className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr>{rows[0].map((cell, j) => <th className="border-b border-slate-200 p-3" scope="col" key={j}>{inline(cell)}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((row, j) => <tr key={j}>{row.map((cell, k) => <td className="border-b border-slate-200 p-3 align-top" key={k}>{inline(cell)}</td>)}</tr>)}</tbody>
      </table></div>;
    }
    if (/^\d+\. /.test(block)) return <ol className="list-decimal space-y-3 pl-6" key={index}>{block.split("\n").map((line, j) => <li key={j}>{inline(line.replace(/^\d+\. /, ""))}</li>)}</ol>;
    if (block.startsWith("- ")) return <ul className="list-disc space-y-3 pl-6" key={index}>{block.split("\n").map((line, j) => <li key={j}>{inline(line.replace(/^- /, ""))}</li>)}</ul>;
    if (/^#{2,3} /.test(block)) return <h3 key={index} className="pt-3 text-xl font-semibold">{inline(block.replace(/^#+ /, ""))}</h3>;
    return <p key={index}>{inline(block)}</p>;
  })}</div>;
}

export function FulfillmentSupportGuide({ workspaceId, initialRole = "", workspaceName }: { workspaceId?: string | null; initialRole?: string; workspaceName?: string }) {
  const [roleId, setRoleId] = useState(initialRole);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const hash = useSyncExternalStore(subscribeHash, hashSnapshot, serverHash);
  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView();
    if (hash.startsWith("#section-")) document.getElementById("lesson-heading")?.focus({ preventScroll: true });
  }, [hash]);
  const role = manualRoles.find((item) => item.id === roleId);
  const selected = manualSections.find((section) => `#${section.id}` === hash && section.number > 1);
  const lessons = role ? role.steps.map((n) => manualSections[n - 1]) : manualSections.slice(1);
  const results = findManualSections(query);
  const selectedIndex = selected ? lessons.findIndex((lesson) => lesson.id === selected.id) : -1;
  const previous = lessons[selectedIndex - 1];
  const next = selectedIndex >= 0 ? lessons[selectedIndex + 1] : undefined;
  return <div className="mx-auto max-w-5xl space-y-10">
    <header id="start" className="scroll-mt-24">
      <p className="text-sm font-medium text-blue-600">Settings / Support</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Your fulfillment guide</h1>
      <p className="mt-3 max-w-2xl text-slate-600">Start with your role, follow a lesson, or find a specific answer. This is the maintained guide for Strada Fulfillment Center.</p>
      <p className="mt-2 text-sm text-slate-500">Updated {manualUpdated} · {workspaceName ? `App links use ${workspaceName}.` : "Choose your authorized workspace when opening app pages."}</p>
    </header>

    <section aria-labelledby="roles-heading">
      <h2 id="roles-heading" className="text-2xl font-semibold">Are you a…</h2>
      <p className="mt-2 text-sm text-slate-600">Choose the work you do. You can change paths at any time; this does not change your account permissions.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {manualRoles.map((item) => <a key={item.id} href="#tutorial" aria-current={roleId === item.id ? "true" : undefined} onClick={() => { setRoleId(item.id); setQuery(""); }} className={`flex min-h-24 items-center justify-between gap-4 rounded-lg border p-5 transition hover:bg-slate-50 ${roleId === item.id ? "border-cyan-400 bg-slate-50" : "border-slate-200 bg-white"}`}>
          <span><span className="block font-semibold">{item.title}</span><span className="mt-1 block text-sm leading-6 text-slate-600">{item.description}</span></span><ArrowRight className="h-5 w-5 shrink-0" aria-hidden />
        </a>)}
        <a href="#browse" onClick={() => { setRoleId("all"); setQuery(""); searchRef.current?.focus({ preventScroll: true }); }} className="flex min-h-24 items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 hover:bg-slate-50">
          <span><span className="block font-semibold">Browse all help</span><span className="mt-1 block text-sm leading-6 text-slate-600">Explore every topic or search the full guide.</span></span><Search className="h-5 w-5 shrink-0" aria-hidden />
        </a>
      </div>
    </section>

    {role ? <section id="tutorial" className="scroll-mt-24 rounded-lg border border-slate-200 bg-white p-5 sm:p-7" aria-labelledby="tutorial-heading">
      <p className="text-sm text-blue-600">Your learning path</p>
      <h2 id="tutorial-heading" className="mt-1 text-2xl font-semibold">{role.title}</h2>
      <p className="mt-2 text-sm text-slate-600">Start with access, then follow these lessons in order. Use only the actions assigned to you.</p>
      <ol className="mt-5 grid list-decimal gap-x-8 pl-5 sm:grid-cols-2">{lessons.map((lesson) => <li key={lesson.id} className="py-2 pl-1"><a href={`#${lesson.id}`} className={textLink}>{lesson.title}</a></li>)}</ol>
      <a href={`#${lessons[0].id}`} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-lg bg-cyan-300 px-4 font-semibold">Start the first lesson <ArrowRight className="h-4 w-4" aria-hidden /></a>
    </section> : null}

    <section id="browse" className="scroll-mt-24" aria-labelledby="browse-heading">
      <h2 id="browse-heading" className="text-2xl font-semibold">Browse all help</h2>
      <label htmlFor="manual-search" className="mt-4 block text-sm font-medium">Search the entire guide</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input ref={searchRef} id="manual-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try returns, cash, or seller assignment" className="min-h-12 min-w-0 flex-1 rounded-lg border border-slate-300 px-4" />
        {query ? <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>Clear search</button> : null}
      </div>
      <p role="status" className="mt-2 text-sm text-slate-600">{results.length} topics{query ? " found across all roles" : " available"}</p>
      {results.length ? <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">{results.map((lesson) => <li key={lesson.id} className="border-b border-slate-200"><a href={`#${lesson.id}`} className="flex min-h-12 items-center justify-between gap-3 py-3 text-sm font-medium text-blue-600">{lesson.title}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden /></a></li>)}</ul> : <div className="mt-4 rounded-lg border border-slate-200 p-5"><p>No topics match “{query}”. Try a shorter phrase, clear search, or <a className={textLink} href="#section-21">open troubleshooting and support handoff</a>.</p></div>}
    </section>

    {selected ? <article id={selected.id} key={selected.id} className="scroll-mt-24 rounded-lg border border-slate-200 bg-white p-5 sm:p-8" aria-labelledby="lesson-heading">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-sm"><a href={role ? "#tutorial" : "#browse"} className={textLink}>{role ? "Back to your learning path" : "Back to all topics"}</a><a className={textLink} href="#start">Choose another role</a></div>
      <p className="text-sm text-slate-500">{role && selectedIndex >= 0 ? `Lesson ${selectedIndex + 1} of ${lessons.length} in your path` : "Full guide"} · Manual section {selected.number}</p>
      <h2 id="lesson-heading" tabIndex={-1} className="mb-6 mt-2 text-2xl font-semibold">{selected.title}</h2>
      <LessonBody body={selected.body} workspaceId={workspaceId} sectionNumber={selected.number} />
      <nav aria-label="Lesson navigation" className="mt-8 flex flex-wrap justify-between gap-4 border-t border-slate-200 pt-5">
        {previous ? <a className={`inline-flex min-h-11 items-center gap-2 ${textLink}`} href={`#${previous.id}`}><ArrowLeft className="h-4 w-4" aria-hidden />{previous.title}</a> : <a className={textLink} href={role ? "#tutorial" : "#browse"}>Back to topics</a>}
        {next ? <a className={`inline-flex min-h-11 items-center gap-2 ${textLink}`} href={`#${next.id}`}>Next: {next.title}<ArrowRight className="h-4 w-4" aria-hidden /></a> : <a className={textLink} href="#browse">Explore more topics</a>}
      </nav>
    </article> : null}
  </div>;
}
