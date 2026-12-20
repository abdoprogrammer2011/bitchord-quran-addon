import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  durationSecondsFromMs,
  fetchMp3Quran,
  fetchRecitationTimings,
  handleRequest,
  MANIFEST,
  matchesQuery,
  parseSearchQuery,
  parseTrackId,
  searchTracks,
  selectAudioTier,
  availableAudioTiers
} from '../src/server.mjs';
import { buildCollectionRows, resolveAudioUrl, toM3u8 } from '../scripts/export-playlists.mjs';

test('landing page is public and includes the installation URL', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/html/);
  const body = await response.text();
  assert.match(body, /Tartil/);
  assert.match(body, /https:\/\/bitchord-quran\.vercel\.app\/manifest\.json/);
});

test('landing page uses the Tartil palette, display type and responsive styles', async () => {
  const response = await handleRequest(new Request('http://bitchord-quran.vercel.app/'));
  const body = await response.text();
  assert.match(body, /--bg: #081a1c;/);
  assert.match(body, /--gold: #d9b45f;/);
  assert.match(body, /--display: "Reem Kufi"/);
  assert.match(body, /@media \(max-width: 640px\)/);
  assert.match(body, /@media \(prefers-reduced-motion: no-preference\)/);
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
    'Collections and export',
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
  assert.match(body, /v1\.10\.5/);
  assert.match(body, /v1\.10\.4/);
  assert.match(body, /v1\.10\.3/);
});

test('artwork fallback is public, escaped SVG and bounded', async () => {
  const response = await handleRequest(new Request(
    'https://bitchord-quran.vercel.app/artwork/mahmoud-husary%2Fr1%3A18?title=%3Cscript%3E&artist=Husary'
  ));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const body = await response.text();
  assert.match(body, /&lt;script&gt;/);
  assert.doesNotMatch(body, /<script>/);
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
  assert.ok(Number(response.headers.get('x-response-time').replace(/ms$/, '')) >= 0);
  assert.ok(['HIT', 'MISS'].includes(response.headers.get('x-cache')));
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

test('rare compilation labels do not block an exact surah and reciter match', () => {
  const recitation = {
    reciter: { name: 'عبد الباسط عبد الصمد', code: 'abdulbasit-abdulsamad' },
    code: 'abdulbasit-abdulsamad/r1',
    title: 'تلاوات نادرة',
    style: 'mujawwad'
  };
  assert.equal(matchesQuery(
    recitation,
    { number: 114, name: 'الناس', code: 'nas' },
    'سورة  الناس الشيخ عبد الباسط عبد الصمد — تلاوات نادرة'
  ), true);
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
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  const etag = response.headers.get('etag');
  assert.ok(etag);
  const body = await response.json();
  assert.equal(body.version, '1.10.5');
  assert.equal(body.bitchordAuth, true);
  assert.deepEqual(body.resources, MANIFEST.resources);
  assert.deepEqual(body.resources, ['search', 'stream', 'catalog']);
  assert.deepEqual(body.types, ['track', 'album', 'artist', 'playlist']);
  assert.deepEqual(body.settings[0].options, [
    { value: 'original', label: 'Original (best available)' },
    { value: 'mp3_64', label: 'MP3 64 kbps' },
    { value: 'opus_48', label: 'Opus 48 kbps' }
  ]);
  assert.equal(body.allowDownloads, true);
  const revalidated = await handleRequest(new Request(
    'http://bitchord-quran.vercel.app/manifest.json',
    { headers: { 'if-none-match': etag } }
  ));
  assert.equal(revalidated.status, 304);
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

test('collection endpoints reject requests without BitChord auth', async () => {
  for (const path of [
    '/catalog/root',
    '/album/reciter--r1--hafs--murattal',
    '/artist/reciter',
    '/playlist/juz%3A1',
    '/timings/reciter%2Fr1%3A1'
  ]) {
    const response = await handleRequest(new Request(`http://bitchord-quran.vercel.app${path}`));
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get('www-authenticate'), /^BitChord /, path);
  }
});

test('OPTIONS preflight works without authentication and allows BitChord headers', async () => {
  const response = await handleRequest(new Request('https://bitchord-quran.vercel.app/album/test', {
    method: 'OPTIONS',
    headers: { origin: 'https://example.test' }
  }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.match(response.headers.get('access-control-allow-headers'), /X-BitChord-Token/i);
});

test('malformed track ids are rejected by the stream parser', () => {
  assert.equal(parseTrackId('anything'), null);
  assert.equal(parseTrackId('recitation:115'), null);
  assert.equal(parseTrackId('%E0%A4%A'), null);
  assert.equal(parseTrackId('../../search:25'), null);
  assert.deepEqual(parseTrackId('mahmoud-husary%2Fr1%3A18'), {
    code: 'mahmoud-husary/r1',
    surah: 18
  });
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

test('timing proxy validates filters and forwards only supported MP3Quran options', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requestedUrls.push(url);
    return Response.json({
      data: { surah: 25, words: [] },
      meta: { catalogue_version: 80, locale: 'ar' }
    });
  };
  try {
    const response = await fetchRecitationTimings(new Request(
      'https://bitchord-quran.vercel.app/timings/fixture-reciter%2Fr9%3A25?level=word&ayah=3-5&from_ms=1000&to_ms=2000&view=positions&include=alignment,audio'
    ));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(requestedUrls.length, 1);
    assert.match(requestedUrls[0].pathname, /\/recitations\/fixture-reciter\/r9\/surahs\/25\/word-timings$/);
    assert.equal(requestedUrls[0].searchParams.get('include'), 'alignment,audio');
    assert.equal(requestedUrls[0].searchParams.get('ayah'), '3-5');

    const badRange = await fetchRecitationTimings(new Request(
      'https://bitchord-quran.vercel.app/timings/fixture-reciter%2Fr9%3A25?level=ayah&from_ms=3000&to_ms=1000'
    ));
    assert.equal(badRange.status, 400);
    const badInclude = await fetchRecitationTimings(new Request(
      'https://bitchord-quran.vercel.app/timings/fixture-reciter%2Fr9%3A25?level=ayah&include=audio'
    ));
    assert.equal(badInclude.status, 400);
    assert.equal(requestedUrls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('search normalization recognizes surah numbers, transliterations and reciters', () => {
  assert.equal(parseSearchQuery('surah 25').surahNumber, 25);
  assert.equal(parseSearchQuery('An-Naml').surahNumber, 27);
  assert.ok(parseSearchQuery('husary').reciterTerms.includes('husary'));
  assert.equal(parseSearchQuery('الجزء 18').juz, 18);
  assert.equal(parseSearchQuery('حزب 36').hizb, 36);
  assert.equal(parseSearchQuery('الثلث الثاني').thulth, 2);
});

test('MP3Quran search returns the four reported reciter and surah matches accurately', async () => {
  const originalFetch = globalThis.fetch;
  const surahs = [
    {
      number: 18,
      code: 'kahf',
      name: 'الكهف',
      ayah_count: 110,
      revelation: 'makki',
      juzs: { start: 15, end: 16 },
      hizbs: { start: 30, end: 31 }
    },
    {
      number: 25,
      code: 'furqan',
      name: 'الفرقان',
      ayah_count: 77,
      revelation: 'makki',
      juzs: { start: 18, end: 19 },
      hizbs: { start: 36, end: 37 }
    }
  ];
  const recitations = [
    ['saad-ghamdi/r1', 'سعد الغامدي', [25], 'murattal'],
    ['mahmoud-banna/r1', 'محمود علي البنا', [25], 'mujawwad'],
    ['abdulbasit-abdulsamad/r2', 'عبد الباسط عبد الصمد', [18], 'mujawwad'],
    ['mahmoud-husary/r1', 'محمود خليل الحصري', [18], 'murattal'],
    ['mahmoud-husary/r2', 'محمود خليل الحصري', [18], 'mujawwad']
  ].map(([code, name, coverage, style]) => ({
    code,
    reciter: { code: code.split('/')[0], name },
    coverage: { surahs: coverage },
    style,
    riwayahs: [{ name: 'حفص عن عاصم', code: 'hafs_an_asim', qiraah: 'asim' }],
    audio: { files: { original: `https://server7.mp3quran.net/${code}/025.mp3` } }
  }));
  recitations[0].audio = {
    base: 'https://server7.mp3quran.net/saad-ghamdi/',
    files: { original: '{surah:03d}.mp3' }
  };
  const durations = {
    'saad-ghamdi/r1:25': 1000000,
    'mahmoud-banna/r1:25': 1031000,
    'abdulbasit-abdulsamad/r2:18': 2393000,
    'mahmoud-husary/r1:18': 2869000,
    'mahmoud-husary/r2:18': 3000000
  };
  const fetchCount = new Map();
  let sharedSearchWrites = 0;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'redis.example') {
      const [command, key, value] = JSON.parse(options.body || '[]');
      if (command === 'GET') return Response.json({ result: null });
      if (command === 'SET' && key.includes(':search-v2:')) {
        sharedSearchWrites += 1;
        assert.ok(JSON.parse(value).value.tracks.length);
        return Response.json({ result: 'OK' });
      }
      if (command === 'SET') return Response.json({ result: 'OK' });
      throw new Error(`Unexpected Redis command: ${command}`);
    }
    fetchCount.set(url.pathname, (fetchCount.get(url.pathname) || 0) + 1);
    if (url.pathname === '/v4/surahs') {
      return new Response(JSON.stringify({ data: surahs, links: {} }), {
        headers: { etag: '"surahs-v1"' }
      });
    }
    if (url.pathname === '/v4/recitations') {
      return new Response(JSON.stringify({ data: recitations, links: {} }), {
        headers: { etag: '"recitations-v1"' }
      });
    }
    const match = /^\/v4\/recitations\/(.+)\/surahs\/(\d+)$/.exec(url.pathname);
    if (match) {
      const code = `${match[1]}:${match[2]}`;
      const duration = durations[code];
      return new Response(JSON.stringify({
        data: {
          duration_ms: duration,
          files: {
            original: {
              url: `https://server7.mp3quran.net/${code.replace('/', '/')}.mp3`,
              bitrate_kbps: code.startsWith('saad-ghamdi/') ? 96 : null,
              bytes: 1200,
              sha256: 'a'.repeat(64)
            },
            mp3_64: {
              url: `https://server7.mp3quran.net/${code.replace('/', '/')}-64.mp3`,
              bitrate_kbps: 64
            },
            opus_48: {
              url: `https://server7.mp3quran.net/${code.replace('/', '/')}.opus`,
              bitrate_kbps: 48
            }
          }
        }
      }), { headers: { etag: `"${code}"` } });
    }
    throw new Error(`Unexpected MP3Quran request: ${url.href}`);
  };

  try {
    const cases = [
      ['سورة الفرقان سعد الغامدي', 'saad-ghamdi/r1:25', 1000, 'LOW', 96],
      ['سورة الفرقان الشيخ محمود علي البنا', 'mahmoud-banna/r1:25', 1031, 'original', null],
      ['الكهف الشيخ عبدالباسط عبدالصمد', 'abdulbasit-abdulsamad/r2:18', 2393, 'original', null],
      ['سورة  الكهف الشيخ محمود خليل الحصري', 'mahmoud-husary/r1:18', 2869, 'original', null]
    ];
    for (const [query, expectedId, expectedDuration, expectedQuality, expectedBitrate] of cases) {
      const duration = query.includes('الحصري') ? '&durationSec=2871' : '';
      const response = await searchTracks(new Request(
        `https://bitchord-quran.vercel.app/search?q=${encodeURIComponent(query)}${duration}`
      ));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-cache'), 'MISS');
      assert.ok(Number(response.headers.get('x-response-time').replace(/ms$/, '')) >= 0);
      const body = await response.json();
      const { tracks } = body;
      assert.equal(tracks.length, 1, query);
      assert.equal(tracks[0].type, 'track');
      assert.equal(tracks[0].artistId, expectedId.split('/')[0]);
      assert.ok(tracks[0].albumId);
      assert.ok(Array.isArray(body.artists));
      assert.ok(Array.isArray(body.albums));
      assert.ok(Array.isArray(body.playlists));
      assert.deepEqual(tracks[0].availableQualities.map(({ tier }) => tier), [
        'original', 'mp3_64', 'opus_48'
      ]);
      assert.equal(tracks[0].sizeBytes, 1200);
      assert.equal(tracks[0].sha256, 'a'.repeat(64));
      assert.equal(tracks[0].id, expectedId);
      assert.equal(tracks[0].duration, expectedDuration);
      assert.equal(tracks[0].durationSec, expectedDuration);
      assert.equal(tracks[0].format, 'mp3');
      assert.equal(tracks[0].codec, 'mp3');
      assert.equal(tracks[0].mimeType, 'audio/mpeg');
      assert.equal(tracks[0].audioQuality, expectedQuality);
      assert.equal(tracks[0].bitrateKbps, expectedBitrate);
      assert.ok(tracks[0].artworkURL.includes('/artwork/'));
      if (expectedId === 'saad-ghamdi/r1:25') {
        assert.equal(tracks[0].streamURL, 'https://server7.mp3quran.net/saad-ghamdi/025.mp3');
      }
      assert.equal(typeof tracks[0].ayahCount, 'number');
      assert.equal(tracks[0].revelationType, 'makki');
    }
    const detailLookupsBeforeBroadSearch = [...fetchCount.entries()]
      .filter(([path]) => /\/v4\/recitations\/.+\/surahs\/\d+$/.test(path))
      .reduce((total, [, count]) => total + count, 0);
    const broadResponse = await searchTracks(new Request(
      'https://bitchord-quran.vercel.app/search?q=سورة%20الفرقان'
    ));
    assert.equal((await broadResponse.json()).tracks.length, 2);
    const detailLookupsAfterBroadSearch = [...fetchCount.entries()]
      .filter(([path]) => /\/v4\/recitations\/.+\/surahs\/\d+$/.test(path))
      .reduce((total, [, count]) => total + count, 0);
    assert.equal(detailLookupsAfterBroadSearch, detailLookupsBeforeBroadSearch);

    const normalizedHit = await searchTracks(new Request(
      `https://bitchord-quran.vercel.app/search?q=${encodeURIComponent('سورة الكهف الشيخ محمود خليل الحصري')}&durationSec=2871`
    ));
    assert.equal(normalizedHit.headers.get('x-cache'), 'HIT');
    assert.equal((await normalizedHit.json()).tracks[0].durationSec, 2869);

    const redisEnv = {
      UPSTASH_REDIS_REST_URL: 'https://redis.example',
      UPSTASH_REDIS_REST_TOKEN: 'test-token'
    };
    const sharedSearch = new Request(
      `https://bitchord-quran.vercel.app/search?q=${encodeURIComponent('سورة الفرقان سعد الغامدي تلاوات نادرة')}`
    );
    const sharedSearchMiss = await searchTracks(sharedSearch, redisEnv);
    assert.equal(sharedSearchMiss.headers.get('x-cache'), 'MISS');
    assert.equal((await sharedSearchMiss.json()).tracks[0].id, 'saad-ghamdi/r1:25');
    assert.equal(sharedSearchWrites, 1);
    assert.equal((await searchTracks(sharedSearch, redisEnv)).headers.get('x-cache'), 'HIT');

    const originalNow = Date.now;
    Date.now = () => originalNow() + 4 * 60 * 1000;
    try {
      const staleResponse = await searchTracks(new Request(
        `https://bitchord-quran.vercel.app/search?q=${encodeURIComponent('سورة الكهف الشيخ محمود خليل الحصري')}&durationSec=2871`
      ));
      assert.equal(staleResponse.headers.get('x-cache'), 'STALE');
      assert.equal((await staleResponse.json()).tracks[0].durationSec, 2869);
    } finally {
      Date.now = originalNow;
    }

    const cachedCatalogCalls = [...fetchCount.entries()]
      .filter(([path]) => path === '/v4/surahs' || path === '/v4/recitations');
    assert.deepEqual(cachedCatalogCalls.map(([, count]) => count), [1, 1]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('search follows MP3Quran cursor links instead of stopping at the first page', async () => {
  const originalFetch = globalThis.fetch;
  const requestedPages = [];
  const recitations = {
    'mahmoud-husary/r1': {
      code: 'mahmoud-husary/r1',
      reciter: { code: 'mahmoud-husary', name: 'محمود خليل الحصري' },
      coverage: { surahs: [27] },
      style: 'murattal',
      riwayahs: [{ name: 'حفص عن عاصم' }],
      audio: { files: { original: 'https://server13.mp3quran.net/husr/027.mp3' } }
    }
  };
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/v4/surahs') {
      return new Response(JSON.stringify({
        data: [{ number: 27, name: 'النمل', code: 'naml', ayah_count: 93, revelation: 'makki' }]
      }));
    }
    if (url.pathname === '/v4/recitations') {
      requestedPages.push(url.searchParams.get('cursor') || 'first');
      if (!url.searchParams.has('cursor')) {
        return new Response(JSON.stringify({
          data: [{
            code: 'other-reciter/r1',
            reciter: { code: 'other-reciter', name: 'قارئ آخر' },
            coverage: { surahs: [27] },
            audio: { files: { original: 'https://server.example/027.mp3' } }
          }],
          links: { next: '/v4/recitations?locale=en&cursor=second' }
        }));
      }
      return new Response(JSON.stringify({
        data: [recitations['mahmoud-husary/r1']],
        links: {}
      }));
    }
    if (url.pathname === '/v4/recitations/mahmoud-husary/r1/surahs/27') {
      return new Response(JSON.stringify({
        data: {
          duration_ms: 500000,
          files: { original: { url: 'https://server13.mp3quran.net/husr/027.mp3' } }
        }
      }));
    }
    throw new Error(`Unexpected MP3Quran request: ${url.href}`);
  };
  try {
    const response = await searchTracks(new Request(
      'https://bitchord-quran.vercel.app/search?q=husary&locale=en'
    ));
    const body = await response.json();
    assert.equal(body.tracks.length, 1);
    assert.equal(body.tracks[0].id, 'mahmoud-husary/r1:27');
    assert.deepEqual(requestedPages, ['first', 'second']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('quality selection never labels an MP3 as lossless and reports available tiers only', () => {
  const files = {
    original: {
      url: 'https://media.example/recitation.mp3',
      bitrate_kbps: 96,
      bytes: 1200,
      sha256: 'a'.repeat(64)
    },
    mp3_64: { url: 'https://media.example/recitation-64.mp3', bitrate_kbps: 64 },
    opus_48: { url: 'https://media.example/recitation.opus', bitrate_kbps: 48 }
  };
  assert.equal(selectAudioTier(files, 'HIGH').tier, 'original');
  assert.equal(selectAudioTier(files, 'HIGH').sizeBytes, 1200);
  assert.equal(selectAudioTier(files, 'HIGH').sha256, 'a'.repeat(64));
  assert.equal(selectAudioTier(files, 'LOW').tier, 'mp3_64');
  assert.equal(selectAudioTier(files, 'low_opus_48').tier, 'opus_48');
  assert.equal(selectAudioTier(files, 'opus_48').tier, 'opus_48');
  assert.equal(selectAudioTier(files, 'LOSSLESS'), null);
  assert.deepEqual(availableAudioTiers(files).map(({ tier }) => tier), [
    'original', 'mp3_64', 'opus_48'
  ]);
  assert.equal(selectAudioTier({
    opus_48: { url: 'https://media.example/unknown.opus' }
  }, 'opus_48').bitrateKbps, null);
  assert.equal(selectAudioTier({
    original: { url: 'https://media.example/recitation.flac' }
  }, 'LOSSLESS').format, 'flac');
});

test('exporter emits stable reciter/riwayah playlists and real HTTPS track URLs', () => {
  const recitations = [{
    code: 'reader/r1',
    reciter: { code: 'reader', name: 'قارئ القرآن' },
    riwayahs: [{ code: 'hafs', name: 'حفص عن عاصم' }],
    style: 'murattal',
    coverage: { surahs: [1, 2] },
    audio: {
      base: 'https://cdn.example.test/reader/',
      files: { original: { url: '{surah:03d}.mp3', bitrate_kbps: 128 } }
    }
  }];
  const surahs = [
    { number: 1, name: 'الفاتحة' },
    { number: 2, name: 'البقرة' }
  ];
  const collections = buildCollectionRows(recitations, surahs);
  assert.equal(collections.length, 1);
  assert.equal(collections[0].id, 'reader--r1--hafs--murattal');
  assert.equal(collections[0].tracks.length, 2);
  assert.equal(collections[0].tracks[0].streamURL, 'https://cdn.example.test/reader/001.mp3');
  assert.match(toM3u8(collections[0]), /#EXTM3U/);
  assert.match(toM3u8(collections[0]), /https:\/\/cdn\.example\.test\/reader\/001\.mp3/);
});

test('exporter resolves MP3Quran file templates without claiming non-existent tiers', () => {
  const recitation = {
    audio: {
      files: {
        base_url: 'https://cdn.example.test/quran',
        original: { url: '{surah:03d}.mp3' }
      }
    }
  };
  assert.equal(resolveAudioUrl(recitation, 25), 'https://cdn.example.test/quran/025.mp3');
  assert.equal(resolveAudioUrl({ audio: { files: {} } }, 25), null);
});

test('MP3Quran empty catalogue responses are not cached', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      data: calls === 1 ? [] : [{ code: 'test/r1' }]
    }), { headers: { etag: `"empty-${calls}"` } });
  };
  try {
    assert.deepEqual((await fetchMp3Quran('/recitations?cache_test=empty', 'en')).data, []);
    assert.equal((await fetchMp3Quran('/recitations?cache_test=empty', 'en')).data.length, 1);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('MP3Quran upstream requests abort at the configured deadline', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_input, { signal }) => new Promise((resolve, reject) => {
    const rejectOnAbort = () => reject(signal.reason);
    if (signal.aborted) rejectOnAbort();
    else signal.addEventListener('abort', rejectOnAbort, { once: true });
  });
  try {
    await assert.rejects(
      fetchMp3Quran('/reciters?cache_test=timeout', 'en', {}, { timeoutMs: 20 }),
      (error) => error.status === 504 && error.name === 'TimeoutError'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('MP3Quran catalogues write through to the configured Redis cache', async () => {
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  let redisGets = 0;
  let redisSets = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'redis.example') {
      const [command, , value] = JSON.parse(options.body);
      if (command === 'GET') {
        redisGets += 1;
        return Response.json({ result: null });
      }
      if (command === 'SET') {
        redisSets += 1;
        assert.ok(JSON.parse(value).staleUntil > Date.now());
        return Response.json({ result: 'OK' });
      }
      throw new Error(`Unexpected Redis command: ${command}`);
    }
    upstreamCalls += 1;
    return Response.json({ data: [{ code: 'redis-test/r1' }] }, {
      headers: { etag: '"redis-test"' }
    });
  };
  try {
    const env = {
      UPSTASH_REDIS_REST_URL: 'https://redis.example',
      UPSTASH_REDIS_REST_TOKEN: 'test-token'
    };
    const path = `/reciters?cache_test=${crypto.randomUUID()}`;
    assert.equal((await fetchMp3Quran(path, 'en', env)).data[0].code, 'redis-test/r1');
    assert.equal(upstreamCalls, 1);
    assert.equal(redisGets, 1);
    assert.equal(redisSets, 1);
    assert.equal((await fetchMp3Quran(path, 'en', env)).data[0].code, 'redis-test/r1');
    assert.equal(upstreamCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('MP3Quran cache revalidates with ETag and respects Retry-After', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let calls = 0;
  let matchedEtag = false;
  globalThis.fetch = async (_input, options) => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ data: [{ code: 'etag/r1' }] }), {
        headers: { etag: '"etag-v1"' }
      });
    }
    matchedEtag = options.headers['if-none-match'] === '"etag-v1"';
    return new Response(null, { status: 304 });
  };
  try {
    const start = originalNow();
    assert.equal((await fetchMp3Quran('/recitations?cache_test=etag', 'en', {})).data[0].code, 'etag/r1');
    Date.now = () => start + 16 * 60 * 1000;
    assert.equal((await fetchMp3Quran(
      '/recitations?cache_test=etag',
      'en',
      {},
      { forceRefresh: true }
    )).data[0].code, 'etag/r1');
    assert.equal(matchedEtag, true);
    assert.equal(calls, 2);
  } finally {
    Date.now = originalNow;
    globalThis.fetch = originalFetch;
  }

  for (const status of [429, 503]) {
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response('{}', { status, headers: { 'retry-after': '30' } });
    };
    try {
      const metrics = { upstreamMs: 0 };
      await assert.rejects(
        fetchMp3Quran(`/recitations?cache_test=retry-${status}`, 'en', {}, { metrics }),
        (error) => error.status === status && error.retryAfter === '30'
      );
      assert.equal(metrics.retryAfter, '30');
      await assert.rejects(
        fetchMp3Quran(`/recitations?cache_test=retry-${status}`, 'en'),
        (error) => error.status === status && error.retryAfter === '30'
      );
      assert.equal(attempts, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  }

  let staleCalls = 0;
  globalThis.fetch = async () => {
    staleCalls += 1;
    if (staleCalls === 1) {
      return Response.json({ data: [{ code: 'stale-positive/r1' }] }, {
        headers: { etag: '"stale-positive"' }
      });
    }
    return new Response('{}', { status: 503, headers: { 'retry-after': '30' } });
  };
  try {
    const path = `/recitations?cache_test=stale-positive-${crypto.randomUUID()}`;
    const cachedValue = await fetchMp3Quran(path, 'en', {});
    Date.now = () => originalNow() + 16 * 60 * 1000;
    await assert.rejects(
      fetchMp3Quran(path, 'en', {}, { forceRefresh: true }),
      (error) => error.status === 503 && error.retryAfter === '30'
    );
    assert.equal((await fetchMp3Quran(path, 'en', {})).data[0].code, cachedValue.data[0].code);
    assert.equal(staleCalls, 2);
  } finally {
    Date.now = originalNow;
    globalThis.fetch = originalFetch;
  }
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
