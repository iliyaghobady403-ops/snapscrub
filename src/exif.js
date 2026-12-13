// exif.js — zero-dependency photo metadata engine: read EXIF/GPS from JPEG/PNG/WebP, strip it losslessly, and write EXIF (for fixtures).
// Pure Uint8Array code — runs in browsers and Node.js.

export const TAGS = {
  // IFD0
  0x010e: "ImageDescription", 0x010f: "Make", 0x0110: "Model", 0x0112: "Orientation", 0x011a: "XResolution", 0x011b: "YResolution", 0x0128: "ResolutionUnit",
  0x0131: "Software", 0x0132: "DateTime", 0x013b: "Artist", 0x013c: "HostComputer", 0x8298: "Copyright", 0x8769: "ExifIFDPointer", 0x8825: "GPSInfoIFDPointer",
  // Exif IFD
  0x829a: "ExposureTime", 0x829d: "FNumber", 0x8822: "ExposureProgram", 0x8827: "ISOSpeedRatings", 0x9000: "ExifVersion", 0x9003: "DateTimeOriginal", 0x9004: "DateTimeDigitized",
  0x9010: "OffsetTime", 0x9011: "OffsetTimeOriginal", 0x9201: "ShutterSpeedValue", 0x9202: "ApertureValue", 0x9204: "ExposureBiasValue", 0x9207: "MeteringMode", 0x9209: "Flash", 0x920a: "FocalLength",
  0x927c: "MakerNote", 0x9286: "UserComment", 0x9290: "SubSecTime", 0x9291: "SubSecTimeOriginal", 0xa001: "ColorSpace", 0xa002: "PixelXDimension", 0xa003: "PixelYDimension",
  0xa402: "ExposureMode", 0xa403: "WhiteBalance", 0xa405: "FocalLengthIn35mmFilm", 0xa406: "SceneCaptureType", 0xa420: "ImageUniqueID", 0xa430: "CameraOwnerName", 0xa431: "BodySerialNumber",
  0xa432: "LensSpecification", 0xa433: "LensMake", 0xa434: "LensModel", 0xa435: "LensSerialNumber",
};
export const GPS_TAGS = {
  0: "GPSVersionID", 1: "GPSLatitudeRef", 2: "GPSLatitude", 3: "GPSLongitudeRef", 4: "GPSLongitude", 5: "GPSAltitudeRef", 6: "GPSAltitude", 7: "GPSTimeStamp",
  12: "GPSSpeedRef", 13: "GPSSpeed", 16: "GPSImgDirectionRef", 17: "GPSImgDirection", 18: "GPSMapDatum", 29: "GPSDateStamp", 31: "GPSHPositioningError",
};
const RISK = {
  critical: /^GPS/,
  high: /Serial|Owner|Artist|Copyright|ImageUniqueID|HostComputer|UserComment|MakerNote|ImageDescription/,
  medium: /DateTime|OffsetTime|SubSec|Make|Model|Lens|Software/,
};
export function riskOf(name) {
  for (const [lvl, re] of Object.entries(RISK)) if (re.test(name)) return lvl;
  return "low";
}

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function readIFD(view, tiffStart, offset, le, names, out, group, seen) {
  if (offset <= 0 || tiffStart + offset + 2 > view.byteLength || seen.has(offset)) return {};
  seen.add(offset);
  const pointers = {};
  const n = view.getUint16(tiffStart + offset, le);
  for (let i = 0; i < n; i++) {
    const e = tiffStart + offset + 2 + i * 12;
    if (e + 12 > view.byteLength) break;
    const tag = view.getUint16(e, le), type = view.getUint16(e + 2, le), count = view.getUint32(e + 4, le);
    const size = (TYPE_SIZE[type] || 1) * count;
    const vo = size <= 4 ? e + 8 : tiffStart + view.getUint32(e + 8, le);
    if (vo + size > view.byteLength) continue;
    const vals = [];
    const lim = Math.min(count, type === 2 || type === 7 || type === 1 ? 4096 : 64);
    for (let k = 0; k < lim; k++) {
      switch (type) {
        case 1: case 7: case 2: vals.push(view.getUint8(vo + k)); break;
        case 3: vals.push(view.getUint16(vo + k * 2, le)); break;
        case 4: vals.push(view.getUint32(vo + k * 4, le)); break;
        case 9: vals.push(view.getInt32(vo + k * 4, le)); break;
        case 5: vals.push([view.getUint32(vo + k * 8, le), view.getUint32(vo + k * 8 + 4, le)]); break;
        case 10: vals.push([view.getInt32(vo + k * 8, le), view.getInt32(vo + k * 8 + 4, le)]); break;
      }
    }
    let value;
    if (type === 2) value = new TextDecoder().decode(new Uint8Array(vals)).replace(/\0+$/, "").trim();
    else if (type === 5 || type === 10) { const r = vals.map(([a, b]) => (b ? a / b : 0)); value = r.length === 1 ? r[0] : r; }
    else if (type === 7) value = vals.length > 16 ? "(" + count + " bytes)" : vals.every((b) => b >= 32 && b < 127) ? String.fromCharCode(...vals) : vals;
    else value = vals.length === 1 ? vals[0] : vals;
    const name = names[tag] || "Tag0x" + tag.toString(16).padStart(4, "0");
    if (tag === 0x8769 || tag === 0x8825) { pointers[tag] = vals[0]; continue; }
    out.push({ group, tag, name, value, risk: riskOf(name) });
  }
  const next = tiffStart + offset + 2 + n * 12;
  if (next + 4 <= view.byteLength) pointers.next = view.getUint32(next, le);
  return pointers;
}

