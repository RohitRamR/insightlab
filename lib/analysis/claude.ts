import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { ClassificationSchema, type Classification } from "./classify";
import { CONCEPTS, TOPICS } from "./lexicon";

/**
 * Optional Claude provider. Used only when ANTHROPIC_API_KEY (or an `ant auth login`
 * profile) is available AND an analyst has enabled it in Settings after confirming
 * the workspace has the right to send this feedback to Anthropic.
 */
export const CLAUDE_MODEL = process.env.INSIGHTLAB_CLAUDE_MODEL || "claude-opus-5-5";
export const PROMPT_VERSION = "classify-v1";

/** True if the server has a credential: an env key/token, or an `ant auth login` profile on disk (existence check only — the file is never read here). */
export function claudeConfigured() {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE) return true;
  const dir = process.env.ANTHROPIC_CONFIG_DIR || (process.platform === "win32" ? path.join(process.env.APPDATA ?? "", "Anthropic") : path.join(os.homedir(), ".config", "anthropic"));
  return fs.existsSync(path.join(dir, "credentials", "default.json"));
}

const BatchSchema = z.object({ results: z.array(z.object({ id: z.string(), classification: ClassificationSchema })) });

const SYSTEM = `You classify customer feedback for a consumer-wellness research team.
For each item return an aspect-based classification. Rules:
- Split the feedback into statements; one statement per aspect. Quote the customer's own words in "text" — never paraphrase or invent text.
- topic must be one of: ${Object.keys(TOPICS).join(", ")} (or null).
- concept must be one of these keys when the statement describes that problem, otherwise null: ${CONCEPTS.map((c) => c.key).join(", ")}.
- is_problem is true only when the customer describes a negative experience. Set assumption=true when the customer speculates ("I think", "maybe") rather than reporting an experience.
- severity 0-100 reflects consequences described (health effects and quality issues high; minor annoyances low). 0 when not a problem.
- needs: short phrases describing what the customer needs. expectations: the customer's own words stating what they want, if any.
- sentiment "mixed" when the feedback contains both positive and negative statements.
- irrelevant=true for spam or content unrelated to the product. churn_signal=true if they stopped using, returned or switched.
- matched: the key words in the text that justify the concept.
Do not infer facts that are not in the text.`;

export async function classifyWithClaude(items: { id: string; text: string; rating: number | null }[]): Promise<Map<string, Classification>> {
  const client = new Anthropic();
  const out = new Map<string, Classification>();
  const BATCH = 15;
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const stream = client.beta.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(BatchSchema) },
      messages: [{
        role: "user",
        content: `Classify each item. Return one result per id.\n\n${JSON.stringify(batch.map((b) => ({ id: b.id, rating: b.rating, text: b.text })))}`,
      }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error(`Claude declined the batch (${msg.stop_details?.category ?? "unspecified"})`);
    if (msg.stop_reason === "max_tokens") throw new Error("Claude response was truncated (max_tokens)");
    const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const parsed = BatchSchema.parse(JSON.parse(text));
    for (const r of parsed.results) out.set(r.id, r.classification);
  }
  return out;
}

const RecSchema = z.object({
  recommendations: z.array(z.object({
    kind: z.enum(["solution", "concept", "experiment", "marketing"]),
    title: z.string(),
    recommendation: z.string(),
    reasoning: z.string(),
    expected_benefit_hypothesis: z.string(),
    risks: z.array(z.string()),
    validation_experiment: z.string(),
    missing_information: z.array(z.string()),
    evidence_ids: z.array(z.string()),
  })),
});
export type ClaudeRec = z.infer<typeof RecSchema>["recommendations"][number];

export async function recommendWithClaude(context: unknown): Promise<ClaudeRec[]> {
  const client = new Anthropic();
  const stream = client.beta.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: `You are a product research assistant. Propose evidence-backed options for a customer problem.
Every recommendation must cite evidence_ids taken only from the evidence provided. Label expected benefits as hypotheses.
Never claim causation, never invent customer quotes, statistics, prices or competitor facts. List missing information honestly.
Return 2 solution ideas, 1 product or experience concept, 2 validation experiments and 1 marketing insight.`,
    output_config: { effort: "medium", format: betaZodOutputFormat(RecSchema) },
    messages: [{ role: "user", content: JSON.stringify(context) }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude declined the request");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return RecSchema.parse(JSON.parse(text)).recommendations;
}
