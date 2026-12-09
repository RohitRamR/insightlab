import Link from "next/link";
import { setRecommendationStatus } from "@/lib/actions";
import { AIBlock, StatusBadge } from "./ui";

type Rec = { id: string; kind: string; title: string; body_json: string; evidence_ids_json: string; provider: string; status: string };
const KIND: Record<string, string> = { solution: "Solution idea", concept: "Product / experience concept", experiment: "Validation experiment (suggested, not completed)", marketing: "Marketing insight" };

export function RecommendationList({ recs }: { recs: Rec[] }) {
  if (!recs.length) return <p className="text-sm text-muted">No recommendations yet. Generate them from this opportunity&apos;s evidence — each one cites the records it is based on and includes a validation step.</p>;
  return (
    <div className="space-y-3">
      {recs.map((r) => {
        const b = JSON.parse(r.body_json) as Record<string, unknown>;
        const ids = JSON.parse(r.evidence_ids_json) as string[];
        const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
        return (
          <AIBlock key={r.id} label={KIND[r.kind] ?? r.kind} provider={r.provider === "heuristic" ? "rule-based template" : r.provider} className={r.status === "rejected" ? "opacity-50" : ""}>
            <div className="flex items-start justify-between gap-2"><div className="font-semibold">{r.title}</div><StatusBadge status={r.status} /></div>
            {typeof b.recommendation === "string" && b.recommendation !== r.title && <p className="mt-1">{b.recommendation}</p>}
            <dl className="mt-2 grid gap-1.5 text-sm">
              {typeof b.reasoning === "string" && <div><dt className="inline font-medium">Reasoning: </dt><dd className="inline text-muted">{b.reasoning}</dd></div>}
              {typeof b.customer_need === "string" && <div><dt className="inline font-medium">Customer need: </dt><dd className="inline text-muted">{b.customer_need}</dd></div>}
              {typeof b.target_segment === "string" && <div><dt className="inline font-medium">Target segment: </dt><dd className="inline text-muted">{b.target_segment}</dd></div>}
              {typeof b.expected_benefit === "string" && <div><dt className="inline font-medium">Expected benefit: </dt><dd className="inline text-muted">{b.expected_benefit}</dd></div>}
              {list(b.risks).length > 0 && <div><dt className="inline font-medium">Risks: </dt><dd className="inline text-muted">{list(b.risks).join("; ")}</dd></div>}
              {typeof b.validation === "string" && <div><dt className="inline font-medium">Validation: </dt><dd className="inline text-muted">{b.validation}</dd></div>}
              {list(b.questions).length > 0 && <div><dt className="font-medium">Questions for validation:</dt><dd className="text-muted"><ul className="list-disc pl-5">{list(b.questions).map((q) => <li key={q}>{q}</li>)}</ul></dd></div>}
              {list(b.customer_language).length > 0 && <div><dt className="font-medium">Customer language (real excerpts):</dt><dd className="text-muted"><ul className="list-disc pl-5">{list(b.customer_language).map((q) => <li key={q}>“{q}”</li>)}</ul></dd></div>}
              {list(b.missing).length > 0 && <div><dt className="font-medium">Missing information:</dt><dd className="text-muted"><ul className="list-disc pl-5">{list(b.missing).map((q) => <li key={q}>{q}</li>)}</ul></dd></div>}
            </dl>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">Evidence: {ids.slice(0, 6).map((id, k) => id.startsWith("fb_") ? <Link key={id} href={`/evidence/${id}`} className="link mr-1">#{k + 1}</Link> : <span key={id} className="mr-1">interview #{k + 1}</span>)}{ids.length > 6 ? `+${ids.length - 6}` : ""}</span>
              <form className="ml-auto flex gap-1">
                {r.status !== "accepted" && <button formAction={setRecommendationStatus.bind(null, r.id, "accepted")} className="btn-secondary h-7 px-2 text-xs">Accept</button>}
                {r.status !== "rejected" && <button formAction={setRecommendationStatus.bind(null, r.id, "rejected")} className="btn-ghost h-7 px-2 text-xs">Reject</button>}
                {r.status !== "proposed" && <button formAction={setRecommendationStatus.bind(null, r.id, "proposed")} className="btn-ghost h-7 px-2 text-xs">Reset</button>}
              </form>
            </div>
          </AIBlock>
        );
      })}
    </div>
  );
}
