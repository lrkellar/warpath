// Pure decision logic: no network, no DOM. Loaded by the page and by test.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TravelLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // mins = standard one-way flight time. adj = how Torn words a hospital there
  // ("In a Mexican hospital for 20 mins").
  const DESTINATIONS = [
    { id: 'mexico', name: 'Mexico', adj: ['Mexican'], mins: 26 },
    { id: 'cayman', name: 'Cayman Islands', adj: ['Caymanian', 'Cayman'], mins: 35 },
    { id: 'canada', name: 'Canada', adj: ['Canadian'], mins: 41 },
    { id: 'hawaii', name: 'Hawaii', adj: ['Hawaiian'], mins: 134 },
    { id: 'uk', name: 'United Kingdom', adj: ['British'], mins: 159 },
    { id: 'argentina', name: 'Argentina', adj: ['Argentinian', 'Argentine'], mins: 167 },
    { id: 'switzerland', name: 'Switzerland', adj: ['Swiss'], mins: 175 },
    { id: 'japan', name: 'Japan', adj: ['Japanese'], mins: 225 },
    { id: 'china', name: 'China', adj: ['Chinese'], mins: 242 },
    { id: 'uae', name: 'UAE', adj: ['Emirati', 'Emirates'], aliases: ['United Arab Emirates'], mins: 271 },
    { id: 'southafrica', name: 'South Africa', adj: ['South African'], mins: 297 },
  ];
  const TORN = { id: 'torn', name: 'Torn (stay home)', adj: [], mins: 0 };

  const TRAVEL_METHODS = {
    standard: { label: 'Standard', mult: 1 },
    airstrip: { label: 'Airstrip', mult: 0.7 },
    wlt: { label: 'Private jet (WLT)', mult: 0.5 },
    business: { label: 'Business class', mult: 0.3 },
  };

  function flightMinutes(dest, method) {
    const m = TRAVEL_METHODS[method] || TRAVEL_METHODS.standard;
    return Math.round(dest.mins * m.mult);
  }

  function findDestination(text) {
    const t = String(text || '').toLowerCase();
    // Longest names first so "South Africa" is not shadowed by anything shorter.
    let best = null;
    for (const d of DESTINATIONS) {
      const names = [d.name, ...(d.aliases || []), ...d.adj];
      for (const n of names) {
        if (t.includes(n.toLowerCase()) && (!best || n.length > best.len)) best = { d, len: n.length };
      }
    }
    return best ? best.d.id : null;
  }

  // -> { loc, phase, from? }  phase: present | arriving | hospital | returning | unavailable
  function parseLocation(status) {
    const state = String((status && status.state) || '').toLowerCase();
    const desc = String((status && status.description) || '');
    if (state === 'traveling') {
      if (/^returning/i.test(desc)) return { loc: 'torn', phase: 'returning', from: findDestination(desc) };
      const to = findDestination(desc);
      if (to) return { loc: to, phase: 'arriving' };
      return { loc: 'unknown', phase: 'lost' };
    }
    if (state === 'abroad') {
      const at = findDestination(desc);
      return at ? { loc: at, phase: 'present' } : { loc: 'unknown', phase: 'lost' };
    }
    if (state === 'hospital') {
      return { loc: findDestination(desc) || 'torn', phase: 'hospital' };
    }
    if (state === 'okay') return { loc: 'torn', phase: 'present' };
    return { loc: 'torn', phase: 'unavailable' }; // jail, federal, fallen
  }

  // Battle stat score = sum of square roots of the four stats (what fair fight uses).
  function scoreFromStats(s) {
    return ['strength', 'defense', 'speed', 'dexterity'].reduce((a, k) => a + Math.sqrt(Math.max(0, Number(s[k]) || 0)), 0);
  }
  function totalFromStats(s) {
    return ['strength', 'defense', 'speed', 'dexterity'].reduce((a, k) => a + Math.max(0, Number(s[k]) || 0), 0);
  }
  // Conversions assume an even build; good enough for estimates.
  const totalFromScore = (score) => (score * score) / 4;
  const scoreFromTotal = (total) => 2 * Math.sqrt(total);

  function fairFight(myScore, theirScore) {
    if (!myScore || !theirScore) return null;
    return Math.min(3, 1 + (8 / 3) * (theirScore / myScore));
  }

  // est: { total?, score? } -> 'target' | 'even' | 'threat' | 'unknown'
  function classify(me, est, opts) {
    if (!est || (!est.total && !est.score) || !me.total) return 'unknown';
    // Compare on battle score (what fights and fair-fight actually use), expressed
    // as an equivalent total-stats ratio so thresholds read naturally.
    const score = est.score || scoreFromTotal(est.total);
    const ratio = Math.pow(score / me.score, 2);
    if (ratio <= opts.beatRatio) return 'target';
    if (ratio >= opts.threatRatio) return 'threat';
    return 'even';
  }

  function isActive(member, opts) {
    const la = member.last_action || {};
    const st = String(la.status || '').toLowerCase();
    if (st === 'online' || st === 'idle') return true;
    if (la.timestamp && opts.now - la.timestamp <= opts.activeMinutes * 60) return true;
    return false;
  }

  /**
   * members: [{ id, name, level, status:{state,description,until}, last_action:{status,timestamp}, est:{total,score,source,updated} }]
   * me: { strength, defense, speed, dexterity }
   * opts: { beatRatio, threatRatio, activeMinutes, method, now (unix seconds) }
   */
  function analyse(members, meStats, opts) {
    const o = Object.assign({ beatRatio: 0.8, threatRatio: 1.2, activeMinutes: 10, method: 'standard', now: Math.floor(Date.now() / 1000) }, opts);
    const me = { total: totalFromStats(meStats), score: scoreFromStats(meStats) };
    const locs = {};
    for (const d of [TORN, ...DESTINATIONS]) {
      locs[d.id] = {
        id: d.id, name: d.name, flight: flightMinutes(d, o.method),
        members: [], targetsNow: [], targetsHosp: [], targetsArriving: [],
        threats: [], even: [], unknown: [], activeTargets: 0, activeThreats: 0, score: 0, warnings: [],
      };
    }
    const elsewhere = [];

    for (const m of members) {
      const where = parseLocation(m.status);
      const tier = classify(me, m.est, o);
      const estTotal = m.est ? (m.est.total || (m.est.score ? totalFromScore(m.est.score) : null)) : null;
      const estScore = m.est ? (m.est.score || (m.est.total ? scoreFromTotal(m.est.total) : null)) : null;
      const row = Object.assign({}, m, {
        where, tier, estTotal,
        ratio: estScore && me.score ? Math.pow(estScore / me.score, 2) : null,
        ff: fairFight(me.score, estScore),
        active: isActive(m, o),
        hospLeft: where.phase === 'hospital' && m.status.until ? Math.max(0, m.status.until - o.now) : null,
      });
      if (where.phase === 'returning' || where.phase === 'unavailable' || where.phase === 'lost') { elsewhere.push(row); continue; }
      const L = locs[where.loc];
      L.members.push(row);
      const here = where.phase === 'present';
      if (tier === 'target') {
        if (here) { L.targetsNow.push(row); if (row.active) L.activeTargets++; }
        else if (where.phase === 'hospital') L.targetsHosp.push(row);
        else L.targetsArriving.push(row);
      } else if (tier === 'threat') {
        // Hospitalised strong players only matter if they are out by the time you could act.
        L.threats.push(row);
        if (row.active && where.phase !== 'hospital') L.activeThreats++;
      } else if (tier === 'even') L.even.push(row);
      else L.unknown.push(row);
    }

    for (const L of Object.values(locs)) {
      const flightSec = L.flight * 60;
      // Hospital targets who will be out within ~10 min of you landing are worth flying for.
      L.hospSoon = L.targetsHosp.filter((r) => r.hospLeft != null && r.hospLeft <= flightSec + 600);
      const liveThreats = L.threats.filter((r) => r.where.phase !== 'hospital' || (r.hospLeft != null && r.hospLeft <= flightSec + 600));
      L.liveThreats = liveThreats;
      L.score =
        L.targetsNow.length * 10 +
        L.hospSoon.length * 5 +
        L.targetsArriving.length * 4 -
        L.activeTargets * 2 -
        L.activeThreats * 8 -
        (liveThreats.length - L.activeThreats) * 3 -
        L.flight / 30; // long flights give targets time to leave

      if (liveThreats.length) {
        L.warnings.push({
          level: L.activeThreats ? 'danger' : 'warn', kind: 'strong',
          text: `${liveThreats.length} strong ${liveThreats.length === 1 ? 'enemy' : 'enemies'} here` +
            (L.activeThreats ? ` — ${L.activeThreats} active right now` : ' (none active)'),
        });
      }
      if (L.activeTargets) {
        L.warnings.push({
          level: 'warn', kind: 'active',
          text: `${L.activeTargets} of ${L.targetsNow.length} beatable ${L.targetsNow.length === 1 ? 'target is' : 'targets are'} active — may fly off or be gone before you land`,
        });
      }
      if (L.unknown.length) {
        L.warnings.push({ level: 'info', kind: 'unknown', text: `${L.unknown.length} with no stat estimate — treat as unknown strength` });
      }
      const order = { target: 0, even: 1, unknown: 2, threat: 3 };
      const phase = { present: 0, hospital: 1, arriving: 2 };
      L.members.sort((a, b) => order[a.tier] - order[b.tier] || phase[a.where.phase] - phase[b.where.phase] || (a.estTotal || 0) - (b.estTotal || 0));
    }

    const ranked = Object.values(locs).sort((a, b) =>
      (b.members.length > 0) - (a.members.length > 0) || b.score - a.score || b.targetsNow.length - a.targetsNow.length || a.flight - b.flight);
    const abroad = ranked.filter((L) => L.id !== 'torn');
    const best = abroad.find((L) => L.targetsNow.length + L.hospSoon.length + L.targetsArriving.length > 0 && L.score > 0) || null;
    return { me, locations: ranked, best, elsewhere, opts: o };
  }

  return { DESTINATIONS, TORN, TRAVEL_METHODS, flightMinutes, findDestination, parseLocation, scoreFromStats, totalFromStats, totalFromScore, scoreFromTotal, fairFight, classify, analyse };
});
