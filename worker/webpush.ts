// Phone and computer notifications (Web Push), sent straight from the server with the built-in WebCrypto:
// the message is encrypted for the one browser that subscribed (RFC 8291, "aes128gcm"), and the request is
// signed with Stavoz's own key (VAPID, RFC 8292) so the browser's push service knows who's sending.
// The key pair is made once by the chat's Durable Object and kept there (worker/support.ts).
import { enc } from "./shared";

export interface PushSubscriptionJSON {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** publicKey: the browser needs it to subscribe (base64url, 65 bytes); jwk: the private key, never sent out */
export interface VapidKeys {
  publicKey: string;
  jwk: JsonWebKey;
}

export const toB64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export async function makeVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  return { publicKey: toB64url(raw), jwk: (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey };
}

/** The "Authorization: vapid t=…, k=…" header for a push service */
export async function vapidHeader(endpoint: string, keys: VapidKeys, now = Date.now()) {
  const header = toB64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toB64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "mailto:hello@stavoz.app" })));
  const key = await crypto.subtle.importKey("jwk", keys.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${toB64url(signature)}, k=${keys.publicKey}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, key, bytes * 8));
}

/** The message, encrypted for one browser (RFC 8291): salt, record size, our public key, then the ciphertext */
export async function encryptPush(sub: PushSubscriptionJSON, payload: string, ours?: CryptoKeyPair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const theirRaw = fromB64url(sub.keys.p256dh);
  const auth = fromB64url(sub.keys.auth);
  const pair = ours ?? ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const ourRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const theirs = await crypto.subtle.importKey("raw", theirRaw as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs } as EcdhKeyDeriveParams, pair.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode("WebPush: info\0"), theirRaw, ourRaw), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, key, concat(enc.encode(payload), new Uint8Array([2])) as BufferSource));
  const head = new Uint8Array(21);
  head.set(salt, 0);
  new DataView(head.buffer).setUint32(16, 4096);
  head[20] = ourRaw.length;
  return concat(head, ourRaw, sealed);
}

/** Sends one notification; returns the push service's status (404 or 410: that browser unsubscribed) */
export async function sendPush(sub: PushSubscriptionJSON, payload: string, keys: VapidKeys) {
  const body = await encryptPush(sub, payload);
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidHeader(sub.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(2 * 86400),
      Urgency: "high",
    },
    body: body as BodyInit,
  });
  return res.status;
}
