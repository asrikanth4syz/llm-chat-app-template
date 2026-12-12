import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    // Only SmartPantry's own suites run in the Workers pool. Scope to test/** so
    // the Employee Portal's node:test file (employee-portal/test/*.test.ts, run by
    // its own `node --test` pipeline) is never swept into this Worker runtime,
    // where its TS-strip imports would fail. Keep all SmartPantry tests under test/.
    include: ["test/**/*.{test,spec}.ts"],
    // Integration suites make many sequential HTTP round-trips per test against a
    // single shared worker runtime; deep into a full run the default 5s ceiling is
    // too tight (a timeout mid-test also corrupts the pool's isolated-storage stack).
    testTimeout: 30000,
    hookTimeout: 60000,
    // The Workers pool occasionally throws a workerd-internal "RangeError: Maximum
    // call stack size exceeded" from value marshalling ("Uncaught (in promise)")
    // that lands on whatever request coincides with it — a runtime/harness crash,
    // not an assertion failure. With a single shared worker it poisoned the one
    // isolate and cascaded into every file that ran afterwards (and retry re-ran in
    // the same dead isolate, so it could not recover). Running each test file in its
    // own worker isolate (singleWorker: false) contains such a crash to that one file,
    // and retry then re-runs it in a fresh isolate. Storage isolation is governed by
    // isolatedStorage (on by default), independent of this, so per-test rollback is
    // unchanged. A genuinely broken test still fails every attempt.
    retry: 2,
    poolOptions: {
      workers: {
        // One isolate per test file so a workerd marshalling crash cannot cascade.
        singleWorker: false,
        // Test-only config: mirrors wrangler.jsonc but omits the Workers AI
        // binding, which the pool would otherwise provision via a remote proxy
        // that needs an interactive login (breaking offline/CI test runs).
        wrangler: { configPath: "./wrangler.test.jsonc" },
        // Test-only R2 bucket so the document-storage R2 path is exercised
        // (production wrangler.jsonc keeps the binding commented until provisioned).
        miniflare: { r2Buckets: ["DOCS"] },
      },
    },
  },
});
