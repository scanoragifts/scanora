"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const { PNG } = require("pngjs");
const jsQR = require("jsqr");
const { pageRoutes } = require("../server/direct-pages.cjs");

const root = path.join(__dirname, "..");
const output = path.join(root, "dist");
const mime = {
  ".css": "text/css", ".html": "text/html", ".js": "text/javascript",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".woff2": "font/woff2"
};

function routeBuild() {
  const redirects = new Map(readFileSync(path.join(output, "_redirects"), "utf8")
    .trim().split(/\r?\n/).map((line) => {
      const [source, target, status] = line.split(/\s+/);
      return [source, { target, status }];
    }));
  return async (route) => {
    let pathname = new URL(route.request().url()).pathname;
    const rule = redirects.get(pathname);
    if (rule?.status === "200") pathname = rule.target;
    else if (rule) {
      return route.fulfill({ status: Number(rule.status), headers: { Location: rule.target } });
    }
    if (pathname === "/") pathname = "/index.html";
    if (!path.extname(pathname)) pathname += ".html";
    const filename = path.resolve(output, `.${pathname}`);
    if (!filename.startsWith(`${output}${path.sep}`) || !existsSync(filename)) {
      return route.fulfill({ status: 404, body: "Not found" });
    }
    return route.fulfill({ status: 200, contentType: mime[path.extname(filename)] || "application/octet-stream", path: filename });
  };
}

function browserExecutable() {
  const candidates = [
    process.env.BROWSER_EXECUTABLE_PATH,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe")
  ];
  const executable = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!executable) throw new Error("Set BROWSER_EXECUTABLE_PATH to an installed Chrome or Edge executable.");
  return executable;
}

async function giftUrlFor(page) {
  const href = await page.locator("#share-gift").getAttribute("href");
  return new URL(href).searchParams.get("text").match(/https?:\/\/\S+$/)[0];
}

function mockResumableCheckout() {
  window.checkoutOpens = [];
  window.Cashfree = ({ mode }) => ({
    create(type, options) {
      const handlers = {};
      let button;
      return {
        on(name, callback) { handlers[name] = callback; },
        mount(selector) {
          button = document.createElement("button");
          button.textContent = type === "upiQr" ? "Mock UPI QR" : options.values.buttonText;
          button.onclick = () => handlers.click?.();
          document.querySelector(selector).append(button);
          queueMicrotask(() => window.cashfreeLoadError ? handlers.loaderror?.({ error: { code: "unsupported" } }) : handlers.ready?.());
        },
        disable() { if (button) button.disabled = true; },
        destroy() { button?.remove(); }
      };
    },
    pay({ paymentMethod, ...options }) {
      window.checkoutOpens.push(options.paymentSessionId);
      window.testCheckoutOptions = { ...options, mode };
      return window.completeCashfreePayments ? Promise.resolve({ paymentDetails: {} }) : new Promise(() => {});
    }
  });
  window.Razorpay = class {
    constructor(options) { this.options = options; window.lastCheckout = this; }
    on() {}
    open() { window.checkoutOpens.push(this.options.order_id); }
  };
}

async function seedSavedCheckout(page, base, previewChanges = {}) {
  await page.goto(`${base}/?t=u`);
  const tokens = await page.evaluate(async (changes) => {
    const gift = { v: 2, niche: "gift", template: "gift", wish: "Saved wish", date: "2090-02-14", letter: "" };
    const savedToken = await window.ScanoraGiftCodec.encode(gift);
    const preview = { ...gift, ...changes };
    const previewToken = await window.ScanoraGiftCodec.encode(preview);
    const order = { orderId: "order_saved123", keyId: "rzp_test_id", amount: 4900, currency: "INR",
      niche: gift.niche, template: gift.template, templateType: gift.template, giftToken: savedToken };
    for (const storage of [localStorage, sessionStorage]) {
      storage.setItem("scanora-payment-recovery-v1", JSON.stringify(order));
    }
    sessionStorage.setItem("scanora-preview-v1", JSON.stringify(preview));
    sessionStorage.setItem("scanora-preview-token-v2", previewToken);
    return { savedToken, previewToken };
  }, previewChanges);
  const code = previewChanges.template === "wedding" ? "w" : "u";
  await page.evaluate((templateCode) => history.replaceState(null, "", `/?t=${templateCode}#purchase`), code);
  await page.reload();
  await page.locator("#checkout:visible, #result:visible").first().waitFor();
  return tokens;
}

