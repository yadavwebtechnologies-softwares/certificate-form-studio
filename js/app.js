/* =============================================================
   Certificate Form Studio — js/app.js
   Orchestrator: wires all modules together.
   ============================================================= */

import {
  APP,
  clamp,
  debounce,
  fieldsForPage,
  normalizeFieldValue,
  resolveAssetUrl,
  pointInRect,
  loadRegistry,
  loadCertificateConfig,
} from "./config.js";

import * as storage from "./storage.js";
import { ensureFontsLoaded } from "./fonts.js";
import { renderPageToCanvas } from "./renderer.js";
import { createFieldManager } from "./field-manager.js";
import { createPlacementEditor } from "./placement.js";
import { createSignaturePad } from "./signature.js";
import { createExporter } from "./export.js";

/* -------------------------------------------------------------
   DOM references
   ------------------------------------------------------------- */

const dom = {
  certSelect: document.getElementById("cert-select"),
  certMeta: document.getElementById("cert-meta"),
  certMetaPages: document.getElementById("cert-meta-pages"),
  certMetaFields: document.getElementById("cert-meta-fields"),

  globalFont: document.getElementById("global-font"),
  globalFontSize: document.getElementById("global-font-size"),
  globalFontWeight: document.getElementById("global-font-weight"),
  globalHandwriting: document.getElementById("global-handwriting"),

  fieldList: document.getElementById("field-list"),

  btnOpenSignature: document.getElementById("btn-open-signature"),
  btnClearSignature: document.getElementById("btn-clear-signature"),
  signatureEnabled: document.getElementById("signature-enabled"),

  btnPrevPage: document.getElementById("btn-prev-page"),
  btnNextPage: document.getElementById("btn-next-page"),
  pageIndicator: document.getElementById("page-indicator"),

  btnZoomIn: document.getElementById("btn-zoom-in"),
  btnZoomOut: document.getElementById("btn-zoom-out"),
  btnZoomFit: document.getElementById("btn-zoom-fit"),
  zoomLabel: document.getElementById("zoom-label"),

  btnTogglePlacement: document.getElementById("btn-toggle-placement"),

  canvasStage: document.getElementById("canvas-stage"),
  previewCanvas: document.getElementById("preview-canvas"),
  previewMessage: document.getElementById("preview-message"),

  statusBar: document.getElementById("status-bar"),

  btnExportPage: document.getElementById("btn-export-page"),
  btnExportAll: document.getElementById("btn-export-all"),
  btnSaveAll: document.getElementById("btn-save-all"),
};

/* -------------------------------------------------------------
   State
   ------------------------------------------------------------- */

const state = {
  registry: [],
  certificate: null,
  pageIndex: 0,
  formValues: {},
  pageOverrides: {},       // { [pageIndex]: { [fieldId]: overrides } }
  selectedFieldId: null,
  zoom: 1,
  preferences: null,
  signatureDataUrl: "",
  signatureEnabled: true,
  renderToken: 0,
  exportInFlight: false,
  clearFormBtn: null,
};

/* -------------------------------------------------------------
   Status bar + preview message helpers
   ------------------------------------------------------------- */

let statusTimer = null;

function setStatus(message, tone = "info") {
  if (!dom.statusBar) return;
  dom.statusBar.textContent = message;
  dom.statusBar.classList.remove("is-success", "is-error", "is-busy");
  if (tone === "success") dom.statusBar.classList.add("is-success");
  else if (tone === "error") dom.statusBar.classList.add("is-error");
  else if (tone === "busy") dom.statusBar.classList.add("is-busy");

  if (statusTimer) clearTimeout(statusTimer);
  if (tone === "success") {
    statusTimer = setTimeout(() => {
      if (dom.statusBar) {
        dom.statusBar.textContent = "Ready.";
        dom.statusBar.classList.remove("is-success", "is-error", "is-busy");
      }
    }, APP.STATUS_CLEAR_MS);
  }
}

function showPreviewMessage(message, isError = false) {
  if (!dom.previewMessage) return;
  dom.previewMessage.textContent = message;
  dom.previewMessage.classList.toggle("is-error", Boolean(isError));
  dom.previewMessage.hidden = false;
}

function hidePreviewMessage() {
  if (!dom.previewMessage) return;
  dom.previewMessage.hidden = true;
}

/* -------------------------------------------------------------
   Confirm modal (promise-based)
   ------------------------------------------------------------- */

