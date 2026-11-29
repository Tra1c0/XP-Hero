// Auto-Jagd: nächster Gegner im Gebiet, in dem die Figur steht; Quest-Arten werden bevorzugt, aber nur dort; nie quer über die Karte, kein Warten am Spawnplatz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk } from './helpers.js';

function setup(area, level = 24) {
  const { game, clock, s, g } = mk({ seed: 7 });
  for (const f of ['abilities', 'weaponVault', 'craft', 'shop', 'portal']) s().unlocks[f] = 1;
  for (let k = 1; k < Number(area.slice(-1)); k++) s().world.cleared[`a1_${k}`] = 1;
  s().player.level = level; s().upgrades.ab_power = 200; s().upgrades.ab_hp = 200; s().upgrades.ab_cargo = 600; s().settings.autoReturn = false;
  game.tick(1 / 30); game.cmd('portal', area); game.world.p.auto = true;
  const step = (sec) => { for (let k = 0; k < sec * 30; k++) { game.tick(1 / 30); clock.t += 1000 / 30; } };
  return { game, clock, s, g, step };
}
const quest = (g, s, counter, n = 100000) => { const q = g.c.t.quests.find((x) => x.obj[0] && x.obj[0].counter === counter); q.obj[0].n = n; s().quests.active[q.id] = { base: { ...s().counters }, t: 0 }; return q; };

test('Auto-Jagd verlässt das Gebiet nicht, auch wenn die Quest-Art nur woanders vorkommt', () => {
  const { game, s, g, step } = setup('a1_2');
  quest(g, s, 'kill:slime'); // Slimes gibt es nur in Greenhaven (a1_1)
  const k0 = s().counters['kill:any'] || 0;
  for (let i = 0; i < 6; i++) { step(10); assert.equal(game.world.zone(), 'a1_2', 'Figur bleibt im Gebiet'); }
  assert.ok((s().counters['kill:any'] || 0) > k0 + 5, 'es wird weiter gekämpft');
});

test('Nach Gebietswechsel (Portal) jagt die Auto-Jagd im neuen Gebiet', () => {
  const { game, step } = setup('a1_2');
  step(10); game.cmd('portal', 'a1_1'); game.world.p.auto = true; step(30);
  assert.equal(game.world.zone(), 'a1_1'); assert.equal(game.world.p.huntArea, 'a1_1');
  const t = game.world.p.tgt; assert.ok(!t || t.group.area === 'a1_1');
});

test('Quest-Art im Gebiet wird bevorzugt: der nächste Gegner dieser Art, nicht irgendein näherer anderer', () => {
  const { game, s, g, step } = setup('a1_1', 5);
  const q = quest(g, s, 'kill:spider'); assert.ok(q);
  step(1); const w = game.world, sp = w.enemies.filter((e) => e.alive && e.v.monster === 'spider');
  assert.ok(sp.length, 'Spinnen im Gebiet');
  w.p.x = sp[0].x + 80; w.p.y = sp[0].y + 80; w.p.tgt = null; w.p.focusT = 0;
  step(1); assert.ok(w.p.tgt && w.p.tgt.v.monster === 'spider', `Ziel ${w.p.tgt && w.p.tgt.v.id}`);
});

test('Sind alle Gegner der Quest-Art tot, jagt die Figur sofort den nächsten Gegner weiter', () => {
  const { game, clock, s, g, step } = setup('a1_2');
  quest(g, s, 'kill:cactus'); step(2);
  const w = game.world;
  for (const e of w.enemies) if (e.alive && e.v.monster === 'cactus') { e.hp = 0; w.kill(e); (s().world.respawn[e.gid] ||= [])[e.slot] = clock.t + 1e9; }
  const k0 = s().counters['kill:any'] || 0; let idle = 0;
  for (let sec = 0; sec < 30; sec++) { step(1); const p = game.world.p; if (!p.tgt && Math.hypot(p.mx, p.my) < 0.05) idle++; }
  assert.ok((s().counters['kill:any'] || 0) > k0, 'weiter gekämpft'); assert.ok(idle < 6, `Leerlauf ${idle} s`);
});

test('Laufziel mit Auto-Folge: nach Ankunft schaltet sich die Auto-Jagd ein, manuelle Eingabe bricht ab', () => {
  const { game, step } = setup('a1_1', 5), w = game.world, p = w.p;
  p.auto = false; p.goalAuto = true; w.goTo(p.x + 100, p.y + 100); step(10);
  assert.equal(p.auto, true); assert.equal(p.goalAuto, false);
});
