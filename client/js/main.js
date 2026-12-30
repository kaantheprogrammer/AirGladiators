// Giriş noktası: menüler, lobi ve oyun arasındaki geçişler.
import { Renderer, QUALITY } from './gfx/renderer.js';
import { Game } from './game.js';
import { Net } from './net.js';
import { Audio } from './audio.js';
import { Input, KEYS } from './input.js';
import { Hud } from './hud.js';
import { AIRCRAFT, AIRCRAFT_IDS, sanitizeLoadout } from '/shared/aircraft.js';
import { WEAPONS, GUNS, TYPE_NAME } from '/shared/weapons.js';
import { MAPS, TIMES } from '/shared/maps.js';
import { MODES, LEVELS, RULES } from '/shared/rules.js';
const PLAY_MODES = Object.fromEntries(Object.entries(MODES).filter(([, m]) => !m.hidden));

const $ = id => document.getElementById(id), ui = $('ui');
function h(tag, a = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat(9).filter(k => k != null && k !== false)); return e;
}
const toast = (m, ms = 3200) => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms); };

// --- Kalıcı tercihler ---------------------------------------------------------------
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('ag.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('ag.' + k, JSON.stringify(v)); } catch { /* gizli sekme */ } } };
const pref = { name: store.get('name', ''), plane: AIRCRAFT[store.get('plane')] ? store.get('plane') : 'f16', load: store.get('load', {}), quality: store.get('quality', null), vol: store.get('vol', .7), invert: store.get('invert', false), assist: store.get('assist', true), tips: store.get('tips', true), map: MAPS[store.get('map')] ? store.get('map') : 'ege', level: LEVELS[store.get('level')] ? store.get('level') : 'acemi' };
const loadout = () => sanitizeLoadout(pref.plane, pref.load[pref.plane] || AIRCRAFT[pref.plane].default);

let game, net, audio, input, hud, R, room = null, overlay = null, screen = 'home', tabEl = null, tip = '';
const invite = location.pathname.match(/^\/oda\/([A-Za-z0-9]{1,8})$/)?.[1]?.toUpperCase() || '';

// --- Bileşenler ------------------------------------------------------------------------
const select = (label, opts, val, on, dis) => { const s = h('select', { 'aria-label': label, disabled: !!dis, onchange: e => on(e.target.value) }, Object.entries(opts).map(([k, v]) => h('option', { value: k }, typeof v === 'string' ? v : v.name))); s.value = String(val); return h('label', { class: 'f' }, label, s); };
const norm = (v, a, b) => Math.round(Math.max(.08, Math.min(1, (v - a) / (b - a))) * 100);

function hangar(onChange) {
  const box = h('div', { style: 'display:grid;gap:18px' });
  const draw = () => {
    const P = AIRCRAFT[pref.plane], L = loadout(), G = GUNS[P.gun], set = l => { pref.load[pref.plane] = l; store.set('load', pref.load); changed(); };
    const changed = () => { game.setMenuPlane(pref.plane, loadout()); onChange?.(); draw(); };
    const count = L.filter(Boolean).length * 2, mass = L.reduce((a, w) => a + (w ? WEAPONS[w].mass * 2 : 0), 0), out = L.some((w, i) => w && !P.stations[i].internal);
    const st = [['Hız', norm(P.vmax, 370, 455)], ['İvme', norm(P.thrust, 10, 13.4)], ['Dönüş', norm(P.g / P.stall + P.tvc * .018, .136, .172)], ['Yatış', norm(P.roll, 2.9, 4.7)], ['Gizlilik', norm(1.3 - P.stealth, 0, .8)], ['Gövde', norm(P.hp, 80, 122)]];
    box.replaceChildren(
      h('div', { class: 'tabs', role: 'group', 'aria-label': 'Uçak seç' }, AIRCRAFT_IDS.map(id => h('button', { 'aria-pressed': String(id === pref.plane), onclick: () => { pref.plane = id; store.set('plane', id); tip = ''; audio.click(); changed(); } }, AIRCRAFT[id].short))),
      h('section', { class: 'plane' }, h('h2', {}, P.name), h('p', { class: 'role' }, `${P.role}, ${P.nation}`), h('p', { class: 'desc' }, P.desc)),
      h('div', { class: 'stats' }, st.map(([n, v]) => [h('span', {}, n), h('i', { role: 'img', 'aria-label': `${n} yüzde ${v}` }, h('b', { style: `width:${v}%` }))])),
      h('section', { class: 'load' }, h('h2', {}, 'Mühimmat'),
        P.stations.map((s, i) => { const sel = h('select', { 'aria-label': s.name, onchange: e => { const l = L.slice(); l[i] = e.target.value || null; tip = e.target.value; audio.click(); set(l); } }, s.options.map(w => h('option', { value: w }, WEAPONS[w].name)), h('option', { value: '' }, 'Boş')); sel.value = L[i] || ''; return h('div', { class: 'station' }, h('span', {}, s.name), sel, h('b', {}, L[i] ? '×2' : '–')); }),
        h('p', { class: 'wtip' }, WEAPONS[tip] ? wInfo(tip) : 'Füzeler simetrik çiftler halinde takılır. Ağır yük ivmeyi ve dönüşü düşürür; ateşledikçe uçak hafifler.'),
        h('div', { class: 'arm' }, h('span', {}, 'Füze'), h('b', {}, String(count)), h('span', {}, 'Yük'), h('b', {}, `${mass} kg${out ? '' : ' (gövde içi)'}`), h('span', {}, G.name + ' top'), h('b', {}, String(P.ammo)), h('span', {}, 'Fişek / çaf'), h('b', {}, String(P.flares)))));
  };
  draw(); return box;
}
const wInfo = w => { const W = WEAPONS[w]; return `${W.name}: ${TYPE_NAME[W.type].toLocaleLowerCase('tr')}, ${(W.range / 1000).toString().replace('.', ',')} km menzil. ` + { IR: 'Yakın dövüş için; at ve unut. Arkadan daha uzaktan kilitlenir.', ARH: 'Uzaktan at ve unut. Sert kırış ve arazi arkasına saklanma kurtarır.', SARH: 'Vuruşu en ağır füze ama isabete kadar hedefi önünde tutman gerekir.' }[W.type]; };

function overlayShow(el) { overlayHide(); overlay = h('div', { class: 'veil' }, el); ui.append(overlay); input.enable(false); el.querySelector('button,select,input')?.focus({ preventScroll: true }); }
function overlayHide() { overlay?.remove(); overlay = null; if (screen === 'play') input.enable(true); }

function helpSheet(back) { return h('div', { class: 'sheet wide' }, h('h2', {}, 'Kontroller'), h('dl', { class: 'keys' }, KEYS.map(([k, d]) => [h('dt', {}, k), h('dd', {}, d)])),
  h('ul', { class: 'tips' }, h('li', {}, 'Kolay uçuşta A/D uçağı kendisi yatırıp döndürür, yere çakılmadan önce de uçağı toparlar. S basılı kalırsa takla atarsın.'), h('li', {}, 'Füze atmak için düşmanı önünde tut, KİLİT yazınca F. Erken basarsan füze kilit tamamlanınca kendisi çıkar.'), h('li', {}, 'Füzeden kaçmak için A ya da D ile sert dön ve X ile fişek at. Çubuk yeşil bölgeye girince atılan fişek en etkilisidir.'), h('li', {}, 'Top için turuncu halkayı nişan artısına getir.'), h('li', {}, 'Füzen biterse haritadaki kare işaretli üssün üstünden alçak geçip birkaç saniye kal: ikmal alırsın.'), h('li', {}, 'Oyun kolu da çalışır: sol çubuk uçuş, RT gaz, A top, B füze, X silah, Y hedef.')),
  h('button', { class: 'btn', onclick: back }, 'Kapat')); }
function settingsSheet(back) { return h('div', { class: 'sheet' }, h('h2', {}, 'Ayarlar'),
  select('Görüntü kalitesi', QUALITY, R.qid, v => { pref.quality = v; store.set('quality', v); R.setQuality(v); game.applyQuality(); }),
  h('label', { class: 'f' }, 'Ses', h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(pref.vol), oninput: e => { pref.vol = +e.target.value; store.set('vol', pref.vol); audio.setVolume(pref.vol); } })),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: pref.assist, onchange: e => { pref.assist = game.assist = e.target.checked; store.set('assist', pref.assist); } }), 'Kolay uçuş (otomatik yatış ve yere çarpma koruması)'),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: pref.invert, onchange: e => { pref.invert = input.invert = e.target.checked; store.set('invert', pref.invert); } }), 'Dikey ekseni ters çevir (W yukarı, S aşağı)'),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: pref.tips, onchange: e => { pref.tips = game.tips = e.target.checked; store.set('tips', pref.tips); } }), 'Uçarken ne yapacağımı göster'),
  h('p', { class: 'note' }, 'Ekran kartı: ' + gpuName() + (/Intel|UHD|Iris/.test(gpuName()) ? '. Bilgisayarında ayrı bir kart da varsa Windows Ayarlar > Ekran > Grafikler bölümünden tarayıcın için "Yüksek performans" seç.' : '')),
  h('button', { class: 'btn', onclick: back }, 'Kapat')); }

