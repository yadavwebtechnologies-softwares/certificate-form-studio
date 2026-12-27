/* =============================================================
   Certificate Form Studio — js/config.js
   Foundational shared module. Imports nothing.
   Provides: constants, field schema defaults, normalization,
   validation, registry/config loading, asset URL resolution,
   coordinate helpers, storage-key builders, small utilities.
   ============================================================= */

/* -------------------------------------------------------------
   1. APP CONSTANTS
   ------------------------------------------------------------- */

export const APP = Object.freeze({
  NAME: "Certificate Form Studio",
  VERSION: "1.0.0",

  /* Bump SCHEMA_VERSION when the field-config schema changes in
     a way that requires invalidating saved placements. */
  SCHEMA_VERSION: 1,

  /* Bump LAYOUT_VERSION when the saved-layout format changes.
     Storage module migrates or invalidates older versions. */
  LAYOUT_VERSION: 1,

  /* localStorage namespace prefix (certificate-specific keys
     are suffixed by the storage module). */
  STORAGE_PREFIX: "cfs",

  /* Registry path, relative to the site root. */
  REGISTRY_PATH: "assets/certificates/registry.json",

  /* Zoom limits for the preview. */
  ZOOM_MIN: 0.25,
  ZOOM_MAX: 4,
  ZOOM_STEP: 1.15,

  /* Default maximum export long-edge in pixels. High-resolution
     export scales the page up to this cap; never exceeds it. */
  EXPORT_MAX_DIMENSION: 6000,
  EXPORT_DEFAULT_SCALE: 2,

  /* Status-message auto-clear delay (ms) for success messages. */
  STATUS_CLEAR_MS: 4000,
});

/* -------------------------------------------------------------
   2. FIELD TYPES + FONTS
   ------------------------------------------------------------- */

export const FIELD_TYPES = Object.freeze([
  "text",
  "number",
  "date",
  "email",
  "textarea",
  "checkbox",
  "choice",
  "multi-choice",
  "signature",
]);

export const FONTS = Object.freeze([
  { family: "Kalam", label: "Kalam" },
  { family: "Caveat", label: "Caveat" },
  { family: "Patrick Hand", label: "Patrick Hand" },
]);

export const FONT_WEIGHTS = Object.freeze([
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 600, label: "Semi-bold" },
  { value: 700, label: "Bold" },
]);

export const ALIGNMENTS = Object.freeze(["left", "center", "right"]);
export const BASELINES = Object.freeze(["top", "middle", "bottom"]);
export const MARK_TYPES = Object.freeze(["tick", "cross"]);

/* -------------------------------------------------------------
   3. FIELD SCHEMA DEFAULTS
   Every field is normalized against this object before use.
   `page` is ZERO-BASED. `rect` is normalized [x, y, w, h] where
   each value is relative to the original page dimensions.
   ------------------------------------------------------------- */

export const FIELD_DEFAULTS = Object.freeze({
  id: "",
  label: "",
  type: "text",
  page: 0,
  required: false,
  options: [],            // [{ value, label, rect?, markType? }]
  rect: [0, 0, 0.2, 0.05],
  fontSize: 28,           // in ORIGINAL page pixels (export reference)
  minFontSize: 8,
  maxFontSize: 200,
  fontFamily: "Kalam",
  fontWeight: 400,
  textColor: "#1b2a4a",   // default ink color
  textAlign: "left",
  baseline: "middle",
  placeholder: "",
  maxLength: 0,           // 0 = no limit
  multiline: false,
  visible: true,
  defaultValue: "",
  markType: "tick",       // for checkbox-type fields
  letterSpacing: 0,       // extra tracking multiplier (0 = default)
  lineHeight: 1.25,       // for multiline text
  handwriting: null,      // null = inherit global; true/false overrides
});

export const HANDWRITING_DEFAULTS = Object.freeze({
  enabled: true,
  letterJitter: 0.04,     // fraction of font size
  baselineJitter: 0.06,   // fraction of font size
  rotationJitter: 0.03,   // radians
  wordSpacingJitter: 0.08,// fraction of space width
});

