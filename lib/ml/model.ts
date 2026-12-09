/**
 * Small, dependency-free text classifier for short English / Hinglish / Hindi feedback.
 *
 * Features: hashed word unigrams + bigrams and character 2–4-grams (inside word boundaries), so
 * spelling variants such as "kaise" / "kese" / "kaisay" share most of their features.
 * Weights: sublinear TF × IDF, L2-normalised.
 * Model: one binary logistic regression per label, trained with AdaGrad and L2 regularisation,
 * class-balanced so rare labels are not ignored.
 * Everything runs locally; no text leaves the machine.
 */

export const DIM = 1 << 18;
export type Sparse = { idx: Int32Array; val: Float32Array };

export function normalise(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/\d+/g, (d) => (d.length > 2 ? " num " : ` ${d} `))
    .replace(/([?!])/g, " $1 ")
    .replace(/[^\p{L}\p{N}?!\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** FNV-1a 32-bit hash → feature index. */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) & (DIM - 1);
}

export function tokens(text: string): string[] {
  const words = normalise(text).split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    out.push(`w:${words[i]}`);
    if (i + 1 < words.length) out.push(`b:${words[i]}_${words[i + 1]}`);
    const w = `<${words[i]}>`;
    for (let n = 2; n <= 4; n++) for (let j = 0; j + n <= w.length; j++) out.push(`c:${w.slice(j, j + n)}`);
  }
  if (words.length <= 3) out.push("len:short");
  else if (words.length > 25) out.push("len:long");
  return out;
}

