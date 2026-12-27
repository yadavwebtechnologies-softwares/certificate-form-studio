# Certificate Form Studio

A static, browser-based tool for filling, positioning and exporting
certificate application forms. Original form artwork is preserved
exactly; only the operator-entered information is added as an overlay,
rendered in realistic handwriting-style fonts.

Built for deployment on **GitHub Pages**. No backend, no build step,
no external services.

- **Repository:** `yadavwebtechnologies-softwares/certificate-form-studio`
- **Live URL:** https://yadavwebtechnologies-softwares.github.io/certificate-form-studio/

---

## Table of contents

1. [What the app does](#what-the-app-does)
2. [Quick start (deploy to GitHub Pages)](#quick-start-deploy-to-github-pages)
3. [Local development](#local-development)
4. [Operator guide](#operator-guide)
5. [Adding a new certificate](#adding-a-new-certificate)
6. [Architecture](#architecture)
7. [File structure](#file-structure)
8. [Storage schema](#storage-schema)
9. [Field schema reference](#field-schema-reference)
10. [Browser support](#browser-support)
11. [Known limitations](#known-limitations)
12. [Development workflow](#development-workflow)

---

## What the app does

For each certificate type configured in the registry, the operator can:

- Select the certificate and open its original application form.
- Fill in every printed field (text, number, date, email, textarea,
  checkbox, single-choice, multi-choice, signature).
- See a live preview of the filled form overlaying the original artwork.
- Adjust text appearance (font, size, weight, colour, alignment,
  baseline, multiline, handwriting variation) globally or per field.
- Precisely reposition any field by editing normalized X / Y / W / H
  values.
- Save placement settings and form data per certificate — persisted
  in browser `localStorage`, keyed by certificate id.
- Export the completed form as a high-resolution PNG, either the
  current page or every page of the certificate.
- Draw or upload a signature and place it in any signature field.
- Reopen a certificate later and continue exactly where they left off.

The original artwork is the source of truth. The app **never**
redesigns, recreates, or alters the printed form. Only overlays.

---

## Quick start (deploy to GitHub Pages)

The app is a static site. Deployment requires no build step.

1. Commit every file in this repository to the **`main`** branch.
2. In the repository settings, enable **GitHub Pages**:
   - Source: **Deploy from a branch**
   - Branch: **`main`** / **`/ (root)`**
   - Save.
3. Wait a minute. The site is live at:
   `https://yadavwebtechnologies-softwares.github.io/certificate-form-studio/`
4. On first load, the app will show **"No certificates configured"**
   because no certificate has been added to the registry yet.
   See [Adding a new certificate](#adding-a-new-certificate).

### Before deployment — checklist

- [ ] `index.html` present at the repo root
- [ ] `css/styles.css` and `css/responsive.css` present
- [ ] All eight `js/*.js` modules present
- [ ] `assets/certificates/registry.json` present (may be empty)
- [ ] All font families load (Kalam, Caveat, Patrick Hand — from
      Google Fonts; the `<link>` is in `index.html`)

---

## Local development

Because the app uses **ES modules**, it cannot be opened via
`file://` — the browser will refuse module imports from the local
filesystem. Use any static HTTP server.

Options (pick one):

```bash
# Python 3
python3 -m http.server 8000

# Node.js (npx)
npx serve .

# PHP
php -S localhost:8000
