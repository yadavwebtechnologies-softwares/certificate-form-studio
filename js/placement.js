/* =============================================================
   Certificate Form Studio — js/placement.js
   Placement editor panel: bind controls to a selected field.
   Imports from ./config.js only.

   Factory:
     createPlacementEditor({
       onChange(fieldId, overrides),         // save + re-render
       onResetField(fieldId),                // confirm + reset
       onResetPage(),                        // confirm + reset
       onResetLayout()                       // confirm + reset
     }) -> { selectField, clearSelection, getCurrentFieldId }
   ============================================================= */

import { normalizeRect } from "./config.js";

/* Field types whose controls include text rendering. */
function isTextLikeType(type) {
  return (
    type === "text" ||
    type === "number" ||
    type === "date" ||
    type === "email" ||
    type === "textarea"
  );
}

export function createPlacementEditor(options = {}) {
  const {
    onChange = null,
    onResetField = null,
    onResetPage = null,
    onResetLayout = null,
  } = options;

  /* -------------------------------------------------------------
     DOM references (all queried by ID from index.html)
     ------------------------------------------------------------- */

  const elEmpty = document.getElementById("placement-empty");
  const elControls = document.getElementById("placement-controls");
  const elFieldName = document.getElementById("placement-field-name");
  const elX = document.getElementById("pos-x");
  const elY = document.getElementById("pos-y");
  const elW = document.getElementById("pos-w");
  const elH = document.getElementById("pos-h");
  const elFontSize = document.getElementById("pos-font-size");
  const elFontFamily = document.getElementById("pos-font-family");
  const elFontWeight = document.getElementById("pos-font-weight");
  const elBaseline = document.getElementById("pos-baseline");
  const elMultiline = document.getElementById("pos-multiline");
  const alignButtons = Array.from(document.querySelectorAll(".btn-align"));
  const btnResetField = document.getElementById("btn-reset-field");
  const btnResetPage = document.getElementById("btn-reset-page");
  const btnResetLayout = document.getElementById("btn-reset-layout");

  if (!elEmpty || !elControls || !elFieldName) {
    console.error(
      "[placement] Required placement DOM is missing — " +
        "check index.html IDs (placement-empty, placement-controls, placement-field-name)."
    );
  }

  /* -------------------------------------------------------------
     State
     ------------------------------------------------------------- */

  let currentField = null;
  let currentOverrides = {};

  /* -------------------------------------------------------------
     Effective value helpers
     ------------------------------------------------------------- */

  function hasOverride(key) {
    return Object.prototype.hasOwnProperty.call(currentOverrides, key);
  }

  function effective(key) {
    if (!currentField) return undefined;
    if (hasOverride(key)) return currentOverrides[key];
    return currentField[key];
  }

  function effectiveRect() {
    const r = effective("rect");
    return Array.isArray(r) && r.length === 4
      ? r.slice()
      : [0, 0, 0.2, 0.05];
  }

  function emitChange() {
    if (!currentField || typeof onChange !== "function") return;
    onChange(currentField.id, { ...currentOverrides });
  }

  function setOverride(key, value) {
    currentOverrides = { ...currentOverrides, [key]: value };
    emitChange();
  }

  /* -------------------------------------------------------------
     Populate controls from current field + overrides
     ------------------------------------------------------------- */

  function populate() {
    if (!currentField) return;

    // --- Rect (always enabled) ---
    const rect = effectiveRect();
    if (elX) elX.value = rect[0].toFixed(3);
    if (elY) elY.value = rect[1].toFixed(3);
    if (elW) elW.value = rect[2].toFixed(3);
    if (elH) elH.value = rect[3].toFixed(3);

    // --- Text-related controls ---
    const textLike = isTextLikeType(currentField.type);

    const textControls = [
      elFontSize,
      elFontFamily,
      elFontWeight,
      elBaseline,
      elMultiline,
    ].filter(Boolean);

    for (const c of textControls) c.disabled = !textLike;
    for (const b of alignButtons) b.disabled = !textLike;

    if (textLike) {
      const fontSize = Number(effective("fontSize")) || currentField.fontSize;
      if (elFontSize) elFontSize.value = fontSize;

      if (elFontFamily) {
        elFontFamily.value = effective("fontFamily") || currentField.fontFamily;
      }

      if (elFontWeight) {
        elFontWeight.value = String(
          Number(effective("fontWeight")) || currentField.fontWeight
        );
      }

      if (elBaseline) {
        elBaseline.value = effective("baseline") || currentField.baseline;
      }

      // Multiline behavior per field type
      if (elMultiline) {
        if (currentField.type === "textarea") {
          elMultiline.checked = true;
          elMultiline.disabled = true;
        } else if (currentField.type === "text") {
          elMultiline.checked = Boolean(effective("multiline"));
          elMultiline.disabled = false;
        } else {
          // number / date / email — multiline does not apply
          elMultiline.checked = false;
          elMultiline.disabled = true;
        }
      }

      const align = effective("textAlign") || currentField.textAlign || "left";
      for (const btn of alignButtons) {
        btn.classList.toggle("is-active", btn.dataset.align === align);
      }
    } else {
      // Non-text field: visually clear stale states
      if (elMultiline) {
        elMultiline.checked = false;
        elMultiline.disabled = true;
      }
      for (const btn of alignButtons) btn.classList.remove("is-active");
    }
  }

  /* -------------------------------------------------------------
     Rect input handler
     ------------------------------------------------------------- */

  function applyRectChange(axis, rawValue) {
    if (!currentField) return;
    const parsed = parseFloat(rawValue);
    if (!Number.isFinite(parsed)) return;

    const rect = effectiveRect();
    rect[axis] = parsed;
    const normalized = normalizeRect(rect);

    setOverride("rect", normalized);

    // Re-populate every rect input so clamping of one axis is
    // reflected across the others (e.g. X clamped when W grows).
    if (elX) elX.value = normalized[0].toFixed(3);
    if (elY) elY.value = normalized[1].toFixed(3);
    if (elW) elW.value = normalized[2].toFixed(3);
    if (elH) elH.value = normalized[3].toFixed(3);
  }

  if (elX) elX.addEventListener("change", () => applyRectChange(0, elX.value));
  if (elY) elY.addEventListener("change", () => applyRectChange(1, elY.value));
  if (elW) elW.addEventListener("change", () => applyRectChange(2, elW.value));
  if (elH) elH.addEventListener("change", () => applyRectChange(3, elH.value));

  /* -------------------------------------------------------------
     Font controls
     ------------------------------------------------------------- */

  if (elFontSize) {
    elFontSize.addEventListener("change", () => {
      if (!currentField) return;
      const v = parseFloat(elFontSize.value);
      if (!Number.isFinite(v)) {
        elFontSize.value = effective("fontSize");
        return;
      }
      const min = Number(currentField.minFontSize) || 4;
      const max = Number(currentField.maxFontSize) || 400;
      const size = Math.max(min, Math.min(max, Math.round(v)));
      setOverride("fontSize", size);
      elFontSize.value = size;
    });
  }

  if (elFontFamily) {
    elFontFamily.addEventListener("change", () => {
      if (!currentField) return;
      setOverride("fontFamily", elFontFamily.value);
    });
  }

  if (elFontWeight) {
    elFontWeight.addEventListener("change", () => {
      if (!currentField) return;
      const w = Number(elFontWeight.value);
      if (!Number.isFinite(w)) return;
      setOverride("fontWeight", w);
    });
  }

  if (elBaseline) {
    elBaseline.addEventListener("change", () => {
      if (!currentField) return;
      setOverride("baseline", elBaseline.value);
    });
  }

  if (elMultiline) {
    elMultiline.addEventListener("change", () => {
      if (!currentField) return;
      if (currentField.type === "textarea") {
        // Forced on; ignore user interaction.
        elMultiline.checked = true;
        return;
      }
      setOverride("multiline", elMultiline.checked);
    });
  }

  /* -------------------------------------------------------------
     Alignment buttons
     ------------------------------------------------------------- */

  for (const btn of alignButtons) {
    btn.addEventListener("click", () => {
      if (!currentField) return;
      if (!isTextLikeType(currentField.type)) return;
      const align = btn.dataset.align;
      if (!["left", "center", "right"].includes(align)) return;
      setOverride("textAlign", align);
      for (const b of alignButtons) {
        b.classList.toggle("is-active", b === btn);
      }
    });
  }

  /* -------------------------------------------------------------
     Reset buttons — delegate to app for confirmation + storage
     ------------------------------------------------------------- */

  if (btnResetField) {
    btnResetField.addEventListener("click", () => {
      if (!currentField || typeof onResetField !== "function") return;
      onResetField(currentField.id);
    });
  }

  if (btnResetPage) {
    btnResetPage.addEventListener("click", () => {
      if (typeof onResetPage !== "function") return;
      onResetPage();
    });
  }

  if (btnResetLayout) {
    btnResetLayout.addEventListener("click", () => {
      if (typeof onResetLayout !== "function") return;
      onResetLayout();
    });
  }

  /* -------------------------------------------------------------
     Public API
     ------------------------------------------------------------- */

  function selectField(field, overrides) {
    currentField = field || null;
    currentOverrides =
      overrides && typeof overrides === "object" ? { ...overrides } : {};

    if (!field) {
      if (elEmpty) elEmpty.hidden = false;
      if (elControls) elControls.hidden = true;
      return;
    }

    if (elEmpty) elEmpty.hidden = true;
    if (elControls) elControls.hidden = false;
    if (elFieldName) elFieldName.textContent = field.label || field.id;

    populate();
  }

  function clearSelection() {
    selectField(null, {});
  }

  /* Initial state */
  clearSelection();

  return {
    selectField,
    clearSelection,
    getCurrentFieldId: () => (currentField ? currentField.id : null),
  };
}
