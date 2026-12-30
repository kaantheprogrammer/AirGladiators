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
  egitim: { name: 'Eğitim uçuşu', desc: 'Dönmeyi, füze atmayı ve füzeden kaçmayı adım adım öğretir.', hidden: true },
};
// Eğitim adımları. goal: adımın bitmesi için gereken ilerleme
export const LESSONS = [
  { id: 'don', goal: 4, title: 'Dön', text: 'A ve D ile sağa sola dön. Uçak yatışı kendisi yapar.' },
  { id: 'gaz', goal: 2, title: 'Hızlan', text: 'Shift basılıyken art yakıcı açılır.' },
  { id: 'fuze', goal: 1, title: 'Füze at', text: 'Kırmızı kutudaki uçağı önüne al, KİLİT yazınca F ile füze at.' },
  { id: 'top', goal: 1, title: 'Top kullan', text: 'Yaklaş. Nişanı turuncu halkaya getir, Boşluk ile ateş et.' },
  { id: 'kacis', goal: 2, title: 'Füzeden kaç', text: 'Füze gelince D ya da A ile sert dön ve X ile fişek at.' },
  { id: 'bitti', goal: 99, title: 'Hazırsın', text: 'Artık gerçek bir savaşa girebilirsin.' },
];
// Botların insanlara füze atarken uyduğu sınır: havada en çok kaç füze, iki atış arası en az kaç saniye, füzenin çevikliği.
// take: insanın bota verdiği hasarın çarpanı, dodge: botun gelen füzeyi fark edip kaçma olasılığı
export const BOT_FIRE = { acemi: { max: 1, gap: 16, agi: 0.72, take: 1.6, dodge: 0.45 }, normal: { max: 1, gap: 8, agi: 0.9, take: 1.25, dodge: 0.8 }, usta: { max: 2, gap: 3, agi: 1, take: 1, dodge: 1 } };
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
