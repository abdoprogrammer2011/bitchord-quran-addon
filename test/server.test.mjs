import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { handleRequest, MANIFEST, matchesQuery, parseTrackId, durationSecondsFromMs } from '../src/server.mjs';

test('landing page is public and includes the installation URL', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  const body = await response.text();
  assert.match(body, /Tartil/);
  assert.match(body, /https:\/\/bitchord-quran\.vercel\.app\/manifest\.json/);
});

test('landing page provides English translations for every major section', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/'));
  const body = await response.text();
  for (const phrase of [
    'Skip to content',
    'The Holy Quran',
    'Installation steps',
    'Manifest fetches',
    'Service status',
    'The three most recent addon releases.',
    'Stronger BitChord protection',
    'One library, many recitations',
    'Audio quality and stream links',
    'Compatibility',
    'Official BitChord for PC',
    'Passed official BitChord verification',
    'Unverified browsers or clients',
    'Frequently asked questions',
    'Does the site collect personal data?',
    'Made by'
  ]) {
    assert.ok(body.includes(phrase), `Missing English translation: ${phrase}`);
  }
  assert.doesNotMatch(body, /verifiedInstalls|Verified clients|تثبيتات موثّقة|عملاء موثّقون/);
  assert.match(body, /setLanguage\(document\.documentElement\.lang === 'ar' \? 'en' : 'ar'\)/);
  assert.equal([...body.matchAll(/class="update-card"/g)].length, 3);
  assert.match(body, /v1\.10\.1/);
  assert.match(body, /v1\.10\.0/);
  assert.match(body, /v1\.9\.9/);
});

