import { copilot } from "@/lib/copilot";
import { Badge, Card, Kpi, Note, PageHeader } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";

export const metadata = { title: "Comment Copilot" };
export const dynamic = "force-dynamic";

export default async function Copilot() {
  const d = copilot();
  const linked = d.groups.reduce((s, g) => s + g.withLink, 0);
  return (
    <>
      <PageHeader title="Comment Copilot"
        subtitle="Customer questions found in Mosaic's own comments and reviews, grouped by what people ask, each with a draft reply for your team to review. Drafts are general on purpose: they never tell a person in public whether they personally can take something — they point to the product's label check (OnTrack QR page) or a doctor. Nothing is posted." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Customer questions found" value={d.total.toLocaleString()} hint={d.source === "ml" ? "by the ML Lab model" : "by the keyword rules (train ML Lab for better recall)"} />
        <Kpi label="Biggest group" value={d.groups.slice().sort((a, b) => b.count - a.count)[0]?.count.toLocaleString() ?? "—"} hint={d.groups.slice().sort((a, b) => b.count - a.count)[0]?.topic.label} />
        <Kpi label="Can link to a label check" value={linked.toLocaleString()} hint="mention a product the checker covers" />
      </div>
      <div className="mt-3 space-y-2">
        <Note tone="warn">Drafts only. Review every reply before posting, from Mosaic&apos;s own account. Reply data isn&apos;t collected, so some of these questions may already have an answer.</Note>
        {d.aiLabels && <Note>Question detection uses the ML Lab model, trained on labels made by an AI annotator (Claude) — counts are predictions, not verified.</Note>}
      </div>
      {d.groups.map((g) => (
        <Card key={g.topic.key} className="mt-5" title={<span>{g.topic.label} <span className="font-normal text-muted">· {g.count.toLocaleString()} questions</span></span>}>
          <ul className="divide-y divide-line">
            {g.items.map((i) => (
              <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm text-ink">“{i.text.length > 260 ? `${i.text.slice(0, 260)}…` : i.text}”</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-faint">
                  {i.product && <Badge tone="blue">{i.product}</Badge>}
                  {i.p != null && <span>model confidence {(100 * i.p).toFixed(0)}%</span>}
                  {i.url && <a className="underline" href={i.url} target="_blank" rel="noreferrer">Open comment</a>}
                </div>
                <div className="mt-2 rounded-md border border-line bg-subtle p-3 text-sm">
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">Draft reply</div>
                  <p>{i.draft}</p>
                  <div className="mt-2"><CopyButton text={i.draft} /></div>
                </div>
              </li>
            ))}
          </ul>
          {g.count > g.items.length && <p className="mt-3 text-xs text-faint">Showing {g.items.length} of {g.count.toLocaleString()} — product-linked questions first.</p>}
        </Card>
      ))}
    </>
  );
}
