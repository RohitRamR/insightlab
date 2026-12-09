import "server-only";
import crypto from "node:crypto";
import { z } from "zod";
import { all, audit, get, insert, now, run, tx, uid } from "./db";
import { normalize } from "./analysis/classify";

export const ImportRequest = z.object({
  projectId: z.string().min(1),
  productId: z.string().nullable(),
  competitorProductId: z.string().nullable(),
  sourceId: z.string().min(1),
  evidenceType: z.enum(["public", "survey", "direct"]),
  fileName: z.string().max(300),
  isSample: z.boolean().default(false),
  mapping: z.object({
    text: z.string().min(1),
    rating: z.string().optional(),
    date: z.string().optional(),
    segment: z.string().optional(),
    customer: z.string().optional(),
    verified: z.string().optional(),
    product: z.string().optional(),
    url: z.string().optional(),
    externalId: z.string().optional(),
  }),
  /** If set, records whose text mentions none of these terms are kept but excluded from analysis as off-topic. */
  relevanceTerms: z.array(z.string()).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).max(20000),
});
export type ImportRequestT = z.infer<typeof ImportRequest>;

export const hashText = (t: string) => crypto.createHash("sha256").update(normalize(t).toLowerCase()).digest("hex");
/** Customer identifiers are pseudonymised before storage so reports never carry names or emails. */
export const pseudonym = (v: string) => `cust_${crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex").slice(0, 10)}`;

const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2));
function similar(a: Set<string>, b: Set<string>) {
  if (a.size < 4 || b.size < 4) return false;
  let i = 0; for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i) >= 0.85;
}

