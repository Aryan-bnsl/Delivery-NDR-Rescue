import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://ndr:ndr@localhost:5432/ndr_test",
      DEMO_MODE: "true", EVAL_API_ENABLED: "true", EVAL_CONTRACT:"legacy-v1", AGENT_NOW: "2026-12-28T04:00:00Z", LLM_PROVIDER: "none",
      APP_SECRET: "test-secret", TMS_API_KEY: "", TMS_TENANT_ID: "",
    },
  },
});