function confirmDialog(title, message, confirmLabel = "Confirm") {
  return new Promise((resolve) => {
    const modal = document.getElementById("confirm-modal");
    if (!modal) {
      resolve(window.confirm(message));
      return;
    }

    const titleEl = document.getElementById("confirm-modal-title");
    const msgEl = document.getElementById("confirm-modal-message");
    const okBtn = document.getElementById("btn-confirm-ok");
    const cancelBtn = document.getElementById("btn-confirm-cancel");

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (okBtn) okBtn.textContent = confirmLabel;

    const backdropAndClose = modal.querySelectorAll(
      '[data-close-modal="confirm-modal"]'
    );

    const cleanup = (result) => {
      modal.hidden = true;
      if (okBtn) okBtn.removeEventListener("click", onOk);
      if (cancelBtn) cancelBtn.removeEventListener("click", onCancel);
      document.removeEventListener("keydown", onKey);
      backdropAndClose.forEach((el) =>
        el.removeEventListener("click", onCancel)
      );
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onKey = (e) => {
      if (e.key === "Escape") cleanup(false);
    };

    if (okBtn) okBtn.addEventListener("click", onOk);
    if (cancelBtn) cancelBtn.addEventListener("click", onCancel);
    document.addEventListener("keydown", onKey);
    backdropAndClose.forEach((el) => el.addEventListener("click", onCancel));

    modal.hidden = false;
  });
}

/* -------------------------------------------------------------
   Debounced persistence
   ------------------------------------------------------------- */

const debouncedSaveForm = debounce(() => {
  if (!state.certificate) return;
  storage.saveFormData(state.certificate.id, state.formValues);
}, 300);

const debouncedSavePreferences = debounce(() => {
  storage.savePreferences(state.preferences);
}, 300);

const debouncedRender = debounce(() => {
  renderPreview();
}, 120);

function flushPendingSaves() {
  debouncedSaveForm.cancel();
  debouncedSavePreferences.cancel();
  debouncedRender.cancel();

  if (state.certificate) {
    storage.saveFormData(state.certificate.id, state.formValues);
    for (let i = 0; i < state.certificate.pages.length; i++) {
      storage.savePageLayout(
        state.certificate.id,
        i,
        state.pageOverrides[i] || {}
      );
    }
  }
  if (state.preferences) {
    storage.savePreferences(state.preferences);
  }
}

/* -------------------------------------------------------------
   Helpers — fields and values
   ------------------------------------------------------------- */

function getCurrentPageFields() {
  if (!state.certificate) return [];
  return fieldsForPage(state.certificate, state.pageIndex);
}

function getFieldById(fieldId) {
  if (!state.certificate) return null;
  return state.certificate.fields.find((f) => f.id === fieldId) || null;
}

function getOverridesForField(fieldId, pageIndex = state.pageIndex) {
  const pageMap = state.pageOverrides[pageIndex];
  if (!pageMap) return {};
  return pageMap[fieldId] || {};
}

function getEffectiveRect(field) {
  const ov = getOverridesForField(field.id);
  return Array.isArray(ov.rect) ? ov.rect : field.rect;
}

function isValueValid(field, value) {
  if (!field.required) return true;
  switch (field.type) {
    case "checkbox":    return value === true;
    case "choice":      return typeof value === "string" && value !== "";
    case "multi-choice":return Array.isArray(value) && value.length > 0;
    case "signature":   return typeof value === "string" && value.startsWith("data:");
    case "number":      return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));
    case "date":        return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "email":       return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    default:            return typeof value === "string" && value.trim() !== "";
  }
}

function validatePage(pageIndex) {
  if (!state.certificate) return [];
  const pageFields = fieldsForPage(state.certificate, pageIndex);
  const errors = [];
  for (const field of pageFields) {
    const value = normalizeFieldValue(field, state.formValues[field.id]);
    if (!isValueValid(field, value)) {
      errors.push({ fieldId: field.id, label: field.label, page: pageIndex });
    }
  }
  return errors;
}

function validateAllPages() {
  if (!state.certificate) return [];
  const errors = [];
  for (let i = 0; i < state.certificate.pages.length; i++) {
    errors.push(...validatePage(i));
  }
  return errors;
}

