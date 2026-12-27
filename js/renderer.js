/* =============================================================
   Certificate Form Studio — js/renderer.js
   Single rendering engine for preview and export.
   Imports from ./config.js and ./fonts.js only.

   Public API:
     renderPageToCanvas(canvas, options) — the ONLY entry point
     preloadImage(url)                   — shared image cache
     clearImageCache()                   — reset cache
     getEffectiveField(field, overrides) — merge helper

   All drawing is done in ORIGINAL page pixel space after
   ctx.scale(scale, scale) is applied. Fields' normalized rects
   are converted via rectToPixels() so preview and export see
   the same numbers at any scale.
   ============================================================= */

import { HANDWRITING_DEFAULTS, deepMerge, rectToPixels } from "./config.js";
import { ensureFontsLoaded, buildFontString } from "./fonts.js";

/* -------------------------------------------------------------
   1. IMAGE CACHE
   ------------------------------------------------------------- */

const imageCache = new Map(); // url -> Promise<HTMLImageElement | null>

/* Load an image once and cache the promise. Never rejects —
   resolves to null on error (caller decides whether to warn). */
export function preloadImage(url) {
  if (!url) return Promise.resolve(null);
  if (imageCache.has(url)) return imageCache.get(url);

  const promise = new Promise((resolve) => {
    const img = new Image();
    // Only request CORS for absolute http(s) URLs. Relative paths,
    // data URLs and blob URLs must not be treated as cross-origin.
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn(`[renderer] Failed to load image: ${url}`);
      resolve(null);
    };
    img.src = url;
  });

  imageCache.set(url, promise);
  return promise;
}

export function clearImageCache() {
  imageCache.clear();
}

/* -------------------------------------------------------------
   2. DETERMINISTIC RNG (for handwriting jitter)
   Same input -> same output, so preview and export are identical.
   ------------------------------------------------------------- */

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* -------------------------------------------------------------
   3. FONT APPLICATION
   ------------------------------------------------------------- */

/* Set ctx.font for a field using the loaded availability so that
   a missing font falls back deterministically. */
function applyFont(ctx, family, weight, sizePx) {
  const { font } = buildFontString(family, weight, sizePx);
  ctx.font = font;
}

/* -------------------------------------------------------------
   4. TEXT FITTING
   Shrink font size to fit within rect. Wrap only if multiline.
   If still too wide at minFontSize, truncate with ellipsis and
   warn — the caller surfaces truncation to the operator.
   ------------------------------------------------------------- */

/* Word-wrap text into lines whose width fits maxWidth under the
   currently set ctx.font. Handles long unbreakable words by
   hard-breaking them. Preserves explicit newlines. */
function wrapText(ctx, text, maxWidth) {
  if (!text) return [];
  const paragraphs = text.split("\n");
  const lines = [];

  for (const para of paragraphs) {
    if (para === "") {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      lines.push("");
      continue;
    }

    let current = "";
    for (const word of words) {
      const test = current ? current + " " + word : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          // Hard-break the word
          let chunk = "";
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/* Fit text into a pixel rect.
   Returns { size, lines, truncated } — `size` is the font size
   the caller must apply before drawing `lines`. */
function fitText(ctx, text, opts) {
  const {
    maxWidth,
    maxHeight,
    fontSize,
    minFontSize,
    multiline,
    lineHeight,
    fontFamily,
    fontWeight,
  } = opts;

  if (!text) {
    return { size: fontSize, lines: [], truncated: false };
  }

  const startSize = Math.max(fontSize, minFontSize);
  const floor = Math.max(4, minFontSize);

  /* ---- single-line (or non-wrapping) ---- */
  if (!multiline) {
    let size = startSize;
    while (size >= floor) {
      applyFont(ctx, fontFamily, fontWeight, size);
      const w = ctx.measureText(text).width;
      if (w <= maxWidth) {
        return { size, lines: [text], truncated: false };
      }
      size -= 1;
    }
    // Did not fit at floor — ellipsis.
    applyFont(ctx, fontFamily, fontWeight, floor);
    let trunc = text;
    while (trunc.length > 1 && ctx.measureText(trunc + "…").width > maxWidth) {
      trunc = trunc.slice(0, -1);
    }
    return { size: floor, lines: [trunc + "…"], truncated: true };
  }

  /* ---- multiline ---- */
  let size = startSize;
  while (size >= floor) {
    applyFont(ctx, fontFamily, fontWeight, size);
    const lines = wrapText(ctx, text, maxWidth);
    const lineH = size * lineHeight;
    const totalH = lines.length * lineH;
    if (totalH <= maxHeight) {
      return { size, lines, truncated: false };
    }
    size -= 1;
  }

  // Did not fit even at floor — use floor and truncate lines.
  applyFont(ctx, fontFamily, fontWeight, floor);
  const lines = wrapText(ctx, text, maxWidth);
  const lineH = floor * lineHeight;
  const maxLines = Math.max(1, Math.floor(maxHeight / lineH));
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + "…").width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = last + "…";
  }
  return { size: floor, lines, truncated: true };
}

/* -------------------------------------------------------------
   5. TEXT DRAWING
   ------------------------------------------------------------- */

/* Draw one line of text with per-character handwriting jitter.
   Caller must have ctx.font set to the correct size. */
function drawJitteredLine(ctx, text, xLeft, yBaseline, fontSize, jitter, rng) {
  const prevAlign = ctx.textAlign;
  const prevBaseline = ctx.textBaseline;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  let cursorX = xLeft;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const w = ctx.measureText(ch).width;

    if (ch === " ") {
      // Space: advance only, no draw, occasional width jitter
      cursorX += w + (rng() - 0.5) * 2 * fontSize * jitter.wordSpacingJitter * 0.3;
      continue;
    }

    const dx = (rng() - 0.5) * 2 * fontSize * jitter.letterJitter;
    const dy = (rng() - 0.5) * 2 * fontSize * jitter.baselineJitter;
    const rot = (rng() - 0.5) * 2 * jitter.rotationJitter;

    // Pivot around the char's approximate visual center
    const cx = cursorX + w / 2;
    const cy = yBaseline - fontSize * 0.35;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.translate(-cx, -cy);
    ctx.fillText(ch, cursorX + dx, yBaseline + dy);
    ctx.restore();

    cursorX += w;
  }

  ctx.textAlign = prevAlign;
  ctx.textBaseline = prevBaseline;
}

