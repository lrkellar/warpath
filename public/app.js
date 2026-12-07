'use strict';
/* global TravelLogic */
const L = TravelLogic;
const $ = (id) => document.getElementById(id);
const STORE = 'rwtf.v2';
const EST_TTL = 3600; // FF Scouter asks callers to cache for about an hour

const S = Object.assign({
  tornKey: '', ffsKey: '', factionId: '',
  stats: { strength: '', defense: '', speed: '', dexterity: '' },
  beatPct: 80, threatPct: 120, every: 15, keyOk: false, unlocked: false, showAllies: false,
  est: {},     // id -> { total, ff, updated, fetched }
  manual: {},  // id -> total typed by the user
}, JSON.parse(localStorage.getItem(STORE) || '{}'));
const save = () => localStorage.setItem(STORE, JSON.stringify(S));

let allies = [], allyName = '';
let rows = [], mode = 'none', enemyName = '', lastLoad = 0, timer = null, problem = '';
// Excel-style filters: a Set of allowed values per column (null = everything).
const F = { loc: null, status: null, rev: null, beat: null, act: null, maxPct: null, hideUnknown: false, hospWithin: null };
let sort = { key: 'loc', dir: 1 };

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Math.floor(Date.now() / 1000);
function parseNum(v) {
  const m = String(v || '').trim().toLowerCase().replace(/,/g, '').match(/^([\d.]+)\s*([kmbt]?)$/);
  return m ? parseFloat(m[1]) * ({ '': 1, k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[m[2]]) : 0;
}
function fmt(n) {
  if (n == null || !isFinite(n)) return '—';
  for (const [v, s] of [[1e12, 't'], [1e9, 'b'], [1e6, 'm'], [1e3, 'k']]) if (n >= v) return (n / v).toFixed(n / v >= 100 ? 0 : n / v >= 10 ? 1 : 2) + s;
  return String(Math.round(n));
}
function dur(sec) {
  const m = Math.max(0, Math.ceil(sec / 60));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}
const setStatus = (t) => { $('status').textContent = t; };
const myTotal = () => ['strength', 'defense', 'speed', 'dexterity'].reduce((a, k) => a + parseNum(S.stats[k]), 0);
const placeName = (id) => (id === 'torn' ? 'Torn' : id === 'unknown' ? 'Unknown place' : (L.DESTINATIONS.find((d) => d.id === id) || {}).name || id);

// ---------- data: Torn ----------
async function torn(path) {
  if (!S.tornKey) throw new Error('Add your Torn API key in Setup first.');
  let r;
  try { r = await fetch('https://api.torn.com/v2' + path, { headers: { Authorization: 'ApiKey ' + S.tornKey } }); }
  catch (e) { throw new Error('Could not reach Torn — check your connection.'); }
  const j = await r.json().catch(() => ({}));
  if (j.error) throw new Error(`Torn API: ${j.error.error} (code ${j.error.code})`);
  return j;
}
async function loadMyStats() {
  const b = (await torn('/user/battlestats')).battlestats || {};
  for (const k of ['strength', 'defense', 'speed', 'dexterity']) {
    const v = b[k] && typeof b[k] === 'object' ? b[k].value : b[k];
    S.stats[k] = v ? String(Math.round(v)) : '';
  }
  save(); fillForm(); render();
}
// ---------- current ranked war: scores, lead target, both chains ----------
let war = null;        // { mine:{id,name,score,chain}, foe:{...}, target, start, end, winner, chains:{id:{current,timeout,cooldown,at}} }
let myFaction = null;  // { id, name } - does not change during a session
async function loadMyFaction() {
  if (!myFaction) { const b = (await torn('/faction/basic')).basic || {}; if (b.id) myFaction = { id: b.id, name: b.name || 'My faction' }; }
  return myFaction;
}
async function resolveEnemy() {
  const [mine, wars] = await Promise.all([loadMyFaction(), torn('/faction/wars')]);
  const ranked = wars.wars && wars.wars.ranked;
  if (ranked && ranked.factions && ranked.factions.length === 2) {
    const us = ranked.factions.find((f) => mine && f.id === mine.id) || ranked.factions[1];
    const foe = ranked.factions.find((f) => f !== us);
    war = { id: ranked.war_id, mine: us, foe, target: ranked.target, start: ranked.start, end: ranked.end, winner: ranked.winner, chains: (war && war.chains) || {} };
  } else war = null;
  if (S.factionId) return { id: String(S.factionId).trim(), name: '' };
  if (!war) throw new Error('No ranked war right now. Enter an enemy faction ID in Setup to scout one anyway.');
  return { id: String(war.foe.id), name: war.foe.name || '' };
}
async function loadChains() {
  if (!war) return;
  await Promise.all([war.mine, war.foe].map(async (f) => {
    try { const c = (await torn('/faction/' + f.id + '/chain')).chain; if (c) war.chains[f.id] = { current: c.current, timeout: c.timeout, cooldown: c.cooldown, at: now() }; }
    catch (e) { /* keep the count from the war record */ }
  }));
  renderWar();
}
const clock = (sec) => { sec = Math.max(0, Math.round(sec)); if (sec >= 86400) return Math.floor(sec / 86400) + 'd ' + Math.floor((sec % 86400) / 3600) + 'h ' + Math.floor((sec % 3600) / 60) + 'm'; const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60; return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0'); };
function chainText(f) {
  const c = war.chains[f.id], t = now();
  if (c && c.cooldown > t) return 'Chain <b>' + c.current.toLocaleString() + '</b> · cooldown ' + clock(c.cooldown - t);
  if (c && c.current > 0) { const left = c.timeout - (t - c.at); return 'Chain <b>' + c.current.toLocaleString() + '</b> · <span class="' + (left < 90 ? 'hot' : '') + '">' + (left > 0 ? 'breaks in ' + clock(left) : 'timer out') + '</span>'; }
  return f.chain > 0 ? 'Chain <b>' + f.chain.toLocaleString() + '</b>' : 'No chain';
}
// Torn's rule: if nobody has met the lead target 24 hours in, it drops by 1% of the ORIGINAL target every hour
// (the same amount each time), so a war can last 123 hours at most. This works out the hourly amount and when
// the falling target meets the current lead.
function burn(t) {
  const H = 3600, t0 = war.start + 24 * H, lead = Math.abs(war.mine.score - war.foe.score);
  const drops = t >= t0 ? Math.min(100, Math.floor((t - t0) / H) + 1) : 0; // first drop lands at the 24 hour mark
  const kept = mode === 'live' && S.warOrig && S.warOrig.id === war.id ? S.warOrig.target : 0;
  let orig = war.target, est = false;
  if (!drops) { if (mode === 'live' && war.id && !kept && war.target > 0) { S.warOrig = { id: war.id, target: war.target }; save(); } } // seen before any drop: this is the original
  else if (kept) orig = kept;
  else if (drops < 100) { orig = war.target / (1 - drops / 100); est = true; } // joined late: work back from the current target
  const step = orig / 100;
  const need = Math.max(0, Math.min(100, Math.ceil((1 - lead / orig) * 100 - 1e-9))); // drops needed before target <= lead
  return { step, est, started: drops > 0, lead, next: t0 + drops * H, closeAt: need <= drops ? 0 : t0 + (need - 1) * H };
}
function burnHtml(t) {
  if (!war.target || !war.start || war.winner || war.start > t) return '';
  const b = burn(t), num = (n) => (n < 100 ? n.toFixed(1) : Math.round(n).toLocaleString());
  const tip = 'If nobody has met the lead target 24 hours into the war, it drops by 1% of the original target every hour. The close-out time assumes the lead stays where it is now.' + (b.est ? ' The hourly amount is worked back from the current target, so it may be off by a point or two.' : '');
  const when = b.closeAt ? new Date(b.closeAt * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  return '<div class="wburn" title="' + esc(tip) + '"><span class="k">Burn-down</span><span class="rate">' + (b.est ? '~' : '') + '−' + num(b.step) + ' / hr</span> (1% of original) · ' +
    (b.started ? 'next drop in <b>' + clock(b.next - t) + '</b>' : 'starts in <b>' + clock(b.next - t) + '</b>') + '<br>' +
    (b.closeAt ? 'Closes out in <span class="end">' + clock(b.closeAt - t) + '</span> at the current ' + b.lead.toLocaleString() + ' lead <span style="color:#888">(' + esc(when) + ')</span>'
      : 'The lead has met the target — the war is closing out') + '</div>';
}
function renderWar() {
  const el = $('war');
  if (!war || mode === 'none') { el.hidden = true; return; }
  el.hidden = false;
  const us = war.mine, foe = war.foe, t = now(), lead = Math.abs(us.score - foe.score), ahead = us.score >= foe.score;
  const pct = war.target ? Math.min(100, (lead / war.target) * 100) : 0;
  const state = war.winner ? (war.winner === us.id ? 'WON' : 'LOST') : war.start > t ? 'STARTS IN ' + clock(war.start - t) : 'LEAD TARGET';
  const left = Math.max(0, (war.target || 0) - lead);
  const togo = war.winner || war.start > t || !war.target ? '' : '<div class="togo ' + (ahead ? 'us' : 'foe') + '" title="Points the leading faction still needs to reach the lead target"><b>' + left.toLocaleString() + '</b> ' + (left ? 'to go' : '— target met') + '</div>';
  el.innerHTML =
    '<div class="wtop"><span class="foe">' + esc(foe.name) + '</span><span class="us">' + esc(us.name) + '</span></div>' +
    '<div class="wmid"><b class="foe">' + foe.score.toLocaleString() + '</b>' +
      '<div class="lead">' + togo + state + '<div class="bar"><i class="' + (ahead ? '' : 'foe') + '" style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<b class="' + (ahead ? 'us' : 'foe') + '">' + lead.toLocaleString() + '</b> / ' + (war.target || 0).toLocaleString() + '</div>' +
      '<b class="us">' + us.score.toLocaleString() + '</b></div>' + burnHtml(t) +
    '<div class="wbot"><span>' + chainText(foe) + '</span><span>' + chainText(us) + '</span></div>';
}
// Torn's revive setting, shortened for the table
const REVIVES = { everyone: 'On', 'friends & faction': 'Faction only', 'no one': 'Off' };
// Torn member -> table row
function fromTorn(m) {
  const w = L.parseLocation(m.status);
  const state = String(m.status.state || '');
  let status = 'Okay', loc = w.loc, until = null;
  if (w.phase === 'hospital') { status = 'Hospital'; until = m.status.until || null; }
  else if (w.phase === 'arriving') status = 'Flying in';
  else if (w.phase === 'returning') status = 'Returning';
  else if (w.phase === 'lost') status = state || 'Abroad';
  else if (w.phase === 'unavailable') status = state ? state.charAt(0).toUpperCase() + state.slice(1).toLowerCase() : 'Unavailable';
  const rawAct = String((m.last_action && m.last_action.status) || '').trim().toLowerCase();
  const act = rawAct === 'online' ? 'Online' : rawAct === 'idle' ? 'Idle' : rawAct === 'offline' ? 'Offline' : '?';
  return { id: Number(m.id), name: String(m.name || m.id), level: Number(m.level) || 0, loc, status, until: Number(until) || null, from: w.from || null,
    act, actTs: Number(m.last_action && m.last_action.timestamp) || 0, rev: REVIVES[String(m.revive_setting || '').toLowerCase()] || (m.is_revivable === true ? 'On' : m.is_revivable === false ? 'Off' : '?') };
}
const memberList = (j) => (Array.isArray(j.members) ? j.members : Object.entries(j.members || {}).map(([id, m]) => Object.assign({ id: Number(id) }, m)));
async function loadAllies() {
  const mine = await loadMyFaction();
  if (!mine) throw new Error('Could not work out which faction you are in.');
  allies = memberList(await torn('/faction/' + mine.id + '/members')).map(fromTorn);
  allyName = mine.name;
}
function ingest(members, name) { // also used for testing
  rows = members.map(fromTorn); mode = 'live'; enemyName = name; lastLoad = now(); render();
}
// ---------- team access code ----------
// A courtesy gate, not security: this page is public code and only ever uses the visitor's own API key.
// Only a fingerprint of the code is kept here, so the code itself is not readable in the source.
const CODE_HASH = '9fb140ba34fc273ee6a344183f39792102c07694fc49b2b2869de1dc5908d201';
async function fingerprint(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('warpath:' + s.trim().toLowerCase()));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function unlock() {
  if ((await fingerprint($('code').value)) === CODE_HASH) { S.unlocked = true; save(); $('code').value = ''; problem = ''; syncGate(); render(); }
  else { $('gateMsg').textContent = 'That code is not right.'; $('code').select(); }
}
function syncGate() {
  const ok = !!S.unlocked;
  $('gate').hidden = ok;
  for (const id of ['go', 'refresh', 'loadStats']) { $(id).disabled = !ok; $(id).title = ok ? '' : 'Enter the team access code in Setup first'; }
}

async function refresh() {
  if (!S.unlocked) { problem = 'Enter the team access code in Setup first.'; syncSetup(true); render(); return; }
  try {
    problem = ''; setStatus('Loading enemy faction…'); $('goMsg').textContent = 'Loading…';
    if (!myTotal() && S.tornKey) await loadMyStats().catch(() => {});
    const foe = await resolveEnemy();
    const j = await torn(`/faction/${encodeURIComponent(foe.id)}/members`);
    const members = Array.isArray(j.members) ? j.members : Object.entries(j.members || {}).map(([id, m]) => Object.assign({ id: Number(id) }, m));
    if (!S.keyOk) { S.keyOk = true; save(); syncSetup(false); }
    if (S.showAllies) await loadAllies();
    ingest(members, foe.name || `Faction ${foe.id}`);
    loadChains();
    await loadEstimates();
  } catch (e) {
    if (/Torn API/.test(e.message) && /code (1|2|10|13|16|18)\)/.test(e.message)) { S.keyOk = false; save(); syncSetup(true); }
    problem = e.message; render();
  }
}
// ---------- demo: a made-up faction, shown until someone has unlocked and loaded with a working key ----------
const DEMO_ME = 2e9;
let demoEst = {};
// Drug cooldown the player says they are on: Xanax is -35% to all battle stats, Vicodin +25% (Torn wiki).
const DRUGS = { xanax: { mult: 0.65, label: 'Xanax −35%' }, vicodin: { mult: 1.25, label: 'Vicodin +25%' } };
const drugMult = () => (DRUGS[S.drug] ? DRUGS[S.drug].mult : 1);
const meTotal = () => (myTotal() || (mode === 'demo' ? DEMO_ME : 0)) * drugMult();
function syncDrug() {
  $('drugXanax').checked = S.drug === 'xanax'; $('drugVicodin').checked = S.drug === 'vicodin';
  document.body.classList.toggle('drug-xanax', S.drug === 'xanax'); document.body.classList.toggle('drug-vicodin', S.drug === 'vicodin');
}
function loadDemo() {
  const t = now(), me = myTotal() || DEMO_ME;
  const rnd = (lo, hi) => lo + Math.random() * (hi - lo), int = (lo, hi) => Math.floor(rnd(lo, hi + 1)), pick = (arr) => arr[int(0, arr.length - 1)];
  const A = ['Iron', 'Grim', 'Night', 'Red', 'Ash', 'Storm', 'Void', 'Dusk', 'Frost', 'Shade', 'Rust', 'Volt', 'Onyx', 'Cinder', 'Hollow', 'Rogue', 'Silent', 'Brass', 'Ember', 'Slate'];
  const B = ['Wolf', 'Raven', 'Fox', 'Viper', 'Hawk', 'Moth', 'Jackal', 'Lynx', 'Crow', 'Mantis', 'Otter', 'Shrike', 'Badger', 'Heron', 'Wasp', 'Stag'];
  const used = new Set();
  const name = () => { let n; do { n = pick(A) + pick(B) + (Math.random() < 0.35 ? int(2, 99) : ''); } while (used.has(n)); used.add(n); return n; };
  demoEst = {};
  const member = (id) => {
    const roll = Math.random(), dest = pick(L.DESTINATIONS);
    let state = 'Okay', description = 'Okay', until = null;
    if (roll < 0.28) { state = 'Abroad'; description = 'In ' + dest.name; }
    else if (roll < 0.40) { state = 'Traveling'; description = 'Traveling to ' + dest.name; }
    else if (roll < 0.47) { state = 'Traveling'; description = 'Returning to Torn from ' + dest.name; }
    else if (roll < 0.57) { state = 'Hospital'; description = 'In a ' + dest.adj[0] + ' hospital'; until = t + 60 * int(2, 90); }
    else if (roll < 0.78) { state = 'Hospital'; description = 'In hospital'; until = t + 60 * int(2, 240); }
    else if (roll < 0.81) { state = 'Jail'; description = 'In jail'; until = t + 60 * int(5, 120); }
    const a2 = Math.random(), act = a2 < 0.3 ? 'Online' : a2 < 0.45 ? 'Idle' : 'Offline';
    const seen = t - (act === 'Online' ? int(0, 120) : act === 'Idle' ? int(300, 1500) : int(1800, 86400));
    if (Math.random() > 0.08) { const total = me * Math.pow(10, rnd(-1.3, 0.9)); demoEst[id] = { total, ff: Math.min(3, 1 + (8 / 3) * Math.sqrt(total / me)), source: Math.random() < 0.8 ? 'bss' : 'premium', updated: t - Math.floor(86400 * Math.pow(10, rnd(-1.5, 2.3))) }; }
    return { id, name: name(), level: int(15, 100), status: { state, description, until }, last_action: { status: act, timestamp: seen }, revive_setting: pick(['Everyone', 'Everyone', 'Friends & faction', 'No one', 'No one']) };
  };
  // Negative ids: these people do not exist, so nothing links out to a real Torn profile.
  rows = Array.from({ length: 46 }, (_, i) => member(-(i + 1))).map(fromTorn);
  allies = Array.from({ length: 38 }, (_, i) => member(-(1001 + i))).map(fromTorn);
  const fs1 = int(4000, 20000), fs2 = int(4000, 20000);
  war = { mine: { id: -1, name: 'Demo team', score: fs1, chain: 0 }, foe: { id: -2, name: 'Demo faction', score: fs2, chain: 0 }, target: int(9000, 16000), start: t - 60 * int(120, 3000), end: null, winner: null,
    chains: { [-1]: { current: int(25, 900), timeout: int(40, 290), cooldown: 0, at: t }, [-2]: Math.random() < 0.5 ? { current: int(10, 400), timeout: int(40, 290), cooldown: 0, at: t } : { current: int(100, 500), timeout: 0, cooldown: t + int(300, 3000), at: t } } };
  enemyName = 'Demo faction'; allyName = 'Demo team'; mode = 'demo'; lastLoad = t;
  render();
}

// ---------- data: FF Scouter ----------
let needFfs = false; // true once FF Scouter says this key is not registered; stops us asking again every refresh
async function registerFfs() {
  const msg = (t) => { $('ffsMsg').textContent = t; };
  if (!$('ffsAgree').checked) { msg('Tick the box first.'); return; }
  $('ffsGo').disabled = true; msg('Registering…');
  try {
    const r = await fetch('https://ffscouter.com/api/v1/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: S.ffsKey || S.tornKey, agree_to_data_policy: true, signup_source: 'warpath' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new Error(j.error || 'HTTP ' + r.status);
    needFfs = false; msg(''); $('ffsAgree').checked = false;
    await loadEstimates();
  } catch (e) { msg('FF Scouter would not register this key: ' + e.message); }
  finally { $('ffsGo').disabled = false; }
}
async function loadEstimates() {
  const key = S.ffsKey || S.tornKey;
  if (!key || needFfs) { render(); return; }
  const t = now();
  const need = rows.concat(allies).map((r) => r.id).filter((id) => !S.est[id] || !('source' in S.est[id]) || t - S.est[id].fetched > EST_TTL);
  try {
    for (let i = 0; i < need.length; i += 200) {
      const r = await fetch(`https://ffscouter.com/api/v1/get-stats?key=${encodeURIComponent(key)}&targets=${need.slice(i, i + 200).join(',')}`);
      const j = await r.json().catch(() => null);
      if (!Array.isArray(j)) {
        if (j && j.code === 6) { needFfs = true; render(); return; }
        throw new Error('FF Scouter: ' + ((j && j.error) || 'HTTP ' + r.status));
      }
      for (const p of j) S.est[p.player_id] = { total: p.bs_estimate || null, ff: p.fair_fight || null, updated: p.last_updated || null, source: p.source || null, fetched: t };
    }
    save(); render();
  } catch (e) { problem = e.message; render(); }
}

// ---------- table ----------
function decorate(r) {
  const me = meTotal();
  const manual = S.manual[r.id];
  const e = (mode === 'demo' ? demoEst : S.est)[r.id];
  const total = manual || (e && e.total) || null;
  const pct = total && me ? (total / me) * 100 : null;
  let beat = 'Unknown';
  if (pct != null) beat = pct <= S.beatPct ? 'Yes' : pct >= S.threatPct ? 'No' : 'Toss-up';
  return Object.assign({}, r, { total, pct, beat, ff: manual ? null : e && e.ff, src: manual ? 'typed in' : e && e.total ? 'FFS' : '', source: manual ? 'manual' : (e && e.source) || null, updated: manual ? null : (e && e.updated) || null, left: r.until ? r.until - now() : null });
}
// Every stat figure is an estimate: say where it came from and how old it is.
const SOURCES = { bss: 'FF Scouter estimate', premium: 'FF Scouter premium estimate', spy: 'Spy report via FF Scouter', spies: 'Spy report via FF Scouter' };
function estInfo(r) {
  if (r.source === 'manual') return { tag: 'typed', cls: '', tip: 'Typed in by you on this device, not from FF Scouter.' };
  const name = SOURCES[r.source] || 'FF Scouter estimate';
  if (!r.updated) return { tag: 'age ?', cls: 'old1', tip: name + ', date unknown. An estimate, not an exact figure.' };
  const age = Math.max(0, now() - r.updated), d = age / 86400;
  const tag = age < 3600 ? Math.max(1, Math.round(age / 60)) + 'm' : age < 172800 ? Math.round(age / 3600) + 'h' : d < 365 ? Math.round(d) + 'd' : (d / 365).toFixed(1) + 'y';
  return { tag, cls: d > 90 ? 'old2' : d > 30 ? 'old1' : '', tip: name + ', last updated ' + tag + ' ago (' + new Date(r.updated * 1000).toLocaleDateString() + '). An estimate, not an exact figure.' };
}
const ACT_RANK = { Online: 1, Idle: 2, Offline: 3 }; // sort order for last action; anything else is 4
// Second sort, applied to matching players only: any sortable column and a direction, kept in S.then.
const DIRS = { name: ['A → Z', 'Z → A'], loc: ['A → Z', 'Z → A'], status: ['A → Z', 'Z → A'], rev: ['A → Z', 'Z → A'], level: ['low → high', 'high → low'], left: ['soonest first', 'latest first'],
  total: ['weakest first', 'strongest first'], beat: ['No → Yes', 'Yes → No'], ff: ['low → high', 'high → low'], act: ['most recent first', 'longest ago first'] };
const COLS = [
  { key: 'name', label: 'Player', val: (r) => r.name.toLowerCase() },
  { key: 'level', label: 'Lvl', val: (r) => r.level },
  { key: 'loc', label: 'Location', filter: 'set', val: (r) => placeName(r.loc) },
  { key: 'status', label: 'Status', filter: 'set', val: (r) => r.status },
  { key: 'left', label: 'Timer', val: (r) => (r.left == null ? Infinity : r.left), none: (r) => r.left == null },
  { key: 'rev', label: 'Revives', filter: 'set', val: (r) => r.rev },
  { key: 'total', label: 'Est. stats (FFS)', filter: 'num', val: (r) => (r.total == null ? Infinity : r.total), none: (r) => r.total == null },
  { key: 'beat', label: 'Can beat', filter: 'set', val: (r) => r.beat },
  { key: 'ff', label: 'FF', val: (r) => (r.ff == null ? -1 : r.ff), none: (r) => r.ff == null },
  { key: 'act', label: 'Last action', filter: 'set', val: (r) => r.act, sortVal: (r) => (ACT_RANK[r.act] || 4) * 1e11 - (r.actTs || 0) },
  { key: 'link', label: 'Torn', nosort: true },
];
// ally = true checks one of our own players: stat filters (can beat, % of my stats) do not apply to them.
function passes(r, skip, ally) {
  for (const k of ['loc', 'status', 'rev', 'beat', 'act']) {
    if (k === skip || !F[k] || (ally && (k === 'beat' || k === 'rev'))) continue;
    if (!F[k].has(COLS.find((c) => c.key === k).val(r))) return false;
  }
  if (skip !== 'total' && !ally) {
    if (F.hideUnknown && r.total == null) return false;
    if (F.maxPct != null && r.pct != null && r.pct > F.maxPct) return false;
  }
  if (skip !== 'status' && F.hospWithin != null && r.status === 'Hospital' && (r.left == null || r.left > F.hospWithin * 60)) return false;
  return true;
}
function filterActive(c) {
  if (c.filter === 'set') return !!F[c.key] || (c.key === 'status' && F.hospWithin != null);
  if (c.filter === 'num') return F.maxPct != null || F.hideUnknown;
  return false;
}
function rowHtml(r, dim) {
  const timer = r.left == null ? '' : r.status === 'Hospital' ? `out in ${dur(r.left)}` : r.left > 0 ? `lands in ${dur(r.left)}` : 'landed';
  const info = r.total ? estInfo(r) : null;
  const est = r.total
    ? `<span class="est" data-id="${r.id}" title="${esc(info.tip)} Click to override.">${r.source === 'manual' ? '' : '~'}${fmt(r.total)}</span> <span class="muted">${r.pct != null ? Math.round(r.pct) + '% of you' : ''}</span><span class="age ${info.cls}" title="${esc(info.tip)}">${info.tag}</span>`
    : `<span class="est muted" data-id="${r.id}" title="Click to type in this player's total stats">none</span>`;
  const where = placeName(r.loc) + (r.from ? ` <span class="muted">from ${esc(placeName(r.from))}</span>` : '');
  const ago = r.actTs ? ` <span class="muted">${dur(now() - r.actTs)} ago</span>` : '';
  return `<tr${dim ? ' class="dim"' : ''}>
    <td>${r.id > 0 ? `<a href="https://www.torn.com/profiles.php?XID=${r.id}" target="_blank" rel="noopener">${esc(r.name)}</a> <span class="muted">[${r.id}]</span>` : esc(r.name)}</td>
    <td>${r.level || ''}</td><td>${where}</td><td class="st st-${esc(r.status.split(' ')[0])}">${esc(r.status)}</td><td>${timer}</td><td class="rv-${r.rev === '?' ? 'unknown' : esc(r.rev.split(' ')[0])}" title="${r.rev === 'Off' ? 'You cannot revive this player: revives are off, or limited to their own friends and faction' : r.rev === 'Faction only' ? 'Only their friends and faction can revive them' : r.rev === 'On' ? 'Anyone can revive this player' : 'Torn did not report a revive setting'}">${esc(r.rev)}</td>
    <td>${est}</td><td class="${r.beat}">${r.beat}</td><td>${r.ff ? r.ff.toFixed(2) : '—'}</td>
    <td><span class="dot ${esc(r.act)}"></span>${esc(r.act)}${ago}</td>
    <td>${r.id > 0 ? `<a href="https://www.torn.com/profiles.php?XID=${r.id}" target="_blank" rel="noopener">Profile</a> · <a href="https://www.torn.com/loader.php?sid=attack&user2ID=${r.id}" target="_blank" rel="noopener">Attack</a>` : '<span class="muted">demo</span>'}</td>
  </tr>`;
}
function thenSort() {
  const t = S.then;
  return t && typeof t === 'object' && DIRS[t.key] ? { key: t.key, dir: t.dir < 0 ? -1 : 1 } : { key: 'total', dir: 1 };
}
function setThen(key, d) { S.then = { key, dir: d }; save(); render(); }
function render() {
  const me = myTotal();
  $('mySummary').textContent = me ? `Your total: ${fmt(me)}` + (DRUGS[S.drug] ? ` · counted as ${fmt(me * drugMult())} (${DRUGS[S.drug].label})` : '') : 'Enter your four stats or load them (250m, 1.2b and plain numbers all work).';
  const then2 = thenSort();
  const FUNNEL = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M1.5 2h13l-5 6.2V14l-3-1.6V8.2z"/></svg>';
  $('head').innerHTML = COLS.map((c) => `<th class="${sort.key === c.key ? 'sorted' : ''}"><div class="th"><span class="lbl"${c.nosort ? '' : ` data-sort="${c.key}"`}>${c.label}${sort.key === c.key ? `<span class="arr">${sort.dir > 0 ? '▲' : '▼'}</span>` : then2.key === c.key ? `<span class="arr2" title="Second sort (matches only)">2${then2.dir > 0 ? '▲' : '▼'}</span>` : ''}</span>${c.filter ? `<button data-filter="${c.key}" class="${filterActive(c) ? 'on' : ''}" title="Filter" aria-label="Filter ${c.label}">${FUNNEL}</button>` : ''}</div></th>`).join('');

  renderWar();
  $('ffsBox').hidden = !(needFfs && mode === 'live');
  const b = $('banner');
  $('goMsg').textContent = problem || (mode === 'live' ? 'Loaded — the table below is live.' : 'Everything you type here is saved in this browser automatically.');
  if (problem) { b.hidden = false; b.textContent = problem; }
  else if (mode === 'demo') { b.hidden = false; b.textContent = 'Demo — these players are randomly generated, not a real faction. Enter the team code and your Torn key in Setup to see your own war.'; }
  else if (mode === 'live' && !me) { b.hidden = false; b.textContent = 'Add your battle stats in Setup so players can be marked beatable.'; }
  else b.hidden = true;
  if (mode === 'none') { renderAllies(); $('body').innerHTML = '<tr><td class="empty" colspan="11" style="white-space:normal"><b>1.</b> Paste your Torn Limited API key in Setup &nbsp; <b>2.</b> Press “Save and load live data” &nbsp; <b>3.</b> Filter by place and “Can beat”.</td></tr>'; $('count').textContent = ''; $('places').innerHTML = ''; return; }

  const all = rows.map(decorate);
  const col = COLS.find((c) => c.key === sort.key);
  const cmpBy = (c, d) => (a, z) => {
    if (c.none) { const na = c.none(a), nz = c.none(z); if (na || nz) return na - nz; }
    const k = c.sortVal || c.val, x = k(a), y = k(z);
    return (x < y ? -1 : x > y ? 1 : 0) * d;
  };
  const first = cmpBy(col, sort.dir), weak = cmpBy(COLS.find((c) => c.key === 'total'), 1), second = cmpBy(COLS.find((c) => c.key === then2.key), then2.dir);
  const sorter = (tie) => (a, z) => first(a, z) || tie(a, z) || weak(a, z);
  $('sort1').textContent = col.label.replace(' (FFS)', '') + (sort.dir > 0 ? ' ▲' : ' ▼');
  $('then').value = then2.key; $('thenDir').textContent = DIRS[then2.key][then2.dir > 0 ? 0 : 1];
  // Everyone stays listed: matches on top, a blank gap, then the rest greyed out.
  const shown = all.filter((r) => passes(r)).sort(sorter(second)), rest = all.filter((r) => !passes(r)).sort(sorter(weak));
  $('body').innerHTML =
    (shown.map((r) => rowHtml(r)).join('') || '<tr><td class="empty" colspan="11">Nobody matches these filters.</td></tr>') +
    (rest.length ? '<tr class="gap" aria-hidden="true"><td colspan="11"></td></tr>' + rest.map((r) => rowHtml(r, true)).join('') : '');
  $('count').textContent = rest.length ? `${shown.length} match · ${rest.length} others greyed out below` : `${all.length} enemies`;

  renderAllies();

  // One chip per place: beatable-and-there / everyone there. Click = filter to that place.
  const by = {};
  for (const r of all) {
    if (r.status === 'Returning') continue;
    const p = (by[r.loc] = by[r.loc] || { n: 0, yes: 0, no: 0 });
    p.n++; if (r.beat === 'Yes') p.yes++; if (r.beat === 'No') p.no++;
  }
  $('places').innerHTML = Object.entries(by).sort((a, z) => z[1].yes - a[1].yes || z[1].n - a[1].n).map(([id, p]) => {
    const on = F.loc && F.loc.size === 1 && F.loc.has(placeName(id));
    return `<button class="place${on ? ' on' : ''}" data-place="${esc(placeName(id))}">${esc(placeName(id))} <b>${p.yes}</b>/${p.n}${p.no ? ` <span class="x">${p.no} strong</span>` : ''}</button>`;
  }).join('');
  setStatus(`${mode === 'demo' ? 'DEMO · ' : ''}${enemyName} · updated ${new Date(lastLoad * 1000).toLocaleTimeString()}`);
}

// One compact card per faction mate: coloured edge and dot = online state, big number = FF Scouter stats.
function allyRow(r) {
  const cond = r.status === 'Hospital' ? '<span class="hosp">Hospital' + (r.left != null ? ' ' + dur(r.left) : '') + '</span>'
    : r.status === 'Flying in' ? 'Flying in' + (r.left > 0 ? ' ' + dur(r.left) : '') : esc(r.status);
  const seen = r.act === 'Online' ? 'online now' : r.act === 'Idle' ? 'idle' : r.actTs ? 'seen ' + dur(now() - r.actTs) + ' ago' : 'offline';
  return '<div class="mate ' + esc(r.act) + '">' +
    '<span class="dot ' + esc(r.act) + '" title="' + esc(r.act) + '"></span>' +
    (r.id > 0 ? '<a href="https://www.torn.com/profiles.php?XID=' + r.id + '" target="_blank" rel="noopener">' + esc(r.name) + '</a>' : '<a>' + esc(r.name) + '</a>') +
    (r.total ? '<span class="bs" title="' + esc(estInfo(r).tip) + '">~' + fmt(r.total) + '<span class="age ' + estInfo(r).cls + '">' + estInfo(r).tag + '</span></span>' : '<span class="bs" title="No estimate available">—</span>') +
    '<span class="sub">' + esc(placeName(r.loc)) + ' · ' + cond + ' · ' + seen + '</span></div>';
}
// Our own faction under the same location / status / activity filters. Only the matches are listed:
// grouped by activity.
function renderAllies() {
  const on = S.showAllies;
  $('allyBox').hidden = !on; document.body.classList.toggle('wide', on);
  // "Local" only makes sense once the list is narrowed to a place.
  const local = !!F.loc, label = local ? 'Local Team' : 'The Team';
  $('allyTitle').textContent = label; $('allyBox').setAttribute('aria-label', label);
  $('allies').textContent = (on ? 'Hide ' : 'Show ') + (local ? 'local team' : 'the team'); $('allies').setAttribute('aria-pressed', String(on));
  if (!on) return;
  $('allyNote').textContent = '';
  const note = (t) => { $('allyBody').innerHTML = '<p class="empty" style="white-space:normal;margin:0">' + t + '</p>'; };
  if (!allies.length) return note('Press Refresh live to load your faction.');
  const rank = (r) => (r.act === 'Online' ? 0 : r.act === 'Idle' ? 1 : 2);
  const here = allies.map(decorate).filter((r) => passes(r, null, true));
  $('allyNote').textContent = here.length + ' of ' + allies.length;
  if (!here.length) return note((local ? 'Nobody from the team is here.' : 'Nobody from the team matches these filters.'));
  // Order: activity (online, idle, offline), then free before hospital / jail, then most recently active.
  const held = (r) => (r.status === 'Okay' || r.status === 'Abroad' ? 0 : r.status === 'Flying in' || r.status === 'Returning' ? 1 : 2);
  const order = (x, y) => held(x) - held(y) || (y.actTs || 0) - (x.actTs || 0);
  const groups = ['Online', 'Idle', 'Offline'].map((s) => [s, here.filter((r) => (r.act === 'Online' || r.act === 'Idle' ? r.act : 'Offline') === s).sort(order)]);
  $('allyBody').innerHTML = groups.filter((g) => g[1].length).map((g) =>
    '<div class="grp"><span>' + g[0] + '</span><span>' + g[1].length + '</span></div>' + g[1].map(allyRow).join('')).join('');
}

// ---------- filter popover ----------
function closePop() { const p = $('pop'); if (p) p.remove(); }
function openPop(btn, key) {
  closePop();
  const c = COLS.find((x) => x.key === key);
  const pop = document.createElement('div'); pop.id = 'pop';
  let html = `<div class="row"><button data-s="1">Sort A→Z</button><button data-s="-1">Sort Z→A</button></div><hr>`;
  if (c.filter === 'set') {
    const counts = {};
    for (const r of rows.map(decorate)) { const v = c.val(r); counts[v] = (counts[v] || 0) + (passes(r, key) ? 1 : 0); }
    if (key !== 'beat') for (const r of allies.map(decorate)) { const v = c.val(r); if (!(v in counts)) counts[v] = 0; }
    if (F[key]) for (const v of F[key]) if (!(v in counts)) counts[v] = 0; // keep ticked values that nobody has right now
    const vals = Object.keys(counts).sort();
    html += `<div class="row"><button data-all="1">Select all</button><button data-all="0">Clear</button></div>` +
      vals.map((v) => `<label class="chk"><input type="checkbox" value="${esc(v)}" ${!F[key] || F[key].has(v) ? 'checked' : ''}> ${esc(v)}<span>${counts[v]}</span></label>`).join('');
    if (key === 'status') html += `<hr><label>Hospital: only if out within (minutes)<input type="number" id="hospWithin" min="0" value="${F.hospWithin == null ? '' : F.hospWithin}" placeholder="any"></label>`;
  } else {
    html += `<label>Show up to this % of my stats<input type="number" id="maxPct" min="1" value="${F.maxPct == null ? '' : F.maxPct}" placeholder="any"></label>
      <label class="chk"><input type="checkbox" id="hideUnknown" ${F.hideUnknown ? 'checked' : ''}> Hide players with no estimate</label>`;
  }
  pop.innerHTML = html;
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect();
  pop.style.top = r.bottom + window.scrollY + 4 + 'px';
  pop.style.left = Math.max(8, Math.min(r.left + window.scrollX, window.innerWidth - pop.offsetWidth - 12)) + 'px';
  const apply = () => {
    if (c.filter === 'set') {
      const boxes = [...pop.querySelectorAll('input[type=checkbox]')];
      const on = boxes.filter((x) => x.checked).map((x) => x.value);
      F[key] = on.length === boxes.length ? null : new Set(on);
      const h = pop.querySelector('#hospWithin'); if (h) F.hospWithin = h.value === '' ? null : Number(h.value);
    } else {
      const v = pop.querySelector('#maxPct').value; F.maxPct = v === '' ? null : Number(v);
      F.hideUnknown = pop.querySelector('#hideUnknown').checked;
    }
    render();
  };
  pop.addEventListener('input', apply);
  pop.addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.s) { sort = { key, dir: Number(t.dataset.s) }; render(); closePop(); }
    if (t.dataset.all) { pop.querySelectorAll('label.chk input').forEach((x) => { x.checked = t.dataset.all === '1'; }); apply(); }
  });
}

