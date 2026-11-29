// Waffenpaket „Splitterwerk“ (eigene Modelle, nur die orangenen Waffen): Zuordnung Waffen-ID -> Modell, Icon, Ton aus models/weapons/weapons.json.
// Waffen ohne Eintrag zeichnen weiter aus Grundformen und Klassen-Symbolen.
export const pack = { state: 'idle', items: {}, audio: {}, onReady: [] };
export function loadWeaponPack() {
  if (pack.state !== 'idle') return;
  pack.state = 'loading';
  fetch('models/weapons/weapons.json').then((r) => r.json()).then((j) => { pack.items = j.items || {}; pack.audio = j.audio || {}; pack.state = 'ready'; for (const f of pack.onReady) { try { f(); } catch { /* Anzeige aktualisiert sich später */ } } })
    .catch(() => { pack.state = 'failed'; });
}
export const weaponInfo = (id) => (id && pack.items[id]) || null;
