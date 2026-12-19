import { MANIFEST } from '../src/server.mjs';

export default function handler(_req, res) {
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(MANIFEST));
}
