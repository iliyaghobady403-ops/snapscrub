import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildExif, parseTiff, injectExif, readMetadata, stripMetadata, jpegSegments, gpsFromTags, dmsToDecimal, detectFormat, riskOf, formatValue, concat } from "../src/exif.js";

const seg = (marker, body) => { const b = typeof body === "string" ? new TextEncoder().encode(body) : body; return new Uint8Array([0xff, marker, ((b.length + 2) >> 8) & 255, (b.length + 2) & 255, ...b]); };
// Minimal structurally valid JPEG: SOI, APP0 JFIF, DQT, SOS, entropy bytes, EOI
const baseJpeg = () => concat([new Uint8Array([0xff, 0xd8]), seg(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"), seg(0xdb, new Uint8Array(65)), seg(0xda, new Uint8Array([1, 1, 0, 0, 63, 0])), new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56]), new Uint8Array([0xff, 0xd9])]);
const FIELDS = { make: "Apple", model: "iPhone 16 Pro", software: "18.1", dateTime: "2026:12:13 19:35:12", serial: "F2LXK0P9Q1", owner: "Sara Ahmadi", lens: "iPhone 16 Pro back triple camera 6.765mm f/1.78", lat: 35.699722, lon: 51.337778, altitude: 1191.4 };

test("EXIF writer → parser round trip (Camera, Exif and GPS IFDs)", () => {
  const tags = parseTiff(buildExif(FIELDS));
  const by = Object.fromEntries(tags.map((t) => [t.name, t]));
  assert.equal(by.Make.value, "Apple");
  assert.equal(by.Model.value, "iPhone 16 Pro");
  assert.equal(by.BodySerialNumber.value, "F2LXK0P9Q1");
  assert.equal(by.CameraOwnerName.value, "Sara Ahmadi");
  assert.equal(by.DateTimeOriginal.group, "Exif");
  assert.equal(by.GPSLatitudeRef.value, "N");
  assert.equal(by.GPSLatitude.risk, "critical");
  assert.equal(by.BodySerialNumber.risk, "high");
  const g = gpsFromTags(tags);
  assert.ok(Math.abs(g.lat - 35.699722) < 1e-5 && Math.abs(g.lon - 51.337778) < 1e-5);
  assert.equal(g.altitude, 1191.4);
});

test("southern / western hemispheres are negative", () => {
  const g = gpsFromTags(parseTiff(buildExif({ lat: -33.8568, lon: -151.2153 })));
  assert.ok(Math.abs(g.lat + 33.8568) < 1e-5 && Math.abs(g.lon + 151.2153) < 1e-5);
  assert.equal(dmsToDecimal([10, 30, 0], "W"), -10.5);
});

test("big-endian (Motorola) TIFF from real cameras parses", () => {
  // MM header, 1 IFD entry: Make = "Canon" (6 bytes, stored at offset 26)
  const u8 = new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x0f, 0, 2, 0, 0, 0, 6, 0, 0, 0, 26, 0, 0, 0, 0, 67, 97, 110, 111, 110, 0]);
  const t = parseTiff(u8);
  assert.equal(t[0].name, "Make");
  assert.equal(t[0].value, "Canon");
});

test("readMetadata finds EXIF + GPS + XMP + comment in a JPEG", () => {
  let j = injectExif(baseJpeg(), FIELDS);
  j = concat([j.subarray(0, 2), seg(0xfe, "shot at home"), seg(0xe1, "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>"), j.subarray(2)]);
  const m = readMetadata(j);
  assert.equal(m.format, "jpeg");
  assert.ok(m.tags.length >= 12);
  assert.ok(m.gps);
  assert.equal(m.xmp, true);
  assert.equal(m.comment, "shot at home");
});

test("lossless strip removes every metadata block but keeps pixels byte-identical", () => {
  const clean = baseJpeg();
  const dirty = injectExif(clean, FIELDS);
  assert.ok(dirty.length > clean.length + 100);
  const out = stripMetadata(dirty);
  assert.deepEqual(out, clean);
  const m = readMetadata(out);
  assert.equal(m.tags.length, 0);
  assert.equal(m.gps, null);
  assert.deepEqual(jpegSegments(out).map((s) => s.marker), [0xe0, 0xdb, 0xda]);
});

test("ICC colour profile is kept by default, dropped on request", () => {
  const icc = seg(0xe2, "ICC_PROFILE\0\x01\x01profile-bytes");
  const j = concat([baseJpeg().subarray(0, 2), icc, baseJpeg().subarray(2)]);
  assert.ok(jpegSegments(stripMetadata(j)).some((s) => s.marker === 0xe2));
  assert.ok(!jpegSegments(stripMetadata(j, { keepIcc: false })).some((s) => s.marker === 0xe2));
});

test("PNG: eXIf / tEXt / tIME chunks are reported and stripped", () => {
  const chunk = (type, data) => { const d = typeof data === "string" ? new TextEncoder().encode(data) : data; const c = new Uint8Array(12 + d.length); new DataView(c.buffer).setUint32(0, d.length); c.set(new TextEncoder().encode(type), 4); c.set(d, 8); return c; };
  const png = concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", new Uint8Array(13)), chunk("tEXt", "Author\0Sara"), chunk("eXIf", buildExif({ lat: 1, lon: 2 })), chunk("IDAT", new Uint8Array(10)), chunk("IEND", new Uint8Array(0))]);
  assert.equal(detectFormat(png), "png");
  const m = readMetadata(png);
  assert.ok(m.gps);
  assert.ok(m.tags.some((t) => t.name === "Author" && t.value === "Sara"));
  const s = readMetadata(stripMetadata(png));
  assert.equal(s.tags.length, 0);
  assert.equal(s.blocks.length, 0);
});

test("WebP: EXIF chunk stripped and VP8X flags cleared", () => {
  const ch = (type, d) => { const c = new Uint8Array(8 + d.length + (d.length & 1)); c.set(new TextEncoder().encode(type)); new DataView(c.buffer).setUint32(4, d.length, true); c.set(d, 8); return c; };
  const vp8x = new Uint8Array(10); vp8x[0] = 0x08 | 0x04;
  const exif = buildExif({ make: "Pixel", lat: 10, lon: 20 });
  const body = concat([new TextEncoder().encode("WEBP"), ch("VP8X", vp8x), ch("VP8 ", new Uint8Array(20)), ch("EXIF", exif)]);
  const webp = concat([new TextEncoder().encode("RIFF"), new Uint8Array(4), body]);
  new DataView(webp.buffer).setUint32(4, webp.length - 8, true);
  assert.ok(readMetadata(webp).gps);
  const out = stripMetadata(webp);
  assert.equal(readMetadata(out).tags.length, 0);
  assert.equal(new DataView(out.buffer).getUint32(4, true), out.length - 8);
  assert.equal(out[20] & 0x0c, 0);
});

test("risk levels and value formatting", () => {
  assert.equal(riskOf("GPSLatitude"), "critical");
  assert.equal(riskOf("LensSerialNumber"), "high");
  assert.equal(riskOf("DateTimeOriginal"), "medium");
  assert.equal(riskOf("ColorSpace"), "low");
  assert.equal(formatValue({ name: "GPSLatitude", value: [35, 41, 59.0] }), "35° 41′ 59″");
});

test("corrupt input never throws", () => {
  const junk = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 0xff, 0xff, 0xff, 0xff]);
  const m = readMetadata(junk);
  assert.equal(m.format, "jpeg");
  assert.equal(readMetadata(new Uint8Array(4)).format, "unknown");
});
