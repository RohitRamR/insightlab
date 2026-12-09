"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { askEvidence } from "@/lib/actions";
import type { AssistantAnswer } from "@/lib/assistant";

const EXAMPLES = ["What are the most common customer problems?", "Which problem should we investigate first?", "What do customers expect that the product does not provide?", "Negative feedback about packaging in the last 60 days"];

export function EvidenceAssistant() {
  const [q, setQ] = useState("");
  const [a, setA] = useState<AssistantAnswer | null>(null);
  const [pending, start] = useTransition();
  const ask = (text: string) => { setQ(text); start(async () => setA(await askEvidence(text))); };
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) ask(q.trim()); }} className="flex gap-2">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about the evidence…" aria-label="Question" />
        <button className="btn-primary" disabled={pending}>{pending ? <Loader2 size={14} className="animate-spin" /> : "Ask"}</button>
      </form>
      {!a && <div className="mt-2 flex flex-wrap gap-1">{EXAMPLES.map((x) => <button key={x} onClick={() => ask(x)} className="rounded border border-line px-2 py-1 text-left text-xs text-muted hover:bg-subtle">{x}</button>)}</div>}
      {a && (
        <div className="mt-3 text-sm">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ai">{a.intent} · retrieved from stored evidence</div>
          <p className="mt-1">{a.summary}</p>
          <ul className="mt-2 space-y-1.5">{a.items.map((i, k) => <li key={k}><Link href={i.href} className="link">{i.label}</Link>{i.detail && <span className="text-xs text-muted"> — {i.detail}</span>}</li>)}</ul>
          {a.insufficient && <p className="mt-2 text-xs text-warn">Limited evidence — collect more before drawing conclusions.</p>}
          <button className="mt-2 text-xs link" onClick={() => setA(null)}>Ask another question</button>
        </div>
      )}
    </div>
  );
}
