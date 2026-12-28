'use strict';
const API = 'https://vviztmjacvdhqxehsqgx.supabase.co', KEY = 'sb_publishable_8IVVDZkd0KqrbUdA-_16KA_czdSGKGA'; // clave pública, pensada para ir en la web

// ---------- Utilidades ----------
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const group = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');
const eur = n => group(n) + ' €';
const sum = a => a.reduce((x, y) => x + y, 0);
const store = { get(k) { try { return localStorage.getItem('aum:' + k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('aum:' + k) : localStorage.setItem('aum:' + k, v); } catch { } } };
const cleanRoom = s => (s || '').normalize('NFD').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'principal';
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; if (e.showPopover) { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); } e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2600); }
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a.at(-1);

// ---------- Sonido ----------
let ac, muted = store.get('mute') === '1';
addEventListener('pointerdown', () => { try { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch { } });
function tone(f, d = .1, type = 'sine', v = .15, at = 0, to) {
  if (!ac || muted) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d);
}
const snd = {
  add: () => tone(520, .06, 'triangle'), take: () => tone(300, .06, 'triangle'), no: () => tone(140, .18, 'square', .06),
  tick: () => tone(900, .04, 'square', .05), open: () => { tone(210, .5, 'sawtooth', .14, 0, 38); tone(75, .35, 'sine', .4, .08, 40); },
  out: () => [880, 660, 880].forEach((f, i) => tone(f, .12, 'square', .08, i * .13)),
  turn: () => [392, 587, 784].forEach((f, i) => tone(f, .16, 'square', .07, i * .11)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, .28, 'triangle', .18, i * .1)), lose: () => [330, 262, 196].forEach((f, i) => tone(f, .32, 'triangle', .16, i * .16)),
};
const buzz = p => { if (!muted && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); };

// ---------- Servidor ----------
let room = cleanRoom(new URLSearchParams(location.search).get('sala')), token = null, S = null, skew = 0, fails = 0, seq = 0, applied = 0, acting = 0, lastAct = 0;
const now = () => Date.now() + skew;
async function rpc(fn, args, keepalive = false) {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify(args), keepalive, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
}
async function call(fn, args, before) {
  const isAct = fn === 'aum_act', n = ++seq, t0 = Date.now(), tk = token;
  if (isAct) { acting++; lastAct = n; }
  let r; try { r = await rpc(fn, args); } finally { if (isAct) acting--; }
  const t1 = Date.now();
  if (tk !== token) return r;                   // respuesta de una sala de la que ya hemos salido
  fails = 0; $('#net').hidden = true;
  if (r.gone) { leaveLocal(args.p_action === 'leave' ? '' : isOnline(room) ? 'Has estado un rato fuera y la partida ha terminado.' : 'Ya no estás en la sala.'); return r; }
  store.set('last', room + '|' + Date.now());
  if (r.now && n > applied && (isAct || (!acting && n > lastAct))) {
    applied = n; before?.();
    const s = r.now - (t0 + t1) / 2; skew = skew && Math.abs(s - skew) < 1500 ? skew + (s - skew) * .2 : s;
    if (r.same) return r;                       // nada nuevo desde la última vez
    S = r; if (S.phase === 'lobby') Object.assign(S.cfg, cfgFly, cfgWait); render();
  }
  return r;
}
async function act(action, data = {}, before) {
  try { const r = await call('aum_act', { p_room: room, p_token: token, p_action: action, p_data: data }, before); if (r.error) { toast(r.error); snd.no(); } return r; }
  catch { if (S) S.h = null; netFail(); return { error: 'red' }; }   // sin huella: la siguiente consulta trae el estado entero
}
function netFail() { if (++fails > 1) $('#net').hidden = false; }
let pollT, polling = false;
async function poll() {
  clearTimeout(pollT);
  if (!token || polling) return;
  if (!document.hidden) { polling = true; try { await call('aum_state', { p_room: room, p_token: token, p_h: (goneAt ? '!' : '') + (S?.h ?? '') }); } catch { netFail(); } polling = false; }
  if (token) pollT = setTimeout(poll, document.hidden ? 5000 : S?.phase === 'lobby' || S?.phase === 'end' ? 1600 : 1000);
}
document.addEventListener('visibilitychange', () => { document.hidden ? leaving() : returning(); if (!document.hidden) { poll(); awake(); ping(); if (hunt) seek(); } });
let wl; async function awake() { try { if ((token || hunt) && !document.hidden && (!wl || wl.released)) wl = await navigator.wakeLock?.request('screen'); } catch { } }

// ---------- Antitrampas ----------
// Avisa a la sala en cuanto esta pantalla deja de verse (otra aplicación, otra pestaña, móvil bloqueado) o, en un ordenador, al pasar a otra ventana.
let goneAt = 0, sigN = 0;
const desk = matchMedia('(hover:hover) and (pointer:fine)').matches, playing = () => S && S.phase !== 'lobby' && S.phase !== 'end', guard = () => S?.cfg.guard ?? 'fine';
const sig = () => sigN = Math.max(sigN + 1, Math.round(now()));
function leaving() {
  if (goneAt || !token) return; goneAt = Date.now(); if (timer) flush();
  rpc('aum_act', { p_room: room, p_token: token, p_action: 'away', p_data: { n: sig() } }, true).catch(() => { });
}
function returning() {
  if (!goneAt) return; const secs = (Date.now() - goneAt) / 1000; goneAt = 0; if (!token) return;
  if (playing() && guard() !== 'off' && S.me.side && S.sides.length > 1) toast(`Has salido de la pantalla (${Math.max(1, Math.round(secs))} s). Los demás han recibido un aviso.`);
  act('here', { n: sig(), secs });
}
if (desk) { addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) leaving(); }, 250)); addEventListener('focus', () => { if (!document.hidden) returning(); }); }
addEventListener('pagehide', leaving);
// Quién está fuera ahora y quién acaba de volver. Va encima del marcador de partidas, sin mover nada de sitio.
let exitsSeen = {}, backNote = '', backTill = 0;
function rOut() {
  const box = $('#outs'), on = playing() && guard() !== 'off' && S.sides.length > 1, ps = on ? S.players.filter(p => p.id !== S.me.id && p.side && side(p.side)?.money) : [];
  if (exitsSeen.game !== S.room + S.game) exitsSeen = { game: S.room + S.game, first: true };
  for (const p of ps) { const o = exitsSeen[p.id] ??= exitsSeen.first ? { n: p.exits, secs: p.outSecs } : { n: 0, secs: 0 };
    if (p.exits > o.n) { snd.out(); buzz([60, 50, 60]); }
    if (!p.away && (p.exits > o.n || p.outSecs > o.secs)) { backNote = `${p.name} ha vuelto: ${Math.max(1, p.outSecs - o.secs)} s fuera`; backTill = now() + 6000; }
    if (!p.away) o.secs = p.outSecs; o.n = p.exits; }
  exitsSeen.first = false;
  const out = ps.filter(p => p.away), one = out[0], secs = one?.awayAt ? Math.max(0, Math.round((now() - one.awayAt) / 1000)) : 0;
  const t = out.length > 1 ? `Fuera de la pantalla: ${list(out.map(p => p.name))}` : one ? (one.awayAt ? `${one.name} ha salido de la pantalla · ${secs} s` : `${one.name} no responde`) : now() < backTill ? backNote : '';
  box.hidden = !on || !t; box.classList.toggle('back', !one); setText(box.firstElementChild, t);
}

function leaveLocal(msg) {
  store.set('token:' + room, null); token = null; S = null; clearTimeout(pollT); wl?.release?.(); wl = null; key = ''; cfgWait = cfgFly = null; $('#menu').close();
  $('#net').hidden = true; store.set('last', null); live(false); $('#code').value = isCode(room) && msg ? room : ''; home(); show('home'); refresh(); if (msg) toast(msg);
}

