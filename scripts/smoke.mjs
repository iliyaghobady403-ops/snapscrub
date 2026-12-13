// Headless Chromium smoke test in a real mobile viewport (390x844 @2x, touch).
// Usage: npm start (serves on :8080) then  BASE=http://localhost:8080/ npm run smoke
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:8080/";
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
const check = (cond, msg) => { if (!cond) throw new Error("Smoke check failed: " + msg); console.log("  ✓ " + msg); };
mkdirSync("docs/screenshots", { recursive: true });

await page.goto(BASE, { waitUntil: "networkidle" });
const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker?.ready; return !!r?.active; });
check(sw, "service worker active (offline ready)");

await page.waitForFunction(() => window.__snapscrub && window.__snapscrub.st.meta);
const n = await page.evaluate(() => window.__snapscrub.st.meta.tags.length);
check(n >= 12, "demo photo auto-loaded with " + n + " real EXIF tags");
check(await page.locator("#gpsCard").isVisible(), "GPS location card shown");
check((await page.textContent("#coords")).startsWith("35.75700, 51.41000"), "GPS decoded to exact coordinates");
await page.waitForTimeout(300);
await page.screenshot({ path: "docs/screenshots/mobile-hero.png" });
// redact with a touch swipe over the licence plate
await page.tap('[data-tab="redact"]');
const box = await page.locator("#cv").boundingBox();
const before = await page.evaluate(() => { const c = document.getElementById("cv"); return c.getContext("2d").getImageData(600, 740, 1, 1).data.join(","); });
const sx = box.x + box.width * (520 / 1200), sy = box.y + box.height * (740 / 900), ex = box.x + box.width * (690 / 1200);
await page.mouse.move(sx, sy); await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(sx + ((ex - sx) * i) / 10, sy);
await page.mouse.up();
const after = await page.evaluate(() => { const c = document.getElementById("cv"); return c.getContext("2d").getImageData(600, 740, 1, 1).data.join(","); });
check(before !== after, "finger brush pixelated the licence plate");
await page.screenshot({ path: "docs/screenshots/mobile-redact.png" });
await page.tap('[data-tab="export"]');
await page.waitForSelector("#verify.ok", { timeout: 8000 });
check(/0 EXIF tags/.test(await page.textContent("#verify")), "exported file verified metadata-free");
await page.waitForTimeout(400); await page.screenshot({ path: "docs/screenshots/mobile-export.png" });
await page.locator('#fmtSeg [data-f="lossless"]').tap();
await page.waitForTimeout(500);
check(/0 EXIF tags/.test(await page.textContent("#verify")), "lossless strip verified metadata-free");
await page.tap('[data-tab="inspect"]');


// desktop preview
const desk = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
desk.on("pageerror", (e) => errors.push(String(e)));
await desk.goto(BASE, { waitUntil: "networkidle" });
await desk.waitForTimeout(600);
await desk.screenshot({ path: "docs/screenshots/desktop.png" });

// offline reload
await ctx.setOffline(true);
await page.reload({ waitUntil: "load" });
check(await page.locator(".tabs").isVisible(), "app reloads with network OFF");
await browser.close();
check(errors.length === 0, "zero console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
console.log("snapscrub smoke test passed");
