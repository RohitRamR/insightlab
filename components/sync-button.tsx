"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { syncConnector } from "@/lib/actions";

export function SyncButton({ id, disabled, running }: { id: string; disabled?: boolean; running?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  const busy = pending || running;
  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn-secondary" disabled={disabled || busy} onClick={() => start(async () => {
        setMsg(null);
        const r = await syncConnector(id) as Record<string, unknown>;
        if (r?.error) setMsg(String(r.error));
        else if (r?.skipped) setMsg("Already running");
        else setMsg(`${r.new ?? 0} new · ${r.already_collected ?? 0} already collected`);
        router.refresh();
      })}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} {busy ? "Collecting…" : "Sync now"}
      </button>
      {msg && <span className="max-w-[260px] text-right text-xs text-muted">{msg}</span>}
    </div>
  );
}
