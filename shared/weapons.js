// Füze ve top verileri. Menziller ve hızlar gerçek değerlerden türetilip it dalaşı ölçeğine çekildi.
// type: IR (ısı güdümlü), ARH (aktif radar), SARH (yarı aktif: isabete kadar hedefi önde tutmak gerekir)
export const WEAPONS = {
  aim9x:    { name: 'AIM-9X Sidewinder', short: 'AIM-9X', type: 'IR', mass: 85, range: 5000, cone: 38, lock: 0.8, vmax: 860, burn: 2.6, life: 11, g: 46, dmg: 68, resist: 0.72, len: 3.0, dia: 0.13, fin: 'x9' },
  irist:    { name: 'IRIS-T', short: 'IRIS-T', type: 'IR', mass: 88, range: 4800, cone: 36, lock: 0.8, vmax: 850, burn: 2.7, life: 11, g: 48, dmg: 66, resist: 0.72, len: 2.9, dia: 0.13, fin: 'x9' },
  r73:      { name: 'R-73', short: 'R-73', type: 'IR', mass: 105, range: 4600, cone: 42, lock: 0.75, vmax: 840, burn: 2.5, life: 10, g: 46, dmg: 72, resist: 0.6, len: 2.9, dia: 0.17, fin: 'r73' },
  bozdogan: { name: 'Bozdoğan', short: 'BOZDOĞAN', type: 'IR', mass: 85, range: 5000, cone: 37, lock: 0.8, vmax: 870, burn: 2.6, life: 11, g: 46, dmg: 68, resist: 0.7, len: 3.0, dia: 0.13, fin: 'x9' },
  aim120c:  { name: 'AIM-120C AMRAAM', short: 'AIM-120', type: 'ARH', mass: 157, range: 13000, cone: 28, lock: 1.7, vmax: 1150, burn: 4.2, life: 22, g: 33, dmg: 88, resist: 0.72, len: 3.66, dia: 0.18, fin: 'x120' },
  gokdogan: { name: 'Gökdoğan', short: 'GÖKDOĞAN', type: 'ARH', mass: 150, range: 12500, cone: 28, lock: 1.6, vmax: 1150, burn: 4.0, life: 22, g: 34, dmg: 86, resist: 0.72, len: 3.6, dia: 0.18, fin: 'x120' },
  r77:      { name: 'R-77', short: 'R-77', type: 'ARH', mass: 175, range: 12500, cone: 30, lock: 1.8, vmax: 1130, burn: 4.0, life: 21, g: 34, dmg: 90, resist: 0.66, len: 3.6, dia: 0.2, fin: 'r77' },
  meteor:   { name: 'Meteor', short: 'METEOR', type: 'ARH', mass: 190, range: 17000, cone: 26, lock: 2.1, vmax: 1100, burn: 13, life: 26, g: 32, dmg: 88, resist: 0.74, len: 3.67, dia: 0.18, fin: 'meteor' },
  aim7m:    { name: 'AIM-7M Sparrow', short: 'AIM-7M', type: 'SARH', mass: 230, range: 12000, cone: 26, lock: 1.2, vmax: 1100, burn: 3.8, life: 20, g: 27, dmg: 110, resist: 0.7, len: 3.66, dia: 0.2, fin: 'x7' },
};
export const WEAPON_IDS = Object.keys(WEAPONS);
export const TYPE_NAME = { IR: 'Isı güdümlü', ARH: 'Aktif radar', SARH: 'Yarı aktif radar' };

// perTick: her 1/60 s'de atılan mermi (kesirli birikir)
export const GUNS = {
  m61: { name: 'M61A1 20 mm', perTick: 0.85, dmg: 6, speed: 1050, spread: 0.0035 },
  m61a2: { name: 'M61A2 20 mm', perTick: 0.9, dmg: 6, speed: 1050, spread: 0.0032 },
  gsh30: { name: 'GSh-30-1 30 mm', perTick: 0.42, dmg: 14, speed: 900, spread: 0.004 },
  bk27: { name: 'BK-27 27 mm', perTick: 0.45, dmg: 12, speed: 1025, spread: 0.003 },
};
export const BULLET_LIFE = 1.35;   // s
export const FLARE_COOLDOWN = 0.7; // s
