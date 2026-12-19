# BitChord Holy Quran Addon

BitChord 1.9.1 addon server for the Holy Quran, backed by the MP3Quran v4 API.

## Endpoints

- `GET /manifest.json` - public addon manifest
- `GET /search` - protected BitChord search
- `GET /stream/:id` - protected BitChord stream lookup

## Environment

```env
BITCHORD_HOSTS=bitchord-quran.vercel.app
BITCHORD_AUTH_MODE=enforce
```

## Local

```bash
npm start
```

## Vercel

Import this repository into Vercel and configure the environment variables above.
