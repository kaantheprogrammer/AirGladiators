import { MAPS, TIMES } from './maps.js';
export const RULES = {
  maxPlayers: 12, respawn: 5, duelRounds: 3,
  gunAssist: 2.6,                       // top nişan yardımı yarı açısı (derece)
  baseRadius: 1900, baseAlt: 900, baseTime: 4, // hava üssünde ikmal
};
export const MODES = {
  ffa: { name: 'Herkes tek', desc: 'Herkes rakip. En çok düşüren kazanır.' },
  team: { name: 'Takım savaşı', desc: 'Mavi takım, kırmızı takıma karşı.' },
  duel: { name: '1v1 düello', desc: 'Karşı karşıya başlar, 3 raund alan kazanır.' },
};
export const LEVELS = { acemi: 'Acemi', normal: 'Normal', usta: 'Usta' };
const pick = (v, o, d) => typeof v === 'string' && Object.hasOwn(o, v) ? v : d;
const int = (v, a, b, d) => Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : d;
export function sanitizeSettings(s = {}) {
  s = s && typeof s === 'object' ? s : {};
  return {
    mode: pick(s.mode, MODES, 'ffa'), map: pick(s.map, MAPS, 'ege'), daytime: pick(s.daytime, TIMES, 'gunduz'), level: pick(s.level, LEVELS, 'normal'),
    fill: int(s.fill, 0, RULES.maxPlayers, 6), time: int(s.time, 3, 30, 10), score: int(s.score, 3, 50, 10),
  };
}
