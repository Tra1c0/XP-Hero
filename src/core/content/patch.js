// Lokale Content-Änderungen als Patch gegen das eingebaute Paket (statt einer Vollkopie von rund 780 KB je Version).
// Nur geänderte Tabellen und Konfigwerte werden gespeichert; alles andere folgt bei einem App-Update automatisch dem neuen eingebauten Stand.
import { hash53, stable } from '../util.js';

const same = (a, b) => stable(a) === stable(b);
export const tableHash = (rows) => hash53(stable(rows));

export function makePatch(base, pack) {
  const p = { tables: {}, config: {}, configMeta: {}, meta: {}, bt: {} };
  for (const [t, rows] of Object.entries(pack.tables)) if (!same(rows, base.tables[t])) { p.tables[t] = rows; p.bt[t] = tableHash(base.tables[t] || []); }
  for (const k of Object.keys(pack.config)) if (!same(pack.config[k], base.config[k])) p.config[k] = pack.config[k];
  for (const k of Object.keys(pack.configMeta || {})) if (!same(pack.configMeta[k], (base.configMeta || {})[k])) p.configMeta[k] = pack.configMeta[k];
  for (const k of Object.keys(pack.meta || {})) if (!same(pack.meta[k], (base.meta || {})[k])) p.meta[k] = pack.meta[k];
  return p;
}
export const patchEmpty = (p) => !p || !(Object.keys(p.tables).length + Object.keys(p.config).length + Object.keys(p.configMeta).length + Object.keys(p.meta).length);

// Wendet den Patch auf ein frisches eingebautes Paket an (verändert es und gibt es zurück).
export function applyPatch(base, patch) {
  if (!patch) return base;
  for (const [t, rows] of Object.entries(patch.tables || {})) base.tables[t] = rows;
  Object.assign(base.config, patch.config || {});
  base.configMeta = { ...(base.configMeta || {}), ...(patch.configMeta || {}) };
  base.meta = { ...(base.meta || {}), ...(patch.meta || {}) };
  if (patch.version) base.version = patch.version;
  return base;
}
// Tabellen, die der Patch ersetzt, obwohl sich die eingebaute Tabelle seit dem Speichern geändert hat (App-Update): die eigene Fassung bleibt, Neuerungen der App fehlen dort.
export const staleTables = (base, patch) => Object.keys((patch && patch.tables) || {}).filter((t) => patch.bt && patch.bt[t] !== undefined && patch.bt[t] !== tableHash(base.tables[t] || []));

// Belohnungsliste prüfen (gleiche Regeln wie im Server): null = gültig, sonst Fehlertext.
export function rewardError(reward, pack) {
  if (!Array.isArray(reward) || !reward.length || reward.length > 20) return 'Reward muss eine Liste mit 1-20 Einträgen sein';
  const items = new Set(pack.tables.items.map((i) => i.id)), heroes = new Set(pack.tables.heroes.map((x) => x.id));
  for (const e of reward) {
    const ok = e && typeof e.item === 'string' && (items.has(e.item) || (e.item.startsWith('piece:') && heroes.has(e.item.slice(6))));
    if (!ok || !Number.isInteger(e.n) || e.n <= 0 || e.n > 1e12) return 'Reward-Eintrag ungültig (Item unbekannt oder Menge nicht 1..1e12)';
  }
  return null;
}