/* -------------------------------------------------------------
   4. SMALL SHARED UTILITIES
   ------------------------------------------------------------- */

export function clamp(value, min, max) {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function isFiniteNumber(n) {
  return typeof n === "number" && Number.isFinite(n);
}

export function deepClone(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(deepClone);
  const out = {};
  for (const key of Object.keys(value)) out[key] = deepClone(value[key]);
  return out;
}

export function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/* Deep merge: source values override target values.
   Arrays are replaced wholesale (not merged element-wise). */
export function deepMerge(target, source) {
  const out = isPlainObject(target) ? deepClone(target) : {};
  if (!isPlainObject(source)) return out;
  for (const key of Object.keys(source)) {
    const sv = source[key];
    if (isPlainObject(sv)) {
      out[key] = deepMerge(isPlainObject(out[key]) ? out[key] : {}, sv);
    } else {
      out[key] = deepClone(sv);
    }
  }
  return out;
}

export function debounce(fn, waitMs) {
  let timer = null;
  function debounced(...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn.apply(this, args);
    }, waitMs);
  }
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return debounced;
}

/* -------------------------------------------------------------
   5. COORDINATE HELPERS
   All rects are stored normalized [x, y, w, h] in 0..1.
   ------------------------------------------------------------- */

export function normalizeRect(rect, fallback = FIELD_DEFAULTS.rect) {
  let r = Array.isArray(rect) && rect.length === 4 ? rect : fallback;
  let [x, y, w, h] = r.map((n) => (isFiniteNumber(Number(n)) ? Number(n) : 0));
  w = Math.max(0.001, Math.min(1, w));
  h = Math.max(0.001, Math.min(1, h));
  x = Math.min(1 - w, Math.max(0, x));
  y = Math.min(1 - h, Math.max(0, y));
  return [round4(x), round4(y), round4(w), round4(h)];
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/* Convert a normalized rect to pixel coordinates for a page. */
export function rectToPixels(rect, pageWidth, pageHeight) {
  const [x, y, w, h] = rect;
  return {
    x: x * pageWidth,
    y: y * pageHeight,
    w: w * pageWidth,
    h: h * pageHeight,
  };
}

/* Hit-test a normalized rect against a normalized point. */
export function pointInRect(px, py, rect) {
  const [x, y, w, h] = rect;
  return px >= x && px <= x + w && py >= y && py <= y + h;
}

/* Compute export scale: preferred scale, capped by max dimension. */
export function computeExportScale(pageWidth, pageHeight, preferred = APP.EXPORT_DEFAULT_SCALE) {
  const maxDim = Math.max(pageWidth, pageHeight);
  const cap = APP.EXPORT_MAX_DIMENSION / maxDim;
  return Math.max(1, Math.min(preferred, cap));
}

/* -------------------------------------------------------------
   6. FIELD NORMALIZATION + VALIDATION
   ------------------------------------------------------------- */

/* Fill in defaults and sanitize a raw field definition from JSON.
   Does NOT mutate the input. `pageCount` (optional) validates page. */
export function normalizeField(raw, { pageCount = null, index = 0 } = {}) {
  if (!isPlainObject(raw)) raw = {};

  const f = deepMerge(FIELD_DEFAULTS, raw);

  // Identity
  f.id = String(f.id || `field_${index + 1}`);
  f.label = String(f.label || f.id);

  // Type
  if (!FIELD_TYPES.includes(f.type)) f.type = "text";

  // Page (zero-based)
  const p = Number.isInteger(f.page) ? f.page : 0;
  f.page = pageCount != null ? clamp(p, 0, Math.max(0, pageCount - 1)) : Math.max(0, p);

  // Rect
  f.rect = normalizeRect(f.rect);

  // Font
  f.fontSize = clamp(Number(f.fontSize) || FIELD_DEFAULTS.fontSize, 4, 400);
  f.minFontSize = clamp(Number(f.minFontSize) || FIELD_DEFAULTS.minFontSize, 4, f.fontSize);
  f.maxFontSize = clamp(Number(f.maxFontSize) || FIELD_DEFAULTS.maxFontSize, f.fontSize, 400);
  if (!FONTS.some((x) => x.family === f.fontFamily)) f.fontFamily = FIELD_DEFAULTS.fontFamily;
  f.fontWeight = Number(f.fontWeight) || FIELD_DEFAULTS.fontWeight;
  if (!ALIGNMENTS.includes(f.textAlign)) f.textAlign = "left";
  if (!BASELINES.includes(f.baseline)) f.baseline = "middle";
  f.textColor = typeof f.textColor === "string" && f.textColor.trim()
    ? f.textColor.trim()
    : FIELD_DEFAULTS.textColor;

  // Text behavior
  f.required = Boolean(f.required);
  f.multiline = Boolean(f.multiline) || f.type === "textarea";
  f.visible = f.visible !== false;
  f.maxLength = Math.max(0, Number(f.maxLength) || 0);
  f.placeholder = String(f.placeholder || "");
  f.defaultValue = f.defaultValue == null ? "" : String(f.defaultValue);
  f.letterSpacing = clamp(Number(f.letterSpacing) || 0, -0.2, 0.5);
  f.lineHeight = clamp(Number(f.lineHeight) || 1.25, 0.9, 3);
  if (!MARK_TYPES.includes(f.markType)) f.markType = "tick";

  // Options (checkbox / choice / multi-choice)
  if (Array.isArray(f.options)) {
    f.options = f.options
      .filter(isPlainObject)
      .map((opt, i) => ({
        value: String(opt.value != null ? opt.value : opt.label != null ? opt.label : `option_${i + 1}`),
        label: String(opt.label != null ? opt.label : opt.value != null ? opt.value : `Option ${i + 1}`),
        rect: Array.isArray(opt.rect) ? normalizeRect(opt.rect, f.rect) : null,
        markType: MARK_TYPES.includes(opt.markType) ? opt.markType : f.markType,
      }));
  } else {
    f.options = [];
  }

  // Handwriting override (null = inherit global)
  if (f.handwriting === true || f.handwriting === false) {
    // keep boolean
  } else {
    f.handwriting = null;
  }

  return f;
}

/* Validate a normalized field. Returns array of error strings. */
export function validateField(field) {
  const errors = [];
  if (!field || typeof field !== "object") {
    return ["Field is not an object."];
  }
  if (!field.id) errors.push("Missing id.");
  if (!FIELD_TYPES.includes(field.type)) errors.push(`Unknown type "${field.type}".`);
  if (!Array.isArray(field.rect) || field.rect.length !== 4) {
    errors.push("rect must be [x, y, w, h].");
  } else if (field.rect.some((n) => !isFiniteNumber(n))) {
    errors.push("rect contains a non-numeric value.");
  }
  if (!isFiniteNumber(field.page) || field.page < 0) {
    errors.push("page must be a non-negative integer.");
  }
  if (field.type === "choice" || field.type === "multi-choice") {
    if (!Array.isArray(field.options) || field.options.length === 0) {
      errors.push("Choice field has no options.");
    }
  }
  return errors;
}

/* -------------------------------------------------------------
   7. CERTIFICATE / PAGE NORMALIZATION
   ------------------------------------------------------------- */

/* Normalize a page definition: { index, image, width, height }.
   `image` is resolved to a full URL later by resolveAssetUrl. */
export function normalizePage(raw, index) {
  if (!isPlainObject(raw)) raw = {};
  const width = Number(raw.width);
  const height = Number(raw.height);
  return {
    index,
    image: String(raw.image || ""),
    width: isFiniteNumber(width) && width > 0 ? width : 1000,
    height: isFiniteNumber(height) && height > 0 ? height : 1414,
  };
}

/* Normalize a full certificate config object.
   Returns { id, name, basePath, version, pages, fields, raw }.
   Fields are normalized against the page count. */
export function normalizeCertificate(raw, { id, basePath = "" } = {}) {
  if (!isPlainObject(raw)) raw = {};
  const pages = Array.isArray(raw.pages)
    ? raw.pages.map((p, i) => normalizePage(p, i))
    : [];

  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  const fields = rawFields.map((f, i) =>
    normalizeField(f, { pageCount: pages.length || null, index: i })
  );

  // Ensure field ids are unique; disambiguate duplicates.
  const seen = new Set();
  fields.forEach((f, i) => {
    let n = 1;
    let base = f.id;
    while (seen.has(f.id)) {
      f.id = `${base}_${++n}`;
      if (n > 1000) f.id = `${base}_${i + 1}`;
    }
    seen.add(f.id);
  });

  return {
    id: String(raw.id || id || "certificate"),
    name: String(raw.name || id || "Certificate"),
    basePath,
    version: Number(raw.version) || APP.SCHEMA_VERSION,
    pages,
    fields,
    raw,
  };
}

/* Fields for a specific (zero-based) page. */
export function fieldsForPage(cert, pageIndex) {
  if (!cert || !Array.isArray(cert.fields)) return [];
  return cert.fields.filter((f) => f.page === pageIndex && f.visible !== false);
}

export function findFieldById(cert, fieldId) {
  if (!cert || !Array.isArray(cert.fields)) return null;
  return cert.fields.find((f) => f.id === fieldId) || null;
}

/* -------------------------------------------------------------
   8. ASSET URL RESOLUTION
   ------------------------------------------------------------- */

/* Resolve a path relative to a certificate's basePath.
   Handles absolute paths, root-relative, and relative-to-folder. */
export function resolveAssetUrl(basePath, relativePath) {
  const rel = String(relativePath || "").trim();
  if (!rel) return "";
  if (/^(https?:)?\/\//i.test(rel) || rel.startsWith("/") || rel.startsWith("data:")) {
    return rel;
  }
  const base = basePath.endsWith("/") ? basePath : basePath + "/";
  return base + rel.replace(/^\.?\//, "");
}

/* -------------------------------------------------------------
   9. JSON FETCH HELPERS
   ------------------------------------------------------------- */

/* fetch JSON with a clear, typed error. */
export async function fetchJSON(url, { timeoutMs = 15000 } = {}) {
  if (!url) throw new Error("fetchJSON: empty URL");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(url, { signal: controller.signal, cache: "no-cache" });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error(`Timed out loading ${url}`);
    }
    throw new Error(`Network error loading ${url}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new Error(`Failed to load ${url} (HTTP ${res.status})`);
  }

  let data;
  try {
    data = await res.json();
  } catch (err) {
    throw new Error(`Invalid JSON in ${url}`);
  }
  return data;
}

/* -------------------------------------------------------------
   10. REGISTRY LOADING
   Loads assets/certificates/registry.json and returns a list of
   certificate descriptors:
     { id, name, configPath, config? }
   Each entry may either point to a configPath (fetched later) or
   embed a `config` object inline.
   ------------------------------------------------------------- */

export async function loadRegistry() {
  const data = await fetchJSON(APP.REGISTRY_PATH);

  const list = Array.isArray(data)
    ? data
    : Array.isArray(data && data.certificates)
      ? data.certificates
      : [];

  const out = [];
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!isPlainObject(entry)) continue;
    const id = String(entry.id || "").trim();
    if (!id) continue;

    const configPath = entry.configPath
      ? String(entry.configPath)
      : `assets/certificates/${id}/fields.json`;

    out.push({
      id,
      name: String(entry.name || id),
      configPath,
      config: isPlainObject(entry.config) ? entry.config : null,
    });
  }
  return out;
}

/* Load a single certificate's config (either inline or via fetch),
   then normalize it. Throws a clear Error on failure. */
export async function loadCertificateConfig(descriptor) {
  if (!descriptor || !descriptor.id) {
    throw new Error("loadCertificateConfig: invalid descriptor");
  }

  let raw;
  let basePath = "";

  if (descriptor.config) {
    raw = descriptor.config;
    basePath = descriptor.configPath
      ? descriptor.configPath.replace(/[^/]+$/, "")
      : `assets/certificates/${descriptor.id}/`;
  } else {
    raw = await fetchJSON(descriptor.configPath);
    basePath = descriptor.configPath.replace(/[^/]+$/, "");
  }

  return normalizeCertificate(raw, { id: descriptor.id, basePath });
}

/* -------------------------------------------------------------
   11. STORAGE KEY BUILDERS
   Certificate-specific keys so one certificate's layout never
   overwrites another's.
   ------------------------------------------------------------- */

export function certKey(kind, certId) {
  return `${APP.STORAGE_PREFIX}:${kind}:${certId}`;
}

export function pageLayoutKey(certId, pageIndex) {
  return `${APP.STORAGE_PREFIX}:layout:${certId}:p${pageIndex}`;
}

export function formDataKey(certId) {
  return `${APP.STORAGE_PREFIX}:form:${certId}`;
}

export function preferencesKey() {
  return `${APP.STORAGE_PREFIX}:preferences`;
}

export function signatureKey(certId) {
  return `${APP.STORAGE_PREFIX}:signature:${certId}`;
}

/* -------------------------------------------------------------
   12. FIELD VALUE NORMALIZATION (form data)
   ------------------------------------------------------------- */

/* Normalize a stored/entered value for a given field, producing
   the canonical shape used by renderer, form, storage.
   - text/number/date/email/textarea: string
   - checkbox: boolean
   - choice: string (selected value) or ""
   - multi-choice: string[] (selected values)
   - signature: string (dataURL) or ""
   ------------------------------------------------------------- */
export function normalizeFieldValue(field, rawValue) {
  const type = field ? field.type : "text";

  switch (type) {
    case "checkbox":
      return Boolean(rawValue);

    case "choice": {
      if (rawValue == null || rawValue === "") return "";
      const v = String(rawValue);
      const allowed = (field.options || []).map((o) => o.value);
      return allowed.includes(v) ? v : "";
    }

    case "multi-choice": {
      const arr = Array.isArray(rawValue)
        ? rawValue
        : rawValue != null && rawValue !== ""
          ? [rawValue]
          : [];
      const allowed = new Set((field.options || []).map((o) => o.value));
      const out = [];
      for (const v of arr.map(String)) {
        if (allowed.has(v) && !out.includes(v)) out.push(v);
      }
      return out;
    }

    case "signature":
      return typeof rawValue === "string" && rawValue.startsWith("data:")
        ? rawValue
        : "";

    case "number": {
      if (rawValue == null) return "";
      const s = String(rawValue).trim();
      if (s === "") return "";
      return Number.isFinite(Number(s)) ? s : "";
    }

    case "date":
      // Keep as ISO yyyy-mm-dd if valid; otherwise empty.
      if (typeof rawValue === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
        return rawValue;
      }
      return "";

    case "email":
    case "text":
    case "textarea":
    default: {
      if (rawValue == null) return "";
      let s = String(rawValue);
      if (field && field.maxLength > 0) s = s.slice(0, field.maxLength);
      return s;
    }
  }
}

/* Default value for a field as a normalized value. */
export function defaultFieldValue(field) {
  return normalizeFieldValue(field, field ? field.defaultValue : "");
}

/* Human-readable display string for a value (used for rendering
   and for export diagnostics). */
export function valueToDisplayString(field, value) {
  if (!field) return "";
  switch (field.type) {
    case "checkbox":
      return value ? "1" : "";
    case "choice": {
      const opt = (field.options || []).find((o) => o.value === value);
      return opt ? opt.label : "";
    }
    case "multi-choice": {
      if (!Array.isArray(value) || value.length === 0) return "";
      const labels = value
        .map((v) => (field.options || []).find((o) => o.value === v))
        .filter(Boolean)
        .map((o) => o.label);
      return labels.join(", ");
    }
    case "signature":
      return value ? "[signature]" : "";
    default:
      return value == null ? "" : String(value);
  }
}

/* Export a snapshot of defaults for diagnostics/tests. */
export const CONFIG_SNAPSHOT = Object.freeze({
  APP,
  FIELD_TYPES,
  FONTS,
  FONT_WEIGHTS,
  ALIGNMENTS,
  BASELINES,
  MARK_TYPES,
  FIELD_DEFAULTS,
  HANDWRITING_DEFAULTS,
});
