"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const secret = "pages-test-secret";

async function loadFunction(name) {
  const filename = path.join(__dirname, "..", "functions", "api", name);
  return import(pathToFileURL(filename).href);
}

function request(body) {
  return new Request("https://scanora.test/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("Pages order function creates a fixed INR order with referral and template notes", async () => {
  const { onRequestPost } = await loadFunction("create-order.js");
  const templates = ["gift", "wedding"];
  const orders = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (requestUrl, requestOptions) => {
    assert.equal(requestUrl, "https://api.razorpay.com/v1/orders");
    assert.match(requestOptions.headers.Authorization, /^Basic /);
    const body = JSON.parse(requestOptions.body);
    orders.push(body);
    return new Response(JSON.stringify({
      id: `order_${body.notes.template}`,
      amount: body.amount,
      currency: body.currency
    }), { status: 200 });
  };
  try {
    for (const template of templates) {
      const response = await onRequestPost({
        request: request({ ref: "SHOP101", templateType: template }),
        env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
      });
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { order_id: `order_${template}`, key_id: "rzp_test_id" });
    }
    assert.deepEqual(orders, templates.map((template) => ({
      amount: 4900,
      currency: "INR",
      notes: { shop_ref: "SHOP101", template }
    })));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Pages order function rejects invalid templates and referral codes before calling Razorpay", async () => {
  const { onRequestPost } = await loadFunction("create-order.js");
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Razorpay must not be called for invalid input.");
  };
  try {
    const response = await onRequestPost({
      request: request({ ref: "bad/ref", templateType: "unknown" }),
      env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
    });
    assert.equal(response.status, 400);
    for (const template of ["business", "visiting-card", "bakery"]) {
      const removed = await onRequestPost({
        request: request({ ref: "SHOP101", templateType: template }),
        env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
      });
      assert.equal(removed.status, 400);
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Pages completion requires signed payment fields before contacting Razorpay", async () => {
  const { onRequestPost } = await loadFunction("complete.js");
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Razorpay must not be called for incomplete or invalid signatures.");
  };
  try {
    for (const template of ["business", "visiting-card", "bakery"]) {
      const removed = await onRequestPost({
        request: request({
          razorpay_order_id: "order_test123",
          razorpay_payment_id: "pay_test123",
          razorpay_signature: "a".repeat(64),
          template_type: template
        }),
        env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
      });
      assert.equal(removed.status, 400);
    }
    for (const missing of ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"]) {
      const body = {
        razorpay_order_id: "order_test123",
        razorpay_payment_id: "pay_test123",
        razorpay_signature: "a".repeat(64),
        template_type: "gift"
      };
      delete body[missing];
      const response = await onRequestPost({
        request: request(body),
        env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
      });
      assert.equal(response.status, 400, `${missing} must be required`);
    }

    for (const field of ["razorpay_order_id", "razorpay_payment_id", "razorpay_signature"]) {
      for (const value of ["", "   ", 42, null]) {
        const response = await onRequestPost({
          request: request({
            razorpay_order_id: "order_test123",
            razorpay_payment_id: "pay_test123",
            razorpay_signature: "a".repeat(64),
            template_type: "gift",
            [field]: value
          }),
          env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
        });
        assert.equal(response.status, 400, `${field} must be a non-empty string`);
      }
    }

    const invalidSignature = await onRequestPost({
      request: request({
        razorpay_order_id: "order_test123",
        razorpay_payment_id: "pay_test123",
        razorpay_signature: "0".repeat(64),
        template_type: "gift"
      }),
      env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
    });
    assert.equal(invalidSignature.status, 401);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Pages completion verifies a signed UPI payment and rejects invalid payment details", async () => {
  const { onRequestPost } = await loadFunction("complete.js");
  const orderId = "order_test123";
  const paymentId = "pay_test123";
  const signature = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const previousFetch = globalThis.fetch;

  async function completeWithPayment(paymentOverrides = {}) {
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push(url);
      assert.match(options.headers.Authorization, /^Basic /);
      const data = url.endsWith(`/payments/${paymentId}`)
        ? {
          id: paymentId,
          order_id: orderId,
          status: "captured",
          amount: 4900,
          currency: "INR",
          amount_refunded: 0,
          method: "upi",
          ...paymentOverrides
        }
        : {
          id: orderId,
          status: "paid",
          amount: 4900,
          currency: "INR",
          notes: { template: "gift" }
        };
      return new Response(JSON.stringify(data), { status: 200 });
    };
    const response = await onRequestPost({
      request: request({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
        template_type: "gift"
      }),
      env: { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret }
    });

    assert.deepEqual(calls.sort(), [
      `https://api.razorpay.com/v1/orders/${orderId}`,
      `https://api.razorpay.com/v1/payments/${paymentId}`
    ].sort());
    return response;
  }

  try {
    const accepted = await completeWithPayment();
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { verified: true, order_id: orderId });
    assert.equal((await completeWithPayment({ status: "authorized" })).status, 200);
    assert.equal((await completeWithPayment({ method: "card" })).status, 409);
    assert.equal((await completeWithPayment({ status: "failed" })).status, 409);
    assert.equal((await completeWithPayment({ amount: 4901 })).status, 409);
    assert.equal((await completeWithPayment({ currency: "USD" })).status, 409);
    assert.equal((await completeWithPayment({ order_id: "order_other" })).status, 409);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Pages automatic order checks verify payments without exposing provider details", async () => {
  const { onRequestPost } = await loadFunction("check-order.js");
  const previousFetch = globalThis.fetch;
  const env = { RAZORPAY_KEY_ID: "rzp_test_id", RAZORPAY_KEY_SECRET: secret };
  async function check({ payment = {}, order = {}, items, providerStatus = 200, template = "gift" } = {}) {
    globalThis.fetch = async (url, options) => {
      assert.match(options.headers.Authorization, /^Basic /);
      assert.ok(options.signal);
      const payments = items || [{
        id: "pay_test123", order_id: "order_test123", status: "captured",
        amount: 4900, currency: "INR", method: "upi", amount_refunded: 0,
        email: "customer@example.test", contact: "919876543210", ...payment
      }];
      const data = url.endsWith("/payments")
        ? { count: payments.length, items: payments }
        : { id: "order_test123", amount: 4900, currency: "INR", status: "paid",
          notes: { template }, ...order };
      return new Response(JSON.stringify(data), { status: providerStatus });
    };
    return onRequestPost({ request: request({ order_id: "order_test123", template_type: template }), env });
  }
  try {
    for (const template of ["gift", "wedding"]) {
      for (const status of ["captured", "authorized"]) {
        const response = await check({ template, payment: { status } });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("Cache-Control"), "no-store");
        assert.deepEqual(await response.json(), { state: "paid", order_id: "order_test123" });
      }
    }
    for (const payment of [
      { amount: 4901 }, { currency: "USD" }, { method: "card" },
      { amount_refunded: 100 }, { status: "refunded" }, { id: "invalid" }
    ]) {
      assert.equal((await check({ payment })).status, 409);
    }
    for (const order of [
      { id: "order_other" }, { amount: 3900 }, { currency: "USD" }, { notes: { template: "wedding" } }
    ]) {
      assert.equal((await check({ order })).status, 409);
    }
    assert.equal((await check({ payment: { order_id: "order_other" } })).status, 502);
    assert.equal((await check({ providerStatus: 503 })).status, 502);
    assert.equal((await check({ order: { status: "unknown" } })).status, 502);
    for (const [options, state] of [
      [{ items: [], order: { status: "created" } }, "unpaid"],
      [{ payment: { status: "failed" }, order: { status: "attempted" } }, "unpaid"],
      [{ items: [], order: { status: "attempted" } }, "pending"],
      [{ payment: { status: "created" }, order: { status: "attempted" } }, "pending"]
    ]) {
      const response = await check(options);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { state, order_id: "order_test123" });
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("Pages automatic order checks reject invalid input before contacting Razorpay", async () => {
  const { onRequestPost } = await loadFunction("check-order.js");
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Invalid input must not contact Razorpay."); };
  try {
    for (const body of [
      {}, { order_id: "order_bad/path", template_type: "gift" },
      { order_id: "order_test123", template_type: "business" },
      { order_id: "order_test123", template_type: "unknown" }
    ]) {
      assert.equal((await onRequestPost({ request: request(body), env: {} })).status, 400);
    }
    assert.equal((await onRequestPost({
      request: request({ order_id: "order_test123", template_type: "wedding" }), env: {}
    })).status, 503);
  } finally { globalThis.fetch = previousFetch; }
});
