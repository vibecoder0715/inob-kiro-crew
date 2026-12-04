// Dev helper: open a page in headless Chromium (WebGL via SwiftShader), run optional steps, and
// save screenshots. Usage: node skeleton-tools/scripts/shot.mjs <url> <out.png> [steps.json]
// steps: [{ "wait": ms } | { "click": "selector" } | { "key": "Space" } | { "shot": "path.png" } | { "eval": "js" }]
import { readFileSync } from "node:fs";

const loadPlaywright = async () => {
  for (const pkg of ["playwright", "@playwright/test"]) {
    try { return await import(pkg); } catch { /* try next */ }
  }
  throw new Error("Playwright not installed. Run: npx playwright install chromium");
};
const { chromium } = await loadPlaywright();

const [url, out, stepsFile] = process.argv.slice(2);
const steps = stepsFile ? JSON.parse(readFileSync(stepsFile, "utf8")) : [];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(Number(process.env.WAIT ?? 15000));
for (const s of steps) {
  if (s.wait) await page.waitForTimeout(s.wait);
  if (s.click) await page.click(s.click);
  if (s.key) await page.keyboard.press(s.key);
  if (s.down) await page.keyboard.down(s.down);
  if (s.up) await page.keyboard.up(s.up);
  if (s.eval) logs.push(`[eval] ${JSON.stringify(await page.evaluate(s.eval))}`);
  if (s.shot) await page.screenshot({ path: s.shot });
}
await page.screenshot({ path: out });
console.log(logs.filter((l) => !/\[vite\]|DevTools|GPU stall/.test(l)).slice(-40).join("\n"));
await browser.close();
