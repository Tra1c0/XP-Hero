// Splitterwerk-Waffenpaket (nur die orangenen Waffen = Seltenheit Ancient): Zuordnung, Modelle als starre Knoten-Rigs, Clips, Icons, Töne.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseGlb } from '../src/client/glb.js';
import { Rig, Pose, WeaponAnim } from '../src/client/rig.js';
import { buildBaseContent } from '../src/core/content/base.js';

const DIR = new URL('../src/client/models/weapons/', import.meta.url), man = JSON.parse(fs.readFileSync(new URL('weapons.json', DIR)));
const load = (f) => { const b = fs.readFileSync(new URL(f, DIR)); return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const CLIPS = ['Idle', 'Equip', 'Aim', 'Basic', 'Critical', 'ComboA', 'ComboB', 'Charge', 'Skill', 'Reload', 'Block', 'Recoil', 'Recover', 'SideReady', 'SideSend', 'SideAttack', 'SideReturn'];

test('Waffenpaket: genau die sechs orangenen Waffen, Seltenheit 5, Dateien vorhanden', () => {
  const p = buildBaseContent(), byId = new Map(p.tables.weapons.map((w) => [w.id, w]));
  assert.deepEqual(Object.keys(man.items).sort(), ['w_blunt_n_5', 'w_dagger_n_5', 'w_gun_n_5', 'w_staff_n_5', 'w_sword_n_5', 'w_sword_s_5']);
  for (const [id, it] of Object.entries(man.items)) {
    assert.equal(byId.get(id).rarity, 5, `${id} ist orange (Ancient)`);
    for (const f of [it.glb, it.icon]) assert.ok(fs.existsSync(new URL(f, DIR)), f);
    assert.ok(man.audio[it.snd], `Ton ${it.snd}`); assert.ok(it.scale > 0.1 && it.scale < 2);
  }
  for (const f of Object.values(man.audio)) assert.ok(fs.existsSync(new URL(f, DIR)), f);
});

test('Waffenmodelle: starre Gelenke (Body, Focus, Fins, Mechanism), 17 Clips, Spitze und Griff vorhanden', () => {
  for (const it of Object.values(man.items)) {
    const g = load(it.glb);
    assert.ok(g.skin && g.skin.joints.length >= 2 && g.skin.joints.length <= 32 && g.nv < 65536, it.glb);
    for (const c of CLIPS) assert.ok(g.clips[c], `${it.glb}: Clip ${c}`);
    const r = new Rig(g); for (const n of ['GripOrigin', 'Tip', 'Muzzle', 'EffectFocus']) assert.ok(r.byName[n] !== undefined, n);
    // Ruhelage = Einheitsmatrizen, Basic bewegt Teile
    const P = new Pose(r.n); r.sample('Idle', 0, P); const J0 = Float32Array.from(r.solve(P));
    for (let j = 0; j < g.skin.joints.length; j++) for (let k = 0; k < 16; k++) assert.ok(Math.abs(J0[j * 16 + k] - (k % 5 === 0 ? 1 : 0)) < 1e-4, `${it.glb} Gelenk ${j}`);
    r.sample('Basic', 0.3, P); let d = 0; const J1 = r.solve(P); for (let k = 0; k < J1.length; k++) d += Math.abs(J1[k] - J0[k]); assert.ok(d > 0.05, 'Clip bewegt');
  }
});

test('Waffen-Zustandsmaschine: Idle-Schleife, Schlag spielt Basic/Kombo, Seitenwaffe SideAttack, Fertigkeit Skill', () => {
  const g = load('sword-06.glb'), rig = new Rig(g); rig.clips.Idle.loop = true; const an = new WeaponAnim(rig);
  an.update({ dt: 0.1 }); assert.equal(an.act, null);
  an.update({ dt: 0.05, fire: 1 }); assert.equal(an.act.clip, 'Basic');
  for (let i = 0; i < 30; i++) an.update({ dt: 0.05, fire: 1 }); assert.equal(an.act, null);
  an.update({ dt: 0.05, fire: 2 }); assert.equal(an.act.clip, 'ComboA');
  an.update({ dt: 0.05, fire: 3, side: true }); assert.equal(an.act.clip, 'SideAttack');
  an.update({ dt: 0.05, fire: 3, skill: 9 }); assert.equal(an.act.clip, 'Skill');
});
