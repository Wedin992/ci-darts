import assert from 'node:assert/strict';
import { newMatch, applyTurn, legInfo } from '../js/game.js';
import { makeSchedule, standings, groupDone, playoffs, nextUp, tourState, slotMatch, settingsFor } from '../js/tournament.js';

const names = ['Kevin', 'Per', 'Fredrik', 'Jesper', 'Sabe', 'Johan'];
const P = names.map((n) => ({ id: n.toLowerCase(), name: n }));
const byId = Object.fromEntries(P.map((p) => [p.id, p]));

// ---- schema
const sched = makeSchedule(P.map((p) => p.id));
assert.equal(sched.length, 15);
const pairKeys = new Set(sched.map((g) => [g.a, g.b].sort().join('-')));
assert.equal(pairKeys.size, 15, 'alla möter alla exakt en gång');
for (let i = 1; i < sched.length; i++) {
  const prev = [sched[i - 1].a, sched[i - 1].b];
  assert.ok(!prev.includes(sched[i].a) && !prev.includes(sched[i].b), 'ingen spelar två matcher i rad');
}

const t = {
  id: 'T1', name: 'Test', players: P, schedule: sched,
  settings: {
    out: 'straight',
    group: { mode: 301, legsToWin: 1 },
    semi: { mode: 301, legsToWin: 2 },
    final: { mode: 301, legsToWin: 2 },
    consolation: { mode: 301, legsToWin: 1 },
  },
};
assert.deepEqual(settingsFor(t, 'G3'), t.settings.group);
assert.deepEqual(settingsFor(t, 'SF2'), t.settings.semi);

// Spela ett leg: vinnaren tar 301 med jämna rundor; förloraren hinner få `loserScore`.
let created = 0;
function playMatch(slot, first, second, winner, { loserLeft = 100, legsToWin = 1, mode = 301 } = {}) {
  let m = newMatch({ mode, outRule: 'straight', legsToWin, teams: [first, second].map((id) => ({ name: byId[id].name, players: [byId[id]] })) });
  m.tid = t.id; m.tslot = slot; m.created_at = new Date(Date.UTC(2026, 11, 11, 9, 0, created++)).toISOString();
  while (m.status === 'active') {
    const info = legInfo(m);
    const who = info.next.player.id;
    const rem = info.rem[info.next.team];
    if (who === winner) {
      if (rem <= 60) m = applyTurn(m, 'checkout', rem, 1, [rem === 50 ? 'Bull' : 'S' + rem]);
      else m = applyTurn(m, 'ok', 60, 3, ['S20', 'S20', 'S20']);
    } else {
      const need = rem - loserLeft;
      const s = Math.max(0, Math.min(60, need));
      m = applyTurn(m, 'ok', s, 3, ['Miss', 'Miss', 'Miss']);
    }
  }
  return m;
}

// Resultat: Kevin vinner allt, Per förlorar bara mot Kevin, osv. (rangordning efter index)
// men Sabe slår Jesper så att Jesper/Sabe/Fredrik hamnar lika – testar tie-break.
const order = ['kevin', 'per', 'fredrik', 'jesper', 'sabe', 'johan'];
const matches = [];
for (const g of sched) {
  let w = order.indexOf(g.a) < order.indexOf(g.b) ? g.a : g.b;
  if ([g.a, g.b].sort().join() === ['jesper', 'sabe'].sort().join()) w = 'sabe';
  if ([g.a, g.b].sort().join() === ['fredrik', 'sabe'].sort().join()) w = 'fredrik';
  assert.ok(nextUp(t, matches), 'det finns en nästa match');
  matches.push(playMatch(g.slot, g.a, g.b, w, { loserLeft: w === 'kevin' ? 200 : 50 }));
}
assert.equal(groupDone(t, matches), true);
const st = standings(t, matches);
assert.equal(st[0].id, 'kevin'); assert.equal(st[0].pts, 5);
assert.equal(st[1].id, 'per');   assert.equal(st[1].pts, 4);
// Fredrik 3 (slår jesper, sabe, johan), Jesper 2 (johan + ... ), Sabe 2 (jesper, johan) – Jesper/Sabe lika på 2: inbördes → Sabe
const ids = st.map((r) => r.id);
assert.equal(ids[2], 'fredrik');
assert.ok(ids.indexOf('sabe') < ids.indexOf('jesper'), 'inbördes möte avgör mellan två lika');
assert.equal(ids[5], 'johan');
// poängdiff: Kevin vann alla med motståndaren kvar på 200 → +1000
assert.equal(st[0].diff, 1000);
assert.ok(st[0].avg > 0);

