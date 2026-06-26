// Pure helpers for turning GitHub contributor-stats data into chart-ready values.

export const PALETTE = [
  "#0969da", "#cf222e", "#1a7f37", "#9a6700", "#8250df", "#bf3989", "#0a7ea4",
  "#bc4c00", "#3fb950", "#d29922", "#6e7781", "#a371f7", "#54aeff", "#ff8182",
  "#56d364", "#e3b341", "#db61a2", "#79c0ff", "#ffa657", "#7ee787",
];
export const colorFor = (i) => PALETTE[i % PALETTE.length];

export const HEAT_COLORS = ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"];

export const fmt = (n) => (n ?? 0).toLocaleString("en-US");

export const METRICS = [
  { value: "commits", label: "Commits", noun: "commits" },
  { value: "additions", label: "Lines added", noun: "lines added" },
  { value: "deletions", label: "Lines removed", noun: "lines removed" },
  { value: "churn", label: "Total churn (added + removed)", noun: "lines changed" },
  { value: "net", label: "Net lines (added − removed)", noun: "net lines" },
];
export const nounFor = (m) => (METRICS.find((x) => x.value === m) || {}).noun || m;

export function metricValue(week, metric) {
  switch (metric) {
    case "additions": return week.a;
    case "deletions": return week.d;
    case "churn": return week.a + week.d;
    case "net": return week.a - week.d;
    default: return week.c;
  }
}

export const contributorTotal = (c, metric) =>
  c.weeks.reduce((s, w) => s + metricValue(w, metric), 0);

export function rankedContributors(stats, metric, topN) {
  const arr = stats
    .map((c) => ({
      login: c.author.login,
      avatar: c.author.avatar_url,
      value: Math.max(0, contributorTotal(c, metric)),
      raw: c,
    }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);
  if (!topN || arr.length <= topN) return { items: arr, others: 0 };
  const others = arr.slice(topN).reduce((s, c) => s + c.value, 0);
  return { items: arr.slice(0, topN), others };
}

export function weekOfYear(d) {
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - start) / (7 * 86400000)) + 1;
}
