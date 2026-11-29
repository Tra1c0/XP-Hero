// Waffentöne (Web Audio): kurze Samples, beim ersten Tippen freigeschaltet, Lautstärke aus settings.sfx (0 = stumm). Keine Netzverbindung, Dateien liegen in der App.
import { pack } from './weaponpack.js';
let ctx = null; const bufs = new Map(), last = {};
const unlock = () => { if (ctx) return; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } };
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, unlock, { once: false, passive: true });
async function load(name) {
  if (bufs.has(name)) return bufs.get(name);
  bufs.set(name, null); const src = pack.audio[name]; if (!src || !ctx) { bufs.delete(name); return null; }
  try { const r = await fetch('models/weapons/' + src); bufs.set(name, await ctx.decodeAudioData(await r.arrayBuffer())); } catch { bufs.set(name, null); }
  return bufs.get(name);
}
export function play(name, vol = 0.6, rate = 1) {
  if (!ctx || vol <= 0 || !pack.audio[name]) return;
  const now = performance.now(); if (now - (last[name] || 0) < 60) return; last[name] = now;
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  const b = bufs.get(name);
  if (!b) { load(name); return; }
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.playbackRate.value = rate * (0.96 + Math.random() * 0.08); g.gain.value = Math.min(1, vol) * 0.7; s.connect(g); g.connect(ctx.destination); s.start();
}
