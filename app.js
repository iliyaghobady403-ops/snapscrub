import { readMetadata, stripMetadata, injectExif, formatValue, detectFormat } from "./src/exif.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const RC = { critical: "#f43f5e", high: "#fb923c", medium: "#fbbf24", low: "#52525b" };
const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(2) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const cv = $("#cv"), g = cv.getContext("2d", { willReadFrequently: true });
const st = { bytes: null, name: "", meta: null, bmp: null, history: [], mode: "pixel", fmt: "image/jpeg", out: null, edited: false };

function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 1900); }

// ---------- Demo photo: drawn on canvas, then real EXIF+GPS injected ----------
async function demoPhoto() {
  const c = document.createElement("canvas"); c.width = 1200; c.height = 900;
  const x = c.getContext("2d");
  const sky = x.createLinearGradient(0, 0, 0, 600); sky.addColorStop(0, "#1e1b4b"); sky.addColorStop(.55, "#db2777"); sky.addColorStop(1, "#fb923c");
  x.fillStyle = sky; x.fillRect(0, 0, 1200, 900);
  x.fillStyle = "#fde68a"; x.beginPath(); x.arc(860, 470, 70, 0, 7); x.fill();
  x.fillStyle = "#4c1d95"; x.beginPath(); x.moveTo(0, 560); x.lineTo(260, 330); x.lineTo(420, 450); x.lineTo(600, 250); x.lineTo(640, 270); x.lineTo(820, 470); x.lineTo(1200, 400); x.lineTo(1200, 900); x.lineTo(0, 900); x.fill();
  x.fillStyle = "#f5f3ff"; x.beginPath(); x.moveTo(600, 250); x.lineTo(640, 270); x.lineTo(680, 315); x.lineTo(650, 305); x.lineTo(620, 320); x.lineTo(590, 300); x.lineTo(560, 300); x.fill();
  x.fillStyle = "#0f0a1e";
  for (let i = 0, px = 0; px < 1200; i++) { const w = 40 + ((i * 37) % 60), h = 80 + ((i * 53) % 170); x.fillRect(px, 640 - h, w, h + 260); px += w + 6; }
  x.fillStyle = "#fde047";
  for (let i = 0; i < 160; i++) x.fillRect((i * 97) % 1200, 470 + ((i * 61) % 150), 6, 8);
  x.fillStyle = "#18181b"; x.fillRect(0, 700, 1200, 200);
  // car
  x.fillStyle = "#e11d48"; x.beginPath(); x.roundRect(330, 640, 540, 150, 40); x.fill(); x.beginPath(); x.roundRect(430, 570, 330, 110, 40); x.fill();
  x.fillStyle = "#93c5fd"; x.beginPath(); x.roundRect(460, 590, 125, 70, 14); x.fill(); x.beginPath(); x.roundRect(605, 590, 125, 70, 14); x.fill();
  x.fillStyle = "#09090b"; x.beginPath(); x.arc(440, 795, 52, 0, 7); x.arc(760, 795, 52, 0, 7); x.fill();
  // licence plate
  x.fillStyle = "#fff"; x.beginPath(); x.roundRect(510, 715, 180, 48, 6); x.fill(); x.fillStyle = "#1d4ed8"; x.fillRect(510, 715, 24, 48);
  x.fillStyle = "#000"; x.font = "bold 30px ui-monospace,Menlo,monospace"; x.fillText("42 B 735", 542, 750);
  // a sticky note with personal info
  x.save(); x.translate(120, 200); x.rotate(-0.08); x.fillStyle = "#fef08a"; x.fillRect(0, 0, 250, 140); x.fillStyle = "#1f2937"; x.font = "600 24px system-ui,sans-serif";
  x.fillText("Wi-Fi: Home-5G", 18, 44); x.fillText("pass: sunset2026", 18, 82); x.fillText("+1 415 555 0134", 18, 120); x.restore();
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return injectExif(jpeg, { make: "Apple", model: "iPhone 16 Pro", software: "18.1.1", dateTime: "2026:12:13 19:35:12", serial: "F2LXK0P9Q1MD", owner: "Sara Ahmadi", lens: "iPhone 16 Pro back triple camera 6.765mm f/1.78", lat: 35.757, lon: 51.41, altitude: 1191.4 });
}

