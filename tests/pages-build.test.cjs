"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync, existsSync } = require("node:fs");
const path = require("node:path");

test("Pages build proxies preview and gift routes without HTML canonical redirects", () => {
  const root = path.join(__dirname, "..");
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
  const routes = JSON.parse(readFileSync(path.join(output, "_routes.json"), "utf8"));
  assert.deepEqual(routes.include, ["/api/*"]);
});
