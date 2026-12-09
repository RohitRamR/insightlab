# InsightLab — customer research workspace

An evidence-first research tool I built to **find a real problem worth solving** before building anything, for the Mosaic Wellness Fellowship Builder Challenge. It collects public customer feedback, tags it, groups it into problems, ranks opportunities, and links every insight back to the records behind it.

It's the research half of a two-part project:

| | What it is | Repo |
|---|---|---|
| **InsightLab** (this repo) | Internal tool: collects and analyses feedback to find and rank problems | here |
| **OnTrack** | The consumer app built from what InsightLab found: a hair-treatment companion | [RohitRamR/ontrack](https://github.com/RohitRamR/ontrack) |

An independent student project, not affiliated with or endorsed by Mosaic Wellness or its brands (Man Matters, Be Bodywise, Little Joys).

> **No collected data is in this repository.** The SQLite database with collected reviews and comments (`data/*.db`) and all credentials (`.env.local`) are git-ignored. To try the tool, load the clearly-labelled **synthetic** sample data (see below) or connect your own permitted sources.

## Why it exists, and what it found

The challenge asks for a problem that real customers have. Instead of guessing, I:

1. **Collected** public feedback through official APIs and feeds only: Apple App Store reviews (Apple's public review feed) and YouTube comments (YouTube Data API). Sources whose terms or robots.txt forbid scraping were checked and rejected: Amazon, Flipkart, Nykaa, Google Play, Trustpilot, MouthShut and the brand's own site. Reddit needs an approved API registration, which I didn't have.
2. **Analysed** it with a local, rule-based classifier written for English and Hinglish wellness feedback (`lib/analysis/lexicon.ts`). In my run, **all 22,590 analyses used this local classifier, not an LLM.** (Separately, Claude read about 700 public comments to label them for ML Lab, at my request; see ML Lab below.) Claude is available as an option, but it's switched off unless an analyst enables it and confirms the right to send the data.
3. **Benchmarked** the Mosaic brands against six competitors (Traya, Bold Care, OZiva, Plix, Gritzo, PediaSure): about 5,800 Mosaic records and 16,700 competitor records, compared theme by theme with denominators shown (`/benchmark`).
4. **Grouped** records into problem clusters, each linked to its evidence, and **scored** opportunities:

   `Opportunity = 0.30·Frequency + 0.25·Severity + 0.20·Impact + 0.15·Market + 0.10·Confidence` (`lib/scoring.ts`)

The highest-ranked opportunities were *result expectations* (people don't know how long treatment takes or whether it's working), *delivery alerts*, and *a treatment companion that answers people's questions* (a cluster of 52 records with unanswered questions about safety, timelines, usage and stopping). **OnTrack** combines the first and the third. These are signals from a public sample, not market prevalence. They were then checked against direct customer interviews, which are documented separately in Part 1 and not stored here.

## What's inside

| Area | Pages | What it does |
|---|---|---|
| Collect | Connectors, Customer Voice → Import | Scheduled collection from App Store, YouTube, Reddit (official API) or an owned feed URL; CSV/Excel import with column mapping, validation and duplicate detection |
| Understand | Dashboard, Evidence, Search, Trends | Sentiment (including mixed), aspect sentiment, needs and emerging themes; every chart links to its records |
| Decide | Problems, Opportunities, Solution Lab | Review, merge or split problem clusters; scored opportunities with a validation experiment each; solution drafts stated as hypotheses |
| Compare | Brands, Products, Competitors, Benchmark | The brand's themes against competitors', source by source |
| People | Customer Research, Personas | Consented interviews (only "consent given" is analysed); personas labelled as inferred |
| Share | Reports | Eight report types with methodology, data cut-off and limitations; PDF, CSV or Excel; no names or contact details |

**Stack:** Next.js 16, React 19, Tailwind v4, TypeScript, SQLite via Node's built-in `node:sqlite`, Recharts, and the optional `@anthropic-ai/sdk`. A Supabase/Postgres schema with row-level security is in `supabase/migrations/` for multi-user use.

## Run locally

Requires Node.js 22.5+ (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev      # http://localhost:3000
```

Data is stored in `data/insightlab.db` (SQLite, git-ignored). Delete that file to start over.
Set `INSIGHTLAB_DB_PATH` to put it elsewhere.

### Try it with sample data

Settings → **Load synthetic sample data** creates a clearly-flagged fictional brand, products, a competitor and ~54
invented feedback rows. Every page shows a banner while it is loaded, reports carry a watermark, and
Settings → **Remove all synthetic sample data** deletes it completely. It is never real customer research.

### Real data workflow

1. **Projects** — create a research project with a research question and add products.
2. **Settings → Data sources** — register each source with its permission status and whether AI processing is allowed.
3. **Customer Voice → Import** — CSV or Excel, column mapping, preview, validation, duplicate detection.
   Template: `public/samples/feedback-template.csv`.
4. **Customer Research** — record consented interviews (questionnaire or transcript upload). Only interviews with consent “given” are analysed.
5. **Run analysis** — sentiment (incl. mixed), aspect sentiment, needs, problem clustering, emerging trends, personas.
6. Review and approve/edit/split/merge/reject problems; create opportunities; generate recommendations in the Solution Lab.
7. **Reports** — eight report types, exported as PDF (print), CSV or Excel.

## Automatic review collection (Data Connectors)

**Data Connectors** collects reviews on a schedule, with no file uploads. New records go through the same duplicate check, validation and analysis as imports, and analysis runs automatically after each sync.

- **Reddit:** posts and comments matching a search, optionally limited to chosen subreddits. Uses the official OAuth API and needs `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` and `REDDIT_USERNAME`.
- **YouTube:** public comments on videos that match a search, or on specific video links. Uses the official Data API v3 and needs `YOUTUBE_API_KEY`.
- **Review feed URL:** a JSON or CSV URL that Mosaic owns or licenses, such as your website's review-app export. You map the fields in the form. A token can be read from a named environment variable.

Put credentials in `.env.local` (see `.env.example`) and restart the app. Keys stay on the server and are never shown, stored or logged.

Each collected record keeps a link to the original and a pseudonymised author. Records that don't mention the brand or product terms, or that don't look like English (the local classifier is English-only), are kept but excluded from analysis until an analyst includes them.

**Limits:**
- Collection runs only while the app is running, with a check every 10 minutes.
- The Reddit and YouTube connectors have been tested on sample API responses, not on live calls, because no credentials were available.
- Amazon, Flipkart and Nykaa are not collected: they have no public review API and their terms prohibit scraping.
- Apple App Store reviews are collected from Apple's public review feed with no key (Data Connectors → "Apple App Store reviews"). Mosaic's iOS apps: Man Matters 1629846985, BeBodywise 6446192851, Little Joys 1662152873. Google Play reviews need Mosaic's Play Console access.

## Analysis providers

- **Local heuristic (default)** — a rule-based aspect classifier (`lib/analysis/lexicon.ts`, `classify.ts`). Runs entirely on this machine. Good for clear, explicit feedback; misses sarcasm and unusual wording.
- **Claude (optional)** — better classification and recommendation drafting. Feedback text (never customer IDs) is sent to Anthropic, so it is enabled only when **both**:
  1. the server has credentials — sign in with `ant auth login` (or set `ANTHROPIC_API_KEY` in `.env.local`), and
  2. an analyst selects Claude in **Settings → AI provider** and confirms Mosaic has the right to send the data.

  Sources with “Allow processing by an external AI provider” turned off always use the local classifier.
  Model defaults to `claude-opus-5-5`; override with `INSIGHTLAB_CLAUDE_MODEL`.

## ML Lab (machine learning)

**ML Lab** (sidebar) trains a local text classifier and measures it against the keyword rules on a frozen random test set.

**Current result (run #2).** The labels were assigned by Claude, an AI annotator, not a human. Treat these figures as agreement with Claude's judgement, not human-verified accuracy. There were 500 training labels (128 of them complaints) and 200 test labels.

| Label (test positives) | Keyword rules F1 | ML F1 | Verdict (95% CI of the F1 difference) |
|---|---|---|---|
| Relevant feedback (131/200) | 73% | **86%** | ML better (+6 to +20 pts) |
| Asks a question (37/200) | 41% | **70%** | ML better (+13 to +45 pts) |
| Reports a problem (21/200) | 68% | 63% | No clear difference (−24 to +12 pts) |

What changed since run #1, and what it means:
- **Complaints:** 88 complaint-heavy training labels were added, and the model can now also use the keyword rules' verdicts, star rating and sentiment as inputs (the hybrid). Cross-validation on training data chose the hybrid for all three labels.
- **Result:** complaint detection rose from 30% to 63%. It is now level with the rules, not better: with only 21 test complaints, the interval is wide.
- **Questions:** ML still finds about twice as many as the rules. Most are Hinglish safety and usage questions such as "koi side effect hai kya".
- **The test set has now been scored twice**, after run #1 and run #2. The test set was not used to make the changes between the runs, which came from more training data and a cross-validated feature choice. Even so, a second look carries a small optimism risk. To settle it, a human should relabel the test set in `/ml/label`, or a fresh test set should be drawn.
- **Pipeline:** the existing analysis is unchanged, and ML predictions are stored separately.

How it works:
- **Labels:** three yes/no labels per comment: relevant, question, problem. The labelling screen hides the rules' answer. Keys: 1/2/3 toggle a label, Enter saves, S skips, U undoes. Each label records who made it, a human or Claude.
- **Evaluation:**
  - The test set is 200 de-duplicated Mosaic records, drawn at random once and frozen.
  - Training never sees a test record or any comment with the same text.
  - Regularisation is chosen by 5-fold cross-validation on the training labels. The threshold is tuned on the randomly picked training rows.
  - Precision, recall and F1 are shown with raw counts and a 95% bootstrap interval.
- **Model:** hashed word and character n-grams with TF-IDF, which copes with Hinglish spelling variants. Optionally it also takes the keyword rules' verdicts and theme hits, the star rating and the lexicon sentiment as inputs (hybrid); cross-validation on training data picks the version for each label. One class-balanced logistic regression per label, in dependency-free TypeScript (`lib/ml/`).
- **Active learning:** after random picks, the next comments rotate between ones the model is unsure about, likely rare cases, rule-flagged comments (training only) and random ones.
- **Privacy:** labels, the model and predictions live only in the git-ignored SQLite database. The app sends no text anywhere. Claude read the public review and comment texts only to label them, at the analyst's request.

## Comment Copilot

**Comment Copilot** (sidebar) finds customer questions in Mosaic's own comments and reviews and groups them by what is asked. Each group has a draft reply for the team to review.

- **Finding questions:** it uses the ML Lab model when one has been trained, and the keyword rules otherwise.
- **Groups:** safety and suitability, how to use, how long, stopping, "is this normal", which product, and other.
- **Drafts are deliberately general.** Commenters often mention a health condition in public, so a reply never tells someone whether they personally can take a product. It points them to the product's QR label check in OnTrack (`https://ontrack-rho.vercel.app/check/<product>`) or to a doctor.
- **The medical content lives only in OnTrack's checker,** so the two can't drift apart.
- **Current run:** 676 Mosaic questions. 71 of them name a product the checker covers. The rest get a "check the label and ask a doctor" draft.
- **Limits:**
  - Nothing is ever posted.
  - Reply threads aren't collected, so some questions may already have an answer.
  - Counts come from a model trained on AI-made labels.

## Research rules built into the product

- Original feedback is stored verbatim and never edited; analyst corrections are stored separately and survive re-analysis.
- Every percentage is shown with its denominator; frequency means “in this sample”, not market prevalence.
- AI output (classifications, personas, recommendations) is visibly labelled and kept separate from evidence; direct interviews are distinguished from public feedback.
- Problems explain why they were grouped and link to every supporting record. Recommendations state expected benefits as hypotheses.
- Competitor comparisons show “Evidence needed” when evidence is thin; competitor prices require a source and date.
- Reports carry a data cut-off, methodology, limitations, and exclude customer names/contact details.

## Hosted demo (read-only, public)

- **Live:** https://insightlab-nine.vercel.app. It is public. It shows real public YouTube comments and App Store reviews, with commenters shown only as random codes. An optional password gate (`INSIGHTLAB_PASSWORD`) is available but currently off.
- **What it is:** a snapshot of the research database (`data/insightlab-demo.db`, git-ignored), bundled with the deployment and opened read-only. Changes, syncs and training are switched off; a banner says so.
- **To deploy:**
  1. Refresh the snapshot with `sqlite3 data/insightlab.db "VACUUM INTO 'data/insightlab-demo.db'"`.
  2. Then run `sqlite3 data/insightlab-demo.db "PRAGMA journal_mode=DELETE"`.
  3. Then run `npx vercel deploy --prod` from this folder.
- **Why not deploy on push:** auto-deploys from GitHub are off, because the repository doesn't contain the database.
- **Settings:** `INSIGHTLAB_READONLY=1` turns on read-only mode, and `INSIGHTLAB_PASSWORD`, if set, turns on a password gate checked in `proxy.ts`. Locally neither is set, and the app works as before.
- **Data freshness:** YouTube's API policies limit how long stored comment data may be kept without refreshing. Re-sync or remove the demo after the review period.

## Moving to Supabase (multi-user)

`supabase/migrations/0001_init.sql` creates the same tables in Postgres with workspace membership, roles
(admin / researcher / analyst / viewer), row-level security on every table and a pgvector column for semantic search.
Local mode has **no login or role checks** — it is intended for a single analyst on their own machine.
Swapping the data layer (`lib/db.ts`) to Supabase and adding Supabase Auth is the next step before sharing it.

## Scripts

`npm run dev` · `npm run build` · `npm start` · `npm run lint`