// ---------- Pantallas ----------
let view = '';
function show(v) { if (v === view) return; view = v; if (v === 'home') ping(); $$('.view').forEach(e => e.hidden = e.id !== v); scrollTo(0, 0); }
const side = id => S.sides.find(x => x.id === id), myTurn = () => !!S.me.side && S.me.side === S.turn;
const teamed = () => S.cfg.mode === 'teams';
const who = x => x.team ? 'el ' + x.name.toLowerCase() : x.name, Who = x => x.team ? 'El ' + x.name.toLowerCase() : x.name, toWho = x => x.team ? 'al ' + x.name.toLowerCase() : 'a ' + x.name;
function render() {
  const v = S.phase === 'lobby' || S.phase === 'end' ? S.phase : 'game'; show(v); live(v === 'game'); rWins(); rOut();
  if (v === 'lobby') return rLobby(); if (v === 'end') return rEnd();
  const ph = S.phase === 'reveal' ? 'play' : S.phase; for (const p of ['rps', 'pick', 'play']) $('#' + p).hidden = p !== ph;
  setText($('#game .where'), S.phase === 'rps' ? '¿Quién pregunta?' : `Ronda ${S.round} de ${S.cfg.rounds}` + (S.level ? ` · ${LEVEL[S.level]}` : '') + (S.cat ? `\n${S.cat}` : ''));
  rScore(); ({ rps: rRps, pick: rPick, play: rPlay })[ph](); tick();
}
// Partidas ganadas en la sala: se mantienen de una partida a otra hasta que cada uno se sale.
function rWins() {
  const t = teamed() ? TEAMS.slice(0, S.cfg.teams).map((n, i) => [n[7].toUpperCase() + n.slice(8), S.teamWins[i]]) : S.players.map(p => [p.name, p.wins]), two = t.length === 2, sig = JSON.stringify(t);
  if (!two) t.sort((a, b) => b[1] - a[1]);
  const nm = x => h('span', { textContent: x[0] }), n = x => h('b', { textContent: x[1] });
  $$('.wins').forEach(e => { e.hidden = S.players.length < 2; if (e.dataset.sig === sig) return; e.dataset.sig = sig;
    e.replaceChildren(h('small', { textContent: 'Partidas' }), h('div', { className: two ? 'two' : '' }, ...(two ? [nm(t[0]), n(t[0]), '–', n(t[1]), nm(t[1])] : t.map(x => h('p', {}, nm(x), n(x)))))); });
}
// Etiqueta de cada bando: si está fuera ahora o cuántas veces ha salido en esta partida.
function outTag(x) {
  const ps = S.players.filter(p => p.side === x.id), n = sum(ps.map(p => p.exits || 0)); if (guard() === 'off' || S.sides.length < 2 || !ps.length) return '';
  return x.money && ps.some(p => p.id !== S.me.id && p.away) ? 'Fuera' : n ? many(n, 'salida', 'salidas') : '';
}
// Marcador: el dinero de cada bando, siempre a la vista. No adelanta el resultado antes de abrir las trampillas.
function rScore() {
  const ul = $('#score'), hide = S.phase === 'reveal' && !panelUp; ul.className = S.sides.length <= 2 ? 'duel' : '';
  while (ul.childElementCount < S.sides.length) ul.append(h('li', {}, h('span'), h('b'), h('em'))); while (ul.childElementCount > S.sides.length) ul.lastChild.remove();
  S.sides.forEach((x, i) => { const li = ul.children[i], on = S.phase !== 'rps' && x.id === S.turn, m = hide && on ? x.prev : x.money;
    li.className = `${on ? 'on ' : ''}${m && x.here ? '' : 'out '}${x.team ? 't' + x.team : ''}`; setText(li.children[0], x.name + (x.id === S.me.side ? (x.team ? ' (el tuyo)' : ' (tú)') : '')); setText(li.children[1], eur(m)); setText(li.children[2], outTag(x));
    if (on && ul.dataset.on !== x.id) { ul.dataset.on = x.id; ul.scrollTo({ left: li.offsetLeft - ul.offsetLeft - 20, behavior: 'smooth' }); } });
}

// Entrada
$$('.rain').forEach(r => { for (let i = 0; i < 16; i++) { const w = h('div', { className: 'wad' }), s = 34 + (i * 17) % 38;
  w.style.cssText = `--w:${s}px;--x:${(i * 37) % 92}%;--y:${20 + (i * 29) % 150}px;--t:${2.6 + (i % 5) * .7}s;--d:-${(i * 1.13) % 6}s;--r:${i % 2 ? 300 : -260}deg`; r.append(w); } });
const isOnline = r => /^o[0-9a-f]{10}$/.test(r);
const roomName = r => isOnline(r) ? 'Partida online' : r === 'principal' ? 'Sala principal' : 'Sala ' + r, isCode = r => /^\d{4}$/.test(r);
// Inicio: siempre se elige. Con enlace o QR sale además «Entrar en la sala X»; si este móvil ya tiene sitio en una, «Volver a la sala X».
let invited = false;
const seat = () => { const [r, at] = (store.get('last') || '').split('|'), t = r && store.get('token:' + r); return t && Date.now() - at < (isOnline(r) ? 40e3 : 3 * 3600e3) ? { room: r, token: t, at: +at } : null; };
const inTab = { get() { try { return sessionStorage.getItem('aum:live'); } catch { return null; } }, set(v) { try { sessionStorage.setItem('aum:live', v); } catch { } } };
function live(on) { inTab.set(on ? room : ''); }   // partida en marcha en esta pestaña
function home(r) {
  const st = seat(); invited = !!r; if (r) room = r; else history.replaceState(null, '', location.pathname);
  $('#invited').hidden = !invited; $('#online').classList.toggle('big', !invited); $('#online').classList.toggle('pale', invited); $('#create').classList.toggle('pale', !invited); setText($('#enter'), invited ? `Entrar en la ${roomName(room).toLowerCase()}` : '');
  $('#back').hidden = invited || !st; setText($('#back'), st ? `Volver a la ${roomName(st.room).toLowerCase()}` : '');
}
$('#name').value = store.get('name') || '';
$('#code').oninput = e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); };
async function busyHome(btn, f) {
  const t = btn.textContent, all = $$('#join button'); all.forEach(b => b.disabled = true); btn.textContent = 'Un momento…';
  try { await f(); } catch { toast('No hay conexión con el servidor. Prueba otra vez.'); }
  all.forEach(b => b.disabled = false); if (btn.textContent === 'Un momento…') btn.textContent = t;
}
// Recupera el sitio que este móvil tenía en la sala. Devuelve false si ya no lo tiene.
async function resume(r, t) { if ((await rpc('aum_state', { p_room: r, p_token: t })).gone) { store.set('token:' + r, null); return false; } room = r; begin(t); return true; }
async function enter(btn, fn, args) {
  if (!user && !$('#name').value.trim()) { toast('Escribe tu nombre'); return $('#name').focus(); }
  return busyHome(btn, async () => {
    if (!await ensureUser()) return;
    const old = seat(), mine = args.p_room && store.get('token:' + args.p_room);
    if (!mine || !await resume(args.p_room, mine)) {
      const r = await rpc(fn, { ...args, p_name: user.name, p_user: user.user }); if (r.error) return toast(r.error);
      room = r.room; store.set('token:' + room, r.token); begin(r.token);
    }
    leaveOld(old);
  });
}
// No se queda ocupando sitio en la sala anterior.
function leaveOld(old) { if (old && old.room !== room) { store.set('token:' + old.room, null); rpc('aum_act', { p_room: old.room, p_token: old.token, p_action: 'leave', p_data: {} }).catch(() => { }); } }
$('#enter').onclick = e => enter(e.currentTarget, 'aum_join', { p_room: room });
$('#back').onclick = e => { const st = seat(); if (st) busyHome(e.currentTarget, async () => { if (!await resume(st.room, st.token)) { store.set('last', null); home(isOnline(st.room) ? '' : st.room); toast(isOnline(st.room) ? 'Esa partida ya ha terminado.' : 'Ya no estabas en esa sala. Puedes volver a entrar.'); } }); };
$('#create').onclick = e => enter(e.currentTarget, 'aum_create', {});
$('#name').onkeydown = e => { if (e.key === 'Enter' && !invited && !isCode($('#code').value)) { e.preventDefault(); e.target.blur(); } };
$('#join').onsubmit = e => {
  e.preventDefault(); const c = $('#code').value; if (invited && !c) return $('#enter').click();
  if (!isCode(c)) { toast('El código tiene 4 cifras'); return $('#code').focus(); }
  enter($('#joinBtn'), 'aum_join', { p_room: c });
};
function begin(t) {
  token = t; applied = seq; skew = 0; fails = 0;
  history.replaceState(null, '', isOnline(room) ? location.pathname : '?sala=' + room);
  if (!isOnline(room)) drawQr(); goneAt = 0; poll().then(() => { if (token === t && !document.hidden) act('here', { n: sig(), secs: 0 }); }); awake();
}

