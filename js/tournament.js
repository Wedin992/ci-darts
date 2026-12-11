// Turneringslogik – rena funktioner utan DOM/nätverk, så att de går att testa i Node.
// En turnering sparas för sig (tabellen tournaments). Dess matcher är vanliga matcher med
// m.tid = turneringens id och m.tslot = platsen i turneringen (G1…Gn, SF1, SF2, TF, F).
import { legInfo, effective } from './game.js';

export const STAGES = {
  SF1: 'Semifinal 1', SF2: 'Semifinal 2', TF: 'Tröstfinal', F: 'Final',
};

/**
 * Alla-möter-alla i en ordning där ingen spelar två matcher i rad (om det går)
 * och vilan blir så jämn som möjligt. ids = spelarnas id.
 */
export function makeSchedule(ids, tries = 300, rnd = Math.random) {
  const all = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) all.push([ids[i], ids[j]]);
  const score = (seq) => {
    const last = {}, rests = [];
    seq.forEach(([a, b], i) => {
      for (const p of [a, b]) { if (p in last) rests.push(i - last[p] - 1); last[p] = i; }
    });
    const min = rests.length ? Math.min(...rests) : 0;
    return [min, -rests.filter((r) => r === min).length, -(rests.length ? Math.max(...rests) : 0)];
  };
  const better = (x, y) => { for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] > y[k]; return false; };
  // Få matcher (t.ex. 4 spelare = 6 matcher): pröva alla ordningar och ta den med minst väntan i rad.
  // (Med 4 spelare går det inte att helt undvika två matcher i rad – minst två gånger blir det så.)
  if (all.length <= 8) {
    let best = null, bestScore = null;
    const perm = (rest, seq) => {
      if (!rest.length) { const sc = score(seq); if (!best || better(sc, bestScore)) { best = seq.slice(); bestScore = sc; } return; }
      rest.forEach((pair, i) => {
        seq.push(pair); perm(rest.filter((_, k) => k !== i), seq); seq.pop();
      });
    };
    perm(all, []);
    if (best) return best.map(([a, b], i) => ({ slot: 'G' + (i + 1), a, b }));
  }
  // Bygg ordningen steg för steg: välj alltid ett par vars spelare vilat längst (med lite slump),
  // och undvik att någon spelar två matcher i rad. Behåll det bästa av flera försök.
  let best = null, bestScore = null;
  for (let n = 0; n < tries; n++) {
    const left = all.slice(), seq = [], lastPlayed = {};
    while (left.length) {
      const i = seq.length;
      const rest = (p) => (p in lastPlayed ? i - lastPlayed[p] - 1 : 99);
      let bestIdx = 0, bestVal = -Infinity;
      left.forEach(([a, b], k) => {
        const v = Math.min(rest(a), rest(b)) * 10 + (rest(a) + rest(b)) * 0.1 + rnd();
        if (v > bestVal) { bestVal = v; bestIdx = k; }
      });
      const [pair] = left.splice(bestIdx, 1);
      pair.forEach((p) => { lastPlayed[p] = i; });
      seq.push(pair);
    }
    const sc = score(seq);
    if (!best || better(sc, bestScore)) { best = seq; bestScore = sc; }
  }
  return best.map(([a, b], i) => ({ slot: 'G' + (i + 1), a, b }));
}

export const tourMatches = (t, matches) => matches.filter((m) => m.tid === t.id);

/** Matchen som hör till en plats: helst en avslutad, annars den senast skapade. */
export function slotMatch(t, matches, slot) {
  const list = matches.filter((m) => m.tid === t.id && m.tslot === slot);
  return list.find((m) => m.status === 'finished') || list.sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null;
}
export const winnerId = (m) => (m && m.status === 'finished' ? m.teams[m.winner].players[0].id : null);
export const loserId = (m) => (m && m.status === 'finished' ? m.teams[1 - m.winner].players[0].id : null);

/**
 * Tabell för gruppspelet. Vunnen match = 1 poäng.
 * Lika poäng avgörs av: inbördes möte (om exakt två är lika), 3-pilssnitt, legskillnad, poängdiff.
 * Poängdiff per leg: vinnaren får + det förloraren hade kvar, förloraren får − samma.
 */
