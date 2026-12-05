"use strict";

const form = document.getElementById("create-form");
const errorNode = document.getElementById("form-error");
const purchase = document.getElementById("purchase");
const letterPreview = document.getElementById("checkout-letter");
const letterToggle = document.getElementById("checkout-letter-toggle");
const recovery = document.getElementById("recovery");
const recoveryKey = "scanora-payment-recovery-v1";
const previewKey = "scanora-preview-v1";
const previewTokenKey = "scanora-preview-token-v2";
const formStateKey = "scanora-form-state-v2";
const unlockedKey = "scanora-unlocked-v2";
const shopRefKey = "scanora-shop-ref-v1";
const fieldShell = form.querySelector(".creator-fields");
const wishLabel = form.elements.wish.closest("label");
const dateFields = form.querySelector(".date-fields");
const letterChoice = form.querySelector(".letter-choice");
const letterHint = letterChoice.nextElementSibling;
const letterEditor = document.getElementById("letter-editor");
const originalDateLegend = dateFields.querySelector("legend");
const specialFields = document.createElement("div");
specialFields.className = "creator-fields";
specialFields.id = "niche-fields";
dateFields.after(specialFields);
const nicheSelectLabel = document.createElement("label");
nicheSelectLabel.textContent = "Choose your gift";
const nicheSelect = document.createElement("select");
nicheSelect.name = "niche";
nicheSelectLabel.append(nicheSelect);
const nicheChoices = [
  ["gift", "Gift shop"], ["bakery", "Bakery"], ["wedding", "Wedding invitation"],
  ["visiting-card", "Visiting card"]
];
for (const [value, label] of nicheChoices) {
  const option = document.createElement("option");
  option.value = value; option.textContent = label;
  nicheSelect.append(option);
}
fieldShell.prepend(nicheSelectLabel);
const params = new URLSearchParams(location.search);
const aliases = { gifts: "gift", giftshop: "gift", cake: "bakery", cards: "visiting-card", business: "visiting-card" };
function validNiche(value) {
  const normalized = aliases[value] || value;
  return nicheChoices.some(([niche]) => niche === normalized) ? normalized : "gift";
}
nicheSelect.value = validNiche(params.get("n") || "gift");
const requestedShopRef = params.get("ref");
let shopRef = "direct";
try {
  const savedShopRef = sessionStorage.getItem(shopRefKey);
  const candidateShopRef = requestedShopRef || savedShopRef;
  if (candidateShopRef && /^[A-Za-z0-9._-]{1,80}$/.test(candidateShopRef)) {
    shopRef = candidateShopRef;
    if (requestedShopRef) sessionStorage.setItem(shopRefKey, shopRef);
  } else if (requestedShopRef) {
    console.warn("The shop referral code is invalid; this order will be marked direct.");
  }
} catch (error) {
  console.error("Could not save or restore the shop referral code:", error);
  if (requestedShopRef && /^[A-Za-z0-9._-]{1,80}$/.test(requestedShopRef)) shopRef = requestedShopRef;
}
let previewed;
let pendingOrder;
let giftUnlocked = false;
let price = 49;
let savingForm = false;

