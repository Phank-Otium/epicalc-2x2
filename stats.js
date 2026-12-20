function getStatsMessage(key, fallback) {
  if (
    typeof chrome !== "undefined" &&
    chrome &&
    chrome.i18n &&
    typeof chrome.i18n.getMessage === "function"
  ) {
    const msg = chrome.i18n.getMessage(key);
    if (msg) return msg;
  }
  return fallback;
}

// Función error complementaria (erfc) - Aproximación de Abramowitz y Stegun
function erfc(x) {
  const z = Math.abs(x);
  const t = 1.0 / (1.0 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2.0 - ans;
}

function chiSquarePValue(chi2) {
  if (chi2 <= 0 || isNaN(chi2)) return 1.0;
  return erfc(Math.sqrt(chi2 / 2.0));
}

const logFactCache = [0, 0];
function logFactorial(n) {
  if (n < 0) return 0;
  for (let i = logFactCache.length; i <= n; i++) {
    logFactCache[i] = logFactCache[i - 1] + Math.log(i);
  }
  return logFactCache[n];
}

function hypergeometricProb(a, r1, r2, c1, c2, n) {
  const b = r1 - a;
  const c = c1 - a;
  const d = r2 - c;
  const logP =
    logFactorial(r1) +
    logFactorial(r2) +
    logFactorial(c1) +
    logFactorial(c2) -
    logFactorial(n) -
    logFactorial(a) -
    logFactorial(b) -
    logFactorial(c) -
    logFactorial(d);
  return Math.exp(logP);
}

function fisherExactTwoSided(rawA, rawB, rawC, rawD) {
  const a = Math.round(rawA);
  const b = Math.round(rawB);
  const c = Math.round(rawC);
  const d = Math.round(rawD);

  const r1 = a + b;
  const r2 = c + d;
  const c1 = a + c;
  const c2 = b + d;
  const n = r1 + r2;

  const minA = Math.max(0, c1 - r2);
  const maxA = Math.min(r1, c1);
  const pObs = hypergeometricProb(a, r1, r2, c1, c2, n);

  let pTwoSided = 0;
  for (let x = minA; x <= maxA; x++) {
    const p = hypergeometricProb(x, r1, r2, c1, c2, n);
    if (p <= pObs * (1 + 1e-12)) {
      pTwoSided += p;
    }
  }
  return Math.min(1.0, pTwoSided);
}

function calculateEpiStats(rawA, rawB, rawC, rawD) {
  if (![rawA, rawB, rawC, rawD].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) {
    throw new Error(
      getStatsMessage(
        "errInvalidCells",
        "Fill in all 4 cells (a, b, c, d) with numbers greater than or equal to 0."
      )
    );
  }

  const total = rawA + rawB + rawC + rawD;
  if (total === 0 || rawA + rawB === 0 || rawC + rawD === 0 || rawA + rawC === 0 || rawB + rawD === 0) {
    throw new Error(getStatsMessage("errMarginalZero", "No marginal row or column can sum to zero."));
  }

  const warnings = [];
  let a = rawA, b = rawB, c = rawC, d = rawD;

  const hasZero = [rawA, rawB, rawC, rawD].some((v) => v === 0);
  if (hasZero) {
    a += 0.5;
    b += 0.5;
    c += 0.5;
    d += 0.5;
    warnings.push(
      getStatsMessage(
        "warnHaldane",
        "Haldane-Anscombe correction (+0.5 per cell) applied due to at least one zero cell."
      )
    );
  }

  const row1 = rawA + rawB;
  const row2 = rawC + rawD;
  const col1 = rawA + rawC;
  const col2 = rawB + rawD;

  const expected = {
    a: (row1 * col1) / total,
    b: (row1 * col2) / total,
    c: (row2 * col1) / total,
    d: (row2 * col2) / total,
  };

  const hasLowExpected = Object.values(expected).some((e) => e < 5);
  if (hasLowExpected) {
    warnings.push(
      getStatsMessage(
        "warnLowExpected",
        "At least one expected frequency is < 5. Prioritize Fisher's Exact Test to assess significance."
      )
    );
  }

  const riskExposed = a / (a + b);
  const riskUnexposed = c / (c + d);
  const rr = riskExposed / riskUnexposed;
  const seLnRR = Math.sqrt(1 / a - 1 / (a + b) + 1 / c - 1 / (c + d));
  const rrLower = Math.exp(Math.log(rr) - 1.96 * seLnRR);
  const rrUpper = Math.exp(Math.log(rr) + 1.96 * seLnRR);

  const or = (a * d) / (b * c);
  const seLnOR = Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
  const orLower = Math.exp(Math.log(or) - 1.96 * seLnOR);
  const orUpper = Math.exp(Math.log(or) + 1.96 * seLnOR);

  const numeratorPearson = total * Math.pow(rawA * rawD - rawB * rawC, 2);
  const denominator = row1 * row2 * col1 * col2;
  const chi2Pearson = numeratorPearson / denominator;
  const pPearson = chiSquarePValue(chi2Pearson);

  const diffYates = Math.max(0, Math.abs(rawA * rawD - rawB * rawC) - total / 2);
  const chi2Yates = (total * Math.pow(diffYates, 2)) / denominator;
  const pYates = chiSquarePValue(chi2Yates);

  const pFisher = fisherExactTwoSided(rawA, rawB, rawC, rawD);

  return {
    cells: { a: rawA, b: rawB, c: rawC, d: rawD, total },
    expected,
    hasLowExpected,
    rr: { value: rr, lower: rrLower, upper: rrUpper },
    or: { value: or, lower: orLower, upper: orUpper },
    chi2Pearson: { value: chi2Pearson, p: pPearson },
    chi2Yates: { value: chi2Yates, p: pYates },
    fisher: { p: pFisher },
    warnings,
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    getStatsMessage,
    erfc,
    chiSquarePValue,
    logFactorial,
    hypergeometricProb,
    fisherExactTwoSided,
    calculateEpiStats,
  };
}
