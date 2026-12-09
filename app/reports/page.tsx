import Link from "next/link";
import { all } from "@/lib/db";
import { currentProject } from "@/lib/project";
import { createReport } from "@/lib/actions";
import { REPORT_TYPES } from "@/lib/reports";
import { Badge, Card, Empty, Field, fmtDate, PageHeader } from "@/components/ui";
import { NoProject } from "@/components/no-project";

export const metadata = { title: "Reports" };

export default async function Reports() {
  const p = await currentProject();
  if (!p) return <><PageHeader title="Reports" /><NoProject /></>;
  const reports = all<{ id: string; title: string; report_type: string; data_cutoff: string; contains_sample: number; created_at: string; project: string }>(
    "SELECT r.*, p.name AS project FROM reports r JOIN projects p ON p.id = r.project_id WHERE r.project_id = ? ORDER BY r.created_at DESC", p.id);
  return (
    <>
      <PageHeader title="Reports" subtitle="Generate evidence-backed research reports. Each report is a dated snapshot with its data cut-off, methodology and limitations, and can be exported to PDF, CSV or Excel." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Generate a report">
          <form action={createReport} className="space-y-3">
            <input type="hidden" name="project_id" value={p.id} />
            <p className="text-sm text-muted">Project: <span className="text-ink">{p.name}</span></p>
            <Field label="Report type"><select name="report_type" className="input">{REPORT_TYPES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></Field>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="include_interviews" className="mt-0.5" /> <span>Include interview excerpts <span className="block text-xs text-faint">Only consented interviews, identified by reference ID. Leave off for reports shared outside the research team.</span></span></label>
            <button className="btn-primary w-full">Generate report</button>
          </form>
        </Card>
        <div className="lg:col-span-2">
          {reports.length ? (
            <div className="card divide-y divide-line">
              {reports.map((r) => (
                <Link key={r.id} href={`/reports/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-subtle">
                  <div><div className="font-medium">{r.title}</div><div className="text-xs text-muted">Generated {fmtDate(r.created_at)} · data cut-off {fmtDate(r.data_cutoff)}</div></div>
                  {r.contains_sample ? <Badge tone="warn">contains synthetic data</Badge> : null}
                </Link>
              ))}
            </div>
          ) : <Empty title="No reports yet">Generate the first report once you have analysed evidence and reviewed problems.</Empty>}
        </div>
      </div>
    </>
  );
}
