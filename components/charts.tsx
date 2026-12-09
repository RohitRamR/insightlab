"use client";

import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const C = { positive: "#2f7d57", negative: "#b42318", mixed: "#a86412", neutral: "#8a92a6", primary: "#2456d6", line: "#e3e6ec", ink: "#5b6478" };
const axis = { fontSize: 11, fill: C.ink };

export function SentimentByGroup({ data }: { data: { name: string; positive: number; negative: number; mixed: number; neutral: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(140, data.length * 44 + 50)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} stroke={C.line} />
        <XAxis type="number" tick={axis} allowDecimals={false} />
        <YAxis type="category" dataKey="name" tick={axis} width={130} />
        <Tooltip cursor={{ fill: "#f1f3f6" }} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        {(["positive", "mixed", "neutral", "negative"] as const).map((k) => <Bar key={k} dataKey={k} stackId="s" fill={C[k]} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function VolumeTrend({ data }: { data: { month: string; total: number; negative: number; share: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.line} />
        <XAxis dataKey="month" tick={axis} />
        <YAxis yAxisId="l" tick={axis} allowDecimals={false} />
        <YAxis yAxisId="r" orientation="right" tick={axis} unit="%" domain={[0, 100]} />
        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6 }} formatter={(v, name) => (name === "Negative share" ? [`${v}%`, name] : [v, name])} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar yAxisId="l" dataKey="total" name="Records analysed" fill="#c9d6f7" isAnimationActive={false} />
        <Bar yAxisId="l" dataKey="negative" name="Negative records" fill={C.negative} isAnimationActive={false} />
        <Line yAxisId="r" dataKey="share" name="Negative share" stroke={C.ink} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function ProblemTrend({ data }: { data: { month: string; mentions: number; total: number }[] }) {
  const d = data.map((x) => ({ ...x, rate: x.total ? Math.round((1000 * x.mentions) / x.total) / 10 : 0 }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <ComposedChart data={d} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={C.line} />
        <XAxis dataKey="month" tick={axis} />
        <YAxis yAxisId="l" tick={axis} allowDecimals={false} />
        <YAxis yAxisId="r" orientation="right" tick={axis} unit="%" />
        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6 }} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar yAxisId="l" dataKey="total" name="All records that month" fill="#e3e6ec" isAnimationActive={false} />
        <Bar yAxisId="l" dataKey="mentions" name="Mentions of this problem" fill={C.primary} isAnimationActive={false} />
        <Line yAxisId="r" dataKey="rate" name="Share of records (%)" stroke={C.negative} strokeWidth={2} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function PriorityMatrix({ data }: { data: { id: string; title: string; impact: number; effort: number; score: number }[] }) {
  // Impact (score) vs implementation difficulty — rendered as a simple 2x2 grid for readability.
  const cells: Record<string, typeof data> = { "hi-lo": [], "hi-hi": [], "lo-lo": [], "lo-hi": [] };
  for (const d of data) cells[`${d.impact >= 50 ? "hi" : "lo"}-${d.effort >= 50 ? "hi" : "lo"}`].push(d);
  const box = (k: string, title: string, hint: string) => (
    <div className="min-h-28 rounded-md border border-line bg-surface p-2.5">
      <div className="text-xs font-semibold text-ink">{title}</div>
      <div className="mb-1.5 text-[11px] text-faint">{hint}</div>
      <ul className="space-y-1">
        {cells[k].map((d) => <li key={d.id}><a href={`/opportunities/${d.id}`} className="block truncate text-xs text-primary hover:underline">{d.score} · {d.title}</a></li>)}
        {!cells[k].length && <li className="text-xs text-faint">None</li>}
      </ul>
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      {box("hi-lo", "Quick wins", "Higher score · lower difficulty")}
      {box("hi-hi", "Strategic bets", "Higher score · higher difficulty")}
      {box("lo-lo", "Fill-ins", "Lower score · lower difficulty")}
      {box("lo-hi", "Reconsider", "Lower score · higher difficulty")}
    </div>
  );
}
