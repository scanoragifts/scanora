"use strict";

const el = (id) => document.getElementById(id);
const previewTokenKey = "scanora-preview-token-v2";
const previewStorageKey = "scanora-preview-v1";
const unlockedStorageKey = "scanora-unlocked-v2";
let interval;
let activePreviewGift;
let originalPreviewAction;
const defaultLetter = "My love,\n\nEven the simplest moments feel special with you. Your smile brings me comfort, and being with you feels like home.\n\nThank you for being my favorite person, my safe place, and the sweetest part of my days.\n\nI love you, today and always.";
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
function vcardValue(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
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
  document.querySelector(".mini-star").textContent = "A DAY TO CELEBRATE";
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
  const mapUrl = safeHttpsUrl(gift.mapUrl) || window.ScanoraGiftCodec.mapUrl(gift.venue);
  appendAction(venue, "Open venue map", mapUrl);
  el("letter-heading").textContent = "With love, " + [gift.partner1, gift.partner2].join(" & ");
}
function showBusiness(gift) {
  document.querySelector(".mini-star").textContent = "A BUSINESS CARD, BEAUTIFULLY SHARED";
  document.querySelector(".wish-bloom-scene").hidden = true;
  document.querySelector(".paper-scene").hidden = true;
  document.querySelector(".timer").hidden = true;
  el("timer-label").hidden = true;
  el("letter-heading").textContent = "";
  el("letter-text").textContent = "";
  document.querySelector(".letter-invitation").hidden = true;
  const panels = document.querySelectorAll(".details-grid .detail");
  const contactPanel = panels[0];
  const mapPanel = panels[1];
  for (const panel of panels) panel.querySelector("img").hidden = true;
  const contactContent = contactPanel.querySelector("div");
  contactContent.replaceChildren();
  const contactTitle = document.createElement("h2");
  contactTitle.className = "eyebrow";
  contactTitle.textContent = "CONTACT";
  const contactDescription = document.createElement("p");
  contactDescription.className = "soft-copy";
  contactDescription.textContent = [gift.company, gift.role].filter(Boolean).join(" · ") || gift.wish;
  contactContent.append(contactTitle, contactDescription);
  const vcard = [
    "BEGIN:VCARD", "VERSION:3.0", `FN:${vcardValue(gift.wish)}`,
    gift.company ? `ORG:${vcardValue(gift.company)}` : "",
    gift.role ? `TITLE:${vcardValue(gift.role)}` : "",
    `TEL;TYPE=CELL:+${vcardValue(gift.phone)}`,
    gift.email ? `EMAIL:${vcardValue(gift.email)}` : "",
    gift.website ? `URL:${vcardValue(gift.website)}` : "", "END:VCARD", ""
  ].filter(Boolean).join("\r\n");
  const filename = `${gift.wish.replace(/[^\p{L}\p{N}-]+/gu, "-") || "contact"}.vcf`;
  const file = new Blob([vcard], { type: "text/vcard;charset=utf-8" });
  const fileUrl = URL.createObjectURL(file);
  const saveContact = appendAction(contactContent, "Save contact", fileUrl, filename);
  const shareFile = typeof File === "function" ? new File([file], filename, { type: "text/vcard" }) : null;
  let nativeFileShare = Boolean(shareFile && navigator.share && navigator.canShare?.({ files: [shareFile] }));
  if (nativeFileShare) {
    saveContact.addEventListener("click", async (event) => {
      if (!nativeFileShare) return;
      event.preventDefault();
      try { await navigator.share({ files: [shareFile], title: "Save contact" }); }
      catch (error) {
        if (error.name === "AbortError") return;
        console.error("Could not share the contact file:", error);
        nativeFileShare = false;
        saveContact.textContent = "Download contact";
      }
    });
  }
  const phone = document.createElement("a");
  phone.href = `tel:+${gift.phone}`;
  phone.className = "secondary";
  phone.textContent = "Call";
  contactContent.append(phone);
  if (gift.email) {
    const email = document.createElement("a");
    email.href = `mailto:${gift.email}`;
    email.className = "secondary";
    email.textContent = "Email";
    contactContent.append(email);
  }
  const links = [
    ["Website", safeHttpsUrl(gift.website)],
    ["Instagram", safeHttpsUrl(gift.instagram, ["instagram.com"])],
    ["Facebook", safeHttpsUrl(gift.facebook, ["facebook.com"])],
    ["LinkedIn", safeHttpsUrl(gift.linkedin, ["linkedin.com"])]
  ];
  for (const [label, href] of links) if (href) appendAction(contactContent, label, href);
  const mapContent = mapPanel.querySelector("div");
  mapContent.replaceChildren();
  const mapTitle = document.createElement("h2");
  mapTitle.className = "eyebrow";
  mapTitle.textContent = "FIND US";
  const mapText = document.createElement("p");
  mapText.className = "soft-copy";
  mapText.textContent = gift.location || "Open this business location in Google Maps";
  mapContent.append(mapTitle, mapText);
  if (gift.location) appendAction(mapContent, "Open in Google Maps",
    safeHttpsUrl(gift.mapUrl) || window.ScanoraGiftCodec.mapUrl(gift.location));
  el("letter-screen").hidden = true;
  window.addEventListener("pagehide", () => URL.revokeObjectURL(fileUrl), { once: true });
}
function revealKeepsake(wish, strokeFont) {
  const heading = el("keepsake-wish");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches || typeof heading.animate !== "function") return;

  const pieces = wish.split(/(\s+)/u);
  const words = pieces.filter((piece) => piece && !/^\s+$/u.test(piece));
  const totalCharacters = words.reduce((sum, word) => sum + Array.from(word).length, 0);
  const writingDuration = Math.max(1800, Math.min(6500, totalCharacters * 115));
  const direction = getComputedStyle(heading).direction === "rtl" ? -1 : 1;
  const elements = [...document.querySelectorAll(".mini-star, #names, .timer-label, .timer, .details-grid .detail, .letter-invitation")]
    .filter((element) => !element.hidden);
  const animations = [];
  const strokes = [];
  const svgNamespace = "http://www.w3.org/2000/svg";
  heading.setAttribute("aria-label", wish);
  heading.replaceChildren();
  for (const piece of pieces) {
    if (!piece) continue;
    if (/^\s+$/u.test(piece)) {
      heading.append(document.createTextNode(piece));
      continue;
    }
    const characters = Array.from(piece);
    const glyphs = strokeFont && characters.map((character) => strokeFont.chars[character.codePointAt(0) - 33]);
    if (glyphs && glyphs.every((glyph) => glyph && typeof glyph.d === "string" && Number.isFinite(glyph.o))) {
      const word = document.createElement("span");
      word.className = "stroke-word";
      word.setAttribute("aria-hidden", "true");
      const svg = document.createElementNS(svgNamespace, "svg");
      word.append(svg);
      heading.append(word);
      let x = 0;
      let inkRight = -Infinity;
      glyphs.forEach((glyph) => {
        const group = document.createElementNS(svgNamespace, "g");
        svg.append(group);
        for (const pathData of glyph.d.match(/M[^M]+/g) || []) {
          const path = document.createElementNS(svgNamespace, "path");
          path.setAttribute("d", pathData);
          group.append(path);
          strokes.push({ element: path, kind: "path" });
        }
        const bounds = group.getBBox();
        // Include room for the stroke thickness, not just the glyph's advance.
        const offset = Math.max(x, inkRight + 2.5 - bounds.x);
        group.setAttribute("transform", `translate(${offset} 0)`);
        inkRight = offset + bounds.x + bounds.width;
        x = offset + glyph.o * 1.68;
      });
      const bounds = svg.getBBox();
      const left = Math.min(0, bounds.x) - 2;
      const width = Math.max(x, inkRight) + 2 - left;
      const bottom = bounds.y + bounds.height + 2;
      svg.setAttribute("viewBox", `${left} ${bounds.y - 2} ${width} ${bounds.height + 4}`);
      svg.style.width = `${width / 40}em`;
      word.style.verticalAlign = `${(22 - bottom) / 40}em`;
    } else {
      const word = document.createElement("span");
      word.className = "ink-word";
      word.setAttribute("aria-hidden", "true");
      word.textContent = piece;
      heading.append(word);
      strokes.push({ element: word, kind: "text", weight: characters.length * 22 });
    }
  }
  const totalWeight = strokes.reduce((sum, stroke) => {
    if (stroke.kind === "path") stroke.weight = stroke.element.getTotalLength();
    return sum + stroke.weight;
  }, 0);
  let written = 0;
  for (const stroke of strokes) {
    const delay = writingDuration * written / totalWeight;
    const duration = writingDuration * stroke.weight / totalWeight;
    if (stroke.kind === "path") {
      stroke.element.style.strokeDasharray = `${stroke.weight}`;
      animations.push(stroke.element.animate([
        { strokeDashoffset: stroke.weight },
        { strokeDashoffset: 0 }
      ], { delay, duration, easing: "linear", fill: "both" }));
    } else {
      animations.push(stroke.element.animate([
        { backgroundPosition: direction === 1 ? "100% 0" : "0% 0" },
        { backgroundPosition: direction === 1 ? "0% 0" : "100% 0" }
      ], { delay, duration, easing: "linear", fill: "both" }));
    }
    written += stroke.weight;
  }
  const rect = heading.getBoundingClientRect();
  const centerOffset = (window.innerHeight - rect.height) / 2 - rect.top;
  const moveStart = writingDuration + 700;
  document.body.style.setProperty("--wish-art-delay", `${moveStart}ms`);
  document.body.classList.add("wish-opening");
  const finishWishBackground = () => {
    document.body.classList.remove("wish-opening");
    document.body.style.removeProperty("--wish-art-delay");
  };
  animations.push(heading.animate([
    { transform: `translateY(${centerOffset}px)` },
    { transform: "translateY(0)" }
  ], { delay: moveStart, duration: 1050, easing: "cubic-bezier(.22,.61,.36,1)", fill: "both" }));
  elements.forEach((element, index) => {
    element.inert = true;
    animations.push(element.animate([
      { opacity: 0, transform: "translateY(14px)" },
      { opacity: 1, transform: "translateY(0)" }
    ], { delay: moveStart + 650 + index * 130, duration: 700, easing: "ease-out", fill: "both" }));
  });
  const finishForReducedMotion = () => {
    if (motion.matches) {
      finishWishBackground();
      animations.forEach((animation) => animation.finish());
    }
  };
  motion.addEventListener("change", finishForReducedMotion);
  Promise.all(animations.map((animation) => animation.finished)).then(() => {
    strokes.forEach((stroke) => {
      if (stroke.kind === "path") {
        stroke.element.style.strokeDasharray = "none";
      } else {
        stroke.element.style.color = "inherit";
        stroke.element.style.backgroundImage = "none";
      }
    });
    elements.forEach((element) => { element.inert = false; });
    animations.forEach((animation) => animation.cancel());
    finishWishBackground();
    motion.removeEventListener("change", finishForReducedMotion);
  }).catch((error) => {
    console.error("Could not complete the opening animation:", error);
    heading.textContent = wish;
    heading.removeAttribute("aria-label");
    elements.forEach((element) => { element.inert = false; });
    finishWishBackground();
    motion.removeEventListener("change", finishForReducedMotion);
  });
}
async function display(gift, preview) {
  const calendar = window.GiftCalendar;
  const timezone = "Asia/Kolkata";
  const isBusiness = gift.template === "business";
  const isWedding = gift.template === "wedding";
  const start = isBusiness ? null : calendar.startTimestamp(gift.date, isWedding ? gift.time : null, timezone);
  el("keepsake-wish").textContent = gift.wish;
  const displayName = gift.name || gift.names?.join(" & ") ||
    (isBusiness ? [gift.company, gift.role].filter(Boolean).join(" · ") : isWedding
      ? `${gift.partner1} & ${gift.partner2}` : `${gift.recipient} & ${gift.sender}`);
  if (displayName) {
    el("names").textContent = displayName;
    el("names").hidden = false;
  }
  el("letter-text").textContent = gift.letter || (isWedding
    ? `We would be delighted to celebrate this special day with you.\n\n${gift.venue}` : isBusiness ? "" : defaultLetter);
  if (isWedding) showWedding(gift);
  if (isBusiness) showBusiness(gift);
  if (!isBusiness) el("heartbeats").title = "Estimated at 72 beats per minute for one heart. Not a medical measurement.";
  el("preview-banner").hidden = !preview;
  document.body.classList.toggle("gift-preview", preview);
  function tick() {
    if (isBusiness) return;
    const now = new Date();
    const future = start > now;
    const elapsed = future ? calendar.duration(now, start, timezone) : calendar.duration(start, now, timezone);
    for (const [unit, value] of Object.entries(elapsed)) el(unit).textContent = ["hours", "minutes", "seconds"].includes(unit) ? String(value).padStart(2, "0") : value;
    if (isWedding) {
      el("timer-label").textContent = future ? "COUNTING DOWN TO OUR WEDDING" : "OUR WEDDING DAY";
      el("next-label").textContent = future ? "WEDDING DAY" : "WE CELEBRATED";
      el("next-date").textContent = new Intl.DateTimeFormat("en-IN", {
        timeZone: timezone, day: "numeric", month: "long", year: "numeric"
      }).format(start);
      el("remaining").textContent = future ? `Ceremony at ${gift.time}` : `The celebration began at ${gift.time}`;
      return;
    }
    el("timer-label").textContent = future ? "Counting down to our special day..." : "Since a day close to our hearts...";
    if (!isWedding) {
      el("heartbeat-label").textContent = future ? "HEARTBEATS TO COME" : "IT'S BEEN ABOUT";
      el("heartbeats").textContent = new Intl.NumberFormat("en-IN").format(calendar.heartbeatCount(start, now, 1, 72));
      el("heartbeat-word").hidden = future;
      el("heartbeat-context").textContent = future ? "The count begins on our special day." : " since our special day.";
    }
    const next = calendar.anniversary(start, now, timezone);
    el("next-label").textContent = future ? "A DAY TO LOOK FORWARD TO" : next.today ? "OUR SPECIAL DAY" : "OUR NEXT SPECIAL DAY";
    el("next-date").textContent = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, day: "numeric", month: "long", year: "numeric" }).format(next.today ? now : next.date);
    const remaining = calendar.duration(now, next.date, timezone);
    const months = remaining.years * 12 + remaining.months;
    el("remaining").textContent = next.today || next.date.getTime() === now.getTime() ? "Our day is here!" : months || remaining.days
      ? `In ${months} ${months === 1 ? "month" : "months"}, ${remaining.days} ${remaining.days === 1 ? "day" : "days"}` : "Less than a day to go";
    el("progress").style.width = `${next.today ? 100 : Math.floor(next.progress)}%`;
  }
  tick();
  if (!isBusiness) interval = setInterval(tick, 1000);
  el("keepsake-wish").tabIndex = -1;
  el("letter-heading").tabIndex = -1;
  el("keepsake").hidden = false;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let strokeFont;
  if (!motion.matches) {
    try {
      const response = await fetch(new URL("./assets/hershey-cursive.json", import.meta.url));
      if (!response.ok) throw new Error(`Font request failed (${response.status}).`);
      strokeFont = await response.json();
      if (!Array.isArray(strokeFont.chars)) throw new Error("Stroke font data is invalid.");
    } catch (error) {
      console.warn("Stroke font unavailable; using the text reveal instead:", error);
    }
  }
  await document.fonts.ready;
  el("gift").hidden = false;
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
  }
  function showStaticScreen(letter, focus = true) {
    if (letter && !perch.firstChild) perch.append(bird.cloneNode(true));
    letterScreen.classList.remove("letter-delivering");
    setScreen(letter);
    if (focus) (letter ? el("letter-heading") : button).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  const initialLetter = !isBusiness && history.state?.scanoraScreen === "letter";
  history.replaceState({ ...history.state, scanoraScreen: initialLetter ? "letter" : "keepsake" }, "");
  showStaticScreen(initialLetter, false);
  if (!initialLetter) revealKeepsake(gift.wish, strokeFont);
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
    const data = window.sessionStorage.getItem(previewStorageKey);
    if (!data) throw new Error("No preview found. Return to the form to create your gift.");
    gift = JSON.parse(data);
    activePreviewGift = gift;
    setPreviewRecovery(await findUnlockedForPreview(gift));
  } else {
    const token = new URLSearchParams(location.search).get("g") || decodeURIComponent(location.hash.slice(1));
    if (!token) throw new Error("This gift link is incomplete.");
    if (token.startsWith(window.ScanoraGiftCodec.prefix)) {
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
