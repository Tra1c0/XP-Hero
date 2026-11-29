// Grünhain-Gegnerpaket: Modelldateien lassen sich lesen (alle Primitive vereinigt), Skelett passt in den Shader, Clips und Zuordnung vollständig, Animationsfolge der Gegner-Zustandsmaschine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGlb } from '../src/client/glb.js';
import { Rig, EnemyAnim } from '../src/client/rig.js';
import { buildBaseContent } from '../src/core/content/base.js';

const DIR = new URL('../src/client/models/enemies/', import.meta.url), man = JSON.parse(fs.readFileSync(new URL('enemies.json', DIR)));
const TRIS = { slime: 1800, slime_king: 2356, mandragora: 1936, mushroom: 2728, spider: 4072, boss_a1_1: 3848 };
const load = (id) => { const b = fs.readFileSync(new URL(man.models[id].file, DIR)); return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

test('Gegnermodelle: Dreiecke, Skelett ≤ 32 Gelenke, Pflicht-Clips, Zuordnung zu vorhandenen Varianten', () => {
  const ids = new Set(buildBaseContent().tables.variants.map((v) => v.id));
  for (const [id, cfg] of Object.entries(man.models)) {
    assert.ok(ids.has(id), `Variante ${id} existiert`);
    const g = load(id); assert.equal(g.tris, TRIS[id], `${id}: alle Primitive vereinigt`);
    assert.ok(g.skin && g.skin.joints.length <= 32 && g.nv < 65536);
    for (const c of ['Idle', 'Move', 'Retreat', 'Attack', 'Hit', 'Die', 'Die_Idle', 'Die_Disappear']) assert.ok(g.clips[c], `${id}: Clip ${c}`);
    assert.ok(g.clips.Idle.loop && g.clips.Move.loop && !g.clips.Attack.loop);
    assert.ok(cfg.hit.Attack > 0 && cfg.hit.Attack < g.clips.Attack.dur);
    assert.equal(!!cfg.concealed, !!g.clips.Idle_Concealed); assert.equal(!!cfg.skill, !!g.clips.Skill1); assert.ok(cfg.scale > 0.2 && cfg.scale < 3);
    for (let k = 0; k < g.nv; k++) assert.ok(g.col[k * 4] >= 0 && g.uv[k * 2] >= 0); // Materialfarbe und Leuchtstärke gebacken
  }
});

test('Gegner-Zustandsmaschine: Angriff trifft im Moment der Simulation, Tod läuft Sterben → Verschwinden → fertig, Wiederbeleben setzt zurück', () => {
  const g = load('mandragora'), rig = new Rig(g), an = new EnemyAnim(rig, man.models.mandragora);
  const step = (n, inp) => { let r; for (let i = 0; i < n; i++) r = an.update({ dt: 1 / 30, alive: true, moving: false, retreat: false, concealed: false, ...inp }); return r; };
  step(10, {}); assert.equal(an.base, 'Idle');
  step(5, { moving: true }); assert.equal(an.base, 'Move');
  step(5, { concealed: true }); assert.equal(an.base, 'Idle_Concealed'); assert.ok(an.clipping);
  step(1, { concealed: false }); assert.equal(an.act.clip, 'Reveal');
  step(20, {}); assert.equal(an.act, null);
  an.attack('Attack', 0.3); // Treffer bei 0,367 s, Vorbereitung 0,3 s -> Start bei 0,067 s
  assert.ok(Math.abs(an.act.t - (man.models.mandragora.hit.Attack - 0.3)) < 1e-6);
  an.attack('Attack', 0.6); assert.ok(an.act.delay > 0.2, 'zu kurze Vorbereitung: Clip startet verzögert');
  let gone = false, n = 0; while (!gone && n < 300) { gone = an.update({ dt: 1 / 30, alive: false }).gone; n++; }
  assert.ok(gone && n / 30 > 1.6 + 0.25 && n / 30 < 3, `Todesfolge ${n / 30} s`);
  step(1, {}); assert.equal(an.deadT, -1);
});
