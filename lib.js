// Traceframe core: no DOM, no network. All parsing and stripping stays in the browser.

export const APPEARANCE = {};

const latin1 = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
};

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function sniffFormat(bytes) {
  if (!bytes || bytes.length < 12) return 'unknown';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'gif';
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = latin1(bytes.subarray(8, 12)).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heic';
    return 'isobmff';
  }
  return 'unknown';
}

export const FORMAT_LABELS = {
  jpeg: 'JPEG', png: 'PNG', webp: 'WebP', gif: 'GIF', avif: 'AVIF', heic: 'HEIC / HEIF', isobmff: 'ISO-BMFF image', unknown: 'Unknown'
};

function concat(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/* ------------------------------- JPEG ------------------------------- */

const JPEG_NAMES = {
  0xc0: 'SOF0', 0xc2: 'SOF2', 0xc4: 'DHT', 0xdb: 'DQT', 0xdd: 'DRI', 0xda: 'SOS', 0xd9: 'EOI',
  0xe0: 'APP0', 0xe1: 'APP1', 0xe2: 'APP2', 0xe3: 'APP3', 0xe4: 'APP4', 0xe5: 'APP5', 0xe6: 'APP6',
  0xe7: 'APP7', 0xe8: 'APP8', 0xe9: 'APP9', 0xea: 'APP10', 0xeb: 'APP11', 0xec: 'APP12', 0xed: 'APP13',
  0xee: 'APP14', 0xef: 'APP15', 0xfe: 'COM'
};

export function parseJpegSegments(bytes) {
  if (sniffFormat(bytes) !== 'jpeg') throw new Error('Not a JPEG');
  const segments = [];
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) break;
    let j = i + 1;
    while (j < bytes.length && bytes[j] === 0xff) j++;
    if (j >= bytes.length) break;
    const marker = bytes[j];
    const start = i;
    i = j + 1;
    if (marker === 0xd9) {
      segments.push({ marker, name: 'EOI', start, end: i, dataStart: i, dataEnd: i, standalone: true });
      break;
    }
    if (marker === 0xda) {
      segments.push({ marker, name: 'SOS', start, end: bytes.length, dataStart: i, dataEnd: bytes.length, scan: true });
      break;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xd8) {
      segments.push({ marker, name: JPEG_NAMES[marker] || `0xFF${marker.toString(16)}`, start, end: i, dataStart: i, dataEnd: i, standalone: true });
      continue;
    }
    if (i + 1 >= bytes.length) break;
    const len = (bytes[i] << 8) | bytes[i + 1];
    if (len < 2) break;
    const dataStart = i + 2;
    const end = i + len;
    if (end > bytes.length) {
      segments.push({ marker, name: JPEG_NAMES[marker] || `0xFF${marker.toString(16)}`, start, end: bytes.length, dataStart, dataEnd: bytes.length, truncated: true });
      break;
    }
    segments.push({ marker, name: JPEG_NAMES[marker] || `0xFF${marker.toString(16)}`, start, end, dataStart, dataEnd: end });
    i = end;
  }
  return segments;
}

export function stripJpegMetadata(bytes) {
  const segments = parseJpegSegments(bytes);
  const parts = [bytes.subarray(0, 2)];
  for (const seg of segments) {
    let drop = false;
    if (seg.marker >= 0xe1 && seg.marker <= 0xef) {
      const isICC = seg.marker === 0xe2 && latin1(bytes.subarray(seg.dataStart, Math.min(seg.dataEnd, seg.dataStart + 11))) === 'ICC_PROFILE';
      const isAdobeTransform = seg.marker === 0xee;
      drop = !isICC && !isAdobeTransform;
    } else if (seg.marker === 0xfe) {
      drop = true;
    }
    if (!drop) parts.push(bytes.subarray(seg.start, seg.end));
  }
  return concat(parts);
}

/* -------------------------------- PNG ------------------------------- */

