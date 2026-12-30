import { createOpeningConfetti } from "./opening-confetti.js";
import { templatePrices } from "../../templates/shared/pricing.mjs";

const el = (id) => document.getElementById(id);
const previewTokenKey = "scanora-preview-token-v2";
const previewStorageKey = "scanora-preview-v1";
const unlockedStorageKey = "scanora-unlocked-v2";
const newGiftKey = "scanora-new-gift-v1";
const adminPreview = location.pathname === "/ramvanumu/preview";
const isPreview = location.pathname === "/preview" || adminPreview;
let interval;
let activePreviewGift;
let originalPreviewAction;
const defaultLetter = "Life is made brighter by people like you, and today felt like the perfect moment to remind you how much you mean.\n\nThank you for the smiles, the memories, and the little moments that make life so much more special. They are worth holding close, today and for all the days to come.\n\nWherever life takes you, may you always find joy, kindness, and a reason to smile.";
const newYearLetter = "Here's to a new year filled with little joys, meaningful moments, and memories worth holding close.\n\nMay the days ahead bring you kindness, laughter, and new reasons to smile.\n\nWishing you a beautiful year, today and every day that follows.";
const loveLetter = "Every moment with you becomes a memory worth keeping.\n\nThank you for the love, laughter, and little moments we share. They make our story so special.\n\nHere's to all the memories still to come.";
const bondLetter = "Some people make life's moments more meaningful, simply by being there.\n\nThank you for the laughter, the memories, and the bond we share.\n\nHere's to all the moments still to come.";
const invitationLetter = "You're invited to share a special occasion with us.\n\nWe look forward to celebrating together.";
const weddingLetter = "With the blessings of our families and the love of those closest to us, we are beginning a beautiful new chapter together.\n\nYour presence would make this day even more meaningful. Please join us as we celebrate our wedding, share joyful moments, and make memories to cherish for years to come.\n\nWe look forward to celebrating with you and your family.";
function appendAction(parent, label, href, download = "") {
  const link = document.createElement("a");
  link.className = "secondary";
  link.textContent = label;
  link.href = href;
  link.rel = "noopener noreferrer";
  if (download) link.download = download;
  else link.target = "_blank";
  parent.append(link);
  return link;
}
function safeHttpsUrl(value, hosts = []) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password ||
        (hosts.length && !hosts.some((host) => url.hostname === host || url.hostname === `www.${host}`))) return "";
    return url.href;
  } catch { return ""; }
}
function weddingMapUrl(value) {
  const safe = safeHttpsUrl(value, ["maps.app.goo.gl", "maps.google.com", "google.com", "google.co.in"]);
  if (!safe) return "";
  const url = new URL(safe);
  if ((url.hostname === "google.com" || url.hostname === "www.google.com" ||
       url.hostname === "google.co.in" || url.hostname === "www.google.co.in") &&
      !/^\/maps(?:\/|$)/.test(url.pathname)) return "";
  return safe;
}
function previewGiftToken(url) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin || parsed.pathname !== "/g" || !parsed.hash) return null;
    return { url: parsed.href, token: decodeURIComponent(parsed.hash.slice(1)) };
  } catch (error) {
    console.warn("A saved unlocked link is invalid:", error);
    return null;
  }
}
async function findUnlockedForPreview(previewGift) {
  let previewToken = null;
  let newGift = false;
  try { previewToken = window.sessionStorage.getItem(previewTokenKey); }
  catch (error) { console.error("Could not read the saved preview token:", error); }
  try { newGift = window.sessionStorage.getItem(newGiftKey) === "1"; }
  catch (error) { console.error("Could not read the new gift state:", error); }

  const savedResults = [];
  for (const storageName of ["localStorage", "sessionStorage"]) {
    try {
      const saved = window[storageName].getItem(unlockedStorageKey);
      if (saved) savedResults.push(JSON.parse(saved));
    } catch (error) {
      console.error(`Could not read unlocked result from ${storageName}:`, error);
    }
  }

  for (const saved of savedResults) {
    if (!saved || typeof saved.url !== "string") continue;
    const candidate = previewGiftToken(saved.url);
    if (!candidate) continue;
    if (saved.order?.niche && saved.order.niche !== previewGift.niche) continue;
    if (saved.order?.template && saved.order.template !== previewGift.template) continue;
    if (candidate.token === previewToken) return { ...saved, url: candidate.url };
    if (newGift) continue;
    try {
      const unlockedGift = await window.ScanoraGiftCodec.decode(candidate.token);
      if (JSON.stringify(unlockedGift) === JSON.stringify(previewGift)) return { ...saved, url: candidate.url };
    } catch (error) {
      console.warn("Could not compare a saved unlocked link with this preview:", error);
    }
  }
  return null;
}
async function copyPreviewLink(url, button) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable.");
    await navigator.clipboard.writeText(url);
  } catch (error) {
    console.warn("Clipboard write failed; trying the browser copy fallback:", error);
    const field = document.createElement("textarea");
    field.value = url;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    let copied = false;
    try { copied = Boolean(document.execCommand?.("copy")); }
    catch (copyError) { console.warn("The browser copy fallback failed:", copyError); }
    field.remove();
    if (!copied) {
      window.prompt("Copy your unlocked link:", url);
      return;
    }
  }
  button.textContent = "Link Copied";
  window.setTimeout(() => { button.textContent = "Copy Link"; }, 1800);
}
function setPreviewRecovery(saved) {
  const banner = el("preview-banner");
  const actions = banner.querySelector(".preview-actions");
  if (!originalPreviewAction) originalPreviewAction = el("preview-unlock");
  if (!saved) {
    actions.replaceChildren(originalPreviewAction);
    banner.setAttribute("aria-label", "Preview actions");
    return;
  }
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "secondary";
  copy.textContent = "Copy Link";
  copy.addEventListener("click", () => copyPreviewLink(saved.url, copy));
  const shareText = `Your Scanora page is already unlocked: ${saved.url}`;
  const share = document.createElement("a");
  share.className = "secondary";
  share.textContent = "Share on WhatsApp";
  share.href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  share.target = "_blank";
  share.rel = "noopener noreferrer";
  const open = document.createElement("a");
  open.className = "secondary";
  open.textContent = "Open Final Link";
  open.href = saved.url;
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  actions.replaceChildren(copy, share, open);
  banner.setAttribute("aria-label", "Your page is already unlocked");
}
async function refreshPreviewRecovery() {
  if (!isPreview || !activePreviewGift || adminPreview) return;
  setPreviewRecovery(await findUnlockedForPreview(activePreviewGift));
}
function showWedding(gift) {
  const invitation = gift.invitation === 1;
  document.body.classList.add("wedding-gift");
  el("keepsake").setAttribute("aria-label", invitation ? `Invitation to ${gift.eventName}` : `Wedding of ${gift.partner2} and ${gift.partner1}`);
  document.querySelector(".heartbeat-panel").hidden = true;
  el("open-letter").setAttribute("aria-label", invitation ? "Open your invitation note" : "Open your wedding note");
  el("open-letter").querySelector(".reveal-label").firstChild.textContent = "A note for our guests ";
  el("timer-label").textContent = "COUNTING DOWN TO OUR WEDDING";
  el("heartbeat-label").textContent = "WEDDING";
  el("heartbeat-word").hidden = true;
  el("heartbeat-context").textContent = "";
  el("next-label").textContent = "OUR CELEBRATION";
  el("next-date").textContent = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric"
  }).format(window.GiftCalendar.startTimestamp(gift.date, gift.time, "Asia/Kolkata"));
  el("remaining").textContent = gift.time || "";
  el("progress").parentElement.hidden = true;
  const venue = document.querySelectorAll(".details-grid .detail")[1].querySelector("div");
  if (!/^https?:\/\//i.test(gift.venue.trim())) {
    const address = document.createElement("p");
    address.className = "soft-copy";
    address.textContent = gift.venue;
    venue.append(address);
  }
  const onlineUrl = invitation && safeHttpsUrl(gift.venue) && !weddingMapUrl(gift.venue) ? safeHttpsUrl(gift.venue) : "";
  const mapUrl = weddingMapUrl(gift.venue) || safeHttpsUrl(gift.mapUrl) || window.ScanoraGiftCodec.mapUrl(gift.venue);
  appendAction(venue, onlineUrl ? "Open online event" : "Open venue map", onlineUrl || mapUrl);
  el("letter-heading").textContent = invitation ? "You're invited" : "With love, " + [gift.partner2, gift.partner1].join(" & ");
}
function revealNewYear(gift, initialLetter) {
  const opening = el("video-opening");
  const fallback = el("opening-fallback");
  const keepsake = el("keepsake");
  const continueButton = el("opening-continue");
  opening.classList.add("new-year-opening");
  opening.hidden = initialLetter;
  el("video-opening-title").textContent = gift.wish;
  el("opening-tagline").textContent = "Here's to a beautiful year ahead.";
  el("opening-status").textContent = "";
  el("opening-play").hidden = true;
  continueButton.textContent = "Continue to your gift";
  let finished = false;
  let timeout;
  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    const focusWasInOpening = fallback.contains(document.activeElement);
    opening.classList.remove("is-playing");
    fallback.hidden = true;
    keepsake.inert = false;
    if (focusWasInOpening) keepsake.focus({ preventScroll: true });
  }
  continueButton.addEventListener("click", finish);
  if (initialLetter) {
    finish();
  } else {
    opening.classList.add("is-playing");
    keepsake.inert = true;
    fallback.hidden = false;
    timeout = setTimeout(finish, 10000);
  }
  return finish;
}
function revealCelebration(motion, gift, initialLetter) {
  if (gift.niche === "newyear") return revealNewYear(gift, initialLetter);
  const opening = el("video-opening");
  const video = el("opening-video");
  const surface = el("opening-surface");
  const frame = el("opening-end-frame");
  const title = el("video-opening-title");
  const partner = el("opening-partner");
  const fallback = el("opening-fallback");
  const status = el("opening-status");
  const playButton = el("opening-play");
  const continueButton = el("opening-continue");
  const keepsake = el("keepsake");
  const wedding = gift.template === "wedding";
  const invitation = wedding && gift.invitation === 1;
  const romantic = wedding || gift.template === "love";
  const together = gift.template === "love" && gift.together === 1;
  const name = invitation ? gift.eventName : together ? gift.names[0] : romantic ? gift.partner2 : gift.wish;
  title.textContent = name;
  partner.textContent = invitation ? gift.hosts : together ? gift.names.slice(1).join(", ") : romantic ? gift.partner1 : "";
  partner.hidden = !romantic || (together && gift.names.length === 1);
  el("opening-tagline").textContent = invitation ? "You're invited to celebrate." : gift.bond === 1 ? "A bond worth celebrating." : romantic ? "Two hearts. One beautiful story." : "The world is brighter because of you.";
  opening.classList.toggle("wedding-opening-video", romantic);
  opening.classList.toggle("wish-opening-video", !romantic);
  video.setAttribute("aria-label", romantic
    ? "Two teddy bears share a rose" : "A teddy bear brings a heart");
  const prefix = romantic ? "love" : "birthday";
  video.poster = `/${prefix}-start.svg`;
  frame.src = `/${prefix}-end.${romantic ? "png" : "jpg"}`;
  frame.alt = romantic ? "The teddy bears together" : "The teddy bear holding a heart";
  opening.hidden = initialLetter;
  let finished = false;
  let timeout;
  let confetti;
  let confettiTimer;
  function finish(useStill = true) {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    clearTimeout(confettiTimer);
    video.pause();
    if (useStill) frame.hidden = false;
    const before = surface.getBoundingClientRect();
    const focusWasInFallback = fallback.contains(document.activeElement);
    opening.classList.remove("is-playing");
    fallback.hidden = true;
    keepsake.inert = false;
    const after = surface.getBoundingClientRect();
    if (!motion.matches && before.width && after.width && typeof surface.animate === "function") {
      surface.animate([
        { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width})` },
        { transform: "translate(0, 0) scale(1)" }
      ], { duration: 850, easing: "cubic-bezier(.22,.61,.36,1)" });
    }
    if (confetti) {
      confetti.drizzle(false);
      if (motion.matches) confetti.stop();
      window.removeEventListener("resize", confetti.resize);
    }
    motion.removeEventListener("change", onMotionChange);
    if (focusWasInFallback) {
      keepsake.focus({ preventScroll: true });
    }
  }
  function showFallback(message, canPlay) {
    if (finished) return;
    clearTimeout(timeout);
    status.textContent = message;
    fallback.hidden = false;
    playButton.hidden = !canPlay;
  }
  function onMotionChange() {
    if (motion.matches) finish();
  }
  function waitForPlayback() {
    if (finished) return;
    clearTimeout(timeout);
    timeout = setTimeout(() => showFallback("The animation is taking longer to load. Continue to your page or try playing it.", true), 10000);
  }
  async function play() {
    if (finished) return;
    fallback.hidden = true;
    playButton.hidden = true;
    waitForPlayback();
    try {
      await video.play();
    } catch (error) {
      if (finished) return;
      console.warn("Could not play the opening video:", error);
      showFallback("The animation couldn't play. Continue to your page or try again.", true);
    }
  }
  video.addEventListener("playing", () => { clearTimeout(timeout); fallback.hidden = true; });
  video.addEventListener("waiting", waitForPlayback);
  video.addEventListener("ended", () => finish(false));
  video.addEventListener("error", () => {
    console.error("Could not load the opening video:", video.error);
    showFallback("The animation couldn't load. Your page is still available.", false);
  });
  playButton.addEventListener("click", play);
  continueButton.addEventListener("click", () => finish());
  motion.addEventListener("change", onMotionChange);
  if (motion.matches || initialLetter) {
    finish();
    return finish;
  }
  opening.classList.add("is-playing");
  keepsake.inert = true;
  video.src = `/${prefix}-opening.mp4`;
  if (!romantic) {
    confetti = createOpeningConfetti(el("opening-confetti"));
    window.addEventListener("resize", confetti.resize);
    confettiTimer = setTimeout(() => {
      if (!finished) { confetti.celebrate(); confetti.drizzle(true); }
    }, 1400);
  }
  play();
  return finish;
}
function fitCompactText(element, minimumSize) {
  if (!element.getClientRects().length || !element.clientWidth) return;
  element.style.removeProperty("font-size");
  element.style.whiteSpace = "nowrap";
  const preferredSize = parseFloat(getComputedStyle(element).fontSize);
  const availableWidth = Math.max(1, element.clientWidth - 2);
  if (element.scrollWidth > element.clientWidth) {
    element.style.fontSize = `${Math.max(minimumSize, Math.floor(preferredSize * availableWidth / element.scrollWidth))}px`;
  }
  // Only wrap exceptionally long text when further shrinking would hurt readability.
  element.style.whiteSpace = element.scrollWidth > element.clientWidth ? "normal" : "nowrap";
}
function fitLetterHeading() {
  const heading = el("letter-heading");
  if (!heading.getClientRects().length || !heading.clientWidth) return;
  const header = heading.closest(".letter-header");
  header.classList.remove("is-stacked");
  heading.style.removeProperty("font-size");
  heading.style.whiteSpace = "normal";
  if (window.matchMedia("(max-width: 540px)").matches &&
      heading.getBoundingClientRect().height > parseFloat(getComputedStyle(heading).lineHeight) * 3 + 1) {
    header.classList.add("is-stacked");
  }
  let size = parseFloat(getComputedStyle(heading).fontSize);
  while (size > 20 && heading.getBoundingClientRect().height > parseFloat(getComputedStyle(heading).lineHeight) * 3 + 1) {
    size = Math.max(20, size - 1);
    heading.style.fontSize = `${size}px`;
  }
}
async function display(gift, preview) {
  if (!["gift", "love", "wedding"].includes(gift?.template)) {
    throw new Error("This template is no longer available. Please choose Wish, Together or Invitation.");
  }
  const calendar = window.GiftCalendar;
  const timezone = "Asia/Kolkata";
  const isWedding = gift.template === "wedding";
  const isNewYear = gift.template === "gift" && gift.niche === "newyear";
  const isInvitation = isWedding && gift.invitation === 1;
  const isLove = gift.template === "love";
  const isBond = isLove && gift.bond === 1;
  const isTogether = isLove && gift.together === 1;
  if (isTogether && (!Array.isArray(gift.names) || !gift.names.length ||
      gift.names.some((name) => typeof name !== "string" || !name.trim()) || !gift.wish?.trim())) {
    throw new Error("This Together gift is missing its names.");
  }
  if (isLove && !isTogether && (!gift.partner1?.trim() || !gift.partner2?.trim() || (!isBond && !gift.date))) {
    throw new Error("This Together gift is missing required details.");
  }
  if (isInvitation && (!gift.eventName?.trim() || !gift.hosts?.trim() || !gift.date || !gift.venue?.trim())) {
    throw new Error("This invitation is missing required event details.");
  }
  if (isNewYear && (!gift.wish?.trim() || !/^(?:19|20)\d{2}-01-01$/.test(gift.date || ""))) {
    throw new Error("This New Year gift is missing its wish or celebration year.");
  }
  const hasDate = isWedding || Boolean(gift.date);
  document.body.classList.toggle("universal-wish", !isWedding && !isLove);
  document.body.classList.toggle("love-gift", isLove);
  const start = hasDate ? calendar.startTimestamp(gift.date, isWedding ? gift.time || null : null, timezone) : null;
  document.querySelectorAll(".timer-label, .timer, .details-grid").forEach((element) => { element.hidden = !hasDate; });
  const displayName = (isInvitation ? gift.hosts : isTogether ? gift.wish : isWedding || isLove ? `${gift.partner2} & ${gift.partner1}` : "") ||
    gift.name || gift.names?.join(" & ") || [gift.recipient, gift.sender].filter(Boolean).join(" & ");
  if (displayName) {
    el("names").textContent = displayName;
    el("names").hidden = false;
    el("wish-hero").hidden = false;
  }
  el("letter-text").textContent = gift.letter || (isNewYear ? newYearLetter : isInvitation ? invitationLetter : isWedding ? weddingLetter : isBond ? bondLetter : isLove ? loveLetter : defaultLetter);
  if (isLove) el("keepsake").setAttribute("aria-label", isBond ? "Your special bond" : "Your love story");
  if (isWedding) showWedding(gift);
  el("heartbeats").title = "Estimated at 72 beats per minute for one heart. Not a medical measurement.";
  (originalPreviewAction || el("preview-unlock")).querySelector("strong").textContent = adminPreview
    ? "Create gift" : `Pay ₹${templatePrices[gift.template]} & unlock`;
  el("preview-banner").hidden = !preview;
  document.body.classList.toggle("gift-preview", preview);
  function tick() {
    const now = new Date();
    const future = start > now;
    const elapsed = future ? calendar.duration(now, start, timezone) : calendar.duration(start, now, timezone);
    for (const [unit, value] of Object.entries(elapsed)) {
      el(unit).textContent = ["hours", "minutes", "seconds"].includes(unit) ? String(value).padStart(2, "0") : value;
      fitCompactText(el(unit), 12);
    }
    if (isWedding) {
      el("timer-label").textContent = isInvitation ? (future ? "COUNTING DOWN TO THE EVENT" : "THE EVENT DAY") : future ? "COUNTING DOWN TO OUR WEDDING" : "OUR WEDDING DAY";
      el("next-label").textContent = isInvitation ? (future ? "EVENT DAY" : "THE EVENT") : future ? "WEDDING DAY" : "WE CELEBRATED";
      el("next-date").textContent = new Intl.DateTimeFormat("en-IN", {
        timeZone: timezone, day: "numeric", month: "long", year: "numeric"
      }).format(start);
      if (isInvitation && !gift.time) {
        el("remaining").textContent = "";
      } else {
        const time = new Intl.DateTimeFormat("en-IN", {
          timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true
        }).format(start);
        el("remaining").textContent = isInvitation ? (future ? `Starts at ${time}` : `Started at ${time}`) : future ? `Ceremony at ${time}` : `The celebration began at ${time}`;
      }
      return;
    }
    el("timer-label").textContent = isNewYear
      ? (future ? "Counting down to your new year..." : "Every moment in your new year...")
      : isBond
      ? (future ? "Counting down to a special day..." : "Every moment since a special day...")
      : isLove
      ? (future ? "Counting down to your beginning..." : "Together since")
      : (future ? "Counting down to a day worth remembering..." : "Every moment since a day to remember...");
    el("heartbeats").textContent = new Intl.NumberFormat("en-IN").format(calendar.heartbeatCount(start, now, 1, 72));
    if (isNewYear) {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "IT'S BEEN ABOUT";
      el("heartbeat-word").hidden = future;
      el("heartbeat-context").textContent = future ? "A new year is on its way." : " since your new year began.";
    } else if (isBond) {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "ESTIMATED HEARTBEATS";
      el("heartbeat-word").hidden = true;
      el("heartbeat-context").textContent = future ? "A special day is on its way." : " since this special day.";
    } else if (isLove) {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "HEARTBEATS SHARED";
      el("heartbeat-word").hidden = true;
      el("heartbeat-context").textContent = future ? "Your story is about to begin." : " together.";
    } else {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "IT'S BEEN ABOUT";
      el("heartbeat-word").hidden = future;
      el("heartbeat-context").textContent = future ? "A day worth remembering is on its way." : " since a day worth remembering.";
    }
    const next = calendar.anniversary(start, now, timezone);
    el("next-label").textContent = isNewYear
      ? (future ? "YOUR NEW YEAR BEGINS" : next.today ? "HAPPY NEW YEAR" : "UNTIL THE NEXT NEW YEAR")
      : isBond
      ? (future ? "A DAY TO LOOK FORWARD TO" : next.today ? "A DAY WORTH CELEBRATING" : "UNTIL THIS DAY RETURNS")
      : isLove
      ? (future ? "OUR SPECIAL DAY" : "NEXT ANNIVERSARY")
      : (future ? "A DAY TO LOOK FORWARD TO" : next.today ? "A DAY WORTH CELEBRATING" : "UNTIL THIS DAY RETURNS");
    el("next-date").textContent = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(next.today ? now : next.date);
    const remaining = calendar.duration(now, next.date, timezone);
    const months = remaining.years * 12 + remaining.months;
    el("remaining").textContent = next.today || next.date.getTime() === now.getTime() ? (isNewYear ? "A fresh chapter begins!" : "A day to cherish!") : months || remaining.days
      ? `In ${months} ${months === 1 ? "month" : "months"}, ${remaining.days} ${remaining.days === 1 ? "day" : "days"}` : "Less than a day to go";
    el("progress").style.width = `${next.today ? 100 : Math.floor(next.progress)}%`;
  }
  if (hasDate) {
    tick();
    interval = setInterval(tick, 1000);
  }
  el("keepsake").tabIndex = -1;
  el("letter-heading").tabIndex = -1;
  el("keepsake").hidden = false;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  try { await document.fonts.load('400 64px "Great Vibes"', isInvitation ? `${gift.eventName} ${displayName}` : displayName || gift.wish); }
  catch (error) { console.warn("Could not load the calligraphy font; using the fallback font:", error); }
  await document.fonts.ready;
  el("gift").hidden = false;
  const fitText = () => {
    fitLetterHeading();
    document.querySelectorAll(".timer strong").forEach((value) => fitCompactText(value, 12));
  };
  const fittedWidths = new WeakMap();
  const textResize = new ResizeObserver((entries) => {
    let changed = false;
    entries.forEach((entry) => {
      const width = entry.contentRect.width;
      if (fittedWidths.get(entry.target) !== width) changed = true;
      fittedWidths.set(entry.target, width);
    });
    if (changed) fitText();
  });
  textResize.observe(el("gift"));
  textResize.observe(document.querySelector(".letter-header"));
  window.addEventListener("resize", fitText);
  fitText();
  const button = el("open-letter");
  const bird = button.querySelector(".messenger-bird");
  const letterScreen = el("letter-screen");
  const perch = el("letter-bird-perch");
  const heading = el("letter-heading");
  const letterText = el("letter-text");
  const letterFontsReady = Promise.all([
    document.fonts.load(getComputedStyle(heading).font, heading.textContent),
    document.fonts.load(getComputedStyle(letterText).font, letterText.textContent)
  ]).catch((error) => {
    console.warn("Could not load the letter fonts; using fallback fonts:", error);
  });
  let cancelOpening;
  function setScreen(letter) {
    document.body.classList.remove("wish-opening");
    el("keepsake").hidden = letter;
    el("video-opening").hidden = letter;
    letterScreen.hidden = !letter;
    document.body.classList.toggle("letter-open", letter);
    fitText();
  }
  function showStaticScreen(letter, focus = true) {
    if (letter && !perch.firstChild) perch.append(bird.cloneNode(true));
    letterScreen.classList.remove("letter-delivering");
    setScreen(letter);
    if (focus) (letter ? el("letter-heading") : button).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  const initialLetter = history.state?.scanoraScreen === "letter";
  history.replaceState({ ...history.state, scanoraScreen: initialLetter ? "letter" : "keepsake" }, "");
  showStaticScreen(initialLetter, false);
  const finishOpening = revealCelebration(motion, gift, initialLetter);
  window.addEventListener("popstate", (event) => {
    finishOpening();
    if (cancelOpening) cancelOpening();
    showStaticScreen(event.state?.scanoraScreen === "letter");
  });
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    history.pushState({ ...history.state, scanoraScreen: "letter" }, "");
    button.disabled = true;
    letterScreen.classList.add("letter-delivering");
    const animations = [];
    perch.replaceChildren();
    let flyingBird;
    let cancelled = false;
    let skipFontWait;
    const reducedMotionReady = new Promise((resolve) => { skipFontWait = resolve; });
    cancelOpening = () => {
      cancelled = true;
      animations.forEach((animation) => animation.cancel());
      if (flyingBird) flyingBird.remove();
      letterScreen.inert = false;
      button.disabled = false;
    };
    const finishFlight = () => {
      if (motion.matches) {
        animations.forEach((animation) => animation.finish());
        skipFontWait();
      }
    };
    letterScreen.inert = true;
    try {
      if (!motion.matches && typeof button.animate === "function") {
        const rect = bird.getBoundingClientRect();
        flyingBird = bird.cloneNode(true);
        flyingBird.classList.add("messenger-flight");
        Object.assign(flyingBird.style, {
          left: `${rect.left}px`, top: `${rect.top}px`,
          width: `${rect.width}px`, height: `${rect.height}px`
        });
        document.body.append(flyingBird);
        animations.push(bird.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: "both" }));
        const takeoff = flyingBird.animate([
          { transform: "translate(0, 0) rotate(0)" },
          { transform: "translate(-12px, -64px) rotate(-12deg)" }
        ], { duration: 700, easing: "ease-in-out", fill: "both" });
        const fade = el("keepsake").animate([
          { opacity: 1 }, { opacity: 0 }
        ], { delay: 180, duration: 520, fill: "both" });
        animations.push(takeoff, fade);
        motion.addEventListener("change", finishFlight);
        await Promise.all([takeoff.finished, fade.finished, Promise.race([letterFontsReady, reducedMotionReady])]);

        if (cancelled) return;
        setScreen(true);
        window.scrollTo(0, 0);
        const target = perch.getBoundingClientRect();
        const x = target.left - rect.left;
        const y = target.top - rect.top;
        if (!motion.matches) {
          const landing = flyingBird.animate([
            { transform: "translate(-12px, -64px) rotate(-12deg)", offset: 0 },
            { transform: `translate(${x + 16}px, ${y - 34}px) rotate(-8deg)`, offset: .6 },
            { transform: `translate(${x}px, ${y - 6}px) rotate(0)`, offset: .86 },
            { transform: `translate(${x}px, ${y}px) rotate(0)`, offset: 1 }
          ], { duration: 1700, easing: "ease-in-out", fill: "both" });
          const arrival = letterScreen.querySelector(".letter-card").animate([
            { opacity: 0, transform: "translateY(24px)" },
            { opacity: 1, transform: "translateY(0)" }
          ], { duration: 1300, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" });
          animations.push(landing, arrival);
          await Promise.all([landing.finished, arrival.finished]);
          if (cancelled) return;
          if (!motion.matches) {
            const turn = flyingBird.animate([
              { transform: `translate(${x}px, ${y}px) perspective(500px) rotateY(0deg)` },
              { transform: `translate(${x}px, ${y}px) perspective(500px) rotateY(180deg)` }
            ], { duration: 750, easing: "cubic-bezier(.45,0,.2,1)", fill: "both" });
            animations.push(turn);
            await turn.finished;
          }
        }
      }
    } catch (error) {
      if (!cancelled) console.error("Could not complete the letter opening animation:", error);
    } finally {
      if (!cancelled) {
        const landedBird = flyingBird || bird.cloneNode(true);
        landedBird.classList.remove("messenger-flight");
        landedBird.removeAttribute("style");
        perch.replaceChildren(landedBird);
      }
      animations.forEach((animation) => animation.cancel());
      motion.removeEventListener("change", finishFlight);
      letterScreen.inert = false;
      button.disabled = false;
      cancelOpening = undefined;
      if (!cancelled) showStaticScreen(true);
    }
  });
  window.addEventListener("pagehide", () => { finishOpening(); clearInterval(interval); });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && hasDate) { tick(); interval = setInterval(tick, 1000); }
  });
}
async function start() {
  const preview = isPreview;
  let gift;
  if (preview) {
    const templateCode = new URLSearchParams(location.search).get("t");
    if (["u", "n", "l", "w"].includes(templateCode)) {
      el("preview-unlock").href = adminPreview
        ? `/ramvanumu?t=${templateCode}#unlock` : `/?t=${templateCode}#purchase`;
    }
    const data = window.sessionStorage.getItem(previewStorageKey);
    if (!data) throw new Error("No preview found. Return to the form to create your gift.");
    gift = JSON.parse(data);
    activePreviewGift = gift;
    if (!adminPreview) setPreviewRecovery(await findUnlockedForPreview(gift));
  } else {
    const token = new URLSearchParams(location.search).get("g") || decodeURIComponent(location.hash.slice(1));
    if (!token) throw new Error("This gift link is incomplete.");
    if (token.startsWith(window.ScanoraGiftCodec.prefix) || token.startsWith("b1.")) {
      gift = await window.ScanoraGiftCodec.decode(token);
    } else {
      throw new Error("This gift link uses a legacy format that is no longer supported.");
    }
  }
  await display(gift, preview);
  if (preview) await refreshPreviewRecovery();
}
window.addEventListener("pageshow", () => {
  refreshPreviewRecovery().catch((error) => console.error("Could not refresh the unlocked preview:", error));
});
window.addEventListener("storage", (event) => {
  if (event.key === unlockedStorageKey) {
    refreshPreviewRecovery().catch((error) => console.error("Could not refresh the unlocked preview:", error));
  }
});
start().catch((error) => { el("error").textContent = error.message; el("error").hidden = false; });
