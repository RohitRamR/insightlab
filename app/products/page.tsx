import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { createProduct, toggleArchiveProduct } from "@/lib/actions";
import { Badge, Card, Field, PageHeader, Pct } from "@/components/ui";

export const metadata = { title: "Products" };

export default async function Products({ searchParams }: { searchParams: Promise<{ new?: string; brand?: string; compare?: string | string[] }> }) {
  const sp = await searchParams;
  const p = await currentProject();
  const brands = all<{ id: string; name: string }>("SELECT id, name FROM brands WHERE archived = 0 ORDER BY name");
  const products = all<{ id: string; name: string; brand: string; brand_id: string; category: string | null; variant: string | null; url: string | null; archived: number; is_sample: number; total: number; analysed: number; negative: number; positive: number; avg_rating: number | null; rated: number }>(
    `SELECT p.*, b.name AS brand, COUNT(f.id) AS total, COUNT(a.id) AS analysed, SUM(a.sentiment = 'negative') AS negative, SUM(a.sentiment = 'positive') AS positive,
     AVG(f.rating) AS avg_rating, COUNT(f.rating) AS rated
     FROM products p JOIN brands b ON b.id = p.brand_id LEFT JOIN feedback_records f ON f.product_id = p.id AND f.is_irrelevant = 0
     LEFT JOIN feedback_analyses a ON a.feedback_id = f.id GROUP BY p.id ORDER BY p.archived, b.name, p.name`);
  const compare = new Set([sp.compare ?? []].flat());
  const compared = products.filter((x) => compare.has(x.id));
  const topProblems = (id: string) => all<{ title: string; n: number }>(
    `SELECT c.title, COUNT(DISTINCT e.feedback_id) AS n FROM evidence_links e JOIN problem_clusters c ON c.id = e.cluster_id JOIN feedback_records f ON f.id = e.feedback_id
     WHERE f.product_id = ? AND c.status != 'rejected' GROUP BY c.id ORDER BY n DESC LIMIT 3`, id);

  return (
    <>
      <PageHeader title="Products" subtitle="Manage products and variants, associate feedback, compare products and archive discontinued ones." actions={<Link href="/products?new=1" className="btn-primary">Add product</Link>} />
      {(sp.new || !products.length) && (
        <Card title="Add a product" className="mb-6">
          <form action={createProduct} className="grid gap-3 sm:grid-cols-3">
            <Field label="Brand"><select name="brand_id" required className="input" defaultValue={sp.brand ?? ""}><option value="" disabled>Select brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            <Field label="Product name"><input name="name" required className="input" /></Field>
            <Field label="Category"><input name="category" className="input" placeholder="e.g. Hair care" /></Field>
            <Field label="Variant"><input name="variant" className="input" placeholder="e.g. 100 ml" /></Field>
            <Field label="Product URL"><input name="url" type="url" className="input" /></Field>
            {p && <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="add_to_project" value={p.id} defaultChecked /> Add to “{p.name}”</label>}
            <div className="sm:col-span-3 flex gap-2"><button className="btn-primary">Save product</button><Link href="/products" className="btn-ghost">Cancel</Link></div>
          </form>
        </Card>
      )}
      {compared.length >= 2 && (
        <Card title="Product comparison" className="mb-6" pad={false}>
          <div className="overflow-x-auto"><table className="w-full min-w-[560px]">
            <thead><tr className="border-b border-line"><th className="th">Measure</th>{compared.map((x) => <th key={x.id} className="th normal-case">{x.name}</th>)}</tr></thead>
            <tbody>
              <tr className="border-b border-line"><td className="td text-muted">Feedback records</td>{compared.map((x) => <td key={x.id} className="td tabular-nums">{x.total}</td>)}</tr>
              <tr className="border-b border-line"><td className="td text-muted">Negative</td>{compared.map((x) => <td key={x.id} className="td"><Pct n={x.negative ?? 0} of={x.analysed} /></td>)}</tr>
              <tr className="border-b border-line"><td className="td text-muted">Positive</td>{compared.map((x) => <td key={x.id} className="td"><Pct n={x.positive ?? 0} of={x.analysed} /></td>)}</tr>
              <tr className="border-b border-line"><td className="td text-muted">Average rating</td>{compared.map((x) => <td key={x.id} className="td tabular-nums">{x.avg_rating ? `${x.avg_rating.toFixed(1)} (${x.rated} rated)` : "—"}</td>)}</tr>
              <tr><td className="td text-muted">Top problems</td>{compared.map((x) => <td key={x.id} className="td text-xs">{topProblems(x.id).map((t) => <div key={t.title}>{t.title} <span className="text-faint">({t.n})</span></div>)}</td>)}</tr>
            </tbody>
          </table></div>
          {new Set(compared.map((x) => x.category)).size > 1 && <p className="border-t border-line px-4 py-2 text-xs text-warn">These products are in different categories — compare with care.</p>}
        </Card>
      )}
      <form method="get" className="card overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead><tr className="border-b border-line"><th className="th w-10"><span className="sr-only">Compare</span></th><th className="th">Product</th><th className="th">Brand</th><th className="th">Category · variant</th><th className="th">Feedback</th><th className="th">Negative</th><th className="th"></th></tr></thead>
          <tbody>{products.map((x) => (
            <tr key={x.id} className="border-b border-line last:border-0">
              <td className="td"><input type="checkbox" name="compare" value={x.id} defaultChecked={compare.has(x.id)} aria-label={`Compare ${x.name}`} /></td>
              <td className="td font-medium">{x.url ? <a href={x.url} className="hover:underline" target="_blank" rel="noreferrer">{x.name}</a> : x.name} {x.archived ? <Badge>archived</Badge> : null} {x.is_sample ? <Badge tone="warn">synthetic</Badge> : null}</td>
              <td className="td"><Link href={`/brands/${x.brand_id}`} className="hover:underline">{x.brand}</Link></td>
              <td className="td text-muted">{[x.category, x.variant].filter(Boolean).join(" · ") || "—"}</td>
              <td className="td tabular-nums"><Link href={`/customer-voice?product=${x.id}`} className="link">{x.total}</Link></td>
              <td className="td"><Pct n={x.negative ?? 0} of={x.analysed} /></td>
              <td className="td text-right"><button formAction={toggleArchiveProduct.bind(null, x.id)} className="btn-ghost text-xs">{x.archived ? "Restore" : "Archive"}</button></td>
            </tr>))}</tbody>
        </table>
        {products.length > 1 && <div className="border-t border-line p-3"><button className="btn-secondary">Compare selected</button></div>}
      </form>
    </>
  );
}
