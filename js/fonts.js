/* =============================================================
   Certificate Form Studio — js/fonts.js
   Handwriting font lifecycle: load, verify, fallback.
   Imports from ./config.js only.

   Google Fonts are referenced from index.html:
     Caveat, Kalam, Patrick Hand
   This module waits for them via the Font Loading API so that
   preview and export never render with a fallback font by
   accident. Export code awaits ensureFontsLoaded() first.
   ============================================================= */

import { FONTS, FONT_WEIGHTS } from "./config.js";

/* -------------------------------------------------------------
   1. CONFIGURED FAMILIES / WEIGHTS
   ------------------------------------------------------------- */

/* Families the app expects to be usable, derived from config. */
const EXPECTED_FAMILIES = FONTS.map((f) => f.family);

/* Weights to preload for every family. Kept modest — loading
   fewer weights means faster readiness. Caveat/Patrick Hand only
   ship 400 in practice; requesting unavailable weights is a
   harmless no-op for the Font Loading API. */
const EXPECTED_WEIGHTS = FONT_WEIGHTS.map((w) => w.value);

/* Character sample used when forcing a font load. Includes Latin
   + digits + common punctuation; ensures the browser actually
   fetches the face. Unicode (Assamese etc.) falls back to the
   configured system fallback chain (see fontStackFor()). */
const SAMPLE_TEXT = "AaBbCc 0123456789 .,;:!?()-/&%#@'\"";

/* Fallback stack appended after the requested family. Any
   handwriting font that fails to load will render with these
   system fonts; the app surfaces that state in the status bar. */
const FALLBACK_STACK = [
  "Kalam",
  "Caveat",
  "'Patrick Hand'",
  "cursive",
  "system-ui",
  "sans-serif",
];

/* -------------------------------------------------------------
   2. STATE
   ------------------------------------------------------------- */

let _readyPromise = null;         // Promise resolved once all fonts attempted
let _availability = new Map();    // family -> boolean (last check)
let _loadedOnce = false;

/* -------------------------------------------------------------
   3. FONT LOADING API DETECTION
   ------------------------------------------------------------- */

export function hasFontLoadingAPI() {
  return (
    typeof document !== "undefined" &&
    document.fonts &&
    typeof document.fonts.load === "function" &&
    typeof document.fonts.check === "function"
  );
}

/* -------------------------------------------------------------
   4. LOW-LEVEL LOAD / CHECK
   ------------------------------------------------------------- */

/* Ask the browser to load a specific face. Resolves true if the
   face became available, false if it errored or timed out. */