/* -------------------------------------------------------------
   Preview render
   ------------------------------------------------------------- */

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function renderPreview() {
  const token = ++state.renderToken;

  const cert = state.certificate;
  if (!cert || cert.pages.length === 0) {
    showPreviewMessage(
      "No certificate selected. Add a certificate configuration to assets/certificates/registry.json."
    );
    return;
  }

  const page = cert.pages[state.pageIndex];
  if (!page) {
    showPreviewMessage("Page not found.", true);
    return;
  }

  await nextFrame();
  if (token !== state.renderToken) return;

  const stage = dom.canvasStage;
  if (!stage) return;
  const stageRect = stage.getBoundingClientRect();
  const padding = 40;
  const availW = Math.max(120, stageRect.width - padding);
  const availH = Math.max(120, stageRect.height - padding);
  const fitScale = Math.min(availW / page.width, availH / page.height, 1);

  const displayW = Math.max(40, page.width * fitScale * state.zoom);
  const displayH = Math.max(40, page.height * fitScale * state.zoom);

  const dpr = window.devicePixelRatio || 1;
  const renderScale = clamp(
    Math.max(1, state.zoom) * Math.min(2, dpr),
    1,
    3
  );

  const pageFields = fieldsForPage(cert, state.pageIndex);
  const entries = pageFields.map((field) => {
    const overrides = getOverridesForField(field.id);
    let value = state.formValues[field.id];
    if (field.type === "signature" && !state.signatureEnabled) {
      value = "";
    }
    return { field, value, overrides };
  });

  const backgroundURL = resolveAssetUrl(cert.basePath, page.image);
  const globalHandwriting =
    state.preferences && typeof state.preferences.handwriting === "boolean"
      ? state.preferences.handwriting
      : true;

  try {
    await renderPageToCanvas(dom.previewCanvas, {
      page,
      backgroundURL,
      fields: entries,
      scale: renderScale,
      showOutlines: state.preferences.placementVisible,
      selectedFieldId: state.selectedFieldId,
      globalHandwriting,
    });
  } catch (err) {
    if (token !== state.renderToken) return;
    console.error("[app] Render failed:", err);
    showPreviewMessage(`Render failed: ${err.message}`, true);
    setStatus(`Render failed: ${err.message}`, "error");
    return;
  }

  if (token !== state.renderToken) return;
  hidePreviewMessage();

  dom.previewCanvas.style.width = `${displayW}px`;
  dom.previewCanvas.style.height = `${displayH}px`;
  dom.previewCanvas.classList.toggle(
    "is-interactive",
    Boolean(state.preferences.placementVisible)
  );
}

/* -------------------------------------------------------------
   Field list render
   ------------------------------------------------------------- */

function renderFieldList() {
  if (!state.certificate) {
    if (dom.fieldList) {
      dom.fieldList.innerHTML =
        '<p class="hint-text">Select a certificate to load its fields.</p>';
    }
    return;
  }

  const fields = getCurrentPageFields();
  fieldManager.render(fields, state.formValues, {
    selectedFieldId: state.selectedFieldId,
    pageIndex: state.pageIndex,
    totalPages: state.certificate.pages.length,
  });
}

/* -------------------------------------------------------------
   Certificate meta UI
   ------------------------------------------------------------- */

function updateCertificateMeta() {
  if (!dom.certMeta) return;
  if (!state.certificate) {
    dom.certMeta.hidden = true;
    return;
  }
  dom.certMeta.hidden = false;
  if (dom.certMetaPages) {
    const n = state.certificate.pages.length;
    dom.certMetaPages.textContent = `${n} page${n === 1 ? "" : "s"}`;
  }
  if (dom.certMetaFields) {
    const n = state.certificate.fields.length;
    dom.certMetaFields.textContent = `${n} field${n === 1 ? "" : "s"}`;
  }
}

/* -------------------------------------------------------------
   Page indicator
   ------------------------------------------------------------- */

function updatePageIndicator() {
  if (!dom.pageIndicator) return;
  if (!state.certificate) {
    dom.pageIndicator.textContent = "Page 0 of 0";
    return;
  }
  const total = state.certificate.pages.length;
  dom.pageIndicator.textContent = `Page ${state.pageIndex + 1} of ${total}`;
  if (dom.btnPrevPage) dom.btnPrevPage.disabled = state.pageIndex <= 0;
  if (dom.btnNextPage) dom.btnNextPage.disabled = state.pageIndex >= total - 1;
}

/* -------------------------------------------------------------
   Zoom UI
   ------------------------------------------------------------- */

function updateZoomLabel() {
  if (!dom.zoomLabel) return;
  dom.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
}

function setZoom(newZoom) {
  const z = clamp(newZoom, APP.ZOOM_MIN, APP.ZOOM_MAX);
  state.zoom = z;
  updateZoomLabel();
  renderPreview();
}

function zoomIn() {
  setZoom(state.zoom * APP.ZOOM_STEP);
}
function zoomOut() {
  setZoom(state.zoom / APP.ZOOM_STEP);
}
function zoomFit() {
  setZoom(1);
}

/* -------------------------------------------------------------
   Placement panel visibility
   ------------------------------------------------------------- */

