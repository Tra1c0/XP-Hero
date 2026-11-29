// Gem-Belohnungen der Meilensteine wachsen mit dem Level; einmalige Nachzahlung für Spielstände mit viel Fortschritt; Raid-Quest-Ziel ist startbar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk } from './helpers.js';
import * as meta from '../src/core/meta.js';
import * as modes from '../src/core/modes.js';
import * as econ from '../src/core/econ.js';
import { buildBaseContent } from '../src/core/content/base.js';

test('Gem-Belohnung mit scale level: ×1 bis Level 4, danach 1 + Level/5', () => {
  const { game, s } = mk(), g = game.g;
  for (const [lv, f] of [[1, 1], [4, 1], [5, 2], [24, 5], [69, 14], [70, 15]]) { s().player.level = lv; assert.equal(econ.levelScale(g), f, `Level ${lv}`); assert.equal(econ.resolve(g, [{ item: 'gems', n: 2, scale: 'level' }])[0].n, 2 * f); }
  assert.equal(econ.resolve(g, [{ item: 'gems', n: 2 }])[0].n, 2, 'ohne scale unverändert');
  const p = buildBaseContent();
  for (const id of ['levelup', 'codex']) assert.ok(p.tables.tracks.find((t) => t.id === id).nodes.every((n) => n.reward.find((r) => r.item === 'gems').scale !== undefined), id);
});

test('Meilenstein „Level 5“ wächst mit seinem Level (x2), unabhängig vom späteren Spielerlevel', () => {
  const { game, s, g } = mk(); s().player.level = 70; game.g.stats = null; // Level wirkt auf die Belohnung, nicht auf den Meilenstein
  const def = g.c.get('tracks', 'levelup'), before = s().inv.gems || 0;
  const node = def.nodes.find((n) => n.id === 'L5'); const got = econ.resolve(g, node.reward); assert.equal(got.find((r) => r.item === 'gems').n, 4, 'Meilenstein Level 5 skaliert mit seinem eigenen Level (x2)'); void before;
});

test('Nachzahlung: 4000 Gems einmalig bei viel Fortschritt, nie bei neuem Spielstand', () => {
  const a = mk(); a.s().player.level = 69; for (let i = 0; i < 45; i++) a.s().quests.done['x' + i] = 1;
  delete a.s().claims['catchup:gems_scale_v1']; const g0 = a.s().inv.gems || 0;
  meta.gemCatchup(a.g); assert.equal(a.s().inv.gems, g0 + 4000);
  assert.ok(a.game.drainEvents().some((e) => e.type === 'reward' && e.title === 'Gems-Nachzahlung'));
  meta.gemCatchup(a.g); meta.gemCatchup(a.g); assert.equal(a.s().inv.gems, g0 + 4000, 'nur einmal');
  const b = mk(); assert.equal(b.s().inv.gems || 0, 0); delete b.s().claims['catchup:gems_scale_v1']; meta.gemCatchup(b.g); assert.equal(b.s().inv.gems || 0, 0, 'neuer Spielstand bekommt nichts'); assert.ok(b.s().claims['catchup:gems_scale_v1']);
});

test('Raid-Quest: der Quest-Boss ist startbar, auch wenn er nicht der Boss des Tages ist', () => {
  const { game, s, g, clock } = mk(); for (const f of ['raid']) s().unlocks[f] = 1;
  const q = g.c.t.quests.find((x) => x.obj[0] && x.obj[0].counter === 'raid:clear:raid_1'); assert.ok(q);
  s().quests.active[q.id] = { base: {}, t: 0 };
  let other = null; for (let d = 0; d < 7 && !other; d++) { if (modes.raidBossOfDay(g).id !== 'raid_1') other = true; else clock.t += 86400000; }
  assert.ok(modes.raidQuestTarget(g, 'raid_1')); s().inv.ticket_raid = 2;
  assert.ok(game.try('startMode', 'raid', 'raid_1').ok);
});
