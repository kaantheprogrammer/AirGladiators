// Harita tanımları. Koordinat sistemi: x = doğu, y = yukarı, z = güney (metre).
export const NEAR_N = 2048, NEAR_CELL = 30;    // savaş alanı ızgarası
export const FAR_N = 1024, FAR_CELL = 240;     // ufuk ızgarası
export const H_OFFSET = 200, H_SCALE = 10;     // uint16 kodlama: (h + 200) * 10

export const PLAY_RADIUS = 24000;              // savaş alanı yarıçapı (m)
export const CEILING = 12000;                  // irtifa tavanı (m)

// biome: arazi shader'ının renk/örtü parametreleri.
export const MAPS = {
  ege: {
    id: 'ege', name: 'Gökova Körfezi', region: 'Ege kıyıları',
    desc: 'Girintili kıyılar, koylar ve denize dik inen yamaçlar. Deniz üstünde alçak uçuş için ideal.',
    lat: 36.93, lon: 28.24, sea: true, exaggerate: 1.25,
    bases: [{ name: 'Gökova Üssü', x: 12500, z: -12500 }, { name: 'Marmaris Üssü', x: -1500, z: 6500 }],
    spawnAlt: 2600,
    biome: {
      grassA: [0.20, 0.20, 0.09], grassB: [0.32, 0.28, 0.15], forest: [0.058, 0.076, 0.030], rock: [0.40, 0.37, 0.32], soil: [0.42, 0.33, 0.22],
      sand: [0.62, 0.55, 0.42], waterDeep: [0.006, 0.045, 0.085], waterShallow: [0.03, 0.26, 0.27],
      snowLine: 9000, treeLine: 1500, forestAmount: 0.62, farmAmount: 0.75, farmMaxH: 160, dryness: 0.45, village: 0.6,
    },
  },
  kapadokya: {
    id: 'kapadokya', name: 'Erciyes', region: 'Orta Anadolu',
    desc: 'Kuru plato, aşınmış vadiler ve ortasında 3.900 metrelik Erciyes. Dağ tek ve büyük siper.',
    lat: 38.62, lon: 35.30, sea: false, exaggerate: 1.15,
    bases: [{ name: 'Erkilet Üssü', x: 16500, z: -16500 }, { name: 'Sultansazlığı Üssü', x: -3000, z: 19000 }],
    spawnAlt: 3600,
    biome: {
      grassA: [0.33, 0.29, 0.15], grassB: [0.46, 0.39, 0.23], forest: [0.10, 0.12, 0.05], rock: [0.39, 0.33, 0.28], soil: [0.52, 0.41, 0.28],
      sand: [0.6, 0.5, 0.36], waterDeep: [0.02, 0.07, 0.10], waterShallow: [0.05, 0.16, 0.17],
      snowLine: 2850, treeLine: 2200, forestAmount: 0.12, farmAmount: 0.95, farmMaxH: 1650, dryness: 0.9, village: 0.8,
    },
  },
  kackar: {
    id: 'kackar', name: 'Kaçkar Dağları', region: 'Doğu Karadeniz',
    desc: 'Karadeniz kıyısından karlı zirvelere 40 km. Derin vadiler füzeden saklanmak için birebir.',
    lat: 41.00, lon: 41.03, sea: true, exaggerate: 1.1,
    bases: [{ name: 'Rize Üssü', x: -14500, z: -19500, seaFill: true }, { name: 'Ardeşen Üssü', x: 5500, z: -21500, seaFill: true }],
    spawnAlt: 4300,
    biome: {
      grassA: [0.13, 0.17, 0.055], grassB: [0.21, 0.225, 0.09], forest: [0.034, 0.056, 0.020], rock: [0.30, 0.29, 0.28], soil: [0.30, 0.25, 0.17],
      sand: [0.42, 0.40, 0.35], waterDeep: [0.008, 0.035, 0.055], waterShallow: [0.03, 0.14, 0.14],
      snowLine: 2650, treeLine: 2150, forestAmount: 0.9, farmAmount: 0.5, farmMaxH: 260, dryness: 0.08, village: 0.5,
    },
  },
};

export const TIMES = {
  gunduz: { id: 'gunduz', name: 'Gündüz', sunAz: 215, sunEl: 42 },
  aksam: { id: 'aksam', name: 'Gün batımı', sunAz: 262, sunEl: 9 },
};