export function parsePngChunks(bytes) {
  if (sniffFormat(bytes) !== 'png') throw new Error('Not a PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length = view.getUint32(i, false);
    const type = latin1(bytes.subarray(i + 4, i + 8));
    const dataStart = i + 8;
    const dataEnd = dataStart + length;
    const end = dataEnd + 4;
    if (end > bytes.length) break;
    chunks.push({ type, length, start: i, dataStart, dataEnd, end });
    i = end;
    if (type === 'IEND') break;
  }
  return chunks;
}

// Any non-critical chunk not on this visual allowlist is dropped.
const PNG_VISUAL_ANCILLARY = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'pHYs', 'sBIT', 'bKGD']);

export function stripPngMetadata(bytes) {
  const chunks = parsePngChunks(bytes);
  const parts = [bytes.subarray(0, 8)];
  for (const c of chunks) {
    const critical = c.type.charCodeAt(0) >= 65 && c.type.charCodeAt(0) <= 90;
    if (critical || PNG_VISUAL_ANCILLARY.has(c.type)) parts.push(bytes.subarray(c.start, c.end));
  }
  return concat(parts);
}

async function inflateZlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function extractPngText(bytes) {
  const chunks = parsePngChunks(bytes);
  const texts = [];
  for (const chunk of chunks) {
    if (!['tEXt', 'zTXt', 'iTXt'].includes(chunk.type)) continue;
    const data = bytes.subarray(chunk.dataStart, chunk.dataEnd);
    try {
      if (chunk.type === 'tEXt') {
        const z = data.indexOf(0);
        if (z < 0) continue;
        texts.push({ key: latin1(data.subarray(0, z)), text: latin1(data.subarray(z + 1)), kind: 'tEXt' });
      } else if (chunk.type === 'zTXt') {
        const z = data.indexOf(0);
        if (z < 0 || z + 2 > data.length) continue;
        const text = await inflateZlib(data.subarray(z + 2));
        texts.push({ key: latin1(data.subarray(0, z)), text: new TextDecoder().decode(text), kind: 'zTXt' });
      } else {
        const z = data.indexOf(0);
        if (z < 0 || z + 4 > data.length) continue;
        const key = latin1(data.subarray(0, z));
        const compFlag = data[z + 1];
        let p = z + 3; // skip compression flag + method
        let next = data.indexOf(0, p);
        if (next < 0) continue;
        p = next + 1; // skip language tag
        next = data.indexOf(0, p);
        if (next < 0) continue;
        p = next + 1; // skip translated keyword
        let textBytes = data.subarray(p);
        if (compFlag === 1) textBytes = await inflateZlib(textBytes);
        texts.push({ key, text: new TextDecoder().decode(textBytes), kind: 'iTXt' });
      }
    } catch {
      // Malformed text chunk: skip it, never fail the whole inspection.
    }
  }
  return texts;
}

/* ------------------------------- WebP ------------------------------- */

export function parseWebpChunks(bytes) {
  if (sniffFormat(bytes) !== 'webp') throw new Error('Not a WebP');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let i = 12;
  while (i + 8 <= bytes.length) {
    const fourcc = latin1(bytes.subarray(i, i + 4));
    const size = view.getUint32(i + 4, true);
    const dataStart = i + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    chunks.push({ fourcc, size, start: i, dataStart, dataEnd });
    i = dataStart + size + (size & 1);
  }
  return chunks;
}

/* --------------------------- container scan ------------------------- */

const C2PA_RE = /\b(c2pa|jumbf?)\b/i;

function bytesHaveMarker(bytes, re = C2PA_RE) {
  // Only inspect metadata-sized slices; caller passes metadata chunks, not pixels.
  return re.test(latin1(bytes));
}

