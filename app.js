const t = (key) => chrome.i18n.getMessage(key) || key;

// Traducir todos los elementos estáticos de sidepanel.html al cargar
function applyTranslations() {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18n);
    if (msg) el.textContent = msg;
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const msg = chrome.i18n.getMessage(el.dataset.i18nPlaceholder);
    if (msg) el.placeholder = msg;
  });
  const versionEl = document.getElementById("app-version");
  if (versionEl) {
    versionEl.textContent = `v${chrome.runtime.getManifest().version}`;
  }
}

document.addEventListener("DOMContentLoaded", applyTranslations);

let parsedRows = [];
let headers = [];

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.target).classList.add("active");
    hideFeedback();
  });
});

function hideFeedback() {
  document.getElementById("error-box").style.display = "none";
  document.getElementById("results").style.display = "none";
}

function showError(msg) {
  const errBox = document.getElementById("error-box");
  errBox.textContent = msg;
  errBox.style.display = "block";
  document.getElementById("results").style.display = "none";
}

function parseTabularText(text) {
  const lines = text.trim().split(/\r?\n/).filter((l) => l.trim() !== "");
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

  headers = splitLine(lines[0]);
  parsedRows = lines.slice(1).map((line) => {
    const values = splitLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] !== undefined ? values[idx] : "";
    });
    return obj;
  });

  populateColumnSelectors();
}

function populateColumnSelectors() {
  const colExp = document.getElementById("col-exposure");
  const colOut = document.getElementById("col-outcome");

  colExp.innerHTML = "";
  colOut.innerHTML = "";

  headers.forEach((h) => {
    colExp.add(new Option(h, h));
    colOut.add(new Option(h, h));
  });

  if (headers.length > 1) {
    colOut.selectedIndex = 1;
  }

  updateUniqueValues("col-exposure", "val-exposure");
  updateUniqueValues("col-outcome", "val-outcome");
  document.getElementById("column-selectors").style.display = "block";
}

function updateUniqueValues(colSelectId, valSelectId) {
  const colName = document.getElementById(colSelectId).value;
  const valSelect = document.getElementById(valSelectId);
  valSelect.innerHTML = "";

  const uniqueVals = [...new Set(parsedRows.map((r) => r[colName]).filter((v) => v !== ""))];
  uniqueVals.forEach((val) => {
    valSelect.add(new Option(val, val));
  });
}

document.getElementById("csv-file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      hideFeedback();
      parseTabularText(ev.target.result);
    } catch (err) {
      showError(err.message);
    }
  };
  reader.readAsText(file);
});

document.getElementById("paste-area").addEventListener("input", (e) => {
  const text = e.target.value;
  if (!text.trim()) return;
  try {
    hideFeedback();
    parseTabularText(text);
  } catch (err) {
    showError(err.message);
  }
});

document.getElementById("col-exposure").addEventListener("change", () => {
  updateUniqueValues("col-exposure", "val-exposure");
});

document.getElementById("col-outcome").addEventListener("change", () => {
  updateUniqueValues("col-outcome", "val-outcome");
});

document.getElementById("btn-calc-summary").addEventListener("click", () => {
  const a = parseFloat(document.getElementById("cell-a").value);
  const b = parseFloat(document.getElementById("cell-b").value);
  const c = parseFloat(document.getElementById("cell-c").value);
  const d = parseFloat(document.getElementById("cell-d").value);

  if ([a, b, c, d].some((v) => isNaN(v) || v < 0)) {
    return showError(t("errInvalidCells"));
  }

  try {
    const res = calculateEpiStats(a, b, c, d);
    renderResults(res);
  } catch (err) {
    showError(err.message);
  }
});