// ---- slutspel
const po = playoffs(t, matches);
const sf1 = po.find((p) => p.slot === 'SF1'), sf2 = po.find((p) => p.slot === 'SF2');
assert.deepEqual([...sf1.players].sort(), [ids[0], ids[3]].sort());
assert.deepEqual([...sf2.players].sort(), [ids[1], ids[2]].sort());
const tf = po.find((p) => p.slot === 'TF');
assert.deepEqual([...tf.players].sort(), [ids[4], ids[5]].sort());
// den som ligger högst i tabellen börjar
const rank = Object.fromEntries(st.map((r, i) => [r.id, i]));
for (const p of [sf1, sf2, tf]) assert.ok(rank[p.players[0]] < rank[p.players[1]], `${p.slot}: högst placerad börjar`);
assert.equal(po.find((p) => p.slot === 'F').players, null, 'finalen är inte bestämd än');
assert.equal(tourState(t, matches).phase, 'playoff');
assert.equal(nextUp(t, matches).slot, 'SF1');

// spela semifinaler (bäst av 3) – underdogen vinner SF2
matches.push(playMatch('SF1', sf1.players[0], sf1.players[1], 'kevin', { legsToWin: 2 }));
assert.equal(slotMatch(t, matches, 'SF1').legs.length, 2, 'bäst av 3: 2–0 ger två legs');
assert.equal(slotMatch(t, matches, 'SF1').legs[1].starter, 1, 'leg 2 börjar den andra');
matches.push(playMatch('SF2', sf2.players[0], sf2.players[1], 'fredrik', { legsToWin: 2 }));
assert.equal(nextUp(t, matches).slot, 'TF');
matches.push(playMatch('TF', tf.players[0], tf.players[1], tf.players[1]));
const fin = playoffs(t, matches).find((p) => p.slot === 'F');
assert.deepEqual([...fin.players].sort(), ['fredrik', 'kevin']);
assert.equal(fin.players[0], rank.kevin < rank.fredrik ? 'kevin' : 'fredrik');
matches.push(playMatch('F', fin.players[0], fin.players[1], 'fredrik', { legsToWin: 2 }));
assert.deepEqual(tourState(t, matches), { phase: 'finished', champion: 'fredrik' });
assert.equal(nextUp(t, matches), null);

// ---- 4 spelare: ingen tröstfinal
const t4 = { ...t, id: 'T4', players: P.slice(0, 4), schedule: makeSchedule(P.slice(0, 4).map((p) => p.id)) };
assert.equal(t4.schedule.length, 6);
assert.equal(playoffs(t4, []).some((p) => p.slot === 'TF'), false);
console.log('turnering OK');

