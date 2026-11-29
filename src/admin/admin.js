// Admin-Panel. Zwei Betriebsarten mit derselben Oberfläche: (1) am eigenen Server (Benutzer/Passwort, Token nur in sessionStorage), (2) lokal in der App (?local=1):
// dann läuft die Schnittstelle auf dem Gerät (core/adminlocal.js), ohne Server; optional mit PIN-Sperre.
// Der Content-Editor ist generisch: jede Tabelle und jeder Konfigwert des Pakets ist editierbar, wird serverseitig validiert,
// als Entwurf versioniert und erst durch "Veröffentlichen" aktiv. Rollback = ältere Version erneut veröffentlichen.
import { makeSimple } from './simple.js';
const $ = (s) => document.querySelector(s);
const h = (tag, a = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(a)) { if (k === 'on') e.addEventListener('click', v); else if (k === 'cls') e.className = v; else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v); } for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k))); return e; };
const LOCAL = new URLSearchParams(location.search).has('local');
let localApi = null, pinSet = false;
let token = sessionStorage.getItem('xphero.admin') || '', me = JSON.parse(sessionStorage.getItem('xphero.admin.me') || 'null'), view = LOCAL ? 'give' : 'content';
let pack = null, loaded = null, tbl = 'config', sel = null, dirty = false;
const say = (m, err) => { const d = h('div', { cls: err ? 'err' : '' }, m); $('#msg').append(d); setTimeout(() => d.remove(), err ? 7000 : 3500); };
async function api(path, method = 'GET', body) {
  if (LOCAL) {
    try { return await localApi.handle(path, method, body); } catch (e) {
      if (e.status === 401 && path !== '/login') { token = ''; sessionStorage.removeItem('xphero.admin'); render(); }
      say((e.error || e.message) + (e.extra && e.extra.errors ? ': ' + e.extra.errors.slice(0, 5).join(' | ') : ''), true); return null;
    }
  }
  const r = await fetch('/api/admin' + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { token = ''; sessionStorage.removeItem('xphero.admin'); render(); }
  if (!r.ok) { say((data.error || 'Fehler ' + r.status) + (data.errors ? ': ' + data.errors.slice(0, 5).join(' | ') : ''), true); return null; }
  return data;
}
const fmtT = (t) => (t ? new Date(t).toLocaleString('de-DE') : '–');
const VIEWS = LOCAL ? [['give', '🎁 Geschenke'], ['values', '🎚 Spielwerte'], ['codes', '🎟 Codes'], ['events', '📅 Events'], ['save', '💾 Sicherung & PIN'], ['log', '📜 Verlauf'], ['content', '🛠 Experten']]
  : [['content', 'Content & Balancing'], ['events', 'Events'], ['codes', 'Codes'], ['profiles', 'Profile & Grants'], ['audit', 'Audit-Log'], ['system', 'System']];

async function render() {
  $('#who').textContent = me && token ? (LOCAL ? 'Auf diesem Gerät' : `${me.user} (${me.role})`) : '';
  $('#nav').replaceChildren(...(token ? [...VIEWS.map(([id, l]) => h('button', { cls: view === id ? 'on' : '', on: () => { view = id; render(); } }, l)), h('button', { on: async () => { await api('/logout', 'POST', {}); token = ''; sessionStorage.clear(); render(); } }, LOCAL && !pinSet ? 'Sperren' : 'Abmelden')] : []), ...(LOCAL ? [h('a', { cls: 'back', href: '../client/index.html' }, '← Zurück zum Spiel')] : []));
  const main = $('#main');
  if (!token) return main.replaceChildren(loginView());
  main.replaceChildren(h('p', { cls: 'mut' }, 'Lädt …'));
  main.replaceChildren(...(await V[view]()));
}
function loginView() {
  if (LOCAL) {
    const p = h('input', { id: 'p', type: 'password', inputmode: 'numeric', autocomplete: 'off' });
    const go = async () => { const r = await api('/login', 'POST', { password: p.value }); if (r) { token = r.token; me = r; sessionStorage.setItem('xphero.admin', token); sessionStorage.setItem('xphero.admin.me', JSON.stringify({ user: r.user, role: r.role })); render(); } };
    p.addEventListener('keydown', (e) => e.key === 'Enter' && go());
    return h('div', { cls: 'card', style: 'max-width:360px;margin:40px auto' }, h('h2', {}, 'Admin-Panel'), h('label', {}, 'PIN', p), h('button', { cls: 'pri', on: go }, 'Öffnen'));
  }
  const u = h('input', { id: 'u', autocomplete: 'username', value: 'admin' }), p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password' });
  const go = async () => { const r = await api('/login', 'POST', { user: u.value, password: p.value }); if (r) { token = r.token; me = r; sessionStorage.setItem('xphero.admin', token); sessionStorage.setItem('xphero.admin.me', JSON.stringify({ user: r.user, role: r.role })); render(); } };
  p.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  return h('div', { cls: 'card', style: 'max-width:360px;margin:40px auto' }, h('h2', {}, 'Anmelden'), h('label', {}, 'Benutzer', u), h('label', {}, 'Passwort', p), h('button', { cls: 'pri', on: go }, 'Anmelden'));
}
const rowKey = (r) => { for (const k of ['id', 'feature', 'floor', 'tier', 'star', 'idx', 'level', 'rarity']) if (r[k] !== undefined) return r[k]; return '?'; };
const statusTag = (s) => h('span', { cls: 'tag ' + (s === '?' ? 'Q' : s), title: 'D belegt · B beobachtet · R rekonstruiert · E eigener Wert · ? offen' }, s || '–');

const V = {};
V.content = async () => {
  const list = await api('/content');
  if (!list) return [];
  if (!pack) { pack = await api('/content/' + encodeURIComponent(list.active)); loaded = list.active; dirty = false; }
  const names = ['config', ...Object.keys(pack.tables)];
  const rows = tbl === 'config' ? Object.keys(pack.config).map((k) => ({ k, label: k, s: (pack.configMeta[k] || {}).status })) : pack.tables[tbl].map((r, i) => ({ k: i, label: `${rowKey(r)}${r.name ? ' – ' + r.name : ''}`, s: r.s }));
  if (sel == null || !rows.some((r) => r.k === sel)) sel = rows.length ? rows[0].k : null;
  const cur = sel == null ? null : tbl === 'config' ? pack.config[sel] : pack.tables[tbl][sel];
  const ta = h('textarea', { spellcheck: 'false' }); ta.value = cur === undefined ? '' : JSON.stringify(cur, null, 2);
  const meta = tbl === 'config' ? pack.configMeta[sel] || {} : pack.meta[tbl] || {};
  const apply = () => { let v; try { v = JSON.parse(ta.value); } catch (e) { return say('Kein gültiges JSON: ' + e.message, true); } if (tbl === 'config') pack.config[sel] = v; else pack.tables[tbl][sel] = v; dirty = true; say('Übernommen (noch nicht gespeichert)'); render(); };
  const note = h('input', { placeholder: 'Änderungsnotiz (für Audit-Log)', style: 'flex:1;min-width:200px' });
  const filter = h('input', { placeholder: 'Filter …', style: 'width:100%;margin-bottom:6px' });
  const listEl = h('div', { cls: 'list' });
  const drawList = () => listEl.replaceChildren(...rows.filter((r) => !filter.value || r.label.toLowerCase().includes(filter.value.toLowerCase())).slice(0, 400).map((r) => h('button', { cls: r.k === sel ? 'on' : '', on: () => { sel = r.k; render(); } }, r.label, ' ', r.s ? statusTag(r.s) : null)));
  filter.addEventListener('input', drawList); drawList();
  return [h('div', { cls: 'card' }, h('div', { cls: 'rowf' }, h('b', {}, `Bearbeitet: ${loaded}${dirty ? ' (ungespeicherte Änderungen)' : ''}`), h('span', { cls: 'mut' }, `Aktiv: ${list.active}`), note,
      h('button', { on: async () => { const r = await api('/validate', 'POST', { pack }); if (r) say(r.errors.length ? `${r.errors.length} Fehler: ${r.errors.slice(0, 4).join(' | ')}` : 'Gültig', r.errors.length > 0); } }, 'Validieren'),
      h('button', { cls: 'pri', on: async () => { const r = await api('/content', 'POST', { pack, note: note.value }); if (r) { say(`Entwurf ${r.version} gespeichert`); loaded = r.version; pack.version = r.version; dirty = false; render(); } } }, 'Als Entwurf speichern'),
      LOCAL ? h('button', { cls: 'pri', on: async () => { const r = await api('/content', 'POST', { pack, note: note.value || 'Änderung am Gerät' }); if (!r) return; const x = await api(`/content/${encodeURIComponent(r.version)}/publish`, 'POST', {}); if (x) { say(`Aktiv: ${r.version} – wirkt beim nächsten Start des Spiels`); loaded = r.version; pack.version = r.version; dirty = false; render(); } } }, 'Speichern & aktivieren') : null)),
    h('div', { cls: 'grid' }, h('div', {}, h('label', {}, 'Tabelle', h('select', { id: 'tsel' }, names.map((n) => h('option', { value: n, selected: n === tbl }, `${n}${n !== 'config' ? ` (${pack.tables[n].length})` : ''}`)))), filter, listEl),
      h('div', { cls: 'card' }, h('p', {}, statusTag(tbl === 'config' ? meta.status : meta.status), ' ', h('span', { cls: 'mut' }, meta.note || '')),
        ta, h('div', { cls: 'rowf', style: 'margin-top:8px' }, h('button', { cls: 'pri', on: apply }, 'Zeile übernehmen'),
          tbl !== 'config' ? h('button', { on: () => { const c = JSON.parse(JSON.stringify(cur || {})); if (c.id !== undefined) c.id = c.id + '_neu'; pack.tables[tbl].push(c); sel = pack.tables[tbl].length - 1; dirty = true; render(); } }, 'Als neue Zeile duplizieren') : null,
          tbl !== 'config' && cur ? h('button', { cls: 'warn', on: () => { if (confirm('Zeile löschen?')) { pack.tables[tbl].splice(sel, 1); sel = null; dirty = true; render(); } } }, 'Zeile löschen') : null))),
    h('div', { cls: 'card' }, h('h3', {}, 'Versionen'), h('div', { cls: 'wrap' }, h('table', {}, h('tr', {}, ['Version', 'Status', 'Notiz', 'Autor', 'Erstellt', ''].map((x) => h('th', {}, x))),
      list.versions.map((v) => h('tr', {}, h('td', {}, v.version), h('td', {}, v.status + (v.version === list.active ? ' · AKTIV' : '')), h('td', {}, v.note || '', v.stale && v.stale.length ? h('div', { cls: 'mut' }, `Achtung: Tabellen ${v.stale.join(', ')} haben sich in der App seit dem Speichern geändert; hier gilt weiter deine Fassung.`) : null), h('td', {}, v.author), h('td', {}, v.created ? fmtT(v.created) : '–'),
        h('td', {}, h('button', { on: async () => { if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return; pack = await api('/content/' + encodeURIComponent(v.version)); loaded = v.version; dirty = false; sel = null; render(); } }, 'Laden'), ' ',
          v.version !== list.active ? h('button', { cls: v.status === 'archived' ? 'warn' : 'pri', on: async () => { if (!confirm(`${v.version} für alle Spieler aktivieren?`)) return; const r = await api(`/content/${encodeURIComponent(v.version)}/publish`, 'POST', {}); if (r) { say(LOCAL ? `Aktiv: ${r.active} – wirkt beim nächsten Start des Spiels` : `Aktiv: ${r.active}`); render(); } } }, v.status === 'archived' ? (LOCAL && !v.created ? 'Auf Originalwerte zurück' : 'Rollback hierauf') : 'Veröffentlichen') : null))))))];
};
V.events = async () => {
  await V.content();
  const evs = pack.tables.events;
  const f = { id: h('input', { placeholder: 'ev_sommer' }), name: h('input', { placeholder: 'Sommerjagd' }), start: h('input', { type: 'datetime-local' }), end: h('input', { type: 'datetime-local' }), level: h('input', { type: 'number', value: 1, min: 1 }),
    counter: h('input', { value: 'kill:any' }), goals: h('input', { value: '100,500,2000' }), reward: h('input', { value: '[{"item":"gems","n":50}]' }) };
  const add = () => {
    let reward; try { reward = JSON.parse(f.reward.value); } catch { return say('Reward ist kein gültiges JSON', true); }
    if (!f.id.value || !f.start.value || !f.end.value) return say('ID, Start und Ende sind Pflicht', true);
    evs.push({ id: f.id.value, name: f.name.value || f.id.value, start: new Date(f.start.value).toISOString(), end: new Date(f.end.value).toISOString(), graceDays: 2, segment: { level: Number(f.level.value) || 1 },
      track: { id: f.id.value, name: f.name.value || f.id.value, kind: 'event', baseline: true, nodes: f.goals.value.split(',').map((x) => Number(x.trim())).filter((x) => x > 0).map((n) => ({ id: 'n' + n, name: `${f.counter.value} ${n}`, cond: { counter: f.counter.value, gte: n, scope: 'track' }, reward })) } });
    dirty = true; say('Event angelegt – unter „Content & Balancing“ validieren, speichern und veröffentlichen.'); render();
  };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Events im bearbeiteten Paket'), h('div', { cls: 'wrap' }, h('table', {}, h('tr', {}, ['ID', 'Name', 'Start (UTC)', 'Ende (UTC)', 'Ziele', ''].map((x) => h('th', {}, x))),
      evs.map((e, i) => h('tr', {}, h('td', {}, e.id), h('td', {}, e.name), h('td', {}, e.start), h('td', {}, e.end), h('td', {}, e.track.nodes.length), h('td', {}, h('button', { cls: 'warn', on: () => { evs.splice(i, 1); dirty = true; render(); } }, 'Entfernen'))))))),
    h('div', { cls: 'card' }, h('h3', {}, 'Neues Event'), h('div', { cls: 'rowf' }, h('label', {}, 'ID', f.id), h('label', {}, 'Name', f.name), h('label', {}, 'Start', f.start), h('label', {}, 'Ende', f.end), h('label', {}, 'ab Level', f.level)),
      h('div', { cls: 'rowf' }, h('label', {}, 'Zähler (z. B. kill:any, craft, mode:tower:clear)', f.counter), h('label', {}, 'Zielwerte', f.goals), h('label', { style: 'flex:1' }, 'Reward je Ziel (JSON)', f.reward)),
      h('button', { cls: 'pri', on: add }, 'Event hinzufügen'), h('p', { cls: 'mut' }, 'Komplexere Events (eigene Bedingungen, Segmentregeln) lassen sich in der Tabelle „events“ als JSON bearbeiten.'))];
};
V.codes = async () => {
  if (LOCAL) return V.codesLocal();
  const r = await api('/codes'); if (!r) return [];
  const f = { code: h('input', { placeholder: 'WILLKOMMEN' }), reward: h('input', { value: '[{"item":"gems","n":100}]', style: 'min-width:260px' }), exp: h('input', { type: 'date' }), max: h('input', { type: 'number', value: 0, min: 0, style: 'width:90px' }), note: h('input', { placeholder: 'Notiz' }) };
  const add = async () => { let reward; try { reward = JSON.parse(f.reward.value); } catch { return say('Reward ist kein gültiges JSON', true); } const x = await api('/codes', 'POST', { code: f.code.value, reward, expires: f.exp.value || null, maxUses: Number(f.max.value), note: f.note.value }); if (x) { say('Code gespeichert'); render(); } };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Neuer Belohnungscode'), h('div', { cls: 'rowf' }, h('label', {}, 'Code', f.code), h('label', {}, 'Reward (JSON)', f.reward), h('label', {}, 'Ablauf', f.exp), h('label', {}, 'Max. Einlösungen (0 = ∞)', f.max), h('label', {}, 'Notiz', f.note), h('button', { cls: 'pri', on: add }, 'Speichern'))),
    h('div', { cls: 'card wrap' }, h('table', {}, h('tr', {}, ['Code', 'Reward', 'Ablauf', 'Einlösungen', 'Notiz', ''].map((x) => h('th', {}, x))), r.codes.length ? r.codes.map((c) => h('tr', {}, h('td', {}, c.code), h('td', {}, JSON.stringify(c.reward)), h('td', {}, fmtT(c.expires)), h('td', {}, `${c.uses}${c.max_uses ? ' / ' + c.max_uses : ''}`), h('td', {}, c.note || ''),
      h('td', {}, h('button', { cls: 'warn', on: async () => { if (confirm('Code löschen?') && (await api('/codes/' + c.code, 'DELETE'))) render(); } }, 'Löschen')))) : h('tr', {}, h('td', { colspan: 6, cls: 'mut' }, 'Noch keine Codes. Jeder Code ist pro Profil genau einmal einlösbar.'))))];
};
// Lokal sind Belohnungscodes Zeilen der Content-Tabelle "codes" (im Spiel unter Mehr → Code einlösen; je Profil einmal einlösbar).
V.codesLocal = async () => {
  const list = await api('/content'); if (!list) return [];
  const cp = await api('/content/' + encodeURIComponent(list.active)); if (!cp) return [];
  const rows = cp.tables.codes || [];
  const f = { code: h('input', { placeholder: 'WILLKOMMEN' }), reward: h('input', { value: '[{"item":"gems","n":100}]', style: 'min-width:260px' }), exp: h('input', { type: 'date' }) };
  const commit = async (next, msg) => { cp.tables.codes = next; const r = await api('/content', 'POST', { pack: cp, note: msg }); if (!r) return; const x = await api(`/content/${encodeURIComponent(r.version)}/publish`, 'POST', {}); if (x) { pack = null; say(`${msg} – wirkt beim nächsten Start des Spiels`); render(); } };
  const add = () => {
    let reward; try { reward = JSON.parse(f.reward.value); } catch { return say('Reward ist kein gültiges JSON', true); }
    const code = f.code.value.trim().toUpperCase(); if (!/^[A-Z0-9-]{4,32}$/.test(code)) return say('Code: 4-32 Zeichen A-Z, 0-9, Bindestrich', true);
    const row = { id: 'code_' + code.toLowerCase(), code, reward, expires: f.exp.value ? new Date(f.exp.value + 'T23:59:59Z').toISOString() : null, max: 0, s: 'E' };
    commit([...rows.filter((x) => x.code !== code), row], `Code ${code} gespeichert`);
  };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Neuer Belohnungscode'), h('div', { cls: 'rowf' }, h('label', {}, 'Code', f.code), h('label', {}, 'Reward (JSON)', f.reward), h('label', {}, 'Ablauf', f.exp), h('button', { cls: 'pri', on: add }, 'Speichern & aktivieren')),
      h('p', { cls: 'mut' }, 'Rewards: item-IDs aus der Tabelle „items“ (z. B. gems, gold) oder piece:<Held>. Ein Code ist pro Profil genau einmal einlösbar.')),
    h('div', { cls: 'card wrap' }, h('table', {}, h('tr', {}, ['Code', 'Reward', 'Ablauf', ''].map((x) => h('th', {}, x))), rows.length ? rows.map((c) => h('tr', {}, h('td', {}, c.code), h('td', {}, JSON.stringify(c.reward)), h('td', {}, c.expires ? fmtT(Date.parse(c.expires)) : '–'),
      h('td', {}, h('button', { cls: 'warn', on: () => confirm('Code löschen?') && commit(rows.filter((x) => x !== c), `Code ${c.code} gelöscht`) }, 'Löschen')))) : h('tr', {}, h('td', { colspan: 4, cls: 'mut' }, 'Noch keine Codes.'))))];
};
V.profiles = async () => {
  const r = await api('/profiles'); if (!r) return [];
  const f = { id: h('input', { placeholder: 'Profil-ID' }), reward: h('input', { value: '[{"item":"gems","n":100}]', style: 'min-width:260px' }), reason: h('input', { placeholder: 'Begründung (Pflicht)', style: 'min-width:220px' }) };
  const grant = async () => { let reward; try { reward = JSON.parse(f.reward.value); } catch { return say('Reward ist kein gültiges JSON', true); } const x = await api('/grants', 'POST', { profileId: f.id.value, reward, reason: f.reason.value }); if (x) say(LOCAL ? `Grant ${x.id} angelegt – wird beim nächsten Start des Spiels gutgeschrieben` : `Grant ${x.id} angelegt – Zustellung beim nächsten Sync des Profils`); };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Kontrollierter Grant (nur Rolle admin, wird protokolliert)'), h('div', { cls: 'rowf' }, LOCAL ? null : h('label', {}, 'Profil', f.id), h('label', {}, 'Reward (JSON)', f.reward), h('label', {}, 'Begründung', f.reason), h('button', { cls: 'pri', on: grant }, 'Grant anlegen'))),
    h('div', { cls: 'card wrap' }, h('table', {}, h('tr', {}, ['Profil', 'Level', 'Gems', 'Revision', 'Zuletzt', 'Sandbox', ''].map((x) => h('th', {}, x))), r.profiles.length ? r.profiles.map((p) => h('tr', {}, h('td', {}, p.id), h('td', {}, p.summary?.level ?? '–'), h('td', {}, p.summary?.gems ?? '–'), h('td', {}, p.revision), h('td', {}, fmtT(p.updated)), h('td', {}, p.sandbox ? 'ja (keine Ranglisten)' : 'nein'),
      h('td', {}, h('button', { on: () => { f.id.value = p.id; say('Profil in Grant-Formular übernommen'); } }, 'Für Grant wählen'), ' ', LOCAL ? null : h('button', { on: async () => { if (await api(`/profiles/${p.id}/sandbox`, 'POST', { sandbox: !p.sandbox })) render(); } }, p.sandbox ? 'Sandbox aus' : 'Als Testprofil markieren')))) : h('tr', {}, h('td', { colspan: 7, cls: 'mut' }, 'Noch keine Profile. Profile entstehen, wenn ein Spieler im Spiel unter „Mehr“ den Sync aktiviert.'))))];
};
V.audit = async () => { const r = await api('/audit'); return r ? [h('div', { cls: 'card wrap' }, h('table', {}, h('tr', {}, ['Zeit', 'Benutzer', 'Aktion', 'Detail'].map((x) => h('th', {}, x))), r.rows.map((a) => h('tr', {}, h('td', {}, fmtT(a.ts)), h('td', {}, a.user), h('td', {}, a.action), h('td', {}, h('pre', {}, a.detail))))))] : []; };
V.system = async () => {
  if (LOCAL) return V.systemLocal();
  const u = await api('/users');
  const f = { user: h('input', { placeholder: 'Benutzer' }), pw: h('input', { type: 'password', placeholder: 'Passwort (min. 10 Zeichen)' }), role: h('select', {}, ['viewer', 'editor', 'admin'].map((r) => h('option', {}, r))) };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Backup'), h('p', { cls: 'mut' }, 'Schreibt eine konsistente Kopie der Datenbank in den Datenordner des Servers. Wiederherstellung: Server stoppen, Datei als xphero.db einsetzen, starten.'), h('button', { on: async () => { const r = await api('/backup', 'POST', {}); if (r) say('Backup: ' + r.file); } }, 'Backup jetzt erstellen')),
    u ? h('div', { cls: 'card' }, h('h3', {}, 'Admin-Konten und Rollen'), h('p', { cls: 'mut' }, 'viewer: nur lesen · editor: Content-Entwürfe, Events, Codes · admin: veröffentlichen, Grants, Konten, Backup'),
      h('table', {}, u.users.map((x) => h('tr', {}, h('td', {}, x.user), h('td', {}, x.role)))), h('div', { cls: 'rowf' }, h('label', {}, 'Benutzer', f.user), h('label', {}, 'Passwort', f.pw), h('label', {}, 'Rolle', f.role),
        h('button', { cls: 'pri', on: async () => { if (await api('/users', 'POST', { user: f.user.value, password: f.pw.value, role: f.role.value })) { say('Konto gespeichert'); render(); } } }, 'Anlegen / ändern'))) : h('div', { cls: 'card mut' }, 'Kontenverwaltung erfordert die Rolle admin.')];
};
V.systemLocal = async () => {
  const ta = h('textarea', { spellcheck: 'false', placeholder: 'Backup-Text hier einfügen, um wiederherzustellen' }), cur = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'Aktuelle PIN' }), nw = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'Neue PIN (4-12 Ziffern, leer = ohne)' });
  const copy = async () => { ta.select(); try { await navigator.clipboard.writeText(ta.value); say('In die Zwischenablage kopiert'); } catch { document.execCommand && document.execCommand('copy'); say('Text markiert – bitte kopieren'); } };
  return [h('div', { cls: 'card' }, h('h3', {}, 'Backup'), h('p', { cls: 'mut' }, 'Erzeugt einen Text mit Spielstand, Content-Versionen und offenen Grants. Kopiere ihn an einen sicheren Ort. Zum Wiederherstellen den Text einfügen und „Wiederherstellen“ drücken.'),
      h('div', { cls: 'rowf' }, h('button', { on: async () => { const r = await api('/backup', 'POST', {}); if (r) { ta.value = r.data; say(`Backup erzeugt (${Math.round(r.data.length / 1024)} KB)`); } } }, 'Backup erzeugen'), h('button', { on: copy }, 'Kopieren'),
        h('button', { cls: 'warn', on: async () => { if (!ta.value.trim() || !confirm('Spielstand und Admin-Daten durch dieses Backup ersetzen?')) return; const r = await api('/restore', 'POST', { data: ta.value }); if (r) say('Wiederhergestellt – beim nächsten Start des Spiels aktiv'); } }, 'Wiederherstellen')), ta),
    h('div', { cls: 'card' }, h('h3', {}, 'PIN-Sperre'), h('p', { cls: 'mut' }, `Aktuell: ${pinSet ? 'PIN gesetzt' : 'keine PIN'}. Die PIN verhindert nur versehentliches Öffnen; wer Zugriff auf das Gerät hat, kommt trotzdem an die Daten.`),
      h('div', { cls: 'rowf' }, pinSet ? cur : null, nw, h('button', { cls: 'pri', on: async () => { const r = await api('/pin', 'POST', { current: cur.value, pin: nw.value }); if (r) { pinSet = r.pin; say(pinSet ? 'PIN gesetzt' : 'PIN entfernt'); render(); } } }, 'Speichern'))),
    h('div', { cls: 'card' }, h('h3', {}, 'Hinweis'), h('p', { cls: 'mut' }, 'Änderungen am Content werden als Patch gegen die Werte dieser App gespeichert und gelten nach dem nächsten Start des Spiels. „Auf Originalwerte zurück“ steht in der Versionsliste unter Content & Balancing.'))];
};
if (LOCAL) { // einfache Oberfläche: beschriftete Formulare, Auswahllisten und Regler; der alte JSON-Editor bleibt als „Experten“
  const SIMPLE = makeSimple({ h, api, say, render });
  Object.assign(V, { give: SIMPLE.give, values: SIMPLE.values, codes: SIMPLE.codes, events: SIMPLE.events, log: SIMPLE.log, save: () => SIMPLE.save(pinSet, (v) => { pinSet = v; }) });
}
document.addEventListener('change', (e) => { if (e.target.id === 'tsel') { tbl = e.target.value; sel = null; render(); } });
(async () => {
  if (LOCAL) {
    const [{ localAdmin }, { buildBaseContent }] = await Promise.all([import('../core/adminlocal.js'), import('../core/content/base.js')]);
    const mem = new Map();
    const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return mem.get(k) ?? null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { throw e; } } };
    localApi = localAdmin({ store, buildBase: buildBaseContent });
    pinSet = (await localApi.handle('/session')).pin;
    if (!pinSet) { token = 'local'; me = { user: 'Gerät', role: 'admin' }; }
  }
  render();
})();
