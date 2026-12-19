import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  sniffFormat, parseJpegSegments, stripJpegMetadata, parsePngChunks, stripPngMetadata,
  inspectContainer, analyzeSignals, formatBytes
} from '../lib.js';
import { inspectImage, stripMetadata, buildFilename } from '../inspect.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bytesOf = (rel) => new Uint8Array(fs.readFileSync(path.join(ROOT, rel)));
const concat = (chunks) => {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
};

test('sniffFormat identifies common image containers', () => {
  assert.equal(sniffFormat(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpeg');
  assert.equal(sniffFormat(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'png');
  assert.equal(sniffFormat(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])), 'webp');
  assert.equal(sniffFormat(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])), 'gif');
  assert.equal(sniffFormat(Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])), 'avif');
  assert.equal(sniffFormat(Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), 'heic');
  assert.equal(sniffFormat(Uint8Array.from([1, 2, 3])), 'unknown');
  assert.equal(sniffFormat(new Uint8Array(0)), 'unknown');
});

test('camera JPEG: camera + GPS detected, no AI markers', async () => {
  const bytes = bytesOf('samples/camera-sample.jpg');
  const report = await inspectImage(bytes, { name: 'camera-sample.jpg' });
  assert.equal(report.format, 'jpeg');
  assert.equal(report.formatLabel, 'JPEG');
  assert.equal(report.strippable, true);
  assert.equal(report.byteLength, bytes.length);
  assert.ok(report.camera);
  assert.equal(report.camera.make, 'Traceframe Demo');
  assert.equal(report.camera.model, 'FC-1');
  assert.ok(report.gps);
  assert.ok(Math.abs(report.gps.lat - 40.1775) < 0.001, `lat ${report.gps.lat}`);
  assert.ok(Math.abs(report.gps.lon - 44.5172) < 0.001, `lon ${report.gps.lon}`);
  assert.equal(report.aiSignals.length, 0);
  assert.equal(report.summary.state, 'none');
  assert.equal(report.parseError, null);
  assert.equal(report.metadataEmpty, false);
  assert.ok(report.rows.some((r) => r.key === 'Model' && r.value === 'FC-1'));
});

test('AI PNG: generator markers and text chunks are surfaced', async () => {
  const bytes = bytesOf('samples/ai-sample.png');
  const report = await inspectImage(bytes, { name: 'ai-sample.png' });
  assert.equal(report.format, 'png');
  assert.equal(report.strippable, true);
  assert.ok(report.aiSignals.length >= 1);
  assert.ok(report.aiSignals.some((s) => /AI|synthetic/i.test(s.title)));
  assert.ok(report.aiSignals.some((s) => s.source === 'tool-name' && /ComfyUI/i.test(s.title)));
  assert.ok(report.aiSignals.some((s) => s.source === 'declaration'));
  assert.equal(report.summary.state, 'ai');
  assert.ok(report.pngTexts.some((t) => t.key === 'parameters' && /Steps: 28/.test(t.text)));
  assert.equal(report.camera, null);
  assert.equal(report.gps, null);
});

test('JPEG strip is lossless and removes metadata segments', async () => {
  const original = bytesOf('samples/camera-sample.jpg');
  const clean = stripMetadata(original, 'jpeg');
  assert.equal(sniffFormat(clean), 'jpeg');
  assert.ok(clean.length < original.length);

  const originalSegs = parseJpegSegments(original);
  const cleanSegs = parseJpegSegments(clean);
  const origScan = originalSegs.find((s) => s.marker === 0xda);
  const cleanScan = cleanSegs.find((s) => s.marker === 0xda);
  assert.ok(origScan && cleanScan, 'both files keep an SOS segment');
  assert.deepEqual(clean.subarray(cleanScan.start), original.subarray(origScan.start), 'scan data copied byte-for-byte');
  assert.ok(!cleanSegs.some((s) => s.marker === 0xe1), 'APP1 EXIF/XMP removed');
  assert.ok(cleanSegs.some((s) => s.marker === 0xe0), 'JFIF APP0 kept');

  const after = await inspectImage(clean, { name: 'clean.jpg' });
  assert.equal(after.aiSignals.length, 0);
  assert.equal(after.camera, null);
  assert.equal(after.gps, null);
  assert.equal(after.rows.length, 0);
  assert.equal(after.metadataEmpty, true);
  assert.equal(after.summary.state, 'empty');
});

