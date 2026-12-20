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
  version: '1.10.2',
  resources: ['search', 'stream'],
  bitchordAuth: true,
  settings: [
    {
      key: 'quality',
      type: 'select',
      label: 'Audio Quality',
      options: [
        { value: 'high_original', label: 'Original (MP3 bitrate varies)' },
        { value: 'low_mp3_64', label: 'MP3 64 kbps' },
        { value: 'low_opus_48', label: 'Opus 48 kbps' },
        { value: 'lossless', label: 'Lossless (FLAC only, when available)' }
      ],
      default: 'high_original'
    }
  ],
  allowDownloads: true
};

const MP3QURAN_API = 'https://api.mp3quran.net/v4';
const MP3QURAN_ORIGIN = 'https://api.mp3quran.net';
const catalogueCache = new Map();
const upstreamCooldowns = new Map();
const CATALOGUE_CACHE_MS = 15 * 60 * 1000;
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

let manifestEtag;

async function getManifestEtag() {
  if (manifestEtag) return manifestEtag;
  const body = JSON.stringify(MANIFEST);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  manifestEtag = `"${Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')}"`;
  return manifestEtag;
}

function matchesEtag(header, etag) {
  return String(header || '').split(',').some((value) => {
    const candidate = value.trim();
    return candidate === '*' || candidate === etag || candidate.replace(/^W\//, '') === etag;
  });
}

function hasUsefulData(data) {
  if (Array.isArray(data)) return data.length > 0;
  if (!data || typeof data !== 'object') return false;
  const arrays = Object.values(data).filter(Array.isArray);
  return arrays.length ? arrays.some((items) => items.length > 0) : Object.keys(data).length > 0;
}

export async function handleManifestRequest(request, env = process.env) {
  await recordManifestFetch(request, env);
  const etag = await getManifestEtag();
  const headers = {
    'content-type': 'application/json',
    'cache-control': 'public, max-age=0, must-revalidate',
    etag
  };
  if (matchesEtag(request.headers.get('if-none-match'), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(JSON.stringify(MANIFEST), { status: 200, headers });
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

export async function fetchMp3Quran(path, locale = 'ar', env = process.env) {
  const isAbsolute = /^https:\/\//i.test(path);
  const normalizedPath = isAbsolute || path.startsWith('/v4/')
    ? path
    : `${MP3QURAN_API}${path.startsWith('/') ? path : `/${path}`}`;
  const parsedUrl = new URL(normalizedPath, MP3QURAN_ORIGIN);
  const endpoint = parsedUrl.pathname.slice('/v4'.length);
  if (
    !allowedApiUrl(parsedUrl.href) ||
    !parsedUrl.pathname.startsWith('/v4/') ||
    !/^\/(?:surahs|recitations|reciters|search|health|qiraahs|riwayahs)(?:\/[a-z0-9._~-]+)*$/i.test(endpoint)
  ) {
    throw new Error('MP3Quran egress is not allowlisted');
  }
  if (/^\/(?:surahs|recitations|reciters|search)$/.test(endpoint) &&
      !parsedUrl.searchParams.has('locale')) {
    parsedUrl.searchParams.set('locale', locale);
  }

  const url = parsedUrl.href;
  const cacheKey = url;
  const cached = catalogueCache.get(cacheKey);
  const now = Date.now();
  const cooldown = upstreamCooldowns.get(cacheKey);
  if (cooldown && cooldown.until > now) {
    if (cached && cached.expiresAt > now) return cached.value;
    const error = new Error(`MP3Quran API returned ${cooldown.status}`);
    error.status = cooldown.status;
    error.retryAfter = String(Math.max(1, Math.ceil((cooldown.until - now) / 1000)));
    throw error;
  }
  if (cached && cached.expiresAt > now) return cached.value;

  const headers = { accept: 'application/json' };
  if (cached?.etag) headers['if-none-match'] = cached.etag;
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 429 || response.status === 503) {
    const retryAfter = response.headers.get('retry-after') || '1';
    const retryAt = /^\d+(?:\.\d+)?$/.test(retryAfter)
      ? now + Math.max(0, Number(retryAfter) * 1000)
      : Date.parse(retryAfter);
    upstreamCooldowns.set(cacheKey, {
      status: response.status,
      until: Number.isFinite(retryAt) ? Math.max(now, retryAt) : now + 1000
    });
    const error = new Error(`MP3Quran API returned ${response.status}`);
    error.status = response.status;
    error.retryAfter = retryAfter;
    throw error;
  }
  if (response.status === 304 && cached) {
    cached.expiresAt = Date.now() + CATALOGUE_CACHE_MS;
    upstreamCooldowns.delete(cacheKey);
    return cached.value;
  }
  if (!response.ok) {
    const error = new Error(`MP3Quran API returned ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const value = await response.json();
  if (!hasUsefulData(value?.data)) {
    catalogueCache.delete(cacheKey);
    upstreamCooldowns.delete(cacheKey);
    return value;
  }
  catalogueCache.set(cacheKey, {
    value,
    etag: response.headers.get('etag'),
    expiresAt: Date.now() + CATALOGUE_CACHE_MS
  });
  upstreamCooldowns.delete(cacheKey);
  return value;
}

async function fetchAllPages(path, locale, env) {
  const items = [];
  const seenPages = new Set();
  let firstDocument = null;
  let next = path;
  for (let page = 0; next && page < 50; page += 1) {
    const isAbsolute = /^https:\/\//i.test(next);
    const normalizedPath = isAbsolute || next.startsWith('/v4/')
      ? next
      : `${MP3QURAN_API}${next.startsWith('/') ? next : `/${next}`}`;
    const pageUrl = new URL(normalizedPath, MP3QURAN_ORIGIN).href;
    if (seenPages.has(pageUrl)) throw new Error('MP3Quran pagination loop detected');
    seenPages.add(pageUrl);
    const document = await fetchMp3Quran(next, locale, env);
    if (!firstDocument) firstDocument = document;
    if (Array.isArray(document?.data)) items.push(...document.data);
    next = document?.links?.next || null;
  }
  if (next) throw new Error('MP3Quran pagination exceeded the page limit');
  const unique = new Map();
  for (const item of items) {
    const key = item?.code ?? item?.number ?? JSON.stringify(item);
    if (!unique.has(key)) unique.set(key, item);
  }
  return { ...(firstDocument || {}), data: [...unique.values()], links: {} };
}

async function fetchCatalogue(path, locale = 'ar', env = process.env) {
  try {
    const document = await fetchAllPages(path, locale, env);
    if (document.data.length || locale === 'en') return document;
    return fetchAllPages(path, 'en', env);
  } catch (error) {
    if (locale !== 'en' && error.status !== 429 && error.status !== 503) {
      return fetchAllPages(path, 'en', env);
    }
    throw error;
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئي]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const queryStopWords = new Set([
  'a', 'al', 'el', 'an', 'as', 'at', 'ad', 'ar', 'az', 'the', 'sheikh',
  'shaikh', 'sheik', 'qari', 'quran', 'surah', 'sura', 'surat', 'chapter',
  'reciter', 'الشيخ', 'شيخ', 'فضيله',
  'القارئ', 'القاري', 'سوره', 'سورة', 'القران', 'قران'
]);

function compactText(value) {
  return normalizeText(value).replace(/\s/g, '');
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
    if (!cursor || cursor.length > 64) return 0;
    const base64 = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const value = Number(decoded);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function encodeCursor(offset) {
  return btoa(String(offset)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function durationSecondsFromMs(durationMs) {
  const value = Number(durationMs);
  return Number.isFinite(value) && value > 0 ? Math.round(value / 1000) : 0;
}

function tierUrl(files, tier) {
  const entry = files?.[tier];
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry.url === 'string') return entry.url;
  return null;
}

function audioFormat(tier, entry, url) {
  const mimeType = String(entry?.mime_type || entry?.mimeType || '').toLowerCase();
  const declared = String(entry?.format || entry?.codec || '').toLowerCase();
  const path = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return String(url || '').split('?')[0].toLowerCase();
    }
  })();
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  const hint = declared || mimeType;
  if (hint.includes('flac') || extension === 'flac') return 'flac';
  if (hint.includes('opus') || extension === 'opus') return 'opus';
  if (hint.includes('ogg') || extension === 'ogg') return 'opus';
  if (hint.includes('mpeg') || hint.includes('mp3') || extension === 'mp3') return 'mp3';
  if (hint.includes('aac') || extension === 'aac') return 'aac';
  if (hint.includes('mp4') || extension === 'm4a' || extension === 'mp4') return 'm4a';
  if (tier === 'opus_48') return 'opus';
  if (tier === 'mp3_64') return 'mp3';
  return null;
}

function mimeTypeFor(format, entry) {
  const declared = entry?.mime_type || entry?.mimeType;
  if (typeof declared === 'string' && declared.startsWith('audio/')) return declared;
  return {
    flac: 'audio/flac',
    opus: 'audio/ogg',
    mp3: 'audio/mpeg',
    aac: 'audio/aac',
    m4a: 'audio/mp4'
  }[format] || null;
}

function bitrateKbps(entry, tier) {
  const kbps = Number(entry?.bitrate_kbps ?? entry?.bitrateKbps);
  if (Number.isFinite(kbps) && kbps > 0) return kbps;
  const raw = Number(entry?.bitrate);
  if (Number.isFinite(raw) && raw > 0) return raw > 3000 ? raw / 1000 : raw;
  if (tier === 'mp3_64') return 64;
  if (tier === 'opus_48') return 48;
  return null;
}

function qualityOrder(preference) {
  const normalized = String(preference || 'original').toLowerCase();
  if (['lossless', 'flac'].includes(normalized)) return ['original', 'mp3_64', 'opus_48'];
  if (normalized === 'mp3_64' || normalized === 'low' || normalized === 'low_mp3_64') {
    return ['mp3_64', 'opus_48', 'original'];
  }
  if (normalized === 'opus_48' || normalized === 'low_opus_48') {
    return ['opus_48', 'mp3_64', 'original'];
  }
  return ['original', 'mp3_64', 'opus_48'];
}

export function selectAudioTier(files, preference = 'original') {
  const losslessRequested = ['lossless', 'flac'].includes(String(preference || '').toLowerCase());
  for (const tier of qualityOrder(preference)) {
    const url = tierUrl(files, tier);
    if (!url) continue;
    const entry = files[tier];
    const format = audioFormat(tier, entry, url);
    if (losslessRequested && format !== 'flac') continue;
    return {
      tier,
      url,
      format: format || tier,
      codec: format,
      mimeType: mimeTypeFor(format, entry),
      bitrateKbps: bitrateKbps(entry, tier),
      entry
    };
  }
  return null;
}

function audioQuality(selection) {
  if (selection.format === 'flac') return 'LOSSLESS';
  if (selection.tier === 'mp3_64' || selection.tier === 'opus_48') return 'LOW';
  if (selection.bitrateKbps === null) return selection.tier;
  return selection.bitrateKbps >= 192 ? 'HIGH' : 'LOW';
}

function artworkUrl(origin, recitation, surah) {
  const id = encodeURIComponent(`${recitation.code}:${surah.number}`);
  const params = new URLSearchParams({
    title: surah.name || `Surah ${surah.number}`,
    artist: recitation.reciter?.name || recitation.code
  });
  return `${origin}/artwork/${id}?${params}`;
}

function escapeXml(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  })[character]);
}

function artworkResponse(request) {
  const url = new URL(request.url);
  let id;
  try {
    id = decodeURIComponent(url.pathname.slice('/artwork/'.length));
  } catch {
    return new Response('Not found', { status: 404 });
  }
  if (!parseTrackId(id)) return new Response('Not found', { status: 404 });
  const title = escapeXml((url.searchParams.get('title') || 'Holy Quran').slice(0, 80));
  const artist = escapeXml((url.searchParams.get('artist') || 'Tartil').slice(0, 80));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><rect width="640" height="640" rx="48" fill="#111827"/><circle cx="320" cy="254" r="152" fill="#152d28" stroke="#bfa76a" stroke-width="2"/><path d="M225 190h190v136H225z" fill="none" stroke="#d7c58c" stroke-width="8"/><path d="M250 220h140M250 250h140M250 280h100" stroke="#d7c58c" stroke-width="7" stroke-linecap="round"/><text x="320" y="470" fill="#f3ead1" font-size="32" text-anchor="middle" font-family="serif">${title}</text><text x="320" y="520" fill="#b9c3d0" font-size="23" text-anchor="middle" font-family="sans-serif">${artist}</text></svg>`;
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'public, max-age=86400'
    }
  });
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

const reciterAliasesByCode = new Map([
  ['mahmoud-husary', ['الحصري', 'محمود خليل الحصري', 'husary', 'hussary', 'hussari']],
  ['abdulbasit-abdulsamad', ['عبد الباسط عبد الصمد', 'عبدالباسط', 'abdul basit', 'abdulbasit', 'abdulbaset']],
  ['mahmoud-banna', ['محمود علي البنا', 'محمود البنا', 'mahmoud ali al banna', 'mahmoud banna', 'el banna']],
  ['saad-ghamdi', ['سعد الغامدي', 'saad al ghamdi', 'saad ghamdi']],
  ['mishary-alafasy', ['مشاري راشد العفاسي', 'مشاري العفاسي', 'mishary', 'alafasy', 'al afasy']],
  ['yasser-dosari', ['ياسر الدوسري', 'yasser al dosari', 'yasser dosari', 'yasser aldosari']]
]);

const styleAliases = [
  { value: 'murattal', aliases: ['murattal', 'murattil', 'مرتل', 'ترتيل'] },
  { value: 'mujawwad', aliases: ['mujawwad', 'mujawad', 'tajweed', 'مجود', 'تجويد'] },
  { value: 'tadabbur', aliases: ['tadabbur', 'تدبر'] },
  { value: 'hazin', aliases: ['hazin', 'sad', 'حزين'] }
];

const riwayahAliases = [
  { value: 'hafs', aliases: ['hafs', 'hafs an asim', 'حفص', 'حفص عن عاصم'] },
  { value: 'warsh', aliases: ['warsh', 'ورش'] },
  { value: 'qaloon', aliases: ['qaloon', 'qalun', 'قالون'] },
  { value: 'shuba', aliases: ['shuba', 'shu bah', 'شعبة'] },
  { value: 'duri', aliases: ['duri', 'الدوري', 'دوري'] }
];

function containsPhrase(text, phrase) {
  const normalizedText = ` ${normalizeText(text)} `;
  const normalizedPhrase = normalizeText(phrase);
  return normalizedPhrase.length <= 2
    ? normalizedText.includes(` ${normalizedPhrase} `)
    : normalizedText.includes(` ${normalizedPhrase} `);
}

function findSurahNumber(query) {
  const normalized = normalizeText(query);
  const explicit = /(?:surah|sura|surat|chapter|سوره|سورة)\s*([0-9]{1,3})/.exec(normalized);
  if (explicit) {
    const number = Number(explicit[1]);
    return number >= 1 && number <= 114 ? number : null;
  }
  let best = null;
  for (const [number, aliases] of surahSearchAliases) {
    for (const alias of aliases) {
      if (containsPhrase(normalized, alias) &&
          (!best || normalizeText(alias).length > best.length)) {
        best = { number, length: normalizeText(alias).length };
      }
    }
  }
  return best?.number ?? null;
}

function parseSectionQuery(normalized) {
  const juz = /(?:juz|part|الجزء|جزء)\s*([0-9]{1,2})/.exec(normalized);
  const hizb = /(?:hizb|حزب)\s*([0-9]{1,2})/.exec(normalized);
  const thulth = /(?:thulth|third|الثلث)\s*([1-3]|الاول|الاولى|الاوسط|الثاني|الثانيه|الاخير|الثالث|الثالثه)?/.exec(normalized);
  let thulthNumber = thulth?.[1] ? Number(thulth[1]) : null;
  if (thulth && !thulthNumber) {
    if (/الاول/.test(thulth[1])) thulthNumber = 1;
    else if (/الاوسط|الثاني/.test(thulth[1])) thulthNumber = 2;
    else if (/الاخير|الثالث/.test(thulth[1])) thulthNumber = 3;
  }
  return {
    juz: juz ? Number(juz[1]) : null,
    hizb: hizb ? Number(hizb[1]) : null,
    thulth: thulthNumber
  };
}

export function parseSearchQuery(query) {
  const normalized = normalizeText(query);
  const surahNumber = findSurahNumber(normalized);
  const section = parseSectionQuery(normalized);
  const style = styleAliases.find((item) =>
    item.aliases.some((alias) => containsPhrase(normalized, alias))
  )?.value || null;
  const riwayah = riwayahAliases.find((item) =>
    item.aliases.some((alias) => containsPhrase(normalized, alias))
  )?.value || null;
  const ignored = new Set([...queryStopWords].map(normalizeText));
  for (const token of ['juz', 'part', 'hizb', 'thulth', 'third', 'الجزء', 'جزء', 'حزب', 'الثلث']) {
    ignored.add(normalizeText(token));
  }
  for (const alias of [
    ...(surahNumber ? [surahSearchAliases.get(surahNumber) || []] : []),
    ...(style ? [styleAliases.find((item) => item.value === style)?.aliases || []] : []),
    ...(riwayah ? [riwayahAliases.find((item) => item.value === riwayah)?.aliases || []] : [])
  ].flat()) {
    for (const token of normalizeText(alias).split(/\s+/)) ignored.add(token);
  }
  const reciterTerms = normalized.split(/\s+/).filter((token) =>
    token.length >= 2 &&
    !ignored.has(token) &&
    !/^\d+$/.test(token)
  );
  return {
    normalized,
    surahNumber,
    juz: section.juz,
    hizb: section.hizb,
    thulth: section.thulth,
    style,
    riwayah,
    reciterTerms
  };
}

function reciterMatchScore(profile, recitation) {
  if (!profile.reciterTerms.length) return 0;
  const code = String(recitation.reciter?.code || recitation.code || '')
    .split('/')[0]
    .toLowerCase();
  const haystacks = [
    recitation.reciter?.name,
    code,
    ...(reciterAliasesByCode.get(code) || [])
  ];
  const normalizedHaystacks = haystacks.map(normalizeText);
  const compactHaystacks = haystacks.map(compactText);
  const matched = profile.reciterTerms.filter((term) => {
    const compact = compactText(term);
    return normalizedHaystacks.some((value) => value.split(/\s+/).includes(term)) ||
      compactHaystacks.some((value) => value.includes(compact));
  });
  const ratio = matched.length / profile.reciterTerms.length;
  return ratio >= 0.6 ? Math.round(ratio * 100) : 0;
}

function valueMatchesAliases(value, aliases) {
  return aliases.some((alias) => containsPhrase(value, alias));
}

function rangeContains(range, number) {
  return Number.isFinite(range?.start) && Number.isFinite(range?.end) &&
    range.start <= number && range.end >= number;
}

function surahNumberFromRecord(surah) {
  if (!surah) return null;
  const number = Number(surah?.number);
  if (Number.isInteger(number) && number >= 1 && number <= 114) return number;
  for (const [candidate, aliases] of surahSearchAliases) {
    const names = aliases.map(normalizeText);
    if ([surah.name, surah.code].filter(Boolean).some((value) =>
      names.includes(normalizeText(value))
    )) return candidate;
  }
  return null;
}

function isGenericCompilation(recitation) {
  const text = normalizeText(`${recitation.reciter?.name || ''} ${recitation.title || ''}`);
  return /(?:تلاوات متنوعه|various recitations|compilation|collection)/.test(text);
}

export function matchesQuery(recitation, surah, query) {
  if (!query) return true;
  const profile = parseSearchQuery(query);
  const surahNumber = surahNumberFromRecord(surah);
  if (profile.surahNumber && profile.surahNumber !== surahNumber) return false;
  if (profile.juz && !rangeContains(surah?.juzs, profile.juz)) return false;
  if (profile.hizb && !rangeContains(surah?.hizbs, profile.hizb)) return false;
  if (profile.thulth) {
    const range = profile.thulth === 1 ? [1, 10]
      : profile.thulth === 2 ? [11, 20]
        : [21, 30];
    if (
      !Number.isFinite(surah?.juzs?.start) ||
      !Number.isFinite(surah?.juzs?.end) ||
      surah.juzs.end < range[0] ||
      surah.juzs.start > range[1]
    ) return false;
  }

  const hasSurahHint = Boolean(profile.surahNumber);
  if (profile.reciterTerms.length && !reciterMatchScore(profile, recitation)) return false;
  if (profile.style && !valueMatchesAliases(recitation.style, styleAliases.find((item) =>
    item.value === profile.style
  ).aliases)) return false;
  if (profile.riwayah && !valueMatchesAliases(
    (recitation.riwayahs || []).map((item) => `${item.name || ''} ${item.code || ''} ${item.qiraah || ''}`).join(' '),
    riwayahAliases.find((item) => item.value === profile.riwayah).aliases
  )) return false;
  if (hasSurahHint && isGenericCompilation(recitation)) return false;
  return Boolean(
    hasSurahHint ||
    profile.juz ||
    profile.hizb ||
    profile.thulth ||
    profile.style ||
    profile.riwayah ||
    profile.reciterTerms.length
  );
}

function isValidRecitationCode(code) {
  return /^[a-z0-9-]+\/r[0-9]+$/i.test(String(code || ''));
}

export function parseTrackId(id) {
  try {
    const decoded = decodeURIComponent(String(id));
    const match = /^(.+):([0-9]{1,3})$/.exec(decoded);
    if (!match) return null;
    const surah = Number(match[2]);
    if (surah < 1 || surah > 114 || !isValidRecitationCode(match[1])) return null;
    return { code: match[1], surah };
  } catch {
    return null;
  }
}

function candidateRank(profile, recitation, surah) {
  const reciterScore = reciterMatchScore(profile, recitation);
  return (profile.surahNumber ? 1000 : 0) +
    reciterScore * 10 +
    (profile.style ? 100 : 0) +
    (profile.riwayah ? 100 : 0) +
    (profile.juz || profile.hizb || profile.thulth ? 100 : 0) +
    (Number.isFinite(surah?.ayah_count) ? 5 : 0) -
    (isGenericCompilation(recitation) ? 500 : 0);
}

function recitationGroup(recitation) {
  return String(recitation.reciter?.code || recitation.code || '')
    .replace(/\/r\d+$/i, '')
    .toLowerCase();
}

async function hydrateTrackMetadata(candidates, quality, locale, env) {
  for (let offset = 0; offset < candidates.length; offset += 8) {
    await Promise.all(candidates.slice(offset, offset + 8).map(async (candidate) => {
      const { track, recitation, surah } = candidate;
      try {
        const document = await fetchMp3Quran(
          `/recitations/${recitation.code}/surahs/${surah.number}`,
          locale,
          env
        );
        const data = document?.data;
        const selection = selectAudioTier(data?.files, quality);
        if (!data || !selection) {
          candidate.available = false;
          return;
        }
        const duration = durationSecondsFromMs(data.duration_ms) || null;
        track.duration = duration;
        track.durationSec = duration;
        track.format = selection.format;
        track.audioQuality = audioQuality(selection);
        track.bitrateKbps = selection.bitrateKbps;
        track.codec = selection.codec;
        track.mimeType = selection.mimeType;
        candidate.duration = duration;
        candidate.rank += duration ? 10 : 0;
      } catch (error) {
        if (error.status === 404) {
          candidate.available = false;
          return;
        }
        console.warn(JSON.stringify({
          event: 'track_metadata_lookup_failed',
          trackId: track.id,
          status: error.status || null
        }));
        throw error;
      }
    }));
  }
}

export async function searchTracks(request, env = process.env) {
  const url = new URL(request.url);
  const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
  const query = (url.searchParams.get('q') || '').trim();
  const quality = url.searchParams.get('quality') || 'original';
  const profile = parseSearchQuery(query);
  const expectedDuration = Number(
    url.searchParams.get('durationSec') || url.searchParams.get('duration')
  );
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 50) || 50));
  const all = url.searchParams.get('all') === 'true';
  const offset = decodeCursor(url.searchParams.get('cursor') || '');

  const [surahsDocument, recitationsDocument] = await Promise.all([
    fetchCatalogue('/surahs', locale, env),
    fetchCatalogue('/recitations', locale, env)
  ]);
  const surahs = Array.isArray(surahsDocument?.data) ? surahsDocument.data : [];
  const surahByNumber = new Map(surahs.map((surah) => [Number(surah.number), surah]));
  const recitations = Array.isArray(recitationsDocument?.data) ? recitationsDocument.data : [];
  const candidates = [];
  const seenTrackIds = new Set();
  for (const recitation of recitations) {
    if (!isValidRecitationCode(recitation.code)) continue;
    for (const rawSurahNumber of recitation.coverage?.surahs || []) {
      const surahNumber = Number(rawSurahNumber);
      const surah = surahByNumber.get(surahNumber);
      if (!matchesQuery(recitation, surah, query)) continue;
      const id = `${recitation.code}:${surahNumber}`;
      if (seenTrackIds.has(id)) continue;
      const preview = selectAudioTier(recitation.audio?.files, quality);
      if (quality.toLowerCase() === 'lossless' && !preview) continue;
      seenTrackIds.add(id);
      candidates.push({
        recitation,
        surah: surah || { number: surahNumber, name: `Surah ${surahNumber}` },
        duration: null,
        rank: candidateRank(profile, recitation, surah),
        available: true,
        track: {
          id,
          title: surah?.name || `Surah ${surahNumber}`,
          artist: recitation.reciter?.name || recitation.code,
          album: albumLabel(recitation),
          duration: null,
          durationSec: null,
          format: preview?.format || 'unknown',
          audioQuality: preview ? audioQuality(preview) : 'original',
          bitrateKbps: preview?.bitrateKbps ?? null,
          codec: preview?.codec ?? null,
          mimeType: preview?.mimeType ?? null,
          artworkURL: artworkUrl(url.origin, recitation, surah || { number: surahNumber }),
          ayahCount: Number.isFinite(surah?.ayah_count) ? surah.ayah_count : null,
          revelationType: ['makki', 'madani'].includes(surah?.revelation)
            ? surah.revelation
            : null,
          juzs: surah?.juzs || null,
          hizbs: surah?.hizbs || null
        }
      });
    }
  }

  const targetedReciterSurah = Boolean(profile.surahNumber && profile.reciterTerms.length);
  const expectedDurationAvailable = Number.isFinite(expectedDuration) && expectedDuration > 0;
  const compareCandidates = (left, right) => {
    const scoreDifference = right.rank - left.rank;
    if (scoreDifference) return scoreDifference;
    if (expectedDurationAvailable) {
      const leftDifference = left.duration === null ? Infinity : Math.abs(left.duration - expectedDuration);
      const rightDifference = right.duration === null ? Infinity : Math.abs(right.duration - expectedDuration);
      if (leftDifference !== rightDifference) return leftDifference - rightDifference;
    }
    if ((left.duration === null) !== (right.duration === null)) {
      return left.duration === null ? 1 : -1;
    }
    return left.recitation.code.localeCompare(right.recitation.code);
  };
  candidates.sort(compareCandidates);
  const detailCount = targetedReciterSurah
    ? candidates.length
    : Math.min(candidates.length, all ? 50 : offset + limit);
  await hydrateTrackMetadata(candidates.slice(0, detailCount), quality, locale, env);
  let usable = candidates.filter((candidate) => candidate.available);
  usable.sort(compareCandidates);

  if (targetedReciterSurah && !profile.style && !profile.riwayah) {
    const bestByReciterAndSurah = new Map();
    for (const candidate of usable) {
      const key = `${recitationGroup(candidate.recitation)}:${candidate.surah.number}`;
      if (!bestByReciterAndSurah.has(key)) bestByReciterAndSurah.set(key, candidate);
    }
    usable = [...bestByReciterAndSurah.values()];
  }

  const page = all ? usable : usable.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  const nextParams = new URLSearchParams();
  for (const key of ['q', 'locale', 'limit', 'quality', 'durationSec', 'duration']) {
    const value = url.searchParams.get(key);
    if (value !== null) nextParams.set(key, value);
  }
  if (!url.searchParams.has('locale')) nextParams.set('locale', locale);
  if (!url.searchParams.has('limit')) nextParams.set('limit', String(limit));
  if (!url.searchParams.has('quality')) nextParams.set('quality', quality);
  const links = !all && nextOffset < usable.length
    ? { next: `${url.pathname}?${nextParams.toString()}&cursor=${encodeCursor(nextOffset)}` }
    : {};

  return json({
    tracks: page.map(({ track }) => track),
    ...(Object.keys(links).length ? { links } : {})
  });
}

