(() => {
  'use strict';

  const ROOT = 'assets/certificates/';
  const DEFAULT_SINGLE_LINE_BASELINE = 0.72;
  const DEFAULT_MULTILINE_BASELINE = 0.55;
  const MIN_FONT_SIZE = 10;
  const el = (id) => document.getElementById(id);

  // Repository catalogue is separate from the browser's allotted list.
  const REPOSITORY_CERTIFICATES = [
    {
      id: 'caste-certificate',
      title: 'Caste Certificate',
      subtitle: 'Welfare of Plain Tribes and Backward Classes',
      description: 'Application for Caste Certificate',
      pages: 2,
      folder: 'caste',
      imageFiles: ['caste1.jpg', 'caste2.jpg'],
      icon: 'CC'
    },
    {
      id: 'gorkha-community-certificate',
      title: 'Gorkha Community Certificate',
      subtitle: 'Department of Social Justice & Empowerment',
      description: 'Application for Gorkha Community Certificate',
      pages: 2,
      folder: 'gorkha',
      imageFiles: ['gorkha1.jpg', 'gorkha2.jpg'],
      icon: 'GC'
    },
    {
      id: 'delayed-birth-certificate',
      title: 'Delayed Birth Certificate',
      subtitle: 'District Administration',
      description: 'Application for Permission for Delayed Birth Certificate',
      pages: 2,
      folder: 'pdbr',
      configFile: 'fields-pdbr.json',
      imageFiles: ['pdbr1.jpg', 'pdbr2.jpg'],
      icon: 'DB'
    },
    {
      id: 'prc-higher-education',
      title: 'Permanent Residence Certificate',
      subtitle: 'For Higher Education',
      description: 'Application for Permanent Residence Certificate for Higher Education',
      pages: 3,
      folder: 'prc',
      imageFiles: ['prc1.jpg', 'prc2.jpg', 'prc3.jpg'],
      icon: 'PR'
    }
  ];

  const CERTIFICATE_STORAGE_KEY = 'cfs-allotted-certificates-v1';
  const DEFAULT_ALLOTTED_CERTIFICATES = ['caste-certificate', 'gorkha-community-certificate'];
  let CERTIFICATES = loadAllottedCertificates();

  function loadAllottedCertificates() {
    try {
      const saved = JSON.parse(localStorage.getItem(CERTIFICATE_STORAGE_KEY) || 'null');
      const ids = Array.isArray(saved) ? saved : DEFAULT_ALLOTTED_CERTIFICATES;
      return REPOSITORY_CERTIFICATES.filter((cert) => ids.includes(cert.id));
    } catch (error) {
      console.warn('Certificate allotment settings could not be loaded.', error);
      return REPOSITORY_CERTIFICATES.filter((cert) => DEFAULT_ALLOTTED_CERTIFICATES.includes(cert.id));
    }
  }

  function saveAllottedCertificates() {
    try {
      localStorage.setItem(CERTIFICATE_STORAGE_KEY, JSON.stringify(CERTIFICATES.map((cert) => cert.id)));
      return true;
    } catch (error) {
      console.error('Could not save certificate allotments in this browser.', error);
      setText('certificate-management-status', 'Browser storage is blocked/full. Allow site storage, then try again.');
      return false;
    }
  }

  function renderAdminCertificateManagement() {
    const repositoryCount = el('repository-certificate-count');
    if (!repositoryCount) return;
    const allottedIds = new Set(CERTIFICATES.map((cert) => cert.id));
    setText('repository-certificate-count', REPOSITORY_CERTIFICATES.length);
    setText('allotted-certificate-count', CERTIFICATES.length);

    el('repository-certificate-list').innerHTML = REPOSITORY_CERTIFICATES.map((cert) => {
      const isAllotted = allottedIds.has(cert.id);
      return `<div class="admin-certificate-item">
        <div><strong>${escapeHtml(cert.title)}</strong><small>${cert.pages} pages · ${isAllotted ? 'Allotted' : 'In repository'}</small></div>
        <button class="btn btn-small ${isAllotted ? 'btn-quiet' : 'btn-primary'}" type="button" data-allot-cert="${escapeHtml(cert.id)}" ${isAllotted ? 'disabled' : ''}>${isAllotted ? 'Allotted' : 'Allot'}</button>
      </div>`;
    }).join('');

    el('allotted-certificate-list').innerHTML = CERTIFICATES.length ? CERTIFICATES.map((cert) => `
      <div class="admin-certificate-item">
        <div><strong>${escapeHtml(cert.title)}</strong><small>${cert.pages} pages · Active on home screen</small></div>
        <button class="btn btn-small btn-outline" type="button" data-remove-cert="${escapeHtml(cert.id)}">Remove</button>
      </div>
    `).join('') : '<p class="muted small-text">No certificates allotted. Allot one from the repository catalogue.</p>';

    el('repository-certificate-list').querySelectorAll('[data-allot-cert]').forEach((button) => {
      button.addEventListener('click', () => {
        const cert = REPOSITORY_CERTIFICATES.find((item) => item.id === button.dataset.allotCert);
        if (!cert || CERTIFICATES.some((item) => item.id === cert.id)) return;
        CERTIFICATES = [...CERTIFICATES, cert];
        if (!saveAllottedCertificates()) { CERTIFICATES = CERTIFICATES.filter((item) => item.id !== cert.id); return; }
        renderLibrary();
        renderAdminCertificateManagement();
        setText('certificate-management-status', cert.title + ' allotted successfully.');
      });
    });

    el('allotted-certificate-list').querySelectorAll('[data-remove-cert]').forEach((button) => {
      button.addEventListener('click', () => {
        const cert = CERTIFICATES.find((item) => item.id === button.dataset.removeCert);
        if (!cert || !confirm('Remove ' + cert.title + ' from the software? Its repository files will remain unchanged.')) return;
        const previousCertificates = CERTIFICATES;
        CERTIFICATES = CERTIFICATES.filter((item) => item.id !== cert.id);
        if (!saveAllottedCertificates()) { CERTIFICATES = previousCertificates; return; }
        renderLibrary();
        renderAdminCertificateManagement();
        setText('certificate-management-status', cert.title + ' removed from the software. Repository copy is unchanged.');
      });
    });
  }

  el('admin-settings-btn')?.addEventListener('click', () => {
    // Keep the parent dashboard visible because the admin panel is nested inside it.
    el('dashboard').classList.remove('hidden');
    el('dashboard').classList.add('admin-settings-open');
    el('admin-settings-panel').classList.remove('hidden');
    renderAdminCertificateManagement();
  });

  el('close-admin-settings')?.addEventListener('click', () => {
    el('admin-settings-panel').classList.add('hidden');
    el('dashboard').classList.remove('admin-settings-open');
  });

  const state = {
    certificate: null,
    config: null,
    images: {},
    values: {},
    signatures: {},
    signatureImages: {},
    caseMode: window.APP_CONFIG?.defaultCaseMode || 'upper',
    page: 1,
    layoutMode: false,
    selectedTarget: null,
    drag: null,
    currentSignatureField: null,
    signaturePadDirty: false,
    signatureUploadData: null,
    fontFamily: 'Kalam, cursive',
    fontWeight: '400',
    previewFontSize: 20
  };

  const FONT_PREFS_KEY = 'cfs-font-preferences-v1';
  function loadFontPreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem(FONT_PREFS_KEY) || '{}');
      if (typeof saved.family === 'string') state.fontFamily = saved.family === 'Caveat, cursive' ? 'Kalam, cursive' : saved.family;
      if (/^(100|200|300|400|500|600|700|800|900)$/.test(String(saved.weight))) state.fontWeight = String(saved.weight);
    } catch (error) {
      console.warn('Font preferences could not be loaded.', error);
    }
  }
  function saveFontPreferences() {
    try { localStorage.setItem(FONT_PREFS_KEY, JSON.stringify({ family: state.fontFamily, weight: state.fontWeight })); }
    catch (error) { console.warn('Font preferences could not be saved.', error); }
  }
  function applyFontPreferences() {
    const family = el('certificate-font');
    const weight = el('certificate-font-weight');
    const custom = el('custom-font-weight');
    const customLabel = el('custom-font-weight-label');
    if (!family || !weight) return;
    family.value = state.fontFamily;
    weight.value = ['300', '400', '700'].includes(state.fontWeight) ? state.fontWeight : 'custom';
    const showCustom = weight.value === 'custom';
    custom.classList.toggle('hidden', !showCustom);
    customLabel.classList.toggle('hidden', !showCustom);
    if (showCustom) custom.value = state.fontWeight;
  }
  loadFontPreferences();
  el('certificate-font')?.addEventListener('change', () => {
    state.fontFamily = el('certificate-font').value;
    saveFontPreferences();
    if (document.fonts?.load) document.fonts.load(`400 20px ${state.fontFamily}`).then(() => { if (state.certificate) drawPreview(); });
    if (state.certificate) drawPreview();
  });
  el('certificate-font-weight')?.addEventListener('change', () => {
    const value = el('certificate-font-weight').value;
    state.fontWeight = value === 'custom' ? String(clamp(Number(el('custom-font-weight').value) || 500, 100, 900)) : value;
    applyFontPreferences(); saveFontPreferences();
    if (state.certificate) drawPreview();
  });
  el('custom-font-weight')?.addEventListener('change', () => {
    state.fontWeight = String(clamp(Number(el('custom-font-weight').value) || 500, 100, 900));
    el('custom-font-weight').value = state.fontWeight;
    saveFontPreferences();
    if (state.certificate) drawPreview();
  });
  applyFontPreferences();

  const PREVIEW_FONT_SIZE_KEY = 'cfs-preview-font-size-v1';
  function applyPreviewFontSize(value, persist = true) {
    state.previewFontSize = clamp(Number(value) || 20, 10, 40);
    const slider = el('certificate-font-size');
    const number = el('certificate-font-size-number');
    if (slider) slider.value = String(state.previewFontSize);
    if (number) number.value = String(state.previewFontSize);
    if (persist) {
      try { localStorage.setItem(PREVIEW_FONT_SIZE_KEY, String(state.previewFontSize)); }
      catch (error) { console.warn('Preview font size could not be saved.', error); }
    }
    if (state.certificate) drawPreview();
  }
  try {
    const savedPreviewSize = Number(localStorage.getItem(PREVIEW_FONT_SIZE_KEY));
    if (savedPreviewSize >= 10 && savedPreviewSize <= 40) state.previewFontSize = savedPreviewSize;
  } catch (error) {
    console.warn('Preview font size could not be loaded.', error);
  }
  applyPreviewFontSize(state.previewFontSize, false);
  el('certificate-font-size')?.addEventListener('input', (event) => applyPreviewFontSize(event.target.value));
  el('certificate-font-size-number')?.addEventListener('input', (event) => applyPreviewFontSize(event.target.value));

  if (document.fonts?.ready) document.fonts.ready.then(() => { if (state.certificate) drawPreview(); });

  const canvas = el('preview-canvas');
  const ctx = canvas.getContext('2d');
  const signaturePad = el('signature-pad');
  const sigCtx = signaturePad.getContext('2d');

  function setText(id, text) {
    const node = el(id);
    if (node) node.textContent = text;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  // -------------------- PIN gate --------------------
  const PIN_STORAGE_KEY = 'cfs-access-pin-v1';

  function getConfiguredPin() {
    try {
      return localStorage.getItem(PIN_STORAGE_KEY) || window.APP_CONFIG?.accessPin || '';
    } catch (error) {
      return window.APP_CONFIG?.accessPin || '';
    }
  }

  el('pin-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const configuredPin = getConfiguredPin();

    if (!configuredPin) {
      setText('pin-error', 'Owner setup required: edit accessPin in js/config.js before deployment.');
      return;
    }

    if (el('pin-input').value === configuredPin) {
      el('pin-screen').classList.add('hidden');
      el('app-shell').classList.remove('hidden');
      el('pin-input').value = '';
      setText('pin-error', '');
    } else {
      setText('pin-error', 'Incorrect PIN. Please try again.');
      el('pin-input').select();
    }
  });

  el('admin-pin-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const currentPin = el('current-admin-pin').value;
    const newPin = el('new-admin-pin').value;
    const confirmPin = el('confirm-admin-pin').value;
    const status = el('admin-pin-status');

    if (currentPin !== getConfiguredPin()) {
      status.textContent = 'Current PIN is incorrect.';
      return;
    }
    if (newPin.length < 4) {
      status.textContent = 'New PIN must contain at least 4 characters.';
      return;
    }
    if (newPin !== confirmPin) {
      status.textContent = 'New PIN and confirmation do not match.';
      return;
    }

    try {
      localStorage.setItem(PIN_STORAGE_KEY, newPin);
      el('admin-pin-form').reset();
      status.textContent = 'PIN updated successfully. The new PIN is effective immediately.';
    } catch (error) {
      status.textContent = 'Could not save the PIN in this browser. Check browser storage settings.';
    }
  });

  el('lock-btn').addEventListener('click', () => {
    el('app-shell').classList.add('hidden');
    el('pin-screen').classList.remove('hidden');
    el('pin-input').value = '';
    el('pin-input').focus();
  });

  // -------------------- Certificate library & loading --------------------
  function renderLibrary() {
    el('certificate-count').textContent = CERTIFICATES.length;
    el('certificate-grid').innerHTML = CERTIFICATES.map((cert) => `
      <button class="certificate-card" type="button" data-cert="${escapeHtml(cert.id)}">
        <span class="certificate-icon">${escapeHtml(cert.icon)}</span>
        <span class="certificate-card-body">
          <strong>${escapeHtml(cert.title)}</strong>
          <span>${escapeHtml(cert.subtitle)}</span>
          <small>${cert.pages} original pages</small>
        </span>
        <span class="card-arrow">↗</span>
      </button>
    `).join('');

    el('certificate-grid').querySelectorAll('[data-cert]').forEach((button) => {
      button.addEventListener('click', () => openCertificate(button.dataset.cert));
    });
  }

  async function openCertificate(id) {
    const cert = CERTIFICATES.find((item) => item.id === id);
    if (!cert) return;

    try {
      const [configResponse, ...imageResponses] = await Promise.all([
        fetch(`${ROOT}${cert.folder}/${cert.configFile || 'fields.json'}`, { cache: 'no-cache' }),
        ...cert.imageFiles.map((filename) => loadImage(`${ROOT}${cert.folder}/${filename}`))
      ]);

      if (!configResponse.ok) {
        throw new Error(`Could not load ${cert.title} field configuration (HTTP ${configResponse.status}).`);
      }

      const config = await configResponse.json();
      if (!Array.isArray(config.fields)) {
        throw new Error(`Invalid fields.json for ${cert.title}: expected a fields array.`);
      }

      state.certificate = cert;
      state.config = config;
      state.images = {};
      imageResponses.forEach((img, index) => {
        state.images[index + 1] = img;
      });
      state.values = {};
      state.signatures = {};
      state.signatureImages = {};
      state.page = 1;
      state.layoutMode = false;
      state.selectedTarget = null;
      state.drag = null;

      applySavedLayout();
      setText('workspace-title', cert.title);
      setText('workspace-code', `${cert.id.toUpperCase().replaceAll('-', ' ')} • ${cert.pages} PAGES`);
      setText('workspace-description', cert.description);
      el('dashboard').classList.add('hidden');
      el('workspace').classList.remove('hidden');
      el('layout-toolbar').classList.add('hidden');
      el('layout-toggle').textContent = 'Adjust placement';
      renderFields();
      renderPageTabs();
      drawPreview();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      console.error(error);
      alert(`${error.message}\n\nCheck that this certificate folder contains its page images and fields.json.`);
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Image not found: ${src}`));
      image.src = src;
    });
  }

  el('back-to-library').addEventListener('click', () => {
    el('workspace').classList.add('hidden');
    el('dashboard').classList.remove('hidden');
    state.certificate = null;
    state.config = null;
    state.images = {};
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // -------------------- Dynamic input fields --------------------
  function fieldIsVisible(field) {
    if (field.hiddenWhen) {
      const value = state.values[field.hiddenWhen.field];
      if (value === field.hiddenWhen.equals) return false;
    }
    if (field.showWhen) {
      const value = state.values[field.showWhen.field];
      if (value !== field.showWhen.equals) return false;
    }
    return true;
  }

  function renderFields() {
    const fields = state.config.fields.filter((field) => field.type !== 'derived' && field.page === state.page);
    const sections = [...new Set(fields.map((field) => field.section || 'Applicant Details'))];

    el('fields-form').innerHTML = sections.map((section) => {
      const sectionFields = fields.filter((field) =>
        (field.section || 'Applicant Details') === section && fieldIsVisible(field)
      );
      if (!sectionFields.length) return '';
      return `<section class="field-section"><h3>${escapeHtml(section)}</h3>${sectionFields.map(renderFieldControl).join('')}</section>`;
    }).join('');

    attachFieldListeners();
  }

  function renderFieldControl(field) {
    const id = escapeHtml(field.id);
    const value = state.values[field.id] ?? '';
    let control = '';

    if (field.type === 'choice') {
      control = `<div class="choice-list">${(field.options || []).map((option) => `
        <label class="choice-option">
          <input type="radio" name="${id}" value="${escapeHtml(option)}" ${value === option ? 'checked' : ''}>
          <span>${escapeHtml(option)}</span>
        </label>
      `).join('')}</div>`;
    } else if (field.type === 'checkbox') {
      control = `<label class="check-control"><input type="checkbox" data-field="${id}" ${value ? 'checked' : ''}><span>Tick existing checkbox</span></label>`;
    } else if (field.type === 'signature') {
      const present = !!state.signatures[field.id];
      control = `
        <div class="signature-control">
          <div class="signature-status ${present ? 'has-signature' : ''}">${present ? 'Signature added' : 'No signature added'}</div>
          <button class="btn btn-outline btn-small" type="button" data-signature="${id}">${present ? 'Edit signature' : 'Draw / upload actual signature'}</button>
          <button class="btn btn-quiet btn-small" type="button" data-clear-signature="${id}" ${present ? '' : 'disabled'}>Remove</button>
        </div>`;
    } else if (field.type === 'textarea') {
      control = `<textarea data-field="${id}" rows="2" placeholder="Enter ${escapeHtml(String(field.label || '').toLowerCase())}">${escapeHtml(value)}</textarea>`;
    } else {
      const type = field.type === 'date' ? 'date' : field.type === 'email' ? 'email' : 'text';
      const inputMode = field.type === 'number' ? 'numeric' : 'text';
      control = `<input data-field="${id}" type="${type}" inputmode="${inputMode}" value="${escapeHtml(value)}" placeholder="${field.type === 'date' ? 'Select date' : `Enter ${escapeHtml(String(field.label || '').toLowerCase())}`}" autocomplete="off">`;
    }

    return `
      <div class="form-control" data-control="${id}">
        <div class="control-label-row"><label>${escapeHtml(field.label || field.id)}</label><span>Optional</span></div>
        ${control}
        ${field.help ? `<small class="help-text">${escapeHtml(field.help)}</small>` : ''}
      </div>`;
  }

  function attachFieldListeners() {
    el('fields-form').querySelectorAll('[data-field]').forEach((input) => {
      const update = () => updateValue(input.dataset.field, input.type === 'checkbox' ? input.checked : input.value);
      input.addEventListener('input', update);
      input.addEventListener('change', update);
      input.addEventListener('compositionend', update);
    });

    el('fields-form').querySelectorAll('input[type="radio"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        updateValue(input.name, input.value);
        renderFields();
      });
    });

    el('fields-form').querySelectorAll('[data-signature]').forEach((button) => {
      button.addEventListener('click', () => openSignature(button.dataset.signature));
    });

    el('fields-form').querySelectorAll('[data-clear-signature]').forEach((button) => {
      button.addEventListener('click', () => {
        delete state.signatures[button.dataset.clearSignature];
        delete state.signatureImages[button.dataset.clearSignature];
        renderFields();
        drawPreview();
      });
    });
  }

  function updateValue(id, value) {
    state.values[id] = value;
    const controllingField = state.config.fields.find((field) => field.id === id);
    if (controllingField?.type === 'choice') renderFields();
    drawPreview();
  }

  el('case-mode').value = state.caseMode;
  el('case-mode').addEventListener('change', (event) => {
    state.caseMode = event.target.value;
    drawPreview();
  });

  el('clear-form').addEventListener('click', () => {
    if (!confirm('Clear all currently entered applicant details and signatures?')) return;
    state.values = {};
    state.signatures = {};
    state.signatureImages = {};
    renderFields();
    drawPreview();
  });

  // -------------------- Text formatting & preview rendering --------------------
  function displayValue(field) {
    let value = '';
    if (field.type === 'derived') value = state.values[field.derivedFrom] || '';
    else if (field.copyFrom && state.values.resAddressMode === 'Same as above') value = state.values[field.copyFrom] ?? '';
    else value = state.values[field.id] ?? '';

    if (value === '' || value === null || value === undefined) return '';
    value = String(value);

    if (field.format === 'dd/mm/yyyy' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [year, month, day] = value.split('-');
      value = `${day}/${month}/${year}`;
    }

    if (state.caseMode === 'upper') value = value.toLocaleUpperCase();
    return value;
  }

  function drawPreview() {
    if (!state.certificate || !state.images[state.page]) return;
    const image = state.images[state.page];
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0);

    const fields = state.config.fields.filter((field) =>
      field.page === state.page && (fieldIsVisible(field) || (field.copyFrom && state.values.resAddressMode === 'Same as above'))
    );
    fields.forEach((field) => drawFieldOverlay(ctx, field, canvas.width, canvas.height));

    setText('preview-page-label', `Page ${state.page} of ${state.certificate.pages}`);
    setText('preview-dimensions', `${canvas.width} × ${canvas.height}px`);
    renderOtherPagesPreview();
  }

  function renderOtherPagesPreview() {
    const container = el('other-pages');
    container.innerHTML = '';
    if (!state.certificate) return;

    for (let page = 1; page <= state.certificate.pages; page += 1) {
      if (page === state.page) continue;
      const image = state.images[page];
      if (!image) continue;

      const card = document.createElement('div');
      card.className = 'other-page-card';
      const label = document.createElement('div');
      label.className = 'other-page-label';
      label.textContent = `Page ${page}`;
      const pageCanvas = document.createElement('canvas');
      pageCanvas.className = 'other-page-canvas';
      pageCanvas.width = image.naturalWidth;
      pageCanvas.height = image.naturalHeight;
      const pageContext = pageCanvas.getContext('2d');
      pageContext.drawImage(image, 0, 0);

      state.config.fields.filter((field) =>
        field.page === page && (fieldIsVisible(field) || (field.copyFrom && state.values.resAddressMode === 'Same as above'))
      ).forEach((field) => drawFieldOverlay(pageContext, field, pageCanvas.width, pageCanvas.height));

      card.append(label, pageCanvas);
      container.append(card);
    }
  }

  function drawFieldOverlay(context, field, width, height) {
    const ink = window.APP_CONFIG?.inkColor || '#253044';

    if (field.type === 'choice') {
      const selected = state.values[field.id];
      if (selected && field.anchors?.[selected]) drawTick(context, field.anchors[selected], width, height, ink);
      if (state.layoutMode) drawAnchorGuides(context, field, width, height);
      return;
    }

    if (field.type === 'checkbox') {
      if (state.values[field.id]) drawTick(context, field.anchors?.checked || field.rect, width, height, ink);
      if (state.layoutMode) drawAnchorGuides(context, field, width, height);
      return;
    }

    if (field.type === 'signature') {
      const data = state.signatures[field.id];
      if (data && field.rect) {
        let image = state.signatureImages[field.id];
        if (!image) {
          image = new Image();
          state.signatureImages[field.id] = image;
          image.onload = () => { if (state.certificate) drawPreview(); };
          image.src = data;
        }
        if (image.complete && image.naturalWidth) drawContain(context, image, field.rect, width, height);
      }
      if (state.layoutMode && field.rect) drawRectGuide(context, field.rect, width, height, field.label);
      return;
    }

    const text = displayValue(field);
    if (text && field.rect) {
      drawTextFit(context, text, field.rect, width, height, ink, field.type === 'textarea', field);
    }
    if (state.layoutMode && field.rect) drawRectGuide(context, field.rect, width, height, field.label);
  }

  // Returns a saved, field-specific baseline ratio. If no baseline has been
  // calibrated yet, return null so the existing centered placement is preserved.
  function getFieldBaseline(field, multiline) {
    const value = Number(field.baseline);
    if (field.baseline !== undefined && field.baseline !== null && Number.isFinite(value)) {
      return clamp(value, 0.08, 0.96);
    }
    return null;
  }

  function getFontMetrics(context, text) {
    const metrics = context.measureText(text || 'Mg');
    const ascent = Number.isFinite(metrics.actualBoundingBoxAscent) ? metrics.actualBoundingBoxAscent : context.font.match(/([\d.]+)px/)?.[1] * 0.78 || 12;
    const descent = Number.isFinite(metrics.actualBoundingBoxDescent) ? metrics.actualBoundingBoxDescent : context.font.match(/([\d.]+)px/)?.[1] * 0.22 || 4;
    return { ascent, descent };
  }

  function drawTextFit(context, text, rect, width, height, color, multiline, field = {}) {
    const x = rect[0] * width;
    const y = rect[1] * height;
    const w = rect[2] * width;
    const h = rect[3] * height;
    if (w <= 2 || h <= 2) return;

    const fontStack = state.fontFamily || field.fontFamily || window.APP_CONFIG?.handwritingFont || 'Caveat, cursive';
    const fontWeight = state.fontWeight || '400';
    const configuredSize = Number(field.fontSize);
    const sizeScale = state.previewFontSize / 20;
    const minimumSize = Math.max(8, Number(field.minFontSize) || MIN_FONT_SIZE);
    const maximumSize = Math.max(minimumSize, (Number(field.maxFontSize) || 38) * sizeScale);
    let fontSize = Number.isFinite(configuredSize) && configuredSize > 0
      ? clamp(configuredSize * sizeScale, minimumSize, maximumSize)
      : clamp(h * (multiline ? 0.48 : 0.62) * sizeScale, minimumSize, maximumSize);

    const innerWidth = Math.max(1, w - 4);
    const lineHeightRatio = Number(field.lineHeight) > 0 ? Number(field.lineHeight) : 1.12;
    let lines = multiline ? wrapLines(context, text, innerWidth, fontStack, fontSize, fontWeight) : [String(text)];
    let lineHeight = fontSize * lineHeightRatio;
    let maxLines = multiline
      ? Math.max(1, Math.floor((h * 0.92) / lineHeight))
      : 1;

    // Reduce font size until the text fits the available width and number of lines.
    while (fontSize > minimumSize && (
      lines.some((line) => measure(context, line, fontStack, fontSize, fontWeight) > innerWidth) ||
      (multiline && lines.length > maxLines)
    )) {
      fontSize = Math.max(minimumSize, fontSize - 0.5);
      lines = multiline ? wrapLines(context, text, innerWidth, fontStack, fontSize, fontWeight) : [String(text)];
      lineHeight = fontSize * lineHeightRatio;
      maxLines = multiline ? Math.max(1, Math.floor((h * 0.92) / lineHeight)) : 1;
    }

    if (multiline && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
    }

    context.save();
    context.fillStyle = color;
    context.font = `${fontWeight} ${fontSize}px ${fontStack}`;
    context.textAlign = field.textAlign === 'center' || field.textAlign === 'right' ? field.textAlign : 'left';
    const customBaseline = getFieldBaseline(field, multiline);
    context.textBaseline = customBaseline === null ? 'middle' : 'alphabetic';
    context.lineJoin = 'round';

    const totalHeight = lines.length * lineHeight;
    let firstBaseline;

    if (customBaseline === null) {
      // Backward-compatible default: keep the original centered rendering until
      // the owner calibrates this particular field in Placement mode.
      firstBaseline = y + Math.max(fontSize * 0.55, (h - totalHeight) / 2 + lineHeight / 2);
    } else {
      // Custom baseline is an independent percentage of this field's own box.
      firstBaseline = y + h * customBaseline;
      const firstMetrics = getFontMetrics(context, lines[0] || text);
      const minBaseline = y + firstMetrics.ascent + 1;
      const maxBaseline = y + h - firstMetrics.descent - 1;
      if (maxBaseline >= minBaseline) firstBaseline = clamp(firstBaseline, minBaseline, maxBaseline);
      else firstBaseline = y + h / 2;
    }

    let drawX = x + 2;
    if (context.textAlign === 'center') drawX = x + w / 2;
    if (context.textAlign === 'right') drawX = x + w - 2;

    lines.forEach((line, index) => {
      const baseline = firstBaseline + index * lineHeight;
      const availableLineWidth = innerWidth;
      const measuredWidth = context.measureText(line).width;

      if (measuredWidth > availableLineWidth && !multiline) {
        // Use Canvas's maxWidth fitting instead of deleting the end of a person's name.
        context.fillText(line, drawX, baseline, availableLineWidth);
      } else {
        context.fillText(line, drawX, baseline);
      }
    });

    context.restore();
  }

  function measure(context, text, fontStack, size, weight = '400') {
    context.save();
    context.font = `${weight} ${size}px ${fontStack}`;
    const width = context.measureText(text).width;
    context.restore();
    return width;
  }

  function wrapLines(context, text, maxWidth, fontStack, size, weight = '400') {
    context.save();
    context.font = `${weight} ${size}px ${fontStack}`;
    const paragraphs = String(text).split(/\r?\n/);
    const lines = [];

    paragraphs.forEach((paragraph) => {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        return;
      }

      let line = '';
      words.forEach((word) => {
        const candidate = line ? `${line} ${word}` : word;
        if (context.measureText(candidate).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      });
      if (line) lines.push(line);
    });

    context.restore();
    return lines;
  }

  function drawTick(context, rect, width, height, color) {
    if (!rect) return;
    const x = rect.x * width;
    const y = rect.y * height;
    const w = rect.w * width;
    const h = rect.h * height;
    context.save();
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = Math.max(3, Math.min(6, h * 0.22));
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.font = `bold ${Math.max(18, h * 0.92)}px Arial, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('✓', x + w / 2, y + h / 2 + h * 0.02);
    context.restore();
  }

  function drawContain(context, image, rect, width, height) {
    const x = rect[0] * width;
    const y = rect[1] * height;
    const w = rect[2] * width;
    const h = rect[3] * height;
    const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const dw = image.naturalWidth * scale;
    const dh = image.naturalHeight * scale;
    context.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  function drawRectGuide(context, rect, width, height, label) {
    const x = rect[0] * width;
    const y = rect[1] * height;
    const w = rect[2] * width;
    const h = rect[3] * height;
    context.save();
    context.strokeStyle = '#2563eb';
    context.lineWidth = 3;
    context.setLineDash([8, 5]);
    context.strokeRect(x, y, w, h);
    context.setLineDash([]);
    context.fillStyle = 'rgba(37,99,235,.88)';
    context.font = 'bold 18px Arial';
    const tag = String(label || '').slice(0, 34);
    const tw = context.measureText(tag).width + 12;
    context.fillRect(x, y - 25, Math.min(tw, Math.max(w, 100)), 23);
    context.fillStyle = '#fff';
    context.fillText(tag, x + 6, y - 8);
    context.restore();
  }

  function drawAnchorGuides(context, field, width, height) {
    Object.entries(field.anchors || {}).forEach(([name, rect]) => {
      const x = rect.x * width;
      const y = rect.y * height;
      const w = rect.w * width;
      const h = rect.h * height;
      context.save();
      context.strokeStyle = '#d97706';
      context.lineWidth = 3;
      context.setLineDash([6, 4]);
      context.strokeRect(x, y, w, h);
      context.setLineDash([]);
      context.fillStyle = '#9a3412';
      context.font = 'bold 16px Arial';
      context.fillText(name, x, y - 4);
      context.restore();
    });
  }

  // -------------------- Page navigation & PNG exports --------------------
  function renderPageTabs() {
    el('page-tabs').innerHTML = Array.from({ length: state.certificate.pages }, (_, index) => {
      const page = index + 1;
      return `<button class="page-tab ${state.page === page ? 'active' : ''}" type="button" data-page="${page}">Page ${page}</button>`;
    }).join('');

    el('page-tabs').querySelectorAll('[data-page]').forEach((button) => {
      button.addEventListener('click', () => {
        state.page = Number(button.dataset.page);
        renderPageTabs();
        renderFields();
        drawPreview();
      });
    });
  }

  function downloadCanvasAsPng(fileName) {
    canvas.toBlob((blob) => {
      if (!blob) {
        alert('PNG export failed. Try again in this browser.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  }

  el('export-current').addEventListener('click', () => {
    if (!state.certificate) return;
    const wasLayout = state.layoutMode;
    state.layoutMode = false;
    drawPreview();
    downloadCanvasAsPng(`${state.certificate.id}-page-${state.page}.png`);
    state.layoutMode = wasLayout;
    if (wasLayout) drawPreview();
  });

  el('export-all').addEventListener('click', async () => {
    if (!state.certificate) return;
    const originalPage = state.page;
    const wasLayout = state.layoutMode;
    state.layoutMode = false;

    for (let page = 1; page <= state.certificate.pages; page += 1) {
      state.page = page;
      drawPreview();
      await new Promise((resolve) => setTimeout(resolve, 180));
      downloadCanvasAsPng(`${state.certificate.id}-page-${page}.png`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    state.page = originalPage;
    state.layoutMode = wasLayout;
    renderPageTabs();
    drawPreview();
  });

  // -------------------- Field placement editor --------------------
  el('layout-toggle').addEventListener('click', () => {
    state.layoutMode = !state.layoutMode;
    el('layout-toolbar').classList.toggle('hidden', !state.layoutMode);
    el('layout-toggle').textContent = state.layoutMode ? 'Exit placement mode' : 'Adjust placement';
    state.selectedTarget = null;
    renderPositionControls();
    drawPreview();
  });

  function allEditableTargets(page) {
    const targets = [];
    state.config.fields.filter((field) => field.page === page).forEach((field) => {
      if (field.rect) targets.push({ fieldId: field.id, kind: 'rect', label: field.label, rect: field.rect });
      if (field.anchors) {
        Object.entries(field.anchors).forEach(([anchorName, rect]) => {
          targets.push({
            fieldId: field.id,
            anchorName,
            kind: 'anchor',
            label: `${field.label}: ${anchorName}`,
            rect: [rect.x, rect.y, rect.w, rect.h]
          });
        });
      }
    });
    return targets;
  }

  function pointerCoords(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) / bounds.width * canvas.width,
      y: (event.clientY - bounds.top) / bounds.height * canvas.height
    };
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!state.layoutMode || !state.certificate) return;
    const point = pointerCoords(event);
    const targets = allEditableTargets(state.page).reverse();
    const hit = targets.find((target) => {
      const [x, y, w, h] = target.rect;
      return point.x >= x * canvas.width - 8 && point.x <= (x + w) * canvas.width + 8 &&
        point.y >= y * canvas.height - 8 && point.y <= (y + h) * canvas.height + 8;
    });
    if (!hit) return;

    state.selectedTarget = { fieldId: hit.fieldId, kind: hit.kind, anchorName: hit.anchorName || null };
    const [x, y, w, h] = hit.rect;
    const resize = point.x > (x + w) * canvas.width - 18 && point.y > (y + h) * canvas.height - 18;
    state.drag = { ...state.selectedTarget, startX: point.x, startY: point.y, startRect: [x, y, w, h], resize };
    canvas.setPointerCapture(event.pointerId);
    renderPositionControls();
    drawPreview();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!state.drag) return;
    const point = pointerCoords(event);
    const dx = (point.x - state.drag.startX) / canvas.width;
    const dy = (point.y - state.drag.startY) / canvas.height;
    let [x, y, w, h] = state.drag.startRect;

    if (state.drag.resize) {
      w = Math.max(0.012, Math.min(0.95, w + dx));
      h = Math.max(0.012, Math.min(0.25, h + dy));
    } else {
      x = clamp(x + dx, 0, 0.99 - w);
      y = clamp(y + dy, 0, 0.99 - h);
    }

    setTargetRect(state.drag, x, y, w, h);
    renderPositionControls();
    drawPreview();
  });

  canvas.addEventListener('pointerup', () => { state.drag = null; });
  canvas.addEventListener('pointercancel', () => { state.drag = null; });

  function setTargetRect(target, x, y, w, h) {
    const field = state.config.fields.find((item) => item.id === target.fieldId);
    if (!field) return;
    if (target.kind === 'rect') field.rect = [x, y, w, h];
    else field.anchors[target.anchorName] = { x, y, w, h };
  }

  function getSelectedField() {
    if (!state.selectedTarget) return null;
    return state.config.fields.find((item) => item.id === state.selectedTarget.fieldId) || null;
  }

  function getSelectedRect() {
    const field = getSelectedField();
    if (!field) return null;
    if (state.selectedTarget.kind === 'rect') return field.rect;
    const anchor = field.anchors?.[state.selectedTarget.anchorName];
    return anchor ? [anchor.x, anchor.y, anchor.w, anchor.h] : null;
  }

  function renderPositionControls() {
    const target = state.selectedTarget;
    const panel = el('selected-position-controls');
    if (!target) {
      panel.classList.add('hidden');
      panel.innerHTML = '';
      return;
    }

    const field = getSelectedField();
    const rect = getSelectedRect();
    if (!field || !rect) {
      panel.classList.add('hidden');
      panel.innerHTML = '';
      return;
    }

    panel.classList.remove('hidden');
    const isTextField = target.kind === 'rect' && !['choice', 'checkbox', 'signature'].includes(field.type);
    const baselineValue = getFieldBaseline(field, field.type === 'textarea') ??
      (field.type === 'textarea' ? DEFAULT_MULTILINE_BASELINE : DEFAULT_SINGLE_LINE_BASELINE);

    panel.innerHTML = `
      <strong>Selected: ${escapeHtml(target.kind === 'anchor' ? `${field.label} — ${target.anchorName}` : field.label)}</strong>
      <div class="position-inputs">
        ${['X', 'Y', 'W', 'H'].map((label, index) => `
          <label>${label}<input type="number" min="0" max="1" step="0.001" data-position="${index}" value="${rect[index].toFixed(3)}"></label>
        `).join('')}
      </div>
      ${isTextField ? `
        <div class="position-inputs alignment-control-row">
          <label>Text alignment
            <select data-text-align>
              <option value="left" ${(!field.textAlign || field.textAlign === 'left') ? 'selected' : ''}>Left</option>
              <option value="center" ${field.textAlign === 'center' ? 'selected' : ''}>Center</option>
              <option value="right" ${field.textAlign === 'right' ? 'selected' : ''}>Right</option>
            </select>
          </label>
        </div>
        <div class="position-inputs font-size-control-row">
          <label>Font size (px)
            <input type="number" min="8" max="64" step="1" data-font-size-number value="${Number(field.fontSize) > 0 ? Number(field.fontSize) : 20}">
          </label>
          <label class="font-size-range-label">Adjust size
            <input type="range" min="8" max="64" step="1" data-font-size-range value="${Number(field.fontSize) > 0 ? Number(field.fontSize) : 20}">
          </label>
        </div>
        <div class="position-inputs baseline-control-row">
          <label>Text baseline (% of field box)
            <input type="number" min="8" max="96" step="1" data-baseline value="${Math.round(baselineValue * 100)}">
          </label>
        </div>
        <span class="help-text">Font size updates the selected field immediately. Save placement to keep the size for next time. Baseline moves the writing line up or down.</span>
      ` : ''}
      <span class="help-text">X, Y, W and H use normalized coordinates from 0 to 1. Drag the selected outline to adjust the field area.</span>`;

    panel.querySelectorAll('[data-position]').forEach((input) => {
      input.addEventListener('change', () => {
        const current = getSelectedRect();
        const next = current.slice();
        next[Number(input.dataset.position)] = clamp(Number(input.value), 0, 1);
        setTargetRect(target, next[0], next[1], next[2], next[3]);
        drawPreview();
      });
    });

    const alignmentInput = panel.querySelector('[data-text-align]');
    if (alignmentInput) alignmentInput.addEventListener('change', () => {
      const selectedField = getSelectedField();
      if (!selectedField) return;
      selectedField.textAlign = alignmentInput.value;
      drawPreview();
    });

    const fontNumber = panel.querySelector('[data-font-size-number]');
    const fontRange = panel.querySelector('[data-font-size-range]');
    if (fontNumber && fontRange) {
      const updateFontSize = (value) => {
        const selectedField = getSelectedField();
        if (!selectedField) return;
        const size = clamp(Number(value) || 20, 8, 64);
        selectedField.fontSize = size;
        fontNumber.value = String(size);
        fontRange.value = String(size);
        drawPreview();
      };
      fontNumber.addEventListener('input', () => updateFontSize(fontNumber.value));
      fontNumber.addEventListener('change', () => updateFontSize(fontNumber.value));
      fontRange.addEventListener('input', () => updateFontSize(fontRange.value));
    }

    const baselineInput = panel.querySelector('[data-baseline]');
    if (baselineInput) {
      const updateBaseline = () => {
        const selectedField = getSelectedField();
        if (!selectedField) return;
        selectedField.baseline = clamp(Number(baselineInput.value) / 100, 0.08, 0.96);
        drawPreview();
      };
      baselineInput.addEventListener('input', updateBaseline);
      baselineInput.addEventListener('change', updateBaseline);
    }
  }

  function applySavedLayout() {
    try {
      const raw = localStorage.getItem(`cfs-layout-${state.certificate.id}`);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const isVersioned = saved && typeof saved === 'object' && saved._layoutRevision !== undefined;
      if (['delayed-birth-certificate', 'prc-higher-education'].includes(state.certificate.id) && (!isVersioned || saved._layoutRevision !== state.config.layoutRevision)) {
        localStorage.removeItem(`cfs-layout-${state.certificate.id}`);
        return;
      }
      const savedFields = isVersioned ? saved.fields : saved;
      state.config.fields.forEach((field) => {
        const position = savedFields[field.id];
        if (!position) return;
        if (position.rect) field.rect = position.rect;
        if (position.anchors) field.anchors = position.anchors;
        if (isFiniteNumber(position.baseline)) field.baseline = position.baseline;
        if (isFiniteNumber(position.fontSize)) field.fontSize = position.fontSize;
        if (['left', 'center', 'right'].includes(position.textAlign)) field.textAlign = position.textAlign;
      });
    } catch (error) {
      console.warn('Saved layout could not be loaded.', error);
    }
  }

  function layoutPayload() {
    const output = {};
    state.config.fields.forEach((field) => {
      const item = {};
      if (field.rect) item.rect = field.rect;
      if (field.anchors) item.anchors = field.anchors;
      if (isFiniteNumber(field.baseline)) item.baseline = field.baseline;
      if (isFiniteNumber(field.fontSize)) item.fontSize = field.fontSize;
      if (['left', 'center', 'right'].includes(field.textAlign)) item.textAlign = field.textAlign;
      if (Object.keys(item).length) output[field.id] = item;
    });
    if (['delayed-birth-certificate', 'prc-higher-education'].includes(state.certificate?.id)) return { _layoutRevision: state.config.layoutRevision, fields: output };
    return output;
  }

  el('save-layout').addEventListener('click', () => {
    localStorage.setItem(`cfs-layout-${state.certificate.id}`, JSON.stringify(layoutPayload()));
    alert('Placement settings saved in this browser. Use Download fields.json to export the updated field positions and baselines for GitHub.');
  });

  el('download-config').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'fields.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  });

  el('reset-layout').addEventListener('click', async () => {
    if (!confirm('Reset this certificate layout to the initial positions in its fields.json file?')) return;
    localStorage.removeItem(`cfs-layout-${state.certificate.id}`);
    await openCertificate(state.certificate.id);
    state.layoutMode = true;
    el('layout-toolbar').classList.remove('hidden');
    el('layout-toggle').textContent = 'Exit placement mode';
    drawPreview();
  });

  // -------------------- Actual applicant signature pad --------------------
  function openSignature(fieldId) {
    state.currentSignatureField = fieldId;
    state.signaturePadDirty = false;
    state.signatureUploadData = null;
    clearSignaturePad();
    el('signature-upload').value = '';

    const existing = state.signatures[fieldId];
    if (existing) {
      const image = new Image();
      image.onload = () => sigCtx.drawImage(image, 0, 0, signaturePad.width, signaturePad.height);
      image.src = existing;
      state.signaturePadDirty = true;
    }

    el('signature-modal').classList.remove('hidden');
  }

  function clearSignaturePad() {
    sigCtx.clearRect(0, 0, signaturePad.width, signaturePad.height);
    sigCtx.strokeStyle = '#151515';
    sigCtx.lineWidth = 5;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';
    state.signaturePadDirty = false;
  }

  let signing = false;
  function signaturePoint(event) {
    const bounds = signaturePad.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) / bounds.width * signaturePad.width,
      y: (event.clientY - bounds.top) / bounds.height * signaturePad.height
    };
  }

  signaturePad.addEventListener('pointerdown', (event) => {
    signing = true;
    signaturePad.setPointerCapture(event.pointerId);
    const point = signaturePoint(event);
    sigCtx.beginPath();
    sigCtx.moveTo(point.x, point.y);
    state.signaturePadDirty = true;
  });

  signaturePad.addEventListener('pointermove', (event) => {
    if (!signing) return;
    const point = signaturePoint(event);
    sigCtx.lineTo(point.x, point.y);
    sigCtx.stroke();
  });

  signaturePad.addEventListener('pointerup', () => { signing = false; });
  signaturePad.addEventListener('pointercancel', () => { signing = false; });
  el('clear-signature').addEventListener('click', clearSignaturePad);
  el('close-signature').addEventListener('click', () => el('signature-modal').classList.add('hidden'));
  el('signature-modal').addEventListener('click', (event) => {
    if (event.target === el('signature-modal')) el('signature-modal').classList.add('hidden');
  });

  el('signature-upload').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file for the actual applicant signature.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      state.signatureUploadData = reader.result;
      clearSignaturePad();
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(signaturePad.width / image.width, signaturePad.height / image.height);
        const imageWidth = image.width * scale;
        const imageHeight = image.height * scale;
        sigCtx.clearRect(0, 0, signaturePad.width, signaturePad.height);
        sigCtx.drawImage(image, (signaturePad.width - imageWidth) / 2, (signaturePad.height - imageHeight) / 2, imageWidth, imageHeight);
        state.signaturePadDirty = true;
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  el('save-signature').addEventListener('click', () => {
    if (!state.currentSignatureField) return;
    if (!state.signaturePadDirty) {
      alert('Please draw or upload the applicant’s actual signature first.');
      return;
    }
    state.signatures[state.currentSignatureField] = signaturePad.toDataURL('image/png');
    delete state.signatureImages[state.currentSignatureField];
    el('signature-modal').classList.add('hidden');
    renderFields();
    drawPreview();
  });

  // -------------------- Initial state --------------------
  renderLibrary();
  renderAdminCertificateManagement();
  if (!window.APP_CONFIG?.accessPin) {
    setText('pin-error', 'Owner setup required: set your own PIN in js/config.js before publishing.');
  }
})();
