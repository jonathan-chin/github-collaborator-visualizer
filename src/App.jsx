import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Container, Box, Stack, Typography, TextField, Button, Card, CardContent,
  Tabs, Tab, Select, MenuItem, FormControl, InputLabel, Table, TableHead,
  TableBody, TableRow, TableCell, TableSortLabel, Avatar, Alert, CircularProgress,
  Link, Tooltip, Divider, AppBar, Toolbar, TableContainer, ToggleButton, ToggleButtonGroup,
} from "@mui/material";
import Chart from "chart.js/auto";
import { TreemapController, TreemapElement } from "chartjs-chart-treemap";
import { parseRepo, makeApi, getRepoMeta, getContributorStats, getStatsArray } from "./lib/github.js";
import {
  colorFor, HEAT_COLORS, fmt, METRICS, nounFor,
  contributorTotal, rankedContributors, weekOfYear,
} from "./lib/metrics.js";

Chart.register(TreemapController, TreemapElement);

const DEFAULT_REPO = "https://github.com/share-meals/sma-v4";

// ---------------- Chart wrapper ----------------
function ChartCanvas({ build, deps, height = 460 }) {
  const canvasRef = useRef(null);
  const instRef = useRef(null);
  useEffect(() => {
    if (!canvasRef.current) return;
    instRef.current = new Chart(canvasRef.current, build());
    return () => {
      if (instRef.current) instRef.current.destroy();
    };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Box sx={{ position: "relative", height }}>
      <canvas ref={canvasRef} />
    </Box>
  );
}

// ---------------- Views ----------------
function PieView({ stats, metric }) {
  const build = () => {
    const { items, others } = rankedContributors(stats, metric, 12);
    const labels = items.map((i) => i.login);
    const data = items.map((i) => i.value);
    const colors = items.map((_, i) => colorFor(i));
    if (others > 0) {
      labels.push("Others");
      data.push(others);
      colors.push("#c9d1d9");
    }
    return {
      type: "doughnut",
      data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 1, borderColor: "#fff" }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "right", labels: { boxWidth: 12, font: { size: 12 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const total = data.reduce((a, b) => a + b, 0);
                const pct = total ? ((ctx.parsed / total) * 100).toFixed(1) : 0;
                return ` ${ctx.label}: ${fmt(ctx.parsed)} (${pct}%)`;
              },
            },
          },
        },
      },
    };
  };
  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Each slice is one contributor's {nounFor(metric)}. Top 12 shown individually; the rest grouped as “Others”.
      </Typography>
      <ChartCanvas build={build} deps={[stats, metric]} />
    </Box>
  );
}

// Repo-wide commit activity. "Per day" uses GitHub's commit_activity endpoint
// (daily totals for the last ~year); "Per hour" uses punch_card (commits by hour
// of day, aggregated across all history). Both are commit counts, all contributors.
function OverTimeView({ commitActivity, punchCard }) {
  const [gran, setGran] = useState("day");

  const build = () => {
    if (gran === "day") {
      // flatten weeks × 7 days into a daily series (week timestamp = Sunday 00:00 UTC)
      const points = [];
      (commitActivity || []).forEach((wk) => {
        (wk.days || []).forEach((count, i) => {
          points.push({ t: (wk.week + i * 86400) * 1000, v: count });
        });
      });
      points.sort((a, b) => a.t - b.t);
      const labels = points.map((p) => new Date(p.t).toISOString().slice(0, 10));
      const data = points.map((p) => p.v);
      return {
        type: "bar",
        data: {
          labels,
          datasets: [
            { label: "Commits", data, backgroundColor: "#0969da", borderWidth: 0, barPercentage: 1, categoryPercentage: 1 },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => ` ${fmt(c.parsed.y)} commits` } },
          },
          scales: {
            x: { ticks: { maxTicksLimit: 12, font: { size: 11 } }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { precision: 0 } },
          },
        },
      };
    }
    // per hour: sum punch_card commits across all days-of-week, per hour 0–23
    const byHour = new Array(24).fill(0);
    (punchCard || []).forEach(([, h, c]) => {
      byHour[h] += c;
    });
    const labels = byHour.map((_, h) => String(h).padStart(2, "0"));
    return {
      type: "bar",
      data: { labels, datasets: [{ label: "Commits", data: byHour, backgroundColor: "#0969da", borderWidth: 0 }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { title: (t) => `${t[0].label}:00`, label: (c) => ` ${fmt(c.parsed.y)} commits` } },
        },
        scales: {
          x: { grid: { display: false }, title: { display: true, text: "Hour of day (UTC)" } },
          y: { beginAtZero: true, ticks: { precision: 0 } },
        },
      },
    };
  };

  const hasData = gran === "day" ? commitActivity && commitActivity.length > 0 : punchCard && punchCard.length > 0;

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
        <Typography variant="body2" color="text.secondary">
          {gran === "day"
            ? "Commits per day across the whole repo (last ~year)."
            : "Commits by hour of day (UTC), aggregated across all history."}
        </Typography>
        <ToggleButtonGroup size="small" exclusive value={gran} onChange={(e, v) => v && setGran(v)}>
          <ToggleButton value="day">Per day</ToggleButton>
          <ToggleButton value="hour">Per hour</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      {hasData ? (
        <ChartCanvas build={build} deps={[gran, commitActivity, punchCard]} />
      ) : (
        <Typography color="text.secondary">No activity data available for this view.</Typography>
      )}
    </Box>
  );
}