export async function inspectContainer(bytes) {
  const format = sniffFormat(bytes);
  const out = {
    format,
    formatLabel: FORMAT_LABELS[format] || 'Unknown',
    strippable: format === 'jpeg' || format === 'png',
    c2pa: { found: false, evidence: [] },
    comments: [],
    pngTexts: [],
    metadataBlocks: 0,
    pixelNote: format === 'jpeg' || format === 'png' ? 'Lossless metadata strip available' : 'Read-only for this format'
  };

  if (format === 'jpeg') {
    for (const seg of parseJpegSegments(bytes)) {
      const payload = bytes.subarray(seg.dataStart, seg.dataEnd);
      if (seg.marker === 0xfe) {
        const text = latin1(payload).replace(/\0+$/g, '').trim();
        if (text) out.comments.push(text.slice(0, 2000));
        out.metadataBlocks++;
      } else if (seg.marker >= 0xe0 && seg.marker <= 0xef) {
        out.metadataBlocks++;
        if (bytesHaveMarker(payload)) {
          out.c2pa.found = true;
          out.c2pa.evidence.push(`${seg.name} segment contains a provenance/C2PA container marker`);
        }
      }
    }
  } else if (format === 'png') {
    for (const chunk of parsePngChunks(bytes)) {
      if (['IHDR', 'PLTE', 'IDAT', 'IEND'].includes(chunk.type)) continue;
      out.metadataBlocks++;
      if (chunk.type === 'caBX' || /c2pa|jumb/i.test(chunk.type)) {
        out.c2pa.found = true;
        out.c2pa.evidence.push(`PNG ${chunk.type} chunk present`);
      } else if (!PNG_VISUAL_ANCILLARY.has(chunk.type)) {
        if (bytesHaveMarker(bytes.subarray(chunk.dataStart, chunk.dataEnd))) {
          out.c2pa.found = true;
          out.c2pa.evidence.push(`PNG ${chunk.type} chunk contains a provenance marker`);
        }
      }
    }
    out.pngTexts = await extractPngText(bytes);
  } else if (format === 'webp') {
    for (const chunk of parseWebpChunks(bytes)) {
      if (!['EXIF', 'XMP ', 'C2PA', 'C2P ', 'JUMB', 'JUMBF'].includes(chunk.fourcc)) continue;
      out.metadataBlocks++;
      if (chunk.fourcc === 'C2PA' || bytesHaveMarker(bytes.subarray(chunk.dataStart, chunk.dataEnd))) {
        out.c2pa.found = true;
        out.c2pa.evidence.push(`WebP ${chunk.fourcc.trim()} chunk present`);
      }
    }
  } else {
    // Unknown container: look for a provenance marker only in the header area,
    // never declare a full C2PA verification from raw bytes.
    const head = bytes.subarray(0, Math.min(bytes.length, 4096));
    if (bytesHaveMarker(head)) {
      out.c2pa.found = true;
      out.c2pa.evidence.push('Provenance marker bytes found near the file header (not verified)');
    }
  }
  return out;
}

/* --------------------------- metadata logic ------------------------- */

const SKIP_TAG_KEYS = /^(MakerNote|ImageSourceData|PrintImageMatching|ImageUniqueID|Thumbnail|PreviewImage|JpegIF|IFD|ExifIFD|GPSIFD|InteropIFD|ApplicationNotes|XPComment|XPAuthor|XPKeywords|XPSubject|XPTitle|Padding|TiffIFD|UserComment|JFIFVersion|ResolutionUnit|XResolution|YResolution|ImageWidth|ImageHeight|BitDepth|ColorType|Compression|Filter|Interlace)$/i;

function valueText(v) {
  if (v == null) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return String(v);
  if (Array.isArray(v)) {
    if (v.length > 12) return `[${v.length} values]`;
    return v.map((x) => valueText(x)).filter(Boolean).join(', ');
  }
  if (v instanceof Uint8Array || v instanceof ArrayBuffer) return '';
  if (typeof v === 'object') {
    // Small nested objects: flatten one level only.
    return Object.entries(v).map(([k, x]) => `${k}: ${valueText(x)}`).filter((s) => !s.endsWith(': ')).join('; ');
  }
  return '';
}

export function flattenTags(tags) {
  if (!tags || typeof tags !== 'object') return [];
  const rows = [];
  for (const [key, raw] of Object.entries(tags)) {
    if (SKIP_TAG_KEYS.test(key)) continue;
    let v = raw;
    if (v instanceof Uint8Array || v instanceof ArrayBuffer) continue;
    const text = valueText(v).trim();
    if (!text) continue;
    rows.push({ key, value: text.length > 600 ? `${text.slice(0, 599)}…` : text });
  }
  return rows;
}