function scoreTable() {
  const r = room, duel = r.settings.mode === 'duel', team = r.settings.mode === 'team', ps = [...r.players].sort((a, b) => (team ? a.team - b.team : 0) || (duel ? b.rounds - a.rounds : 0) || b.kills - a.kills || a.deaths - b.deaths);
  return h('table', { class: 'score' }, h('thead', {}, h('tr', {}, ['Pilot', 'Uçak', duel && 'Raund', 'Düşürme', 'Yardım', 'Kayıp', 'Ping'].filter(Boolean).map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, ps.map(p => h('tr', { class: [p.id === r.you && 'me', team && 't' + p.team].filter(Boolean).join(' ') }, [p.name + (p.bot ? ' (bot)' : ''), AIRCRAFT[p.fp || p.plane].short, ...(duel ? [p.rounds] : []), p.kills, p.assists, p.deaths, p.bot ? '–' : p.ping].map(v => h('td', {}, String(v)))))));
}

// --- Ekranlar ----------------------------------------------------------------------------
const foot = () => h('div', { class: 'foot' }, h('button', { onclick: () => overlayShow(helpSheet(overlayHide)) }, 'Kontroller'), h('button', { onclick: () => overlayShow(settingsSheet(overlayHide)) }, 'Ayarlar'));
const sideRight = () => h('aside', { class: 'side right', 'aria-label': 'Hangar' }, hangar(() => { if (room) net.send({ t: 'loadout', plane: pref.plane, loadout: loadout() }); }));

function home() {
  screen = 'home'; overlay = null; ui.className = 'menu'; input.enable(false);
  const name = h('input', { type: 'text', maxlength: '16', placeholder: 'Pilot', value: pref.name, autocomplete: 'off', oninput: e => { pref.name = e.target.value; store.set('name', pref.name); } });
  const code = h('input', { type: 'text', class: 'code-in', maxlength: '5', placeholder: 'KOD', 'aria-label': 'Oda kodu', value: invite, autocomplete: 'off', onkeydown: e => { if (e.key === 'Enter') join(code.value); } });
  ui.replaceChildren(h('main', { class: 'side left' },
    h('header', {}, h('h1', { class: 'brand' }, 'AIR', h('br'), 'GLADIATORS'), h('p', {}, 'Uçağını seç, füzeni yükle, havalan.')),
    h('label', { class: 'f' }, 'Çağrı adın', name),
    invite && h('section', {}, h('h2', {}, `${invite} odasına davetlisin`), h('button', { class: 'btn go', onclick: () => join(invite) }, 'Odaya katıl')),
    !store.get('trained') && !invite && h('section', {}, h('h2', {}, 'İlk uçuşun mu?'), h('p', { class: 'note' }, 'Dönmeyi, füze atmayı ve füzeden kaçmayı 2 dakikada öğren.'), h('button', { class: 'btn go', onclick: e => train(e.target) }, 'Eğitim uçuşu')),
    h('section', {}, h('h2', {}, 'Botlara karşı'), select('Harita', MAPS, pref.map, v => { pref.map = v; store.set('map', v); world(v, 'gunduz'); }), select('Bot seviyesi', LEVELS, pref.level, v => { pref.level = v; store.set('level', v); }), h('button', { class: invite || !store.get('trained') ? 'btn' : 'btn go', onclick: e => quick(e.target) }, 'Hemen uç'), store.get('trained') && h('button', { class: 'btn', onclick: e => train(e.target) }, 'Eğitim uçuşu')),
    h('section', {}, h('h2', {}, 'Arkadaşlarla'), h('button', { class: 'btn', onclick: e => start(e.target, { t: 'create', settings: { map: pref.map, level: pref.level } }) }, 'Oda kur'), h('div', { class: 'row' }, code, h('button', { class: 'btn fix', onclick: () => join(code.value) }, 'Katıl'))),
    foot(), h('p', { class: 'note' }, 'Yükseklik verisi: Mapzen Terrain Tiles, SRTM (NASA), EU-DEM.')), sideRight());
}
const train = btn => start(btn, { t: 'quick', settings: { mode: 'egitim', map: pref.map, time: 30 } });
const quick = btn => start(btn, { t: 'quick', settings: { mode: 'ffa', map: pref.map, level: pref.level, fill: 6, time: 10, score: 10 } });
async function start(btn, msg) { audio.start(); btn && (btn.disabled = true); try { await net.connect(); net.send({ ...msg, name: pref.name, plane: pref.plane, loadout: loadout() }); } catch (e) { toast(e.message); } setTimeout(() => { if (btn) btn.disabled = false; }, 1500); }
function join(code) { code = (code || '').trim().toUpperCase(); if (code.length < 5) return toast('Beş haneli oda kodunu yaz.'); start(null, { t: 'join', code }); }
function world(map, time) { $('boot').classList.remove('off'); $('boot-bar').style.width = '35%'; return game.loadWorld(map, time).then(() => { $('boot-bar').style.width = '100%'; $('boot').classList.add('off'); }).catch(e => { $('boot').classList.add('off'); toast(e.message); }); }

function lobby() {
  screen = 'lobby'; ui.className = 'menu'; input.enable(false); const r = room, s = r.settings, host = r.host === r.you, set = o => net.send({ t: 'settings', settings: o }), team = s.mode === 'team', url = `${location.origin}/oda/${r.code}`;
  const keep = document.activeElement?.getAttribute?.('aria-label'), scroll = ui.querySelector('.scroll')?.scrollTop || 0;
  const nums = (a, f = v => v) => Object.fromEntries(a.map(v => [v, String(f(v))]));
  const left = h('main', { class: 'side left lobby' }, h('div', { class: 'scroll' },
    h('div', {}, h('p', { class: 'note' }, 'Oda kodu'), h('p', { class: 'roomcode' }, r.code)),
    h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Bağlantı kopyalandı.'); } catch { prompt('Bağlantıyı kopyala:', url); } } }, 'Davet bağlantısını kopyala'),
    h('section', {}, h('h2', {}, `Pilotlar (${r.players.length})`), h('ul', { class: 'players' }, [...r.players].sort((a, b) => team ? a.team - b.team : 0).map(p => h('li', { class: team ? 't' + p.team : '' }, h('span', { class: 'dot' }), h('span', { class: 'n' }, p.name + (p.id === r.you ? ' (sen)' : '')), h('span', { class: 'p' }, (p.id === r.host ? 'Oda sahibi, ' : '') + AIRCRAFT[p.plane].short)))),
      team && h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => net.send({ t: 'team', team: 0 }) }, 'Mavi takım'), h('button', { class: 'btn', onclick: () => net.send({ t: 'team', team: 1 }) }, 'Kırmızı takım'))),
    h('section', {}, h('h2', {}, 'Maç'), select('Oyun modu', PLAY_MODES, s.mode, v => set({ mode: v, score: v === 'team' ? 20 : 10 }), !host), h('p', { class: 'note' }, MODES[s.mode].desc), select('Harita', MAPS, s.map, v => set({ map: v }), !host), h('p', { class: 'note' }, MAPS[s.map].desc),
      h('div', { class: 'grid2' }, select('Günün saati', TIMES, s.daytime, v => set({ daytime: v }), !host), select('Bot seviyesi', LEVELS, s.level, v => set({ level: v }), !host),
        s.mode !== 'duel' && select('Botlarla tamamla', nums([0, 2, 4, 6, 8, 10, 12], v => v ? v + ' uçağa kadar' : 'Bot yok'), s.fill, v => set({ fill: +v }), !host), s.mode !== 'duel' && select('Skor hedefi', nums([5, 10, 15, 20, 30, 50]), s.score, v => set({ score: +v }), !host), select('Süre', nums([5, 10, 15, 20], v => v + ' dakika'), s.time, v => set({ time: +v }), !host))),
    foot()), h('section', { class: 'act' }, host ? h('button', { class: 'btn go', onclick: () => { audio.start(); net.send({ t: 'start' }); } }, 'Savaşı başlat') : h('p', {}, 'Oda sahibinin başlatması bekleniyor. Bu sırada uçağını hazırla.'), h('button', { class: 'btn', onclick: () => net.send({ t: 'leave' }) }, 'Odadan ayrıl')));
  const right = ui.querySelector('.right') || sideRight(), ov = overlay; ui.replaceChildren(left, right, ...(ov ? [ov] : [])); left.firstChild.scrollTop = scroll; if (keep) left.querySelector(`[aria-label="${keep}"]`)?.focus({ preventScroll: true });
}
function play() { screen = 'play'; overlay = null; ui.className = ''; ui.replaceChildren(); input.enable(true); document.activeElement?.blur?.(); }

