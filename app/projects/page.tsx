import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject, listProjects } from "@/lib/project";
import { createProject, updateProject } from "@/lib/actions";
import { Badge, Card, Field, fmtDate, PageHeader, StatusBadge } from "@/components/ui";

export const metadata = { title: "Research Projects" };

function ProductPicker({ selected }: { selected: Set<string> }) {
  const products = all<{ id: string; name: string; brand: string; archived: number }>("SELECT p.id, p.name, b.name AS brand, p.archived FROM products p JOIN brands b ON b.id = p.brand_id ORDER BY b.name, p.name");
  if (!products.length) return <p className="text-sm text-muted">No products yet. <Link href="/products?new=1" className="link">Add products</Link> first, or add them to the project later.</p>;
  const brands = [...new Set(products.map((p) => p.brand))];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {brands.map((b) => (
        <fieldset key={b} className="rounded-md border border-line p-2.5">
          <legend className="px-1 text-xs font-medium text-muted">{b}</legend>
          {products.filter((p) => p.brand === b).map((p) => (
            <label key={p.id} className="flex items-center gap-2 py-0.5 text-sm">
              <input type="checkbox" name="products" value={p.id} defaultChecked={selected.has(p.id)} /> {p.name}{p.archived ? <Badge>archived</Badge> : null}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

function ProjectFields({ p }: { p?: { name: string; research_question: string | null; objective: string | null; date_from: string | null; date_to: string | null; status?: string } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Project name" className="sm:col-span-2"><input name="name" required className="input" defaultValue={p?.name} placeholder="e.g. Hair-care dissatisfaction study" /></Field>
      <Field label="Research question" className="sm:col-span-2"><input name="research_question" className="input" defaultValue={p?.research_question ?? ""} placeholder="What are the main reasons customers are dissatisfied with …?" /></Field>
      <Field label="Research objective" className="sm:col-span-2"><textarea name="objective" rows={2} className="input" defaultValue={p?.objective ?? ""} /></Field>
      <Field label="Evidence from"><input type="date" name="date_from" className="input" defaultValue={p?.date_from ?? ""} /></Field>
      <Field label="Evidence to"><input type="date" name="date_to" className="input" defaultValue={p?.date_to ?? ""} /></Field>
    </div>
  );
}

export default async function Projects({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const sp = await searchParams;
  const cur = await currentProject();
  const projects = listProjects();
  const counts = new Map(all<{ project_id: string; n: number }>("SELECT project_id, COUNT(*) AS n FROM feedback_records GROUP BY project_id").map((r) => [r.project_id, r.n]));
  const ints = new Map(all<{ project_id: string; n: number }>("SELECT project_id, COUNT(*) AS n FROM interviews GROUP BY project_id").map((r) => [r.project_id, r.n]));
  const editing = sp.edit ? projects.find((p) => p.id === sp.edit) : undefined;
  const editingProducts = new Set(editing ? all<{ product_id: string }>("SELECT product_id FROM project_products WHERE project_id = ?", editing.id).map((r) => r.product_id) : []);

  return (
    <>
      <PageHeader title="Research projects" subtitle="Each investigation starts with a research question and the brands and products it covers. Evidence, problems, opportunities and reports belong to a project." actions={<Link href="/projects?new=1" className="btn-primary">New project</Link>} />
      {(sp.new || (!projects.length && !editing)) && (
        <Card title="Create a research project" className="mb-6">
          <form action={createProject} className="space-y-4">
            <ProjectFields />
            <div><span className="label">Brands and products to investigate</span><ProductPicker selected={new Set()} /></div>
            <div className="flex gap-2"><button className="btn-primary">Create and open</button><Link href="/projects" className="btn-ghost">Cancel</Link></div>
          </form>
        </Card>
      )}
      {editing && (
        <Card title={`Edit: ${editing.name}`} className="mb-6">
          <form action={updateProject} className="space-y-4">
            <input type="hidden" name="id" value={editing.id} />
            <ProjectFields p={editing} />
            <Field label="Status"><select name="status" defaultValue={editing.status} className="input max-w-xs"><option value="active">Active</option><option value="archived">Archived</option></select></Field>
            <div><span className="label">Brands and products</span><ProductPicker selected={editingProducts} /></div>
            <div className="flex gap-2"><button className="btn-primary">Save</button><Link href="/projects" className="btn-ghost">Cancel</Link></div>
          </form>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {projects.map((p) => {
          const prods = all<{ name: string; brand: string }>("SELECT p.name, b.name AS brand FROM project_products pp JOIN products p ON p.id = pp.product_id JOIN brands b ON b.id = p.brand_id WHERE pp.project_id = ?", p.id);
          return (
            <div key={p.id} className={`card p-4 ${cur?.id === p.id ? "border-primary/50" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold">{p.name}</h3>
                <div className="flex gap-1">{cur?.id === p.id && <Badge tone="blue">Current</Badge>}{p.is_sample ? <Badge tone="warn">Synthetic</Badge> : null}<StatusBadge status={p.status} /></div>
              </div>
              {p.research_question && <p className="mt-1 text-sm text-muted">{p.research_question}</p>}
              <div className="mt-3 flex flex-wrap gap-1">{prods.map((x) => <Badge key={x.name}>{x.brand} · {x.name}</Badge>)}{!prods.length && <span className="text-xs text-faint">No products selected</span>}</div>
              <div className="mt-3 flex items-center justify-between text-xs text-muted">
                <span>{counts.get(p.id) ?? 0} feedback records · {ints.get(p.id) ?? 0} interviews · created {fmtDate(p.created_at)}</span>
                <Link href={`/projects?edit=${p.id}`} className="link">Edit</Link>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
