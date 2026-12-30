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
    throw new Error(`Failed to render valid SVG for ${outputPath}:\n${trimmed.slice(0, 500)}`);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, body, "utf8");
  console.log(`Wrote ${outputPath}`);
}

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
