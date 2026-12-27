/* =============================================================
   Certificate Form Studio — js/export.js
   High-resolution PNG export using the shared renderer.
   Imports from ./config.js, ./renderer.js, ./fonts.js only.

   v2 (multi-page fix):
     - Each page export is fully self-contained.
     - Background image loaded per page before rendering.
     - Font loading awaited once at the start of exportAllPages.
     - Per-page errors do not abort the entire batch.
     - Export uses off-screen canvas (no visible flicker).
     - Sequential downloads with small pause between pages.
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
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else resolve(null);
        },
        "image/png"
      );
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
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {
      /* ignore */
    }
  }, 3000);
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
     Single page export (self-contained)
     ------------------------------------------------------------- */

  async function exportSinglePage(pageIndex) {
    /* ---- 1. Build context for THIS page ---- */
    let ctx;
    try {
      ctx = await getExportContext(pageIndex);
    } catch (err) {
      throw new Error(`Could not prepare export: ${err.message}`);
    }

    if (!ctx) {
      throw new Error(`Page ${pageIndex + 1} context is unavailable.`);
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
      throw new Error(
        `Page ${pageIndex + 1} has invalid dimensions.`
      );
    }

    /* ---- 2. Ensure fonts loaded (first time only, cached) ---- */
    const fontStatus = await ensureFontsLoaded();
    if (
      fontStatus &&
      fontStatus.unavailableFamilies &&
      fontStatus.unavailableFamilies.length > 0
    ) {
      console.warn(
        "[export] Fonts unavailable, fallback will be used:",
        fontStatus.unavailableFamilies.join(", ")
      );
    }

    /* ---- 3. Load background image for THIS page ---- */
    if (backgroundURL) {
      const bg = await preloadImage(backgroundURL);
      if (!bg) {
        throw new Error(
          `Background image failed to load for page ${pageIndex + 1}: ` +
            `${backgroundURL}. ` +
            "Check that the file exists at the configured path."
        );
      }
    } else {
      console.warn(
        `[export] Page ${pageIndex + 1} has no backgroundURL — ` +
          "rendering with blank background."
      );
    }

    /* ---- 4. Compute export scale ---- */
    const effectiveScale = computeExportScale(
      page.width,
      page.height,
      scale
    );

    /* ---- 5. Off-screen canvas render ---- */
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;

    await renderPageToCanvas(canvas, {
      page,
      backgroundURL,
      fields,
      scale: effectiveScale,
      showOutlines: false,
      selectedFieldId: null,
      globalHandwriting,
    });

    /* ---- 6. Encode as PNG ---- */
    const blob = await canvasToBlob(canvas);
    if (!blob) {
      throw new Error(
        "Browser could not encode the exported image. " +
          "Try a smaller export scale or a different browser."
      );
    }

    /* ---- 7. Build filename ---- */
    const baseName = filenameBase
      ? sanitizeFilename(filenameBase)
      : sanitizeFilename(
          (certificate && (certificate.id || certificate.name)) ||
            "certificate"
        );
    const filename = `${baseName}-page-${pageIndex + 1}.png`;

    /* ---- 8. Download ---- */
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
      notify("Preparing multi-page export…", "busy");

      /* Probe page count from page 0 — must succeed, else abort. */
      let probe;
      try {
        probe = await getExportContext(0);
      } catch (err) {
        throw new Error(`Could not read certificate: ${err.message}`);
      }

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

      /* Pre-load fonts once for the whole batch. */
      await ensureFontsLoaded();

      const results = [];

      for (let i = 0; i < totalPages; i++) {
        notify(`Exporting page ${i + 1} of ${totalPages}…`, "busy");

        try {
          const r = await exportSinglePage(i);
          results.push({ pageIndex: i, ok: true, ...r });
        } catch (pageErr) {
          console.error(
            `[export] Page ${i + 1} failed:`,
            pageErr
          );
          results.push({
            pageIndex: i,
            ok: false,
            error: pageErr.message,
          });
        }

        /* Delay between downloads so browser processes them. */
        if (i < totalPages - 1) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }

      const succeeded = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);

      if (failed.length === 0) {
        notify(
          `Exported ${succeeded.length} page${
            succeeded.length === 1 ? "" : "s"
          } as PNG.`,
          "success"
        );
      } else if (succeeded.length === 0) {
        notify(
          `Export failed for all ${failed.length} page${
            failed.length === 1 ? "" : "s"
          }. Check the console for details.`,
          "error"
        );
      } else {
        const failedNums = failed
          .map((r) => r.pageIndex + 1)
          .join(", ");
        notify(
          `Exported ${succeeded.length} of ${totalPages} pages. ` +
            `Failed: page ${failedNums}.`,
          "error"
        );
      }

      return results;
    } catch (err) {
      console.error("[export] Batch failed:", err);
      notify(`Export failed: ${err.message}`, "error");
      return null;
    }
  }

  /* -------------------------------------------------------------
     Utility: preview the scale export will use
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