/** Parse a TIFF/EXIF block (starting at "II*\0" or "MM\0*"). */
export function parseTiff(u8, start = 0) {
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const le = view.getUint16(start) === 0x4949;
  if (!le && view.getUint16(start) !== 0x4d4d) throw new Error("Not a TIFF header");
  const tags = [], seen = new Set();
  const p0 = readIFD(view, start, view.getUint32(start + 4, le), le, TAGS, tags, "Camera", seen);
  if (p0[0x8769]) readIFD(view, start, p0[0x8769], le, TAGS, tags, "Exif", seen);
  if (p0[0x8825]) readIFD(view, start, p0[0x8825], le, GPS_TAGS, tags, "GPS", seen);
  if (p0.next) readIFD(view, start, p0.next, le, TAGS, tags, "Thumbnail", seen);
  return tags;
}

export function dmsToDecimal(dms, ref) {
  if (!Array.isArray(dms)) return typeof dms === "number" ? dms : null;
  const [d = 0, m = 0, s = 0] = dms;
  const v = d + m / 60 + s / 3600;
  return /[SW]/i.test(ref || "") ? -v : v;
}

export function gpsFromTags(tags) {
  const g = Object.fromEntries(tags.filter((t) => t.group === "GPS").map((t) => [t.name, t.value]));
  if (g.GPSLatitude == null || g.GPSLongitude == null) return null;
  const lat = dmsToDecimal(g.GPSLatitude, g.GPSLatitudeRef), lon = dmsToDecimal(g.GPSLongitude, g.GPSLongitudeRef);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat: +lat.toFixed(6), lon: +lon.toFixed(6), altitude: typeof g.GPSAltitude === "number" ? +g.GPSAltitude.toFixed(1) : null };
}

export function detectFormat(u8) {
  if (u8[0] === 0xff && u8[1] === 0xd8) return "jpeg";
  if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return "png";
  if (String.fromCharCode(...u8.subarray(0, 4)) === "RIFF" && String.fromCharCode(...u8.subarray(8, 12)) === "WEBP") return "webp";
  if (String.fromCharCode(...u8.subarray(4, 12)).match(/ftyp(heic|heix|mif1|avif)/)) return "heic";
  return "unknown";
}

