import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest, MANIFEST } from '../src/server.mjs';

test('manifest is public and declares BitChord auth', async () => {
  process.env.BITCHORD_AUTH_MODE = 'enforce';
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/manifest.json'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.bitchordAuth, true);
  assert.deepEqual(body.resources, MANIFEST.resources);
  assert.deepEqual(body.settings[0].options, [
    { value: 'original', label: 'Original' },
    { value: 'mp3_64', label: 'MP3 64 kbps' },
    { value: 'opus_48', label: 'Opus 48 kbps' }
  ]);
});

test('search is rejected without BitChord headers', async () => {
  process.env.BITCHORD_AUTH_MODE = 'enforce';
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/search?q=test'));
  assert.equal(response.status, 401);
  assert.match(response.headers.get('www-authenticate'), /^BitChord /);
  const body = await response.json();
  assert.equal(body.code, 'missing');
});

test('stream is rejected without BitChord headers', async () => {
  process.env.BITCHORD_AUTH_MODE = 'enforce';
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/stream/anything'));
  assert.equal(response.status, 401);
  assert.match(response.headers.get('www-authenticate'), /^BitChord /);
});

test('forged credentials are rejected', async () => {
  process.env.BITCHORD_AUTH_MODE = 'enforce';
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/search?q=test', {
    headers: {
      'x-bitchord-token': 'x.y.z',
      'x-bitchord-proof': 'v1.0.x'
    }
  }));
  assert.equal(response.status, 401);
});
