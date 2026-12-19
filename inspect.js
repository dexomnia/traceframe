import * as exifr from './vendor/exifr-full.mjs';
import {
  inspectContainer, analyzeSignals, getMetadataSummary, sniffFormat,
  stripJpegMetadata, stripPngMetadata, formatBytes
} from './lib.js';

const EXIFR_OPTIONS = {
  tiff: true, ifd0: true, exif: true, gps: true, xmp: true, iptc: true,
  jfif: false, ihdr: false, icc: false, mergeOutput: true,
  translateValues: true, reviveValues: true, sanitize: true
};

export async function inspectImage(bytes, meta = {}) {
  const container = await inspectContainer(bytes);
  let tags = null;
  let parseError = null;
  const parsable = ['jpeg', 'png', 'webp', 'heic', 'avif', 'isobmff'];
  if (parsable.includes(container.format)) {
    try {
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      tags = await exifr.parse(buffer, EXIFR_OPTIONS);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      // exifr throws this for containers that carry no EXIF; the container scan still ran.
      parseError = /Unknown file format/i.test(message) ? null : message;
    }
  }
  if (tags && typeof tags === 'object') {
    // Drop exifr's own failure placeholders if any.
    for (const key of Object.keys(tags)) {
      if (tags[key] === undefined) delete tags[key];
    }
  }
  const signals = analyzeSignals({
    tags,
    pngTexts: container.pngTexts,
    comments: container.comments,
    container
  });
  return {
    name: meta.name || 'image',
    byteLength: bytes.byteLength,
    sizeLabel: formatBytes(bytes.byteLength),
    ...container,
    ...signals,
    summary: getMetadataSummary(signals),
    tags,
    parseError
  };
}

export function stripMetadata(bytes, format = sniffFormat(bytes)) {
  if (format === 'jpeg') return stripJpegMetadata(bytes);
  if (format === 'png') return stripPngMetadata(bytes);
  throw new Error(`Lossless metadata stripping is only implemented for JPEG and PNG (got ${format}).`);
}

export function buildFilename(originalName, format) {
  const base = (originalName || 'image').replace(/\.[^.]+$/, '');
  return `${base}-clean.${format === 'jpeg' ? 'jpg' : format}`;
}