// ---------- Load ----------
async function loadBytes(bytes, name) {
  st.bytes = bytes; st.name = name; st.meta = readMetadata(bytes); st.history = []; st.edited = false;
  const type = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[detectFormat(bytes)] || "";
  try { st.bmp = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: "from-image" }); }
  catch { toast("This image format can't be decoded by your browser (try JPEG/PNG/WebP)"); return; }
  const scale = Math.min(1, 4096 / Math.max(st.bmp.width, st.bmp.height));
  cv.width = Math.round(st.bmp.width * scale); cv.height = Math.round(st.bmp.height * scale);
  g.drawImage(st.bmp, 0, 0, cv.width, cv.height);
  $("#maxDim").max = Math.max(cv.width, cv.height); $("#maxDim").value = Math.min(2048, Math.max(cv.width, cv.height));
  renderInspect(); scheduleExport();
}
$("#file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  await loadBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  go("inspect"); toast("Analyzed on-device — nothing uploaded");
};

// ---------- Inspect ----------
function renderInspect() {
  const m = st.meta, tags = m.tags;
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  tags.forEach((t) => counts[t.risk]++);
  const score = Math.min(100, (m.gps ? 60 : 0) + counts.high * 8 + counts.medium * 3 + counts.low + (m.xmp ? 5 : 0) + (m.comment ? 5 : 0));
  const level = score >= 60 ? ["Severe exposure", "#f43f5e"] : score >= 25 ? ["Moderate exposure", "#fb923c"] : score > 0 ? ["Low exposure", "#fbbf24"] : ["Clean — nothing hidden", "#34d399"];
  $("#ring").style.setProperty("--p", Math.max(score, 3)); $("#ring").style.setProperty("--c", level[1]);
  $("#score").textContent = score; $("#riskTitle").textContent = level[0]; $("#riskTitle").style.color = level[1];
  $("#riskSub").textContent = tags.length + " hidden tags" + (m.gps ? " · GPS location" : "") + (counts.high ? " · " + counts.high + " identifying (serial/owner)" : "") + (m.blocks.length ? " · " + m.blocks.length + " metadata blocks" : "");
  const b = $("#badge");
  b.textContent = tags.length || m.blocks.length ? "⚠ " + tags.length + " hidden tags" + (m.gps ? " · location exposed" : "") : "✓ No metadata";
  b.classList.toggle("clean", !(tags.length || m.blocks.length));
  $("#fname").textContent = st.name + " · " + kb(st.bytes.length) + " · " + cv.width + "×" + cv.height + " · " + m.format.toUpperCase();
  $("#gpsCard").hidden = !m.gps;
  if (m.gps) {
    $("#coords").textContent = m.gps.lat.toFixed(5) + ", " + m.gps.lon.toFixed(5);
    $("#alt").textContent = m.gps.altitude != null ? m.gps.altitude + " m" : "—";
    $("#mapLink").href = "https://www.openstreetmap.org/?mlat=" + m.gps.lat + "&mlon=" + m.gps.lon + "#map=15/" + m.gps.lat + "/" + m.gps.lon;
    $("#pin").style.left = ((m.gps.lon + 180) / 360) * 100 + "%"; $("#pin").style.top = ((90 - m.gps.lat) / 180) * 100 + "%";
  }
  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  const groups = {};
  [...tags].sort((a, b) => order[a.risk] - order[b.risk]).forEach((t) => (groups[t.group] ||= []).push(t));
  let html = Object.entries(groups).map(([gname, list]) => '<div class="grp">' + esc(gname) + "</div>" + list.map((t) => '<div class="tg"><span class="dot" style="background:' + RC[t.risk] + '"></span><span class="n">' + esc(t.name) + '</span><span class="v">' + esc(formatValue(t)).slice(0, 120) + "</span></div>").join("")).join("");
  if (m.xmp) html += '<div class="tg"><span class="dot" style="background:#fb923c"></span><span class="n">XMP packet</span><span class="v">Adobe/editing history</span></div>';
  if (m.comment) html += '<div class="tg"><span class="dot" style="background:#fbbf24"></span><span class="n">Comment</span><span class="v">' + esc(m.comment).slice(0, 120) + "</span></div>";
  $("#tags").innerHTML = html || '<p class="muted small" style="margin:0">No EXIF, GPS, XMP or comment blocks found. 🎉</p>';
}
$("#scrubNow").onclick = () => go("export");

