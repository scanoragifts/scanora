# Scanora

Scanora is a static-first digital gift creator offering Wish, New Year and Together keepsakes
and Invitations. Wish, New Year and Together cost ₹49 each; Invitation costs ₹99, as one-time payments.

Responsive templates retain the six-unit timer in one row and the transparent
floating preview action. Couple names wrap within the available width.
Letter headings allow up to three lines before reducing their size, and the
decorative messenger bird retains its original size.
On mobile, shorter letter headings sit beside the bird; longer headings use
a centered stack rather than leaving the bird isolated at the right edge.

Wish uses the same locally hosted Great Vibes calligraphy as the wedding names.
Wish and Together dates are optional: without one the opening and letter are shown without
the timer, heartbeat estimate, or recurring-date section. Invitation dates remain
required. Date entry uses the browser's native date picker.
Wish, Together and Invitation open with teddy-bear videos above personalized
text in the existing calligraphy font. The videos shrink into the keepsake
header after the opening.
New Year uses the Wish layout with a starry fireworks opening instead of the video.
Its year defaults to the current year in Asia/Kolkata and can be changed; the timer
and heartbeat estimate use January 1 of that selected year.
If playback fails, viewers can retry or continue;
reduced-motion preferences show the final illustration immediately.
After the opening, each template shows a larger, centered teddy image with clear
margins; the wish message is not repeated on the keepsake. Together shows the names;
Invitation shows the occasion on the opening screen and the names on the keepsake.
Invitation retains its countdown and venue instead of
heartbeats. Longer content grows naturally. The letter and messenger bird use a
pink paper theme.

The site has no user accounts or gift-content database. Preview rendering,
AES-GCM URL encoding, final gift rendering, and QR generation happen in the
browser. Cloudflare Pages serves the static site and runs short-lived Pages
Functions for Cashfree order creation and saved-order verification, and
retains the Razorpay functions for legacy orders.
There is no maintained application server; the Pages Functions still make
payment-provider API requests when a customer pays or recovers a payment.

## Local development

Node.js 22.17 or newer is required.

```powershell
npm ci
npm run dev
```

