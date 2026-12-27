import { z } from "zod";

const flag = z.string().optional().transform((v) => v === "true");

const schema = z.object({
  DATABASE_URL: z.string().default("postgres://ndr:ndr@localhost:5432/ndr"),
  TMS_BASE_URL: z.string().url().default("https://d2fx6o52qv8n2b.cloudfront.net"),
  TMS_TENANT_ID: z.string().default(""),
  TMS_API_KEY: z.string().default(""),
  DEMO_MODE: flag,
  EVAL_API_ENABLED: flag,
  ADMIN_PASSWORD: z.string().default(""),
  CRON_SECRET: z.string().default(""),
  WEBHOOK_SECRET: z.string().default(""),
  APP_SECRET: z.string().default(""),
  APP_URL: z.string().default(""),
  LLM_PROVIDER: z.enum(["none", "anthropic", "openai"]).default("none"),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default(""),
  LLM_BASE_URL: z.string().default(""),
  LLM_ALLOW_SYNTHETIC_TEXT: flag,
  EVAL_REQUIRE_KEY: flag,
  LLM_COST_INPUT_INR_PER_MTOK: z.coerce.number().default(0),
  LLM_COST_OUTPUT_INR_PER_MTOK: z.coerce.number().default(0),
  MESSAGE_COST_INR: z.coerce.number().default(0.8),
  REMINDER_AFTER_MINUTES: z.coerce.number().default(30),
  AGENT_NOW: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

/** Read on every call so tests can change process.env. Server-side only. */
export function env(): Env {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
  return schema.parse(clean);
}

export function now(): Date {
  const fixed = env().AGENT_NOW;
  return fixed ? new Date(fixed) : new Date();
}
