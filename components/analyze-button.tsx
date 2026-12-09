"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, RotateCcw } from "lucide-react";
import { runAnalysis } from "@/lib/actions";

type Run = { id: string; status: string; error: string | null; stats: Record<string, number> | null };

export function AnalyzeButton({ projectId, label = "Run analysis", lastRun }: { projectId: string; label?: string; lastRun?: Run | null }) {
  const router = useRouter();
  const [run, setRun] = useState<Run | null>(lastRun ?? null);
  const [err, setErr] = useState<string | null>(null);
  const busy = run?.status === "queued" || run?.status === "processing";

  useEffect(() => {
    if (!busy || !run) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/analysis/${run.id}`).then((x) => x.json()).catch(() => null);
      if (!r) return;
      setRun(r);
      if (!["queued", "processing"].includes(r.status)) { clearInterval(t); router.refresh(); }
    }, 800);
    return () => clearInterval(t);
  }, [busy, run, router]);

  const start = async () => {
    setErr(null);
    try { const id = await runAnalysis(projectId); setRun({ id, status: "queued", error: null, stats: null }); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button className="btn-primary" onClick={start} disabled={busy}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : run?.status === "failed" ? <RotateCcw size={16} /> : <Play size={16} />}
        {busy ? (run?.status === "queued" ? "Queued…" : "Analysing…") : run?.status === "failed" ? "Retry analysis" : label}
      </button>
      {run && !busy && run.status !== "failed" && run.stats && (
        <span className="text-xs text-muted">Last run: {run.status.replace("_", " ")} · {run.stats.units ?? 0} records · {run.stats.clusters ?? 0} problem clusters</span>
      )}
      {run?.status === "failed" && <span className="max-w-md text-xs text-bad">Analysis failed: {run.error?.split("\n")[0]}</span>}
      {run?.error && run.status !== "failed" && <span className="max-w-md text-xs text-warn">{run.error.split("\n")[0]}</span>}
      {err && <span className="text-xs text-bad">{err}</span>}
    </div>
  );
}
