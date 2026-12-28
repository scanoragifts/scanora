import { cashfreeConfig, cashfreeRequest, templatePrices, json } from "../../server/cashfree.mjs";

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); }
  catch { return json({ error: "A valid JSON request is required." }, 400); }
  const { order_id: id, template_type: template } = body || {};
  if (typeof id !== "string" || !/^sc_[a-f0-9]{32}$/.test(id) || !["gift", "love", "wedding"].includes(template)) {
    return json({ error: "The saved checkout details are invalid." }, 400);
  }
  let config;
  try { config = cashfreeConfig(env); }
  catch { return json({ error: "Payments are not configured yet. Please try again later." }, 503); }
  try {
    const [order, payments] = await Promise.all([
      cashfreeRequest(config, `/orders/${id}`),
      cashfreeRequest(config, `/orders/${id}/payments`)
    ]);
    if (order?.order_id !== id || ![1, 19, 49, ...(template === "wedding" ? [99] : [39]), templatePrices[template]].includes(order.order_amount) || order.order_currency !== "INR" ||
        order.order_tags?.template !== template || !Array.isArray(payments) ||
        !["ACTIVE", "PAID", "EXPIRED", "TERMINATED", "TERMINATION_REQUESTED"].includes(order.order_status) ||
        payments.some((payment) => payment?.order_id !== id ||
          !["SUCCESS", "NOT_ATTEMPTED", "FAILED", "USER_DROPPED", "VOID", "CANCELLED", "PENDING"].includes(payment.payment_status))) {
      throw new Error("Cashfree returned inconsistent order details.");
    }
    const success = payments.find((payment) => payment.payment_status === "SUCCESS" &&
      payment.is_captured === true && payment.payment_group === "upi" &&
      payment.order_amount === order.order_amount && payment.payment_amount === order.order_amount &&
      payment.order_currency === "INR" && payment.payment_currency === "INR");
    if (order.order_status === "PAID" && success) {
      const refunds = await cashfreeRequest(config, `/orders/${id}/refunds`);
      if (!Array.isArray(refunds)) throw new Error("Cashfree returned invalid refund details.");
      if (refunds.some((refund) => refund.order_id !== id ||
          !["CANCELLED", "REJECTED"].includes(refund.refund_status))) {
        return json({ error: "This payment requires assistance. Please contact us." }, 409);
      }
      return json({ state: "paid", order_id: id });
    }
    if (payments.some((payment) => payment.payment_status === "SUCCESS") || order.order_status === "PAID") {
      return json({ state: "pending", order_id: id });
    }
    if (payments.some((payment) => ["PENDING", "NOT_ATTEMPTED"].includes(payment.payment_status)) ||
        order.order_status === "TERMINATION_REQUESTED") {
      return json({ state: "pending", order_id: id });
    }
    return json({ state: order.order_status === "ACTIVE" ? "unpaid" : "expired", order_id: id });
  } catch (error) {
    console.error("Could not check the Cashfree order:", error.message);
    return json({ error: "Payment verification is temporarily unavailable. Please try again shortly." }, 502);
  }
}
