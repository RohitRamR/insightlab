# Automatic review collection — plan

**Status (8 Dec 2026):** sync engine, Reddit, YouTube and feed-URL connectors, scheduler and UI are built (`lib/connectors/`, `/connectors`). The feed connector was tested live end to end. The Reddit and YouTube parsers were tested on sample payloads only. The "On hold" items below remain.

**Update (8 Dec 2026): App Store connector added** (`lib/connectors/appstore.ts`). It uses Apple's public customer-reviews RSS feed, the same request pattern as the open-source facundoolano/app-store-scraper, and needs no key. A live run for the Man Matters, BeBodywise and Little Joys iOS apps (India store) collected 1,198 reviews. Apple serves only the 500 most recent per app, and the feed sometimes returns an empty page mid-list, so the connector retries it.

**YouTube tested live (8 Dec 2026):** 784 comments from 61 review videos across the three brands. The brand terms now filter video titles rather than comments, because comments rarely repeat the brand name. 335 comments are Hinglish or Bengali: they are kept and flagged non-English, and the English lexicon does not analyse them.

**Scale-up and benchmark (8 Dec 2026):**
- App Store now also reads Apple's "most helpful" list.
- YouTube pages through up to 1,000 comments per video and can read a brand channel's most-viewed videos.
- Six competitors were added: Traya, Bold Care, OZiva, Plix, Gritzo and PediaSure.
- Totals: 5,839 Mosaic and 16,751 competitor records.
- The `/benchmark` page compares themes source by source. `lib/benchmark.ts` holds the keyword rules, which also read Hinglish.
- Competitor and channel connectors re-sync weekly, to stay within the 10,000-unit daily YouTube quota.

**Reddit:** "Max clients have been reached" on two accounts (8 Dec 2026). Reddit no longer allows self-service app creation; access needs an approved API registration.

**Checked and rejected (8 Dec 2026):**
- Google Play: robots.txt disallows `/store/getreviews` and `/_`, which are the endpoints google-play-scraper uses.
- Bluesky: the public search API returns 403.
- MouthShut: robots.txt is `Disallow: /`.
- Trustpilot: robots.txt disallows `/reviews/`.
- manmatters.com: its terms ban robots and scrapers.
- Hacker News: only 4 mentions.

Goal: reviews flow in on a schedule, no manual CSV uploads.

## Build first
1. **Sync engine**
   - New `connectors` table: id, project_id, type, config_json, product_id, source_id, schedule_hours, last_run_at, last_status, last_error, created_at.
   - Add `source_url` and `external_id` to `feedback_records`, in both SQLite and the Supabase migration. Show the source link on the evidence page.
   - Ingest through `importRows`. Repeat the `not_permitted` source check there, because today it only lives in the `importFeedback` action.
   - Each connector creates its source as `unverified`, with a link to the platform's terms.
   - Relevance filter: keep only text that contains the brand or product terms. Everything else goes to needs-review.
   - Flag non-English comments (Hindi/Hinglish), since the lexicon is English-only and would otherwise count them as "neutral".
2. **Connectors**
   - **Reddit:** app-only OAuth.
     - POST `https://www.reddit.com/api/v1/access_token`, basic auth with client_id:secret, body `grant_type=client_credentials`.
     - Call `https://oauth.reddit.com` with `Authorization: bearer`.
     - User-Agent format `platform:appid:version (by /u/name)`. Limit: 60 requests/minute.
     - Env: `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USERNAME`.
     - The /search and /comments params are unverified (reddit.com/dev/api could not be fetched); check them on a live call.
   - **YouTube:**
     - `search` (part=snippet, q, type=video) → `items[].id.videoId`.
     - `commentThreads` (part=snippet, videoId, maxResults ≤ 100, textFormat=plainText) → `items[].snippet.topLevelComment`.
     - A 403 with reason `commentsDisabled` means comments are off for that video: skip it.
     - Search quota cost is unclear in the docs; check it in the Cloud console.
     - Env: `YOUTUBE_API_KEY`. Never log request URLs, because the key is in the query string.
   - **Feed URL:** a JSON or CSV endpoint Mosaic controls, such as its own site's review app export or a licensed data provider. Optional auth header from env.
3. **Scheduler**
   - Start it from `instrumentation.ts` as a `globalThis` singleton, so dev reloads don't stack timers.
   - Skip a run if a sync or analysis is already in progress. Auto-run analysis after each sync.
   - Only runs while the server is up.
4. **UI:** a "Data Connectors" page with create form, Sync now, status, last error, a banner for missing credentials, and a "not yet run live" label.
5. **Test:** pure parsers against fixture payloads, plus a live feed-URL run on the scratch database.

## On hold
- **App Store Connect `customerReviews`** and **Google Play Developer API reviews**: these need Mosaic's own Apple and Google developer-account keys. Mosaic publishes the Man Matters app (1629846985) and the BeBodywise app (6446192851).
- **Amazon, Flipkart, Nykaa:** no confirmed public review API, and scraping breaks their terms, so they are not collected.