function TreeView({ stats, metric }) {
  const build = () => {
    const { items } = rankedContributors(stats, metric, 30);
    const tree = items.map((it, i) => ({ login: it.login, value: it.value, _i: i }));
    return {
      type: "treemap",
      data: {
        datasets: [
          {
            tree,
            key: "value",
            borderWidth: 1,
            borderColor: "#fff",
            spacing: 1,
            backgroundColor: (ctx) => (ctx.type === "data" ? colorFor(ctx.raw._data._i) : "transparent"),
            labels: {
              display: true,
              color: "#fff",
              font: { size: 12, weight: "600" },
              overflow: "hidden",
              formatter: (ctx) => [ctx.raw._data.login, fmt(ctx.raw._data.value)],
            },
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (its) => its[0].raw._data.login,
              label: (ctx) => ` ${fmt(ctx.raw._data.value)} ${nounFor(metric)}`,
            },
          },
        },
      },
    };
  };
  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Box area is proportional to {nounFor(metric)}.
      </Typography>
      <ChartCanvas build={build} deps={[stats, metric]} />
    </Box>
  );
}

function HeatView({ stats, weeks }) {
  const { years, max } = useMemo(() => {
    const byWeek = new Map();
    stats.forEach((c) => c.weeks.forEach((w) => byWeek.set(w.w, (byWeek.get(w.w) || 0) + w.a + w.d)));
    const max = Math.max(1, ...byWeek.values());
    const years = new Map();
    weeks.forEach((w) => {
      const d = new Date(w * 1000);
      const yr = d.getUTCFullYear();
      const woy = weekOfYear(d);
      if (!years.has(yr)) years.set(yr, new Map());
      years.get(yr).set(woy, (years.get(yr).get(woy) || 0) + (byWeek.get(w) || 0));
    });
    return { years, max };
  }, [stats, weeks]);

  const level = (v) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const sortedYears = [...years.keys()].sort();

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Weekly total churn (lines added + removed) across the whole repo. Darker = busier week.
      </Typography>
      <Box sx={{ overflowX: "auto", pb: 1 }}>
        {sortedYears.map((yr) => {
          const rowMap = years.get(yr);
          return (
            <Stack key={yr} direction="row" alignItems="center" spacing={1.25} sx={{ mb: 0.75 }}>
              <Typography variant="caption" sx={{ width: 42, color: "text.secondary", fontWeight: 600 }}>
                {yr}
              </Typography>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(53, 12px)", gap: "3px" }}>
                {Array.from({ length: 53 }, (_, k) => {
                  const wk = k + 1;
                  const v = rowMap.get(wk) || 0;
                  return (
                    <Tooltip key={wk} title={`${yr} · week ${wk}: ${fmt(v)} lines changed`} arrow disableInteractive>
                      <Box sx={{ width: 12, height: 12, borderRadius: "2px", bgcolor: HEAT_COLORS[level(v)] }} />
                    </Tooltip>
                  );
                })}
              </Box>
            </Stack>
          );
        })}
      </Box>
      <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 1.5 }}>
        <Typography variant="caption" color="text.secondary">Less</Typography>
        {HEAT_COLORS.map((c, i) => (
          <Box key={i} sx={{ width: 11, height: 11, borderRadius: "2px", bgcolor: c }} />
        ))}
        <Typography variant="caption" color="text.secondary">More</Typography>
      </Stack>
    </Box>
  );
}

