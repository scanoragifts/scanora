"use strict";

const policyVersion = "2026-12-05";
const links = [
  ["/about", "About"],
  ["/pricing", "Pricing"],
  ["/privacy", "Privacy"],
  ["/terms", "Terms &amp; Conditions"],
  ["/refunds", "Cancellation &amp; Refunds"],
  ["/delivery", "Digital Delivery"],
  ["/contact", "Contact"]
];
const contact = `<address class="business-address">
  <strong>Ram Vanumu</strong><br>
  Operator of Scanora<br>
  1-79, Valasapakala, Kakinada, Andhra Pradesh, India<br>
  Email: <a href="mailto:scanora.gifts@gmail.com">scanora.gifts@gmail.com</a><br>
  Phone: <a href="tel:+918333027544">+91 83330 27544</a>
</address>`;
const pages = {
  "/about": {
    title: "Little moments, lasting gifts.",
    label: "About Scanora",
    content: `<p class="policy-lead">Thoughtful digital Wish keepsakes, Christmas gifts and Wedding Invitations.</p>
      <h2>What we offer</h2>
      <p>Scanora offers personalised Wish keepsakes, Christmas gifts and Wedding Invitation pages with venue maps. A one-time purchase unlocks a shareable page link. It is a digital experience, not a physical product or medical service.</p>
      <h2>Who operates Scanora</h2>
      <p>Scanora is independently operated by Ram Vanumu in Kakinada, Andhra Pradesh, India. The operator is responsible for customer support, delivery concerns and refund requests.</p>
      ${contact}
      <h2>Preview before you purchase</h2>
      <p>You can view your page for free before deciding to pay. Review names, dates, venue details, message and appearance carefully. Wish keepsakes include a default heartfelt message when no personal letter is selected.</p>
      <p><a href="/pricing">See exactly what the price includes</a> or <a href="/contact">contact us</a> with questions.</p>`
  },
  "/pricing": {
    title: "A thoughtful page, clear pricing.",
    label: "Pricing",
    content: `<p class="policy-price">From &#8377;1 <span>INR, total per page</span></p>
      <p class="policy-lead">One-time payment. Applicable taxes included. No subscription, renewal charge or delivery fee.</p>
      <h2>Included in your purchase</h2>
      <ul><li>A personalised Wish keepsake for &#8377;49.</li>
      <li>A personalised Christmas gift for &#8377;1.</li>
      <li>A Wedding Invitation page with a venue map for &#8377;49.</li>
      <li>A shareable encrypted link and WhatsApp sharing option. Wish and Christmas gifts also include a personalised shareable image with a scannable QR code when the link fits; Wedding Invitations include a downloadable QR code.</li>
      <li>Access to payment recovery on the original browser while its saved recovery information remains available.</li></ul>
      <h2>Free before payment</h2>
      <p>Personalisation and the complete preview are free. Paying unlocks the gift link for sharing. No account is required. Each additional gift requires a separate purchase.</p>
      <h2>Know before you buy</h2>
      <p>The heartbeat figure assumes 72 beats per minute for one heart; it is not measured or medically accurate. Timers depend on the date you enter and your device clock. See our <a href="/terms#estimates">calculation disclosures</a>.</p>
      <p>There is no fixed expiry on issued gift links, but we do not promise lifetime or uninterrupted hosting. The gift is viewed online. Save your link and read the <a href="/delivery">delivery and access details</a>.</p>
      <h2>Payments and refunds</h2>
      <p>Payments are processed through Cashfree using UPI options offered at checkout. Christmas gifts cost &#8377;1; Wish and Wedding pages cost &#8377;49 each. No extra Scanora fee is added at checkout. Any independently imposed bank or currency-conversion charge is outside our control.</p>
      <p>Confirmed duplicate charges and gifts we cannot deliver or fix are eligible for a refund. Change-of-mind refunds after successful personalised delivery are generally not offered, without affecting applicable consumer rights. Read the <a href="/refunds">full cancellation and refund policy</a>.</p>
      <p>For billing or receipt assistance, <a href="/contact">contact Scanora</a> with your order or payment reference.</p>
      <a class="primary" href="/">Create a free preview</a>`
  },
  "/privacy": {
    title: "Your words deserve care.",
    label: "Privacy Policy",
    content: `<p class="policy-lead">This policy explains how Scanora processes gift details, payment references and browser storage. Not having a gift database does not mean no personal information is processed.</p>
      <h2>Who is responsible</h2>
      <p>Ram Vanumu operates Scanora and is the contact for privacy requests and grievances.</p>
      ${contact}
      <h2>Information we process and why</h2>
      <ul><li><strong>Gift details:</strong> previews and gift pages are rendered in your browser and encoded into the shareable URL; no gift-content database is used. The payment functions receive the selected template name and shop referral code when creating an order, not gift contents. Cashfree receives the payment amount and order references, not the gift content. Previously issued links using an older format may not be supported. Do not enter financial details, passwords, health records or other sensitive information.</li>
      <li><strong>Payment information:</strong> We collect your mobile number at checkout and send it to Cashfree to create the payment order. Cashfree processes payment information under its own policies. Our application handles order identifiers, amount and payment status. Our application does not collect or store your full card number, CVV, UPI PIN or banking passwords.</li>
      <li><strong>Support correspondence:</strong> information you send by email or phone is used to answer questions, investigate delivery/payment issues, handle grievances and meet applicable obligations.</li>
      <li><strong>Technical information:</strong> requests necessarily expose information such as IP addresses and browser/request metadata to our hosting and security providers.</li></ul>
      <h2>Browser storage, cookies and analytics</h2>
      <p>Session storage keeps your in-progress form, preview and shop referral. Payment recovery details, including the encrypted gift token and signed Checkout response when available, are saved in local and session storage. After successful payment verification, local and session storage keep your unlocked link when browser storage is available. These browser records are not a cross-device backup.</p>
      <p>The Scanora application currently uses no advertising trackers or analytics cookies. Cashfree checkout may use its own cookies, storage and fraud-prevention technologies. These are governed by <a href="https://www.cashfree.com/privacypolicy/" rel="noopener noreferrer">Cashfree's Privacy Policy</a>. Other services you choose, such as WhatsApp, process shared information under their own policies.</p>
      <h2>Gift links are shareable access</h2>
      <p>Gift contents are encrypted into the URL fragment and decrypted in the recipient's browser; the payment functions do not render gift links or keep a central gift-content database. The encryption key and template code are public, so this is not end-to-end encryption, secret-key encryption or payment-based access control. Technically knowledgeable visitors can inspect or construct compatible links. Payment functions check the saved order and payment directly with Cashfree without validating or storing the gift payload. Legacy Razorpay orders remain verifiable during the transition. Automatic status checks return only the order reference and its verification state, not customer contact or banking details. Previously issued links using an older format may not be supported. Links may remain in browser history, screenshots, messages or recipients' devices.</p>
      <p>Do not post a gift link publicly if its contents are private. Individual issued links cannot currently be password-protected, revoked or selectively deleted by Scanora. Deleting browser data does not delete copies shared with others. Contact us if a link exposes information without permission so we can assess available remedies.</p>
      <h2>Service providers and sharing</h2>
      <p>We use hosting/security services, Cashfree for payments, Razorpay for legacy payments, and email/telephone services for support. Relevant information is processed as needed to provide these functions, prevent abuse, resolve disputes or comply with lawful requests. Provider processing may occur outside your location. We do not sell gift content or contact information.</p>
      <h2>Retention and your choices</h2>
      <p>Our application does not persist gift content in a central database. Browser data follows the storage behaviour described above. Payment providers retain transaction records under their policies and applicable law; support correspondence and operational records may be retained for resolving requests, security and applicable legal obligations. Infrastructure log retention depends on the hosting provider and deployment configuration.</p>
      <p>You may ask to access, correct or delete information we hold, withdraw consent where applicable, or raise a privacy grievance by contacting us. We will explain any legal retention requirement or technical limitation. Clearing recovery data may make a paid gift unrecoverable if you also lose the link; save the link first. We aim to reply within 2 business days.</p>
      <h2>Other people's information and children</h2>
      <p>Only include personal information you have a lawful basis or permission to share. Purchasers must be adults. Do not include a child's personal information without appropriate parent or guardian permission. Contact us if you believe information has been provided without the necessary permission.</p>
      <h2>Security and policy updates</h2>
      <p>Gift payloads use AES-GCM encryption with key material embedded in public client code; this protects link contents from casual reading but is not secret-key or end-to-end encryption. Payments are checked with the payment provider. No system or transmission is guaranteed completely secure. We may update this policy to reflect service or legal changes; the version date appears on this page.</p>`
  },
  "/terms": {
    title: "Clear terms for meaningful gifts.",
    label: "Terms &amp; Conditions",
    content: `<p class="policy-lead">These terms govern the Scanora website and digital gifts sold by Ram Vanumu, India. Please read them with our <a href="/privacy">Privacy Policy</a>, <a href="/refunds">Refund Policy</a> and <a href="/delivery">Digital Delivery Policy</a>.</p>
      <h2>1. Eligibility and your order</h2>
      <p>Purchasers must be at least 18 and legally able to enter a contract. You must provide accurate information and have permission to use any personal information or content included in a gift. You accept these terms at checkout before creating a payment order.</p>
      <p>A purchase is for one personalised digital page: &#8377;1 for Christmas gifts or &#8377;49 for Wish and Wedding pages. There is no physical product, subscription or automatic renewal. See <a href="/pricing">current pricing</a>. Future price changes do not alter an already paid order.</p>
      <h2>2. Personalisation and previews</h2>
      <p>Review names, spelling, dates, time, venue, message, links and preview before paying. Wish keepsakes include a default message when no personal letter is selected. An issued page is not automatically editable after payment. Contact support about mistakes; defects caused by Scanora remain subject to our refund policy and applicable consumer rights.</p>
      <p>Fonts, animations and layout may vary with device, browser, accessibility preferences and screen size. Reduced-motion settings may remove animation. Appearance differences alone are not a promise of exact pixel matching across devices.</p>
      <h2 id="estimates">3. Heartbeat and date calculations</h2>
      <p><strong>The heartbeat display is an illustration, not a measurement.</strong> It assumes a constant 72 beats per minute for one heart. Actual heart rates vary substantially by individual, age, activity and health. It is not a medical assessment, health record, diagnosis or advice and must not be relied on for health decisions.</p>
      <p>Wish timers and anniversaries use your entered calendar date at midnight in Asia/Kolkata. Wedding countdowns use your entered wedding date and ceremony time in Asia/Kolkata. All calculations depend on your device's current clock. An incorrect clock/date, timezone assumptions, browser differences or software defects may affect the figures. Calendar months have different lengths. February 29 anniversaries are treated as February 28 in non-leap years. Future dates show a countdown and Wish keepsakes show zero accrued estimated heartbeats until that date starts; Wedding Invitations do not display a heartbeat estimate.</p>
      <p>Gift messages, including default wording, are expressive content, not factual claims about a recipient, relationship or future outcome. The service does not promise emotional, relationship, health or other real-world results.</p>
      <h2>4. Payment, delivery and recovery</h2>
      <p>Cashfree processes UPI payments. We display a purchased page link after checking the matching order, template, amount, currency, captured UPI payment and refund status directly with Cashfree. Legacy Razorpay orders remain verifiable during the transition. Failed or unverified payments do not unlock a page. Before authorising payment, read and agree to the Terms and Refund Policy at checkout. Change-of-mind refunds are generally unavailable after successful digital delivery. This does not waive statutory rights or refunds for non-delivery, confirmed duplicate charges, unresolved material defects or other legally required cases. Delivery takes place on the website, not by automatic email or post. Read the <a href="/delivery">delivery instructions</a> before closing the payment page.</p>
      <p>Save your gift link. The website automatically checks saved checkout details when you return in the original browser; a saved Checkout signature is not required for this provider-side check. The encrypted gift token and order details must remain available in that browser. If both the gift link and the original browser's saved information are lost, we may be unable to reconstruct the gift. This limitation does not remove remedies for non-delivery or other rights under applicable law.</p>
      <h2>5. Sharing, privacy and acceptable use</h2>
      <p>Anyone holding the full link can open and forward a gift. There is no recipient login or per-link revocation. Do not use Scanora for unlawful, abusive, threatening, discriminatory, deceptive, non-consensual or rights-infringing material, or to expose sensitive personal information. Do not attempt to bypass payment, tamper with tokens or disrupt the service.</p>
      <p>You retain rights to your own content and permit us to process and display it only as needed to provide the service. Your purchase permits personal, lawful viewing and sharing of the gift; it does not transfer ownership of Scanora's software, branding or template assets.</p>
      <h2>6. Availability and service changes</h2>
      <p>Issued links have no fixed expiry, but no perpetual or uninterrupted hosting is promised. Online viewing requires internet access and a supported modern browser. Hosting outages, security-key loss/rotation or service closure can affect access.</p>
      <p>We may maintain or change the service. For material discontinuation we will give reasonable notice on the website where practicable and consider any remedies required by law. Changes to these terms apply prospectively; they do not retrospectively remove rights attached to existing purchases.</p>
      <h2>7. Cancellations, refunds and responsibility</h2>
      <p>Our <a href="/refunds">Cancellation &amp; Refund Policy</a> covers non-delivery, confirmed duplicate charges and unresolved defects. Personalisation does not remove statutory rights. We do not make a blanket exclusion of all refunds or all responsibility.</p>
      <p>To the extent permitted by law, we are not liable for indirect or consequential loss, and our aggregate contractual liability for an affected gift is limited to the amount paid for it. These limitations do not exclude refunds owed, fraud, wilful misconduct, gross negligence or any liability or consumer remedy that cannot lawfully be limited. Nothing here guarantees that the service is error-free or completely secure.</p>
      <h2>8. Governing law and grievances</h2>
      <p>Indian law governs these terms, subject to mandatory rights that apply to you. You remain free to approach a competent consumer forum, regulator or court; these terms do not require you to waive statutory remedies.</p>
      <p>For support, privacy concerns or grievances, contact Ram Vanumu using the details below. We aim to reply within 2 business days; complex cases may take longer and we will explain the next steps.</p>
      ${contact}`
  },
  "/refunds": {
    title: "A fair way to resolve problems.",
    label: "Cancellation &amp; Refund Policy",
    content: `<p class="policy-lead">We sell personalised digital gifts, not physical goods. This policy does not limit rights or remedies available under applicable consumer law.</p>
      <h2>Before you pay</h2>
      <p>Personalisation and previews are free. You can leave before paying without a Scanora cancellation charge. Before payment, checkout asks you to agree to the Terms and Refund Policy. Change-of-mind refunds are generally unavailable after successful digital delivery. This does not waive statutory rights or refunds for non-delivery, confirmed duplicate charges, unresolved material defects or other legally required cases. Closing a payment window does not guarantee a transaction was cancelled; check its status and do not pay repeatedly while a payment is pending.</p>
      <h2>When a refund is available</h2>
      <ul><li>A confirmed duplicate captured payment for the same intended purchase.</li>
      <li>A captured payment where we cannot deliver the purchased gift after reasonable recovery/troubleshooting.</li>
      <li>A material technical defect or a product materially different from what was represented that we cannot fix.</li>
      <li>Any other situation where a refund is required by applicable law.</li></ul>
      <p>We may first help you recover or correct the affected gift where appropriate. We will not require you to give up statutory rights as a condition of receiving a remedy.</p>
      <h2>After successful personalised delivery</h2>
      <p>We do not offer change-of-mind cancellations/refunds after a working personalised digital page has been delivered. Examples include a change in relationship, dislike of wording you approved, or spelling/date errors entered by you. Contact us anyway if there is a problem: this is not a blanket refusal of refunds for defects, misleading descriptions or other legally protected reasons.</p>
      <p>Loss of a link after delivery is not automatically evidence of non-delivery. We will check the available payment and recovery information and assess the issue fairly.</p>
      <h2>How to request help or a refund</h2>
      <p>Email <a href="mailto:scanora.gifts@gmail.com">scanora.gifts@gmail.com</a> with your order/payment ID, payment date, amount and a short description of the problem. Screenshots may help; hide sensitive financial information. Please contact us promptly so we can investigate. We do not impose an arbitrary short deadline that overrides statutory rights.</p>
      <p>Never send a UPI PIN, OTP, CVV, banking password or full card number. We do not ask for a payment to release a refund. Do not post a private gift or recovery token in a public complaint.</p>
      <h2>Response, initiation and bank credit</h2>
      <p>We aim to reply within 2 business days and initiate an approved refund within 5 business days of approval. Refunds are processed manually through the original payment provider to the original payment method; there is no automatic refund button on Scanora.</p>
      <p>Bank credit is separate from our initiation time. <a href="https://www.cashfree.com/docs/payments/quick-guide/refunds" rel="noopener noreferrer">Cashfree's published refund guidance</a> says UPI refunds can take up to 5 working days; actual timing varies by bank and provider. These are estimates, not guaranteed deadlines. We will provide available refund references and help investigate delays.</p>
      <p>Failed or pending-payment reversals are handled by your bank/payment provider and are not the same as a refund of a captured payment. If you were debited but no gift appeared, return to the website in the original browser for automatic verification or contact us before paying again.</p>
      <h2>No physical returns</h2>
      <p>There is nothing to courier or return. See <a href="/delivery">Digital Delivery</a> for how the gift is supplied and <a href="/contact">Contact</a> for grievance details. Business days exclude Saturdays, Sundays and public holidays in Andhra Pradesh, India.</p>`
  },
  "/delivery": {
    title: "Delivered digitally, shared by you.",
    label: "Shipping &amp; Digital Delivery",
    content: `<p class="policy-lead">No physical shipment, courier, delivery charge or postal tracking applies. Your purchase is delivered on the website.</p>
      <h2>How and when delivery happens</h2>
      <ol><li>Create and review your free preview.</li>
      <li>Accept the checkout terms and complete the displayed one-time payment through Cashfree.</li>
      <li>After automatically checking the saved order and matching UPI payment directly with Cashfree, the website displays your shareable page link.</li>
      <li>Save the complete link, then share it yourself using WhatsApp or another method. For a Wish or Christmas gift, you can also share its personalised image; include the link so it can be opened on the same phone.</li></ol>
      <p>Delivery is normally available immediately after successful verification, but payment confirmation, network issues or service outages may cause delays. We do not automatically send gifts by email, SMS or WhatsApp, and we do not schedule delivery to a recipient. Using the WhatsApp sharing option is your choice.</p>
      <h2>If payment succeeds but no gift appears</h2>
      <p>Stay on or return to the website in the same browser. Saved checkout details are checked automatically with Cashfree, even if the browser did not receive the final Checkout response. A verified payment restores the original gift link; an unpaid checkout can resume through the normal Pay button. Pending or unavailable verification does not start another checkout. If confirmation remains delayed or you were charged without receiving a link, contact support before paying again. Do not clear browser/site data until you have saved your gift link.</p>
      <p>If recovery fails, <a href="/contact">contact us</a> with the payment reference. We aim to reply within 2 business days. If a paid gift cannot be delivered or fixed, the <a href="/refunds">refund policy</a> applies.</p>
      <h2>Save your access</h2>
      <p>The gift is held in an encrypted shareable link, not a central gift database. Browser recovery information is saved locally, not in an account. If both the complete link and the original browser's recovery information are lost, we may be unable to recreate the gift.</p>
      <p>Anyone with the full link can view and forward it. There is no password or per-link revocation feature. Share only with intended recipients.</p>
      <h2>Access duration and compatibility</h2>
      <p>Issued links have no fixed expiry, but we do not promise lifetime hosting or uninterrupted availability. Internet access and a modern browser are required. Appearance and animation can vary across devices, and reduced-motion preferences are respected.</p>
      <p>Test the gift link before sharing it. Contact us if the link does not work.</p>`
  },
  "/contact": {
    title: "We're here to help.",
    label: "Contact &amp; Grievances",
    content: `<p class="policy-lead">For payment, delivery, refund, privacy or other concerns, contact the person who operates Scanora.</p>
      ${contact}
      <h2>Support and grievance contact</h2>
      <p>Ram Vanumu is also the contact for customer complaints and privacy grievances. Email is the preferred channel so there is a written record. We aim to reply within 2 business days; a reply is not a guarantee of resolution within that period.</p>
      <p>Business days exclude Saturdays, Sundays and public holidays in Andhra Pradesh, India. Approved refunds are initiated within 5 business days of approval; bank/provider credit takes additional time as explained in the <a href="/refunds">Refund Policy</a>.</p>
      <h2>What to include</h2>
      <ul><li>Your order/payment reference, amount and payment date, if relevant.</li>
      <li>A short description of the issue and the device/browser used.</li>
      <li>A screenshot with unnecessary personal or financial information hidden, if helpful.</li></ul>
      <p>Never send an OTP, CVV, UPI PIN, banking password or full card number. A full gift link grants access to the contents; only share it privately with support if necessary. Do not publish recovery tokens.</p>
      <h2>Quick answers</h2>
      <p>Paid but no gift? Return to the website in the original browser; saved payments are checked automatically. Contact us if your link still does not appear, before paying again. Need to know your rights? Read <a href="/refunds">Cancellation &amp; Refunds</a>, <a href="/delivery">Digital Delivery</a> and <a href="/privacy">Privacy</a>.</p>`
  }
};

function renderPage(route) {
  const page = pages[route];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#fcf7f5">
  <meta name="referrer" content="no-referrer">
  <title>${page.label.replaceAll("&amp;", "&")} | Scanora</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="/fonts.css">
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <a class="skip-link" href="#page-content">Skip to content</a>
  <header class="topbar"><a class="brand" href="/">scanora<span>little moments, lasting gifts</span></a><a class="top-link" href="/">Create a gift</a></header>
  <main class="policy-shell" id="page-content">
    <article class="policy-card">
      <p class="eyebrow">${page.label}</p>
      <h1>${page.title}</h1>
      <p class="policy-updated">Last updated: 5 December 2026 &middot; Version ${policyVersion}</p>
      ${page.content}
    </article>
  </main>
  <footer class="site-footer">
    <p class="footer-brand">scanora <span>Thoughtful gifts. Clear promises.</span></p>
    <nav aria-label="Business and policies">${links.map(([href, label]) => `<a href="${href}"${href === route ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
    <p>Operated by Ram Vanumu, India &middot; <a href="mailto:scanora.gifts@gmail.com">scanora.gifts@gmail.com</a></p>
  </footer>
</body>
</html>`;
}

module.exports = { policyVersion, pageRoutes: Object.keys(pages), renderPage };
