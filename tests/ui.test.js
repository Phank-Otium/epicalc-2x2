(function (root) {
  "use strict";

  const { describe, test, assert, isNode } = root.__EPI_TEST__;

  function readRepoFile(relPath) {
    if (isNode) {
      const fs = require("fs");
      const path = require("path");
      return fs.readFileSync(path.resolve(relPath), "utf8");
    }
    if (typeof readFile === "function") {
      return readFile(relPath);
    }
    throw new Error("No file reader available.");
  }

  if (!isNode) {
    if (typeof root.calculateEpiStats !== "function") {
      load("stats.js");
    }
    if (!root.EpiCases) {
      load("cases.js");
    }
    if (!root.EpiApp) {
      load("app.js");
    }
  } else {
    require("../stats.js");
    require("../cases.js");
  }

  const appMod = isNode ? require("../app.js") : root.EpiApp;
  const casesMod = isNode ? require("../cases.js") : root.EpiCases;

  const enMessages = JSON.parse(readRepoFile("_locales/en/messages.json"));
  const esMessages = JSON.parse(readRepoFile("_locales/es/messages.json"));
  const manifestJson = JSON.parse(readRepoFile("manifest.json"));

  function createMockClassList(el) {
    const set = new Set();
    return {
      add(...cls) {
        cls.forEach((c) => c && set.add(c));
        el._syncClassName(set);
      },
      remove(...cls) {
        cls.forEach((c) => set.delete(c));
        el._syncClassName(set);
      },
      contains(c) {
        return set.has(c);
      },
      toArray() {
        return Array.from(set);
      },
      _set: set,
    };
  }

  function createMockElement(doc, tagName, id, attrs) {
    const listeners = {};
    let _textContent = "";
    let _value = "";
    let _selectedIndex = -1;
    const _attrs = Object.assign({}, attrs || {});

    const el = {
      tagName: String(tagName || "div").toUpperCase(),
      id: id || "",
      dataset: Object.assign({}, _attrs.dataset || {}),
      style: Object.assign({}, _attrs.style || {}),
      children: [],
      parentNode: null,
      placeholder: _attrs.placeholder || "",
      href: "",
      download: "",
      files: [],
      _listeners: listeners,
      _syncClassName(set) {
        el._className = Array.from(set).join(" ");
      },
      get className() {
        return el._className || "";
      },
      set className(val) {
        el._className = String(val || "");
        el.classList._set.clear();
        el._className
          .split(/\s+/)
          .filter(Boolean)
          .forEach((c) => el.classList._set.add(c));
      },
      get textContent() {
        if (el.children.length > 0 && !_textContent) {
          return el.children.map((c) => c.textContent).join("");
        }
        if (el.children.length > 0) {
          return _textContent + el.children.map((c) => c.textContent).join("");
        }
        return _textContent;
      },
      set textContent(val) {
        _textContent = val === null || val === undefined ? "" : String(val);
        el.children.length = 0;
      },
      get innerHTML() {
        return el.textContent;
      },
      set innerHTML(_val) {
        doc.__innerHtmlAssignments++;
        throw new Error(`Security violation: innerHTML setter invoked on #${el.id || el.tagName}`);
      },
      get value() {
        if (el.tagName === "SELECT" && el.children.length > 0 && !_value) {
          return el.children[0].value;
        }
        return _value;
      },
      set value(v) {
        _value = v === null || v === undefined ? "" : String(v);
        if (el.tagName === "SELECT") {
          const idx = el.children.findIndex((c) => c.value === _value);
          _selectedIndex = idx;
        }
      },
      get selectedIndex() {
        return _selectedIndex;
      },
      set selectedIndex(idx) {
        _selectedIndex = idx;
        if (el.tagName === "SELECT" && idx >= 0 && el.children[idx]) {
          _value = el.children[idx].value;
        }
      },
      appendChild(child) {
        child.parentNode = el;
        el.children.push(child);
        if (el.tagName === "SELECT" && el.children.length === 1 && !_value) {
          _value = child.value;
          _selectedIndex = 0;
        }
        return child;
      },
      removeChild(child) {
        const idx = el.children.indexOf(child);
        if (idx !== -1) {
          el.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      replaceChildren() {
        _textContent = "";
        el.children.length = 0;
      },
      addEventListener(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      dispatchEvent(eventObj) {
        const ev = Object.assign({ target: el, type: "" }, eventObj || {});
        const list = listeners[ev.type] || [];
        list.forEach((fn) => fn(ev));
      },
      click() {
        el.dispatchEvent({ type: "click", target: el });
      },
    };

    el.classList = createMockClassList(el);
    if (_attrs.className) {
      el.className = _attrs.className;
    }
    if (_attrs.value !== undefined) {
      el.value = _attrs.value;
    }
    if (id) {
      doc._byId[id] = el;
    }
    doc._all.push(el);
    return el;
  }

  function createMockDocument() {
    const doc = {
      _byId: {},
      _all: [],
      __innerHtmlAssignments: 0,
      documentElement: { lang: "" },
      readyState: "complete",
      getElementById(id) {
        return doc._byId[id] || null;
      },
      querySelectorAll(selector) {
        if (selector === "[data-i18n]") {
          return doc._all.filter((el) => el.dataset && el.dataset.i18n);
        }
        if (selector === "[data-i18n-placeholder]") {
          return doc._all.filter((el) => el.dataset && el.dataset.i18nPlaceholder);
        }
        if (selector === ".tab-btn") {
          return doc._all.filter((el) => el.classList.contains("tab-btn"));
        }
        if (selector === ".panel") {
          return doc._all.filter((el) => el.classList.contains("panel"));
        }
        return [];
      },
      createElement(tagName) {
        return createMockElement(doc, tagName, "", {});
      },
      createTextNode(text) {
        return {
          nodeType: 3,
          textContent: String(text),
        };
      },
      addEventListener() {},
    };

    doc.body = createMockElement(doc, "body", "", {});

    // Encabezado y pestañas
    createMockElement(doc, "h2", "", { dataset: { i18n: "appTitle" } });
    createMockElement(doc, "button", "tab-btn-summary", {
      className: "tab-btn active",
      dataset: { target: "panel-summary", i18n: "tabSummary" },
    });
    createMockElement(doc, "button", "tab-btn-csv", {
      className: "tab-btn",
      dataset: { target: "panel-csv", i18n: "tabCsv" },
    });
    createMockElement(doc, "button", "tab-btn-cases", {
      className: "tab-btn",
      dataset: { target: "panel-cases", i18n: "tabCases" },
    });

    // Panel 1: Resumen
    createMockElement(doc, "div", "panel-summary", { className: "panel active" });
    createMockElement(doc, "input", "cell-a", { value: "" });
    createMockElement(doc, "input", "cell-b", { value: "" });
    createMockElement(doc, "input", "cell-c", { value: "" });
    createMockElement(doc, "input", "cell-d", { value: "" });
    createMockElement(doc, "button", "btn-calc-summary", {
      dataset: { i18n: "btnCalcSummary" },
    });

    // Panel 2: CSV
    createMockElement(doc, "div", "panel-csv", { className: "panel" });
    createMockElement(doc, "input", "csv-file");
    createMockElement(doc, "textarea", "paste-area", {
      dataset: { i18nPlaceholder: "placeholderPaste" },
    });
    createMockElement(doc, "div", "column-selectors", {
      style: { display: "none" },
    });
    createMockElement(doc, "select", "col-exposure");
    createMockElement(doc, "select", "val-exposure");
    createMockElement(doc, "select", "col-outcome");
    createMockElement(doc, "select", "val-outcome");
    createMockElement(doc, "button", "btn-calc-csv", {
      dataset: { i18n: "btnCalcCsv" },
    });

    // Panel 3: Casos y JSON
    createMockElement(doc, "div", "panel-cases", { className: "panel" });
    createMockElement(doc, "label", "", { dataset: { i18n: "labelSelectExample" } });
    createMockElement(doc, "select", "example-select");
    createMockElement(doc, "div", "example-preview");
    createMockElement(doc, "span", "example-meta-badge");
    createMockElement(doc, "div", "example-preview-desc");
    createMockElement(doc, "div", "example-preview-table");
    createMockElement(doc, "button", "btn-load-example", {
      dataset: { i18n: "btnLoadExample" },
    });
    createMockElement(doc, "button", "btn-export-json-panel", {
      dataset: { i18n: "btnExportJson" },
    });
    createMockElement(doc, "input", "case-json-file");
    createMockElement(doc, "textarea", "case-json-input", {
      dataset: { i18nPlaceholder: "placeholderJsonImport" },
    });
    createMockElement(doc, "button", "btn-import-json", {
      dataset: { i18n: "btnImportJson" },
    });
    createMockElement(doc, "div", "case-import-error", {
      style: { display: "none" },
    });

    // Retroalimentación y resultados compartidos
    createMockElement(doc, "div", "error-box", { style: { display: "none" } });
    createMockElement(doc, "div", "results", { style: { display: "none" } });
    createMockElement(doc, "div", "res-counts");
    createMockElement(doc, "td", "res-rr");
    createMockElement(doc, "td", "res-rr-ci");
    createMockElement(doc, "td", "res-or");
    createMockElement(doc, "td", "res-or-ci");
    createMockElement(doc, "td", "res-chi2");
    createMockElement(doc, "td", "res-pval");
    createMockElement(doc, "td", "res-yates");
    createMockElement(doc, "td", "res-fisher");
    createMockElement(doc, "div", "res-expected");
    createMockElement(doc, "div", "warnings-box");

    // Caja de interpretación
    createMockElement(doc, "div", "interpretation-box");
    createMockElement(doc, "div", "interp-case-header");
    createMockElement(doc, "div", "interp-summary");
    createMockElement(doc, "div", "interp-rr");
    createMockElement(doc, "div", "interp-or");
    createMockElement(doc, "div", "interp-significance");
    createMockElement(doc, "div", "interp-caveats");

    createMockElement(doc, "button", "btn-copy", {
      dataset: { i18n: "btnCopy" },
    });
    createMockElement(doc, "button", "btn-export-json", {
      dataset: { i18n: "btnExportJson" },
    });
    createMockElement(doc, "div", "export-error-msg", {
      style: { display: "none" },
    });
    createMockElement(doc, "span", "app-version");

    return doc;
  }

  function withMockEnv(lang, fn) {
    const prevChrome = root.chrome;
    const prevNavigator = root.navigator;
    const prevBlob = root.Blob;
    const prevUrl = root.URL;
    const prevFileReader = root.FileReader;

    const catalog = lang === "es" ? esMessages : enMessages;
    const clipboardWrites = [];
    const blobPayloads = [];
    const createdUrls = [];
    const revokedUrls = [];
    let fileReaderCount = 0;
    let nextFileReaderBehavior = { mode: "ok", content: "", error: null };

    root.chrome = {
      i18n: {
        getMessage(key) {
          return catalog[key] ? catalog[key].message : "";
        },
        getUILanguage() {
          return lang === "es" ? "es-419" : "en-US";
        },
      },
      runtime: {
        getManifest() {
          return manifestJson;
        },
      },
    };

    root.navigator = {
      clipboard: {
        writeText(txt) {
          clipboardWrites.push(txt);
          return Promise.resolve();
        },
      },
    };

    root.Blob = function MockBlob(parts, options) {
      blobPayloads.push({ parts, options });
      this.parts = parts;
      this.options = options;
    };

    root.URL = {
      createObjectURL(blob) {
        const u = `blob:mock/${createdUrls.length + 1}`;
        createdUrls.push({ url: u, blob });
        return u;
      },
      revokeObjectURL(url) {
        revokedUrls.push(url);
      },
    };

    root.FileReader = function MockFileReader() {
      fileReaderCount++;
      this.onload = null;
      this.onerror = null;
      this.readAsText = (file) => {
        if (nextFileReaderBehavior.mode === "error") {
          if (this.onerror) {
            this.onerror(new Error("read error"));
          }
          return;
        }
        const content =
          file && file._content !== undefined
            ? file._content
            : nextFileReaderBehavior.content;
        if (this.onload) {
          this.onload({ target: { result: content } });
        }
      };
    };

    const env = {
      clipboardWrites,
      blobPayloads,
      createdUrls,
      revokedUrls,
      getFileReaderCount: () => fileReaderCount,
      setFileReaderBehavior(b) {
        nextFileReaderBehavior = b;
      },
    };

    try {
      return fn(env);
    } finally {
      if (prevChrome === undefined) delete root.chrome;
      else root.chrome = prevChrome;

      if (prevNavigator === undefined) delete root.navigator;
      else root.navigator = prevNavigator;

      if (prevBlob === undefined) delete root.Blob;
      else root.Blob = prevBlob;

      if (prevUrl === undefined) delete root.URL;
      else root.URL = prevUrl;

      if (prevFileReader === undefined) delete root.FileReader;
      else root.FileReader = prevFileReader;
    }
  }

  describe("ui.test.js", function () {
    test("preserves Tab 1 (panel-summary) calculation, copy button, and invalid input handling", function () {
      withMockEnv("en", (env) => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });

        assert.strictEqual(doc.getElementById("app-version").textContent, `v${manifestJson.version}`);
        assert.strictEqual(doc.getElementById("paste-area").placeholder, enMessages.placeholderPaste.message);

        doc.getElementById("cell-a").value = "84";
        doc.getElementById("cell-b").value = "916";
        doc.getElementById("cell-c").value = "36";
        doc.getElementById("cell-d").value = "964";
        doc.getElementById("btn-calc-summary").click();

        assert.strictEqual(doc.getElementById("results").style.display, "block");
        assert.strictEqual(doc.getElementById("res-rr").textContent, "2.333");
        assert.strictEqual(doc.getElementById("res-or").textContent, "2.456");
        assert.match(doc.getElementById("interp-rr").textContent, /RR = 2\.333/);
        assert.match(doc.getElementById("interp-or").textContent, /OR = 2\.456/);

        doc.getElementById("btn-copy").click();
        assert.strictEqual(env.clipboardWrites.length, 1);
        assert.match(env.clipboardWrites[0], /RR: 2\.333/);
        assert.match(env.clipboardWrites[0], /OR: 2\.456/);

        // Una celda manual inválida activa error-box y oculta resultados
        doc.getElementById("cell-a").value = "-5";
        doc.getElementById("btn-calc-summary").click();
        assert.strictEqual(doc.getElementById("error-box").style.display, "block");
        assert.strictEqual(doc.getElementById("results").style.display, "none");
        assert.strictEqual(doc.__innerHtmlAssignments, 0);
      });
    });

    test("preserves Tab 2 (panel-csv) parsing, column selection, and calculation", function () {
      withMockEnv("en", () => {
        const doc = createMockDocument();
        appMod.initApp(doc);

        doc.getElementById("tab-btn-csv").click();
        assert.ok(doc.getElementById("panel-csv").classList.contains("active"));
        assert.ok(!doc.getElementById("panel-summary").classList.contains("active"));

        const tsv = [
          "Exposure\tDisease",
          "Yes\tSick",
          "Yes\tSick",
          "Yes\tHealthy",
          "No\tSick",
          "No\tHealthy",
          "No\tHealthy",
        ].join("\n");

        const pasteArea = doc.getElementById("paste-area");
        pasteArea.value = tsv;
        pasteArea.dispatchEvent({ type: "input", target: pasteArea });

        assert.strictEqual(doc.getElementById("column-selectors").style.display, "block");
        assert.strictEqual(doc.getElementById("col-exposure").value, "Exposure");
        assert.strictEqual(doc.getElementById("col-outcome").value, "Disease");
        assert.strictEqual(doc.getElementById("val-exposure").value, "Yes");
        assert.strictEqual(doc.getElementById("val-outcome").value, "Sick");

        doc.getElementById("btn-calc-csv").click();
        assert.strictEqual(doc.getElementById("results").style.display, "block");
        assert.match(doc.getElementById("res-counts").textContent, /a=2, b=1, c=1, d=2 \(N=6\)/);

        // Error de columna repetida
        doc.getElementById("col-outcome").value = "Exposure";
        doc.getElementById("btn-calc-csv").click();
        assert.strictEqual(doc.getElementById("error-box").style.display, "block");
        assert.strictEqual(doc.getElementById("error-box").textContent, enMessages.errSameCols.message);
      });
    });

    test("supports Spanish translations via applyTranslations and Tab 3 examples", function () {
      withMockEnv("es", () => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });

        assert.strictEqual(doc.documentElement.lang, "es-419");
        assert.strictEqual(doc.getElementById("tab-btn-cases").textContent, esMessages.tabCases.message);
        assert.strictEqual(
          doc.getElementById("case-json-input").placeholder,
          esMessages.placeholderJsonImport.message
        );

        const select = doc.getElementById("example-select");
        assert.ok(select.children.length >= 4);
        assert.match(select.children[0].textContent, /Cohorte:/);

        select.value = "case-control-foodborne";
        select.dispatchEvent({ type: "change", target: select });
        assert.match(doc.getElementById("example-meta-badge").textContent, /Casos y Controles/);

        doc.getElementById("btn-load-example").click();
        assert.strictEqual(doc.getElementById("results").style.display, "block");
        assert.match(doc.getElementById("interp-rr").textContent, /no aplicable/i);
        assert.match(doc.getElementById("interp-or").textContent, /OR = 9\.000/);
      });
    });

    test("Tab 3 example loading covers cohort, case-control, RCT protective, and Fisher small-sample", function () {
      withMockEnv("en", () => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });

        doc.getElementById("tab-btn-cases").click();
        assert.ok(doc.getElementById("panel-cases").classList.contains("active"));

        const select = doc.getElementById("example-select");
        assert.strictEqual(select.children.length, casesMod.BUILTIN_CASE_DEFINITIONS.length);

        // 1. Cohorte
        doc.getElementById("btn-load-example").click();
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");
        assert.strictEqual(doc.getElementById("cell-a").value, "84");
        assert.match(doc.getElementById("interp-rr").textContent, /RR = 2\.333/);

        // 2. Casos y Controles
        select.value = "case-control-foodborne";
        select.dispatchEvent({ type: "change", target: select });
        doc.getElementById("btn-load-example").click();
        assert.match(doc.getElementById("interp-rr").textContent, /not applicable/i);
        assert.match(doc.getElementById("interp-or").textContent, /OR = 9\.000/);

        // 3. ECA protector
        select.value = "rct-vaccine-protection";
        select.dispatchEvent({ type: "change", target: select });
        doc.getElementById("btn-load-example").click();
        assert.match(doc.getElementById("interp-rr").textContent, /75\.0% lower risk/);

        // 4. Muestra pequeña con celda cero (Fisher)
        select.value = "small-sample-fisher-zero";
        select.dispatchEvent({ type: "change", target: select });
        doc.getElementById("btn-load-example").click();
        assert.match(doc.getElementById("interp-significance").textContent, /Fisher's Exact Test/);
        assert.match(doc.getElementById("interp-significance").textContent, /Haldane-Anscombe/);
      });
    });

    test("JSON export and import round-trip through UI preserves case, table, and interpretation", function () {
      withMockEnv("en", (env) => {
        const doc1 = createMockDocument();
        appMod.initApp(doc1, { enableCasesFeature: true });

        doc1.getElementById("tab-btn-cases").click();
        const select = doc1.getElementById("example-select");
        select.value = "rct-vaccine-protection";
        select.dispatchEvent({ type: "change", target: select });
        doc1.getElementById("btn-load-example").click();

        const expectedHeader = doc1.getElementById("interp-case-header").textContent;
        const expectedRr = doc1.getElementById("interp-rr").textContent;

        doc1.getElementById("btn-export-json").click();
        assert.strictEqual(env.blobPayloads.length, 1);
        assert.strictEqual(env.createdUrls.length, 1);
        assert.strictEqual(env.revokedUrls.length, 1);

        const exportedJson = doc1.getElementById("case-json-input").value;
        assert.ok(exportedJson.includes('"schema": "epicalc.case.v1"'));

        // Importar en un documento/sesión nuevo
        const doc2 = createMockDocument();
        appMod.initApp(doc2, { enableCasesFeature: true });
        doc2.getElementById("tab-btn-cases").click();
        doc2.getElementById("case-json-input").value = exportedJson;
        doc2.getElementById("btn-import-json").click();

        assert.deepStrictEqual(
          appMod.getAppState().activeCase,
          casesMod.importCaseFromJson(exportedJson)
        );
        assert.strictEqual(doc2.getElementById("cell-a").value, "12");
        assert.strictEqual(doc2.getElementById("cell-b").value, "488");
        assert.strictEqual(doc2.getElementById("cell-c").value, "48");
        assert.strictEqual(doc2.getElementById("cell-d").value, "452");
        assert.strictEqual(doc2.getElementById("interp-case-header").textContent, expectedHeader);
        assert.strictEqual(doc2.getElementById("interp-rr").textContent, expectedRr);
      });
    });

    test("failed JSON import (textarea and file upload including oversized pre-read check) isolates state", function () {
      withMockEnv("en", (env) => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });

        doc.getElementById("tab-btn-cases").click();
        doc.getElementById("btn-load-example").click();

        const snapshotHeader = doc.getElementById("interp-case-header").textContent;
        const snapshotRr = doc.getElementById("res-rr").textContent;
        const snapshotCalc = appMod.getAppState().lastCalculation;

        // 1. JSON malformado en el textarea
        doc.getElementById("case-json-input").value = "{not valid json";
        doc.getElementById("btn-import-json").click();
        assert.strictEqual(doc.getElementById("case-import-error").style.display, "block");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errMalformedJson.message
        );
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");
        assert.strictEqual(appMod.getAppState().lastCalculation, snapshotCalc);
        assert.strictEqual(doc.getElementById("cell-a").value, "84");
        assert.strictEqual(doc.getElementById("results").style.display, "block");
        assert.strictEqual(doc.getElementById("interp-case-header").textContent, snapshotHeader);
        assert.strictEqual(doc.getElementById("res-rr").textContent, snapshotRr);

        // 2. Carga maliciosa de contaminación de prototipo (prototype pollution)
        doc.getElementById("case-json-input").value =
          '{"__proto__":{"polluted":true},"schema":"epicalc.case.v1","version":1}';
        doc.getElementById("btn-import-json").click();
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errForbiddenKey.message
        );
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");

        // 3. Archivo demasiado grande (> 512,000 bytes) rechazado ANTES de instanciar FileReader
        const fileInput = doc.getElementById("case-json-file");
        const countBefore = env.getFileReaderCount();
        fileInput.value = "C:\\fakepath\\huge.json";
        fileInput.files = [{ name: "huge.json", size: casesMod.MAX_JSON_BYTES + 1 }];
        fileInput.dispatchEvent({ type: "change", target: fileInput });

        assert.strictEqual(env.getFileReaderCount(), countBefore);
        assert.strictEqual(fileInput.value, "");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errJsonTooLarge.message
        );
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");
        assert.strictEqual(doc.getElementById("results").style.display, "block");

        // 4. Error de FileReader (onerror)
        env.setFileReaderBehavior({ mode: "error" });
        fileInput.value = "C:\\fakepath\\broken.json";
        fileInput.files = [{ name: "broken.json", size: 120 }];
        fileInput.dispatchEvent({ type: "change", target: fileInput });
        assert.strictEqual(fileInput.value, "");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errFileRead.message
        );
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");

        // 5. FileReader con tamaño válido pero JSON de esquema inválido
        env.setFileReaderBehavior({ mode: "ok" });
        fileInput.value = "C:\\fakepath\\wrong.json";
        fileInput.files = [
          {
            name: "wrong.json",
            size: 50,
            _content: JSON.stringify({ schema: "other.v1", version: 1 }),
          },
        ];
        fileInput.dispatchEvent({ type: "change", target: fileInput });
        assert.strictEqual(fileInput.value, "");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errInvalidSchema.message
        );
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");

        // 6. Carga de archivo válida tiene éxito y limpia el error
        const validCaseJson = casesMod.exportCaseToJson(
          casesMod.getBuiltinExamples("en")[1]
        );
        fileInput.value = "C:\\fakepath\\valid.json";
        fileInput.files = [
          {
            name: "valid.json",
            size: validCaseJson.length,
            _content: validCaseJson,
          },
        ];
        fileInput.dispatchEvent({ type: "change", target: fileInput });
        assert.strictEqual(fileInput.value, "");
        assert.strictEqual(doc.getElementById("case-import-error").style.display, "none");
        assert.strictEqual(appMod.getAppState().activeCase.id, "case-control-foodborne");
        assert.strictEqual(doc.getElementById("cell-a").value, "45");
      });
    });

    test("tracks inputsDirty on cell edits and emits non-destructive export errors", function () {
      withMockEnv("en", () => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });

        // Sin tabla ni cálculo -> errNoCaseToExport en el panel
        doc.getElementById("btn-export-json-panel").click();
        assert.strictEqual(doc.getElementById("case-import-error").style.display, "block");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errNoCaseToExport.message
        );

        // Cargar ejemplo y luego editar cell-a -> inputsDirty = true, activeCase = null
        doc.getElementById("btn-load-example").click();
        assert.strictEqual(appMod.getAppState().activeCase.id, "cohort-smoking-chd");
        assert.strictEqual(appMod.getAppState().inputsDirty, false);

        const cellA = doc.getElementById("cell-a");
        cellA.value = "1.5";
        cellA.dispatchEvent({ type: "input", target: cellA });
        assert.strictEqual(appMod.getAppState().inputsDirty, true);
        assert.strictEqual(appMod.getAppState().activeCase, null);

        // Exportar desde resultados con celda decimal -> error no destructivo en #export-error-msg
        doc.getElementById("btn-export-json").click();
        assert.strictEqual(doc.getElementById("export-error-msg").style.display, "block");
        assert.strictEqual(
          doc.getElementById("export-error-msg").textContent,
          enMessages.errNonIntegerCells.message
        );
        assert.strictEqual(doc.getElementById("results").style.display, "block");

        // Entrada manual demasiado grande -> error no destructivo en #case-import-error
        cellA.value = "1000001";
        cellA.dispatchEvent({ type: "input", target: cellA });
        doc.getElementById("btn-export-json-panel").click();
        assert.strictEqual(doc.getElementById("case-import-error").style.display, "block");
        assert.strictEqual(
          doc.getElementById("case-import-error").textContent,
          enMessages.errTableTooLarge.message
        );
        assert.strictEqual(doc.getElementById("results").style.display, "block");

        // Cálculo manual válido -> la exportación genera un epicalc.case.v1 válido
        doc.getElementById("cell-a").value = "20";
        doc.getElementById("cell-b").value = "80";
        doc.getElementById("cell-c").value = "10";
        doc.getElementById("cell-d").value = "90";
        doc.getElementById("btn-calc-summary").click();
        assert.strictEqual(appMod.getAppState().inputsDirty, false);
        assert.strictEqual(appMod.getAppState().activeCase, null);

        doc.getElementById("btn-export-json").click();
        assert.strictEqual(doc.getElementById("export-error-msg").style.display, "none");
        const exported = casesMod.importCaseFromJson(
          doc.getElementById("case-json-input").value
        );
        assert.deepStrictEqual(exported.table, { a: 20, b: 80, c: 10, d: 90 });
      });
    });

    test("escapes XSS payloads via textContent (never innerHTML) and guards double init", function () {
      withMockEnv("en", () => {
        const doc = createMockDocument();
        appMod.initApp(doc, { enableCasesFeature: true });
        // Una segunda llamada a initApp sobre el mismo doc no debe hacer nada
        const stateRef = appMod.getAppState();
        assert.strictEqual(appMod.initApp(doc), stateRef);

        const xssTitle = '<script>alert("xss")</script>';
        const xssDesc = '<img src=x onerror="alert(1)">';
        const xssCase = casesMod.createCaseFromTemplate({
          id: "xss-test-case",
          title: xssTitle,
          description: xssDesc,
          studyDesign: "cohort",
          applicableMeasures: ["RR", "OR"],
          labels: {
            exposureName: "<b>Exp</b>",
            exposedPositive: "<i>+</i>",
            exposedNegative: "<u>-</u>",
            outcomeName: "<svg onload=alert(1)>",
            outcomePositive: "Case",
            outcomeNegative: "Control",
          },
          table: { a: 30, b: 70, c: 15, d: 85 },
          interpretation: {
            summary: "<script>evil()</script>Summary",
            rrGuidance: "<img onerror=alert(2)>RR",
            orGuidance: "<a href=javascript:alert(3)>OR</a>",
            caveats: "<iframe src=x></iframe>Caveat",
          },
        });

        doc.getElementById("case-json-input").value =
          casesMod.exportCaseToJson(xssCase);
        doc.getElementById("btn-import-json").click();

        assert.strictEqual(doc.__innerHtmlAssignments, 0);
        assert.ok(doc.getElementById("interp-case-header").textContent.includes(xssTitle));
        assert.ok(doc.getElementById("interp-summary").textContent.includes("<script>evil()</script>"));
        assert.strictEqual(doc.getElementById("interp-case-header").children.length, 0);
        assert.strictEqual(doc.getElementById("interp-summary").children.length, 0);
      });
    });

    test("keeps Cases/JSON menu inactive by default via ENABLE_CASES_JSON_FEATURE = false", function () {
      withMockEnv("es", () => {
        assert.strictEqual(appMod.ENABLE_CASES_JSON_FEATURE, false);

        const doc = createMockDocument();
        appMod.initApp(doc);

        // Verificar que la pestaña, el panel, la caja de interpretación y el botón de exportar queden ocultos
        assert.strictEqual(appMod.getAppState().casesFeatureEnabled, false);
        assert.strictEqual(doc.getElementById("tab-btn-cases").style.display, "none");
        assert.strictEqual(doc.getElementById("panel-cases").style.display, "none");
        assert.strictEqual(doc.getElementById("interpretation-box").style.display, "none");
        assert.strictEqual(doc.getElementById("btn-export-json").style.display, "none");

        // Verificar que el cálculo manual siga funcionando con el flag inactivo
        doc.getElementById("cell-a").value = "84";
        doc.getElementById("cell-b").value = "916";
        doc.getElementById("cell-c").value = "36";
        doc.getElementById("cell-d").value = "964";
        doc.getElementById("btn-calc-summary").click();

        assert.strictEqual(doc.getElementById("results").style.display, "block");
        assert.strictEqual(doc.getElementById("res-rr").textContent, "2.333");
        assert.strictEqual(doc.getElementById("interpretation-box").style.display, "none");
      });
    });
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