// ---------- Perfil ----------
// Se crea solo con el nombre. El móvil guarda un secreto ("user"); la clave es opcional y sirve para entrar desde otro.
let user = null; try { user = JSON.parse(store.get('user')); if (!user?.user) user = null; } catch { }
const device = () => { let d = store.get('dev'); if (!d) store.set('dev', d = crypto.randomUUID()); return d; };
const TITLES = [[1, 'Novato'], [3, 'Concursante'], [6, 'Finalista'], [10, 'Experto'], [15, 'Maestro'], [22, 'Leyenda'], [30, 'Millonario']];
const from = l => 50 * l * (l - 1), levelOf = xp => Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2), titleOf = l => TITLES.findLast(([n]) => l >= n)[1];
const badge = xp => h('span', { className: 'lv', textContent: levelOf(xp || 0), ariaLabel: 'Nivel ' + levelOf(xp || 0) });
const xpBar = xp => { const l = levelOf(xp), i = h('i'); i.style.width = 100 * (xp - from(l)) / (from(l + 1) - from(l)) + '%'; return h('div', { className: 'xp' }, i); };
const KUDOS = { crack: ['👑', 'Crack'], cerebro: ['🧠', 'Cerebro'], valiente: ['🦁', 'Valiente'], majo: ['🤝', 'Buen rollo'] };
function setUser(u) { user = u; store.set('user', u && JSON.stringify(u)); if (u) store.set('name', u.name); rUser(); }
function rUser() {
  $('#nameBox').hidden = !!user; const c = $('#card'); c.hidden = !user; $('#taken').hidden = true; if (!user) return;
  const xp = user.xp || 0, l = levelOf(xp); c.replaceChildren(badge(xp), h('span', {}, h('b', { textContent: user.name }), h('small', { textContent: `Nivel ${l}, ${titleOf(l).toLowerCase()} · ${many(user.wins || 0, 'victoria', 'victorias')}` }), xpBar(xp)), h('em', { textContent: 'Mi perfil' }));
}
async function refresh() {     // pone al día el nivel que sale en el inicio
  if (!user) return; const u = user;
  try { const r = await rpc('aum_profile', { p_user: u.user }); if (user !== u) return; r.gone ? setUser(null) : setUser({ ...r, user: u.user }); } catch { }
}
async function ensureUser(name = $('#name').value.trim()) {
  if (user) return true;
  const t = device(), r = await rpc('aum_me', { p_user: t, p_name: name });
  if (!r.error) { setUser({ ...r, user: t }); return true; }
  if (!r.alt) toast(r.error); const k = $('#taken'); k.hidden = !r.alt;
  if (r.alt) { setText(k.children[0], `${r.error}. ¿Qué hacemos?`); setText($('#useAlt'), `Usar «${r.alt}»`); $('#useAlt').onclick = () => { $('#name').value = r.alt; k.hidden = true; }; $('#isMe').hidden = !r.key; }
  return false;
}
$('#name').addEventListener('input', () => { $('#taken').hidden = true; });
$('#card').onclick = () => openProfile(user.id);
const openLogin = () => { $('#prof').close(); const f = $('#loginF'); f.elements.name.value = $('#name').value; f.elements.pass.value = ''; setText(f.querySelector('.err'), ''); $('#login').showModal(); };
$('#haveOne').onclick = $('#isMe').onclick = openLogin;
$('#loginF').onsubmit = async e => {
  e.preventDefault(); const f = e.target, b = f.querySelector('button'), m = f.querySelector('.err'); b.disabled = true; setText(m, '');
  try { const r = await rpc('aum_login', { p_name: f.elements.name.value, p_pass: f.elements.pass.value }); if (r.error) setText(m, r.error); else { setUser(r); $('#login').close(); toast(`¡Hola otra vez, ${r.name}!`); } } catch { setText(m, 'No hay conexión con el servidor. Prueba otra vez.'); }
  b.disabled = false;
};
async function openProfile(id) {
  const box = $('#profBox'), d = $('#prof'); box.replaceChildren(h('p', { className: 'note', textContent: 'Cargando…' })); if (!d.open) d.showModal();
  let r; try { r = await rpc('aum_profile', { p_id: id, p_user: user?.user ?? null }); } catch { return box.replaceChildren(h('p', { textContent: 'No se ha podido cargar. Prueba otra vez.' })); }
  if (r.gone) return box.replaceChildren(h('p', { textContent: 'Ese perfil ya no existe.' }));
  const own = user?.id === r.id || (user && !user.id && r.key != null); if (own) setUser({ ...r, user: user.user });
  const l = levelOf(r.xp), st = (n, t) => h('li', {}, h('b', { textContent: n }), t), total = sum(Object.values(r.kudos));
  box.replaceChildren(...[h('header', {}, badge(r.xp), h('div', {}, h('h3', { textContent: r.name }), h('p', { textContent: titleOf(l) }))), xpBar(r.xp),
    h('p', { className: 'note', textContent: own ? `${many(r.xp, 'punto', 'puntos')}. Te faltan ${group(from(l + 1) - r.xp)} para el nivel ${l + 1}.` : many(r.xp, 'punto', 'puntos') }),
    h('ul', { className: 'stats' }, st(group(r.wins), r.wins === 1 ? 'victoria' : 'victorias'), st(group(r.games), r.games === 1 ? 'partida' : 'partidas'), st(r.pos ? r.pos + '.º' : '–', 'en el ranking online'), st(r.best ? eur(r.best) : '–', 'su mejor premio'.replace('su', own ? 'tu' : 'su'))),
    h('h4', { textContent: total ? `${many(total, 'elogio recibido', 'elogios recibidos')}` : 'Todavía sin elogios' }), h('ul', { className: 'kudos' }, ...Object.entries(KUDOS).map(([k, [e, t]]) => h('li', { className: r.kudos[k] ? '' : 'none' }, h('span', { textContent: e }), t, h('b', { textContent: r.kudos[k] || 0 })))),
    own ? ownBox(r) : null].filter(Boolean));
}
function ownBox(r) {
  const say = (e, t) => setText(e.querySelector('.err'), t), form = (label, props, btn, run) => { const f = h('form', {}, h('label', {}, label, h('input', props)), h('button', { textContent: btn }), h('p', { className: 'err', role: 'alert' }));
    f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true; say(f, ''); try { const x = await run(f.querySelector('input').value); if (x?.error) say(f, x.error); } catch { say(f, 'No hay conexión con el servidor.'); } b.disabled = false; }; return f; };
  let sure = false; const inRoom = !!token;
  return h('details', {}, h('summary', { textContent: 'Ajustes del perfil' }),
    form('Nombre', { maxLength: 16, value: r.name, autocomplete: 'off' }, 'Cambiar', async v => { const x = await rpc('aum_me', { p_user: user.user, p_name: v }); if (!x.error) { setUser({ ...x, user: user.user }); toast('Nombre cambiado'); openProfile(x.id); } return x; }),
    form(r.key ? 'Clave nueva' : 'Pon una clave para entrar desde otro móvil', { type: 'password', maxLength: 60, autocomplete: 'new-password', placeholder: '6 caracteres o más' }, 'Guardar', async v => { const x = await rpc('aum_key', { p_user: user.user, p_pass: v }); if (!x.error) { toast('Clave guardada'); openProfile(r.id); } return x; }),
    inRoom ? null : h('div', { className: 'acts' }, r.key ? h('button', { type: 'button', textContent: 'Salir de este perfil', onclick: () => { store.set('dev', null); setUser(null); $('#name').value = ''; store.set('name', null); $('#prof').close(); } }) : null,
      h('button', { type: 'button', className: 'danger', textContent: 'Borrar mi perfil', onclick: async e => { if (!sure) { sure = true; e.target.textContent = 'Se borra todo. Toca otra vez para confirmar'; return; }
        try { await rpc('aum_forget', { p_user: user.user }); store.set('dev', null); store.set('name', null); setUser(null); $('#name').value = ''; $('#prof').close(); toast('Perfil borrado'); } catch { toast('No hay conexión con el servidor.'); } } })));
}

