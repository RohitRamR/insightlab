import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { correctAnalysis, deleteFeedback } from "@/lib/actions";
import { TOPICS, type TopicKey } from "@/lib/analysis/lexicon";
import { AIBlock, Badge, Card, EvidenceTypeBadge, Field, fmtDate, Note, PageHeader, SentimentBadge, StatusBadge } from "@/components/ui";

export const metadata = { title: "Evidence" };

type Statement = { text: string; topic: string | null; sentiment: string; is_problem: boolean; concept: string | null; severity: number };

export default async function EvidenceDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const isInterview = id.startsWith("ir_");
  const fb = !isInterview ? get<{ id: string; original_text: string; feedback_date: string | null; rating: number | null; evidence_type: string; customer_segment: string | null; customer_ref: string | null; verified_purchase: number | null; verification_status: string; is_irrelevant: number; is_sample: number; created_at: string; source_url: string | null; exclusion_reason: string | null; product: string | null; brand: string | null; comp: string | null; competitor: string | null; source: string | null; permission: string | null; file_name: string | null }>(
    `SELECT f.*, p.name AS product, b.name AS brand, cp.name AS comp, co.name AS competitor, s.source_name AS source, s.permission_status AS permission, im.file_name
     FROM feedback_records f LEFT JOIN products p ON p.id = f.product_id LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN competitor_products cp ON cp.id = f.competitor_product_id LEFT JOIN competitors co ON co.id = cp.competitor_id
     LEFT JOIN feedback_sources s ON s.id = f.source_id LEFT JOIN imports im ON im.id = f.import_id WHERE f.id = ?`, id) : undefined;
  const ir = isInterview ? get<{ id: string; question: string; response: string; reference_code: string; interview_id: string; consent_status: string; interview_date: string | null; method: string | null; product: string | null }>(
    `SELECT r.id, r.question, r.response, i.reference_code, i.id AS interview_id, i.consent_status, i.interview_date, i.method, p.name AS product
     FROM interview_responses r JOIN interviews i ON i.id = r.interview_id LEFT JOIN products p ON p.id = i.product_id WHERE r.id = ?`, id) : undefined;
  if (!fb && !ir) notFound();

  const a = get<{ sentiment: string; statements_json: string; needs_json: string; is_assumption: number; severity: number | null; provider: string; model_version: string | null; analyst_corrected: number; analyst_note: string | null; created_at: string }>(
    `SELECT * FROM feedback_analyses WHERE ${isInterview ? "interview_response_id" : "feedback_id"} = ?`, id);
  const statements: Statement[] = a ? JSON.parse(a.statements_json) : [];
  const needs = a ? JSON.parse(a.needs_json) as { needs?: string[]; expectations?: string[]; churn_signal?: boolean } : null;
  const clusters = all<{ id: string; title: string; status: string; reason: string | null }>(
    `SELECT DISTINCT c.id, c.title, c.status, l.reason FROM evidence_links l JOIN problem_clusters c ON c.id = l.cluster_id WHERE l.${isInterview ? "interview_response_id" : "feedback_id"} = ?`, id);
  const personas = all<{ id: string; title: string }>(`SELECT DISTINCT p.id, p.title FROM evidence_links l JOIN personas p ON p.id = l.persona_id WHERE l.${isInterview ? "interview_response_id" : "feedback_id"} = ?`, id);
  const del = fb ? deleteFeedback.bind(null, id) : null;

  return (
    <>
      <PageHeader eyebrow={<Link href={`/evidence${isInterview ? "?kind=interview" : ""}`} className="link">← Evidence Library</Link>} title={isInterview ? `Interview ${ir!.reference_code} response` : "Customer feedback record"} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Original text">
            {fb?.is_sample ? <div className="mb-2"><Badge tone="warn">synthetic sample — not real customer feedback</Badge></div> : null}
            {fb?.exclusion_reason ? <div className="mb-2"><Note tone="warn">{fb.exclusion_reason === "off_topic" ? "Excluded from analysis: collected automatically but does not mention the brand or product terms." : "Excluded from analysis: appears not to be in English, which the local classifier cannot read reliably."} Untick “Irrelevant / spam” below to include it.</Note></div> : null}
            {ir && <p className="mb-2 text-xs text-muted">Question: {ir.question}</p>}
            <blockquote className="whitespace-pre-wrap border-l-4 border-line pl-4 text-[15px] leading-relaxed">{fb?.original_text ?? ir!.response}</blockquote>
            <p className="mt-2 text-xs text-faint">Stored exactly as collected. Analysis below is derived from this text and never replaces it.</p>
          </Card>

          <AIBlock label={a?.analyst_corrected ? "AI classification — corrected by analyst" : "AI classification"} provider={a ? `${a.provider}${a.model_version ? ` · ${a.model_version}` : ""}` : undefined}>
            {!a ? <p className="text-sm text-muted">Not analysed yet. Run analysis from Customer Voice.</p> : (
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">Overall: <SentimentBadge s={a.sentiment} />{a.is_assumption ? <Badge tone="warn">assumption / expectation, not experience</Badge> : null}{needs?.churn_signal ? <Badge tone="bad">churn signal</Badge> : null}{a.severity ? <span className="text-xs text-muted">severity {a.severity}/100</span> : null}</div>
                {statements.length > 0 && (
                  <table className="w-full text-sm"><thead><tr className="border-b border-line"><th className="th">Statement</th><th className="th">Topic</th><th className="th">Sentiment</th><th className="th">Problem?</th></tr></thead>
                    <tbody>{statements.map((st, k) => <tr key={k} className="border-b border-line last:border-0"><td className="td">{st.text}</td><td className="td text-xs">{st.topic ? TOPICS[st.topic as TopicKey] ?? st.topic : "—"}</td><td className="td"><SentimentBadge s={st.sentiment} /></td><td className="td text-xs">{st.is_problem ? `yes (${st.severity})` : "no"}</td></tr>)}</tbody></table>
                )}
                {(needs?.needs?.length ?? 0) > 0 && <p><span className="text-muted">Implied needs:</span> {needs!.needs!.join("; ")}</p>}
                {(needs?.expectations?.length ?? 0) > 0 && <p><span className="text-muted">Expectations:</span> {needs!.expectations!.join("; ")}</p>}
                {a.analyst_note && <p className="text-xs">Analyst note: {a.analyst_note}</p>}
              </div>
            )}
          </AIBlock>

          {a && (
            <Card title="Correct the classification">
              <form action={correctAnalysis} className="space-y-3 text-sm">
                <input type="hidden" name={isInterview ? "interview_response_id" : "feedback_id"} value={id} />
                <Field label="Overall sentiment"><select name="sentiment" defaultValue={a.sentiment} className="input max-w-xs">{["positive", "negative", "mixed", "neutral"].map((x) => <option key={x}>{x}</option>)}</select></Field>
                {statements.map((st, k) => (
                  <div key={k} className="flex flex-wrap items-center gap-3 rounded border border-line p-2">
                    <span className="min-w-0 flex-1 text-xs">{st.text}</span>
                    <select name={`st_${k}_sentiment`} defaultValue={st.sentiment} className="input w-32" aria-label={`Sentiment of statement ${k + 1}`}>{["positive", "negative", "neutral"].map((x) => <option key={x}>{x}</option>)}</select>
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" name={`st_${k}_problem`} defaultChecked={st.is_problem} /> problem</label>
                  </div>
                ))}
                {fb && <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Verification"><select name="verification_status" defaultValue={fb.verification_status} className="input">{["unverified", "reviewed", "verified", "disputed"].map((x) => <option key={x}>{x}</option>)}</select></Field>
                  <label className="mt-6 flex items-center gap-2"><input type="checkbox" name="is_irrelevant" defaultChecked={!!fb.is_irrelevant} /> Irrelevant / spam (excluded from analysis)</label>
                </div>}
                <Field label="Analyst note"><textarea name="analyst_note" defaultValue={a.analyst_note ?? ""} rows={2} className="input" /></Field>
                <button className="btn-primary">Save correction</button>
                <p className="text-xs text-faint">Corrections are preserved when analysis is re-run. Re-run analysis to update problem clusters.</p>
              </form>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Source">
            <dl className="space-y-1.5 text-sm">
              {fb ? <>
                <div><dt className="text-xs text-muted">Evidence type</dt><dd><EvidenceTypeBadge type={fb.evidence_type} /></dd></div>
                <div><dt className="text-xs text-muted">Product</dt><dd>{fb.comp ? <>{fb.competitor} — {fb.comp} <Badge tone="blue">competitor</Badge></> : fb.product ? `${fb.brand} — ${fb.product}` : "Not assigned (needs review)"}</dd></div>
                <div><dt className="text-xs text-muted">Source</dt><dd>{fb.source ?? "Manual entry"}{fb.permission && <span className="ml-1 text-xs text-muted">({fb.permission})</span>}</dd></div>
                {fb.file_name && <div><dt className="text-xs text-muted">Import / sync</dt><dd className="break-all">{fb.file_name}</dd></div>}
                {fb.source_url && /^https?:\/\//.test(fb.source_url) && <div><dt className="text-xs text-muted">Original</dt><dd><a className="link break-all" href={fb.source_url} target="_blank" rel="noopener noreferrer nofollow">Open on the platform ↗</a></dd></div>}
                <div><dt className="text-xs text-muted">Date</dt><dd>{fb.feedback_date ?? "Unknown"}</dd></div>
                <div><dt className="text-xs text-muted">Rating</dt><dd>{fb.rating != null ? `${fb.rating} / 5` : "—"}</dd></div>
                <div><dt className="text-xs text-muted">Segment</dt><dd>{fb.customer_segment ?? "—"}</dd></div>
                <div><dt className="text-xs text-muted">Customer reference</dt><dd>{fb.customer_ref ?? "—"} <span className="text-xs text-faint">(pseudonymised)</span></dd></div>
                <div><dt className="text-xs text-muted">Verified purchase</dt><dd>{fb.verified_purchase == null ? "Unknown" : fb.verified_purchase ? "Yes" : "No"}</dd></div>
                <div><dt className="text-xs text-muted">Imported</dt><dd>{fmtDate(fb.created_at)}</dd></div>
              </> : <>
                <div><dt className="text-xs text-muted">Evidence type</dt><dd><EvidenceTypeBadge type="direct" /></dd></div>
                <div><dt className="text-xs text-muted">Interview</dt><dd><Link className="link" href={`/research/${ir!.interview_id}`}>{ir!.reference_code}</Link></dd></div>
                <div><dt className="text-xs text-muted">Date / method</dt><dd>{ir!.interview_date ?? "—"} · {ir!.method ?? "—"}</dd></div>
                <div><dt className="text-xs text-muted">Product</dt><dd>{ir!.product ?? "—"}</dd></div>
                <div><dt className="text-xs text-muted">Consent</dt><dd><StatusBadge status={ir!.consent_status} /></dd></div>
              </>}
            </dl>
          </Card>
          <Card title="Supports these insights">
            {clusters.length || personas.length ? (
              <ul className="space-y-1.5 text-sm">
                {clusters.map((c) => <li key={c.id}><Link className="link" href={`/problems/${c.id}`}>{c.title}</Link> <StatusBadge status={c.status} />{c.reason && <div className="text-xs text-muted">{c.reason}</div>}</li>)}
                {personas.map((p) => <li key={p.id}><Link className="link" href="/personas">{p.title}</Link> <Badge tone="ai">persona</Badge></li>)}
              </ul>
            ) : <p className="text-sm text-muted">Not linked to any problem or persona.</p>}
          </Card>
          {del && (
            <Card title="Delete record">
              <Note tone="warn">Permanently removes this record and its analysis. Re-run analysis afterwards to update counts.</Note>
              <form action={del} className="mt-3"><button className="btn-danger">Delete permanently</button></form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
