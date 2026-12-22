import { existsSync } from "node:fs";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_ORIGIN: z.url("must be a full address, such as http://localhost:3000"),
  MONGODB_URI: z
    .string("is missing")
    .regex(/^mongodb(\+srv)?:\/\//, "must start with mongodb+srv:// or mongodb://")
    .refine((uri) => !/[<>]/.test(uri), "still contains < or >. Replace <db_password> with your real password"),
  MONGODB_DB: z.string().min(1).default("caresync"),
});

export type Env = z.infer<typeof envSchema>;

/** Checks the settings and reports every problem by name, without printing any value. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")} ${issue.message}`);
  throw new Error(`Some settings are missing or wrong. Check your .env file:\n${problems.join("\n")}`);
}

// Locally the settings come from .env. On Vercel they are already in process.env.
if (process.env.NODE_ENV !== "test" && existsSync(".env")) process.loadEnvFile(".env");

export const env = parseEnv(process.env);
