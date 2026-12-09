import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { updateBrand } from "@/lib/actions";
import { Badge, Card, Field, fmtDate, PageHeader, Pct, StatusBadge } from "@/components/ui";

export default async function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = get<{ id: string; name: string; description: string | null; category: string | null; target_segments: string | null; is_sample: number }>("SELECT * FROM brands WHERE id = ?", id);
  if (!b) notFound();
  const products = all<{ id: string; name: string; category: string | null; variant: string | null; archived: number; total: number; negative: number; analysed: number }>(
    `SELECT p.*, COUNT(f.id) AS total, SUM(a.sentiment = 'negative') AS negative, COUNT(a.id) AS analysed FROM products p
     LEFT JOIN feedback_records f ON f.product_id = p.id AND f.is_irrelevant = 0 LEFT JOIN feedback_analyses a ON a.feedback_id = f.id
     WHERE p.brand_id = ? GROUP BY p.id ORDER BY p.archived, p.name`, id);
  const competitors = all<{ id: string; name: string; website: string | null; products: number }>("SELECT c.*, (SELECT COUNT(*) FROM competitor_products cp WHERE cp.competitor_id = c.id) AS products FROM competitors c WHERE c.brand_id = ?", id);
  const problems = all<{ id: string; title: string; frequency: number; status: string; project: string }>(
    `SELECT DISTINCT c.id, c.title, c.frequency, c.status, pr.name AS project FROM problem_clusters c JOIN evidence_links e ON e.cluster_id = c.id
     JOIN feedback_records f ON f.id = e.feedback_id JOIN products p ON p.id = f.product_id JOIN projects pr ON pr.id = c.project_id
     WHERE p.brand_id = ? AND c.status != 'rejected' ORDER BY c.frequency DESC LIMIT 10`, id);
  const opps = all<{ id: string; title: string; score: number; status: string }>(
    `SELECT DISTINCT o.id, o.title, o.score, o.status FROM opportunities o JOIN evidence_links e ON e.cluster_id = o.cluster_id
     JOIN feedback_records f ON f.id = e.feedback_id JOIN products p ON p.id = f.product_id WHERE p.brand_id = ? ORDER BY o.score DESC`, id);
  const reports = all<{ id: string; title: string; created_at: string }>(
    `SELECT DISTINCT r.id, r.title, r.created_at FROM reports r JOIN project_products pp ON pp.project_id = r.project_id JOIN products p ON p.id = pp.product_id WHERE p.brand_id = ? ORDER BY r.created_at DESC`, id);
  return (
    <>
      <PageHeader eyebrow={<Link href="/brands" className="hover:underline">Brands</Link>} title={b.name} subtitle={b.description} actions={b.is_sample ? <Badge tone="warn">Synthetic sample brand</Badge> : undefined} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Products and customer sentiment" className="lg:col-span-2" pad={false} actions={<Link href={`/products?new=1&brand=${b.id}`} className="text-xs link">Add product</Link>}>
          {products.length ? (
            <div className="overflow-x-auto"><table className="w-full min-w-[520px]">
              <thead><tr className="border-b border-line"><th className="th">Product</th><th className="th">Category / variant</th><th className="th">Feedback</th><th className="th">Negative</th></tr></thead>
              <tbody>{products.map((p) => (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="td font-medium">{p.name} {p.archived ? <Badge>archived</Badge> : null}</td>
                  <td className="td text-muted">{[p.category, p.variant].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="td tabular-nums"><Link className="link" href={`/customer-voice?product=${p.id}`}>{p.total}</Link></td>
                  <td className="td"><Pct n={p.negative ?? 0} of={p.analysed} /></td>
                </tr>))}</tbody>
            </table></div>
          ) : <p className="p-4 text-sm text-muted">No products yet.</p>}
        </Card>
        <Card title="Brand profile">
          <form action={updateBrand} className="space-y-3">
            <input type="hidden" name="id" value={b.id} />
            <Field label="Name"><input name="name" className="input" defaultValue={b.name} /></Field>
            <Field label="Category"><input name="category" className="input" defaultValue={b.category ?? ""} /></Field>
            <Field label="Target customer segments"><input name="target_segments" className="input" defaultValue={b.target_segments ?? ""} /></Field>
            <Field label="Description"><textarea name="description" rows={3} className="input" defaultValue={b.description ?? ""} /></Field>
            <button className="btn-secondary">Save profile</button>
          </form>
        </Card>
        <Card title="Customer problems" pad={false}>
          <ul className="divide-y divide-line">{problems.map((p) => <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm"><Link className="hover:underline" href={`/problems/${p.id}`}>{p.title}</Link><span className="text-xs text-muted">{p.frequency}</span></li>)}
            {!problems.length && <li className="p-4 text-sm text-muted">No analysed problems yet.</li>}</ul>
        </Card>
        <Card title="Opportunities" pad={false}>
          <ul className="divide-y divide-line">{opps.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm"><Link className="hover:underline" href={`/opportunities/${o.id}`}>{o.title}</Link><StatusBadge status={o.status} /></li>)}
            {!opps.length && <li className="p-4 text-sm text-muted">No opportunities yet.</li>}</ul>
        </Card>
        <Card title="Competitors & reports" pad={false}>
          <ul className="divide-y divide-line">
            {competitors.map((c) => <li key={c.id} className="px-4 py-2.5 text-sm"><Link className="hover:underline" href="/competitors">{c.name}</Link> <span className="text-xs text-muted">· {c.products} products</span></li>)}
            {reports.map((r) => <li key={r.id} className="px-4 py-2.5 text-sm"><Link className="hover:underline" href={`/reports/${r.id}`}>{r.title}</Link> <span className="text-xs text-muted">· {fmtDate(r.created_at)}</span></li>)}
            {!competitors.length && !reports.length && <li className="p-4 text-sm text-muted">No competitors mapped or reports generated.</li>}
          </ul>
        </Card>
      </div>
    </>
  );
}
