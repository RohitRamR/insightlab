/**
 * Heuristic lexicon v1. Deterministic, explainable rules used when no LLM provider
 * is enabled. Every concept carries the problem title, the customer need it implies
 * and a base severity, so a cluster can always explain why records were grouped.
 */

export const LEXICON_VERSION = "heuristic-lexicon-v1";

export type Concept = {
  key: string;
  topic: TopicKey;
  title: string;
  need: string;
  severity: number; // base 0-100
  /** terms that describe the complaint itself (a problem even without other negative words) */
  strong: string[];
  /** terms that place the clause on this concept but need a negative context to be a problem */
  anchor: string[];
};

export const TOPICS = {
  effectiveness: "Product effectiveness",
  side_effects: "Side effects & safety",
  texture: "Texture & feel",
  fragrance: "Fragrance",
  taste: "Taste & flavour",
  price: "Price & value",
  packaging: "Packaging",
  usability: "Instructions & usability",
  delivery: "Delivery",
  support: "Customer support",
  availability: "Availability",
  quality: "Product quality",
  ingredients: "Ingredients",
} as const;
export type TopicKey = keyof typeof TOPICS;

export const CONCEPTS: Concept[] = [
  { key: "effectiveness:no_results", topic: "effectiveness", title: "No visible results", need: "Visible, credible results within an expected timeframe", severity: 65,
    strong: ["no results", "no result", "no difference", "didn't work", "did not work", "doesn't work", "does not work", "not working", "no effect", "no change", "useless", "zero results", "nothing happened", "no improvement", "waste of money"],
    anchor: ["results", "result", "effective", "effect", "work", "works", "worked", "improvement", "difference", "regrowth", "growth"] },
  { key: "effectiveness:slow_results", topic: "effectiveness", title: "Results take too long", need: "Realistic expectations on how long results take", severity: 45,
    strong: ["takes too long", "taking too long", "still waiting", "too slow", "slow results", "months and no"],
    anchor: [] },
  { key: "side_effects:irritation", topic: "side_effects", title: "Skin or scalp irritation", need: "Gentle formulation that does not irritate", severity: 85,
    strong: ["itch", "itchy", "itching", "rash", "rashes", "irritation", "irritated", "burning", "burns", "redness", "allergic", "allergy", "allergic reaction", "stinging", "dandruff increased", "broke out", "breaking out", "caused pimples", "caused acne", "more pimples", "more acne", "got pimples", "acne got worse"],
    anchor: ["breakout", "breakouts", "pimples", "acne", "bumps"] },
  { key: "side_effects:hairfall_increase", topic: "side_effects", title: "Increased hair fall or shedding", need: "Clarity on shedding phases and safe use", severity: 80,
    strong: ["more hair fall", "more hairfall", "hair fall increased", "hairfall increased", "increased hair fall", "increased hairfall", "shedding", "losing more hair"],
    anchor: [] },
  { key: "side_effects:digestive", topic: "side_effects", title: "Digestive discomfort or other side effects", need: "Clear side-effect guidance and gentle formulation", severity: 80,
    strong: ["stomach ache", "stomach upset", "nausea", "acidity", "bloating", "headache", "side effect", "side effects", "vomit", "vomiting"],
    anchor: [] },
  { key: "texture:heavy_greasy", topic: "texture", title: "Heavy or greasy texture", need: "Lighter formulation that leaves no residue", severity: 45,
    strong: ["greasy", "oily", "too oily", "sticky", "residue", "heavy", "too thick", "grease", "gooey", "weighs down", "flat hair"],
    anchor: ["texture", "consistency", "feel", "feels"] },
  { key: "texture:hard_to_wash", topic: "texture", title: "Hard to wash off", need: "Easy rinse-off formulation", severity: 40,
    strong: ["hard to wash", "difficult to wash", "hard to rinse", "difficult to rinse", "wash twice", "shampoo twice", "multiple washes", "doesn't wash off", "does not wash off"],
    anchor: [] },
  { key: "texture:dryness", topic: "texture", title: "Leaves skin or hair dry", need: "Hydrating formulation that does not dry out", severity: 45,
    strong: ["dry", "dryness", "drying", "flaky", "rough", "frizzy", "frizz"],
    anchor: [] },
  { key: "fragrance:unpleasant", topic: "fragrance", title: "Strong or unpleasant fragrance", need: "Milder or fragrance-free option", severity: 35,
    strong: ["stinks", "stinky", "bad smell", "strong smell", "smells bad", "smells weird", "pungent", "overpowering", "chemical smell", "medicinal smell"],
    anchor: ["smell", "smells", "fragrance", "scent", "odour", "odor", "perfume"] },
  { key: "taste:unpleasant", topic: "taste", title: "Unpleasant taste", need: "Better-tasting format customers will keep taking", severity: 45,
    strong: ["bitter", "bad taste", "tastes bad", "aftertaste", "too sweet", "chalky", "tastes weird", "kids refuse", "child refuses", "refuses to eat", "won't eat"],
    anchor: ["taste", "tastes", "flavour", "flavor"] },
  { key: "price:too_expensive", topic: "price", title: "Perceived as too expensive", need: "Better value, smaller trial packs or bundles", severity: 40,
    strong: ["expensive", "overpriced", "costly", "too pricey", "pricey", "price is high", "price is too high", "high price", "priced high", "not worth", "not value for money", "rip off", "ripoff"],
    anchor: ["price", "cost", "value for money", "money", "pricing", "₹", "rs"] },
  { key: "packaging:leakage", topic: "packaging", title: "Leaking or broken packaging", need: "Leak-proof, travel-safe packaging", severity: 60,
    strong: ["leak", "leaked", "leaking", "leaks", "spilled", "spill", "seal broken", "broken seal", "cap broken", "cracked bottle"],
    anchor: [] },
  { key: "packaging:dispenser", topic: "packaging", title: "Dispenser or applicator does not work well", need: "Reliable dispenser that releases the right amount", severity: 45,
    strong: ["pump doesn't", "pump does not", "pump broke", "pump stopped", "dropper", "nozzle", "applicator", "dispenser", "comes out too much", "hard to squeeze"],
    anchor: ["pump"] },
  { key: "packaging:general", topic: "packaging", title: "Packaging complaints", need: "Practical, sturdy packaging", severity: 35,
    strong: ["flimsy", "cheap packaging", "packaging is bad", "poor packaging"],
    anchor: ["packaging", "bottle", "box", "jar", "pack", "container", "tube"] },
  { key: "usability:instructions", topic: "usability", title: "Unclear usage instructions", need: "Clear, step-by-step usage guidance", severity: 45,
    strong: ["confusing", "unclear", "not clear", "no instructions", "didn't understand how", "don't know how", "how to use", "how much to use", "which first"],
    anchor: ["instructions", "instruction", "dosage", "dose", "routine", "steps", "usage", "leaflet"] },
  { key: "usability:application", topic: "usability", title: "Difficult or messy application", need: "Easier, less messy application", severity: 40,
    strong: ["messy", "difficult to apply", "hard to apply", "tough to apply", "time consuming", "too many steps", "inconvenient"],
    anchor: ["apply", "application", "applying"] },
  { key: "delivery:late", topic: "delivery", title: "Late or delayed delivery", need: "Faster, predictable delivery", severity: 35,
    strong: ["late delivery", "delayed", "delay", "took weeks", "never arrived", "not delivered", "still not received", "arrived late"],
    anchor: ["delivery", "shipping", "courier", "dispatch", "arrived", "delivered"] },
  { key: "delivery:damaged", topic: "delivery", title: "Product arrived damaged", need: "Protective shipping", severity: 55,
    strong: ["arrived damaged", "damaged", "broken", "crushed", "dented", "open box"],
    anchor: [] },
  { key: "support:unresponsive", topic: "support", title: "Unresponsive customer support", need: "Responsive support and easy refunds", severity: 50,
    strong: ["no response", "no reply", "not responding", "unresponsive", "rude", "refund not", "no refund", "still waiting for refund", "ignored"],
    anchor: ["customer care", "customer support", "customer service", "support", "refund", "replacement", "helpline", "return"] },
  { key: "availability:out_of_stock", topic: "availability", title: "Out of stock or hard to find", need: "Reliable availability", severity: 35,
    strong: ["out of stock", "unavailable", "not available", "sold out", "can't find", "cannot find"],
    anchor: ["stock", "availability"] },
  { key: "quality:concern", topic: "quality", title: "Quality or authenticity concerns", need: "Consistent, verifiably genuine product", severity: 70,
    strong: ["expired", "expiry", "fake", "duplicate product", "different batch", "inconsistent", "colour changed", "color changed", "smells different", "fungus", "mould", "mold"],
    anchor: ["quality", "batch"] },
  { key: "ingredients:concern", topic: "ingredients", title: "Ingredient concerns", need: "Transparent, clean ingredient list", severity: 50,
    strong: ["too many chemicals", "harsh chemicals", "contains paraben", "contains sulphate", "contains sulfate", "steroid", "not natural"],
    anchor: ["ingredients", "ingredient", "chemical", "chemicals", "natural", "paraben", "parabens", "sulphate", "sulphates", "sulfate", "sulfates", "minoxidil", "biotin"] },
];

