# Traceframe copy and SEO

## 1. SEO title and meta description

**Title (54 chars):** `Traceframe: Free Image Metadata Viewer & EXIF Stripper`

**Meta description (134 chars):** `Inspect EXIF, GPS, IPTC and C2PA markers in your browser, then strip metadata losslessly from JPEG and PNG. Free, private, no uploads.`

## 2. Hero

**H1 options**

1. `See what your image files are hiding`
2. `Read image metadata, then strip it losslessly`
3. `Check image metadata and provenance markers in your browser`

**Recommended: option 2.** It names both jobs the tool actually does, matches how people search, and avoids a claim the tool cannot back up.

**Hero subhead (35 words):** Traceframe reads the EXIF, XMP, IPTC, JFIF and PNG text chunks in your image, flags camera data, editing software, GPS coordinates, AI tool names and provenance markers, and strips that metadata without touching a pixel.

**Trust line:** Runs entirely in your browser. No uploads.

## 3. Landing sections

### What it reads

Drop in an image and Traceframe parses it locally with exifr and its own container scanner. You get camera make, model, lens, shutter, aperture, ISO and capture time. You get the Software and CreatorTool tags that show Photoshop, Lightroom, GIMP or a hundred other editors. You get a clear warning when GPS coordinates are embedded. PNG generator text chunks such as `parameters`, `prompt`, `workflow` and `sd-metadata` are surfaced, along with sampling recipes (Steps, Sampler, Seed), negative prompts and ComfyUI-style node workflow JSON. IPTC DigitalSourceType declarations like `trainedAlgorithmicMedia` are reported as declarations. Known AI tool names written into metadata are named. C2PA and Content Credentials container markers (JUMBF, caBX, C2PA chunks) are detected and shown as markers only.

Reading covers JPEG, PNG, WebP, HEIC/HEIF and AVIF. GIF and other containers are identified but only scanned for a provenance marker in the header.

### What it will not tell you

Traceframe does not verify C2PA signatures, so a detected container proves a manifest exists, not that it is valid or that the signer is who they claim. It runs no machine learning on the pixels, so it cannot detect an image that was generated and then fully cleaned. Metadata can be edited, copied from another file, or removed entirely, which means empty metadata proves nothing. A file with no markers is not evidence that a photo is real, and a file with camera tags is not evidence that it was not manipulated. Treat every result as one signal to weigh, never as a verdict.

### How lossless stripping works

Traceframe removes metadata at the container level. For JPEG it walks the segment list and drops the metadata-bearing APP1 to APP15 segments and COM comments, while keeping JFIF (APP0), ICC color profiles (APP2) and the Adobe APP14 transform marker so colors still render the same. For PNG it drops ancillary text and metadata chunks and keeps the critical chunks plus the visual ones: tRNS, gAMA, cHRM, sRGB, iCCP, pHYs, sBIT and bKGD. The compressed pixel data is copied byte for byte, so nothing is re-encoded, quality does not change, and the output usually shrinks only by the size of the removed metadata. Stripping is available for JPEG and PNG; other formats are read-only.

### Who it is for

Photographers scrubbing GPS coordinates before posting. Journalists and researchers checking what a downloaded image claims about itself. Editors who want to hand off a file without a trail of software tags. Marketplace and moderation teams who need a fast first read on provenance markers. Anyone who wants a plain, private tool that does the work on their own machine.

## 4. FAQ

**How do I check if an image was made by AI?**
Upload the file and look at the AI signals panel. Traceframe reports IPTC DigitalSourceType declarations, AI tool names found in Software, CreatorTool, XMP or PNG text chunks, generator parameter recipes such as Steps and Sampler, negative prompt text, and ComfyUI workflow JSON. These are markers written into the file, not a detection of the pixels, so a clean file can still be AI-generated.

**What is C2PA and Content Credentials?**
C2PA is a standard that attaches a signed manifest to an image describing where it came from and how it was edited. Content Credentials is the consumer-facing name for that manifest. Traceframe scans JPEG APP segments, PNG chunks such as caBX, and WebP chunks for these container markers and shows you the evidence it found.

**Does Traceframe verify C2PA signatures?**
No. It only detects that a C2PA or JUMBF container is present. Signature verification, certificate chains and trust decisions are not performed, so treat a marker as a lead to check elsewhere, not as proof.

**How do I remove EXIF and GPS data without losing quality?**
Use the lossless strip on a JPEG or PNG. Traceframe deletes the metadata segments and chunks and copies the compressed pixel data untouched, so there is no re-encoding, no generational quality loss and no resolution change. Taking a screenshot or re-exporting instead would recompress the image and change it.

**Does no metadata mean an image is real?**
No. Metadata can be stripped, edited or copied. An image with empty metadata, or with no C2PA marker, may simply have been cleaned. Traceframe states this explicitly and never labels an image authentic.

