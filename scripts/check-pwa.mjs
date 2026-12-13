// Static PWA sanity check: manifest, service worker asset list, icons, meta tags.
import { readFileSync, existsSync } from "node:fs";
const fail = (m) => { console.error("✗ " + m); process.exitCode = 1; };
const html = readFileSync("index.html", "utf8");
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
for (const k of ["name", "short_name", "start_url", "display", "icons"]) if (!manifest[k]) fail("manifest missing " + k);
for (const i of manifest.icons) if (!existsSync(i.src)) fail("missing icon " + i.src);
for (const needle of ['rel="manifest"', "viewport-fit=cover", 'name="description"', 'property="og:title"', "apple-mobile-web-app-capable", "t.me/qyyur"]) if (!html.includes(needle)) fail("index.html missing " + needle);
const sw = readFileSync("sw.js", "utf8");
const assets = JSON.parse(sw.match(/const ASSETS = (\[.*?\]);/s)[1]);
for (const a of assets) if (a !== "./" && !existsSync(a.replace(/^\.\//, ""))) fail("sw.js caches missing file " + a);
if (!existsSync("llms.txt")) fail("missing llms.txt");
if (!process.exitCode) console.log("✓ PWA check passed (" + assets.length + " offline assets)");
