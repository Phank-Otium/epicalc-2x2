(function (root) {
  "use strict";

  const { describe, test, assert, isNode } = root.__EPI_TEST__;

  const statsMod = isNode
    ? require("../stats.js")
    : (function () {
        if (typeof root.calculateEpiStats !== "function") {
          load("stats.js");
        }
        return { calculateEpiStats: root.calculateEpiStats };
      })();

  const casesMod = isNode
    ? require("../cases.js")
    : (function () {
        if (!root.EpiCases) {
          load("cases.js");
        }
        return root.EpiCases;
      })();

  const { calculateEpiStats } = statsMod;
  const {
    CASE_SCHEMA,
    CASE_VERSION,
    MAX_JSON_BYTES,
    MAX_TABLE_TOTAL,
    ERROR_CODES,
    getBuiltinExamples,
    validateCaseObject,
    interpretCaseResults,
    exportCaseToJson,
    importCaseFromJson,
    tryImportCaseJson,
    buildCaseFromCurrentInputs,
  } = casesMod;

  function cloneJson(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function assertValidTemplateShape(caseObj) {
    assert.strictEqual(caseObj.schema, CASE_SCHEMA);
    assert.strictEqual(caseObj.version, CASE_VERSION);
    assert.strictEqual(typeof caseObj.id, "string");
    assert.ok(caseObj.id.length > 0);
    assert.strictEqual(typeof caseObj.title, "string");
    assert.ok(caseObj.title.length > 0);
    assert.strictEqual(typeof caseObj.description, "string");
    assert.strictEqual(typeof caseObj.studyDesign, "string");
    assert.ok(Array.isArray(caseObj.applicableMeasures) && caseObj.applicableMeasures.length > 0);

    const requiredLabels = [
      "exposureName",
      "exposedPositive",
      "exposedNegative",
      "outcomeName",
      "outcomePositive",
      "outcomeNegative",
    ];
    for (let i = 0; i < requiredLabels.length; i++) {
      const k = requiredLabels[i];
      assert.strictEqual(typeof caseObj.labels[k], "string");
      assert.ok(caseObj.labels[k].length > 0, `labels.${k} must be non-empty`);
    }

    assert.ok(caseObj.table && typeof caseObj.table === "object");
    ["a", "b", "c", "d"].forEach((cell) => {
      assert.ok(Number.isInteger(caseObj.table[cell]) && caseObj.table[cell] >= 0);
    });

    assert.ok(caseObj.interpretation && typeof caseObj.interpretation === "object");
    assert.strictEqual(typeof caseObj.interpretation.summary, "string");
    assert.ok(caseObj.interpretation.summary.length > 0);
    assert.strictEqual(typeof caseObj.interpretation.rrGuidance, "string");
    assert.strictEqual(typeof caseObj.interpretation.orGuidance, "string");
    assert.strictEqual(typeof caseObj.interpretation.caveats, "string");

    const validated = validateCaseObject(caseObj);
    assert.deepStrictEqual(validated, caseObj);
  }

  function assertStatsEqual(actual, expected) {
    assert.deepStrictEqual(actual.cells, expected.cells);
    assert.strictEqual(actual.hasLowExpected, expected.hasLowExpected);
    assert.deepStrictEqual(actual.warnings, expected.warnings);
    assert.closeTo(actual.expected.a, expected.expected.a, 1e-12);
    assert.closeTo(actual.expected.b, expected.expected.b, 1e-12);
    assert.closeTo(actual.expected.c, expected.expected.c, 1e-12);
    assert.closeTo(actual.expected.d, expected.expected.d, 1e-12);
    assert.closeTo(actual.rr.value, expected.rr.value, 1e-12);
    assert.closeTo(actual.rr.lower, expected.rr.lower, 1e-12);
    assert.closeTo(actual.rr.upper, expected.rr.upper, 1e-12);
    assert.closeTo(actual.or.value, expected.or.value, 1e-12);
    assert.closeTo(actual.or.lower, expected.or.lower, 1e-12);
    assert.closeTo(actual.or.upper, expected.or.upper, 1e-12);
    assert.closeTo(actual.chi2Pearson.value, expected.chi2Pearson.value, 1e-12);
    assert.closeTo(actual.chi2Pearson.p, expected.chi2Pearson.p, 1e-12);
    assert.closeTo(actual.chi2Yates.value, expected.chi2Yates.value, 1e-12);
    assert.closeTo(actual.chi2Yates.p, expected.chi2Yates.p, 1e-12);
    assert.closeTo(actual.fisher.p, expected.fisher.p, 1e-12);
  }

  function makeBaselineRawCase() {
    return {
      schema: CASE_SCHEMA,
      version: CASE_VERSION,
      id: "acceptance-baseline",
      title: "Acceptance Baseline Case",
      description: "Baseline valid case for black-box error contract tests.",
      studyDesign: "cohort",
      applicableMeasures: ["RR", "OR"],
      labels: {
        exposureName: "Exposure",
        exposedPositive: "Exposed (+)",
        exposedNegative: "Unexposed (-)",
        outcomeName: "Outcome",
        outcomePositive: "Positive (+)",
        outcomeNegative: "Negative (-)",
      },
      table: { a: 30, b: 70, c: 15, d: 85 },
      interpretation: {
        summary: "Cohort evaluation of exposure and outcome.",
        rrGuidance: "RR compares exposed vs unexposed risk.",
        orGuidance: "OR compares exposed vs unexposed odds.",
        caveats: "Assess confounding and confidence intervals.",
      },
      tags: ["acceptance"],
      source: "Acceptance Suite",
    };
  }

  describe("Acceptance: Built-in Examples, Template Structure & Interpretation (en/es)", function () {
    test("all built-in examples in en and es share epicalc.case.v1 template, validate, compute exact stats, and explain RR & OR", function () {
      const locales = ["en", "es"];
      const byLocale = {};

      for (let i = 0; i < locales.length; i++) {
        const loc = locales[i];
        const examples = getBuiltinExamples(loc);
        assert.ok(Array.isArray(examples) && examples.length >= 4, `Expected >= 4 examples for ${loc}`);
        byLocale[loc] = examples;

        const seenIds = new Set();
        for (let j = 0; j < examples.length; j++) {
          const ex = examples[j];
          assert.strictEqual(ex.locale, loc);
          assert.ok(!seenIds.has(ex.id), `Duplicate example id ${ex.id} in ${loc}`);
          seenIds.add(ex.id);

          assertValidTemplateShape(ex);

          const stats = calculateEpiStats(ex.table.a, ex.table.b, ex.table.c, ex.table.d);
          assert.strictEqual(stats.cells.total, ex.table.a + ex.table.b + ex.table.c + ex.table.d);

          const interp = interpretCaseResults(ex, stats, loc);
          assert.strictEqual(interp.locale, loc);
          assert.strictEqual(interp.studyDesign, ex.studyDesign);
          assert.ok(interp.headline.includes(ex.title));
          assert.strictEqual(interp.studyContextText, ex.interpretation.summary);
          assert.strictEqual(interp.rr.guidanceText, ex.interpretation.rrGuidance);
          assert.strictEqual(interp.or.guidanceText, ex.interpretation.orGuidance);
          assert.strictEqual(interp.caveatsText, ex.interpretation.caveats);
          assert.ok(interp.rr.dynamicText.length > 20);
          assert.ok(interp.or.dynamicText.length > 20);
          assert.ok(interp.significance.dynamicText.length > 20);
        }
      }

      assert.deepStrictEqual(
        byLocale.en.map((c) => c.id),
        byLocale.es.map((c) => c.id),
        "Built-in example catalog must have identical case IDs across en and es"
      );
      for (let i = 0; i < byLocale.en.length; i++) {
        assert.deepStrictEqual(byLocale.en[i].table, byLocale.es[i].table);
        assert.strictEqual(byLocale.en[i].studyDesign, byLocale.es[i].studyDesign);
        assert.deepStrictEqual(byLocale.en[i].applicableMeasures, byLocale.es[i].applicableMeasures);
      }
    });

    test("interprets risk factor (RR > 1, OR > 1), protective factor (RR < 1), case-control RR inapplicability, and b = 0 Haldane/Fisher across en & es", function () {
      const locales = ["en", "es"];

      for (let i = 0; i < locales.length; i++) {
        const loc = locales[i];
        const byId = Object.create(null);
        getBuiltinExamples(loc).forEach((ex) => {
          byId[ex.id] = ex;
        });

        // 1. Factor de riesgo: RR > 1 y OR > 1
        const cohort = byId["cohort-smoking-chd"];
        assert.ok(cohort, "Missing cohort-smoking-chd example");
        const cohortStats = calculateEpiStats(cohort.table.a, cohort.table.b, cohort.table.c, cohort.table.d);
        assert.closeTo(cohortStats.rr.value, 84 / 36, 1e-9);
        assert.closeTo(cohortStats.or.value, (84 * 964) / (916 * 36), 1e-9);
        const cohortInterp = interpretCaseResults(cohort, cohortStats, loc);
        assert.strictEqual(cohortInterp.rr.applicable, true);
        assert.strictEqual(cohortInterp.rr.direction, "risk");
        assert.strictEqual(cohortInterp.rr.significantByCi, true);
        assert.strictEqual(cohortInterp.or.applicable, true);
        assert.strictEqual(cohortInterp.or.direction, "risk");
        assert.match(cohortInterp.rr.dynamicText, /2\.333/);
        assert.match(cohortInterp.or.dynamicText, /2\.456/);
        assert.strictEqual(cohortInterp.significance.recommendedTest, "pearson");

        // 2. Factor protector: RR < 1 y OR < 1
        const rct = byId["rct-vaccine-protection"];
        assert.ok(rct, "Missing rct-vaccine-protection example");
        const rctStats = calculateEpiStats(rct.table.a, rct.table.b, rct.table.c, rct.table.d);
        assert.closeTo(rctStats.rr.value, 0.25, 1e-9);
        assert.closeTo(rctStats.or.value, (12 * 452) / (488 * 48), 1e-9);
        const rctInterp = interpretCaseResults(rct, rctStats, loc);
        assert.strictEqual(rctInterp.rr.applicable, true);
        assert.strictEqual(rctInterp.rr.direction, "protective");
        assert.strictEqual(rctInterp.rr.significantByCi, true);
        assert.strictEqual(rctInterp.or.direction, "protective");
        assert.match(rctInterp.rr.dynamicText, /0\.250/);
        assert.match(rctInterp.rr.dynamicText, /75\.0%/);

        // 3. Casos y controles: RR no aplicable, OR válido
        const cc = byId["case-control-foodborne"];
        assert.ok(cc, "Missing case-control-foodborne example");
        const ccStats = calculateEpiStats(cc.table.a, cc.table.b, cc.table.c, cc.table.d);
        assert.closeTo(ccStats.or.value, 9.0, 1e-9);
        const ccInterp = interpretCaseResults(cc, ccStats, loc);
        assert.strictEqual(ccInterp.rr.applicable, false);
        assert.strictEqual(ccInterp.or.applicable, true);
        assert.strictEqual(ccInterp.or.direction, "risk");
        assert.match(ccInterp.rr.dynamicText, /case-control|casos y controles/i);
        assert.match(ccInterp.rr.dynamicText, /OR|Odds Ratio/i);
        assert.match(ccInterp.or.dynamicText, /9\.000/);

        // 4. Celda cero (b = 0): corrección de Haldane-Anscombe (+0.5) y prioridad a Fisher
        const zeroCase = byId["small-sample-fisher-zero"];
        assert.ok(zeroCase, "Missing small-sample-fisher-zero example");
        assert.strictEqual(zeroCase.table.b, 0);
        const zeroStats = calculateEpiStats(
          zeroCase.table.a,
          zeroCase.table.b,
          zeroCase.table.c,
          zeroCase.table.d
        );
        assert.strictEqual(zeroStats.hasLowExpected, true);
        assert.ok(zeroStats.warnings.length >= 2);
        // Haldane-Anscombe: a=5.5, b=0.5, c=2.5, d=7.5
        assert.closeTo(zeroStats.rr.value, (5.5 / 6.0) / (2.5 / 10.0), 1e-9);
        assert.closeTo(zeroStats.or.value, (5.5 * 7.5) / (0.5 * 2.5), 1e-9);
        const zeroInterp = interpretCaseResults(zeroCase, zeroStats, loc);
        assert.strictEqual(zeroInterp.significance.recommendedTest, "fisher");
        assert.strictEqual(zeroInterp.significance.hasHaldaneCorrection, true);
        assert.strictEqual(zeroInterp.significance.hasLowExpected, true);
        assert.match(zeroInterp.significance.dynamicText, /Fisher/i);
        assert.match(zeroInterp.significance.dynamicText, /Haldane-Anscombe/i);
      }
    });
  });

  describe("Acceptance: Export -> Import JSON Round-Trip Equivalence", function () {
    test("round-trips every built-in example (en and es) with deep equality, identical stats, and identical interpretation", function () {
      const locales = ["en", "es"];

      for (let i = 0; i < locales.length; i++) {
        const loc = locales[i];
        const examples = getBuiltinExamples(loc);

        for (let j = 0; j < examples.length; j++) {
          const original = examples[j];
          const jsonText = exportCaseToJson(original);
          assert.strictEqual(typeof jsonText, "string");

          const imported = importCaseFromJson(jsonText);
          assert.deepStrictEqual(imported, original);

          const tryRes = tryImportCaseJson(jsonText);
          assert.strictEqual(tryRes.ok, true);
          assert.deepStrictEqual(tryRes.caseData, original);

          const statsOriginal = calculateEpiStats(
            original.table.a,
            original.table.b,
            original.table.c,
            original.table.d
          );
          const statsImported = calculateEpiStats(
            imported.table.a,
            imported.table.b,
            imported.table.c,
            imported.table.d
          );
          assertStatsEqual(statsImported, statsOriginal);

          const interpOriginal = interpretCaseResults(original, statsOriginal, loc);
          const interpImported = interpretCaseResults(imported, statsImported, loc);
          assert.deepStrictEqual(interpImported, interpOriginal);
        }
      }
    });

    test("round-trips custom cases built via buildCaseFromCurrentInputs across study designs and locales", function () {
      const customScenarios = [
        {
          locale: "en",
          input: { a: 22, b: 78, c: 11, d: 89 },
        },
        {
          locale: "es",
          input: { a: 10, b: 90, c: 40, d: 60, studyDesign: "rct", title: "Ensayo de intervención" },
        },
        {
          locale: "en",
          input: {
            a: 35,
            b: 15,
            c: 10,
            d: 40,
            studyDesign: "case-control",
            id: "custom-cc-1",
            title: "Custom Case-Control",
            description: "Retrospective evaluation.",
            labels: {
              exposureName: "Well water",
              exposedPositive: "Drank (+)",
              exposedNegative: "Did not drink (-)",
              outcomeName: "Illness",
              outcomePositive: "Case (+)",
              outcomeNegative: "Control (-)",
            },
            interpretation: {
              summary: "Case-control sampling uses OR.",
              rrGuidance: "RR not applicable.",
              orGuidance: "OR estimates exposure odds ratio.",
              caveats: "Watch for recall bias.",
            },
          },
        },
        {
          locale: "es",
          input: { a: 6, b: 0, c: 1, d: 8, studyDesign: "cohort" },
        },
      ];

      for (let i = 0; i < customScenarios.length; i++) {
        const scenario = customScenarios[i];
        const built = buildCaseFromCurrentInputs(scenario.input, scenario.locale);
        assertValidTemplateShape(built);

        const exported = exportCaseToJson(built);
        const reimported = importCaseFromJson(exported);
        assert.deepStrictEqual(reimported, built);

        const stats1 = calculateEpiStats(built.table.a, built.table.b, built.table.c, built.table.d);
        const stats2 = calculateEpiStats(
          reimported.table.a,
          reimported.table.b,
          reimported.table.c,
          reimported.table.d
        );
        assertStatsEqual(stats2, stats1);

        const interp1 = interpretCaseResults(built, stats1, scenario.locale);
        const interp2 = interpretCaseResults(reimported, stats2, scenario.locale);
        assert.deepStrictEqual(interp2, interp1);

        // Mutar la copia reimportada no debe afectar futuras llamadas al catálogo integrado
        reimported.table.a = 9999;
        const freshExamples = getBuiltinExamples(scenario.locale);
        assert.ok(freshExamples.every((ex) => ex.table.a !== 9999));
      }
    });
  });

  describe("Acceptance: Controlled Failure on Malformed & Incompatible Inputs", function () {
    const invalidJsonPayloads = [
      {
        name: "empty string",
        payload: "",
        code: ERROR_CODES.ERR_EMPTY_JSON,
      },
      {
        name: "whitespace-only string",
        payload: "   \n\t  ",
        code: ERROR_CODES.ERR_EMPTY_JSON,
      },
      {
        name: "oversized JSON string",
        payload: `{"schema":"epicalc.case.v1","pad":"${"x".repeat(MAX_JSON_BYTES + 10)}"}`,
        code: ERROR_CODES.ERR_JSON_TOO_LARGE,
      },
      {
        name: "malformed JSON syntax",
        payload: '{"schema": "epicalc.case.v1", "table": {a: 1}}',
        code: ERROR_CODES.ERR_MALFORMED_JSON,
      },
      {
        name: "truncated JSON",
        payload: '{"schema": "epicalc.case.v1"',
        code: ERROR_CODES.ERR_MALFORMED_JSON,
      },
      {
        name: "non-object JSON array",
        payload: "[1, 2, 3]",
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "wrong schema identifier",
        payload: JSON.stringify(Object.assign(makeBaselineRawCase(), { schema: "other.case.v1" })),
        code: ERROR_CODES.ERR_INVALID_SCHEMA,
      },
      {
        name: "unsupported version 2",
        payload: JSON.stringify(Object.assign(makeBaselineRawCase(), { version: 2 })),
        code: ERROR_CODES.ERR_UNSUPPORTED_VERSION,
      },
      {
        name: "non-integer version string",
        payload: JSON.stringify(Object.assign(makeBaselineRawCase(), { version: "1" })),
        code: ERROR_CODES.ERR_UNSUPPORTED_VERSION,
      },
      {
        name: "missing required id",
        payload: (function () {
          const c = makeBaselineRawCase();
          delete c.id;
          return JSON.stringify(c);
        })(),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "missing required title",
        payload: (function () {
          const c = makeBaselineRawCase();
          delete c.title;
          return JSON.stringify(c);
        })(),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "missing required labels",
        payload: (function () {
          const c = makeBaselineRawCase();
          delete c.labels;
          return JSON.stringify(c);
        })(),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "missing required table",
        payload: (function () {
          const c = makeBaselineRawCase();
          delete c.table;
          return JSON.stringify(c);
        })(),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "missing required interpretation.summary",
        payload: (function () {
          const c = makeBaselineRawCase();
          delete c.interpretation.summary;
          return JSON.stringify(c);
        })(),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "non-integer cell value (decimal)",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), { table: { a: 10.5, b: 20, c: 30, d: 40 } })
        ),
        code: ERROR_CODES.ERR_NON_INTEGER_CELLS,
      },
      {
        name: "non-numeric cell value (string)",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), { table: { a: "10", b: 20, c: 30, d: 40 } })
        ),
        code: ERROR_CODES.ERR_NON_INTEGER_CELLS,
      },
      {
        name: "negative cell value",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), { table: { a: -1, b: 20, c: 30, d: 40 } })
        ),
        code: ERROR_CODES.ERR_INVALID_FIELD,
      },
      {
        name: "zero marginal row (a + b = 0)",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), { table: { a: 0, b: 0, c: 10, d: 20 } })
        ),
        code: ERROR_CODES.ERR_MARGINAL_ZERO,
      },
      {
        name: "zero marginal column (a + c = 0)",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), { table: { a: 0, b: 15, c: 0, d: 20 } })
        ),
        code: ERROR_CODES.ERR_MARGINAL_ZERO,
      },
      {
        name: "oversized table exceeding MAX_TABLE_TOTAL",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), {
            table: { a: MAX_TABLE_TOTAL, b: 1, c: 1, d: 1 },
          })
        ),
        code: ERROR_CODES.ERR_TABLE_TOO_LARGE,
      },
      {
        name: "forbidden __proto__ key at root",
        payload: `{"__proto__":{"polluted":true},"schema":"epicalc.case.v1","version":1}`,
        code: ERROR_CODES.ERR_FORBIDDEN_KEY,
      },
      {
        name: "forbidden constructor key nested in labels",
        payload: (function () {
          const c = makeBaselineRawCase();
          return JSON.stringify(c).replace(
            '"exposureName":',
            '"constructor":{"prototype":{"x":1}},"exposureName":'
          );
        })(),
        code: ERROR_CODES.ERR_FORBIDDEN_KEY,
      },
      {
        name: "forbidden prototype key nested in interpretation",
        payload: (function () {
          const c = makeBaselineRawCase();
          return JSON.stringify(c).replace(
            '"summary":',
            '"prototype":{},"summary":'
          );
        })(),
        code: ERROR_CODES.ERR_FORBIDDEN_KEY,
      },
      {
        name: "case-control studyDesign combined with RR in applicableMeasures",
        payload: JSON.stringify(
          Object.assign(makeBaselineRawCase(), {
            studyDesign: "case-control",
            applicableMeasures: ["RR", "OR"],
          })
        ),
        code: ERROR_CODES.ERR_INVALID_MEASURE_FOR_DESIGN,
      },
    ];

    for (let i = 0; i < invalidJsonPayloads.length; i++) {
      const tc = invalidJsonPayloads[i];
      test(`rejects invalid JSON (${tc.name}) with ${tc.code} cleanly`, function () {
        assert.throws(
          function () {
            importCaseFromJson(tc.payload);
          },
          { code: tc.code }
        );

        const safeResult = tryImportCaseJson(tc.payload);
        assert.strictEqual(safeResult.ok, false);
        assert.ok(safeResult.error && typeof safeResult.error === "object");
        assert.strictEqual(safeResult.error.code, tc.code);
        assert.strictEqual(typeof safeResult.error.message, "string");
        assert.ok(safeResult.error.message.length > 0);
        assert.strictEqual(Object.prototype.polluted, undefined);
      });
    }

    test("buildCaseFromCurrentInputs and exportCaseToJson reject invalid tables cleanly", function () {
      assert.throws(
        function () {
          buildCaseFromCurrentInputs({ a: 1.2, b: 5, c: 5, d: 5 }, "en");
        },
        { code: ERROR_CODES.ERR_NON_INTEGER_CELLS }
      );

      assert.throws(
        function () {
          buildCaseFromCurrentInputs({ a: 0, b: 0, c: 5, d: 5 }, "en");
        },
        { code: ERROR_CODES.ERR_MARGINAL_ZERO }
      );

      assert.throws(
        function () {
          buildCaseFromCurrentInputs({ a: MAX_TABLE_TOTAL + 1, b: 1, c: 1, d: 1 }, "en");
        },
        { code: ERROR_CODES.ERR_TABLE_TOO_LARGE }
      );

      const badCase = cloneJson(makeBaselineRawCase());
      badCase.studyDesign = "case-control";
      badCase.applicableMeasures = ["RR", "OR"];
      assert.throws(
        function () {
          exportCaseToJson(badCase);
        },
        { code: ERROR_CODES.ERR_INVALID_MEASURE_FOR_DESIGN }
      );
    });
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
