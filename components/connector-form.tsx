"use client";

import { useState } from "react";
import { createConnector } from "@/lib/actions";

type Opt = { value: string; label: string };

function L({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}</label>;
}

export function ConnectorForm({ projectId, targets, ready }: { projectId: string; targets: Opt[]; ready: Record<string, boolean> }) {
  const [type, setType] = useState("reddit");
  return (
    <form action={createConnector} className="space-y-3 text-sm">
      <input type="hidden" name="project_id" value={projectId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <L label="Platform">
          <select name="type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="reddit">Reddit (official API){ready.reddit ? "" : " — credentials needed"}</option>
            <option value="youtube">YouTube comments (official API){ready.youtube ? "" : " — API key needed"}</option>
            <option value="appstore">Apple App Store reviews (public feed, no key)</option>
            <option value="feed">Review feed URL (your site / licensed provider)</option>
          </select>
        </L>
        <L label="Reviews are about">
          <select name="target" className="input" required defaultValue="">
            <option value="" disabled>Select product</option>
            {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </L>
        <L label="Name (optional)"><input name="name" className="input" placeholder="e.g. Reddit — Man Matters hair oil" /></L>
        <L label="Must mention (comma-separated)" hint="Records that mention none of these are kept but excluded from analysis as off-topic. For YouTube, the video title must mention one instead. Default: brand and product name.">
          <input name="terms" className="input" placeholder="man matters, hair oil" />
        </L>
      </div>

      {type === "reddit" && <div className="grid gap-3 rounded border border-line p-3 sm:grid-cols-2">
        <L label="Search query"><input name="query" className="input" required placeholder={'"man matters" hair'} /></L>
        <L label="Subreddits (optional, comma-separated)" hint="Leave empty to search all of Reddit."><input name="subreddits" className="input" placeholder="IndianSkincareAddicts, tressless" /></L>
        <L label="Posts per sync"><input name="max_posts" type="number" min={1} max={100} defaultValue={25} className="input" /></L>
        <L label="Time range"><select name="time_range" className="input" defaultValue="year"><option value="week">Past week</option><option value="month">Past month</option><option value="year">Past year</option><option value="all">All time</option></select></L>
        <label className="flex items-center gap-2"><input type="checkbox" name="include_comments" defaultChecked /> Also collect comments on matching posts</label>
      </div>}

      {type === "youtube" && <div className="grid gap-3 rounded border border-line p-3 sm:grid-cols-2">
        <L label="Search query (optional)"><input name="query" className="input" placeholder="man matters hair oil review" /></L>
        <L label="Specific video links (optional)" hint="One per line or comma-separated."><textarea name="video_ids" rows={2} className="input" /></L>
        <L label="Videos per sync"><input name="max_videos" type="number" min={1} max={50} defaultValue={10} className="input" /></L>
        <L label="Comments per video" hint="Up to 1,000; each 100 costs 1 quota unit."><input name="max_comments" type="number" min={1} max={1000} defaultValue={300} className="input" /></L>
        <L label="Brand channel ID (optional)" hint="Reads comments on that channel\u2019s most-viewed videos, e.g. UC…"><input name="channel_id" className="input" placeholder="UC…" /></L>
      </div>}

      {type === "appstore" && <div className="grid gap-3 rounded border border-line p-3 sm:grid-cols-2">
        <L label="App ids or App Store links" hint="Mosaic apps: Man Matters 1629846985 · BeBodywise 6446192851 · Little Joys 1662152873"><textarea name="app_ids" rows={2} className="input" required placeholder="1629846985" /></L>
        <L label="Country store" hint="Two-letter code; Mosaic's customers are in India (in)."><input name="country" className="input" defaultValue="in" maxLength={2} /></L>
        <L label="Pages per sync (50 reviews each, max 10)"><input name="pages" type="number" min={1} max={10} defaultValue={10} className="input" /></L>
        <p className="text-xs text-muted sm:col-span-2">Apple only serves the 500 most recent reviews per app and country. Daily syncs keep adding new ones; earlier reviews are never collected twice.</p>
      </div>}

      {type === "feed" && <div className="grid gap-3 rounded border border-line p-3 sm:grid-cols-2">
        <L label="Feed URL"><input name="url" type="url" className="input" required placeholder="https://…/reviews.json" /></L>
        <L label="Format"><select name="format" className="input"><option value="json">JSON</option><option value="csv">CSV</option></select></L>
        <L label="Path to the list of reviews (JSON)" hint="Dotted path, e.g. data.reviews. Empty if the file is a list."><input name="items_path" className="input" /></L>
        <L label="Token environment variable (optional)" hint="The NAME of a server env variable holding a bearer token — never paste the token here."><input name="token_env" className="input" placeholder="REVIEWS_FEED_TOKEN" /></L>
        <L label="Review text field *"><input name="f_text" className="input" required placeholder="body" /></L>
        <L label="Review ID field"><input name="f_id" className="input" placeholder="id" /></L>
        <L label="Date field"><input name="f_date" className="input" placeholder="created_at" /></L>
        <L label="Rating field (0–5)"><input name="f_rating" className="input" placeholder="rating" /></L>
        <L label="Customer/author field (pseudonymised)"><input name="f_author" className="input" placeholder="reviewer.id" /></L>
        <L label="Link field"><input name="f_url" className="input" placeholder="url" /></L>
      </div>}

      <div className="grid gap-3 sm:grid-cols-2">
        <L label="Collect automatically every"><select name="schedule_hours" className="input" defaultValue="24"><option value="6">6 hours</option><option value="12">12 hours</option><option value="24">day</option><option value="168">week</option><option value="0">never (manual only)</option></select></L>
        <label className="mt-6 flex items-center gap-2"><input type="checkbox" name="auto_analyse" defaultChecked /> Run analysis after each sync with new records</label>
      </div>
      <button className="btn-primary">Add connector</button>
    </form>
  );
}