/** List JPEG segments up to start-of-scan. */
export function jpegSegments(u8) {
  const segs = [];
  let i = 2;
  while (i + 4 <= u8.length) {
    if (u8[i] !== 0xff) break;
    const marker = u8[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    if (marker === 0xff) { i++; continue; }
    const len = (u8[i + 2] << 8) | u8[i + 3];
    segs.push({ marker, offset: i, length: len + 2 });
    if (marker === 0xda) break; // SOS — compressed data follows
    i += 2 + len;
  }
  return segs;
}

const SEG_NAMES = { 0xe0: "JFIF", 0xe1: "EXIF / XMP", 0xe2: "ICC profile / MPF", 0xed: "IPTC / Photoshop", 0xee: "Adobe", 0xfe: "Comment" };

/** Read all privacy-relevant metadata from an image file. */
export function readMetadata(u8) {
  const format = detectFormat(u8);
  const res = { format, tags: [], gps: null, blocks: [], xmp: false, comment: null };
  try {
    if (format === "jpeg") {
      for (const s of jpegSegments(u8)) {
        const body = u8.subarray(s.offset + 4, s.offset + s.length);
        if (s.marker >= 0xe1 && s.marker <= 0xef || s.marker === 0xfe) res.blocks.push({ name: SEG_NAMES[s.marker] || "APP" + (s.marker - 0xe0), bytes: s.length });
        if (s.marker === 0xe1 && body[0] === 0x45 && body[1] === 0x78 && body[2] === 0x69 && body[3] === 0x66) res.tags.push(...parseTiff(body, 6));
        else if (s.marker === 0xe1 && new TextDecoder().decode(body.subarray(0, 28)).startsWith("http://ns.adobe.com/xap")) res.xmp = true;
        else if (s.marker === 0xfe) res.comment = new TextDecoder().decode(body);
      }
    } else if (format === "png") {
      for (const c of pngChunks(u8)) {
        if (c.type === "eXIf") { res.tags.push(...parseTiff(u8.subarray(c.data, c.data + c.length))); res.blocks.push({ name: "eXIf", bytes: c.length + 12 }); }
        if (/^(tEXt|iTXt|zTXt|tIME)$/.test(c.type)) {
          res.blocks.push({ name: c.type, bytes: c.length + 12 });
          if (c.type === "tEXt") { const t = new TextDecoder().decode(u8.subarray(c.data, c.data + c.length)).split("\0"); res.tags.push({ group: "PNG text", tag: 0, name: t[0], value: t.slice(1).join(" ").slice(0, 200), risk: riskOf(t[0]) === "low" ? "medium" : riskOf(t[0]) }); }
        }
      }
    } else if (format === "webp") {
      for (const c of riffChunks(u8)) {
        if (c.type === "EXIF") { const off = u8[c.data] === 0x45 ? 6 : 0; res.tags.push(...parseTiff(u8.subarray(c.data + off, c.data + c.length))); }
        if (c.type === "EXIF" || c.type === "XMP ") res.blocks.push({ name: c.type.trim(), bytes: c.length + 8 });
      }
    }
  } catch (e) { res.error = e.message; }
  res.gps = gpsFromTags(res.tags);
  return res;
}

export function pngChunks(u8) {
  const out = [];
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let i = 8; i + 12 <= u8.length;) {
    const length = v.getUint32(i), type = String.fromCharCode(...u8.subarray(i + 4, i + 8));
    out.push({ type, offset: i, data: i + 8, length });
    i += 12 + length;
    if (type === "IEND") break;
  }
  return out;
}
export function riffChunks(u8) {
  const out = [];
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let i = 12; i + 8 <= u8.length;) {
    const type = String.fromCharCode(...u8.subarray(i, i + 4)), length = v.getUint32(i + 4, true);
    out.push({ type, offset: i, data: i + 8, length });
    i += 8 + length + (length & 1);
  }
  return out;
}

