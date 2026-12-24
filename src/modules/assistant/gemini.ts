import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";
import type { ChatMessage } from "./assistant.schema.js";

// https://ai.google.dev/api/generate-content
const API = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 25_000;

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }).optional(),
      }),
    )
    .optional(),
});

interface Question {
  instructions: string;
  messages: ChatMessage[];
  /** The JSON shape the answer must have. */
  schema: object;
}

/** Returns the parsed JSON answer, or null when Gemini declined to answer or answered with something else. */
export async function askGemini({ instructions, messages, schema }: Question): Promise<unknown> {
  if (!env.GEMINI_API_KEY) throw new AppError(503, "The AI assistant is not set up yet. Please try again later.");

  let response: Response;
  try {
    response = await fetch(`${API}/${env.GEMINI_MODEL}:generateContent`, {
      method: "POST",
      // In a header, because addresses end up in logs.
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: messages.map(({ role, text }) => ({
          role: role === "assistant" ? "model" : "user",
          parts: [{ text }],
        })),
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          maxOutputTokens: 2048,
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    console.error(`Gemini could not be reached: ${error instanceof Error ? error.name : "unknown reason"}.`);
    throw new AppError(503, "The assistant is not answering. Please try again in a minute.");
  }

  if (response.status === 429) {
    throw new AppError(503, "The assistant is very busy right now. Please try again in a few minutes.");
  }
  if (!response.ok) {
    // Only the number. The full answer could repeat the patient's words.
    console.error(`Gemini answered ${response.status}. Check GEMINI_API_KEY and GEMINI_MODEL.`);
    throw new AppError(503, "The assistant is not answering. Please try again in a minute.");
  }

  const answer = responseSchema.safeParse(await response.json().catch(() => null)).data?.candidates?.[0];
  if (answer?.finishReason && answer.finishReason !== "STOP") return null;
  const text = answer?.content?.parts.map((part) => (part.thought ? "" : (part.text ?? ""))).join("") ?? "";
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
