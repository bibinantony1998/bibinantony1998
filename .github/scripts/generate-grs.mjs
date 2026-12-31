import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [grsDir = ".tmp/grs", outDir = "assets"] = process.argv.slice(2);
const username = process.env.GITHUB_USERNAME;

if (!username) {
  console.error("Missing GITHUB_USERNAME environment variable.");
  process.exit(1);
}

if (!process.env.PAT_1) {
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

  const trimmed = body.trim();
  if (!trimmed.startsWith("<svg") || trimmed.includes("Something went wrong!")) {
    throw new Error(
      `Failed to render valid SVG for ${outputPath}: ${extractSvgError(trimmed)}`,
    );
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, body, "utf8");
  console.log(`Wrote ${outputPath}`);
}

const errors = [];

try {
  await renderCard(
    "api/index.js",
    {
      username,
      theme: "dark",
      hide_border: "false",
      include_all_commits: "true",
    },
    path.join(outDir, "stats.svg"),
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
      path.join(outDir, "stats.svg"),
    );
  } catch (fallbackErr) {
    console.error(fallbackErr.message);
    errors.push(fallbackErr);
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