function applyPlacementVisibility() {
  const visible =
    state.preferences && state.preferences.placementVisible !== false;
  const layout = document.querySelector(".app-layout");
  if (layout) layout.classList.toggle("placement-hidden", !visible);
  if (dom.btnTogglePlacement) {
    dom.btnTogglePlacement.setAttribute("aria-pressed", visible ? "true" : "false");
    dom.btnTogglePlacement.classList.toggle("is-active", visible);
  }
}

function togglePlacementPanel(force) {
  const next =
    typeof force === "boolean"
      ? force
      : !state.preferences.placementVisible;
  state.preferences.placementVisible = next;
  applyPlacementVisibility();
  debouncedSavePreferences();
  renderPreview();
}

/* -------------------------------------------------------------
   Field selection
   ------------------------------------------------------------- */

function selectField(fieldId) {
  if (!state.certificate) return;
  const field = state.certificate.fields.find(
    (f) => f.id === fieldId && f.page === state.pageIndex
  );
  if (!field) return;
  if (state.selectedFieldId === fieldId) return;

  state.selectedFieldId = fieldId;
  fieldManager.setSelected(fieldId);
  placementEditor.selectField(field, getOverridesForField(fieldId));

  if (!state.preferences.placementVisible) {
    togglePlacementPanel(true);
  } else {
    renderPreview();
  }
}

function deselectField() {
  if (!state.selectedFieldId) return;
  state.selectedFieldId = null;
  fieldManager.setSelected(null);
  placementEditor.clearSelection();
  renderPreview();
}

/* -------------------------------------------------------------
   Field manager
   ------------------------------------------------------------- */

const fieldManager = createFieldManager({
  container: dom.fieldList,
  onValueChange: (fieldId, value) => handleFieldValueChange(fieldId, value),
  onFieldSelect: (fieldId) => selectField(fieldId),
  onOpenSignature: (fieldId) => handleOpenSignature(fieldId),
});

function handleFieldValueChange(fieldId, value) {
  state.formValues[fieldId] = value;

  // If any signature field links to this field, re-derive the
  // typed signature (drawn signatures remain unaffected).
  if (state.certificate && !state.signatureDataUrl) {
    const hasLinked = state.certificate.fields.some(
      (f) => f.type === "signature" && f.linkToField === fieldId
    );
    if (hasLinked) {
      syncSignatureToFields();
    }
  }

  debouncedSaveForm();
  debouncedRender();
}

/* -------------------------------------------------------------
   Placement editor
   ------------------------------------------------------------- */

const placementEditor = createPlacementEditor({
  onChange: (fieldId, overrides) => handlePlacementChange(fieldId, overrides),
  onResetField: (fieldId) => handleResetField(fieldId),
  onResetPage: () => handleResetPage(),
  onResetLayout: () => handleResetLayout(),
});

function handlePlacementChange(fieldId, overrides) {
  if (!state.certificate) return;
  const pi = state.pageIndex;
  if (!state.pageOverrides[pi]) state.pageOverrides[pi] = {};

  if (!overrides || Object.keys(overrides).length === 0) {
    delete state.pageOverrides[pi][fieldId];
  } else {
    state.pageOverrides[pi][fieldId] = { ...overrides };
  }

  storage.savePageLayout(
    state.certificate.id,
    pi,
    state.pageOverrides[pi]
  );

  renderPreview();
}

async function handleResetField(fieldId) {
  if (!state.certificate) return;
  const field = getFieldById(fieldId);
  if (!field) return;

  storage.resetFieldOverrides(state.certificate.id, state.pageIndex, fieldId);
  if (state.pageOverrides[state.pageIndex]) {
    delete state.pageOverrides[state.pageIndex][fieldId];
  }

  placementEditor.selectField(field, {});
  setStatus(`Reset field "${field.label || field.id}" to defaults.`, "success");
  renderPreview();
}

async function handleResetPage() {
  if (!state.certificate) return;
  const ok = await confirmDialog(
    "Reset page placement?",
    `Clear all field position and appearance overrides on page ${
      state.pageIndex + 1
    }. Field values are not affected.`,
    "Reset Page"
  );
  if (!ok) return;

  const n = Object.keys(state.pageOverrides[state.pageIndex] || {}).length;
  state.pageOverrides[state.pageIndex] = {};
  storage.savePageLayout(state.certificate.id, state.pageIndex, {});

  if (state.selectedFieldId) {
    const field = getFieldById(state.selectedFieldId);
    if (field) placementEditor.selectField(field, {});
  }

  setStatus(`Reset ${n} field override${n === 1 ? "" : "s"} on this page.`, "success");
  renderPreview();
}

