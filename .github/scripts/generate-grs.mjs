import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [grsDir = ".tmp/grs", outDir = "assets"] = process.argv.slice(2);
const username = process.env.GITHUB_USERNAME;
const token = process.env.PAT_1;

if (!username) {
  console.error("Missing GITHUB_USERNAME environment variable.");
  process.exit(1);
}

if (!token) {
  console.error("Missing PAT_1 environment variable.");
  process.exit(1);
}

function extractSvgError(svg) {
  const matches = [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)];
  const lines = matches
    .map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return lines.length ? lines.join(" | ") : svg.slice(0, 1000);
}

function writeValidSvg(svg, outputPath) {
  const trimmed = svg.trim();
  if (!trimmed.startsWith("<svg") || trimmed.includes("Something went wrong!")) {
    throw new Error(
      `Failed to render valid SVG for ${outputPath}: ${extractSvgError(trimmed)}`,
    );
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, svg, "utf8");
  console.log(`Wrote ${outputPath}`);
}

async function renderCard(modulePath, query, outputPath) {
  const handlerUrl = pathToFileURL(path.resolve(grsDir, modulePath)).href;
  const { default: handler } = await import(handlerUrl);

  let body = "";
  const req = { query };
  const res = {
    setHeader() {},
    send(payload) {
      body = typeof payload === "string" ? payload : String(payload ?? "");
      return body;
    },
  };

  await handler(req, res);
  writeValidSvg(body, outputPath);
}

async function githubGraphQL(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/vnd.github+json",
      Authorization: `bearer ${token}`,
      "User-Agent": "github-profile-stats",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`GraphQL HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  if (data.errors?.length) {
    throw new Error(
      `GraphQL error: ${data.errors.map((e) => e.message).join("; ")}`,
    );
  }
  return data.data;
}

async function fetchPublicCommitCount(login) {
  try {
    const res = await fetch(
      `https://api.github.com/search/commits?q=author:${encodeURIComponent(login)}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "github-profile-stats",
        },
      },
    );
    if (!res.ok) {
      return null;
    }
    const data = await res.json();
    return Number.isFinite(data.total_count) && data.total_count > 0
      ? data.total_count
      : null;
  } catch {
    return null;
  }
}

async function renderStatsCardFallback(outputPath) {
  const { renderStatsCard } = await import(
    pathToFileURL(path.resolve(grsDir, "src/cards/stats.js")).href
  );
  const { calculateRank } = await import(
    pathToFileURL(path.resolve(grsDir, "src/calculateRank.js")).href
  );

  // Uses the same GraphQL fields already proven to work with GITHUB_TOKEN
  // in ryo-ma/github-profile-trophy.
  const data = await githubGraphQL(
    `query userInfo($username: String!) {
      user(login: $username) {
        name
        login
        contributionsCollection {
          totalCommitContributions
          totalPullRequestReviewContributions
        }
        followers {
          totalCount
        }
        openIssues: issues(states: OPEN) {
          totalCount
        }
        closedIssues: issues(states: CLOSED) {
          totalCount
        }
        pullRequests(first: 1) {
          totalCount
        }
        repositories(first: 100, ownerAffiliations: OWNER, orderBy: {direction: DESC, field: STARGAZERS}) {
          totalCount
          nodes {
            stargazerCount
          }
        }
      }
    }`,
    { username },
  );

  const user = data?.user;
  if (!user) {
    throw new Error(`GraphQL returned no user for ${username}`);
  }

  let contributedTo = 0;
  try {
    const contribData = await githubGraphQL(
      `query userContrib($username: String!) {
        user(login: $username) {
          repositoriesContributedTo(first: 1, contributionTypes: [COMMIT, ISSUE, PULL_REQUEST, REPOSITORY]) {
            totalCount
          }
        }
      }`,
      { username },
    );
    contributedTo = contribData?.user?.repositoriesContributedTo?.totalCount ?? 0;
  } catch (err) {
    console.warn(`Could not fetch repositoriesContributedTo: ${err.message}`);
  }

  const publicAllCommits = await fetchPublicCommitCount(username);
  const allCommits = publicAllCommits !== null;
  const totalCommits = allCommits
    ? publicAllCommits
    : user.contributionsCollection.totalCommitContributions;
  const totalPRs = user.pullRequests.totalCount;
  const totalReviews =
    user.contributionsCollection.totalPullRequestReviewContributions;
  const totalIssues = user.openIssues.totalCount + user.closedIssues.totalCount;
  const totalStars = user.repositories.nodes.reduce(
    (sum, repo) => sum + (repo.stargazerCount ?? 0),
    0,
  );
  const followers = user.followers.totalCount;

  const stats = {
    name: user.name || user.login,
    totalStars,
    totalCommits,
    totalIssues,
    totalPRs,
    totalPRsMerged: 0,
    mergedPRsPercentage: 0,
    totalReviews,
    totalDiscussionsStarted: 0,
    totalDiscussionsAnswered: 0,
    contributedTo,
    rank: calculateRank({
      all_commits: allCommits,
      commits: totalCommits,
      prs: totalPRs,
      reviews: totalReviews,
      issues: totalIssues,
      repos: user.repositories.totalCount,
      stars: totalStars,
      followers,
    }),
  };

  const svg = renderStatsCard(stats, {
    theme: "dark",
    hide_border: false,
    include_all_commits: allCommits,
  });

  writeValidSvg(svg, outputPath);
}

const errors = [];
const statsPath = path.join(outDir, "stats.svg");

try {
  await renderCard(
    "api/index.js",
    {
      username,
      theme: "dark",
      hide_border: "false",
      include_all_commits: "true",
    },
    statsPath,
  );
} catch (err) {
  console.warn(
    `stats.svg with include_all_commits=true failed (${err.message}); retrying with include_all_commits=false`,
  );
  try {
    await renderCard(
      "api/index.js",
      {
        username,
        theme: "dark",
        hide_border: "false",
        include_all_commits: "false",
      },
      statsPath,
    );
  } catch (secondErr) {
    console.warn(
      `stats.svg via api/index.js failed (${secondErr.message}); retrying with minimal GraphQL query fallback`,
    );
    try {
      await renderStatsCardFallback(statsPath);
    } catch (fallbackErr) {
      console.error(fallbackErr.message);
      errors.push(fallbackErr);
    }
  }
}

try {
  await renderCard(
    "api/top-langs.js",
    {
      username,
      theme: "dark",
      hide_border: "false",
      layout: "compact",
    },
    path.join(outDir, "top-langs.svg"),
  );
} catch (err) {
  console.error(err.message);
  errors.push(err);
}

if (errors.length > 0) {
  process.exit(1);
}
