import { cashfreeConfig, cashfreeRequest, templatePrices, json } from "../../server/cashfree.mjs";

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); }
  catch { return json({ error: "A valid JSON request is required." }, 400); }
  const { templateType, ref } = body || {};
  if (!["gift", "love", "wedding"].includes(templateType) || typeof ref !== "string" ||
      !/^[A-Za-z0-9._-]{1,80}$/.test(ref)) {
    return json({ error: "The checkout details are invalid." }, 400);
  }
  let config;
  let origin;
  try {
    config = cashfreeConfig(env);
    const url = new URL(env.CASHFREE_RETURN_ORIGIN);
    if (url.protocol !== "https:" || url.origin !== env.CASHFREE_RETURN_ORIGIN) {
      throw new Error("Cashfree return origin must be an HTTPS origin.");
    }
    origin = url.origin;
  } catch (error) {
    console.error("Cashfree configuration error:", error.message);
    return json({ error: "Payments are not configured yet. Please try again later." }, 503);
  }
  const id = `sc_${crypto.randomUUID().replace(/-/g, "")}`;
  const code = { gift: "u", love: "l", wedding: "w" }[templateType];
  const amount = templatePrices[templateType];
  const returnUrl = `${origin}/?t=${code}&order_id=${id}#purchase`;
  try {
    const order = await cashfreeRequest(config, "/orders", {
      method: "POST",
      headers: { "x-idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({
        order_id: id,
        order_amount: amount,
        order_currency: "INR",
        customer_details: { customer_id: `c${crypto.randomUUID().replace(/-/g, "")}`, customer_phone: "9999999999" },
        order_meta: { return_url: returnUrl, payment_methods: "upi" },
        order_tags: { template: templateType, shop_ref: ref }
      })
    });
    if (order?.order_id !== id || order.order_amount !== amount || order.order_currency !== "INR" ||
        order.order_status !== "ACTIVE" || typeof order.payment_session_id !== "string" ||
        !order.payment_session_id.startsWith("session_")) {
      throw new Error("Cashfree returned an unexpected order.");
    }
    return json({ order_id: id, payment_session_id: order.payment_session_id, mode: config.mode, amount }, 201);
  } catch (error) {
    console.error("Could not create Cashfree order:", error.message);
    return json({ error: "Could not start checkout. Please try again." }, 502);
  }
}
