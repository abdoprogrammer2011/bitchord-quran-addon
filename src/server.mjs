import { createBitChordAuth } from '../bitchord-addon-auth.mjs';
import { landingHtml } from './landing.mjs';
import {
  getStats,
  recordCopyClick,
  recordManifestFetch
} from './stats.mjs';

export const MANIFEST = {
  id: 'com.holyquran.mp3quran',
  name: 'Holy Quran - MP3Quran',
  version: '1.10.1',
  resources: ['search', 'stream'],
  bitchordAuth: true,
  settings: [
    {
      key: 'quality',
      type: 'select',
      label: 'Audio Quality',
      options: [
        { value: 'original', label: 'Original' },
        { value: 'mp3_64', label: 'MP3 64 kbps' },
        { value: 'opus_48', label: 'Opus 48 kbps' }
      ],
      default: 'original'
    }
  ]
};

const MP3QURAN_API = 'https://api.mp3quran.net/v4';
const MP3QURAN_ORIGIN = 'https://api.mp3quran.net';
const catalogueCache = new Map();
const trackDurationCache = new Map();
const SERVICE_STATUS_CACHE_MS = 30_000;
let cachedMp3QuranStatus = null;
const authHosts = (process.env.BITCHORD_HOSTS || 'bitchord-quran.vercel.app')
  .split(',')
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);
const bitchord = createBitChordAuth({ hosts: authHosts });

function json(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...headers
    }
  });
}

function html(body) {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

function allowedApiUrl(url) {
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && parsed.origin === MP3QURAN_ORIGIN;
}

async function getMp3QuranStatus() {
  const now = Date.now();
  if (cachedMp3QuranStatus && now - cachedMp3QuranStatus.checkedAtMs < SERVICE_STATUS_CACHE_MS) {
    return cachedMp3QuranStatus.value;
  }

  const startedAt = Date.now();
  let status = 'unavailable';
  try {
    const url = `${MP3QURAN_API}/health`;
    if (!allowedApiUrl(url)) throw new Error('MP3Quran egress is not allowlisted');
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5000)
    });
    const body = await response.json();
    if (response.ok && body?.data?.status === 'ok') {
      status = 'operational';
    } else if (response.ok || response.status === 429 || response.status >= 500) {
      status = 'degraded';
    }
  } catch (error) {
    console.warn(JSON.stringify({
      event: 'service_health_check_failed',
      service: 'mp3quran',
      error: error.name || 'unknown'
    }));
  }

  const value = {
    status,
    latencyMs: Date.now() - startedAt,
    checkedAt: new Date().toISOString()
  };
  cachedMp3QuranStatus = { checkedAtMs: Date.now(), value };
  return value;
}

async function fetchMp3Quran(path, locale = 'ar', env = process.env) {
  const supportsLocale = /^\/(?:surahs|recitations|search)(?:\?.*)?$/.test(path);
  const separator = path.includes('?') ? '&' : '?';
  const url = supportsLocale
    ? `${MP3QURAN_API}${path}${separator}locale=${encodeURIComponent(locale)}`
    : `${MP3QURAN_API}${path}`;
  if (!allowedApiUrl(url)) throw new Error('MP3Quran egress is not allowlisted');

  const cacheKey = url;
  const cached = catalogueCache.get(cacheKey);
  const headers = { accept: 'application/json' };
  if (cached?.etag) headers['if-none-match'] = cached.etag;

  let response;
  try {
    response = await fetch(url, { headers });
  } catch (error) {
    if (cached) return cached.value;
    throw error;
  }

  if (response.status === 304 && cached) return cached.value;
  if (response.status === 429 || response.status === 503) {
    const retryAfter = response.headers.get('retry-after');
    const error = new Error(`MP3Quran API returned ${response.status}`);
    error.status = response.status;
    error.retryAfter = retryAfter;
    throw error;
  }
  if (!response.ok) throw new Error(`MP3Quran API returned ${response.status}`);

  const value = await response.json();
  const etag = response.headers.get('etag');
  catalogueCache.set(cacheKey, {
    value,
    etag,
    expiresAt: Date.now() + 15 * 60 * 1000
  });
  return value;
}