test("production browser flows render all templates and recover a mocked checkout", { timeout: 150000 }, async (t) => {
  execFileSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: root, stdio: "pipe" });
  execFileSync(process.execPath, [path.join(root, "scripts", "build-pages.cjs")], { cwd: root, stdio: "pipe" });

  const base = "http://localhost";
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
    for (const niche of ["gift", "wedding"]) {
      await t.test(niche, async () => {
        const context = await browser.newContext();
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(() => {
          Object.defineProperty(navigator, "share", { value: undefined });
        });
        const orderRequests = [];
        const completionRequests = [];
        await context.addInitScript(mockResumableCheckout);
        await context.addInitScript(() => { window.completeCashfreePayments = true; });
        await context.route(`${base}/api/cashfree-create-order`, async (route) => {
          orderRequests.push(route.request().postDataJSON());
          await route.fulfill({ json: {
            order_id: `sc_${"a".repeat(32)}`, payment_session_id: "session_test", mode: "sandbox", amount: 1
          } });
        });
        await context.route(`${base}/api/cashfree-check-order`, async (route) => {
          completionRequests.push(route.request().postDataJSON());
          await route.fulfill({ json: { state: "paid", order_id: `sc_${"a".repeat(32)}` } });
        });
        const page = await context.newPage();
        const errors = [];
        const animationAssets = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("response", (response) => {
          if (response.url().includes("hershey-cursive")) animationAssets.push(response.status());
          if (response.url().startsWith(base) && response.status() >= 400) {
            errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
          }
        });
        try {
          const code = { gift: "u", wedding: "w" }[niche];
          await page.goto(`${base}/?t=${code}&ref=SHOP101`);
          await page.locator('[name="niche"]').waitFor({ state: "attached" });
          assert.equal(await page.locator("#template-chooser").isHidden(), true);
          assert.equal(await page.locator('[name="niche"]').isHidden(), true);
          assert.equal(await page.locator('[name="niche"]').inputValue(), niche);
          if (niche !== "wedding") {
            await page.locator('[name="wish"]').fill("A special day");
          }
          await page.locator('[name="date"]').fill("2090-02-14");
          if (niche === "gift") {
            assert.equal(await page.locator('[name="recipient"], [name="sender"]').count(), 0);
            assert.equal(await page.locator('[name="wish"]').getAttribute("placeholder"), "e.g. Happy Anniversary Ram & Satya, Happy Birthday Priya");
            const hint = page.getByText("We'll include a letter for you");
            assert.equal(await hint.isVisible(), true);
            await page.getByRole("radio", { name: "Yes" }).check();
            assert.equal(await hint.isHidden(), true);
            assert.equal(await page.locator("#letter-editor").isVisible(), true);
            await page.getByRole("radio", { name: "No" }).check();
            assert.equal(await hint.isVisible(), true);
            assert.equal(await page.locator("#letter-editor").isHidden(), true);
          } else if (niche === "wedding") {
            assert.equal(await page.locator('[name="wish"]').isHidden(), true);
            assert.equal(await page.getByLabel("Bride's name").isVisible(), true);
            assert.equal(await page.getByLabel("Groom's name").isVisible(), true);
            assert.deepEqual(await page.locator("#wedding-names-fields input").evaluateAll((inputs) =>
              inputs.map((input) => input.name)), ["partner2", "partner1"]);
            await page.locator('[name="partner1"]').fill("Alex");
            await page.locator('[name="partner2"]').fill("Sam");
            await page.locator('[name="eventHour"]').fill("6");
            await page.locator('[name="eventMinute"]').fill("30");
            await page.locator('[name="eventPeriod"]').selectOption("PM");
            await page.locator('[name="venue"]').fill("Example venue");
          }
          await page.locator("#preview-submit").click();
          try {
            await page.waitForURL(`${base}/preview${code ? `?t=${code}` : ""}`, { timeout: 5000 });
          } catch (error) {
            const details = await page.evaluate(() => ({
              error: document.getElementById("form-error").textContent,
              invalid: [...document.querySelectorAll("#create-form :invalid")].map((element) => element.name)
            }));
            throw new Error(`Preview navigation failed: ${JSON.stringify(details)}`, { cause: error });
          }
          try {
            await page.locator("#gift").waitFor({ state: "visible", timeout: 5000 });
          } catch (error) {
            throw new Error(`Preview rendering failed: ${await page.locator("#error").textContent()}`, { cause: error });
          }
          assert.equal(await page.locator("#error").isHidden(), true);
          assert.equal(await page.locator("#preview-banner").isVisible(), true);
          const heading = page.locator("#keepsake-wish");
          if (niche !== "wedding") {
            assert.equal(await heading.getAttribute("aria-label") || await heading.textContent(), "A special day");
          }
          if (niche === "gift") {
            assert.equal(await page.locator("#names").isHidden(), true);
            assert.equal(await page.locator("#timer-label").textContent(), "Counting down to a day worth remembering...");
            assert.equal(await page.locator("#heartbeat-context").textContent(), "A day worth remembering is on its way.");
            assert.equal(await heading.evaluate((node) =>
              getComputedStyle(node).fontFamily.includes("Great Vibes") &&
              [...document.fonts].some((font) => font.family === "Great Vibes" && font.status === "loaded")), true);
            assert.equal(await page.locator(".stroke-word, .ink-word").count(), 0);
            assert.equal(await page.locator(".wish-divider").isVisible(), true);
            await page.waitForFunction(() => document.querySelector(".details-grid").inert);
            assert.equal(await heading.evaluate((node) => getComputedStyle(node).animationName), "wedding-name-fade");
            assert.equal(await page.locator(".wish-line").first().evaluate((node) => getComputedStyle(node).animationName), "wedding-draw");
            assert.equal(await page.locator(".wish-heart-fill").evaluate((node) => getComputedStyle(node).opacity), "0");
            assert.equal(await page.locator(".wish-bloom-scene").evaluate((node) => getComputedStyle(node).visibility), "visible");
            const openingTop = await page.locator("#wish-hero").evaluate((node) => node.getBoundingClientRect().top);
            await page.waitForFunction(() => !document.querySelector(".details-grid").inert, null, { timeout: 10000 });
            assert.ok(await page.locator("#wish-hero").evaluate((node) => node.getBoundingClientRect().top) < openingTop);
            assert.equal(await page.locator(".wish-heart-fill").evaluate((node) => getComputedStyle(node).opacity), "1");
            assert.equal(animationAssets.length, 0, "Wish should not load the old stroke-writing font.");
            assert.equal(await page.locator(".wish-bloom-scene").evaluate((node) => getComputedStyle(node).visibility), "hidden");
            await page.setViewportSize({ width: 375, height: 800 });
            assert.equal(await page.locator("#wish-hero").evaluate((hero) => {
              const bounds = hero.getBoundingClientRect();
              return bounds.top < 60 && bounds.height < innerHeight * .3;
            }), true, "The settled Wish heading should not reserve half the mobile screen.");
            await page.setViewportSize({ width: 1280, height: 720 });
          }
          if (niche === "wedding") {
            assert.equal(await page.locator("#wedding-title").getAttribute("aria-label"), "Sam weds Alex");
            assert.deepEqual(await page.locator("#wedding-title .wedding-name").allTextContents(), ["Sam", "Alex"]);
            assert.equal(await page.locator(".wedding-name").first().evaluate((node) =>
              getComputedStyle(node).fontFamily.includes("Great Vibes") &&
              [...document.fonts].some((font) => font.family === "Great Vibes" && font.status === "loaded")), true);
            assert.equal(await page.locator(".wedding-kicker").textContent(), "WE ARE GETTING MARRIED");
            assert.match(await page.locator("#remaining").textContent(), /6:30\s*pm/i);
            assert.equal(await page.getByText("Example venue").isVisible(), true);
            assert.match(await page.getByText("Open venue map").getAttribute("href"), /^https:\/\/www\.google\.com\/maps\/search/);
            assert.equal(await page.locator(".wedding-line-start").evaluate((path) => getComputedStyle(path).animationName), "wedding-draw");
            assert.equal(await page.locator(".wedding-word").textContent(), "WEDS");
            assert.equal(await page.locator(".wedding-word-reveal").evaluate((node) => getComputedStyle(node).animationName), "wedding-word-write");
            await page.waitForFunction(() => document.querySelector(".details-grid").inert);
            assert.equal(await page.locator(".wish-bloom-scene").isVisible(), true);
            assert.equal(await page.locator(".wish-bloom-cluster img").first().evaluate((node) => getComputedStyle(node).animationName), "wish-bloom-unfold");
            assert.equal(await page.locator(".wedding-heart-fill").evaluate((node) => getComputedStyle(node).opacity), "0");
            assert.equal(await page.locator(".wedding-name").first().evaluate((node) => getComputedStyle(node).animationName), "wedding-name-fade");
            assert.equal(await page.locator(".details-grid").evaluate((node) => getComputedStyle(node).opacity), "0");
            const openingTop = await page.locator("#wedding-hero").evaluate((hero) => hero.getBoundingClientRect().top);
            const openingSize = await page.locator("#wedding-hero").evaluate((hero) => {
              const rect = hero.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            });
            await page.setViewportSize({ width: 320, height: 700 });
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            assert.ok(await page.locator("#wedding-hero").evaluate((hero) => hero.getBoundingClientRect().top < innerHeight / 2));
            await page.setViewportSize({ width: 1280, height: 720 });
            await page.waitForFunction(() => !document.querySelector(".details-grid").inert, null, { timeout: 10000 });
            assert.ok(await page.locator("#wedding-hero").evaluate((hero) => hero.getBoundingClientRect().top) < openingTop);
            assert.equal(await page.locator(".details-grid").evaluate((node) => getComputedStyle(node).opacity), "1");
            assert.equal(await page.locator(".wish-bloom-scene").isVisible(), false);
            assert.deepEqual(await page.locator("#wedding-hero").evaluate((hero) => {
              const rect = hero.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            }), openingSize, "The intro-to-screen-one transition must not resize the name panel.");
            assert.equal(await page.locator("#wedding-hero").evaluate((hero) => {
              const style = getComputedStyle(hero);
              const glow = getComputedStyle(hero, "::before");
              return glow.backgroundImage.includes("244, 203, 208") && style.animationName === "none";
            }), true);
            assert.deepEqual(await page.locator(".wedding-heart-fill").evaluate((node) => {
              const style = getComputedStyle(node);
              return { fill: style.fill, opacity: style.opacity };
            }), { fill: "rgb(244, 203, 208)", opacity: "1" });
          }
          {
            await page.emulateMedia({ reducedMotion: "reduce" });
            if (niche === "wedding") await page.waitForFunction(() => !document.querySelector(".details-grid").inert);
            await page.locator("#open-letter").click();
            await page.locator("#letter-screen").waitFor({ state: "visible" });
            if (niche === "gift") {
              assert.equal(await page.locator("#letter-heading").textContent(), "Just for you.");
              assert.match(await page.locator("#letter-text").textContent(), /people like you/);
              assert.doesNotMatch(await page.locator("#letter-text").textContent(), /my love|I love you/i);
              assert.equal(await page.locator(".paper-heart").isHidden(), true);
              await page.setViewportSize({ width: 320, height: 700 });
              assert.equal(await page.locator(".letter-header").evaluate((header) => header.scrollWidth <= header.clientWidth), true);
              await page.setViewportSize({ width: 1280, height: 720 });
            } else if (niche === "wedding") {
              assert.equal(await page.locator(".wish-bloom-scene").isVisible(), false);
              assert.equal(await page.locator("#letter-heading").textContent(), "With love, Sam & Alex");
              assert.match(await page.locator("#letter-text").textContent(), /families/);
              assert.doesNotMatch(await page.locator("#letter-text").textContent(), /https?:|www\./i);
            }
            await page.goBack();
            await page.locator("#keepsake").waitFor({ state: "visible" });
          }

          await page.locator("#preview-unlock").click();
          assert.equal(new URL(page.url()).pathname, "/preview");
          assert.equal(orderRequests.length, 0, "paying requires consent on the preview");
          await page.locator("#preview-policy-accept").check();
          await page.locator("#preview-unlock").click();
          await page.waitForURL(`${base}/${code ? `?t=${code}` : ""}#purchase`);
          assert.equal(await page.locator('[name="niche"]').isHidden(), true);
          assert.equal(await page.locator(".checkout-summary").count(), 0);
          assert.equal(await page.locator("#no-refund-notice").count(), 0);
          assert.equal(await page.locator("#checkout-phone").count(), 0);
          await page.locator("#result").waitFor({ state: "visible", timeout: 5000 });
          await page.locator("#download-gift-card").waitFor({ state: "visible" });
          const finalUrl = await giftUrlFor(page);
          assert.equal(await page.locator("#gift-card-result").isVisible(), true);
          assert.deepEqual(await page.locator("#result a, #result button, #result input, #result summary").allTextContents(),
            ["Download card", "Share gift"]);
          assert.match(await page.locator("#share-gift").getAttribute("href"), /wa\.me/);
          const templateType = niche;
          assert.deepEqual(orderRequests, [{ ref: "SHOP101", templateType }]);
          assert.deepEqual(completionRequests, [{
            order_id: `sc_${"a".repeat(32)}`,
            template_type: templateType
          }]);
          assert.deepEqual(await page.evaluate(() => ({
            local: JSON.parse(localStorage.getItem("scanora-unlocked-v2")).url,
            session: JSON.parse(sessionStorage.getItem("scanora-unlocked-v2")).url,
            checkout: window.testCheckoutOptions
          })), {
            local: finalUrl,
            session: finalUrl,
            checkout: { paymentSessionId: "session_test", redirect: "if_required", redirectTarget: "_self", mode: "sandbox" }
          });
          await page.goBack();
          await page.waitForURL(`${base}/preview${code ? `?t=${code}` : ""}`);
          await page.getByText("Open Final Link").waitFor();
          assert.equal(await page.getByText("Open Final Link").getAttribute("href"), finalUrl);
          await page.reload();
          await page.getByText("Open Final Link").waitFor();
          await page.goto(finalUrl);
          await page.locator("#gift").waitFor({ state: "visible" });
          assert.equal(new URL(page.url()).pathname, "/g");
          assert.equal(await page.locator("#error").isHidden(), true);
          assert.equal(await page.locator("#preview-banner").isHidden(), true);
          assert.deepEqual(errors, []);
          if (niche === "gift") {
            const payload = await page.evaluate(async () => window.ScanoraGiftCodec.decode(decodeURIComponent(location.hash.slice(1))));
            assert.equal(Object.hasOwn(payload, "recipient"), false);
            assert.equal(Object.hasOwn(payload, "sender"), false);
            const legacyToken = await page.evaluate(() => window.ScanoraGiftCodec.encode({
              v: 2, niche: "gift", template: "gift", wish: "An earlier gift", date: "2020-01-01",
              recipient: "Alex", sender: "Sam", letter: ""
            }));
            await page.goto(`${base}/g#${legacyToken}`);
            await page.reload();
            await page.locator("#gift").waitFor({ state: "visible" });
            assert.equal(await page.locator("#names").textContent(), "Alex & Sam");
            assert.equal(await page.locator("#timer-label").textContent(), "Every moment since a day to remember...");
            assert.equal(await page.locator("#heartbeat-context").textContent(), " since a day worth remembering.");
            assert.match(await page.locator("#next-label").textContent(), /^(UNTIL THIS DAY RETURNS|A DAY WORTH CELEBRATING)$/);
            await page.goto(`${base}/?t=w`);
            await page.locator("#result").waitFor({ state: "visible" });
            assert.equal(await giftUrlFor(page), finalUrl);
            await page.locator('[name="partner1"]').fill("Alex");
            await page.locator('[name="partner2"]').fill("Sam");
            await page.locator('[name="eventHour"]').fill("6");
            await page.locator('[name="eventMinute"]').fill("30");
            await page.locator('[name="eventPeriod"]').selectOption("PM");
            await page.locator('[name="venue"]').fill("Example venue");
            await page.locator('[name="date"]').fill("2090-02-14");
            await page.locator("#preview-submit").click();
            await page.waitForURL(`${base}/preview?t=w`);
            await page.locator("#preview-policy-accept").check();
            await page.locator("#preview-unlock").click();
            await page.waitForURL(`${base}/?t=w#purchase`);
            await page.locator("#result").waitFor({ state: "visible" });
          }
        } finally {
          await context.close();
        }
      });
    }
    await t.test("cards download with scannable links and Share gift sends the link directly", { timeout: 60000 }, async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.route("https://wa.me/**", (route) => route.fulfill({ body: "WhatsApp share preview" }));
      await context.addInitScript(() => {
        Object.defineProperty(navigator, "share", { value: async (data) => {
          if (window.shareErrorName) throw new DOMException("Test sharing failure", window.shareErrorName);
          window.sharedGift = data;
        } });
      });
      const page = await context.newPage();
      try {
        for (const long of [false, true]) {
          await page.goto(`${base}/?t=u`);
          const url = await page.evaluate(async (longGift) => {
            const text = (length, offset) => Array.from({ length }, (_, i) =>
              String.fromCharCode(0x4e00 + ((i * 193 + offset) % 5000))).join("");
            const gift = {
              v: 2, niche: "gift", template: "gift",
              wish: longGift ? text(120, 0) : "Happy birthday, Priya!",
              date: "2090-02-14", letter: longGift ? text(500, 300) : "You are wonderful.",
              occasion: "couple"
            };
            const token = await window.ScanoraGiftCodec.encode(gift);
            const url = window.ScanoraGiftCodec.giftUrl(token);
            localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url, order: { niche: "gift" } }));
            return url;
          }, long);
          await page.reload();
          await page.locator("#download-gift-card").waitFor({ state: "visible", timeout: 10000 });
          for (const width of long ? [1024] : [768, 1024]) {
            const imageData = await page.evaluate(async (width) => {
              const source = document.getElementById("gift-card-preview");
              const scaled = document.createElement("canvas");
              scaled.width = width;
              scaled.height = Math.round(source.height * scaled.width / source.width);
              scaled.getContext("2d").drawImage(source, 0, 0, scaled.width, scaled.height);
              const jpeg = new Image();
              jpeg.src = scaled.toDataURL("image/jpeg", 0.82);
              await jpeg.decode();
              scaled.getContext("2d").drawImage(jpeg, 0, 0);
              return scaled.toDataURL("image/png").split(",")[1];
            }, width);
            const image = PNG.sync.read(Buffer.from(imageData, "base64"));
            const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
            assert.ok(decoded, `QR should scan after JPEG compression at ${width}px (${long ? "long" : "short"} gift)`);
            assert.equal(decoded.data, url);
          }
          const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.locator("#download-gift-card").click()
          ]);
          assert.equal(download.suggestedFilename(), "scanora-gift.png");
          const chunks = [];
          for await (const chunk of await download.createReadStream()) chunks.push(chunk);
          assert.ok(PNG.sync.read(Buffer.concat(chunks)).width > 0, "Download card must deliver a PNG");
          await page.locator("#share-gift").click();
          const shared = await page.evaluate(() => window.sharedGift);
          assert.equal(shared.url, url);
          assert.equal(shared.files, undefined);
          assert.equal(await page.locator("#result-status").textContent(), "");
          assert.equal(await page.locator("#gift-qr").count(), 0);
          if (!long) {
            for (const width of [320, 768]) {
              await page.setViewportSize({ width, height: 800 });
              const layout = await page.locator("#result").evaluate((result) => {
                const image = result.querySelector("canvas").getBoundingClientRect();
                const actions = result.querySelector(".result-actions").getBoundingClientRect();
                const buttons = [...result.querySelectorAll(".result-actions a")].map((node) =>
                  node.getBoundingClientRect().toJSON());
                return { image: image.toJSON(), actions: actions.toJSON(), buttons };
              });
              assert.ok(layout.actions.top >= layout.image.bottom, "Both actions must be below the card");
              assert.ok(Math.abs(layout.actions.left - layout.image.left) < 1);
              assert.ok(Math.abs(layout.actions.width - layout.image.width) < 1);
              assert.equal(layout.buttons[0].top, layout.buttons[1].top);
              assert.equal(layout.buttons[0].height, layout.buttons[1].height);
              assert.ok(Math.abs(layout.buttons[0].width - layout.buttons[1].width) < 1);
            }
            await page.setViewportSize({ width: 1280, height: 720 });
          }
        }
        await page.evaluate(() => { window.shareErrorName = "AbortError"; });
        await page.locator("#share-gift").click();
        assert.equal(await page.locator("#result-status").textContent(), "");
        await page.evaluate(() => { window.shareErrorName = "NotAllowedError"; });
        await page.locator("#share-gift").click();
        await page.getByText("Sharing could not open. Tap Share gift again to send it on WhatsApp.").waitFor();
        const href = await page.locator("#share-gift").getAttribute("href");
        const [popup] = await Promise.all([page.waitForEvent("popup"), page.locator("#share-gift").click()]);
        await popup.waitForURL(href);
        await popup.close();
      } finally { await context.close(); }
    });
    await t.test("UPI chooser supports app selection, QR, cancellation and unsupported browsers", async () => {
      for (const kind of ["mobile", "desktop", "unsupported"]) {
        const context = await browser.newContext({
          reducedMotion: "reduce",
          ...(kind === "mobile" ? { viewport: { width: 375, height: 812 }, userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile" } : {})
        });
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(mockResumableCheckout);
        if (kind === "unsupported") await context.addInitScript(() => { window.cashfreeLoadError = true; });
        const id = `sc_${"7".repeat(32)}`;
        let created = 0;
        let state = "unpaid";
        await context.route(`${base}/api/cashfree-create-order`, async (route) => {
          created++;
          await route.fulfill({ json: { order_id: id, payment_session_id: "session_demo", mode: "sandbox", amount: 1 } });
        });
        await context.route(`${base}/api/cashfree-check-order`, async (route) => {
          await route.fulfill({ json: { state, order_id: id } });
        });
        const page = await context.newPage();
        try {
          await page.goto(`${base}/?t=u`);
          await page.locator('[name="wish"]').fill("Just for you");
          await page.locator("#preview-submit").click();
          await page.waitForURL(`${base}/preview?t=u`);
          await page.locator("#preview-policy-accept").check();
          await page.locator("#preview-unlock").click();
          if (kind === "unsupported") {
            await page.waitForFunction(() => !document.getElementById("purchase").disabled);
            assert.equal(await page.locator("#upi-dialog").isVisible(), false);
            assert.equal(await page.locator("#result").isHidden(), true);
            assert.equal(await page.evaluate(() => window.checkoutOpens.length), 0);
            assert.match(await page.locator("#form-error").textContent(), /could not confirm|UPI is unavailable/);
          } else {
            await page.locator("#upi-dialog").waitFor({ state: "visible" });
            if (kind === "mobile") {
              assert.equal(await page.locator("#upi-apps button").count(), 3);
              assert.equal(await page.evaluate(() => window.checkoutOpens.length), 0);
              await page.getByRole("button", { name: "Google Pay", exact: true }).click();
            }
            await page.waitForFunction(() => window.checkoutOpens.length === 1);
            assert.equal(created, 1);
            await page.locator("#upi-close").click();
            await page.waitForFunction(() => !document.getElementById("purchase").disabled);
            assert.equal(await page.locator("#result").isHidden(), true, "closing payment does not unlock a gift");
          }
          assert.equal(created, 1);
          state = "paid";
          await page.reload();
          await page.locator("#download-gift-card").waitFor({ state: "visible" });
          assert.equal(await page.locator("#checkout").isHidden(), true);
          assert.equal(await page.evaluate(() => localStorage.getItem("scanora-payment-recovery-v1")), null);
          assert.equal(created, 1, "verified recovery does not create another charge");
        } finally { await context.close(); }
      }
    });
    await t.test("oversized legacy gift links still show the link when a QR cannot fit", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        const url = await page.evaluate(async () => {
          const token = await window.ScanoraGiftCodec.encode({
            v: 2, niche: "gift", template: "gift", wish: "An earlier wish",
            date: "2090-02-14", letter: "A".repeat(3000)
          });
          const link = window.ScanoraGiftCodec.giftUrl(token);
          localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url: link }));
          return link;
        });
        await page.reload();
        await page.locator("#result-error").waitFor({ state: "visible" });
        assert.match(await page.locator("#result-error").textContent(), /too long.*share its link/);
        assert.equal(await giftUrlFor(page), url);
        assert.equal(await page.locator("#gift-card-preview").isHidden(), true);
        assert.equal(await page.locator("#download-gift-card").isHidden(), true);
        assert.equal(await page.locator("#share-gift").isVisible(), true);
      } finally { await context.close(); }
    });
    await t.test("saved paid checkouts restore the original gift without a Checkout response", async () => {
      for (const previewChanges of [{}, { wish: "An edited wish" }]) {
        const context = await browser.newContext({ reducedMotion: "reduce" });
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(mockResumableCheckout);
        const created = [];
        const checked = [];
        await context.route(`${base}/api/check-order`, async (route) => {
          checked.push(route.request().postDataJSON());
          await route.fulfill({ json: { state: "paid", order_id: "order_saved123" } });
        });
        await context.route(`${base}/api/cashfree-create-order`, async (route) => {
          created.push(route.request().postDataJSON());
          await route.fulfill({ json: {
            order_id: `sc_${"b".repeat(32)}`, payment_session_id: "session_new", mode: "sandbox", amount: 1
          } });
        });
        const page = await context.newPage();
        try {
          const { savedToken, previewToken } = await seedSavedCheckout(page, base, previewChanges);
          assert.notEqual(savedToken, previewToken, "a fresh IV must not make an unchanged gift a different purchase");
          await page.locator("#result").waitFor({ state: "visible" });
          await page.waitForFunction(() => localStorage.getItem("scanora-payment-recovery-v1") === null);
          assert.equal(await giftUrlFor(page), `${base}/g#${savedToken}`);
          assert.deepEqual(checked, [{ order_id: "order_saved123", template_type: "gift" }]);
          assert.deepEqual(created, []);
          assert.equal(await page.locator("#recovery").count(), 0);
          assert.equal(await page.locator("#form-error").textContent(), "");
          assert.equal(await page.locator("#purchase").isHidden(), !previewChanges.wish);
          if (previewChanges.wish) {
            await page.locator("#policy-accept").check();
            await page.locator("#purchase").click();
            await page.waitForFunction(() => window.checkoutOpens.length === 1);
            assert.equal(created.length, 1, "an edited gift can be purchased after the original is delivered");
          } else {
            await page.reload();
            await page.locator("#result").waitFor({ state: "visible" });
            assert.equal(await giftUrlFor(page), `${base}/g#${savedToken}`);
            assert.equal(checked.length, 1);
          }
        } finally { await context.close(); }
      }
    });
    await t.test("unpaid old-price checkouts never reopen or start a new charge", async () => {
      for (const previewChanges of [{}, { wish: "An edited wish" }]) {
        const context = await browser.newContext({ reducedMotion: "reduce" });
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(mockResumableCheckout);
        const created = [];
        await context.route(`${base}/api/check-order`, async (route) => {
          await route.fulfill({ json: { state: "unpaid", order_id: route.request().postDataJSON().order_id } });
        });
        await context.route(`${base}/api/cashfree-create-order`, async (route) => {
          created.push(route.request().postDataJSON());
          await route.fulfill({ status: 500, json: { error: "Unexpected order" } });
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        try {
          const { savedToken, previewToken } = await seedSavedCheckout(page, base, previewChanges);
          assert.notEqual(savedToken, previewToken);
          await page.locator("#policy-accept").check();
          await page.evaluate(() => {
            const button = document.getElementById("purchase");
            for (let index = 0; index < 3; index++) button.dispatchEvent(new MouseEvent("click"));
          });
          await page.waitForFunction(() => !document.getElementById("purchase").disabled);
          assert.deepEqual(await page.evaluate(() => window.checkoutOpens), []);
          assert.equal(created.length, 0);
          assert.match(await page.locator("#form-error").textContent(), /price has changed/i);
          assert.equal(await page.locator("#recovery").count(), 0);
          assert.equal(await page.locator("#result").isHidden(), true);
          assert.equal(await page.evaluate(() =>
            JSON.parse(localStorage.getItem("scanora-payment-recovery-v1")).orderId), "order_saved123");
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      }
    });
    await t.test("old Cashfree orders cannot be reopened at the new price but paid gifts recover", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      const id = `sc_${"9".repeat(32)}`;
      let state = "unpaid";
      let created = 0;
      await context.route(`${base}/api/check-order`, async (route) => {
        await route.fulfill({ json: { state: "unpaid", order_id: "order_saved123" } });
      });
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        await route.fulfill({ json: { state, order_id: id } });
      });
      await context.route(`${base}/api/cashfree-create-order`, async (route) => {
        created++;
        await route.fulfill({ status: 500, json: { error: "Unexpected order" } });
      });
      const page = await context.newPage();
      try {
        const { savedToken } = await seedSavedCheckout(page, base);
        await page.evaluate((orderId) => {
          for (const storage of [localStorage, sessionStorage]) {
            const order = JSON.parse(storage.getItem("scanora-payment-recovery-v1"));
            Object.assign(order, { provider: "cashfree", orderId, mode: "sandbox", paymentSessionId: "session_old", amount: 1900 });
            storage.setItem("scanora-payment-recovery-v1", JSON.stringify(order));
          }
        }, id);
        await page.reload();
        await page.locator("#checkout").waitFor({ state: "visible" });
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.getByText(/price has changed/i).waitFor({ state: "visible" });
        assert.deepEqual(await page.evaluate(() => window.checkoutOpens), []);
        assert.equal(created, 0);
        state = "paid";
        await page.reload();
        await page.locator("#result").waitFor({ state: "visible" });
        assert.equal(await giftUrlFor(page), `${base}/g#${savedToken}`);
      } finally { await context.close(); }
    });
    await t.test("Wish without a date previews, pays and opens without date panels", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      await context.addInitScript(() => { window.completeCashfreePayments = true; });
      const id = `sc_${"f".repeat(32)}`;
      await context.route(`${base}/api/cashfree-create-order`, async (route) => {
        await route.fulfill({ json: { order_id: id, payment_session_id: "session_test", mode: "sandbox", amount: 1 } });
      });
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        await route.fulfill({ json: { state: "paid", order_id: id } });
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await page.goto(`${base}/?t=u`);
        assert.equal(await page.locator('.date-fields input[type="date"]').count(), 1);
        assert.equal(await page.locator('[name="date"]').evaluate((input) => input.required), false);
        await page.locator('[name="wish"]').fill("Merry Christmas!");
        await page.getByRole("radio", { name: "Yes" }).check();
        await page.locator('[name="letter"]').fill("Wishing you a lovely Christmas.");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=u`);
        await page.locator("#gift").waitFor({ state: "visible" });
        for (const selector of [".timer-label", ".timer", ".details-grid"]) {
          assert.equal(await page.locator(selector).isHidden(), true);
        }
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator("#letter-text").textContent(), "Wishing you a lovely Christmas.");
        await page.goBack();
        await page.locator("#preview-policy-accept").check();
        await page.locator("#preview-unlock").click();
        await page.waitForURL(`${base}/?t=u#purchase`);
        assert.equal(await page.locator(".checkout-summary").count(), 0);
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        const url = await giftUrlFor(page);
        await page.goto(url);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator(".timer").isHidden(), true);
        assert.equal(await page.locator(".details-grid").isHidden(), true);
        assert.equal(await page.locator("#keepsake-wish").textContent(), "Merry Christmas!");
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await t.test("Cashfree redirect restores the saved gift and resumes unpaid orders", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      let state = "unpaid";
      const id = `sc_${"c".repeat(32)}`;
      const checks = [];
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        checks.push(route.request().postDataJSON());
        await route.fulfill({ json: { state, order_id: id } });
      });
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        const token = await page.evaluate(async (orderId) => {
          const gift = { v: 2, niche: "gift", template: "gift", wish: "Cashfree wish", date: "2090-02-14", letter: "" };
          const token = await window.ScanoraGiftCodec.encode(gift);
          const order = { provider: "cashfree", orderId, mode: "sandbox", paymentSessionId: "session_saved", amount: 100,
            niche: "gift", template: "gift", templateType: "gift", giftToken: token };
          localStorage.setItem("scanora-payment-recovery-v1", JSON.stringify(order));
          sessionStorage.setItem("scanora-preview-token-v2", token);
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify(gift));
          history.replaceState(null, "", "/?t=u#purchase");
          return token;
        }, id);
        await page.reload();
        await page.locator("#checkout").waitFor({ state: "visible" });
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.waitForFunction(() => window.checkoutOpens.length === 1);
        assert.deepEqual(await page.evaluate(() => window.checkoutOpens), ["session_saved"]);
        assert.equal(await page.evaluate(() =>
          "phone" in JSON.parse(localStorage.getItem("scanora-payment-recovery-v1"))), false);
        state = "paid";
        await page.reload();
        await page.locator("#result").waitFor({ state: "visible" });
        await page.waitForFunction(() => localStorage.getItem("scanora-payment-recovery-v1") === null);
        assert.equal(await giftUrlFor(page), `${base}/g#${token}`);
        assert.ok(checks.length >= 2);
      } finally { await context.close(); }
    });
    await t.test("uncertain Cashfree payments never create another order", async () => {
      for (const status of ["pending", "refunded", "unavailable"]) {
        const context = await browser.newContext({ reducedMotion: "reduce" });
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(mockResumableCheckout);
        const id = `sc_${"d".repeat(32)}`;
        let created = 0;
        await context.route(`${base}/api/cashfree-create-order`, async (route) => {
          created++;
          await route.fulfill({ status: 500, json: { error: "Unexpected order" } });
        });
        await context.route(`${base}/api/cashfree-check-order`, async (route) => {
          await route.fulfill({
            status: status === "refunded" ? 409 : status === "unavailable" ? 502 : 200,
            json: status === "pending" ? { state: "pending", order_id: id } : { error: "Verification unavailable" }
          });
        });
        const page = await context.newPage();
        try {
          await page.goto(`${base}/?t=u`);
          await page.evaluate(async (orderId) => {
            const gift = { v: 2, niche: "gift", template: "gift", wish: "Saved wish", date: "2090-02-14", letter: "" };
            const token = await window.ScanoraGiftCodec.encode(gift);
            localStorage.setItem("scanora-payment-recovery-v1", JSON.stringify({
              provider: "cashfree", orderId, mode: "sandbox", paymentSessionId: "session_saved",
              niche: "gift", template: "gift", templateType: "gift", giftToken: token
            }));
            sessionStorage.setItem("scanora-preview-token-v2", token);
            sessionStorage.setItem("scanora-preview-v1", JSON.stringify(gift));
            history.replaceState(null, "", "/?t=u#purchase");
          }, id);
          await page.reload();
          await page.locator("#form-error").waitFor({ state: "visible" });
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          await page.waitForFunction(() => !document.getElementById("purchase").disabled);
          assert.equal(created, 0);
          assert.deepEqual(await page.evaluate(() => window.checkoutOpens), []);
          assert.equal(await page.locator("#result").isHidden(), true);
          assert.equal(await page.evaluate(() =>
            JSON.parse(localStorage.getItem("scanora-payment-recovery-v1")).orderId), id);
        } finally { await context.close(); }
      }
    });
    await t.test("uncertain payment status never opens another checkout or discards its saved order", async () => {
      for (const state of ["pending", "unavailable", "invalid"]) {
        const context = await browser.newContext({ reducedMotion: "reduce" });
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(mockResumableCheckout);
        let created = 0;
        await context.route(`${base}/api/create-order`, async (route) => {
          created++;
          await route.fulfill({ json: { order_id: "order_new123", key_id: "rzp_test_id" } });
        });
        await context.route(`${base}/api/check-order`, async (route) => {
          await route.fulfill({
            status: state === "unavailable" ? 502 : 200,
            json: state === "unavailable" ? { error: "Payment verification is temporarily unavailable." }
              : { state: state === "invalid" ? "paid" : state,
                order_id: state === "invalid" ? "order_other" : "order_saved123" }
          });
        });
        const page = await context.newPage();
        try {
          await seedSavedCheckout(page, base);
          await page.locator("#form-error").waitFor({ state: "visible" });
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          await page.waitForFunction(() => !document.getElementById("purchase").disabled);
          assert.equal(created, 0);
          assert.deepEqual(await page.evaluate(() => window.checkoutOpens), []);
          assert.equal(await page.locator("#result").isHidden(), true);
          assert.equal(await page.locator("#recovery").count(), 0);
          assert.doesNotMatch(await page.locator("#form-error").textContent(), /Recover|recovery|previous payment|No completed payment response/);
          assert.equal(await page.evaluate(() =>
            JSON.parse(localStorage.getItem("scanora-payment-recovery-v1")).orderId), "order_saved123");
        } finally { await context.close(); }
      }
    });
    await t.test("removed Business links and drafts never render as Wish", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await page.goto(`${base}/?t=u`);
        const legacyTokens = await page.evaluate(async () => {
          const gift = {
            v: 2, niche: "visiting-card", template: "business", wish: "Legacy Studio", phone: "919876543210"
          };
          const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("scanora-static-gift-link-key-v2-2026"));
          const key = await crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt"]);
          const tokens = [];
          for (const payload of [gift, { b: 1, n: gift.wish, p: gift.phone }]) {
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
              new TextEncoder().encode(JSON.stringify(payload))));
            const bytes = new Uint8Array(iv.length + encrypted.length);
            bytes.set(iv); bytes.set(encrypted, iv.length);
            tokens.push("s2." + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
          }
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify(gift));
          sessionStorage.setItem("scanora-preview-token-v2", tokens[0]);
          sessionStorage.setItem("scanora-form-state-v2", JSON.stringify({
            niche: gift.niche, values: { wish: gift.wish, phone: gift.phone }
          }));
          localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url: `${location.origin}/g#${tokens[0]}` }));
          sessionStorage.setItem("scanora-payment-recovery-v1", JSON.stringify({
            template: "business", niche: gift.niche, orderId: "order_old123", giftToken: tokens[0]
          }));
          return tokens;
        });
        await assert.rejects(page.evaluate(() => window.ScanoraGiftCodec.encode({
          template: "business", wish: "Legacy Studio", phone: "919876543210"
        })), /Please choose Wish or Invitation/);
        await page.goto(`${base}/preview?t=b`);
        await page.locator("#error").waitFor({ state: "visible" });
        assert.match(await page.locator("#error").textContent(), /no longer available/);
        assert.equal(await page.locator("#gift").isHidden(), true);
        for (const token of [...legacyTokens, "b1.retired"]) {
          await page.goto(`${base}/g#${token}`);
          await page.locator("#error").waitFor({ state: "visible" });
          assert.match(await page.locator("#error").textContent(), /no longer available/);
          assert.equal(await page.locator("#gift").isHidden(), true);
        }
        await page.goto(`${base}/?t=u#purchase`);
        await page.waitForFunction(() => sessionStorage.getItem("scanora-preview-token-v2") === null);
        assert.equal(await page.locator('[name="wish"]').inputValue(), "");
        assert.equal(await page.locator("#checkout").isHidden(), true);
        assert.equal(await page.locator("#result").isHidden(), true);
        assert.equal(await page.locator("#recovery").count(), 0);
        assert.equal(await page.evaluate(() => sessionStorage.getItem("scanora-payment-recovery-v1")), null);
        await page.evaluate(() => {
          sessionStorage.removeItem("scanora-form-state-v2");
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify({
            template: "business", wish: "Legacy Studio", date: "2020-01-01"
          }));
        });
        await page.reload();
        await page.waitForFunction(() => sessionStorage.getItem("scanora-preview-v1") === null);
        assert.equal(await page.locator('[name="wish"]').inputValue(), "");
        assert.equal(await page.locator("#checkout").isHidden(), true);
        await page.locator('[name="wish"]').fill("A fresh wish");
        await page.locator('[name="date"]').fill("2090-02-14");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=u`);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#keepsake-wish").textContent(), "A fresh wish");
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await t.test("wedding time converts AM and PM and restores older drafts", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=w`);
        await page.evaluate(() => sessionStorage.setItem("scanora-form-state-v2", JSON.stringify({
          niche: "wedding",
          values: {
            partner1: "Asha", partner2: "Ravi", day: "14", month: "2", year: "2090",
            eventTime: "00:05", venue: "https://maps.app.goo.gl/SGx6ntbMT5nsHnYb7", message: "Come celebrate with our family."
          }
        })));
        await page.reload();
        assert.equal(await page.locator('[name="date"]').inputValue(), "2090-02-14");
        assert.equal(await page.locator('[name="date"]').evaluate((input) => input.required), true);
        assert.equal(await page.locator('[name="eventHour"]').inputValue(), "12");
        assert.equal(await page.locator('[name="eventMinute"]').inputValue(), "05");
        assert.equal(await page.locator('[name="eventPeriod"]').inputValue(), "AM");
        await page.locator('[name="date"]').fill("");
        await page.locator("#preview-submit").click();
        assert.equal(new URL(page.url()).pathname, "/");
        assert.equal(await page.locator('[name="date"]').evaluate((input) => input.validity.valueMissing), true);
        await page.locator('[name="date"]').fill("2090-02-14");
        await page.locator('[name="eventHour"]').fill("13");
        assert.equal(await page.locator('[name="eventHour"]').evaluate((input) => input.validity.valid), false);
        await page.locator('[name="eventHour"]').fill("12");
        await page.locator('[name="partner1"]').fill("Venkata Satyanarayana");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=w`);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.match(await page.locator("#remaining").textContent(), /12:05\s*am/i);
        assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem("scanora-preview-v1")).time), "00:05");
        assert.equal(await page.locator(".wedding-line-start").evaluate((path) => getComputedStyle(path).animationName), "none");
        assert.equal(await page.locator(".wedding-heart-fill").evaluate((path) => getComputedStyle(path).opacity), "1");
        assert.equal(await page.locator(".wish-bloom-scene").isVisible(), false);
        assert.equal(await page.locator("#wedding-hero").evaluate((hero) =>
          getComputedStyle(hero, "::before").backgroundImage.includes("244, 203, 208")), true);
        await page.setViewportSize({ width: 320, height: 700 });
        const layout = await page.locator("#wedding-title").evaluate((title) => {
          const titleRect = title.getBoundingClientRect();
          const [groom, bride] = title.querySelectorAll(".wedding-name");
          const divider = title.querySelector(".wedding-weds").getBoundingClientRect();
          return {
            overflow: document.documentElement.scrollWidth > innerWidth,
            centered: [groom, bride].every((name) => {
              const rect = name.getBoundingClientRect();
              return Math.abs(rect.left + rect.width / 2 - (titleRect.left + titleRect.width / 2)) < 1;
            }),
            ordered: groom.getBoundingClientRect().bottom <= divider.top && divider.bottom <= bride.getBoundingClientRect().top
          };
        });
        assert.deepEqual(layout, { overflow: false, centered: true, ordered: true });
        assert.equal(await page.getByText("Open venue map").getAttribute("href"), "https://maps.app.goo.gl/SGx6ntbMT5nsHnYb7");
        assert.equal(await page.getByText("https://maps.app.goo.gl/SGx6ntbMT5nsHnYb7").count(), 0);
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator("#letter-text").textContent(), "Come celebrate with our family.");
        await page.goto(`${base}/?t=w`);
        assert.equal(await page.locator('[name="eventPeriod"]').inputValue(), "AM");
        await page.locator('[name="eventPeriod"]').selectOption("PM");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=w`);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.match(await page.locator("#remaining").textContent(), /12:05\s*pm/i);
        assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem("scanora-preview-v1")).time), "12:05");
      } finally {
        await context.close();
      }
    });
    await t.test("long template content fits narrow and wide layouts", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      const widths = [280, 320, 375, 768, 1280];
      async function assertNoHorizontalOverflow(stage) {
        for (const width of widths) {
          await page.setViewportSize({ width, height: 800 });
          const layout = await page.evaluate(() => {
            const banner = document.getElementById("preview-banner");
            const content = document.getElementById("gift");
            const previewVisible = Boolean(banner && content && !banner.hidden && !content.hidden);
            const bannerRect = previewVisible ? banner.getBoundingClientRect() : null;
            const timerCells = [...document.querySelectorAll(".timer div")]
              .filter((cell) => cell.getClientRects().length);
            return {
              documentWidth: document.documentElement.scrollWidth,
              bannerOutsideViewport: previewVisible && bannerRect.bottom > innerHeight + 1,
              bannerPosition: previewVisible ? getComputedStyle(banner).position : "fixed",
              timerRows: new Set(timerCells.map((cell) => Math.round(cell.getBoundingClientRect().top))).size
            };
          });
          assert.ok(layout.documentWidth <= width, `${stage} overflows at ${width}px (${layout.documentWidth}px)`);
          assert.equal(layout.bannerOutsideViewport, false, `${stage} clips the preview button at ${width}px`);
          assert.equal(layout.bannerPosition, "fixed");
          assert.ok(layout.timerRows <= 1, `${stage} splits the timer into rows at ${width}px`);
        }
        await page.setViewportSize({ width: 1280, height: 800 });
      }
      async function fillDate() {
        await page.locator('[name="date"]').fill("2090-02-14");
      }
      async function openPreview(code) {
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=${code}`);
        await page.locator("#gift").waitFor({ state: "visible" });
      }
      try {
        await page.goto(`${base}/`);
        await assertNoHorizontalOverflow("template chooser");

        await page.goto(`${base}/?t=u`);
        await page.locator('[name="wish"]').fill("W".repeat(120));
        await fillDate();
        await openPreview("u");
        assert.equal(await page.locator(".wish-line").first().evaluate((node) => getComputedStyle(node).animationName), "none");
        assert.equal(await page.locator(".wish-heart-fill").evaluate((node) => getComputedStyle(node).opacity), "1");
        await assertNoHorizontalOverflow("long wish");
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        await assertNoHorizontalOverflow("wish letter");

        await page.goto(`${base}/?t=w`);
        await page.locator('[name="partner2"]').fill("G".repeat(40));
        await page.locator('[name="partner1"]').fill("B".repeat(40));
        await page.locator('[name="eventHour"]').fill("6");
        await page.locator('[name="eventMinute"]').fill("30");
        await page.locator('[name="eventPeriod"]').selectOption("PM");
        await page.locator('[name="venue"]').fill("V".repeat(120));
        await page.locator('[name="message"]').fill("M".repeat(500));
        await fillDate();
        await openPreview("w");
        await assertNoHorizontalOverflow("long wedding names and details");
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        await assertNoHorizontalOverflow("long wedding letter heading");
        assert.equal(await page.locator("#letter-heading").evaluate((heading) =>
          heading.scrollWidth <= heading.clientWidth), true);

        await page.goto(`${base}/?t=w`);
        await page.locator('[name="partner2"]').fill("RamBabu Vanumu");
        await page.locator('[name="partner1"]').fill("Satya Kumari");
        await openPreview("w");
        await page.setViewportSize({ width: 320, height: 800 });
        await page.waitForFunction(() => [...document.querySelectorAll(".wedding-name")].every((name) => {
          const range = document.createRange();
          range.selectNodeContents(name);
          return range.getClientRects().length === 1 && name.scrollWidth <= name.clientWidth;
        }));
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator(".letter-bird-perch").evaluate((bird) => bird.getBoundingClientRect().width), 104);
        assert.equal(await page.locator("#letter-heading").evaluate((heading) => {
          const style = getComputedStyle(heading);
          return heading.getBoundingClientRect().height <= parseFloat(style.lineHeight) * 3 + 1;
        }), true);
        assert.equal(await page.locator(".letter-header").evaluate((header) => {
          const heading = header.querySelector("h1").getBoundingClientRect();
          const bird = header.querySelector(".letter-bird-perch").getBoundingClientRect();
          return header.classList.contains("is-stacked") &&
            Math.abs(heading.left + heading.width / 2 - bird.left - bird.width / 2) < 1;
        }), true);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForFunction(() => {
          const heading = document.getElementById("letter-heading");
          const style = getComputedStyle(heading);
          return heading.getBoundingClientRect().height <= parseFloat(style.lineHeight) * 3 + 1 &&
            parseFloat(style.fontSize) === 48;
        });

        await page.goto(`${base}/?t=w`);
        await page.locator('[name="partner2"]').fill("Ram");
        await page.locator('[name="partner1"]').fill("Satya");
        await page.locator('[name="venue"]').fill("Example venue");
        await openPreview("w");
        assert.equal(await page.locator(".wedding-frame").count(), 0);
        for (const viewport of [{ width: 320, height: 700 }, { width: 360, height: 795 }, { width: 375, height: 812 }]) {
          await page.setViewportSize(viewport);
          const layout = await page.locator("#wedding-hero").evaluate((hero) => ({
            heroHeight: hero.getBoundingClientRect().height,
            viewportHeight: innerHeight,
            nameSizes: [...hero.querySelectorAll(".wedding-name")].map((name) => parseFloat(getComputedStyle(name).fontSize)),
            bird: document.querySelector("#open-letter .messenger-bird").getBoundingClientRect().toJSON(),
            noteBottom: document.querySelector("#open-letter").getBoundingClientRect().bottom,
            unlockTop: document.querySelector("#preview-unlock").getBoundingClientRect().top
          }));
          assert.ok(layout.heroHeight <= layout.viewportHeight * .3, "Short wedding names should not occupy half the mobile screen.");
          assert.ok(layout.nameSizes.every((size) => size >= 36), "Compact spacing must not shrink short calligraphy names.");
          assert.equal(layout.bird.width, 104);
          assert.ok(layout.bird.bottom <= layout.viewportHeight, "The full-size bird should remain within the first mobile screen.");
          if (viewport.height >= 795) {
            await page.locator("#open-letter").scrollIntoViewIfNeeded();
            await page.locator("#open-letter").evaluate((note) => note.scrollIntoView({ block: "center" }));
            assert.equal(await page.locator("#open-letter").evaluate((note) =>
              note.getBoundingClientRect().bottom <= document.getElementById("preview-banner").getBoundingClientRect().top - 12
            ), true, "The note must scroll clear of the preview payment controls.");
          }
        }
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        await page.setViewportSize({ width: 320, height: 800 });
        await page.waitForFunction(() => {
          const header = document.querySelector(".letter-header");
          const heading = header.querySelector("h1").getBoundingClientRect();
          const bird = header.querySelector(".letter-bird-perch").getBoundingClientRect();
          return !header.classList.contains("is-stacked") && bird.width === 104 &&
            Math.abs(heading.top + heading.height / 2 - bird.top - bird.height / 2) < 1 &&
            heading.right <= bird.left;
        });

      } finally {
        await context.close();
      }
    });
    await t.test("all policy pages load their design, fonts and working navigation", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      const failures = [];
      page.on("pageerror", (error) => failures.push(error.message));
      page.on("response", (response) => {
        if (response.url().startsWith(base) && response.status() >= 400) {
          failures.push(`${response.status()} ${new URL(response.url()).pathname}`);
        }
      });
      try {
        for (const route of pageRoutes) {
          await page.goto(`${base}${route}`);
          await page.locator(".policy-card h1").waitFor({ state: "visible" });
          await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.locator("#template-chooser").count(), 0);
          assert.equal(await page.locator(".site-footer a[aria-current='page']").getAttribute("href"), route);
          assert.equal(await page.locator(".policy-card").evaluate((card) =>
            getComputedStyle(card).borderRadius), "24px", `${route} must load its policy design`);
          assert.equal(await page.locator(".policy-card h1").evaluate((heading) =>
            getComputedStyle(heading).fontFamily.includes("Cormorant Garamond") &&
            [...document.fonts].some((font) => font.family === "Cormorant Garamond" && font.status === "loaded")), true);
          assert.equal(await page.locator(".policy-card h1, .policy-card h2, .policy-card .policy-price").evaluateAll((elements) =>
            elements.every((element) => getComputedStyle(element).fontVariantNumeric === "lining-nums")), true,
            `${route} should use normal baseline-aligned numbers in headings and pricing`);
          for (const width of [280, 375, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
              `${route} should not overflow at ${width}px`);
          }
          const links = await page.locator(".site-footer nav a").evaluateAll((anchors) =>
            anchors.map((anchor) => anchor.getAttribute("href")));
          assert.deepEqual(links, pageRoutes);
        }
        await page.getByRole("link", { name: "Pricing", exact: true }).click();
        await page.waitForURL(`${base}/pricing`);
        await page.getByRole("link", { name: "Create a free preview", exact: true }).click();
        await page.waitForURL(`${base}/`);
        assert.equal(await page.locator("#template-chooser").isVisible(), true);
        assert.deepEqual(failures, []);
      } finally {
        await context.close();
      }
    });
    await t.test("shop URL takes precedence over saved drafts and invalid codes show the chooser", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u&n=wedding`);
        assert.equal(await page.locator('[name="niche"]').inputValue(), "gift");
        assert.equal(await page.locator('[name="niche"]').isHidden(), true);
        await page.locator('[name="wish"]').fill("Universal draft");
        await page.getByRole("radio", { name: "Yes" }).check();
        await page.locator('[name="letter"]').fill("A personal letter.");
        await page.reload();
        assert.equal(await page.locator('[name="wish"]').inputValue(), "Universal draft");
        assert.equal(await page.locator('[name="letter"]').inputValue(), "A personal letter.");
        assert.equal(await page.getByText("We'll include a letter for you").isHidden(), true);
        await page.locator('[name="date"]').fill("2020-02-14");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=u`);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator("#letter-text").textContent(), "A personal letter.");
        await page.goto(`${base}/?t=u`);

        await page.evaluate(async () => {
          const gift = {
            v: 2, niche: "gift", template: "gift", wish: "Universal draft",
            recipient: "Alex", sender: "Sam", date: "2020-01-01", letter: ""
          };
          sessionStorage.setItem("scanora-preview-token-v2", await window.ScanoraGiftCodec.encode(gift));
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify(gift));
        });
        await page.goto(`${base}/?t=w#purchase`);
        assert.equal(await page.locator('[name="niche"]').inputValue(), "wedding");
        assert.equal(await page.locator('[name="niche"]').isHidden(), true);
        assert.equal(await page.locator('[name="partner1"]').isVisible(), true);
        assert.notEqual(await page.locator('[name="wish"]').inputValue(), "Universal draft");
        assert.equal(await page.locator("#checkout").isHidden(), true);

        for (const query of ["?t=b", "?t=invalid", "", "?n=gift", "?ref=SHOP101&n=gift"]) {
          await page.goto(`${base}/${query}`);
          assert.equal(await page.locator("#template-chooser").isVisible(), true);
          assert.equal(await page.locator("#personalisation").isHidden(), true);
          assert.equal(await page.locator("#checkout").isHidden(), true);
          assert.deepEqual(await page.locator(".template-option strong").allTextContents(), ["Wish", "Invitation"]);
          for (const [label, code, niche] of [
            ["Wish", "u", "gift"], ["Invitation", "w", "wedding"]
          ]) {
            const link = page.getByRole("link", { name: new RegExp(label) });
            const url = new URL(await link.getAttribute("href"), base);
            assert.equal(url.searchParams.get("t"), code);
            assert.equal(url.searchParams.has("n"), false);
            if (query.includes("ref=")) assert.equal(url.searchParams.get("ref"), "SHOP101");
            await link.click();
            await page.locator("#personalisation").waitFor({ state: "visible" });
            assert.equal(await page.locator("#template-chooser").isHidden(), true);
            assert.equal(await page.locator('[name="niche"]').inputValue(), niche);
            assert.equal(await page.locator("#personalisation").isVisible(), true);
            await page.goBack();
          }
        }
      } finally {
        await context.close();
      }
    });
  } finally {
    if (browser) await browser.close();
  }
});
