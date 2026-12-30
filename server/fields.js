import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { decodeGrid, HeightField } from '../shared/terrain.js';
export const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'maps');
const cache = new Map();
export function loadField(id) {
  if (!cache.has(id)) {
    const g = k => decodeGrid(zlib.gunzipSync(fs.readFileSync(path.join(DATA_DIR, `${id}.${k}.bin.gz`))));
    cache.set(id, { field: new HeightField(g('near'), g('far')), bases: JSON.parse(fs.readFileSync(path.join(DATA_DIR, id + '.json'), 'utf8')).bases });
  }
  return cache.get(id);
}