async function fetchCatalogue(locale = 'ar', env = process.env) {
  try {
    return await fetchMp3Quran('/surahs', locale, env);
  } catch (error) {
    if (locale !== 'en') return fetchMp3Quran('/surahs', 'en', env);
    throw error;
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
}

const queryStopWords = new Set([
  'a', 'al', 'el', 'the', 'sheikh', 'sheik',
  'surah', 'quran', 'surat', 'chapter', 'سوره', 'سورة', 'الشيخ', 'شيخ'
]);

function tokenMatches(token, haystack) {
  if (token.length < 2) return false;
  const normalized = normalizeText(haystack);
  if (!normalized) return false;
  if (normalized === token) return true;
  const hayTokens = normalized.split(/\s+/).filter(Boolean);
  return hayTokens.some((hayToken) => hayToken === token);
}

function compactText(value) {
  return normalizeText(value).replace(/\s/g, '');
}

function reciterTokenMatches(token, recitation) {
  const normalizedToken = compactText(token);
  if (normalizedToken.length < 4) return false;
  if (['عبد', 'محمد', 'الشيخ', 'شيخ', 'راشد', 'عبدالله'].includes(normalizedToken)) return false;
  const values = [
    recitation.reciter?.name,
    recitation.reciter?.code,
    recitation.code
  ];
  return values.some((value) => {
    const compact = compactText(value);
    return compact.includes(normalizedToken) || normalizedToken.includes(compact);
  });
}

function riwayahLabel(recitation) {
  const names = (recitation.riwayahs || []).map((item) => item.name).filter(Boolean);
  if (names.length) return names.join('، ');
  return recitation.qiraahs?.[0] || 'غير محدد';
}

function albumLabel(recitation) {
  const riwayah = riwayahLabel(recitation);
  const style = recitation.style ? String(recitation.style) : '';
  return [riwayah, style].filter(Boolean).join(' — ');
}

function decodeCursor(cursor) {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
    const value = Number(decoded);
    return Number.isInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function encodeCursor(offset) {
  return Buffer.from(String(offset), 'utf8').toString('base64url');
}

export function durationSecondsFromMs(durationMs) {
  const value = Number(durationMs);
  return Number.isFinite(value) && value > 0 ? Math.round(value / 1000) : 0;
}

async function hydrateTrackDurations(tracks, env) {
  const unique = tracks.slice(0, 50);
  await Promise.all(unique.map(async (track) => {
    if (trackDurationCache.has(track.id)) {
      track.duration = trackDurationCache.get(track.id);
      return;
    }
    const parsed = parseTrackId(track.id);
    if (!parsed) return;
    try {
      const document = await fetchMp3Quran(
        `/recitations/${parsed.code}/surahs/${parsed.surah}`,
        'ar',
        env
      );
      const durationSeconds = durationSecondsFromMs(document?.data?.duration_ms);
      if (durationSeconds > 0) {
        track.duration = durationSeconds;
        trackDurationCache.set(track.id, durationSeconds);
      }
    } catch (error) {
      if (error.status !== 404) {
        console.warn(JSON.stringify({
          event: 'duration_lookup_failed',
          trackId: track.id,
          status: error.status || null
        }));
      }
    }
  }));
}

const surahSearchAliases = new Map([
  [1, ['الفاتحة', 'fatihah', 'al fatihah']],
  [2, ['البقرة', 'baqarah', 'al baqarah']],
  [3, ['ال عمران', 'آل عمران', 'aal imran', 'al imran']],
  [4, ['النساء', 'nisa', 'an nisa']],
  [5, ['المائدة', 'maidah', 'al maidah']],
  [6, ['الانعام', 'الأنعام', 'anam', 'al anam']],
  [7, ['الأعراف', 'araf', 'al araf']],
  [8, ['الانفال', 'الأنفال', 'anfal', 'al anfala']],
  [9, ['التوبه', 'التوبة', 'tawbah', 'at tawbah']],
  [10, ['يونس', 'yunus']],
  [11, ['هود', 'hood', 'hud']],
  [12, ['يوسف', 'yusuf']],
  [13, ['الرعد', 'rad', 'ar rad']],
  [14, ['ابراهيم', 'إبراهيم', 'ibrahim']],
  [15, ['الحجر', 'hijr', 'al hijr']],
  [16, ['النحل', 'nahl', 'an nahl']],
  [17, ['الاسراء', 'الإسراء', 'isra', 'al isra']],
  [18, ['الكهف', 'kahf', 'al kahf']],
  [19, ['مريم', 'maryam']],
  [20, ['طه', 'taha']],
  [21, ['الانبياء', 'الأنبياء', 'anbiya', 'al anbiya']],
  [22, ['الحج', 'hajj', 'al hajj']],
  [23, ['المومنون', 'المؤمنون', 'muminun', 'al muminun']],
  [24, ['النور', 'nur', 'an nur']],
  [25, ['الفرقان', 'furqan', 'al furqan']],
  [26, ['الشعراء', 'shuara', 'ash shuara']],
  [27, ['النمل', 'naml', 'an naml']],
  [28, ['القصص', 'qasas', 'al qasas']],
  [29, ['العنكبوت', 'ankabut', 'al ankabut']],
  [30, ['الروم', 'rum', 'ar rum']],
  [31, ['لقمان', 'luqman', 'lokman']],
  [32, ['السجدة', 'sajdah', 'as sajdah']],
  [33, ['الاحزاب', 'الأحزاب', 'ahzab', 'al ahzab']],
  [34, ['سبا', 'سبأ', 'saba']],
  [35, ['فاطر', 'fatir']],
  [36, ['يس', 'yasin', 'yaseen']],
  [37, ['الصافات', 'safat', 'as safat']],
  [38, ['ص', 'sad']],
  [39, ['الزمر', 'zumar', 'az zumar']],
  [40, ['غافر', 'ghafir']],
  [41, ['فصلت', 'fusilat']],
  [42, ['الشوري', 'الشورى', 'shura', 'ash shura']],
  [43, ['الزخرف', 'zukhruf']],
  [44, ['الدخان', 'dukhan', 'ad dukhan']],
  [45, ['الجاثيه', 'الجاثية', 'jathiya', 'al jathiya']],
  [46, ['الأحقاف', 'ahqaf', 'al ahqaf']],
  [47, ['محمد', 'muhammad']],
  [48, ['الفتح', 'fath', 'al fath']],
  [49, ['الحجرات', 'hujurat', 'al hujurat']],
  [50, ['ق', 'qaf']],
  [51, ['الذاريات', 'dhariyat', 'adh dhariyat']],
  [52, ['الطور', 'tur', 'at tur']],
  [53, ['النجم', 'najm', 'an najm']],
  [54, ['القمر', 'qamar', 'al qamar']],
  [55, ['الرحمن', 'rahman', 'ar rahman']],
  [56, ['الواقعه', 'الواقعة', 'waqiah', 'al waqiah']],
  [57, ['الحديد', 'hadid', 'al hadid']],
  [58, ['المجادله', 'المجادلة', 'mujadilah', 'al mujadilah']],
  [59, ['الحشر', 'hashr', 'al hashra']],
  [60, ['الممتحنه', 'الممتحنة', 'mumtahanah']],
  [61, ['الصف', 'saff', 'as saff']],
  [62, ['الجمعه', 'الجمعة', 'jumuah', 'al jumuah']],
  [63, ['المنافقون', 'munafiqun', 'al munafiqun']],
  [64, ['التغابن', 'taghabun']],
  [65, ['الطلاق', 'talaq', 'at talaq']],
  [66, ['التحريم', 'tahrim', 'at tahrim']],
  [67, ['الملك', 'mulk', 'al mulk']],
  [68, ['القلم', 'qalam', 'al qalam']],
  [69, ['الحاقه', 'الحاقة', 'haqqah', 'al haqqah']],
  [70, ['المعارج', 'maarij']],
  [71, ['نوح', 'nuh', 'noah']],
  [72, ['الجن', 'jinn', 'al jinn']],
  [73, ['المزمل', 'muzammil']],
  [74, ['المدثر', 'mudathir']],
  [75, ['القيامه', 'القيامة', 'qiyamah']],
  [76, ['الانسان', 'الإنسان', 'insan', 'al insan']],
  [77, ['المرسلات', 'mursalat']],
  [78, ['النبأ', 'naba', 'an naba']],
  [79, ['النازعات', 'naziat', 'an naziat']],
  [80, ['عبس', 'abasa']],
  [81, ['التكوير', 'takwir']],
  [82, ['الانفطار', 'الإنفطار', 'infitar']],
  [83, ['المطففين', 'mutaffifin']],
  [84, ['الانشقاق', 'الإنشقاق', 'inshiqaq']],
  [85, ['البروج', 'buruj']],
  [86, ['الطارق', 'tariq', 'at tariq']],
  [87, ['الاعلى', 'الأعلى', 'ala', 'al ala']],
  [88, ['الغاشيه', 'الغاشية', 'ghashiyah']],
  [89, ['الفجر', 'fajr', 'al fajr']],
  [90, ['البلد', 'balad', 'al balad']],
  [91, ['الشمس', 'shams', 'ash shams']],
  [92, ['الليل', 'layl', 'al layl']],
  [93, ['الضحى', 'duha', 'ad duha']],
  [94, ['الشرح', 'sharh', 'ash sharh']],
  [95, ['التين', 'التين', 'attin', 'tin', 'at tin', 'at-tin']],
  [96, ['العلق', 'alaq', 'al alaq']],
  [97, ['القدر', 'qadr', 'al qadr']],
  [98, ['البينه', 'البينة', 'bayyinah', 'al bayyinah']],
  [99, ['الزلزله', 'الزلزلة', 'zalzalah']],
  [100, ['العاديات', 'adiyat', 'al adiyat']],
  [101, ['القارعه', 'القارعة', 'qariah', 'al qariah']],
  [102, ['التكاثر', 'takathur']],
  [103, ['العصر', 'asr', 'al asr']],
  [104, ['الهمزه', 'الهمزة', 'humazah']],
  [105, ['الفيل', 'fil', 'al fil']],
  [106, ['قريش', 'quraysh']],
  [107, ['الماعون', 'maun', 'al maun']],
  [108, ['الكوثر', 'kawthar', 'al kawthar']],
  [109, ['الكافرون', 'kafirun', 'al kafirun']],
  [110, ['النصر', 'nasr', 'an nasr']],
  [111, ['المسد', 'masad', 'al masad']],
  [112, ['الاخلاص', 'الإخلاص', 'ikhlas', 'al ikhlas']],
  [113, ['الفلق', 'falaq', 'al falaq']],
  [114, ['الناس', 'nas', 'an nas']]
]);

const reciterSearchAliases = new Map([
  ['yasseral-dosari', 'yasser-dosari'],
  ['yasseral dosari', 'yasser-dosari'],
  ['yasser aldosari', 'yasser-dosari'],
  ['yasser dosari', 'yasser-dosari'],
  ['misharyalafasy', 'mishary-alafasy'],
  ['mishary alafasy', 'mishary-alafasy'],
  ['mahmoudhusary', 'mahmoud-husary'],
  ['abdulbasitabdulsamad', 'abdulbasit-abdulsamad'],
]);

export function matchesQuery(recitation, surah, query) {
  if (!query) return true;
  const q = normalizeText(query);
  const compactQuery = compactText(query);
  for (const [alias, reciterCode] of reciterSearchAliases) {
    const compactAlias = compactText(alias);
    if (compactQuery.includes(compactAlias) &&
        recitation.reciter?.code !== reciterCode &&
        recitation.code !== reciterCode) {
      return false;
    }
  }
  const stopWords = new Set([...queryStopWords].map(normalizeText));
  const meaningful = q.split(/\s+/).filter((token) =>
    token.length >= 2 && !stopWords.has(token)
  );
  const haystacks = [
    recitation.reciter?.name,
    recitation.reciter?.code,
    recitation.code,
    recitation.style,
    surah?.name,
    surah?.code,
    ...(surahSearchAliases.get(surah?.number) || []),
    ...((recitation.riwayahs || []).flatMap((item) => [item.name, item.code, item.qiraah]))
  ];
  if (haystacks.some((value) => normalizeText(value).includes(q))) return true;
  if (meaningful.length === 0) return false;

  const surahQuery = ['sura', 'surah', 'chapter', 'سوره', 'سورة'].some((word) =>
    q.split(/\s+/).includes(normalizeText(word))
  );
  const surahMatch = [
    surah?.name,
    surah?.code,
    ...(surahSearchAliases.get(surah?.number) || [])
  ].some((value) =>
    tokenMatches(normalizeText(q), value) ||
    meaningful.some((token) => tokenMatches(token, value))
  );
  const reciterMatch = meaningful.some((token) =>
    reciterTokenMatches(token, recitation) ||
    [
      recitation.reciter?.name,
      recitation.reciter?.code,
      recitation.code
    ].some((value) => tokenMatches(token, value))
  );
  if (surahQuery) {
    const surahTokens = normalizeText(surah?.name).split(/\s+/).filter(Boolean);
    const extraTokens = meaningful.filter((token) => !surahTokens.includes(token));
    return surahMatch && (extraTokens.length === 0 || reciterMatch);
  }
  const surahAliasMatch = (surahSearchAliases.get(surah?.number) || [])
    .map(normalizeText)
    .some((alias) => meaningful.includes(alias));
  if (surahAliasMatch) return reciterMatch || meaningful.every((token) =>
    (surahSearchAliases.get(surah?.number) || []).map(normalizeText).includes(token)
  );
  if (surahMatch && reciterMatch) return true;
  if (surahMatch) return false;
  return reciterMatch;
}

export function parseTrackId(id) {
  const decoded = decodeURIComponent(String(id));
  const match = /^(.*):([0-9]{1,3})$/.exec(decoded);
  if (!match) return null;
  const surah = Number(match[2]);
  if (surah < 1 || surah > 114) return null;
  return { code: match[1], surah };
}

async function search(request, env) {
  const url = new URL(request.url);
  const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
  const query = (url.searchParams.get('q') || '').trim();
  const quality = url.searchParams.get('quality') || 'original';
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
  const all = url.searchParams.get('all') === 'true';
  const cursor = url.searchParams.get('cursor') || '';
  const offset = decodeCursor(cursor);

  let surahsDocument;
  let recitationsDocument;
  try {
    surahsDocument = await fetchCatalogue(locale, env);
  } catch (error) {
    if (locale !== 'en') surahsDocument = await fetchMp3Quran('/surahs', 'en', env);
    else throw error;
  }
  try {
    recitationsDocument = await fetchMp3Quran('/recitations', locale, env);
  } catch (error) {
    if (locale !== 'en') recitationsDocument = await fetchMp3Quran('/recitations', 'en', env);
    else throw error;
  }

  const surahs = Array.isArray(surahsDocument?.data) ? surahsDocument.data : [];
  const surahByNumber = new Map(surahs.map((surah) => [surah.number, surah]));
  const recitations = Array.isArray(recitationsDocument?.data) ? [...recitationsDocument.data] : [];
  if (query) {
    try {
      const searchQueries = [query];
      const arabicAliases = [
        ['مشاري', 'مشاري'],
        ['مشارى', 'مشاري'],
        ['الحصري', 'الحصري'],
        ['عبدالباسط', 'عبدالباسط'],
        ['عبد الباسط', 'عبدالباسط'],
        ['yasser', 'yasser al dosari'],
        ['dosari', 'yasser al dosari']
      ];
      for (const [needle, aliasQuery] of arabicAliases) {
        if (normalizeText(query).includes(normalizeText(needle)) &&
            !searchQueries.includes(aliasQuery)) {
          searchQueries.push(aliasQuery);
        }
      }
      const matchedReciters = [];
      for (const searchQuery of searchQueries) {
        const searchDocument = await fetchMp3Quran(
          `/search?q=${encodeURIComponent(searchQuery)}`,
          locale,
          env
        );
        for (const reciter of searchDocument?.data?.reciters || []) {
          if (reciter?.code &&
              !matchedReciters.some((item) => item.code === reciter.code)) {
            matchedReciters.push(reciter);
          }
        }
      }
      for (const reciter of matchedReciters) {
        if (!reciter?.code) continue;
        const filteredDocument = await fetchMp3Quran(
          `/recitations?reciter=${encodeURIComponent(reciter.code)}`,
          locale,
          env
        );
        for (const recitation of filteredDocument?.data || []) {
          if (!recitations.some((item) => item.code === recitation.code)) {
            recitations.push(recitation);
          }
        }
      }
    } catch (error) {
      console.warn('MP3Quran reciter search fallback failed:', error.message);
    }
  }
  const tracks = [];

  for (const recitation of recitations) {
    const coverage = recitation.coverage?.surahs || [];
    if (!coverage.length) continue;
    for (const surahNumber of coverage) {
      const surah = surahByNumber.get(surahNumber);
      if (!matchesQuery(recitation, surah, query)) continue;
      tracks.push({
        id: `${recitation.code}:${surahNumber}`,
        title: surah?.name || `Surah ${surahNumber}`,
        artist: recitation.reciter?.name || recitation.code,
        album: albumLabel(recitation),
        duration: 0,
        format: 'mp3',
        audioQuality: quality
      });
    }
  }

  const page = all ? tracks : tracks.slice(offset, offset + limit);
  await hydrateTrackDurations(page, env);
  const nextOffset = offset + page.length;
  const links = !all && nextOffset < tracks.length
    ? { next: `${url.pathname}?q=${encodeURIComponent(query)}&locale=${locale}&limit=${limit}&quality=${encodeURIComponent(quality)}&cursor=${encodeCursor(nextOffset)}` }
    : {};

  return json({ tracks: page, ...(Object.keys(links).length ? { links } : {}) });
}

function tierUrl(files, tier) {
  const entry = files?.[tier];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry.url === 'string') return entry.url;
  return null;
}

async function stream(request, env) {
  const url = new URL(request.url);
  const encodedId = url.pathname.slice(url.pathname.indexOf('/stream/') + '/stream/'.length);
  const parsed = parseTrackId(encodedId);
  if (!parsed) return json({ error: 'invalid_track_id' }, 404);

  const preferred = url.searchParams.get('quality');
  const manifestQuality = preferred || 'original';
  const tiers = manifestQuality === 'mp3_64'
    ? ['mp3_64', 'opus_48', 'original']
    : manifestQuality === 'opus_48'
      ? ['opus_48', 'mp3_64', 'original']
      : ['original', 'mp3_64', 'opus_48'];

  const upstreamPath = `/recitations/${parsed.code}/surahs/${parsed.surah}`;
  let document;
  try {
    document = await fetchMp3Quran(upstreamPath, 'ar', env);
  } catch (error) {
    if (error.status === 404) {
      return json({ error: 'not_found' }, 404);
    }
    if (error.status === 429 || error.status === 503) {
      return json(
        { error: 'upstream_unavailable', message: 'MP3Quran is temporarily unavailable' },
        error.status,
        error.retryAfter ? { 'retry-after': error.retryAfter } : {}
      );
    }
    throw error;
  }

  const data = document?.data;
  if (!data?.files) return json({ error: 'not_found' }, 404);

  let selectedTier = null;
  let audioUrl = null;
  for (const tier of tiers) {
    const candidate = tierUrl(data.files, tier);
    if (candidate) {
      selectedTier = tier;
      audioUrl = candidate;
      break;
    }
  }
  if (!audioUrl) return json({ error: 'not_found' }, 404);

  const entry = data.files[selectedTier];
  const bitrate = typeof entry === 'object' && Number.isFinite(entry.bitrate_kbps)
    ? entry.bitrate_kbps
    : selectedTier === 'opus_48' ? 48 : selectedTier === 'mp3_64' ? 64 : null;
  const format = selectedTier === 'opus_48' ? 'opus' : 'mp3';
  const container = selectedTier === 'opus_48' ? 'ogg' : 'mp3';

  return json({
    url: audioUrl,
    format,
    quality: selectedTier,
    codec: selectedTier === 'opus_48' ? 'opus' : 'mp3',
    container,
    manifest: 'none',
    encrypted: false,
    bitrate: bitrate ?? 0
  });
}

export async function handleRequest(request, env = process.env) {
  const url = new URL(request.url);
  const requestId = request.headers.get('x-vercel-id') ||
    request.headers.get('x-request-id') ||
    crypto.randomUUID();
  const startedAt = Date.now();
  console.log(JSON.stringify({
    event: 'addon_request',
    requestId,
    method: request.method,
    path: url.pathname,
    query: url.searchParams.get('q') || null
  }));

  if (url.pathname === '/') {
    return html(landingHtml());
  }

  if (url.pathname === '/api/stats' && request.method === 'GET') {
    const stats = await getStats(env);
    return json(
      {
        ...stats,
        privacy: {
          ipAndUa: 'Never stored raw'
        }
      },
      200,
      { 'cache-control': 'no-store' }
    );
  }

  if (url.pathname === '/api/status' && request.method === 'GET') {
    const mp3quran = await getMp3QuranStatus();
    return json(
      { checkedAt: mp3quran.checkedAt, mp3quran },
      200,
      { 'cache-control': 'no-store' }
    );
  }

  if (url.pathname === '/api/stats/copy' && request.method === 'POST') {
    await recordCopyClick(env);
    return json({ ok: true, copyClicks: (await getStats(env)).copyClicks }, 200, {
      'cache-control': 'no-store'
    });
  }

  if (url.pathname.endsWith('/manifest.json')) {
    await recordManifestFetch(request, env);
    const response = json(MANIFEST);
    console.log(JSON.stringify({
      event: 'addon_response',
      requestId,
      path: url.pathname,
      status: response.status
    }));
    return response;
  }

  const authResult = await bitchord.verifyRequest(request);
  if (!authResult.ok) {
    const rejection = bitchord.rejection(authResult);
    const denied = new Response(rejection.body, {
      status: rejection.status,
      headers: rejection.headers
    });
    const resultHeader = denied.headers.get('www-authenticate') || '';
    const codeMatch = /error="([^"]+)"/.exec(resultHeader);
    console.warn(JSON.stringify({
      event: 'bitchord_rejection',
      requestId,
      path: url.pathname,
      status: denied.status,
      code: codeMatch?.[1] || 'unknown'
    }));
    return denied;
  }

  if (url.pathname === '/search') {
    try {
      const response = await search(request, env);
      const body = await response.clone().json();
      console.log(JSON.stringify({
        event: 'addon_search',
        requestId,
        status: response.status,
        query: url.searchParams.get('q') || '',
        resultCount: Array.isArray(body.tracks) ? body.tracks.length : 0,
        elapsedMs: Date.now() - startedAt
      }));
      return response;
    } catch (error) {
      if (error.status === 429 || error.status === 503) {
        return json(
          { error: 'upstream_unavailable', message: 'MP3Quran is temporarily unavailable' },
          error.status,
          error.retryAfter ? { 'retry-after': error.retryAfter } : {}
        );
      }
      console.error(error);
      return json({ error: 'upstream_error' }, 502);
    }
  }

  if (url.pathname.startsWith('/stream/')) {
    const response = await stream(request, env);
    const body = await response.clone().json();
    console.log(JSON.stringify({
      event: 'addon_stream',
      requestId,
      status: response.status,
      trackId: url.pathname.slice('/stream/'.length),
      quality: body.quality || null,
      elapsedMs: Date.now() - startedAt
    }));
    return response;
  }
  return json({ error: 'not_found' }, 404);
}
