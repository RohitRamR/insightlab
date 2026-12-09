"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { Upload, CheckCircle2, AlertTriangle } from "lucide-react";
import { createSource, importFeedback } from "@/lib/actions";
import { AnalyzeButton } from "./analyze-button";

type Row = Record<string, unknown>;
type Result = Awaited<ReturnType<typeof importFeedback>>;
const FIELDS = [
  { key: "text", label: "Feedback text", required: true, guess: /(review|feedback|comment|text|content|body|response|message)/i },
  { key: "rating", label: "Rating (0–5)", guess: /(rating|stars?|score)/i },
  { key: "date", label: "Date", guess: /(date|time|created|posted)/i },
  { key: "customer", label: "Customer ID (pseudonymised)", guess: /(customer|user|author|reviewer|email|name)/i },
  { key: "segment", label: "Customer segment", guess: /(segment|persona|cohort)/i },
  { key: "verified", label: "Verified purchase", guess: /(verified)/i },
  { key: "product", label: "Product name (per row)", guess: /(product|sku|item)/i },
] as const;

export function ImportWizard({ projectId, products, competitorProducts, sources }: {
  projectId: string; products: { id: string; name: string; brand: string }[]; competitorProducts: { id: string; name: string; competitor: string }[];
  sources: { id: string; source_name: string; permission_status: string }[];
}) {
  const [file, setFile] = useState<string>("");
  const [rows, setRows] = useState<Row[]>([]);
  const [cols, setCols] = useState<string[]>([]);
  const [map, setMap] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<string>(products[0] ? `p:${products[0].id}` : "");
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [srcList, setSrcList] = useState(sources);
  const [evType, setEvType] = useState<"public" | "survey" | "direct">("public");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const onFile = async (f: File) => {
    setErr(null); setResult(null);
    if (f.size > 15 * 1024 * 1024) return setErr("File is larger than 15 MB.");
    const ext = f.name.split(".").pop()?.toLowerCase();
    let data: Row[] = [];
    try {
      if (ext === "csv" || ext === "tsv" || ext === "txt") {
        const text = await f.text();
        const r = Papa.parse<Row>(text, { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
        data = r.data;
      } else if (ext === "xlsx" || ext === "xls") {
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
        data = XLSX.utils.sheet_to_json<Row>(wb.Sheets[wb.SheetNames[0]], { defval: "" });
      } else return setErr("Upload a .csv, .tsv, .xlsx or .xls file.");
    } catch (e) { return setErr(`Could not read the file: ${(e as Error).message}`); }
    if (!data.length) return setErr("The file has no data rows.");
    if (data.length > 20000) return setErr("Import up to 20,000 rows at a time.");
    const c = Object.keys(data[0]);
    const m: Record<string, string> = {};
    for (const fld of FIELDS) { const g = c.find((x) => fld.guess.test(x) && !Object.values(m).includes(x)); if (g) m[fld.key] = g; }
    setFile(f.name); setRows(data); setCols(c); setMap(m);
  };

  const checks = useMemo(() => {
    if (!rows.length || !map.text) return null;
    const empty = rows.filter((r) => !String(r[map.text] ?? "").trim()).length;
    const seen = new Set<string>(); let dups = 0;
    for (const r of rows) { const k = String(r[map.text] ?? "").trim().toLowerCase(); if (!k) continue; if (seen.has(k)) dups++; seen.add(k); }
    const badRating = map.rating ? rows.filter((r) => { const v = String(r[map.rating] ?? "").trim(); if (!v) return false; const x = Number(v.replace(/[^0-9.]/g, "")); return isNaN(x) || x < 0 || x > 5; }).length : 0;
    const noDate = map.date ? rows.filter((r) => !String(r[map.date] ?? "").trim()).length : rows.length;
    return { empty, dups, badRating, noDate };
  }, [rows, map]);

  const confirm = async () => {
    setBusy(true); setErr(null);
    try {
      const [kind, id] = target.split(":");
      const mapping = Object.fromEntries(Object.entries(map).filter(([, v]) => v)) as { text: string };
      const r = await importFeedback({ projectId, productId: kind === "p" ? id : null, competitorProductId: kind === "c" ? id : null, sourceId, evidenceType: evType, fileName: file, isSample: false, mapping, rows });
      setResult(r);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const addSource = async (fd: FormData) => {
    setErr(null);
    try { const id = await createSource(fd); setSrcList((s) => [...s, { id, source_name: String(fd.get("source_name")), permission_status: String(fd.get("permission_status")) }]); setSourceId(id); }
    catch (e) { setErr((e as Error).message); }
  };

  if (result) {
    return (
      <div className="card p-5">
        <div className="flex items-center gap-2 text-good"><CheckCircle2 size={18} /><h2 className="font-semibold">Import complete — {file}</h2></div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[["Total rows", result.total], ["Imported", result.imported], ["Duplicates skipped", result.duplicates], ["Invalid (rejected)", result.invalid], ["Need review", result.needs_review]].map(([k, v]) => (
            <div key={k as string} className="rounded-md border border-line p-3"><dt className="text-xs text-muted">{k}</dt><dd className="text-xl font-semibold tabular-nums">{v}</dd></div>
          ))}
        </dl>
        {result.sameFileImportedBefore && <p className="mt-3 text-sm text-warn">This exact file was imported before; duplicate rows were skipped.</p>}
        {result.rejected.length > 0 && (
          <details className="mt-4"><summary className="cursor-pointer text-sm font-medium">Row-level issues ({result.rejected.length})</summary>
            <ul className="mt-2 max-h-64 overflow-y-auto text-xs">{result.rejected.map((r, i) => <li key={i} className="border-b border-line py-1"><span className="font-medium">Row {r.row}:</span> {r.reason}{r.text ? <span className="text-faint"> — “{r.text}”</span> : null}</li>)}</ul>
          </details>
        )}
        <div className="mt-5 flex flex-wrap items-start gap-3"><AnalyzeButton projectId={projectId} label="Run AI analysis now" /><Link href="/customer-voice" className="btn-secondary">View feedback</Link><button className="btn-ghost" onClick={() => { setResult(null); setRows([]); setFile(""); }}>Import another file</button></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="text-sm font-semibold">1 · Upload file</h2>
        <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-subtle px-4 py-8 text-center hover:border-primary/50">
          <Upload size={20} className="text-faint" />
          <span className="text-sm">{file ? <><b>{file}</b> · {rows.length} rows · {cols.length} columns</> : "Choose a CSV or Excel file"}</span>
          <span className="text-xs text-faint">Max 15 MB / 20,000 rows. Original text is preserved exactly; customer IDs are pseudonymised.</span>
          <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <p className="mt-2 text-xs text-muted">Need a format? <a className="link" href="/samples/feedback-template.csv" download>Download the CSV template</a>.</p>
      </div>

      {rows.length > 0 && (
        <>
          <div className="card p-5">
            <h2 className="text-sm font-semibold">2 · Map columns</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {FIELDS.map((f) => (
                <label key={f.key} className="block"><span className="label">{f.label}{"required" in f && f.required ? " *" : ""}</span>
                  <select className="input" value={map[f.key] ?? ""} onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value }))}>
                    <option value="">{"required" in f && f.required ? "Select column" : "— not in file —"}</option>
                    {cols.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {checks && (
              <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <li className="flex gap-2">{checks.empty ? <AlertTriangle size={16} className="text-warn" /> : <CheckCircle2 size={16} className="text-good" />} {checks.empty} rows with no feedback text (will be rejected)</li>
                <li className="flex gap-2">{checks.dups ? <AlertTriangle size={16} className="text-warn" /> : <CheckCircle2 size={16} className="text-good" />} {checks.dups} repeated texts inside this file (will be skipped)</li>
                <li className="flex gap-2">{checks.badRating ? <AlertTriangle size={16} className="text-warn" /> : <CheckCircle2 size={16} className="text-good" />} {checks.badRating} ratings outside 0–5 (will be rejected)</li>
                <li className="flex gap-2">{checks.noDate ? <AlertTriangle size={16} className="text-warn" /> : <CheckCircle2 size={16} className="text-good" />} {checks.noDate} rows without a date (trend analysis needs dates)</li>
              </ul>
            )}
            <div className="mt-4 overflow-x-auto rounded-md border border-line">
              <table className="w-full min-w-[600px] text-xs">
                <thead><tr className="bg-subtle">{cols.map((c) => <th key={c} className="px-2 py-1.5 text-left font-medium">{c}{Object.entries(map).find(([, v]) => v === c) ? <span className="ml-1 text-primary">→ {Object.entries(map).find(([, v]) => v === c)![0]}</span> : null}</th>)}</tr></thead>
                <tbody>{rows.slice(0, 8).map((r, i) => <tr key={i} className="border-t border-line">{cols.map((c) => <td key={c} className="max-w-xs truncate px-2 py-1.5">{String(r[c] ?? "")}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <p className="mt-1 text-xs text-faint">Preview of the first {Math.min(8, rows.length)} of {rows.length} rows.</p>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-semibold">3 · Product, source and evidence type</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block"><span className="label">Feedback is about *</span>
                <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="" disabled>Select product</option>
                  <optgroup label="Mosaic products in this project">{products.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.brand} · {p.name}</option>)}</optgroup>
                  {competitorProducts.length > 0 && <optgroup label="Competitor products">{competitorProducts.map((p) => <option key={p.id} value={`c:${p.id}`}>{p.competitor} · {p.name}</option>)}</optgroup>}
                </select>
              </label>
              <label className="block"><span className="label">Source *</span>
                <select className="input" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                  <option value="" disabled>Select source</option>
                  {srcList.map((s) => <option key={s.id} value={s.id} disabled={s.permission_status === "not_permitted"}>{s.source_name} ({s.permission_status.replace("_", " ")})</option>)}
                </select>
              </label>
              <label className="block"><span className="label">Evidence type</span>
                <select className="input" value={evType} onChange={(e) => setEvType(e.target.value as typeof evType)}>
                  <option value="public">Public / digital feedback</option><option value="survey">Survey responses</option><option value="direct">Direct customer research</option>
                </select>
              </label>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-primary">+ Register a new source</summary>
              <form action={addSource} className="mt-2 grid gap-2 rounded-md border border-line p-3 sm:grid-cols-4">
                <input name="source_name" required placeholder="Source name, e.g. Amazon export (user-supplied)" className="input sm:col-span-2" />
                <select name="source_type" className="input"><option value="csv">CSV / Excel</option><option value="survey">Survey</option><option value="marketplace">Marketplace export</option><option value="youtube">YouTube API</option><option value="reddit">Reddit API</option><option value="manual">Manual entry</option></select>
                <select name="permission_status" className="input"><option value="unverified">Permission unverified</option><option value="permitted">Permitted</option></select>
                <input name="terms_reference" placeholder="Terms / permission reference" className="input sm:col-span-2" />
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="allow_ai_processing" defaultChecked /> AI processing allowed</label>
                <button className="btn-secondary">Save source</button>
              </form>
            </details>
          </div>

          {err && <p className="text-sm text-bad">{err}</p>}
          <div className="flex gap-2"><button className="btn-primary" disabled={busy || !map.text || !target || !sourceId} onClick={confirm}>{busy ? "Importing…" : `Confirm import of ${rows.length} rows`}</button></div>
        </>
      )}
      {!rows.length && err && <p className="text-sm text-bad">{err}</p>}
    </div>
  );
}
