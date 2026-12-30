/**
 * Zero-dependency Web Push (VAPID ES256) sender using standard Web Crypto API.
 * Compatible with Cloudflare Workers / Pages Functions and Node.js 22+.
 * Sends privacy-preserving tickle pushes (no PII/message plaintext sent to push relays).
 */

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string; // Base64URL uncompressed 65-byte P-256 public key
  privateKey: string; // Base64URL 32-byte P-256 private scalar (d)
  subject: string; // e.g., "mailto:official@koreancenter.net" or "https://portal.koreancenter.net"
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function extractEndpointOrigin(endpoint: string): string | null {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Builds a VAPID ES256 JWT for the push service origin.
 */
export async function createVapidJwt(
  audience: string,
  config: VapidConfig,
  ttlSeconds = 12 * 3600
): Promise<string> {
  const pubBytes = base64UrlToBytes(config.publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key format (expected 65-byte uncompressed P-256 point).');
  }
  const x = bytesToBase64Url(pubBytes.slice(1, 33));
  const y = bytesToBase64Url(pubBytes.slice(33, 65));

  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: config.privateKey,
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const encoder = new TextEncoder();
  const headerB64 = bytesToBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payloadB64 = bytesToBase64Url(
    encoder.encode(JSON.stringify({ aud: audience, exp, sub: config.subject }))
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(signingInput)
  );
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${signingInput}.${sigB64}`;
}

/**
 * Sends a privacy-preserving Web Push notification tickle to a single subscription.
 * Returns { ok, status, expired } where expired=true means the subscription (404/410) should be pruned.
 */
export async function sendWebPushTickle(
  subscription: PushSubscriptionRecord,
  config: VapidConfig
): Promise<{ ok: boolean; status: number; expired: boolean }> {
  const audience = extractEndpointOrigin(subscription.endpoint);
  if (!audience) return { ok: false, status: 400, expired: true };

  const jwt = await createVapidJwt(audience, config);
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      TTL: '86400',
      Urgency: 'high',
      Authorization: `vapid t=${jwt}, k=${config.publicKey}`,
      'Content-Length': '0',
    },
  });
  return {
    ok: res.ok,
    status: res.status,
    expired: res.status === 404 || res.status === 410,
  };
}
