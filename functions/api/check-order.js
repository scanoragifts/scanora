import { razorpayGet, validOrder, validUpiPayment } from "../../server/payment-verification.mjs";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "A valid JSON request is required." }, 400);
  }
  const orderId = body?.order_id;
  const template = body?.template_type;
  if (typeof orderId !== "string" || !/^order_[A-Za-z0-9]+$/.test(orderId) ||
      !["gift", "wedding"].includes(template)) {
    return json({ error: "The saved checkout details are invalid." }, 400);
  }
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Payments are not configured yet. Please try again later." }, 503);
  }

  try {
    const [order, payments] = await Promise.all([
      razorpayGet(`/orders/${encodeURIComponent(orderId)}`, env),
      razorpayGet(`/orders/${encodeURIComponent(orderId)}/payments`, env)
    ]);
    if (!validOrder(order, orderId, template)) {
      return json({ error: "This payment could not be confirmed. Please contact us if you were charged." }, 409);
    }
    if (!["created", "attempted", "paid"].includes(order.status) ||
        !Array.isArray(payments?.items) || payments.count !== payments.items.length ||
        payments.items.some((payment) => payment?.order_id !== orderId ||
          !["created", "authorized", "captured", "refunded", "failed"].includes(payment.status))) {
      throw new Error("Razorpay returned inconsistent order payment details.");
    }
    if (payments.items.some((payment) => validUpiPayment(payment, orderId))) {
      return json({ state: "paid", order_id: orderId });
    }
    if (order.status === "paid" ||
        payments.items.some((payment) => ["authorized", "captured", "refunded"].includes(payment.status))) {
      return json({ error: "A valid UPI payment could not be confirmed. Please contact us if you were charged." }, 409);
    }
    if (payments.items.some((payment) => payment.status === "created") ||
        (order.status === "attempted" && payments.items.length === 0)) {
      return json({ state: "pending", order_id: orderId });
    }
    return json({ state: "unpaid", order_id: orderId });
  } catch (error) {
    console.error("Could not check the Razorpay order:", error);
    return json({ error: "Payment verification is temporarily unavailable. Please try again shortly." }, 502);
  }
}