function counts(text: string) {
  const m = new Map<number, number>();
  for (const t of tokens(text)) {
    const k = hash(t);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** Inverse document frequency from an (unlabelled) corpus. Uses no labels. */
export function fitIdf(texts: string[]): Float32Array {
  const df = new Uint32Array(DIM);
  for (const t of texts) for (const k of counts(t).keys()) df[k]++;
  const idf = new Float32Array(DIM);
  const n = texts.length;
  for (let k = 0; k < DIM; k++) idf[k] = Math.log((1 + n) / (1 + df[k])) + 1;
  return idf;
}

/** extra: side signals (e.g. keyword-rule verdicts, star rating) added after normalisation with weight 1. */
export function vectorise(text: string, idf: Float32Array, extra: string[] = []): Sparse {
  const m = counts(text);
  const idx = new Int32Array(m.size + extra.length);
  const val = new Float32Array(m.size + extra.length);
  let i = 0, norm = 0;
  for (const [k, c] of m) {
    const v = (1 + Math.log(c)) * idf[k];
    idx[i] = k; val[i] = v; norm += v * v; i++;
  }
  norm = Math.sqrt(norm) || 1;
  for (let j = 0; j < m.size; j++) val[j] /= norm;
  extra.forEach((e, j) => { idx[m.size + j] = hash(`x:${e}`); val[m.size + j] = 1; });
  return { idx, val };
}

export type Binary = { w: Float32Array; b: number };

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

export function score(m: Binary, x: Sparse) {
  let z = m.b;
  for (let i = 0; i < x.idx.length; i++) z += m.w[x.idx[i]] * x.val[i];
  return sigmoid(z);
}

/** Deterministic PRNG so training and splits are reproducible. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function train(xs: Sparse[], ys: boolean[], opts: { l2: number; epochs?: number; lr?: number; seed?: number }): Binary {
  const w = new Float32Array(DIM);
  const g2 = new Float32Array(DIM);
  let b = 0, gb2 = 0;
  const pos = ys.filter(Boolean).length, neg = ys.length - pos;
  // Class-balanced weights: each class contributes equally in total.
  const wPos = pos ? ys.length / (2 * pos) : 1, wNeg = neg ? ys.length / (2 * neg) : 1;
  const lr = opts.lr ?? 0.5, epochs = opts.epochs ?? 30;
  const order = xs.map((_, i) => i);
  const r = rng(opts.seed ?? 7);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) {
      const x = xs[i];
      const err = (score({ w, b }, x) - (ys[i] ? 1 : 0)) * (ys[i] ? wPos : wNeg);
      for (let k = 0; k < x.idx.length; k++) {
        const f = x.idx[k];
        const g = err * x.val[k] + opts.l2 * w[f];
        g2[f] += g * g;
        w[f] -= (lr * g) / (Math.sqrt(g2[f]) + 1e-8);
      }
      gb2 += err * err;
      b -= (lr * err) / (Math.sqrt(gb2) + 1e-8);
    }
  }
  return { w, b };
}

export type Counts = { tp: number; fp: number; fn: number; tn: number };
export function confusion(pred: boolean[], gold: boolean[]): Counts {
  const c = { tp: 0, fp: 0, fn: 0, tn: 0 };
  pred.forEach((p, i) => (p ? (gold[i] ? c.tp++ : c.fp++) : gold[i] ? c.fn++ : c.tn++));
  return c;
}
export const precision = (c: Counts) => (c.tp + c.fp ? c.tp / (c.tp + c.fp) : 0);
export const recall = (c: Counts) => (c.tp + c.fn ? c.tp / (c.tp + c.fn) : 0);
export const f1 = (c: Counts) => { const p = precision(c), r = recall(c); return p + r ? (2 * p * r) / (p + r) : 0; };

/** Out-of-fold probabilities from k-fold cross-validation (training data only). */
export function crossValProbs(xs: Sparse[], ys: boolean[], l2: number, k = 5, seed = 11): number[] {
  const r = rng(seed);
  const fold = xs.map(() => Math.floor(r() * k));
  const out = new Array<number>(xs.length).fill(0);
  for (let f = 0; f < k; f++) {
    const tr = xs.map((_, i) => i).filter((i) => fold[i] !== f);
    if (!tr.some((i) => ys[i]) || tr.every((i) => ys[i])) continue;
    const m = train(tr.map((i) => xs[i]), tr.map((i) => ys[i]), { l2, seed: seed + f });
    xs.forEach((x, i) => { if (fold[i] === f) out[i] = score(m, x); });
  }
  return out;
}

/** Pick regularisation strength and decision threshold by cross-validated F1 on the training set. */
/**
 * Regularisation is chosen by cross-validated F1 on all training rows. The threshold is then tuned on the
 * randomly picked rows (natural base rate) when they hold at least 15 positives — actively picked rows
 * over-represent rare labels and would make the model over-flag on real data — otherwise on all rows.
 */
export function select(xs: Sparse[], ys: boolean[], natural?: boolean[]) {
  const sweep = (P: number[], Y: boolean[]) => {
    let bt = 0.5, bf = -1;
    for (let t = 0.1; t <= 0.9001; t += 0.05) { const s = f1(confusion(P.map((p) => p >= t), Y)); if (s > bf) { bf = s; bt = +t.toFixed(2); } }
    return { t: bt, f: bf };
  };
  let best = { l2: 1e-4, cvF1: -1, probs: [] as number[] };
  for (const l2 of [1e-6, 1e-5, 1e-4, 1e-3, 1e-2]) {
    const probs = crossValProbs(xs, ys, l2);
    const f = sweep(probs, ys).f;
    if (f > best.cvF1) best = { l2, cvF1: f, probs };
  }
  const useNat = !!natural && ys.filter((y, i) => y && natural[i]).length >= 15;
  const keep = (i: number) => !useNat || natural![i];
  const th = sweep(best.probs.filter((_, i) => keep(i)), ys.filter((_, i) => keep(i)));
  return { l2: best.l2, threshold: th.t, cvF1: best.cvF1 };
}

/** 95% bootstrap interval for F1(ml) − F1(rules) on the same test records. */
export function bootstrapDiff(ml: boolean[], rules: boolean[], gold: boolean[], reps = 2000, seed = 3) {
  const r = rng(seed), n = gold.length, diffs: number[] = [];
  for (let k = 0; k < reps; k++) {
    const pick = Array.from({ length: n }, () => Math.floor(r() * n));
    const g = pick.map((i) => gold[i]);
    diffs.push(f1(confusion(pick.map((i) => ml[i]), g)) - f1(confusion(pick.map((i) => rules[i]), g)));
  }
  diffs.sort((a, b) => a - b);
  return { lo: diffs[Math.floor(reps * 0.025)], hi: diffs[Math.floor(reps * 0.975)] };
}
