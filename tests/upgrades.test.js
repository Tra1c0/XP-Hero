// Upgrade-Pfade gegen die Spieldaten: Segen (Zuordnung und Größenordnung) und Fracht in Goldwert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk } from './helpers.js';
import { computeStats } from '../src/core/progress.js';

test('Segen: Vampirisch/Erweiterung/Wachstum mit Werten aus den Daten (Zehntelprozent, nicht Prozent)', () => {
  const { game, s } = mk(); const g = game.g, base = computeStats(g);
  const up = Object.fromEntries(g.c.t.upgradeTracks.filter((u) => u.family === 'blessing').map((u) => [u.id, u]));
  assert.deepEqual(['bl_0', 'bl_1', 'bl_2'].map((i) => up[i].stat), ['lifesteal', 'cargo', 'xpPct']);
  s().upgrades.bl_0 = 1; s().upgrades.bl_1 = 1; s().upgrades.bl_2 = 1;
  const a = computeStats(g);
  assert.equal(a.lifesteal, 5); assert.equal(a.xpPct, 10); assert.equal(a.cargo, Math.floor(base.cargo * 1.2));
  s().upgrades.bl_0 = 50; s().upgrades.bl_1 = 50; s().upgrades.bl_2 = 50;
  const m = computeStats(g);
  assert.equal(m.lifesteal, 15); assert.equal(m.xpPct, 30); assert.equal(m.cargo, Math.floor(base.cargo * 1.35));
});

test('Fracht: Kapazität aus den Daten (Stufe 83 = 26170 Gold)', () => {
  const { game, s } = mk(); const g = game.g;
  s().upgrades.ab_cargo = 83;
  assert.equal(computeStats(g).cargo, g.c.cfg.player.baseCargo + 26170);
});
