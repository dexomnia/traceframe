# Traceframe

Browser-only image metadata and provenance inspector. Drop in a photo to read its camera, editing, location, AI-generation-marker and C2PA container signals, then strip identifying metadata losslessly from JPEG and PNG. Nothing is uploaded.

Live: https://dexomnia.github.io/traceframe/

## What it does

- **Reads** EXIF, XMP, IPTC, JFIF and PNG text chunks locally using a vendored copy of [exifr](https://github.com/MikeKovarik/exifr) 7.1.3, plus its own JPEG/PNG/WebP container scanners.
- **Flags** camera data, editing software tags, GPS coordinates, IPTC `DigitalSourceType` declarations, generator parameters/negative prompts/workflows, known AI tool names, and C2PA/Content Credentials container markers.
- **Strips losslessly** metadata from JPEG and PNG by removing metadata segments/chunks and copying the compressed pixel data unchanged. Color/transparency-relevant segments and chunks are kept.
- **Never claims authenticity.** No markers does not mean real; metadata can be faked or stripped. C2PA signatures are not verified.

## What it does not do

- No uploads, server, accounts, analytics or third-party requests.
- No machine-learning pixel detection and no AI-probability score.
- No lossless stripping for WebP, AVIF, HEIC/HEIF or GIF (inspection only).
- No C2PA signature verification.

## Development

Requires Node.js 20+ and Python 3 with Pillow only for regenerating demo samples.

```bash
# run locally
python3 -m http.server 8899

# run tests
node --test tests/inspect.test.mjs

# regenerate illustrative demo images (samples/)
python3 tools/make_samples.py
```

There is no build step. `index.html`, `styles.css`, `app.js`, `inspect.js`, `lib.js` and `vendor/` are served as-is.

## Files

- `lib.js` — container parsing, metadata stripping, signal analysis (no DOM).
- `inspect.js` — combines exifr parsing with container inspection.
- `app.js` — UI rendering and events.
- `vendor/exifr-full.mjs` — exifr 7.1.3 (MIT, see `vendor/exifr-LICENSE.txt`).
- `tools/make_samples.py` — regenerates the labeled demo images.
- `content.md` — landing copy and FAQ source.

## License

MIT (see `LICENSE`). Vendored exifr is MIT-licensed separately.