// ---- 4 spelare, gruppspel 501 bäst av 3, tie-break på snitt
{
  const P4 = P.slice(0, 4);   // kevin, per, fredrik, jesper
  const s4 = makeSchedule(P4.map((p) => p.id));
  assert.equal(s4.length, 6);
  let backToBack = 0;
  for (let i = 1; i < s4.length; i++) {
    const prev = [s4[i - 1].a, s4[i - 1].b];
    if (prev.includes(s4[i].a) || prev.includes(s4[i].b)) backToBack++;
    if (i >= 2) {
      const pp = [s4[i - 2].a, s4[i - 2].b];
      for (const p of [s4[i].a, s4[i].b]) assert.ok(!(prev.includes(p) && pp.includes(p)), 'ingen spelar tre matcher i rad');
    }
  }
  assert.ok(backToBack <= 2, `4 spelare: högst två gånger två matcher i rad (var ${backToBack})`);
  const t4b = { id: 'T4B', name: 'Fyra', players: P4, schedule: s4,
    settings: { out: 'straight', group: { mode: 501, legsToWin: 2 }, semi: { mode: 501, legsToWin: 2 }, final: { mode: 501, legsToWin: 2 }, consolation: null } };
  // Kevin vinner allt; per, fredrik, jesper slår varandra i en cirkel → tre lika på 1 poäng, snittet avgör
  const beats = { 'per-fredrik': 'per', 'fredrik-jesper': 'fredrik', 'jesper-per': 'jesper' };
  const ms4 = [];
  let n4 = 0;
  for (const g of s4) {
    const key = [g.a, g.b];
    const w = key.includes('kevin') ? 'kevin' : beats[`${g.a}-${g.b}`] || beats[`${g.b}-${g.a}`];
    // förloraren lämnar mer kvar ju "sämre" de är – ger olika snitt
    const leftBy = { per: 100, fredrik: 200, jesper: 300, kevin: 50 };
    const loser = g.a === w ? g.b : g.a;
    let m = newMatch({ mode: 501, outRule: 'straight', legsToWin: 2, teams: [g.a, g.b].map((id) => ({ name: byId[id].name, players: [byId[id]] })) });
    m.tid = t4b.id; m.tslot = g.slot; m.created_at = new Date(Date.UTC(2026, 11, 11, 10, 0, n4++)).toISOString();
    while (m.status === 'active') {
      const info = legInfo(m); const who = info.next.player.id; const rem = info.rem[info.next.team];
      if (who === w) m = rem <= 60 ? applyTurn(m, 'checkout', rem, 1, ['S20']) : applyTurn(m, 'ok', 60, 3, ['T20', 'Miss', 'Miss']);
      else m = applyTurn(m, 'ok', Math.max(0, Math.min(60, rem - leftBy[loser])), 3, ['Miss', 'Miss', 'Miss']);
    }
    ms4.push(m);
  }
  assert.ok(ms4.every((m) => m.legs.length === 2), 'bäst av 3: varje match 2–0');
  const st4 = standings(t4b, ms4);
  assert.equal(st4[0].id, 'kevin');
  assert.equal(st4[0].legsWon, 6); assert.equal(st4[0].legsLost, 0);
  assert.ok(st4.slice(1).every((r) => r.pts === 1), 'tre lika på 1 poäng');
  assert.ok(st4[1].avg >= st4[2].avg && st4[2].avg >= st4[3].avg, 'lika poäng: högst snitt först');
  const po4 = playoffs(t4b, ms4);
  assert.deepEqual(po4.map((p) => p.slot), ['SF1', 'SF2', 'F'], 'ingen tröstfinal med 4');
  assert.deepEqual([...po4[0].players].sort(), [st4[0].id, st4[3].id].sort(), '1:an mot 4:an');
  assert.deepEqual([...po4[1].players].sort(), [st4[1].id, st4[2].id].sort(), '2:an mot 3:an');
  assert.equal(settingsFor(t4b, 'G1').legsToWin, 2);
  console.log('4 spelare, bäst av 3 i 501 OK');
}

// ---- Final direkt mellan 1:an och 2:an (inga semifinaler), 301 dubbel ut
{
  const ids4 = ['kevin', 'per', 'fredrik', 'jesper'];
  const s = makeSchedule(ids4);
  const tf = { id: 'TF1', name: 'Direktfinal', players: ids4.map((id) => byId[id]), schedule: s,
    settings: { out: 'double', group: { mode: 301, legsToWin: 1 }, semi: null, final: { mode: 301, legsToWin: 2 }, consolation: null } };
  const rankOrder = ['jesper', 'per', 'kevin', 'fredrik']; // jesper vinner allt, per näst mest …
  const ms = s.map((g, i) => {
    const w = rankOrder.indexOf(g.a) < rankOrder.indexOf(g.b) ? g.a : g.b;
    const m = newMatch({ mode: 301, outRule: 'double', legsToWin: 1, teams: [g.a, g.b].map((id) => ({ name: byId[id].name, players: [byId[id]] })) });
    m.tid = tf.id; m.tslot = g.slot; m.created_at = new Date(Date.UTC(2026, 11, 12, 9, 0, i)).toISOString();
    m.status = 'finished'; m.winner = m.teams.findIndex((x) => x.players[0].id === w);
    m.legs = [{ start: 0, starter: 0, turns: [], winner: m.winner }];
    return m;
  });
  assert.equal(nextUp(tf, ms.slice(0, 5)).slot, s[5].slot);
  const po = playoffs(tf, ms);
  assert.deepEqual(po.map((p) => p.slot), ['F'], 'bara final');
  assert.deepEqual(po[0].players, ['jesper', 'per'], '1:an mot 2:an, 1:an börjar');
  assert.equal(nextUp(tf, ms).slot, 'F');
  assert.deepEqual(settingsFor(tf, 'F'), { mode: 301, legsToWin: 2 });
  console.log('final direkt 1:a–2:a OK');
}
