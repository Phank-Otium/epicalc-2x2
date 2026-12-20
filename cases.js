(function (root) {
  "use strict";

  const CASE_SCHEMA = "epicalc.case.v1";
  const CASE_VERSION = 1;
  const MAX_JSON_BYTES = 512000;
  const MAX_TABLE_TOTAL = 1000000;

  const STUDY_DESIGNS = ["cohort", "case-control", "cross-sectional", "rct", "other"];
  const ALLOWED_MEASURES = ["RR", "OR", "CHI2", "FISHER"];
  const FORBIDDEN_KEYS = ["__proto__", "constructor", "prototype"];
  const ID_PATTERN = /^[a-zA-Z0-9._-]+$/;

  const ERROR_CODES = {
    ERR_EMPTY_JSON: "ERR_EMPTY_JSON",
    ERR_JSON_TOO_LARGE: "ERR_JSON_TOO_LARGE",
    ERR_MALFORMED_JSON: "ERR_MALFORMED_JSON",
    ERR_INVALID_SCHEMA: "ERR_INVALID_SCHEMA",
    ERR_UNSUPPORTED_VERSION: "ERR_UNSUPPORTED_VERSION",
    ERR_FORBIDDEN_KEY: "ERR_FORBIDDEN_KEY",
    ERR_INVALID_FIELD: "ERR_INVALID_FIELD",
    ERR_INVALID_MEASURE_FOR_DESIGN: "ERR_INVALID_MEASURE_FOR_DESIGN",
    ERR_NON_INTEGER_CELLS: "ERR_NON_INTEGER_CELLS",
    ERR_TABLE_TOO_LARGE: "ERR_TABLE_TOO_LARGE",
    ERR_MARGINAL_ZERO: "ERR_MARGINAL_ZERO",
  };

  const ERROR_MESSAGE_KEYS = {
    ERR_EMPTY_JSON: "errEmptyJson",
    ERR_JSON_TOO_LARGE: "errJsonTooLarge",
    ERR_MALFORMED_JSON: "errMalformedJson",
    ERR_INVALID_SCHEMA: "errInvalidSchema",
    ERR_UNSUPPORTED_VERSION: "errUnsupportedVersion",
    ERR_FORBIDDEN_KEY: "errForbiddenKey",
    ERR_INVALID_FIELD: "errInvalidField",
    ERR_INVALID_MEASURE_FOR_DESIGN: "errInvalidMeasureForDesign",
    ERR_NON_INTEGER_CELLS: "errNonIntegerCells",
    ERR_TABLE_TOO_LARGE: "errTableTooLarge",
    ERR_MARGINAL_ZERO: "errMarginalZero",
  };

  class CaseValidationError extends Error {
    constructor(code, field, message, details) {
      super(message || code);
      this.name = "CaseValidationError";
      this.code = code;
      this.field = field || null;
      this.messageKey = ERROR_MESSAGE_KEYS[code] || "errInvalidField";
      this.details = details || null;
    }
  }

  class CaseImportError extends CaseValidationError {
    constructor(code, field, message, details) {
      super(code, field, message, details);
      this.name = "CaseImportError";
    }
  }

  function resolveCalculateStats(overrideFn) {
    if (typeof overrideFn === "function") return overrideFn;
    if (typeof root.calculateEpiStats === "function") return root.calculateEpiStats;
    if (typeof require === "function") {
      try {
        const statsMod = require("./stats.js");
        if (statsMod && typeof statsMod.calculateEpiStats === "function") {
          return statsMod.calculateEpiStats;
        }
      } catch (_err) {
        // Ignorar al ejecutarse fuera de CommonJS
      }
    }
    throw new Error("calculateEpiStats is not available.");
  }

  function normalizeLocale(locale) {
    if (typeof locale === "string" && locale.trim().toLowerCase().startsWith("es")) {
      return "es";
    }
    return "en";
  }

  function isPlainObject(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function assertNoForbiddenKeys(node, path) {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        assertNoForbiddenKeys(node[i], `${path}[${i}]`);
      }
      return;
    }
    const ownKeys = Object.getOwnPropertyNames(node);
    for (let i = 0; i < ownKeys.length; i++) {
      const key = ownKeys[i];
      const nextPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_KEYS.includes(key)) {
        throw new CaseValidationError(
          ERROR_CODES.ERR_FORBIDDEN_KEY,
          nextPath,
          `Forbidden property "${key}" at ${nextPath}.`
        );
      }
      assertNoForbiddenKeys(node[key], nextPath);
    }
  }

  function validateStringField(value, field, opts) {
    const minLen = opts && typeof opts.min === "number" ? opts.min : 0;
    const maxLen = opts && typeof opts.max === "number" ? opts.max : 2000;
    if (typeof value !== "string") {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        field,
        `Field "${field}" must be a string.`
      );
    }
    const trimmed = value.trim();
    if (trimmed.length < minLen || trimmed.length > maxLen) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        field,
        `Field "${field}" must have length between ${minLen} and ${maxLen}.`
      );
    }
    if (opts && opts.pattern && !opts.pattern.test(trimmed)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        field,
        `Field "${field}" contains invalid characters.`
      );
    }
    return trimmed;
  }

  function validateCaseObject(raw) {
    if (!isPlainObject(raw)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "root",
        "Case payload must be a plain JSON object."
      );
    }

    assertNoForbiddenKeys(raw, "");

    if (raw.schema !== CASE_SCHEMA) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_SCHEMA,
        "schema",
        `Invalid schema "${String(raw.schema)}". Expected "${CASE_SCHEMA}".`
      );
    }

    if (!Number.isInteger(raw.version) || raw.version !== CASE_VERSION) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_UNSUPPORTED_VERSION,
        "version",
        `Unsupported case version "${String(raw.version)}". Expected ${CASE_VERSION}.`
      );
    }

    const id = validateStringField(raw.id, "id", {
      min: 1,
      max: 120,
      pattern: ID_PATTERN,
    });
    const title = validateStringField(raw.title, "title", { min: 1, max: 200 });
    const description = validateStringField(raw.description, "description", {
      min: 0,
      max: 2000,
    });

    if (typeof raw.studyDesign !== "string" || !STUDY_DESIGNS.includes(raw.studyDesign)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "studyDesign",
        `Field "studyDesign" must be one of: ${STUDY_DESIGNS.join(", ")}.`
      );
    }
    const studyDesign = raw.studyDesign;

    if (!Array.isArray(raw.applicableMeasures) || raw.applicableMeasures.length === 0) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "applicableMeasures",
        'Field "applicableMeasures" must be a non-empty array.'
      );
    }

    const measureSet = new Set();
    for (let i = 0; i < raw.applicableMeasures.length; i++) {
      const m = raw.applicableMeasures[i];
      if (typeof m !== "string" || !ALLOWED_MEASURES.includes(m)) {
        throw new CaseValidationError(
          ERROR_CODES.ERR_INVALID_FIELD,
          "applicableMeasures",
          `Invalid measure "${String(m)}" in "applicableMeasures".`
        );
      }
      measureSet.add(m);
    }

    if (!measureSet.has("RR") && !measureSet.has("OR")) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "applicableMeasures",
        'Field "applicableMeasures" must include at least "RR" or "OR".'
      );
    }

    if (studyDesign === "case-control" && measureSet.has("RR")) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_MEASURE_FOR_DESIGN,
        "applicableMeasures",
        'Relative Risk ("RR") is not valid for "case-control" study design.'
      );
    }

    const applicableMeasures = ALLOWED_MEASURES.filter((m) => measureSet.has(m));

    if (!isPlainObject(raw.labels)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "labels",
        'Field "labels" must be a plain object.'
      );
    }

    const labels = {
      exposureName: validateStringField(raw.labels.exposureName, "labels.exposureName", {
        min: 1,
        max: 120,
      }),
      exposedPositive: validateStringField(
        raw.labels.exposedPositive,
        "labels.exposedPositive",
        { min: 1, max: 120 }
      ),
      exposedNegative: validateStringField(
        raw.labels.exposedNegative,
        "labels.exposedNegative",
        { min: 1, max: 120 }
      ),
      outcomeName: validateStringField(raw.labels.outcomeName, "labels.outcomeName", {
        min: 1,
        max: 120,
      }),
      outcomePositive: validateStringField(
        raw.labels.outcomePositive,
        "labels.outcomePositive",
        { min: 1, max: 120 }
      ),
      outcomeNegative: validateStringField(
        raw.labels.outcomeNegative,
        "labels.outcomeNegative",
        { min: 1, max: 120 }
      ),
    };

    if (!isPlainObject(raw.table)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "table",
        'Field "table" must be a plain object.'
      );
    }

    const cellKeys = ["a", "b", "c", "d"];
    const table = {};
    for (let i = 0; i < cellKeys.length; i++) {
      const k = cellKeys[i];
      const val = raw.table[k];
      if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val)) {
        throw new CaseValidationError(
          ERROR_CODES.ERR_NON_INTEGER_CELLS,
          `table.${k}`,
          `Cell "${k}" must be a finite integer.`
        );
      }
      if (val < 0) {
        throw new CaseValidationError(
          ERROR_CODES.ERR_INVALID_FIELD,
          `table.${k}`,
          `Cell "${k}" must be greater than or equal to 0.`
        );
      }
      table[k] = val;
    }

    const total = table.a + table.b + table.c + table.d;
    if (total > MAX_TABLE_TOTAL) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_TABLE_TOO_LARGE,
        "table",
        `Total sample size (${total}) exceeds maximum allowed (${MAX_TABLE_TOTAL}).`
      );
    }

    if (
      total === 0 ||
      table.a + table.b === 0 ||
      table.c + table.d === 0 ||
      table.a + table.c === 0 ||
      table.b + table.d === 0
    ) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_MARGINAL_ZERO,
        "table",
        "No marginal row or column can sum to zero."
      );
    }

    if (!isPlainObject(raw.interpretation)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "interpretation",
        'Field "interpretation" must be a plain object.'
      );
    }

    const interpretation = {
      summary: validateStringField(raw.interpretation.summary, "interpretation.summary", {
        min: 1,
        max: 3000,
      }),
      rrGuidance: validateStringField(
        raw.interpretation.rrGuidance !== undefined ? raw.interpretation.rrGuidance : "",
        "interpretation.rrGuidance",
        { min: applicableMeasures.includes("RR") ? 1 : 0, max: 2000 }
      ),
      orGuidance: validateStringField(
        raw.interpretation.orGuidance !== undefined ? raw.interpretation.orGuidance : "",
        "interpretation.orGuidance",
        { min: applicableMeasures.includes("OR") ? 1 : 0, max: 2000 }
      ),
      caveats: validateStringField(
        raw.interpretation.caveats !== undefined ? raw.interpretation.caveats : "",
        "interpretation.caveats",
        { min: 0, max: 2000 }
      ),
    };

    let tags = [];
    if (raw.tags !== undefined) {
      if (!Array.isArray(raw.tags) || raw.tags.length > 20) {
        throw new CaseValidationError(
          ERROR_CODES.ERR_INVALID_FIELD,
          "tags",
          'Field "tags" must be an array with at most 20 items.'
        );
      }
      tags = raw.tags.map((tag, idx) =>
        validateStringField(tag, `tags[${idx}]`, { min: 1, max: 40 })
      );
    }

    const source =
      raw.source !== undefined
        ? validateStringField(raw.source, "source", { min: 0, max: 300 })
        : "";

    const canonical = {
      schema: CASE_SCHEMA,
      version: CASE_VERSION,
      id,
      title,
      description,
      studyDesign,
      applicableMeasures,
      labels,
      table,
      interpretation,
      tags,
      source,
    };

    if (raw.locale !== undefined) {
      if (raw.locale !== "en" && raw.locale !== "es") {
        throw new CaseValidationError(
          ERROR_CODES.ERR_INVALID_FIELD,
          "locale",
          'Field "locale" must be "en" or "es".'
        );
      }
      canonical.locale = raw.locale;
    }

    return canonical;
  }

  function createCaseFromTemplate(templateInput) {
    if (!isPlainObject(templateInput)) {
      throw new CaseValidationError(
        ERROR_CODES.ERR_INVALID_FIELD,
        "root",
        "Template input must be a plain object."
      );
    }

    assertNoForbiddenKeys(templateInput, "");

    const candidate = Object.assign({}, templateInput);
    if (!Object.prototype.hasOwnProperty.call(candidate, "schema")) {
      candidate.schema = CASE_SCHEMA;
    }
    if (!Object.prototype.hasOwnProperty.call(candidate, "version")) {
      candidate.version = CASE_VERSION;
    }
    if (!Object.prototype.hasOwnProperty.call(candidate, "description")) {
      candidate.description = "";
    }
    if (!Object.prototype.hasOwnProperty.call(candidate, "tags")) {
      candidate.tags = [];
    }
    if (!Object.prototype.hasOwnProperty.call(candidate, "source")) {
      candidate.source = "";
    }

    return validateCaseObject(candidate);
  }

  const BUILTIN_CASE_DEFINITIONS = [
    {
      id: "cohort-smoking-chd",
      studyDesign: "cohort",
      applicableMeasures: ["RR", "OR"],
      table: { a: 84, b: 916, c: 36, d: 964 },
      tags: ["cohort", "risk-factor", "cardiovascular"],
      en: {
        title: "Cohort: Smoking and Coronary Heart Disease",
        description:
          "Hypothetical 10-year prospective cohort study evaluating coronary heart disease incidence in 1,000 smokers and 1,000 non-smokers.",
        labels: {
          exposureName: "Smoking",
          exposedPositive: "Smoker (+)",
          exposedNegative: "Non-smoker (-)",
          outcomeName: "Coronary heart disease",
          outcomePositive: "Event (+)",
          outcomeNegative: "No event (-)",
        },
        interpretation: {
          summary:
            "In a prospective cohort study, exposed and unexposed participants are followed over time, so both Relative Risk (RR) and Odds Ratio (OR) can be estimated; RR is the primary measure.",
          rrGuidance:
            "RR directly compares cumulative incidence in exposed [a/(a+b) = 8.4%] vs unexposed [c/(c+d) = 3.6%].",
          orGuidance:
            "OR compares the odds of disease between groups; because the event is relatively uncommon (<10%), OR closely approximates RR.",
          caveats:
            "Check that the 95% confidence interval excludes 1.0 and verify expected counts before relying on Pearson Chi².",
        },
        source: "EpiCalc Built-in Example",
      },
      es: {
        title: "Cohorte: Tabaquismo y Enfermedad Coronaria",
        description:
          "Estudio de cohorte prospectiva hipotético a 10 años que evalúa la incidencia de enfermedad coronaria en 1,000 fumadores y 1,000 no fumadores.",
        labels: {
          exposureName: "Tabaquismo",
          exposedPositive: "Fumador (+)",
          exposedNegative: "No fumador (-)",
          outcomeName: "Enfermedad coronaria",
          outcomePositive: "Evento (+)",
          outcomeNegative: "Sin evento (-)",
        },
        interpretation: {
          summary:
            "En un estudio de cohorte prospectivo se sigue a participantes expuestos y no expuestos en el tiempo, por lo que pueden estimarse tanto el Riesgo Relativo (RR) como el Odds Ratio (OR); el RR es la medida principal.",
          rrGuidance:
            "El RR compara directamente la incidencia acumulada en expuestos [a/(a+b) = 8.4%] frente a no expuestos [c/(c+d) = 3.6%].",
          orGuidance:
            "El OR compara los odds del evento entre grupos; dado que el evento es relativamente poco frecuente (<10%), el OR se aproxima al RR.",
          caveats:
            "Verifica que el intervalo de confianza del 95% excluya 1.0 y comprueba las frecuencias esperadas antes de usar Chi² de Pearson.",
        },
        source: "Ejemplo integrado de EpiCalc",
      },
    },
    {
      id: "case-control-foodborne",
      studyDesign: "case-control",
      applicableMeasures: ["OR"],
      table: { a: 45, b: 15, c: 15, d: 45 },
      tags: ["case-control", "outbreak", "odds-ratio"],
      en: {
        title: "Case-Control: Foodborne Outbreak Investigation",
        description:
          "Outbreak investigation comparing 60 confirmed gastroenteritis cases and 60 healthy controls regarding contaminated salad consumption.",
        labels: {
          exposureName: "Contaminated salad",
          exposedPositive: "Ate salad (+)",
          exposedNegative: "Did not eat (-)",
          outcomeName: "Gastroenteritis",
          outcomePositive: "Case (+)",
          outcomeNegative: "Control (-)",
        },
        interpretation: {
          summary:
            "In a case-control study, investigators sample participants by outcome status (cases vs controls), so true incidence and Relative Risk (RR) cannot be calculated; Odds Ratio (OR) is the valid association measure.",
          rrGuidance:
            "RR is not applicable because sampling fixes the number of cases and controls rather than following exposed/unexposed cohorts.",
          orGuidance:
            "OR compares the odds of prior exposure among cases (45/15 = 3.0) vs controls (15/45 = 0.333), yielding OR = 9.000.",
          caveats:
            "Do not interpret the raw RR column from a generic calculator as a population risk ratio when data come from a case-control design.",
        },
        source: "EpiCalc Built-in Example",
      },
      es: {
        title: "Casos y Controles: Brote de Intoxicación Alimentaria",
        description:
          "Investigación de brote que compara 60 casos confirmados de gastroenteritis y 60 controles sanos según el consumo de ensalada contaminada.",
        labels: {
          exposureName: "Ensalada contaminada",
          exposedPositive: "Consumió (+)",
          exposedNegative: "No consumió (-)",
          outcomeName: "Gastroenteritis",
          outcomePositive: "Caso (+)",
          outcomeNegative: "Control (-)",
        },
        interpretation: {
          summary:
            "En un estudio de casos y controles se selecciona a los participantes según el evento (casos vs controles), por lo que no se puede estimar la incidencia ni el Riesgo Relativo (RR); el Odds Ratio (OR) es la medida válida.",
          rrGuidance:
            "El RR no es aplicable porque el muestreo fija los totales de casos y controles en lugar de seguir cohortes expuestas y no expuestas.",
          orGuidance:
            "El OR compara los odds de exposición previa entre casos (45/15 = 3.0) y controles (15/45 = 0.333), dando OR = 9.000.",
          caveats:
            "No interpretes la columna genérica de RR como una razón de riesgos poblacional cuando los datos provienen de un diseño de casos y controles.",
        },
        source: "Ejemplo integrado de EpiCalc",
      },
    },
    {
      id: "rct-vaccine-protection",
      studyDesign: "rct",
      applicableMeasures: ["RR", "OR"],
      table: { a: 12, b: 488, c: 48, d: 452 },
      tags: ["rct", "protective", "vaccine"],
      en: {
        title: "RCT: Preventive Vaccine Efficacy Trial",
        description:
          "Randomized controlled trial of 500 vaccinated vs 500 placebo participants followed for symptomatic infection.",
        labels: {
          exposureName: "Vaccination",
          exposedPositive: "Vaccinated (+)",
          exposedNegative: "Placebo (-)",
          outcomeName: "Symptomatic infection",
          outcomePositive: "Infected (+)",
          outcomeNegative: "Not infected (-)",
        },
        interpretation: {
          summary:
            "In a randomized controlled trial (RCT), incidence is measured prospectively in both arms, making RR the standard measure to quantify vaccine efficacy (VE = 1 - RR).",
          rrGuidance:
            "An RR < 1 indicates a protective effect: RR = 0.250 corresponds to a 75.0% relative risk reduction in the vaccinated arm.",
          orGuidance:
            "OR < 1 similarly reflects lower odds of infection among vaccinated participants and approximates RR because the infection rate is low.",
          caveats:
            "Ensure randomization and follow-up completeness were preserved before attributing causality.",
        },
        source: "EpiCalc Built-in Example",
      },
      es: {
        title: "ECA: Ensayo de Eficacia Vacunal Preventiva",
        description:
          "Ensayo clínico aleatorizado con 500 participantes vacunados y 500 con placebo seguidos por infección sintomática.",
        labels: {
          exposureName: "Vacunación",
          exposedPositive: "Vacunado (+)",
          exposedNegative: "Placebo (-)",
          outcomeName: "Infección sintomática",
          outcomePositive: "Infectado (+)",
          outcomeNegative: "No infectado (-)",
        },
        interpretation: {
          summary:
            "En un ensayo clínico aleatorizado (ECA) se mide la incidencia prospectivamente en ambos brazos, por lo que el RR es la medida estándar para cuantificar la eficacia vacunal (EV = 1 - RR).",
          rrGuidance:
            "Un RR < 1 indica un efecto protector: RR = 0.250 corresponde a una reducción relativa del riesgo del 75.0% en el grupo vacunado.",
          orGuidance:
            "Un OR < 1 refleja igualmente menores odds de infección en vacunados y se aproxima al RR por la baja incidencia del evento.",
          caveats:
            "Confirma que se mantuvieron la aleatorización y el seguimiento completo antes de inferir causalidad.",
        },
        source: "Ejemplo integrado de EpiCalc",
      },
    },
    {
      id: "small-sample-fisher-zero",
      studyDesign: "cohort",
      applicableMeasures: ["RR", "OR"],
      table: { a: 5, b: 0, c: 2, d: 7 },
      tags: ["small-sample", "fisher", "zero-cell"],
      en: {
        title: "Small Cohort: Zero Cell & Fisher's Exact Test",
        description:
          "Small clinical observation (N = 14) evaluating an adverse reaction when one cell has zero observations (b = 0).",
        labels: {
          exposureName: "Drug regimen A",
          exposedPositive: "Regimen A (+)",
          exposedNegative: "Standard (-)",
          outcomeName: "Adverse reaction",
          outcomePositive: "Reaction (+)",
          outcomeNegative: "No reaction (-)",
        },
        interpretation: {
          summary:
            "When cell counts are small or zero, asymptotic Pearson Chi² approximations break down and Haldane-Anscombe (+0.5) smoothing is needed to estimate finite RR and OR.",
          rrGuidance:
            "RR is computed using the Haldane-Anscombe (+0.5) adjustment to avoid division by zero; interpret point estimates with wide uncertainty.",
          orGuidance:
            "OR also uses the +0.5 adjustment per cell (since b = 0 would otherwise yield an infinite OR) and shows a very wide 95% CI.",
          caveats:
            "Prioritize Fisher's Exact Test p-value over Pearson Chi² whenever any expected frequency is below 5.",
        },
        source: "EpiCalc Built-in Example",
      },
      es: {
        title: "Cohorte Pequeña: Celda Cero y Test Exacto de Fisher",
        description:
          "Observación clínica pequeña (N = 14) que evalúa una reacción adversa cuando una celda tiene cero observaciones (b = 0).",
        labels: {
          exposureName: "Fármaco régimen A",
          exposedPositive: "Régimen A (+)",
          exposedNegative: "Estándar (-)",
          outcomeName: "Reacción adversa",
          outcomePositive: "Reacción (+)",
          outcomeNegative: "Sin reacción (-)",
        },
        interpretation: {
          summary:
            "Cuando las frecuencias son pequeñas o hay ceros, la aproximación asintótica de Chi² de Pearson pierde validez y se aplica la corrección de Haldane-Anscombe (+0.5) para obtener RR y OR finitos.",
          rrGuidance:
            "El RR se calcula con ajuste de Haldane-Anscombe (+0.5) para evitar división por cero; interpreta el estimador puntual junto con su amplio IC.",
          orGuidance:
            "El OR también incorpora +0.5 por celda (de lo contrario b = 0 daría un OR infinito) y presenta un IC 95% amplio.",
          caveats:
            "Prioriza el p-valor del Test Exacto de Fisher frente al Chi² de Pearson siempre que alguna frecuencia esperada sea menor a 5.",
        },
        source: "Ejemplo integrado de EpiCalc",
      },
    },
    {
      id: "cross-sectional-hypertension",
      studyDesign: "cross-sectional",
      applicableMeasures: ["RR", "OR"],
      table: { a: 120, b: 80, c: 60, d: 140 },
      tags: ["cross-sectional", "common-outcome", "prevalence"],
      en: {
        title: "Cross-Sectional: High-Sodium Diet & Hypertension",
        description:
          "Cross-sectional survey (N = 400) where hypertension is very common (60% vs 30%), illustrating why OR diverges from PR/RR when outcomes are frequent.",
        labels: {
          exposureName: "High-sodium diet",
          exposedPositive: "High sodium (+)",
          exposedNegative: "Normal sodium (-)",
          outcomeName: "Hypertension",
          outcomePositive: "Hypertensive (+)",
          outcomeNegative: "Normotensive (-)",
        },
        interpretation: {
          summary:
            "In a cross-sectional study, the ratio computed identically to RR is the Prevalence Ratio (PR), while OR is the Prevalence Odds Ratio.",
          rrGuidance:
            "The prevalence ratio (RR field = 2.000) directly compares 60% vs 30% prevalence between exposure groups.",
          orGuidance:
            "Because hypertension is common (>10%), OR (3.500) substantially exceeds PR/RR (2.000) and must not be read as '3.5 times the risk'.",
          caveats:
            "Cross-sectional designs measure exposure and outcome simultaneously and cannot establish temporal sequence.",
        },
        source: "EpiCalc Built-in Example",
      },
      es: {
        title: "Transversal: Dieta Alta en Sodio e Hipertensión",
        description:
          "Encuesta transversal (N = 400) donde la hipertensión es muy frecuente (60% vs 30%), mostrando por qué el OR diverge del RP/RR en eventos frecuentes.",
        labels: {
          exposureName: "Dieta alta en sodio",
          exposedPositive: "Alto sodio (+)",
          exposedNegative: "Sodio normal (-)",
          outcomeName: "Hipertensión",
          outcomePositive: "Hipertenso (+)",
          outcomeNegative: "Normotenso (-)",
        },
        interpretation: {
          summary:
            "En un estudio transversal, la razón calculada de igual forma que el RR representa la Razón de Prevalencias (RP), mientras que el OR es la Razón de Odds de Prevalencia.",
          rrGuidance:
            "La razón de prevalencias (campo RR = 2.000) compara directamente las prevalencias de 60% frente a 30% entre grupos.",
          orGuidance:
            "Al ser un evento frecuente (>10%), el OR (3.500) supera notablemente al RP/RR (2.000) y no debe leerse como '3.5 veces el riesgo'.",
          caveats:
            "Los diseños transversales miden exposición y evento simultáneamente y no establecen secuencia temporal.",
        },
        source: "Ejemplo integrado de EpiCalc",
      },
    },
  ];

  function getBuiltinExamples(locale) {
    const lang = normalizeLocale(locale);
    return BUILTIN_CASE_DEFINITIONS.map((def) => {
      const loc = def[lang] || def.en;
      return createCaseFromTemplate({
        schema: CASE_SCHEMA,
        version: CASE_VERSION,
        id: def.id,
        title: loc.title,
        description: loc.description,
        studyDesign: def.studyDesign,
        applicableMeasures: def.applicableMeasures.slice(),
        labels: Object.assign({}, loc.labels),
        table: Object.assign({}, def.table),
        interpretation: Object.assign({}, loc.interpretation),
        tags: def.tags.slice(),
        source: loc.source,
        locale: lang,
      });
    });
  }

  function exportCaseToJson(caseData) {
    const canonical = createCaseFromTemplate(caseData);
    return JSON.stringify(canonical, null, 2);
  }

  function importCaseFromJson(jsonText) {
    if (typeof jsonText !== "string" || jsonText.trim().length === 0) {
      throw new CaseImportError(
        ERROR_CODES.ERR_EMPTY_JSON,
        "json",
        "JSON input is empty."
      );
    }

    if (jsonText.length > MAX_JSON_BYTES) {
      throw new CaseImportError(
        ERROR_CODES.ERR_JSON_TOO_LARGE,
        "json",
        `JSON input exceeds maximum size of ${MAX_JSON_BYTES} characters.`
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      throw new CaseImportError(
        ERROR_CODES.ERR_MALFORMED_JSON,
        "json",
        `Malformed JSON: ${err && err.message ? err.message : "SyntaxError"}`
      );
    }

    try {
      return validateCaseObject(parsed);
    } catch (err) {
      if (err instanceof CaseValidationError) {
        throw new CaseImportError(err.code, err.field, err.message, err.details);
      }
      throw err;
    }
  }

  function tryImportCaseJson(jsonText) {
    try {
      const caseData = importCaseFromJson(jsonText);
      return { ok: true, caseData };
    } catch (err) {
      return {
        ok: false,
        error: {
          code: err.code || ERROR_CODES.ERR_INVALID_FIELD,
          field: err.field || null,
          messageKey: err.messageKey || "errInvalidField",
          message: err.message || "Invalid case JSON.",
        },
      };
    }
  }

  function buildCaseFromCurrentInputs(input, locale) {
    const lang = normalizeLocale(locale);
    const src = isPlainObject(input) ? input : {};
    const studyDesign =
      typeof src.studyDesign === "string" && STUDY_DESIGNS.includes(src.studyDesign)
        ? src.studyDesign
        : "cohort";

    const defaultMeasures = studyDesign === "case-control" ? ["OR"] : ["RR", "OR"];
    const applicableMeasures = Array.isArray(src.applicableMeasures)
      ? src.applicableMeasures.slice()
      : defaultMeasures;

    const defaults =
      lang === "es"
        ? {
            id: "custom-case",
            title: "Caso personalizado 2×2",
            description: "Caso exportado desde la calculadora EpiCalc 2×2.",
            labels: {
              exposureName: "Exposición",
              exposedPositive: "Expuesto (+)",
              exposedNegative: "Expuesto (-)",
              outcomeName: "Evento",
              outcomePositive: "Evento (+)",
              outcomeNegative: "Evento (-)",
            },
            interpretation: {
              summary:
                "Evaluación de asociación 2×2 entre exposición y evento mediante medidas de efecto y pruebas de significancia.",
              rrGuidance:
                "El Riesgo Relativo (RR) compara el riesgo del evento en expuestos frente a no expuestos cuando la incidencia es estimable.",
              orGuidance:
                "El Odds Ratio (OR) compara los odds del evento entre los grupos expuesto y no expuesto.",
              caveats:
                "Verifica el diseño del estudio, el intervalo de confianza al 95% y las frecuencias esperadas menores a 5.",
            },
            source: "EpiCalc 2x2 Exportación del Usuario",
          }
        : {
            id: "custom-case",
            title: "Custom 2×2 Case",
            description: "Case exported from the EpiCalc 2×2 calculator.",
            labels: {
              exposureName: "Exposure",
              exposedPositive: "Exposed (+)",
              exposedNegative: "Exposed (-)",
              outcomeName: "Outcome",
              outcomePositive: "Outcome (+)",
              outcomeNegative: "Outcome (-)",
            },
            interpretation: {
              summary:
                "2×2 association analysis between exposure and outcome using effect measures and statistical significance tests.",
              rrGuidance:
                "Relative Risk (RR) compares outcome risk in exposed vs unexposed groups when incidence can be estimated.",
              orGuidance:
                "Odds Ratio (OR) compares the odds of the outcome between exposed and unexposed groups.",
              caveats:
                "Verify the study design, 95% confidence interval, and whether any expected cell count is below 5.",
            },
            source: "EpiCalc 2x2 User Export",
          };

    const rawLabels = isPlainObject(src.labels) ? src.labels : {};
    const rawInterp = isPlainObject(src.interpretation) ? src.interpretation : {};

    return createCaseFromTemplate({
      schema: CASE_SCHEMA,
      version: CASE_VERSION,
      id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : defaults.id,
      title:
        typeof src.title === "string" && src.title.trim()
          ? src.title.trim()
          : defaults.title,
      description:
        typeof src.description === "string" ? src.description : defaults.description,
      studyDesign,
      applicableMeasures,
      labels: {
        exposureName: rawLabels.exposureName || defaults.labels.exposureName,
        exposedPositive: rawLabels.exposedPositive || defaults.labels.exposedPositive,
        exposedNegative: rawLabels.exposedNegative || defaults.labels.exposedNegative,
        outcomeName: rawLabels.outcomeName || defaults.labels.outcomeName,
        outcomePositive: rawLabels.outcomePositive || defaults.labels.outcomePositive,
        outcomeNegative: rawLabels.outcomeNegative || defaults.labels.outcomeNegative,
      },
      table: {
        a: src.a,
        b: src.b,
        c: src.c,
        d: src.d,
      },
      interpretation: {
        summary: rawInterp.summary || defaults.interpretation.summary,
        rrGuidance:
          rawInterp.rrGuidance !== undefined
            ? rawInterp.rrGuidance
            : defaults.interpretation.rrGuidance,
        orGuidance:
          rawInterp.orGuidance !== undefined
            ? rawInterp.orGuidance
            : defaults.interpretation.orGuidance,
        caveats:
          rawInterp.caveats !== undefined
            ? rawInterp.caveats
            : defaults.interpretation.caveats,
      },
      tags: Array.isArray(src.tags) ? src.tags.slice() : ["custom"],
      source: typeof src.source === "string" ? src.source : defaults.source,
      locale: lang,
    });
  }

  function classifyDirection(value) {
    if (value > 1.005) return "risk";
    if (value < 0.995) return "protective";
    return "null";
  }

  function formatPValueText(p) {
    return p < 0.0001 ? "< 0.0001" : p.toFixed(4);
  }

  function getDesignLabel(studyDesign, lang) {
    const labels =
      lang === "es"
        ? {
            cohort: "Cohorte",
            "case-control": "Casos y Controles",
            "cross-sectional": "Transversal",
            rct: "Ensayo Clínico Aleatorizado (ECA)",
            other: "Otro diseño",
          }
        : {
            cohort: "Cohort",
            "case-control": "Case-Control",
            "cross-sectional": "Cross-Sectional",
            rct: "Randomized Controlled Trial (RCT)",
            other: "Other design",
          };
    return labels[studyDesign] || labels.other;
  }

  function interpretCaseResults(caseData, statsResult, locale, options) {
    const lang = normalizeLocale(locale || (caseData && caseData.locale));
    const hasCase = isPlainObject(caseData);
    const studyDesign = hasCase && caseData.studyDesign ? caseData.studyDesign : "cohort";
    const applicableMeasures =
      hasCase && Array.isArray(caseData.applicableMeasures)
        ? caseData.applicableMeasures.slice()
        : studyDesign === "case-control"
        ? ["OR"]
        : ["RR", "OR"];

    let stats = statsResult;
    if (!stats && hasCase && caseData.table) {
      const calcFn = resolveCalculateStats(options && options.calculateStatsFn);
      stats = calcFn(
        caseData.table.a,
        caseData.table.b,
        caseData.table.c,
        caseData.table.d
      );
    }
    if (!stats || !stats.rr || !stats.or || !stats.cells) {
      throw new Error("Valid statsResult is required for interpretCaseResults.");
    }

    const designLabel = getDesignLabel(studyDesign, lang);
    const headline = hasCase
      ? `${caseData.title} (${designLabel})`
      : lang === "es"
      ? `Interpretación de resultados (${designLabel})`
      : `Result Interpretation (${designLabel})`;

    const studyContextText =
      hasCase && caseData.interpretation && caseData.interpretation.summary
        ? caseData.interpretation.summary
        : lang === "es"
        ? "Análisis de tabla 2×2: evalúa el tamaño del efecto (RR y OR), la precisión (IC 95%) y la significancia estadística (Chi² o Fisher)."
        : "2×2 table analysis: evaluate effect magnitude (RR and OR), precision (95% CI), and statistical significance (Chi² or Fisher).";

    const rrApplicable =
      applicableMeasures.includes("RR") && studyDesign !== "case-control";
    const rrDir = classifyDirection(stats.rr.value);
    const rrSigByCi = stats.rr.lower > 1 || stats.rr.upper < 1;

    let rrDynamicText;
    if (!rrApplicable) {
      rrDynamicText =
        lang === "es"
          ? "RR no aplicable para el diseño de casos y controles: el muestreo fija los totales de casos y controles, por lo que no puede estimarse la incidencia ni el Riesgo Relativo. Utiliza el Odds Ratio (OR)."
          : "RR is not applicable for a case-control design: sampling fixes case and control totals rather than following exposed/unexposed cohorts, so incidence cannot be estimated. Use Odds Ratio (OR) instead.";
    } else {
      const rrStr = stats.rr.value.toFixed(3);
      const rrCiStr = `${stats.rr.lower.toFixed(3)}–${stats.rr.upper.toFixed(3)}`;
      const pctHigher = ((stats.rr.value - 1) * 100).toFixed(1);
      const pctLower = ((1 - stats.rr.value) * 100).toFixed(1);
      const ratioStr = stats.rr.value.toFixed(2);

      if (lang === "es") {
        const ciPhrase = rrSigByCi
          ? "El IC 95% excluye 1.0 (asociación estadísticamente significativa al 95%)."
          : "El IC 95% incluye 1.0 (compatible con ausencia de asociación al 95%).";
        if (rrDir === "risk") {
          rrDynamicText = `RR = ${rrStr} (IC 95%: ${rrCiStr}): el grupo expuesto presenta ${ratioStr}× el riesgo (${pctHigher}% mayor riesgo) que el grupo no expuesto. ${ciPhrase}`;
        } else if (rrDir === "protective") {
          rrDynamicText = `RR = ${rrStr} (IC 95%: ${rrCiStr}): factor protector, con una reducción relativa del riesgo del ${pctLower}% frente al grupo no expuesto. ${ciPhrase}`;
        } else {
          rrDynamicText = `RR = ${rrStr} (IC 95%: ${rrCiStr}): prácticamente sin diferencia de riesgo entre los grupos expuesto y no expuesto. ${ciPhrase}`;
        }
      } else {
        const ciPhrase = rrSigByCi
          ? "The 95% CI excludes 1.0 (statistically significant at 95% confidence)."
          : "The 95% CI includes 1.0 (compatible with no association at 95% confidence).";
        if (rrDir === "risk") {
          rrDynamicText = `RR = ${rrStr} (95% CI: ${rrCiStr}): the exposed group has ${ratioStr}× the risk (${pctHigher}% higher risk) compared to the unexposed group. ${ciPhrase}`;
        } else if (rrDir === "protective") {
          rrDynamicText = `RR = ${rrStr} (95% CI: ${rrCiStr}): protective association, with a ${pctLower}% lower risk in the exposed group compared to the unexposed group. ${ciPhrase}`;
        } else {
          rrDynamicText = `RR = ${rrStr} (95% CI: ${rrCiStr}): virtually no difference in risk between exposed and unexposed groups. ${ciPhrase}`;
        }
      }
    }

    const rrGuidanceText =
      hasCase && caseData.interpretation && caseData.interpretation.rrGuidance
        ? caseData.interpretation.rrGuidance
        : lang === "es"
        ? "El RR compara directamente la incidencia del evento en expuestos [a/(a+b)] frente a no expuestos [c/(c+d)]."
        : "RR directly compares outcome incidence in exposed [a/(a+b)] vs unexposed [c/(c+d)].";

    const orApplicable = applicableMeasures.includes("OR");
    const orDir = classifyDirection(stats.or.value);
    const orSigByCi = stats.or.lower > 1 || stats.or.upper < 1;
    const divergesFromRr = Boolean(
      rrApplicable &&
        stats.rr.value > 0 &&
        Math.abs(stats.or.value - stats.rr.value) / stats.rr.value > 0.15
    );

    let orDynamicText;
    if (!orApplicable) {
      orDynamicText =
        lang === "es"
          ? "OR no seleccionado como medida principal para este caso."
          : "OR is not selected as a primary measure for this case.";
    } else {
      const orStr = stats.or.value.toFixed(3);
      const orCiStr = `${stats.or.lower.toFixed(3)}–${stats.or.upper.toFixed(3)}`;
      const pctHigher = ((stats.or.value - 1) * 100).toFixed(1);
      const pctLower = ((1 - stats.or.value) * 100).toFixed(1);
      const ratioStr = stats.or.value.toFixed(2);

      if (lang === "es") {
        const ciPhrase = orSigByCi
          ? "El IC 95% excluye 1.0 (asociación estadísticamente significativa al 95%)."
          : "El IC 95% incluye 1.0 (compatible con ausencia de asociación al 95%).";
        if (orDir === "risk") {
          orDynamicText = `OR = ${orStr} (IC 95%: ${orCiStr}): los odds del evento son ${ratioStr}× mayores (${pctHigher}% mayores odds) en el grupo expuesto. ${ciPhrase}`;
        } else if (orDir === "protective") {
          orDynamicText = `OR = ${orStr} (IC 95%: ${orCiStr}): menores odds del evento (${pctLower}% menores odds) en el grupo expuesto. ${ciPhrase}`;
        } else {
          orDynamicText = `OR = ${orStr} (IC 95%: ${orCiStr}): prácticamente sin diferencia en los odds del evento entre grupos. ${ciPhrase}`;
        }
        if (divergesFromRr) {
          orDynamicText +=
            " Nota: dado que el evento es relativamente frecuente, el OR amplifica la magnitud respecto al RR y no debe interpretarse como una razón de riesgos.";
        }
      } else {
        const ciPhrase = orSigByCi
          ? "The 95% CI excludes 1.0 (statistically significant at 95% confidence)."
          : "The 95% CI includes 1.0 (compatible with no association at 95% confidence).";
        if (orDir === "risk") {
          orDynamicText = `OR = ${orStr} (95% CI: ${orCiStr}): the odds of the outcome are ${ratioStr}× higher (${pctHigher}% higher odds) in the exposed group. ${ciPhrase}`;
        } else if (orDir === "protective") {
          orDynamicText = `OR = ${orStr} (95% CI: ${orCiStr}): lower odds of the outcome (${pctLower}% lower odds) in the exposed group. ${ciPhrase}`;
        } else {
          orDynamicText = `OR = ${orStr} (95% CI: ${orCiStr}): virtually no difference in odds between groups. ${ciPhrase}`;
        }
        if (divergesFromRr) {
          orDynamicText +=
            " Note: because the outcome is relatively common, OR exaggerates the magnitude relative to RR and should not be read as a risk ratio.";
        }
      }
    }

    const orGuidanceText =
      hasCase && caseData.interpretation && caseData.interpretation.orGuidance
        ? caseData.interpretation.orGuidance
        : lang === "es"
        ? "El OR compara los odds del evento entre expuestos y no expuestos (a·d / b·c)."
        : "OR compares the odds of the outcome between exposed and unexposed groups (a·d / b·c).";

    const hasLowExpected = Boolean(stats.hasLowExpected);
    const hasHaldaneCorrection = [
      stats.cells.a,
      stats.cells.b,
      stats.cells.c,
      stats.cells.d,
    ].some((v) => v === 0);
    const recommendedTest = hasLowExpected ? "fisher" : "pearson";
    const pValue =
      recommendedTest === "fisher" ? stats.fisher.p : stats.chi2Pearson.p;
    const significant = pValue < 0.05;

    let sigDynamicText;
    const pStr = formatPValueText(pValue);
    const fisherStr = formatPValueText(stats.fisher.p);
    if (lang === "es") {
      if (recommendedTest === "fisher") {
        sigDynamicText = `Test recomendado: Exacto de Fisher (p = ${pStr}) porque al menos una frecuencia esperada es < 5, lo que hace poco fiable al Chi² de Pearson. Resultado ${
          significant ? "estadísticamente significativo (p < 0.05)" : "no significativo (p ≥ 0.05)"
        }.`;
      } else {
        sigDynamicText = `Test recomendado: Chi² de Pearson (p = ${pStr}; Fisher p = ${fisherStr}). Resultado ${
          significant ? "estadísticamente significativo (p < 0.05)" : "no significativo (p ≥ 0.05)"
        }.`;
      }
      if (hasHaldaneCorrection) {
        sigDynamicText +=
          " Se aplicó la corrección de Haldane-Anscombe (+0.5 por celda) debido a al menos una celda con valor 0.";
      }
    } else {
      if (recommendedTest === "fisher") {
        sigDynamicText = `Recommended test: Fisher's Exact Test (p = ${pStr}) because at least one expected count is < 5, making Pearson Chi² unreliable. Result is ${
          significant ? "statistically significant (p < 0.05)" : "not statistically significant (p ≥ 0.05)"
        }.`;
      } else {
        sigDynamicText = `Recommended test: Pearson Chi² (p = ${pStr}; Fisher p = ${fisherStr}). Result is ${
          significant ? "statistically significant (p < 0.05)" : "not statistically significant (p ≥ 0.05)"
        }.`;
      }
      if (hasHaldaneCorrection) {
        sigDynamicText +=
          " Haldane-Anscombe (+0.5 per cell) adjustment was applied due to at least one zero cell.";
      }
    }

    const caveatsText =
      hasCase && caseData.interpretation && caseData.interpretation.caveats
        ? caseData.interpretation.caveats
        : lang === "es"
        ? "Considera posibles factores de confusión, sesgos de selección/información y la relevancia clínica además de la significancia estadística."
        : "Consider potential confounding, selection/information bias, and clinical relevance alongside statistical significance.";

    return {
      locale: lang,
      studyDesign,
      applicableMeasures,
      headline,
      studyContextText,
      rr: {
        applicable: rrApplicable,
        value: stats.rr.value,
        lower: stats.rr.lower,
        upper: stats.rr.upper,
        direction: rrDir,
        significantByCi: rrSigByCi,
        dynamicText: rrDynamicText,
        guidanceText: rrGuidanceText,
      },
      or: {
        applicable: orApplicable,
        value: stats.or.value,
        lower: stats.or.lower,
        upper: stats.or.upper,
        direction: orDir,
        significantByCi: orSigByCi,
        divergesFromRr,
        dynamicText: orDynamicText,
        guidanceText: orGuidanceText,
      },
      significance: {
        recommendedTest,
        pValue,
        significant,
        hasHaldaneCorrection,
        hasLowExpected,
        dynamicText: sigDynamicText,
      },
      caveatsText,
    };
  }

  const api = {
    CASE_SCHEMA,
    CASE_VERSION,
    MAX_JSON_BYTES,
    MAX_TABLE_TOTAL,
    STUDY_DESIGNS,
    ALLOWED_MEASURES,
    ERROR_CODES,
    ERR_EMPTY_JSON: ERROR_CODES.ERR_EMPTY_JSON,
    ERR_JSON_TOO_LARGE: ERROR_CODES.ERR_JSON_TOO_LARGE,
    ERR_MALFORMED_JSON: ERROR_CODES.ERR_MALFORMED_JSON,
    ERR_INVALID_SCHEMA: ERROR_CODES.ERR_INVALID_SCHEMA,
    ERR_UNSUPPORTED_VERSION: ERROR_CODES.ERR_UNSUPPORTED_VERSION,
    ERR_FORBIDDEN_KEY: ERROR_CODES.ERR_FORBIDDEN_KEY,
    ERR_INVALID_FIELD: ERROR_CODES.ERR_INVALID_FIELD,
    ERR_INVALID_MEASURE_FOR_DESIGN: ERROR_CODES.ERR_INVALID_MEASURE_FOR_DESIGN,
    ERR_NON_INTEGER_CELLS: ERROR_CODES.ERR_NON_INTEGER_CELLS,
    ERR_TABLE_TOO_LARGE: ERROR_CODES.ERR_TABLE_TOO_LARGE,
    ERR_MARGINAL_ZERO: ERROR_CODES.ERR_MARGINAL_ZERO,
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
  };

  root.EpiCases = api;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