export const POSITIVE = [
  "good", "great", "love", "loved", "loving", "like", "liked", "amazing", "awesome", "excellent", "nice", "works", "worked", "working well",
  "effective", "helpful", "helped", "helps", "happy", "satisfied", "recommend", "best", "improved", "improvement", "reduced", "better", "pleasant",
  "lightweight", "light", "smooth", "soft", "fresh", "quick", "fast", "affordable", "worth it", "gentle", "visible", "noticeable", "perfect",
  "fantastic", "superb", "impressed", "glowing", "thicker", "stronger", "regrowth", "convenient", "easy", "tasty", "yummy", "delicious", "enjoys", "loves",
];

export const NEGATIVE = [
  "bad", "worst", "poor", "hate", "hated", "disappointed", "disappointing", "terrible", "awful", "horrible", "useless", "waste", "pathetic",
  "expensive", "overpriced", "costly", "greasy", "oily", "sticky", "heavy", "residue", "harsh", "itchy", "rash", "irritation", "burning",
  "leak", "leaking", "leaked", "broken", "damaged", "late", "delayed", "slow", "confusing", "unclear", "difficult", "messy", "bitter", "dry",
  "never", "refund", "unavailable", "expired", "fake", "stinks", "pimples", "breakout", "problem", "issue", "issues", "complaint", "annoying",
  "not happy", "unhappy", "too strong", "too high", "too much", "too costly", "very strong", "regret", "worse", "fail", "failed", "stopped using", "side effect", "allergic", "rude", "frustrating", "weird",
];

