import { GithubApiService } from "./src/Services/GithubApiService.ts";
import { Card } from "./src/card.ts";
import { COLORS, Theme } from "./src/theme.ts";
import { CONSTANTS } from "./src/utils.ts";
import { ServiceError } from "./src/Types/index.ts";

const username = Deno.args[0];
const outputPath = Deno.args[1] ?? "./assets/trophy.svg";
const themeName = Deno.args[2] ?? "radical";

if (!username) {
  console.error("Usage: generate-trophy.ts USERNAME OUTPUT_PATH [THEME]");
  Deno.exit(1);
}

const svc = new GithubApiService();
const userInfoOrError = await svc.requestUserInfo(username);

if (userInfoOrError instanceof ServiceError) {
  console.error(`Failed to fetch user info: ${userInfoOrError.message}`);
  Deno.exit(1);
}

const card = new Card(
  [],
  [],
  CONSTANTS.DEFAULT_MAX_COLUMN,
  CONSTANTS.DEFAULT_MAX_ROW,
  CONSTANTS.DEFAULT_PANEL_SIZE,
  4,
  CONSTANTS.DEFAULT_MARGIN_H,
  false,
  true,
);

const theme: Theme =
  (COLORS as Record<string, Theme>)[themeName] ?? COLORS.default;
const svg = card.render(userInfoOrError, theme);

if (!svg.trim().startsWith("<svg")) {
  console.error("Generated trophy output is not a valid SVG.");
  Deno.exit(1);
}

const dir = outputPath.replace(/\/[^/]+$/, "");
if (dir && dir !== outputPath) {
  await Deno.mkdir(dir, { recursive: true });
}

await Deno.writeTextFile(outputPath, svg);
console.log(`Wrote ${outputPath}`);