test('service status endpoint reports MP3Quran health and timing', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ data: { status: 'ok' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  try {
    const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/api/status'));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(requestedUrl, 'https://api.mp3quran.net/v4/health');
    const body = await response.json();
    assert.equal(body.mp3quran.status, 'operational');
    assert.equal(typeof body.mp3quran.latencyMs, 'number');
    assert.ok(Number.isFinite(Date.parse(body.checkedAt)));
    assert.ok(Number.isFinite(Date.parse(body.mp3quran.checkedAt)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('stats endpoint is public and privacy-safe', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/api/stats'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(typeof body.manifestFetches, 'number');
  assert.equal(typeof body.copyClicks, 'number');
  assert.equal('verifiedInstalls' in body, false);
  assert.ok(body.privacy);
});

test('copy endpoint is public and increments copy clicks', async () => {
  const before = await handleRequest(new Request('http://bitchord-quran.vercel.app/api/stats'))
    .then((response) => response.json());
  const response = await handleRequest(new Request(
    'http://bitchord-quran.vercel.app/api/stats/copy',
    { method: 'POST' }
  ));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.ok(body.copyClicks >= before.copyClicks);
});

test('combined surah and reciter queries match recitation data', () => {
  const recitation = {
    reciter: { name: 'محمود خليل الحصري', code: 'mahmoud-khalil-husary' },
    code: 'mahmoud-khalil-husary/r1',
    style: 'murattal',
    riwayahs: [{ name: 'حَفْص عَن عَاصِم', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  const surah = { name: 'الفلق', code: 'falaq' };
  assert.equal(matchesQuery(recitation, surah, 'سورة الفلق الشيخ محمود خليل الحصري'), true);
});

test('surah query does not match unrelated surahs', () => {
  const recitation = {
    reciter: { name: 'إبراهيم الأخضر', code: 'ibrahim-akhdar' },
    code: 'ibrahim-akhdar/r1',
    style: 'murattal',
    riwayahs: [{ name: 'حَفْص عَن عَاصِم', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  assert.equal(matchesQuery(recitation, { name: 'آل عمران', code: 'aal_imran' }, 'الفلق'), false);
  assert.equal(matchesQuery(recitation, { name: 'الفلق', code: 'falaq' }, 'الفلق'), true);
});

test('compound Arabic reciter names match despite missing spaces', () => {
  const recitation = {
    reciter: { name: 'عبدالباسط عبدالصمد', code: 'abdulbasit-abdulsamad' },
    code: 'abdulbasit-abdulsamad/r1',
    style: 'mujawwad',
    riwayahs: [{ name: 'حَفْص عَن عَاصِم', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  assert.equal(matchesQuery(
    recitation,
    { name: 'الناس', code: 'nas' },
    'سورة الناس الشيخ عبد الباسط عبد الصمد'
  ), true);
  assert.equal(matchesQuery(
    recitation,
    { name: 'الفاتحة', code: 'fatihah' },
    'سورة الناس الشيخ عبد الباسط عبد الصمد'
  ), false);
});

test('At-Tin English alias matches only At-Tin', () => {
  const recitation = {
    reciter: { name: 'Yasser Al-Dosari', code: 'yasser-dosari' },
    code: 'yasser-dosari/r1',
    style: 'murattal',
    riwayahs: [{ name: 'Hafs an Asim', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  assert.equal(matchesQuery(
    recitation,
    { number: 95, name: 'At-Tin', code: 'tin' },
    'attin'
  ), true);
  assert.equal(matchesQuery(
    recitation,
    { number: 95, name: 'At-Tin', code: 'tin' },
    'attin yasser al dosari'
  ), true);
  assert.equal(matchesQuery(
    recitation,
    { number: 27, name: 'An-Naml', code: 'naml' },
    'attin'
  ), false);
});

test('MP3Quran duration milliseconds become addon seconds', () => {
  assert.equal(durationSecondsFromMs(1000000), 1000);
  assert.equal(durationSecondsFromMs(65000), 65);
  assert.equal(durationSecondsFromMs(0), 0);
  assert.equal(durationSecondsFromMs(null), 0);
});

test('all Quran surah aliases cover the full catalogue', () => {
  const recitation = {
    reciter: { name: 'قارئ تجريبي', code: 'test-reciter' },
    code: 'test-reciter/r1',
    style: 'murattal',
    riwayahs: []
  };
  assert.equal(matchesQuery(recitation, { number: 1, name: 'الفاتحة', code: 'fatihah' }, 'الفاتحة'), true);
  assert.equal(matchesQuery(recitation, { number: 114, name: 'الناس', code: 'nas' }, 'an nas'), true);
  assert.equal(matchesQuery(recitation, { number: 112, name: 'الإخلاص', code: 'ikhlas' }, 'quran surat al ikhlas'), true);
  assert.equal(matchesQuery(recitation, { number: 114, name: 'الناس', code: 'nas' }, 'الفاتحه'), false);
});

test('Mishary combined surah and reciter query matches', () => {
  const recitation = {
    reciter: { name: 'مشاري العفاسي', code: 'mishary-alafasy' },
    code: 'mishary-alafasy/r1',
    style: 'murattal',
    riwayahs: [{ name: 'حَفْص عَن عَاصِم', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  assert.equal(matchesQuery(
    recitation,
    { name: 'يس', code: 'yasin' },
    'سورة يس مشاري راشد العفاسي'
  ), true);
});

test('common Arabic name parts do not match unrelated reciters', () => {
  const recitation = {
    reciter: { name: 'جمال شاكر عبدالله', code: 'jamal-abdullah' },
    code: 'jamal-abdullah/r1',
    style: 'murattal',
    riwayahs: [{ name: 'حَفْص عَن عَاصِم', code: 'hafs_an_asim', qiraah: 'asim' }]
  };
  assert.equal(matchesQuery(
    recitation,
    { name: 'الناس', code: 'nas' },
    'سورة الناس الشيخ عبد الباسط عبد الصمد'
  ), false);
});

test('Yasser Dosari alias excludes Ashri Omran', () => {
  const yasser = {
    reciter: { name: 'ياسر الدوسري', code: 'yasser-dosari' },
    code: 'yasser-dosari/r1'
  };
  const ashri = {
    reciter: { name: 'العشري عمران', code: 'ashri-omran' },
    code: 'ashri-omran/r1'
  };
  const surah = { number: 3, name: 'آل عمران', code: 'aal_imran' };
  const query = 'سورة ال عمران yasser al-dosari';
  assert.equal(matchesQuery(yasser, surah, query), true);
  assert.equal(matchesQuery(ashri, surah, query), false);
});

test('manifest is public and declares BitChord auth', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/manifest.json'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.version, '1.10.1');
  assert.equal(body.bitchordAuth, true);
  assert.deepEqual(body.resources, MANIFEST.resources);
  assert.deepEqual(body.settings[0].options, [
    { value: 'original', label: 'Original' },
    { value: 'mp3_64', label: 'MP3 64 kbps' },
    { value: 'opus_48', label: 'Opus 48 kbps' }
  ]);
});

test('search is rejected without BitChord headers', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/search?q=test'));
  assert.equal(response.status, 401);
  assert.match(response.headers.get('www-authenticate'), /^BitChord /);
  const body = await response.json();
  assert.equal(body.code, 'missing');
});

test('stream is rejected without BitChord headers', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/stream/anything'));
  assert.equal(response.status, 401);
  assert.match(response.headers.get('www-authenticate'), /^BitChord /);
});

test('malformed track ids are rejected by the stream parser', () => {
  assert.equal(parseTrackId('anything'), null);
  assert.equal(parseTrackId('recitation:115'), null);
});

test('forged credentials are rejected', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/search?q=test', {
    headers: {
      'x-bitchord-token': 'x.y.z',
      'x-bitchord-proof': 'v1.0.x'
    }
  }));
  assert.equal(response.status, 401);
});

test('legacy log auth mode cannot bypass BitChord verification', () => {
  const serverUrl = new URL('../src/server.mjs', import.meta.url).href;
  const probe = `
    import { handleRequest } from ${JSON.stringify(serverUrl)};
    const response = await handleRequest(new Request('https://bitchord-quran.vercel.app/not-a-route'));
    if (response.status !== 401) process.exitCode = 1;
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', probe], {
    encoding: 'utf8',
    env: { ...process.env, BITCHORD_AUTH_MODE: 'log' }
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
