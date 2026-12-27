/* =============================================================
   Certificate Form Studio — js/export.js
   High-resolution PNG export using the shared renderer.
   Imports from ./config.js, ./renderer.js, ./fonts.js only.

   Factory:
     createExporter({
       getExportContext(pageIndex) -> {
         certificate, page, backgroundURL,
         fields: [{ field, value, overrides }],
         globalHandwriting, filenameBase?
       },
       onProgress({ message, tone }),
       scale?
     }) -> { exportPage(pageIndex), exportAllPages() }

   Guarantees:
     - Fonts are loaded before drawing.
     - Background image is loaded before drawing (else throws).
     - Off-screen canvas: never flashes on screen.
     - Blob download with anchor cleanup.
     - Sequential export for multi-page, small inter-page delay.
   ============================================================= */

import { APP, computeExportScale } from "./config.js";
import { renderPageToCanvas, preloadImage } from "./renderer.js";
import { ensureFontsLoaded } from "./fonts.js";

/* -------------------------------------------------------------
   Module-level helpers
   ------------------------------------------------------------- */

function sanitizeFilename(name) {
  const cleaned = String(name || "certificate")
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return cleaned || "certificate";
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch (err) {
      console.error("[export] canvas.toBlob failed:", err);
      resolve(null);
    }
  });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } catch (err) {
    console.error("[export] anchor.click failed:", err);
  }
  document.body.removeChild(anchor);
  // Delay revocation so the browser can initiate the download.
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {
      /* ignore */
    }
  }, 2000);
}

/* -------------------------------------------------------------
   Factory
   ------------------------------------------------------------- */

export function createExporter(options = {}) {
  const {
    getExportContext,
    onProgress = () => {},
    scale = APP.EXPORT_DEFAULT_SCALE,
  } = options;

  if (typeof getExportContext !== "function") {
    throw new Error("createExporter: getExportContext callback is required.");
  }

  function notify(message, tone = "busy") {
    try {
      onProgress({ message, tone });
    } catch (err) {
      console.warn("[export] onProgress callback threw:", err);
    }
  }

  /* -------------------------------------------------------------
     Single page export (core)
     ------------------------------------------------------------- */

  async function exportSinglePage(pageIndex) {
    let ctx;
    try {
      ctx = await getExportContext(pageIndex);
    } catch (err) {
      throw new Error(`Could not prepare export: ${err.message}`);
    }

    if (!ctx) {
      throw new Error("No certificate or page is loaded.");
    }

    const {
      certificate,
      page,
      backgroundURL,
      fields = [],
      globalHandwriting = true,
      filenameBase,
    } = ctx;

    if (!page || !(page.width > 0) || !(page.height > 0)) {
      throw new Error("Page has invalid dimensions.");
    }

    /* ---- Fonts ready ---- */
    const fontStatus = await ensureFontsLoaded();
    if (fontStatus && fontStatus.unavailableFamilies && fontStatus.unavailableFamilies.length > 0) {
      console.warn(
        "[export] Some fonts are unavailable and will fall back:",
        fontStatus.unavailableFamilies.join(", ")
      );
    }

    /* ---- Background must be loaded (never export blank paper) ---- */
    if (backgroundURL) {
      const bg = await preloadImage(backgroundURL);
      if (!bg) {
        throw new Error(
          `Background image failed to load: ${backgroundURL}. ` +
            "Check your connection and that the image file exists."
        );
      }
    }

    /* ---- Compute export scale ---- */
    const effectiveScale = computeExportScale(page.width, page.height, scale);

    /* ---- Off-screen canvas render ---- */
    const canvas = document.createElement("canvas");

    await renderPageToCanvas(canvas, {
      page,
      backgroundURL,
      fields,
      scale: effectiveScale,
      showOutlines: false,
      selectedFieldId: null,
      globalHandwriting,
    });

    /* ---- Convert to PNG blob ---- */
    const blob = await canvasToBlob(canvas);
    if (!blob) {
      throw new Error(
        "The browser could not encode the exported image. " +
          "Try a smaller export scale or a different browser."
      );
    }

    /* ---- Filename ---- */
    const baseName = filenameBase
      ? sanitizeFilename(filenameBase)
      : sanitizeFilename(
          (certificate && (certificate.id || certificate.name)) || "certificate"
        );
    const filename = `${baseName}-page-${pageIndex + 1}.png`;

    downloadBlob(blob, filename);

    return {
      filename,
      width: canvas.width,
      height: canvas.height,
      scale: effectiveScale,
    };
  }

  /* -------------------------------------------------------------
     Public: export one page
     ------------------------------------------------------------- */

  async function exportPage(pageIndex) {
    try {
      notify("Preparing export…", "busy");
      const result = await exportSinglePage(pageIndex);
      notify(
        `Exported ${result.filename} (${result.width}×${result.height}).`,
        "success"
      );
      return result;
    } catch (err) {
      console.error("[export] Failed:", err);
      notify(`Export failed: ${err.message}`, "error");
      return null;
    }
  }

  /* -------------------------------------------------------------
     Public: export all pages sequentially
     ------------------------------------------------------------- */

  async function exportAllPages() {
    try {
      notify("Preparing export…", "busy");

      // Probe page count via page 0 context.
      const probe = await getExportContext(0);
      if (!probe) {
        throw new Error("No certificate is loaded.");
      }
      const totalPages =
        probe.certificate && Array.isArray(probe.certificate.pages)
          ? probe.certificate.pages.length
          : 1;

      if (totalPages <= 0) {
        throw new Error("This certificate has no pages.");
      }

      const results = [];
      for (let i = 0; i < totalPages; i++) {
        notify(`Exporting page ${i + 1} of ${totalPages}…`, "busy");
        try {
          const r = await exportSinglePage(i);
          results.push({ pageIndex: i, ...r });
        } catch (pageErr) {
          console.error(`[export] Page ${i + 1} failed:`, pageErr);
          results.push({ pageIndex: i, error: pageErr.message });
        }

        // Brief pause between pages: lets the browser process download
        // prompts and prevents blocking the main thread on large pages.
        if (i < totalPages - 1) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }

      const succeeded = results.filter((r) => !r.error);
      const failed = results.filter((r) => r.error);

      if (failed.length === 0) {
        notify(
          `Exported ${succeeded.length} page${succeeded.length === 1 ? "" : "s"} as PNG.`,
          "success"
        );
      } else if (succeeded.length === 0) {
        notify(
          `Export failed for all ${failed.length} page${failed.length === 1 ? "" : "s"}.`,
          "error"
        );
      } else {
        notify(
          `Exported ${succeeded.length} of ${totalPages} pages; ` +
            `${failed.length} failed.`,
          "error"
        );
      }

      return results;
    } catch (err) {
      console.error("[export] Failed:", err);
      notify(`Export failed: ${err.message}`, "error");
      return null;
    }
  }

  /* -------------------------------------------------------------
     Utility: preview the scale that export will use (for UI hints)
     ------------------------------------------------------------- */

  function previewExportScale(page) {
    if (!page || !(page.width > 0) || !(page.height > 0)) return null;
    const s = computeExportScale(page.width, page.height, scale);
    return {
      scale: s,
      width: Math.round(page.width * s),
      height: Math.round(page.height * s),
    };
  }

  return { exportPage, exportAllPages, previewExportScale };
}
