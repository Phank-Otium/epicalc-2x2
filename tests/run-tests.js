(function (root, jscArgs) {
  "use strict";

  const isNode =
    typeof process !== "undefined" &&
    Boolean(process.versions && process.versions.node);

  const log =
    typeof console !== "undefined" && typeof console.log === "function"
      ? console.log.bind(console)
      : typeof print === "function"
      ? print
      : function () {};

  const logError =
    typeof console !== "undefined" && typeof console.error === "function"
      ? console.error.bind(console)
      : log;

  function formatVal(val) {
    try {
      return JSON.stringify(val);
    } catch (_err) {
      return String(val);
    }
  }

  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
      return false;
    }
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!deepEqual(a[i], b[i])) return false;
      }
      return true;
    }
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
      const k = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }

  const assert = {
    ok(value, message) {
      if (!value) {
        throw new Error(message || `Expected truthy value, got ${formatVal(value)}`);
      }
    },
    strictEqual(actual, expected, message) {
      if (!Object.is(actual, expected)) {
        throw new Error(
          message ||
            `Expected ${formatVal(actual)} to strictly equal ${formatVal(expected)}`
        );
      }
    },
    notStrictEqual(actual, expected, message) {
      if (Object.is(actual, expected)) {
        throw new Error(
          message ||
            `Expected ${formatVal(actual)} not to strictly equal ${formatVal(expected)}`
        );
      }
    },
    deepStrictEqual(actual, expected, message) {
      if (!deepEqual(actual, expected)) {
        throw new Error(
          message ||
            `Expected ${formatVal(actual)} to deep-equal ${formatVal(expected)}`
        );
      }
    },
    closeTo(actual, expected, tolerance, message) {
      const tol = typeof tolerance === "number" ? tolerance : 1e-6;
      if (
        typeof actual !== "number" ||
        Number.isNaN(actual) ||
        Math.abs(actual - expected) > tol
      ) {
        throw new Error(
          message ||
            `Expected ${actual} to be within ${tol} of ${expected}`
        );
      }
    },
    match(str, regex, message) {
      if (typeof str !== "string" || !regex.test(str)) {
        throw new Error(
          message || `Expected ${formatVal(str)} to match ${String(regex)}`
        );
      }
    },
    throws(fn, matcher, message) {
      let threw = false;
      let caught;
      try {
        fn();
      } catch (err) {
        threw = true;
        caught = err;
      }
      if (!threw) {
        throw new Error(message || "Expected function to throw an error, but it did not.");
      }
      if (matcher) {
        if (typeof matcher === "function") {
          if (matcher.prototype instanceof Error || matcher === Error) {
            if (!(caught instanceof matcher)) {
              throw new Error(
                message ||
                  `Expected error instanceof ${matcher.name}, got ${
                    caught && caught.constructor ? caught.constructor.name : typeof caught
                  }`
              );
            }
          } else if (!matcher(caught)) {
            throw new Error(
              message || `Thrown error did not satisfy predicate: ${String(caught)}`
            );
          }
        } else if (matcher instanceof RegExp) {
          const msg = caught && caught.message ? caught.message : String(caught);
          if (!matcher.test(msg)) {
            throw new Error(
              message || `Expected error message "${msg}" to match ${String(matcher)}`
            );
          }
        } else if (typeof matcher === "object") {
          const keys = Object.keys(matcher);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (!caught || caught[k] !== matcher[k]) {
              throw new Error(
                message ||
                  `Expected error.${k} === ${formatVal(matcher[k])}, got ${formatVal(
                    caught && caught[k]
                  )}`
              );
            }
          }
        }
      }
      return caught;
    },
    doesNotThrow(fn, message) {
      try {
        return fn();
      } catch (err) {
        throw new Error(
          message ||
            `Expected function not to throw, but got: ${
              err && err.message ? err.message : String(err)
            }`
        );
      }
    },
  };

  const suiteStack = [];
  const registeredTests = [];

  function describe(name, fn) {
    suiteStack.push(name);
    try {
      fn();
    } finally {
      suiteStack.pop();
    }
  }

  function test(name, fn) {
    const prefix = suiteStack.length > 0 ? `${suiteStack.join(" > ")} > ` : "";
    registeredTests.push({ name: prefix + name, fn });
  }

  root.__EPI_TEST__ = {
    describe,
    it: test,
    test,
    assert,
    isNode,
  };

  const cliFiles = isNode
    ? process.argv.slice(2)
    : jscArgs
    ? Array.from(jscArgs)
    : [];

  if (cliFiles.length === 0) {
    throw new Error("Usage: run-tests.js <test-file-1> [test-file-2 ...]");
  }

  if (isNode) {
    const path = require("path");
    for (let i = 0; i < cliFiles.length; i++) {
      require(path.resolve(cliFiles[i]));
    }
  } else {
    if (typeof load !== "function") {
      throw new Error("Neither Node require() nor jsc load() is available.");
    }
    for (let i = 0; i < cliFiles.length; i++) {
      load(cliFiles[i]);
    }
  }

  if (registeredTests.length === 0) {
    throw new Error("No tests were registered.");
  }

  let passed = 0;
  let failed = 0;
  const failures = [];

  for (let i = 0; i < registeredTests.length; i++) {
    const t = registeredTests[i];
    try {
      t.fn();
      passed++;
      log(`PASS ${t.name}`);
    } catch (err) {
      failed++;
      failures.push({ name: t.name, err });
      logError(`FAIL ${t.name}: ${err && err.message ? err.message : String(err)}`);
    }
  }

  log(`\nTest summary: ${passed} passed, ${failed} failed, ${registeredTests.length} total`);

  if (failed > 0) {
    const first = failures[0];
    throw new Error(
      `${failed} test(s) failed. First failure: ${first.name} - ${
        first.err && first.err.message ? first.err.message : String(first.err)
      }`
    );
  }
})(
  typeof globalThis !== "undefined" ? globalThis : this,
  typeof arguments !== "undefined" ? arguments : undefined
);