**Can metadata be faked?**
Yes. EXIF, XMP and IPTC are plain text and binary fields that any tool can write. Camera names, dates and software tags can all be forged, so treat them as claims made by the file rather than facts about the world.

**Which formats are supported?**
Inspection covers JPEG, PNG, WebP, HEIC/HEIF and AVIF, with GIF and other ISO-BMFF files identified and scanned for header markers. Lossless stripping is implemented for JPEG and PNG only; other formats are read-only.

**What is the difference between lossless stripping and re-exporting?**
Re-exporting decodes and recompresses the pixels, which reduces quality and changes file size. Screenshots also drop metadata but resample the image. Lossless stripping edits only the file structure, leaving the pixel data identical.

**Is Traceframe private?**
Yes. All parsing and stripping run in the browser tab. Files are never uploaded, there is no account and no server processes your image.

**What does the GPS warning mean?**
It means embedded latitude and longitude were found in the EXIF GPS block, which can reveal a location. Stripping a JPEG or PNG removes those coordinates along with the rest of the metadata while keeping colors intact.

## 5. JSON-LD

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      "@id": "https://dexomnia.github.io/traceframe/#app",
      "name": "Traceframe",
      "url": "https://dexomnia.github.io/traceframe/",
      "description": "Free browser-only image metadata and provenance inspector. Read EXIF, XMP, IPTC, JFIF and PNG text chunks, detect C2PA markers, and strip metadata losslessly from JPEG and PNG without uploading files.",
      "applicationCategory": "UtilitiesApplication",
      "operatingSystem": "Any (browser)",
      "browserRequirements": "Requires JavaScript",
      "isAccessibleForFree": true,
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD"
      }
    },
    {
      "@type": "FAQPage",
      "@id": "https://dexomnia.github.io/traceframe/#faq",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "How do I check if an image was made by AI?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Upload the file and look at the AI signals panel. Traceframe reports IPTC DigitalSourceType declarations, AI tool names found in Software, CreatorTool, XMP or PNG text chunks, generator parameter recipes such as Steps and Sampler, negative prompt text, and ComfyUI workflow JSON. These are markers written into the file, not a detection of the pixels, so a clean file can still be AI-generated."
          }
        },
        {
          "@type": "Question",
          "name": "What is C2PA and Content Credentials?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "C2PA is a standard that attaches a signed manifest to an image describing where it came from and how it was edited. Content Credentials is the consumer-facing name for that manifest. Traceframe scans JPEG APP segments, PNG chunks such as caBX, and WebP chunks for these container markers and shows you the evidence it found."
          }
        },
        {
          "@type": "Question",
          "name": "Does Traceframe verify C2PA signatures?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "No. It only detects that a C2PA or JUMBF container is present. Signature verification, certificate chains and trust decisions are not performed, so treat a marker as a lead to check elsewhere, not as proof."
          }
        },
        {
          "@type": "Question",
          "name": "How do I remove EXIF and GPS data without losing quality?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Use the lossless strip on a JPEG or PNG. Traceframe deletes the metadata segments and chunks and copies the compressed pixel data untouched, so there is no re-encoding, no generational quality loss and no resolution change. Taking a screenshot or re-exporting instead would recompress the image and change it."
          }
        },
        {
          "@type": "Question",
          "name": "Does no metadata mean an image is real?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "No. Metadata can be stripped, edited or copied. An image with empty metadata, or with no C2PA marker, may simply have been cleaned. Traceframe states this explicitly and never labels an image authentic."
          }
        },
        {
          "@type": "Question",
          "name": "Can metadata be faked?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Yes. EXIF, XMP and IPTC are plain text and binary fields that any tool can write. Camera names, dates and software tags can all be forged, so treat them as claims made by the file rather than facts about the world."
          }
        },
        {
          "@type": "Question",
          "name": "Which formats are supported?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Inspection covers JPEG, PNG, WebP, HEIC/HEIF and AVIF, with GIF and other ISO-BMFF files identified and scanned for header markers. Lossless stripping is implemented for JPEG and PNG only; other formats are read-only."
          }
        },
        {
          "@type": "Question",
          "name": "What is the difference between lossless stripping and re-exporting?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Re-exporting decodes and recompresses the pixels, which reduces quality and changes file size. Screenshots also drop metadata but resample the image. Lossless stripping edits only the file structure, leaving the pixel data identical."
          }
        },
        {
          "@type": "Question",
          "name": "Is Traceframe private?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "Yes. All parsing and stripping run in the browser tab. Files are never uploaded, there is no account and no server processes your image."
          }
        },
        {
          "@type": "Question",
          "name": "What does the GPS warning mean?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "It means embedded latitude and longitude were found in the EXIF GPS block, which can reveal a location. Stripping a JPEG or PNG removes those coordinates along with the rest of the metadata while keeping colors intact."
          }
        }
      ]
    }
  ]
}
```
