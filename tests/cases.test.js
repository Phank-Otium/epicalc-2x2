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
    ERROR_CODES,
    CaseValidationError,
    CaseImportError,
    BUILTIN_CASE_DEFINITIONS,
    createCaseFromTemplate,
    validateCaseObject,
    getBuiltinExamples,
    importCaseFromJson,
    tryImportCaseJson,
    exportCaseToJson,
    buildCaseFromCurrentInputs,
    interpretCaseResults,
  } = casesMod;

  function makeValidRawCase(overrides) {
    const base = {
      schema: CASE_SCHEMA,
      version: CASE_VERSION,
      id: "test-cohort-case",
      title: "Test Cohort Study",
      description: "A valid test case.",
      studyDesign: "cohort",
      applicableMeasures: ["RR", "OR"],
      labels: {
        exposureName: "Exposure",
        exposedPositive: "Exposed (+)",
        exposedNegative: "Unexposed (-)",
        outcomeName: "Outcome",
        outcomePositive: "Case (+)",
        outcomeNegative: "Non-case (-)",
      },
      table: { a: 40, b: 160, c: 20, d: 180 },
      interpretation: {
        summary: "Cohort study summary.",
        rrGuidance: "RR compares exposed vs unexposed incidence.",
        orGuidance: "OR compares odds between groups.",
        caveats: "Check 95% CI.",
      },
      tags: ["test"],
      source: "Unit Test",
    };
    return Object.assign(base, overrides || {});
  }

  describe("cases.js", function () {
    test("createCaseFromTemplate creates canonical epicalc.case.v1 objects passing validateCaseObject", function () {
      const created = createCaseFromTemplate({
        id: "  my-case_1 ",
        title: " My Cohort Case ",
        studyDesign: "cohort",
        applicableMeasures: ["OR", "RR", "OR"],
        labels: {
          exposureName: "Smoke",
          exposedPositive: "Yes",
          exposedNegative: "No",
          outcomeName: "Disease",
          outcomePositive: "Yes",
          outcomeNegative: "No",
        },
        table: { a: 10, b: 90, c: 5, d: 95 },
        interpretation: {
          summary: "Summary text.",
          rrGuidance: "RR guidance.",
          orGuidance: "OR guidance.",
        },
      });

      assert.strictEqual(created.schema, "epicalc.case.v1");
      assert.strictEqual(created.version, 1);
      assert.strictEqual(created.id, "my-case_1");
      assert.strictEqual(created.title, "My Cohort Case");
      assert.deepStrictEqual(created.applicableMeasures, ["RR", "OR"]);
      assert.strictEqual(created.interpretation.caveats, "");
      assert.deepStrictEqual(created.tags, []);
      assert.strictEqual(created.source, "");
      assert.deepStrictEqual(validateCaseObject(created), created);
    });

    test("BUILTIN_CASE_DEFINITIONS and getBuiltinExamples provide >= 4 valid bilingual examples", function () {
      assert.ok(BUILTIN_CASE_DEFINITIONS.length >= 4);

      const enCases = getBuiltinExamples("en");
      const esCases = getBuiltinExamples("es");

      assert.strictEqual(enCases.length, BUILTIN_CASE_DEFINITIONS.length);
      assert.strictEqual(esCases.length, BUILTIN_CASE_DEFINITIONS.length);

      const seenIds = new Set();
      for (let i = 0; i < enCases.length; i++) {
        const en = enCases[i];
        const es = esCases[i];
        assert.strictEqual(en.locale, "en");
        assert.strictEqual(es.locale, "es");
        assert.strictEqual(en.id, es.id);
        assert.ok(!seenIds.has(en.id), `Duplicate example id: ${en.id}`);
        seenIds.add(en.id);
        assert.notStrictEqual(en.title, es.title);
        assert.doesNotThrow(() => validateCaseObject(en));
        assert.doesNotThrow(() => validateCaseObject(es));
        assert.doesNotThrow(() =>
          calculateEpiStats(en.table.a, en.table.b, en.table.c, en.table.d)
        );
      }
    });

    test("interpretCaseResults covers risk, protective, case-control, Fisher/zero-cell, divergent OR, null, and es locale", function () {
      const enCases = getBuiltinExamples("en");
      const byId = {};
      enCases.forEach((c) => {
        byId[c.id] = c;
      });

      // 1. Cohorte con factor de riesgo
      const cohortCase = byId["cohort-smoking-chd"];
      const cohortStats = calculateEpiStats(
        cohortCase.table.a,
        cohortCase.table.b,
        cohortCase.table.c,
        cohortCase.table.d
      );
      const cohortInterp = interpretCaseResults(cohortCase, cohortStats, "en");
      assert.strictEqual(cohortInterp.rr.applicable, true);
      assert.strictEqual(cohortInterp.rr.direction, "risk");
      assert.strictEqual(cohortInterp.rr.significantByCi, true);
      assert.strictEqual(cohortInterp.or.applicable, true);
      assert.strictEqual(cohortInterp.or.direction, "risk");
      assert.strictEqual(cohortInterp.or.divergesFromRr, false);
      assert.strictEqual(cohortInterp.significance.recommendedTest, "pearson");
      assert.strictEqual(cohortInterp.significance.significant, true);

      // 2. Casos y controles (RR no aplicable)
      const ccCase = byId["case-control-foodborne"];
      const ccStats = calculateEpiStats(
        ccCase.table.a,
        ccCase.table.b,
        ccCase.table.c,
        ccCase.table.d
      );
      const ccInterp = interpretCaseResults(ccCase, ccStats, "en");
      assert.strictEqual(ccInterp.rr.applicable, false);
      assert.match(ccInterp.rr.dynamicText, /not applicable/i);
      assert.strictEqual(ccInterp.or.applicable, true);
      assert.closeTo(ccInterp.or.value, 9.0, 1e-9);
      assert.strictEqual(ccInterp.or.divergesFromRr, false);

      // 3. ECA con factor protector
      const rctCase = byId["rct-vaccine-protection"];
      const rctStats = calculateEpiStats(
        rctCase.table.a,
        rctCase.table.b,
        rctCase.table.c,
        rctCase.table.d
      );
      const rctInterp = interpretCaseResults(rctCase, rctStats, "en");
      assert.strictEqual(rctInterp.rr.direction, "protective");
      assert.strictEqual(rctInterp.or.direction, "protective");
      assert.strictEqual(rctInterp.rr.significantByCi, true);
      assert.match(rctInterp.rr.dynamicText, /75\.0%/);

      // 4. Muestra pequeña con celda cero (Fisher)
      const smallCase = byId["small-sample-fisher-zero"];
      const smallStats = calculateEpiStats(
        smallCase.table.a,
        smallCase.table.b,
        smallCase.table.c,
        smallCase.table.d
      );
      const smallInterp = interpretCaseResults(smallCase, smallStats, "en");
      assert.strictEqual(smallInterp.significance.recommendedTest, "fisher");
      assert.strictEqual(smallInterp.significance.hasHaldaneCorrection, true);
      assert.strictEqual(smallInterp.significance.hasLowExpected, true);
      assert.strictEqual(smallInterp.significance.significant, true);
      assert.match(smallInterp.significance.dynamicText, /Fisher/);
      assert.match(smallInterp.significance.dynamicText, /Haldane-Anscombe/);

      // 5. Transversal con divergencia entre OR y RR
      const xsCase = byId["cross-sectional-hypertension"];
      const xsStats = calculateEpiStats(
        xsCase.table.a,
        xsCase.table.b,
        xsCase.table.c,
        xsCase.table.d
      );
      const xsInterp = interpretCaseResults(xsCase, xsStats, "en");
      assert.strictEqual(xsInterp.rr.applicable, true);
      assert.strictEqual(xsInterp.or.divergesFromRr, true);
      assert.match(xsInterp.or.dynamicText, /exaggerates/i);

      // 6. Tabla genérica nula / no significativa
      const nullStats = calculateEpiStats(10, 90, 10, 90);
      const nullInterp = interpretCaseResults(null, nullStats, "en");
      assert.strictEqual(nullInterp.rr.direction, "null");
      assert.strictEqual(nullInterp.or.direction, "null");
      assert.strictEqual(nullInterp.rr.significantByCi, false);
      assert.strictEqual(nullInterp.significance.significant, false);

      // 7. Interpretación en español
      const esCases = getBuiltinExamples("es");
      const esCc = esCases.find((c) => c.id === "case-control-foodborne");
      const esCcInterp = interpretCaseResults(esCc, ccStats, "es");
      assert.strictEqual(esCcInterp.locale, "es");
      assert.strictEqual(esCcInterp.rr.applicable, false);
      assert.match(esCcInterp.rr.dynamicText, /no aplicable/i);
    });

    test("JSON export/import round-trip preserves exact equality and interpretation", function () {
      ["en", "es"].forEach((lang) => {
        const examples = getBuiltinExamples(lang);
        examples.forEach((example) => {
          const json = exportCaseToJson(example);
          const imported = importCaseFromJson(json);

          assert.deepStrictEqual(imported, example);

          const s1 = calculateEpiStats(
            example.table.a,
            example.table.b,
            example.table.c,
            example.table.d
          );
          const s2 = calculateEpiStats(
            imported.table.a,
            imported.table.b,
            imported.table.c,
            imported.table.d
          );
          assert.deepStrictEqual(s2, s1);

          const i1 = interpretCaseResults(example, s1, lang);
          const i2 = interpretCaseResults(imported, s2, lang);
          assert.deepStrictEqual(i2, i1);
        });
      });

      const custom = buildCaseFromCurrentInputs(
        { a: 25, b: 75, c: 10, d: 90, title: "Custom Study" },
        "es"
      );
      const roundTripped = importCaseFromJson(exportCaseToJson(custom));
      assert.deepStrictEqual(roundTripped, custom);
    });

    test("rejects empty, oversized, malformed, wrong schema/version, and prototype pollution JSON", function () {
      assert.throws(
        () => importCaseFromJson(""),
        { code: ERROR_CODES.ERR_EMPTY_JSON }
      );
      assert.throws(
        () => importCaseFromJson("   \n\t "),
        { code: ERROR_CODES.ERR_EMPTY_JSON }
      );
      assert.throws(
        () => importCaseFromJson("x".repeat(MAX_JSON_BYTES + 1)),
        { code: ERROR_CODES.ERR_JSON_TOO_LARGE }
      );
      assert.throws(
        () => importCaseFromJson("{bad json"),
        { code: ERROR_CODES.ERR_MALFORMED_JSON }
      );
      assert.throws(
        () => importCaseFromJson("[]"),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ schema: "unknown.schema" }))
          ),
        { code: ERROR_CODES.ERR_INVALID_SCHEMA }
      );
      assert.throws(
        () => importCaseFromJson(JSON.stringify(makeValidRawCase({ version: 2 }))),
        { code: ERROR_CODES.ERR_UNSUPPORTED_VERSION }
      );

      // Cargas maliciosas de contaminación de prototipo (prototype pollution)
      const protoPayload = `{"__proto__":{"polluted":true},"schema":"epicalc.case.v1","version":1}`;
      assert.throws(
        () => importCaseFromJson(protoPayload),
        { code: ERROR_CODES.ERR_FORBIDDEN_KEY }
      );

      const nestedCtorPayload = JSON.stringify(makeValidRawCase()).replace(
        '"table":{',
        '"table":{"constructor":{"prototype":{}},'
      );
      assert.throws(
        () => importCaseFromJson(nestedCtorPayload),
        { code: ERROR_CODES.ERR_FORBIDDEN_KEY }
      );

      const protoKeyInLabels = JSON.stringify(makeValidRawCase()).replace(
        '"labels":{',
        '"labels":{"prototype":{},'
      );
      assert.throws(
        () => importCaseFromJson(protoKeyInLabels),
        { code: ERROR_CODES.ERR_FORBIDDEN_KEY }
      );
    });

    test("rejects non-integer cells, negative cells, oversized tables, zero marginals, and case-control RR", function () {
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ table: { a: 1.5, b: 10, c: 5, d: 10 } }))
          ),
        { code: ERROR_CODES.ERR_NON_INTEGER_CELLS }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ table: { a: "10", b: 10, c: 5, d: 10 } }))
          ),
        { code: ERROR_CODES.ERR_NON_INTEGER_CELLS }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ table: { a: -1, b: 10, c: 5, d: 10 } }))
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(
              makeValidRawCase({ table: { a: 500000, b: 500000, c: 1, d: 1 } })
            )
          ),
        { code: ERROR_CODES.ERR_TABLE_TOO_LARGE }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ table: { a: 0, b: 0, c: 10, d: 10 } }))
          ),
        { code: ERROR_CODES.ERR_MARGINAL_ZERO }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(
              makeValidRawCase({
                studyDesign: "case-control",
                applicableMeasures: ["RR", "OR"],
              })
            )
          ),
        { code: ERROR_CODES.ERR_INVALID_MEASURE_FOR_DESIGN }
      );

      // Campos inválidos
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ id: "bad id with spaces!" }))
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ studyDesign: "meta-analysis" }))
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
    });

    test("tryImportCaseJson wraps errors cleanly and CaseImportError extends CaseValidationError", function () {
      const okRes = tryImportCaseJson(exportCaseToJson(getBuiltinExamples("en")[0]));
      assert.strictEqual(okRes.ok, true);
      assert.strictEqual(okRes.caseData.id, "cohort-smoking-chd");

      const failRes = tryImportCaseJson("{invalid");
      assert.strictEqual(failRes.ok, false);
      assert.strictEqual(failRes.error.code, ERROR_CODES.ERR_MALFORMED_JSON);
      assert.strictEqual(failRes.error.messageKey, "errMalformedJson");

      const err = assert.throws(() => importCaseFromJson(""));
      assert.ok(err instanceof CaseImportError);
      assert.ok(err instanceof CaseValidationError);
    });

    test("auto-computes stats when omitted in interpretCaseResults, isolates mutations, and validates edge fields", function () {
      const examples1 = getBuiltinExamples("en");
      examples1[0].table.a = 999;
      examples1[0].tags.push("mutated");
      const examples2 = getBuiltinExamples("en");
      assert.strictEqual(examples2[0].table.a, 84);
      assert.ok(!examples2[0].tags.includes("mutated"));

      const autoInterp = interpretCaseResults(examples2[0], null, "en");
      assert.strictEqual(autoInterp.rr.applicable, true);
      assert.closeTo(autoInterp.rr.value, 84 / 36, 1e-9);

      assert.throws(
        () => exportCaseToJson(makeValidRawCase({ labels: { exposureName: "Only one" } })),
        CaseValidationError
      );
      assert.throws(
        () => buildCaseFromCurrentInputs({ a: 0, b: 0, c: 5, d: 5 }, "en"),
        { code: ERROR_CODES.ERR_MARGINAL_ZERO }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(
              makeValidRawCase({
                interpretation: {
                  summary: "Valid summary",
                  rrGuidance: "",
                  orGuidance: "Valid OR guidance",
                },
              })
            )
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ locale: "fr" }))
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
      assert.throws(
        () =>
          importCaseFromJson(
            JSON.stringify(makeValidRawCase({ tags: "not-an-array" }))
          ),
        { code: ERROR_CODES.ERR_INVALID_FIELD }
      );
    });
  });
})(typeof globalThis !== "undefined" ? globalThis : this);