function pause() {
  if (screen !== 'play' || room?.state === 'ended') return; const host = room.host === room.you;
  overlayShow(h('div', { class: 'sheet' }, h('h2', {}, 'Menü'), h('p', { class: 'note' }, `Oda ${room.code}. Maç arka planda sürüyor.`), h('button', { class: 'btn go', onclick: overlayHide }, 'Uçuşa dön'), h('button', { class: 'btn', onclick: loadoutSheet }, 'Uçak ve mühimmat'), h('button', { class: 'btn', onclick: () => overlayShow(helpSheet(pause)) }, 'Kontroller'), h('button', { class: 'btn', onclick: () => overlayShow(settingsSheet(pause)) }, 'Ayarlar'), room.lesson ? h('button', { class: 'btn', onclick: () => { net.send({ t: 'skip' }); overlayHide(); } }, 'Bu adımı atla') : host && h('button', { class: 'btn', onclick: () => net.send({ t: 'tolobby' }) }, 'Maçı bitir, lobiye dön'), h('button', { class: 'btn', onclick: () => net.send({ t: 'leave' }) }, 'Odadan ayrıl')));
}
function trainedSheet() { store.set('trained', true); overlayShow(h('div', { class: 'sheet' }, h('h2', {}, 'Hazırsın'), h('p', {}, 'Dönmeyi, füze ve top kullanmayı, füzeden kaçmayı öğrendin. İlk savaşın için acemi botlar iyi bir başlangıç.'), h('button', { class: 'btn go', onclick: e => { pref.level = 'acemi'; store.set('level', 'acemi'); again = () => quick(); net.send({ t: 'leave' }); } }, 'Botlara karşı uç'), h('button', { class: 'btn', onclick: () => net.send({ t: 'leave' }) }, 'Ana ekrana dön'))); }
let again = null;
function loadoutSheet() { overlayShow(h('div', { class: 'sheet' }, h('p', { class: 'note' }, 'Değişiklik bir sonraki kalkışta geçerli olur.'), hangar(() => net.send({ t: 'loadout', plane: pref.plane, loadout: loadout() })), h('button', { class: 'btn go', onclick: overlayHide }, 'Tamam'))); }
function results() {
  const r = room, res = r.result || {}, my = r.players.find(p => p.id === r.you), title = r.settings.mode === 'team' ? (res.team < 0 ? 'Berabere' : res.team === my?.team ? 'Takımın kazandı' : 'Takımın kaybetti') : res.winner === r.you ? 'Kazandın' : res.winner < 0 ? 'Berabere' : `${r.players.find(p => p.id === res.winner)?.name ?? ''} kazandı`;
  overlayShow(h('div', { class: 'sheet wide' }, h('h2', {}, title), scoreTable(), r.host === r.you ? h('button', { class: 'btn go', onclick: () => net.send({ t: 'tolobby' }) }, 'Lobiye dön') : h('p', { class: 'note' }, 'Birazdan lobiye dönülecek.'), h('button', { class: 'btn', onclick: () => net.send({ t: 'leave' }) }, 'Odadan ayrıl')));
}