function parseDate(v: unknown): string | null | "invalid" {
  if (v == null || v === "") return null;
  if (typeof v === "number" && v > 20000 && v < 80000) { // Excel serial date
    return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    const d = new Date(`${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}T00:00:00Z`);
    return isNaN(+d) ? "invalid" : d.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  return isNaN(+d) ? "invalid" : d.toISOString().slice(0, 10);
}

/**
 * Rough language check for the English-only heuristic classifier: Devanagari or other non-Latin script,
 * or longer text with almost no common English words (e.g. romanised Hindi), is flagged.
 */
const EN = new Set("the a an and or but is are was were be been it this that to of in on for with my i me we you they not no very too so just have has had do did does can will would should after before about from at as by if when than then all any some more most good bad".split(" "));
export function looksNonEnglish(text: string) {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (!letters.length) return false;
  const latin = letters.replace(/[^a-zA-Z]/g, "").length;
  if (latin / letters.length < 0.6) return true;
  const ws = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (ws.length < 6) return false;
  return ws.filter((w) => EN.has(w)).length / ws.length < 0.12;
}

export function mentionsAny(text: string, terms: string[]) {
  const t = text.toLowerCase();
  return terms.some((x) => x.trim() && t.includes(x.trim().toLowerCase()));
}

export function importRows(req: ImportRequestT) {
  const src = get<{ permission_status: string }>("SELECT permission_status FROM feedback_sources WHERE id = ?", req.sourceId);
  if (!src) throw new Error("Select a source");
  if (src.permission_status === "not_permitted") throw new Error("This source is marked as not permitted. Update its permission status before importing.");
  const knownIds = new Set(all<{ external_id: string }>("SELECT external_id FROM feedback_records WHERE project_id = ? AND external_id IS NOT NULL", req.projectId).map((r) => r.external_id));
  const terms = (req.relevanceTerms ?? []).filter((x) => x.trim());
  const products = req.productId
    ? all<{ id: string; name: string }>("SELECT id, name FROM products WHERE brand_id = (SELECT brand_id FROM products WHERE id = ?)", req.productId)
    : [];
  const existing = all<{ content_hash: string; normalized_text: string; product_id: string | null }>(
    "SELECT content_hash, normalized_text, product_id FROM feedback_records WHERE project_id = ?", req.projectId);
  const hashes = new Set(existing.map((e) => `${e.product_id}|${e.content_hash}`));
  const wordSets = existing.map((e) => ({ p: e.product_id, w: words(e.normalized_text) }));
  const fileHash = crypto.createHash("sha256").update(JSON.stringify(req.rows)).digest("hex");

  const result = { total: req.rows.length, imported: 0, duplicates: 0, invalid: 0, needs_review: 0, off_topic: 0, non_english: 0, rejected: [] as { row: number; reason: string; text?: string }[] };
  const importId = uid("imp");
  const m = req.mapping;
  const str = (r: Record<string, unknown>, k?: string) => (k ? String(r[k] ?? "").trim() : "");

  tx(() => {
    insert("imports", { id: importId, project_id: req.projectId, source_id: req.sourceId, file_name: req.fileName, file_hash: fileHash, created_at: now() });
    req.rows.forEach((row, idx) => {
      const n = idx + 2; // spreadsheet row number (header = 1)
      const text = str(row, m.text);
      const extId = str(row, m.externalId);
      if (extId && knownIds.has(extId)) { result.duplicates++; return; } // already collected by an earlier sync
      if (!text) { result.invalid++; result.rejected.push({ row: n, reason: "Missing feedback text" }); return; }
      if (text.length > 20000) { result.invalid++; result.rejected.push({ row: n, reason: "Feedback text longer than 20,000 characters" }); return; }
      let rating: number | null = null;
      const rawRating = str(row, m.rating);
      if (rawRating) {
        const r = Number(rawRating.replace(/[^0-9.]/g, ""));
        if (isNaN(r) || r < 0 || r > 5) { result.invalid++; result.rejected.push({ row: n, reason: `Rating “${rawRating}” is not between 0 and 5`, text: text.slice(0, 80) }); return; }
        rating = r;
      }
      let review = false;
      const date = parseDate(m.date ? row[m.date] : null);
      if (date === "invalid") { review = true; result.rejected.push({ row: n, reason: `Unreadable date “${str(row, m.date)}” — imported without a date, needs review`, text: text.slice(0, 80) }); }
      let productId = req.productId;
      const pName = str(row, m.product);
      if (pName && products.length) {
        const match = products.find((p) => p.name.toLowerCase() === pName.toLowerCase());
        if (match) productId = match.id;
        else { review = true; result.rejected.push({ row: n, reason: `Product “${pName}” not found — assigned to the selected product, needs review`, text: text.slice(0, 80) }); }
      }
      const norm = normalize(text);
      const h = hashText(text);
      const pk = req.competitorProductId ?? productId;
      // A record with its own platform ID is a separate review even if the words match ("Good", "Nice"), so only text-dedupe records without one.
      if (!extId && hashes.has(`${pk}|${h}`)) { result.duplicates++; result.rejected.push({ row: n, reason: "Exact duplicate of an existing record", text: text.slice(0, 80) }); return; }
      const w = words(norm);
      if (!extId && wordSets.some((x) => x.p === pk && similar(x.w, w))) { result.duplicates++; result.rejected.push({ row: n, reason: "Near-duplicate of an existing record", text: text.slice(0, 80) }); return; }
      if (extId) knownIds.add(extId);
      hashes.add(`${pk}|${h}`);
      const exclusion = terms.length && !mentionsAny(text, terms) ? "off_topic" : looksNonEnglish(text) ? "non_english" : null;
      if (exclusion === "off_topic") result.off_topic++;
      if (exclusion === "non_english") result.non_english++;
      wordSets.push({ p: pk, w });
      const cust = str(row, m.customer);
      const ver = str(row, m.verified).toLowerCase();
      insert("feedback_records", {
        id: uid("fb"), project_id: req.projectId, product_id: req.competitorProductId ? null : productId, competitor_product_id: req.competitorProductId,
        source_id: req.sourceId, import_id: importId, original_text: text, normalized_text: norm, content_hash: h, rating,
        feedback_date: date === "invalid" ? null : date, evidence_type: req.evidenceType, customer_segment: str(row, m.segment) || null,
        customer_ref: cust ? pseudonym(cust) : null, verified_purchase: ver ? (["yes", "true", "1", "y", "verified"].includes(ver) ? 1 : 0) : null,
        verification_status: review || exclusion ? "needs_review" : "unverified", is_sample: req.isSample, created_at: now(),
        source_url: str(row, m.url) || null, external_id: extId || null, exclusion_reason: exclusion, is_irrelevant: !!exclusion,
      });
      result.imported++;
      if (review || exclusion) result.needs_review++;
    });
    run("UPDATE imports SET total_rows=?, imported=?, duplicates=?, invalid=?, needs_review=?, rejected_json=? WHERE id=?",
      result.total, result.imported, result.duplicates, result.invalid, result.needs_review, JSON.stringify(result.rejected.slice(0, 500)), importId);
    run("UPDATE feedback_sources SET last_import_at = ? WHERE id = ?", now(), req.sourceId);
  });
  audit("import.completed", "import", importId, `${result.imported}/${result.total} imported from ${req.fileName}`);
  const prev = get<{ id: string }>("SELECT id FROM imports WHERE file_hash = ? AND id != ? AND project_id = ?", fileHash, importId, req.projectId);
  return { ...result, importId, sameFileImportedBefore: !!prev };
}