export const NEGATORS = ["not", "no", "never", "don't", "dont", "didn't", "didnt", "doesn't", "doesnt", "isn't", "isnt", "wasn't", "wasnt", "hardly", "barely", "without", "nothing"];

export const INTENSIFIERS = [
  "very", "extremely", "really bad", "worst", "terrible", "horrible", "never again", "never buying", "never buy", "stopped using", "returned",
  "refund", "waste of money", "doctor", "dermatologist", "hospital", "severe", "badly", "unbearable", "painful",
];

export const CHURN = ["stopped using", "switched", "switching", "never buy", "never buying", "never again", "returned", "refund", "cancel", "cancelled", "won't buy", "will not buy", "moving to", "went back to"];

export const ASSUMPTION = ["i think", "i guess", "maybe", "probably", "might be", "may be", "heard that", "i heard", "seems like", "apparently", "i assume", "not sure if", "could be"];

export const SPAM = ["subscribe", "check out my", "giveaway", "dm me", "whatsapp me", "click the link", "use my code", "follow me", "promo code", "http://", "https://", "www."];

/** Need-based segment dimensions used for persona hypotheses. */
export const SEGMENTS: { key: string; title: string; topics: TopicKey[]; words: string[]; description: string; question: string }[] = [
  { key: "results", title: "Results-focused customers", topics: ["effectiveness"], words: [], description: "Mention visible outcomes and effectiveness more than anything else.", question: "Do these customers prioritise proven effectiveness over price?" },
  { key: "price", title: "Value-seeking customers", topics: ["price"], words: ["discount", "offer", "coupon", "cheaper", "budget"], description: "Weigh price, value for money and offers when deciding to buy or continue.", question: "Would a smaller trial pack or bundle change their purchase decision?" },
  { key: "sensory", title: "Sensory-sensitive customers", topics: ["texture", "fragrance", "taste"], words: [], description: "React strongly to texture, fragrance or taste during everyday use.", question: "Is the sensory experience a reason for discontinuing use?" },
  { key: "safety", title: "Safety and ingredient-conscious customers", topics: ["side_effects", "ingredients"], words: ["safe", "doctor", "dermatologist", "sensitive skin", "sensitive scalp"], description: "Focus on side effects, ingredients and whether the product is safe for them.", question: "What reassurance would these customers need before trying or continuing?" },
  { key: "convenience", title: "Convenience-focused customers", topics: ["delivery", "usability", "packaging", "availability", "support"], words: ["easy", "convenient", "quick", "routine"], description: "Care about how easy the product is to buy, receive, use and get help with.", question: "Which part of the purchase-to-use journey causes the most friction?" },
];

