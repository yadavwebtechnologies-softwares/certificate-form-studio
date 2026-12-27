/* =============================================================
   Certificate Form Studio — js/storage.js
   Versioned, per-certificate persistence over localStorage.
   Imports from ./config.js only.

   Storage keys (built by config.js):
     cfs:layout:<certId>:p<pageIndex>  -> page placement overrides
     cfs:form:<certId>                 -> form field values
     cfs:signature:<certId>            -> signature data URL
     cfs:preferences                   -> global UI/app preferences
   ============================================================= */

import {
  APP,
  deepClone,
  isPlainObject,
  normalizeField,
  pageLayoutKey,
  formDataKey,
  preferencesKey,
  signatureKey,
} from "./config.js";

/* -------------------------------------------------------------
   1. GLOBAL PREFERENCES DEFAULTS
   ------------------------------------------------------------- */

export const PREFERENCES_DEFAULTS = Object.freeze({
  fontFamily: "Kalam",
  fontSize: 28,
  fontWeight: 400,
  handwriting: true,
  zoom: 1,
  placementVisible: true,
});

/* Only these keys are persisted as placement overrides.
   Everything else remains a definition from the certificate JSON. */
export const OVERRIDE_KEYS = Object.freeze([
  "rect",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "textAlign",
  "baseline",
  "multiline",
  "textColor",
  "letterSpacing",
  "lineHeight",
  "visible",
  "handwriting",
]);

/* -------------------------------------------------------------
   2. SAFE localStorage WRAPPERS
   ------------------------------------------------------------- */

let _available = null;

export function storageAvailable() {
  if (_available !== null) return _available;
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      _available = false;
      return _available;
    }
    const probe = "__cfs_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    _available = true;
  } catch (err) {
    _available = false;
  }
  return _available;
}

function safeGetRaw(key) {
  if (!storageAvailable()) return null;
  try {
    return window.localStorage.getItem(key);
  } catch (err) {
    console.warn(`[storage] getItem failed for "${key}":`, err);
    return null;
  }
}

function safeSetRaw(key, value) {
  if (!storageAvailable()) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    // QuotaExceededError or SecurityError
    console.warn(`[storage] setItem failed for "${key}":`, err);
    return false;
  }
}

function safeRemoveRaw(key) {
  if (!storageAvailable()) return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch (err) {
    console.warn(`[storage] removeItem failed for "${key}":`, err);
    return false;
  }
}