async function handleResetLayout() {
  if (!state.certificate) return;
  const ok = await confirmDialog(
    "Reset entire certificate layout?",
    `Clear all position and appearance overrides for every page of "${
      state.certificate.name
    }". Field values are not affected.`,
    "Reset Layout"
  );
  if (!ok) return;

  storage.clearAllLayouts(
    state.certificate.id,
    state.certificate.pages.length
  );
  for (const k of Object.keys(state.pageOverrides)) {
    delete state.pageOverrides[k];
  }
  for (let i = 0; i < state.certificate.pages.length; i++) {
    state.pageOverrides[i] = {};
  }

  if (state.selectedFieldId) {
    const field = getFieldById(state.selectedFieldId);
    if (field) placementEditor.selectField(field, {});
  }

  setStatus("Reset layout for all pages.", "success");
  renderPreview();
}

/* -------------------------------------------------------------
   Signature
   ------------------------------------------------------------- */

const signaturePad = createSignaturePad({
  onSave: (dataUrl) => handleSignatureSave(dataUrl),
  onClose: () => {},
});

async function handleOpenSignature(fieldId) {
  if (!state.certificate) {
    setStatus("Select a certificate first.", "error");
    return;
  }
  let initial = "";
  if (fieldId) {
    initial = state.formValues[fieldId] || "";
  } else {
    initial = state.signatureDataUrl || "";
  }
  await signaturePad.open({ initialDataUrl: initial });
}

function syncSignatureToFields() {
  if (!state.certificate) return;
  const sigFields = state.certificate.fields.filter(
    (f) => f.type === "signature"
  );
  if (sigFields.length === 0) return;

  for (const field of sigFields) {
    let newVal = "";

    if (state.signatureEnabled && state.signatureDataUrl) {
      // Drawn / uploaded signature takes priority.
      newVal = state.signatureDataUrl;
    } else if (state.signatureEnabled && field.linkToField) {
      // Typed signature: derive from the linked field.
      const linked = state.formValues[field.linkToField];
      if (typeof linked === "string" && linked.trim() !== "") {
        newVal = linked.trim();
      }
    }

    state.formValues[field.id] = newVal;
    fieldManager.setValue(field.id, newVal);
  }
}

function handleSignatureSave(dataUrl) {
  if (!state.certificate) return;

  if (dataUrl && dataUrl.startsWith("data:")) {
    state.signatureDataUrl = dataUrl;
    storage.saveSignature(state.certificate.id, dataUrl);
    state.signatureEnabled = true;
    if (dom.signatureEnabled) dom.signatureEnabled.checked = true;
    syncSignatureToFields();
    setStatus("Signature saved.", "success");
  } else {
    state.signatureDataUrl = "";
    storage.clearSignature(state.certificate.id);
    syncSignatureToFields();
    setStatus("Signature cleared.", "success");
  }

  debouncedSaveForm();
  renderPreview();
}

async function handleClearSignature() {
  if (!state.certificate) return;
  if (!state.signatureDataUrl && !state.signatureEnabled) return;

  const ok = await confirmDialog(
    "Clear signature?",
    "Remove the stored signature from this certificate and from any signature fields on the form.",
    "Clear Signature"
  );
  if (!ok) return;

  state.signatureDataUrl = "";
  storage.clearSignature(state.certificate.id);

  const sigFields = state.certificate.fields.filter(
    (f) => f.type === "signature"
  );
  for (const field of sigFields) {
    state.formValues[field.id] = "";
    fieldManager.setValue(field.id, "");
  }

  debouncedSaveForm();
  setStatus("Signature cleared.", "success");
  renderPreview();
}

/* -------------------------------------------------------------
   Page navigation
   ------------------------------------------------------------- */

function goToPage(index) {
  if (!state.certificate) return;
  const total = state.certificate.pages.length;
  const clamped = clamp(index, 0, total - 1);
  if (clamped === state.pageIndex) return;

  state.pageIndex = clamped;
  state.selectedFieldId = null;
  placementEditor.clearSelection();

  updatePageIndicator();
  renderFieldList();
  renderPreview();
}

/* -------------------------------------------------------------
   Certificate loading
   ------------------------------------------------------------- */