/** Solution library keyed by concept. Suggestions are starting points for validation, never conclusions. */
export const SOLUTIONS: Record<string, { ideas: string[]; concept: string; experiments: string[]; category: string; risks: string[] }> = {
  "effectiveness:no_results": { category: "Product education", ideas: ["Set realistic result timelines on pack and product page", "Add a progress-tracking guide (photo diary, week-by-week expectations)", "Follow up with customers at week 4 and week 8 to check correct use"], concept: "Guided results programme: product plus timeline-based check-ins and usage coaching", experiments: ["Interview customers who reported no results to check usage duration and method", "A/B test product-page copy with explicit timelines and measure return/complaint rate"], risks: ["The product may genuinely underperform for some users; education alone may not resolve it"] },
  "effectiveness:slow_results": { category: "Product education", ideas: ["Communicate expected timelines before purchase", "Offer a regimen subscription with milestone guidance"], concept: "Milestone-based regimen with clear expectations", experiments: ["Survey current users on expected vs actual time to results"], risks: ["Longer stated timelines could reduce conversion"] },
  "side_effects:irritation": { category: "Existing product improvement", ideas: ["Review formulation for common irritants with R&D", "Add patch-test instructions prominently", "Offer a sensitive-skin variant"], concept: "Sensitive-formula variant with patch-test guidance", experiments: ["Collect structured adverse-reaction reports and review with medical/R&D team", "Run a patch-test comprehension check on packaging"], risks: ["Safety signals need expert medical review before any communication"] },
  "side_effects:hairfall_increase": { category: "Product education", ideas: ["Explain shedding phases clearly at purchase and in onboarding", "Proactive check-in when shedding is expected"], concept: "Onboarding journey that sets expectations about early shedding", experiments: ["Interview customers who reported shedding about what they were told beforehand"], risks: ["Must not dismiss a genuine adverse effect as expected shedding"] },
  "side_effects:digestive": { category: "Existing product improvement", ideas: ["Review dosing guidance and timing (with food)", "Escalate reports to the medical team"], concept: "Gentler dosing guidance and format", experiments: ["Structured follow-up with affected customers on dosage and timing"], risks: ["Requires medical review"] },
  "texture:heavy_greasy": { category: "Existing product improvement", ideas: ["Investigate a lighter formulation", "Offer a non-greasy or leave-in alternative format", "Give guidance on quantity and application time to reduce residue"], concept: "Lightweight, quick-absorbing variant", experiments: ["Blind preference test of current vs lighter prototype", "Interview affected customers on usage amount and routine"], risks: ["Changing the base may affect efficacy or stability"] },
  "texture:hard_to_wash": { category: "Existing product improvement", ideas: ["Reformulate for easier rinse-off", "Recommend a compatible cleanser"], concept: "Easy-rinse formulation", experiments: ["Usage test measuring washes needed to remove product"], risks: ["Reformulation cost and timeline"] },
  "texture:dryness": { category: "Existing product improvement", ideas: ["Add hydrating ingredients or pair with a moisturiser", "Recommend a routine that offsets dryness"], concept: "Hydration-balanced variant or routine bundle", experiments: ["Interview users with dry skin/hair types about their routine"], risks: ["Dryness may come from other products in the routine"] },
  "fragrance:unpleasant": { category: "Existing product improvement", ideas: ["Test a milder or fragrance-free variant", "Describe the fragrance clearly on the product page"], concept: "Fragrance-free or mild-scent variant", experiments: ["Fragrance preference survey across segments (check for contradicting preferences first)"], risks: ["Some customers may prefer the current fragrance — check contradictions"] },
  "taste:unpleasant": { category: "Existing product improvement", ideas: ["Flavour reformulation trial", "Offer alternative formats (gummies, powders, flavours)"], concept: "New flavour or format variant", experiments: ["Taste test with target customers (and children, with parental consent where relevant)"], risks: ["Flavour changes may affect sugar content or cost"] },
  "price:too_expensive": { category: "Pricing and affordability", ideas: ["Introduce a smaller trial pack", "Bundle or subscription discount", "Communicate cost-per-day value"], concept: "Trial-size entry pack and value bundles", experiments: ["Price-sensitivity survey (Van Westendorp) with current and lapsed customers", "Test a trial-pack listing and measure conversion"], risks: ["Discounting may reduce margin and perceived quality"] },
  "packaging:leakage": { category: "Packaging innovation", ideas: ["Improve cap and seal design", "Add an induction seal and secondary bag", "Run transit drop tests"], concept: "Leak-proof, travel-safe packaging", experiments: ["Transit and drop testing of current vs improved closure", "Track leak complaints per 1,000 orders after change"], risks: ["Packaging cost increase"] },
  "packaging:dispenser": { category: "Packaging innovation", ideas: ["Source a more reliable pump/dropper", "Add a dose-measuring applicator"], concept: "Precision dispenser", experiments: ["Usability test of dispenser options"], risks: ["Supplier change lead times"] },
  "packaging:general": { category: "Packaging innovation", ideas: ["Review packaging durability and usability"], concept: "Packaging refresh", experiments: ["Packaging comprehension and handling test"], risks: ["Cost"] },
  "usability:instructions": { category: "Product education", ideas: ["Improve the instruction leaflet", "Add a step-by-step usage guide", "Create a product onboarding page", "QR-linked instructional video"], concept: "Guided usage onboarding (leaflet + QR video + reminder messages)", experiments: ["Packaging comprehension test", "Compare two instruction formats with new customers"], risks: ["Better instructions may not fix an underlying formulation issue"] },
  "usability:application": { category: "Existing product improvement", ideas: ["Simplify the routine or applicator", "Provide application demos"], concept: "Simplified application format", experiments: ["Observe customers applying the product (usability session)"], risks: ["Simplification may change efficacy"] },
  "delivery:late": { category: "Customer experience", ideas: ["Set accurate delivery estimates", "Proactive delay notifications", "Review courier partners by region"], concept: "Reliable delivery promise with proactive updates", experiments: ["Compare complaint rates across courier partners and regions"], risks: ["Logistics cost"] },
  "delivery:damaged": { category: "Customer experience", ideas: ["Improve protective packaging for transit", "Easy replacement flow for damaged deliveries"], concept: "Protective shipping + one-tap replacement", experiments: ["Track damage rate by courier and packaging type"], risks: ["Packaging waste and cost"] },
  "support:unresponsive": { category: "Customer experience", ideas: ["Set and publish support response-time targets", "Simplify refund/replacement flow", "Add order-status self-service"], concept: "Fast-response support with self-service refunds", experiments: ["Measure first-response time and resolution rate before/after"], risks: ["Staffing cost"] },
  "availability:out_of_stock": { category: "Customer retention", ideas: ["Back-in-stock alerts", "Improve demand forecasting for top SKUs"], concept: "Stock alerts and subscription reservations", experiments: ["Track lost sales from stock-outs"], risks: ["Inventory holding cost"] },
  "quality:concern": { category: "Existing product improvement", ideas: ["Investigate batch consistency with QA", "Add authenticity verification (QR/hologram)", "Show manufacturing and expiry dates clearly"], concept: "Authenticity and batch-traceability programme", experiments: ["QA review of reported batches", "Check whether complaints cluster by seller/marketplace"], risks: ["Requires QA investigation before any public statement"] },
  "ingredients:concern": { category: "Marketing communication", ideas: ["Explain ingredients and why they are used", "Publish safety information and certifications"], concept: "Transparent ingredient education", experiments: ["Survey on which ingredient claims customers trust"], risks: ["Claims require substantiation"] },
};

