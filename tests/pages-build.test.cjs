"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync, existsSync } = require("node:fs");
const path = require("node:path");
const { IncomingMessage, ServerResponse } = require("node:http");
const { Socket } = require("node:net");
const { pageRoutes } = require("../server/direct-pages.cjs");

const root = path.join(__dirname, "..");

test("Pages build emits styled policy pages and proxies gift routes without HTML canonical redirects", () => {
  execFileSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], {
    cwd: root,
    stdio: "pipe"
  });
  execFileSync(process.execPath, [path.join(root, "scripts", "build-pages.cjs")], {
    cwd: root,
    stdio: "pipe"
  });

  const output = path.join(root, "dist");
  const redirects = readFileSync(path.join(output, "_redirects"), "utf8")
    .trim().split(/\r?\n/).map((line) => line.split(/\s+/));
  for (const route of ["/preview", "/g"]) {
    const rule = redirects.find(([source]) => source === route);
    assert.ok(rule, `Missing ${route} route`);
    const [, destination, status] = rule;
    assert.equal(status, "200");
    assert.equal(destination, "/gift");
    assert.ok(existsSync(path.join(output, `${destination.slice(1)}.html`)));
  }
  assert.deepEqual(redirects.find(([source]) => source === "/ramvanumu"), ["/ramvanumu", "/", "200"]);
  assert.deepEqual(redirects.find(([source]) => source === "/ramvanumu/preview"), ["/ramvanumu/preview", "/gift", "200"]);
  const routes = JSON.parse(readFileSync(path.join(output, "_routes.json"), "utf8"));
  assert.deepEqual(routes.include, ["/api/*"]);
  for (const route of pageRoutes) {
    const html = readFileSync(path.join(output, `${route.slice(1)}.html`), "utf8");
    for (const [, href] of html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
      assert.ok(existsSync(path.resolve(output, `.${href}`)), `${route} is missing its ${href} stylesheet`);
    }
    for (const route of ["pricing", "terms"]) {
      const html = readFileSync(path.join(output, `${route}.html`), "utf8");
      assert.match(html, /&#8377;49/);
      assert.match(html, /&#8377;99/);
      assert.doesNotMatch(html, /&#8377;1(?:\s|<|\.)/);
    }
  }
  const fontCss = readFileSync(path.join(output, "fonts.css"), "utf8");
  for (const [, href] of fontCss.matchAll(/url\((\/[^)]+)\)/g)) {
    assert.ok(existsSync(path.resolve(output, `.${href}`)), `Missing policy font ${href}`);
  }
});

test("development serves each policy page instead of the template chooser", { timeout: 30000 }, async () => {
  const { createServer } = await import("vite");
  const server = await createServer({
    configFile: path.join(root, "vite.config.mjs"),
    server: { host: "127.0.0.1", port: 0, strictPort: false },
    logLevel: "silent"
  });
  function requestPage(url, method = "GET") {
    return new Promise((resolve, reject) => {
      const req = new IncomingMessage(new Socket());
      req.url = url;
      req.method = method;
      req.headers = { host: "127.0.0.1" };
      const res = new ServerResponse(req);
      res.end = (body) => {
        req.destroy();
        resolve({ status: res.statusCode, headers: res.getHeaders(), body: body?.toString() || "" });
        return res;
      };
      server.middlewares.handle(req, res, (error) => {
        req.destroy();
        reject(error || new Error("The policy request fell through to the template chooser."));
      });
    });
  }
  try {
    for (const route of pageRoutes) {
      const response = await requestPage(route);
      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /text\/html/);
      const html = response.body;
      assert.match(html, /<article class="policy-card">/);
      assert.ok(html.includes(`href="${route}" aria-current="page"`), `${route} must render its own policy`);
      assert.doesNotMatch(html, /id="template-chooser"/);
    }
    const trailingSlash = await requestPage("/terms/?source=test");
    assert.equal(trailingSlash.status, 301);
    assert.equal(trailingSlash.headers.location, "/terms?source=test");
    const head = await requestPage("/terms", "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, "");
    const post = await requestPage("/terms", "POST");
    assert.equal(post.status, 405);
  } finally {
    await server.close();
  }
});