// ---------- Redact (touch brush) ----------
$("#modeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; st.mode = b.dataset.m; [...$("#modeSeg").children].forEach((x) => x.classList.toggle("on", x === b)); };
const brushPx = () => (+$("#brush").value * cv.width) / Math.max(1, cv.getBoundingClientRect().width);
$("#brush").oninput = () => ($("#brushLbl").textContent = $("#brush").value + " px");
$("#brushLbl").textContent = $("#brush").value + " px";
function pt(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) * cv.width) / r.width, ((e.clientY - r.top) * cv.height) / r.height]; }
export function dab(x, y, r, mode) {
  const x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r)), w = Math.min(cv.width, Math.ceil(x + r)) - x0, h = Math.min(cv.height, Math.ceil(y + r)) - y0;
  if (w <= 0 || h <= 0) return;
  g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  if (mode === "bar") { g.fillStyle = "#000"; g.fillRect(x0, y0, w, h); }
  else {
    const block = Math.max(6, Math.round(cv.width / (mode === "blur" ? 70 : 48)));
    const bx0 = Math.floor(x0 / block) * block, by0 = Math.floor(y0 / block) * block;
    const bw = Math.min(cv.width, x0 + w + block) - bx0, bh = Math.min(cv.height, y0 + h + block) - by0;
    const img = g.getImageData(bx0, by0, bw, bh), d = img.data;
    for (let by = 0; by < bh; by += block) for (let bx = 0; bx < bw; bx += block) {
      let R = 0, G = 0, B = 0, n = 0;
      const ex = Math.min(bx + block, bw), ey = Math.min(by + block, bh);
      for (let yy = by; yy < ey; yy++) for (let xx = bx; xx < ex; xx++) { const i = (yy * bw + xx) * 4; R += d[i]; G += d[i + 1]; B += d[i + 2]; n++; }
      g.fillStyle = "rgb(" + (R / n | 0) + "," + (G / n | 0) + "," + (B / n | 0) + ")";
      g.fillRect(bx0 + bx, by0 + by, ex - bx, ey - by);
    }
    if (mode === "blur") { g.filter = "blur(" + Math.round(block / 2) + "px)"; g.drawImage(cv, x0, y0, w, h, x0, y0, w, h); g.filter = "none"; }
  }
  g.restore();
}
let drawing = false, last = null;
cv.addEventListener("pointerdown", (e) => {
  if (!document.body.classList.contains("redact")) return;
  e.preventDefault(); cv.setPointerCapture(e.pointerId); drawing = true;
  st.history.push(g.getImageData(0, 0, cv.width, cv.height)); if (st.history.length > 12) st.history.shift();
  last = pt(e); dab(...last, brushPx() / 2, st.mode);
});
cv.addEventListener("pointermove", (e) => {
  if (!drawing) return;
  const p = pt(e), r = brushPx() / 2, dist = Math.hypot(p[0] - last[0], p[1] - last[1]), steps = Math.ceil(dist / (r * 0.5));
  for (let i = 1; i <= steps; i++) dab(last[0] + ((p[0] - last[0]) * i) / steps, last[1] + ((p[1] - last[1]) * i) / steps, r, st.mode);
  last = p;
});
const end = () => { if (drawing) { drawing = false; st.edited = true; scheduleExport(); } };
cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
$("#undo").onclick = () => { const s = st.history.pop(); if (s) { g.putImageData(s, 0, 0); scheduleExport(); } };
$("#resetEd").onclick = () => { g.drawImage(st.bmp, 0, 0, cv.width, cv.height); st.history = []; st.edited = false; scheduleExport(); };