// --- Sunucu mesajları ------------------------------------------------------------------------
function onRoom(m) {
  const was = room; room = m; world(m.settings.map, m.settings.daytime);
  if (m.state === 'lobby') { if (screen !== 'lobby') { overlay = null; if (game.mode === 'play') game.leave(); if (screen === 'home' || !was) history.replaceState(null, '', '/oda/' + m.code); } lobby(); return; }
  if (screen !== 'play') { history.replaceState(null, '', '/oda/' + m.code); play(); game.enter(m); if (!store.get('seenHelp')) { store.set('seenHelp', true); hud.say('Kontroller için Esc', '#ffc14d', 6000, 24); } } else { const started = was?.state === 'ended' && m.state === 'countdown'; if (started) overlayHide(); game.setRoom(m); }
  if (m.state === 'ended' && was?.state !== 'ended') results(); if (tabEl) tabEl.replaceChildren(scoreTable());
}
function toHome(msg) { room = null; if (game.mode === 'play') game.leave(); hud.clear(); history.replaceState(null, '', '/'); home(); game.setMenuPlane(pref.plane, loadout()); if (msg) toast(msg, 5000); }
const handlers = {
  snap: s => game.onSnap(s),
  msg: m => { if (m.t === 'room') onRoom(m); else if (m.t === 'ev') game.onEvents(m.k, m.l); else if (m.t === 'left') { toHome(); const f = again; again = null; f?.(); } else if (m.t === 'pings') { if (room) for (const [id, p] of m.l) { const q = room.players.find(x => x.id === id); if (q) q.ping = p; } } else if (m.t === 'err') { toast(m.msg); if (m.code === 'noroom' && invite) history.replaceState(null, '', '/'); } },
  lost: () => toHome('Sunucu bağlantısı koptu.'),
};

