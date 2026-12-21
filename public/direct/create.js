"use strict";

import { makeGiftCard } from "./gift-card.js";

const form = document.getElementById("create-form");
const errorNode = document.getElementById("form-error");
const purchase = document.getElementById("purchase");
const letterPreview = document.getElementById("checkout-letter");
const letterToggle = document.getElementById("checkout-letter-toggle");
const recoveryKey = "scanora-payment-recovery-v1";
const previewKey = "scanora-preview-v1";
const previewTokenKey = "scanora-preview-token-v2";
const formStateKey = "scanora-form-state-v2";
const unlockedKey = "scanora-unlocked-v2";
const shopRefKey = "scanora-shop-ref-v1";
const fieldShell = form.querySelector(".creator-fields");
const wishLabel = form.elements.wish.closest("label");
const weddingNamesFields = document.getElementById("wedding-names-fields");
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
nicheSelectLabel.hidden = true;
const nicheSelect = document.createElement("select");
nicheSelect.name = "niche";
nicheSelectLabel.append(nicheSelect);
const nicheChoices = [
  ["gift", "Wish"], ["wedding", "Invitation"], ["christmas", "Christmas Gift"]
];
for (const [value, label] of nicheChoices) {
  const option = document.createElement("option");
  option.value = value; option.textContent = label;
  nicheSelect.append(option);
}
fieldShell.prepend(nicheSelectLabel);
const params = new URLSearchParams(location.search);
const templateCodes = new Map([["u", "gift"], ["w", "wedding"], ["c", "christmas"]]);
const templateCode = params.get("t");
const fixedNiche = templateCodes.get(templateCode);
document.getElementById("template-chooser").hidden = Boolean(fixedNiche);
document.getElementById("personalisation").hidden = !fixedNiche;
document.querySelectorAll("[data-template-code]").forEach((link) => {
  const url = new URL(location.href);
  url.searchParams.delete("n");
  url.searchParams.set("t", link.dataset.templateCode);
  url.hash = "";
  link.href = `${url.pathname}${url.search}`;
});
const aliases = { gifts: "gift", giftshop: "gift", cake: "gift", bakery: "gift" };
function validNiche(value) {
  const normalized = aliases[value] || value;
  return nicheChoices.some(([niche]) => niche === normalized) ? normalized : null;
}
function isRemovedTemplate(gift) {
  return gift?.b === 1 ||
    (gift?.template && !["gift", "wedding", "christmas"].includes(gift.template)) ||
    (gift?.niche && !validNiche(gift.niche));
}
nicheSelect.value = fixedNiche || "gift";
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
let paymentCheck;
let checkoutOpen = false;
let purchaseBusy = false;
let unlockedGift;
let paymentMessage = "";
let giftCardFile;
let giftCardObjectUrl;
let giftCardRevision = 0;
const delayedPaymentMessage = "Payment confirmation is taking a little longer. Please try again shortly, or contact us if you were charged.";
let giftUnlocked = false;
let price = 49;
let savingForm = false;
const priceFor = { gift: 49, wedding: 49, christmas: 1 };
function templateFor(niche) {
  return niche;
}
function templateTypeFor(niche) {
  return niche;
}
function setLabel(label, input, text) {
  label.replaceChildren(document.createTextNode(text), input);
}
function makeInput(name, labelText, { max = 80, type = "text", required = false, hint = "" } = {}) {
  const label = document.createElement("label");
  label.append(document.createTextNode(labelText));
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  input.name = name;
  if (type !== "textarea") input.type = type;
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
  wishLabel.hidden = niche === "wedding";
  form.elements.wish.disabled = niche === "wedding";
  weddingNamesFields.hidden = niche !== "wedding";
  weddingNamesFields.querySelectorAll("input").forEach((input) => {
    input.disabled = niche !== "wedding";
    input.required = niche === "wedding";
  });
  form.elements.wish.required = true;
  form.elements.letter.required = false;
  form.elements.letter.maxLength = 500;
  dateFields.hidden = niche === "christmas";
  dateFields.querySelectorAll("input").forEach((input) => { input.disabled = niche === "christmas"; input.required = niche !== "christmas"; });
  validateDate();
  letterChoice.hidden = letterHint.hidden = !["gift", "christmas"].includes(niche);
  updateLetterChoice();
  if (niche === "gift") {
    document.querySelector(".form-card .eyebrow").textContent = "A WISH, MADE PERSONAL";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR WISH IS READY";
    setLabel(wishLabel, form.elements.wish, "Your wish");
    form.elements.wish.placeholder = "e.g. Happy Anniversary Ram & Satya, Happy Birthday Priya";
    originalDateLegend.textContent = "Your special date";
  } else if (niche === "christmas") {
    document.querySelector(".form-card .eyebrow").textContent = "A LITTLE CHRISTMAS MAGIC";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR CHRISTMAS GIFT IS READY";
    setLabel(wishLabel, form.elements.wish, "Your Christmas wish");
    form.elements.wish.placeholder = "e.g. Merry Christmas, Priya!";
  } else if (niche === "wedding") {
    document.querySelector(".form-card .eyebrow").textContent = "A DAY TO REMEMBER, MADE FOR YOU";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR INVITATION IS READY";
    const timeFields = document.createElement("fieldset");
    timeFields.className = "wedding-time";
    timeFields.innerHTML = `<legend>Wedding time</legend><div class="wedding-time-inputs">
      <input name="eventHour" aria-label="Wedding hour" type="number" inputmode="numeric" min="1" max="12" placeholder="Hour" required>
      <input name="eventMinute" aria-label="Wedding minute" type="number" inputmode="numeric" min="0" max="59" placeholder="Minute" required>
      <select name="eventPeriod" aria-label="AM or PM" required><option value="">AM / PM</option><option value="AM">AM</option><option value="PM">PM</option></select>
    </div>`;
    specialFields.append(timeFields);
    makeInput("venue", "Wedding venue or address", { max: 120, required: true });
    makeInput("message", "Invitation message (optional)", { max: 500, type: "textarea" });
    form.elements.wish.required = false;
    originalDateLegend.textContent = "Wedding date";
    letterChoice.hidden = letterHint.hidden = letterEditor.hidden = true;
  }
  price = priceFor[niche];
  purchase.textContent = `Pay ₹${price} & unlock ${niche === "wedding" ? "page" : "gift"}`;
  const priceCopy = [...form.querySelectorAll(":scope > p.hint")].find((item) => item.textContent.includes("Preview for free"));
  if (priceCopy?.firstChild?.nodeType === Node.TEXT_NODE) {
    priceCopy.firstChild.nodeValue = `Preview for free. Unlock one gift for ₹${price} total, with no subscription. `;
  }
  invalidatePreview();
}
function apiError(data, fallback) {
  if (typeof data?.error === "string") return data.error;
  return fallback;
}
async function api(url, body) {
  let response;
  try {
    response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      signal: AbortSignal.timeout(15000),
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch (error) {
    console.error("The payment service request failed:", error);
    throw new Error("The payment service could not be reached. Please check your connection and try again.");
  }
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
function loadCashfree() {
  if (typeof window.Cashfree === "function") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    const fail = () => {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      script.remove();
      reject(new Error("The secure checkout could not load. Check your connection and try again."));
    };
    const timeout = setTimeout(fail, 15000);
    script.onerror = fail;
    script.onload = () => {
      if (typeof window.Cashfree !== "function") { fail(); return; }
      clearTimeout(timeout);
      resolve();
    };
    document.head.appendChild(script);
  });
}
function details() {
  const values = Object.fromEntries(new FormData(form));
  const niche = nicheSelect.value;
  const date = niche === "christmas" ? "" : readDate();
  if (niche === "christmas") {
    return { v: 2, niche, template: niche, wish: values.wish.trim(), letter: values.letter?.trim() || "" };
  }
  if (niche === "wedding" && new Date(`${date}T00:00:00`) < new Date(new Date().toDateString())) {
    throw new Error("Wedding date must be today or later.");
  }
  if (niche === "gift") {
    return {
      v: 2, niche, template: "gift",
      wish: values.wish.trim(), date, letter: values.letter?.trim() || "", occasion: "couple"
    };
  }
  if (niche === "wedding") {
    const hour = Number(values.eventHour);
    const minute = Number(values.eventMinute);
    if (!values.partner1?.trim() || !values.partner2?.trim() || !values.venue?.trim() ||
        !values.eventHour || !values.eventMinute || !Number.isInteger(hour) || hour < 1 || hour > 12 ||
        !Number.isInteger(minute) || minute < 0 || minute > 59 || !["AM", "PM"].includes(values.eventPeriod)) {
      throw new Error("Please complete both names, wedding date, time and venue.");
    }
    const time = `${String((hour % 12) + (values.eventPeriod === "PM" ? 12 : 0)).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return {
      v: 2, niche, template: "wedding", partner1: values.partner1.trim(), partner2: values.partner2.trim(),
      wish: "We are getting married", date, time,
      venue: values.venue.trim(), mapUrl: window.ScanoraGiftCodec.mapUrl(values.venue.trim()),
      letter: values.message?.trim() || "", occasion: "wedding"
    };
  }
  throw new Error("Please choose Wish or Invitation.");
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
      if (isRemovedTemplate(gift)) {
        console.warn("A preview draft for a removed template was ignored.");
        return;
      }
      if (fixedNiche && (gift.niche || "gift") !== fixedNiche) return;
      form.elements.wish.value = gift.wish || "";
      if (gift.date) {
        const [year, month, day] = gift.date.split("-");
        form.elements.year.value = year; form.elements.month.value = String(Number(month)); form.elements.day.value = String(Number(day));
      }
      form.elements.letter.value = gift.letter || "";
      form.elements.letterChoice.value = "personal";
      updateLetterChoice();
    } catch (error) { console.warn("The previous preview draft could not be restored:", error.message); }
    return;
  }
  try {
    const state = JSON.parse(saved);
    const savedNiche = validNiche(state.niche || state.values?.niche);
    if (!savedNiche) {
      console.warn("A draft for a removed template was ignored.");
      return;
    }
    if (fixedNiche && savedNiche !== fixedNiche) return;
    nicheSelect.value = fixedNiche || savedNiche;
    updateNiche();
    savingForm = true;
    for (const [name, value] of Object.entries(state.values || {})) {
      if (name === "niche") continue;
      const control = form.elements.namedItem(name);
      if (control && typeof value === "string") {
        control.value = value;
      }
    }
    if (savedNiche === "wedding" && state.values?.eventTime && !state.values.eventHour) {
      const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(state.values.eventTime);
      if (match) {
        const hour = Number(match[1]);
        form.elements.eventHour.value = String(hour % 12 || 12);
        form.elements.eventMinute.value = match[2];
        form.elements.eventPeriod.value = hour < 12 ? "AM" : "PM";
      }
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
  letterHint.hidden = letterChoice.hidden || personal;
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
  if (writeStored(unlockedKey, JSON.stringify(value)) === 0) {
    errorNode.textContent = "Your gift is ready. Please save the link now; this browser could not save a copy.";
  }
}
async function showResult(url, { paymentId = "", order = null, restore = false } = {}) {
  if (!validGiftUrl(url)) throw new Error("The returned gift link is invalid.");
  const giftUrl = new URL(url, location.origin).href;
  const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(new URL(giftUrl).hash.slice(1)));
  unlockedGift = gift;
  const revision = ++giftCardRevision;
  giftCardFile = undefined;
  if (giftCardObjectUrl) URL.revokeObjectURL(giftCardObjectUrl);
  giftCardObjectUrl = undefined;
  document.getElementById("share-gift-card").disabled = true;
  document.getElementById("download-gift-card").hidden = true;
  document.getElementById("gift-card-preview").hidden = true;
  document.getElementById("gift-card-status").textContent = "";
  const niche = gift.template;
  const isWish = niche !== "wedding";
  document.getElementById("gift-url").value = giftUrl;
  document.getElementById("open-gift").href = giftUrl;
  document.getElementById("whatsapp").href =
    `https://wa.me/?text=${encodeURIComponent(`${niche === "wedding" ? "Our wedding invitation is here:" :
      "A little something, just for you:"} ${giftUrl}`)}`;
  document.getElementById("whatsapp").textContent = isWish ? "Send link on WhatsApp" : "Share on WhatsApp";
  document.getElementById("whatsapp").className = isWish ? "secondary" : "primary";
  document.getElementById("gift-card-result").hidden = !isWish;
  document.getElementById("result-description").textContent = isWish
    ? "Your gift is ready to send."
    : "Save your link or download the QR code, then share it with your loved ones.";
  document.getElementById("result-privacy").textContent = isWish
    ? "Anyone with the gift image or link can open and share the gift."
    : "Anyone with the link can open and share the gift.";
  document.getElementById("result-title").textContent = niche === "wedding"
    ? "Your invitation is ready." : "Your little universe is ready.";
  document.getElementById("result").hidden = false;
  giftUnlocked = previewed
    ? JSON.stringify(gift) === JSON.stringify(await window.ScanoraGiftCodec.decode(previewed.token))
    : !fixedNiche || niche === fixedNiche;
  purchase.hidden = !previewed || giftUnlocked;
  document.getElementById("result-error").textContent = "";
  if (!restore) saveUnlocked(giftUrl, paymentId, order);
  const qrActions = document.getElementById("qr-actions");
  if (qrActions) qrActions.hidden = isWish;
  await (isWish ? renderGiftCard(giftUrl, gift, revision) : renderQr(giftUrl)).catch((error) => {
    console.error("Could not generate the share image:", error);
    if (revision !== giftCardRevision) return;
    document.getElementById("result-error").textContent =
      isWish ? `${error.message} Your gift link is ready to share.`
        : "Your link is ready, but the QR code could not be generated. Copy or share the link above.";
  });
  document.getElementById("result").scrollIntoView({ behavior: "smooth" });
}
async function renderGiftCard(url, gift, revision) {
  const share = document.getElementById("share-gift-card");
  const download = document.getElementById("download-gift-card");
  const { canvas, blob } = await makeGiftCard(url, gift, window.ScanoraQRCode);
  if (revision !== giftCardRevision) return;
  const preview = document.getElementById("gift-card-preview");
  preview.width = canvas.width;
  preview.height = canvas.height;
  preview.getContext("2d").drawImage(canvas, 0, 0);
  preview.hidden = false;
  giftCardFile = new File([blob], "scanora-gift.png", { type: "image/png" });
  giftCardObjectUrl = URL.createObjectURL(blob);
  download.href = giftCardObjectUrl;
  download.hidden = false;
  share.disabled = false;
}
async function renderQr(url) {
  const resultActions = document.getElementById("whatsapp").closest(".actions");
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
  qrActions.hidden = false;
  await window.ScanoraQRCode.toCanvas(document.getElementById("gift-qr"), url, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: "M"
  });
}
document.getElementById("share-gift-card").addEventListener("click", async () => {
  const status = document.getElementById("gift-card-status");
  const url = document.getElementById("gift-url").value;
  if (!giftCardFile) {
    status.textContent = "Your gift image is not ready yet. You can still send the link below.";
    return;
  }
  const shareData = {
    files: [giftCardFile],
    text: `A little surprise, made just for you. Open it here: ${url}`
  };
  let canShare = false;
  try {
    canShare = typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" && navigator.canShare(shareData);
  } catch (error) {
    console.error("Could not check image sharing support:", error);
  }
  if (!canShare) {
    status.textContent = "Download the gift image, then attach it in WhatsApp. Use “Send link on WhatsApp” to send the link too.";
    return;
  }
  try {
    await navigator.share(shareData);
    status.textContent = "If the link wasn't included with the image, send it using “Send link on WhatsApp” below.";
  } catch (error) {
    if (error.name === "AbortError") return;
    console.error("Could not share the gift image:", error);
    status.textContent = "Could not open sharing. Download the image and attach it in WhatsApp, then send the link too.";
  }
});
function setPendingOrder(order) {
  pendingOrder = order;
  const saved = writeStored(recoveryKey, JSON.stringify(order));
  if (saved === 0) {
    errorNode.textContent = "Please keep checkout open until your gift link appears; this browser could not save your checkout details.";
  }
  return saved;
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
  await deliverOrder(completedOrder);
}
async function deliverOrder(order) {
  const gift = await window.ScanoraGiftCodec.decode(order.giftToken);
  if (gift.template !== order.template) throw new Error("The saved gift does not match the paid template.");
  await showResult(window.ScanoraGiftCodec.giftUrl(order.giftToken), { paymentId: order.paymentId, order });
  if (pendingOrder?.orderId === order.orderId) {
    clearRecovery();
    pendingOrder = undefined;
  }
}
function paymentProblem(error) {
  console.error("Payment confirmation could not finish:", error);
  showPaymentMessage("We could not confirm payment yet. Please try again shortly, or contact us if you were charged.");
}
function showPaymentMessage(message) {
  if (message || errorNode.textContent === paymentMessage) errorNode.textContent = message;
  paymentMessage = message;
}
function checkPendingPayment() {
  if (paymentCheck) return paymentCheck;
  if (!pendingOrder) return Promise.resolve("none");
  const order = pendingOrder;
  paymentCheck = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 1500));
      let data;
      try {
        data = await api(order.provider === "cashfree" ? "/api/cashfree-check-order" : "/api/check-order", {
          order_id: order.orderId,
          template_type: order.templateType || templateTypeFor(order.niche)
        });
      } catch (error) {
        if (attempt < 2 && (!error.status || error.status >= 500)) {
          console.warn("Retrying delayed payment verification:", error);
          continue;
        }
        throw error;
      }
      if (data.order_id !== order.orderId || !["paid", "pending", "unpaid", "expired"].includes(data.state) ||
          (data.state === "expired" && order.provider !== "cashfree")) {
        throw new Error("The payment service returned an invalid checkout status.");
      }
      if (data.state === "paid") {
        await deliverOrder(order);
        showPaymentMessage("");
        return "paid";
      }
      if (data.state === "unpaid") return "unpaid";
      if (data.state === "expired") {
        if (pendingOrder?.orderId === order.orderId) {
          clearRecovery();
          pendingOrder = undefined;
        }
        return "expired";
      }
    }
    return "pending";
  })().finally(() => { paymentCheck = undefined; });
  return paymentCheck;
}
async function checkPaymentAutomatically() {
  if (!pendingOrder || checkoutOpen) return;
  try {
    const state = await checkPendingPayment();
    if (state === "pending") {
      showPaymentMessage(delayedPaymentMessage);
    } else showPaymentMessage("");
  } catch (error) { paymentProblem(error); }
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
  const ready = Boolean(fixedNiche) && requested && Boolean(previewed);
  document.getElementById("template-chooser").hidden = Boolean(fixedNiche);
  document.getElementById("personalisation").hidden = !fixedNiche || ready;
  document.getElementById("checkout").hidden = !ready;
  if (ready) {
    updateSummary(previewed);
    const personalLetter = (previewed.letter || "").trim();
    document.getElementById("checkout-letter-row").hidden = !personalLetter;
    letterPreview.textContent = personalLetter;
    letterPreview.classList.remove("is-expanded");
    letterToggle.setAttribute("aria-expanded", "false");
    letterToggle.textContent = "Read more";
    updateLetterToggle();
    document.getElementById("checkout").scrollIntoView({ block: "start" });
    document.getElementById("checkout").focus({ preventScroll: true });
  } else if (requested && fixedNiche) {
    errorNode.textContent = "Please preview your gift before unlocking it.";
  }
}
function updateSummary(gift) {
  document.querySelector(".checkout-summary dt").textContent = gift.template === "wedding" ? "Names:" : "Wish:";
  document.getElementById("checkout-wish").textContent = gift.template === "wedding"
    ? `${gift.partner2} & ${gift.partner1}` : gift.wish;
  const dateRow = document.getElementById("checkout-date").parentElement;
  dateRow.hidden = gift.template === "christmas";
  document.getElementById("checkout-date").textContent = gift.date ? gift.date.split("-").reverse().join("/") : "";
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
    description: order.template === "wedding" ? "Digital wedding invitation" : "Personalized gift",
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
        console.error("Checkout confirmation failed:", error);
        checkoutOpen = false;
        await checkPaymentAutomatically();
        if (pendingOrder) paymentProblem(error);
      } finally {
        checkoutOpen = false;
        purchase.disabled = false;
      }
    },
    modal: { ondismiss: () => {
      checkoutOpen = false;
      purchase.disabled = false;
      persistForm();
      void checkPaymentAutomatically();
    } },
    theme: { color: "#74344c" }
  });
  checkout.on("payment.failed", async (response) => {
    console.error("Razorpay checkout reported a failed payment:", response.error?.code);
    persistForm();
    try {
      const state = await checkPendingPayment();
      if (state === "unpaid" && pendingOrder?.orderId === order.orderId) {
        showPaymentMessage("Payment did not complete. You can try again.");
      }
      else if (state === "pending") {
        showPaymentMessage(delayedPaymentMessage);
      }
    } catch (error) { paymentProblem(error); }
  });
  if (giftForCheckout) updateSummary(giftForCheckout);
  checkoutOpen = true;
  checkout.open();
}
async function launchCashfree(order, giftForCheckout) {
  await loadCashfree();
  if (!setPendingOrder(order)) {
    throw new Error("Please enable browser storage before paying so your gift can be restored after checkout.");
  }
  if (giftForCheckout) updateSummary(giftForCheckout);
  checkoutOpen = true;
  const cashfree = window.Cashfree({ mode: order.mode });
  const result = await cashfree.checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: "_self" });
  checkoutOpen = false;
  if (result?.error) {
    console.error("Cashfree checkout could not open:", result.error.code || "checkout error");
    throw new Error("The secure checkout could not open. Please try again.");
  }
  await checkPaymentAutomatically();
}
async function restoreUnlocked() {
  const stored = readStored(unlockedKey);
  if (!stored) return false;
  try {
    const saved = JSON.parse(stored);
    const token = decodeURIComponent(new URL(saved.url, location.origin).hash.slice(1));
    if (token.startsWith("b1.")) {
      console.warn("An unlocked link for a removed template was ignored.");
      return false;
    }
    const gift = await window.ScanoraGiftCodec.decode(token);
    if (!["gift", "wedding", "christmas"].includes(gift.template)) {
      console.warn("An unlocked link for a removed template was ignored.");
      return false;
    }
    await showResult(saved.url, { order: saved.order, restore: true });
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
    if (!["gift", "wedding", "christmas"].includes(value.template)) {
      console.warn("A saved checkout for a removed template was ignored.");
      clearRecovery();
      return;
    }
    pendingOrder = value;
  } catch (error) {
    paymentProblem(error);
  }
}
function updateNicheFromState() {
  updateNiche();
  updateLetterChoice();
}
async function collectPreviewTokenFromSession() {
  const token = sessionStorage.getItem(previewTokenKey);
  if (!token) return undefined;
  if (!token.startsWith("b1.")) {
    const gift = await window.ScanoraGiftCodec.decode(token);
    if (["gift", "wedding", "christmas"].includes(gift.template)) return gift;
  }
  console.warn("A preview for a removed template was ignored.");
  removeStored(previewTokenKey, ["sessionStorage"]);
  removeStored(previewKey, ["sessionStorage"]);
  return undefined;
}
function setPreviewReady(gift, token) {
  previewed = { ...gift, token };
  giftUnlocked = Boolean(unlockedGift) && JSON.stringify(gift) === JSON.stringify(unlockedGift);
  purchase.hidden = giftUnlocked;
  purchase.disabled = false;
  updateSummary(previewed);
}
async function start() {
  if (fixedNiche) restoreForm();
  if (fixedNiche) {
    document.querySelector('#checkout a[href="/preview"]').href = `/preview?t=${templateCode}`;
    document.querySelector('#checkout a[href="/"]').href = `/?t=${templateCode}`;
  }
  window.addEventListener("hashchange", showCheckout);
  await restoreUnlocked();
  await restorePendingPayment();
  const sessionPreview = await collectPreviewTokenFromSession();
  if (sessionPreview && fixedNiche && sessionPreview.niche === fixedNiche) {
    const token = sessionStorage.getItem(previewTokenKey);
    setPreviewReady(sessionPreview, token);
  } else if (!sessionPreview) {
    const legacy = sessionStorage.getItem(previewKey);
    if (legacy && !previewed) {
      const gift = JSON.parse(legacy);
      if (isRemovedTemplate(gift)) {
        console.warn("A legacy preview for a removed template was ignored.");
        removeStored(previewKey, ["sessionStorage"]);
      } else if (fixedNiche === "gift" && (gift.niche || "gift") === "gift") {
        const token = await window.ScanoraGiftCodec.encode({ v: 2, niche: nicheSelect.value, template: "gift",
          recipient: gift.name || "My love", sender: "My love", wish: gift.wish, date: gift.date, letter: gift.letter || "" });
        setPreviewReady(gift, token);
      }
    }
  }
  showCheckout();
  await checkPaymentAutomatically();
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
    location.href = fixedNiche ? `/preview?t=${templateCode}` : "/preview";
  } catch (error) { errorNode.textContent = error.message; }
});
purchase.addEventListener("click", async () => {
  if (purchaseBusy || checkoutOpen || giftUnlocked) return;
  errorNode.textContent = "";
  if (!previewed) { errorNode.textContent = "Please preview your gift first."; return; }
  const consent = document.getElementById("policy-accept");
  if (!consent.checked) {
    errorNode.textContent = "Please accept the Terms & Conditions and Refund Policy before paying.";
    consent.reportValidity();
    return;
  }
  persistForm();
  purchaseBusy = true;
  purchase.disabled = true;
  const buttonLabel = purchase.textContent;
  purchase.textContent = "Please wait...";
  const giftForCheckout = previewed;
  try {
    if (pendingOrder) {
      const state = await checkPendingPayment();
      if (state === "paid") return;
      if (state === "pending") {
        showPaymentMessage(delayedPaymentMessage);
        return;
      }
      if (previewed !== giftForCheckout) throw new Error("Your details changed. Please preview your gift again.");
      if (pendingOrder?.template === giftForCheckout.template) {
        const order = { ...pendingOrder, giftToken: giftForCheckout.token };
        if (order.provider === "cashfree") await launchCashfree(order, giftForCheckout);
        else await launchCheckout(order, giftForCheckout);
        return;
      }
    }
    const phone = document.getElementById("checkout-phone");
    if (!phone.reportValidity()) return;
    await loadCashfree();
    if (previewed !== giftForCheckout) throw new Error("Your details changed. Please preview your gift again.");
    const order = await api("/api/cashfree-create-order", {
      ref: shopRef, templateType: templateTypeFor(nicheSelect.value), phone: phone.value
    });
    if (!/^sc_[a-f0-9]{32}$/.test(order.order_id || "") ||
        typeof order.payment_session_id !== "string" || !order.payment_session_id.startsWith("session_") ||
        !["sandbox", "production"].includes(order.mode)) {
      throw new Error("The payment service returned an invalid order.");
    }
    const paymentOrder = {
      provider: "cashfree",
      orderId: order.order_id,
      paymentSessionId: order.payment_session_id,
      mode: order.mode,
      amount: priceFor[nicheSelect.value] * 100,
      currency: "INR",
      niche: nicheSelect.value,
      template: templateFor(nicheSelect.value),
      templateType: templateTypeFor(nicheSelect.value),
      shopRef,
      giftToken: giftForCheckout.token
    };
    await launchCashfree(paymentOrder, giftForCheckout);
  } catch (error) {
    console.error("Could not continue checkout:", error);
    checkoutOpen = false;
    if (pendingOrder) paymentProblem(error);
    else errorNode.textContent = error.message;
    persistForm();
  } finally {
    purchaseBusy = false;
    purchase.disabled = checkoutOpen;
    purchase.textContent = buttonLabel;
  }
});
window.addEventListener("online", () => { void checkPaymentAutomatically(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void checkPaymentAutomatically();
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
updateNiche();
start().catch((error) => { errorNode.textContent = error.message; });
