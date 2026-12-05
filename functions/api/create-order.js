const allowedTemplates = new Set(["gift", "bakery", "wedding", "business"]);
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

  const template = body?.templateType;
  const ref = body?.ref || "direct";
  if (!allowedTemplates.has(template) || typeof ref !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(ref)) {
    return json({ error: "The selected template or shop referral code is invalid." }, 400);
  }
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Payments are not configured yet. Please try again later." }, 503);
  }

  let response;
  try {
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: 4900,
        currency: "INR",
        notes: { shop_ref: ref, template }
      })
    });
  } catch (error) {
    console.error("Razorpay order creation request failed:", error);
    return json({ error: "Could not create a payment order. Please try again." }, 502);
  }

  let order;
  try {
    order = await response.json();
  } catch (error) {
    console.error("Razorpay returned an invalid order response:", error);
    return json({ error: "Could not create a payment order. Please try again." }, 502);
  }
  if (!response.ok || !/^order_[A-Za-z0-9]+$/.test(order?.id || "") ||
      order.amount !== 4900 || order.currency !== "INR") {
    console.error("Razorpay rejected or returned an unexpected order:", response.status);
    return json({ error: "Could not create a payment order. Please try again." }, 502);
  }
  return json({ order_id: order.id, key_id: env.RAZORPAY_KEY_ID }, 201);
}
