# Scanora

Scanora is a static-first digital gift creator with four templates: gift-shop
keepsake, bakery keepsake, wedding invitation, and visiting-card page. All
templates currently cost ₹49 as a one-time payment.

The site has no user accounts or gift-content database. Preview rendering,
AES-GCM URL encoding, final gift rendering, and QR generation happen in the
browser. Cloudflare Pages serves the static site and runs two short-lived Pages
Functions only for secure Razorpay order creation and payment verification.
There is no maintained application server; the Pages Functions still make
Razorpay API requests when a customer pays or recovers a payment.

## Local development

Node.js 22.17 or newer is required.

```powershell
npm ci
npm run dev
```

Open the Vite URL (normally http://127.0.0.1:5173). The dev server rewrites
`/g` and `/preview` to the gift renderer and runs the Pages Function handlers
locally. Add test credentials to the ignored `.env` file to exercise Razorpay
requests; never use live credentials for local testing.

To create the production Pages output:

```powershell
npm run build
npm test
```

The build writes `dist/` with the creator, gift renderer, shared calendar,
locally hosted fonts, static policy pages, Pages routing metadata, and security
headers. The Pages Functions remain in the root `functions/` directory and are
compiled by Cloudflare Pages; they are not copied into `dist/`.

## Cloudflare Pages deployment

Connect the repository to a Cloudflare Pages project and set:

- **Root directory:** repository root
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Functions directory:** `functions` at the repository root (the default)

Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as encrypted Pages environment
variables for both Preview and Production as appropriate. Do not prefix secrets
with `VITE_`, because Vite would expose those variables to browser code. Use
Razorpay test credentials first and verify payment completion and recovery
before enabling live credentials.

The Pages deployment does not require the Express server, PostgreSQL, or a
Cloudflare Worker configuration file. `server/direct-pages.cjs` and
`server/cloudflare-headers.txt` are build-time sources for static policy pages
and response headers; they do not run as an application server. `node_modules/`
is local build and test tooling; it is not deployed.

## Customer and payment flow

1. The visitor selects a template, enters details, and previews it for free.
   The form draft and optional `?ref=SHOP101` referral are kept in
   `sessionStorage`.
2. The browser requests a fixed ₹49 / 4900 paise INR Razorpay order from
   `/api/create-order`. The order notes include the referral and template for
   Razorpay exports; Scanora does not store a commission or customer database.
3. Razorpay Checkout is configured for UPI Intent and QR without prefilling
   customer details. Razorpay may request contact information. The Pages
   completion function requires and verifies the Checkout signature and checks
   the order, authorized or captured payment, amount, refund status, and method.
4. After verification, the browser encrypts the gift payload into the URL
   fragment, generates a QR code locally, and displays Copy Link, WhatsApp
   Share, Open Gift, and Download QR actions. The unlocked result is saved in
   local and session storage for same-browser refresh/recovery.

Copy or share the link immediately. Browser storage is not a cross-device
backup, and losing both the link and the original browser data can make a
personalised page unrecoverable. Anyone holding the full link can open and
share it. Automatic payment recovery also requires the signed Razorpay checkout
response to have been saved; an order ID alone cannot recover a payment.

The AES-GCM passphrase is embedded in the public client bundle. This format
prevents casual reading and detects link tampering, but it is **not** secret-key
encryption, end-to-end encryption, or payment-based access control. Do not put
passwords, financial details, health records, or other sensitive information in
a gift.

## Static routing and assets

- Vite builds `public/direct/index.html` and `public/direct/gift.html` as
  multi-page entries.
- `/g` and `/preview` are rewritten to the extensionless `/gift` route serving
  `gift.html`; the link token is read from the URL fragment or the `?g=` query
  parameter.
- Policy pages are rendered from `server/direct-pages.cjs` at build time as
  static HTML. The source module is not deployed as a server.
- `scripts/build-pages.cjs` copies the licensed local font files, emits
  Cloudflare `_headers`, and restricts Function execution to `/api/*`.
- Existing HTML structure and all rules in `public/direct/style.css` and
  `public/direct/fonts.css` are preserved; only script entry points changed to
  let Vite bundle the client code and QR library.

## Tests

```powershell
npm test
```

Tests cover calendar behavior and the Pages order and payment-verification
functions. Razorpay responses are mocked in tests; a real test-mode checkout is
still required before launch.

To exercise the production build in a real headless Chrome or Edge browser:

```powershell
npm run test:browser
```

On Windows the test looks for Chrome or Edge in their standard locations. On
other systems, or if your browser is elsewhere, set `BROWSER_EXECUTABLE_PATH`
to the Chrome or Edge executable before running it. The test simulates Pages
static routing locally and mocks Razorpay; it does not deploy or make a payment.
It covers each template's preview, shareable link, checkout recovery and QR
generation, plus the visiting-card download. Verify actual Pages routing and a
real Razorpay test-mode payment after deployment.
