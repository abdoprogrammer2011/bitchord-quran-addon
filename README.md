# BitChord Holy Quran Addon

BitChord 1.9.1 addon server for the Holy Quran, backed by the MP3Quran v4 API.

## Endpoints

- `GET /manifest.json` - public addon manifest
- `GET /search` - protected BitChord search
- `GET /stream/:id` - protected BitChord stream lookup
- `GET /artwork/:id` - deterministic reciter/surah artwork fallback
- `GET /api/status` - public MP3Quran health and response-time status
- `GET /api/stats` - public privacy-safe page counters

## Search and audio quality

Search follows MP3Quran pagination, normalizes Arabic and common Latin spellings, and returns real per-surah durations and Quran metadata when the API provides them. Catalogue entries are revalidated with ETags; empty responses and upstream errors are not cached as successful results.

The stream endpoint selects only tiers actually present in the MP3Quran response. `original` is not assumed to be lossless: a `LOSSLESS` request is served only when the selected file is genuinely FLAC. The current MP3Quran catalogue exposes MP3 originals, so lossless searches may return no tracks until a real FLAC file is available. Unknown bitrate values remain `null` rather than being guessed.

## Environment

```env
BITCHORD_HOSTS=bitchord-quran.vercel.app
```

BitChord authentication is always enforced on protected routes. There is no log-only or bypass mode.

## Local

```bash
npm start
```

## Vercel

Import this repository into Vercel and configure the environment variables above.

## Vercel Logs

The server emits structured JSON events for debugging:

- `addon_request`: incoming manifest, search, or stream request
- `bitchord_rejection`: rejected requests and auth error codes
- `addon_search`: search query, result count, and elapsed time
- `addon_stream`: resolved track, quality, status, and elapsed time
- `addon_response`: manifest responses

In Vercel, open **Project → Logs** and filter with:

```text
"addon_search"
"addon_stream"
"bitchord_rejection"
```

## Public verification

```bash
curl -i https://bitchord-quran.vercel.app/
curl -i https://bitchord-quran.vercel.app/manifest.json
curl -i https://bitchord-quran.vercel.app/api/status
curl -i https://bitchord-quran.vercel.app/api/stats
curl -i "https://bitchord-quran.vercel.app/search?q=test" # expect 401 without auth
curl -i https://bitchord-quran.vercel.app/stream/anything # expect 401 without auth
curl -i -X POST https://bitchord-quran.vercel.app/api/stats/copy
```

The manifest response includes an ETag and can return `304 Not Modified` when the caller sends `If-None-Match`. Stats and status responses remain `Cache-Control: no-store`.
