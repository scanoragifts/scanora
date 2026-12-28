"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pageRoutes, renderPage } = require("../server/direct-pages.cjs");

const root = path.join(__dirname, "..");
const output = path.join(root, "dist");
const fontVersion = "v5.3.0";
const fontCss = fs.readFileSync(path.join(root, "public", "direct", "fonts.css"), "utf8");

fs.copyFileSync(path.join(root, "server", "cloudflare-headers.txt"), path.join(output, "_headers"));
for (const filename of ["fonts.css", "style.css"]) {
  fs.copyFileSync(path.join(root, "public", "direct", filename), path.join(output, filename));
}

const fontDir = path.join(output, "fonts", fontVersion);
fs.mkdirSync(fontDir, { recursive: true });
fs.copyFileSync(
  path.join(root, "node_modules", "@fontsource", "great-vibes", "LICENSE"),
  path.join(fontDir, "great-vibes-license.txt")
);
for (const match of fontCss.matchAll(/url\(\/fonts\/v5\.3\.0\/([^)]+)\)/g)) {
  const filename = match[1];
  if (!/^(?:dm-sans|cormorant-garamond)-[a-z-]+-wght-(?:normal|italic)\.woff2$/.test(filename)) {
    throw new Error(`Unexpected font filename in fonts.css: ${filename}`);
  }
  const family = filename.startsWith("dm-sans-") ? "dm-sans" : "cormorant-garamond";
  fs.copyFileSync(
    path.join(root, "node_modules", "@fontsource-variable", family, "files", filename),
    path.join(fontDir, filename)
  );
}

for (const route of pageRoutes) {
  const filename = path.join(output, `${route.slice(1)}.html`);
  fs.writeFileSync(filename, renderPage(route));
}

const routes = {
  version: 1,
  include: ["/api/*"],
  exclude: []
};
fs.writeFileSync(path.join(output, "_routes.json"), `${JSON.stringify(routes, null, 2)}\n`);

const redirects = [
  "/ramvanumu / 200",
  "/ramvanumu/preview /gift 200",
  "/ramvanumu/ /ramvanumu 301",
  "/ramvanumu/preview/ /ramvanumu/preview 301",
  "/g /gift 200",
  "/preview /gift 200",
  "/g/ /g 301",
  "/preview/ /preview 301",
  ...pageRoutes.map((route) => `${route}/ ${route} 301`)
];
fs.writeFileSync(path.join(output, "_redirects"), `${redirects.join("\n")}\n`);
