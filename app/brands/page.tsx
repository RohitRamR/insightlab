import Link from "next/link";
import { all } from "@/lib/db";
import { createBrand } from "@/lib/actions";
import { Badge, Card, Field, Note, PageHeader } from "@/components/ui";

export const metadata = { title: "Brands" };

export default async function Brands() {
  const brands = all<{ id: string; name: string; description: string | null; category: string | null; is_sample: number; products: number; competitors: number; feedback: number }>(
    `SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id AND p.archived = 0) AS products,
     (SELECT COUNT(*) FROM competitors c WHERE c.brand_id = b.id) AS competitors,
     (SELECT COUNT(*) FROM feedback_records f JOIN products p ON p.id = f.product_id WHERE p.brand_id = b.id) AS feedback
     FROM brands b WHERE b.archived = 0 ORDER BY b.is_sample, b.name`);
  return (
    <>
      <PageHeader title="Brands" subtitle="Organise research around each Mosaic brand. Select a brand to see its products, evidence, problems and opportunities." />
      <div className="mb-6"><Note>The brand list was seeded from the specification&apos;s example research targets. Verify the current portfolio, descriptions and products before using them in research.</Note></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((b) => (
          <Link key={b.id} href={`/brands/${b.id}`} className="card block p-4 hover:border-primary/40">
            <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{b.name}</h3>{b.is_sample ? <Badge tone="warn">Synthetic</Badge> : b.category && <Badge>{b.category}</Badge>}</div>
            <p className="mt-1 text-sm text-muted">{b.description}</p>
            <div className="mt-3 text-xs text-faint">{b.products} products · {b.competitors} competitors · {b.feedback} feedback records</div>
          </Link>
        ))}
      </div>
      <Card title="Add a brand" className="mt-6">
        <form action={createBrand} className="grid gap-3 sm:grid-cols-3">
          <Field label="Name"><input name="name" required className="input" /></Field>
          <Field label="Category"><input name="category" className="input" /></Field>
          <Field label="Target customer segments"><input name="target_segments" className="input" /></Field>
          <Field label="Description" className="sm:col-span-3"><textarea name="description" rows={2} className="input" /></Field>
          <div><button className="btn-primary">Add brand</button></div>
        </form>
      </Card>
    </>
  );
}