// ---------- Export ----------
$("#fmtSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; st.fmt = b.dataset.f; [...$("#fmtSeg").children].forEach((x) => x.classList.toggle("on", x === b)); scheduleExport(); };
$("#quality").oninput = scheduleExport; $("#maxDim").oninput = scheduleExport;
let tmr;
function scheduleExport() { clearTimeout(tmr); tmr = setTimeout(buildExport, 180); $("#qLbl").textContent = $("#quality").value + "%"; }
async function buildExport() {
  if (!st.bytes) return;
  const lossless = st.fmt === "lossless";
  $("#lossyOpts").hidden = lossless; $("#losslessNote").hidden = !lossless;
  let out, type;
  if (lossless) {
    try { out = stripMetadata(st.bytes); type = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[st.meta.format]; }
    catch (e) { $("#sizeOut").textContent = "n/a"; $("#verify").textContent = e.message; $("#verify").className = "verify"; return; }
  } else {
    const max = +$("#maxDim").value, s = Math.min(1, max / Math.max(cv.width, cv.height));
    const w = Math.round(cv.width * s), h = Math.round(cv.height * s);
    $("#dimLbl").textContent = w + "×" + h;
    const oc = document.createElement("canvas"); oc.width = w; oc.height = h;
    const og = oc.getContext("2d"); og.imageSmoothingQuality = "high";
    if (st.fmt === "image/jpeg") { og.fillStyle = "#fff"; og.fillRect(0, 0, w, h); }
    og.drawImage(cv, 0, 0, w, h);
    const blob = await new Promise((r) => oc.toBlob(r, st.fmt, +$("#quality").value / 100));
    out = new Uint8Array(await blob.arrayBuffer()); type = blob.type;
  }
  st.out = { bytes: out, type };
  $("#sizeIn").textContent = kb(st.bytes.length);
  const pct = Math.round((1 - out.length / st.bytes.length) * 100);
  $("#sizeOut").textContent = kb(out.length) + (pct > 0 ? "  (−" + pct + "%)" : "");
  const v = readMetadata(out);
  const ok = v.tags.length === 0 && !v.gps && !v.xmp && !v.comment;
  $("#verify").className = "verify" + (ok ? " ok" : "");
  $("#verify").textContent = ok ? "✓ Verified: 0 EXIF tags · no GPS · no XMP in the output file" + (st.edited && !lossless ? " · redactions burned in" : "") : "⚠ " + v.tags.length + " tags remain";
}
const outName = () => st.name.replace(/\.[^.]+$/, "") + "-clean." + ({ "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" }[st.out.type] || "jpg");
function save() { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([st.out.bytes], { type: st.out.type })); a.download = outName(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast("Saved clean copy"); }
$("#saveBtn").onclick = () => st.out && save();
$("#shareBtn").onclick = async () => {
  if (!st.out) return;
  const f = new File([st.out.bytes], outName(), { type: st.out.type });
  try { if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }); else save(); } catch {}
};

// ---------- Tabs / PWA ----------
function go(tab) {
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("on", p.id === "p-" + tab));
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  document.body.classList.toggle("redact", tab === "redact");
  if (tab === "export") buildExport();
}
$("#tabs").onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.tab); };
// accept photos shared/dropped onto the page
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { await loadBytes(new Uint8Array(await f.arrayBuffer()), f.name); go("inspect"); } });
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

await loadBytes(await demoPhoto(), "IMG_2048.JPG (demo)");
window.__snapscrub = { st, go, dab };
