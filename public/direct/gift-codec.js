"use strict";

(function () {
  const prefix = "s2.";
  const publicKeyMaterial = "scanora-static-gift-link-key-v2-2026";
  let keyPromise;

  function getKey() {
    if (!globalThis.crypto?.subtle) throw new Error("This browser cannot create a secure gift link. Please use an updated browser over HTTPS.");
    keyPromise ||= crypto.subtle.digest("SHA-256", new TextEncoder().encode(publicKeyMaterial))
      .then((hash) => crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]));
    return keyPromise;
  }
  function toBase64Url(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromBase64Url(value) {
    if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw new Error("This gift link is invalid.");
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  }
  async function encode(gift) {
    if (!["gift", "love", "wedding"].includes(gift.template)) throw new Error("Please choose Wish, Together or Invitation.");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cleartext = new TextEncoder().encode(JSON.stringify(gift));
    if (cleartext.length > 12000) throw new Error("Gift details are too long. Please shorten them.");
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await getKey(), cleartext));
    const token = new Uint8Array(iv.length + ciphertext.length);
    token.set(iv);
    token.set(ciphertext, iv.length);
    return prefix + toBase64Url(token);
  }
  async function decode(token) {
    if (token.startsWith("b1.")) throw new Error("Business cards are no longer available. Please choose Wish, Together or Invitation.");
    if (!token.startsWith(prefix)) throw new Error("This gift link uses a legacy format.");
    const bytes = fromBase64Url(token.slice(prefix.length));
    if (bytes.length < 29 || bytes.length > 16000) throw new Error("This gift link is invalid.");
    try {
      const cleartext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12) }, await getKey(), bytes.slice(12)
      );
      const gift = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(cleartext));
      return gift;
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error("This gift link is invalid or has been altered.");
      if (error instanceof TypeError) throw new Error("Please open this gift in an updated browser.");
      throw new Error("This gift link is invalid or has been altered.");
    }
  }
  function giftUrl(token) {
    return `${location.origin}/g#${encodeURIComponent(token)}`;
  }
  function mapUrl(place) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
  }

  window.ScanoraGiftCodec = Object.freeze({ prefix, encode, decode, giftUrl, mapUrl });
})();
