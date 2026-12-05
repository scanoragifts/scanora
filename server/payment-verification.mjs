export async function razorpayGet(path, env) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    headers: {
      Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`
    },
    signal: AbortSignal.timeout(12000)
  });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    console.error("Razorpay returned an invalid verification response:", error);
    throw new Error("Payment verification is temporarily unavailable.");
  }
  if (!response.ok) {
    console.error("Razorpay verification request failed:", response.status);
    throw new Error("Payment verification is temporarily unavailable.");
  }
  return data;
}

export function validOrder(order, orderId, template) {
  return order?.id === orderId && order.amount === 4900 && order.currency === "INR" &&
    order.notes?.template === template;
}

export function validUpiPayment(payment, orderId) {
  return typeof payment?.id === "string" && /^pay_[A-Za-z0-9]+$/.test(payment.id) &&
    payment.order_id === orderId && ["captured", "authorized"].includes(payment.status) &&
    payment.amount === 4900 && payment.currency === "INR" &&
    payment.method === "upi" && payment.amount_refunded === 0;
}
