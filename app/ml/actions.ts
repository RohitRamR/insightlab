"use server";

import { revalidatePath } from "next/cache";
import { saveLabel, skip, trainAndEvaluate, undoLast, type Label } from "@/lib/ml/store";

export async function labelAction(id: string, split: "test" | "train", v: Record<Label, boolean>, pickedBy: string) {
  saveLabel(id, split, v, pickedBy);
  revalidatePath("/ml/label");
}
export async function skipAction(id: string) {
  skip(id);
  revalidatePath("/ml/label");
}
export async function undoAction(split: "test" | "train") {
  undoLast(split);
  revalidatePath("/ml/label");
}
export async function trainAction() {
  try {
    trainAndEvaluate();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Training failed." };
  }
  revalidatePath("/ml");
  return { error: null };
}