function safeGetJSON(key) {
  const raw = safeGetRaw(key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[storage] malformed JSON in "${key}" — ignoring.`);
    return null;
  }
}

function safeSetJSON(key, value) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch (err) {
    console.warn(`[storage] JSON.stringify failed for "${key}":`, err);
    return false;
  }
  return safeSetRaw(key, serialized);
}

/* -------------------------------------------------------------
   3. OVERRIDE SANITIZATION
   ------------------------------------------------------------- */

/* Keep only override keys; return a plain object. */
export function sanitizeOverrides(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const key of OVERRIDE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      out[key] = deepClone(raw[key]);
    }
  }
  return out;
}

/* Merge stored overrides onto a normalized field definition. */
export function applyFieldOverrides(field, overrides) {
  const safe = sanitizeOverrides(overrides);
  if (Object.keys(safe).length === 0) return field;
  return normalizeField({ ...field, ...safe });
}

/* -------------------------------------------------------------
   4. PAGE LAYOUT STORAGE
   Each page stores:
     { version, schemaVersion, fields: { <fieldId>: { overrides } } }
   Version/schema mismatch -> invalidate (removed) and report.
   ------------------------------------------------------------- */

function layoutEnvelope(fields) {
  return {
    version: APP.LAYOUT_VERSION,
    schemaVersion: APP.SCHEMA_VERSION,
    fields,
  };
}

/* Returns { fields, invalidated }.
   - fields:      { [fieldId]: overrides } (empty when none)
   - invalidated: true when a stored blob was incompatible and removed */
export function loadPageLayout(certId, pageIndex) {
  const key = pageLayoutKey(certId, pageIndex);
  const raw = safeGetJSON(key);

  if (raw == null) {
    return { fields: {}, invalidated: false };
  }

  const compatible =
    isPlainObject(raw) &&
    raw.version === APP.LAYOUT_VERSION &&
    raw.schemaVersion === APP.SCHEMA_VERSION &&
    isPlainObject(raw.fields);

  if (!compatible) {
    console.warn(
      `[storage] Invalidating "${key}" (layout/schema version mismatch).`
    );
    safeRemoveRaw(key);
    return { fields: {}, invalidated: true };
  }

  // Sanitize each field's overrides
  const clean = {};
  for (const fieldId of Object.keys(raw.fields)) {
    const o = sanitizeOverrides(raw.fields[fieldId]);
    if (Object.keys(o).length > 0) clean[fieldId] = o;
  }
  return { fields: clean, invalidated: false };
}

/* Persist the entire override map for a page. Returns boolean. */
export function savePageLayout(certId, pageIndex, fields) {
  const clean = {};
  if (isPlainObject(fields)) {
    for (const fieldId of Object.keys(fields)) {
      const o = sanitizeOverrides(fields[fieldId]);
      if (Object.keys(o).length > 0) clean[fieldId] = o;
    }
  }
  const key = pageLayoutKey(certId, pageIndex);
  if (Object.keys(clean).length === 0) {
    safeRemoveRaw(key);
    return true;
  }
  return safeSetJSON(key, layoutEnvelope(clean));
}

export function clearPageLayout(certId, pageIndex) {
  return safeRemoveRaw(pageLayoutKey(certId, pageIndex));
}

/* Remove layout for every page of a certificate. */
export function clearAllLayouts(certId, pageCount) {
  const n = Number.isInteger(pageCount) && pageCount > 0 ? pageCount : 1;
  let ok = true;
  for (let i = 0; i < n; i++) {
    if (!clearPageLayout(certId, i)) ok = false;
  }
  return ok;
}

/* ---- Field-level override helpers ---- */

export function getFieldOverrides(certId, pageIndex, fieldId) {
  const { fields } = loadPageLayout(certId, pageIndex);
  return fields[fieldId] ? deepClone(fields[fieldId]) : {};
}

/* Replace one field's overrides on a page. An empty object removes
   the override entry entirely. Returns boolean. */
export function setFieldOverrides(certId, pageIndex, fieldId, overrides) {
  const { fields } = loadPageLayout(certId, pageIndex);
  const clean = sanitizeOverrides(overrides);
  if (Object.keys(clean).length === 0) {
    delete fields[fieldId];
  } else {
    fields[fieldId] = clean;
  }
  return savePageLayout(certId, pageIndex, fields);
}

export function resetFieldOverrides(certId, pageIndex, fieldId) {
  return setFieldOverrides(certId, pageIndex, fieldId, {});
}

/* -------------------------------------------------------------
   5. FORM DATA STORAGE
   Stored shape: { version, values: { [fieldId]: value } }
   Values are stored as given; normalization happens on load in
   the field-manager (which knows the field types).
   ------------------------------------------------------------- */

export function loadFormData(certId) {
  const key = formDataKey(certId);
  const raw = safeGetJSON(key);
  if (raw == null) return { values: {}, invalidated: false };

  const compatible =
    isPlainObject(raw) &&
    raw.version === APP.SCHEMA_VERSION &&
    isPlainObject(raw.values);

  if (!compatible) {
    console.warn(`[storage] Invalidating "${key}" (schema mismatch).`);
    safeRemoveRaw(key);
    return { values: {}, invalidated: true };
  }

  return { values: deepClone(raw.values), invalidated: false };
}

export function saveFormData(certId, values) {
  const clean = isPlainObject(values) ? deepClone(values) : {};
  const key = formDataKey(certId);
  return safeSetJSON(key, { version: APP.SCHEMA_VERSION, values: clean });
}

export function clearFormData(certId) {
  return safeRemoveRaw(formDataKey(certId));
}

/* -------------------------------------------------------------
   6. PREFERENCES STORAGE (global, not per certificate)
   ------------------------------------------------------------- */

export function loadPreferences() {
  const raw = safeGetJSON(preferencesKey());
  const out = { ...PREFERENCES_DEFAULTS };
  if (!isPlainObject(raw) || raw.version !== APP.LAYOUT_VERSION) {
    if (raw != null) {
      console.warn("[storage] Preferences version mismatch — using defaults.");
    }
    return out;
  }
  if (isPlainObject(raw.data)) {
    for (const key of Object.keys(PREFERENCES_DEFAULTS)) {
      if (Object.prototype.hasOwnProperty.call(raw.data, key)) {
        out[key] = raw.data[key];
      }
    }
  }
  // Sanitize numeric / enum fields
  if (typeof out.fontFamily !== "string") out.fontFamily = PREFERENCES_DEFAULTS.fontFamily;
  out.fontSize = Number.isFinite(Number(out.fontSize))
    ? Number(out.fontSize)
    : PREFERENCES_DEFAULTS.fontSize;
  out.fontWeight = Number.isFinite(Number(out.fontWeight))
    ? Number(out.fontWeight)
    : PREFERENCES_DEFAULTS.fontWeight;
  out.handwriting = Boolean(out.handwriting);
  out.zoom = Number.isFinite(Number(out.zoom)) && Number(out.zoom) > 0
    ? Number(out.zoom)
    : PREFERENCES_DEFAULTS.zoom;
  out.placementVisible = out.placementVisible !== false;
  return out;
}

/* Partial update: merges into existing preferences and saves. */
export function savePreferences(partial) {
  if (!isPlainObject(partial)) return false;
  const current = loadPreferences();
  const merged = { ...current, ...deepClone(partial) };
  return safeSetJSON(preferencesKey(), {
    version: APP.LAYOUT_VERSION,
    data: merged,
  });
}

export function clearPreferences() {
  return safeRemoveRaw(preferencesKey());
}

/* -------------------------------------------------------------
   7. SIGNATURE STORAGE (per certificate)
   Stored shape: { version, dataUrl }
   ------------------------------------------------------------- */

export function loadSignature(certId) {
  const raw = safeGetJSON(signatureKey(certId));
  if (!isPlainObject(raw)) return "";
  if (raw.version !== APP.LAYOUT_VERSION) {
    safeRemoveRaw(signatureKey(certId));
    return "";
  }
  const v = raw.dataUrl;
  return typeof v === "string" && v.startsWith("data:") ? v : "";
}

export function saveSignature(certId, dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
    return clearSignature(certId);
  }
  return safeSetJSON(signatureKey(certId), {
    version: APP.LAYOUT_VERSION,
    dataUrl,
  });
}

export function clearSignature(certId) {
  return safeRemoveRaw(signatureKey(certId));
}

/* -------------------------------------------------------------
   8. BULK OPERATIONS
   ------------------------------------------------------------- */

/* Wipe all persisted state for one certificate (layout, form,
   signature). Preferences are global and untouched. */
export function clearAllCertificateData(certId, pageCount) {
  let ok = true;
  if (!clearAllLayouts(certId, pageCount)) ok = false;
  if (!clearFormData(certId)) ok = false;
  if (!clearSignature(certId)) ok = false;
  return ok;
}

/* Diagnostic: list every key belonging to this app. */
export function listAppKeys() {
  if (!storageAvailable()) return [];
  const out = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(`${APP.STORAGE_PREFIX}:`)) out.push(key);
    }
  } catch (err) {
    console.warn("[storage] listAppKeys failed:", err);
  }
  return out;
}
