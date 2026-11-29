// Auto-Jagd bei Quests ohne feste Monsterart ("Besiege N Gegner", "Sammle N Gold von Gegnern"): kein Warten am Spawnplatz einer bevorzugten Art.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mk } from './helpers.js';

for (const counter of ['kill:any', 'coins']) {
  test(`Auto-Jagd (${counter}): sind alle Gegner der bevorzugten Art tot, jagt die Figur weiter statt zu warten`, () => {
    const { game, clock, s, g } = mk({ seed: 7 });
    const q = g.c.t.quests.find((x) => x.obj[0] && x.obj[0].counter === counter); q.obj[0].n = 100000;
    for (const f of ['abilities', 'weaponVault', 'craft', 'shop', 'portal']) s().unlocks[f] = 1;
    s().world.cleared.a1_1 = 1; s().player.level = 24; s().upgrades.ab_power = 200; s().upgrades.ab_hp = 200; s().upgrades.ab_cargo = 600; s().settings.autoReturn = false;
    game.tick(1 / 30); game.cmd('portal', 'a1_2'); game.world.p.auto = true;
    s().quests.active[q.id] = { base: { ...s().counters }, t: 0 };
    const step = (sec) => { for (let k = 0; k < sec * 30; k++) { game.tick(1 / 30); clock.t += 1000 / 30; } };
    step(3);
    const w = game.world, focus = w.p.focus; assert.ok(focus && focus.any && focus.monsters.length, 'Fokus mit Artenliste und any');
    // alle Gegner der bevorzugten Arten töten und lange nicht nachspawnen lassen
    for (const e of w.enemies) if (e.alive && e.gid && focus.monsters.includes(e.v.monster)) { e.hp = 0; w.kill(e); (s().world.respawn[e.gid] ||= [])[e.slot] = clock.t + 1e9; }
    assert.ok(!w.enemies.some((e) => e.alive && e.gid && focus.monsters.includes(e.v.monster)));
    const before = s().counters[counter] || 0; let idle = 0;
    for (let sec = 0; sec < 40; sec++) { step(1); const p = game.world.p; if (!p.tgt && Math.hypot(p.mx, p.my) < 0.05) idle++; if (!p.alive) break; }
    assert.ok((s().counters[counter] || 0) > before, 'es werden weiter Gegner besiegt');
    assert.ok(idle < 8, `Leerlauf ${idle} s`);
  });
}
