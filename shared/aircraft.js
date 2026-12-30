// Uçak verileri. Oyun dengesi için ayarlanmıştır; oranlar gerçek uçakların karakterini izler.
import { DEG } from './math.js';
import { WEAPONS, GUNS } from './weapons.js';

const IR_W = ['aim9x'], IR_TR = ['aim9x', 'bozdogan'], AR_TR = ['aim120c', 'gokdogan'];

// stations: simetrik çiftler. pos sağ taraf içindir, sol taraf aynalanır. internal: gövde içi (sürükleme cezası yok).
export const AIRCRAFT = {
  f16: {
    id: 'f16', name: 'F-16C Fighting Falcon', short: 'F-16C', nation: 'ABD / Türkiye', role: 'Çevik tek motorlu',
    desc: 'Küçük, hafif ve yatışı çok hızlı. Yakın dövüşte rakibin içine döner; radarda az yer kaplar.',
    len: 15.0, span: 10.0, thrust: 11.4, vmax: 405, stall: 63, g: 9, roll: 262 * DEG, bleed: 1.0, tvc: 0, stealth: 0.92, hp: 100, flares: 10,
    gun: 'm61', ammo: 511, gunPos: [-0.75, 0.35, -3.6], massRef: 12000,
    stations: [
      { name: 'Kanat ucu', pos: [4.98, 0.0, 1.5], options: [...IR_TR, ...AR_TR] },
      { name: 'Dış kanat', pos: [3.95, -0.42, 1.2], pylon: true, options: [...AR_TR, ...IR_TR] },
      { name: 'Orta kanat', pos: [2.95, -0.45, 0.8], pylon: true, options: [...AR_TR, ...IR_TR] },
    ],
    default: ['bozdogan', 'aim9x', 'gokdogan'],
  },
  f15: {
    id: 'f15', name: 'F-15C Eagle', short: 'F-15C', nation: 'ABD', role: 'Hava üstünlüğü',
    desc: 'Güçlü motorlar, yüksek hız, dayanıklı gövde. Hızını koruyup tepeden vuran pilotlar için.',
    len: 19.4, span: 13.05, thrust: 12.0, vmax: 445, stall: 62, g: 9, roll: 205 * DEG, bleed: 0.95, tvc: 0, stealth: 1.1, hp: 115, flares: 12,
    gun: 'm61', ammo: 940, gunPos: [1.9, 0.35, -2.2], massRef: 20000,
    stations: [
      { name: 'Kanat pilonu dış', pos: [3.72, -0.55, 0.9], options: [...IR_W, 'aim120c'] },
      { name: 'Kanat pilonu iç', pos: [2.88, -0.55, 0.9], pylon: 'shared', options: [...IR_W, 'aim120c'] },
      { name: 'Gövde ön', pos: [1.62, -0.88, -0.9], options: ['aim120c', 'aim7m'] },
      { name: 'Gövde arka', pos: [1.62, -0.88, 3.2], options: ['aim120c', 'aim7m'] },
    ],
    default: ['aim9x', 'aim9x', 'aim120c', 'aim7m'],
  },
  f22: {
    id: 'f22', name: 'F-22A Raptor', short: 'F-22A', nation: 'ABD', role: 'Görünmez avcı',
    desc: 'Radarda çok geç kilitlenir, itki vektörüyle düşük hızda bile burnunu çevirir. Mühimmatı gövde içinde.',
    len: 18.9, span: 13.56, thrust: 13.2, vmax: 450, stall: 59, g: 9, roll: 220 * DEG, bleed: 0.98, tvc: 0.5, stealth: 0.55, hp: 105, flares: 10,
    gun: 'm61a2', ammo: 480, gunPos: [1.45, 0.75, -1.8], massRef: 24000,
    stations: [
      { name: 'Yan yuva', pos: [1.75, -0.35, 0.2], internal: true, options: IR_W },
      { name: 'Ana yuva dış', pos: [0.95, -0.75, 0.6], internal: true, options: ['aim120c'] },
      { name: 'Ana yuva iç', pos: [0.35, -0.75, 0.6], internal: true, options: ['aim120c'] },
    ],
    default: ['aim9x', 'aim120c', 'aim120c'],
  },
  kaan: {
    id: 'kaan', name: 'TUSAŞ KAAN', short: 'KAAN', nation: 'Türkiye', role: '5. nesil çok rollü',
    desc: 'Düşük radar izi, çift motor ve gövde içi yuvalarda Bozdoğan ile Gökdoğan. Hız ve gizlilik dengesi.',
    len: 20.3, span: 13.4, thrust: 12.6, vmax: 430, stall: 60, g: 9, roll: 215 * DEG, bleed: 0.97, tvc: 0.12, stealth: 0.62, hp: 115, flares: 12,
    gun: 'm61a2', ammo: 500, gunPos: [-1.4, 0.7, -2.4], massRef: 25000,
    stations: [
      { name: 'Yan yuva', pos: [1.85, -0.4, 0.1], internal: true, options: ['bozdogan', 'aim9x'] },
      { name: 'Ana yuva dış', pos: [0.95, -0.8, 0.8], internal: true, options: ['gokdogan', 'aim120c', 'meteor'] },
      { name: 'Ana yuva iç', pos: [0.35, -0.8, 0.8], internal: true, options: ['gokdogan', 'aim120c', 'meteor'] },
    ],
    default: ['bozdogan', 'gokdogan', 'gokdogan'],
  },
  su35: {
    id: 'su35', name: 'Su-35S Flanker-E', short: 'Su-35S', nation: 'Rusya', role: 'Süper manevra',
    desc: 'En çok füze taşıyan uçak. İtki vektörü sayesinde hızı düştüğünde bile tehlikeli, ama radarda kocaman.',
    len: 21.9, span: 15.3, thrust: 12.0, vmax: 430, stall: 58, g: 9, roll: 200 * DEG, bleed: 1.02, tvc: 0.75, stealth: 1.2, hp: 120, flares: 14,
    gun: 'gsh30', ammo: 150, gunPos: [1.0, 0.6, -5.2], massRef: 25500,
    stations: [
      { name: 'Kanat ucu', pos: [7.45, 0.0, 2.6], options: ['r73', 'r77'] },
      { name: 'Dış kanat', pos: [6.0, -0.45, 2.0], pylon: true, options: ['r73', 'r77'] },
      { name: 'Orta kanat', pos: [4.75, -0.5, 1.5], pylon: true, options: ['r77', 'r73'] },
      { name: 'Hava alığı', pos: [1.75, -1.5, 0.6], pylon: true, options: ['r77'] },
    ],
    default: ['r73', 'r73', 'r77', 'r77'],
  },
  typhoon: {
    id: 'typhoon', name: 'Eurofighter Typhoon', short: 'Typhoon', nation: 'Avrupa', role: 'Enerji avcısı',
    desc: 'Delta kanat ve kanardlarla çok sıkı döner, dönerken hızını iyi korur. Meteor ile en uzun kol onda.',
    len: 15.96, span: 10.95, thrust: 12.6, vmax: 435, stall: 58, g: 9, roll: 245 * DEG, bleed: 0.9, tvc: 0, stealth: 0.85, hp: 100, flares: 11,
    gun: 'bk27', ammo: 150, gunPos: [1.1, 0.1, -2.4], massRef: 15500,
    stations: [
      { name: 'Dış kanat', pos: [4.55, -0.42, 2.4], pylon: true, options: ['irist', 'aim120c'] },
      { name: 'Orta kanat', pos: [3.3, -0.45, 1.7], pylon: true, options: ['aim120c', 'irist', 'meteor'] },
      { name: 'Gövde ön', pos: [0.98, -0.93, -0.3], options: ['meteor', 'aim120c'] },
      { name: 'Gövde arka', pos: [0.98, -0.93, 3.7], options: ['meteor', 'aim120c'] },
    ],
    default: ['irist', 'aim120c', 'meteor', 'aim120c'],
  },
};
export const AIRCRAFT_IDS = Object.keys(AIRCRAFT);

