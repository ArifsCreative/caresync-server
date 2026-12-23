import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

// https://developer.sslcommerz.com/doc/v4/
const GATEWAY =
  env.SSLCOMMERZ_IS_LIVE === "true" ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
const TIMEOUT_MS = 15_000;
const UNREACHABLE = "The payment service is not answering. Please try again in a minute.";

function getStore() {
  const { SSLCOMMERZ_STORE_ID: id, SSLCOMMERZ_STORE_PASSWORD: password } = env;
  return id && password ? { store_id: id, store_passwd: password } : null;
}

export function assertPaymentsReady(): void {
  if (!getStore()) throw new AppError(503, "Online payment is not set up yet. Please try again later.");
}

function requireStore() {
  const store = getStore();
  if (!store) throw new AppError(503, "Online payment is not set up yet. Please try again later.");
  return store;
}

/** The address of some calls contains the store password, so an error never repeats it. */
async function callGateway(path: string, init?: RequestInit): Promise<unknown> {
  try {
    const response = await fetch(GATEWAY + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return await response.json();
    console.error(`SSLCommerz answered ${response.status}.`);
  } catch (error) {
    console.error(`SSLCommerz could not be reached: ${error instanceof Error ? error.name : "unknown reason"}.`);
  }
  throw new AppError(503, UNREACHABLE);
}

const sessionSchema = z.object({
  status: z.string(),
  failedreason: z.string().nullish(),
  GatewayPageURL: z.string().nullish(),
});

function isGatewayPage(address: string) {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" && (hostname === "sslcommerz.com" || hostname.endsWith(".sslcommerz.com"));
}

interface CheckoutDetails {
  transactionId: string;
  amount: number;
  city: string;
  customer: { name: string; email: string; phone: string };
}

/** Opens a payment session and returns the SSLCommerz page where the patient pays. */
export async function openCheckout({ transactionId, amount, city, customer }: CheckoutDetails): Promise<string> {
  const callback = `${env.CLIENT_ORIGIN}/api/payments/callback`;
  const form = new URLSearchParams({
    ...requireStore(),
    total_amount: amount.toFixed(2),
    currency: "BDT",
    tran_id: transactionId,
    success_url: `${callback}/success`,
    fail_url: `${callback}/fail`,
    cancel_url: `${callback}/cancel`,
    ipn_url: `${callback}/ipn`,
    // Says nothing about the doctor, the department or the symptoms.
    product_name: "Consultation",
    product_category: "Healthcare",
    product_profile: "non-physical-goods",
    shipping_method: "NO",
    num_of_item: "1",
    cus_name: customer.name.slice(0, 50),
    cus_email: customer.email.slice(0, 50),
    cus_phone: customer.phone,
    cus_add1: city,
    cus_city: city,
    cus_postcode: "1000",
    cus_country: "Bangladesh",
  });

  const session = sessionSchema.safeParse(await callGateway("/gwprocess/v4/api.php", { method: "POST", body: form }));
  const address = session.data?.GatewayPageURL ?? "";
  if (session.data?.status !== "SUCCESS" || !isGatewayPage(address)) {
    console.error(`SSLCommerz refused the session: ${session.data?.failedreason || "no reason given"}.`);
    throw new AppError(502, "The payment page could not open. Please try again in a minute.");
  }
  return address;
}

const transactionSchema = z.object({
  status: z.string(),
  tran_id: z.string(),
  val_id: z.string().nullish(),
  amount: z.coerce.number(),
  currency_type: z.string().nullish(),
  currency: z.string().nullish(),
  bank_tran_id: z.string().nullish(),
  card_type: z.string().nullish(),
  risk_level: z.coerce.string().nullish(),
});

export interface VerifiedPayment {
  validationId?: string;
  bankTransactionId?: string;
  method?: string;
  risky: boolean;
}

/** Accepts a record only if it is a finished payment for exactly this transaction, amount and currency. */
function toVerified(record: unknown, transactionId: string, amount: number): VerifiedPayment | null {
  const { data } = transactionSchema.safeParse(record);
  if (!data || !["VALID", "VALIDATED"].includes(data.status)) return null;
  if (data.tran_id !== transactionId || data.amount !== amount) return null;
  if ((data.currency_type || data.currency) !== "BDT") return null;
  return {
    validationId: data.val_id ?? undefined,
    bankTransactionId: data.bank_tran_id ?? undefined,
    method: data.card_type ?? undefined,
    risky: data.risk_level === "1",
  };
}

/** Asks SSLCommerz itself whether a transaction is paid. Returns null when it is not. */
export async function verifyPayment(
  transactionId: string,
  amount: number,
  validationId?: string,
): Promise<VerifiedPayment | null> {
  const store = requireStore();
  if (validationId) {
    const query = new URLSearchParams({ val_id: validationId, ...store, format: "json" });
    return toVerified(await callGateway(`/validator/api/validationserverAPI.php?${query}`), transactionId, amount);
  }

  // Used when the patient closed the page before SSLCommerz sent them back.
  const query = new URLSearchParams({ tran_id: transactionId, ...store, format: "json" });
  const answer = await callGateway(`/validator/api/merchantTransIDvalidationAPI.php?${query}`);
  const records = z.object({ element: z.array(z.unknown()) }).safeParse(answer).data?.element ?? [];
  return records.map((record) => toVerified(record, transactionId, amount)).find((record) => record !== null) ?? null;
}
