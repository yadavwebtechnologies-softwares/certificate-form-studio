/* =============================================================
   Certificate Form Studio — js/field-manager.js
   Dynamic field list builder + value binding + validation.
   Imports from ./config.js only.

   Factory:
     createFieldManager({ container, onValueChange, onFieldSelect, onOpenSignature })
       -> { render, setSelected, setValue, validate, showErrors,
            clearErrors, focusField, getFieldElement, getFields }
   ============================================================= */

import { normalizeFieldValue, isPlainObject } from "./config.js";

export function createFieldManager(options) {
  const {
    container,
    onValueChange = () => {},
    onFieldSelect = () => {},
    onOpenSignature = () => {},
  } = options || {};

  if (!container) throw new Error("createFieldManager: container is required.");

  /** @type {Map<string, { root: HTMLElement, hint: HTMLElement, field: object }>} */
  const fieldElements = new Map();

  let currentFields = [];
  let currentValues = {};
  let currentSelectedId = null;

  /* -------------------------------------------------------------
     Value helpers
     ------------------------------------------------------------- */

  function safeValue(field, values) {
    const raw = isPlainObject(values) ? values[field.id] : undefined;
    return normalizeFieldValue(field, raw);
  }

  /* -------------------------------------------------------------
     Per-type control builders
     Every control is wrapped in .field-item-control so the
     field-item click handler knows not to treat control clicks
     as field selection.
     ------------------------------------------------------------- */

  function buildTextField(field, value) {
    const wrap = document.createElement("div");
    wrap.className = "field-item-control";

    const input = document.createElement(field.multiline ? "textarea" : "input");

    if (field.multiline) {
      input.className = "field-item-textarea";
    } else {
      input.className = "field-item-input";
      input.type =
        field.type === "number" ? "number" :
        field.type === "date"   ? "date"   :
        field.type === "email"  ? "email"  :
                                  "text";
    }

    input.value = value == null ? "" : String(value);
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.maxLength > 0) input.maxLength = field.maxLength;

    input.addEventListener("input", () => {
      onValueChange(field.id, normalizeFieldValue(field, input.value));
    });

    wrap.appendChild(input);
    return wrap;
  }

  function buildCheckbox(field, value) {
    const wrap = document.createElement("div");
    wrap.className = "field-item-control";

    const label = document.createElement("label");
    label.className = "field-option";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "field-option-input";
    input.checked = Boolean(value);
    input.addEventListener("change", () => {
      onValueChange(field.id, input.checked);
    });
    label.appendChild(input);

    if (field.placeholder) {
      const lbl = document.createElement("span");
      lbl.className = "field-option-label";
      lbl.textContent = field.placeholder;
      label.appendChild(lbl);
    }

    wrap.appendChild(label);
    return wrap;
  }

  function buildChoice(field, value) {
    const wrap = document.createElement("div");
    wrap.className = "field-item-control field-item-options";

    const groupName = `choice_${field.id}`;

    for (const opt of field.options || []) {
      const label = document.createElement("label");
      label.className = "field-option";

      const input = document.createElement("input");
      input.type = "radio";
      input.className = "field-option-input";
      input.name = groupName;
      input.value = opt.value;
      input.checked = value === opt.value;
      input.addEventListener("change", () => {
        if (input.checked) onValueChange(field.id, opt.value);
      });

      const lbl = document.createElement("span");
      lbl.className = "field-option-label";
      lbl.textContent = opt.label;

      label.appendChild(input);
      label.appendChild(lbl);
      wrap.appendChild(label);
    }

    return wrap;
  }

  function buildMultiChoice(field, value) {
    const wrap = document.createElement("div");
    wrap.className = "field-item-control field-item-options";

    const selected = Array.isArray(value) ? value.slice() : [];

    for (const opt of field.options || []) {
      const label = document.createElement("label");
      label.className = "field-option";

      const input = document.createElement("input");
      input.type = "checkbox";
      input.className = "field-option-input";
      input.value = opt.value;
      input.checked = selected.includes(opt.value);

      input.addEventListener("change", () => {
        const next = new Set(selected);
        if (input.checked) next.add(opt.value);
        else next.delete(opt.value);
        const arr = Array.from(next);
        // Sync local copy so subsequent toggles stay correct.
        selected.length = 0;
        selected.push(...arr);
        onValueChange(field.id, arr);
      });

      const lbl = document.createElement("span");
      lbl.className = "field-option-label";
      lbl.textContent = opt.label;

      label.appendChild(input);
      label.appendChild(lbl);
      wrap.appendChild(label);
    }

    return wrap;
  }

  function buildSignatureField(field, value) {
    const wrap = document.createElement("div");
    wrap.className = "field-item-control";

    const hasSignature =
      typeof value === "string" && value.startsWith("data:");

    if (hasSignature) {
      const img = document.createElement("img");
      img.src = value;
      img.alt = "Signature preview";
      img.style.cssText =
        "display:block;max-width:100%;max-height:64px;margin-bottom:6px;" +
        "border:1px solid var(--border);border-radius:6px;background:#fff;" +
        "object-fit:contain;";
      wrap.appendChild(img);
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn";
    btn.textContent = hasSignature ? "Change Signature" : "Draw Signature";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onOpenSignature(field.id);
    });

    wrap.appendChild(btn);
    return wrap;
  }

  function buildControl(field, value) {
    switch (field.type) {
      case "checkbox":     return buildCheckbox(field, value);
      case "choice":       return buildChoice(field, value);
      case "multi-choice": return buildMultiChoice(field, value);
      case "signature":    return buildSignatureField(field, value);
      default:             return buildTextField(field, value);
    }
  }

  /* -------------------------------------------------------------
     Full field-item builder
     ------------------------------------------------------------- */

  function buildFieldItem(field, value, isSelected) {
    const root = document.createElement("div");
    root.className = "field-item";
    if (isSelected) root.classList.add("is-selected");
    root.dataset.fieldId = field.id;

    root.addEventListener("click", (e) => {
      // Do not select when the click was on an interactive control.
      if (e.target.closest(".field-item-control")) return;
      if (e.target.closest("button")) return;
      onFieldSelect(field.id);
    });

    const labelRow = document.createElement("div");
    labelRow.className = "field-item-label";

    const labelText = document.createElement("span");
    labelText.textContent = field.label || field.id;
    labelRow.appendChild(labelText);

    if (field.required) {
      const req = document.createElement("span");
      req.className = "field-item-required";
      req.textContent = "*";
      labelRow.appendChild(req);
    }

    const typeTag = document.createElement("span");
    typeTag.className = "field-item-type";
    typeTag.textContent = field.type;
    labelRow.appendChild(typeTag);

    root.appendChild(labelRow);

    const control = buildControl(field, value);
    root.appendChild(control);

    const hint = document.createElement("span");
    hint.className = "field-item-hint";
    root.appendChild(hint);

    return { root, hint, field };
  }

  /* -------------------------------------------------------------
     Public API
     ------------------------------------------------------------- */

  function render(fields, values, opts = {}) {
    const {
      selectedFieldId = null,
      pageIndex = 0,
      totalPages = 1,
    } = opts;

    currentFields = Array.isArray(fields) ? fields : [];
    currentValues = isPlainObject(values) ? values : {};
    currentSelectedId = selectedFieldId;

    container.innerHTML = "";
    fieldElements.clear();

    if (currentFields.length === 0) {
      const empty = document.createElement("p");
      empty.className = "hint-text";
      if (totalPages > 1) {
        empty.textContent =
          `Page ${pageIndex + 1} of ${totalPages} has no fillable fields.`;
      } else {
        empty.textContent = "This certificate has no fields defined.";
      }
      container.appendChild(empty);
      return;
    }

    if (totalPages > 1) {
      const header = document.createElement("p");
      header.className = "hint-text";
      header.style.fontWeight = "600";
      header.style.marginTop = "0";
      header.textContent =
        `Page ${pageIndex + 1} of ${totalPages} — ` +
        `${currentFields.length} field${currentFields.length === 1 ? "" : "s"}`;
      container.appendChild(header);
    }

    for (const field of currentFields) {
      const value = safeValue(field, currentValues);
      const el = buildFieldItem(field, value, field.id === currentSelectedId);
      container.appendChild(el.root);
      fieldElements.set(field.id, el);
    }
  }

  function setSelected(fieldId) {
    if (currentSelectedId === fieldId) return;
    if (currentSelectedId && fieldElements.has(currentSelectedId)) {
      fieldElements.get(currentSelectedId).root.classList.remove("is-selected");
    }
    currentSelectedId = fieldId;
    if (fieldId && fieldElements.has(fieldId)) {
      fieldElements.get(fieldId).root.classList.add("is-selected");
    }
  }

  function setValue(fieldId, value) {
    const entry = fieldElements.get(fieldId);
    if (!entry) return;
    const field = entry.field;
    const normalized = normalizeFieldValue(field, value);

    if (field.type === "signature") {
      const oldControl = entry.root.querySelector(".field-item-control");
      if (oldControl) {
        oldControl.replaceWith(buildSignatureField(field, normalized));
      }
      return;
    }

    if (field.type === "checkbox") {
      const input = entry.root.querySelector('input[type="checkbox"]');
      if (input) input.checked = Boolean(normalized);
      return;
    }

    if (field.type === "choice") {
      const inputs = entry.root.querySelectorAll('input[type="radio"]');
      for (const input of inputs) {
        input.checked = input.value === normalized;
      }
      return;
    }

    if (field.type === "multi-choice") {
      const selected = Array.isArray(normalized) ? normalized : [];
      const inputs = entry.root.querySelectorAll('input[type="checkbox"]');
      for (const input of inputs) {
        input.checked = selected.includes(input.value);
      }
      return;
    }

    const input = entry.root.querySelector(
      ".field-item-input, .field-item-textarea"
    );
    if (input) {
      input.value = normalized == null ? "" : String(normalized);
    }
  }

  function validate() {
    const errors = [];
    for (const field of currentFields) {
      const value = safeValue(field, currentValues);
      if (!isValueValid(field, value)) {
        errors.push({ fieldId: field.id, message: errorMessageFor(field) });
      }
    }
    return { valid: errors.length === 0, errors };
  }

  function showErrors(errors) {
    clearErrors();
    if (!Array.isArray(errors)) return;
    for (const err of errors) {
      const entry = fieldElements.get(err.fieldId);
      if (!entry) continue;
      entry.root.classList.add("is-invalid");
      entry.hint.textContent = err.message || "Required";
      entry.hint.classList.add("is-error");
    }
  }

  function clearErrors() {
    for (const entry of fieldElements.values()) {
      entry.root.classList.remove("is-invalid");
      entry.hint.classList.remove("is-error");
      entry.hint.textContent = "";
    }
  }

  function focusField(fieldId) {
    const entry = fieldElements.get(fieldId);
    if (!entry) return;
    entry.root.scrollIntoView({ behavior: "smooth", block: "center" });
    const input = entry.root.querySelector("input, textarea");
    if (input && typeof input.focus === "function") {
      setTimeout(() => {
        try {
          input.focus({ preventScroll: true });
        } catch (_) {
          input.focus();
        }
      }, 200);
    }
  }

  function getFieldElement(fieldId) {
    const entry = fieldElements.get(fieldId);
    return entry ? entry.root : null;
  }

  function getFields() {
    return currentFields;
  }

  return {
    render,
    setSelected,
    setValue,
    validate,
    showErrors,
    clearErrors,
    focusField,
    getFieldElement,
    getFields,
  };
}

/* =============================================================
   Value validation helpers (module-scoped)
   ============================================================= */

function isValueValid(field, value) {
  if (!field.required) return true;

  switch (field.type) {
    case "checkbox":
      return value === true;
    case "choice":
      return typeof value === "string" && value !== "";
    case "multi-choice":
      return Array.isArray(value) && value.length > 0;
    case "signature":
      return typeof value === "string" && value.startsWith("data:");
    case "number":
      if (typeof value !== "string" || value.trim() === "") return false;
      return Number.isFinite(Number(value));
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case "email":
      if (typeof value !== "string" || value.trim() === "") return false;
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    default:
      return typeof value === "string" && value.trim() !== "";
  }
}

function errorMessageFor(field) {
  switch (field.type) {
    case "checkbox":
      return "This box must be checked.";
    case "choice":
      return "Select an option.";
    case "multi-choice":
      return "Select at least one option.";
    case "signature":
      return "Signature is required.";
    case "number":
      return "Enter a valid number.";
    case "date":
      return "Enter a valid date.";
    case "email":
      return "Enter a valid email address.";
    default:
      return "This field is required.";
  }
}
