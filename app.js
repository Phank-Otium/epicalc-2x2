(function (root) {
  "use strict";

  // Versión 1.2.2: Se agrega el flag en el código para activar o desactivar el menú de ejemplos exportables a JSON (inactivo por defecto)
  const ENABLE_CASES_JSON_FEATURE = false;

  function resolveCalculateStats() {
    if (typeof root.calculateEpiStats === "function") {
      return root.calculateEpiStats;
    }
    if (typeof require === "function") {
      try {
        const mod = require("./stats.js");
        if (mod && typeof mod.calculateEpiStats === "function") {
          return mod.calculateEpiStats;
        }
      } catch (_err) {
        // Ignorar al ejecutarse en el navegador
      }
    }
    throw new Error("calculateEpiStats is not available.");
  }

  function resolveCasesApi() {
    if (root.EpiCases && typeof root.EpiCases.getBuiltinExamples === "function") {
      return root.EpiCases;
    }
    if (typeof require === "function") {
      try {
        const mod = require("./cases.js");
        if (mod && typeof mod.getBuiltinExamples === "function") {
          return mod;
        }
      } catch (_err) {
        // Ignorar al ejecutarse en el navegador
      }
    }
    throw new Error("EpiCases is not available.");
  }

  function getChrome() {
    if (typeof chrome !== "undefined" && chrome) return chrome;
    if (root.chrome) return root.chrome;
    return null;
  }

  function t(key, fallback) {
    const ch = getChrome();
    if (ch && ch.i18n && typeof ch.i18n.getMessage === "function") {
      const msg = ch.i18n.getMessage(key);
      if (msg) return msg;
    }
    return fallback !== undefined ? fallback : key;
  }

  function getUiLocale() {
    const ch = getChrome();
    if (ch && ch.i18n && typeof ch.i18n.getUILanguage === "function") {
      const lang = String(ch.i18n.getUILanguage() || "").trim().toLowerCase();
      if (lang.startsWith("es")) return "es";
      if (lang) return "en";
    }
    return "en";
  }

  function getDesignBadgeText(studyDesign) {
    const keyMap = {
      cohort: "designCohort",
      "case-control": "designCaseControl",
      "cross-sectional": "designCrossSectional",
      rct: "designRct",
      other: "designOther",
    };
    const key = keyMap[studyDesign] || "designOther";
    return t(key, studyDesign || "other");
  }

  function createInitialState() {
    return {
      activeTab: "panel-summary",
      activeCase: null,
      inputsDirty: false,
      lastCalculation: null,
      parsedRows: [],
      headers: [],
      casesFeatureEnabled: ENABLE_CASES_JSON_FEATURE,
    };
  }

  let appState = createInitialState();
  const initializedDocs = new WeakSet();

  function getAppState() {
    return appState;
  }

  function getEl(doc, id) {
    return doc && typeof doc.getElementById === "function"
      ? doc.getElementById(id)
      : null;
  }

  function applyTranslations(doc) {
    const targetDoc = doc || root.document;
    if (!targetDoc) return;

    const ch = getChrome();
    if (targetDoc.documentElement) {
      const rawLang =
        ch && ch.i18n && typeof ch.i18n.getUILanguage === "function"
          ? ch.i18n.getUILanguage()
          : getUiLocale();
      if (rawLang) {
        targetDoc.documentElement.lang = rawLang;
      }
    }

    if (typeof targetDoc.querySelectorAll === "function") {
      targetDoc.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.dataset && el.dataset.i18n;
        if (!key) return;
        const msg =
          ch && ch.i18n && typeof ch.i18n.getMessage === "function"
            ? ch.i18n.getMessage(key)
            : "";
        if (msg) {
          el.textContent = msg;
        }
      });

      targetDoc.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
        const key = el.dataset && el.dataset.i18nPlaceholder;
        if (!key) return;
        const msg =
          ch && ch.i18n && typeof ch.i18n.getMessage === "function"
            ? ch.i18n.getMessage(key)
            : "";
        if (msg) {
          el.placeholder = msg;
        }
      });
    }

    const versionEl = getEl(targetDoc, "app-version");
    if (
      versionEl &&
      ch &&
      ch.runtime &&
      typeof ch.runtime.getManifest === "function"
    ) {
      const manifest = ch.runtime.getManifest();
      if (manifest && manifest.version) {
        versionEl.textContent = `v${manifest.version}`;
      }
    }

    if (initializedDocs.has(targetDoc)) {
      const exampleSelect = getEl(targetDoc, "example-select");
      if (exampleSelect) {
        const prevValue = exampleSelect.value;
        populateExampleSelect(targetDoc, prevValue);
      }
    }
  }

  function clearNode(node) {
    if (!node) return;
    if (typeof node.replaceChildren === "function") {
      node.replaceChildren();
    } else {
      node.textContent = "";
      if (Array.isArray(node.children)) {
        node.children.length = 0;
      }
    }
  }

  function hideCaseImportError(doc) {
    const el = getEl(doc, "case-import-error");
    if (el) {
      el.textContent = "";
      el.style.display = "none";
    }
  }

  function showCaseImportError(doc, msg) {
    const el = getEl(doc, "case-import-error");
    if (el) {
      el.textContent = msg;
      el.style.display = "block";
    }
  }

  function hideExportError(doc) {
    const el = getEl(doc, "export-error-msg");
    if (el) {
      el.textContent = "";
      el.style.display = "none";
    }
  }

  function showExportError(doc, targetId, msg) {
    const el = getEl(doc, targetId || "export-error-msg");
    if (el) {
      el.textContent = msg;
      el.style.display = "block";
    }
  }

  function hideFeedback(doc) {
    const errBox = getEl(doc, "error-box");
    if (errBox) errBox.style.display = "none";
    const results = getEl(doc, "results");
    if (results) results.style.display = "none";
    hideExportError(doc);
    hideCaseImportError(doc);
  }

  function showError(doc, msg) {
    const errBox = getEl(doc, "error-box");
    if (errBox) {
      errBox.textContent = msg;
      errBox.style.display = "block";
    }
    const results = getEl(doc, "results");
    if (results) results.style.display = "none";
    hideExportError(doc);
  }

  function populateSelectOptions(doc, selectEl, items) {
    if (!selectEl) return;
    clearNode(selectEl);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const opt = doc.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      selectEl.appendChild(opt);
    }
    if (items.length > 0) {
      selectEl.selectedIndex = 0;
      selectEl.value = items[0].value;
    } else {
      selectEl.selectedIndex = -1;
      selectEl.value = "";
    }
  }

  function updateUniqueValues(doc, colSelectId, valSelectId) {
    const colSelect = getEl(doc, colSelectId);
    const valSelect = getEl(doc, valSelectId);
    if (!colSelect || !valSelect) return;

    const colName = colSelect.value;
    const uniqueVals = [
      ...new Set(appState.parsedRows.map((r) => r[colName]).filter((v) => v !== "")),
    ];
    populateSelectOptions(
      doc,
      valSelect,
      uniqueVals.map((val) => ({ value: val, label: val }))
    );
  }

  function populateColumnSelectors(doc) {
    const colExp = getEl(doc, "col-exposure");
    const colOut = getEl(doc, "col-outcome");
    if (!colExp || !colOut) return;

    const items = appState.headers.map((h) => ({ value: h, label: h }));
    populateSelectOptions(doc, colExp, items);
    populateSelectOptions(doc, colOut, items);

    if (appState.headers.length > 1) {
      colOut.selectedIndex = 1;
      colOut.value = appState.headers[1];
    }

    updateUniqueValues(doc, "col-exposure", "val-exposure");
    updateUniqueValues(doc, "col-outcome", "val-outcome");

    const selectorsBox = getEl(doc, "column-selectors");
    if (selectorsBox) {
      selectorsBox.style.display = "block";
    }
  }

  function parseTabularText(text, doc) {
    const targetDoc = doc || root.document;
    const lines = String(text || "")
      .trim()
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "");
    if (lines.length < 2) {
      throw new Error(t("errMinRows"));
    }

    const firstLine = lines[0];
    const delimiters = ["\t", ";", ","];
    let delimiter = ",";
    let maxCount = 0;

    delimiters.forEach((d) => {
      const count = firstLine.split(d).length - 1;
      if (count > maxCount) {
        maxCount = count;
        delimiter = d;
      }
    });

    const splitLine = (line) =>
      line.split(delimiter).map((cell) => cell.trim().replace(/^["']|["']$/g, ""));

    appState.headers = splitLine(lines[0]);
    appState.parsedRows = lines.slice(1).map((line) => {
      const values = splitLine(line);
      const obj = {};
      appState.headers.forEach((h, idx) => {
        obj[h] = values[idx] !== undefined ? values[idx] : "";
      });
      return obj;
    });

    if (targetDoc) {
      populateColumnSelectors(targetDoc);
    }
  }

  function formatP(p) {
    return p < 0.0001 ? "< 0.0001" : p.toFixed(4);
  }

  function appendSigBadge(doc, parent, p) {
    const span = doc.createElement("span");
    const isSig = p < 0.05;
    span.className = isSig ? "badge-sig" : "badge-nosig";
    span.textContent = isSig ? t("sigBadge") : t("nosigBadge");
    parent.appendChild(span);
  }

  function renderInterpretation(doc, interp) {
    const box = getEl(doc, "interpretation-box");
    if (!box || !interp) return;

    const headerEl = getEl(doc, "interp-case-header");
    if (headerEl) headerEl.textContent = interp.headline;

    const summaryEl = getEl(doc, "interp-summary");
    if (summaryEl) summaryEl.textContent = interp.studyContextText;

    const rrEl = getEl(doc, "interp-rr");
    if (rrEl) {
      rrEl.textContent = interp.rr.guidanceText
        ? `${interp.rr.dynamicText} ${interp.rr.guidanceText}`
        : interp.rr.dynamicText;
    }

    const orEl = getEl(doc, "interp-or");
    if (orEl) {
      orEl.textContent = interp.or.guidanceText
        ? `${interp.or.dynamicText} ${interp.or.guidanceText}`
        : interp.or.dynamicText;
    }

    const sigEl = getEl(doc, "interp-significance");
    if (sigEl) {
      sigEl.textContent = interp.significance.dynamicText;
    }

    const caveatsEl = getEl(doc, "interp-caveats");
    if (caveatsEl) {
      const label = t("interpCaveatsLabel", "Methodological Caveats");
      caveatsEl.textContent = `${label}: ${interp.caveatsText}`;
    }
  }

  function renderResults(doc, res, caseData, interp) {
    const errBox = getEl(doc, "error-box");
    if (errBox) errBox.style.display = "none";
    hideExportError(doc);

    const resultsEl = getEl(doc, "results");
    if (resultsEl) resultsEl.style.display = "block";

    const { a, b, c, d, total } = res.cells;
    const countsEl = getEl(doc, "res-counts");
    if (countsEl) {
      countsEl.textContent = `${t("tableSummaryPrefix")}: a=${a}, b=${b}, c=${c}, d=${d} (N=${total})`;
    }

    const rrEl = getEl(doc, "res-rr");
    if (rrEl) rrEl.textContent = res.rr.value.toFixed(3);

    const rrCiEl = getEl(doc, "res-rr-ci");
    if (rrCiEl) {
      rrCiEl.textContent = `[${res.rr.lower.toFixed(3)} – ${res.rr.upper.toFixed(3)}]`;
    }

    const orEl = getEl(doc, "res-or");
    if (orEl) orEl.textContent = res.or.value.toFixed(3);

    const orCiEl = getEl(doc, "res-or-ci");
    if (orCiEl) {
      orCiEl.textContent = `[${res.or.lower.toFixed(3)} – ${res.or.upper.toFixed(3)}]`;
    }

    const chi2El = getEl(doc, "res-chi2");
    if (chi2El) chi2El.textContent = res.chi2Pearson.value.toFixed(3);

    const pvalEl = getEl(doc, "res-pval");
    if (pvalEl) {
      clearNode(pvalEl);
      pvalEl.appendChild(doc.createTextNode(`${formatP(res.chi2Pearson.p)} `));
      appendSigBadge(doc, pvalEl, res.chi2Pearson.p);
    }

    const yatesEl = getEl(doc, "res-yates");
    if (yatesEl) {
      yatesEl.textContent = `${res.chi2Yates.value.toFixed(3)} (p=${formatP(res.chi2Yates.p)})`;
    }

    const fisherEl = getEl(doc, "res-fisher");
    if (fisherEl) {
      clearNode(fisherEl);
      fisherEl.appendChild(doc.createTextNode(`p=${formatP(res.fisher.p)} `));
      appendSigBadge(doc, fisherEl, res.fisher.p);
    }

    const expGrid = getEl(doc, "res-expected");
    if (expGrid) {
      clearNode(expGrid);
      const expEntries = [
        ["Ea", res.expected.a],
        ["Eb", res.expected.b],
        ["Ec", res.expected.c],
        ["Ed", res.expected.d],
      ];
      expEntries.forEach(([label, val]) => {
        const div = doc.createElement("div");
        if (val < 5) {
          div.className = "exp-low";
        }
        div.textContent = `${label}: ${val.toFixed(2)}${val < 5 ? " (<5)" : ""}`;
        expGrid.appendChild(div);
      });
    }

    const warnBox = getEl(doc, "warnings-box");
    if (warnBox) {
      clearNode(warnBox);
      res.warnings.forEach((w) => {
        const div = doc.createElement("div");
        div.className = "warning";
        div.textContent = w;
        warnBox.appendChild(div);
      });
    }

    // Solo mostrar e interpretar resultados en pantalla si el flag de casos/JSON está activo
    if (appState.casesFeatureEnabled) {
      const interpBox = getEl(doc, "interpretation-box");
      if (interpBox) interpBox.style.display = "";
      const casesApi = resolveCasesApi();
      const resolvedInterp =
        interp ||
        casesApi.interpretCaseResults(caseData || null, res, getUiLocale());
      renderInterpretation(doc, resolvedInterp);
    } else {
      const interpBox = getEl(doc, "interpretation-box");
      if (interpBox) interpBox.style.display = "none";
    }
  }

  function renderExamplePreview(doc, example) {
    if (!example) return;
    const badgeEl = getEl(doc, "example-meta-badge");
    if (badgeEl) {
      badgeEl.textContent = `${getDesignBadgeText(example.studyDesign)} · ${example.applicableMeasures.join(", ")}`;
    }
    const descEl = getEl(doc, "example-preview-desc");
    if (descEl) {
      descEl.textContent = example.description;
    }
    const tableEl = getEl(doc, "example-preview-table");
    if (tableEl) {
      const { a, b, c, d } = example.table;
      const total = a + b + c + d;
      tableEl.textContent = `${example.labels.exposureName} → ${example.labels.outcomeName} | a=${a}, b=${b}, c=${c}, d=${d} (N=${total})`;
    }
  }

  function populateExampleSelect(doc, preserveId) {
    const selectEl = getEl(doc, "example-select");
    if (!selectEl) return [];

    const casesApi = resolveCasesApi();
    const examples = casesApi.getBuiltinExamples(getUiLocale());
    populateSelectOptions(
      doc,
      selectEl,
      examples.map((ex) => ({ value: ex.id, label: ex.title }))
    );

    if (examples.length > 0) {
      const target =
        (preserveId && examples.find((ex) => ex.id === preserveId)) || examples[0];
      selectEl.value = target.id;
      selectEl.selectedIndex = examples.indexOf(target);
      renderExamplePreview(doc, target);
    }
    return examples;
  }

  function findSelectedExample(doc) {
    const casesApi = resolveCasesApi();
    const examples = casesApi.getBuiltinExamples(getUiLocale());
    const selectEl = getEl(doc, "example-select");
    const selectedId = selectEl ? selectEl.value : "";
    return examples.find((ex) => ex.id === selectedId) || examples[0] || null;
  }

  function setTableInputValues(doc, table) {
    const ids = ["a", "b", "c", "d"];
    ids.forEach((k) => {
      const input = getEl(doc, `cell-${k}`);
      if (input) {
        input.value = String(table[k]);
      }
    });
  }

  function loadCaseIntoApp(doc, caseData, source) {
    const calculateStats = resolveCalculateStats();
    const casesApi = resolveCasesApi();

    hideCaseImportError(doc);
    hideExportError(doc);

    setTableInputValues(doc, caseData.table);

    const stats = calculateStats(
      caseData.table.a,
      caseData.table.b,
      caseData.table.c,
      caseData.table.d
    );
    const interp = casesApi.interpretCaseResults(
      caseData,
      stats,
      getUiLocale(),
      { calculateStatsFn: calculateStats }
    );

    appState.activeCase = caseData;
    appState.inputsDirty = false;
    appState.lastCalculation = {
      source: source || "case",
      caseData,
      stats,
      interpretation: interp,
    };

    renderResults(doc, stats, caseData, interp);
  }

  function buildCaseForExport(doc) {
    const casesApi = resolveCasesApi();
    const locale = getUiLocale();

    if (appState.activeCase) {
      return appState.activeCase;
    }

    if (appState.lastCalculation && !appState.inputsDirty) {
      if (appState.lastCalculation.caseData) {
        return appState.lastCalculation.caseData;
      }
      const cells = appState.lastCalculation.stats.cells;
      return casesApi.buildCaseFromCurrentInputs(
        {
          a: cells.a,
          b: cells.b,
          c: cells.c,
          d: cells.d,
        },
        locale
      );
    }

    const keys = ["a", "b", "c", "d"];
    const rawValues = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const input = getEl(doc, `cell-${k}`);
      const raw = input ? String(input.value || "").trim() : "";
      if (raw === "") {
        throw new casesApi.CaseValidationError(
          casesApi.ERROR_CODES.ERR_INVALID_FIELD,
          "table",
          t("errNoCaseToExport", "Calculate a valid 2×2 table or load/import a case before exporting JSON.")
        );
      }
      const num = Number(raw);
      rawValues[k] = num;
    }

    return casesApi.buildCaseFromCurrentInputs(rawValues, locale);
  }

  function triggerJsonDownload(doc, jsonText, filename) {
    const BlobCtor = typeof Blob !== "undefined" ? Blob : root.Blob;
    const UrlApi = typeof URL !== "undefined" ? URL : root.URL;
    if (
      typeof BlobCtor !== "function" ||
      !UrlApi ||
      typeof UrlApi.createObjectURL !== "function"
    ) {
      return false;
    }
    const blob = new BlobCtor([jsonText], { type: "application/json" });
    const url = UrlApi.createObjectURL(blob);
    try {
      const link = doc.createElement("a");
      link.href = url;
      link.download = filename;
      if (doc.body && typeof doc.body.appendChild === "function") {
        doc.body.appendChild(link);
      }
      if (typeof link.click === "function") {
        link.click();
      }
      if (doc.body && typeof doc.body.removeChild === "function") {
        doc.body.removeChild(link);
      }
    } finally {
      if (typeof UrlApi.revokeObjectURL === "function") {
        UrlApi.revokeObjectURL(url);
      }
    }
    return true;
  }

  function handleExportJson(doc, errorTargetId, triggerBtn) {
    const casesApi = resolveCasesApi();
    hideExportError(doc);
    hideCaseImportError(doc);

    let caseToExport;
    try {
      caseToExport = buildCaseForExport(doc);
    } catch (err) {
      const msg =
        err && err.messageKey && err.field !== "table"
          ? t(err.messageKey, err.message)
          : err && err.messageKey && err.code !== casesApi.ERROR_CODES.ERR_INVALID_FIELD
          ? t(err.messageKey, err.message)
          : err && err.message
          ? err.message
          : t("errNoCaseToExport");
      showExportError(doc, errorTargetId, msg);
      return null;
    }

    const jsonText = casesApi.exportCaseToJson(caseToExport);
    const jsonInput = getEl(doc, "case-json-input");
    if (jsonInput) {
      jsonInput.value = jsonText;
    }

    triggerJsonDownload(doc, jsonText, `${caseToExport.id || "epicalc-case"}.json`);

    if (
      typeof navigator !== "undefined" &&
      navigator &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      Promise.resolve(navigator.clipboard.writeText(jsonText)).catch(() => {});
    }

    if (triggerBtn) {
      triggerBtn.textContent = t("btnExportedJson", "JSON Exported!");
      if (typeof setTimeout === "function") {
        setTimeout(() => {
          triggerBtn.textContent = t("btnExportJson", "Export Case as JSON");
        }, 1500);
      }
    }

    return jsonText;
  }

  // Aplica la visibilidad y disponibilidad del menú de ejemplos exportables a JSON según el flag
  function applyCasesFeatureFlag(doc, enabled) {
    if (typeof doc.querySelectorAll === "function") {
      doc.querySelectorAll(".tab-btn").forEach((btn) => {
        if (btn.dataset && btn.dataset.target === "panel-cases") {
          btn.style.display = enabled ? "" : "none";
          if (!enabled && btn.classList) {
            btn.classList.remove("active");
          }
        }
      });
    }

    const panelCases = getEl(doc, "panel-cases");
    if (panelCases) {
      panelCases.style.display = enabled ? "" : "none";
      if (!enabled && panelCases.classList) {
        panelCases.classList.remove("active");
      }
    }

    const interpBox = getEl(doc, "interpretation-box");
    if (interpBox) {
      interpBox.style.display = enabled ? "" : "none";
    }

    const btnExportJson = getEl(doc, "btn-export-json");
    if (btnExportJson) {
      btnExportJson.style.display = enabled ? "" : "none";
    }

    if (!enabled) {
      hideExportError(doc);
    }
  }

  function initApp(doc, options) {
    const targetDoc = doc || root.document;
    if (!targetDoc) return appState;
    if (initializedDocs.has(targetDoc)) return appState;
    initializedDocs.add(targetDoc);

    const casesFeatureEnabled =
      options && typeof options.enableCasesFeature === "boolean"
        ? options.enableCasesFeature
        : ENABLE_CASES_JSON_FEATURE;

    appState = createInitialState();
    appState.casesFeatureEnabled = casesFeatureEnabled;

    applyTranslations(targetDoc);
    applyCasesFeatureFlag(targetDoc, casesFeatureEnabled);
    if (casesFeatureEnabled) {
      populateExampleSelect(targetDoc);
    }

    if (typeof targetDoc.querySelectorAll === "function") {
      targetDoc.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          targetDoc
            .querySelectorAll(".tab-btn")
            .forEach((b) => b.classList.remove("active"));
          targetDoc
            .querySelectorAll(".panel")
            .forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          const targetId = btn.dataset && btn.dataset.target;
          const panel = targetId ? getEl(targetDoc, targetId) : null;
          if (panel) panel.classList.add("active");
          appState.activeTab = targetId || appState.activeTab;
          hideFeedback(targetDoc);
        });
      });
    }

    ["cell-a", "cell-b", "cell-c", "cell-d"].forEach((id) => {
      const input = getEl(targetDoc, id);
      if (input) {
        input.addEventListener("input", () => {
          appState.inputsDirty = true;
          appState.activeCase = null;
        });
      }
    });

    const csvFileInput = getEl(targetDoc, "csv-file");
    if (csvFileInput) {
      csvFileInput.addEventListener("change", (e) => {
        const file = e && e.target && e.target.files && e.target.files[0];
        if (!file) return;
        const ReaderCtor =
          typeof FileReader !== "undefined" ? FileReader : root.FileReader;
        if (typeof ReaderCtor !== "function") return;
        const reader = new ReaderCtor();
        reader.onload = (ev) => {
          try {
            hideFeedback(targetDoc);
            parseTabularText(ev.target.result, targetDoc);
          } catch (err) {
            showError(targetDoc, err.message);
          }
        };
        reader.readAsText(file);
      });
    }

    const pasteArea = getEl(targetDoc, "paste-area");
    if (pasteArea) {
      pasteArea.addEventListener("input", (e) => {
        const text = e && e.target ? e.target.value : "";
        if (!text.trim()) return;
        try {
          hideFeedback(targetDoc);
          parseTabularText(text, targetDoc);
        } catch (err) {
          showError(targetDoc, err.message);
        }
      });
    }

    const colExp = getEl(targetDoc, "col-exposure");
    if (colExp) {
      colExp.addEventListener("change", () => {
        updateUniqueValues(targetDoc, "col-exposure", "val-exposure");
      });
    }

    const colOut = getEl(targetDoc, "col-outcome");
    if (colOut) {
      colOut.addEventListener("change", () => {
        updateUniqueValues(targetDoc, "col-outcome", "val-outcome");
      });
    }

    const btnCalcSummary = getEl(targetDoc, "btn-calc-summary");
    if (btnCalcSummary) {
      btnCalcSummary.addEventListener("click", () => {
        const a = parseFloat((getEl(targetDoc, "cell-a") || {}).value);
        const b = parseFloat((getEl(targetDoc, "cell-b") || {}).value);
        const c = parseFloat((getEl(targetDoc, "cell-c") || {}).value);
        const d = parseFloat((getEl(targetDoc, "cell-d") || {}).value);

        if ([a, b, c, d].some((v) => isNaN(v) || v < 0)) {
          showError(targetDoc, t("errInvalidCells"));
          return;
        }

        try {
          const calculateStats = resolveCalculateStats();
          const casesApi = resolveCasesApi();
          const res = calculateStats(a, b, c, d);
          const interp = casesApi.interpretCaseResults(null, res, getUiLocale());
          appState.activeCase = null;
          appState.inputsDirty = false;
          appState.lastCalculation = {
            source: "manual",
            caseData: null,
            stats: res,
            interpretation: interp,
          };
          renderResults(targetDoc, res, null, interp);
        } catch (err) {
          showError(targetDoc, err.message);
        }
      });
    }

    const btnCalcCsv = getEl(targetDoc, "btn-calc-csv");
    if (btnCalcCsv) {
      btnCalcCsv.addEventListener("click", () => {
        const colExpEl = getEl(targetDoc, "col-exposure");
        const valExpEl = getEl(targetDoc, "val-exposure");
        const colOutEl = getEl(targetDoc, "col-outcome");
        const valOutEl = getEl(targetDoc, "val-outcome");
        const colExpVal = colExpEl ? colExpEl.value : "";
        const valExp = valExpEl ? valExpEl.value : "";
        const colOutVal = colOutEl ? colOutEl.value : "";
        const valOut = valOutEl ? valOutEl.value : "";

        if (colExpVal === colOutVal) {
          showError(targetDoc, t("errSameCols"));
          return;
        }

        let a = 0;
        let b = 0;
        let c = 0;
        let d = 0;

        appState.parsedRows.forEach((row) => {
          const expRaw = row[colExpVal];
          const outRaw = row[colOutVal];
          if (expRaw === "" || outRaw === "") return;

          const isExposed = expRaw === valExp;
          const hasOutcome = outRaw === valOut;

          if (isExposed && hasOutcome) a++;
          else if (isExposed && !hasOutcome) b++;
          else if (!isExposed && hasOutcome) c++;
          else if (!isExposed && !hasOutcome) d++;
        });

        try {
          const calculateStats = resolveCalculateStats();
          const casesApi = resolveCasesApi();
          const res = calculateStats(a, b, c, d);
          const interp = casesApi.interpretCaseResults(null, res, getUiLocale());
          appState.activeCase = null;
          appState.inputsDirty = false;
          appState.lastCalculation = {
            source: "csv",
            caseData: null,
            stats: res,
            interpretation: interp,
          };
          renderResults(targetDoc, res, null, interp);
        } catch (err) {
          showError(targetDoc, err.message);
        }
      });
    }

    if (casesFeatureEnabled) {
      const exampleSelect = getEl(targetDoc, "example-select");
      if (exampleSelect) {
        exampleSelect.addEventListener("change", () => {
          const selected = findSelectedExample(targetDoc);
          renderExamplePreview(targetDoc, selected);
        });
      }

      const btnLoadExample = getEl(targetDoc, "btn-load-example");
      if (btnLoadExample) {
        btnLoadExample.addEventListener("click", () => {
          const selected = findSelectedExample(targetDoc);
          if (selected) {
            loadCaseIntoApp(targetDoc, selected, "case");
          }
        });
      }

      const caseJsonFile = getEl(targetDoc, "case-json-file");
      if (caseJsonFile) {
        caseJsonFile.addEventListener("change", (e) => {
          const file = e && e.target && e.target.files && e.target.files[0];
          if (!file) return;

          const casesApi = resolveCasesApi();
          if (
            typeof file.size === "number" &&
            file.size > casesApi.MAX_JSON_BYTES
          ) {
            showCaseImportError(
              targetDoc,
              t(
                "errJsonTooLarge",
                "JSON file or text exceeds the 512,000-character safety limit."
              )
            );
            caseJsonFile.value = "";
            return;
          }

          const ReaderCtor =
            typeof FileReader !== "undefined" ? FileReader : root.FileReader;
          if (typeof ReaderCtor !== "function") {
            caseJsonFile.value = "";
            return;
          }

          const reader = new ReaderCtor();
          reader.onerror = () => {
            showCaseImportError(
              targetDoc,
              t("errFileRead", "Could not read the selected JSON file.")
            );
            caseJsonFile.value = "";
          };
          reader.onload = (ev) => {
            const rawText = ev && ev.target ? ev.target.result : "";
            const imported = casesApi.tryImportCaseJson(rawText);
            if (!imported.ok) {
              showCaseImportError(
                targetDoc,
                t(imported.error.messageKey, imported.error.message)
              );
              caseJsonFile.value = "";
              return;
            }
            const jsonInput = getEl(targetDoc, "case-json-input");
            if (jsonInput) {
              jsonInput.value = rawText;
            }
            hideFeedback(targetDoc);
            loadCaseIntoApp(targetDoc, imported.caseData, "case");
            caseJsonFile.value = "";
          };
          reader.readAsText(file);
        });
      }

      const btnImportJson = getEl(targetDoc, "btn-import-json");
      if (btnImportJson) {
        btnImportJson.addEventListener("click", () => {
          const casesApi = resolveCasesApi();
          const jsonInput = getEl(targetDoc, "case-json-input");
          const rawText = jsonInput ? jsonInput.value : "";
          const imported = casesApi.tryImportCaseJson(rawText);
          if (!imported.ok) {
            showCaseImportError(
              targetDoc,
              t(imported.error.messageKey, imported.error.message)
            );
            return;
          }
          loadCaseIntoApp(targetDoc, imported.caseData, "case");
        });
      }

      const btnExportJson = getEl(targetDoc, "btn-export-json");
      if (btnExportJson) {
        btnExportJson.addEventListener("click", () => {
          handleExportJson(targetDoc, "export-error-msg", btnExportJson);
        });
      }

      const btnExportJsonPanel = getEl(targetDoc, "btn-export-json-panel");
      if (btnExportJsonPanel) {
        btnExportJsonPanel.addEventListener("click", () => {
          handleExportJson(targetDoc, "case-import-error", btnExportJsonPanel);
        });
      }
    }

    const btnCopy = getEl(targetDoc, "btn-copy");
    if (btnCopy) {
      btnCopy.addEventListener("click", () => {
        const counts = (getEl(targetDoc, "res-counts") || {}).textContent || "";
        const rr = (getEl(targetDoc, "res-rr") || {}).textContent || "";
        const rrCi = (getEl(targetDoc, "res-rr-ci") || {}).textContent || "";
        const or = (getEl(targetDoc, "res-or") || {}).textContent || "";
        const orCi = (getEl(targetDoc, "res-or-ci") || {}).textContent || "";
        const chi2 = (getEl(targetDoc, "res-chi2") || {}).textContent || "";
        const pval = (getEl(targetDoc, "res-pval") || {}).textContent || "";
        const fisher = (getEl(targetDoc, "res-fisher") || {}).textContent || "";

        const summary = `${counts}\nRR: ${rr} (${t("resRrCi")}: ${rrCi})\nOR: ${or} (${t("resOrCi")}: ${orCi})\n${t("resChi2")}: ${chi2} | ${t("resPval")}: ${pval}\n${t("resFisher")}: ${fisher}`;
        if (
          typeof navigator !== "undefined" &&
          navigator &&
          navigator.clipboard &&
          typeof navigator.clipboard.writeText === "function"
        ) {
          Promise.resolve(navigator.clipboard.writeText(summary))
            .then(() => {
              btnCopy.textContent = t("btnCopied");
              if (typeof setTimeout === "function") {
                setTimeout(() => {
                  btnCopy.textContent = t("btnCopy");
                }, 1500);
              }
            })
            .catch(() => {});
        }
      });
    }

    return appState;
  }

  if (typeof document !== "undefined" && document) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => initApp(document));
    } else {
      initApp(document);
    }
  }

  const api = {
    ENABLE_CASES_JSON_FEATURE,
    initApp,
    applyTranslations,
    parseTabularText,
    getAppState,
  };

  root.EpiApp = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