/* Draw a text field's value. Handles fit, alignment, baseline,
   multiline, and optional jitter. */
function drawTextField(ctx, field, text, rectPx, opts) {
  const { globalHandwriting } = opts;

  const handwritingEnabled =
    field.handwriting === null || field.handwriting === undefined
      ? globalHandwriting
      : field.handwriting;

  const fit = fitText(ctx, text, {
    maxWidth: rectPx.w,
    maxHeight: rectPx.h,
    fontSize: field.fontSize,
    minFontSize: field.minFontSize,
    multiline: field.multiline,
    lineHeight: field.lineHeight,
    fontFamily: field.fontFamily,
    fontWeight: field.fontWeight,
  });

  if (fit.truncated) {
    console.warn(
      `[renderer] Field "${field.id}" truncated — text exceeds rect.`
    );
  }
  if (fit.lines.length === 0) return;

  const size = fit.size;
  applyFont(ctx, field.fontFamily, field.fontWeight, size);

  ctx.fillStyle = field.textColor;

  const lineH = size * field.lineHeight;
  const totalTextH = fit.lines.length * lineH;

  // Vertical anchor of the text block within the rect
  let blockTop;
  if (field.baseline === "top") {
    blockTop = rectPx.y;
  } else if (field.baseline === "bottom") {
    blockTop = rectPx.y + rectPx.h - totalTextH;
  } else {
    blockTop = rectPx.y + (rectPx.h - totalTextH) / 2;
  }

  // Approximate visual ascent so that 'alphabetic' baseline lands
  // near the visible top of the text when using 'top'/'middle'.
  const ascentOffset = size * 0.75;

  /* ---- jitter path ---- */
  if (handwritingEnabled) {
    const jitter = HANDWRITING_DEFAULTS;
    const rng = mulberry32(hashString(`${field.id}:${text}`));

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    for (let i = 0; i < fit.lines.length; i++) {
      const line = fit.lines[i];
      if (!line) continue;

      const lineWidth = ctx.measureText(line).width;
      let lineLeft;
      if (field.textAlign === "right") {
        lineLeft = rectPx.x + rectPx.w - lineWidth;
      } else if (field.textAlign === "center") {
        lineLeft = rectPx.x + (rectPx.w - lineWidth) / 2;
      } else {
        lineLeft = rectPx.x;
      }

      const lineBaseline = blockTop + i * lineH + ascentOffset;
      drawJitteredLine(ctx, line, lineLeft, lineBaseline, size, jitter, rng);
    }
    return;
  }

  /* ---- clean path ---- */
  ctx.textBaseline = "alphabetic";

  let xAnchor;
  if (field.textAlign === "right") {
    xAnchor = rectPx.x + rectPx.w;
    ctx.textAlign = "right";
  } else if (field.textAlign === "center") {
    xAnchor = rectPx.x + rectPx.w / 2;
    ctx.textAlign = "center";
  } else {
    xAnchor = rectPx.x;
    ctx.textAlign = "left";
  }

  for (let i = 0; i < fit.lines.length; i++) {
    const line = fit.lines[i];
    if (!line) continue;
    const lineBaseline = blockTop + i * lineH + ascentOffset;
    ctx.fillText(line, xAnchor, lineBaseline);
  }
}

