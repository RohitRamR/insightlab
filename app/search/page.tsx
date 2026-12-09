import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { Badge, Card, Empty, PageHeader, StatusBadge } from "@/components/ui";

export const metadata = { title: "Search" };

type Hit = { href: string; title: string; detail?: string | null; status?: string };

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = (await searchParams).q?.trim().slice(0, 200) ?? "";
  const p = await currentProject();
  const like = `%${q}%`;
  const groups: { label: string; hits: Hit[] }[] = [];
  if (q) {
    groups.push({ label: "Brands", hits: all<{ id: string; name: string; category: string | null }>("SELECT id, name, category FROM brands WHERE name LIKE ? OR description LIKE ? LIMIT 10", like, like).map((b) => ({ href: `/brands/${b.id}`, title: b.name, detail: b.category })) });
    groups.push({ label: "Products", hits: all<{ id: string; name: string; brand: string; brand_id: string }>("SELECT p.id, p.name, b.name AS brand, b.id AS brand_id FROM products p JOIN brands b ON b.id = p.brand_id WHERE p.name LIKE ? OR p.category LIKE ? LIMIT 10", like, like).map((x) => ({ href: `/brands/${x.brand_id}`, title: x.name, detail: x.brand })) });
    groups.push({ label: "Competitors", hits: all<{ id: string; name: string; category: string | null }>("SELECT id, name, category FROM competitors WHERE name LIKE ? OR notes LIKE ? LIMIT 10", like, like).map((c) => ({ href: "/competitors", title: c.name, detail: c.category })) });
    groups.push({ label: "Projects", hits: all<{ id: string; name: string; research_question: string | null; status: string }>("SELECT id, name, research_question, status FROM projects WHERE name LIKE ? OR research_question LIKE ? LIMIT 10", like, like).map((x) => ({ href: "/projects", title: x.name, detail: x.research_question, status: x.status })) });
    if (p) {
      groups.push({ label: "Problems", hits: all<{ id: string; title: string; frequency: number; status: string }>("SELECT id, title, frequency, status FROM problem_clusters WHERE project_id = ? AND frequency > 0 AND (title LIKE ? OR description LIKE ? OR customer_need LIKE ?) LIMIT 10", p.id, like, like, like).map((x) => ({ href: `/problems/${x.id}`, title: x.title, detail: `${x.frequency} records`, status: x.status })) });
      groups.push({ label: "Opportunities", hits: all<{ id: string; title: string; score: number; status: string }>("SELECT id, title, score, status FROM opportunities WHERE project_id = ? AND (title LIKE ? OR potential_solution LIKE ?) LIMIT 10", p.id, like, like).map((x) => ({ href: `/opportunities/${x.id}`, title: x.title, detail: `score ${x.score}`, status: x.status })) });
      groups.push({ label: "Personas (AI-inferred)", hits: all<{ id: string; title: string; status: string }>("SELECT id, title, status FROM personas WHERE project_id = ? AND (title LIKE ? OR description LIKE ?) LIMIT 10", p.id, like, like).map((x) => ({ href: "/personas", title: x.title, status: x.status })) });
      groups.push({ label: "Customer feedback", hits: all<{ id: string; original_text: string; feedback_date: string | null }>("SELECT id, original_text, feedback_date FROM feedback_records WHERE project_id = ? AND original_text LIKE ? ORDER BY feedback_date DESC LIMIT 15", p.id, like).map((x) => ({ href: `/evidence/${x.id}`, title: `“${x.original_text.slice(0, 140)}${x.original_text.length > 140 ? "…" : ""}”`, detail: x.feedback_date ?? "undated" })) });
      groups.push({ label: "Interview responses", hits: all<{ id: string; response: string; reference_code: string }>("SELECT r.id, r.response, i.reference_code FROM interview_responses r JOIN interviews i ON i.id = r.interview_id WHERE i.project_id = ? AND r.response LIKE ? LIMIT 10", p.id, like).map((x) => ({ href: `/evidence/${x.id}`, title: `“${x.response.slice(0, 140)}${x.response.length > 140 ? "…" : ""}”`, detail: `Interview ${x.reference_code}` })) });
      groups.push({ label: "Reports", hits: all<{ id: string; title: string; created_at: string }>("SELECT id, title, created_at FROM reports WHERE project_id = ? AND title LIKE ? LIMIT 10", p.id, like).map((x) => ({ href: `/reports/${x.id}`, title: x.title, detail: x.created_at.slice(0, 10) })) });
    }
  }
  const found = groups.filter((g) => g.hits.length);
  return (
    <>
      <PageHeader title="Search" subtitle={p ? <>Searching all brands, products and competitors, plus evidence and insights in <span className="text-ink">{p.name}</span>.</> : "Searching all brands, products and competitors."} />
      <form className="mb-6 flex max-w-xl gap-2"><input name="q" defaultValue={q} className="input" placeholder="Search…" aria-label="Search" autoFocus /><button className="btn-primary">Search</button></form>
      {!q ? null : found.length ? (
        <div className="space-y-4">
          {found.map((g) => (
            <Card key={g.label} title={<span>{g.label} <Badge>{g.hits.length}</Badge></span>} pad={false}>
              <ul className="divide-y divide-line">{g.hits.map((h, k) => <li key={k}><Link href={h.href} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm hover:bg-subtle"><span className="min-w-0 flex-1">{h.title}</span>{h.status && <StatusBadge status={h.status} />}{h.detail && <span className="text-xs text-muted">{h.detail}</span>}</Link></li>)}</ul>
            </Card>
          ))}
        </div>
      ) : <Empty title={`No results for “${q}”`}>Try a shorter word, or check that the right project is selected.</Empty>}
    </>
  );
}