// ---------- wiring ----------
function fillForm() {
  for (const k of ['tornKey', 'ffsKey', 'factionId', 'beatPct', 'threatPct']) $(k).value = S[k];
  for (const k of ['strength', 'defense', 'speed', 'dexterity']) $(k).value = S.stats[k];
  $('every').value = String(S.every);
}
// Setup collapses to the gear once a key has worked; it stays open until then.
function syncSetup(open) {
  $('gear').hidden = !S.keyOk;
  $('settings').hidden = S.keyOk && S.unlocked && !open;
  $('settings').open = true;
  $('gear').setAttribute('aria-expanded', String(!$('settings').hidden));
}
function readForm() {
  if ($('tornKey').value.trim() !== S.tornKey) S.keyOk = false;
  if ($('tornKey').value.trim() !== S.tornKey || $('ffsKey').value.trim() !== S.ffsKey) needFfs = false;
  for (const k of ['tornKey', 'ffsKey', 'factionId']) S[k] = $(k).value.trim();
  for (const k of ['beatPct', 'threatPct']) S[k] = Math.max(1, Number($(k).value) || S[k]);
  for (const k of ['strength', 'defense', 'speed', 'dexterity']) S.stats[k] = $(k).value.trim();
  S.every = Number($('every').value);
  save();
}
let refetch = null, loading = false;
setInterval(() => { if (war && !document.hidden) renderWar(); }, 1000); // chain clocks tick every second
function schedule() {
  clearInterval(timer); clearInterval(refetch);
  // Redraw every 15s so timers keep counting down between fetches.
  timer = setInterval(() => { if (!$('pop') && mode !== 'none' && !loading) render(); }, 15000);
  // Refetch at the chosen interval. Skipped while a filter menu is open or the tab is in the background.
  if (S.every > 0) refetch = setInterval(async () => {
    if (mode !== 'live' || loading || $('pop') || document.hidden) return;
    loading = true;
    try { await refresh(); } finally { loading = false; }
  }, S.every * 1000);
}
document.addEventListener('change', (e) => { if (e.target.closest('#settings') || e.target.id === 'every') { readForm(); render(); if (e.target.id === 'every') schedule(); } });
document.addEventListener('mousedown', (e) => { if ($('pop') && !e.target.closest('#pop') && !e.target.closest('[data-filter]')) closePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
$('refresh').onclick = $('go').onclick = () => { readForm(); refresh(); };
$('loadStats').onclick = () => { readForm(); if (!S.unlocked) return; loadMyStats().catch((e) => setStatus(e.message)); };
$('allies').onclick = () => {
  S.showAllies = !S.showAllies; save(); render();
  if (S.showAllies && mode === 'live' && !allies.length) loadAllies().then(loadEstimates).catch((e) => { problem = e.message; render(); });
};
$('then').innerHTML = COLS.filter((c) => !c.nosort).map((c) => '<option value="' + c.key + '">' + c.label.replace(' (FFS)', '') + '</option>').join('');
$('then').onchange = () => setThen($('then').value, 1);
$('thenDir').onclick = () => { const t = thenSort(); setThen(t.key, -t.dir); };
// one drug cooldown at a time, as in Torn: ticking one unticks the other
for (const [id, d] of [['drugXanax', 'xanax'], ['drugVicodin', 'vicodin']]) $(id).onchange = () => { S.drug = $(id).checked ? d : ''; save(); syncDrug(); render(); };
syncDrug();
$('clear').onclick = () => { Object.assign(F, { loc: null, status: null, rev: null, beat: null, act: null, maxPct: null, hideUnknown: false, hospWithin: null }); render(); };
$('head').addEventListener('click', (e) => {
  const fb = e.target.closest('[data-filter]'), sb = e.target.closest('[data-sort]');
  const f = fb && fb.dataset.filter, s = sb && sb.dataset.sort;
  if (f) { if ($('pop') && $('pop').dataset.key === f) closePop(); else { openPop(fb, f); $('pop').dataset.key = f; } }
  else if (s && e.shiftKey) { const t = thenSort(); setThen(s, t.key === s ? -t.dir : 1); }
  else if (s) { sort = { key: s, dir: sort.key === s ? -sort.dir : 1 }; render(); }
});
$('places').addEventListener('click', (e) => {
  const b = e.target.closest('.place'); if (!b) return;
  const p = b.dataset.place;
  F.loc = F.loc && F.loc.size === 1 && F.loc.has(p) ? null : new Set([p]);
  render();
});
$('body').addEventListener('click', (e) => {
  const el = e.target.closest('.est'); if (!el || mode === 'demo') return;
  const id = el.dataset.id;
  const v = prompt('Total battle stats for this player (e.g. 850m or 1.2b). Leave blank to go back to the FF Scouter figure.', S.manual[id] ? fmt(S.manual[id]) : '');
  if (v === null) return;
  const n = parseNum(v);
  if (n > 0) S.manual[id] = n; else delete S.manual[id];
  save(); render();
});

fillForm(); schedule(); render();
syncSetup(false); syncGate();
$('unlock').onclick = () => unlock();
$('ffsGo').onclick = () => registerFfs();
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
$('gear').onclick = () => syncSetup($('settings').hidden);
if (S.keyOk && S.unlocked) refresh().then(() => { if (mode === 'none') loadDemo(); }); else loadDemo();
window.__ingest = ingest; // lets a test page feed in members without a key
