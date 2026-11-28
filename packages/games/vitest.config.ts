import { defineConfig } from "vitest/config";

// Each game under ./<game>/ is its own workspace package with its own tests;
// only run the registry's tests here.
export default defineConfig({ test: { include: ["*.test.ts"] } });
