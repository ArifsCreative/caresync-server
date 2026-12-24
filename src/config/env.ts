import { existsSync } from "node:fs";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_ORIGIN: z
    .url("must be a full address, such as http://localhost:3000")
    .transform((address) => new URL(address).origin),
  MONGODB_URI: z
    .string("is missing")
    .regex(/^mongodb(\+srv)?:\/\//, "must start with mongodb+srv:// or mongodb://")
    .refine((uri) => !/[<>]/.test(uri), "still contains < or >. Replace <db_password> with your real password"),
  MONGODB_DB: z.string().min(1).default("caresync"),
  JWT_SECRET: z.string("is missing. Run: npm run env:update").min(32, "is too short. Run: npm run env:update"),
  // Optional, so the server also runs before Google login is set up.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  // Optional, so the server also runs before the payment store is set up.
  SSLCOMMERZ_STORE_ID: z.string().trim().optional(),
  SSLCOMMERZ_STORE_PASSWORD: z.string().trim().optional(),
  SSLCOMMERZ_IS_LIVE: z.enum(["true", "false"], "must be true or false").default("false"),
  // Optional, so the server also runs before the AI assistant is set up.
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z
    .string()
    .regex(/^[\w.-]+$/, "must be a model name, such as gemini-3.5-flash-lite")
    .default("gemini-3.5-flash-lite"),
  // Optional, so the server also runs before photo uploads are set up.
  IMGBB_API_KEY: z.string().trim().optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Checks the settings and reports every problem by name, without printing any value. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  // A line such as "JWT_SECRET=" with nothing after it counts as missing.
  const filled = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = envSchema.safeParse(filled);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")} ${issue.message}`);
  throw new Error(`Some settings are missing or wrong. Check .env, or Environment Variables on Vercel:\n${problems.join("\n")}`);
}

// Locally the settings come from .env. On Vercel they are already in process.env.
if (process.env.NODE_ENV !== "test" && existsSync(".env")) process.loadEnvFile(".env");

export const env = parseEnv(process.env);