/* -------------------------------------------------------------
   6. MARK DRAWING (checkbox / choice / multi-choice)
   ------------------------------------------------------------- */

/* Draw a tick or cross inside a pixel rect. */
function drawMark(ctx, rectPx, markType, inkColor) {
  const { x, y, w, h } = rectPx;
  const size = Math.min(w, h) * 0.8;
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = Math.max(2, size * 0.13);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (markType === "cross") {
    const half = size * 0.38;
    ctx.beginPath();
    ctx.moveTo(cx - half, cy - half);
    ctx.lineTo(cx + half, cy + half);
    ctx.moveTo(cx + half, cy - half);
    ctx.lineTo(cx - half, cy + half);
    ctx.stroke();
  } else {
    // Tick
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.4, cy - size * 0.02);
    ctx.lineTo(cx - size * 0.08, cy + size * 0.32);
    ctx.lineTo(cx + size * 0.44, cy - size * 0.36);
    ctx.stroke();
  }
  ctx.restore();
}

/* -------------------------------------------------------------
   7. SIGNATURE DRAWING
   ------------------------------------------------------------- */

/* Draw a signature image inside rectPx, preserving aspect ratio
   and centering. Never distorts the signature. */
function drawSignatureImage(ctx, image, rectPx) {
  const imgAspect = image.width / image.height;
  const rectAspect = rectPx.w / rectPx.h;

  let dw;
  let dh;
  if (imgAspect > rectAspect) {
    dw = rectPx.w;
    dh = rectPx.w / imgAspect;
  } else {
    dh = rectPx.h;
    dw = rectPx.h * imgAspect;
  }
  const dx = rectPx.x + (rectPx.w - dw) / 2;
  const dy = rectPx.y + (rectPx.h - dh) / 2;
  ctx.drawImage(image, dx, dy, dw, dh);
}

/* -------------------------------------------------------------
   8. EFFECTIVE FIELD HELPER
   Merge a field's base definition with its stored overrides.
   Exposed so the placement panel and field list use the same
   effective values that the renderer draws.
   ------------------------------------------------------------- */

export function getEffectiveField(field, overrides) {
  if (!field) return null;
  if (!overrides || Object.keys(overrides).length === 0) return field;
  return deepMerge(field, overrides);
}

/* -------------------------------------------------------------
   9. PER-FIELD DISPATCH
   ------------------------------------------------------------- */