async function loadCertificate(descriptor) {
  if (!descriptor) {
    state.certificate = null;
    state.formValues = {};
    state.pageOverrides = {};
    state.pageIndex = 0;
    state.selectedFieldId = null;
    state.signatureDataUrl = "";
    state.zoom = 1;

    updateCertificateMeta();
    updatePageIndicator();
    updateZoomLabel();
    placementEditor.clearSelection();
    renderFieldList();
    renderPreview();
    return;
  }

  try {
    setStatus(`Loading ${descriptor.name}…`, "busy");
    const cert = await loadCertificateConfig(descriptor);

    state.certificate = cert;
    state.pageIndex = 0;
    state.selectedFieldId = null;
    state.zoom = 1;
    state.signatureDataUrl = storage.loadSignature(cert.id);

    const formData = storage.loadFormData(cert.id);
    state.formValues = { ...formData.values };

    // Load page overrides for all pages.
    state.pageOverrides = {};
    for (let i = 0; i < cert.pages.length; i++) {
      const { fields } = storage.loadPageLayout(cert.id, i);
      state.pageOverrides[i] = fields;
    }

    // Ensure signature fields reflect current state on load.
    // Drawn signature takes priority; typed signature derives
    // from linkToField when no drawn signature exists.
    syncSignatureToFields();

    // Update UI
    updateCertificateMeta();
    updatePageIndicator();
    updateZoomLabel();
    placementEditor.clearSelection();
    renderFieldList();
    await renderPreview();
    setStatus(`${cert.name} loaded.`, "success");
  } catch (err) {
    console.error("[app] Failed to load certificate:", err);
    state.certificate = null;
    showPreviewMessage(
      `Could not load certificate: ${err.message}`,
      true
    );
    setStatus(`Failed to load certificate: ${err.message}`, "error");
  }
}

/* -------------------------------------------------------------
   Preferences UI binding
   ------------------------------------------------------------- */

function applyPreferencesToUI() {
  const p = state.preferences;
  if (!p) return;

  if (dom.globalFont) dom.globalFont.value = p.fontFamily;
  if (dom.globalFontSize) dom.globalFontSize.value = p.fontSize;
  if (dom.globalFontWeight)
    dom.globalFontWeight.value = String(p.fontWeight);
  if (dom.globalHandwriting) dom.globalHandwriting.checked = Boolean(p.handwriting);
  if (dom.signatureEnabled) dom.signatureEnabled.checked = state.signatureEnabled;

  applyPlacementVisibility();
  updateZoomLabel();
}

function applyGlobalToAllFields(overrides) {
  if (!state.certificate) return;

  for (const field of state.certificate.fields) {
    const pi = field.page;
    if (!state.pageOverrides[pi]) state.pageOverrides[pi] = {};
    if (!state.pageOverrides[pi][field.id])
      state.pageOverrides[pi][field.id] = {};
    Object.assign(state.pageOverrides[pi][field.id], overrides);
  }

  for (let pi = 0; pi < state.certificate.pages.length; pi++) {
    storage.savePageLayout(
      state.certificate.id,
      pi,
      state.pageOverrides[pi] || {}
    );
  }

  renderPreview();
}

/* -------------------------------------------------------------
   Canvas hit-test (click to select field)
   ------------------------------------------------------------- */

function handleCanvasClick(e) {
  if (!state.certificate) return;
  if (!state.preferences.placementVisible) return;

  const canvas = e.currentTarget;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const normX = (e.clientX - rect.left) / rect.width;
  const normY = (e.clientY - rect.top) / rect.height;

  const pageFields = getCurrentPageFields();
  let hit = null;

  for (let i = pageFields.length - 1; i >= 0; i--) {
    const field = pageFields[i];
    const ov = getOverridesForField(field.id);
    const effectiveVisible =
      ov.visible !== undefined ? ov.visible : field.visible;
    if (effectiveVisible === false) continue;
    const rectToTest = Array.isArray(ov.rect) ? ov.rect : field.rect;
    if (pointInRect(normX, normY, rectToTest)) {
      hit = field;
      break;
    }
  }

  if (hit) {
    selectField(hit.id);
  } else {
    deselectField();
  }
}

/* -------------------------------------------------------------
   Export
   ------------------------------------------------------------- */

function buildExportContext(pageIndex) {
  if (!state.certificate) return null;
  const cert = state.certificate;
  const page = cert.pages[pageIndex];
  if (!page) return null;

  const pageFields = fieldsForPage(cert, pageIndex);
  const fields = pageFields.map((field) => {
    const overrides = (state.pageOverrides[pageIndex] &&
      state.pageOverrides[pageIndex][field.id]) || {};
    let value = state.formValues[field.id];
    if (field.type === "signature" && !state.signatureEnabled) {
      value = "";
    }
    return { field, value, overrides };
  });

  return {
    certificate: cert,
    page,
    backgroundURL: resolveAssetUrl(cert.basePath, page.image),
    fields,
    globalHandwriting:
      state.preferences && typeof state.preferences.handwriting === "boolean"
        ? state.preferences.handwriting
        : true,
  };
}