export function standings(t, matches) {
  const rows = new Map(t.players.map((p) => [p.id, { id: p.id, name: p.name, played: 0, won: 0, lost: 0, pts: 0, legsWon: 0, legsLost: 0, diff: 0, points: 0, darts: 0, avg: 0 }]));
  const h2h = {};
  for (const g of t.schedule) {
    const m = slotMatch(t, matches, g.slot);
    if (!m || m.status !== 'finished') continue;
    const ids = m.teams.map((tm) => tm.players[0].id);
    ids.forEach((id) => rows.get(id) && rows.get(id).played++);
    const w = ids[m.winner], l = ids[1 - m.winner];
    rows.get(w).won++; rows.get(w).pts++; rows.get(l).lost++;
    h2h[`${w}>${l}`] = true;
    for (const leg of m.legs) {
      if (leg.winner == null) continue;
      const left = legInfo(m, leg).rem[1 - leg.winner];
      rows.get(ids[leg.winner]).diff += left;
      rows.get(ids[1 - leg.winner]).diff -= left;
      rows.get(ids[leg.winner]).legsWon++;
      rows.get(ids[1 - leg.winner]).legsLost++;
      for (const turn of leg.turns) {
        const r = rows.get(turn.p);
        if (r) { r.points += effective(turn); r.darts += turn.d; }
      }
    }
  }
  for (const r of rows.values()) r.avg = r.darts ? (r.points / r.darts) * 3 : 0;
  const list = [...rows.values()].sort((a, b) => b.pts - a.pts);
  // tie-break inom varje grupp med samma poäng
  const out = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j < list.length && list[j].pts === list[i].pts) j++;
    const grp = list.slice(i, j);
    grp.sort((a, b) => {
      if (grp.length === 2) {
        if (h2h[`${a.id}>${b.id}`]) return -1;
        if (h2h[`${b.id}>${a.id}`]) return 1;
      }
      return b.avg - a.avg || (b.legsWon - b.legsLost) - (a.legsWon - a.legsLost) || b.diff - a.diff;
    });
    out.push(...grp);
    i = j;
  }
  return out;
}

export function groupDone(t, matches) {
  return t.schedule.every((g) => slotMatch(t, matches, g.slot)?.status === 'finished');
}

/** Ordna ett par så att den som slutade högst i gruppspelets tabell börjar. */
function byRank(ids, rank) {
  return [...ids].sort((a, b) => (rank[a] ?? 99) - (rank[b] ?? 99));
}

/** Har turneringen semifinaler? (settings.semi = null betyder final direkt mellan 1:an och 2:an.) */
export const hasSemis = (t) => Boolean(t.settings.semi);

/**
 * Slutspelet. Topp 4: SF1 = 1:a–4:a, SF2 = 2:a–3:a, Final = vinnarna.
 * Tröstfinal = 5:a–6:a (om minst 6 spelare och tröstfinal är vald).
 * players = [startar, andra] eller null om det inte är bestämt än. Högst placerad i tabellen börjar.
 */
export function playoffs(t, matches) {
  const done = groupDone(t, matches);
  const st = standings(t, matches);
  const rank = Object.fromEntries(st.map((r, i) => [r.id, i]));
  const seed = (n) => (done ? st[n - 1]?.id : null);
  const out = [];
  const add = (slot, ids, labels) => out.push({
    slot, name: STAGES[slot], labels,
    players: ids.every(Boolean) ? byRank(ids, rank) : null,
    match: slotMatch(t, matches, slot),
  });
  // Utan semifinaler: final direkt mellan 1:an och 2:an.
  if (!hasSemis(t)) {
    add('F', [seed(1), seed(2)], ['Etta', 'Tvåa']);
    return out;
  }
  add('SF1', [seed(1), seed(4)], ['Etta', 'Fyra']);
  add('SF2', [seed(2), seed(3)], ['Tvåa', 'Trea']);
  if (t.settings.consolation && t.players.length >= 6) add('TF', [seed(5), seed(6)], ['Femma', 'Sexa']);
  const sf1 = out[0].match, sf2 = out[1].match;
  add('F', [winnerId(sf1), winnerId(sf2)], ['Vinnare SF1', 'Vinnare SF2']);
  return out;
}

export function settingsFor(t, slot) {
  const s = t.settings;
  if (slot.startsWith('G')) return s.group;
  if (slot === 'TF') return s.consolation;
  if (slot === 'F') return s.final;
  return s.semi;
}

/** Turneringens läge: 'group' | 'playoff' | 'finished', och mästaren när finalen är klar. */
export function tourState(t, matches) {
  if (!groupDone(t, matches)) return { phase: 'group' };
  const final = slotMatch(t, matches, 'F');
  if (final?.status === 'finished') return { phase: 'finished', champion: winnerId(final) };
  return { phase: 'playoff' };
}

/** Nästa match att spela: första ospelade i schemat, sedan slutspelet i ordningen SF1, SF2, TF, F. */
export function nextUp(t, matches) {
  const busy = new Set(tourMatches(t, matches).filter((m) => m.status === 'active').flatMap((m) => m.teams.map((tm) => tm.players[0].id)));
  for (const g of t.schedule) {
    if (slotMatch(t, matches, g.slot)) continue;
    if (busy.has(g.a) || busy.has(g.b)) continue;
    return { slot: g.slot, players: [g.a, g.b], group: true };
  }
  if (!groupDone(t, matches)) return null;
  for (const p of playoffs(t, matches)) {
    if (p.match || !p.players) continue;
    return { slot: p.slot, players: p.players, group: false };
  }
  return null;
}
