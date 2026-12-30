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
  ".jpg": "image/jpeg", ".json": "application/json", ".mp4": "video/mp4", ".png": "image/png", ".svg": "image/svg+xml",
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
  return page.evaluate(() => JSON.parse(localStorage.getItem("scanora-unlocked-v2")).url);
}

function mockResumableCheckout() {
  window.checkoutOpens = [];
  window.Cashfree = ({ mode }) => ({
    checkout(options) {
      window.checkoutOpens.push(options.paymentSessionId);
      window.testCheckoutOptions = { ...options, mode };
      if (window.cashfreeLoadError) return Promise.resolve({ error: { code: "unsupported" } });
      return window.completeCashfreePayments ? Promise.resolve({ paymentDetails: {} }) : new Promise(() => {});
    }
  });
  window.Razorpay = class {
    constructor(options) { this.options = options; window.lastCheckout = this; }
    on() {}
    open() { window.checkoutOpens.push(this.options.order_id); }
  };
}

function recordCardText() {
  window.cardTextDraws = [];
  window.cardDecorationDraws = [];
  window.cardQrBackgrounds = [];
  const fillText = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
    if (this.canvas.width === 1600) {
      window.cardTextDraws.push({ text, x, y, height: this.canvas.height, font: this.font, width: this.measureText(text).width });
    }
    return fillText.call(this, text, x, y, ...args);
  };
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
    if (this.canvas.width === 1600 && image instanceof HTMLImageElement && args.length === 4) {
      const [x, y, width, height] = args;
      window.cardDecorationDraws.push({ x, y, width, height });
    }
    return drawImage.call(this, image, ...args);
  };
  const fillRect = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
    if (this.canvas.width === 1600 && this.fillStyle === "#fffdf2" && width > 500) {
      window.cardQrBackgrounds.push({ x, y, width, height });
    }
    return fillRect.call(this, x, y, width, height);
  };
}

async function assertCardSpacing(page) {
  const layout = await page.evaluate(() => ({
    decorations: window.cardDecorationDraws,
    backgrounds: window.cardQrBackgrounds,
    prompt: window.cardTextDraws.find((entry) => entry.text.startsWith("SCAN TO OPEN"))
  }));
  assert.equal(layout.decorations.length, 2);
  assert.equal(layout.backgrounds.length, 2);
  const [frame, ribbon] = layout.decorations;
  const [panel, quietZone] = layout.backgrounds;
  assert.ok(frame.x < panel.x && frame.y < panel.y &&
    frame.x + frame.width > panel.x + panel.width && frame.y + frame.height > panel.y + panel.height);
  assert.ok(ribbon.y + ribbon.height > panel.y && ribbon.y + ribbon.height <= quietZone.y);
  assert.ok(frame.y + frame.height + 15 < layout.prompt.y);
}

async function assertDirectQrDownload(page, url) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#download-qr").click()
  ]);
  assert.equal(download.suggestedFilename(), "scanora-qr.png");
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const png = PNG.sync.read(Buffer.concat(chunks));
  assert.equal(png.width, png.height);
  let first = 0;
  while (first < png.height && !png.data.subarray(first * png.width * 4, (first + 1) * png.width * 4).some((value, i) => i % 4 === 0 && value === 0)) first++;
  let left = 0;
  while (png.data[(first * png.width + left) * 4] !== 0) left++;
  let finder = 0;
  while (png.data[(first * png.width + left + finder) * 4] === 0) finder++;
  assert.equal(first, left);
  assert.equal(first, finder / 7 * 4);
  assert.equal(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data, url);
}

async function seedSavedCheckout(page, base, previewChanges = {}, amount = 4900) {
  await page.goto(`${base}/?t=u`);
  const tokens = await page.evaluate(async ({ changes, amount }) => {
    const gift = { v: 2, niche: "gift", template: "gift", wish: "Saved wish", date: "2090-02-14", letter: "" };
    const savedToken = await window.ScanoraGiftCodec.encode(gift);
    const preview = { ...gift, ...changes };
    const previewToken = await window.ScanoraGiftCodec.encode(preview);
    const order = { orderId: "order_saved123", keyId: "rzp_test_id", amount, currency: "INR",
      niche: gift.niche, template: gift.template, templateType: gift.template, giftToken: savedToken };
    for (const storage of [localStorage, sessionStorage]) {
      storage.setItem("scanora-payment-recovery-v1", JSON.stringify(order));
    }
    sessionStorage.setItem("scanora-preview-v1", JSON.stringify(preview));
    sessionStorage.setItem("scanora-preview-token-v2", previewToken);
    return { savedToken, previewToken };
  }, { changes: previewChanges, amount });
  const code = previewChanges.template === "wedding" ? "w" : "u";
  await page.evaluate((templateCode) => history.replaceState(null, "", `/?t=${templateCode}#purchase`), code);
  await page.reload();
  await page.locator("#checkout:visible, #result:visible").first().waitFor();
  return tokens;
}