Open the Vite URL (normally http://127.0.0.1:5173). The dev server rewrites
`/g` and `/preview` to the gift renderer and runs the Pages Function handlers
locally. Add sandbox credentials to the ignored `.env` file to exercise Cashfree
requests; never use live credentials for local testing. The configured return
origin must be an HTTPS origin whitelisted with Cashfree.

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

Configure these Pages environment variables separately for Preview and Production:

- `CASHFREE_CLIENT_ID` and `CASHFREE_CLIENT_SECRET`: Cashfree API credentials;
  enter them directly in Cloudflare as encrypted secrets, never in source control.
- `CASHFREE_ENV`: `sandbox` or `production`, matching the credentials.
- `CASHFREE_RETURN_ORIGIN`: the exact whitelisted HTTPS origin without a
  trailing slash, for example `https://scanoragifts.pages.dev`.
- `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`: retain the existing credentials
  while recovery of legacy Razorpay orders is required.

Do not prefix secrets with `VITE_`, because Vite would expose them to browser
code. The application sends `9999999999` as the customer phone placeholder.
Confirm with Cashfree that this number is permitted and whether it receives
SMS or OTPs; it must not be used if it belongs to a third party. Checkout uses
Cashfree's hosted UPI checkout. On Android, the system can show installed UPI
apps; iOS and in-app browsers have different limitations and may require an
alternative payment option. Before enabling live
credentials, whitelist each checkout domain in the Cashfree dashboard and test
on a sandbox deployment: mobile UPI intent, desktop UPI QR, cancellation,
delayed confirmation, and same-browser recovery. Redeploy after changing Pages
environment variables, then verify a controlled real payment with the production
configuration.

The Pages deployment does not require the Express server, PostgreSQL, or a
Cloudflare Worker configuration file. `server/direct-pages.cjs` and
`server/cloudflare-headers.txt` are build-time sources for static policy pages
and response headers; they do not run as an application server. `node_modules/`
is local build and test tooling; it is not deployed.

## Customer and payment flow

The unlinked `/ramvanumu` creator skips checkout for all templates. It is not
authenticated: anyone who learns the URL can use it to create free gifts.
Gift history remains local to the browser. Do not treat the URL or noindex header
as access control; use authentication if free creation must be restricted.

1. The visitor selects a template, enters details, and previews it for free.
   The form draft and optional `?ref=SHOP101` referral are kept in
   `sessionStorage`. Tapping Pay opens checkout, where the customer confirms
   they are 18 or older and accepts the policies before paying.
2. `/api/cashfree-create-order` creates a template-priced INR UPI-only Cashfree order
   with the fixed phone placeholder, referral and template; Scanora does
   not request the customer's phone number. Scanora does not store a commission
   or customer database.
3. The browser saves the order and gift token before opening hosted checkout.
   `/api/cashfree-check-order` checks the matching order,
   captured UPI payment, amount, currency, template and refunds with Cashfree.
   The redirect alone is not proof of payment.
4. After verification, the browser uses the preview's encrypted gift URL.
   The result page displays a navy-and-gold greeting card for each template, with
   the wish, names or invitation details and a scannable QR. Two icons download
   the card or a separate black-on-white QR PNG. Both QR codes have a clear
   four-module quiet zone; longer links receive a larger code on the card.
   Test the printed QR at its intended size before distributing invitations.
   If a link cannot fit in a QR,
   an explicit error appears. The unlocked
   result is saved in local and session storage for same-browser recovery.
   "Create another" starts a fresh draft and a separate purchase, even when its
   details match an earlier gift. "My gifts" lists saved gifts on this browser
   and reopens their downloadable images. The previously saved single gift is
   included when upgrading. Gift history is stored locally, not in an account;
   clearing browser data or switching browsers or devices loses that history.
5. Saved checkout details are checked automatically on return and when
   connectivity or page visibility returns. The Cashfree check returns only an
   order reference and `paid`, `pending`, `unpaid` or `expired` state, never
   provider customer details. Pending states and temporary failures receive
   bounded retries. Unknown or failed verification never creates another checkout.
   Unpaid orders for the same template resume with the current preview;
   changing templates creates a new order only after confirming the earlier
   order is unpaid. Already-paid orders restore their original gift token. Legacy
   Razorpay orders use `/api/check-order` and `/api/complete`. Previously paid
   ₹1, ₹19 and ₹49 Cashfree orders, ₹39 Wish and Together orders, and ₹99 Invitation orders remain verifiable after a price change;
   an unpaid order at a previous
   price cannot be reopened and requires support before another payment.
   Recovery requires
   the original browser's saved data; there is no server-side gift backup.

Shop links can select the form directly with `?t=u` (Wish), `?t=l` (Together), or `?t=w`
(Invitation). Add a referral with, for example,
`?t=u&ref=SHOP101`. Missing or invalid template codes show a chooser before
the form; legacy `n` parameters do not select a template. A shop link takes
precedence over a saved draft for another template.

The former Business template is no longer available: `?t=b` shows the
template chooser, old Business links show an unavailable message, and
Cashfree payment endpoints accept `gift` (Wish), `love` (Together), and `wedding` (Invitation).
Removed-template drafts and previews are not restored as Wish pages.

Together collects one or more names, an optional special date and an optional letter. Separate
multiple names with commas. When
a date is supplied, its timer, recurring-date section and one-heart heartbeat
estimate use that date. Existing Love and Bond links retain their wording.

The invitation form collects an occasion, name(s), date, venue or HTTPS online
link, and an optional message. Multiple names are separated by commas. New
invitation countdowns use midnight in Asia/Kolkata, without displaying a time;
older invitations retain their original time. The invitation shows the occasion
and names; if no message is supplied, it displays a default note.
Existing Wedding links retain their original wording. A Google Maps venue
link opens from the map button without displaying the URL on the invitation.

Copy or share the link immediately. Browser storage is not a cross-device
backup, and losing both the link and the original browser data can make a
personalised page unrecoverable. Anyone holding the full link can open and
share it. Automatic payment verification needs the saved order details and
encrypted gift token in the original browser, but not a saved Checkout signature.
Fresh encrypted tokens are not compared as purchase identities: unchanged gift
details remain recognised despite different encryption IVs.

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
  static HTML and served directly by Vite during local development. About,
  Pricing, Privacy, Terms, Refunds, Delivery and Contact reuse Scanora's policy
  content and design, adapted for Wish, Together and Invitation, signed and provider-side
  payment verification and automatic browser-only recovery. Policy headings and prices use baseline-aligned
  lining numerals. The source module is not deployed as a server.
- `scripts/build-pages.cjs` copies the licensed local font files, emits
  the policy stylesheets and Cloudflare `_headers`, and restricts Function
  execution to `/api/*`.
- Wedding names use Great Vibes, locally bundled from Fontsource under the SIL
  Open Font License 1.1; the license is included in the built fonts directory.
- Templates use locally bundled fonts.
  Vite bundles the client entry points and QR library; the removed Business
  form, renderer and template-specific styles are not included.

## Tests

```powershell
npm test
```

Tests cover calendar behavior and the Pages order and payment-verification
functions. Razorpay responses are mocked in tests; a real test-mode checkout is
still required before launch. Policy tests check local routing and built
stylesheet/font availability. Have the policies reviewed for applicable legal
requirements before launch; existing wording is not a compliance guarantee.

To exercise the production build in a real headless Chrome or Edge browser:

```powershell
npm run test:browser
```

On Windows the test looks for Chrome or Edge in their standard locations. On
other systems, or if your browser is elsewhere, set `BROWSER_EXECUTABLE_PATH`
to the Chrome or Edge executable before running it. The test simulates Pages
static routing locally and mocks Razorpay; it does not deploy or make a payment.
It covers each template's preview, shareable link, automatic payment restoration,
unpaid-order reuse, changed previews, duplicate clicks, delayed or failed
verification and QR generation, plus rejection of removed templates. Verify actual Pages routing and a
real Razorpay test-mode payment after deployment.
