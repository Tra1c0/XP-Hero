// Lokales Admin-Backend (in der App, ohne Server): Patches gegen das eingebaute Paket, Versionen/Rollback, PIN, Grants, Backup, Spielstart mit Patch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { localAdmin, activePatch, pendingClaims, markClaimed, loadDb } from '../src/core/adminlocal.js';
import { buildBaseContent } from '../src/core/content/base.js';
import { applyPatch, makePatch, patchEmpty, staleTables } from '../src/core/content/patch.js';
import { validateContent } from '../src/core/content/validate.js';
import { Game } from '../src/core/game.js';
import { memStore } from './helpers.js';

const setup = () => { const store = memStore(), a = localAdmin({ store, buildBase: buildBaseContent, now: () => 1_800_000_000_000 }); return { store, a }; };
const rejects = async (p, status) => { try { await p; } catch (e) { assert.equal(e.status, status, e.message); return e; } assert.fail('erwartet: Fehler ' + status); };

test('Patch: nur geänderte Tabellen/Werte, Rundlauf und Leer-Erkennung', () => {
  const base = buildBaseContent(), pack = buildBaseContent();
  assert.ok(patchEmpty(makePatch(base, pack)));
  const k = Object.keys(pack.config)[0]; pack.config[k] = typeof pack.config[k] === 'number' ? pack.config[k] + 1 : pack.config[k];
  pack.tables.items[0].name = 'Geändert';
  const p = makePatch(base, pack);
  assert.deepEqual(Object.keys(p.tables), ['items']);
  const back = applyPatch(buildBaseContent(), p);
  assert.equal(back.tables.items[0].name, 'Geändert');
  assert.deepEqual(back.tables.heroes, base.tables.heroes);
  assert.ok(JSON.stringify(p).length < 200000, 'Patch bleibt klein');
  assert.deepEqual(staleTables(buildBaseContent(), p), []);
  assert.deepEqual(staleTables(buildBaseContent(), { ...p, bt: { items: 'anders' } }), ['items']);
});

test('Lokales Admin: Entwurf, Veröffentlichen wirkt im Spiel, Rollback auf Originalwerte', async () => {
  const { store, a } = setup();
  const l0 = await a.handle('/content');
  assert.equal(l0.versions.length, 1); assert.equal(l0.active, buildBaseContent().version);
  const pack = await a.handle('/content/' + encodeURIComponent(l0.active));
  await rejects(a.handle('/content', 'POST', { pack, note: 'leer' }), 400); // keine Änderung
  pack.tables.items[0].name = 'Lokal umbenannt';
  const d = await a.handle('/content', 'POST', { pack, note: 'Test' });
  assert.match(d.version, /-L1$/);
  assert.equal(activePatch(store), null, 'Entwurf ist noch nicht aktiv');
  const pub = await a.handle(`/content/${d.version}/publish`, 'POST', {});
  assert.equal(pub.active, d.version);
  const patch = activePatch(store);
  assert.ok(patch);
  const g = new Game({ pack: applyPatch(buildBaseContent(), patch), store: memStore() });
  assert.equal(g.c.get('items', pack.tables.items[0].id).name, 'Lokal umbenannt');
  const l1 = await a.handle('/content');
  assert.equal(l1.versions.find((v) => v.version === d.version).status, 'published');
  await a.handle(`/content/${encodeURIComponent(l0.active)}/publish`, 'POST', {});
  assert.equal(activePatch(store), null, 'zurück auf Originalwerte');
  assert.ok((await a.handle('/audit')).rows.some((r) => r.action === 'content_reset'));
});

test('Lokales Admin: ungültiger Content wird nicht gespeichert; Versionsgrenze', async () => {
  const { store, a } = setup();
  const pack = await a.handle('/content/' + encodeURIComponent((await a.handle('/content')).active));
  pack.tables.items.push({ id: pack.tables.items[0].id, name: 'doppelt' });
  const e = await rejects(a.handle('/content', 'POST', { pack }), 422);
  assert.ok(e.extra.errors.length);
  const ok = await a.handle('/content/' + encodeURIComponent((await a.handle('/content')).active));
  for (let i = 0; i < 24; i++) { ok.tables.items[0].name = 'v' + i; await a.handle('/content', 'POST', { pack: ok }); }
  assert.ok(loadDb(store).versions.length <= 20);
});

