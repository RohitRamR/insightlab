import Link from "next/link";
import { LABEL_INFO, LABELS, MIN_TEST, MIN_TRAIN, latestRun, mlOnlyExamples, progress, type LabelResult } from "@/lib/ml/store";
import { Badge, Card, EvidenceQuote, Kpi, Note, PageHeader } from "@/components/ui";
import { TrainButton } from "@/components/ml-train-button";

export const metadata = { title: "ML Lab" };
export const dynamic = "force-dynamic";

const pc = (x: number) => `${(100 * x).toFixed(0)}%`;

function Row({ r }: { r: LabelResult }) {
  const better = r.diffCI.lo > 0, worse = r.diffCI.hi < 0;
  return (
    <tr className="border-t border-line align-top">
      <td className="py-2 pr-3 font-medium">{LABEL_INFO[r.label].title}<div className="text-xs font-normal text-faint">{r.positives} of {r.testN} test records are “yes”</div>
        {r.features && <div className="text-xs font-normal text-faint">model: {r.features === "hybrid" ? "text + rule & rating signals" : "text only"} · training CV F1: text {pc(r.cvF1Text ?? 0)}, hybrid {pc(r.cvF1Hybrid ?? 0)}</div>}</td>
      {[r.rules, r.ml].map((m, i) => (
        <td key={i} className="py-2 pr-3 tabular-nums">
          <div className="font-semibold">F1 {pc(m.f1)}</div>
          <div className="text-xs text-muted">precision {pc(m.p)} · recall {pc(m.r)}</div>
          <div className="text-xs text-faint">TP {m.tp} · FP {m.fp} · FN {m.fn}</div>
        </td>
      ))}
      <td className="py-2 tabular-nums">
        <Badge tone={better ? "good" : worse ? "bad" : "neutral"}>{better ? "ML better" : worse ? "Rules better" : "No clear difference"}</Badge>
        <div className="mt-1 text-xs text-faint">F1 difference, 95% CI: {(100 * r.diffCI.lo).toFixed(0)} to {(100 * r.diffCI.hi).toFixed(0)} pts</div>
      </td>
    </tr>
  );
}

export default async function MlLab() {
  const p = progress();
  const runRes = latestRun();
  const m = runRes?.metrics;
  const ready = p.test >= MIN_TEST && p.train >= MIN_TRAIN;
  return (
    <>
      <PageHeader title="ML Lab"
        subtitle="Trains a local text classifier on labelled comments and measures it against the keyword rules on a frozen random test set. The app runs entirely on this computer and sends no customer text anywhere. The existing analysis, problems and scores are not changed."
        actions={<TrainButton disabled={p.test < 20 || p.train < 20} />} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Test labels (measure only)" value={`${p.test} / ${MIN_TEST}`} hint={`random sample of ${p.testSize} Mosaic records`} href="/ml/label?split=test" tone={p.test >= MIN_TEST ? "good" : undefined} />
        <Kpi label="Training labels" value={`${p.train} / ${MIN_TRAIN}`} hint="random first, then active learning" href="/ml/label?split=train" tone={p.train >= MIN_TRAIN ? "good" : undefined} />
        <Kpi label="Last training run" value={runRes ? `#${runRes.id}` : "—"} hint={runRes ? new Date(runRes.created_at).toLocaleString() : "not trained yet"} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/ml/label?split=test" className="btn-primary">Label test set</Link>
        <Link href="/ml/label?split=train" className="btn-secondary">Label training examples</Link>
      </div>
      {!ready && <div className="mt-3"><Note>Label at least {MIN_TEST} test and {MIN_TRAIN} training records before reading anything into the results. Below that, the confidence intervals are too wide to mean much.</Note></div>}

      {m && (
        <>
          {(m.labellers?.claude ?? 0) > 0 && (
            <div className="mt-6"><Note tone="warn"><b>Labels by an AI annotator, not a human.</b> {m.labellers!.claude} of {(m.labellers!.claude ?? 0) + (m.labellers!.human ?? 0)} labels were assigned by Claude, reading each comment once. These results show how well the model agrees with Claude’s judgement — not human-verified accuracy. Relabel the test set yourself in the labelling screen to get a human-checked result.</Note></div>
          )}
          <Card title={`ML vs keyword rules — frozen test set (${m.testN} records, trained on ${m.trainN})`} className="mt-6">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="pb-2">Label</th><th className="pb-2">Keyword rules</th><th className="pb-2">ML model</th><th className="pb-2">Verdict</th></tr></thead>
              <tbody>{m.results.map((r) => <Row key={r.label} r={r} />)}</tbody>
            </table>
            <p className="mt-3 text-xs text-faint">F1 balances precision (how many flagged records are right) and recall (how many true cases are found). Model settings and the feature set were chosen by 5-fold cross-validation on the training labels only; the test set is never used to choose anything. Each training run is scored on it, so the run history is the record of how often it was looked at. “No clear difference” means the 95% bootstrap interval includes zero.</p>
          </Card>

          {m.corpus && (
            <Card title={`Across all ${m.corpus.mosaic.toLocaleString()} Mosaic records`} className="mt-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {LABELS.map((l) => { const c = m.corpus!.byLabel[l]; return (
                  <div key={l} className="rounded-lg border border-line p-3 text-sm">
                    <div className="font-semibold">{LABEL_INFO[l].title}</div>
                    <div className="mt-1 tabular-nums text-muted">ML {c.ml.toLocaleString()} · rules {c.rules.toLocaleString()}</div>
                    <div className="text-xs text-faint">found only by ML: {c.mlOnly.toLocaleString()} · only by rules: {c.rulesOnly.toLocaleString()}</div>
                  </div>); })}
              </div>
              <p className="mt-2 text-xs text-faint">Counts are predictions, not verified facts. Use the test-set results above to judge how far to trust them.</p>
            </Card>
          )}

          {(["question", "problem"] as const).map((l) => {
            const ex = mlOnlyExamples(l, 8);
            return ex.length ? (
              <Card key={l} title={`${LABEL_INFO[l].title}: flagged by ML, missed by the keyword rules`} className="mt-4">
                <div className="space-y-2">{ex.map((e) => <EvidenceQuote key={e.id} text={e.text} href={`/evidence/${e.id}`} meta={<span className="text-xs text-faint">model confidence {pc(e.p)}</span>} />)}</div>
              </Card>
            ) : null;
          })}
        </>
      )}

      <Card title="How it works" className="mt-6">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li><b>Labels:</b> three yes/no questions per comment, labelled without seeing the rules’ answer — by an analyst in the labelling screen, or by an AI annotator (flagged above when used).</li>
          <li><b>Test set:</b> {p.testSize} Mosaic records drawn at random once and frozen. Duplicate texts are removed, and training never uses a test record or any record with the same text.</li>
          <li><b>Model:</b> word and character n-grams (handles Hinglish spelling variants) with TF-IDF weights, optionally plus the keyword rules’ verdicts, star rating and sentiment as extra signals (a hybrid). One class-balanced logistic regression per label; cross-validation on training data picks text-only or hybrid. Dependency-free TypeScript.</li>
          <li><b>Active learning:</b> after 40 random training labels, picks rotate between comments the model is least sure about, likely examples of the rarest label, rule-flagged comments and random ones.</li>
          <li><b>Honesty:</b> results are reported with raw counts and a 95% bootstrap interval. If ML doesn’t beat the rules, this page says so.</li>
        </ul>
      </Card>
    </>
  );
}
