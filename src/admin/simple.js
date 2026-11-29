// Einfache Oberfläche des lokalen Admin-Panels: beschriftete Formulare, Auswahllisten, Regler und Knöpfe statt JSON.
// Erhält die Helfer aus admin.js (h = Element bauen, api = lokale Schnittstelle, say = Meldung, render = neu zeichnen).
export function makeSimple({ h, api, say, render }) {
  const nf = (n) => Number(n).toLocaleString('de-DE');
  const fmtT = (t) => (t ? new Date(t).toLocaleString('de-DE') : '–');
  const activePack = async () => { const l = await api('/content'); if (!l) return null; const pack = await api('/content/' + encodeURIComponent(l.active)); if (!pack) return null; const base = await api('/content/' + encodeURIComponent(l.versions.find((v) => !v.created).version)); return { list: l, pack, base }; };
  // Auswahlliste aller vergebbaren Dinge, gruppiert und mit deutschen Namen
  const GROUPS = [['Währungen', /^(gems|gold|exp)$/], ['Orbs', /^orb_/], ['Schlüssel', /^key_/], ['Tickets', /^(ticket_|spin_ticket|hero_select_ticket)/], ['Material', /^(wood|stone|bluestone|rune_dust|weapon_scroll|evo_coin|attr_point|synergy_point|crystal)$/], ['Münzen', /coin$/]];
  const NAMES = { gems: 'Gems', gold: 'Gold', exp: 'Segen-EP' };
  const itemSelect = (pack, value = 'gems') => {
    const sel = h('select', { cls: 'big' }), seen = new Set(), add = (label, items) => { if (!items.length) return; sel.append(h('optgroup', { label }, items.map(([id, nm]) => h('option', { value: id, selected: id === value }, nm)))); };
    const items = pack.tables.items.filter((i) => !/^loot_/.test(i.id)).map((i) => [i.id, NAMES[i.id] || i.name]);
    for (const [label, re] of GROUPS) { const g = items.filter(([id]) => re.test(id) && !seen.has(id)); g.forEach(([id]) => seen.add(id)); add(label, g); }
    add('Sonstiges', items.filter(([id]) => !seen.has(id)));
    add('Helden-Fragmente', pack.tables.heroes.map((x) => [`piece:${x.id}`, `Fragmente: ${x.name}`]));
    return sel;
  };
  const nameOf = (pack, id) => (id.startsWith('piece:') ? `Fragmente: ${(pack.tables.heroes.find((x) => x.id === id.slice(6)) || {}).name || id.slice(6)}` : NAMES[id] || (pack.tables.items.find((i) => i.id === id) || {}).name || id);
  const fmtReward = (pack, list) => list.map((r) => `${nf(r.n)} × ${nameOf(pack, r.item)}`).join(', ');
  // Menge: Zahlenfeld, Schnellknöpfe und Regler
  const amountInput = (start = 100) => {
    const num = h('input', { type: 'number', min: 1, max: 1e12, value: start, cls: 'big', inputmode: 'numeric' });
    const quick = h('div', { cls: 'chips' }, [10, 100, 1000, 10000, 100000].map((n) => h('button', { type: 'button', on: () => { num.value = n; } }, nf(n))));
    return { num, el: h('div', {}, num, quick), get: () => Math.max(1, Math.min(1e12, Math.floor(Number(num.value) || 0))) };
  };
  const step = (n, title, ...kids) => h('div', { cls: 'step' }, h('span', { cls: 'no' }, n), h('div', { cls: 'sbody' }, h('b', {}, title), ...kids));

  const S = {};
  // ------------------------------------------------------------ Geschenke
  const cart = [];
  S.give = async () => {
    const a = await activePack(); if (!a) return [];
    const { pack } = a, sel = itemSelect(pack), amt = amountInput(500);
    const pending = await api('/claims'), list = h('div', {});
    const redraw = () => list.replaceChildren(...(cart.length ? cart.map((r, i) => h('div', { cls: 'line' }, h('span', {}, `${nf(r.n)} × ${nameOf(pack, r.item)}`), h('button', { cls: 'warn', on: () => { cart.splice(i, 1); redraw(); } }, 'Entfernen'))) : [h('p', { cls: 'mut' }, 'Noch nichts ausgewählt.')]));
    redraw();
    const quickGive = async (item, n) => { const x = await api('/grants', 'POST', { reward: [{ item, n }], reason: 'Schnellgeschenk' }); if (x) { say(`${nf(n)} × ${nameOf(pack, item)} sind vorgemerkt – gehe zurück ins Spiel, dann werden sie gutgeschrieben.`); render(); } };
    return [h('div', { cls: 'card' }, h('h2', {}, '🎁 Dir etwas schenken'), h('p', { cls: 'mut' }, 'Die Dinge werden vorgemerkt und beim nächsten Öffnen des Spiels gutgeschrieben. Tippe nach dem Absenden oben auf „Zurück zum Spiel“.')),
      h('div', { cls: 'card' }, h('h3', {}, 'Schnell'), h('div', { cls: 'chips' }, [['gems', 500], ['gems', 5000], ['gold', 100000], ['gold', 10000000]].map(([i, n]) => h('button', { cls: 'pri', on: () => quickGive(i, n) }, `+ ${nf(n)} ${nameOf(pack, i)}`)))),
      h('div', { cls: 'card' }, h('h3', {}, 'Eigene Zusammenstellung'),
        step(1, 'Was möchtest du?', sel), step(2, 'Wie viel?', amt.el),
        step(3, 'Zur Liste hinzufügen', h('button', { cls: 'pri', on: () => { if (cart.length >= 20) return say('Höchstens 20 Einträge je Geschenk', true); const ex = cart.find((r) => r.item === sel.value); if (ex) ex.n = Math.min(1e12, ex.n + amt.get()); else cart.push({ item: sel.value, n: amt.get() }); redraw(); } }, '+ Hinzufügen')),
        h('h3', {}, 'Dein Geschenk'), list,
        h('button', { cls: 'pri big', on: async () => { if (!cart.length) return say('Die Liste ist leer', true); const x = await api('/grants', 'POST', { reward: cart.map((r) => ({ ...r })), reason: 'Admin-Geschenk' }); if (x) { cart.length = 0; say('Vorgemerkt – wird beim nächsten Öffnen des Spiels gutgeschrieben.'); render(); } } }, 'Geschenk absenden')),
      pending && pending.pending.length ? h('div', { cls: 'card' }, h('h3', {}, 'Noch nicht gutgeschrieben'), pending.pending.map((c) => h('div', { cls: 'line' }, h('span', {}, fmtReward(pack, c.reward)), h('span', { cls: 'mut' }, fmtT(c.created)))), h('p', { cls: 'mut' }, 'Diese Geschenke kommen an, sobald du das Spiel öffnest.')) : null];
  };
  // ------------------------------------------------------------ Codes
  S.codes = async () => {
    const a = await activePack(); if (!a) return [];
    const { pack } = a, rows = pack.tables.codes || [], sel = itemSelect(pack), amt = amountInput(100);
    const code = h('input', { placeholder: 'z. B. WILLKOMMEN', cls: 'big', maxlength: 32, autocapitalize: 'characters' }), exp = h('input', { type: 'date', cls: 'big' });
    const commit = async (next, msg) => { pack.tables.codes = next; const r = await api('/content', 'POST', { pack, note: msg }); if (!r) return; const x = await api(`/content/${encodeURIComponent(r.version)}/publish`, 'POST', {}); if (x) { say(`${msg} – gilt nach dem nächsten Öffnen des Spiels`); render(); } };
    return [h('div', { cls: 'card' }, h('h2', {}, '🎟 Codes'), h('p', { cls: 'mut' }, 'Einen Code gibst du im Spiel unter „Mehr → Belohnungscode“ ein. Jeder Code lässt sich pro Spielstand einmal einlösen.')),
      h('div', { cls: 'card' }, h('h3', {}, 'Neuen Code erstellen'), step(1, 'Code (4–32 Zeichen: Buchstaben, Ziffern, Bindestrich)', code), step(2, 'Belohnung', sel), step(3, 'Menge', amt.el), step(4, 'Läuft ab am (leer = nie)', exp),
        h('button', { cls: 'pri big', on: () => { const c = code.value.trim().toUpperCase(); if (!/^[A-Z0-9-]{4,32}$/.test(c)) return say('Der Code braucht 4–32 Zeichen (Buchstaben, Ziffern, Bindestrich).', true);
          commit([...rows.filter((x) => x.code !== c), { id: 'code_' + c.toLowerCase(), code: c, reward: [{ item: sel.value, n: amt.get() }], expires: exp.value ? new Date(exp.value + 'T23:59:59Z').toISOString() : null, max: 0, s: 'E' }], `Code ${c} erstellt`); } }, 'Code erstellen')),
      h('div', { cls: 'card' }, h('h3', {}, 'Vorhandene Codes'), rows.length ? rows.map((c) => h('div', { cls: 'line' }, h('span', {}, h('b', {}, c.code), ' – ', fmtReward(pack, c.reward), c.expires ? ` · bis ${new Date(c.expires).toLocaleDateString('de-DE')}` : ''),
        h('button', { cls: 'warn', on: () => confirm(`Code ${c.code} löschen?`) && commit(rows.filter((x) => x !== c), `Code ${c.code} gelöscht`) }, 'Löschen'))) : h('p', { cls: 'mut' }, 'Noch keine Codes.'))];
  };
  // ------------------------------------------------------------ Spielwerte (Regler)
  const SLIDERS = [
    ['Belohnungen', [['rewardFactor.gold', 'Gold-Faktor', 'Wie viel Gold Gegner fallen lassen (1 = normal)', 0.1, 10, 0.1, '×'], ['rewardFactor.drops', 'Beute-Faktor', 'Wie oft Gegner Material und Waffen fallen lassen (1 = normal)', 0.1, 10, 0.1, '×'], ['xp.factor', 'EP-Faktor', 'Wie schnell du Level aufsteigst (1 = normal)', 0.1, 20, 0.1, '×']]],
    ['Spielfigur', [['player.moveSpeed', 'Lauftempo', 'Grundgeschwindigkeit der Figur', 100, 600, 10, ''], ['player.baseCargo', 'Grund-Fracht', 'Wie viel du ohne Upgrades tragen kannst', 10, 5000, 10, ''], ['player.pickupRadius', 'Einsammel-Radius', 'Aus welcher Entfernung Beute aufgenommen wird', 40, 300, 5, '']]],
    ['Gegner', [['combat.defaultRespawnSec', 'Respawn-Zeit', 'Sekunden, bis besiegte Gegner zurückkehren', 2, 300, 1, ' s'], ['combat.enemyLeashM', 'Verfolgungsradius', 'Wie weit Gegner dir folgen, bevor sie zurückkehren (Meter)', 3, 30, 1, ' m']]],
    ['Tickets & Wiederbelebung (täglich)', [['dailyTickets.ticket_raid', 'Raid-Tickets', 'Tickets für Boss-Raids pro Tag', 0, 50, 1, ''], ['dailyTickets.ticket_tower', 'Tower-Tickets', 'Tickets für den Turm pro Tag', 0, 50, 1, ''], ['dailyTickets.ticket_tomb', 'Heldengrab-Tickets', 'Tickets für das Heldengrab pro Tag', 0, 50, 1, ''], ['caps.revive', 'Wiederbelebungen', 'Wie oft du pro Tag am Ort wiederbelebt werden kannst', 0, 50, 1, '']]],
  ];
  const getp = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o), setp = (o, path, v) => { const ks = path.split('.'), l = ks.pop(); ks.reduce((a, k) => a[k], o)[l] = v; };
  S.values = async () => {
    const a = await activePack(); if (!a) return [];
    const { pack, base } = a, vals = {}, rows = [];
    const changed = () => SLIDERS.flatMap(([, l]) => l).filter(([p]) => vals[p] !== getp(base.config, p));
    const saveBtn = h('button', { cls: 'pri big', on: async () => { for (const [p] of SLIDERS.flatMap(([, l]) => l)) setp(pack.config, p, vals[p]);
      const r = await api('/content', 'POST', { pack, note: 'Spielwerte per Regler' }); if (!r) return; const x = await api(`/content/${encodeURIComponent(r.version)}/publish`, 'POST', {}); if (x) { say('Gespeichert – gilt nach dem nächsten Öffnen des Spiels'); render(); } } }, 'Speichern & aktivieren');
    const upd = () => { const n = changed().length; saveBtn.textContent = n ? `Speichern & aktivieren (${n} geändert)` : 'Speichern & aktivieren'; };
    const body = SLIDERS.map(([title, list]) => h('div', { cls: 'card' }, h('h3', {}, title), list.map(([path, label, desc, min, max, st, unit]) => {
      vals[path] = getp(pack.config, path); const def = getp(base.config, path);
      const rng = h('input', { type: 'range', min, max, step: st, value: vals[path] }), num = h('input', { type: 'number', min, max, step: st, value: vals[path], cls: 'num' });
      const mark = h('span', { cls: 'mut' }, ''), refresh = () => { mark.textContent = vals[path] === def ? ` (Standard: ${nf(def)}${unit})` : ` (Standard: ${nf(def)}${unit}) – geändert`; };
      const set = (v) => { v = Math.min(max, Math.max(min, Number(v) || min)); vals[path] = v; rng.value = v; num.value = v; refresh(); upd(); };
      rng.addEventListener('input', () => set(rng.value)); num.addEventListener('change', () => set(num.value)); refresh();
      return h('div', { cls: 'slider' }, h('div', {}, h('b', {}, label), mark), h('div', { cls: 'mut' }, desc), h('div', { cls: 'srow' }, rng, num, h('span', {}, unit), h('button', { on: () => set(def) }, 'Standard')));
    })));
    upd();
    return [h('div', { cls: 'card' }, h('h2', {}, '🎚 Spielwerte'), h('p', { cls: 'mut' }, 'Stelle mit den Reglern ein, wie das Spiel sich anfühlt. Mit „Standard“ setzt du einen Wert zurück. Änderungen gelten nach dem nächsten Öffnen des Spiels.')), ...body,
      h('div', { cls: 'card' }, saveBtn, ' ', h('button', { cls: 'warn', on: async () => { if (!confirm('Alle Änderungen an den Spielwerten verwerfen?')) return; const x = await api(`/content/${encodeURIComponent(a.list.versions.find((v) => !v.created).version)}/publish`, 'POST', {}); if (x) { say('Alles auf Standard – gilt nach dem nächsten Öffnen des Spiels'); render(); } } }, 'Alles auf Standard zurücksetzen'))];
  };
  // ------------------------------------------------------------ Events
  const COUNTERS = [['kill:any', 'Gegner besiegen'], ['craft', 'Waffen schmieden'], ['bossKill', 'Bosse besiegen'], ['mode:tower:clear', 'Tower-Etagen schaffen'], ['chest:claim', 'Truhen öffnen']];
  S.events = async () => {
    const a = await activePack(); if (!a) return [];
    const { pack } = a, evs = pack.tables.events, sel = itemSelect(pack), amt = amountInput(50), counter = h('select', { cls: 'big' }, COUNTERS.map(([v, l]) => h('option', { value: v }, l)));
    const name = h('input', { cls: 'big', placeholder: 'z. B. Sommerjagd' }), d0 = new Date(), d1 = new Date(Date.now() + 7 * 86400000), dv = (d) => d.toISOString().slice(0, 10);
    const start = h('input', { type: 'date', cls: 'big', value: dv(d0) }), end = h('input', { type: 'date', cls: 'big', value: dv(d1) }), goals = [1, 2, 3].map((k) => h('input', { type: 'number', min: 1, cls: 'num', value: [100, 500, 2000][k - 1] }));
    const commit = async (msg) => { const r = await api('/content', 'POST', { pack, note: msg }); if (!r) return; const x = await api(`/content/${encodeURIComponent(r.version)}/publish`, 'POST', {}); if (x) { say(`${msg} – gilt nach dem nächsten Öffnen des Spiels`); render(); } };
    return [h('div', { cls: 'card' }, h('h2', {}, '📅 Events'), h('p', { cls: 'mut' }, 'Ein Event läuft von Starttag bis Endtag und gibt dir für drei Zielwerte jeweils eine Belohnung.')),
      h('div', { cls: 'card' }, h('h3', {}, 'Neues Event'), step(1, 'Name', name), step(2, 'Was wird gezählt?', counter), step(3, 'Von / bis', h('div', { cls: 'srow' }, start, ' – ', end)), step(4, 'Drei Zielwerte (z. B. 100 / 500 / 2000)', h('div', { cls: 'srow' }, ...goals)),
        step(5, 'Belohnung je Ziel', sel, amt.el),
        h('button', { cls: 'pri big', on: () => { const nm = name.value.trim(); if (!nm) return say('Bitte einen Namen eingeben', true); if (!start.value || !end.value || end.value < start.value) return say('Bitte Start- und Endtag prüfen', true);
          const id = 'ev_' + nm.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20) + '_' + Date.now().toString(36).slice(-4), reward = [{ item: sel.value, n: amt.get() }], gs = goals.map((g) => Math.max(1, Math.floor(Number(g.value) || 1)));
          evs.push({ id, name: nm, start: new Date(start.value + 'T00:00:00Z').toISOString(), end: new Date(end.value + 'T23:59:59Z').toISOString(), graceDays: 2, segment: { level: 1 },
            track: { id, name: nm, kind: 'event', baseline: true, nodes: gs.map((n) => ({ id: 'n' + n, name: `${COUNTERS.find((c) => c[0] === counter.value)[1]}: ${nf(n)}`, cond: { counter: counter.value, gte: n, scope: 'track' }, reward })) } }); commit(`Event „${nm}“ erstellt`); } }, 'Event erstellen')),
      h('div', { cls: 'card' }, h('h3', {}, 'Vorhandene Events'), evs.length ? evs.map((e, i) => h('div', { cls: 'line' }, h('span', {}, h('b', {}, e.name), ` · ${new Date(e.start).toLocaleDateString('de-DE')} – ${new Date(e.end).toLocaleDateString('de-DE')} · ${e.track.nodes.length} Ziele`),
        h('button', { cls: 'warn', on: () => { if (!confirm(`Event „${e.name}“ entfernen?`)) return; evs.splice(i, 1); commit(`Event „${e.name}“ entfernt`); } }, 'Entfernen'))) : h('p', { cls: 'mut' }, 'Noch keine Events.'))];
  };
  // ------------------------------------------------------------ Sicherung & PIN
  S.save = async (pinSet, setPin) => {
    const ta = h('textarea', { spellcheck: 'false', placeholder: 'Hier erscheint der Sicherungstext – oder füge einen eigenen zum Wiederherstellen ein.' }), cur = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'Aktuelle PIN', cls: 'big' }), nw = h('input', { type: 'password', inputmode: 'numeric', placeholder: 'Neue PIN (4–12 Ziffern, leer = keine PIN)', cls: 'big' });
    const copy = async () => { ta.select(); try { await navigator.clipboard.writeText(ta.value); say('In die Zwischenablage kopiert'); } catch { say('Text ist markiert – bitte lange drücken und kopieren'); } };
    return [h('div', { cls: 'card' }, h('h2', {}, '💾 Sicherung'), h('p', { cls: 'mut' }, 'Eine Sicherung enthält deinen Spielstand, deine Admin-Einstellungen und offene Geschenke als Text. Bewahre ihn z. B. in einer Notiz auf.'),
        step(1, 'Sicherung erstellen', h('button', { cls: 'pri', on: async () => { const r = await api('/backup', 'POST', {}); if (r) { ta.value = r.data; say(`Sicherung erstellt (${Math.round(r.data.length / 1024)} KB)`); } } }, 'Sicherung erstellen')),
        step(2, 'Text kopieren', h('button', { on: copy }, 'Kopieren')), step(3, 'Oder: Sicherung wiederherstellen', h('button', { cls: 'warn', on: async () => { if (!ta.value.trim() || !confirm('Spielstand und Admin-Einstellungen durch diese Sicherung ersetzen?')) return; const r = await api('/restore', 'POST', { data: ta.value }); if (r) say('Wiederhergestellt – gilt nach dem nächsten Öffnen des Spiels'); } }, 'Wiederherstellen')), ta),
      h('div', { cls: 'card' }, h('h2', {}, '🔒 PIN-Sperre'), h('p', { cls: 'mut' }, `Aktuell: ${pinSet ? 'PIN gesetzt' : 'keine PIN'}. Die PIN verhindert nur versehentliches Öffnen des Admin-Panels.`),
        pinSet ? step(1, 'Aktuelle PIN', cur) : null, step(pinSet ? 2 : 1, 'Neue PIN', nw), h('button', { cls: 'pri', on: async () => { const r = await api('/pin', 'POST', { current: cur.value, pin: nw.value }); if (r) { setPin(r.pin); say(r.pin ? 'PIN gesetzt' : 'PIN entfernt'); render(); } } }, 'Speichern'))];
  };
  // ------------------------------------------------------------ Protokoll
  const ACT = { grant: 'Geschenk vorgemerkt', content_draft: 'Änderung gespeichert', content_publish: 'Änderung aktiviert', content_reset: 'Alle Änderungen zurückgesetzt', content_rollback: 'Frühere Version aktiviert', backup: 'Sicherung erstellt', restore: 'Sicherung wiederhergestellt', pin_set: 'PIN gesetzt', pin_clear: 'PIN entfernt' };
  S.log = async () => {
    const r = await api('/audit'); if (!r) return [];
    return [h('div', { cls: 'card' }, h('h2', {}, '📜 Verlauf'), h('p', { cls: 'mut' }, 'Die letzten Änderungen, die du im Admin-Panel gemacht hast.')),
      h('div', { cls: 'card' }, r.rows.length ? r.rows.slice(0, 60).map((x) => h('div', { cls: 'line' }, h('span', {}, h('b', {}, ACT[x.action] || x.action), x.detail ? h('span', { cls: 'mut' }, ' – ' + (() => { try { const d = JSON.parse(x.detail); return d.note || d.reason || (d.reward ? d.reward.map((q) => `${q.n} ${q.item}`).join(', ') : d.version || ''); } catch { return ''; } })()) : null), h('span', { cls: 'mut' }, fmtT(x.ts)))) : h('p', { cls: 'mut' }, 'Noch nichts.'))];
  };
  return S;
}