async function loadFace(family, weight, timeoutMs = 8000) {
  if (!hasFontLoadingAPI()) {
    // Cannot verify — optimistically assume available (system
    // fallback will be used if the family is missing).
    return true;
  }

  const spec = `${weight} 16px "${family}"`;

  let timeoutId = null;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve("timeout"), timeoutMs);
  });

  try {
    const loadPromise = document.fonts.load(spec, SAMPLE_TEXT);
    const result = await Promise.race([loadPromise, timeout]);
    if (result === "timeout") {
      console.warn(`[fonts] Timed out loading ${spec}`);
      return false;
    }
    // load() resolves with an array of loaded faces; empty means
    // the browser could not resolve the face.
    return Array.isArray(result) ? result.length > 0 : true;
  } catch (err) {
    console.warn(`[fonts] Error loading ${spec}:`, err);
    return false;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

/* -------------------------------------------------------------
   5. PUBLIC: load all fonts, once
   ------------------------------------------------------------- */

/* Loads every expected (family, weight) combination and resolves
   once the browser's font set has settled. Always resolves (never
   rejects) — callers do not need try/catch. Returns a summary:

     { ok, failures: [{ family, weight }], unavailableFamilies }
*/
export function ensureFontsLoaded() {
  if (_readyPromise) return _readyPromise;

  _readyPromise = (async () => {
    const failures = [];

    if (!hasFontLoadingAPI()) {
      // Old browser: nothing to await. Report success; fallback
      // stack will be used and the status bar will surface it.
      _loadedOnce = true;
      return {
        ok: true,
        failures: [],
        unavailableFamilies: [],
        apiAvailable: false,
      };
    }

    // Kick off every face load in parallel.
    const tasks = [];
    for (const family of EXPECTED_FAMILIES) {
      for (const weight of EXPECTED_WEIGHTS) {
        tasks.push(
          loadFace(family, weight).then((ok) => {
            if (!ok) failures.push({ family, weight });
            return { family, weight, ok };
          })
        );
      }
    }

    await Promise.all(tasks);

    // Wait for the overall font set to be ready (covers faces we
    // did not request explicitly, e.g. italic).
    try {
      if (document.fonts.ready) await document.fonts.ready;
    } catch (err) {
      console.warn("[fonts] document.fonts.ready rejected:", err);
    }

    // Refresh availability cache for each family.
    _availability.clear();
    const unavailableFamilies = [];
    for (const family of EXPECTED_FAMILIES) {
      const ok = isFontLoaded(family);
      _availability.set(family, ok);
      if (!ok) unavailableFamilies.push(family);
    }

    _loadedOnce = true;
    return {
      ok: failures.length === 0,
      failures,
      unavailableFamilies,
      apiAvailable: true,
    };
  })();

  return _readyPromise;
}

/* -------------------------------------------------------------
   6. PUBLIC: synchronous availability check
   ------------------------------------------------------------- */

/* True if at least one face of the family is currently usable.
   Uses document.fonts.check with a generic weight fallback. */
export function isFontLoaded(family) {
  if (!family) return false;
  if (!hasFontLoadingAPI()) {
    // Cannot verify — assume available; fallback rendering will
    // apply if the family is missing.
    return true;
  }
  try {
    const checks = EXPECTED_WEIGHTS.map((w) =>
      document.fonts.check(`${w} 16px "${family}"`, SAMPLE_TEXT)
    );
    const ok = checks.some(Boolean);
    _availability.set(family, ok);
    return ok;
  } catch (err) {
    console.warn(`[fonts] check failed for "${family}":`, err);
    return false;
  }
}

/* Cached availability. Falls back to a live check on first call. */
export function getCachedAvailability(family) {
  if (_availability.has(family)) return _availability.get(family);
  return isFontLoaded(family);
}

/* True when every expected family has been loaded. */
export function allFontsAvailable() {
  if (!_loadedOnce) return false;
  return EXPECTED_FAMILIES.every((f) => getCachedAvailability(f));
}

/* Families that are missing at the time of the call. */
export function unavailableFamilies() {
  return EXPECTED_FAMILIES.filter((f) => !getCachedAvailability(f));
}

/* Are all fonts ready to render? Convenience alias. */
export function fontsReady() {
  return allFontsAvailable();
}

/* -------------------------------------------------------------
   7. CANVAS FONT STRING BUILDER
   ------------------------------------------------------------- */

/* Build a valid CanvasRenderingContext2D.font value for a family,
   weight and pixel size. Uses the family only if it is available;
   otherwise prepends the configured fallback stack so canvas still
   draws something sane and the caller can detect fallback usage.
   Returns { font, usedFallback, family }. */
export function buildFontString(family, weight, sizePx) {
  const w = Number.isFinite(Number(weight)) ? Number(weight) : 400;
  const size = Math.max(1, Number.isFinite(Number(sizePx)) ? Number(sizePx) : 16);

  const fam = String(family || "Kalam");
  const available = getCachedAvailability(fam);

  if (available) {
    return {
      font: `${w} ${size}px "${fam}", ${FALLBACK_STACK.join(", ")}`,
      usedFallback: false,
      family: fam,
    };
  }

  // Family missing: drop it and rely on the fallback chain so the
  // browser does not block waiting for an unavailable face.
  const fallbackChain = FALLBACK_STACK.filter(
    (f) => f.replace(/^['"]|['"]$/g, "") !== fam
  );
  return {
    font: `${w} ${size}px ${fallbackChain.join(", ")}`,
    usedFallback: true,
    family: fam,
  };
}

/* -------------------------------------------------------------
   8. FONT METRICS HELPER
   Draw-time helper: measure a string using the same font string
   buildFontString produces. Returns { width, font, usedFallback }.
   ------------------------------------------------------------- */
export function measureText(ctx, text, family, weight, sizePx) {
  const { font, usedFallback } = buildFontString(family, weight, sizePx);
  const previous = ctx.font;
  ctx.font = font;
  const width = ctx.measureText(String(text == null ? "" : text)).width;
  ctx.font = previous;
  return { width, font, usedFallback };
}

/* -------------------------------------------------------------
   9. DIAGNOSTICS
   ------------------------------------------------------------- */

export function getFontStatus() {
  return {
    apiAvailable: hasFontLoadingAPI(),
    loadedOnce: _loadedOnce,
    expectedFamilies: EXPECTED_FAMILIES.slice(),
    availability: EXPECTED_FAMILIES.map((family) => ({
      family,
      available: getCachedAvailability(family),
    })),
  };
}

/* Reset cached state (used after a failed load retry). */
export function resetFontState() {
  _readyPromise = null;
  _availability = new Map();
  _loadedOnce = false;
}
