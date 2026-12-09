import Link from "next/link";
import { Empty } from "./ui";

export function NoProject() {
  return (
    <Empty title="Start with a research project" action={<Link href="/projects?new=1" className="btn-primary">Create research project</Link>}>
      InsightLab is project-based: start with a research question, select the brands and products it covers, then gather and analyse evidence.
      To explore the workflow first, load the clearly-labelled <Link href="/settings#sample" className="link">synthetic sample dataset</Link>.
    </Empty>
  );
}
