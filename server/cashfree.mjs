export { templatePrices } from "../templates/shared/pricing.mjs";

export function cashfreeConfig(env) {
  if (!env.CASHFREE_CLIENT_ID || !env.CASHFREE_CLIENT_SECRET ||
      !["sandbox", "production"].includes(env.CASHFREE_ENV)) {
    throw new Error("Cashfree payments are not configured.");
  }
  return {
    base: env.CASHFREE_ENV === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg",
    mode: env.CASHFREE_ENV,
    headers: {
      "x-api-version": "2025-01-01",
      "x-client-id": env.CASHFREE_CLIENT_ID,
      "x-client-secret": env.CASHFREE_CLIENT_SECRET,
      "Content-Type": "application/json",
      Accept: "application/json"
    }
  };
}

export async function cashfreeRequest(config, path, options = {}) {
  const response = await fetch(`${config.base}${path}`, {
    ...options,
    headers: { ...config.headers, ...options.headers },
    signal: AbortSignal.timeout(12000)
  });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    console.error("Cashfree returned invalid JSON:", error);
    throw new Error("Payment service is temporarily unavailable.");
  }
  if (!response.ok) {
    console.error("Cashfree request failed:", response.status, typeof data?.code === "string" ? data.code : "");
    throw new Error("Payment service is temporarily unavailable.");
  }
  return data;
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
