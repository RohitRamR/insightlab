import Link from "next/link";
import { LABEL_INFO, MIN_TEST, MIN_TRAIN, nextToLabel, progress } from "@/lib/ml/store";
import { Empty, PageHeader } from "@/components/ui";
import { MlLabeller } from "@/components/ml-labeller";

export const metadata = { title: "Label records · ML Lab" };
export const dynamic = "force-dynamic";

export default async function Label({ searchParams }: { searchParams: Promise<{ split?: string }> }) {
  const split = (await searchParams).split === "train" ? "train" : "test";
  const p = progress();
  const item = nextToLabel(split);
  return (
    <>
      <PageHeader eyebrow={<Link href="/ml" className="hover:underline">ML Lab</Link>}
        title={split === "test" ? "Label the test set" : "Label training examples"}
        subtitle={split === "test"
          ? "A frozen random sample of Mosaic records. These labels are only ever used to measure the model and the keyword rules — never to train."
          : "Records chosen to teach the model. After the first 40, picks rotate between comments the model is unsure about, likely rare cases and random ones (active learning)."} />
      {item
        ? <MlLabeller item={item} split={split} info={LABEL_INFO} done={split === "test" ? p.test : p.train} target={split === "test" ? MIN_TEST : MIN_TRAIN} />
        : <Empty title="Nothing left to label here" action={<Link href="/ml" className="btn-primary">Back to ML Lab</Link>}>Every record in this set has been labelled or skipped.</Empty>}
    </>
  );
}
