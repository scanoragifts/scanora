import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import policyPages from "./server/direct-pages.cjs";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const directRoot = path.join(projectRoot, "public", "direct");
const { pageRoutes, renderPage } = policyPages;
const pageFunctions = {
  "/api/cashfree-create-order": path.join(projectRoot, "functions", "api", "cashfree-create-order.js"),
  "/api/cashfree-check-order": path.join(projectRoot, "functions", "api", "cashfree-check-order.js"),
  "/api/create-order": path.join(projectRoot, "functions", "api", "create-order.js"),
  "/api/check-order": path.join(projectRoot, "functions", "api", "check-order.js"),
  "/api/complete": path.join(projectRoot, "functions", "api", "complete.js")
};

async function requestBody(request, limit = 16 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function pagesDevMiddleware(env) {
  return {
    name: "scanora-pages-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        let url;
        try {
          url = new URL(req.url || "/", "http://localhost");
        } catch {
          next();
          return;
        }

        const policyRoute = url.pathname.replace(/\/$/, "");
        if (pageRoutes.includes(policyRoute)) {
          if (!["GET", "HEAD"].includes(req.method)) {
            res.statusCode = 405;
            res.setHeader("Allow", "GET, HEAD");
            res.end("Method not allowed.");
            return;
          }
          if (url.pathname !== policyRoute) {
            res.statusCode = 301;
            res.setHeader("Location", `${policyRoute}${url.search}`);
            res.end();
            return;
          }
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(req.method === "HEAD" ? undefined : renderPage(policyRoute));
          return;
        }

        if (url.pathname === "/ramvanumu/") {
          res.statusCode = 301;
          res.setHeader("Location", `/ramvanumu${url.search}`);
          res.end();
          return;
        }
        if (url.pathname === "/ramvanumu/preview/") {
          res.statusCode = 301;
          res.setHeader("Location", `/ramvanumu/preview${url.search}`);
          res.end();
          return;
        }
        if (url.pathname === "/ramvanumu") {
          req.url = `/index.html${url.search}`;
          next();
          return;
        }
        if (["/g", "/g/", "/preview", "/preview/", "/ramvanumu/preview"].includes(url.pathname)) {
          req.url = `/gift.html${url.search}`;
          next();
          return;
        }

        if (url.pathname.startsWith("/fonts/v5.3.0/")) {
          const filename = path.basename(url.pathname);
          if (!/^(?:dm-sans|cormorant-garamond)-[a-z-]+-wght-(?:normal|italic)\.woff2$/.test(filename)) {
            res.statusCode = 404;
            res.end("Font not found.");
            return;
          }
          const family = filename.startsWith("dm-sans-") ? "dm-sans" : "cormorant-garamond";
          const fontPath = path.join(projectRoot, "node_modules", "@fontsource-variable", family, "files", filename);
          res.setHeader("Content-Type", "font/woff2");
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          createReadStream(fontPath).on("error", next).pipe(res);
          return;
        }

        const functionPath = pageFunctions[url.pathname];
        if (!functionPath) {
          next();
          return;
        }
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.setHeader("Allow", "POST");
          res.end("Method not allowed.");
          return;
        }

        try {
          const body = await requestBody(req);
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (typeof value === "string" && name !== "host" && name !== "content-length") headers.set(name, value);
          }
          const request = new Request(`http://${req.headers.host || "localhost"}${req.url}`, {
            method: "POST",
            headers,
            body,
            duplex: "half"
          });
          const { onRequestPost } = await server.ssrLoadModule(functionPath);
          const response = await onRequestPost({ request, env });
          res.statusCode = response.status;
          response.headers.forEach((value, name) => res.setHeader(name, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          console.error("Pages Function development request failed:", error);
          res.statusCode = error.message === "Request body is too large." ? 413 : 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: error.message }));
        }
      });
    }
  };
}

export default defineConfig(({ mode }) => ({
  root: directRoot,
  publicDir: path.join(directRoot, "assets"),
  plugins: [pagesDevMiddleware(loadEnv(mode, projectRoot, ""))],
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: {
    outDir: path.join(projectRoot, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.join(directRoot, "index.html"),
        gift: path.join(directRoot, "gift.html")
      }
    }
  }
}));