/**
 * Losslessly remove metadata without re-encoding pixels.
 * JPEG: drops APP1–APP15 (EXIF, XMP, IPTC, MPF…) and COM, keeps JFIF + ICC (APP2 ICC kept only if keepIcc).
 * PNG: drops eXIf/tEXt/iTXt/zTXt/tIME. WebP: drops EXIF/XMP chunks and clears VP8X flags.
 */
export function stripMetadata(u8, { keepIcc = true } = {}) {
  const format = detectFormat(u8);
  if (format === "jpeg") {
    const parts = [u8.subarray(0, 2)];
    let end = 2, done = false;
    for (const s of jpegSegments(u8)) {
      if (s.marker === 0xda) { parts.push(u8.subarray(s.offset)); done = true; break; }
      const isIcc = s.marker === 0xe2 && new TextDecoder().decode(u8.subarray(s.offset + 4, s.offset + 16)).startsWith("ICC_PROFILE");
      const drop = (s.marker >= 0xe1 && s.marker <= 0xef && !(keepIcc && isIcc)) || s.marker === 0xfe;
      if (!drop) parts.push(u8.subarray(s.offset, s.offset + s.length));
      end = s.offset + s.length;
    }
    if (!done) parts.push(u8.subarray(end));
    return concat(parts);
  }
  if (format === "png") {
    const parts = [u8.subarray(0, 8)];
    for (const c of pngChunks(u8)) if (!/^(eXIf|tEXt|iTXt|zTXt|tIME)$/.test(c.type)) parts.push(u8.subarray(c.offset, c.offset + 12 + c.length));
    return concat(parts);
  }
  if (format === "webp") {
    const parts = [];
    for (const c of riffChunks(u8)) {
      if (c.type === "EXIF" || c.type === "XMP ") continue;
      const chunk = u8.slice(c.offset, c.offset + 8 + c.length + (c.length & 1));
      if (c.type === "VP8X") chunk[8] &= ~0x0c; // clear EXIF (0x08) + XMP (0x04) flags
      parts.push(chunk);
    }
    const body = concat(parts);
    const out = new Uint8Array(12 + body.length);
    out.set(u8.subarray(0, 12)); out.set(body, 12);
    new DataView(out.buffer).setUint32(4, out.length - 8, true);
    return out;
  }
  throw new Error("Unsupported format for lossless strip: " + format);
}

export function concat(parts) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- EXIF writer (used for the built-in demo photo & tests) ----------
const ascii = (s) => ({ type: 2, raw: new TextEncoder().encode(s + "\0") });
const rationals = (arr) => { const raw = new Uint8Array(arr.length * 8), v = new DataView(raw.buffer); arr.forEach(([n, d], i) => { v.setUint32(i * 8, n, true); v.setUint32(i * 8 + 4, d, true); }); return { type: 5, raw }; };
const toDms = (deg) => { const a = Math.abs(deg), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60 * 10000); return [[d, 1], [m, 1], [s, 10000]]; };

function layoutIfd(entries, offset) {
  entries.sort((a, b) => a.tag - b.tag);
  const head = 2 + entries.length * 12 + 4;
  let data = offset + head;
  const placed = entries.map((e) => { const p = { ...e, at: e.raw.length > 4 ? data : null }; if (e.raw.length > 4) data += e.raw.length + (e.raw.length & 1); return p; });
  return { placed, offset, end: data };
}
function writeIfd(v, u8, { placed, offset }) {
  v.setUint16(offset, placed.length, true);
  placed.forEach((e, i) => {
    const o = offset + 2 + i * 12;
    v.setUint16(o, e.tag, true); v.setUint16(o + 2, e.type, true); v.setUint32(o + 4, e.raw.length / TYPE_SIZE[e.type], true);
    if (e.at === null) u8.set(e.raw, o + 8); else { v.setUint32(o + 8, e.at, true); u8.set(e.raw, e.at); }
  });
  v.setUint32(offset + 2 + placed.length * 12, 0, true);
}