const priceFor = { gift: 49, bakery: 49, wedding: 49, "visiting-card": 49 };
function templateFor(niche) {
  return niche === "wedding" ? "wedding" : niche === "visiting-card" ? "business" : "gift";
}
function templateTypeFor(niche) {
  return niche === "visiting-card" ? "business" : niche;
}
function setLabel(label, input, text) {
  label.replaceChildren(document.createTextNode(text), input);
}
function makeInput(name, labelText, { max = 80, type = "text", required = false, hint = "" } = {}) {
  const label = document.createElement("label");
  label.append(document.createTextNode(labelText));
  const input = document.createElement("input");
  input.name = name;
  input.type = type;
  input.maxLength = max;
  input.required = required;
  if (type === "tel") input.inputMode = "tel";
  if (type === "date") {
    input.min = "1900-01-01";
    input.max = "2099-12-31";
  }
  label.append(input);
  if (hint) {
    const help = document.createElement("span");
    help.className = "hint";
    help.textContent = hint;
    label.append(help);
  }
  specialFields.append(label);
  return input;
}
function readDate() {
  const { day, month, year } = form.elements;
  const parsed = new Date(Date.UTC(Number(year.value), Number(month.value) - 1, Number(day.value)));
  if (parsed.getUTCFullYear() !== Number(year.value) ||
      parsed.getUTCMonth() !== Number(month.value) - 1 ||
      parsed.getUTCDate() !== Number(day.value)) throw new Error("Please enter a valid calendar date.");
  return `${year.value}-${month.value.padStart(2, "0")}-${day.value.padStart(2, "0")}`;
}
function validateDate() {
  const { day, month, year } = form.elements;
  day.setCustomValidity("");
  if (dateFields.hidden) return;
  if (!day.validity.valid || !month.validity.valid || !year.validity.valid) return;
  try { readDate(); } catch { day.setCustomValidity("Please enter a valid calendar date."); }
}
function updateNiche() {
  const niche = nicheSelect.value;
  specialFields.replaceChildren();
  form.elements.wish.required = true;
  form.elements.letter.required = false;
  form.elements.letter.maxLength = 500;
  dateFields.hidden = niche === "visiting-card";
  dateFields.querySelectorAll("input").forEach((input) => { input.required = niche !== "visiting-card"; });
  validateDate();
  letterChoice.hidden = letterHint.hidden = niche !== "gift" && niche !== "bakery";
  updateLetterChoice();
  if (niche === "gift" || niche === "bakery") {
    document.querySelector(".form-card .eyebrow").textContent =
      niche === "bakery" ? "A SWEET SURPRISE, MADE FOR THEM" : "A LITTLE LOVE, MADE FOR THEM";
    document.querySelector("#checkout .eyebrow").textContent = "READY TO SURPRISE YOUR LOVE?";
    makeInput("recipient", "Receiver's name", { max: 40, required: true });
    makeInput("sender", "Your name", { max: 40, required: true });
    setLabel(wishLabel, form.elements.wish, "Your wish");
    form.elements.wish.placeholder = niche === "bakery"
      ? "e.g. The sweetest day starts with you." : "e.g. I love you, today and always.";
    originalDateLegend.textContent = "Your special date";
  } else if (niche === "wedding") {
    document.querySelector(".form-card .eyebrow").textContent = "A DAY TO REMEMBER, MADE FOR YOU";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR INVITATION IS READY";
    makeInput("partner1", "First partner's name", { max: 40, required: true });
    makeInput("partner2", "Second partner's name", { max: 40, required: true });
    makeInput("eventTime", "Wedding time", { max: 5, type: "time", required: true });
    makeInput("venue", "Wedding venue or address", { max: 120, required: true });
    makeInput("message", "Invitation message (optional)", { max: 500 });
    setLabel(wishLabel, form.elements.wish, "Invitation heading");
    form.elements.wish.placeholder = "e.g. We are getting married";
    form.elements.wish.value = "We are getting married";
    form.elements.wish.hidden = false;
    form.elements.wish.required = false;
    originalDateLegend.textContent = "Wedding date";
    letterChoice.hidden = letterHint.hidden = letterEditor.hidden = true;
  } else {
    document.querySelector(".form-card .eyebrow").textContent = "YOUR WORK, BEAUTIFULLY PRESENTED";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR BUSINESS PAGE IS READY";
    setLabel(wishLabel, form.elements.wish, "Business or professional name");
    form.elements.wish.placeholder = "e.g. Your name or studio";
    form.elements.wish.required = true;
    form.elements.letter.value = "";
    makeInput("company", "Company name (optional)", { max: 60 });
    makeInput("role", "Role or profession (optional)", { max: 40 });
    makeInput("phone", "Phone number", { max: 20, type: "tel", required: true });
    makeInput("email", "Email address (optional)", { max: 120, type: "email" });
    makeInput("website", "Website URL (optional)", { max: 160 });
    makeInput("instagram", "Instagram profile URL (optional)", { max: 160 });
    makeInput("facebook", "Facebook profile URL (optional)", { max: 160 });
    makeInput("linkedin", "LinkedIn profile URL (optional)", { max: 160 });
    makeInput("location", "Google Maps place or address (optional)", { max: 160 });
  }
  price = priceFor[niche];
  purchase.textContent = `Pay ₹${price} & unlock ${niche === "wedding" || niche === "visiting-card" ? "page" : "gift"}`;
  const priceCopy = [...form.querySelectorAll(":scope > p.hint")].find((item) => item.textContent.includes("Preview for free"));
  if (priceCopy?.firstChild?.nodeType === Node.TEXT_NODE) {
    priceCopy.firstChild.nodeValue = `Preview for free. Unlock one gift for ₹${price} total, with no subscription. `;
  }
  try {
    const updated = new URL(location.href);
    updated.searchParams.set("n", niche);
    history.replaceState(history.state, "", `${updated.pathname}${updated.search}${updated.hash}`);
  } catch (error) {
    console.warn("Could not update the selected niche in the address bar:", error.message);
  }
  invalidatePreview();
}
function apiError(data, fallback) {
  if (typeof data?.error === "string") return data.error;
  return fallback;
}
async function api(url, body) {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(apiError(data, "Something went wrong. Please try again."));
    error.status = response.status;
    throw error;
  }
  return data;
}
function loadCheckout() {
  if (typeof window.Razorpay === "function") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    const fail = () => {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      script.remove();
      reject(new Error("The secure checkout could not load. Check your connection and try again."));
    };
    const timeout = setTimeout(fail, 15000);
    script.onerror = fail;
    script.onload = () => {
      if (typeof window.Razorpay !== "function") { fail(); return; }
      clearTimeout(timeout);
      resolve();
    };
    document.head.appendChild(script);
  });
}
function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  throw new Error("Please enter a valid phone number with country code.");
}
function safeSocial(value, allowedHosts) {
  if (!value) return "";
  let url;
  try { url = new URL(value.startsWith("http") ? value : `https://${value}`); }
  catch { throw new Error("Please enter a valid social profile URL."); }
  if (url.protocol !== "https:" || !allowedHosts.some((host) => url.hostname === host || url.hostname === `www.${host}`) ||
      url.username || url.password) throw new Error("Please enter a valid social profile URL.");
  return url.href;
}
function details() {
  const values = Object.fromEntries(new FormData(form));
  const niche = nicheSelect.value;
  const date = niche === "visiting-card" ? "" : readDate();
  if (niche === "wedding" && new Date(`${date}T00:00:00`) < new Date(new Date().toDateString())) {
    throw new Error("Wedding date must be today or later.");
  }
  if (niche === "gift" || niche === "bakery") {
    if (!values.recipient?.trim() || !values.sender?.trim()) throw new Error("Please enter both names.");
    return {
      v: 2, niche, template: "gift", recipient: values.recipient.trim(), sender: values.sender.trim(),
      wish: values.wish.trim(), date, letter: values.letter?.trim() || "", occasion: "couple"
    };
  }
  if (niche === "wedding") {
    if (!values.partner1?.trim() || !values.partner2?.trim() || !values.venue?.trim() || !values.eventTime) {
      throw new Error("Please complete both names, wedding date, time and venue.");
    }
    return {
      v: 2, niche, template: "wedding", partner1: values.partner1.trim(), partner2: values.partner2.trim(),
      wish: values.wish.trim() || "We are getting married", date, time: values.eventTime,
      venue: values.venue.trim(), mapUrl: window.ScanoraGiftCodec.mapUrl(values.venue.trim()),
      letter: values.message?.trim() || "", occasion: "wedding"
    };
  }
  if (!values.wish?.trim()) throw new Error("Please enter your business or professional name.");
  const business = {
    v: 2, niche, template: "business", wish: values.wish.trim(), company: values.company?.trim() || "",
    role: values.role?.trim() || "", phone: normalizePhone(values.phone), email: values.email?.trim() || "",
    website: values.website?.trim() || "", instagram: safeSocial(values.instagram?.trim(), ["instagram.com"]),
    facebook: safeSocial(values.facebook?.trim(), ["facebook.com"]),
    linkedin: safeSocial(values.linkedin?.trim(), ["linkedin.com"]),
    location: values.location?.trim() || "", occasion: "business"
  };
  if (business.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(business.email)) throw new Error("Please enter a valid email address.");
  if (business.website) {
    let url;
    try { url = new URL(business.website.startsWith("http") ? business.website : `https://${business.website}`); }
    catch { throw new Error("Please enter a valid website URL."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Please enter a valid website URL.");
    business.website = url.href;
  }
  if (business.location) business.mapUrl = window.ScanoraGiftCodec.mapUrl(business.location);
  return business;
}
function collectFormState() {
  return { niche: nicheSelect.value, values: Object.fromEntries(new FormData(form)) };
}
function readStored(key, names = ["localStorage", "sessionStorage"]) {
  for (const name of names) {
    try {
      const value = window[name].getItem(key);
      if (value) return value;
    } catch (error) { console.error(`Could not read ${name}:`, error); }
  }
  return null;
}
function writeStored(key, value, names = ["localStorage", "sessionStorage"]) {
  let saved = 0;
  for (const name of names) {
    try { window[name].setItem(key, value); saved++; }
    catch (error) { console.error(`Could not save to ${name}:`, error); }
  }
  return saved;
}
function removeStored(key, names = ["localStorage", "sessionStorage"]) {
  for (const name of names) {
    try { window[name].removeItem(key); }
    catch (error) { console.error(`Could not clear ${name}:`, error); }
  }
}
function persistForm() {
  if (savingForm) return;
  try { sessionStorage.setItem(formStateKey, JSON.stringify(collectFormState())); }
  catch (error) {
    console.error("Could not save this browser's draft:", error);
    errorNode.textContent = "Your draft could not be saved in this browser. Keep this page open until your gift link is ready.";
  }
}
function restoreForm() {
  let saved;
  try { saved = sessionStorage.getItem(formStateKey); }
  catch (error) {
    console.error("Could not read the saved browser draft:", error);
    errorNode.textContent = "This browser cannot restore saved drafts. Your current entries remain available until this page is closed.";
    return;
  }
  if (!saved) {
    const legacy = sessionStorage.getItem(previewKey);
    if (!legacy) return;
    try {
      const gift = JSON.parse(legacy);
      form.elements.wish.value = gift.wish || "";
      const [year, month, day] = gift.date.split("-");
      form.elements.year.value = year; form.elements.month.value = String(Number(month)); form.elements.day.value = String(Number(day));
      form.elements.letter.value = gift.letter || "";
      form.elements.letterChoice.value = "personal";
      updateLetterChoice();
    } catch (error) { console.warn("The previous preview draft could not be restored:", error.message); }
    return;
  }
  try {
    const state = JSON.parse(saved);
    nicheSelect.value = validNiche(state.niche || state.values?.niche);
    updateNiche();
    savingForm = true;
    for (const [name, value] of Object.entries(state.values || {})) {
      const control = form.elements.namedItem(name);
      if (control && typeof value === "string") control.value = value;
    }
    updateLetterChoice();
    savingForm = false;
    document.getElementById("letter-count").textContent = `${form.elements.letter.value.length} / 500 characters`;
  } catch (error) {
    savingForm = false;
    console.error("The saved browser draft could not be restored:", error);
    sessionStorage.removeItem(formStateKey);
    errorNode.textContent = "Your saved draft could not be restored. Please check the fields and enter any missing details.";
  }
}
function updateLetterChoice() {
  const personal = !letterChoice.hidden && form.elements.letterChoice.value === "personal";
  letterEditor.hidden = !personal;
  form.elements.letter.disabled = !personal;
}
function invalidatePreview() {
  purchase.hidden = true;
  previewed = undefined;
}
function validGiftUrl(value) {
  const parsed = new URL(value, location.origin);
  return parsed.origin === location.origin && parsed.pathname === "/g" && parsed.hash && parsed.hash.length > 3;
}
function saveUnlocked(url, paymentId, order) {
  const value = { url, paymentId, order: order || null, savedAt: new Date().toISOString() };
  if (writeStored(unlockedKey, JSON.stringify(value)) !== 2) {
    errorNode.textContent = "Your gift is ready, but browser recovery could not be saved in both storage areas. Copy your link before closing this page.";
  }
}
async function showResult(url, { paymentId = "", order = null, restore = false } = {}) {
  if (!validGiftUrl(url)) throw new Error("The returned gift link is invalid.");
  const giftUrl = new URL(url, location.origin).href;
  const niche = order?.niche || nicheSelect.value;
  document.getElementById("gift-url").value = giftUrl;
  document.getElementById("open-gift").href = giftUrl;
  document.getElementById("whatsapp").href =
    `https://wa.me/?text=${encodeURIComponent(`${niche === "wedding" ? "Our wedding invitation is here:" :
      niche === "visiting-card" ? "Here's my digital business card:" : "A little piece of my heart, just for you:"} ${giftUrl}`)}`;
  document.getElementById("result-title").textContent = niche === "wedding"
    ? "Your invitation is ready." : niche === "visiting-card" ? "Your business page is ready." : "Your little universe is ready.";
  document.getElementById("result").hidden = false;
  giftUnlocked = true;
  purchase.hidden = true;
  document.getElementById("result-error").textContent = "";
  if (!restore) saveUnlocked(giftUrl, paymentId, order);
  await renderQr(giftUrl).catch((error) => {
    console.error("Could not generate the gift QR code:", error);
    document.getElementById("result-error").textContent =
      "Your link is ready, but the QR code could not be generated. Copy or share the link above.";
  });
  document.getElementById("result").scrollIntoView({ behavior: "smooth" });
}
async function renderQr(url) {
  const resultActions = document.querySelector("#result .actions");
  let qrActions = document.getElementById("qr-actions");
  if (!qrActions) {
    qrActions = document.createElement("div");
    qrActions.id = "qr-actions";
    qrActions.className = "actions";
    const canvas = document.createElement("canvas");
    canvas.id = "gift-qr";
    canvas.setAttribute("aria-label", "QR code for your gift link");
    const download = document.createElement("button");
    download.type = "button";
    download.className = "secondary";
    download.textContent = "Download QR as PNG";
    download.addEventListener("click", () => {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = "scanora-gift-qr.png";
      link.click();
    });
    qrActions.append(canvas, download);
    resultActions.after(qrActions);
  }
  await window.ScanoraQRCode.toCanvas(document.getElementById("gift-qr"), url, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: "M"
  });
}
function setPendingOrder(order) {
  pendingOrder = order;
  if (writeStored(recoveryKey, JSON.stringify(order)) !== 2) {
    errorNode.textContent = "Payment recovery could not be saved in both browser storage areas. Keep this page open and copy your link as soon as it is ready.";
  }
  recovery.hidden = false;
}
function clearRecovery() {
  removeStored(recoveryKey);
}
async function complete(order, response) {
  if (!order?.orderId || !order.giftToken) throw new Error("Saved payment recovery information is incomplete.");
  const paymentId = response?.razorpay_payment_id || order.paymentId;
  const signature = response?.razorpay_signature || order.signature;
  if (typeof paymentId !== "string" || !paymentId.trim() ||
      typeof signature !== "string" || !signature.trim()) {
    throw new Error("The payment confirmation is missing its Razorpay payment ID or signature.");
  }
  const completedOrder = {
    ...order,
    paymentId,
    signature
  };
  if (response) setPendingOrder(completedOrder);
  const data = await api("/api/complete", {
    razorpay_order_id: order.orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
    template_type: order.templateType || templateTypeFor(order.niche),
  });
  if (data.verified !== true) throw new Error("The payment could not be verified.");
  const gift = await window.ScanoraGiftCodec.decode(order.giftToken);
  const token = await window.ScanoraGiftCodec.encode(gift);
  await showResult(window.ScanoraGiftCodec.giftUrl(token), { paymentId, order });
  clearRecovery();
  pendingOrder = undefined;
  recovery.hidden = true;
}
function updateLetterToggle() {
  letterToggle.hidden = letterToggle.getAttribute("aria-expanded") !== "true" &&
    letterPreview.scrollHeight <= letterPreview.clientHeight + 1;
}
letterToggle.addEventListener("click", () => {
  const expanded = letterToggle.getAttribute("aria-expanded") !== "true";
  letterToggle.setAttribute("aria-expanded", String(expanded));
  letterToggle.textContent = expanded ? "Read less" : "Read more";
  letterPreview.classList.toggle("is-expanded", expanded);
  updateLetterToggle();
});
window.addEventListener("resize", updateLetterToggle);
document.fonts.ready.then(updateLetterToggle);

function showCheckout() {
  const requested = location.hash === "#purchase";
  const ready = requested && Boolean(previewed);
  document.getElementById("personalisation").hidden = ready;
  document.getElementById("checkout").hidden = !ready;
  errorNode.textContent = "";
  if (ready) {
    document.getElementById("checkout-wish").textContent = previewed.wish;
    document.getElementById("checkout-date").textContent = previewed.date
      ? previewed.date.split("-").reverse().join("/") : "Digital business card";
    const personalLetter = (previewed.letter || "").trim();
    document.getElementById("checkout-letter-row").hidden = !personalLetter;
    letterPreview.textContent = personalLetter;
    letterPreview.classList.remove("is-expanded");
    letterToggle.setAttribute("aria-expanded", "false");
    letterToggle.textContent = "Read more";
    updateLetterToggle();
    document.getElementById("checkout").scrollIntoView({ block: "start" });
    document.getElementById("checkout").focus({ preventScroll: true });
  } else if (requested) {
    errorNode.textContent = "Please preview your gift before unlocking it.";
  }
}
function updateSummary(gift) {
  document.getElementById("checkout-wish").textContent = gift.wish;
  document.getElementById("checkout-date").textContent = gift.date ? gift.date.split("-").reverse().join("/") : "Digital business card";
}
async function buildPreview() {
  const gift = details();
  const token = await window.ScanoraGiftCodec.encode(gift);
  return { gift, token };
}
async function launchCheckout(order, giftForCheckout) {
  setPendingOrder(order);
  purchase.disabled = true;
  await loadCheckout();
  const checkout = new window.Razorpay({
    key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId,
    name: "Scanora",
    description: order.template === "wedding" ? "Digital wedding invitation" :
      order.template === "business" ? "Digital visiting card" : "Personalized gift",
    method: { upi: true, card: false, netbanking: false, wallet: false, emi: false, paylater: false },
    config: {
      display: {
        blocks: {
          upi: {
            name: "Pay via UPI",
            instruments: [{ method: "upi", flows: ["intent", "qr"] }]
          }
        },
        hide: [{ method: "cod" }],
        sequence: ["block.upi"],
        preferences: { show_default_blocks: false }
      }
    },
    handler: async (response) => {
      try {
        if (response.razorpay_order_id && response.razorpay_order_id !== order.orderId) {
          throw new Error("The payment response does not match this order.");
        }
        await complete(order, response);
      } catch (error) {
        document.getElementById("recovery-error").textContent =
          `${error.message} Your details are saved. Check payment status or retry before paying again.`;
        recovery.hidden = false;
        purchase.disabled = false;
      }
    },
    modal: { ondismiss: () => { purchase.disabled = false; persistForm(); } },
    theme: { color: "#74344c" }
  });
  checkout.on("payment.failed", (response) => {
    document.getElementById("recovery-error").textContent =
      response.error?.description || "Payment did not complete. Your form is saved; retry this payment or check its status.";
    purchase.disabled = false;
    persistForm();
  });
  if (giftForCheckout) updateSummary(giftForCheckout);
  checkout.open();
}
async function restoreUnlocked() {
  const stored = readStored(unlockedKey);
  if (!stored) return false;
  try {
    const saved = JSON.parse(stored);
    await showResult(saved.url, { order: saved.order, restore: true });
    document.getElementById("result-error").textContent =
      `This gift is already unlocked${saved.paymentId ? ` (payment ${saved.paymentId})` : ""}. Copy or share the link now, especially before changing browser or device.`;
    return true;
  } catch (error) {
    console.error("Saved unlocked link is invalid:", error);
    errorNode.textContent = "A saved gift link could not be restored. Please use a copy you saved after payment.";
    return false;
  }
}
async function restorePendingPayment() {
  const stored = readStored(recoveryKey);
  if (!stored) return;
  try {
    const value = JSON.parse(stored);
    if (!value || typeof value.orderId !== "string" || typeof value.giftToken !== "string") {
      throw new Error("Saved payment recovery information is invalid.");
    }
    pendingOrder = value;
    if (!value.paymentId && !value.signature) {
      recovery.hidden = false;
      document.getElementById("recovery-error").textContent =
        "No completed payment response was saved. Retry checkout for this saved order to continue.";
      return;
    }
    await complete(value);
  } catch (error) {
    recovery.hidden = false;
    document.getElementById("recovery-error").textContent =
      error.status === 409
        ? "This payment is not confirmed as captured yet. Check its status before starting another payment."
        : `Automatic payment recovery could not complete: ${error.message} Check the payment status before trying again.`;
  }
}
function updateNicheFromState() {
  updateNiche();
  updateLetterChoice();
}
function collectPreviewTokenFromSession() {
  const token = sessionStorage.getItem(previewTokenKey);
  if (!token) return undefined;
  return window.ScanoraGiftCodec.decode(token);
}
function setPreviewReady(gift, token) {
  previewed = { ...gift, token };
  purchase.hidden = giftUnlocked;
  purchase.disabled = false;
  updateSummary(previewed);
}
async function start() {
  restoreForm();
  window.addEventListener("hashchange", showCheckout);
  await restoreUnlocked();
  await restorePendingPayment();
  const sessionPreview = await collectPreviewTokenFromSession();
  if (sessionPreview) {
    const token = sessionStorage.getItem(previewTokenKey);
    setPreviewReady(sessionPreview, token);
  } else {
    const legacy = sessionStorage.getItem(previewKey);
    if (legacy && !previewed) {
      const gift = JSON.parse(legacy);
      const token = await window.ScanoraGiftCodec.encode({ v: 2, niche: nicheSelect.value, template: "gift",
        recipient: gift.name || "My love", sender: "My love", wish: gift.wish, date: gift.date, letter: gift.letter || "" });
      setPreviewReady(gift, token);
    }
  }
  showCheckout();
}
form.addEventListener("input", () => {
  updateLetterChoice();
  validateDate();
  invalidatePreview();
  persistForm();
  if (!letterChoice.hidden) {
    document.getElementById("letter-count").textContent = `${form.elements.letter.value.length} / 500 characters`;
  }
});
form.addEventListener("change", (event) => {
  if (event.target === nicheSelect) return;
  validateDate();
  persistForm();
  invalidatePreview();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorNode.textContent = "";
  if (!form.reportValidity()) return;
  try {
    const { gift, token } = await buildPreview();
    sessionStorage.setItem(previewTokenKey, token);
    sessionStorage.setItem(previewKey, JSON.stringify(gift));
    persistForm();
    previewed = { ...gift, token };
    purchase.hidden = false;
    location.href = "/preview";
  } catch (error) { errorNode.textContent = error.message; }
});
purchase.addEventListener("click", async () => {
  errorNode.textContent = "";
  if (!previewed) { errorNode.textContent = "Please preview your gift first."; return; }
  const consent = document.getElementById("policy-accept");
  if (!consent.checked) {
    errorNode.textContent = "Please read the no-refund notice and accept the Terms & Conditions and Refund Policy before paying.";
    consent.reportValidity();
    return;
  }
  persistForm();
  purchase.disabled = true;
  const giftForCheckout = previewed;
  try {
    if (pendingOrder) {
      if (pendingOrder.giftToken !== giftForCheckout.token) {
        throw new Error("A previous payment is still being checked. Recover it before starting a new payment.");
      }
      if (pendingOrder.paymentId || pendingOrder.signature) {
        try {
          await complete(pendingOrder);
          return;
        } catch (error) {
          if (error.status !== 409) throw error;
        }
      }
      await launchCheckout(pendingOrder, giftForCheckout);
      return;
    }
    await loadCheckout();
    if (previewed !== giftForCheckout) throw new Error("Your details changed. Please preview your gift again.");
    const order = await api("/api/create-order", { ref: shopRef, templateType: templateTypeFor(nicheSelect.value) });
    if (typeof order.order_id !== "string" || typeof order.key_id !== "string") {
      throw new Error("The payment service returned an invalid order.");
    }
    const paymentOrder = {
      orderId: order.order_id,
      keyId: order.key_id,
      amount: 4900,
      currency: "INR",
      niche: nicheSelect.value,
      template: templateFor(nicheSelect.value),
      templateType: templateTypeFor(nicheSelect.value),
      shopRef,
      giftToken: giftForCheckout.token
    };
    await launchCheckout(paymentOrder, giftForCheckout);
  } catch (error) {
    errorNode.textContent = error.message;
    purchase.disabled = false;
    persistForm();
  }
});
document.getElementById("recover").addEventListener("click", async () => {
  const node = document.getElementById("recovery-error");
  node.textContent = "";
  try {
    const stored = readStored(recoveryKey);
    if (!stored) throw new Error("No saved payment is available in this browser.");
    const order = JSON.parse(stored);
    await complete(order);
  } catch (error) { node.textContent = error.message; }
});
document.getElementById("forget-recovery").addEventListener("click", () => {
  if (!window.confirm("Remove saved payment recovery from this browser? If payment succeeded and the link was not saved, you may permanently lose access.")) return;
  clearRecovery();
  recovery.hidden = true;
  document.getElementById("recovery-error").textContent = "";
  pendingOrder = undefined;
  purchase.disabled = false;
});
document.getElementById("copy").addEventListener("click", async () => {
  const input = document.getElementById("gift-url");
  try {
    await navigator.clipboard.writeText(input.value);
    document.getElementById("result-error").textContent = "Link copied.";
  } catch {
    input.select();
    document.getElementById("result-error").textContent = "Select and copy the link manually.";
  }
});
nicheSelect.addEventListener("change", () => {
  updateNicheFromState();
  persistForm();
});
const noRefundNotice = document.createElement("p");
noRefundNotice.id = "no-refund-notice";
noRefundNotice.className = "hint";
noRefundNotice.textContent = "No change-of-mind refunds after successful digital delivery. Your rights under applicable law remain.";
document.querySelector(".checkout-summary").after(noRefundNotice);
updateNiche();
start().catch((error) => { errorNode.textContent = error.message; });
