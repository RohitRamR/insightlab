"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import clsx from "clsx";
import { labelAction, skipAction, undoAction } from "@/app/ml/actions";

type Label = "relevant" | "question" | "problem";
const KEYS: Record<string, Label> = { "1": "relevant", "2": "question", "3": "problem" };

export function MlLabeller({ item, split, info, done, target }: {
  item: { id: string; text: string; pickedBy: string; left: number };
  split: "test" | "train";
  info: Record<Label, { title: string; key: string; help: string }>;
  done: number; target: number;
}) {
  const [v, setV] = useState<Record<Label, boolean>>({ relevant: false, question: false, problem: false });
  const [pending, start] = useTransition();
  const [itemId, setItemId] = useState(item.id);
  if (item.id !== itemId) { setItemId(item.id); setV({ relevant: false, question: false, problem: false }); }

  const toggle = useCallback((l: Label) => setV((o) => {
    const n = { ...o, [l]: !o[l] };
    if (l !== "relevant" && n[l]) n.relevant = true; // a question or problem is always relevant
    if (l === "relevant" && !n.relevant) { n.question = false; n.problem = false; }
    return n;
  }), []);
  const save = useCallback(() => start(async () => { await labelAction(item.id, split, v, item.pickedBy); }), [item, split, v]);
  const skip = useCallback(() => start(async () => { await skipAction(item.id); }), [item]);
  const undo = useCallback(() => start(async () => { await undoAction(split); }), [split]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (pending || e.metaKey || e.ctrlKey || e.altKey || (t && (t.closest("input, textarea, select, [contenteditable=true]")))) return;
      if (KEYS[e.key]) { e.preventDefault(); toggle(KEYS[e.key]); }
      else if (e.key === "Enter") { e.preventDefault(); save(); }
      else if (e.key.toLowerCase() === "s") { e.preventDefault(); skip(); }
      else if (e.key.toLowerCase() === "u") { e.preventDefault(); undo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, toggle, save, skip, undo]);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-3 flex items-center justify-between text-xs text-muted">
        <span>{split === "test" ? "Test set" : "Training set"} · {done} labelled{target ? ` · aim for ${target}` : ""}</span>
        <span>{split === "test" ? "Random test sample" : `${item.left.toLocaleString()} records in pool`}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded bg-subtle"><div className="h-full bg-primary" style={{ width: `${Math.min(100, (100 * done) / Math.max(1, target))}%` }} /></div>

      <blockquote className={clsx("card mt-4 whitespace-pre-wrap p-6 text-lg leading-relaxed text-ink", pending && "opacity-50")}>{item.text}</blockquote>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {(Object.keys(info) as Label[]).map((l) => (
          <button key={l} onClick={() => toggle(l)} aria-pressed={v[l]} title={info[l].help}
            className={clsx("rounded-lg border p-3 text-left transition", v[l] ? "border-primary bg-primary-soft" : "border-line bg-white hover:border-primary/40")}>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{info[l].title}</span>
              <kbd className="rounded border border-line bg-subtle px-1.5 text-xs">{info[l].key}</kbd>
            </div>
            <p className="mt-1 text-xs text-muted">{info[l].help}</p>
            <div className={clsx("mt-2 text-xs font-semibold", v[l] ? "text-primary" : "text-faint")}>{v[l] ? "Yes" : "No"}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn-primary" onClick={save} disabled={pending}>Save &amp; next <kbd className="ml-1 opacity-70">Enter</kbd></button>
        <button className="btn-secondary" onClick={skip} disabled={pending}>Not sure — skip <kbd className="ml-1 opacity-70">S</kbd></button>
        <button className="btn-secondary" onClick={undo} disabled={pending || done === 0}>Undo last <kbd className="ml-1 opacity-70">U</kbd></button>
      </div>
      <p className="mt-3 text-xs text-faint">Blind labelling: the keyword rules’ verdict is hidden so it can’t influence you. Off-topic comments are saved as not a question and not a problem.</p>
    </div>
  );
}
