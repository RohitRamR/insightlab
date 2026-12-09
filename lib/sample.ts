import "server-only";
import { all, audit, insert, now, run, tx, uid, WORKSPACE_ID } from "./db";
import { hashText } from "./ingest";
import { normalize } from "./analysis/classify";

/**
 * SYNTHETIC demonstration data. Every row is invented to exercise the pipeline and is
 * flagged is_sample = 1, attached to a fictional brand, labelled in the UI and in reports,
 * and removable in one click. It contains no real customer feedback and no interviews.
 */
const ROWS: [product: 0 | 1 | 2, rating: number, daysAgo: number, text: string][] = [
  [0, 2, 110, "Leaves my scalp really greasy, I have to shampoo twice to get it out."],
  [0, 2, 104, "Too oily for daily use. My hair looks flat and heavy the whole day."],
  [0, 3, 98, "It works okay but the texture is sticky and leaves residue on the pillow."],
  [0, 4, 95, "Noticed less hair fall after two months. Smell is pleasant too."],
  [0, 1, 90, "Used for 3 months, no difference at all. Waste of money, stopped using."],
  [0, 5, 88, "Love the fragrance, very calming. Hair feels stronger."],
  [0, 2, 84, "The smell is too strong, my wife complains every night."],
  [0, 3, 80, "Good results but it is too expensive for a monthly product."],
  [0, 2, 76, "Very greasy and heavy, I can only use it on weekends."],
  [0, 4, 72, "Visible improvement in density. Wish it came in a smaller trial pack."],
  [0, 1, 70, "Got an itchy scalp and redness after the second week. Stopped using."],
  [0, 3, 66, "Instructions are confusing, not clear if I should leave it overnight or wash after an hour."],
  [0, 5, 63, "Fragrance is lovely and it absorbs fast."],
  [0, 2, 60, "Oily residue everywhere, ruined my pillow cover."],
  [0, 2, 56, "Price is too high for the quantity you get."],
  [0, 4, 52, "Works well, my hair fall reduced. Strong smell though, takes getting used to."],
  [0, 3, 49, "Not sure how much to use, the leaflet does not say. Confusing dosage."],
  [0, 2, 45, "The bottle leaked in my bag, half of it was gone."],
  [0, 1, 40, "Bottle arrived leaking and the cap was broken. Customer care has not replied in a week."],
  [0, 2, 34, "Leaking bottle again, the seal is broken on my second order."],
  [0, 2, 28, "The cap leaks every time I travel. Packaging needs to be better."],
  [0, 3, 24, "Product is fine but it leaked inside the box during delivery."],
  [0, 1, 20, "Leaked all over the parcel. Asked for a replacement, no response yet."],
  [0, 2, 16, "Pump broke after a week and the oil spilled on the floor."],
  [0, 2, 12, "Leaking cap, sticky mess in my cabinet. Very disappointed."],
  [0, 4, 9, "Results are good after 10 weeks. Wish it was less greasy."],
  [0, 2, 6, "Bottle leaked during delivery, lost almost a third of the oil."],
  [0, 5, 3, "Light fragrance and visible regrowth on my temples."],
  [0, 2, 2, "Greasy and hard to wash off, I need two rounds of shampoo."],
  [1, 4, 108, "Gentle on skin and no breakouts so far. Happy with it."],
  [1, 2, 101, "Caused pimples on my forehead within a few days."],
  [1, 3, 93, "Takes too long to show results, still waiting after 6 weeks."],
  [1, 5, 86, "Love how light it feels, not greasy at all."],
  [1, 2, 79, "Expensive for such a small tube."],
  [1, 2, 71, "The smell is overpowering, smells like chemicals."],
  [1, 4, 64, "Nice texture and absorbs quickly. Delivery was fast."],
  [1, 1, 58, "Burning sensation and redness on my cheeks. Had to see a dermatologist."],
  [1, 3, 50, "No instructions on whether to use morning or night. Confusing routine."],
  [1, 5, 43, "My skin looks brighter, I recommend it."],
  [1, 2, 35, "Delivery was delayed by 10 days and support did not respond."],
  [1, 3, 27, "Works but the dropper is hard to use, comes out too much."],
  [1, 4, 19, "Pleasant fragrance and smooth finish."],
  [1, 2, 11, "Got a rash on my neck, I think it might be the fragrance."],
  [1, 4, 5, "Good product, but price could be lower."],
  [2, 3, 100, "Competitor oil is also greasy but cheaper, so I tolerate it."],
  [2, 4, 85, "Light texture and does not leak, bottle has a good seal."],
  [2, 2, 70, "Smell is too strong and it did not work for me."],
  [2, 4, 55, "Affordable and works decently. Packaging is sturdy."],
  [2, 3, 40, "Fine product, nothing special. Delivery took a week."],
  [2, 5, 25, "Not greasy at all and washes off easily."],
  [2, 2, 10, "Expensive and no visible results after two months."],
  [0, 3, 1, "subscribe to my channel for hair care tips, giveaway this week"],
  [0, 2, 45, "The bottle leaked in my bag, half of it was gone."],
];