const exporter = createExporter({
  getExportContext: (pageIndex) => buildExportContext(pageIndex),
  onProgress: ({ message, tone }) => setStatus(message, tone || "busy"),
  scale: APP.EXPORT_DEFAULT_SCALE,
});

async function handleExportPage() {
  if (!state.certificate) {
    setStatus("Select a certificate first.", "error");
    return;
  }
  if (state.exportInFlight) {
    setStatus("Export already running…", "busy");
    return;
  }

  const errors = validatePage(state.pageIndex);
  if (errors.length > 0) {
    // Reveal errors via field-manager if they're on this page
    fieldManager.showErrors(
      errors.map((e) => ({ fieldId: e.fieldId, message: "This field is required." }))
    );
    setStatus(
      `Fix ${errors.length} required field${errors.length === 1 ? "" : "s"} before exporting.`,
      "error"
    );
    return;
  }

  fieldManager.clearErrors();
  flushPendingSaves();

  state.exportInFlight = true;
  try {
    await exporter.exportPage(state.pageIndex);
  } finally {
    state.exportInFlight = false;
  }
}

async function handleExportAll() {
  if (!state.certificate) {
    setStatus("Select a certificate first.", "error");
    return;
  }
  if (state.exportInFlight) {
    setStatus("Export already running…", "busy");
    return;
  }

  const allErrors = validateAllPages();
  if (allErrors.length > 0) {
    // If errors exist on the current page, surface them immediately.
    const currentPageErrors = allErrors.filter(
      (e) => e.page === state.pageIndex
    );
    if (currentPageErrors.length > 0) {
      fieldManager.showErrors(
        currentPageErrors.map((e) => ({
          fieldId: e.fieldId,
          message: "This field is required.",
        }))
      );
    }
    setStatus(
      `Fix ${allErrors.length} required field${
        allErrors.length === 1 ? "" : "s"
      } before exporting.`,
      "error"
    );
    return;
  }

  fieldManager.clearErrors();
  flushPendingSaves();

  state.exportInFlight = true;
  try {
    await exporter.exportAllPages();
  } finally {
    state.exportInFlight = false;
  }
}

async function handleSaveAll() {
  flushPendingSaves();
  setStatus("All changes saved.", "success");
}

/* -------------------------------------------------------------
   Clear form data button (added dynamically)
   ------------------------------------------------------------- */

function installClearFormButton() {
  if (!dom.fieldList) return;
  const section = dom.fieldList.parentElement;
  if (!section) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "btn-clear-form-data";
  btn.className = "btn";
  btn.textContent = "Clear Form Data";
  btn.title = "Remove all values entered in the form fields for this certificate";
  btn.style.marginTop = "10px";
  btn.style.width = "100%";
  btn.addEventListener("click", handleClearFormData);

  section.appendChild(btn);
  state.clearFormBtn = btn;
}

async function handleClearFormData() {
  if (!state.certificate) return;

  const ok = await confirmDialog(
    "Clear form data?",
    `Remove all values entered in every field of "${
      state.certificate.name
    }". Layout settings are preserved.`,
    "Clear Form Data"
  );
  if (!ok) return;

  storage.clearFormData(state.certificate.id);
  state.formValues = {};
  state.signatureDataUrl = "";
  storage.clearSignature(state.certificate.id);
  syncSignatureToFields();

  debouncedSaveForm();
  setStatus("Signature cleared.", "success");
  renderPreview();
}

/* -------------------------------------------------------------
   Event bindings
   ------------------------------------------------------------- */

