export function openUpiCheckout(cashfree, order) {
  const dialog = document.getElementById("upi-dialog");
  const apps = document.getElementById("upi-apps");
  const qr = document.getElementById("upi-payment-qr");
  const message = document.getElementById("upi-status");
  const close = document.getElementById("upi-close");
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  apps.replaceChildren();
  qr.replaceChildren();
  apps.hidden = !mobile;
  qr.hidden = mobile;
  message.textContent = mobile ? "Choose an app to pay securely." : "Scan with any UPI app. Keep this page open.";
  document.getElementById("upi-amount").textContent = `Pay ₹${order.amount / 100}`;
  dialog.showModal();

  return new Promise((resolve, reject) => {
    const components = [];
    let finished = false;
    let paying = false;
    function finish(error) {
      if (finished) return;
      finished = true;
      close.removeEventListener("click", cancel);
      dialog.removeEventListener("cancel", cancel);
      components.forEach((component) => component.destroy());
      dialog.close();
      if (error) reject(error);
      else resolve();
    }
    function cancel(event) {
      event.preventDefault();
      finish();
    }
    async function pay(component) {
      if (paying || finished) return;
      paying = true;
      components.forEach((item) => { if (item !== component) item.disable(); });
      message.textContent = mobile
        ? "Complete payment in your UPI app, then return here."
        : "Waiting for payment. Your gift will unlock after verification.";
      try {
        const result = await cashfree.pay({
          paymentMethod: component,
          paymentSessionId: order.paymentSessionId,
          redirect: "if_required",
          redirectTarget: "_self"
        });
        if (finished) return;
        if (result?.error) {
          console.error("Cashfree UPI payment failed:", result.error.code || "payment error");
          finish(new Error("Payment could not finish. We will check its status before you can retry."));
        } else finish();
      } catch (error) {
        if (!finished) finish(error);
      }
    }
    close.addEventListener("click", cancel);
    dialog.addEventListener("cancel", cancel);
    try {
      const options = mobile
        ? [["gpay", "Google Pay"], ["phonepe", "PhonePe"], ["paytm", "Paytm"]]
        : [["qr", "QR"]];
      for (const [name, label] of options) {
        const container = document.createElement("div");
        container.id = `upi-${name}`;
        (mobile ? apps : qr).append(container);
        const component = cashfree.create(mobile ? "upiApp" : "upiQr", {
          values: mobile ? { upiApp: name, buttonText: label, buttonIcon: true } : { size: "240px" }
        });
        components.push(component);
        component.on("loaderror", (data) => {
          console.error("Cashfree UPI component could not load:", data?.error?.code || name);
          finish(new Error("UPI is unavailable in this browser. Please retry in Chrome or Safari on your phone."));
        });
        if (mobile) component.on("click", () => { void pay(component); });
        else component.on("ready", () => { void pay(component); });
        component.mount(`#${container.id}`);
        if (finished) break;
      }
    } catch (error) {
      finish(error);
    }
  });
}
