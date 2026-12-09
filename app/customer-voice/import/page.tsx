import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject, projectProducts } from "@/lib/project";
import { ImportWizard } from "@/components/import-wizard";
import { Note, PageHeader } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Import feedback" };

export default async function ImportPage() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Import feedback" /><NoProject /></>;
  const products = projectProducts(p.id);
  const comp = all<{ id: string; name: string; competitor: string }>("SELECT cp.id, cp.name, c.name AS competitor FROM competitor_products cp JOIN competitors c ON c.id = cp.competitor_id ORDER BY c.name");
  const sources = all<{ id: string; source_name: string; permission_status: string }>("SELECT id, source_name, permission_status FROM feedback_sources ORDER BY source_name");
  return (
    <>
      <PageHeader eyebrow={<Link href="/customer-voice" className="hover:underline">Customer Voice</Link>} title="Import customer feedback" subtitle={`Into “${p.name}”. Preview, map columns, check duplicates and invalid rows, then confirm.`} />
      <div className="mb-4"><Note tone="warn">Only import data you are permitted to use. Publicly visible reviews are not automatically free to store, reuse or send to an AI provider — record each source&apos;s permission status and terms.</Note></div>
      {!products.length && <div className="mb-4"><Note tone="bad">This project has no products yet. <Link href="/projects" className="underline">Add products to the project</Link> before importing.</Note></div>}
      <ImportWizard projectId={p.id} products={products} competitorProducts={comp} sources={sources} />
    </>
  );
}
