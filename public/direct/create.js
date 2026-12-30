"use strict";

import { makeGiftCard } from "./gift-card.js";
import { templatePrices } from "../../templates/shared/pricing.mjs";

const form = document.getElementById("create-form");
const errorNode = document.getElementById("form-error");
const purchase = document.getElementById("purchase");
const recoveryKey = "scanora-payment-recovery-v1";
const previewKey = "scanora-preview-v1";
const previewTokenKey = "scanora-preview-token-v2";
const formStateKey = "scanora-form-state-v2";
const unlockedKey = "scanora-unlocked-v2";
const giftHistoryKey = "scanora-gift-history-v1";
const newGiftKey = "scanora-new-gift-v1";
const shopRefKey = "scanora-shop-ref-v1";
const fieldShell = form.querySelector(".creator-fields");
const wishLabel = form.elements.wish.closest("label");
const togetherNamesFields = document.getElementById("together-names-fields");
const invitationFields = document.getElementById("invitation-fields");
const dateFields = form.querySelector(".date-fields");
const newYearField = document.getElementById("new-year-field");
const letterChoice = form.querySelector(".letter-choice");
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
  ["gift", "Wish"], ["newyear", "New Year"], ["love", "Together"], ["wedding", "Invitation"]
];
for (const [value, label] of nicheChoices) {
  const option = document.createElement("option");
  option.value = value; option.textContent = label;
  nicheSelect.append(option);
}
fieldShell.prepend(nicheSelectLabel);
const params = new URLSearchParams(location.search);
const templateCodes = new Map([["u", "gift"], ["n", "newyear"], ["l", "love"], ["w", "wedding"]]);
const adminMode = location.pathname === "/ramvanumu";
const creatorPath = adminMode ? "/ramvanumu" : "/";
const previewPath = adminMode ? "/ramvanumu/preview" : "/preview";
const templateCode = params.get("t");
const fixedNiche = templateCodes.get(templateCode);
const viewingGifts = params.get("view") === "gifts";
let newGift = false;
let showingSavedGift = false;
if (adminMode) {
  document.querySelector(".brand").href = creatorPath;
  document.getElementById("create-another").href = `${creatorPath}?new=1`;
  document.getElementById("my-gifts").href = `${creatorPath}?view=gifts`;
  document.querySelector('#saved-gifts a[href="/?new=1"]').href = `${creatorPath}?new=1`;
}
document.getElementById("template-chooser").hidden = Boolean(fixedNiche);
document.getElementById("personalisation").hidden = !fixedNiche;
document.querySelectorAll("[data-template-code]").forEach((link) => {
  const url = new URL(location.href);
  url.searchParams.delete("n");
  url.searchParams.delete("new");
  url.searchParams.delete("view");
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
    (gift?.template && !["gift", "love", "wedding"].includes(gift.template)) ||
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
let giftCardObjectUrl;
let qrObjectUrl;
let giftCardRevision = 0;
const delayedPaymentMessage = "Payment confirmation is taking a little longer. Please try again shortly, or contact us if you were charged.";
let giftUnlocked = false;
let price = templatePrices.gift;
let savingForm = false;
function templateFor(niche) {
  return niche === "newyear" ? "gift" : niche;
}
function templateTypeFor(niche) {
  return templateFor(niche);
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
function updateNiche() {
  const niche = nicheSelect.value;
  const isNewYear = niche === "newyear";
  const isWish = niche === "gift" || isNewYear;
  const hasNames = niche === "love";
  const isInvitation = niche === "wedding";
  specialFields.replaceChildren();
  specialFields.hidden = niche !== "wedding";
  wishLabel.hidden = !isWish;
  form.elements.wish.disabled = !isWish;
  togetherNamesFields.hidden = !hasNames;
  togetherNamesFields.querySelectorAll("input").forEach((input) => {
    input.disabled = !hasNames;
    input.required = hasNames;
  });
  invitationFields.hidden = !isInvitation;
  invitationFields.querySelectorAll("input").forEach((input) => {
    input.disabled = !isInvitation;
    input.required = isInvitation;
  });
  form.elements.wish.required = isWish;
  form.elements.letter.required = false;
  form.elements.letter.maxLength = 500;
  dateFields.hidden = isNewYear;
  form.elements.date.disabled = isNewYear;
  newYearField.hidden = !isNewYear;
  form.elements.newYear.disabled = !isNewYear;
  form.elements.newYear.required = isNewYear;
  if (isNewYear && !form.elements.newYear.value) {
    form.elements.newYear.value = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date());
  }
  form.elements.date.required = isInvitation;
  letterChoice.hidden = niche === "wedding";
  updateLetterChoice();
  if (isWish) {
    document.querySelector(".form-card .eyebrow").textContent = isNewYear ? "A NEW YEAR, MADE PERSONAL" : "A WISH, MADE PERSONAL";
    document.querySelector("#checkout .eyebrow").textContent = isNewYear ? "YOUR NEW YEAR WISH IS READY" : "YOUR WISH IS READY";
    setLabel(wishLabel, form.elements.wish, "Your wish");
    form.elements.wish.placeholder = isNewYear ? "e.g. Happy New Year, Priya!" : "e.g. Happy Anniversary Ram & Satya, Happy Birthday Priya";
    originalDateLegend.textContent = "Your special date (optional)";
    form.elements.date.setAttribute("aria-label", "Your special date (optional)");
  } else if (niche === "love") {
    document.querySelector(".form-card .eyebrow").textContent = "A CONNECTION, MADE PERSONAL";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR GIFT IS READY";
    originalDateLegend.textContent = "Your special date (optional)";
    form.elements.date.setAttribute("aria-label", "Your special date (optional)");
  } else if (niche === "wedding") {
    document.querySelector(".form-card .eyebrow").textContent = "A DAY TO REMEMBER, MADE FOR YOU";
    document.querySelector("#checkout .eyebrow").textContent = "YOUR INVITATION IS READY";
    makeInput("venue", "Venue or online link", { max: 120, required: true });
    makeInput("message", "Invitation message (optional)", { max: 500, type: "textarea" });
    form.elements.wish.required = false;
    originalDateLegend.textContent = "Event date";
    form.elements.date.setAttribute("aria-label", "Event date");
    letterChoice.hidden = letterEditor.hidden = true;
  }
  price = templatePrices[templateFor(niche)];
  purchase.textContent = `Pay ₹${price} & unlock ${niche === "wedding" ? "page" : "gift"}`;
  document.getElementById("price-hint").firstChild.nodeValue = adminMode
    ? "Create this gift for free. " : `Free preview. ₹${price} one-time. `;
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
function parseNames(value) {
  return (value || "").split(",").map((name) => name.trim()).filter(Boolean);
}
function details() {
  const values = Object.fromEntries(new FormData(form));
  const niche = nicheSelect.value;
  const date = form.elements.date.value;
  if (niche === "wedding" && new Date(`${date}T00:00:00`) < new Date(new Date().toDateString())) {
    throw new Error("Event date must be today or later.");
  }
  if (niche === "gift" || niche === "newyear") {
    return {
      v: 2, niche, template: "gift",
      wish: values.wish.trim(), date: niche === "newyear" ? `${Number(values.newYear)}-01-01` : date,
      letter: values.letter?.trim() || "", occasion: "couple"
    };
  }
  if (niche === "love") {
    const names = parseNames(values.togetherNames);
    if (!names.length) throw new Error("Please enter at least one name.");
    const wish = names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}` : names[0];
    return {
      v: 2, niche, template: "love", bond: 1, together: 1, names, wish, date,
      letter: values.letter?.trim() || "", occasion: "anniversary"
    };
  }
  if (niche === "wedding") {
    const hosts = parseNames(values.hosts).join(", ");
    if (!values.eventName?.trim() || !hosts || !values.venue?.trim()) {
      throw new Error("Please complete the occasion, names, date and venue or online link.");
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(values.venue.trim())) {
      let onlineUrl;
      try { onlineUrl = new URL(values.venue.trim()); }
      catch { throw new Error("Please enter a valid HTTPS online link."); }
      if (onlineUrl.protocol !== "https:" || onlineUrl.username || onlineUrl.password) {
        throw new Error("Please enter a valid HTTPS online link.");
      }
    }
    return {
      v: 2, niche, template: "wedding", invitation: 1, eventName: values.eventName.trim(), hosts,
      wish: values.eventName.trim(), date,
      venue: values.venue.trim(), mapUrl: window.ScanoraGiftCodec.mapUrl(values.venue.trim()),
      letter: values.message?.trim() || "", occasion: "wedding"
    };
  }
  throw new Error("Please choose Wish, Together or Invitation.");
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
      form.elements.date.value = gift.date || "";
      form.elements.letter.value = gift.letter || "";
      if (gift.niche === "love") {
        form.elements.togetherNames.value = gift.together === 1 && Array.isArray(gift.names)
          ? gift.names.join(", ") : [gift.partner2, gift.partner1].filter(Boolean).join(", ");
      } else if (gift.niche === "wedding") {
        form.elements.eventName.value = gift.eventName || "Wedding";
        form.elements.hosts.value = gift.hosts || [gift.partner2, gift.partner1].filter(Boolean).join(" & ");
        form.elements.venue.value = gift.venue || "";
        form.elements.message.value = gift.letter || "";
      }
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
    if (!Object.hasOwn(state.values || {}, "date")) {
      const { day, month, year } = state.values || {};
      if (day || month || year) {
        const date = `${year || ""}-${String(month || "").padStart(2, "0")}-${String(day || "").padStart(2, "0")}`;
        form.elements.date.value = date;
        if (form.elements.date.value !== date || !form.elements.date.validity.valid) {
          form.elements.date.value = "";
          errorNode.textContent = "Please enter your saved date again.";
        }
      }
    }
    if (savedNiche === "love" && !state.values?.togetherNames && (state.values?.partner1 || state.values?.partner2)) {
      form.elements.togetherNames.value = [state.values.partner2, state.values.partner1].filter(Boolean).join(", ");
    }
    if (savedNiche === "wedding" && (state.values?.partner1 || state.values?.partner2)) {
      if (!state.values.eventName) form.elements.eventName.value = "Wedding";
      if (!state.values.hosts) form.elements.hosts.value = [state.values.partner2, state.values.partner1].filter(Boolean).join(" & ");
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
function readGiftHistory() {
  const raw = readStored(giftHistoryKey);
  if (!raw) return [];
  const history = JSON.parse(raw);
  if (!Array.isArray(history) || history.some((entry) => !entry || typeof entry.url !== "string" || !validGiftUrl(entry.url))) {
    throw new Error("Saved gifts could not be read. Please keep your downloaded images safe.");
  }
  return history;
}
function saveGiftHistory(value) {
  const history = readGiftHistory();
  const previous = readStored(unlockedKey);
  if (previous) {
    const saved = JSON.parse(previous);
    if (typeof saved.url === "string" && validGiftUrl(saved.url) && !history.some((entry) => entry.url === saved.url)) {
      history.push({ url: saved.url, savedAt: saved.savedAt || "" });
    }
  }
  if (!history.some((entry) => entry.url === value.url)) history.push({ url: value.url, savedAt: value.savedAt });
  if (writeStored(giftHistoryKey, JSON.stringify(history), ["localStorage"]) === 0) {
    throw new Error("This browser could not save your gift history. Download your image now and keep this page open.");
  }
}
function saveUnlocked(url, paymentId, order) {
  const value = { url, paymentId, order: order || null, savedAt: new Date().toISOString() };
  saveGiftHistory(value);
  if (writeStored(unlockedKey, JSON.stringify(value)) === 0) throw new Error("This browser could not save your gift. Download your image now and keep this page open.");
  document.getElementById("my-gifts").hidden = false;
}
async function showResult(url, { paymentId = "", order = null, restore = false } = {}) {
  if (!validGiftUrl(url)) throw new Error("The returned gift link is invalid.");
  const giftUrl = new URL(url, location.origin).href;
  const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(new URL(giftUrl).hash.slice(1)));
  unlockedGift = gift;
  const revision = ++giftCardRevision;
  if (giftCardObjectUrl) URL.revokeObjectURL(giftCardObjectUrl);
  if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
  giftCardObjectUrl = undefined;
  qrObjectUrl = undefined;
  document.getElementById("download-gift-card").hidden = true;
  document.getElementById("download-qr").hidden = true;
  document.getElementById("gift-card-preview").hidden = true;
  const niche = gift.template;
  const isWish = niche === "gift";
  showingSavedGift = true;
  document.getElementById("create-another").hidden = false;
  document.getElementById("gift-card-result").hidden = false;
  document.getElementById("result").setAttribute("aria-label", niche === "wedding"
    ? "Your invitation is ready" : "Your gift is ready");
  document.getElementById("result").hidden = false;
  giftUnlocked = previewed
    ? JSON.stringify(gift) === JSON.stringify(await window.ScanoraGiftCodec.decode(previewed.token))
    : !fixedNiche || (gift.niche === "newyear" ? "newyear" : gift.template) === fixedNiche;
  purchase.hidden = !previewed || giftUnlocked;
  showCheckout();
  document.getElementById("result-error").textContent = "";
  let saved = true;
  if (!restore) {
    try { saveUnlocked(giftUrl, paymentId, order); }
    catch (error) {
      console.error("Could not save the unlocked gift:", error);
      errorNode.textContent = error.message;
      saved = false;
    }
  }
  await renderGiftCard(giftUrl, {
    ...gift, wish: isWish || gift.invitation === 1 || gift.together === 1 ? gift.wish : `${gift.partner2} & ${gift.partner1}`
  }, revision).catch((error) => {
    console.error("Could not generate the share image:", error);
    if (revision !== giftCardRevision) return;
    document.getElementById("result-error").textContent = `${error.message} Contact support for help recovering your gift.`;
  });
  document.getElementById("result").scrollIntoView({ behavior: "smooth" });
  return saved;
}
async function renderGiftCard(url, gift, revision) {
  const download = document.getElementById("download-gift-card");
  const { canvas, blob, qrBlob } = await makeGiftCard(url, gift, window.ScanoraQRCode);
  if (revision !== giftCardRevision) return;
  const preview = document.getElementById("gift-card-preview");
  const isWedding = gift.template === "wedding";
  preview.setAttribute("aria-label", isWedding ? "Your personalised invitation card with a QR code" : "Your personalised gift card with a QR code to open the surprise");
  download.download = isWedding ? "scanora-invitation.png" : "scanora-gift.png";
  download.setAttribute("aria-label", isWedding ? "Download invitation card" : "Download gift card");
  download.title = isWedding ? "Download invitation card" : "Download gift card";
  preview.width = canvas.width;
  preview.height = canvas.height;
  preview.getContext("2d").drawImage(canvas, 0, 0);
  preview.hidden = false;
  giftCardObjectUrl = URL.createObjectURL(blob);
  download.href = giftCardObjectUrl;
  download.hidden = false;
  qrObjectUrl = URL.createObjectURL(qrBlob);
  const qrDownload = document.getElementById("download-qr");
  qrDownload.href = qrObjectUrl;
  qrDownload.hidden = false;
}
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
  const saved = await showResult(window.ScanoraGiftCodec.giftUrl(order.giftToken), { paymentId: order.paymentId, order });
  if (saved) {
    removeStored(newGiftKey, ["sessionStorage"]);
    newGift = false;
  }
  if (saved && pendingOrder?.orderId === order.orderId) {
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
function showCheckout() {
  const requested = location.hash === "#purchase";
  const ready = Boolean(fixedNiche) && requested && Boolean(previewed) && !giftUnlocked;
  document.body.classList.toggle("result-mode", giftUnlocked);
  document.getElementById("template-chooser").hidden = Boolean(fixedNiche) || viewingGifts || showingSavedGift;
  document.getElementById("saved-gifts").hidden = !viewingGifts || showingSavedGift;
  document.getElementById("personalisation").hidden = !fixedNiche || ready || giftUnlocked || showingSavedGift;
  document.getElementById("checkout").hidden = !ready;
  if (ready) {
    document.getElementById("checkout").scrollIntoView({ block: "start" });
    document.getElementById("checkout").focus({ preventScroll: true });
  } else if (requested && fixedNiche && !giftUnlocked) {
    errorNode.textContent = "Please preview your gift before unlocking it.";
  }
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
    description: order.template === "wedding" ? "Digital invitation" : "Personalized gift",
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
  checkoutOpen = true;
  checkout.open();
}
async function launchCashfree(order, giftForCheckout) {
  await loadCashfree();
  if (!setPendingOrder(order)) {
    throw new Error("Please enable browser storage before paying so your gift can be restored after checkout.");
  }
  checkoutOpen = true;
  const cashfree = window.Cashfree({ mode: order.mode });
  const result = await cashfree.checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: "_self" });
  if (result?.error) throw new Error("Payment checkout could not open. We will check its status before you can retry.");
  checkoutOpen = false;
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
    if (!["gift", "love", "wedding"].includes(gift.template)) {
      console.warn("An unlocked link for a removed template was ignored.");
      return false;
    }
    if (newGift || viewingGifts || !fixedNiche ||
        (gift.niche === "newyear" ? "newyear" : gift.template) !== fixedNiche) return false;
    await showResult(saved.url, { order: saved.order, restore: true });
    return true;
  } catch (error) {
    console.error("Saved unlocked link is invalid:", error);
    errorNode.textContent = "A saved gift link could not be restored. Please use a copy you saved after payment.";
    return false;
  }
}
async function showSavedGifts() {
  const list = document.getElementById("saved-gifts-list");
  const error = document.getElementById("saved-gifts-error");
  list.replaceChildren();
  try {
    const history = readGiftHistory();
    const raw = readStored(unlockedKey);
    if (raw) {
      const saved = JSON.parse(raw);
      if (typeof saved.url === "string" && validGiftUrl(saved.url) && !history.some((entry) => entry.url === saved.url)) {
        history.push({ url: saved.url, savedAt: saved.savedAt || "" });
      }
    }
    document.getElementById("my-gifts").hidden = history.length === 0;
    if (!viewingGifts) return;
    if (!history.length) {
      list.textContent = "No gifts are saved in this browser yet.";
      return;
    }
    for (const entry of history.reverse()) {
      const token = decodeURIComponent(new URL(entry.url, location.origin).hash.slice(1));
      const gift = await window.ScanoraGiftCodec.decode(token);
      const row = document.createElement("div");
      row.className = "saved-gift";
      const label = document.createElement("span");
      const name = gift.template === "gift" || gift.together === 1 ? gift.wish : gift.invitation === 1 ? gift.eventName :
        [gift.partner2, gift.partner1].filter(Boolean).join(" & ");
      const type = gift.niche === "newyear" ? "New Year" : gift.template === "wedding" && gift.invitation !== 1 ? "Wedding" :
        { gift: "Wish", love: "Together", wedding: "Invitation" }[gift.template] || "Gift";
      label.textContent = `${type}: ${name || "Your gift"}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary";
      button.textContent = "View image";
      button.addEventListener("click", () => {
        showResult(entry.url, { restore: true }).catch((failure) => {
          console.error("Could not open the saved gift:", failure);
          error.textContent = "This saved gift could not be opened. Please use your downloaded image.";
        });
      });
      row.append(label, button);
      list.append(row);
    }
  } catch (failure) {
    console.error("Could not load saved gifts:", failure);
    error.textContent = "Saved gifts could not be loaded. Please use your downloaded images.";
    document.getElementById("my-gifts").hidden = false;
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
    if (!["gift", "love", "wedding"].includes(value.template)) {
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
    if (["gift", "love", "wedding"].includes(gift.template)) return gift;
  }
  console.warn("A preview for a removed template was ignored.");
  removeStored(previewTokenKey, ["sessionStorage"]);
  removeStored(previewKey, ["sessionStorage"]);
  return undefined;
}
function setPreviewReady(gift, token) {
  previewed = { ...gift, token };
  giftUnlocked = !newGift && Boolean(unlockedGift) && JSON.stringify(gift) === JSON.stringify(unlockedGift);
  purchase.hidden = giftUnlocked;
  purchase.disabled = false;
}
async function start() {
  if (params.get("new") === "1") {
    try {
      sessionStorage.setItem(newGiftKey, "1");
      for (const key of [formStateKey, previewKey, previewTokenKey]) sessionStorage.removeItem(key);
      history.replaceState(null, "", creatorPath);
    } catch (error) {
      console.error("Could not start a new gift:", error);
      errorNode.textContent = "This browser could not start a fresh gift. Please enable browser storage.";
      return;
    }
  }
  try { newGift = sessionStorage.getItem(newGiftKey) === "1"; }
  catch (error) {
    console.error("Could not read the new gift state:", error);
    errorNode.textContent = "This browser could not restore your gift session. Please enable browser storage.";
    return;
  }
  if (fixedNiche) restoreForm();
  if (fixedNiche) {
    document.querySelector('#checkout a[href="/preview"]').href = `${previewPath}?t=${templateCode}`;
    document.querySelector('#checkout a[href="/"]').href = `${creatorPath}?t=${templateCode}`;
  }
  window.addEventListener("hashchange", showCheckout);
  await restoreUnlocked();
  await showSavedGifts();
  if (!adminMode) await restorePendingPayment();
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
  if (adminMode && location.hash === "#unlock" && previewed && previewed.niche === fixedNiche) {
    const saved = await showResult(window.ScanoraGiftCodec.giftUrl(previewed.token));
    if (saved) {
      removeStored(newGiftKey, ["sessionStorage"]);
      newGift = false;
    }
    history.replaceState(null, "", `${creatorPath}?t=${templateCode}`);
  } else {
    showCheckout();
  }
  if (!adminMode) await checkPaymentAutomatically();
}
form.addEventListener("input", () => {
  updateLetterChoice();
  invalidatePreview();
  persistForm();
  if (!letterChoice.hidden) {
    document.getElementById("letter-count").textContent = `${form.elements.letter.value.length} / 500 characters`;
  }
});
form.addEventListener("change", (event) => {
  if (event.target === nicheSelect) return;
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
    location.href = fixedNiche ? `${previewPath}?t=${templateCode}` : previewPath;
  } catch (error) { errorNode.textContent = error.message; }
});
purchase.addEventListener("click", async () => {
  if (purchaseBusy || checkoutOpen || giftUnlocked) return;
  errorNode.textContent = "";
  if (!previewed) { errorNode.textContent = "Please preview your gift first."; return; }
  const consent = document.getElementById("policy-accept");
  if (!consent.checked) {
    errorNode.textContent = "Please accept the Terms & Conditions and Refund Policy before paying.";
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
      if (state === "unpaid" && pendingOrder?.amount !== templatePrices[pendingOrder.template] * 100) {
        showPaymentMessage("The price has changed since this checkout started. Please contact us before paying again.");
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
    await loadCashfree();
    if (previewed !== giftForCheckout) throw new Error("Your details changed. Please preview your gift again.");
    const order = await api("/api/cashfree-create-order", {
      ref: shopRef, templateType: templateTypeFor(nicheSelect.value)
    });
    if (!/^sc_[a-f0-9]{32}$/.test(order.order_id || "") ||
        typeof order.payment_session_id !== "string" || !order.payment_session_id.startsWith("session_") ||
        !["sandbox", "production"].includes(order.mode) || order.amount !== price) {
      throw new Error("The payment service returned an invalid order.");
    }
    const paymentOrder = {
      provider: "cashfree",
      orderId: order.order_id,
      paymentSessionId: order.payment_session_id,
      mode: order.mode,
      amount: order.amount * 100,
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
    showCheckout();
  }
});
window.addEventListener("online", () => { if (!adminMode) void checkPaymentAutomatically(); });
document.addEventListener("visibilitychange", () => {
  if (!adminMode && document.visibilityState === "visible") void checkPaymentAutomatically();
});
nicheSelect.addEventListener("change", () => {
  updateNicheFromState();
  persistForm();
});
updateNiche();
start().catch((error) => { errorNode.textContent = error.message; });