// ---------- Online ----------
let crowd = null, homeT;
async function ping() {        // cuánta gente hay, mientras se está en el inicio o buscando
  clearTimeout(homeT); if (view !== 'home' && view !== 'search') return;
  if (!document.hidden) try { crowd = await rpc('aum_home', { p_user: user?.user ?? device() }); rCrowd(); } catch { }
  clearTimeout(homeT); if (view === 'home' || view === 'search') homeT = setTimeout(ping, view === 'search' ? 10000 : 20000);
}
function rCrowd() {
  if (!crowd) return; $('#on').hidden = false; setText($('#on span'), many(crowd.on, 'conectado', 'conectados'));
  setText($('#onNote'), crowd.wait ? `${crowd.wait === 1 ? 'Hay 1 persona' : `Hay ${group(crowd.wait)} personas`} buscando rival ahora mismo.` : 'Te buscamos un rival al azar.');
}
let hunt = null;               // búsqueda en marcha: { at, room, token, t }
$('#online').onclick = $('#other').onclick = async e => {
  const btn = e.currentTarget; if (hunt) return;
  if (btn.id === 'online') { if (!user && !$('#name').value.trim()) { toast('Escribe tu nombre'); return $('#name').focus(); } let ok = false; await busyHome(btn, async () => { ok = await ensureUser(); }); if (!ok) return; room = ''; leaveOld(seat()); store.set('last', null); }
  else { store.set('token:' + room, null); store.set('last', null); token = null; S = null; key = ''; clearTimeout(pollT); live(false); }
  history.replaceState(null, '', location.pathname); room = ''; hunt = { at: Date.now() }; show('search'); awake(); ping(); seek();
};
async function seek() {
  const me = hunt; if (!me || me.busy) return; clearTimeout(me.t); rHunt(); me.busy = true;
  if (!document.hidden) try {
    const r = await rpc('aum_online', { p_user: user.user }); if (hunt !== me) { if (r.token) quit(r); return; }
    if (r.error) { stopHunt(); return toast(r.error); }
    $('#net').hidden = true; me.room = r.room; me.token = r.token;
    if (r.phase !== 'lobby') { hunt = null; room = r.room; store.set('token:' + room, r.token); snd.turn(); buzz([80, 60, 80]); return begin(r.token); }
  } catch { $('#net').hidden = false; }
  me.busy = false; if (hunt === me) me.t = setTimeout(seek, 2000);
}
const quit = x => rpc('aum_act', { p_room: x.room, p_token: x.token, p_action: 'leave', p_data: {} }, true).catch(() => { });
function stopHunt() { const x = hunt; hunt = null; if (x) { clearTimeout(x.t); if (x.token) quit(x); } $('#net').hidden = true; wl?.release?.(); wl = null; home(); show('home'); refresh(); }
function rHunt() {
  if (!hunt) return; const s = Math.floor((Date.now() - hunt.at) / 1000), alone = s >= 15; setText($('#huntTime'), `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); $('#callMate').hidden = !alone;
  setText($('#huntNote'), alone ? 'Ahora no hay nadie más buscando. Deja esto abierto y empezará solo en cuanto entre alguien.' : `${crowd ? `${many(crowd.on, 'conectado', 'conectados')} ahora mismo. ` : ''}La partida empieza sola en cuanto aparezca alguien.`);
}
setInterval(rHunt, 1000);
$('#stopHunt').onclick = stopHunt;
$('#callMate').onclick = async () => { const url = location.origin + location.pathname; try { if (navigator.share) return await navigator.share({ title: 'Todo o Trampa', text: 'Estoy buscando rival en Todo o Trampa. Entra y dale a «Jugar online».', url }); await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch (e) { if (e.name !== 'AbortError') toast(url); } };
addEventListener('pagehide', () => { if (hunt?.token) quit(hunt); });

// Sala
{ const r = $('#rules').cloneNode(true); r.id = ''; $('#settings').append(r); }
const link = () => location.origin + location.pathname + '?sala=' + room;
function drawQr() { const q = qrcode(0, 'M'); q.addData(link()); q.make(); $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); }
$('#share').onclick = async () => {
  try { if (navigator.share) return await navigator.share({ title: 'Todo o Trampa', text: isCode(room) ? `¡Entra a jugar a Todo o Trampa! Sala ${room}` : '¡Entra a jugar a Todo o Trampa!', url: link() }); await navigator.clipboard.writeText(link()); toast('Enlace copiado'); }
  catch (e) { if (e.name !== 'AbortError') toast(link()); }
};
const JOKERS = { quitar: ['Descarte', 'Quita una respuesta falsa', 'Quitar una falsa'], tiempo: ['+30 segundos', 'Más tiempo solo para ti', '+30 segundos'], paracaidas: ['Paracaídas', 'Recuperas la mitad de lo que pierdas en esa pregunta', 'Paracaídas'] };
const LEVEL = ['', 'Fácil', 'Media', 'Difícil', 'Muy difícil'];
const TEAMS = ['Equipo naranja', 'Equipo verde', 'Equipo rosa', 'Equipo azul'];
const OPTS = {
  mode: [['solo', 'Cada uno por su cuenta'], ['teams', 'Por equipos']], teams: [2, 3, 4].map(v => [v, v + ' equipos']),
  money: [...[100000, 250000, 500000, 1000000].map(v => [v, eur(v)]), ['other', 'Otra']],
  level: [['sube', 'Va subiendo'], ['1', 'Fácil'], ['2', 'Media'], ['3', 'Difícil'], ['4', 'Muy difícil']],
  format: [['tv', 'Como en la tele'], ['mix', 'Mezcladas'], ['4', 'Siempre 4'], ['3', 'Siempre 3'], ['2', 'Siempre 2']], secs: [30, 45, 60, 90].map(v => [v, String(v)]),
  guard: [['fine', 'Avisar y castigar'], ['warn', 'Solo avisar'], ['off', 'Nada']],
};
let otherOpen = false;
// Los cambios se juntan y se envían de uno en uno; mientras, mandan sobre lo que diga el servidor.
let cfgWait = null, cfgFly = null, cfgT;
function setCfg(d) { cfgWait = { ...cfgWait, ...d }; S.cfg = { ...S.cfg, ...d }; rLobby(); clearTimeout(cfgT); cfgT = setTimeout(sendCfg, 250); }
async function sendCfg() { clearTimeout(cfgT); while (cfgFly) await cfgSent; if (!cfgWait) return; cfgFly = cfgWait; cfgWait = null; cfgSent = act('config', cfgFly, () => { cfgFly = null; }); await cfgSent; cfgFly = null; }
let cfgSent = null;
for (const seg of $$('#settings .seg')) { const k = seg.dataset.key;
  seg.append(...OPTS[k].map(([v, t]) => { const b = h('button', { type: 'button', textContent: t }); b.dataset.v = v;
    b.onclick = () => { if (k === 'money') { otherOpen = v === 'other'; if (otherOpen) { $('#moneyIn').value = group(S.cfg.money); rLobby(); return $('#moneyIn').select(); } } setCfg({ [k]: v }); }; return b; })); }
$('#moneyIn').oninput = e => { const d = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = d && group(d); };
$('#moneyIn').onchange = e => { const v = +e.target.value.replace(/\D/g, ''); if (!v) return; const m = Math.min(1e7, Math.max(1e4, Math.round(v / 1e4) * 1e4)); e.target.value = group(m); if (m !== v) toast('Ajustado a ' + eur(m)); setCfg({ money: m }); };
$('#moneyIn').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$$('[data-step]').forEach(b => b.onclick = () => setCfg({ rounds: Math.min(20, Math.max(1, S.cfg.rounds + +b.dataset.step)) }));
$('#jokerCfg').append(...Object.entries(JOKERS).map(([k, [t, d]]) => { const i = h('input', { type: 'checkbox', id: 'j-' + k });
  i.onchange = () => setCfg({ jokers: Object.keys(JOKERS).filter(x => $('#j-' + x).checked) }); return h('label', { className: 'sw' }, h('span', {}, h('b', { textContent: t }), h('small', { textContent: d })), i); }));
$('#voteCfg').onchange = e => setCfg({ vote: e.target.checked });
$('#start').onclick = async e => { e.target.disabled = true; await sendCfg(); await act('start'); e.target.disabled = false; };

function rLobby() {
  const { cfg, me } = S, admin = S.players.find(p => p.admin);
  setText($('#lobbyTitle'), roomName(S.room)); $('#codeBox').hidden = !isCode(S.room); setText($('#codeBox b'), S.room); setText($('#count'), S.players.length === 1 ? 'Estás solo en la sala' : `${S.players.length} personas en la sala`);
  const T = teamed(), box0 = $('#people'), sig = JSON.stringify([S.players, T, cfg.teams, me.admin, guard()]);
  if (box0.dataset.sig !== sig) { box0.dataset.sig = sig; box0.className = T ? 'teams' : '';
    const tag = p => p.admin && !p.away && (p.guarded || guard() === 'off') ? h('small', { textContent: T ? 'admin' : 'administrador' }) : p.away ? h('small', { textContent: 'ausente' }) : !p.guarded && guard() !== 'off' ? h('small', { className: 'old', textContent: 'debe recargar' }) : null;
    const kick = p => me.admin && p.id !== me.id ? h('button', { textContent: '×', ariaLabel: 'Echar a ' + p.name, onclick: () => act('kick', { id: p.id }) }) : null;
    const nm = p => h('span', { textContent: p.name + (p.id === me.id ? ' (tú)' : '') });
    box0.replaceChildren(...(!T ? S.players.map(p => h('li', { className: p.away ? 'off' : '' }, nm(p), tag(p), kick(p))) :
      TEAMS.slice(0, cfg.teams).map((t, i) => h('li', { className: `team t${i + 1}` }, h('b', { textContent: t }), ...S.players.filter(p => p.team === i + 1).map(p => h('div', {}, nm(p), tag(p),
        me.admin && p.id !== me.id ? h('button', { textContent: '⇄', ariaLabel: `Cambiar a ${p.name} de equipo`, onclick: () => act('team', { id: p.id, team: p.team % cfg.teams + 1 }) }) : null, kick(p))),
        me.team !== i + 1 ? h('button', { className: 'joinT', textContent: 'Unirme', onclick: () => act('team', { team: i + 1 }) }) : null)))); }
  $('#fs').disabled = !me.admin; setText($('#setTitle'), me.admin ? 'Configura la partida' : 'La partida');
  const preset = OPTS.money.some(([v]) => v === cfg.money) && !otherOpen;
  $$('#settings .seg').forEach(s => { const k = s.dataset.key; [...s.children].forEach(b => b.ariaPressed = String(k === 'money' && !preset ? b.dataset.v === 'other' : b.dataset.v === String(cfg[k] ?? (k === 'guard' ? 'fine' : 'sube')))); });
  $('[data-key=teams]').hidden = !T; setText($('#l-rounds'), T ? 'Preguntas para cada equipo' : 'Preguntas para cada uno');
  $('.other').hidden = preset; if (!preset && document.activeElement !== $('#moneyIn')) $('#moneyIn').value = group(cfg.money);
  const a = Math.ceil(cfg.rounds / 2), b = Math.max(0, cfg.rounds - a - 1);
  setText($('#formatNote'), cfg.format === 'tv' ? (cfg.rounds === 1 ? 'Una sola pregunta con 4 trampillas.' : `${a} con 4 trampillas, ${b ? b + ' con 3 y ' : ''}la última con 2.`) : cfg.format === 'mix' ? 'Cada ronda tiene 2, 3 o 4 trampillas al azar.' : cfg.format === '2' ? 'Todo a una sola respuesta, sin red.' : '');
  setText($('#levelNote'), (cfg.level ?? 'sube') === 'sube' ? 'Empieza con fáciles y acaba con muy difíciles.' : ''); setText($('#rounds'), String(cfg.rounds));
  setText($('#guardNote'), guard() === 'fine' ? 'Todos reciben un aviso. Si sale más de 3 segundos en su pregunta, se le cierran las trampillas y pierde lo que no haya colocado.' : guard() === 'warn' ? 'Todos reciben un aviso, sin castigo.' : '');
  for (const k in JOKERS) $('#j-' + k).checked = cfg.jokers.includes(k); $('#voteCfg').checked = cfg.vote;
  const cats = ['Todos', ...S.cats || []], box = $('#cats'); if (box.childElementCount !== cats.length) box.replaceChildren(...cats.map((c, i) => h('button', { type: 'button', textContent: c, onclick: () => {
    const now = S.cfg.cats, on = !i ? [] : now.includes(c) ? now.filter(x => x !== c) : [...now, c]; setCfg({ cats: on.length === S.cats.length ? [] : on }); } })));
  [...box.children].forEach((e, i) => e.ariaPressed = String(i ? cfg.cats.includes(e.textContent) : !cfg.cats.length)); setText($('#catsNote'), !me.admin ? '' : cfg.cats.length ? 'Toca más temas para sumarlos.' : 'Toca un tema para jugar solo con ese.');
  $('#start').hidden = !me.admin; setText($('#waitAdmin'), me.admin ? '' : `Esperando a que ${admin?.name ?? 'el administrador'} empiece la partida`);
}

// Online
const rival = () => S.players.find(p => p.id !== S.me.id), mine = () => S.players.find(p => p.id === S.me.id);
const versus = () => { const x = rival(); return x ? `Juegas contra ${x.name}, nivel ${levelOf(x.xp || 0)}. ` : ''; };

// Piedra, papel o tijera
let key = '', panelUp = false;
const HAND = { piedra: ['✊', 'Piedra'], papel: ['✋', 'Papel'], tijera: ['✌️', 'Tijera'] };
$('#throws').append(...Object.entries(HAND).map(([k, [e, t]]) => h('button', { type: 'button', onclick: () => { const x = side(S.me.side); if (!x || x.thrown) return; x.thrown = true; x.throw = k; snd.add(); buzz(20); rRps(); act('throw', { t: k, no: S.rpsNo }); } }, h('span', { textContent: e }), t)));
function rRps() {
  const k = `r${S.game}-${S.rpsNo}-${S.rpsShow}`, me = side(S.me.side), inIt = me && S.sides.filter(x => x.contender || (S.rpsShow && x.throw)).includes(me);
  if (key !== k) { key = k; if (S.rpsShow) buzz([30, 200, 30, 200, 60]); }
  const drum = S.rpsShow && now() - S.started < 1100, cont = S.sides.filter(x => S.rpsShow ? x.throw : x.contender), winners = cont.filter(x => x.contender), done = S.rpsShow && !drum, first = side(S.first);
  setText($('#rps h2'), done ? (S.rpsNote === 'tie' ? '¡Empate! Otra vez' : winners.length === 1 ? (winners[0] === me ? (me.team ? '¡Ganáis!' : '¡Ganas!') : `Gana ${who(winners[0])}`) : `Siguen ${list(winners.map(who))}`) : 'Piedra, papel o tijera');
  setText($('#rps .sub'), done ? (S.rpsNote === 'luck' ? 'Demasiados empates: lo decide el azar. ' : '') + (first ? `La primera pregunta es para ${first === me ? (me.team ? 'vosotros' : 'ti') : who(first)}.` : '') : drum ? '¡Ya!' : inIt ? (me.thrown ? 'Esperando a los demás…' : S.rpsNo === 1 ? `${S.online ? versus() : ''}Elige rápido. Quien gana pregunta: la primera es para ${S.sides.length > 2 ? 'otro' : 'el otro'}.` : 'Elige otra vez.') : 'Mira quién gana.');
  $('#throws').hidden = S.rpsShow || !inIt || me.thrown; $('#warn').hidden = guard() === 'off' || S.sides.length < 2; setText($('#warn'), guard() === 'fine' ? 'No salgas de esta pantalla: se avisa a todos y, si es en tu pregunta, se te cierran las trampillas.' : 'Si sales de esta pantalla, se avisa a todos.');
  $('#duel').replaceChildren(...cont.map(x => h('li', { className: drum ? 'shake' : done && S.rpsNote !== 'tie' ? (x.contender ? 'win' : 'lost') : '' },
    h('span', { textContent: done ? HAND[x.throw][0] : S.rpsShow ? '✊' : x.throw ? HAND[x.throw][0] : x.thrown ? '👍' : '…' }), x.name, h('small', { textContent: S.rpsShow ? '' : x.thrown ? 'Listo' : 'Eligiendo' }))));
  if (done && $('#duel').dataset.k !== k) { $('#duel').dataset.k = k; S.rpsNote === 'tie' ? snd.no() : winners.includes(me) ? snd.win() : snd.add(); }
}

// Tema
function rPick() {
  const k = 't' + S.tseq, mineT = myTurn(), box = $('#pickBtns');
  if (key !== k) { key = k; box.replaceChildren(...S.pickCats.map((c, i) => h('button', { type: 'button', textContent: c, onclick: () => { snd.add(); [...box.children].forEach(b => b.disabled = true); act('pick', { i, t: S.tseq }); } }))); if (mineT) yourTurn(); }
  setText($('#pick h2'), mineT ? '¡Te toca! Elige tema' : `${Who(side(S.turn))} elige tema`); if (!mineT) [...box.children].forEach(b => b.disabled = true);
}
let cued = '';
function yourTurn() { const c = S.game + '-' + S.tseq; if (cued === c) return; cued = c; if (S.phase === 'play') toast('¡Te toca!'); snd.turn(); buzz([80, 60, 80]); }

// Pregunta. "pend" es lo que has tocado y aún no ha salido; "fly", lo que va de camino al servidor.
let pend = [], fly = null, by = 1, armed = null, timer = null, flying = null, revealSeen = -1, busy = false;
const money = () => side(S.turn).money;
const at = i => S.bet[i] + (S.phase === 'play' ? (pend[i] || 0) + (fly?.[i] || 0) : 0);
const bets = () => S.opts.map((_, i) => at(i)), hand = () => money() - sum(bets());
const canBet = () => S?.phase === 'play' && myTurn() && !busy && now() < S.deadline + S.extra * 1000;
$('#by').append(...[[1, '1 fajo'], [5, '5'], [0, 'Todo']].map(([v, t]) => { const b = h('button', { type: 'button', textContent: t, onclick: () => { by = v; rDock(); } }); b.dataset.v = v; return b; }));

function put(i, dir) {
  if (!canBet() || i === S.removed) return;
  const step = by ? by * S.bundle : Infinity, t = $('#traps').children[i], b = bets(), nope = m => { toast(m); snd.no(); buzz(40); t.classList.remove('nope'); void t.offsetWidth; t.classList.add('nope'); };
  if (dir > 0) {
    if (!hand()) return nope('Ya no te queda dinero en la mano');
    if (!b[i] && b.filter((v, j) => !v && j !== S.removed).length === 1) return nope('Siempre tiene que quedar una vacía');
    pend[i] += Math.min(step, hand()); snd.add();
  } else { if (!b[i]) return; pend[i] -= Math.min(step, b[i]); snd.take(); }
  buzz(8); clearTimeout(timer); timer = setTimeout(flush, 200); rTraps(); rDock();
}
async function flush() {
  clearTimeout(timer); timer = null; while (flying) await flying;
  if (S?.phase !== 'play' || !pend.some(Boolean)) return;
  fly = pend; pend = fly.map(() => 0); flying = act('bet', { d: fly, t: S.tseq }, () => { fly = null; }); await flying; flying = null;
  if (fly) { fly = null; if (S?.phase === 'play') { rTraps(); rDock(); } }
}

function rPlay() {
  const k = 'q' + S.tseq;
  if (key !== k) {
    key = k; pend = S.opts.map(() => 0); fly = null; clearTimeout(timer); timer = null; armed = null; revealSeen = -1; panelUp = false; busy = false; $('#result').hidden = true;
    if (myTurn() && S.phase === 'play') yourTurn();
    $('#q').textContent = S.q; const box = $('#traps'); box.className = 'n' + S.opts.length;
    box.replaceChildren(...S.opts.map((o, i) => h('div', { className: 'trap' }, h('div', { className: 'ans' + (o.length > 20 ? ' long' : ''), textContent: o }),
      h('button', { className: 'shaft', type: 'button', ariaLabel: 'Poner dinero en ' + o, onclick: () => put(i, 1) }, h('div', { className: 'pile' }), h('div', { className: 'doors' }, h('i'), h('i'))),
      h('div', { className: 'ctl' }, h('button', { type: 'button', textContent: '−', ariaLabel: 'Quitar dinero de ' + o, onclick: () => put(i, -1) }), h('b'), h('button', { type: 'button', textContent: '+', ariaLabel: 'Añadir dinero a ' + o, onclick: () => put(i, 1) })))));
    rScore();
  }
  rTraps(); rDock();
}
function rTraps() {
  $('#traps').classList.toggle('still', !canBet());
  [...$('#traps').children].forEach((t, i) => {
    const v = at(i), n = Math.min(60, Math.ceil(v / S.bundle)), p = t.querySelector('.pile'), no = S.removed === i;
    while (p.childElementCount < n) p.append(h('div', { className: 'wad' })); while (p.childElementCount > n) p.lastChild.remove();
    p.classList.toggle('many', n > 16); t.classList.toggle('empty', !v); t.classList.toggle('gone', no && S.phase === 'play');
    if (!t.classList.contains('open')) setText(t.querySelector('b'), v ? eur(v) : no ? 'Es falsa' : 'Vacía');
    const [m, , a] = t.querySelector('.ctl').children; m.disabled = !v; a.disabled = no;
  });
}
function rDock() {
  const play = S.phase === 'play', live = play && myTurn(), x = side(S.turn); $('#dock').hidden = !live; $('#wait').hidden = live || !play;
  if (!play) return;
  const left = hand();
  if (live) {
    setText($('#handAmt'), eur(left)); [...$('#by').children].forEach(b => b.ariaPressed = String(+b.dataset.v === by));
    const b = $('#lock'); b.disabled = left > 0 || busy; setText(b, left ? `Te falta colocar ${eur(left)}` : 'Confirmar');
    const sig = JSON.stringify([x.jokers, armed, S.chute, S.extra, S.removed, S.cfg.jokers]); if ($('#jokers').dataset.sig === sig) return; $('#jokers').dataset.sig = sig;
    $('#jokers').replaceChildren(...S.cfg.jokers.map(j => { const has = x.jokers.includes(j), on = j === 'paracaidas' ? S.chute : j === 'tiempo' ? S.extra > 0 : S.removed != null;
      return h('button', { type: 'button', disabled: !has || (j === 'quitar' && S.opts.length < 3), className: on ? 'on' : armed === j ? 'arm' : '', textContent: armed === j ? 'Toca otra vez' : on && j === 'paracaidas' ? 'Paracaídas puesto' : JOKERS[j][2], onclick: () => joker(j) }); }));
  } else {
    const w = $('#wait').children, used = [S.removed != null && 'descarte', S.extra && '+30 segundos', S.chute && 'paracaídas'].filter(Boolean);
    setText(w[0], `Juega ${who(x)}`);
    setText(w[1], S.online && rival()?.away ? `${rival().name} no responde. Si no vuelve en unos segundos, ganas tú.` : (left ? `Le quedan por colocar ${eur(left)}` : 'Lo tiene todo colocado') + (used.length ? ` · Usa ${list(used)}` : ''));
  }
}
let armT;
async function joker(j) {
  if (!canBet()) return; clearTimeout(armT);
  if (armed !== j) { armed = j; armT = setTimeout(() => { armed = null; if (S?.phase === 'play') rDock(); }, 3500); return rDock(); }
  armed = null; if (j === 'quitar') { busy = true; await flush(); while (flying) await flying; } // cambia las trampillas: espera a que llegue todo
  const had = sum(bets()), r = await act('joker', { j, t: S.tseq }); busy = false;
  if (S?.phase !== 'play') return;
  if (!r.error) { snd.win(); if (j === 'quitar' && had && !sum(bets())) toast('Reparte de nuevo: una tiene que quedar vacía'); }
  rTraps(); rDock();
}
$('#lock').onclick = async () => {
  if (!canBet() || hand()) return; busy = true; rDock(); await flush(); while (flying) await flying;
  if (S?.phase === 'play') await act('lock', { t: S.tseq }); busy = false; buzz(25); if (S?.phase === 'play') { rTraps(); rDock(); }
};

// Apertura de trampillas: todos los móviles calculan el mismo orden y los mismos tiempos.
function reveal() {
  const bad = S.opts.map((_, i) => i).filter(i => i !== S.correct).sort((a, b) => S.bet[a] - S.bet[b] || a - b), t = now() - S.started;
  const when = bad.map((_, i) => 1300 + i * 1700 + (i === bad.length - 1 ? 1000 : 0)), end = when.at(-1) + 1300, open = when.filter(x => t >= x).length;
  if (open !== revealSeen) { if (open > Math.max(0, revealSeen)) { snd.open(); buzz(S.bet[bad[open - 1]] ? [60, 40, 120] : 30); } revealSeen = open; }
  [...$('#traps').children].forEach((e, i) => { const k = bad.indexOf(i), isOpen = k >= 0 && k < open; e.classList.toggle('open', isOpen); e.classList.toggle('next', open < bad.length && !isOpen); e.classList.toggle('right', t >= end - 700 && i === S.correct);
    if (isOpen) setText(e.querySelector('b'), S.bet[i] ? '−' + eur(S.bet[i]) : 'Falsa'); });
  setText($('#clock'), ''); $('#game .time').style.visibility = 'hidden';
  if (t < end) return;
  const x = side(S.turn), box = $('#result'), mineT = myTurn(), alive = S.sides.filter(s => s.money > 0 && s.here), nx = alive.find(s => S.sides.indexOf(s) > S.sides.indexOf(x));
  const won = alive.length === 1 && S.sides.length > 1 && alive[0], last = !alive.length || won || (!nx && S.round >= S.cfg.rounds), then = nx || alive[0];
  if (!panelUp) {
    panelUp = true; box.hidden = false; const saved = x.money - S.bet[S.correct], verb = mineT ? (teamed() ? 'Salváis' : 'Salvas') : `${Who(x)} salva`;
    box.querySelector('h3').textContent = !x.money ? (mineT ? (teamed() ? 'Os quedáis sin nada' : 'Te quedas sin nada') : `${Who(x)} se queda sin nada`) : x.money === x.prev && !saved ? (mineT ? '¡Todo a salvo!' : `${Who(x)} lo salva todo`) : `${verb} ${eur(x.money)}`;
    box.querySelector('p').textContent = saved > 0 ? `El paracaídas devuelve ${eur(saved)}.` : x.money < x.prev ? `Se han ido ${eur(x.prev - x.money)}.` : `Sigue${mineT ? (teamed() ? 'is' : 's') : ''} con ${eur(x.money)}.`.replace('Sigueis', 'Seguís');
    if (S.foul) box.querySelector('p').prepend(h('b', { textContent: mineT && !teamed() ? 'Has salido de la pantalla en tu pregunta. ' : `${Who(x)} ha salido de la pantalla en su pregunta. ` }));
    if (won) box.querySelector('p').append(' ', h('b', { textContent: won.id !== S.me.side ? `Gana ${who(won)}.` : teamed() ? '¡Habéis ganado!' : '¡Has ganado!' }));
    x.money ? snd.win() : snd.lose(); rScore();
  }
  const s = Math.max(0, Math.ceil((S.deadline - now()) / 1000)), b = $('#next'), ok = S.online && mine()?.ready; b.hidden = !S.me.admin && !S.online; b.disabled = !!ok; setText(b, ok ? `Esperando a ${rival()?.name ?? 'tu rival'}` : last ? 'Ver el resultado final' : S.online ? 'Seguir' : S.sides.length === 1 ? 'Siguiente pregunta' : 'Siguiente turno');
  setText(box.querySelector('small'), (last ? 'Resultado final' : S.sides.length === 1 ? 'Siguiente pregunta' : then.id === S.me.side ? (teamed() ? 'Os toca' : 'Te toca') : `Le toca ${toWho(then)}`) + ` en ${s} s`);
}
$('#next').onclick = async e => { const b = e.currentTarget; b.disabled = true; await act('next'); if (!S?.online) b.disabled = false; };

// Final
function outNote(x) { const ps = S.players.filter(p => p.side === x.id && p.exits), n = sum(ps.map(p => p.exits)); return n && guard() !== 'off' && S.sides.length > 1 ? h('small', { textContent: `Salió de la pantalla ${many(n, 'vez', 'veces')} (${sum(ps.map(p => p.outSecs))} s)` }) : null; }
function rEnd() {
  const k = 'e' + S.game, r = [...S.sides].sort((a, b) => b.won - a.won || a.quit - b.quit || b.money - a.money || (b.out || 99) - (a.out || 99)), top = r[0]?.money || 0, w = r.filter(p => p.won), admin = S.players.find(p => p.admin);
  if (key !== k) { key = k; const won = w.some(p => p.id === S.me.side); $('#end h2').textContent = S.online && !S.round ? 'Tu rival se ha ido' : !w.length ? 'Nadie salva nada' : S.sides.length === 1 ? 'Te llevas' : won && w.length === 1 ? (teamed() ? '¡Habéis ganado!' : '¡Has ganado!') : w.length > 1 ? `Empatan ${list(w.map(who))}` : `Gana ${who(w[0])}`;
    $('#end .prize').textContent = S.online && !S.round ? 'No cuenta como partida' : w.length ? eur(top) : 'La casa gana'; $('#end .stage').hidden = !w.length;
    let pos = 0, prev; $('#end .rank').replaceChildren(...r.map((p, i) => { if (!prev || prev.money !== p.money || prev.out !== p.out || prev.quit !== p.quit) pos = i + 1; prev = p; const mates = p.team ? S.players.filter(q => q.side === p.id).map(q => q.name) : [];
      return h('li', { className: (p.id === S.me.side ? 'me ' : '') + (p.money && !p.quit ? '' : 'zero') }, h('span', { textContent: pos }), h('span', {}, p.name + (mates.length ? `: ${list(mates)}` : ''), outNote(p)), h('b', { textContent: p.quit ? 'Se fue' : p.money || !p.out ? eur(p.money) : `Cayó en la ronda ${p.out}` })); }));
    $('#end .rank').hidden = S.online && !S.round; won ? snd.win() : snd.lose(); rGain(); seenK = S.kudos.length; }
  rPraise(); const on = S.online, x = on && rival(), ready = on && mine()?.ready; $('#other').hidden = !on; $('#other').className = x ? 'pale' : 'big';
  $('#again').hidden = on ? !x : !S.me.admin; $('#again').disabled = !!ready; setText($('#again'), on ? (ready ? `Esperando a ${x?.name ?? 'tu rival'}` : 'Revancha') : 'Jugar otra vez');
  setText($('#waitAgain'), on ? (x ? (x.ready ? `${x.name} quiere la revancha` : '') : S.round ? 'Tu rival ya se ha ido' : '') : S.me.admin ? '' : `Esperando a que ${admin?.name ?? 'el administrador'} prepare otra`);
}
$('#again').onclick = () => act(S.online ? 'again' : 'lobby');
// Puntos de la partida y nivel
function rGain() {
  const box = $('#gain'), xp = mine()?.xp, g = S.me.gain; box.hidden = xp == null || !g; if (box.hidden) return;
  const l = levelOf(xp), up = levelOf(xp - g) < l; if (user) setUser({ ...user, xp, wins: (user.wins || 0) });
  box.replaceChildren(badge(xp), h('div', {}, h('b', { textContent: up ? `¡Subes al nivel ${l}!` : `+${g} puntos` }), xpBar(xp), h('small', { textContent: `${up ? `+${g} puntos. ` : ''}${titleOf(l)}. Te faltan ${group(from(l + 1) - xp)} para el nivel ${l + 1}.` })));
}
// Elogios: uno por persona y partida, de una lista fija.
let seenK = 0;
function rPraise() {
  const box = $('#praise'), my = S.me.uid, seen = new Set([my]), who = !my || (S.online && !S.round) ? [] : [...S.sides.filter(x => S.online && x.uid), ...S.players.filter(p => p.side)].filter(p => p.uid && !seen.has(p.uid) && seen.add(p.uid)).slice(0, 12);
  if (S.kudos.length > seenK) { for (const k of S.kudos.slice(seenK)) if (k.dst === my) { toast(`${S.players.find(p => p.uid === k.src)?.name ?? 'Tu rival'} te da un elogio: ${KUDOS[k.kind].join(' ')}`); snd.win(); } seenK = S.kudos.length; }
  const sig = JSON.stringify([S.game, who.map(p => p.uid), S.kudos]); if (box.dataset.sig === sig) return; box.dataset.sig = sig; box.hidden = !who.length; $('#end').classList.toggle('one', who.length === 1);
  box.replaceChildren(...who.flatMap(p => { const gave = S.kudos.find(k => k.src === my && k.dst === p.uid)?.kind, got = S.kudos.find(k => k.src === p.uid && k.dst === my)?.kind;
    return [h('h3', { textContent: gave ? `Has elogiado a ${p.name}` : `Dale un elogio a ${p.name}` }), got ? h('p', { textContent: `${p.name} te ha dado: ${KUDOS[got].join(' ')}` }) : null, h('div', { className: 'kudoRow' }, ...Object.entries(KUDOS).map(([k, [e, t]]) => h('button', { type: 'button', disabled: !!gave, className: gave === k ? 'on' : '', onclick: ev => { [...ev.currentTarget.parentNode.children].forEach(b => b.disabled = true); ev.currentTarget.classList.add('on'); snd.add(); act('kudo', { to: p.id, kind: k }).then(r => { if (r.error) { box.dataset.sig = ''; if (S?.phase === 'end') rPraise(); } }); } }, h('span', { textContent: e }), t)))].filter(Boolean); }));
}

// ---------- Ranking ----------
const many = (n, a, b) => `${group(n)} ${n === 1 ? a : b}`;
const RANKS = { online: ['Online', 'Todavía no ha ganado nadie online. ¡Sé el primero!'], week: ['Semana', 'Esta semana aún no ha ganado nadie online.'], friends: ['Amigos', 'Todavía no ha ganado nadie en salas con amigos.'] };
let rankKind = '';
$('#rankTabs').append(...Object.entries(RANKS).map(([k, [t]]) => { const b = h('button', { type: 'button', textContent: t, onclick: () => openRank(k) }); b.dataset.v = k; return b; }));
async function openRank(kind) {
  rankKind = RANKS[kind] ? kind : rankKind || (S && !S.online ? 'friends' : 'online'); const k = rankKind; [...$('#rankTabs').children].forEach(b => b.ariaPressed = String(b.dataset.v === k));
  const box = $('#rankList'), note = $('#rankNote'); box.replaceChildren(); setText(note, 'Cargando…'); if (!$('#rank').open) $('#rank').showModal();
  try {
    const r = await rpc('aum_top', { p_kind: k, p_user: user?.user ?? null }); if (k !== rankKind) return;
    setText(note, r.total ? 'Toca un nombre para ver su perfil.' : RANKS[k][1]);
    const row = x => h('li', { className: x.me ? 'me' : '' }, h('span', { textContent: x.pos }), h('button', { type: 'button', onclick: () => openProfile(x.id) }, h('span', { textContent: x.name }), h('small', { textContent: `Nivel ${levelOf(x.xp)} · ${many(x.games, 'partida', 'partidas')}` })), h('b', { textContent: many(x.wins, 'victoria', 'victorias') }));
    box.replaceChildren(...r.top.map(row), ...(r.me && !r.top.some(x => x.me) ? [row(r.me)] : []));
  } catch { setText(note, 'No se ha podido cargar. Prueba otra vez.'); }
}
$$('[data-rank]').forEach(b => b.onclick = () => openRank()); $$('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// ---------- Reloj ----------
let lastSec;
function tick() {
  if (!S || view !== 'game') return; rOut();
  if (S.phase === 'reveal') return reveal();
  $('#result').hidden = true;
  const play = S.phase === 'play', total = play ? (S.cfg.secs + S.extra) * 1000 : S.deadline - S.started, left = Math.max(0, S.deadline + (play ? S.extra * 1000 : 0) - now()), sec = Math.ceil(left / 1000), read = play ? Math.ceil((left - total) / 1000) : 0;
  const bar = $('#game .time'); bar.style.visibility = S.rpsShow ? 'hidden' : ''; bar.firstElementChild.style.transform = `scaleX(${Math.min(1, left / total)})`; bar.classList.toggle('hot', play && left < 10000);
  setText($('#clock'), play ? (read > 0 ? `Lee · ${read}` : String(sec)) : ''); $('#clock').classList.toggle('hot', play && sec <= 10); $('#clock').classList.toggle('read', read > 0);
  if (S.phase === 'rps' && S.rpsShow && $('#duel').dataset.k !== key && now() - S.started >= 1100) rRps();
  if (play && sec !== lastSec) { if (sec && sec <= 10) { snd.tick(); if (sec <= 5 && myTurn()) buzz(15); } if (!sec) { if (timer) flush(); rTraps(); } lastSec = sec; }
}
setInterval(tick, 200);

// ---------- Menú ----------
$$('[data-menu]').forEach(b => b.onclick = () => {
  const go = (t, f, c = '') => h('button', { type: 'button', textContent: t, className: c, onclick: () => { $('#menu').close(); f(); } }), a = S.me.admin, inGame = S.phase !== 'lobby';
  $('#menu div').replaceChildren(...[go(muted ? 'Activar el sonido' : 'Quitar el sonido', () => { muted = !muted; store.set('mute', muted ? '1' : null); }), inGame && !S.online ? go('Compartir enlace', () => $('#share').click()) : null, user ? go('Mi perfil', () => openProfile(user.id)) : null, go('Ranking', () => openRank()),
    a && ['rps', 'pick', 'play'].includes(S.phase) && !S.rpsShow ? go('Acabar ya el tiempo', () => act('close')) : null, a && inGame ? go('Terminar la partida', () => act('lobby'), 'danger') : null,
    go(!S.online ? 'Salir de la sala' : S.phase === 'end' ? 'Volver al inicio' : S.round ? 'Abandonar (cuenta como derrota)' : 'Abandonar', () => act('leave'), 'danger'), go('Volver al juego', () => { })].filter(Boolean));
  $('#menu').showModal();
});
$$('dialog').forEach(d => d.onclick = e => { if (e.target === d) d.close(); });

rUser(); refresh();
// Arranque: sale el inicio y nadie entra solo en ninguna sala. Única excepción: recargar esta pestaña con la partida en marcha.
const asked = new URLSearchParams(location.search).get('sala'), st0 = seat();
if (st0 && inTab.get() === st0.room && Date.now() - st0.at < 6e5 && (!asked || cleanRoom(asked) === st0.room)) { room = st0.room; begin(st0.token); }
else { live(false); home(asked && cleanRoom(asked) !== st0?.room ? cleanRoom(asked) : ''); show('home'); }
