// Thin client for the GitHub REST API. Everything runs in the browser; the only
// network calls are to api.github.com (which sends permissive CORS headers).

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseRepo(input) {
  let s = (input || "").trim();
  if (!s) return null;
  s = s
    .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const parts = s.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  return { owner: parts[0], repo: parts[1] };
}

export function makeApi(token) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = "Bearer " + token;
  return (path) => fetch("https://api.github.com" + path, { headers });
}

function rateLimitError(res) {
  if (res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = res.headers.get("x-ratelimit-reset");
    const when = reset ? new Date(reset * 1000).toLocaleTimeString() : "soon";
    return new Error(
      `GitHub API rate limit reached. It resets at ${when}. Add a token to raise the limit to 5,000/hour.`
    );
  }
  return new Error("GitHub returned 403. The repo may be private, or a token may be required.");
}

export async function getRepoMeta(api, owner, repo) {
  const res = await api(`/repos/${owner}/${repo}`);
  if (res.status === 404)
    throw new Error("Repository not found. Check the URL — is it public and spelled correctly?");
  if (res.status === 403) throw rateLimitError(res);
  if (!res.ok) throw new Error("GitHub error " + res.status + " fetching repo metadata.");
  return res.json();
}

// The stats endpoint returns 202 while GitHub computes the data on first request;
// retry with backoff until it materializes.
export async function getContributorStats(api, owner, repo, onWait) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await api(`/repos/${owner}/${repo}/stats/contributors`);
    if (res.status === 202) {
      onWait(attempt + 1);
      await sleep(1500 + attempt * 1000);
      continue;
    }
    if (res.status === 204) return [];
    if (res.status === 403) throw rateLimitError(res);
    if (res.status === 404) throw new Error("Repository not found.");
    if (!res.ok) throw new Error("GitHub error " + res.status + " fetching contributor stats.");
    const data = await res.json();
    if (!Array.isArray(data)) {
      await sleep(1500);
      continue;
    }
    return data;
  }
  throw new Error("GitHub is still computing stats for this repo. Please try again in a minute.");
}

// Generic fetch for the array-returning stats endpoints (commit_activity, punch_card),
// which share the same 202-while-computing behavior as stats/contributors.
export async function getStatsArray(api, owner, repo, kind) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await api(`/repos/${owner}/${repo}/stats/${kind}`);
    if (res.status === 202) {
      await sleep(1500 + attempt * 1000);
      continue;
    }
    if (res.status === 204) return [];
    if (!res.ok) throw new Error("GitHub error " + res.status + " fetching " + kind + ".");
    const data = await res.json();
    if (!Array.isArray(data)) {
      await sleep(1500);
      continue;
    }
    return data;
  }
  throw new Error("GitHub is still computing " + kind + ".");
}