/** Build a little-endian TIFF/EXIF block. fields: {make, model, software, dateTime, artist, serial, lens, owner, lat, lon, altitude} */
export function buildExif(f) {
  const ifd0 = [], exif = [], gps = [];
  if (f.make) ifd0.push({ tag: 0x010f, ...ascii(f.make) });
  if (f.model) ifd0.push({ tag: 0x0110, ...ascii(f.model) });
  if (f.software) ifd0.push({ tag: 0x0131, ...ascii(f.software) });
  if (f.dateTime) ifd0.push({ tag: 0x0132, ...ascii(f.dateTime) });
  if (f.artist) ifd0.push({ tag: 0x013b, ...ascii(f.artist) });
  if (f.dateTime) exif.push({ tag: 0x9003, ...ascii(f.dateTime) });
  if (f.owner) exif.push({ tag: 0xa430, ...ascii(f.owner) });
  if (f.serial) exif.push({ tag: 0xa431, ...ascii(f.serial) });
  if (f.lens) exif.push({ tag: 0xa434, ...ascii(f.lens) });
  if (f.lat != null && f.lon != null) {
    gps.push({ tag: 0, type: 1, raw: new Uint8Array([2, 3, 0, 0]) });
    gps.push({ tag: 1, ...ascii(f.lat < 0 ? "S" : "N") }, { tag: 2, ...rationals(toDms(f.lat)) });
    gps.push({ tag: 3, ...ascii(f.lon < 0 ? "W" : "E") }, { tag: 4, ...rationals(toDms(f.lon)) });
    if (f.altitude != null) gps.push({ tag: 5, type: 1, raw: new Uint8Array([0, 0, 0, 0]).subarray(0, 1) }, { tag: 6, ...rationals([[Math.round(f.altitude * 10), 10]]) });
  }
  const ptr = () => ({ type: 4, raw: new Uint8Array(4) });
  if (exif.length) ifd0.push({ tag: 0x8769, ...ptr() });
  if (gps.length) ifd0.push({ tag: 0x8825, ...ptr() });
  const L0 = layoutIfd(ifd0, 8);
  const LE = exif.length ? layoutIfd(exif, L0.end) : null;
  const LG = gps.length ? layoutIfd(gps, (LE || L0).end) : null;
  const total = (LG || LE || L0).end;
  const u8 = new Uint8Array(total), v = new DataView(u8.buffer);
  u8.set([0x49, 0x49, 0x2a, 0x00]); v.setUint32(4, 8, true);
  for (const e of L0.placed) { if (e.tag === 0x8769) new DataView(e.raw.buffer).setUint32(0, LE.offset, true); if (e.tag === 0x8825) new DataView(e.raw.buffer).setUint32(0, LG.offset, true); }
  writeIfd(v, u8, L0); if (LE) writeIfd(v, u8, LE); if (LG) writeIfd(v, u8, LG);
  return u8;
}

/** Insert an EXIF APP1 segment right after SOI (and after JFIF APP0 if present). */
export function injectExif(jpeg, fields) {
  const tiff = buildExif(fields);
  const seg = new Uint8Array(4 + 6 + tiff.length);
  seg.set([0xff, 0xe1, ((seg.length - 2) >> 8) & 0xff, (seg.length - 2) & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  seg.set(tiff, 10);
  let at = 2;
  const first = jpegSegments(jpeg)[0];
  if (first && first.marker === 0xe0) at = first.offset + first.length;
  return concat([jpeg.subarray(0, at), seg, jpeg.subarray(at)]);
}

export function formatValue(t) {
  const v = t.value;
  if (/^GPS(Latitude|Longitude)$/.test(t.name) && Array.isArray(v)) return v[0] + "° " + v[1] + "′ " + (+v[2].toFixed(2)) + "″";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "number" ? +x.toFixed(4) : x)).join(", ");
  if (typeof v === "number") return String(+v.toFixed(4));
  return String(v);
}