document.getElementById("btn-calc-csv").addEventListener("click", () => {
  const colExp = document.getElementById("col-exposure").value;
  const valExp = document.getElementById("val-exposure").value;
  const colOut = document.getElementById("col-outcome").value;
  const valOut = document.getElementById("val-outcome").value;

  if (colExp === colOut) {
    return showError(t("errSameCols"));
  }

  let a = 0, b = 0, c = 0, d = 0;

  parsedRows.forEach((row) => {
    const expRaw = row[colExp];
    const outRaw = row[colOut];
    if (expRaw === "" || outRaw === "") return;

    const isExposed = expRaw === valExp;
    const hasOutcome = outRaw === valOut;

    if (isExposed && hasOutcome) a++;
    else if (isExposed && !hasOutcome) b++;
    else if (!isExposed && hasOutcome) c++;
    else if (!isExposed && !hasOutcome) d++;
  });

  try {
    const res = calculateEpiStats(a, b, c, d);
    renderResults(res);
  } catch (err) {
    showError(err.message);
  }
});

function formatP(p) {
  return p < 0.0001 ? "< 0.0001" : p.toFixed(4);
}

function getSigBadge(p) {
  return p < 0.05
    ? `<span class="badge-sig">${t("sigBadge")}</span>`
    : `<span class="badge-nosig">${t("nosigBadge")}</span>`;
}

function renderResults(res) {
  document.getElementById("error-box").style.display = "none";
  document.getElementById("results").style.display = "block";

  const { a, b, c, d, total } = res.cells;
  document.getElementById("res-counts").textContent = `${t("tableSummaryPrefix")}: a=${a}, b=${b}, c=${c}, d=${d} (N=${total})`;

  document.getElementById("res-rr").textContent = res.rr.value.toFixed(3);
  document.getElementById("res-rr-ci").textContent = `[${res.rr.lower.toFixed(3)} – ${res.rr.upper.toFixed(3)}]`;

  document.getElementById("res-or").textContent = res.or.value.toFixed(3);
  document.getElementById("res-or-ci").textContent = `[${res.or.lower.toFixed(3)} – ${res.or.upper.toFixed(3)}]`;

  document.getElementById("res-chi2").textContent = res.chi2Pearson.value.toFixed(3);
  document.getElementById("res-pval").innerHTML = `${formatP(res.chi2Pearson.p)} ${getSigBadge(res.chi2Pearson.p)}`;

  document.getElementById("res-yates").textContent = `${res.chi2Yates.value.toFixed(3)} (p=${formatP(res.chi2Yates.p)})`;
  document.getElementById("res-fisher").innerHTML = `p=${formatP(res.fisher.p)} ${getSigBadge(res.fisher.p)}`;

  const expEntries = [
    ["Ea", res.expected.a],
    ["Eb", res.expected.b],
    ["Ec", res.expected.c],
    ["Ed", res.expected.d],
  ];
  document.getElementById("res-expected").innerHTML = expEntries
    .map(([label, val]) => {
      const cls = val < 5 ? 'class="exp-low"' : "";
      return `<div ${cls}>${label}: ${val.toFixed(2)}${val < 5 ? " (<5)" : ""}</div>`;
    })
    .join("");

  const warnBox = document.getElementById("warnings-box");
  warnBox.innerHTML = res.warnings.map((w) => `<div class="warning">${w}</div>`).join("");
}

document.getElementById("btn-copy").addEventListener("click", () => {
  const counts = document.getElementById("res-counts").textContent;
  const rr = document.getElementById("res-rr").textContent;
  const rrCi = document.getElementById("res-rr-ci").textContent;
  const or = document.getElementById("res-or").textContent;
  const orCi = document.getElementById("res-or-ci").textContent;
  const chi2 = document.getElementById("res-chi2").textContent;
  const pval = document.getElementById("res-pval").textContent;
  const fisher = document.getElementById("res-fisher").textContent;

  const summary = `${counts}\nRR: ${rr} (${t("resRrCi")}: ${rrCi})\nOR: ${or} (${t("resOrCi")}: ${orCi})\n${t("resChi2")}: ${chi2} | ${t("resPval")}: ${pval}\n${t("resFisher")}: ${fisher}`;
  navigator.clipboard.writeText(summary).then(() => {
    const btn = document.getElementById("btn-copy");
    btn.textContent = t("btnCopied");
    setTimeout(() => (btn.textContent = t("btnCopy")), 1500);
  });
});