function bindEvents() {
  if (dom.certSelect) {
    dom.certSelect.addEventListener("change", () => {
      const id = dom.certSelect.value;
      const descriptor = state.registry.find((d) => d.id === id) || null;
      loadCertificate(descriptor);
    });
  }

  if (dom.globalFont) {
    dom.globalFont.addEventListener("change", () => {
      state.preferences.fontFamily = dom.globalFont.value;
      applyGlobalToAllFields({ fontFamily: state.preferences.fontFamily });
      debouncedSavePreferences();
    });
  }

  if (dom.globalFontSize) {
    dom.globalFontSize.addEventListener("change", () => {
      const v = parseFloat(dom.globalFontSize.value);
      if (!Number.isFinite(v)) {
        dom.globalFontSize.value = state.preferences.fontSize;
        return;
      }
      const clamped = clamp(Math.round(v), 4, 400);
      state.preferences.fontSize = clamped;
      dom.globalFontSize.value = clamped;
      applyGlobalToAllFields({ fontSize: clamped });
      debouncedSavePreferences();
    });
  }

  if (dom.globalFontWeight) {
    dom.globalFontWeight.addEventListener("change", () => {
      const w = Number(dom.globalFontWeight.value);
      if (!Number.isFinite(w)) return;
      state.preferences.fontWeight = w;
      applyGlobalToAllFields({ fontWeight: w });
      debouncedSavePreferences();
    });
  }

  if (dom.globalHandwriting) {
    dom.globalHandwriting.addEventListener("change", () => {
      state.preferences.handwriting = dom.globalHandwriting.checked;
      debouncedSavePreferences();
      renderPreview();
    });
  }

  if (dom.btnOpenSignature) {
    dom.btnOpenSignature.addEventListener("click", () =>
      handleOpenSignature(null)
    );
  }

  if (dom.btnClearSignature) {
    dom.btnClearSignature.addEventListener("click", handleClearSignature);
  }

  if (dom.signatureEnabled) {
    dom.signatureEnabled.addEventListener("change", () => {
      state.signatureEnabled = dom.signatureEnabled.checked;
      syncSignatureToFields();
      debouncedSaveForm();
      renderPreview();
    });
  }

  if (dom.btnPrevPage) {
    dom.btnPrevPage.addEventListener("click", () =>
      goToPage(state.pageIndex - 1)
    );
  }
  if (dom.btnNextPage) {
    dom.btnNextPage.addEventListener("click", () =>
      goToPage(state.pageIndex + 1)
    );
  }

  if (dom.btnZoomIn) dom.btnZoomIn.addEventListener("click", zoomIn);
  if (dom.btnZoomOut) dom.btnZoomOut.addEventListener("click", zoomOut);
  if (dom.btnZoomFit) dom.btnZoomFit.addEventListener("click", zoomFit);

  if (dom.btnTogglePlacement) {
    dom.btnTogglePlacement.addEventListener("click", () =>
      togglePlacementPanel()
    );
  }

  if (dom.btnExportPage)
    dom.btnExportPage.addEventListener("click", handleExportPage);
  if (dom.btnExportAll)
    dom.btnExportAll.addEventListener("click", handleExportAll);
  if (dom.btnSaveAll) dom.btnSaveAll.addEventListener("click", handleSaveAll);

  if (dom.previewCanvas) {
    dom.previewCanvas.addEventListener("click", handleCanvasClick);
  }

  window.addEventListener("resize", debouncedRender);
  window.addEventListener("beforeunload", flushPendingSaves);
}

/* -------------------------------------------------------------
   Registry boot
   ------------------------------------------------------------- */

async function populateCertificateSelector() {
  if (!dom.certSelect) return;

  dom.certSelect.innerHTML = "";

  if (state.registry.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No certificates configured";
    dom.certSelect.appendChild(opt);
    dom.certSelect.disabled = true;
    return;
  }

  dom.certSelect.disabled = false;

  // Placeholder option (selected only while choosing).
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select a certificate…";
  dom.certSelect.appendChild(placeholder);

  for (const entry of state.registry) {
    const opt = document.createElement("option");
    opt.value = entry.id;
    opt.textContent = entry.name;
    dom.certSelect.appendChild(opt);
  }
}

/* -------------------------------------------------------------
   Init
   ------------------------------------------------------------- */

async function init() {
  // Fonts first — everything else waits for this.
  try {
    await ensureFontsLoaded();
  } catch (err) {
    console.warn("[app] Font loading issue:", err);
  }

  // Preferences
  state.preferences = storage.loadPreferences();
  state.signatureEnabled = true; // default on

  applyPreferencesToUI();
  updateZoomLabel();
  bindEvents();
  installClearFormButton();

  // Registry
  setStatus("Loading certificates…", "busy");
  try {
    state.registry = await loadRegistry();
  } catch (err) {
    console.error("[app] Registry load failed:", err);
    state.registry = [];
    setStatus(`Failed to load registry: ${err.message}`, "error");
    showPreviewMessage(
      "Could not load assets/certificates/registry.json. " +
        "Add certificates to the registry to begin.",
      true
    );
  }

  await populateCertificateSelector();

  if (state.registry.length > 0) {
    // Auto-select the first certificate.
    const first = state.registry[0];
    if (dom.certSelect) dom.certSelect.value = first.id;
    await loadCertificate(first);
  } else {
    updateCertificateMeta();
    updatePageIndicator();
    placementEditor.clearSelection();
    renderFieldList();
    renderPreview();
  }

  setStatus("Ready.");
}

init();
