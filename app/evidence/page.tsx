import Link from "next/link";
import { all, get } from "@/lib/db";
import { currentProject, feedbackWhere, FEEDBACK_FROM } from "@/lib/project";
import { Badge, Card, Empty, EvidenceTypeBadge, PageHeader, SentimentBadge } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Evidence Library" };
const PAGE = 50;

export default async function Evidence({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = await currentProject();
  if (!p) return <><PageHeader title="Evidence Library" /><NoProject /></>;
  const kind = sp.kind === "interview" ? "interview" : "feedback";
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim() || undefined;

  const fbCount = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records WHERE project_id = ?", p.id)!.n;
  const irCount = get<{ n: number }>("SELECT COUNT(*) AS n FROM interview_responses r JOIN interviews i ON i.id = r.interview_id WHERE i.project_id = ? AND r.response != ''", p.id)!.n;

  let body: React.ReactNode;
  let total = 0;
  if (kind === "feedback") {
    const w = feedbackWhere(p.id, { scope: "all", q, sentiment: sp.sentiment });
    const sql = w.sql.replace("f.is_irrelevant = 0", sp.irrelevant === "1" ? "f.is_irrelevant = 1" : "1 = 1");
    total = get<{ n: number }>(`SELECT COUNT(*) AS n ${FEEDBACK_FROM} WHERE ${sql}`, ...w.params)!.n;
    const rows = all<{ id: string; original_text: string; feedback_date: string | null; rating: number | null; evidence_type: string; sentiment: string | null; product: string | null; comp: string | null; source: string | null; is_irrelevant: number; verification_status: string; analyst_corrected: number | null; is_sample: number }>(
      `SELECT f.id, f.original_text, f.feedback_date, f.rating, f.evidence_type, a.sentiment, p.name AS product, cp.name AS comp, s.source_name AS source,
       f.is_irrelevant, f.verification_status, a.analyst_corrected, f.is_sample ${FEEDBACK_FROM} WHERE ${sql} ORDER BY f.feedback_date DESC, f.created_at DESC LIMIT ? OFFSET ?`,
      ...w.params, PAGE, (page - 1) * PAGE);
    body = rows.length ? (
      <div className="card divide-y divide-line">
        {rows.map((r) => (
          <Link key={r.id} href={`/evidence/${r.id}`} className="block p-4 hover:bg-subtle">
            <p className="line-clamp-2 text-sm">{r.original_text}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              <SentimentBadge s={r.sentiment} /><EvidenceTypeBadge type={r.evidence_type} />
              {r.comp ? <Badge tone="blue">competitor: {r.comp}</Badge> : r.product && <span>{r.product}</span>}
              <span>{r.source ?? "manual entry"}</span><span>{r.feedback_date ?? "undated"}</span>{r.rating != null && <span>{r.rating}★</span>}
              {r.analyst_corrected ? <Badge tone="good">analyst-corrected</Badge> : null}
              {r.is_irrelevant ? <Badge>irrelevant</Badge> : null}
              {r.is_sample ? <Badge tone="warn">synthetic</Badge> : null}
            </div>
          </Link>
        ))}
      </div>
    ) : <Empty title="No matching records" action={<Link href="/customer-voice/import" className="btn-primary">Import feedback</Link>}>Import feedback or change the filters.</Empty>;
  } else {
    const params: (string | number)[] = [p.id];
    let where = "i.project_id = ? AND r.response != ''";
    if (q) { where += " AND r.response LIKE ?"; params.push(`%${q}%`); }
    total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM interview_responses r JOIN interviews i ON i.id = r.interview_id WHERE ${where}`, ...params)!.n;
    const rows = all<{ id: string; question: string; response: string; reference_code: string; interview_id: string; consent_status: string; interview_date: string | null; sentiment: string | null }>(
      `SELECT r.id, r.question, r.response, i.reference_code, i.id AS interview_id, i.consent_status, i.interview_date, a.sentiment
       FROM interview_responses r JOIN interviews i ON i.id = r.interview_id LEFT JOIN feedback_analyses a ON a.interview_response_id = r.id
       WHERE ${where} ORDER BY i.interview_date DESC, r.sort LIMIT ? OFFSET ?`, ...params, PAGE, (page - 1) * PAGE);
    body = rows.length ? (
      <div className="card divide-y divide-line">
        {rows.map((r) => (
          <Link key={r.id} href={`/evidence/${r.id}`} className="block p-4 hover:bg-subtle">
            <div className="text-xs text-muted">{r.question}</div>
            <p className="mt-0.5 line-clamp-2 text-sm">{r.response}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              <SentimentBadge s={r.sentiment} /><EvidenceTypeBadge type="direct" /><span>Interview {r.reference_code}</span><span>{r.interview_date ?? "undated"}</span>
              {r.consent_status !== "given" && <Badge tone="warn">consent {r.consent_status} — excluded from analysis</Badge>}
            </div>
          </Link>
        ))}
      </div>
    ) : <Empty title="No interview responses" action={<Link href="/research" className="btn-primary">Go to Customer Research</Link>}>Record interviews in Customer Research.</Empty>;
  }

  const qs = (extra: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ kind, q, sentiment: sp.sentiment, irrelevant: sp.irrelevant, ...extra })) if (v != null && v !== "") u.set(k, String(v));
    return `/evidence?${u}`;
  };
  const pages = Math.ceil(total / PAGE);

  return (
    <>
      <PageHeader title="Evidence Library" subtitle="Every stored customer record and interview response. Open a record to see its original text, source, analysis and the insights it supports — and to correct the AI classification." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={qs({ kind: "feedback", page: undefined })} className={kind === "feedback" ? "btn-primary" : "btn-secondary"}>Customer feedback ({fbCount})</Link>
        <Link href={qs({ kind: "interview", page: undefined, sentiment: undefined, irrelevant: undefined })} className={kind === "interview" ? "btn-primary" : "btn-secondary"}>Interview responses ({irCount})</Link>
      </div>
      <Card className="mb-4">
        <form className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input name="q" defaultValue={q} placeholder="Search text…" className="input max-w-xs" aria-label="Search text" />
          {kind === "feedback" && <>
            <select name="sentiment" defaultValue={sp.sentiment ?? ""} className="input max-w-[160px]" aria-label="Sentiment"><option value="">Any sentiment</option>{["positive", "negative", "mixed", "neutral"].map((x) => <option key={x}>{x}</option>)}</select>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="irrelevant" value="1" defaultChecked={sp.irrelevant === "1"} /> Show only excluded (irrelevant, off-topic, non-English)</label>
          </>}
          <button className="btn-secondary">Filter</button>
        </form>
      </Card>
      <p className="mb-2 text-xs text-muted">{total} records{pages > 1 ? ` · page ${page} of ${pages}` : ""}</p>
      {body}
      {pages > 1 && <div className="mt-4 flex gap-2">{page > 1 && <Link className="btn-secondary" href={qs({ page: page - 1 })}>Previous</Link>}{page < pages && <Link className="btn-secondary" href={qs({ page: page + 1 })}>Next</Link>}</div>}
    </>
  );
}
