/* =============================================================
   Certificate Form Studio — js/signature.js
   Signature capture modal controller. Imports nothing.

   Factory:
     createSignaturePad({ onSave(dataUrl), onClose() })
       -> { open({ initialDataUrl }), close(), isOpen() }

   State model:
     baseDataUrl     — signature the modal opened with (untouched)
     uploadedDataUrl — data URL of the last uploaded image
     userDrew        — user drew on pad or cleared it
     padIsEmpty      — pad currently has no ink

   Save precedence:
     1. uploadedDataUrl  -> returned verbatim (no quality loss)
     2. userDrew + empty -> "" (user explicitly cleared)
     3. userDrew         -> pad exported as 1200x480 PNG
     4. otherwise        -> baseDataUrl (no-op change)

   The pad canvas internal resolution is 1200x480 (2x the HTML
   reference 600x240). CSS keeps display aspect 2.5:1. Pointer
   coordinates are remapped to internal pixels on every event so
   any CSS size works without distortion.
   ============================================================= */

export function createSignaturePad(options = {}) {
  const { onSave = null, onClose = null } = options || {};

  /* -------------------------------------------------------------
     DOM references
     ------------------------------------------------------------- */

  const modal = document.getElementById("signature-modal");
  const canvas = document.getElementById("signature-pad");
  const btnClear = document.getElementById("btn-signature-clear");
  const inputUpload = document.getElementById("signature-upload");
  const btnSave = document.getElementById("btn-signature-save");

  const safeStub = {
    open: () => {},
    close: () => {},
    isOpen: () => false,
  };

  if (!modal || !canvas) {
    console.error(
      "[signature] Required DOM (signature-modal, signature-pad) missing."
    );
    return safeStub;
  }

  /* -------------------------------------------------------------
     Canvas setup — 2x reference resolution for sharp export
     ------------------------------------------------------------- */

  const REF_W = 1200;
  const REF_H = 480;
  canvas.width = REF_W;
  canvas.height = REF_H;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("[signature] 2D context unavailable.");
    return safeStub;
  }

  const PEN_COLOR = "#111827";
  const PEN_WIDTH_DOWN = 5;
  const PEN_WIDTH_MOVE = 5;
  const PEN_WIDTH_UP = 4;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  /* -------------------------------------------------------------
     State
     ------------------------------------------------------------- */

  let baseDataUrl = "";        // initial signature at modal open
  let uploadedDataUrl = null;  // last uploaded image data URL
  let userDrew = false;        // any draw or clear happened
  let padIsEmpty = true;

  /* Pointer state */
  let isDrawing = false;
  let lastX = 0;
  let lastY = 0;
  let midX = 0;
  let midY = 0;

  /* -------------------------------------------------------------
     Coordinate mapping (CSS px -> canvas backing px)
     ------------------------------------------------------------- */

  function getCanvasPoint(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height),
    };
  }

  /* -------------------------------------------------------------
     Pointer drawing with quadratic-curve smoothing
     ------------------------------------------------------------- */

  function onPointerDown(e) {
    // Ignore non-primary mouse buttons; allow all touch/pen.
    if (e.pointerType === "mouse" && e.button !== 0) return;

    e.preventDefault();
    if (isDrawing) return;

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {
      /* setPointerCapture unsupported or failed — continue. */
    }

    isDrawing = true;
    userDrew = true;
    uploadedDataUrl = null;
    padIsEmpty = false;

    const pt = getCanvasPoint(e);
    lastX = pt.x;
    lastY = pt.y;
    midX = pt.x;
    midY = pt.y;

    // Single tap should leave a visible dot.
    ctx.strokeStyle = PEN_COLOR;
    ctx.lineWidth = PEN_WIDTH_DOWN;
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(lastX + 0.01, lastY + 0.01);
    ctx.stroke();
  }

  function onPointerMove(e) {
    if (!isDrawing) return;
    e.preventDefault();

    // getCoalescedEvents yields sub-frame samples on high-rate
    // input (pens, high-refresh mice) for smoother strokes.
    const events =
      typeof e.getCoalescedEvents === "function"
        ? e.getCoalescedEvents()
        : [e];

    ctx.strokeStyle = PEN_COLOR;
    ctx.lineWidth = PEN_WIDTH_MOVE;

    for (const ev of events) {
      const pt = getCanvasPoint(ev);
      const newMidX = (lastX + pt.x) / 2;
      const newMidY = (lastY + pt.y) / 2;

      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.quadraticCurveTo(lastX, lastY, newMidX, newMidY);
      ctx.stroke();

      midX = newMidX;
      midY = newMidY;
      lastX = pt.x;
      lastY = pt.y;
    }
  }

  function onPointerUp(e) {
    if (!isDrawing) return;
    e.preventDefault();
    isDrawing = false;

    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch (_) {
      /* ignore */
    }

    ctx.strokeStyle = PEN_COLOR;
    ctx.lineWidth = PEN_WIDTH_UP;
    ctx.beginPath();
    ctx.moveTo(midX, midY);
    ctx.lineTo(lastX, lastY);
    ctx.stroke();
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  /* -------------------------------------------------------------
     Pad utilities
     ------------------------------------------------------------- */

  function clearPad() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    padIsEmpty = true;
  }

  /* Draw a data URL onto the pad, preserving aspect ratio and
     centering. Marks padIsEmpty = false. Resolves when done. */
  function drawDataUrlToPad(dataUrl) {
    return new Promise((resolve) => {
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
        resolve();
        return;
      }
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const imgAspect = img.width / img.height;
        const canvasAspect = canvas.width / canvas.height;

        let dw;
        let dh;
        let dx;
        let dy;
        if (imgAspect > canvasAspect) {
          dw = canvas.width;
          dh = canvas.width / imgAspect;
          dx = 0;
          dy = (canvas.height - dh) / 2;
        } else {
          dh = canvas.height;
          dw = canvas.height * imgAspect;
          dx = (canvas.width - dw) / 2;
          dy = 0;
        }

        try {
          ctx.drawImage(img, dx, dy, dw, dh);
        } catch (err) {
          console.warn("[signature] Could not draw image to pad:", err);
        }
        padIsEmpty = false;
        resolve();
      };
      img.onerror = () => {
        console.warn("[signature] Could not load signature image.");
        resolve();
      };
      img.src = dataUrl;
    });
  }

  /* -------------------------------------------------------------
     Clear button
     ------------------------------------------------------------- */

  if (btnClear) {
    btnClear.addEventListener("click", () => {
      clearPad();
      uploadedDataUrl = null;
      userDrew = true; // clearing counts as an edit
    });
  }

  /* -------------------------------------------------------------
     Upload
     ------------------------------------------------------------- */

  if (inputUpload) {
    inputUpload.addEventListener("change", () => {
      const file = inputUpload.files && inputUpload.files[0];
      if (!file) return;

      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
        console.warn(
          `[signature] Unsupported upload type "${file.type}". ` +
            "Allowed: PNG, JPEG, WebP."
        );
        inputUpload.value = "";
        return;
      }

      const reader = new FileReader();
      reader.onload = async () => {
        const result = reader.result;
        if (typeof result !== "string") return;

        // Preserve the uploaded data URL verbatim — no re-encoding.
        uploadedDataUrl = result;
        userDrew = false;

        // Show preview on the pad.
        await drawDataUrlToPad(result);

        // Reset so the same file can be selected again.
        inputUpload.value = "";
      };
      reader.onerror = () => {
        console.warn("[signature] Failed to read uploaded file.");
        inputUpload.value = "";
      };
      reader.readAsDataURL(file);
    });
  }

  /* -------------------------------------------------------------
     Save
     ------------------------------------------------------------- */

  function computeSaveValue() {
    if (uploadedDataUrl) return uploadedDataUrl;
    if (userDrew) {
      return padIsEmpty ? "" : canvas.toDataURL("image/png");
    }
    return baseDataUrl || "";
  }

  if (btnSave) {
    btnSave.addEventListener("click", () => {
      const value = computeSaveValue();
      close();
      if (typeof onSave === "function") {
        try {
          onSave(value);
        } catch (err) {
          console.error("[signature] onSave callback threw:", err);
        }
      }
    });
  }

  /* -------------------------------------------------------------
     Close paths (backdrop, close button, cancel, Escape)
     ------------------------------------------------------------- */

  function close() {
    if (modal.hidden) return;
    modal.hidden = true;
    if (typeof onClose === "function") {
      try {
        onClose();
      } catch (err) {
        console.warn("[signature] onClose callback threw:", err);
      }
    }
  }

  const closeTriggers = modal.querySelectorAll(
    '[data-close-modal="signature-modal"]'
  );
  closeTriggers.forEach((el) => {
    el.addEventListener("click", () => close());
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) {
      close();
    }
  });

  /* -------------------------------------------------------------
     Public open()
     ------------------------------------------------------------- */

  async function open(opts = {}) {
    const initial =
      opts && typeof opts.initialDataUrl === "string"
        ? opts.initialDataUrl
        : "";

    baseDataUrl = initial.startsWith("data:") ? initial : "";
    uploadedDataUrl = null;
    userDrew = false;
    isDrawing = false;

    clearPad();

    if (baseDataUrl) {
      await drawDataUrlToPad(baseDataUrl);
    }

    modal.hidden = false;
  }

  return {
    open,
    close,
    isOpen: () => !modal.hidden,
  };
}