const DIGITAL_SOURCE_RE = /(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia)/i;
const DIGITAL_CAPTURE_RE = /digitalCapture/i;
const AI_TOOL_RE = /\b(midjourney|stable\s*diffusion|automatic1111|a1111|comfyui|invokeai|fooocus|dall[\s·.-]?e|openai|chatgpt|gpt-image|adobe\s*firefly|firefly|ideogram|leonardo(?:\.ai)?|craiyon|nightcafe|starryai|dreamstudio|imagen|gemini|flux(?:\.1)?|black\s*forest\s*labs|runway|pika(?:\s*labs)?|sora|kling|hailuo|minimax|bing\s*image\s*creator|microsoft\s*designer|playground\s*ai|krea(?:\.ai)?|recraft|grok|meta\s*ai|perchance|artbreeder|wombo)\b/i;
const EDITOR_RE = /\b(photoshop|lightroom|gimp|snapseed|picsart|canva|pixelmator|affinity|capture\s*one|darktable|rawtherapee|topaz|faceapp|remini|luminar|inshot|capcut|photopea|paint\.net|acdsee|corel|picasa|vsco|meitu|beautyplus|facetune|polarr|pixlr|fotor)\b/i;
const TEXT_KEY_RE = /(Software|CreatorTool|Creator|Producer|History|Generator|Application|HostComputer|Parameters|Prompt|Workflow|Comment|Description|Title|DigitalSourceType|SourceType|DerivedFrom|DocumentID|InstanceID|SoftwareAgent)/i;

function clip(s, n = 170) {
  const clean = String(s).replace(/\s+/g, ' ').trim();
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean;
}

function pushUnique(list, item) {
  if (!list.some((x) => x.title === item.title)) list.push(item);
}