async function drawField(ctx, field, value, pageWidth, pageHeight, opts) {
  const { showOutlines, selectedFieldId } = opts;
  const rectPx = rectToPixels(field.rect, pageWidth, pageHeight);

  // Selection / placement outlines (only in placement mode)
  if (showOutlines) {
    ctx.save();
    const selected = field.id === selectedFieldId;
    ctx.strokeStyle = selected
      ? "rgba(37, 99, 235, 0.95)"
      : "rgba(37, 99, 235, 0.35)";
    ctx.lineWidth = selected ? 2 : 1;
    ctx.setLineDash(selected ? [] : [5, 4]);
    ctx.strokeRect(rectPx.x, rectPx.y, rectPx.w, rectPx.h);
    ctx.restore();
  }

  switch (field.type) {
    /* ---- checkbox: single bool in the field rect ---- */
    case "checkbox": {
      if (!value) return;
      drawMark(ctx, rectPx, field.markType, field.textColor);
      return;
    }

    /* ---- choice: single selected option ---- */
    case "choice": {
      if (!value) return;
      const opt = (field.options || []).find((o) => o.value === value);
      if (!opt) return;
      const targetRect = opt.rect || field.rect;
      const px = rectToPixels(targetRect, pageWidth, pageHeight);
      drawMark(ctx, px, opt.markType || field.markType, field.textColor);
      return;
    }

    /* ---- multi-choice: array of selected option values ---- */
    case "multi-choice": {
      if (!Array.isArray(value) || value.length === 0) return;
      for (const v of value) {
        const opt = (field.options || []).find((o) => o.value === v);
        if (!opt) continue;
        const targetRect = opt.rect || field.rect;
        const px = rectToPixels(targetRect, pageWidth, pageHeight);
        drawMark(ctx, px, opt.markType || field.markType, field.textColor);
      }
      return;
    }

    /* ---- signature: data URL -> image, text -> typed signature ---- */
    case "signature": {
      if (typeof value !== "string" || !value) return;

      // Drawn or uploaded signature (data URL) -> render as image
      if (value.startsWith("data:")) {
        const image = await preloadImage(value);
        if (!image) {
          console.warn(
            `[renderer] Signature image failed to load for "${field.id}".`
          );
          return;
        }
        ctx.save();
        drawSignatureImage(ctx, image, rectPx);
        ctx.restore();
        return;
      }

      // Typed signature (plain text) -> render as styled text.
      // Uses typedFont* properties from the field config, falling
      // back to the field's normal font properties if not provided.
      const typedSize = Number(field.typedFontSize) || field.fontSize || 72;
      const typedFamily =
        field.typedFontFamily || field.fontFamily || "Caveat";
      const typedWeight =
        Number(field.typedFontWeight) || field.fontWeight || 400;
      const typedColor =
        field.typedFontColor || field.textColor || "#1b2a4a";

      const typedField = {
        ...field,
        fontSize: typedSize,
        minFontSize: Math.max(8, Math.round(typedSize * 0.4)),
        maxFontSize: typedSize,
        fontFamily: typedFamily,
        fontWeight: typedWeight,
        textColor: typedColor,
        textAlign: field.textAlign || "left",
        baseline: "middle",
        multiline: false,
        lineHeight: 1.2,
      };

      drawTextField(ctx, typedField, value, rectPx, opts);
      return;
    }

    /* ---- text-like (text, number, date, email, textarea) ---- */
    default: {
      if (value == null) return;
      if (value === "") return;
      // 0 is a valid value; String(0) = "0"
      const text = String(value);
      if (!text) return;
      drawTextField(ctx, field, text, rectPx, opts);
    }
  }
}

/* -------------------------------------------------------------
   10. MAIN RENDER ENTRY POINT
   ------------------------------------------------------------- */

/* Render a page onto a canvas.
   options:
     page              { width, height, image }  normalized page
     backgroundURL     resolved URL for page background image
     fields            array of { field, value, overrides }
                       — one per field on this page
     scale             render scale (1 = original page pixels)
     showOutlines      boolean, draw field boundary guides
     selectedFieldId   string or null, highlight this field
     globalHandwriting boolean, default true

   Returns { width, height, scale } — final canvas pixel size. */
export async function renderPageToCanvas(canvas, options) {
  const {
    page,
    backgroundURL = "",
    fields = [],
    scale = 1,
    showOutlines = false,
    selectedFieldId = null,
    globalHandwriting = true,
  } = options || {};

  if (!canvas) throw new Error("renderPageToCanvas: canvas is required.");
  if (!page) throw new Error("renderPageToCanvas: page is required.");
  if (!(page.width > 0) || !(page.height > 0)) {
    throw new Error("renderPageToCanvas: page has invalid dimensions.");
  }

  // Fonts first — guarantees preview and export use loaded faces.
  await ensureFontsLoaded();

  // Background image (optional)
  const bgImage = backgroundURL ? await preloadImage(backgroundURL) : null;
  if (backgroundURL && !bgImage) {
    console.warn(`[renderer] Background image not available: ${backgroundURL}`);
  }

  // Size the canvas
  const W = Math.max(1, Math.round(page.width * scale));
  const H = Math.max(1, Math.round(page.height * scale));
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("renderPageToCanvas: could not get 2D context.");

  // All drawing now happens in original page pixel coordinates.
  ctx.save();
  ctx.scale(scale, scale);

  // Solid white backdrop
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, page.width, page.height);

  // Background artwork
  if (bgImage) {
    try {
      ctx.drawImage(bgImage, 0, 0, page.width, page.height);
    } catch (err) {
      console.warn("[renderer] Failed to draw background image:", err);
    }
  }

  const renderOpts = {
    showOutlines,
    selectedFieldId,
    globalHandwriting,
  };

  // Draw each field
  for (const entry of fields) {
    if (!entry || !entry.field) continue;
    const effective = entry.overrides
      ? getEffectiveField(entry.field, entry.overrides)
      : entry.field;
    if (effective.visible === false) continue;

    try {
      await drawField(
        ctx,
        effective,
        entry.value,
        page.width,
        page.height,
        renderOpts
      );
    } catch (err) {
      console.warn(
        `[renderer] Failed to draw field "${effective.id}":`,
        err
      );
    }
  }

  ctx.restore();

  return { width: W, height: H, scale };
}