test("production browser flows render all templates and recover a mocked checkout", { timeout: 600000 }, async (t) => {
  execFileSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: root, stdio: "pipe" });
  execFileSync(process.execPath, [path.join(root, "scripts", "build-pages.cjs")], { cwd: root, stdio: "pipe" });

  const base = "http://localhost";
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
    await t.test("New Year keeps its selected January date through preview, checkout and sharing", { timeout: 90000 }, async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      const id = `sc_${"8".repeat(32)}`;
      let state = "unpaid";
      let orderBody;
      await context.route(`${base}/api/cashfree-create-order`, async (route) => {
        orderBody = route.request().postDataJSON();
        await route.fulfill({ json: { order_id: id, payment_session_id: "session_newyear", mode: "sandbox", amount: 49 } });
      });
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        await route.fulfill({ json: { state, order_id: id } });
      });
      const page = await context.newPage();
      try {
        await page.clock.setFixedTime(new Date("2026-12-30T04:00:00Z"));
        await page.goto(`${base}/`);
        await page.getByRole("link", { name: /New Year Fresh beginnings/ }).click();
        await page.locator('[name="newYear"]:not(:disabled)').waitFor();
        assert.equal(await page.locator('[name="newYear"]').inputValue(), "2026");
        assert.equal(await page.locator('[name="date"]').isVisible(), false);
        await page.locator('[name="newYear"]').fill("2100");
        assert.equal(await page.locator('[name="newYear"]').evaluate((input) => input.validity.rangeOverflow), true);
        await page.locator('[name="newYear"]').fill("2026");
        await page.locator('[name="wish"]').fill("Happy New Year, Priya!");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=n`);
        assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem("scanora-preview-v1")).date), "2026-01-01");
        await page.locator("#video-opening.is-playing").waitFor();
        assert.equal(await page.locator("#video-opening-title").textContent(), "Happy New Year, Priya!");
        assert.equal(await page.locator("#opening-video").isVisible(), false);
        assert.equal(await page.locator(".new-year-sky").isVisible(), true);
        await page.getByRole("button", { name: "Continue to your gift" }).click();
        assert.match(await page.locator("#timer-label").textContent(), /Every moment in your new year/);
        assert.match(await page.locator("#heartbeat-context").textContent(), /since your new year began/);
        assert.notEqual(await page.locator("#heartbeats").textContent(), "0");
        await page.goto(`${base}/?t=n`);
        assert.equal(await page.locator('[name="newYear"]').inputValue(), "2026");
        await page.locator('[name="newYear"]').fill("2027.0");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=n`);
        assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem("scanora-preview-v1")).date), "2027-01-01");
        await page.getByRole("button", { name: "Continue to your gift" }).click();
        assert.match(await page.locator("#timer-label").textContent(), /Counting down to your new year/);
        assert.equal(await page.locator("#heartbeats").textContent(), "0");
        assert.match(await page.locator("#next-date").textContent(), /1 January 2027/);
        await page.locator("#preview-unlock").click();
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.waitForFunction(() => window.checkoutOpens.length === 1);
        assert.equal(orderBody.templateType, "gift");
        state = "paid";
        await page.reload();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        const url = await giftUrlFor(page);
        const saved = await page.evaluate(async (link) => window.ScanoraGiftCodec.decode(decodeURIComponent(new URL(link).hash.slice(1))), url);
        assert.equal(saved.niche, "newyear");
        assert.equal(saved.date, "2027-01-01");
        await page.goto(url);
        await page.getByRole("button", { name: "Continue to your gift" }).click();
        assert.match(await page.locator("#next-date").textContent(), /1 January 2027/);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#video-opening-title").textContent(), "Happy New Year, Priya!");
        assert.equal(await page.locator(".firework").first().isVisible(), false);
        assert.equal(await page.locator("#opening-video").isVisible(), false);
        await page.waitForFunction(() => !document.getElementById("video-opening").classList.contains("is-playing"), null, { timeout: 15000 });
        assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), false);
        await page.clock.setFixedTime(new Date("2027-01-02T04:00:00Z"));
        await page.waitForFunction(() => document.getElementById("timer-label").textContent.includes("Every moment"));
        assert.match(await page.locator("#next-date").textContent(), /1 January 2028/);
        await page.goto(`${base}/ramvanumu?new=1`);
        await page.getByRole("link", { name: /New Year Fresh beginnings/ }).click();
        await page.locator('[name="newYear"]:not(:disabled)').waitFor();
        await page.locator('[name="newYear"]').fill("2027");
        await page.locator('[name="wish"]').fill("A bright year ahead!");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/ramvanumu/preview?t=n`);
        await page.locator("#preview-unlock").click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        const adminUrl = await giftUrlFor(page);
        await page.reload();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.equal(await giftUrlFor(page), adminUrl);
      } finally { await context.close(); }
    });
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
            order_id: `sc_${"a".repeat(32)}`, payment_session_id: "session_test", mode: "sandbox",
            amount: route.request().postDataJSON().templateType === "wedding" ? 99 : 49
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
            await page.getByRole("radio", { name: "Yes" }).check();
            assert.equal(await page.locator("#letter-editor").isVisible(), true);
            await page.getByRole("radio", { name: "No" }).check();
            assert.equal(await page.locator("#letter-editor").isHidden(), true);
          } else if (niche === "wedding") {
            assert.equal(await page.locator('[name="wish"]').isHidden(), true);
            assert.equal(await page.getByLabel("Occasion").isVisible(), true);
            assert.equal(await page.locator('[name="hosts"]').isVisible(), true);
            assert.equal(await page.locator('[name="eventHour"], [name="eventMinute"], [name="eventPeriod"]').count(), 0);
            await page.locator('[name="eventName"]').fill("Birthday party");
            await page.locator('[name="hosts"]').fill("Sam");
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
          await page.locator("#video-opening").waitFor({ state: "visible" });
          assert.equal(await page.locator("#video-opening-title").textContent(), niche === "gift" ? "A special day" : "Birthday party");
          assert.equal(await page.locator("#opening-greeting").count(), 0);
          if (niche === "wedding") assert.equal(await page.locator("#opening-partner").textContent(), "Sam");
          assert.equal(await page.locator("#opening-video").evaluate((video) =>
            video.getBoundingClientRect().top < document.querySelector("#video-opening-title").getBoundingClientRect().top), true);
          assert.equal(await page.locator("#video-opening-title").evaluate((node) =>
            getComputedStyle(node).fontFamily.includes("Great Vibes")), true);
          assert.equal(await page.evaluate(() =>
            [...document.fonts].some((font) => font.family === "Great Vibes" && font.status === "loaded")), true);
          assert.match(await page.locator("#opening-video").getAttribute("src"),
            niche === "gift" ? /birthday-opening\.mp4$/ : /love-opening\.mp4$/);
          await page.waitForFunction(() => {
            const video = document.querySelector("#opening-video");
            return video.readyState >= 2 && !video.error;
          }, null, { timeout: 15000 });
          await page.setViewportSize({ width: 320, height: 700 });
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          const openingWidth = await page.locator("#opening-surface").evaluate((surface) => surface.clientWidth);
          await page.locator("#video-opening.is-playing").waitFor({ state: "hidden", timeout: 20000 });
          assert.equal(await page.locator("#video-opening").isVisible(), true);
          assert.equal(await page.locator("#opening-video").isVisible(), true);
          assert.ok(await page.locator("#opening-surface").evaluate((surface) => surface.clientWidth) < openingWidth);
          assert.equal(await page.locator("#opening-copy").isHidden(), true);
          assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), false);
          await page.setViewportSize({ width: 1280, height: 720 });
          if (niche === "gift") {
            assert.equal(await page.locator("#keepsake-wish, .mini-star").count(), 0);
            assert.doesNotMatch(await page.locator("#keepsake").textContent(), /A special day/);
            assert.equal(await page.locator("#keepsake").getAttribute("aria-label"), "Your keepsake");
            assert.equal(await page.locator("#names").isHidden(), true);
            assert.equal(await page.locator("#timer-label").textContent(), "Counting down to a day worth remembering...");
            assert.equal(await page.locator("#heartbeat-context").textContent(), "A day worth remembering is on its way.");
            assert.equal(await page.locator(".stroke-word, .ink-word").count(), 0);
            assert.equal(await page.locator(".wish-divider").count(), 0);
            assert.equal(await page.locator("#wish-hero").isHidden(), true);
            assert.equal(animationAssets.length, 0, "Wish should not load the old stroke-writing font.");
            assert.equal(await page.locator(".wish-bloom-scene").evaluate((node) => getComputedStyle(node).visibility), "hidden");
          }
          await page.locator("#opening-surface").evaluate((surface) => Promise.all(surface.getAnimations().map((animation) => animation.finished)));
          for (const width of [320, 375, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            const layout = await page.locator("#opening-surface").evaluate((surface) => {
              const bounds = surface.getBoundingClientRect();
              return { width: bounds.width, left: bounds.left, right: document.documentElement.clientWidth - bounds.right,
                viewport: document.documentElement.clientWidth };
            });
            assert.ok(layout.width >= Math.min(560, layout.viewport - 40) &&
              layout.left >= 15 && layout.right >= 15 && Math.abs(layout.left - layout.right) < 1,
            `The teddy image should be large and centered at ${width}px: ${JSON.stringify(layout)}`);
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          }
          await page.setViewportSize({ width: 1280, height: 720 });
          if (niche === "wedding") {
            assert.equal(await page.locator("#keepsake").getAttribute("aria-label"), "Invitation to Birthday party");
            assert.equal(await page.locator("#names").textContent(), "Sam");
            assert.doesNotMatch(await page.locator("#keepsake").textContent(), /Birthday party/);
            assert.equal(await page.locator("#names").evaluate((node) =>
              getComputedStyle(node).fontFamily.includes("Great Vibes") &&
              [...document.fonts].some((font) => font.family === "Great Vibes" && font.status === "loaded")), true);
            assert.equal(await page.locator(".heartbeat-panel").isHidden(), true);
            assert.equal(await page.locator("#timer-label").textContent(), "COUNTING DOWN TO THE EVENT");
            assert.equal(await page.locator("#remaining").textContent(), "");
            assert.equal(await page.getByText("Example venue").isVisible(), true);
            assert.match(await page.getByText("Open venue map").getAttribute("href"), /^https:\/\/www\.google\.com\/maps\/search/);
            assert.equal(await page.locator(".details-grid").evaluate((node) => getComputedStyle(node).opacity), "1");
            assert.equal(await page.locator(".wish-bloom-scene").isVisible(), false);
          }
          {
            await page.emulateMedia({ reducedMotion: "reduce" });
            if (niche === "wedding") await page.waitForFunction(() => !document.querySelector(".details-grid").inert);
            await page.locator("#open-letter").click();
            await page.locator("#letter-screen").waitFor({ state: "visible" });
            assert.equal(await page.locator("#video-opening").isHidden(), true);
            assert.equal(await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor), "rgb(255, 241, 245)");
            assert.equal(await page.locator(".letter-card").evaluate((card) => getComputedStyle(card).backgroundColor), "rgb(255, 249, 251)");
            assert.equal(await page.locator("#letter-bird-perch .bird-wing-far").getAttribute("fill"),
              await page.locator("#open-letter .bird-wing-far").getAttribute("fill"));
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
              assert.equal(await page.locator("#letter-heading").textContent(), "You're invited");
              assert.match(await page.locator("#letter-text").textContent(), /special occasion/);
              assert.doesNotMatch(await page.locator("#letter-text").textContent(), /https?:|www\./i);
            }
            await page.goBack();
            await page.locator("#keepsake").waitFor({ state: "visible" });
            assert.equal(await page.locator("#video-opening").isVisible(), true);
          }

          assert.match(await page.locator("#preview-unlock").textContent(), new RegExp(`₹${niche === "wedding" ? 99 : 49}\\s`));
          const buttonPosition = await page.locator("#preview-unlock").evaluate((button) => button.getBoundingClientRect().right);
          assert.ok(Math.abs(buttonPosition - await page.evaluate(() => innerWidth)) < 2, "pay button stays at the side");
          if (niche === "gift") assert.match(await page.locator(".reveal-label").textContent(), /Tap to read your letter/);
          await page.locator("#preview-unlock").click();
          await page.waitForURL(`${base}/${code ? `?t=${code}` : ""}#purchase`);
          await page.locator("#checkout").waitFor({ state: "visible" });
          assert.match(await page.locator("#purchase").textContent(), new RegExp(`₹${niche === "wedding" ? 99 : 49}\\s`));
          assert.equal(await page.locator("#consent-dialog").count(), 0);
          assert.equal(await page.locator("#policy-accept").isChecked(), false);
          await page.locator("#policy-accept").evaluate((checkbox) => {
            checkbox.addEventListener("invalid", () => { window.consentValidationShown = true; });
          });
          await page.locator("#purchase").click();
          assert.equal(orderRequests.length, 0, "age and policy acceptance is required");
          assert.match(await page.locator("#form-error").textContent(), /Please accept the Terms/);
          assert.equal(await page.evaluate(() => window.consentValidationShown), undefined);
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          assert.equal(await page.locator('[name="niche"]').isHidden(), true);
          assert.equal(await page.locator(".checkout-summary").count(), 0);
          assert.equal(await page.locator("#no-refund-notice").count(), 0);
          assert.equal(await page.locator("#checkout-phone").count(), 0);
          await page.locator("#result").waitFor({ state: "visible", timeout: 5000 });
          await page.locator("#download-gift-card").waitFor({ state: "visible" });
          const finalUrl = await giftUrlFor(page);
          assert.equal(await page.locator("#gift-card-result").isVisible(), true);
          assert.deepEqual(await page.locator("#result a, #result button, #result input, #result summary").count(), 2);
          assert.equal(await page.locator("#download-gift-card").getAttribute("aria-label"),
            niche === "wedding" ? "Download invitation card" : "Download gift card");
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
            checkout: { paymentSessionId: "session_test", redirectTarget: "_self", mode: "sandbox" }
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
            assert.equal(await page.locator("#result").isHidden(), true);
            assert.equal(await giftUrlFor(page), finalUrl);
            await page.locator('[name="eventName"]').fill("Birthday party");
            await page.locator('[name="hosts"]').fill("Sam");
            await page.locator('[name="venue"]').fill("Example venue");
            await page.locator('[name="date"]').fill("2090-02-14");
            await page.locator("#preview-submit").click();
            await page.waitForURL(`${base}/preview?t=w`);
            await page.locator("#preview-unlock").click();
            await page.waitForURL(`${base}/?t=w#purchase`);
            await page.locator("#policy-accept").check();
            await page.locator("#purchase").click();
            await page.locator("#result").waitFor({ state: "visible" });
          }
        } finally {
          await context.close();
        }
      });
    }
    await t.test("creator forms use concise copy and even Wish spacing", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/`);
        assert.notEqual(await page.locator('[data-template-code="u"] svg').innerHTML(),
          await page.locator('[data-template-code="l"] svg').innerHTML());
        assert.deepEqual(await page.locator(".template-copy span").allTextContents(), [
          "Birthdays · Festivals · Milestones", "Fresh beginnings · New memories", "Friends · Family · Love", "Weddings · Birthdays · Celebrations"
        ]);
        for (const code of ["u", "l", "w"]) {
          await page.goto(`${base}/?t=${code}`);
          await page.locator("#personalisation").waitFor({ state: "visible" });
          assert.equal(await page.getByText("We'll include a letter for you").count(), 0);
          assert.equal(await page.getByText("Add a date to include a timer", { exact: false }).count(), 0);
          assert.equal(await page.locator("#price-hint").textContent(), `Free preview. ₹${code === "w" ? 99 : 49} one-time. Privacy`);
          assert.equal(await page.locator("#price-hint a").getAttribute("href"), "/privacy");
          if (code === "u") {
            for (const width of [320, 1280]) {
              await page.setViewportSize({ width, height: 800 });
              const gaps = await page.locator(".creator-fields").first().evaluate((container) => {
                const wish = container.querySelector('[name="wish"]').closest("label").getBoundingClientRect();
                const date = container.querySelector(".date-fields").getBoundingClientRect();
                const letter = container.querySelector(".letter-choice").getBoundingClientRect();
                return [date.top - wish.bottom, letter.top - date.bottom];
              });
              assert.deepEqual(gaps, [18, 18], `Wish field gaps at ${width}px`);
            }
          }
        }
      } finally { await context.close(); }
    });
    await t.test("Together creates a personalized keepsake and restores a paid gift", async () => {
      const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      await context.addInitScript(() => { window.completeCashfreePayments = true; });
      const orders = [];
      const checks = [];
      await context.route(`${base}/api/cashfree-create-order`, async (route) => {
        orders.push(route.request().postDataJSON());
        await route.fulfill({ json: {
          order_id: `sc_${"b".repeat(32)}`, payment_session_id: "session_love", mode: "sandbox", amount: 49
        } });
      });
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        checks.push(route.request().postDataJSON());
        await route.fulfill({ json: { state: "paid", order_id: `sc_${"b".repeat(32)}` } });
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await page.goto(`${base}/`);
        await page.getByRole("link", { name: /Together Friends/ }).click();
        await page.waitForURL(`${base}/?t=l`);
        assert.equal(await page.getByLabel("Your special date (optional)").evaluate((input) => input.required), false);
        assert.equal(await page.locator("#create-form").evaluate((form) => form.checkValidity()), false);
        await page.locator('[name="togetherNames"]').fill("Sam, Alex");
        await page.getByLabel("Your special date (optional)").fill("2020-02-14");
        await page.getByRole("radio", { name: "Yes" }).check();
        await page.locator('[name="letter"]').fill("Our story is my favorite.");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=l`);
        await page.locator("#video-opening.is-playing").waitFor({ state: "visible" });
        assert.equal(await page.locator("#video-opening-title").textContent(), "Sam");
        assert.equal(await page.locator("#opening-partner").textContent(), "Alex");
        assert.match(await page.locator("#opening-video").getAttribute("src"), /love-opening\.mp4$/);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.locator("#video-opening.is-playing").waitFor({ state: "hidden" });
        assert.equal(await page.locator("#video-opening").isVisible(), true);
        assert.equal(await page.locator("#names").textContent(), "Sam & Alex");
        assert.equal(await page.locator("#timer-label").textContent(), "Every moment since a special day...");
        assert.equal(await page.locator("#heartbeat-label").textContent(), "ESTIMATED HEARTBEATS");
        assert.notEqual(await page.locator("#heartbeats").textContent(), "0");
        assert.equal(await page.locator("#next-label").textContent(), "UNTIL THIS DAY RETURNS");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator("#letter-text").textContent(), "Our story is my favorite.");
        await page.goBack();
        assert.match(await page.locator("#preview-unlock").textContent(), /₹49\s/);
        await page.locator("#preview-unlock").click();
        await page.waitForURL(`${base}/?t=l#purchase`);
        assert.match(await page.locator("#purchase").textContent(), /₹49\s/);
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.deepEqual(orders, [{ ref: "direct", templateType: "love" }]);
        assert.deepEqual(checks, [{ order_id: `sc_${"b".repeat(32)}`, template_type: "love" }]);
        const finalUrl = await giftUrlFor(page);
        await page.reload();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.equal(await giftUrlFor(page), finalUrl);
        await page.locator("#my-gifts").click();
        await page.getByRole("heading", { name: "My gifts" }).waitFor();
        assert.match(await page.locator("#saved-gifts-list").textContent(), /Together: Sam & Alex/);
        await page.goto(finalUrl);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#names").textContent(), "Sam & Alex");
        const token = await page.evaluate(async () => {
          const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(location.hash.slice(1)));
          if (gift.bond !== 1) throw new Error("New Bond gifts must retain their inclusive wording.");
          return window.ScanoraGiftCodec.encode({ ...gift, date: "2090-02-14", letter: "" });
        });
        await page.goto(`${base}/g#${token}`);
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#timer-label").textContent(), "Counting down to a special day...");
        assert.equal(await page.locator("#heartbeats").textContent(), "0");
        assert.equal(await page.locator("#next-label").textContent(), "A DAY TO LOOK FORWARD TO");
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.match(await page.locator("#letter-text").textContent(), /the bond we share/);
        assert.doesNotMatch(await page.locator("#letter-text").textContent(), /my love|I love you/i);
        const legacy = await page.evaluate(async () => {
          const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(location.hash.slice(1)));
          delete gift.bond;
          delete gift.together;
          delete gift.names;
          return window.ScanoraGiftCodec.encode({ ...gift, partner2: "Sam", partner1: "Alex" });
        });
        await page.goto(`${base}/g#${legacy}`);
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#timer-label").textContent(), "Counting down to your beginning...");
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.match(await page.locator("#letter-text").textContent(), /Every moment with you/);
        const oldBond = await page.evaluate(async () => {
          const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(location.hash.slice(1)));
          return window.ScanoraGiftCodec.encode({ ...gift, bond: 1 });
        });
        await page.goto(`${base}/g#${oldBond}`);
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#names").textContent(), "Sam & Alex");
        assert.equal(await page.locator("#video-opening-title").textContent(), "Sam");
        assert.equal(await page.locator("#opening-partner").textContent(), "Alex");
        await page.locator("#open-letter").click();
        assert.match(await page.locator("#letter-text").textContent(), /the bond we share/);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await t.test("unlinked creator makes multiple gifts without checkout and leaves customer checkout intact", { timeout: 60000 }, async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      const paymentRequests = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/")) paymentRequests.push(request.url());
      });
      try {
        await page.goto(`${base}/`);
        assert.equal(await page.locator('a[href*="ramvanumu"]').count(), 0);
        await page.evaluate(() => localStorage.setItem("scanora-payment-recovery-v1",
          JSON.stringify({ orderId: "pending", giftToken: "saved", template: "gift" })));
        await page.goto(`${base}/ramvanumu`);
        const gifts = [
          { label: /Wish Birthdays/, type: "gift", wish: "Happy birthday!" },
          { label: /Wish Birthdays/, type: "gift", wish: "Happy birthday!" },
          { label: /Together Friends/, type: "love", wish: "Ravi & Priya" },
          { label: /Invitation Weddings/, type: "wedding", wish: "Anniversary" }
        ];
        const urls = [];
        for (const [index, gift] of gifts.entries()) {
          if (index) {
            await page.locator("#create-another").click();
            await page.waitForURL(`${base}/ramvanumu`);
          }
          await page.getByRole("link", { name: gift.label }).click();
          if (gift.type === "gift") await page.locator('[name="wish"]').fill(gift.wish);
          if (gift.type === "love") await page.locator('[name="togetherNames"]').fill("Ravi, Priya");
          if (gift.type === "wedding") {
            await page.getByLabel("Occasion").fill(gift.wish);
            await page.locator('[name="hosts"]').fill("Ravi, Priya");
            await page.getByLabel("Event date").fill("2090-02-14");
            await page.getByLabel("Venue or online link").fill("Example venue");
          }
          await page.locator("#preview-submit").click();
          await page.waitForURL(/\/ramvanumu\/preview\?t=/);
          assert.match(await page.locator("#preview-unlock").textContent(), /Create gift/);
          await page.locator("#preview-unlock").click();
          await page.locator("#download-gift-card").waitFor({ state: "visible", timeout: 10000 });
          assert.equal(await page.locator("#checkout").isHidden(), true);
          const saved = await page.evaluate(async () => {
            const saved = JSON.parse(localStorage.getItem("scanora-unlocked-v2"));
            const gift = await window.ScanoraGiftCodec.decode(decodeURIComponent(new URL(saved.url).hash.slice(1)));
            return { url: saved.url, paymentId: saved.paymentId, order: saved.order, gift };
          });
          assert.equal(saved.gift.template, gift.type);
          assert.equal(saved.gift.wish, gift.wish);
          assert.equal(saved.paymentId, "");
          assert.equal(saved.order, null);
          urls.push(saved.url);
        }
        assert.notEqual(urls[0], urls[1], "repeated gifts must get their own link");
        assert.deepEqual(paymentRequests, []);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("scanora-payment-recovery-v1")).orderId), "pending");
        await page.locator("#my-gifts").click();
        await page.getByRole("heading", { name: "My gifts" }).waitFor();
        assert.equal(await page.getByRole("button", { name: "View image" }).count(), 4);
        await page.getByRole("button", { name: "View image" }).first().click();
        await page.locator("#download-gift-card").waitFor({ state: "visible", timeout: 10000 });
        await page.goto(urls[2]);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#names").textContent(), "Ravi & Priya");
        await page.evaluate(() => localStorage.removeItem("scanora-payment-recovery-v1"));
        await page.goto(`${base}/?new=1`);
        await page.getByRole("link", { name: /Wish Birthdays/ }).click();
        await page.locator('[name="wish"]').fill("Customer wish");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=u`);
        assert.match(await page.locator("#preview-unlock").textContent(), /Pay ₹49/);
        await page.locator("#preview-unlock").click();
        await page.locator("#purchase").waitFor({ state: "visible" });
        assert.equal(await page.locator("#policy-accept").isChecked(), false);
        assert.match(await page.locator("#purchase").textContent(), /Pay ₹49/);
        assert.deepEqual(paymentRequests, []);
      } finally { await context.close(); }
    });
    await t.test("Together supports one or more names without a date", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      await context.addInitScript(recordCardText);
      await context.addInitScript(() => { window.completeCashfreePayments = true; });
      let orderCount = 0;
      await context.route(`${base}/api/cashfree-create-order`, (route) =>
        route.fulfill({ json: { order_id: `sc_${String(++orderCount).repeat(32)}`, payment_session_id: "session_names", mode: "sandbox", amount: 49 } }));
      await context.route(`${base}/api/cashfree-check-order`, (route) =>
        route.fulfill({ json: { state: "paid", order_id: route.request().postDataJSON().order_id } }));
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=l`);
        assert.equal(await page.locator("#together-names-fields input").count(), 1);
        assert.equal(await page.locator("#together-names-fields label").textContent(), "Names");
        assert.equal(await page.locator('[name="togetherNames"]').getAttribute("placeholder"), "e.g. Ananya, Ravi");
        await page.locator('[name="togetherNames"]').fill(" , , ");
        await page.locator("#preview-submit").click();
        assert.match(await page.locator("#form-error").textContent(), /at least one name/);
        await page.locator('[name="togetherNames"]').fill("  Ravi Kumar  ");
        await page.locator("#preview-submit").click();
        await page.waitForURL(/\/preview/);
        assert.equal(await page.locator("#names").textContent(), "Ravi Kumar");
        assert.equal(await page.locator("#video-opening-title").textContent(), "Ravi Kumar");
        assert.equal(await page.locator("#opening-partner").isHidden(), true);
        assert.equal(await page.locator(".timer").isHidden(), true);
        assert.equal(await page.locator(".details-grid").isHidden(), true);
        await page.locator("#preview-unlock").click();
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        await page.locator("#my-gifts").click();
        await page.getByRole("heading", { name: "My gifts" }).waitFor();
        assert.match(await page.locator("#saved-gifts-list").textContent(), /Together: Ravi Kumar/);
        await page.getByRole("link", { name: "Create another gift" }).click();
        await page.getByRole("link", { name: /Together Friends/ }).click();
        await page.locator('[name="togetherNames"]').fill("  Ravi Kumar,  Arjun  ,  Priya  ");
        await page.locator("#preview-submit").click();
        await page.waitForURL(/\/preview/);
        assert.equal(await page.locator("#names").textContent(), "Ravi Kumar, Arjun & Priya");
        assert.equal(await page.locator("#video-opening-title").textContent(), "Ravi Kumar");
        assert.equal(await page.locator("#opening-partner").textContent(), "Arjun, Priya");
        await page.locator("#preview-unlock").click();
        await page.locator("#policy-accept").check();
        await page.evaluate(() => { window.cardTextDraws = []; });
        await page.locator("#purchase").click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.equal(orderCount, 2);
        const cardGreeting = await page.evaluate(() => window.cardTextDraws
          .filter((entry) => entry.y > 1890 + entry.height - 2300 && entry.y < 2080 + entry.height - 2300).map((entry) => entry.text).join(""));
        assert.equal(cardGreeting.replace(/\s+/g, ""), "RaviKumar,Arjun&Priya");
        const url = await giftUrlFor(page);
        await page.goto(url);
        await page.locator("#names").waitFor({ state: "visible" });
        assert.equal(await page.locator("#names").textContent(), "Ravi Kumar, Arjun & Priya");
        assert.equal(await page.locator(".timer").isHidden(), true);
        await page.locator("#open-letter").click();
        assert.match(await page.locator("#letter-text").textContent(), /memories/);
      } finally { await context.close(); }
    });
    await t.test("invitations support online events and reject insecure links", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=w`);
        assert.equal(await page.getByLabel("Occasion").getAttribute("placeholder"), "e.g. Scanora's Anniversary");
        await page.getByLabel("Occasion").fill("Wedding celebration");
        await page.getByLabel("Event date").fill("2090-02-14");
        assert.equal(await page.locator('[name="hosts"]').locator("..").textContent(), "Names");
        assert.equal(await page.locator('[name="hosts"]').getAttribute("placeholder"), "e.g. Ananya, Ravi Kumar");
        await page.locator('[name="hosts"]').fill(" , , ");
        await page.getByLabel("Venue or online link").fill("Example venue");
        await page.locator("#preview-submit").click();
        assert.match(await page.locator("#form-error").textContent(), /names/i);
        await page.locator('[name="hosts"]').fill("  Ravi Kumar  ,   Arjun  ");
        await page.getByLabel("Venue or online link").fill("http://meet.example.test/room");
        await page.locator("#preview-submit").click();
        assert.match(await page.locator("#form-error").textContent(), /valid HTTPS/);
        await page.getByLabel("Venue or online link").fill("https://meet.example.test/room");
        await page.locator("#preview-submit").click();
        await page.waitForURL(/\/preview/);
        assert.equal(await page.locator("#names").textContent(), "Ravi Kumar, Arjun");
        assert.equal(await page.locator("#video-opening-title").textContent(), "Wedding celebration");
        assert.equal(await page.locator("#remaining").textContent(), "");
        assert.equal(await page.getByRole("link", { name: "Open online event" }).getAttribute("href"), "https://meet.example.test/room");
      } finally { await context.close(); }
    });
    await t.test("Together restores earlier two-name drafts", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=l`);
        await page.evaluate(() => sessionStorage.setItem("scanora-form-state-v2", JSON.stringify({
          niche: "love", values: { partner2: "Sam", partner1: "Alex", date: "2020-02-14" }
        })));
        await page.reload();
        assert.equal(await page.locator('[name="togetherNames"]').inputValue(), "Sam, Alex");
        assert.equal(await page.locator('[name="date"]').inputValue(), "2020-02-14");
        await page.evaluate(() => {
          sessionStorage.removeItem("scanora-form-state-v2");
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify({
            niche: "love", template: "love", bond: 1, partner2: "Ravi", partner1: "Arjun", date: "", letter: ""
          }));
        });
        await page.reload();
        assert.equal(await page.locator('[name="togetherNames"]').inputValue(), "Ravi, Arjun");
      } finally { await context.close(); }
    });
    await t.test("legacy Love and Wedding links retain their wording", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=l`);
        const urls = await page.evaluate(async () => {
          const gift = { v: 2, partner1: "Alex", partner2: "Sam", date: "2090-02-14",
            time: "18:30", venue: "Example venue", letter: "" };
          return Promise.all([
            { ...gift, niche: "love", template: "love" },
            { ...gift, niche: "wedding", template: "wedding" },
            { ...gift, niche: "wedding", template: "wedding", invitation: 1, eventName: "Birthday", hosts: "Sam" }
          ].map(async (item) => window.ScanoraGiftCodec.giftUrl(await window.ScanoraGiftCodec.encode(item))));
        });
        await page.goto(urls[0]);
        await page.locator("#names").waitFor({ state: "visible" });
        assert.equal(await page.locator("#names").textContent(), "Sam & Alex");
        assert.equal(await page.locator("#opening-tagline").textContent(), "Two hearts. One beautiful story.");
        await page.goto(`${base}/?t=w`);
        await page.goto(urls[1]);
        await page.locator("#names").waitFor({ state: "visible" });
        assert.equal(await page.locator("#keepsake").getAttribute("aria-label"), "Wedding of Sam and Alex");
        assert.equal(await page.locator("#timer-label").textContent(), "COUNTING DOWN TO OUR WEDDING");
        assert.equal(await page.getByRole("link", { name: "Open venue map" }).count(), 1);
        await page.locator("#open-letter").click();
        assert.equal(await page.locator("#letter-heading").textContent(), "With love, Sam & Alex");
        assert.match(await page.locator("#letter-text").textContent(), /families/);
        await page.goto(`${base}/?t=w`);
        await page.goto(urls[2]);
        await page.locator("#names").waitFor({ state: "visible" });
        assert.match(await page.locator("#remaining").textContent(), /Starts at 6:30\s*pm/i);
      } finally { await context.close(); }
    });
    await t.test("customers can buy another identical gift and reopen both images", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      await context.addInitScript(() => { window.completeCashfreePayments = true; });
      const orders = [];
      await context.route(`${base}/api/cashfree-create-order`, async (route) => {
        const id = `sc_${String(orders.length + 1).repeat(32)}`;
        orders.push(id);
        await route.fulfill({ json: { order_id: id, payment_session_id: `session_${orders.length}`, mode: "sandbox", amount: 49 } });
      });
      await context.route(`${base}/api/cashfree-check-order`, async (route) => {
        await route.fulfill({ json: { state: "paid", order_id: route.request().postDataJSON().order_id } });
      });
      const page = await context.newPage();
      try {
        const urls = [];
        await page.goto(`${base}/?t=u`);
        for (let index = 0; index < 2; index++) {
          assert.equal(await page.locator('[name="wish"]').inputValue(), "");
          await page.locator('[name="wish"]').fill("Happy birthday!");
          await page.locator("#preview-submit").click();
          await page.waitForURL(`${base}/preview?t=u`);
          await page.locator("#preview-unlock").click();
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          await page.locator("#download-gift-card").waitFor({ state: "visible" });
          urls.push(await giftUrlFor(page));
          assert.equal(await page.locator("#result a, #result button").count(), 2);
          if (index === 0) {
            await page.locator("#create-another").click();
            await page.getByRole("link", { name: /Wish Birthdays/ }).click();
          }
        }
        assert.equal(orders.length, 2);
        assert.notEqual(urls[0], urls[1]);
        await page.locator("#my-gifts").click();
        await page.getByRole("heading", { name: "My gifts" }).waitFor();
        assert.equal(await page.getByRole("button", { name: "View image" }).count(), 2);
        await page.getByRole("button", { name: "View image" }).last().click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.equal(await page.locator("#result").isVisible(), true);
        await page.reload();
        await page.getByRole("heading", { name: "My gifts" }).waitFor();
        assert.equal(await page.getByRole("button", { name: "View image" }).count(), 2);
        await page.getByRole("button", { name: "View image" }).first().click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
      } finally { await context.close(); }
    });
    await t.test("previously saved gifts remain accessible in gift history", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        await page.evaluate(async () => {
          const gift = { v: 2, niche: "gift", template: "gift", wish: "An earlier wish", date: "", letter: "" };
          const url = window.ScanoraGiftCodec.giftUrl(await window.ScanoraGiftCodec.encode(gift));
          localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url, savedAt: new Date().toISOString() }));
        });
        await page.goto(`${base}/?view=gifts`);
        assert.match(await page.locator("#saved-gifts-list").textContent(), /An earlier wish/);
        await page.getByRole("button", { name: "View image" }).click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
      } finally { await context.close(); }
    });
    await t.test("history storage failure keeps the paid order recoverable", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(mockResumableCheckout);
      await context.addInitScript(() => {
        window.completeCashfreePayments = true;
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (key === "scanora-gift-history-v1") throw new DOMException("Storage full", "QuotaExceededError");
          return setItem.call(this, key, value);
        };
      });
      const id = `sc_${"e".repeat(32)}`;
      await context.route(`${base}/api/cashfree-create-order`, (route) =>
        route.fulfill({ json: { order_id: id, payment_session_id: "session_test", mode: "sandbox", amount: 49 } }));
      await context.route(`${base}/api/cashfree-check-order`, (route) =>
        route.fulfill({ json: { state: "paid", order_id: id } }));
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        await page.locator('[name="wish"]').fill("A special wish");
        await page.locator("#preview-submit").click();
        await page.locator("#preview-unlock").click();
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        assert.match(await page.locator("#form-error").textContent(), /could not save your gift history/i);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("scanora-payment-recovery-v1")).orderId), id);
      } finally { await context.close(); }
    });
    await t.test("blocked video can be skipped and reduced motion skips playback", async () => {
      const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(() => {
        window.openingPlayAttempts = 0;
        HTMLMediaElement.prototype.play = () => {
          window.openingPlayAttempts++;
          return Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError"));
        };
      });
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        await page.locator('[name="wish"]').fill("Happy birthday, Priya!");
        await page.locator("#preview-submit").click();
        await page.locator("#opening-status").waitFor({ state: "visible" });
        assert.match(await page.locator("#opening-status").textContent(), /couldn't play/i);
        assert.equal(await page.locator("#opening-play").isVisible(), true);
        assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), true);
        await page.locator("#opening-play").click();
        await page.waitForFunction(() => window.openingPlayAttempts === 2);
        await page.locator("#opening-continue").click();
        assert.equal(await page.locator("#video-opening").isVisible(), true);
        assert.equal(await page.locator("#opening-end-frame").isVisible(), true);
        assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), false);
        assert.equal(await page.locator("#video-opening-title").textContent(), "Happy birthday, Priya!");
        assert.equal(await page.evaluate(() => document.activeElement.id), "keepsake");
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        await page.locator("#opening-status").waitFor({ state: "visible" });
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.locator("#video-opening.is-playing").waitFor({ state: "hidden" });
        assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), false);
        await page.reload();
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#video-opening").isVisible(), true);
        assert.equal(await page.locator("#opening-end-frame").isVisible(), true);
        assert.equal(await page.locator("#opening-video").getAttribute("src"), null);
      } finally { await context.close(); }
    });
    await t.test("wedding opening can be skipped when playback is blocked", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(() => {
        HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError"));
      });
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=w`);
        await page.getByLabel("Occasion").fill("Birthday");
        await page.locator('[name="hosts"]').fill("Sam");
        await page.getByLabel("Event date").fill("2090-02-14");
        await page.getByLabel("Venue or online link").fill("Example venue");
        await page.locator("#preview-submit").click();
        await page.locator("#opening-status").waitFor({ state: "visible" });
        await page.locator("#opening-continue").click();
        assert.equal(await page.evaluate(() => document.activeElement.id), "keepsake");
        assert.equal(await page.locator("#opening-end-frame").isVisible(), true);
        assert.equal(await page.locator("#names").textContent(), "Sam");
        assert.equal(await page.locator(".heartbeat-panel").isHidden(), true);
      } finally { await context.close(); }
    });
    await t.test("unavailable opening video leaves the gift accessible", async () => {
      const context = await browser.newContext();
      await context.route(`${base}/**`, routeBuild());
      await context.route(`${base}/birthday-opening.mp4`, (route) => route.fulfill({ status: 404 }));
      const page = await context.newPage();
      try {
        await page.goto(`${base}/?t=u`);
        await page.locator('[name="wish"]').fill("Happy birthday!");
        await page.locator("#preview-submit").click();
        await page.locator("#opening-status").waitFor({ state: "visible" });
        assert.match(await page.locator("#opening-status").textContent(), /couldn't (load|play)/i);
        await page.locator("#opening-continue").click();
        assert.equal(await page.locator("#keepsake").evaluate((node) => node.inert), false);
        assert.equal(await page.locator("#video-opening-title").textContent(), "Happy birthday!");
        assert.equal(await page.evaluate(() => document.activeElement.id), "keepsake");
      } finally { await context.close(); }
    });
    await t.test("cards download with scannable links", { timeout: 120000 }, async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(recordCardText);
      const page = await context.newPage();
      let shortFontSize;
      try {
        const wishes = [
          "Happy birthday, Priya!",
          Array.from({ length: 120 }, (_, i) => String.fromCharCode(0x4e00 + ((i * 193) % 5000))).join(""),
          "W".repeat(120)
        ];
        for (const [index, wish] of wishes.entries()) {
          const long = index > 0;
          await page.goto(`${base}/?t=u`);
          const url = await page.evaluate(async ({ longGift, wish }) => {
            const text = (length, offset) => Array.from({ length }, (_, i) =>
              String.fromCharCode(0x4e00 + ((i * 193 + offset) % 5000))).join("");
            const gift = {
              v: 2, niche: "gift", template: "gift",
              wish,
              date: "2090-02-14", letter: longGift ? text(500, 300) : "You are wonderful.",
              occasion: "couple"
            };
            const token = await window.ScanoraGiftCodec.encode(gift);
            const url = window.ScanoraGiftCodec.giftUrl(token);
            localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url, order: { niche: "gift" } }));
            return url;
          }, { longGift: long, wish });
          await page.reload();
          await page.locator("#download-gift-card").waitFor({ state: "visible", timeout: 10000 });
          const text = await page.evaluate(() => window.cardTextDraws);
          const heading = text.filter((entry) => entry.text === "A wish made for you");
          assert.equal(heading.length, 1);
          assert.ok(heading[0].font.includes("Great Vibes") && heading[0].width <= 1200);
          await assertCardSpacing(page);
          assert.equal(await page.evaluate(() => document.fonts.check('400 160px "Great Vibes"', "A wish made for you")), true);
          const greeting = text.filter((entry) => Math.abs(entry.y - (1990 + entry.height - 2300)) < 115);
          assert.equal(greeting.map((entry) => entry.text).join("").replace(/\s+/g, ""), wish.replace(/\s+/g, ""));
          assert.ok(greeting.every((entry) => entry.x === 800 && entry.width <= 1060 && entry.font.includes("Cormorant Garamond")));
          assert.ok(text.some((entry) => entry.text === "SCAN TO OPEN YOUR GIFT"));
          const fontSize = Number(/(\d+)px/.exec(greeting[0].font)[1]);
          if (long) assert.ok(fontSize < shortFontSize, "long greetings must scale down");
          else shortFontSize = fontSize;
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
            assert.ok(decoded, `QR should scan after JPEG compression at ${width}px (wish case ${index})`);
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
          await assertDirectQrDownload(page, url);
          assert.equal(await page.locator("#gift-qr").count(), 0);
          if (!long) {
            for (const width of [320, 768]) {
              await page.setViewportSize({ width, height: 800 });
              const layout = await page.locator("#result").evaluate((result) => {
                const image = result.querySelector("canvas").getBoundingClientRect();
                const button = result.querySelector("#download-gift-card").getBoundingClientRect();
                return { image: image.toJSON(), button: button.toJSON() };
              });
              assert.ok(layout.button.left >= layout.image.left && layout.button.right <= layout.image.right);
              assert.ok(layout.button.top >= layout.image.top && layout.button.bottom <= layout.image.bottom);
            }
            await page.setViewportSize({ width: 1280, height: 720 });
          }
        }
      } finally { await context.close(); }
    });
    await t.test("Together and invitation cards and direct QR codes retain scannable links", { timeout: 120000 }, async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      await context.route(`${base}/**`, routeBuild());
      await context.addInitScript(recordCardText);
      const page = await context.newPage();
      try {
        for (const [template, long, invitation] of [["love", false, false], ["wedding", false, false], ["wedding", true, false], ["wedding", false, true], ["wedding", true, true]]) {
          await page.goto(`${base}/?t=${template === "love" ? "l" : "w"}`);
          const url = await page.evaluate(async ({ template, long, invitation }) => {
            const letter = long ? Array.from({ length: 500 }, (_, i) =>
              String.fromCharCode(0x4e00 + ((i * 193) % 5000))).join("") : "A special day.";
            const gift = {
              v: 2, niche: template, template, partner1: "Alex", partner2: "Sam",
              date: "2090-02-14", time: "18:30", venue: "Example venue", letter
            };
            if (invitation) {
              const eventName = long ? "W".repeat(80) : "Birthday party";
              Object.assign(gift, { invitation: 1, eventName, wish: eventName, hosts: long ? "W".repeat(80) : "Sam" });
            }
            const token = await window.ScanoraGiftCodec.encode(gift);
            const url = window.ScanoraGiftCodec.giftUrl(token);
            localStorage.setItem("scanora-unlocked-v2", JSON.stringify({ url, order: { niche: template } }));
            return url;
          }, { template, long, invitation });
          await page.reload();
          await page.locator("#download-gift-card").waitFor({ state: "visible", timeout: 10000 });
          const heading = await page.evaluate(() => window.cardTextDraws
            .filter((entry) => entry.text === "You're invited" || entry.text === "A moment to share"));
          assert.equal(heading.length, 1);
          assert.ok(heading[0].font.includes("Great Vibes") && heading[0].width <= 1200);
          await assertCardSpacing(page);
          if (invitation) {
            const text = await page.evaluate(() => window.cardTextDraws);
            if (long) assert.equal(text.filter((entry) => Math.abs(entry.y - (1978 + entry.height - 2300)) < 83)
              .map((entry) => entry.text).join(""), "W".repeat(80));
            else assert.ok(text.some((entry) => entry.text === "Birthday party"));
            assert.ok(text.some((entry) => entry.text.includes("2090")));
          }
          const encoded = await page.evaluate(async () => {
            const source = document.getElementById("gift-card-preview");
            const scaled = document.createElement("canvas");
            scaled.width = 1024;
            scaled.height = Math.round(source.height * scaled.width / source.width);
            scaled.getContext("2d").drawImage(source, 0, 0, scaled.width, scaled.height);
            const jpeg = new Image();
            jpeg.src = scaled.toDataURL("image/jpeg", 0.82);
            await jpeg.decode();
            scaled.getContext("2d").drawImage(jpeg, 0, 0);
            return scaled.toDataURL("image/png").split(",")[1];
          });
          const scaled = PNG.sync.read(Buffer.from(encoded, "base64"));
          assert.equal(jsQR(new Uint8ClampedArray(scaled.data), scaled.width, scaled.height)?.data, url, `card QR must scan (${template}, long=${long}, invitation=${invitation})`);
          const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.locator("#download-gift-card").click()
          ]);
          assert.equal(download.suggestedFilename(), template === "wedding" ? "scanora-invitation.png" : "scanora-gift.png");
          if (template === "wedding") assert.equal(await page.locator("#gift-card-preview").getAttribute("aria-label"), "Your personalised invitation card with a QR code");
          await assertDirectQrDownload(page, url);
        }
      } finally { await context.close(); }
    });
    await t.test("hosted UPI checkout retains recovery on mobile, desktop and error", async () => {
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
          await route.fulfill({ json: { order_id: id, payment_session_id: "session_demo", mode: "sandbox", amount: 49 } });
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
          await page.locator("#preview-unlock").click();
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          if (kind === "unsupported") {
            await page.waitForFunction(() => !document.getElementById("purchase").disabled);
            assert.equal(await page.locator("#result").isHidden(), true);
            assert.equal(await page.evaluate(() => window.checkoutOpens.length), 1);
            assert.match(await page.locator("#form-error").textContent(), /could not confirm/i);
          } else {
            await page.waitForFunction(() => window.checkoutOpens.length === 1);
            assert.equal(created, 1);
            assert.equal(await page.locator("#result").isHidden(), true, "opening checkout does not unlock a gift");
            assert.deepEqual(await page.evaluate(() => window.testCheckoutOptions),
              { paymentSessionId: "session_demo", redirectTarget: "_self", mode: "sandbox" });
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
    await t.test("oversized legacy gift links report a card generation error", async () => {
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
        assert.match(await page.locator("#result-error").textContent(), /too long.*Contact support/);
        assert.equal(await giftUrlFor(page), url);
        assert.equal(await page.locator("#gift-card-preview").isHidden(), true);
        assert.equal(await page.locator("#download-gift-card").isHidden(), true);
        assert.equal(await page.locator("#result a:visible").count(), 0);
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
            order_id: `sc_${"b".repeat(32)}`, payment_session_id: "session_new", mode: "sandbox", amount: 49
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
          const { savedToken, previewToken } = await seedSavedCheckout(page, base, previewChanges, 1900);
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
            Object.assign(order, { provider: "cashfree", orderId, mode: "sandbox", paymentSessionId: "session_old", amount: 3900 });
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
        await route.fulfill({ json: { order_id: id, payment_session_id: "session_test", mode: "sandbox", amount: 49 } });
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
        await page.locator("#preview-unlock").click();
        await page.waitForURL(`${base}/?t=u#purchase`);
        await page.locator("#policy-accept").check();
        await page.locator("#purchase").click();
        assert.equal(await page.locator(".checkout-summary").count(), 0);
        await page.locator("#download-gift-card").waitFor({ state: "visible" });
        const url = await giftUrlFor(page);
        await page.goto(url);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator(".timer").isHidden(), true);
        assert.equal(await page.locator(".details-grid").isHidden(), true);
        assert.equal(await page.locator("#video-opening-title").textContent(), "Merry Christmas!");
        assert.doesNotMatch(await page.locator("#keepsake").textContent(), /Merry Christmas!/);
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
          const order = { provider: "cashfree", orderId, mode: "sandbox", paymentSessionId: "session_saved", amount: 4900,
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
        })), /Please choose Wish, Together or Invitation/);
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
        assert.equal(await page.locator("#video-opening-title").textContent(), "A fresh wish");
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await t.test("older wedding drafts restore as date-only invitations", async () => {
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
        assert.equal(await page.locator('[name="eventHour"], [name="eventMinute"], [name="eventPeriod"]').count(), 0);
        await page.locator('[name="date"]').fill("");
        await page.locator("#preview-submit").click();
        assert.equal(new URL(page.url()).pathname, "/");
        assert.equal(await page.locator('[name="date"]').evaluate((input) => input.validity.valueMissing), true);
        await page.locator('[name="date"]').fill("2090-02-14");
        assert.equal(await page.locator('[name="eventName"]').inputValue(), "Wedding");
        assert.equal(await page.locator('[name="hosts"]').inputValue(), "Ravi & Asha");
        await page.locator('[name="hosts"]').fill("Ravi & Venkata Satyanarayana");
        await page.locator("#preview-submit").click();
        await page.waitForURL(`${base}/preview?t=w`);
        await page.locator("#gift").waitFor({ state: "visible" });
        assert.equal(await page.locator("#remaining").textContent(), "");
        assert.equal(await page.evaluate(() => Object.hasOwn(JSON.parse(sessionStorage.getItem("scanora-preview-v1")), "time")), false);
        assert.equal(await page.locator("#opening-end-frame").isVisible(), true);
        assert.equal(await page.locator("#names").textContent(), "Ravi & Venkata Satyanarayana");
        assert.equal(await page.locator(".wish-bloom-scene").isVisible(), false);
        await page.setViewportSize({ width: 320, height: 700 });
        await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
        const layout = await page.locator("#names").evaluate((names) => {
          const namesRect = names.getBoundingClientRect();
          const heroRect = names.parentElement.getBoundingClientRect();
          return {
            overflow: document.documentElement.scrollWidth > innerWidth,
            centered: Math.abs(namesRect.left + namesRect.width / 2 - (heroRect.left + heroRect.width / 2)) < 1,
            fits: names.scrollWidth <= names.clientWidth
          };
        });
        assert.deepEqual(layout, { overflow: false, centered: true, fits: true });
        assert.equal(await page.getByText("Open venue map").getAttribute("href"), "https://maps.app.goo.gl/SGx6ntbMT5nsHnYb7");
        assert.equal(await page.getByText("https://maps.app.goo.gl/SGx6ntbMT5nsHnYb7").count(), 0);
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator("#letter-text").textContent(), "Come celebrate with our family.");
        await page.goto(`${base}/?t=w`);
        assert.equal(await page.locator('[name="hosts"]').inputValue(), "Ravi & Venkata Satyanarayana");
        await page.evaluate(() => {
          sessionStorage.removeItem("scanora-form-state-v2");
          sessionStorage.setItem("scanora-preview-v1", JSON.stringify({
            niche: "wedding", template: "wedding", partner1: "Asha", partner2: "Ravi",
            date: "2090-02-14", time: "18:30", venue: "Example venue", letter: "Join us"
          }));
        });
        await page.goto(`${base}/?t=w`);
        assert.equal(await page.locator('[name="eventName"]').inputValue(), "Wedding");
        assert.equal(await page.locator('[name="hosts"]').inputValue(), "Ravi & Asha");
        assert.equal(await page.locator('[name="venue"]').inputValue(), "Example venue");
        assert.equal(await page.locator('[name="message"]').inputValue(), "Join us");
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
        assert.equal(await page.locator(".wish-divider").count(), 0);
        await assertNoHorizontalOverflow("long wish");
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        await assertNoHorizontalOverflow("wish letter");

        await page.goto(`${base}/?t=w`);
        await page.locator('[name="eventName"]').fill("G".repeat(40));
        await page.locator('[name="hosts"]').fill("B".repeat(40));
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
        await page.locator('[name="eventName"]').fill("Celebration");
        await page.locator('[name="hosts"]').fill("RamBabu Vanumu and Satya Kumari");
        await openPreview("w");
        await page.setViewportSize({ width: 320, height: 800 });
        assert.equal(await page.locator("#names").evaluate((names) => names.scrollWidth <= names.clientWidth), true);
        await page.locator("#open-letter").click();
        await page.locator("#letter-screen").waitFor({ state: "visible" });
        assert.equal(await page.locator(".letter-bird-perch").evaluate((bird) => bird.getBoundingClientRect().width), 104);
        assert.equal(await page.locator("#letter-heading").evaluate((heading) => {
          const style = getComputedStyle(heading);
          return heading.getBoundingClientRect().height <= parseFloat(style.lineHeight) * 3 + 1;
        }), true);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForFunction(() => {
          const heading = document.getElementById("letter-heading");
          const style = getComputedStyle(heading);
          return heading.getBoundingClientRect().height <= parseFloat(style.lineHeight) * 3 + 1 &&
            parseFloat(style.fontSize) === 48;
        });

        await page.goto(`${base}/?t=w`);
        await page.locator('[name="eventName"]').fill("Celebration");
        await page.locator('[name="hosts"]').fill("Ram and Satya");
        await page.locator('[name="venue"]').fill("Example venue");
        await openPreview("w");
        assert.equal(await page.locator(".wedding-frame").count(), 0);
        for (const viewport of [{ width: 320, height: 700 }, { width: 360, height: 795 }, { width: 375, height: 812 }]) {
          await page.setViewportSize(viewport);
          const layout = await page.locator("#wish-hero").evaluate((hero) => ({
            heroHeight: hero.getBoundingClientRect().height,
            viewportHeight: innerHeight,
            nameSize: parseFloat(getComputedStyle(hero.querySelector("#names")).fontSize),
            bird: document.querySelector("#open-letter .messenger-bird").getBoundingClientRect().toJSON()
          }));
          assert.ok(layout.heroHeight <= layout.viewportHeight * .3, "Short wedding names should not occupy half the mobile screen.");
          assert.ok(layout.nameSize >= 36, "Short calligraphy names should remain readable.");
          assert.equal(layout.bird.width, 104);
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
        assert.equal(await page.getByText("We'll include a letter for you").count(), 0);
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
        assert.equal(await page.locator('[name="eventName"]').isVisible(), true);
        assert.notEqual(await page.locator('[name="wish"]').inputValue(), "Universal draft");
        assert.equal(await page.locator("#checkout").isHidden(), true);

        for (const query of ["?t=b", "?t=invalid", "", "?n=gift", "?ref=SHOP101&n=gift"]) {
          await page.goto(`${base}/${query}`);
          assert.equal(await page.locator("#template-chooser").isVisible(), true);
          assert.equal(await page.locator("#personalisation").isHidden(), true);
          assert.equal(await page.locator("#checkout").isHidden(), true);
          assert.deepEqual(await page.locator(".template-option strong").allTextContents(), ["Wish", "New Year", "Together", "Invitation"]);
          for (const [label, code, niche] of [
            ["Wish", "u", "gift"], ["Together", "l", "love"], ["Invitation", "w", "wedding"]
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
