import Link from "next/link";
import { all, get } from "@/lib/db";
import { currentProject, projectProducts } from "@/lib/project";
import { comparisonMatrix, MIN_EVIDENCE } from "@/lib/insights";
import { createCompetitor, createCompetitorProduct } from "@/lib/actions";
import { Badge, Card, Empty, Field, fmtDate, Note, PageHeader } from "@/components/ui";

export const metadata = { title: "Competitors" };

export default async function Competitors({ searchParams }: { searchParams: Promise<{ base?: string; vs?: string | string[] }> }) {
  const p = await currentProject();
  const sp = await searchParams;
  const brands = all<{ id: string; name: string }>("SELECT id, name FROM brands WHERE archived = 0 ORDER BY name");
  const comps = all<{ id: string; name: string; website: string | null; category: string | null; notes: string | null; brand: string | null; is_sample: number }>(
    "SELECT c.*, b.name AS brand FROM competitors c LEFT JOIN brands b ON b.id = c.brand_id ORDER BY c.name");
  const cprods = all<{ id: string; competitor_id: string; name: string; category: string | null; price: number | null; price_source: string | null; research_date: string | null; positioning: string | null; claims: string | null; compared: string | null; compared_product_id: string | null; feedback: number }>(
    `SELECT cp.*, p.name AS compared, (SELECT COUNT(*) FROM feedback_records f WHERE f.competitor_product_id = cp.id) AS feedback
     FROM competitor_products cp LEFT JOIN products p ON p.id = cp.compared_product_id ORDER BY cp.name`);
  const products = p ? projectProducts(p.id) : [];
  const base = products.find((x) => x.id === sp.base) ?? products[0];
  const vs = new Set([sp.vs ?? []].flat());
  const chosen = vs.size ? cprods.filter((c) => vs.has(c.id)) : cprods.filter((c) => !base || !c.compared_product_id || c.compared_product_id === base.id).slice(0, 3);
  const matrix = p && base && chosen.length ? comparisonMatrix(p.id, [{ key: base.id, label: base.name, productId: base.id }, ...chosen.map((c) => ({ key: c.id, label: `${comps.find((x) => x.id === c.competitor_id)?.name} — ${c.name}`, competitorProductId: c.id }))]) : null;
  const categoryMismatch = base && chosen.some((c) => c.category && base.category && c.category.toLowerCase() !== base.category.toLowerCase());

  // Market gaps: Mosaic problems where competitor feedback shows the need is not met either (or there is no competitor evidence).
  const gaps = p ? all<{ id: string; title: string; key: string; customer_need: string | null; frequency: number }>("SELECT id, title, key, customer_need, frequency FROM problem_clusters WHERE project_id = ? AND status != 'rejected' AND frequency > 0 ORDER BY frequency DESC LIMIT 8", p.id).map((c) => {
    const compNeg = get<{ n: number }>(`SELECT COUNT(*) AS n FROM feedback_records f JOIN feedback_analyses a ON a.feedback_id = f.id WHERE f.project_id = ? AND f.competitor_product_id IS NOT NULL AND a.statements_json LIKE ? AND a.statements_json LIKE '%"is_problem":true%'`, p.id, `%"concept":"${c.key}"%`)?.n ?? 0;
    const compTotal = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback_records WHERE project_id = ? AND competitor_product_id IS NOT NULL", p.id)?.n ?? 0;
    return { ...c, compNeg, compTotal };
  }) : [];

  return (
    <>
      <PageHeader title="Competitor intelligence" subtitle="Competitor catalogue, evidence-based product comparison and possible market gaps. Facts like prices need a source and research date." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Comparison matrix" actions={<span className="text-xs text-faint">cells need ≥ {MIN_EVIDENCE} records</span>}>
            {!p ? <Note>Select a research project to compare evidence.</Note> : !products.length || !cprods.length ? <Note>Add project products and competitor products, then import feedback for each to compare.</Note> : (
              <>
                <form className="mb-3 flex flex-wrap items-end gap-2" method="get">
                  <Field label="Mosaic product"><select name="base" defaultValue={base?.id} className="input">{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
                  <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="label">Competitor products</legend>{cprods.map((c) => <label key={c.id} className="flex items-center gap-1"><input type="checkbox" name="vs" value={c.id} defaultChecked={chosen.some((x) => x.id === c.id)} />{c.name}</label>)}</fieldset>
                  <button className="btn-secondary">Compare</button>
                </form>
                {categoryMismatch && <div className="mb-3"><Note tone="warn">Some selected products are in a different category from {base?.name}. Products with different purposes or customer segments should not be compared directly.</Note></div>}
                {matrix && (
                  <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm">
                    <thead><tr className="border-b border-line"><th className="th">Dimension</th>{matrix.cols.map((c) => <th key={c.key} className="th normal-case">{c.label}<div className="font-normal text-faint">{c.n} records</div></th>)}</tr></thead>
                    <tbody>{matrix.dims.map((d) => (
                      <tr key={d.key} className="border-b border-line last:border-0">
                        <td className="td text-muted">{d.label}</td>
                        {matrix.cols.map((c) => { const cell = c.cells[d.key]; return <td key={c.key} className="td"><div className={cell.enough ? "" : "text-faint italic"}>{cell.text}</div>{cell.detail && <div className="text-xs text-faint">{cell.detail}</div>}</td>; })}
                      </tr>))}</tbody>
                  </table></div>
                )}
              </>
            )}
          </Card>

          <Card title="Market gap discovery">
            {gaps.length ? (
              <ul className="divide-y divide-line">{gaps.map((g) => (
                <li key={g.id} className="py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><Link href={`/problems/${g.id}`} className="font-medium hover:underline">{g.customer_need ?? g.title}</Link><span className="text-xs text-muted">{g.frequency} Mosaic records</span></div>
                  <div className="text-xs text-muted">{g.compTotal === 0 ? <Badge tone="warn">No competitor evidence yet</Badge> : g.compNeg > 0 ? <>Competitor customers report the same problem in {g.compNeg} of {g.compTotal} records — <span className="text-good">possible unmet need across the market</span>.</> : <>Not mentioned in {g.compTotal} competitor records{g.compTotal < 30 ? " — too few to tell whether competitors handle this better" : " — competitors may handle this better; verify directly"}.</>}</div>
                </li>))}</ul>
            ) : <p className="text-sm text-muted">Run analysis to discover problems before looking for gaps.</p>}
            <p className="mt-3 text-xs text-faint">A gap needs: a recurring need in the research, evidence that existing products do not satisfy it, and commercial/technical validation.</p>
          </Card>

          <Card title="Competitor catalogue" pad={false}>
            {comps.length ? comps.map((c) => (
              <div key={c.id} className="border-b border-line p-4 last:border-0">
                <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{c.name}</h3>{c.is_sample ? <Badge tone="warn">synthetic</Badge> : null}{c.brand && <Badge>vs {c.brand}</Badge>}{c.website && <a className="text-xs link" href={c.website} target="_blank" rel="noreferrer">{c.website}</a>}</div>
                {c.notes && <p className="text-sm text-muted">{c.notes}</p>}
                <ul className="mt-2 space-y-1.5">{cprods.filter((x) => x.competitor_id === c.id).map((x) => (
                  <li key={x.id} className="rounded border border-line p-2 text-sm">
                    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{x.name}</span><Link href={`/customer-voice?scope=competitor`} className="text-xs link">{x.feedback} feedback records</Link></div>
                    <div className="text-xs text-muted">{[x.category, x.compared && `compared with ${x.compared}`, x.positioning].filter(Boolean).join(" · ")}</div>
                    {x.price != null && <div className="text-xs">Price ₹{x.price} <span className="text-faint">— {x.price_source}, {fmtDate(x.research_date)}</span></div>}
                    {x.claims && <div className="text-xs text-muted">Claims: {x.claims}</div>}
                  </li>))}</ul>
              </div>
            )) : <div className="p-4"><Empty title="No competitors yet">Add competitors and their products, then import their customer feedback to compare.</Empty></div>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Add competitor">
            <form action={createCompetitor} className="space-y-2">
              <Field label="Name"><input name="name" required className="input" /></Field>
              <Field label="Website"><input name="website" type="url" className="input" /></Field>
              <Field label="Category"><input name="category" className="input" /></Field>
              <Field label="Competes with brand"><select name="brand_id" className="input"><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
              <Field label="Notes"><textarea name="notes" rows={2} className="input" /></Field>
              <button className="btn-primary">Add competitor</button>
            </form>
          </Card>
          {comps.length > 0 && (
            <Card title="Add competitor product">
              <form action={createCompetitorProduct} className="space-y-2">
                <Field label="Competitor"><select name="competitor_id" className="input">{comps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                <Field label="Product name"><input name="name" required className="input" /></Field>
                <Field label="Category"><input name="category" className="input" /></Field>
                <Field label="Comparable Mosaic product"><select name="compared_product_id" className="input"><option value="">—</option>{products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
                <div className="grid grid-cols-2 gap-2"><Field label="Verified price (₹)"><input name="price" type="number" min={0} step="0.01" className="input" /></Field><Field label="Research date"><input name="research_date" type="date" className="input" /></Field></div>
                <Field label="Price source" hint="Required if a price is entered"><input name="price_source" className="input" placeholder="e.g. brand website, checked on…" /></Field>
                <Field label="Positioning"><input name="positioning" className="input" /></Field>
                <Field label="Product claims"><input name="claims" className="input" /></Field>
                <button className="btn-primary">Add product</button>
              </form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