export function sanitizeLoadout(planeId, loadout) {
  const p = AIRCRAFT[planeId];
  return p.stations.map((s, i) => {
    const w = Array.isArray(loadout) ? loadout[i] : undefined;
    return w === null ? null : s.options.includes(w) ? w : p.default[i];
  });
}

// Taşıma noktaları: istasyon i -> sağ (2i) ve sol (2i+1). Bit maskesi hangi füzelerin durduğunu gösterir.
export function fullMask(loadout) { let m = 0; loadout.forEach((w, i) => { if (w) m |= 3 << (i * 2); }); return m; }
export function hardpointPos(plane, hp) { const p = plane.stations[hp >> 1].pos; return { x: hp & 1 ? -p[0] : p[0], y: p[1], z: p[2] }; }
// Seçilebilir silah listesi: önce kısa menzil
export function weaponList(loadout) {
  const ids = [...new Set(loadout.filter(Boolean))];
  return ids.sort((a, b) => WEAPONS[a].range - WEAPONS[b].range);
}
export function countWeapon(loadout, mask, id) { let n = 0; loadout.forEach((w, i) => { if (w === id) n += (mask >> (i * 2) & 1) + (mask >> (i * 2 + 1) & 1); }); return n; }
export function nextHardpoint(loadout, mask, id) {
  let best = -1, side = 0;
  for (let i = 0; i < loadout.length * 2; i++) side += (mask >> i & 1) * (i & 1 ? -1 : 1); // hangi taraf ağırsa oradan at
  for (let i = 0; i < loadout.length * 2; i++) if ((mask >> i & 1) && loadout[i >> 1] === id && (best < 0 || (side < 0) === !!(i & 1) && (side < 0) !== !!(best & 1))) best = i;
  return best;
}

// Mühimmat ağırlığı ve sürüklemesi uçuşu etkiler; füze attıkça uçak hafifler.
const cache = new Map();
export function flightSpec(planeId, loadout, mask) {
  const key = planeId + '|' + loadout.join() + '|' + mask;
  let s = cache.get(key);
  if (s) return s;
  const p = AIRCRAFT[planeId];
  let mass = 0, drag = 0;
  loadout.forEach((w, i) => { if (!w) return; const n = (mask >> (i * 2) & 1) + (mask >> (i * 2 + 1) & 1); mass += WEAPONS[w].mass * n; if (!p.stations[i].internal) drag += WEAPONS[w].mass * n; });
  const m = 1 + mass / p.massRef * 1.6;
  s = { thrust: p.thrust / m, vmax: p.vmax * (1 - drag / p.massRef * 0.55), stall: p.stall * Math.sqrt(m), g: p.g, roll: p.roll / Math.sqrt(m), bleed: p.bleed * m, tvc: p.tvc };
  if (cache.size > 4000) cache.clear();
  cache.set(key, s);
  return s;
}
export const gunOf = planeId => GUNS[AIRCRAFT[planeId].gun];