export function loadSampleData() {
  const t = now();
  const brand = uid("brand"), p0 = uid("prod"), p1 = uid("prod"), comp = uid("comp"), cp = uid("cprod"), src = uid("src"), proj = uid("proj"), imp = uid("imp");
  tx(() => {
    insert("brands", { id: brand, workspace_id: WORKSPACE_ID, name: "Sample Brand (synthetic)", description: "Fictional brand used only to demonstrate the workflow.", category: "Hair & skin care", target_segments: "Synthetic", is_sample: true, created_at: t });
    insert("products", { id: p0, brand_id: brand, name: "Sample Hair Oil", category: "Hair care", variant: "200 ml", is_sample: true, created_at: t });
    insert("products", { id: p1, brand_id: brand, name: "Sample Face Serum", category: "Skin care", variant: "30 ml", is_sample: true, created_at: t });
    insert("competitors", { id: comp, workspace_id: WORKSPACE_ID, name: "Sample Competitor (synthetic)", category: "Hair care", brand_id: brand, notes: "Fictional competitor for demonstration.", is_sample: true, created_at: t });
    insert("competitor_products", { id: cp, competitor_id: comp, name: "Sample Rival Hair Oil", category: "Hair care", compared_product_id: p0, positioning: "Synthetic example", is_sample: true, created_at: t });
    insert("feedback_sources", { id: src, workspace_id: WORKSPACE_ID, source_name: "Synthetic sample dataset", source_type: "csv", permission_status: "permitted", terms_reference: "Generated for demonstration — not real customers", allow_ai_processing: true, is_sample: true, created_at: t });
    insert("projects", { id: proj, workspace_id: WORKSPACE_ID, name: "Sample walkthrough (synthetic data)", research_question: "Why are customers dissatisfied with the sample hair oil? (demonstration only)", objective: "Exercise the import → analysis → opportunity → report workflow.", status: "active", is_sample: true, created_at: t });
    insert("project_products", { project_id: proj, product_id: p0 });
    insert("project_products", { project_id: proj, product_id: p1 });
    insert("imports", { id: imp, project_id: proj, source_id: src, file_name: "synthetic-sample.csv", total_rows: ROWS.length, imported: ROWS.length - 1, duplicates: 1, invalid: 0, needs_review: 0, created_at: t });
    const seen = new Set<string>();
    ROWS.forEach(([p, rating, days, text], i) => {
      const h = hashText(text);
      const key = `${p}|${h}`;
      if (seen.has(key)) return; // the duplicated row demonstrates dedup
      seen.add(key);
      const date = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
      insert("feedback_records", {
        id: uid("fb"), project_id: proj, product_id: p === 0 ? p0 : p === 1 ? p1 : null, competitor_product_id: p === 2 ? cp : null, source_id: src, import_id: imp,
        original_text: text, normalized_text: normalize(text), content_hash: h, rating, feedback_date: date, evidence_type: "public",
        customer_ref: `cust_sample${String(i).padStart(3, "0")}`, verification_status: "unverified", is_sample: true, created_at: t,
      });
    });
  });
  audit("sample.loaded", "project", proj, "Synthetic sample dataset loaded");
  return proj;
}

export function purgeSampleData() {
  tx(() => {
    const projects = all<{ id: string }>("SELECT id FROM projects WHERE is_sample = 1").map((p) => p.id);
    for (const id of projects) {
      run("DELETE FROM opportunities WHERE project_id = ?", id);
      run("DELETE FROM projects WHERE id = ?", id);
    }
    run("DELETE FROM feedback_records WHERE is_sample = 1");
    run("DELETE FROM competitors WHERE is_sample = 1");
    run("DELETE FROM brands WHERE is_sample = 1");
    run("DELETE FROM feedback_sources WHERE is_sample = 1");
  });
  audit("sample.purged", "settings", "sample");
}