// --- Başlat -----------------------------------------------------------------------------------
// İlk açılışta ekran kartına göre makul bir kalite seç
function gpuName() { const gl = R.r.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'), n = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); return n.replace(/^ANGLE \([^,]*, /, '').replace(/ \(0x.*| Direct3D.*|,? ?D3D11.*/, ''); }
function guessQuality() { const n = gpuName(); return /RTX|RX [5-9]\d{3}|Apple M|Arc/.test(n) ? 'yuksek' : /UHD|Iris/.test(n) ? 'orta' : /Intel|Mali|Adreno|SwiftShader|Basic Render|llvmpipe/i.test(n) ? 'dusuk' : 'orta'; }
async function boot() {
  try { R = new Renderer($('view')); } catch (e) { $('boot-text').textContent = 'Oyun açılamadı. Güncel bir Chrome, Edge ya da Firefox ve WebGL2 gerekiyor. ' + e.message; return; }
  audio = new Audio(); audio.vol = pref.vol; input = new Input($('view')); input.invert = pref.invert; hud = new Hud($('hud')); net = new Net(handlers); R.setQuality(pref.quality || guessQuality());
  // Kaliteyi oyuncu seçmediyse ve oyun yavaş kalıyorsa bir kademe düşür
  R.onSlow = () => { const o = ['dusuk', 'orta', 'yuksek'], i = o.indexOf(R.qid); if (!pref.quality && i > 0) { R.setQuality(o[i - 1]); game.applyQuality(); } };
  game = new Game(R, net, audio, input, hud); game.assist = pref.assist; game.tips = pref.tips; game.onLessonDone = trainedSheet; game.onAssist = v => { pref.assist = v; store.set('assist', v); }; game.onMenu = pause; game.setMenuPlane(pref.plane, loadout()); window.__ag = { game, net, R };
  addEventListener('resize', () => R.resize()); addEventListener('pointerdown', () => audio.start(), { once: true });
  addEventListener('keydown', e => { if (e.code === 'Escape') { if (overlay && room?.state !== 'ended') overlayHide(); else pause(); } if (e.code === 'KeyL' && screen === 'play' && !overlay && !game.pred) loadoutSheet(); if (e.code === 'Tab' && screen === 'play' && !overlay && !tabEl) { tabEl = h('div', { class: 'tab-score' }, scoreTable()); ui.append(tabEl); } });
  addEventListener('keyup', e => { if (e.code === 'Tab') { tabEl?.remove(); tabEl = null; } }); addEventListener('blur', () => { tabEl?.remove(); tabEl = null; });
  let drag = null; const v = $('view'); v.addEventListener('pointerdown', e => { if (screen !== 'play') { drag = [e.clientX, e.clientY]; game.orbit.auto = false; v.setPointerCapture(e.pointerId); } }); v.addEventListener('pointermove', e => { if (!drag) return; game.orbit.az -= (e.clientX - drag[0]) * .006; game.orbit.el = Math.max(-.5, Math.min(1.2, game.orbit.el + (e.clientY - drag[1]) * .005)); drag = [e.clientX, e.clientY]; }); v.addEventListener('pointerup', () => { drag = null; }); v.addEventListener('wheel', e => { if (screen !== 'play') game.orbit.d = Math.max(.6, Math.min(1.8, game.orbit.d * (1 + e.deltaY * .0008))); }, { passive: true });
  home(); let last = performance.now();
  const loop = now => { requestAnimationFrame(loop); const dt = Math.min(.1, Math.max(0, (now - last) / 1000)); last = now; if (game.worldKey && game.map) { game.frame(dt, now); if (document.visibilityState === 'visible') R.adapt(dt); } };
  requestAnimationFrame(loop); await world(pref.map, 'gunduz'); if (invite && pref.name) join(invite);
}
boot(); export { RULES };