async function stream(request, env) {
  const url = new URL(request.url);
  const encodedId = url.pathname.slice(url.pathname.indexOf('/stream/') + '/stream/'.length);
  const parsed = parseTrackId(encodedId);
  if (!parsed) return json({ error: 'invalid_track_id' }, 404);

  let document;
  try {
    document = await fetchMp3Quran(
      `/recitations/${parsed.code}/surahs/${parsed.surah}`,
      'ar',
      env
    );
  } catch (error) {
    if (error.status === 404) return json({ error: 'not_found' }, 404);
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
  const selection = selectAudioTier(data.files, url.searchParams.get('quality') || 'original');
  if (!selection) return json({ error: 'not_found' }, 404);
  const format = selection.format;
  const container = format === 'opus' ? 'ogg' : format;

  return json({
    url: selection.url,
    format,
    quality: selection.tier,
    audioQuality: audioQuality(selection),
    codec: selection.codec,
    container,
    mimeType: selection.mimeType,
    manifest: 'none',
    encrypted: false,
    bitrate: selection.bitrateKbps,
    sampleRate: Number.isFinite(selection.entry?.sample_rate) ? selection.entry.sample_rate : null,
    bitDepth: Number.isFinite(selection.entry?.bit_depth) ? selection.entry.bit_depth : null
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

  if (url.pathname.endsWith('/manifest.json') && request.method === 'GET') {
    const response = await handleManifestRequest(request, env);
    console.log(JSON.stringify({
      event: 'addon_response',
      requestId,
      path: url.pathname,
      status: response.status
    }));
    return response;
  }

  if (url.pathname.startsWith('/artwork/') && request.method === 'GET') {
    return artworkResponse(request);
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
      const response = await searchTracks(request, env);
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
    let response;
    try {
      response = await stream(request, env);
    } catch (error) {
      console.error(JSON.stringify({
        event: 'stream_lookup_failed',
        requestId,
        status: error.status || null
      }));
      response = json({ error: 'upstream_error' }, 502);
    }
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