test('PNG strip is lossless and removes text chunks only', async () => {
  const original = bytesOf('samples/ai-sample.png');
  const clean = stripMetadata(original, 'png');
  assert.equal(sniffFormat(clean), 'png');
  assert.ok(clean.length < original.length);

  const idatOf = (bytes) => concat(parsePngChunks(bytes).filter((c) => c.type === 'IDAT').map((c) => bytes.subarray(c.dataStart, c.dataEnd)));
  assert.deepEqual(idatOf(clean), idatOf(original), 'IDAT pixel data is unchanged');

  const types = parsePngChunks(clean).map((c) => c.type);
  for (const drop of ['tEXt', 'iTXt', 'zTXt', 'eXIf']) assert.ok(!types.includes(drop), `${drop} removed`);
  for (const keep of ['IHDR', 'IDAT', 'IEND']) assert.ok(types.includes(keep), `${keep} kept`);

  const after = await inspectImage(clean, { name: 'clean.png' });
  assert.equal(after.aiSignals.length, 0);
  assert.equal(after.pngTexts.length, 0);
  assert.equal(after.camera, null);
  assert.equal(after.gps, null);
  assert.equal(after.metadataEmpty, true);
  assert.equal(after.summary.state, 'empty');
});

test('stripped images decode to identical pixels (PIL check)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'traceframe-test-'));
  try {
    const pairs = [
      ['samples/camera-sample.jpg', 'camera-sample.jpg', 'jpeg'],
      ['samples/ai-sample.png', 'ai-sample.png', 'png']
    ];
    for (const [rel, name, format] of pairs) {
      const original = bytesOf(rel);
      const clean = stripMetadata(original, format);
      const a = path.join(tmp, `orig-${name}`);
      const b = path.join(tmp, `clean-${name}`);
      fs.writeFileSync(a, original);
      fs.writeFileSync(b, clean);
      const script = [
        'import sys',
        'from PIL import Image',
        'a = Image.open(sys.argv[1]); b = Image.open(sys.argv[2])',
        'assert a.size == b.size and a.mode == b.mode, (a.size, b.size, a.mode, b.mode)',
        'assert a.tobytes() == b.tobytes(), "pixel data differs"',
        'print("identical")'
      ].join('\n');
      const res = spawnSync('python3', ['-c', script, a, b], { encoding: 'utf8' });
      assert.equal(res.status, 0, `PIL check failed for ${name}: ${res.stderr}`);
      assert.match(res.stdout, /identical/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function jpegSegment(marker, payload) {
  const len = payload.length + 2;
  return Uint8Array.from([0xff, marker, (len >> 8) & 0xff, len & 0xff, ...payload]);
}

test('JPEG C2PA marker detection and preservation rules', async () => {
  const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
  const c2paPayload = ascii('c2pa\x00jumb-manifest');
  const iccPayload = ascii('ICC_PROFILE\x00fake-profile-bytes');
  const exifPayload = ascii('Exif\x00\x00fake-exif');
  const comPayload = ascii('secret comment');
  const jfifPayload = ascii('JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00');
  const sos = Uint8Array.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);

  const bytes = concat([
    Uint8Array.from([0xff, 0xd8]),
    jpegSegment(0xe0, jfifPayload),
    jpegSegment(0xe1, exifPayload),
    jpegSegment(0xe2, iccPayload),
    jpegSegment(0xeb, c2paPayload),
    jpegSegment(0xfe, comPayload),
    sos
  ]);

  const container = await inspectContainer(bytes);
  assert.equal(container.c2pa.found, true);
  assert.ok(container.c2pa.evidence.some((e) => /APP11/.test(e)));
  assert.deepEqual(container.comments, ['secret comment']);

  const clean = stripJpegMetadata(bytes);
  const segs = parseJpegSegments(clean);
  const markers = segs.map((s) => s.marker);
  assert.ok(markers.includes(0xe0), 'APP0 kept');
  assert.ok(markers.includes(0xe2), 'APP2 ICC kept');
  assert.ok(!markers.includes(0xe1), 'APP1 dropped');
  assert.ok(!markers.includes(0xeb), 'APP11 C2PA dropped');
  assert.ok(!markers.includes(0xfe), 'COM dropped');
  assert.ok(markers.includes(0xda), 'SOS kept');
  const cleanSos = segs.find((s) => s.marker === 0xda);
  assert.deepEqual(clean.subarray(cleanSos.start), sos, 'scan bytes untouched');

  // inspectImage exposes a boolean flag plus flat evidence strings (container keeps the object).
  const report = await inspectImage(bytes, { name: 'synthetic-c2pa.jpg' });
  assert.equal(report.c2pa, true);
  assert.ok(report.c2paEvidence.some((e) => /APP11/.test(e)));
});

test('PNG strip keeps transparency and color chunks', () => {
  const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const chunk = (type, payload) => concat([
    Uint8Array.from([0, 0, 0, payload.length]),
    ascii(type),
    payload,
    Uint8Array.from([0, 0, 0, 0])
  ]);
  const png = concat([
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', new Uint8Array(13)),
    chunk('tRNS', Uint8Array.from([0, 128])),
    chunk('tEXt', ascii('Comment\x00secret location')),
    chunk('iCCP', ascii('sRGB\x00\x00profile')),
    chunk('IDAT', Uint8Array.from([1, 2, 3, 4, 5])),
    chunk('IEND', new Uint8Array(0))
  ]);
  const clean = stripPngMetadata(png);
  const kept = parsePngChunks(clean).map((c) => c.type);
  assert.deepEqual(kept, ['IHDR', 'tRNS', 'iCCP', 'IDAT', 'IEND']);
});

test('summary never overclaims on clean or unreadable files', async () => {
  const clean = stripMetadata(bytesOf('samples/camera-sample.jpg'), 'jpeg');
  const report = await inspectImage(clean, { name: 'clean.jpg' });
  assert.equal(report.summary.state, 'empty');
  assert.ok(!/authentic|real|verified/i.test(report.summary.label));
  assert.equal(report.c2pa, false);

  const junk = await inspectImage(new Uint8Array([1, 2, 3]));
  assert.equal(junk.format, 'unknown');
  assert.equal(junk.strippable, false);
  assert.equal(junk.summary.state, 'empty');
  assert.throws(() => stripMetadata(junk));
  assert.throws(() => stripMetadata(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]), 'webp'), /only implemented for JPEG and PNG/);
});

test('analyzeSignals flags declared AI source and editor tags', () => {
  const ai = analyzeSignals({
    tags: {
      Software: 'Adobe Photoshop 26.0',
      DigitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
      Make: 'Canon', Model: 'EOS R5'
    }
  });
  assert.equal(ai.declaredAI, true);
  assert.ok(ai.aiSignals.some((s) => s.source === 'declaration'));
  assert.ok(ai.editorSignals.some((s) => /Photoshop/i.test(s.title)));
  assert.ok(ai.camera && ai.camera.make === 'Canon');
  assert.equal(ai.gps, null);

  const xmp = analyzeSignals({ pngTexts: [{ key: 'parameters', text: 'a cat\nNegative prompt: blurry\nSteps: 20, Sampler: Euler a, CFG scale: 7, Seed: 42, Model: sd15', kind: 'tEXt' }] });
  assert.ok(xmp.aiSignals.some((s) => s.source === 'parameters'));
  assert.ok(xmp.aiSignals.some((s) => s.source === 'png-text'));
});

test('helpers format size and filenames', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
  assert.equal(buildFilename('holiday.JPG', 'jpeg'), 'holiday-clean.jpg');
  assert.equal(buildFilename('shot.final.png', 'png'), 'shot.final-clean.png');
  assert.equal(buildFilename('', 'jpeg'), 'image-clean.jpg');
});