test('Lokales Admin: PIN, Grants (idempotent zugestellt), Profil, Backup/Restore', async () => {
  const { store, a } = setup();
  assert.equal((await a.handle('/session')).pin, false);
  await a.handle('/pin', 'POST', { pin: '1234' });
  assert.equal((await a.handle('/session')).pin, true);
  await rejects(a.handle('/login', 'POST', { password: '0000' }), 401);
  assert.equal((await a.handle('/login', 'POST', { password: '1234' })).role, 'admin');
  await rejects(a.handle('/pin', 'POST', { current: 'x', pin: '' }), 403);
  await rejects(a.handle('/pin', 'POST', { current: '1234', pin: 'abc' }), 400);
  await a.handle('/pin', 'POST', { current: '1234', pin: '' });
  assert.equal((await a.handle('/session')).pin, false);

  await rejects(a.handle('/grants', 'POST', { reward: [{ item: 'gems', n: 50 }], reason: '' }), 400);
  await rejects(a.handle('/grants', 'POST', { reward: [{ item: 'gibt_es_nicht', n: 1 }], reason: 'x' }), 400);
  const gr = await a.handle('/grants', 'POST', { reward: [{ item: 'gems', n: 50 }], reason: 'Test' });
  const claims = pendingClaims(store); assert.equal(claims.length, 1);
  const g = new Game({ pack: buildBaseContent(), store: memStore() }), before = g.state.inv.gems || 0;
  assert.ok(g.try('grantExternal', claims[0].id, claims[0].reward, 'admin_grant').ok);
  assert.equal(g.state.inv.gems, before + 50);
  assert.equal(g.try('grantExternal', claims[0].id, claims[0].reward, 'admin_grant').code, 'already_claimed');
  markClaimed(store, [gr.id]); assert.equal(pendingClaims(store).length, 0);

  g.save && g.save();
  const prof = await a.handle('/profiles'); assert.equal(prof.local, true); assert.equal(prof.profiles.length, 1);
  const bk = await a.handle('/backup', 'POST', {});
  const b = JSON.parse(bk.data); assert.equal(b.kind, 'xphero-backup');
  const s2 = setup(); await s2.a.handle('/restore', 'POST', { data: bk.data });
  assert.equal(pendingClaims(s2.store).length, 0);
  await rejects(s2.a.handle('/restore', 'POST', { data: '{"x":1}' }), 400);
  await rejects(s2.a.handle('/nichts'), 404);
});

test('Lokale Codes: Tabelle codes → redeemLocal, pro Profil einmal', async () => {
  const { store, a } = setup();
  const pack = await a.handle('/content/' + encodeURIComponent((await a.handle('/content')).active));
  pack.tables.codes = [{ id: 'code_willkommen', code: 'WILLKOMMEN', reward: [{ item: 'gems', n: 77 }], expires: null, max: 0, s: 'E' }];
  const d = await a.handle('/content', 'POST', { pack, note: 'Code' }); await a.handle(`/content/${d.version}/publish`, 'POST', {});
  assert.deepEqual(validateContent(applyPatch(buildBaseContent(), activePatch(store))), []);
  const g = new Game({ pack: applyPatch(buildBaseContent(), activePatch(store)), store: memStore() }), b0 = g.state.inv.gems || 0;
  assert.ok(g.try('redeemLocal', 'willkommen').ok); assert.equal(g.state.inv.gems, b0 + 77);
  assert.equal(g.try('redeemLocal', 'WILLKOMMEN').code, 'already_claimed');
  assert.equal(g.try('redeemLocal', 'NIX').code, 'bad_code');
});