export const OPPORTUNITY_CATEGORIES = [
  "New product development", "Existing product improvement", "Packaging innovation", "Pricing and affordability", "Customer experience",
  "Marketing communication", "Product education", "Customer retention", "New customer segments",
];

export const OPPORTUNITY_STATUSES = [
  { key: "discovered", label: "Discovered", meaning: "Potential opportunity identified." },
  { key: "validation_needed", label: "Validation needed", meaning: "More customer or market evidence is required." },
  { key: "testing", label: "Testing", meaning: "A validation experiment is underway." },
  { key: "validated", label: "Validated", meaning: "The hypothesis has sufficient supporting validation." },
  { key: "rejected", label: "Rejected", meaning: "The opportunity was not supported or is not viable." },
];

export const DEFAULT_QUESTIONS = [
  "Which product do you currently use?",
  "Why did you choose this product?",
  "What problem were you trying to solve?",
  "What do you like about the product?",
  "What do you dislike about it?",
  "Have you experienced any issues?",
  "Have you considered switching to another product?",
  "What alternative products have you tried?",
  "What would you change about this product?",
  "What would make you continue using it?",
];

/** Root-cause hypotheses per topic. Always presented as unverified possibilities to investigate. */
export const ROOT_CAUSES: Partial<Record<TopicKey, string[]>> = {
  effectiveness: ["Customers may stop before the expected time to results", "Usage may differ from instructions (frequency, amount, duration)", "Expectations set by marketing may exceed typical outcomes", "The product may not suit some customers' underlying condition"],
  side_effects: ["An ingredient may not suit sensitive skin or scalp", "Customers may skip patch-testing or overuse the product", "Reactions may come from other products used alongside"],
  texture: ["The formulation base may be heavier than customers expect", "Customers may apply more than the recommended amount", "Usage timing (overnight vs before going out) may not fit routines"],
  fragrance: ["Fragrance preferences may differ between customer groups (check contradictions)", "Fragrance strength may vary between batches"],
  taste: ["The flavour may not suit the target age group", "Expectations from the product description may differ from the actual taste"],
  price: ["Value may be judged per pack rather than per day of use", "Competitors may offer smaller or cheaper entry options", "Results may not yet justify the price for these customers"],
  packaging: ["Closure or seal design may not withstand transit", "Packaging may not suit travel or daily handling"],
  usability: ["Instructions may be missing, too brief or hard to find", "The routine may have too many steps", "Customers may have different expectations of how the product is used"],
  delivery: ["Courier performance may vary by region or partner", "Delivery estimates may be over-optimistic"],
  support: ["Support capacity may not match order volume", "Refund and replacement processes may have too many steps"],
  availability: ["Demand forecasting may under-estimate popular SKUs"],
  quality: ["Batch consistency or storage conditions may vary", "Products bought from unauthorised sellers may not be genuine"],
  ingredients: ["Ingredient information may be unclear or hard to find", "Customers may hold concerns from third-party information"],
};
