"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { generateRecs } from "@/lib/actions";

export function GenerateRecsButton({ opportunityId, hasRecs }: { opportunityId: string; hasRecs: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  return (
    <div className="flex items-center gap-2">
      {err && <span className="text-xs text-bad">{err}</span>}
      <button className="btn-secondary h-8 text-xs" disabled={pending} onClick={() => start(async () => {
        setErr(null);
        try { await generateRecs(opportunityId); router.refresh(); } catch (e) { setErr((e as Error).message); }
      })}>
        {pending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{hasRecs ? "Generate more" : "Generate recommendations"}
      </button>
    </div>
  );
}