function TableView({ stats }) {
  const [sort, setSort] = useState({ key: "commits", dir: "desc" });
  const rows = useMemo(
    () =>
      stats.map((c) => ({
        login: c.author.login,
        avatar: c.author.avatar_url,
        commits: contributorTotal(c, "commits"),
        additions: contributorTotal(c, "additions"),
        deletions: contributorTotal(c, "deletions"),
        churn: contributorTotal(c, "churn"),
        net: contributorTotal(c, "net"),
      })),
    [stats]
  );

  const sorted = useMemo(() => {
    const f = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) =>
      sort.key === "login" ? a.login.localeCompare(b.login) * f : (a[sort.key] - b[sort.key]) * f
    );
  }, [rows, sort]);

  const cols = [
    { key: "login", label: "Contributor", align: "left" },
    { key: "commits", label: "Commits", align: "right" },
    { key: "additions", label: "Added", align: "right" },
    { key: "deletions", label: "Removed", align: "right" },
    { key: "churn", label: "Churn", align: "right" },
    { key: "net", label: "Net", align: "right" },
  ];
  const onSort = (k) =>
    setSort((s) =>
      s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "login" ? "asc" : "desc" }
    );

  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            {cols.map((c) => (
              <TableCell key={c.key} align={c.align} sortDirection={sort.key === c.key ? sort.dir : false}>
                <TableSortLabel
                  active={sort.key === c.key}
                  direction={sort.key === c.key ? sort.dir : "asc"}
                  onClick={() => onSort(c.key)}
                >
                  {c.label}
                </TableSortLabel>
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {sorted.map((r) => (
            <TableRow key={r.login} hover>
              <TableCell>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Avatar src={r.avatar + "&s=44"} sx={{ width: 24, height: 24 }} />
                  <span>{r.login}</span>
                </Stack>
              </TableCell>
              <TableCell align="right">{fmt(r.commits)}</TableCell>
              <TableCell align="right">{fmt(r.additions)}</TableCell>
              <TableCell align="right">{fmt(r.deletions)}</TableCell>
              <TableCell align="right">{fmt(r.churn)}</TableCell>
              <TableCell align="right">{fmt(r.net)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function MetaStat({ value, label }) {
  return (
    <Box sx={{ textAlign: "center" }}>
      <Typography variant="h6" sx={{ lineHeight: 1.1 }}>{value}</Typography>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Box>
  );
}

// ---------------- App ----------------
export default function App() {
  const [repoUrl, setRepoUrl] = useState("");
  const [token, setToken] = useState(() => localStorage.getItem("gh_token") || "");
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null); // { meta, stats, weeks, totals }
  const [metric, setMetric] = useState("commits");
  const [tab, setTab] = useState("pie");

  // filters
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [contributorFilter, setContributorFilter] = useState("all");

  useEffect(() => {
    localStorage.setItem("gh_token", token);
  }, [token]);

  async function run(urlOverride) {
    const parsed = parseRepo(urlOverride != null ? urlOverride : repoUrl);
    if (!parsed) {
      setStatus({ kind: "error", text: "Enter a repo like share-meals/sma-v4 or a full GitHub URL." });
      return;
    }
    setLoading(true);
    setData(null);
    setStartDate("");
    setEndDate("");
    setContributorFilter("all");
    setStatus({ kind: "info", text: `Loading ${parsed.owner}/${parsed.repo}…` });
    const api = makeApi(token.trim());
    try {
      const [meta, statsRaw, commitActivity, punchCard] = await Promise.all([
        getRepoMeta(api, parsed.owner, parsed.repo),
        getContributorStats(api, parsed.owner, parsed.repo, (n) =>
          setStatus({
            kind: "info",
            text: `GitHub is computing statistics (first request can take a moment)… retry ${n}`,
          })
        ),
        // repo-wide activity for the Over time tab; non-fatal if unavailable
        getStatsArray(api, parsed.owner, parsed.repo, "commit_activity").catch(() => null),
        getStatsArray(api, parsed.owner, parsed.repo, "punch_card").catch(() => null),
      ]);
      const stats = (statsRaw || []).filter((c) => c && c.author && c.weeks);
      if (!stats.length) {
        setStatus({ kind: "warning", text: "No contributor statistics available (repo may be empty or brand new)." });
        return;
      }
      const weekSet = new Set();
      stats.forEach((c) => c.weeks.forEach((w) => weekSet.add(w.w)));
      const weeks = [...weekSet].sort((a, b) => a - b);
      let commits = 0, added = 0, removed = 0;
      stats.forEach((c) => c.weeks.forEach((w) => {
        commits += w.c; added += w.a; removed += w.d;
      }));
      setData({ meta, stats, weeks, totals: { commits, added, removed }, commitActivity, punchCard });
      setStatus({ kind: "success", text: `Loaded ${stats.length} contributors for ${parsed.owner}/${parsed.repo}.` });
    } catch (err) {
      setStatus({ kind: "error", text: err.message || String(err) });
    } finally {
      setLoading(false);
    }
  }

  // auto-run from ?repo= query param
  useEffect(() => {
    const qp = new URLSearchParams(location.search).get("repo");
    if (qp) {
      setRepoUrl(qp);
      run(qp);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // date bounds for the filter inputs, from the full (unfiltered) dataset
  const bounds = useMemo(() => {
    if (!data || !data.weeks.length) return { min: "", max: "" };
    const toISO = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
    return { min: toISO(data.weeks[0]), max: toISO(data.weeks[data.weeks.length - 1] + 6 * 86400) };
  }, [data]);

  const contribOptions = useMemo(
    () =>
      data
        ? [...data.stats]
            .map((c) => ({ login: c.author.login, commits: contributorTotal(c, "commits") }))
            .sort((a, b) => b.commits - a.commits)
        : [],
    [data]
  );

  // apply the date-range + contributor filters to produce the view actually rendered
  const view = useMemo(() => {
    if (!data) return null;
    const startTs = startDate ? Date.parse(startDate + "T00:00:00Z") / 1000 : -Infinity;
    const endTs = endDate ? Date.parse(endDate + "T00:00:00Z") / 1000 + 86400 : Infinity;
    let stats = data.stats.map((c) => ({
      ...c,
      weeks: c.weeks.filter((w) => w.w >= startTs && w.w <= endTs),
    }));
    if (contributorFilter !== "all") stats = stats.filter((c) => c.author.login === contributorFilter);
    const weekSet = new Set();
    stats.forEach((c) => c.weeks.forEach((w) => weekSet.add(w.w)));
    const weeks = [...weekSet].sort((a, b) => a - b);
    let commits = 0, added = 0, removed = 0, active = 0;
    stats.forEach((c) => {
      let any = false;
      c.weeks.forEach((w) => {
        commits += w.c; added += w.a; removed += w.d;
        if (w.c || w.a || w.d) any = true;
      });
      if (any) active++;
    });
    return { stats, weeks, totals: { commits, added, removed }, active };
  }, [data, startDate, endDate, contributorFilter]);

  const filtersActive = startDate || endDate || contributorFilter !== "all";
  const resetFilters = () => {
    setStartDate("");
    setEndDate("");
    setContributorFilter("all");
  };

  return (
    <>
      <AppBar
        position="static"
        color="default"
        elevation={0}
        sx={{ borderBottom: "1px solid", borderColor: "divider", bgcolor: "#fff" }}
      >
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 700 }}>
            GitHub Contribution Visualizer
          </Typography>
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
          Enter a public GitHub repo to visualize each contributor's share of the work.
        </Typography>

        <Card variant="outlined" sx={{ mb: 3 }}>
          <CardContent>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "flex-start" }}>
              <TextField
                fullWidth
                label="Repository URL or owner/repo"
                placeholder={DEFAULT_REPO}
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") run();
                }}
              />
              <TextField
                fullWidth
                label="GitHub token (optional)"
                type="password"
                placeholder="ghp_… stored only in your browser"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") run();
                }}
              />
              <Button
                variant="contained"
                size="large"
                onClick={() => run()}
                disabled={loading}
                sx={{ minWidth: 140, height: 56 }}
                startIcon={loading ? <CircularProgress size={18} color="inherit" /> : null}
              >
                {loading ? "Loading" : "Visualize"}
              </Button>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
              Runs entirely in your browser — no data leaves your machine except calls to GitHub's public API.
              Unauthenticated use is limited to 60 requests/hour; a{" "}
              <Link href="https://github.com/settings/tokens?type=beta" target="_blank" rel="noopener">
                read-only token
              </Link>{" "}
              raises that to 5,000/hour and is kept in localStorage only.
            </Typography>
          </CardContent>
        </Card>

        {status && (
          <Alert
            severity={status.kind}
            sx={{ mb: 3 }}
            icon={status.kind === "info" && loading ? <CircularProgress size={20} /> : undefined}
          >
            {status.text}
          </Alert>
        )}

        {data && view && (
          <Box>
            <Card variant="outlined" sx={{ mb: 3 }}>
              <CardContent>
                <Stack
                  direction={{ xs: "column", md: "row" }}
                  spacing={3}
                  alignItems={{ md: "center" }}
                  useFlexGap
                  flexWrap="wrap"
                >
                  <Box sx={{ minWidth: 200 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      <Link
                        href={data.meta.html_url}
                        target="_blank"
                        rel="noopener"
                        underline="hover"
                        color="inherit"
                      >
                        {data.meta.full_name}
                      </Link>
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {data.meta.description || ""}
                    </Typography>
                  </Box>
                  <MetaStat value={fmt(view.active)} label="contributors" />
                  <MetaStat value={fmt(view.totals.commits)} label="commits" />
                  <MetaStat value={fmt(view.totals.added)} label="lines added" />
                  <MetaStat value={fmt(view.totals.removed)} label="lines removed" />
                  <FormControl size="small" sx={{ minWidth: 220, ml: { md: "auto" } }}>
                    <InputLabel id="metric-label">Measure by</InputLabel>
                    <Select
                      labelId="metric-label"
                      label="Measure by"
                      value={metric}
                      onChange={(e) => setMetric(e.target.value)}
                    >
                      {METRICS.map((m) => (
                        <MenuItem key={m.value} value={m.value}>
                          {m.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Stack>

                <Divider sx={{ my: 2 }} />

                <Stack
                  direction={{ xs: "column", sm: "row" }}
                  spacing={2}
                  alignItems={{ sm: "center" }}
                  useFlexGap
                  flexWrap="wrap"
                >
                  <Typography variant="overline" color="text.secondary">
                    Filters
                  </Typography>
                  <TextField
                    label="From"
                    type="date"
                    size="small"
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ min: bounds.min, max: bounds.max }}
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    sx={{ minWidth: 170 }}
                  />
                  <TextField
                    label="To"
                    type="date"
                    size="small"
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ min: bounds.min, max: bounds.max }}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    sx={{ minWidth: 170 }}
                  />
                  <FormControl size="small" sx={{ minWidth: 240 }}>
                    <InputLabel id="contrib-label">Contributor</InputLabel>
                    <Select
                      labelId="contrib-label"
                      label="Contributor"
                      value={contributorFilter}
                      onChange={(e) => setContributorFilter(e.target.value)}
                    >
                      <MenuItem value="all">All contributors</MenuItem>
                      {contribOptions.map((c) => (
                        <MenuItem key={c.login} value={c.login}>
                          {c.login}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Button size="small" onClick={resetFilters} disabled={!filtersActive}>
                    Reset
                  </Button>
                </Stack>
              </CardContent>
            </Card>

            <Tabs value={tab} onChange={(e, v) => setTab(v)} sx={{ mb: 2 }} variant="scrollable" scrollButtons="auto">
              <Tab value="pie" label="Share" />
              <Tab value="line" label="Over time" />
              <Tab value="tree" label="Treemap" />
              <Tab value="heat" label="Activity calendar" />
              <Tab value="table" label="Table" />
            </Tabs>

            <Card variant="outlined">
              <CardContent>
                {tab === "line" ? (
                  // repo-wide; not affected by the contributor/date filters
                  <OverTimeView commitActivity={data.commitActivity} punchCard={data.punchCard} />
                ) : view.weeks.length === 0 ? (
                  <Typography color="text.secondary">No contributions match the current filters.</Typography>
                ) : (
                  <>
                    {tab === "pie" && <PieView stats={view.stats} metric={metric} />}
                    {tab === "tree" && <TreeView stats={view.stats} metric={metric} />}
                    {tab === "heat" && <HeatView stats={view.stats} weeks={view.weeks} />}
                    {tab === "table" && <TableView stats={view.stats} />}
                  </>
                )}
              </CardContent>
            </Card>

            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 3, textAlign: "center" }}>
              Note: line counts come from GitHub's contributor-stats API, which counts every changed line — it can't
              distinguish substantive edits from trivial ones (for example, whitespace-only reformatting).
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1, textAlign: "center" }}>
              Contributors are attributed by GitHub account. Commits authored with an email that isn't linked to a
              GitHub account may be missing or split across identities — to fix this, add the email under{" "}
              <Link href="https://github.com/settings/emails" target="_blank" rel="noopener">
                GitHub → Settings → Emails
              </Link>
              .
            </Typography>
          </Box>
        )}
      </Container>
    </>
  );
}