export function analyzeSignals({ tags = null, pngTexts = [], comments = [], container = null }) {
  const rows = flattenTags(tags);
  const fields = [];
  for (const row of rows) {
    if (TEXT_KEY_RE.test(row.key)) fields.push({ key: row.key, value: row.value });
  }
  for (const t of pngTexts) {
    const key = t.key || '';
    if (/^(parameters|prompt|workflow|sd-metadata|dream|software|comment|description|title|xml:com\.adobe\.xmp)$/i.test(key) || AI_TOOL_RE.test(t.text) || DIGITAL_SOURCE_RE.test(t.text)) {
      fields.push({ key: `PNG ${key || 'text'}`, value: t.text });
    }
  }
  for (const c of comments) fields.push({ key: 'JPEG comment', value: c });

  const aiSignals = [];
  const editorSignals = [];
  let declaredAI = false;

  for (const f of fields) {
    const value = String(f.value || '');
    if (!value) continue;

    if (DIGITAL_SOURCE_RE.test(value)) {
      declaredAI = true;
      pushUnique(aiSignals, {
        title: 'Metadata declares AI-generated or synthetic content',
        detail: `${f.key} contains "${value.match(DIGITAL_SOURCE_RE)[0]}". IPTC Digital Source Type is a declaration written into the file.`,
        source: 'declaration'
      });
      continue;
    }
    if (DIGITAL_CAPTURE_RE.test(value) && /source/i.test(f.key)) continue;

    const aiMatch = value.match(AI_TOOL_RE);
    if (aiMatch && TEXT_KEY_RE.test(f.key)) {
      pushUnique(aiSignals, {
        title: `AI tool named in metadata: ${aiMatch[0]}`,
        detail: `${f.key}: ${clip(value)}`,
        source: 'tool-name'
      });
    }
    if (/\bSteps:\s*\d+/i.test(value) && /\b(Sampler|CFG scale|Seed|Model):/i.test(value)) {
      pushUnique(aiSignals, {
        title: 'Image-generator parameters found',
        detail: `${f.key} contains a sampling recipe (Steps/Sampler/Seed): ${clip(value)}`,
        source: 'parameters'
      });
    } else if (/\bNegative prompt:/i.test(value)) {
      pushUnique(aiSignals, {
        title: 'Diffusion "Negative prompt" text found',
        detail: `${f.key}: ${clip(value)}`,
        source: 'parameters'
      });
    } else if (/"(class_type|nodes)"\s*:/.test(value) && /(workflow|prompt|comfy)/i.test(f.key + ' ' + value)) {
      pushUnique(aiSignals, {
        title: 'Node-workflow JSON found (ComfyUI-style)',
        detail: `${f.key}: ${clip(value)}`,
        source: 'workflow'
      });
    }
    if (/^PNG (parameters|prompt|workflow|sd-metadata|dream)$/i.test(f.key)) {
      pushUnique(aiSignals, {
        title: `PNG carries generator text chunk "${f.key.slice(4)}"`,
        detail: `${f.key}: ${clip(value)}`,
        source: 'png-text'
      });
    }

    if (!aiMatch) {
      const ed = value.match(EDITOR_RE);
      if (ed && /(Software|CreatorTool|Creator|Producer|History|Application|HostComputer|ProcessingSoftware)/i.test(f.key)) {
        pushUnique(editorSignals, {
          title: ed[0].replace(/\b\w/g, (c) => c.toUpperCase()),
          detail: `${f.key}: ${clip(value, 120)}`
        });
      }
    }
  }

  // Camera capture evidence.
  const get = (...keys) => {
    for (const k of keys) if (tags && tags[k] != null && tags[k] !== '') return tags[k];
    return null;
  };
  const make = get('Make', 'make');
  const model = get('Model', 'model');
  const lens = get('LensModel', 'Lens', 'lensModel');
  const camera = (make || model) ? {
    make: make ? String(make).trim() : '',
    model: model ? String(model).trim() : '',
    lens: lens ? String(lens).trim() : '',
    captured: valueText(get('DateTimeOriginal', 'CreateDate', 'DateTimeDigitized', 'ModifyDate')),
    settings: [
      get('FNumber') != null ? `f/${valueText(get('FNumber'))}` : '',
      get('ExposureTime') != null ? `${valueText(get('ExposureTime'))}s` : '',
      get('ISO') != null ? `ISO ${valueText(get('ISO'))}` : '',
      get('FocalLength') != null ? `${valueText(get('FocalLength'))}mm` : ''
    ].filter(Boolean).join(' · ')
  } : null;
  const software = get('Software', 'software');
  if (software && !editorSignals.length && !aiSignals.some((s) => s.source === 'tool-name' || s.source === 'declaration')) {
    // Generic software tag is still worth showing, but not as an editor claim.
  }

  // GPS.
  let gps = null;
  if (tags && typeof tags.latitude === 'number' && typeof tags.longitude === 'number' &&
      Number.isFinite(tags.latitude) && Number.isFinite(tags.longitude) &&
      (Math.abs(tags.latitude) > 0.000001 || Math.abs(tags.longitude) > 0.000001)) {
    gps = { lat: tags.latitude, lon: tags.longitude };
  }

  let pngTextKeys = pngTexts.map((t) => t.key).filter(Boolean);
  const metadataEmpty = rows.length === 0 && pngTexts.length === 0 && comments.length === 0 && !(container && container.c2pa.found);

  return {
    rows,
    aiSignals,
    declaredAI,
    editorSignals,
    camera,
    gps,
    software: software ? String(software) : '',
    c2pa: !!(container && container.c2pa.found),
    c2paEvidence: container ? container.c2pa.evidence : [],
    metadataEmpty,
    pngTextKeys,
    hasMetadata: !metadataEmpty
  };
}

export function getMetadataSummary(report) {
  // Compact, truthful headline state for the UI. Never returns "authentic".
  if (report.aiSignals.length) return { state: 'ai', label: 'AI-generation markers found' };
  if (report.c2pa) return { state: 'provenance', label: 'Provenance container present; no AI marker in readable metadata' };
  if (report.metadataEmpty) return { state: 'empty', label: 'Almost no metadata found' };
  const bits = [];
  if (report.camera) bits.push('camera data');
  if (report.editorSignals.length) bits.push('editing software');
  if (report.gps) bits.push('location');
  return { state: 'none', label: bits.length ? `No AI-generation markers found (${bits.join(', ')} present)` : 'No AI-generation markers found in readable metadata' };
}
