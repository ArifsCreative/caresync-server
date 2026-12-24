import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";
import type { ImageType } from "../../utils/image-type.js";

// https://api.imgbb.com
const UPLOAD_URL = "https://api.imgbb.com/1/upload";
const NOT_WORKING = "The photo service is not answering. Please try again in a minute.";

const replySchema = z.object({
  data: z.object({ url: z.url({ protocol: /^https$/, hostname: /^([a-z0-9-]+\.)*ibb\.co$/ }) }),
});

/** Stores a photo on ImgBB and returns its public address. */
export async function uploadToImgbb(photo: Buffer, type: ImageType): Promise<string> {
  if (!env.IMGBB_API_KEY) throw new AppError(503, "Photo uploads are not set up yet. Please try again later.");

  const form = new FormData();
  // In the form and not in the address, because addresses end up in logs.
  form.set("key", env.IMGBB_API_KEY);
  // A fixed name, so the public link says nothing about the person.
  form.set("image", new Blob([new Uint8Array(photo)], { type }), "photo");

  let response: Response;
  try {
    response = await fetch(UPLOAD_URL, { method: "POST", body: form, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    console.error(`ImgBB could not be reached: ${error instanceof Error ? error.name : "unknown reason"}.`);
    throw new AppError(503, NOT_WORKING);
  }
  const reply = replySchema.safeParse(await response.json().catch(() => null));
  if (!response.ok || !reply.success) {
    console.error(`ImgBB answered ${response.status}. Check IMGBB_API_KEY.`);
    throw new AppError(503, NOT_WORKING);
  }
  return reply.data.data.url;
}
