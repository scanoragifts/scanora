"use strict";

const el = (id) => document.getElementById(id);
const previewTokenKey = "scanora-preview-token-v2";
const previewStorageKey = "scanora-preview-v1";
const unlockedStorageKey = "scanora-unlocked-v2";
let interval;
let activePreviewGift;
let originalPreviewAction;
const defaultLetter = "Life is made brighter by people like you, and today felt like the perfect moment to remind you how much you mean.\n\nThank you for the smiles, the memories, and the little moments that make life so much more special. They are worth holding close, today and for all the days to come.\n\nWherever life takes you, may you always find joy, kindness, and a reason to smile.";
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
  try { previewToken = window.sessionStorage.getItem(previewTokenKey); }
  catch (error) { console.error("Could not read the saved preview token:", error); }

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
  if (location.pathname !== "/preview" || !activePreviewGift) return;
  setPreviewRecovery(await findUnlockedForPreview(activePreviewGift));
}
function showWedding(gift) {
  document.body.classList.add("wedding-gift");
  document.querySelector(".mini-star").hidden = true;
  el("keepsake-wish").hidden = true;
  el("names").hidden = true;
  el("wedding-hero").hidden = false;
  el("wedding-bride").textContent = gift.partner1;
  el("wedding-groom").textContent = gift.partner2;
  el("wedding-title").setAttribute("aria-label", `${gift.partner2} weds ${gift.partner1}`);
  el("keepsake").setAttribute("aria-labelledby", "wedding-title");
  document.querySelector(".heartbeat-panel").hidden = true;
  el("open-letter").setAttribute("aria-label", "Open your wedding note");
  el("open-letter").querySelector(".reveal-label").firstChild.textContent = "A note for our guests ";
  el("timer-label").textContent = "COUNTING DOWN TO OUR WEDDING";
  el("heartbeat-label").textContent = "WEDDING";
  el("heartbeat-word").hidden = true;
  el("heartbeat-context").textContent = "";
  el("next-label").textContent = "OUR CELEBRATION";
  el("next-date").textContent = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric"
  }).format(window.GiftCalendar.startTimestamp(gift.date, gift.time, "Asia/Kolkata"));
  el("remaining").textContent = gift.time;
  el("progress").parentElement.hidden = true;
  const venue = document.querySelectorAll(".details-grid .detail")[1].querySelector("div");
  if (!/^https?:\/\//i.test(gift.venue.trim())) {
    const address = document.createElement("p");
    address.className = "soft-copy";
    address.textContent = gift.venue;
    venue.append(address);
  }
  const mapUrl = weddingMapUrl(gift.venue) || safeHttpsUrl(gift.mapUrl) || window.ScanoraGiftCodec.mapUrl(gift.venue);
  appendAction(venue, "Open venue map", mapUrl);
  el("letter-heading").textContent = "With love, " + [gift.partner2, gift.partner1].join(" & ");
}
function revealCelebration(motion, hero) {
  if (motion.matches || typeof hero.animate !== "function") return;
  document.body.style.setProperty("--wish-art-delay", "5000ms");
  document.body.classList.add("wish-opening", "wedding-opening");
  const details = [...document.querySelectorAll(".timer-label, .timer, .details-grid, .letter-invitation")];
  const bounds = hero.getBoundingClientRect();
  const centerOffset = (window.innerHeight - bounds.height) / 2 - bounds.top;
  const animations = [
    hero.animate([
      { transform: `translateY(${centerOffset}px)` },
      { transform: "translateY(0)" }
    ], { delay: 5000, duration: 1000, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" })
  ];
  details.forEach((element, index) => {
    element.inert = true;
    animations.push(element.animate([
      { opacity: 0, transform: "translateY(14px)" },
      { opacity: 1, transform: "translateY(0)" }
    ], { delay: 5900 + index * 120, duration: 650, easing: "ease-out", fill: "both" }));
  });
  const finishForReducedMotion = () => {
    if (motion.matches) animations.forEach((animation) => animation.finish());
  };
  motion.addEventListener("change", finishForReducedMotion);
  Promise.all(animations.map((animation) => animation.finished)).catch((error) => {
    console.error("Could not complete the celebration opening animation:", error);
  }).finally(() => {
    motion.removeEventListener("change", finishForReducedMotion);
    document.body.classList.remove("wish-opening", "wedding-opening");
    document.body.style.removeProperty("--wish-art-delay");
    details.forEach((element) => { element.inert = false; });
    animations.forEach((animation) => animation.cancel());
  });
}
function fitCompactText(element, minimumSize) {
  if (!element.getClientRects().length || !element.clientWidth) return;
  element.style.removeProperty("font-size");
  element.style.whiteSpace = "nowrap";
  const preferredSize = parseFloat(getComputedStyle(element).fontSize);
  const availableWidth = Math.max(1, element.clientWidth - 2);
  if (element.scrollWidth > availableWidth) {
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
  if (!["gift", "wedding", "christmas"].includes(gift?.template)) {
    throw new Error("This template is no longer available. Please choose Wish or Invitation.");
  }
  if (gift.template === "christmas") {
    document.body.classList.add("christmas-body");
    document.body.classList.toggle("gift-preview", preview);
    el("preview-banner").hidden = !preview;
    el("christmas-wish").textContent = gift.wish;
    el("christmas-letter-text").textContent = gift.letter || "May your Christmas be filled with warmth, laughter and the people who make your world brighter.\n\nSending you a little magic and a whole lot of love this season.";
    el("christmas-gift").hidden = false;
    el("gift").hidden = false;
    const tree = el("christmas-tree");
    tree.addEventListener("click", () => {
      const lit = tree.getAttribute("aria-pressed") !== "true";
      tree.setAttribute("aria-pressed", String(lit));
      tree.setAttribute("aria-label", lit ? "Turn off the Christmas tree lights" : "Light up the Christmas tree");
      el("christmas-tree-hint").textContent = lit ? "A little light, just for you ✦" : "Tap the tree to light it up ✦";
    });
    return;
  }
  const calendar = window.GiftCalendar;
  const timezone = "Asia/Kolkata";
  const isWedding = gift.template === "wedding";
  document.body.classList.toggle("universal-wish", !isWedding);
  const start = calendar.startTimestamp(gift.date, isWedding ? gift.time : null, timezone);
  el("keepsake-wish").textContent = gift.wish;
  const displayName = gift.name || gift.names?.join(" & ") ||
    (isWedding
      ? `${gift.partner1} & ${gift.partner2}` : [gift.recipient, gift.sender].filter(Boolean).join(" & "));
  if (displayName) {
    el("names").textContent = displayName;
    el("names").hidden = false;
  }
  el("letter-text").textContent = gift.letter || (isWedding ? weddingLetter : defaultLetter);
  if (isWedding) showWedding(gift);
  el("heartbeats").title = "Estimated at 72 beats per minute for one heart. Not a medical measurement.";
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
      el("timer-label").textContent = future ? "COUNTING DOWN TO OUR WEDDING" : "OUR WEDDING DAY";
      el("next-label").textContent = future ? "WEDDING DAY" : "WE CELEBRATED";
      el("next-date").textContent = new Intl.DateTimeFormat("en-IN", {
        timeZone: timezone, day: "numeric", month: "long", year: "numeric"
      }).format(start);
      const time = new Intl.DateTimeFormat("en-IN", {
        timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true
      }).format(start);
      el("remaining").textContent = future ? `Ceremony at ${time}` : `The celebration began at ${time}`;
      return;
    }
    el("timer-label").textContent = future ? "Counting down to a day worth remembering..." : "Every moment since a day to remember...";
    if (!isWedding) {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "IT'S BEEN ABOUT";
      el("heartbeats").textContent = new Intl.NumberFormat("en-IN").format(calendar.heartbeatCount(start, now, 1, 72));
      el("heartbeat-word").hidden = future;
      el("heartbeat-context").textContent = future ? "A day worth remembering is on its way." : " since a day worth remembering.";
    }
    const next = calendar.anniversary(start, now, timezone);
    el("next-label").textContent = future ? "A DAY TO LOOK FORWARD TO" : next.today ? "A DAY WORTH CELEBRATING" : "UNTIL THIS DAY RETURNS";
    el("next-date").textContent = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(next.today ? now : next.date);
    const remaining = calendar.duration(now, next.date, timezone);
    const months = remaining.years * 12 + remaining.months;
    el("remaining").textContent = next.today || next.date.getTime() === now.getTime() ? "A day to cherish!" : months || remaining.days
      ? `In ${months} ${months === 1 ? "month" : "months"}, ${remaining.days} ${remaining.days === 1 ? "day" : "days"}` : "Less than a day to go";
    el("progress").style.width = `${next.today ? 100 : Math.floor(next.progress)}%`;
  }
  tick();
  interval = setInterval(tick, 1000);
  el("keepsake-wish").tabIndex = -1;
  el("letter-heading").tabIndex = -1;
  el("keepsake").hidden = false;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  try { await document.fonts.load('400 64px "Great Vibes"', isWedding ? `${gift.partner1} ${gift.partner2}` : gift.wish); }
  catch (error) { console.warn("Could not load the calligraphy font; using the fallback font:", error); }
  await document.fonts.ready;
  el("gift").hidden = false;
  const fitText = () => {
    document.querySelectorAll(".wedding-name").forEach((name) => fitCompactText(name, 18));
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
  if (isWedding) textResize.observe(el("wedding-title"));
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
  if (!initialLetter) {
    revealCelebration(motion, el(isWedding ? "wedding-hero" : "wish-hero"));
  }
  window.addEventListener("popstate", (event) => {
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
  window.addEventListener("pagehide", () => clearInterval(interval));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) { tick(); interval = setInterval(tick, 1000); }
  });
}
async function start() {
  const preview = location.pathname === "/preview";
  let gift;
  if (preview) {
    const templateCode = new URLSearchParams(location.search).get("t");
    if (["u", "w", "c"].includes(templateCode)) {
      el("preview-unlock").href = `/?t=${templateCode}#purchase`;
    }
    const data = window.sessionStorage.getItem(previewStorageKey);
    if (!data) throw new Error("No preview found. Return to the form to create your gift.");
    gift = JSON.parse(data);
    activePreviewGift = gift;
    setPreviewRecovery(await findUnlockedForPreview(gift));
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
