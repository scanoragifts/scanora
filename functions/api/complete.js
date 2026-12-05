const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function equalHex(left, right) {
  if (!/^[\da-f]{64}$/i.test(left) || !/^[\da-f]{64}$/i.test(right)) return false;
  let difference = 0;
  for (let index = 0; index < 64; index++) {
    difference |= left.toLowerCase().charCodeAt(index) ^ right.toLowerCase().charCodeAt(index);
  }
  return difference === 0;
}

async function razorpayGet(path, env) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    headers: {
      Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`
    }
  });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    console.error("Razorpay returned an invalid verification response:", error);
    throw new Error("Payment verification is temporarily unavailable.");
  }
  if (!response.ok) throw new Error("Payment verification is temporarily unavailable.");
  return data;
}

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "A valid JSON request is required." }, 400);
  }

  const orderId = body?.razorpay_order_id;
  const paymentId = body?.razorpay_payment_id;
  const signature = body?.razorpay_signature;
  const template = body?.template_type;
  if ([orderId, paymentId, signature].some((value) =>
    typeof value !== "string" || value.trim().length === 0
  )) {
    return json({ error: "Razorpay order, payment, and signature are required." }, 400);
  }
  if (!/^order_[A-Za-z0-9]+$/.test(orderId) ||
      !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
      !["gift", "bakery", "wedding", "business"].includes(template)) {
    return json({ error: "Payment recovery information is invalid." }, 400);
  }
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json({ error: "Payments are not configured yet. Please try again later." }, 503);
  }

  let expectedSignature;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.RAZORPAY_KEY_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    expectedSignature = hex(await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${orderId}|${paymentId}`)
    ));
  } catch (error) {
    console.error("Could not verify the Razorpay signature:", error);
    return json({ error: "Payment verification is temporarily unavailable." }, 502);
  }
  if (!equalHex(signature, expectedSignature)) {
    return json({ error: "Payment signature is invalid." }, 401);
  }

  let order;
  let payment;
  try {
    [order, payment] = await Promise.all([
      razorpayGet(`/orders/${encodeURIComponent(orderId)}`, env),
      razorpayGet(`/payments/${encodeURIComponent(paymentId)}`, env)
    ]);
  } catch (error) {
    console.error("Could not verify the Razorpay payment:", error);
    return json({ error: error.message }, 502);
  }

  if (order?.id !== orderId || order.amount !== 4900 || order.currency !== "INR" ||
      order.notes?.template !== template) {
    return json({ error: "Payment is not confirmed for this template yet." }, 409);
  }
  if (payment?.id !== paymentId || payment.order_id !== orderId ||
      !["captured", "authorized"].includes(payment.status) ||
      payment.amount !== 4900 || payment.currency !== "INR" ||
      payment.method !== "upi" || payment.amount_refunded !== 0) {
    return json({ error: "A valid UPI payment could not be confirmed." }, 409);
  }

  return json({ verified: true, order_id: orderId });
}
