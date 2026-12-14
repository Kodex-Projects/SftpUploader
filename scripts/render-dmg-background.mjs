// Renders assets/dmg/background.svg to background.png at 2x (1320x800
// pixels) for the macOS disk image window. Playwright comes from gui/ (a
// dev dependency there; run `npm ci` first): node scripts/render-dmg-background.mjs
// then mark it 144 dpi so Finder shows it at 660x400 points:
// sips -s dpiWidth 144 -s dpiHeight 144 assets/dmg/background.png
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Playwright is installed in gui/, not beside this script.
const { chromium } = createRequire(join(root, "gui", "package.json"))("@playwright/test");
const dir = join(root, "assets", "dmg");
const svg = readFileSync(join(dir, "background.svg"), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 660, height: 400 }, deviceScaleFactor: 2 });
await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
await page.screenshot({ path: join(dir, "background.png"), clip: { x: 0, y: 0, width: 660, height: 400 } });
await browser.close();
