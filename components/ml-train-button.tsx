"use client";

import { useState, useTransition } from "react";
import { trainAction } from "@/app/ml/actions";

export function TrainButton({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button className="btn-primary" disabled={disabled || pending} onClick={() => start(async () => { setErr((await trainAction()).error); })}>
        {pending ? "Training and evaluating…" : "Train & evaluate"}
      </button>
      {disabled && <span className="text-xs text-faint">Needs 20+ test and 20+ training labels</span>}
      {err && <span role="alert" className="text-xs text-bad">{err}</span>}
    </div>
  );
}
