import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { attachTranscript, deleteInterview, saveInterviewResponses } from "@/lib/actions";
import { TOPICS, type TopicKey } from "@/lib/analysis/lexicon";
import { AIBlock, Badge, Card, Field, fmtDate, Note, PageHeader, SentimentBadge, StatusBadge } from "@/components/ui";

export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const i = get<{ id: string; project_id: string; reference_code: string; interview_date: string | null; consent_status: string; product: string | null; relationship: string | null; interviewer: string | null; method: string | null; customer_segment: string | null; notes: string | null; transcript_name: string | null }>(
    "SELECT i.*, p.name AS product FROM interviews i LEFT JOIN products p ON p.id = i.product_id WHERE i.id = ?", id);
  if (!i) notFound();
  const responses = all<{ id: string; question: string; response: string; sentiment: string | null; statements_json: string | null; needs_json: string | null; is_assumption: number | null }>(
    `SELECT r.*, a.sentiment, a.statements_json, a.needs_json, a.is_assumption FROM interview_responses r LEFT JOIN feedback_analyses a ON a.interview_response_id = r.id WHERE r.interview_id = ? ORDER BY r.sort, r.created_at`, id);
  const findings = all<{ id: string; title: string; excerpt: string; response_id: string }>(
    `SELECT c.id, c.title, e.excerpt, e.interview_response_id AS response_id FROM evidence_links e JOIN problem_clusters c ON c.id = e.cluster_id
     JOIN interview_responses r ON r.id = e.interview_response_id WHERE r.interview_id = ? AND c.status != 'rejected'`, id);
  const qa = responses.filter((r) => !r.question.startsWith("Transcript passage"));
  const transcript = responses.filter((r) => r.question.startsWith("Transcript passage"));
  const extracted = responses.filter((r) => r.statements_json);
  const needs = [...new Set(extracted.flatMap((r) => JSON.parse(r.needs_json!).needs as string[]))];
  const expectations = extracted.flatMap((r) => (JSON.parse(r.needs_json!).expectations ?? []) as string[]);
  const likes = extracted.flatMap((r) => (JSON.parse(r.statements_json!) as { sentiment: string; topic: TopicKey | null; text: string }[]).filter((s) => s.sentiment === "positive").map((s) => ({ ...s, rid: r.id })));

  return (
    <>
      <PageHeader eyebrow={<Link href="/research" className="hover:underline">Customer research</Link>} title={`Interview ${i.reference_code}`}
        subtitle={[fmtDate(i.interview_date), i.product, i.relationship, i.method, i.interviewer && `Interviewer: ${i.interviewer}`].filter(Boolean).join(" · ")}
        actions={<><StatusBadge status={i.consent_status} /><Badge tone="blue">Direct interview evidence</Badge></>} />
      {i.consent_status !== "given" && <div className="mb-4"><Note tone="warn">Consent is not recorded as given. This interview is excluded from analysis and reports until consent is confirmed.</Note></div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <form action={saveInterviewResponses} className="card space-y-4 p-4 lg:col-span-2">
          <input type="hidden" name="interview_id" value={i.id} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Consent status"><select name="consent_status" defaultValue={i.consent_status} className="input"><option value="given">Consent given</option><option value="pending">Pending</option><option value="declined">Declined</option><option value="withdrawn">Withdrawn</option></select></Field>
            <Field label="Interview date"><input type="date" name="interview_date" defaultValue={i.interview_date ?? ""} className="input" /></Field>
            <Field label="Customer segment"><input name="customer_segment" defaultValue={i.customer_segment ?? ""} className="input" /></Field>
          </div>
          {qa.map((r, idx) => (
            <div key={r.id} id={r.id}>
              <label className="label" htmlFor={`r_${r.id}`}>{idx + 1}. {r.question}</label>
              <textarea id={`r_${r.id}`} name={`r_${r.id}`} defaultValue={r.response} rows={2} className="input" placeholder="Record the customer's actual answer" />
              {r.sentiment && r.response && <div className="mt-1 flex flex-wrap gap-1"><SentimentBadge s={r.sentiment} />{r.is_assumption ? <Badge tone="warn">speculation, not experience</Badge> : null}{(JSON.parse(r.statements_json!) as { topic: TopicKey | null; sentiment: string }[]).filter((s) => s.topic).map((s, k) => <Badge key={k} tone={s.sentiment === "negative" ? "bad" : s.sentiment === "positive" ? "good" : "neutral"}>{TOPICS[s.topic!]}</Badge>)}</div>}
            </div>
          ))}
          <div className="grid gap-2 rounded-md border border-dashed border-line p-3 sm:grid-cols-2">
            <input name="new_question" className="input" placeholder="Add a follow-up question" />
            <input name="new_response" className="input" placeholder="Customer's answer" />
          </div>
          <Field label="Interviewer notes"><textarea name="notes" defaultValue={i.notes ?? ""} rows={2} className="input" /></Field>
          <div className="flex justify-between"><button className="btn-primary">Save responses</button><button formAction={deleteInterview.bind(null, i.id)} className="btn-danger">Delete interview</button></div>
        </form>

        <div className="space-y-6">
          <Card title="Extracted findings">
            {extracted.length ? (
              <div className="space-y-3">
                <AIBlock label="Problems linked to this interview">
                  {findings.length ? <ul className="space-y-2">{findings.map((f, k) => <li key={k}><Link href={`/problems/${f.id}`} className="font-medium hover:underline">{f.title}</Link><div className="text-xs text-muted">“{f.excerpt}” — <a href={`#${f.response_id}`} className="link">passage</a></div></li>)}</ul> : <span className="text-muted">No recurring problems linked.</span>}
                </AIBlock>
                {needs.length > 0 && <AIBlock label="Unmet needs"><ul className="list-disc pl-4">{needs.map((n) => <li key={n}>{n}</li>)}</ul></AIBlock>}
                {likes.length > 0 && <AIBlock label="Preferences & motivations (customer's words)"><ul className="space-y-1">{likes.slice(0, 6).map((l, k) => <li key={k}>“{l.text}”{l.topic ? <span className="text-xs text-muted"> · {TOPICS[l.topic]}</span> : null}</li>)}</ul></AIBlock>}
                {expectations.length > 0 && <AIBlock label="Stated expectations"><ul className="space-y-1">{expectations.map((x, k) => <li key={k}>“{x}”</li>)}</ul></AIBlock>}
              </div>
            ) : <p className="text-sm text-muted">Save responses and run analysis from Customer Research to extract problems, needs and preferences.</p>}
          </Card>
          <Card title="Transcript">
            {i.transcript_name && <p className="mb-2 text-xs text-muted">{i.transcript_name} · {transcript.length} passages</p>}
            <form action={attachTranscript} className="space-y-2">
              <input type="hidden" name="interview_id" value={i.id} />
              <input type="file" name="transcript" accept=".txt,.md,.vtt,.srt" className="block w-full text-xs" required />
              <button className="btn-secondary">Attach transcript</button>
              <p className="text-xs text-faint">Plain text; split into passages on blank lines so findings link to the exact passage.</p>
            </form>
            {transcript.length > 0 && <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">{transcript.map((t) => <p id={t.id} key={t.id} className="rounded border border-line p-2 text-xs">{t.response}</p>)}</div>}
          </Card>
        </div>
      </div>
    </>
  );
}
