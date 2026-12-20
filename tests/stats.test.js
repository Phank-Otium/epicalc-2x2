(function (root) {
  "use strict";

  const { describe, test, assert, isNode } = root.__EPI_TEST__;

  const statsMod = isNode
    ? require("../stats.js")
    : (function () {
        if (typeof root.calculateEpiStats !== "function") {
          load("stats.js");
        }
        return {
          getStatsMessage: root.getStatsMessage,
          erfc: root.erfc,
          chiSquarePValue: root.chiSquarePValue,
          logFactorial: root.logFactorial,
          hypergeometricProb: root.hypergeometricProb,
          fisherExactTwoSided: root.fisherExactTwoSided,
          calculateEpiStats: root.calculateEpiStats,
        };
      })();

  const {
    getStatsMessage,
    chiSquarePValue,
    fisherExactTwoSided,
    calculateEpiStats,
  } = statsMod;

  describe("stats.js", function () {
    test("getStatsMessage falls back safely when chrome.i18n is absent", function () {
      const msg = getStatsMessage("errMarginalZero", "Fallback message");
      assert.strictEqual(msg, "Fallback message");
    });

    test("getStatsMessage uses chrome.i18n.getMessage when available", function () {
      const prevChrome = root.chrome;
      try {
        root.chrome = {
          i18n: {
            getMessage(key) {
              return key === "warnHaldane" ? "Localized Haldane" : "";
            },
          },
        };
        assert.strictEqual(
          getStatsMessage("warnHaldane", "Fallback"),
          "Localized Haldane"
        );
        assert.strictEqual(
          getStatsMessage("missingKey", "Fallback"),
          "Fallback"
        );
      } finally {
        if (prevChrome === undefined) {
          delete root.chrome;
        } else {
          root.chrome = prevChrome;
        }
      }
    });

    test("calculates exact RR, OR, CI, Chi2, Yates, and Fisher for cohort table", function () {
      const res = calculateEpiStats(84, 916, 36, 964);

      assert.deepStrictEqual(res.cells, {
        a: 84,
        b: 916,
        c: 36,
        d: 964,
        total: 2000,
      });
      assert.deepStrictEqual(res.expected, {
        a: 60,
        b: 940,
        c: 60,
        d: 940,
      });
      assert.strictEqual(res.hasLowExpected, false);
      assert.strictEqual(res.warnings.length, 0);

      assert.closeTo(res.rr.value, 84 / 36, 1e-9);
      assert.ok(res.rr.lower > 1 && res.rr.lower < res.rr.value);
      assert.ok(res.rr.upper > res.rr.value);

      assert.closeTo(res.or.value, (84 * 964) / (916 * 36), 1e-9);
      assert.ok(res.or.lower > 1 && res.or.lower < res.or.value);
      assert.ok(res.or.upper > res.or.value);

      const expectedChi2 =
        (2000 * Math.pow(84 * 964 - 916 * 36, 2)) /
        (1000 * 1000 * 120 * 1880);
      assert.closeTo(res.chi2Pearson.value, expectedChi2, 1e-9);
      assert.ok(res.chi2Pearson.p > 0 && res.chi2Pearson.p < 0.0001);

      const diffYates = Math.abs(84 * 964 - 916 * 36) - 1000;
      const expectedYates =
        (2000 * Math.pow(diffYates, 2)) / (1000 * 1000 * 120 * 1880);
      assert.closeTo(res.chi2Yates.value, expectedYates, 1e-9);
      assert.ok(res.chi2Yates.p > 0 && res.chi2Yates.p < 0.0001);

      assert.ok(res.fisher.p > 0 && res.fisher.p < 0.0001);
    });

    test("handles balanced null table with RR=1, OR=1, Chi2=0, Fisher p=1", function () {
      const res = calculateEpiStats(10, 10, 10, 10);
      assert.closeTo(res.rr.value, 1.0, 1e-12);
      assert.closeTo(res.or.value, 1.0, 1e-12);
      assert.closeTo(res.chi2Pearson.value, 0.0, 1e-12);
      assert.closeTo(res.chi2Pearson.p, 1.0, 1e-6);
      assert.closeTo(res.chi2Yates.value, 0.0, 1e-12);
      assert.closeTo(res.fisher.p, 1.0, 1e-9);
    });

    test("applies Haldane-Anscombe (+0.5) on zero cells and computes Fisher exact p", function () {
      const res = calculateEpiStats(5, 0, 2, 7);
      assert.deepStrictEqual(res.cells, {
        a: 5,
        b: 0,
        c: 2,
        d: 7,
        total: 14,
      });
      assert.strictEqual(res.hasLowExpected, true);
      assert.strictEqual(res.warnings.length, 2);
      assert.match(res.warnings[0], /Haldane-Anscombe/);
      assert.match(res.warnings[1], /Fisher/);

      // Ajustado: a=5.5, b=0.5, c=2.5, d=7.5
      assert.closeTo(res.rr.value, (5.5 / 6) / (2.5 / 10), 1e-9);
      assert.closeTo(res.or.value, (5.5 * 7.5) / (0.5 * 2.5), 1e-9);
      // Valor p exacto bilateral de Fisher = 42 / 2002 ≈ 0.02097902
      assert.closeTo(res.fisher.p, 42 / 2002, 1e-6);
      assert.closeTo(fisherExactTwoSided(5, 0, 2, 7), 42 / 2002, 1e-6);
    });

    test("emits low expected frequency warning without Haldane when cells > 0", function () {
      const res = calculateEpiStats(1, 9, 1, 9);
      assert.strictEqual(res.hasLowExpected, true);
      assert.strictEqual(res.warnings.length, 1);
      assert.match(res.warnings[0], /expected frequency is < 5/);
    });

    test("chiSquarePValue handles edge cases and critical value 3.8415", function () {
      assert.strictEqual(chiSquarePValue(0), 1.0);
      assert.strictEqual(chiSquarePValue(-2), 1.0);
      assert.strictEqual(chiSquarePValue(NaN), 1.0);
      assert.closeTo(chiSquarePValue(3.8414588), 0.05, 1e-4);
    });

    test("rejects zero-marginal, negative, NaN, and non-finite inputs", function () {
      assert.throws(() => calculateEpiStats(0, 0, 5, 5), /marginal/i);
      assert.throws(() => calculateEpiStats(5, 5, 0, 0), /marginal/i);
      assert.throws(() => calculateEpiStats(0, 5, 0, 5), /marginal/i);
      assert.throws(() => calculateEpiStats(5, 0, 5, 0), /marginal/i);
      assert.throws(() => calculateEpiStats(0, 0, 0, 0), /marginal/i);
      assert.throws(() => calculateEpiStats(-1, 5, 2, 5));
      assert.throws(() => calculateEpiStats(NaN, 5, 2, 5));
      assert.throws(() => calculateEpiStats(Infinity, 5, 2, 5));
      assert.throws(() => calculateEpiStats("5", 5, 2, 5));
    });
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
