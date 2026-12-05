"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");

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

test("production browser flows render all templates and recover a mocked checkout", { timeout: 120000 }, async (t) => {
  execFileSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], { cwd: root, stdio: "pipe" });
  execFileSync(process.execPath, [path.join(root, "scripts", "build-pages.cjs")], { cwd: root, stdio: "pipe" });

  const base = "http://localhost";
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
    for (const niche of ["gift", "bakery", "wedding", "visiting-card"]) {
      await t.test(niche, async () => {
        const context = await browser.newContext();
        await context.route(`${base}/**`, routeBuild());
        await context.addInitScript(() => {
          Object.defineProperty(navigator, "share", { value: undefined });
        });
        const orderRequests = [];
        const completionRequests = [];
        await context.addInitScript(() => {
          window.Razorpay = class {
            constructor(options) { this.options = options; window.testCheckoutOptions = options; }
            on() {}
            open() {
              this.options.handler({
                razorpay_order_id: "order_test123",
                razorpay_payment_id: "pay_test123",
                razorpay_signature: "a".repeat(64)
              });
            }
          };
        });
        await context.route(`${base}/api/create-order`, async (route) => {
          orderRequests.push(route.request().postDataJSON());
          await route.fulfill({ json: { order_id: "order_test123", key_id: "rzp_test_id" } });
        });
        await context.route(`${base}/api/complete`, async (route) => {
          completionRequests.push(route.request().postDataJSON());
          await route.fulfill({ json: { verified: true, order_id: "order_test123" } });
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
          await page.goto(`${base}/?n=${niche === "visiting-card" ? "gift" : niche}&ref=SHOP101`);
          await page.locator('[name="niche"]').waitFor();
          if (niche === "visiting-card") {
            await page.locator('[name="day"]').fill("31");
            await page.locator('[name="month"]').fill("02");
            await page.locator('[name="year"]').fill("2025");
            assert.equal(await page.locator('[name="day"]').evaluate((input) => input.validity.valid), false);
            await page.locator('[name="niche"]').selectOption(niche);
            assert.equal(await page.locator('[name="day"]').evaluate((input) => input.validity.valid), true);
          }
          await page.locator('[name="wish"]').fill(niche === "visiting-card" ? "Example Studio" : "A special day");
          if (niche !== "visiting-card") {
            await page.locator('[name="day"]').fill("14");
            await page.locator('[name="month"]').fill("02");
            await page.locator('[name="year"]').fill("2090");
          }
          if (niche === "gift" || niche === "bakery") {
            await page.locator('[name="recipient"]').fill("Alex");
            await page.locator('[name="sender"]').fill("Sam");
          } else if (niche === "wedding") {
            await page.locator('[name="partner1"]').fill("Alex");
            await page.locator('[name="partner2"]').fill("Sam");
            await page.locator('[name="eventTime"]').fill("18:30");
            await page.locator('[name="venue"]').fill("Example venue");
          } else {
            await page.locator('[name="phone"]').fill("9876543210");
            await page.locator('[name="instagram"]').fill("https://instagram.com/example");
            await page.locator('[name="location"]').fill("Example venue");
          }
          await page.locator("#preview-submit").click();
          try {
            await page.waitForURL(`${base}/preview`, { timeout: 5000 });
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
          assert.equal(await heading.getAttribute("aria-label") || await heading.textContent(), niche === "visiting-card" ? "Example Studio" : "A special day");
          if (niche === "wedding") {
            assert.match(await page.getByText("Open venue map").getAttribute("href"), /^https:\/\/www\.google\.com\/maps\/search/);
          }
          if (niche === "visiting-card") {
            assert.equal(await page.getByText("Instagram").getAttribute("href"), "https://instagram.com/example");
            assert.match(await page.getByText("Open in Google Maps").getAttribute("href"), /^https:\/\/www\.google\.com\/maps\/search/);
            const downloadPromise = page.waitForEvent("download");
            await page.getByText("Save contact").click();
            const download = await downloadPromise;
            assert.match(download.suggestedFilename(), /\.vcf$/);
            const chunks = [];
            for await (const chunk of await download.createReadStream()) chunks.push(chunk);
            const vcard = Buffer.concat(chunks).toString("utf8");
            assert.match(vcard, /FN:Example Studio/);
            assert.match(vcard, /TEL;TYPE=CELL:\+919876543210/);
          } else {
            await page.emulateMedia({ reducedMotion: "reduce" });
            await page.locator("#open-letter").click();
            await page.locator("#letter-screen").waitFor({ state: "visible" });
            await page.goBack();
            await page.locator("#keepsake").waitFor({ state: "visible" });
          }

          await page.locator("#preview-unlock").click();
          await page.waitForURL(`${base}/#purchase`);
          await page.locator("#policy-accept").check();
          await page.locator("#purchase").click();
          await page.locator("#result").waitFor({ state: "visible", timeout: 5000 });
          await page.locator("#gift-qr").waitFor({ state: "visible" });
          const finalUrl = await page.locator("#gift-url").inputValue();
          const templateType = niche === "visiting-card" ? "business" : niche;
          assert.deepEqual(orderRequests, [{ ref: "SHOP101", templateType }]);
          assert.deepEqual(completionRequests, [{
            razorpay_order_id: "order_test123",
            razorpay_payment_id: "pay_test123",
            razorpay_signature: "a".repeat(64),
            template_type: templateType
          }]);
          assert.deepEqual(await page.evaluate(() => ({
            local: JSON.parse(localStorage.getItem("scanora-unlocked-v2")).url,
            session: JSON.parse(sessionStorage.getItem("scanora-unlocked-v2")).url,
            upi: window.testCheckoutOptions.method.upi,
            card: window.testCheckoutOptions.method.card,
            hasPrefill: Object.hasOwn(window.testCheckoutOptions, "prefill"),
            hasConfigId: Object.hasOwn(window.testCheckoutOptions, "config_id"),
            hasCheckoutConfigId: Object.hasOwn(window.testCheckoutOptions, "checkout_config_id"),
            display: window.testCheckoutOptions.config.display
          })), {
            local: finalUrl,
            session: finalUrl,
            upi: true,
            card: false,
            hasPrefill: false,
            hasConfigId: false,
            hasCheckoutConfigId: false,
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
          });
          await page.goBack();
          await page.waitForURL(`${base}/preview`);
          await page.getByText("Open Final Link").waitFor();
          assert.equal(await page.getByText("Open Final Link").getAttribute("href"), finalUrl);
          await page.reload();
          await page.getByText("Open Final Link").waitFor();
          await page.goto(finalUrl);
          await page.locator("#gift").waitFor({ state: "visible" });
          assert.equal(new URL(page.url()).pathname, "/g");
          assert.equal(await page.locator("#error").isHidden(), true);
          assert.equal(await page.locator("#preview-banner").isHidden(), true);
          assert.ok(animationAssets.length > 0 && animationAssets.every((status) => status === 200));
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });
    }
  } finally {
    if (browser) await browser.close();
  }
});
