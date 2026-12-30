import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  createVapidJwt,
  extractEndpointOrigin,
} from './webPush';

test('extractEndpointOrigin accepts https push endpoints and rejects http/invalid', () => {
  assert.equal(
    extractEndpointOrigin('https://fcm.googleapis.com/fcm/send/abc123'),
    'https://fcm.googleapis.com'
  );
  assert.equal(extractEndpointOrigin('http://insecure.example.com/push'), null);
  assert.equal(extractEndpointOrigin('not-a-url'), null);
});

test('createVapidJwt signs a valid 3-part ES256 JWT with Web Crypto P-256 keypair', async () => {
  const kp = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const xBytes = base64UrlToBytes(jwk.x!);
  const yBytes = base64UrlToBytes(jwk.y!);
  const uncompressed = new Uint8Array(65);
  uncompressed[0] = 0x04;
  uncompressed.set(xBytes, 1);
  uncompressed.set(yBytes, 33);

  const jwt = await createVapidJwt('https://fcm.googleapis.com', {
    publicKey: bytesToBase64Url(uncompressed),
    privateKey: jwk.d!,
    subject: 'https://portal.koreancenter.net',
  });

  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1]))) as {
    aud: string;
    sub: string;
    exp: number;
  };
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.sub, 'https://portal.koreancenter.net');
  assert.ok(payload.exp > Math.floor(Date.now() / 1000));
});
