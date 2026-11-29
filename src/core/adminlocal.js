// Admin-Backend auf dem Gerät: dieselbe Schnittstelle wie /api/admin des Servers, aber ohne Server.
// Daten liegen im lokalen Speicher (Schlüssel xphero.admin / xphero.claims). Content-Änderungen sind Patches gegen das eingebaute Paket (patch.js).
// Die PIN ist eine Bequemlichkeitssperre gegen versehentliches Öffnen, kein Schutz gegen jemanden mit Zugriff auf das Gerät.
import { validateContent, fingerprint } from './content/validate.js';
import { makePatch, applyPatch, patchEmpty, staleTables, rewardError } from './content/patch.js';
import { deserialize } from './state.js';
import { hash53 } from './util.js';

const KEY = 'xphero.admin', CLAIMS = 'xphero.claims', MAX_VERSIONS = 20, MAX_AUDIT = 300, USER = 'Gerät';
const fail = (status, error, extra) => { throw Object.assign(new Error(error), { status, error, extra }); };
const read = (store, k, d) => { try { const v = store.get(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const fresh = () => ({ seq: 0, active: null, versions: [], audit: [], pin: null });
export const loadDb = (store) => ({ ...fresh(), ...read(store, KEY, {}) });

// Für den Spielstart: aktiver Patch oder null.
export function activePatch(store) {
  const db = loadDb(store);
  const v = db.active && db.versions.find((x) => x.version === db.active);
  return v ? v.patch : null;
}
// Vom Admin angelegte, noch nicht zugestellte Belohnungen.
export const pendingClaims = (store) => read(store, CLAIMS, []).filter((c) => !c.claimed);
export function markClaimed(store, ids) {
  const all = read(store, CLAIMS, []);
  for (const c of all) if (ids.includes(c.id)) c.claimed = 1;
  try { store.set(CLAIMS, JSON.stringify(all.slice(-200))); } catch { /* Speicher voll: bleibt offen, Zustellung ist idempotent */ }
}
const pinHash = (pin) => hash53('xphero-pin:' + pin);

export function localAdmin({ store, buildBase, now = () => Date.now() }) {
  let baseCache = null;
  const base = () => baseCache || (baseCache = buildBase());
  const freshBase = () => (typeof structuredClone === 'function' ? structuredClone(base()) : buildBase());
  const save = (db) => {
    for (;;) {
      try { store.set(KEY, JSON.stringify(db)); return; } catch (e) {
        const drop = db.versions.find((v) => v.version !== db.active);
        if (!drop) fail(507, 'Speicher voll – Gerätespeicher des Browsers reicht nicht');
        db.versions.splice(db.versions.indexOf(drop), 1);
      }
    }
  };
  const audit = (db, action, detail) => { db.audit.unshift({ id: now(), ts: now(), user: USER, action, detail: detail == null ? null : JSON.stringify(detail) }); db.audit.length = Math.min(db.audit.length, MAX_AUDIT); };
  const activeVersion = (db) => db.active || base().version;
  const packOf = (db, version) => {
    if (version === base().version) return freshBase();
    const v = db.versions.find((x) => x.version === version) || fail(404, 'Version unbekannt');
    return applyPatch(freshBase(), v.patch);
  };

  const routes = {
    'GET session': () => ({ pin: !!loadDb(store).pin, local: true }),
    'POST login': (db, body) => { if (db.pin && pinHash(String(body.password || '')) !== db.pin) fail(401, 'PIN falsch'); return { token: 'local', user: USER, role: 'admin' }; },
    'POST logout': () => ({ ok: true }),
    'POST pin': (db, body) => {
      const pin = String(body.pin || '');
      if (db.pin && pinHash(String(body.current || '')) !== db.pin) fail(403, 'Aktuelle PIN falsch');
      if (pin && !/^\d{4,12}$/.test(pin)) fail(400, 'PIN: 4 bis 12 Ziffern');
      db.pin = pin ? pinHash(pin) : null; audit(db, pin ? 'pin_set' : 'pin_clear', null); save(db); return { ok: true, pin: !!db.pin };
    },
    'GET content': (db) => {
      const a = activeVersion(db), b = base();
      return { active: a, versions: [...db.versions.slice().reverse().map((v) => ({ version: v.version, status: v.version === a ? 'published' : v.status === 'draft' ? 'draft' : 'archived', fingerprint: '', note: v.note, author: USER, created: v.created,
        stale: staleTables(b, v.patch) })), { version: b.version, status: a === b.version ? 'published' : 'archived', fingerprint: '', note: 'Eingebaut: Originalwerte dieser App-Version', author: 'App', created: 0, stale: [] }] };
    },
    'POST validate': (db, body) => ({ errors: validateContent(body.pack) }),
    'POST content': (db, body) => {
      const errors = validateContent(body.pack);
      if (errors.length) fail(422, 'Content ungültig', { errors });
      const patch = makePatch(base(), body.pack);
      if (patchEmpty(patch)) fail(400, 'Keine Änderung gegenüber den eingebauten Werten');
      const version = `${base().version}-L${++db.seq}`;
      db.versions.push({ version, status: 'draft', note: String(body.note || '').slice(0, 200), created: now(), patch: { ...patch, version } });
      while (db.versions.length > MAX_VERSIONS) { const d = db.versions.find((v) => v.version !== db.active); if (!d) break; db.versions.splice(db.versions.indexOf(d), 1); }
      audit(db, 'content_draft', { version, note: body.note, tables: Object.keys(patch.tables), config: Object.keys(patch.config) });
      save(db); return { version, fingerprint: fingerprint(applyPatch(freshBase(), { ...patch, version })) };
    },
    'GET content/*': (db, body, [v]) => packOf(db, decodeURIComponent(v)),
    'POST content/*/publish': (db, body, [v]) => {
      v = decodeURIComponent(v);
      const errors = validateContent(packOf(db, v));
      if (errors.length) fail(422, 'Version besteht die aktuelle Validierung nicht', { errors });
      const prev = activeVersion(db), baseV = base().version;
      db.active = v === baseV ? null : v;
      audit(db, v === baseV ? 'content_reset' : 'content_publish', { version: v, previous: prev });
      save(db); return { active: v, previous: prev, restart: true };
    },
    'GET profiles': () => {
      const meta = read(store, 'xphero.save.meta', null); let s = null;
      try { const raw = meta && store.get(`xphero.save.${meta.slot}`); s = raw ? deserialize(raw) : null; } catch { s = null; }
      return { local: true, profiles: [{ id: s ? s.profileId : '–', name: 'Dieses Gerät', sandbox: 0, revision: meta ? meta.n : 0, updated: null, summary: s ? { level: s.player.level, gems: s.inv.gems || 0 } : null }] };
    },
    // Belohnung für den eigenen Spielstand: wird beim nächsten Spielstart zugestellt (idempotent über die Kennung), genau wie ein Server-Grant.
    'POST grants': (db, body) => {
      if (!String(body.reason || '').trim()) fail(400, 'Begründung erforderlich');
      const err = rewardError(body.reward, packOf(db, activeVersion(db))); if (err) fail(400, err);
      const id = `grant_${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, all = read(store, CLAIMS, []);
      all.push({ id, reward: body.reward, reason: String(body.reason).slice(0, 200), created: now() });
      store.set(CLAIMS, JSON.stringify(all.slice(-200))); audit(db, 'grant', { id, reward: body.reward, reason: body.reason }); save(db); return { id };
    },
    'GET claims': () => ({ pending: pendingClaims(store).map((c) => ({ id: c.id, reward: c.reward, reason: c.reason, created: c.created })) }),
    'GET audit': (db) => ({ rows: db.audit }),
    'POST backup': (db) => {
      const saves = {}; for (const k of ['meta', '0', '1', '2', '3']) { const v = store.get(`xphero.save.${k}`); if (v) saves[k] = v; }
      audit(db, 'backup', null); save(db);
      return { data: JSON.stringify({ kind: 'xphero-backup', v: 1, created: now(), admin: { ...db, audit: [] }, claims: read(store, CLAIMS, []), saves }) };
    },
    'POST restore': (db, body) => {
      let b; try { b = JSON.parse(String(body.data)); } catch { fail(400, 'Kein gültiges Backup (JSON)'); }
      if (!b || b.kind !== 'xphero-backup' || !b.admin || !b.saves) fail(400, 'Kein XP-Hero-Backup');
      for (const [k, v] of Object.entries(b.saves)) store.set(`xphero.save.${k}`, v);
      store.set(CLAIMS, JSON.stringify(b.claims || []));
      const nd = { ...fresh(), ...b.admin, audit: db.audit }; audit(nd, 'restore', { created: b.created }); save(nd); return { ok: true, restart: true };
    },
  };
  const table = Object.entries(routes).map(([k, fn]) => { const [m, p] = k.split(' '); return { m, re: new RegExp('^' + p.replace('*', '([^/]+)') + '$'), fn }; });
  return {
    async handle(path, method = 'GET', body = {}) {
      const p = path.replace(/^\//, '').replace(/\?.*$/, '');
      for (const r of table) { const m = r.re.exec(p); if (m && r.m === method) return r.fn(loadDb(store), body || {}, m.slice(1)); }
      fail(404, 'Unbekannte Anfrage');
    },
  };
}
