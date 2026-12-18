'use strict';
/* ============================================================
   TWITTERING MACHINE — a listening, learning mechanical bird
   ============================================================ */
const IW = 840, IH = 1401;
const $ = s => document.querySelector(s);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const ftom = f => 69 + 12 * Math.log2(f / 440);
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const pickWeighted = (arr, wf) => { let tot = 0; for (const x of arr) tot += Math.max(0, wf(x)); let r = Math.random() * tot; for (const x of arr) { r -= Math.max(0, wf(x)); if (r <= 0) return x; } return arr[arr.length - 1]; };
const cosSim = (a, b) => { let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return d / (Math.sqrt(na * nb) + 1e-9); };
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const YAMNET_URL = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
const FACE_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

/* ---------------- settings & persistent state ---------------- */
const DEFAULTS = {
  provider: 'openai', openaiKey: '', openaiModel: 'gpt-6-luna', apiKey: '', model: 'claude-sonnet-5-5', canon: '', arrangeEveryMin: 60, autoArrange: true,
  mpVersion: '0.10.14', micDevice: '',
  threshold: 2.0, hysteresis: 0.55, habituationSec: 12, minLevelDb: -58,
  speechMode: 'granulate', keepMelodicAudio: true, maxSamples: 200,
  runDays: 14, plasticityStart: 1.0, plasticityFloor: 0.05, plasticityOverride: -1,
  pitchConfidence: 0.72, showDiag: false, waitAfterMusic: 2.5, composers: 'both', scoreEffort: 'medium', scoreModel: 'gpt-6.1-sol', gemsOn: true, gemNominate: 0.6, gemPush: 0.85, gemRecur: 3, judgeBlind: true, maxGems: 12, gemEveryMin: 3, judgeModel: '', judgeEffort: 'high', composerEffort: 'low', allowKnownGems: true, composerServer: 'off', serverUrl: '/api/compose', musicalityBoost: 1, melodySimplicity: 10, outOfKeyCost: 0.35, minNoteSec: 0.09, phraseEndSec: 1.0, splitRestSec: 1.5, contMode: true, contAfterSec: 10, contMaxSec: 600, useBasicPitch: true, echoFirst: true, replyDelay: 0.5, interruptible: true, predominantPitch: true,
  mergeDist: 0.25, decayPerHour: 0.97, settingsVersion: 3,
  masterVol: 0.8, bedVol: 0.22, voiceVol: 0.6, samplesVol: 0.45, density: 0.5,
  exportDrone: true, exportBass: true, exportSamples: true, presenceMode: 'off', camera: false, glitch: 0.6, showThoughts: true, autostart: false
};
let S = Object.assign({}, DEFAULTS, safeJSON(localStorage.getItem('twm.settings')) || {});
function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }
if ((S.settingsVersion || 1) < 2) { S.mergeDist = 0.25; S.settingsVersion = 2; localStorage.setItem('twm.settings', JSON.stringify(S)); }
if (S.settingsVersion < 3) { S.gemPush = 0.85; S.judgeBlind = true; S.settingsVersion = 3; localStorage.setItem('twm.settings', JSON.stringify(S)); }
function saveSettings() { localStorage.setItem('twm.settings', JSON.stringify(S)); }

function freshState() {
  return { runStart: Date.now(), motifs: [], hist: new Array(12).fill(0), comp: { versions: [] },
           nextId: 1, lastArrange: 0, gems: [], gemCands: [], gemLog: [], nextGem: 1, lastJudge: 0, learnRev: 0, arrangedRev: -1, sampleMeta: {}, heard: 0, rev: 0 };
}
let ST = (() => { const s = safeJSON(localStorage.getItem('twm.state')); return s && s.motifs ? Object.assign(freshState(), s) : freshState(); })();
const okTok = t => t && Number.isFinite(t.iv) && Number.isFinite(t.du) && t.du > 0;
ST.motifs = ST.motifs.map(m => ({ ...m, toks: m.toks.filter(okTok) })).filter(m => m.toks.length >= 3);
let saveTimer = 0;
function saveState() {
  ST.rev++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem('twm.state', JSON.stringify(ST)); } catch (e) { log('state save failed: ' + e.message, 'err'); } }, 400);
}
const runDaysElapsed = () => (Date.now() - ST.runStart) / 864e5;
function plasticity() {
  if (S.plasticityOverride >= 0) return clamp(S.plasticityOverride, 0, 1);
  const days = runDaysElapsed();
  return S.plasticityFloor + (S.plasticityStart - S.plasticityFloor) * Math.exp(-3 * days / Math.max(0.01, S.runDays));
}

/* ---------------- log & status ---------------- */
const LOG = [];
const IS_LOCAL = location.protocol === 'file:' || ['localhost', '127.0.0.1', ''].includes(location.hostname);
// on a public site the control panel only opens when the address ends in ?admin (or #admin)
const ADMIN = IS_LOCAL || /[?&#]admin\b/.test(location.href);
// on a public site the composer is reached through the site's own /api/compose function, which holds the key
const useServer = () => S.composerServer === 'on' || (S.composerServer === 'auto' && !IS_LOCAL);
const llmKey = () => String(S.provider === 'openai' ? S.openaiKey : S.apiKey || '').trim();
const llmModel = () => S.provider === 'openai' ? S.openaiModel : S.model;
const keyStatus = () => useServer() ? `server composer (${S.serverUrl})` : llmKey() ? `${llmModel()} (key set)` : 'no key (rule-based arranging)';
const STATUS = { audio: 'asleep', yam: '—', camera: 'off', api: keyStatus() };
function log(msg, cls = '') {
  LOG.unshift({ t: new Date().toLocaleTimeString('en-GB'), msg, cls });
  if (LOG.length > 300) LOG.pop();
  P.logDirty = true;
}
function setStatus(k, v) { STATUS[k] = v; }

/* ---------------- IndexedDB for sample audio ---------------- */
const DB = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('twm', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('samples', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('samples', mode); const req = fn(t.objectStore('samples'));
      t.oncomplete = () => res(req ? req.result : undefined); t.onerror = () => rej(t.error);
    });
  },
  put(rec) { return this.run('readwrite', s => s.put(rec)); },
  del(id) { return this.run('readwrite', s => s.delete(id)); },
  all() { return this.run('readonly', s => s.getAll()); },
  clear() { return this.run('readwrite', s => s.clear()); }
};
const SAMPLES = []; // {id,t,label,speech,melodic,dur,fp,buffer}
const smeta = id => (ST.sampleMeta[id] = ST.sampleMeta[id] || { w: 1, hits: 1 });

/* ============================================================
   VISUALS — the painting, cut up and animated
   ============================================================ */
const PATH_IN = [[523, 705], [528, 955], [410, 955], [410, 1026], [392, 1028]];
const PATH_OUT_A = [[418, 601], [620, 601], [626, 855], [805, 862]];
const PATH_OUT_B = [[392, 1028], [410, 1026], [410, 805]];
const NODES = [[620, 606], [628, 853], [410, 805], [450, 903], [523, 705], [532, 975], [392, 1028], [805, 860]];
const GLOBE_NODES = [[198, 837], [30, 1027], [222, 1015], [305, 1015], [360, 1012], [225, 1158], [307, 1125]];
const NOTE_SPRITES = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9'];

const V = {
  cv: null, g: null, bg: null, plate: null, atlas: null, scale: 1, ox: 0, oy: 0, dpr: 1,
  tiles: [], particles: [], pulses: [], nodeGlow: new Array(NODES.length).fill(0),
  attention: 0, burst: 0, song: 0, beak: 0, excite: 0, gearSpin: 0, learnBoost: 0, globeGlow: 0, cock: 0,
  t0: performance.now(), last: 0, thoughtTimer: 0,
  async init() {
    this.cv = $('#stage'); this.g = this.cv.getContext('2d');
    this.plate = await loadImg(PLATE_SRC); this.atlas = await loadImg(ATLAS_SRC);
    try { // the head's own colour, for the closed eyelid
      const m = META.head, c = document.createElement('canvas'); c.width = m.w; c.height = m.h; const cg = c.getContext('2d');
      cg.drawImage(this.atlas, m.ax, m.ay, m.w, m.h, 0, 0, m.w, m.h);
      const d = cg.getImageData(405 - m.x, 420 - m.y, 6, 6).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const k = d.length / 4; this.lidColour = `rgb(${r / k | 0},${gg / k | 0},${b / k | 0})`;
    } catch (e) {}
    const cols = [0, 105, 210, 315, 420, 525, 630, 735, 840], rows = [];
    for (let y = 0; y < IH; y += 100) rows.push(y); rows.push(IH);
    for (let i = 0; i < cols.length - 1; i++) for (let j = 0; j < rows.length - 1; j++)
      this.tiles.push({ x: cols[i], y: rows[j], w: cols[i + 1] - cols[i], h: rows[j + 1] - rows[j], p1: rand(0, 6.28), p2: rand(0, 6.28), kx: 0, ky: 0, kr: 0 });
    this.resize(); addEventListener('resize', () => this.resize());
    requestAnimationFrame(t => this.frame(t));
  },
  resize() {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr);
    this.scale = Math.min(w / IW, h / IH) * this.dpr;
    this.ox = (this.cv.width - IW * this.scale) / 2; this.oy = (this.cv.height - IH * this.scale) / 2;
    const bg = document.createElement('canvas'); bg.width = this.cv.width; bg.height = this.cv.height;
    const b = bg.getContext('2d'); b.fillStyle = '#1d1915'; b.fillRect(0, 0, bg.width, bg.height);
    const cs = Math.max(bg.width / IW, bg.height / IH);
    b.filter = 'blur(40px) brightness(0.45) saturate(0.8)';
    b.drawImage(this.plate, (bg.width - IW * cs) / 2, (bg.height - IH * cs) / 2, IW * cs, IH * cs);
    this.bg = bg;
    const th = $('#thought'); const css = 1 / this.dpr;
    th.style.left = (this.ox * css + 40 * this.scale * css) + 'px';
    th.style.width = ((IW - 80) * this.scale * css) + 'px';
    th.style.top = (this.oy * css + 1235 * this.scale * css) + 'px';
    th.style.fontSize = Math.max(14, 30 * this.scale * css) + 'px';
  },
  spr(name) { const m = META[name]; this.g.drawImage(this.atlas, m.ax, m.ay, m.w, m.h, m.x, m.y, m.w, m.h); },
  sprT(name, tx, ty, rot, sc, pivot) {
    const m = META[name], g = this.g; const px = pivot ? pivot[0] : m.px, py = pivot ? pivot[1] : m.py;
    g.save(); g.translate(px + tx, py + ty); if (rot) g.rotate(rot); if (sc && sc !== 1) g.scale(sc, sc); g.translate(-px, -py);
    this.spr(name); g.restore();
  },
  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    const t = (now - this.t0) / 1000; const dt = Math.min(0.05, (now - (this.last || now)) / 1000); this.last = now;
    const g = this.g;
    // signals
    this.attention += ((A.asleep ? 0 : A.salNorm || 0) - this.attention) * Math.min(1, dt * 5);
    this.burst *= Math.exp(-dt * 1.6); this.excite *= Math.exp(-dt * 0.08); this.learnBoost *= Math.exp(-dt * 0.7);
    this.globeGlow *= Math.exp(-dt * 1.2);
    const vl = O.voiceLevel(); this.beak += (vl - this.beak) * Math.min(1, dt * 25);
    this.song = Math.max(this.song * Math.exp(-dt * 0.5), this.beak);
    this.cock += ((A.state === 'active' ? 1 : 0) - this.cock) * Math.min(1, dt * 3);
    this.gearSpin += dt * (0.25 + this.song * 2.5 + this.learnBoost * 6);
    for (let i = 0; i < this.nodeGlow.length; i++) this.nodeGlow[i] *= Math.exp(-dt * 2);

    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.drawImage(this.bg, 0, 0);
    g.setTransform(this.scale, 0, 0, this.scale, this.ox, this.oy);
    g.save(); g.beginPath(); g.rect(-30, -30, IW + 60, IH + 60); g.clip();
    g.globalAlpha = 0.25; g.drawImage(this.plate, 0, 0); g.globalAlpha = 1;
    // tiles
    const amp = S.glitch * (1.0 + this.attention * 6 + this.burst * 18);
    for (const tl of this.tiles) {
      const dx = (Math.sin(t * 0.37 + tl.p1) * 0.6 + Math.sin(t * 2.1 + tl.p2) * 0.4 * this.attention) * amp + tl.kx * this.burst * 22 * S.glitch;
      const dy = (Math.cos(t * 0.29 + tl.p2) * 0.6 + Math.cos(t * 1.7 + tl.p1) * 0.4 * this.attention) * amp + tl.ky * this.burst * 22 * S.glitch;
      const rot = (Math.sin(t * 0.23 + tl.p2) * 0.004 * (1 + this.attention * 2) + tl.kr * this.burst * 0.06) * S.glitch;
      g.save(); g.translate(tl.x + tl.w / 2 + dx, tl.y + tl.h / 2 + dy); g.rotate(rot);
      g.drawImage(this.plate, tl.x, tl.y, tl.w, tl.h, -tl.w / 2, -tl.h / 2, tl.w + 0.7, tl.h + 0.7); g.restore();
    }
    // globe — the pit that holds sounds
    this.sprT('globe', 0, 0, 0, 1.004 + 0.006 * Math.sin(t * 0.5) + this.globeGlow * 0.025);
    // sun
    this.sprT('sun', 0, 0, 0, 1.006 + 0.012 * Math.sin(t * 0.31) + this.song * 0.012);
    ['ray1', 'ray2', 'ray3'].forEach((r, i) => this.sprT(r, 0, 0, Math.sin(t * 0.21 + i * 1.3) * 0.025 + (this.attention - 0.3) * 0.02 * (i - 1)));
    // bird
    const bob = Math.sin(t * 1.3) * 1.6 + this.song * Math.sin(t * 13) * 1.4 - this.cock * 2;
    const bodyRot = Math.sin(t * 0.7) * 0.012;
    g.save(); g.translate(325, 645 + bob); g.rotate(bodyRot); g.translate(-325, -645);
    this.spr('body');
    this.sprT('gearY', 0, 0, Math.sin(this.gearSpin * 0.6) * 0.14);
    this.sprT('gearG', 0, 0, -this.gearSpin * 0.55);
    this.sprT('gearR', 0, 0, this.gearSpin);
    g.restore();
    const faceTurn = A.faceX != null ? (A.faceX - 0.5) * 0.25 : 0;
    const tilt = -0.09 * this.cock + Math.sin(t * 0.9) * 0.025 + faceTurn * 0.4 - this.song * 0.04;
    this.sprT('neck', 0, bob, tilt * 0.4);
    g.save(); g.translate(400, 470 + bob); g.rotate(tilt); g.translate(-400, -470);
    this.spr('head');
    this.drawEye(t, faceTurn);
    this.sprT('upperBeak', 0, 0, -this.beak * 0.42);
    this.sprT('lowerBeak', 0, 0, this.beak * 0.26);
    g.restore();
    // resident notes
    NOTE_SPRITES.forEach((n, i) => {
      const s = 1.5 + this.song * 9 + this.attention * 2;
      g.globalAlpha = 0.7 + 0.3 * Math.min(1, this.song * 2);
      this.sprT(n, Math.sin(t * 0.8 + i) * s, Math.cos(t * 0.6 + i * 1.7) * s, Math.sin(t * 0.9 + i) * 0.08 * (0.3 + this.song));
    });
    g.globalAlpha = 1;
    this.drawParticles(dt);
    this.drawGlows(t, dt);
    g.restore();
  },
  drawEye(t, faceTurn) {
    const g = this.g, cx = 425, cy = 394;
    g.save(); g.beginPath(); g.arc(cx, cy, 15.5, 0, Math.PI * 2); g.clip();
    if (A.asleep) { // eye closed
      g.fillStyle = this.lidColour || '#d9a75e'; g.fillRect(cx - 17, cy - 17, 34, 34);
      g.strokeStyle = '#1b1817'; g.lineWidth = 2.5; g.beginPath(); g.arc(cx, cy - 6, 13, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();
      g.restore(); return;
    }
    g.fillStyle = '#ece2cb'; g.fillRect(cx - 17, cy - 17, 34, 34);
    const px = cx + (A.faceX != null ? faceTurn * 22 : Math.sin(t * 0.31) * 3) + 1;
    const py = cy + Math.cos(t * 0.23) * 2 - this.cock * 2.5;
    const r = 9.5 + this.attention * 2.5 + this.cock;
    g.fillStyle = '#1b1817'; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.beginPath(); g.arc(px + 2.5, py - 4, 2.6, 0, Math.PI * 2); g.fill();
    g.restore();
  },
  drawParticles(dt) {
    const g = this.g;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]; p.age += dt; const u = p.age / p.life;
      if (u >= 1) { this.particles.splice(i, 1); if (p.onEnd) p.onEnd(); continue; }
      if (p.type === 'out') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx += Math.sin(p.age * 3 + p.ph) * 30 * dt; p.vy -= 8 * dt; p.rot += p.vr * dt;
        g.globalAlpha = Math.min(1, u * 6) * (1 - u);
        const m = META[p.spr]; g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.scale(p.sc, p.sc);
        g.drawImage(this.atlas, m.ax, m.ay, m.w, m.h, -m.w / 2, -m.h / 2, m.w, m.h); g.restore();
      } else if (p.type === 'in' || p.type === 'frag') {
        const e = u * u * (3 - 2 * u); const a = 1 - e;
        const x = a * a * p.x0 + 2 * a * e * p.cx + e * e * p.x1, y = a * a * p.y0 + 2 * a * e * p.cy + e * e * p.y1;
        const sc = lerp(p.sc, 0.25, e);
        g.globalAlpha = Math.min(1, u * 5) * (1 - Math.pow(u, 4));
        g.save(); g.translate(x, y); g.rotate(p.rot + u * p.vr); g.scale(sc, sc);
        if (p.type === 'in') { const m = META[p.spr]; g.drawImage(this.atlas, m.ax, m.ay, m.w, m.h, -m.w / 2, -m.h / 2, m.w, m.h); }
        else { g.drawImage(this.plate, p.sx, p.sy, p.sz, p.sz, -p.sz / 2, -p.sz / 2, p.sz, p.sz); g.strokeStyle = 'rgba(30,24,20,0.6)'; g.lineWidth = 1.5; g.strokeRect(-p.sz / 2, -p.sz / 2, p.sz, p.sz); }
        g.restore();
      }
    }
    g.globalAlpha = 1;
  },
  drawGlows(t, dt) {
    const g = this.g; g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]; p.d += dt * 340;
      if (p.d >= p.len) { this.pulses.splice(i, 1); if (p.onEnd) p.onEnd(); continue; }
      const [x, y] = pathPoint(p.path, p.d);
      glow(g, x, y, 16, 1);
      NODES.forEach((n, k) => { if (Math.hypot(n[0] - x, n[1] - y) < 14) this.nodeGlow[k] = 1; });
    }
    NODES.forEach((n, k) => { if (this.nodeGlow[k] > 0.02) glow(g, n[0], n[1], 26, this.nodeGlow[k]); });
    if (this.globeGlow > 0.02) GLOBE_NODES.forEach((n, k) => glow(g, n[0], n[1], 24, this.globeGlow * (0.6 + 0.4 * Math.sin(t * 6 + k))));
    if (this.learnBoost > 0.05) glow(g, 300, 590, 60, this.learnBoost * 0.5);
    g.restore();
  },
  // events from the engine
  attend() { this.excite = Math.min(2, this.excite + 0.3); this.burst = Math.max(this.burst, 0.25); this.reshuffle(); },
  learn() {
    this.burst = Math.max(this.burst, 0.6); this.reshuffle(); this.excite = Math.min(2, this.excite + 0.6);
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const edge = Math.random(); const x0 = edge < 0.5 ? rand(-40, IW + 40) : (Math.random() < 0.5 ? -40 : IW + 40);
      const y0 = edge < 0.5 ? (Math.random() < 0.5 ? -40 : rand(100, 500)) : rand(0, 900);
      this.particles.push({ type: 'in', spr: pick(NOTE_SPRITES), x0, y0, x1: 300 + rand(-20, 20), y1: 590 + rand(-15, 15), cx: rand(150, 700), cy: rand(0, 400), sc: rand(0.9, 1.3), rot: rand(-0.5, 0.5), vr: rand(-4, 4), age: -i * 0.25, life: 2.2, onEnd: () => { this.learnBoost = Math.min(1.5, this.learnBoost + 0.5); } });
    }
  },
  captureSample() {
    this.burst = Math.max(this.burst, 0.8); this.reshuffle();
    const sz = Math.floor(rand(30, 60)); const sx = rand(0, IW - sz), sy = rand(0, 800);
    this.particles.push({ type: 'frag', sx, sy, sz, x0: sx + sz / 2, y0: sy + sz / 2, x1: 200, y1: 1010, cx: rand(100, 700), cy: rand(500, 900), sc: 1, rot: 0, vr: rand(-6, 6), age: 0, life: 1.8, onEnd: () => { this.globeGlow = 1; } });
    this.pulse(PATH_IN);
  },
  reinforce() { this.burst = Math.max(this.burst, 0.35); this.globeGlow = Math.max(this.globeGlow, 0.6); },
  pulse(path, onEnd) { this.pulses.push({ path, d: 0, len: pathLen(path), onEnd }); },
  sampleOut() { this.globeGlow = Math.max(this.globeGlow, 0.7); this.pulse(PATH_OUT_B); this.pulse(PATH_OUT_A); },
  noteOut(delayMs) {
    setTimeout(() => {
      if (this.particles.length > 70) return;
      this.particles.push({ type: 'out', spr: pick(NOTE_SPRITES), x: 540, y: 335, vx: rand(35, 95), vy: rand(-95, -35), ph: rand(0, 6), rot: rand(-0.3, 0.3), vr: rand(-0.8, 0.8), sc: rand(0.7, 1.1), age: 0, life: rand(2.8, 4.2) });
    }, Math.max(0, delayMs));
  },
  reshuffle() { for (const tl of this.tiles) { tl.kx = rand(-1, 1); tl.ky = rand(-1, 1); tl.kr = rand(-1, 1); } },
  think(text) {
    if (!S.showThoughts || !text) return;
    const el = $('#thought'); el.textContent = text; el.style.opacity = 1;
    clearTimeout(this.thoughtTimer); this.thoughtTimer = setTimeout(() => { el.style.opacity = 0; }, 25000);
  }
};
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
function pathLen(p) { let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return l; }
function pathPoint(p, d) {
  for (let i = 1; i < p.length; i++) {
    const s = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (d <= s) { const u = d / s; return [lerp(p[i - 1][0], p[i][0], u), lerp(p[i - 1][1], p[i][1], u)]; }
    d -= s;
  }
  return p[p.length - 1];
}
function glow(g, x, y, r, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(255,236,170,${0.75 * a})`); gr.addColorStop(0.4, `rgba(255,190,90,${0.35 * a})`); gr.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

/* ============================================================
   LISTENING — attention, habituation, capture
   ============================================================ */
const NB = 24;
const PRIOR = [
  [/whistl/i, 1.7], [/bird|chirp|tweet|warbl|\bcoo\b|caw|crow|owl|pigeon/i, 1.7],
  [/sing|choir|yodel|chant|humming|mantra/i, 1.5],
  [/music|instrument|guitar|piano|flute|violin|ukulele|harmonica|bell|chime|glockenspiel|marimba|whistle/i, 1.15],
  [/laugh|giggle|chuckle|snicker/i, 1.25], [/clap|knock|tap|click|finger snapping|snap/i, 1.0],
  [/speech|conversation|narration|babbl|whisper/i, 0.75], [/silence/i, 0.2],
  [/noise|static|^hum$|buzz|mains|air conditioning|mechanical fan|engine|vehicle|traffic|rumble/i, 0.4]
];
const A = {
  ctx: null, sr: 48000, ring: null, ringLen: 0, pos: 0, hop: 1024, win: 2048, an: null, fbuf: null, bandBins: null,
  mu: null, va: null, lvMean: -60, nf: -70, sal: 0, salNorm: 0, state: 'idle', ev: null, quiet: 0,
  yam: null, yamTop: [], yamLabel: '', face: null, video: null, faces: 0, faceX: null, trace: [], key: { root: 2, minor: true, conf: 0 },
  started: false, micOk: false, yd: null, lastFrame: null, lastActivity: 0, intrude: 0, tuneOver: 0
};
function readRing(start, len) {
  const out = new Float32Array(Math.max(0, len));
  start = Math.max(start, A.pos - A.ringLen);
  for (let i = 0; i < out.length; i++) { const p = start + i; out[i] = p < A.pos && p >= 0 ? A.ring[p % A.ringLen] : 0; }
  return out;
}
// sleep: stop listening, singing and replaying, close the eye, and show the wake prompt again.
// Memory is kept; waking carries on where it left off.
function sleep() {
  if (!A.started || A.asleep) return;
  A.asleep = true; O.paused = true; O.pendingEcho = null; O.pendingAnswer = null;
  try { O.stopAudition(); O.stopSamples(); O.hush('going to sleep'); } catch (e) {}
  if (A.stream) A.stream.getAudioTracks().forEach(t => t.enabled = false);
  if (A.video) stopCamera();
  A.state = 'idle'; A.ev = null; A.sal = 0;
  setTimeout(() => { if (A.asleep && A.ctx) A.ctx.suspend(); }, 400);
  $('#wake').style.display = ''; $('#wake span').textContent = 'the machine is asleep — touch to wake it';
  setStatus('audio', 'asleep'); log('the machine went to sleep', 'good'); P.syncSleep();
}
async function wake() {
  if (A.started && A.asleep) {
    A.asleep = false; $('#wake').style.display = 'none';
    try { await A.ctx.resume(); } catch (e) {}
    if (A.stream) A.stream.getAudioTracks().forEach(t => t.enabled = true);
    A.lastActivity = performance.now(); O.paused = false; O.schedulePhrase(); O.scheduleSample();
    if (S.camera) startCamera();
    setStatus('audio', A.micOk ? 'listening (' + A.sr + ' Hz)' : 'no microphone'); log('the machine woke up', 'good'); P.syncSleep();
    return;
  }
  if (A.started) return; A.started = true;
  $('#wake').style.display = 'none';
  setTimeout(bpLoad, 1500); // the note transcriber loads in the background once the bird is awake
  A.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  try { await A.ctx.resume(); } catch (e) {}
  A.sr = A.ctx.sampleRate; A.ringLen = Math.floor(A.sr * 32); A.ring = new Float32Array(A.ringLen);
  O.init(A.ctx);
  setStatus('audio', 'awake (' + A.sr + ' Hz)');
  try { (await DB.all()).forEach(addSampleToMemory); log(`loaded ${SAMPLES.length} remembered sounds`); } catch (e) { log('sample store unavailable: ' + e.message, 'err'); }
  O.start();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('this page is not on a secure (https) address, or the browser offers no microphone here'), { name: 'NoMediaDevices' });
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: S.micDevice ? { exact: S.micDevice } : undefined, echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); }
    catch (e1) {
      if (e1.name === 'NotAllowedError' || e1.name === 'SecurityError') throw e1;
      log(`preferred microphone settings refused (${e1.name}) — trying the plain default microphone`);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true }); // phones often refuse the detailed settings or a saved device
    }
    A.stream = stream;
    const src = A.ctx.createMediaStreamSource(stream);
    const code = `class Tap extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(${A.hop});this.i=0;}process(inp){const c=inp[0]&&inp[0][0];if(c){for(let k=0;k<c.length;k++){this.b[this.i++]=c[k];if(this.i===this.b.length){this.port.postMessage(this.b.slice(0));this.i=0;}}}return true;}}registerProcessor('tap',Tap);`;
    const z = A.ctx.createGain(); z.gain.value = 0; z.connect(A.ctx.destination);
    try {
      await A.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
      const tap = new AudioWorkletNode(A.ctx, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
      src.connect(tap); tap.connect(z); tap.port.onmessage = e => onChunk(e.data);
    } catch (e) {
      // file:// pages cannot load blob worklets in some browsers; fall back to ScriptProcessor
      const sp = A.ctx.createScriptProcessor(A.hop, 1, 1);
      sp.onaudioprocess = e => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
      src.connect(sp); sp.connect(z); A.tapNode = sp;
      log('using ScriptProcessor fallback (serve over http://localhost to use an AudioWorklet)');
    }
    A.an = A.ctx.createAnalyser(); A.an.fftSize = 2048; A.an.smoothingTimeConstant = 0; src.connect(A.an);
    A.an2 = A.ctx.createAnalyser(); A.an2.fftSize = 8192; A.an2.smoothingTimeConstant = 0; src.connect(A.an2); A.f2 = new Float32Array(A.an2.frequencyBinCount);
    A.fbuf = new Float32Array(A.an.frequencyBinCount);
    A.bandBins = [];
    for (let b = 0; b <= NB; b++) A.bandBins.push(Math.round(100 * Math.pow(8000 / 100, b / NB) / (A.sr / 2) * A.an.frequencyBinCount));
    for (let b = 1; b <= NB; b++) if (A.bandBins[b] <= A.bandBins[b - 1]) A.bandBins[b] = A.bandBins[b - 1] + 1;
    A.micOk = true; setStatus('audio', 'listening (' + A.sr + ' Hz)');
    log('the machine is listening', 'good');
    listMics();
  } catch (e) {
    const why = { NotAllowedError: 'permission is blocked — allow the microphone for this site in the browser, and for the browser in the phone\'s settings', NotFoundError: 'no microphone was found', NotReadableError: 'another app is using the microphone', SecurityError: 'the page is in a frame or address that may not use the microphone', NoMediaDevices: e.message }[e.name] || e.message;
    log(`microphone unavailable (${e.name}): ${why} — singing from memory only`, 'err'); setStatus('audio', 'no microphone: ' + e.name);
    A.micErr = `${e.name}: ${why}`;
  }
  loadYamnet();
  if (S.camera) startCamera();
}
function onChunk(chunk) {
  for (let k = 0; k < chunk.length; k++) A.ring[(A.pos + k) % A.ringLen] = chunk[k];
  A.pos += chunk.length;
  analyse(readRing(A.pos - A.win, A.win));
}
function yin(buf, sr) {
  const W = buf.length >> 1, minT = Math.max(2, Math.floor(sr / 4200)), maxT = Math.min(W - 2, Math.floor(sr / 80));
  const d = A.yd && A.yd.length === W ? A.yd : (A.yd = new Float32Array(W));
  for (let tau = 1; tau <= maxT; tau++) { let s = 0; for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; } d[tau] = s; }
  let run = 0; d[0] = 1;
  for (let tau = 1; tau <= maxT; tau++) { run += d[tau]; d[tau] = run > 0 ? d[tau] * tau / run : 1; }
  let tau = -1;
  const yth = 1 - Math.min(0.85, S.pitchConfidence - 0.03);
  for (let t = minT; t <= maxT; t++) { if (d[t] < yth) { while (t + 1 <= maxT && d[t + 1] < d[t]) t++; tau = t; break; } }
  if (tau < 0) return { hz: 0, clar: 0 };
  const a = d[tau - 1], b = d[tau], c = d[tau + 1]; const den = a - 2 * b + c; const sh = den ? 0.5 * (a - c) / den : 0;
  return { hz: sr / (tau + clamp(sh, -1, 1)), clar: 1 - b };
}
function analyse(win) {
  let s2 = 0; for (let i = 0; i < win.length; i++) s2 += win[i] * win[i];
  const db = 20 * Math.log10(Math.sqrt(s2 / win.length) + 1e-9);
  // the noise floor follows quiet quickly and loud only very slowly, and not at all while the bird is
  // listening at length to continuous music: otherwise minutes of it would slowly become the floor, and the
  // bird would go deaf to it
  A.nf = db < A.nf ? A.nf + (db - A.nf) * 0.08 : A.ev && A.ev.cont ? A.nf : A.nf + (db - A.nf) * 0.0008;
  let p = db > S.minLevelDb - 6 ? yin(win, A.sr) : { hz: 0, clar: 0 };
  A.an.getFloatFrequencyData(A.fbuf);
  if (p.clar < S.pitchConfidence && S.predominantPitch && db > A.nf + 10) { const q = predominant(); if (q) p = q; }
  // the top line of whatever is sounding, for continuous accompanied music (see predominantTop)
  const top = S.contMode && db > A.nf + 10 ? predominantTop() : 0;
  const shape = new Float32Array(NB); let mean = 0;
  for (let b = 0; b < NB; b++) {
    let acc = 0, n = 0; for (let k = A.bandBins[b]; k < A.bandBins[b + 1] && k < A.fbuf.length; k++) { acc += Math.pow(10, A.fbuf[k] / 10); n++; }
    shape[b] = 10 * Math.log10(acc / Math.max(1, n) + 1e-12); mean += shape[b];
  }
  mean /= NB; for (let b = 0; b < NB; b++) shape[b] -= mean;
  if (!A.mu) { A.mu = Float32Array.from(shape); A.va = new Float32Array(NB).fill(25); A.lvMean = db; }
  let nov = 0; for (let b = 0; b < NB; b++) { const d = shape[b] - A.mu[b]; nov += d * d / (A.va[b] + 9); }
  nov = Math.sqrt(nov / NB);
  const lvNov = Math.max(0, (db - A.lvMean) / 6);
  const alpha = (A.hop / A.sr) / Math.max(1, S.habituationSec);
  for (let b = 0; b < NB; b++) { const d = shape[b] - A.mu[b]; A.mu[b] += alpha * d; A.va[b] += alpha * (d * d - A.va[b]); }
  A.lvMean += alpha * (db - A.lvMean);
  const lf = clamp((db - Math.max(A.nf + 6, S.minLevelDb)) / 18, 0, 1.5);
  const self = O.isSelf(p.hz, p.clar);
  const voiced = p.clar >= S.pitchConfidence && !self;
  const raw = (nov * 0.8 + lvNov * 0.6) * lf * classPrior() * (self ? 0.08 : 1) * (voiced ? 1.3 : 1) * O.selfDuck();
  A.sal = A.sal * 0.55 + raw * 0.45;
  A.salNorm = clamp(A.sal / (S.threshold * 1.5), 0, 1.5);
  A.trace.push({ sal: A.sal, hz: p.clar >= S.pitchConfidence ? p.hz : 0, self, db }); if (A.trace.length > 400) A.trace.shift();
  A.live = { db, hz: voiced ? p.hz : 0, self };
  // is music still happening in the room? (ignores the bird's own pitched voice)
  const roomActive = !self && (A.sal > S.threshold * S.hysteresis || (voiced && db > A.nf + 10));
  if (roomActive) A.lastActivity = performance.now();
  A.intrude = roomActive && A.sal > S.threshold && O.playingSamples === 0 ? A.intrude + 1 : 0;
  if (A.intrude >= 4 && S.interruptible && O.singing()) O.hush('someone else is making music');
  // someone starts a tune over a replayed sound: get out of the way so the tune can be heard cleanly
  A.tuneOver = O.playingSamples > 0 && voiced && !p.hps && db > A.nf + 10 ? A.tuneOver + 1 : 0;
  if (A.tuneOver >= 6) { O.stopSamples(); if (A.ev) A.ev.overlap = 0; log('stopped a replay — someone is playing'); }
  if (voiced && db > A.nf + 6) {
    const m = Math.round(ftom(p.hz)); ST.hist[((m % 12) + 12) % 12] += p.clar * 0.01;
  }
  // event machine
  const thr = S.threshold, lo = thr * S.hysteresis;
  if (A.state === 'idle' && A.sal > thr) {
    A.state = 'active'; A.quiet = 0;
    A.ev = { start: A.pos - A.win - Math.floor(0.25 * A.sr), frames: [], labels: {}, fp: new Float32Array(NB), nfp: 0, cfp: new Float32Array(NB), ncfp: 0, nframes: 0, nmusic: 0 };
    V.attend();
  }
  if (A.state === 'active') {
    const ev = A.ev;
    ev.frames.push({ hz: p.hz, clar: p.clar, db, self, hps: !!p.hps, top, t: (A.pos - ev.start) / A.sr });
    if (!self) { for (let b = 0; b < NB; b++) { ev.fp[b] += shape[b]; ev.cfp[b] += shape[b]; } ev.nfp++; ev.ncfp++; }
    if (A.yamLabel) ev.labels[A.yamLabel] = (ev.labels[A.yamLabel] || 0) + 1;
    if (O.playingSamples > 0 || O.audition) ev.overlap = (ev.overlap || 0) + 1;
    A.quiet = A.sal < lo ? A.quiet + 1 : 0;
    const dur = (A.pos - ev.start) / A.sr;
    const musicNow = !self && db > A.nf + 8 && (top > 0 || voiced);
    ev.nframes++; if (musicNow) ev.nmusic++;
    // Continuous music (a record, a busker, someone noodling on the guitar) never leaves the second of quiet
    // that ends a phrase. After a while of unbroken music the bird stops waiting for gaps and listens at
    // length: it follows the top line, cuts phrases at musical boundaries and repeats, and when the music
    // finally stops it sings back what it caught. Short punctuated phrases never get here.
    if (!ev.cont && S.contMode && dur > S.contAfterSec && ev.nmusic > ev.nframes * 0.6) {
      ev.cont = true; ev.notes = []; ev.silent = 0;
      log('continuous music — listening at length; it will sing back what it caught when the music stops');
      A.lastVerdict = 'listening to continuous music…'; A.lastVerdictT = Date.now();
    }
    if (ev.cont) {
      ev.silent = musicNow ? 0 : ev.silent + 1;
      const fps = A.sr / A.hop;
      if (ev.frames.length > 20 * fps) contChunk(ev, false);
      if (ev.silent / fps > Math.max(1.2, S.phraseEndSec) || dur > S.contMaxSec) {
        ev.end = A.pos - Math.floor(ev.silent * A.hop * 0.8);
        A.state = 'idle'; A.ev = null;
        finishContinuous(ev);
      }
    } else if (A.quiet * A.hop / A.sr > S.phraseEndSec || dur > 28) {
      ev.end = A.pos - Math.floor(A.quiet * A.hop * 0.8);
      A.state = 'idle'; A.ev = null;
      finishEvent(ev);
    }
  }
}
async function calibrate() {
  if (!A.micOk) return log('wake the machine first', 'err');
  log('calibrating: keep the room quiet for eight seconds…');
  const vals = []; const iv = setInterval(() => vals.push(A.sal), 50);
  await new Promise(r => setTimeout(r, 8000)); clearInterval(iv);
  vals.sort((a, b) => a - b); const p98 = vals[Math.floor(vals.length * 0.98)] || 0;
  S.threshold = +clamp(Math.max(p98 * 2.5, p98 + 0.4), 0.5, 8).toFixed(2); saveSettings();
  const el = $('#panel [data-k="threshold"]'); if (el) el.value = S.threshold;
  log(`room calibrated: quiet salience peaks at ${p98.toFixed(2)}, threshold set to ${S.threshold}`, 'good');
}
// harmonic-product-spectrum estimate of the strongest melodic line, used when YIN finds no clean
// single pitch (accompanied singing, instruments, chords with a clear top line)
function predominant() {
  const f = A.f2, N = f.length, binHz = A.sr / 2 / N; A.an2.getFloatFrequencyData(f);
  const lo = Math.ceil(150 / binHz), hi = Math.min(Math.floor(1700 / binHz), Math.floor((N - 2) / 3));
  let best = -1e9, bk = 0, peak = -1e9;
  for (let k = lo; k <= hi; k++) {
    const v = f[k] + 0.8 * Math.max(f[2 * k - 1], f[2 * k], f[2 * k + 1]) + 0.6 * Math.max(f[3 * k - 1], f[3 * k], f[3 * k + 1]);
    if (v > best) { best = v; bk = k; } if (f[k] > peak) peak = f[k];
  }
  if (f[bk] < peak - 18) return null; // the chosen fundamental must itself be prominent
  const band = Array.from(f.subarray(lo, Math.min(N, Math.floor(4000 / binHz)))).sort((a, b) => a - b);
  const prom = f[bk] - band[band.length >> 1];
  if (prom < 28) return null;
  const a = f[bk - 1], b = f[bk], c = f[bk + 1], den = a - 2 * b + c, sh = den ? clamp(0.5 * (a - c) / den, -0.5, 0.5) : 0;
  return { hz: (bk + sh) * binHz, clar: S.pitchConfidence, hps: true };
}
// The highest clear voice in an accompanied texture (soprano over recorders over continuo, a tune over
// strummed chords). Every peak of the harmonic-product spectrum strong enough to be a real line is a
// candidate; a candidate that is just an overtone of a stronger lower one is discarded; of the rest the
// highest wins. Returns Hz, or 0.
function predominantTop() {
  const f = A.f2, N = f.length, binHz = A.sr / 2 / N; A.an2.getFloatFrequencyData(f);
  const lo = Math.ceil(70 / binHz), hi = Math.min(Math.floor(1700 / binHz), Math.floor((N - 2) / 3));
  const v = A.topV && A.topV.length === hi + 2 ? A.topV : (A.topV = new Float32Array(hi + 2));
  let best = -1e9, peak = -1e9;
  for (let k = lo; k <= hi; k++) {
    v[k] = f[k] + 0.8 * Math.max(f[2 * k - 1], f[2 * k], f[2 * k + 1]) + 0.6 * Math.max(f[3 * k - 1], f[3 * k], f[3 * k + 1]);
    if (v[k] > best) best = v[k]; if (f[k] > peak) peak = f[k];
  }
  const band = Array.from(f.subarray(lo, Math.min(N, Math.floor(4000 / binHz)))).sort((a, b) => a - b), med = band[band.length >> 1];
  const cand = [];
  for (let k = lo + 1; k < hi; k++) if (v[k] >= v[k - 1] && v[k] > v[k + 1] && v[k] >= best - 14 && f[k] >= peak - 20 && f[k] - med >= 24) cand.push(k);
  if (!cand.length) return 0;
  // (a melody note often sits on an overtone of the bass. Overtones fade with height, roughly 6 dB per
  // harmonic, so a peak is only taken for the bass's own h-th harmonic if it is no louder than that)
  const real = cand.filter(k => !cand.some(j => {
    if (j >= k || v[j] <= v[k] - 3) return false;
    const h = [2, 3, 4, 5, 6].find(h => Math.abs(k / j - h) < 0.035 * h);
    return h && f[k] < f[j] + 1 - 6 * (h - 2);
  }));
  let k = 0; for (const c of real) if (c * binHz >= 150 && c > k) k = c;
  if (!k) return 0;
  const a = f[k - 1], b = f[k], c = f[k + 1], den = a - 2 * b + c, sh = den ? clamp(0.5 * (a - c) / den, -0.5, 0.5) : 0;
  return (k + sh) * binHz;
}
function classPrior() {
  if (!A.yamTop.length) return 1;
  let p = 0, ws = 0;
  for (const c of A.yamTop) { if (/^silence$/i.test(c.categoryName)) continue; let f = 0.9; for (const [re, v] of PRIOR) if (re.test(c.categoryName)) { f = v; break; } p += f * c.score; ws += c.score; }
  return ws > 0 ? p / ws : 1;
}
async function importMP(pkg) {
  let err;
  for (const v of [S.mpVersion, 'latest']) {
    const base = `https://cdn.jsdelivr.net/npm/@mediapipe/${pkg}@${v}`;
    try { const mod = await import(base); return { mod, base }; } catch (e) { err = e; }
  }
  throw err;
}
async function loadYamnet() {
  try {
    setStatus('yam', 'loading…');
    const { mod, base } = await importMP('tasks-audio');
    const fs = await mod.FilesetResolver.forAudioTasks(base + '/wasm');
    A.yam = await mod.AudioClassifier.createFromOptions(fs, { baseOptions: { modelAssetPath: YAMNET_URL }, maxResults: 5, scoreThreshold: 0.03 });
    setStatus('yam', 'ready'); log('YAMNet sound classifier ready', 'good');
    setInterval(runYam, 1000);
  } catch (e) { setStatus('yam', 'unavailable'); log('YAMNet unavailable (' + e.message + ') — attending without class priors', 'err'); }
}
function runYam() {
  if (!A.yam || !A.micOk) return;
  const n = Math.floor(A.sr * 0.975);
  try {
    const buf = readRing(A.pos - n, n); let pk = 0; for (const x of buf) pk = Math.max(pk, Math.abs(x));
    if (pk > 1e-4) { const g = Math.min(200, 0.5 / pk); for (let i = 0; i < buf.length; i++) buf[i] *= g; } // YAMNet hears quiet mics as silence
    const res = A.yam.classify(buf, A.sr);
    const last = res && res[res.length - 1];
    const cats = (last && last.classifications && last.classifications[0] && last.classifications[0].categories) || [];
    A.yamTop = cats.slice(0, 5); const lab = cats.find(c => !/^silence$/i.test(c.categoryName)); A.yamLabel = lab ? lab.categoryName : '';
  } catch (e) { /* keep last */ }
}
async function startCamera() {
  try {
    setStatus('camera', 'loading…');
    if (!A.face) {
      const { mod, base } = await importMP('tasks-vision');
      const fs = await mod.FilesetResolver.forVisionTasks(base + '/wasm');
      A.face = await mod.FaceDetector.createFromOptions(fs, { baseOptions: { modelAssetPath: FACE_URL, delegate: 'GPU' }, runningMode: 'VIDEO', minDetectionConfidence: 0.5 });
    }
    const st = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    const v = document.createElement('video'); v.srcObject = st; v.muted = true; v.playsInline = true; await v.play();
    A.video = v; setStatus('camera', 'watching'); log('camera presence detection on', 'good'); faceLoop();
  } catch (e) { setStatus('camera', 'unavailable'); log('camera unavailable: ' + e.message, 'err'); }
}
function stopCamera() {
  if (A.video) { A.video.srcObject.getTracks().forEach(t => t.stop()); A.video = null; }
  A.faces = 0; A.faceX = null; setStatus('camera', 'off');
}
let lastFaceTs = 0;
function faceLoop() {
  if (!A.video) return;
  if (A.face && A.video.readyState >= 2) {
    try {
      const ts = Math.max(performance.now(), lastFaceTs + 1); lastFaceTs = ts;
      const ds = A.face.detectForVideo(A.video, ts).detections || [];
      A.faces = ds.length;
      if (ds.length) { const b = ds[0].boundingBox; A.faceX = 1 - (b.originX + b.width / 2) / A.video.videoWidth; } else A.faceX = null;
    } catch (e) {}
  }
  setTimeout(faceLoop, 100);
}

/* ---------------- events → memory ---------------- */
function cleanPitchTrack(frames) {
  // midi per frame (null when unvoiced), octave-error correction against local context, 3-point median
  const ok = f => f.clar >= S.pitchConfidence && !f.self && f.hz >= 80 && f.hz <= 4200 && f.db > A.nf + 6;
  const m = frames.map(f => ok(f) ? ftom(f.hz) : null);
  for (let i = 0; i < m.length; i++) {
    if (m[i] == null) continue;
    const ctx = []; for (let j = Math.max(0, i - 4); j <= Math.min(m.length - 1, i + 4); j++) if (j !== i && m[j] != null) ctx.push(m[j]);
    if (ctx.length < 3) continue; const med = median(ctx);
    for (const o of [12, -12, 19, -19, 24, -24]) if (Math.abs(m[i] - o - med) < 0.8 && Math.abs(m[i] - med) > 6) { m[i] -= o; break; }
  }
  // (a frame with only one voiced neighbour keeps its own value: the median of two is their average, which
  // invents an in-between note wherever a dropout sits next to a change of note)
  return m.map((x, i) => { if (x == null) return null; const w = [m[i - 1], x, m[i + 1]].filter(v => v != null); return w.length === 3 ? median(w) : x; });
}
function keyFromHist(h) {
  const tot = h.reduce((a, b) => a + b, 0); if (tot <= 0) return null;
  const corr = (x, y) => { const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12; let n = 0, dx = 0, dy = 0; for (let i = 0; i < 12; i++) { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; } return n / Math.sqrt(dx * dy + 1e-12); };
  let best = null;
  for (let r = 0; r < 12; r++) {
    const v = Array.from({ length: 12 }, (_, i) => h[(i + r) % 12]);
    for (const [minor, prof] of [[false, KMAJ], [true, KMIN]]) { const c = corr(v, prof); if (!best || c > best.conf) best = { root: r, minor, conf: c }; }
  }
  return best;
}
// Turn a wobbly pitch track into the simplest plausible melody. We are not transcribing: we look for
// the fewest in-key notes that explain the pitch curve, where every change of note and every leap costs
// something. Vibrato, scoops, drift and octave errors cost less to ignore than to follow, so they vanish.
function segmentNotes(frames, hop, opts = {}) {
  const n = frames.length;
  // average over roughly one vibrato cycle (~190 ms), within each continuous stretch of voice, so the
  // track follows the centre of the note rather than the swing of the vibrato
  // articulation: a sharp rise in loudness marks where a new note was sung. Changing note there is cheap;
  // changing note in the middle of a sustained sound is expensive (that is where wobble lives)
  const onset = frames.map((f, i) => { let mn = f.db; for (let k = Math.max(0, i - 5); k < i; k++) mn = Math.min(mn, frames[k].db); return clamp((f.db - mn - 4) / 8, 0, 1); });
  const rawc = cleanPitchTrack(frames), W = 4;
  const raw = rawc.map((m, i) => {
    if (m == null) return null; let s = 0, c = 0;
    // (and, in continuous music, not across a clear change of note: legato playing has no attack to stop at,
    // and averaging across a leap would invent the notes in between)
    const near = k => !opts.noFold || Math.abs(rawc[k] - m) < 1.5;
    for (let k = i; k >= Math.max(0, i - W) && rawc[k] != null && near(k); k--) { s += rawc[k]; c++; if (onset[k] > 0.5) break; }
    for (let k = i + 1; k <= Math.min(n - 1, i + W) && rawc[k] != null && onset[k] <= 0.5 && near(k); k++) { s += rawc[k]; c++; }
    return s / c;
  });
  // how settled the pitch is at each moment: scoops, slides and the onset of each note move fast and say
  // little about which note was meant, so they count for less (and fast glides not at all)
  const slope = raw.map((m, i) => { const a = raw[i - 1], b = raw[i + 1]; if (m == null) return 0; if (a != null && b != null) return Math.abs(b - a) / (2 * hop); if (a != null) return Math.abs(m - a) / hop; if (b != null) return Math.abs(b - m) / hop; return 0; });
  const mt = raw.map((m, i) => m == null || slope[i] > 25 ? null : m);
  const wt = mt.map((m, i) => m == null ? 0 : Math.exp(-Math.pow(slope[i] / 8, 2)));
  const voiced = mt.filter(v => v != null); if (voiced.length < 6) return [];
  // fold everything into one register around the phrase's centre: no octave leaps from octave errors
  const centre = median(voiced);
  const fold = m => { while (m - centre > 8) m -= 12; while (centre - m > 8) m += 12; return m; };
  const fm = mt.map((m, i) => m == null ? null : (frames[i].hps || opts.noFold) ? m : fold(m)); // continuous music keeps its register: its octave changes are real // accompaniment-derived pitches keep their register so they can be told apart
  // the singer's own tuning, removed before choosing notes
  let sx = 0, sy = 0; fm.forEach((m, i) => { if (m == null) return; const fr = m - Math.round(m); sx += wt[i] * Math.cos(fr * 2 * Math.PI); sy += wt[i] * Math.sin(fr * 2 * Math.PI); });
  const off = Math.atan2(sy, sx) / (2 * Math.PI);
  const tm = fm.map(m => m == null ? null : m - off);
  // Notes are chromatic: nothing is forbidden. Each of the 12 diatonic collections (which covers every
  // major key and its relative minor) is tried over the WHOLE phrase, with a small per-moment cost for
  // sitting on a note outside it; the collection that explains the whole phrase most cheaply wins. So the
  // key is judged on all the evidence at once, not on how the phrase begins, and a raised seventh or other
  // out-of-key note survives when the voice really goes there.
  const tv = tm.filter(v => v != null);
  const lo = Math.floor(Math.min(...tv)) - 1, hi = Math.ceil(Math.max(...tv)) + 1;
  const states = []; for (let p = lo; p <= hi; p++) states.push(p);
  const S0 = states.length, REST = S0, lam = S.melodySimplicity, beta = S.outOfKeyCost;
  const TR = new Float64Array((S0 + 1) * (S0 + 1));
  for (let a = 0; a <= S0; a++) for (let b = 0; b <= S0; b++) {
    let c = 0; if (a !== b) { if (a === REST || b === REST) c = lam * 0.5; else { const iv = Math.abs(states[a] - states[b]); c = lam + 0.25 * iv + (iv > 7 ? lam : 0); } }
    TR[a * (S0 + 1) + b] = c;
  }
  // a second articulation cue for legato and accompanied singing: the (vibrato-smoothed) pitch settles
  // somewhere at least ~3/4 of a semitone away from where it had been settled
  const step = tm.map((m, i) => {
    if (m == null) return 0; const a = [], b = [];
    for (let k = Math.max(0, i - 6); k < i; k++) if (tm[k] != null) a.push(tm[k]);
    for (let k = i; k < Math.min(n, i + 6); k++) if (tm[k] != null) b.push(tm[k]);
    if (a.length < 3 || b.length < 3) return 0;
    return clamp((Math.abs(median(b) - median(a)) - 0.6) / 0.35, 0, 1);
  });
  const viterbi = inSet => {
    const pen = states.map(p => inSet(p) ? 0 : beta);
    const emit = (i, s) => {
      const m = tm[i];
      if (s === REST) return m == null ? 0 : 3 * (0.3 + 0.7 * wt[i]);
      if (m == null) return 0.6 + pen[s] * 0.5; // a note may sustain through a brief dropout
      const d = m - states[s]; return (Math.min(d * d, 4) + pen[s]) * (0.2 + 0.8 * wt[i]);
    };
    let cost = new Float64Array(S0 + 1); for (let s = 0; s <= S0; s++) cost[s] = emit(0, s);
    const back = new Int16Array(n * (S0 + 1));
    for (let i = 1; i < n; i++) {
      const nc = new Float64Array(S0 + 1);
      for (let s = 0; s <= S0; s++) {
        let best = Infinity, bi = 0;
        const mul = 1 - 0.85 * Math.max(onset[i], onset[i - 1] || 0, step[i]);
        for (let p = 0; p <= S0; p++) { const c = cost[p] + TR[p * (S0 + 1) + s] * mul; if (c < best) { best = c; bi = p; } }
        nc[s] = best + emit(i, s); back[i * (S0 + 1) + s] = bi;
      }
      cost = nc;
    }
    let s = 0; for (let k = 1; k <= S0; k++) if (cost[k] < cost[s]) s = k;
    const total = cost[s]; const path = new Int16Array(n); path[n - 1] = s;
    for (let i = n - 1; i > 0; i--) { s = back[i * (S0 + 1) + s]; path[i - 1] = s; }
    return { total, path };
  };
  let best = null, bestRoot = 0;
  for (let r = 0; r < 12; r++) {
    const res = viterbi(p => MAJ.includes((((p - r) % 12) + 12) % 12));
    if (!best || res.total < best.total) { best = res; bestRoot = r; }
  }
  const inKey = p => MAJ.includes((((p - bestRoot) % 12) + 12) % 12);
  const path = best.path;

  // runs of one state become notes; a clear re-attack (volume dip then rise) splits a run into repeated notes
  let notes = [];
  for (let i = 0; i < n;) {
    let j = i; while (j + 1 < n && path[j + 1] === path[i]) j++;
    if (path[i] !== REST) {
      let st = i, peak = frames[i].db, dip = frames[i].db;
      for (let k = i + 1; k <= j + 1; k++) {
        const db = k <= j ? frames[k].db : -999;
        if (k <= j && dip < peak - 10 && db > dip + 8 && k - st >= 4) { notes.push({ st, en: k - 1, reart: notes.length > 0 && st !== i }); st = k; peak = db; dip = db; continue; }
        if (k > j) { notes.push({ st, en: j, reart: st !== i }); break; }
        peak = Math.max(peak, db); dip = Math.min(dip, db); if (db >= peak - 1) dip = db;
      }
      notes[notes.length - 1].s = path[i]; for (const x of notes) if (x.s == null) x.s = path[i];
    }
    i = j + 1;
  }
  // very short notes are ornaments: absorb them into the neighbour closest in pitch
  const minF = Math.max(3, Math.round(S.minNoteSec / hop));
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 0; k < notes.length; k++) {
      const x = notes[k]; if (x.en - x.st + 1 >= minF || notes.length < 2) continue;
      const a = notes[k - 1], b = notes[k + 1];
      const tgt = !a ? b : !b ? a : (Math.abs(states[a.s] - states[x.s]) <= Math.abs(states[b.s] - states[x.s]) ? a : b);
      if (tgt === a) a.en = x.en; else { b.st = x.st; }
      notes.splice(k, 1); k--;
    }
  }
  // keep the singer's contour: if two neighbours landed on the same note but the voice clearly moved
  // between them, step the second one along the scale in the direction it went
  const meanP = x => { const v = []; for (let i = x.st; i <= x.en; i++) if (tm[i] != null && wt[i] > 0.5) v.push(tm[i]); return v.length ? median(v) : states[x.s]; };
  for (let k = 1; k < notes.length; k++) {
    const a = notes[k - 1], b = notes[k]; if (a.s !== b.s) continue;
    const d = meanP(b) - meanP(a);
    if (Math.abs(d) >= 0.6) { let ns = b.s + Math.sign(d); if (!inKey(states[ns]) && inKey(states[ns + Math.sign(d)])) ns += Math.sign(d); if (ns >= 0 && ns < S0) { b.s = ns; b.reart = true; } }
  }
  // neighbours left on the same pitch without a re-attack are one note
  for (let k = notes.length - 1; k > 0; k--) if (notes[k].s === notes[k - 1].s && !notes[k].reart && notes[k].st - notes[k - 1].en <= 3) { notes[k - 1].en = notes[k].en; notes.splice(k, 1); }
  return notes.map(x => {
    const fr = frames.slice(x.st, x.en + 1);
    const p = states[x.s];
    const dv = []; for (let i = x.st; i <= x.en; i++) if (tm[i] != null && wt[i] > 0.5) dv.push(Math.abs(tm[i] - p));
    return { midi: p, q: p, raw: p + off, dev: dv.length ? median(dv) : 0.5, t: frames[x.st].t, dur: (x.en - x.st + 1) * hop, peak: Math.max(...fr.map(f => f.db)), hps: fr.filter(f => f.hps).length > fr.length / 2, reart: !!x.reart };
  });
}
function splitPhrases(notes) {
  // One stretch of music between silences is one phrase. It is only divided when it is very long
  // (at its longest internal rest), or at a rest longer than the "split at rests" setting.
  // Stray accompaniment notes separated from the melody by a big leap are dropped.
  if (notes.length < 3) return [];
  let ns = notes.slice();
  const pq = n => n.q ?? n.midi;
  for (let k = 3; k >= 1; k--) if (ns.length > k + 2 && ns.slice(0, k).every(n => n.hps) && Math.abs(pq(ns[k]) - pq(ns[k - 1])) > 9) { ns = ns.slice(k); break; }
  for (let k = 5; k >= 1; k--) { const j = ns.length - k; if (j > 2 && ns.slice(j).every(n => n.hps) && Math.abs(pq(ns[j]) - pq(ns[j - 1])) > 9) { ns = ns.slice(0, j); break; } }
  const MAX = 24, parts = [];
  const rest = (a, i) => a[i].t - (a[i - 1].t + a[i - 1].dur);
  const cut = a => {
    let bi = -1, br = -1;
    for (let i = 1; i < a.length; i++) { const r = rest(a, i); if (r > br) { br = r; bi = i; } }
    if (a.length > MAX || (br >= S.splitRestSec && bi >= 3 && a.length - bi >= 3)) { cut(a.slice(0, bi)); cut(a.slice(bi)); }
    else parts.push(a);
  };
  cut(ns);
  return parts.filter(ph => ph.length >= (ph.filter(n => n.hps).length > ph.length / 2 ? 5 : 3));
}
function finishEvent(ev) {
  const dur = (ev.end - ev.start) / A.sr; if (dur < 0.15) return;
  ST.heard++;
  let label = '', best = 0; for (const [k, v] of Object.entries(ev.labels)) if (v > best) { best = v; label = k; }
  const speech = /speech|conversation|narration|babbl|whisper/i.test(label);
  const fp = ev.fp.map(x => x / Math.max(1, ev.nfp));
  const notes = segmentNotes(ev.frames, A.hop / A.sr);
  const phrases = splitPhrases(notes);
  const pcm = readRing(ev.start, ev.end - ev.start);
  const sung = phrases.flat().sort((a, b) => a.t - b.t);
  const echo = S.echoFirst && sung.length >= 3 && !(ev.overlap > ev.frames.length * 0.4);
  const learn = () => learnEvent(ev, { dur, label, speech, fp, notes, phrases, pcm, echoed: echo });
  if (echo) { O.queueEcho(sung, learn); A.lastVerdict = `heard ${notes.length} notes — singing them back`; A.lastVerdictT = Date.now(); }
  else learn();
}
// ---- trained note transcription for continuous music ----
// Spotify's Basic Pitch (Apache 2.0), bundled with TensorFlow.js and its model inlined into the page so it
// works offline. It writes out every note in a mixed recording; melodyLine then picks the tune from them.
const BPX = { state: 'idle', bp: null };
function bpLoad() {
  if (BPX.state !== 'idle' || !S.useBasicPitch || typeof BPLib === 'undefined' || typeof BP_MODEL === 'undefined') return;
  BPX.state = 'loading';
  try {
    const { tf, BasicPitch } = BPLib, bin = Uint8Array.from(atob(BP_WEIGHTS_B64), c => c.charCodeAt(0)).buffer;
    const model = tf.loadGraphModel(tf.io.fromMemory({ modelTopology: BP_MODEL.modelTopology, weightSpecs: BP_MODEL.weightsManifest[0].weights, weightData: bin, format: BP_MODEL.format, generatedBy: BP_MODEL.generatedBy, convertedBy: BP_MODEL.convertedBy }));
    BPX.bp = new BasicPitch(model);
    model.then(() => { BPX.state = 'ready'; log(`note transcription ready (Basic Pitch, ${tf.getBackend()})`); },
      e => { BPX.state = 'failed'; log('note transcription could not load; continuous music will use the top line: ' + e.message, 'err'); });
  } catch (e) { BPX.state = 'failed'; log('note transcription could not load: ' + e.message, 'err'); }
}
async function bpNotes(pcm, sr) {
  const len = Math.ceil(pcm.length * 22050 / sr), oc = new OfflineAudioContext(1, len, 22050);
  const b = oc.createBuffer(1, pcm.length, sr); b.copyToChannel(pcm, 0);
  const src = oc.createBufferSource(); src.buffer = b; src.connect(oc.destination); src.start();
  const audio = (await oc.startRendering()).getChannelData(0);
  const frames = [], onsets = [], contours = [];
  await BPX.bp.evaluateModel(audio, (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c); }, () => {});
  const { outputToNotesPoly, noteFramesToTime, addPitchBendsToNoteEvents } = BPLib;
  // the reference settings: onsets 0.5, frames 0.3, shortest note about 128 ms
  return noteFramesToTime(addPitchBendsToNoteEvents(contours, outputToNotesPoly(frames, onsets, 0.5, 0.3, 11)))
    .map(n => ({ t: n.startTimeSeconds, dur: n.durationSeconds, midi: n.pitchMidi, amp: n.amplitude }));
}
// The tune among all the notes sounding: a Viterbi path over pitches (and rest) in 50 ms steps that
// prefers loud notes, prefers higher ones a little (melodies usually sit on top), and pays for every
// change of note and for the size of each leap, so it follows one line rather than hopping between voices.
function melodyLine(evs, dur) {
  const HOP = 0.05, LO = 48, HI = 96, P = HI - LO + 1, R = P, NS = P + 1, T = Math.ceil(dur / HOP) + 1;
  const MINAMP = 0.3, HIGH = 0.12, JUMP = 0.12, STAY = 0.4; // tuned on a real ensemble recording of BWV 208/9
  const G = new Float32Array(T * P), onset = new Set();
  for (const e of evs) {
    const p = Math.round(e.midi) - LO; if (p < 0 || p >= P) continue;
    const a = Math.max(0, Math.floor(e.t / HOP)), b = Math.min(T - 1, Math.floor((e.t + e.dur) / HOP));
    for (let t = a; t <= b; t++) if (e.amp > G[t * P + p]) G[t * P + p] = e.amp;
    onset.add(a * P + p);
  }
  let cost = new Float64Array(NS), next = new Float64Array(NS); const back = new Int16Array(T * NS), em = new Float64Array(NS);
  for (let t = 0; t < T; t++) {
    let any = false;
    for (let s = 0; s < P; s++) { const g = G[t * P + s]; if (g >= MINAMP) { em[s] = -2 * g - HIGH * (s + LO - 72); any = true; } else em[s] = 3; }
    em[R] = any ? 0.6 : -0.5;
    for (let s = 0; s < NS; s++) {
      let b = Infinity, bi = 0;
      for (let r = 0; r < NS; r++) {
        const tr = r === s ? 0 : (r === R || s === R) ? 0.3 : JUMP * Math.abs(r - s) + STAY;
        const c = cost[r] + tr; if (c < b) { b = c; bi = r; }
      }
      next[s] = b + em[s]; back[t * NS + s] = bi;
    }
    [cost, next] = [next, cost];
  }
  let s = 0; for (let k = 1; k < NS; k++) if (cost[k] < cost[s]) s = k;
  const path = new Int16Array(T); for (let t = T - 1; t >= 0; t--) { path[t] = s; s = back[t * NS + s]; }
  const notes = []; let cur = null;
  for (let t = 0; t < T; t++) {
    if (path[t] === R) { cur = null; continue; }
    const m = path[t] + LO;
    // a new note on the same pitch only where it is really struck again: the transcriber also marks
    // onsets inside held, wavering notes
    const g = G[t * P + path[t]], gp = t ? G[(t - 1) * P + path[t]] : 0;
    const restruck = onset.has(t * P + path[t]) && (gp < MINAMP || g > gp + 0.15);
    if (cur && cur.midi === m && !restruck) cur.dur += HOP;
    else { cur = { midi: m, q: m, raw: m, t: t * HOP, dur: HOP }; notes.push(cur); }
  }
  return notes.filter(n => n.dur >= 0.08);
}
// ---- continuous music ----
const evLabel = ev => { let label = '', best = 0; for (const [k, v] of Object.entries(ev.labels)) if (v > best) { best = v; label = k; } return label; };
// turn the frames gathered so far into notes along the top line, and keep a few seconds of the sound itself
function contChunk(ev, final) {
  const fr = ev.frames; if (!fr.length) return;
  let cut = fr.length;
  if (!final) { // cut where it is quietest in the last three seconds, ideally between notes
    const fps = A.sr / A.hop; let bv = Infinity;
    for (let i = Math.max(1, fr.length - Math.round(3 * fps)); i < fr.length; i++) { const x = fr[i].db + (fr[i].top || fr[i].clar >= S.pitchConfidence ? 12 : 0); if (x < bv) { bv = x; cut = i; } }
  }
  const part = fr.slice(0, cut);
  // only the top line counts: a frame with no clear top voice is a gap, never a fallback to whatever else was loudest
  const asTop = part.map(f => f.top ? { ...f, hz: f.top, clar: Math.max(f.clar, S.pitchConfidence), hps: false } : { ...f, hz: 0, clar: 0, hps: false });
  const notes = segmentNotes(asTop, A.hop / A.sr, { noFold: true });
  // with the trained transcriber ready, the melody comes from its notes instead; the top-line notes stay
  // as the fallback if it fails. Chunks are queued so they land in order.
  if (BPX.state === 'ready' && part.length > 1) {
    const t0 = part[0].t, pcm = readRing(ev.start + Math.round(t0 * A.sr), Math.round((part[part.length - 1].t - t0) * A.sr));
    ev.pending = (ev.pending || Promise.resolve()).then(async () => {
      try { const evs = await bpNotes(pcm, A.sr); ev.notes.push(...melodyLine(evs, pcm.length / A.sr).map(n => ({ ...n, t: n.t + t0 }))); ev.bpChunks = (ev.bpChunks || 0) + 1; }
      catch (e) { log('note transcription failed, using the top line instead: ' + e.message, 'err'); ev.notes.push(...notes); }
    });
  } else ev.pending = (ev.pending || Promise.resolve()).then(() => { ev.notes.push(...notes); });
  if (notes.length >= 3) {
    const t0 = notes[0].t, pcm = readRing(ev.start + Math.round(t0 * A.sr), Math.round(Math.min(6, part[part.length - 1].t - t0) * A.sr));
    const fp = ev.cfp.map(x => x / Math.max(1, ev.ncfp));
    if (pcm.length > A.sr) storeSample(pcm, { label: evLabel(ev), speech: false, fp, melodic: true });
  }
  ev.cfp.fill(0); ev.ncfp = 0;
  ev.frames = fr.slice(cut);
}
// trills and mordents are decoration: the tune is the note they decorate
// The top line of a recording jumps an octave whenever a voice's second harmonic outshouts its fundamental
// (sopranos do this on vowels). A short run of notes that leaps away by about an octave (or two) and leaps
// back is put back where it belongs. Real octave leaps that don't return stay.
function repairOctaves(notes) {
  const out = notes.map(n => ({ ...n })), P = n => n.q ?? Math.round(n.midi);
  const shift = (n, d) => { n.midi += d; if (n.q != null) n.q += d; if (n.raw != null) n.raw += d; };
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < out.length; i++) {
    const up = P(out[i]) - P(out[i - 1]); if (Math.abs(up) < 10) continue;
    for (let j = i + 1; j < Math.min(out.length, i + 9); j++) {
      const back = P(out[j]) - P(out[j - 1]);
      if (Math.abs(back) < 10 || Math.sign(back) === Math.sign(up)) continue;
      let best = 0, bc = Math.abs(up) + Math.abs(back);
      for (const d of [-24, -12, 12, 24]) { const c = Math.abs(up + d) + Math.abs(back - d); if (c < bc - 6 && Math.abs(up + d) <= 9 && Math.abs(back - d) <= 9) { bc = c; best = d; } }
      if (best) for (let k = i; k < j; k++) shift(out[k], best);
      break;
    }
  }
  return out;
}
function reduceOrnaments(notes) {
  const pq = n => n.q ?? Math.round(n.midi), out = [];
  const ioi = (a, i) => i < a.length - 1 ? a[i + 1].t - a[i].t : a[i].dur;
  for (let i = 0; i < notes.length;) {
    let j = i + 1;
    while (j < notes.length && ioi(notes, j - 1) < 0.16 && Math.abs(pq(notes[j]) - pq(notes[j - 1])) <= 2 && pq(notes[j]) !== pq(notes[j - 1]) && (j - i < 2 || pq(notes[j]) === pq(notes[j - 2]))) j++;
    if (j - i >= 3) { // a trill: one note, on the lower of its two pitches, lasting the whole run
      const lowN = pq(notes[i]) < pq(notes[i + 1]) ? notes[i] : notes[i + 1], last = notes[j - 1];
      out.push({ ...lowN, t: notes[i].t, dur: last.t + last.dur - notes[i].t }); i = j; continue;
    }
    out.push(notes[i]); i++;
  }
  // a single quick neighbour note between two of the same pitch (a mordent) goes
  for (let k = out.length - 2; k >= 1; k--) {
    const a = out[k - 1], x = out[k], b = out[k + 1];
    if (pq(a) === pq(b) && Math.abs(pq(x) - pq(a)) <= 2 && b.t - x.t < 0.11) { a.dur = b.t + b.dur - a.t; out.splice(k, 2); }
  }
  return out;
}
// Cut a long unbroken stream of notes into phrases. Phrases end at rests and long notes, and a passage
// that comes back (a refrain, a ritornello) is cut the same way every time it appears, so its returns are
// recognised as the same phrase and reinforce it.
// Local alignment of an interval stream against itself (Smith-Waterman), taking the best-scoring repeated
// passages one at a time and blocking each before looking for the next. Returns [{a, b, La, Lb}]: notes
// a..a+La come back as notes b..b+Lb.
function findRepeats(iv, dq, maxN = 60) {
  const n = iv.length, out = []; if (n < 12) return out;
  const sc = (x, y) => { const d = Math.abs(iv[x] - iv[y]); let s = d === 0 ? 2 : d === 12 ? 1 : d === 1 ? -0.5 : -1.5; if (dq[x] === dq[y]) s += 0.5; return s; };
  const W = n + 1, H = new Float32Array(W * W), blocked = new Uint8Array(W * W), GAP = 2;
  for (let round = 0; round < maxN; round++) {
    H.fill(0); let best = 0, bi = 0, bj = 0;
    for (let i = 1; i <= n; i++) for (let j = i + 4; j <= n; j++) {
      const k = i * W + j; if (blocked[k]) continue;
      const h = Math.max(0, H[k - W - 1] + sc(i - 1, j - 1), H[k - W] - GAP, H[k - 1] - GAP);
      H[k] = h; if (h > best) { best = h; bi = i; bj = j; }
    }
    if (best < 12) break;
    let i = bi, j = bj; const ei = bi, ej = bj;
    while (i > 0 && j > 0 && H[i * W + j] > 0) {
      const k = i * W + j, h = H[k];
      if (Math.abs(h - (H[k - W - 1] + sc(i - 1, j - 1))) < 1e-3) { i--; j--; }
      else if (Math.abs(h - (H[k - W] - GAP)) < 1e-3) i--; else j--;
    }
    // block this pairing of the two passages (and its mirror) so the next round finds something else
    for (let x = i; x <= ei; x++) for (let y = j; y <= ej; y++) { blocked[x * W + y] = 1; if (y < W && x < W) blocked[y * W + x] = 1; }
    if (ei - i >= 5 && ej - j >= 5 && j >= ei) out.push({ a: i, b: j, La: ei - i, Lb: ej - j });
  }
  return out;
}
function splitContinuous(notes) {
  const N = notes.length; if (N < 5) return N >= 3 ? [notes] : [];
  const p = notes.map(n => n.q ?? Math.round(n.midi)), iv = p.slice(1).map((x, i) => x - p[i]);
  const ioi = notes.map((n, i) => i < N - 1 ? notes[i + 1].t - n.t : n.dur), medIoi = median(ioi.slice(0, -1)) || 0.25;
  const dq = ioi.map(x => qdur(x / medIoi));
  const B = new Float64Array(N); // B[i]: strength of a boundary after note i
  for (let i = 0; i < N - 1; i++) {
    const gap = notes[i + 1].t - (notes[i].t + notes[i].dur);
    B[i] = clamp(gap / 0.3, 0, 1) + 0.8 * clamp((ioi[i] / medIoi - 1.4) / 1.6, 0, 1);
  }
  // repeats: passages that come back, found by aligning the stream with itself (at any transposition, and
  // allowing for the odd wrong, extra or missing note, since no two hearings transcribe alike)
  const matches = findRepeats(iv, dq);
  for (const { a, b, La, Lb } of matches) { if (a > 0) B[a - 1] += 1.2; if (b > 0) B[b - 1] += 1.2; if (a + La < N - 1) B[a + La] += 0.6; if (b + Lb < N - 1) B[b + Lb] += 0.6; }
  const pen = len => len < 6 ? (6 - len) * 0.35 : len > 12 ? (len - 12) * 0.2 : 0;
  const dp = () => {
    const f = new Float64Array(N + 1).fill(Infinity), from = new Int32Array(N + 1); f[0] = 0;
    for (let j = 4; j <= N; j++) for (let len = 4; len <= Math.min(18, j); len++) {
      if (!isFinite(f[j - len])) continue;
      const c = f[j - len] + pen(len) - (j < N ? B[j - 1] : 1);
      if (c < f[j]) { f[j] = c; from[j] = j - len; }
    }
    if (!isFinite(f[N])) return [0];
    const cuts = []; for (let j = N; j > 0; j = from[j]) cuts.unshift(from[j]); return cuts;
  };
  let cuts = dp();
  // inside each repeated passage, mirror the cuts chosen in one appearance onto the other
  for (const { a, b, La, Lb } of matches) for (const c of cuts) {
    if (c > a && c <= a + La) B[clamp(b + Math.round((c - a) * Lb / La) - 1, 0, N - 1)] += 0.7;
    if (c > b && c <= b + Lb) B[clamp(a + Math.round((c - b) * La / Lb) - 1, 0, N - 1)] += 0.7;
  }
  if (matches.length) cuts = dp();
  const out = []; cuts.forEach((c, i) => { const e = i + 1 < cuts.length ? cuts[i + 1] : N; if (e - c >= 4) out.push(notes.slice(c, e)); });
  return out;
}
async function finishContinuous(ev) {
  contChunk(ev, true);
  await ev.pending;
  const dur = (ev.end - ev.start) / A.sr, label = evLabel(ev); ST.heard++;
  const notes = reduceOrnaments(repairOctaves(ev.notes)), phrases = splitContinuous(notes);
  // the phrase to sing back: one that came back most often, else the most musical
  const toks = ph => { const r = ph.map(n => n.q ?? Math.round(n.midi)), io = ph.map((n, i) => i < ph.length - 1 ? ph[i + 1].t - n.t : n.dur), b = median(io.slice(0, -1)) || 0.2; return ph.map((n, i) => ({ iv: i ? r[i] - r[i - 1] : 0, du: qdur(io[i] / b) })); };
  const tk = phrases.map(toks), n = phrases.length;
  // group the phrases that are the same passage heard again (looser than a match between visitors: these
  // are one performance's returns, transcribed a little differently each time)
  const D = tk.map((a, i) => tk.map((b, j) => i === j ? 0 : j < i ? null : align(a, b).d));
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) D[i][j] = D[j][i];
  const group = new Array(n).fill(-1), groups = [];
  for (let i = 0; i < n; i++) if (group[i] < 0) {
    const g = [i]; group[i] = groups.length;
    for (let j = i + 1; j < n; j++) if (group[j] < 0 && D[i][j] < 0.3) { g.push(j); group[j] = groups.length; }
    groups.push(g);
  }
  // each group is represented by its most typical member: the one closest to all the others, which is
  // the hearing with the fewest mistakes
  const medoid = g => g.reduce((b, i) => g.reduce((s, j) => s + D[i][j], 0) < g.reduce((s, j) => s + D[b][j], 0) ? i : b, g[0]);
  const reps = phrases.map((_, i) => groups[group[i]].length - 1);
  const mus = phrases.map(ph => musicality(ph).score);
  let pick = -1; groups.forEach(g => { const i = medoid(g); if (pick < 0 || reps[i] > reps[pick] || (reps[i] === reps[pick] && mus[i] > mus[pick])) pick = i; });
  const learn = () => {
    const ids = [];
    for (const g of groups) {
      const m = medoid(g);
      if (g.length >= 2) log(`a passage came back ${g.length} times — learning its clearest hearing`, 'good');
      for (let k = 0; k < g.length; k++) { const r = learnMotif(phrases[m], label, true, g.length); if (r) ids.push(r.id); }
    }
    const verdict = `${dur.toFixed(0)} s of continuous music${label ? ' · ' + label : ''} · ${notes.length} notes ${ev.bpChunks ? 'in the melody (transcribed)' : 'on the top line'} → ${phrases.length} phrases` + (ids.length ? ` (#${[...new Set(ids)].join(', #')})` : '') + (pick >= 0 && reps[pick] ? ` · the one that came back ${reps[pick] + 1} times was sung` : '');
    A.lastVerdict = verdict; A.lastVerdictT = Date.now();
    if (phrases.length) A.lastNotes = phrases.map(ph => ph.map(n => noteName(n.q ?? Math.round(n.midi), keyUsesFlats(A.key))).join(' ')).join('  |  ');
    log('event: ' + verdict + (phrases.length ? ' — ' + A.lastNotes : '')); saveState();
  };
  if (!S.echoFirst || pick < 0) return learn();
  // a long line that was still short enough to hold in the ear is echoed whole, like any other phrase
  if (dur <= 16 && notes.length >= 3) { O.queueEcho(notes, learn); A.lastVerdict = `heard ${notes.length} notes — singing them back`; A.lastVerdictT = Date.now(); return; }
  log(`caught a phrase from the music (${phrases[pick].length} notes${reps[pick] ? ', heard ' + (reps[pick] + 1) + ' times' : ''}) — singing it back`);
  O.queueEcho(phrases[pick], learn);
}
function learnEvent(ev, { dur, label, speech, fp, notes, phrases, pcm, echoed }) {
  let learned = null; const ids = [];
  for (const ph of phrases) { const r = learnMotif(ph, label, echoed); if (r) { learned = r; ids.push(r.id); } }
  let keep = learned ? S.keepMelodicAudio : true;
  if (speech && S.speechMode === 'discard') keep = false;
  if (!learned && (ev.overlap || 0) > ev.frames.length * 0.4) { keep = false; log('noticed something that sounded like its own replay — ignored'); }
  const voicedPct = Math.round(100 * ev.frames.filter(f => f.clar >= S.pitchConfidence && !f.self).length / Math.max(1, ev.frames.length));
  let verdict = `${dur.toFixed(1)} s${label ? ' · ' + label : ''} · ${notes.length} note${notes.length === 1 ? '' : 's'} (pitched ${voicedPct}%)`;
  verdict += learned ? ` → ${phrases.length > 1 ? phrases.length + ' phrases' : 'one phrase'} (${phrases.map(p => p.length).join(' + ')} notes) #${ids.join(', #')}` : (phrases.length ? ' → phrase not kept' : ' → too few clear notes for a phrase');
  if (keep) { verdict += ' · sound kept'; storeSample(pcm, { label, speech: speech && S.speechMode !== 'keep', fp, melodic: !!learned }); }
  else verdict += ' · sound not kept';
  A.lastVerdict = verdict; A.lastVerdictT = Date.now();
  if (learned && learned.mus != null) A.lastMus = learned.mus;
  if (phrases.length) A.lastNotes = phrases.map(ph => ph.map(n => noteName(n.q ?? Math.round(n.midi), keyUsesFlats(A.key))).join(' ')).join('  |  ');
  log('event: ' + verdict + (phrases.length ? ' — ' + A.lastNotes : ''));
  saveState();
}
const QD = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const qdur = r => { let b = 1, bd = 1e9; for (const q of QD) { const d = Math.abs(Math.log(Math.max(1e-3, r) / q)); if (d < bd) { bd = d; b = q; } } return b; };
function subCost(x, y) { return Math.min(1, Math.abs(x.iv - y.iv) / 3) * 0.75 + Math.min(1, Math.abs(Math.log2(x.du / y.du)) / 2) * 0.25; }
function align(a, b) {
  const n = a.length, m = b.length, G = 0.55;
  const D = []; for (let i = 0; i <= n; i++) { D.push(new Float32Array(m + 1)); D[i][0] = i * G; }
  for (let j = 0; j <= m; j++) D[0][j] = j * G;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    D[i][j] = Math.min(D[i - 1][j - 1] + subCost(a[i - 1], b[j - 1]), D[i - 1][j] + G, D[i][j - 1] + G);
  const ops = []; let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + subCost(a[i - 1], b[j - 1]))) < 1e-4) { ops.push(['s', i - 1, j - 1]); i--; j--; }
    else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + G)) < 1e-4) { ops.push(['d', i - 1]); i--; }
    else { ops.push(['i', j - 1]); j--; }
  }
  return { d: D[n][m] / Math.max(n, m, 1), ops: ops.reverse() };
}
// How much a phrase sounds like a finished bit of music, from a handful of well-attested traits of melodies
// listeners find satisfying. Each part is 0–1; the score is their weighted mean. It is a heuristic, not a
// judgement of taste: it favours clear, shapely, singable phrases over noise and fragments.
function musicality(notes) {
  const p = notes.map(n => n.q != null ? n.q : Math.round(n.midi)), N = p.length;
  const iois = notes.map((n, i) => i < N - 1 ? notes[i + 1].t - n.t : n.dur);
  const total = iois.reduce((a, b) => a + b, 0) || 1, ivs = p.slice(1).map((x, i) => x - p[i]);
  // tonal clarity: how much of the phrase (by time) sits in its best-fitting key
  let fit = 0, root = 0;
  for (let r = 0; r < 12; r++) { let w = 0; p.forEach((x, i) => { if (MAJ.includes((((x - r) % 12) + 12) % 12)) w += iois[i]; }); if (w > fit) { fit = w; root = r; } }
  const tonal = clamp((fit / total - 0.6) / 0.4, 0, 1);
  // closure: ends on a stable note of that key (home of the major or its relative minor, or their fifth or
  // third), and the last note is held
  const lastPc = (((p[N - 1] - root) % 12) + 12) % 12, medIoi = median(iois.slice(0, -1)) || iois[0];
  const cadence = ([0, 9].includes(lastPc) ? 1 : [4, 7].includes(lastPc) ? 0.7 : MAJ.includes(lastPc) ? 0.3 : 0) * 0.7 + (notes[N - 1].dur >= medIoi * 1.2 ? 0.3 : 0);
  // contour: mostly stepwise, big leaps answered by a move back the other way, a singable range
  const steps = ivs.length ? ivs.filter(v => Math.abs(v) <= 2).length / ivs.length : 0;
  const stepwise = clamp((steps - 0.2) / 0.5, 0, 1);
  let leaps = 0, filled = 0; ivs.forEach((v, i) => { if (Math.abs(v) >= 5 && i < ivs.length - 1) { leaps++; if (Math.sign(ivs[i + 1]) === -Math.sign(v)) filled++; } });
  const recovery = leaps ? filled / leaps : 1;
  const span = Math.max(...p) - Math.min(...p);
  const range = span < 2 ? 0.2 : span <= 12 ? 1 : clamp(1 - (span - 12) / 10, 0, 1);
  // rhythm: note lengths fall into simple ratios of one another
  const err = iois.slice(0, -1).map(x => { const r = x / medIoi, q = qdur(r); return Math.abs(Math.log2(r / q)); });
  const rhythm = err.length ? clamp(1 - (err.reduce((a, b) => a + b, 0) / err.length) / 0.3, 0, 1) : 0.5;
  // motif: some little interval pattern comes back
  const tri = {}; for (let i = 0; i + 2 < ivs.length; i++) { const k = ivs.slice(i, i + 2).join(','); tri[k] = (tri[k] || 0) + 1; }
  const reps = Object.values(tri).filter(c => c > 1).reduce((a, c) => a + c, 0);
  const motif = ivs.length > 2 ? clamp(reps / (ivs.length - 1) * 2, 0, 1) : 0;
  // length: long enough to be a phrase, short enough to hold in the ear
  const length = N >= 5 && N <= 14 ? 1 : N < 5 ? 0.4 : 0.7;
  // conviction: the performer sat close to the notes
  const conviction = clamp(1 - median(notes.map(n => n.dev != null ? n.dev : 0.3)) / 0.45, 0, 1);
  // things that are not melody however tidy they are: too few different notes, flickering back and forth
  // between two, or notes too quick to sing
  const distinct = new Set(p).size, variety = distinct >= 4 ? 1 : distinct === 3 ? 0.7 : distinct === 2 ? 0.25 : 0.1;
  let alt = 0; for (let i = 2; i < N; i++) if (p[i] === p[i - 2] && p[i] !== p[i - 1]) alt++;
  const flicker = N > 3 ? alt / (N - 2) : 0;
  const pace = clamp((medIoi - 0.08) / 0.1, 0, 1) * clamp((2 - medIoi) / 0.8, 0, 1);
  const parts = { tonal, cadence, stepwise, recovery, range, rhythm, motif, length, conviction, variety, pace, flicker };
  const W = { tonal: 0.18, cadence: 0.15, stepwise: 0.13, recovery: 0.05, range: 0.05, rhythm: 0.16, motif: 0.1, length: 0.06, conviction: 0.12 };
  let score = 0; for (const k in W) score += W[k] * parts[k];
  score *= (0.3 + 0.7 * Math.min(variety, pace)) * (1 - 0.6 * clamp((flicker - 0.4) / 0.4, 0, 1));
  return { score, parts };
}
const musLine = m => `musicality ${m.score.toFixed(2)} (` + Object.entries(m.parts).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', ') + ')';
function learnMotif(notes, label, echoed, recur = 0) {
  const mus = musicality(notes);
  // phrases that sound like successful music are remembered more strongly (up to twice as strongly)
  const gain = 1 + S.musicalityBoost * clamp((mus.score - 0.4) / 0.5, 0, 1);
  const r = notes.map(n => n.q != null ? n.q : Math.round(n.midi));
  const iois = notes.map((n, i) => i < notes.length - 1 ? notes[i + 1].t - n.t : n.dur);
  const base = median(iois.length > 1 ? iois.slice(0, -1) : iois) || 0.2;
  const toks = notes.slice(0, 24).map((n, i) => ({ iv: i ? clamp(r[i] - r[i - 1], -24, 24) : 0, du: qdur(iois[i] / base) }));
  nominateGem(toks, r[0], base, mus, label, recur);
  const p = plasticity(); const now = Date.now();
  let best = null, bd = 1e9;
  for (const o of ST.motifs) { const d = align(o.toks, toks).d; if (d < bd) { bd = d; best = o; } }
  let result = null;
  if (best && bd < S.mergeDist * (1.4 - 0.8 * p)) {
    mergeInto(best, toks, p);
    best.w += gain; best.mus = best.mus != null ? lerp(best.mus, mus.score, 0.4) : mus.score; best.hits++; best.last = now; best.tempo = lerp(best.tempo, base, 0.3);
    log(`recognised phrase #${best.id} (distance ${bd.toFixed(2)}) — reinforced +${gain.toFixed(2)}, weight ${best.w.toFixed(1)} · ${musLine(mus)}`, 'good');
    result = best;
  } else if (Math.random() < 0.15 + 0.85 * p + 0.3 * mus.score * (1 - p)) {
    result = { id: ST.nextId++, toks, first: r[0], w: gain, mus: mus.score, hits: 1, born: now, last: now, label, tempo: base, sung: 0 };
    ST.motifs.push(result);
    if (ST.motifs.length > 160) { ST.motifs.sort((a, b) => b.w - a.w); ST.motifs.length = 160; }
    log(`learned a new phrase #${result.id}: ${toks.length} notes${label ? ' (' + label + ')' : ''}, weight ${gain.toFixed(2)} · ${musLine(mus)}`, 'good');
  } else {
    log(`heard a phrase, but plasticity is ${p.toFixed(2)} — not kept`);
    return null;
  }
  ST.learnRev++; O.markovDirty = true; V.learn(); saveState();
  if (!echoed && Math.random() < 0.75) O.pendingAnswer = result;
  return result;
}
function mergeInto(o, toks, p) {
  const { ops } = align(o.toks, toks);
  const t = clamp(p * 1.2 / (1 + o.w * 0.25), 0.03, 0.9);
  const out = [];
  for (const op of ops) {
    if (op[0] === 's') { const x = o.toks[op[1]], y = toks[op[2]]; out.push({ iv: Math.round(lerp(x.iv, y.iv, t)), du: qdur(Math.pow(2, lerp(Math.log2(x.du), Math.log2(y.du), t))) }); }
    else if (op[0] === 'd') { if (Math.random() > t * 0.5) out.push({ ...o.toks[op[1]] }); }
    else if (Math.random() < t) out.push({ ...toks[op[1]] });
  }
  const clean = out.filter(okTok);
  if (clean.length >= 3) { clean[0].iv = 0; o.toks = clean.slice(0, 24); }
}
async function storeSample(pcm, info) {
  const maxN = Math.floor(A.sr * 6); if (pcm.length > maxN) pcm = pcm.slice(0, maxN);
  const dur = pcm.length / A.sr;
  for (const s of SAMPLES) {
    if (cosSim(s.fp, info.fp) > 0.985 && Math.abs(s.dur - dur) < 0.5 * Math.max(s.dur, dur)) {
      const m = smeta(s.id); m.w += 1; m.hits++;
      log(`familiar sound (${info.label || 'unlabelled'}) — reinforced memory`); V.reinforce(); saveState();
      return;
    }
  }
  let pk = 0; for (const x of pcm) pk = Math.max(pk, Math.abs(x));
  const gain = pk > 0 ? Math.min(10, 0.8 / pk) : 1; const fade = Math.floor(A.sr * 0.01);
  const i16 = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const f = Math.min(1, i / fade, (pcm.length - 1 - i) / fade);
    i16[i] = clamp(Math.round(pcm[i] * gain * f * 32767), -32767, 32767);
  }
  const rec = { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), label: info.label, speech: info.speech, melodic: info.melodic, dur, sr: A.sr, fp: Array.from(info.fp), pcm: i16.buffer };
  try { await DB.put(rec); } catch (e) { log('could not store sound: ' + e.message, 'err'); return; }
  ST.sampleMeta[rec.id] = { w: 1, hits: 1 };
  addSampleToMemory(rec);
  log(`kept a sound: ${info.label || 'unlabelled'}, ${dur.toFixed(1)} s${rec.speech ? ' (speech — granulated only)' : ''}`, 'good');
  V.captureSample();
  await cullSamples(); saveState();
}
function addSampleToMemory(rec) {
  if (!A.ctx || SAMPLES.some(s => s.id === rec.id)) return;
  const i16 = new Int16Array(rec.pcm); if (!i16.length) return;
  const buf = A.ctx.createBuffer(1, i16.length, rec.sr); const ch = buf.getChannelData(0);
  for (let i = 0; i < i16.length; i++) ch[i] = i16[i] / 32767;
  SAMPLES.push({ id: rec.id, t: rec.t, label: rec.label, speech: rec.speech, melodic: rec.melodic, dur: rec.dur, fp: rec.fp, buffer: buf });
}
async function cullSamples() {
  while (SAMPLES.length > Math.max(10, S.maxSamples)) {
    let wi = 0; SAMPLES.forEach((s, i) => { if (smeta(s.id).w < smeta(SAMPLES[wi].id).w) wi = i; });
    const [s] = SAMPLES.splice(wi, 1); delete ST.sampleMeta[s.id];
    try { await DB.del(s.id); } catch (e) {}
  }
}
function decayTick() {
  const f = Math.pow(S.decayPerHour, 1 / 60);
  ST.motifs.forEach(m => m.w *= f);
  if (ST.motifs.length > 6) { const before = ST.motifs.length; ST.motifs = ST.motifs.filter(m => m.w >= 0.08); if (ST.motifs.length < before) { log(`${before - ST.motifs.length} unreinforced phrase(s) forgotten`); O.markovDirty = true; } }
  for (const s of SAMPLES) smeta(s.id).w *= f;
  for (let i = 0; i < 12; i++) ST.hist[i] *= 0.995;
  saveState();
}
const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function estimateKey() {
  const h = ST.hist, tot = h.reduce((a, b) => a + b, 0);
  if (tot < 0.5) { A.key = { root: 2, minor: true, conf: 0 }; return; }
  const corr = (x, y) => { const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12; let n = 0, dx = 0, dy = 0; for (let i = 0; i < 12; i++) { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; } return n / Math.sqrt(dx * dy + 1e-12); };
  let best = { root: 2, minor: true, conf: -2 };
  for (let r = 0; r < 12; r++) {
    const rot = i => h[(i + r) % 12]; const v = Array.from({ length: 12 }, (_, i) => rot(i));
    const cM = corr(v, KMAJ), cm = corr(v, KMIN);
    if (cM > best.conf) best = { root: r, minor: false, conf: cM };
    if (cm > best.conf) best = { root: r, minor: true, conf: cm };
  }
  const cur = Array.from({ length: 12 }, (_, i) => h[(i + A.key.root) % 12]); const curConf = corr(cur, A.key.minor ? KMIN : KMAJ);
  if ((best.root !== A.key.root || best.minor !== A.key.minor) && (A.key.conf === 0 || best.conf > curConf + 0.06)) { A.key = best; log(`the room seems to be in ${keyName(best)}`); }
  else A.key.conf = curConf;
}
const keyName = k => (keyUsesFlats(k) ? FLATS : SHARPS)[k.root] + (k.minor ? ' minor' : ' major');
function keyUsesFlats(k) { const majRoot = k.minor ? (k.root + 3) % 12 : k.root; return [5, 10, 3, 8, 1, 6].includes(majRoot); }
// transpose a melody (by up to a tritone either way) to the position where most of its notes, weighted by
// length, fall in the key — then leave every note as it is. The melody is moved, never bent.
function keyFit(rels, durs, key) {
  const sc = key.minor ? MIN : MAJ; let best = 0, bs = -1;
  for (let sh = -6; sh <= 6; sh++) {
    let sco = 0; rels.forEach((r, i) => { if (sc.includes((((r + sh) % 12) + 12) % 12)) sco += durs[i] || 1; });
    sco -= Math.abs(sh) * 0.001; if (sco > bs) { bs = sco; best = sh; }
  }
  return best;
}
function snapTo(m, key) {
  const sc = key.minor ? MIN : MAJ;
  for (let d = 0; d < 7; d++) for (const s of [m - d, m + d]) if (sc.includes((((s - key.root) % 12) + 12) % 12)) return s;
  return m;
}

/* ============================================================
   OUTPUT — bed, bird voice, sample parrot
   ============================================================ */
const O = {
  ctx: null, master: null, verb: null, bus: {}, voiceAn: null, vbuf: null, sounding: [], markov: null, markovDirty: true,
  playingSamples: 0, bed: null, paused: false, phT: 0, smT: 0, bedT: 0, audition: null, busyUntil: 0, voiceUntil: 0, nodes: [], sampleNodes: [], pendingAnswer: null, pendingEcho: null,
  init(c) {
    this.ctx = c;
    this.master = c.createGain(); this.master.gain.value = S.masterVol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
    this.master.connect(comp); comp.connect(c.destination);
    this.verb = c.createConvolver(); this.verb.buffer = makeIR(c, 5.5);
    const vr = c.createGain(); vr.gain.value = 0.85; this.verb.connect(vr); vr.connect(this.master);
    const sends = { bed: [0.7, 0.6], voice: [1, 0.35], samples: [0.45, 0.85] };
    for (const k of ['bed', 'voice', 'samples']) {
      const g = c.createGain(); g.gain.value = S[k + 'Vol'];
      const dry = c.createGain(); dry.gain.value = sends[k][0]; const send = c.createGain(); send.gain.value = sends[k][1];
      g.connect(dry); dry.connect(this.master); g.connect(send); send.connect(this.verb);
      this.bus[k] = g;
    }
    this.voiceAn = c.createAnalyser(); this.voiceAn.fftSize = 512; this.bus.voice.connect(this.voiceAn); this.vbuf = new Float32Array(512);
  },
  applyVolumes() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(S.masterVol, t, 0.1);
    for (const k of ['bed', 'voice', 'samples']) this.bus[k].gain.setTargetAtTime(S[k + 'Vol'], t, 0.1);
  },
  start() {
    this.startBed(); this.schedulePhrase(); this.scheduleSample();
    setInterval(() => {
      if (this.pendingEcho) this.tryEcho();
      else if (this.pendingAnswer && this.canPlay()) { const m = this.pendingAnswer; this.pendingAnswer = null; this.answer(m); }
    }, 100);
  },
  // the room is quiet: nobody is mid-phrase, and nothing has sounded for a while
  roomQuiet() { return A.state === 'idle' && (performance.now() - A.lastActivity) / 1000 > S.waitAfterMusic; },
  singing() { return this.ctx && this.ctx.currentTime < this.voiceUntil; },
  // one thing at a time: nothing of its own sounding, and the room quiet
  canPlay() { return this.ctx && !this.paused && !this.audition && this.ctx.currentTime > this.busyUntil && this.playingSamples === 0 && this.roomQuiet(); },
  // the reply: whatever melody was just heard, sung straight back at its own pitch and timing
  queueEcho(notes, after) {
    if (this.pendingEcho) { const p = this.pendingEcho; this.pendingEcho = null; p.after(); }
    this.pendingEcho = { notes, after, since: performance.now() };
  },
  tryEcho() {
    const p = this.pendingEcho, now = performance.now();
    if (now - p.since > 20000) { this.pendingEcho = null; p.after(); return; } // the room never fell quiet
    if (this.paused || this.audition || this.singing() || A.state !== 'idle' || (now - A.lastActivity) / 1000 < S.replyDelay) return;
    if (this.playingSamples > 0) this.stopSamples();
    this.pendingEcho = null;
    const end = this.echo(p.notes);
    setTimeout(() => p.after(), Math.max(0, end - this.ctx.currentTime + 0.4) * 1000);
  },
  echo(notes) {
    const c = this.ctx, t0 = c.currentTime + 0.08, first = notes[0].t;
    const ns = notes.filter(n => n.t - first < 15); let end = t0;
    // keep the pitches and timing, but lift (or drop) by whole octaves into the bird's whistling register
    const ps = ns.map(n => n.raw != null ? n.raw : n.midi);
    let oct = 12 * Math.round((84 - median(ps)) / 12);
    while (Math.max(...ps) + oct > 100) oct -= 12;
    while (Math.min(...ps) + oct < 67) oct += 12;
    ns.forEach((n, i) => {
      const nx = ns[i + 1]; let d = n.dur;
      if (nx) { const ioi = nx.t - n.t; if (ioi - n.dur < 0.12) d = ioi * 0.92; d = Math.min(d, ioi * 0.97); }
      d = Math.max(0.07, d);
      const t = t0 + (n.t - first); this.chirp(t, (n.raw != null ? n.raw : n.midi) + oct, d, 0.8, true); end = t + d;
    });
    this.voiceUntil = end + 0.1; this.busyUntil = end + 1.5;
    log(`sang back what it heard (${ns.length} notes${oct ? ', ' + (oct > 0 ? 'up ' : 'down ') + Math.abs(oct / 12) + ' octave' + (Math.abs(oct) > 12 ? 's' : '') : ''})`);
    return end;
  },
  stopSamples() {
    const t = this.ctx.currentTime;
    for (const n of this.sampleNodes) { try { n.stop(t + 0.05); } catch (e) {} }
    this.sampleNodes = []; this.playingSamples = 0;
  },
  hush(why) {
    const c = this.ctx, t = c.currentTime, g = this.bus.voice.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 0.06);
    for (const n of this.nodes) { try { n.stop(t + 0.07); } catch (e) {} }
    this.nodes = []; this.sounding = []; this.voiceUntil = t; this.busyUntil = t;
    g.setValueAtTime(0, t + 0.08); g.linearRampToValueAtTime(S.voiceVol, t + 0.25);
    log('stopped singing — ' + why);
  },

  voiceLevel() {
    if (!this.voiceAn) return 0; this.voiceAn.getFloatTimeDomainData(this.vbuf);
    let s = 0; for (const x of this.vbuf) s += x * x; return clamp(Math.sqrt(s / this.vbuf.length) * 9, 0, 1);
  },
  selfDuck() { return this.playingSamples > 0 || this.audition ? 0.4 : 1; },
  isSelf(hz, clar) {
    if (!hz || clar < 0.7 || !this.ctx) return false;
    const now = this.ctx.currentTime;
    if (this.sounding.length > 200) this.sounding = this.sounding.filter(s => s.t1 > now - 2);
    for (const s of this.sounding) {
      if (now < s.t0 - 0.03 || now > s.t1 + 0.5) continue;
      const r = hz / s.f; if (Math.abs(r - 1) < 0.035) return true;
      if (now <= s.t1 + 0.12) for (const k of [0.5, 2]) if (Math.abs(r / k - 1) < 0.035) return true;
    }
    return false;
  },
  startBed() {
    const c = this.ctx; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.4;
    const amp = c.createGain(); amp.gain.value = 0; lp.connect(amp); amp.connect(this.bus.bed);
    const lfo = c.createOscillator(); lfo.frequency.value = 0.031; const lg = c.createGain(); lg.gain.value = 300; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    const tl = c.createOscillator(); tl.frequency.value = 0.07; const tg = c.createGain(); tg.gain.value = 0.25; tl.connect(tg); tg.connect(amp.gain); tl.start();
    const voices = [];
    for (let i = 0; i < 5; i++) {
      const o = c.createOscillator(); o.type = i < 2 ? 'sine' : 'triangle'; o.detune.value = rand(-7, 7);
      const g = c.createGain(); g.gain.value = i < 2 ? 0.2 : 0.07; o.connect(g); g.connect(lp); o.start(); voices.push(o);
    }
    amp.gain.setTargetAtTime(0.75, c.currentTime, 4);
    this.bed = { voices, lp, amp }; this.bedChord();
  },
  bedChord() {
    clearTimeout(this.bedT);
    const key = A.key, sc = key.minor ? MIN : MAJ;
    const deg = pick(key.minor ? [0, 0, 5, 3, 6, 4, 2] : [0, 0, 3, 4, 5, 1, 2]);
    const tone = k => sc[(deg + k) % 7] + 12 * Math.floor((deg + k) / 7);
    const bass = 36 + key.root + sc[deg];
    const notes = [bass, bass + 7, ...[0, 2, 4].map(k => { let m = 60 + key.root + tone(k); while (m > 72) m -= 12; return m; })];
    const t = this.ctx.currentTime;
    this.bed.voices.forEach((o, i) => o.frequency.setTargetAtTime(mtof(notes[i]), t, 3.5));
    this.bedT = setTimeout(() => this.bedChord(), rand(18, 42) * 1000);
  },
  activity() {
    let a = 1; const f = A.faces || 0;
    if (S.presenceMode === 'watched') a = f > 0 ? 1 : 0.15; else if (S.presenceMode === 'alone') a = f > 0 ? 0.25 : 1;
    return a * (1 + V.excite * 0.6);
  },
  // each timer waits out its gap, then waits for a free, quiet moment before acting
  schedulePhrase() {
    clearTimeout(this.phT);
    const gap = lerp(16, 3, clamp(S.density * this.activity(), 0, 1)) * rand(0.6, 1.4);
    const attempt = () => {
      if (!this.canPlay() || this.pendingAnswer) { this.phT = setTimeout(attempt, 300); return; }
      this.playPhrase(); this.schedulePhrase();
    };
    this.phT = setTimeout(attempt, gap * 1000);
  },
  scheduleSample() {
    clearTimeout(this.smT);
    const gap = lerp(26, 4, clamp(S.density * this.activity(), 0, 1)) * rand(0.6, 1.5);
    const attempt = () => {
      if (!SAMPLES.length) { this.scheduleSample(); return; }
      if (!this.canPlay() || this.pendingAnswer) { this.smT = setTimeout(attempt, 400); return; }
      this.playSample(); this.scheduleSample();
    };
    this.smT = setTimeout(attempt, gap * 1000);
  },
  playPhrase() {
    const ms = ST.motifs;
    if (!ms.length) { this.sing(this.babble(plasticity())); return; }
    const m = pickWeighted(ms, x => x.w);
    const beat = clamp(m.tempo * 0.75, 0.09, 0.25);
    let toks = null;
    if (ms.length >= 2 && Math.random() < 0.35) {
      // a recombined phrase, accepted only if it resolves onto a stable degree of the key
      for (let k = 0; k < 6 && !toks; k++) { const g = this.markovGen(); if (g.length >= 3 && this.resolves(g)) toks = g; }
    }
    if (!toks) { toks = m.toks; m.sung = (m.sung || 0) + 1; }
    this.sing(this.realise(toks, beat));
  },
  resolves(toks) {
    const n = this.realise(toks, 0.15); const last = n[n.length - 1].m; const sc = A.key.minor ? MIN : MAJ;
    const deg = ((last - A.key.root) % 12 + 12) % 12; return [0, sc[2], 7].includes(deg);
  },
  answer(m) { if (!m) return; m.sung = (m.sung || 0) + 1; this.sing(this.realise(m.toks, clamp(m.tempo * 0.75, 0.09, 0.3))); },
  sing(notes) {
    const c = this.ctx; let t = c.currentTime + 0.25;
    notes.forEach((n, i) => { const last = i === notes.length - 1; this.chirp(t, n.m, last ? Math.max(n.d, 0.22) : n.d, n.v); t += n.ioi; });
    const end = t + 0.3;
    this.voiceUntil = end; this.busyUntil = end + 1.2;
  },
  realise(toks, beat) {
    let rel = 0; const rels = toks.map(tk => (rel += tk.iv));
    const lo = Math.min(...rels), hi = Math.max(...rels);
    let base = 72 + A.key.root + keyFit(rels, toks.map(t => t.du), A.key);
    while (base + (lo + hi) / 2 < 80) base += 12; while (base + (lo + hi) / 2 > 92) base -= 12;
    while (base + hi > 100) base -= 12; while (base + lo < 64) base += 12;
    return toks.map((tk, i) => { const ioi = tk.du * beat; return { m: base + rels[i], ioi, d: Math.max(0.05, ioi * 0.85), v: rand(0.5, 0.9) }; });
  },
  babble(p) {
    const n = 3 + Math.floor(Math.random() * 7); let m = rand(74, 92); const out = [];
    for (let i = 0; i < n; i++) {
      m += rand(-7, 7) * (0.5 + p); m = clamp(m, 68, 100);
      const pm = Math.random() < 1 - p ? snapTo(Math.round(m), A.key) : m;
      const ioi = rand(0.05, 0.2); out.push({ m: pm, ioi, d: ioi * rand(0.5, 0.95), v: rand(0.3, 0.7) });
    }
    return out;
  },
  chirp(t, m, d, v, exact) {
    const c = this.ctx, f = mtof(m);
    const o = c.createOscillator(), o2 = c.createOscillator(), mod = c.createOscillator();
    const glideIn = exact ? 0.97 : rand(0.86, 0.95), flick = exact ? 1.0 : rand(1.0, 1.06);
    for (const [osc, k] of [[o, 1], [o2, 2]]) {
      osc.frequency.setValueAtTime(f * k * glideIn, t);
      osc.frequency.exponentialRampToValueAtTime(f * k, t + Math.min(0.03, d * 0.3));
      osc.frequency.setValueAtTime(f * k, t + d * 0.7);
      osc.frequency.exponentialRampToValueAtTime(f * k * flick, t + d);
    }
    mod.frequency.value = exact ? rand(5, 7) : rand(18, 45); const mg = c.createGain(); mg.gain.value = f * (exact ? 0.006 : rand(0.006, 0.02)); mod.connect(mg); mg.connect(o.frequency);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 0.3, t + 0.008);
    g.gain.exponentialRampToValueAtTime(v * 0.18, t + d * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.05);
    const g2 = c.createGain(); g2.gain.value = f < 700 ? 0.35 : 0.12; o2.connect(g2); g2.connect(g); o.connect(g);
    if (exact) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 0.3, t + 0.015); g.gain.setValueAtTime(v * 0.26, t + Math.max(0.02, d * 0.85)); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.06); }
    const pan = c.createStereoPanner(); pan.pan.value = rand(-0.3, 0.3); g.connect(pan); pan.connect(this.bus.voice);
    const end = t + d + 0.08; for (const x of [o, o2, mod]) { x.start(t); x.stop(end); }
    this.nodes.push(o, o2, mod); if (this.nodes.length > 300) this.nodes.splice(0, 150);
    this.sounding.push({ f, t0: t, t1: t + d });
    V.noteOut((t - c.currentTime) * 1000);
  },
  buildMarkov() {
    const T = new Map(); const add = (ctx, k, w) => { if (!T.has(ctx)) T.set(ctx, new Map()); const m = T.get(ctx); m.set(k, (m.get(k) || 0) + w); };
    for (const m of ST.motifs) {
      const ks = m.toks.map(tk => tk.iv + ':' + tk.du);
      for (let i = 0; i <= ks.length; i++) {
        const k = i < ks.length ? ks[i] : '$';
        add((ks[i - 2] || '^') + '|' + (ks[i - 1] || '^'), k, m.w);
        add('*|' + (ks[i - 1] || '^'), k, m.w);
      }
    }
    this.markov = T; this.markovDirty = false;
  },
  markovGen() {
    if (this.markovDirty || !this.markov) this.buildMarkov();
    const T = this.markov, out = []; let a = '^', b = '^'; const maxLen = 4 + Math.floor(Math.random() * 7);
    for (let i = 0; i < maxLen * 2 && out.length < maxLen; i++) {
      const opts = T.get(a + '|' + b) || T.get('*|' + b); if (!opts) break;
      const k = pickWeighted([...opts.entries()], e => e[1])[0];
      if (k === '$') { if (out.length >= 3) break; else continue; }
      out.push(k); a = b; b = k;
    }
    return out.map((k, i) => { const [iv, du] = k.split(':').map(Number); return { iv: i ? iv : 0, du }; });
  },
  sampleDone() { if (this.sampleNodes.length > 400) this.sampleNodes.splice(0, 200); this.playingSamples = Math.max(0, this.playingSamples - 1); if (!this.playingSamples) { this.busyUntil = Math.max(this.busyUntil, this.ctx.currentTime + 1.2); } },
  playSample() {
    const now = Date.now();
    const s = pickWeighted(SAMPLES, x => smeta(x.id).w * (now - x.t < 6e5 ? 2.5 : 1));
    if (s.speech || Math.random() < 0.6) this.grains(s); else this.parrot(s);
    V.sampleOut();
  },
  grains(s) {
    const c = this.ctx, buf = s.buffer; const total = rand(2, 5); const n = Math.floor(total * rand(8, 16)); const t0 = c.currentTime + 0.05;
    const shift = s.speech ? 0 : pick([-12, -5, 0, 0, 7, 12]);
    this.playingSamples++; setTimeout(() => this.sampleDone(), (total + 0.8) * 1000);
    for (let i = 0; i < n; i++) {
      const t = t0 + (i / n) * total + rand(-0.04, 0.04);
      const gl = s.speech ? rand(0.04, 0.09) : rand(0.08, 0.25);
      const rate = Math.pow(2, (shift + (s.speech ? rand(-5, 5) : 0)) / 12);
      const off = rand(0, Math.max(0, buf.duration - gl * rate));
      const src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
      const g = c.createGain(); const lvl = rand(0.3, 0.7) * Math.sin(Math.PI * (i + 0.5) / n);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + gl / 2); g.gain.linearRampToValueAtTime(0, t + gl);
      const pan = c.createStereoPanner(); pan.pan.value = rand(-0.7, 0.7);
      src.connect(g); g.connect(pan); pan.connect(this.bus.samples); this.sampleNodes.push(src);
      src.start(t, off, gl * rate + 0.01);
    }
  },
  parrot(s, faithful) {
    const c = this.ctx, t = c.currentTime + 0.05; const rate = faithful ? 1 : Math.pow(2, pick([0, 0, -12, 7, -5]) / 12);
    const src = c.createBufferSource(); src.buffer = s.buffer; src.playbackRate.value = rate;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; const len = s.buffer.duration / rate;
    lp.frequency.setValueAtTime(400, t); lp.frequency.exponentialRampToValueAtTime(6000, t + len * 0.4); lp.frequency.exponentialRampToValueAtTime(700, t + len);
    const g = c.createGain(); g.gain.value = 0.75;
    src.connect(lp); lp.connect(g); g.connect(this.bus.samples); src.start(t); this.sampleNodes.push(src);
    this.playingSamples++; setTimeout(() => this.sampleDone(), (len + 0.8) * 1000);
  },
  playBuffer(buf, onEnd) {
    this.stopAudition();
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.connect(this.master);
    this.paused = true;
    src.onended = () => { if (this.audition === src) { this.audition = null; this.paused = false; if (onEnd) onEnd(); } };
    src.start(); this.audition = src;
  },
  stopAudition() { if (this.audition) { const a = this.audition; this.audition = null; try { a.stop(); } catch (e) {} this.paused = false; } }
};
function makeIR(c, sec) {
  const len = Math.floor(c.sampleRate * sec), buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch); let y = 0;
    for (let i = 0; i < len; i++) { const x = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); y += (x - y) * (0.25 + 0.5 * (1 - i / len)); d[i] = y; }
    for (let k = 0; k < 6; k++) { const p = Math.floor(rand(0.01, 0.08) * c.sampleRate); d[p] += rand(-0.6, 0.6); }
  }
  return buf;
}

/* ============================================================
   COMPOSITION — arrangement, rendering, export
   ============================================================ */
const DYN = { pp: 40, p: 55, mp: 68, mf: 80, f: 95, ff: 110 };
const noteName = (m, flats) => (flats ? FLATS : SHARPS)[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
function motifSnapshot(m) { return { id: m.id, toks: m.toks.map(t => ({ ...t })), first: m.first, tempo: m.tempo, gem: !!m.gem }; }
// every gem must be heard intact at least once: add a plain statement of any gem the arrangement left out
function ensureGems(arr, gemMotifs) {
  for (const g of gemMotifs) if (!arr.sections.some(s => s.motif === g.id && s.transform === 'none')) {
    const gem = ST.gems.find(x => GEM_BASE + x.id === g.id);
    arr.sections.splice(Math.min(arr.sections.length, 1 + Math.floor(Math.random() * arr.sections.length)), 0, { name: 'Gem: ' + (gem ? gem.name : g.id), motif: g.id, bars: 4, transpose: 0, transform: 'none', harmony: [A.key.minor ? 'i' : 'I'], dynamics: 'mp', texture: 'duet' });
  }
}
// ABC notation for a phrase: language models read melody far better as ABC than as loose note lists.
// L:1/32 makes every learned duration an integer (a relative duration of 1 is an eighth note).
function toABC(toks, first, tempo, title) {
  const flats = keyUsesFlats(A.key);
  const abcPitch = m => {
    const pc = ((m % 12) + 12) % 12, oct = Math.floor(m / 12) - 1;
    const nm = (flats ? ['C', '_D', 'D', '_E', 'E', 'F', '_G', 'G', '_A', 'A', '_B', 'B'] : ['C', '^C', 'D', '^D', 'E', 'F', '^F', 'G', '^G', 'A', '^A', 'B'])[pc];
    const acc = nm.length > 1 ? nm[0] : '=', letter = nm[nm.length - 1];
    let out = oct >= 5 ? letter.toLowerCase() : letter;
    if (oct > 5) out += "'".repeat(oct - 5); if (oct < 4) out += ','.repeat(4 - oct);
    return acc + out;
  };
  let p = first;
  const body = toks.map(t => abcPitch(p += t.iv) + Math.max(1, Math.round(t.du * 4))).join(' ');
  const bpm = Math.round(60 / Math.max(0.05, 2 * (tempo || 0.25)));
  return `X:1\nT:${title}\nM:none\nL:1/32\nQ:1/4=${bpm}\nK:C\n${body} |]`;
}
const effortOk = e => ['none', 'low', 'medium', 'high', 'xhigh', 'max'].includes(e) ? e : undefined;
// one call to whichever language model is configured; returns the reply text
// fetch with a time limit, so a model that never answers cannot leave the bird waiting for ever
async function fetchT(url, opts, ms = 180000) {
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ac.signal }); }
  catch (e) { if (e.name === 'AbortError') throw new Error(`no reply within ${Math.round(ms / 1000)} s`); throw e; }
  finally { clearTimeout(tm); }
}
async function llmCall(system, user, { model, effort, maxTokens = 8000 } = {}) {
  if (useServer()) {
    const res = await fetchT(S.serverUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ system, user, effort: effortOk(effort) }) });
    if (!res.ok) throw new Error('server composer ' + res.status + ' ' + (await res.text()).slice(0, 300));
    return (await res.json()).text || '';
  }
  if (S.provider === 'openai') {
    const body = { model: model || S.openaiModel, max_completion_tokens: maxTokens, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] };
    if (effortOk(effort)) body.reasoning_effort = effort;
    const res = await fetchT('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + llmKey() }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 300));
    const j = await res.json(); const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    if (!txt) throw new Error('empty reply (finish_reason: ' + (j.choices && j.choices[0] && j.choices[0].finish_reason) + ')');
    return txt;
  }
  const res = await fetchT('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': llmKey(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: model || S.model, max_tokens: Math.min(maxTokens, 4000), system, messages: [{ role: 'user', content: user }] })
  });
  if (!res.ok) throw new Error(res.status + ' ' + (await res.text()).slice(0, 300));
  const j = await res.json(); return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}
const parseJSON = txt => JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
const callHint = e => e instanceof TypeError ? ' (the browser hides the real reason: OpenAI and Anthropic send error replies without CORS headers, so a rejected key or unknown model shows up as a network/CORS error — check the browser network tab for the status code)' : '';

/* ---------------- gems: phrases memorable enough to keep forever, judged by a model ---------------- */
let judgingNow = false;
const GEM_BASE = 10000; // gems appear to the composer as motif ids GEM_BASE + gem id
const gemAsMotif = g => ({ id: GEM_BASE + g.id, toks: g.toks, first: g.first, tempo: g.tempo, gem: true });
// recur: how many times this phrase came back within one long listening. A theme is what music returns
// to, so a phrase that recurs gemRecur times is a gem whatever its musicality score says.
const pitchCount = toks => { let p = 0; const seen = new Set([0]); for (const t of toks.slice(1)) seen.add(p += t.iv); return seen.size; };
const recurs = c => S.gemRecur > 0 && (c.recur || 0) >= S.gemRecur && c.mus >= 0.45 && (!c.toks || pitchCount(c.toks) >= 3); // a held note re-struck is not a theme
function nominateGem(toks, first, tempo, mus, label, recur = 0) {
  if (!S.gemsOn || toks.length < 4 || (mus.score < S.gemNominate && !recurs({ recur, mus: mus.score, toks }))) return;
  const snap = { toks: toks.map(t => ({ ...t })), first, tempo, mus: mus.score, parts: mus.parts, label, t: Date.now(), recur };
  // already a gem? then it is simply heard again
  for (const g of ST.gems) if (align(g.toks, snap.toks).d < 0.12) { g.heard = (g.heard || 1) + Math.max(1, recur); g.last = Date.now(); saveState(); return; }
  for (const c of ST.gemCands) if (align(c.toks, snap.toks).d < 0.12) { c.heard = (c.heard || 1) + 1; c.recur = Math.max(c.recur || 0, recur); if (snap.mus > c.mus) Object.assign(c, snap, { heard: c.heard, recur: c.recur }); return; }
  snap.heard = Math.max(1, recur); ST.gemCands.push(snap);
  ST.gemCands.sort((a, b) => (recurs(b) - recurs(a)) || b.mus - a.mus); ST.gemCands.length = Math.min(ST.gemCands.length, 8);
  log(recurs(snap) ? `candidate gem noted: it came back ${recur} times — it will be kept` : `candidate gem noted (musicality ${mus.score.toFixed(2)}) — waiting for the judge`);
  saveState();
}
function mintGem(c, d, source) {
  if (ST.gems.length >= S.maxGems) { // make room: drop the least musical judged gem
    let wi = -1; ST.gems.forEach((g, i) => { if (wi < 0 || g.mus < ST.gems[wi].mus) wi = i; });
    if (wi >= 0 && ST.gems[wi].mus < c.mus) { log(`gem retired to make room: “${ST.gems[wi].name}”`); ST.gems.splice(wi, 1); } else return null;
  }
  const g = { id: ST.nextGem++, toks: c.toks, first: c.first, tempo: c.tempo, mus: c.mus, heard: c.heard || 1, born: c.t, minted: Date.now(), last: c.t,
    name: String(d.name || 'untitled gem').slice(0, 60), reason: String(d.reason || '').slice(0, 400), known: d.known ? String(d.known).slice(0, 120) : null, source };
  ST.gems.push(g); ST.learnRev++;
  log(`GEM minted: “${g.name}”${g.known ? ' (recognised: ' + g.known + ')' : ''} — ${g.reason}`, 'good');
  V.learn(); V.globeGlow = 1; V.learnBoost = 1.5;
  O.pendingAnswer = { ...gemAsMotif(g), sung: 0 }; // the bird sings its new gem
  return g;
}
async function judgeGems() {
  if (!ST.gemCands.length || judgingNow) return;
  judgingNow = true; ST.lastJudge = Date.now();
  const all = ST.gemCands.splice(0, ST.gemCands.length); saveState();
  // very musical phrases become gems whatever the judge thinks; the judge decides everything else
  const isForced = c => c.mus >= S.gemPush || recurs(c);
  const forced = all.filter(isForced), cands = all.filter(c => !isForced(c));
  const whyKept = c => recurs(c) ? `it came back ${c.recur} times in one listening` : `musicality ${c.mus.toFixed(2)}`;
  try {
    if (!(useServer() || llmKey())) {
      // no model available: only the clearly exceptional are kept, unnamed
      for (const c of forced) if (ST.gems.length < S.maxGems) mintGem(c, { name: 'unjudged gem', reason: `${whyKept(c)} (no judge model configured)` }, recurs(c) ? 'recurrence' : 'musicality');
      return;
    }
    const system = `You are the composing mind of a mechanical songbird in a gallery, modelled on Paul Klee's Twittering Machine. The bird learns melodies from its visitors, but its memory slowly hardens; only phrases you judge to be GEMS are kept forever, exactly as first heard, and quoted in every composition.
Your task now is to judge new candidate phrases. A gem is a melody memorable enough that a listener would carry it away and hum it later: a hook, a shapely line with a satisfying ending, something with character. The existing gems are shown so you know what the bird already keeps; judge each candidate on its own merits, not by its resemblance to them.
Judge from the notes alone. Accept only what you genuinely find memorable.${S.judgeBlind ? '' : ' Each candidate also carries a musicality score (0-1) from simple measures of tonality, cadence, contour, rhythm and repetition; treat it as a hint, not a verdict.'}
Some phrases arrive already accepted ("accepted"): they have been made gems automatically, either because they are exceptionally shapely or because they kept coming back in the music the bird heard (a theme, a refrain). Do not judge them; give each a name and a one-sentence reason why it works, as you would for a gem you accepted.
If you recognise a candidate as a known melody (a song, an aria, a theme, a jingle), say which in "known". ${S.allowKnownGems ? 'Known melodies may become gems: the bird has learned them from its visitors all the same.' : 'Known melodies must NOT become gems; only melodies that do not belong to an existing work count.'}
The collection holds at most ${S.maxGems} gems. If it is full and a candidate is better than an existing gem, you may list existing gem ids in "demote" to make room.
Respond with JSON only: {"decisions":[{"candidate":string,"verdict":"gem"|"not","name":string (a short evocative title for a gem),"reason":string (one sentence of musical reasoning),"known":string|null}],"named":[{"accepted":string,"name":string,"reason":string,"known":string|null}],"demote":[integer],"thought":string (if any gem was accepted or named, one sentence in the bird's own voice about it, shown to visitors; else "")}` + (S.canon.trim() ? "\n\nThe bird's canon and disposition:\n" + S.canon.trim() : '');
    const data = {
      gems: ST.gems.map(g => ({ id: g.id, name: g.name, abc: toABC(g.toks, g.first, g.tempo, g.name), timesHeard: g.heard || 1 })),
      accepted: forced.map((c, i) => ({ accepted: 'a' + (i + 1), abc: toABC(c.toks, c.first, c.tempo, 'accepted ' + (i + 1)), timesHeard: c.heard || 1 })),
      candidates: cands.map((c, i) => ({ candidate: 'c' + (i + 1), abc: toABC(c.toks, c.first, c.tempo, 'candidate ' + (i + 1)),
        ...(S.judgeBlind ? {} : { musicality: +c.mus.toFixed(2), breakdown: Object.fromEntries(Object.entries(c.parts || {}).map(([k, v]) => [k, +v.toFixed(2)])) }),
        timesHeard: c.heard || 1, heardAs: c.label || null, heardAt: new Date(c.t).toISOString() })),
      roomKey: keyName(A.key), plasticity: +plasticity().toFixed(3)
    };
    const reply = parseJSON(await llmCall(system, 'Candidates and current gems (reply with the JSON object only):\n' + JSON.stringify(data, null, 1), { model: S.judgeModel.trim() || undefined, effort: S.judgeEffort, maxTokens: 16000 }));
    for (const id of (reply.demote || [])) { const i = ST.gems.findIndex(g => g.id === +id); if (i >= 0) { log(`gem demoted: “${ST.gems[i].name}”`); ST.gemLog.push({ t: Date.now(), name: ST.gems[i].name, verdict: 'demoted' }); ST.gems.splice(i, 1); } }
    let minted = 0;
    const judgeName = S.provider === 'openai' && !useServer() ? (S.judgeModel.trim() || S.openaiModel) : 'judge';
    forced.forEach((c, i) => {
      const n = (reply.named || []).find(x => parseInt(String(x.accepted).replace(/\D/g, ''), 10) === i + 1) || {};
      { if (mintGem(c, { name: n.name || 'untitled gem', reason: (n.reason ? n.reason + ' ' : '') + `(kept because ${whyKept(c)})`, known: n.known }, recurs(c) ? 'recurrence' : 'musicality')) minted++; }
      ST.gemLog.push({ t: Date.now(), verdict: 'forced', name: n.name || null, reason: n.reason || '', known: n.known || null, mus: c.mus });
    });
    (reply.decisions || []).forEach(d => {
      const i = parseInt(String(d.candidate).replace(/\D/g, ''), 10) - 1; const c = cands[i]; if (!c) return;
      if (d.verdict === 'gem' && (S.allowKnownGems || !d.known)) { if (mintGem(c, d, judgeName)) minted++; }
      else { log(`not a gem (musicality ${c.mus.toFixed(2)}): ${String(d.reason || '').slice(0, 200)}${d.known ? ' — recognised as ' + d.known : ''}`); }
      ST.gemLog.push({ t: Date.now(), verdict: d.verdict, name: d.name || null, reason: d.reason || '', known: d.known || null, mus: c.mus });
    });
    if (ST.gemLog.length > 200) ST.gemLog.splice(0, ST.gemLog.length - 200);
    if (minted && reply.thought) V.think(String(reply.thought).slice(0, 300));
  } catch (e) {
    // the judge was unreachable: forced gems are kept unnamed, the rest wait for next time
    for (const c of forced) mintGem(c, { name: 'unnamed gem', reason: `kept because ${whyKept(c)} (the judge could not be reached)` }, recurs(c) ? 'recurrence' : 'musicality');
    ST.gemCands.push(...cands); ST.gemCands.length = Math.min(ST.gemCands.length, 8);
    log('gem judgement failed: ' + e.message + callHint(e), 'err');
  } finally { judgingNow = false; saveState(); P.gemsDirty = true; }
}

async function arrange() {
  if (ST.motifs.length < 1) { log('nothing learned yet — no composition to arrange', 'err'); return; }
  ST.lastArrange = Date.now(); saveState();
  const top = [...ST.motifs].sort((a, b) => b.w - a.w).slice(0, 12);
  const gemMotifs = ST.gems.map(gemAsMotif);
  ST.arrangedRev = ST.learnRev;
  const prev = ST.comp.versions[ST.comp.versions.length - 1];
  let arr = null, source = 'rule-based';
  if (S.composers === 'score') { ST.lastArrange = Date.now(); await arrangeScore(top, gemMotifs); return; }
  if (useServer() || llmKey()) {
    try { setStatus('api', 'arranging…'); arr = await llmArrange(top, prev, gemMotifs); source = useServer() ? 'server composer' : llmModel(); setStatus('api', keyStatus() + ' · last call ok'); }
    catch (e) { setStatus('api', 'error'); log('arrangement call failed: ' + e.message + callHint(e) + ' — using rule-based arranger', 'err'); }
  }
  if (!arr) arr = fallbackArrange(top, gemMotifs);
  ensureGems(arr, gemMotifs);
  const ver = { t: Date.now(), arr, key: { ...A.key }, motifs: [...top, ...gemMotifs].map(motifSnapshot), source, plasticity: plasticity() };
  ST.comp.versions.push(ver); if (ST.comp.versions.length > 200) ST.comp.versions.shift();
  saveState(); P.compDirty = true; P.selVer = ST.comp.versions.length - 1;
  log(`composition revised: “${arr.title}” (${arr.sections.length} sections, ${source})`, 'good');
  if (arr.thought) V.think(arr.thought);
  if (S.composers !== 'plan') await arrangeScore(top, gemMotifs);
}
async function arrangeScore(top, gemMotifs) {
  if (!(useServer() || llmKey())) { log('the score composer needs a model — skipped'); return; }
  try {
    setStatus('api', 'writing score…');
    const sc = await composeScore(top, gemMotifs);
    const sources = {}; for (const g of gemMotifs) sources['g' + (g.id - GEM_BASE)] = g; for (const m of top) sources['p' + m.id] = m;
    const report = checkDerivation(sc.parsed, sc.derivation, sources);
    report.problems = sc.problems; report.revised = sc.revised; report.seconds = Math.round(sc.parsed.seconds); report.barCheck = sc.parsed.barCheck;
    const ver = { kind: 'score', t: Date.now(), arr: { title: sc.title, tempo: sc.parsed.tempo, sections: [], thought: sc.thought, rationale: sc.rationale }, abc: sc.abc, derivation: sc.derivation, report, key: sc.parsed.key, source: useServer() ? 'server composer' : (scoreModelName() || llmModel()), plasticity: plasticity() };
    ST.comp.versions.push(ver); if (ST.comp.versions.length > 200) ST.comp.versions.shift();
    saveState(); P.compDirty = true; P.selVer = ST.comp.versions.length - 1;
    setStatus('api', keyStatus() + ' · last call ok');
    const missing = report.gems.filter(g => g.status === 'missing').length;
    log(`score written: “${sc.title}” (${sc.parsed.mel.length} melody notes, ${report.derivedPct}% traceable to visitors' material${missing ? `, ${missing} gem(s) not quoted` : ''})`, 'good');
    if (sc.thought) setTimeout(() => V.think(sc.thought), 30000);
  } catch (e) { setStatus('api', 'error'); log('score composer failed: ' + e.message + callHint(e), 'err'); }
}
async function llmArrange(top, prev, gemMotifs = []) {
  const flats = keyUsesFlats(A.key);
  const system = `You are the composing mind of a mechanical songbird in a gallery, modelled on Paul Klee's Twittering Machine. The bird learns short melodic phrases by listening to the people who visit it, and blends them into its own repertoire; its plasticity declines over the exhibition until its song crystallises.
Each time you are called you revise ONE ongoing composition built only from phrases in the current repertoire and the bird's gems. You are shown the outline of the previous version as memory, not as a template: develop it or depart from it as the music needs. Heavily reinforced phrases are the ones visitors returned to most.
GEMS are phrases judged memorable and kept exactly as first heard. Every gem MUST appear at least once with transform "none" and transpose 0, so listeners can recognise it, before or after any development of it. A gem is used like any phrase, by giving its id as "motif". Phrases are given in ABC notation.
Respond with JSON only, no other text, matching exactly:
{"title":string,"tempo":integer 40-160,"sections":[{"name":string,"motif":integer (a repertoire id),"bars":integer 2-16,"transpose":integer -12..12,"transform":"none"|"inversion"|"retrograde"|"augmentation"|"diminution","harmony":[roman numerals relative to the key, e.g. "i","iv","VI","V"],"dynamics":"pp"|"p"|"mp"|"mf"|"f"|"ff","texture":"solo"|"duet"|"tutti"}],"thought":string,"rationale":string}
"thought" is one or two sentences in the bird's own voice, shown to visitors on the painting. "rationale" is brief compositional reasoning for the artist. Aim for 5-12 sections and 3-8 minutes in total.` + (S.canon.trim() ? '\n\nThe bird\'s canon and disposition:\n' + S.canon.trim() : '');
  const data = {
    key: keyName(A.key), plasticity: +plasticity().toFixed(3), exhibitionDay: +runDaysElapsed().toFixed(2),
    soundsNoticed: ST.heard, samplesKept: SAMPLES.length,
    sampleLabels: SAMPLES.reduce((o, s) => { const k = s.label || 'unlabelled'; o[k] = (o[k] || 0) + 1; return o; }, {}),
    gems: gemMotifs.map(g => { const gem = ST.gems.find(x => GEM_BASE + x.id === g.id); return { id: g.id, name: gem.name, abc: toABC(g.toks, g.first, g.tempo, gem.name), whyGem: gem.reason, known: gem.known }; }),
    repertoire: top.map(m => { let p = m.first; return { id: m.id, abc: toABC(m.toks, m.first, m.tempo, 'phrase ' + m.id), notes: m.toks.map(t => noteName(p += t.iv, flats)).join(' '), weight: +m.w.toFixed(2), musicality: m.mus != null ? +m.mus.toFixed(2) : null, timesHeard: m.hits, timesSung: m.sung || 0, firstHeard: new Date(m.born).toISOString(), lastHeard: new Date(m.last).toISOString(), heardAs: m.label || null }; }),
    previous: prev ? { title: prev.arr.title, tempo: prev.arr.tempo, sections: prev.arr.sections } : null
  };
  const user = 'Current state of the bird (reply with the JSON object only):\n' + JSON.stringify(data, null, 1);
  const parsed = parseJSON(await llmCall(system, user, { effort: S.composerEffort }));
  return sanitiseArr(parsed, [...top, ...gemMotifs]);
}
function sanitiseArr(a, top) {
  const ids = new Set(top.map(m => m.id));
  const sections = (a.sections || []).filter(s => ids.has(+s.motif)).slice(0, 24).map(s => ({
    name: String(s.name || 'section').slice(0, 40), motif: +s.motif, bars: clamp(Math.round(+s.bars || 4), 1, 32),
    transpose: clamp(Math.round(+s.transpose || 0), -12, 12),
    transform: ['none', 'inversion', 'retrograde', 'augmentation', 'diminution'].includes(s.transform) ? s.transform : 'none',
    harmony: Array.isArray(s.harmony) && s.harmony.length ? s.harmony.map(String).slice(0, 16) : [A.key.minor ? 'i' : 'I'],
    dynamics: DYN[s.dynamics] ? s.dynamics : 'mf', texture: ['solo', 'duet', 'tutti'].includes(s.texture) ? s.texture : 'tutti'
  }));
  if (!sections.length) throw new Error('arrangement had no usable sections');
  return { title: String(a.title || 'Untitled song').slice(0, 80), tempo: clamp(Math.round(+a.tempo || 72), 40, 160), sections, thought: String(a.thought || '').slice(0, 300), rationale: String(a.rationale || '').slice(0, 1500) };
}
function fallbackArrange(top, gemMotifs = []) {
  const [a, b, c] = [top[0], top[1] || top[0], top[2] || top[1] || top[0]]; const mi = A.key.minor;
  const H = mi ? { a: ['i', 'iv', 'i', 'V'], b: ['VI', 'III', 'VII', 'i'], c: ['iv', 'VI', 'V', 'V'] } : { a: ['I', 'IV', 'I', 'V'], b: ['vi', 'IV', 'ii', 'V'], c: ['IV', 'I', 'V', 'V'] };
  const day = Math.floor(runDaysElapsed()) + 1;
  return {
    title: `Song of the room, day ${day}`, tempo: 72, thought: '', rationale: 'Rule-based arrangement: the strongest phrase frames the piece, the next two supply contrast.',
    sections: [
      { name: 'Subsong', motif: a.id, bars: 4, transpose: 0, transform: 'augmentation', harmony: H.a, dynamics: 'pp', texture: 'solo' },
      { name: 'First call', motif: a.id, bars: 8, transpose: 0, transform: 'none', harmony: H.a, dynamics: 'mp', texture: 'duet' },
      { name: 'Second voice', motif: b.id, bars: 8, transpose: 0, transform: 'none', harmony: H.b, dynamics: 'mf', texture: 'tutti' },
      { name: 'Mirror', motif: a.id, bars: 8, transpose: 0, transform: 'inversion', harmony: H.c, dynamics: 'mf', texture: 'tutti' },
      { name: 'Borrowed song', motif: c.id, bars: 8, transpose: 5, transform: 'retrograde', harmony: H.b, dynamics: 'f', texture: 'tutti' },
      { name: 'Return', motif: a.id, bars: 8, transpose: 0, transform: 'none', harmony: H.a, dynamics: 'mp', texture: 'duet' },
      ...gemMotifs.map(g => ({ name: 'Gem: ' + (ST.gems.find(x => GEM_BASE + x.id === g.id) || {}).name, motif: g.id, bars: 4, transpose: 0, transform: 'none', harmony: H.a, dynamics: 'mf', texture: 'duet' })),
      { name: 'Crystallised', motif: a.id, bars: 4, transpose: 0, transform: 'augmentation', harmony: [mi ? 'i' : 'I'], dynamics: 'pp', texture: 'solo' }
    ]
  };
}
/* ---------------- the score composer: the model writes the music itself ---------------- */
const scoreModelName = () => S.provider === 'openai' ? (S.scoreModel.trim() || undefined) : undefined;
function gemProblems(parsed, sources) {
  const rep = checkDerivation(parsed, [], sources);
  return rep.gems.filter(g => g.status === 'missing' || g.status === 'pitches only').map(g => {
    const gem = ST.gems.find(x => 'g' + x.id === g.id), nm = gem ? ` (“${gem.name}”)` : '';
    return g.status === 'missing' ? `gem ${g.id}${nm} is not quoted: its pitches never appear in order as one unbroken run of notes`
      : `gem ${g.id}${nm} has its pitches but not its rhythm: keep its durations in proportion, rounded no further than the nearest sixteenth`;
  });
}
async function composeScore(top, gemMotifs) {
  const sources = {}; for (const g of gemMotifs) sources['g' + (g.id - GEM_BASE)] = g; for (const m of top) sources['p' + m.id] = m;
  const allProblems = p => p.mel.length >= 8 ? scoreProblems(p).concat(gemProblems(p, sources)) : scoreProblems(p);
  const prevScore = [...ST.comp.versions].reverse().find(v => v.kind === 'score');
  const sys = `You are the composing mind of a mechanical songbird in a gallery, modelled on Paul Klee's Twittering Machine. Visitors teach the bird melodies by singing, whistling or playing simple instruments into a microphone; it keeps them as phrases, and its most memorable ones as GEMS, kept exactly as first heard.
Write the bird's composition yourself, as a complete score, built from what the visitors taught it. The piece grows over the exhibition, and you are told the title and outline of your last version so you know where it has been. Treat that as memory, not as a draft: develop it, transform it or leave it behind entirely, as the music and the new material demand.
The material is given in ABC notation with ids: gems "g1", "g2"…, phrases "p12"… Develop it as a composer would: quote, answer, invert, reverse, fragment, sequence, augment, combine, reharmonise. You may write connecting material of your own, but the piece should be audibly made from what visitors gave. Every gem MUST appear at least once quoted: all its pitches, in order, as one unbroken run of notes, with its rhythm recognisably kept. Notate that rhythm sensibly at your own tempo: round durations to the nearest sixteenth or triplet. These are records of untrained singing, so the shortest notes are often slides or wobbles, and you may round them up; you do not need to slow a gem down to make it writable.
HOW THE MATERIAL IS WRITTEN: each phrase and gem is given as a raw record of what was heard, not as a score: L:1/32, no metre (M:none), no bar lines, durations in 32nd-note units, and a Q: giving the speed it was performed at. Do not copy that format. Choose a real metre and tempo for your piece, renotate the material within it (scaling and rounding durations as needed), and make every bar add up exactly to the metre (a pickup first bar is fine).
Write in plain ABC 2.1 with these rules: header lines X:1, T:, M: (e.g. 4/4, 3/4, 6/8), L:1/8, Q:1/4=<bpm> (one tempo for the whole piece), K: (e.g. Am, D, Bb, Edor); then two voices: "V:1 name=Bird" (the melody: single notes only, chord symbols in double quotes such as "Am" or "G7" placed before notes to give the harmony, dynamics as !pp! !p! !mp! !mf! !f! !ff!) and "V:2 name=Bass clef=bass" (single notes). Write each voice's music in full under its V: line; bar lines with |, end with |]. No repeat signs, no grace notes, no ornaments, no inline field changes; triplets as (3abc and ties with - are allowed. The piece should last between two and five minutes at your tempo.
Respond with JSON only: {"title":string,"abc":string (the complete ABC, newlines as \n),"derivation":[{"bars":"1-4","source":"g1"|"p12"|"own","treatment":"quote"|"answer"|"inversion"|"retrograde"|"fragment"|"sequence"|"augmentation"|"diminution"|"combination"|"free","note":string}],"thought":string (one or two sentences in the bird's own voice, shown to visitors),"rationale":string (brief, for the artist)}. The derivation covers the melody from first bar to last.` + (S.canon.trim() ? "\n\nThe bird's canon and disposition:\n" + S.canon.trim() : '');
  const data = {
    roomKey: keyName(A.key), plasticity: +plasticity().toFixed(3), exhibitionDay: +runDaysElapsed().toFixed(2), soundsNoticed: ST.heard,
    gems: gemMotifs.map(g => { const gem = ST.gems.find(x => GEM_BASE + x.id === g.id); return { id: 'g' + gem.id, name: gem.name, abc: toABC(g.toks, g.first, g.tempo, gem.name), whyGem: gem.reason, known: gem.known }; }),
    phrases: top.map(m => ({ id: 'p' + m.id, abc: toABC(m.toks, m.first, m.tempo, 'phrase ' + m.id), weight: +m.w.toFixed(2), timesHeard: m.hits, heardAs: m.label || null })),
    previousScore: prevScore ? { title: prevScore.arr.title, outline: (prevScore.derivation || []).map(d => ({ bars: d.bars, source: d.source, treatment: d.treatment })) } : null
  };
  const userMsg = 'The bird\'s material (reply with the JSON object only):\n' + JSON.stringify(data, null, 1);
  let reply = parseJSON(await llmCall(sys, userMsg, { model: scoreModelName(), effort: S.scoreEffort, maxTokens: 24000 }));
  let abc = String(reply.abc || ''), parsed = parseABC(abc), problems = allProblems(parsed), revised = false;
  if (problems.length) {
    // one chance to correct it, told exactly what was wrong
    log('score needs revising: ' + problems.join('; '));
    const fix = userMsg + '\n\nA score you just wrote from this material was rejected for these reasons:\n- ' + problems.join('\n- ') + '\nWrite a new, complete score (and derivation) that does not have these problems.';
    try {
      const r2 = parseJSON(await llmCall(sys, fix, { model: scoreModelName(), effort: S.scoreEffort, maxTokens: 24000 }));
      const abc2 = String(r2.abc || ''), p2 = parseABC(abc2), pr2 = allProblems(p2);
      if (p2.mel.length >= 8 && pr2.length <= problems.length) { reply = r2; abc = abc2; parsed = p2; problems = pr2; revised = true; }
    } catch (e) { log('score revision failed: ' + e.message); }
  }
  if (parsed.mel.length < 8) throw new Error('the score had too few readable melody notes');
  return { abc, parsed, problems, revised, title: String(reply.title || parsed.title || 'Untitled score').slice(0, 80), derivation: Array.isArray(reply.derivation) ? reply.derivation.slice(0, 60) : [], thought: String(reply.thought || '').slice(0, 300), rationale: String(reply.rationale || '').slice(0, 1500) };
}
// Read the ABC subset the score composer is asked to write. Returns melody, bass and chord-symbol events in
// quarter-note beats, plus key, metre and tempo.
function parseABC(abc) {
  const out = { title: '', key: { root: 0, minor: false }, timeSig: { n: 4, d: 4 }, tempo: 90, voices: {}, order: [] };
  let L = 1 / 8, sig = {}, vid = '1';
  const voice = id => { if (!out.voices[id]) { out.voices[id] = { id, name: '', notes: [], chords: [], t: 0, bar: 1, barStart: 0, barLens: [], acc: {}, vel: 80, lastNote: null, tie: false, tuplet: 0, tupletN: 0, broken: 0 }; out.order.push(id); } return out.voices[id]; };
  const MODES = { '': 0, maj: 0, ion: 0, m: 9, min: 9, aeo: 9, dor: 2, phr: 4, lyd: 5, mix: 7, loc: 11 };
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const setKey = k => {
    sig = {}; const m = String(k).trim().match(/^([A-Ga-g])([#b]?)\s*([A-Za-z]*)/); if (!m) return;
    const tonic = (PC[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    const mode = (m[3] || '').toLowerCase().slice(0, 3); const off = MODES[mode] != null ? MODES[mode] : (mode === 'm' ? 9 : 0);
    const majRoot = (tonic - off + 12) % 12;
    const fifths = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 }[majRoot];
    if (fifths > 0) 'FCGDAEB'.slice(0, fifths).split('').forEach(l => sig[l] = 1);
    if (fifths < 0) 'BEADGCF'.slice(0, -fifths).split('').forEach(l => sig[l] = -1);
    out.key = { root: tonic, minor: [9, 2, 4, 11].includes(off) };
  };
  const field = (k, v) => {
    if (k === 'T' && !out.title) out.title = v.trim();
    else if (k === 'M') { const m = v.trim().match(/^(\d+)\/(\d+)/); out.timeSig = m ? { n: +m[1], d: +m[2] } : (v.trim() === 'C|' ? { n: 2, d: 2 } : { n: 4, d: 4 }); }
    else if (k === 'L') { const m = v.trim().match(/^(\d+)\/(\d+)/); if (m) L = +m[1] / +m[2]; }
    else if (k === 'Q') { const m = v.match(/(\d+)\/(\d+)\s*=\s*(\d+)/) || v.match(/^\s*(\d+)\s*$/); if (m) out.tempo = m[3] ? Math.round(+m[3] * (+m[1] / +m[2]) * 4) : +m[1]; }
    else if (k === 'K') setKey(v);
    else if (k === 'V') { const m = v.trim().match(/^(\S+)(.*)$/); vid = m ? m[1] : '1'; const vo = voice(vid); const nm = (m && m[2] || '').match(/name\s*=\s*"?([^"\s]+)/); if (nm) vo.name = nm[1]; if (/clef\s*=\s*bass/.test(v)) vo.bassClef = true; }
  };
  const parseLen = (str, i) => { // returns [multiplier, newIndex]
    let num = '', den = 1, j = i; while (/\d/.test(str[j] || '')) num += str[j++];
    let mult = num ? +num : 1;
    if (str[j] === '/') { let slashes = 0; while (str[j] === '/') { slashes++; j++; } let d = ''; while (/\d/.test(str[j] || '')) d += str[j++]; den = d ? +d : Math.pow(2, slashes); }
    return [mult / den, j];
  };
  for (let raw of abc.split(/\r?\n/)) {
    const line = raw.replace(/%.*$/, '');
    const hf = line.match(/^([A-Za-z]):(.*)$/);
    if (hf) { field(hf[1], hf[2]); continue; }
    const v = voice(vid); let i = 0;
    while (i < line.length) {
      const c = line[i];
      if (c === '"') { const j = line.indexOf('"', i + 1); const txt = j > i ? line.slice(i + 1, j) : ''; if (/^[A-G]/.test(txt)) v.chords.push({ t: v.t, sym: txt }); i = j > i ? j + 1 : line.length; continue; }
      if (c === '!') { const j = line.indexOf('!', i + 1); const d = line.slice(i + 1, j); const vel = { ppp: 30, pp: 40, p: 55, mp: 68, mf: 80, f: 95, ff: 110, fff: 120 }[d]; if (vel) v.vel = vel; i = j > i ? j + 1 : line.length; continue; }
      if (c === '[' && /^[A-Za-z]:/.test(line.slice(i + 1, i + 3))) { const j = line.indexOf(']', i); field(line[i + 1], line.slice(i + 3, j)); i = j + 1; continue; }
      if (c === '|' || c === ':' || (c === '[' && line[i + 1] === '|')) { while ('|:]['.includes(line[i] || 'x') && i < line.length && !(line[i] === '[' && /[A-Za-z_^=]/.test(line[i + 1] || ''))) { if (line[i] === '|') { v.acc = {}; } i++; } if (v.t > v.barStart + 1e-6) { v.barLens.push(v.t - v.barStart); v.barStart = v.t; v.bar++; } continue; }
      if (c === '(' && /\d/.test(line[i + 1] || '')) { v.tuplet = +line[i + 1]; v.tupletN = v.tuplet; i += 2; continue; }
      if (c === '-') { v.tie = true; i++; continue; }
      if (c === '>' || c === '<') { v.broken = c === '>' ? 1 : -1; i++; continue; }
      if ('zxZ'.includes(c)) {
        const [mult, j] = parseLen(line, i + 1); const barLen = out.timeSig.n / out.timeSig.d;
        let dur = c === 'Z' ? mult * barLen * 4 : mult * L * 4; dur = applyMods(v, dur);
        v.t += dur; v.lastNote = null; i = j; continue;
      }
      const chordBr = c === '[';
      const m = line.slice(chordBr ? i + 1 : i).match(/^([_^=]{0,2})([A-Ga-g])([',]*)/);
      if (m) {
        // a note, or a bracketed chord of notes (all sounding, advancing by the first note's length)
        let j = i, notes = [], first = null;
        const readNote = k => {
          const mm = line.slice(k).match(/^([_^=]{0,2})([A-Ga-g])([',]*)/); if (!mm) return null;
          const letter = mm[2].toUpperCase(); let midi = 60 + PC[letter] + (mm[2] === mm[2].toLowerCase() ? 12 : 0);
          for (const ch of mm[3]) midi += ch === "'" ? 12 : -12;
          const keyId = mm[2] + mm[3];
          let alt;
          if (mm[1]) { alt = mm[1] === '^' ? 1 : mm[1] === '^^' ? 2 : mm[1] === '_' ? -1 : mm[1] === '__' ? -2 : 0; v.acc[keyId] = alt; }
          else alt = v.acc[keyId] != null ? v.acc[keyId] : (sig[letter] || 0);
          const [mult, kk] = parseLen(line, k + mm[0].length);
          return { midi: midi + alt, mult, next: kk };
        };
        if (chordBr) { j = i + 1; while (j < line.length && line[j] !== ']') { const n = readNote(j); if (!n) { j++; continue; } notes.push(n); if (!first) first = n; j = n.next; } j++; const [m2, jj] = parseLen(line, j); if (first) first.mult *= m2; j = jj; }
        else { const n = readNote(i); notes.push(n); first = n; j = n.next; }
        let dur = applyMods(v, first.mult * L * 4);
        if (v.tie && v.lastNote && notes.length === 1 && v.lastNote.m === first.midi) { v.lastNote.d += dur; }
        else { const made = notes.map(n => ({ t: v.t, d: dur, m: n.midi, v: v.vel, bar: v.bar })); v.notes.push(...made); v.lastNote = made[0]; }
        v.tie = false; v.t += dur; i = j; continue;
      }
      i++;
    }
  }
  function applyMods(v, dur) {
    if (v.tupletN > 0) { dur *= (v.tuplet === 3 ? 2 / 3 : v.tuplet === 2 ? 3 / 2 : (v.tuplet - 1) / v.tuplet); v.tupletN--; }
    if (v.broken) { // a>b: lengthen the previous note by half and shorten this one; the previous length is already counted
      const prev = v.lastNote; if (prev) { const k = v.broken > 0 ? 0.5 : -0.5; const adj = prev.d * k; prev.d += adj; v.t += adj; dur -= adj; }
      v.broken = 0;
    }
    return dur;
  }
  const vs = out.order.map(id => out.voices[id]).filter(v => v.notes.length);
  const melV = vs.find(v => /bird|melod/i.test(v.name)) || vs[0];
  const bassV = vs.find(v => v !== melV && (/bass/i.test(v.name) || v.bassClef)) || vs.find(v => v !== melV);
  out.mel = melV ? melV.notes : []; out.bass = bassV ? bassV.notes : [];
  out.chordSyms = melV ? melV.chords : [];
  out.beats = Math.max(0, ...vs.map(v => v.t));
  // do the bars add up to the metre? (the first bar may be a pickup, the last may be short)
  const barQ = out.timeSig.n * 4 / out.timeSig.d;
  const lens = melV ? melV.barLens.slice() : []; if (melV && melV.t > melV.barStart + 1e-6) lens.push(melV.t - melV.barStart);
  const inner = lens.slice(1, -1);
  out.barCheck = { barQ, bars: lens.length, wrong: inner.filter(x => Math.abs(x - barQ) > 1e-3).length, checked: inner.length, examples: inner.map((x, k) => ({ bar: k + 2, beats: +x.toFixed(3) })).filter(b => Math.abs(b.beats - barQ) > 1e-3).slice(0, 6) };
  out.seconds = out.beats * 60 / Math.max(1, out.tempo);
  return out;
}
function scoreProblems(p) {
  const out = [], bc = p.barCheck || { checked: 0, wrong: 0 };
  if (p.mel.length < 8) out.push('the melody voice has almost no readable notes');
  if (bc.checked && bc.wrong / bc.checked > 0.2) out.push(`${bc.wrong} of ${bc.checked} bars do not add up to the metre ${p.timeSig.n}/${p.timeSig.d} (${bc.barQ} quarter notes per bar), e.g. ${bc.examples.map(e => 'bar ' + e.bar + ' has ' + e.beats).join(', ')}`);
  if (p.seconds < 90) out.push(`it lasts only ${Math.round(p.seconds)} seconds; it should last two to five minutes`);
  if (p.seconds > 330) out.push(`it lasts ${Math.round(p.seconds / 60)} minutes; it should last two to five`);
  if (p.tempo < 40 || p.tempo > 200) out.push(`the tempo is ♩=${p.tempo}; use an ordinary tempo between 40 and 200 and get the length from the music, not from slowing it down`);
  // rhythm should be written in ordinary note values: count notes and rests not on a sixteenth-note grid
  const all = p.mel.concat(p.bass); const off = all.filter(n => Math.abs(n.d * 4 - Math.round(n.d * 4)) > 1e-3 && Math.abs(n.d * 3 - Math.round(n.d * 3)) > 1e-3).length;
  if (all.length && off / all.length > 0.15) out.push(`${off} of ${all.length} notes have lengths that are not ordinary note values (not whole sixteenths or triplets): the material has been copied in its raw 32nd-note units instead of renotated`);
  return out;
}
function chordTones(sym) {
  const m = sym.match(/^([A-G])([#b]?)(maj7|m7b5|m7|min7|maj|min|dim7|dim|aug|sus2|sus4|m|7|9|6)?/); if (!m) return null;
  const root = ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const q = m[3] || '';
  const iv = { '': [0, 4, 7], maj: [0, 4, 7], m: [0, 3, 7], min: [0, 3, 7], dim: [0, 3, 6], dim7: [0, 3, 6, 9], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], 7: [0, 4, 7, 10], 9: [0, 4, 7, 10, 14], 6: [0, 4, 7, 9], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], min7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10] }[q] || [0, 4, 7];
  return { root, iv };
}
function scoreToR(ver) {
  const p = parseABC(ver.abc);
  const chords = [], harm = [];
  p.chordSyms.forEach((c, i) => {
    const ct = chordTones(c.sym); if (!ct) return;
    const end = i + 1 < p.chordSyms.length ? p.chordSyms[i + 1].t : p.beats; if (end <= c.t) return;
    chords.push({ t: c.t, d: end - c.t, ms: ct.iv.map(x => 48 + ((ct.root + x) % 12) + (x >= 12 ? 12 : 0)), v: 58 });
    const rel = (ct.root - p.key.root + 12) % 12; harm.push({ t: c.t, deg: 0, tri: [rel, rel + ct.iv[1], rel + ct.iv[2]] });
  });
  return { mel: p.mel, chords, bass: p.bass, harm, beats: p.beats, tempo: clamp(p.tempo, 10, 300), key: p.key, title: ver.arr.title, timeSig: p.timeSig };
}
// Compare what the score composer says it did with what its melody actually contains.
function checkDerivation(parsed, derivation, sources) {
  const mel = parsed.mel, N = mel.length;
  const ivs = s => s.slice(1).map((x, i) => x - s[i]);
  const srcPitch = m => { let p = m.first; return m.toks.map(t => (p += t.iv)); };
  const srcList = Object.entries(sources).map(([id, m]) => ({ id, m, p: srcPitch(m), du: m.toks.map(t => t.du) }));
  // coverage: melody notes that belong to a 4-interval figure found in the material (transposed, inverted or reversed)
  const grams = new Set();
  for (const s of srcList) { const v = ivs(s.p); for (const form of [v, v.map(x => -x), [...v].reverse().map(x => -x)]) for (let i = 0; i + 4 <= form.length; i++) grams.add(form.slice(i, i + 4).join(',')); }
  const mv = ivs(mel.map(n => n.m)); const covered = new Array(N).fill(false);
  for (let i = 0; i + 4 <= mv.length; i++) if (grams.has(mv.slice(i, i + 4).join(','))) for (let k = i; k <= i + 4; k++) covered[k] = true;
  const derivedPct = N ? Math.round(100 * covered.filter(Boolean).length / N) : 0;
  // gems: is each one quoted exactly (same intervals, same rhythm up to one scale factor), and at its own pitch?
  const gems = srcList.filter(s => s.id.startsWith('g')).map(s => {
    const gi = ivs(s.p); let found = null;
    for (let i = 0; i + s.p.length <= N && !found; i++) {
      const seg = mel.slice(i, i + s.p.length);
      if (ivs(seg.map(n => n.m)).join(',') !== gi.join(',')) continue;
      const iois = seg.map((n, k) => k < seg.length - 1 ? seg[k + 1].t - n.t : n.d);
      // one scale factor for the whole gem (median ratio); each note may be off by rounding to a sixteenth (0.25 beat)
      const ratios = iois.slice(0, -1).map((x, k) => x / s.du[k]).sort((a, b) => a - b), k0 = ratios[ratios.length >> 1] || 1;
      const rhythmOk = iois.slice(0, -1).every((x, k) => Math.abs(x - s.du[k] * k0) <= Math.max(0.2 * s.du[k] * k0, 0.26));
      found = { bar: seg[0].bar, ownPitch: seg[0].m === s.p[0], rhythmOk };
    }
    return { id: s.id, status: !found ? 'missing' : found.rhythmOk ? (found.ownPitch ? 'exact' : 'exact, transposed') : 'pitches only', bar: found ? found.bar : null };
  });
  // each claimed section: how closely its melody matches the claimed source (allowing transposition)
  const sections = (derivation || []).map(d => {
    const m = String(d.bars || '').match(/(\d+)\s*-\s*(\d+)/) || String(d.bars || '').match(/(\d+)/);
    const a = m ? +m[1] : 0, b = m ? +(m[2] || m[1]) : 0;
    const seg = mel.filter(n => n.bar >= a && n.bar <= b);
    const src = srcList.find(s => s.id === String(d.source));
    let match = null;
    if (src && seg.length >= 3) {
      const sv = ivs(seg.map(n => n.m)); const forms = { as: ivs(src.p) }; forms.inverted = forms.as.map(x => -x); forms.reversed = [...forms.as].reverse().map(x => -x);
      let best = 0, how = '';
      for (const [k, f] of Object.entries(forms)) { if (!f.length) continue;
        for (let len = 2; len <= f.length; len++) for (let i = 0; i + len <= f.length; i++) { const sub = f.slice(i, i + len).join(','); if ((',' + sv.join(',') + ',').includes(',' + sub + ',') && len > best) { best = len; how = k; } } }
      match = { longest: best + 1, of: src.p.length, how };
    }
    return { bars: d.bars, source: d.source, treatment: d.treatment, notes: seg.length, match };
  });
  return { derivedPct, gems, sections, melodyNotes: N };
}

function romanDeg(rn) {
  const s = String(rn).replace(/[^ivIV]/g, '').toUpperCase();
  return Math.max(0, ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'].indexOf(s));
}
function triad(deg, key) { const sc = key.minor ? MIN : MAJ; return [0, 2, 4].map(k => sc[(deg + k) % 7] + 12 * Math.floor((deg + k) / 7)); }
function renderComp(ver) {
  if (ver.kind === 'score') return ver._r || (ver._r = scoreToR(ver));
  return renderPlan(ver);
}
function renderPlan(ver) {
  const { arr, key } = ver; const mm = new Map(ver.motifs.map(m => [m.id, m])); const sc = key.minor ? MIN : MAJ;
  const mel = [], chords = [], bass = [], harm = []; let beat = 0;
  for (const sec of arr.sections) {
    const m = mm.get(sec.motif); if (!m) continue;
    const secBeats = sec.bars * 4, vel = DYN[sec.dynamics] || 80;
    let p = 0; let rel = m.toks.map(t => (p += t.iv)); let durs = m.toks.map(t => t.du * 0.5);
    if (sec.transform === 'inversion') rel = rel.map(r => -r);
    if (sec.transform === 'retrograde') { rel = rel.reverse(); durs = durs.reverse(); }
    if (sec.transform === 'augmentation') durs = durs.map(d => d * 2);
    if (sec.transform === 'diminution') durs = durs.map(d => d * 0.5);
    durs = durs.map(d => Math.max(0.25, Math.round(d * 4) / 4));
    const lo = Math.min(...rel), hi = Math.max(...rel);
    let b0 = 60 + key.root + keyFit(rel, durs, key) + sec.transpose; while (b0 + hi > 86) b0 -= 12; while (b0 + lo < 58) b0 += 12;
    let t = 0;
    while (t < secBeats - 0.01) {
      for (let i = 0; i < rel.length && t < secBeats - 0.01; i++) { const d = Math.min(durs[i], secBeats - t); mel.push({ t: beat + t, d, m: b0 + rel[i], v: vel }); t += durs[i]; }
      t += 1;
    }
    for (let bar = 0; bar < sec.bars; bar++) {
      const rn = sec.harmony[bar % sec.harmony.length]; const deg = romanDeg(rn); const tri = triad(deg, key);
      harm.push({ t: beat + bar * 4, deg, tri });
      if (sec.texture !== 'solo') bass.push({ t: beat + bar * 4, d: 4, m: 36 + key.root + sc[deg], v: vel - 12 });
      if (sec.texture === 'tutti') chords.push({ t: beat + bar * 4, d: 4, ms: tri.map(x => 48 + key.root + x), v: vel - 22 });
    }
    beat += secBeats;
  }
  return { mel, chords, bass, harm, beats: beat, tempo: arr.tempo, key, title: arr.title, timeSig: { n: 4, d: 4 } };
}
function midiFile(r) {
  const PPQ = 480, vlq = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const ascii = s => Array.from(s).map(ch => ch.charCodeAt(0) & 0x7f);
  const track = (evs) => { evs.sort((a, b) => a.tick - b.tick || a.pri - b.pri); const out = []; let last = 0; for (const e of evs) { out.push(...vlq(e.tick - last), ...e.b); last = e.tick; } out.push(0, 0xff, 0x2f, 0); return [0x4d, 0x54, 0x72, 0x6b, (out.length >>> 24) & 255, (out.length >>> 16) & 255, (out.length >>> 8) & 255, out.length & 255, ...out]; };
  const us = Math.round(60000000 / r.tempo); const fifths = keyFifths(r.key);
  const t0 = [{ tick: 0, pri: 0, b: [0xff, 0x03, ...vlq(r.title.length), ...ascii(r.title)] }, { tick: 0, pri: 0, b: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] }, { tick: 0, pri: 0, b: [0xff, 0x58, 4, (r.timeSig || { n: 4 }).n, Math.round(Math.log2((r.timeSig || { d: 4 }).d)), 24, 8] }, { tick: 0, pri: 0, b: [0xff, 0x59, 2, fifths & 255, r.key.minor ? 1 : 0] }];
  const notesTrack = (name, ch, prog, list) => {
    const ev = [{ tick: 0, pri: 0, b: [0xff, 0x03, ...vlq(name.length), ...ascii(name)] }, { tick: 0, pri: 0, b: [0xc0 | ch, prog] }];
    for (const n of list) for (const m of (n.ms || [n.m])) {
      const on = Math.round(n.t * PPQ), off = Math.max(on + 1, Math.round((n.t + n.d) * PPQ) - 4);
      ev.push({ tick: on, pri: 2, b: [0x90 | ch, clamp(Math.round(m), 0, 127), clamp(n.v, 1, 127)] }, { tick: off, pri: 1, b: [0x80 | ch, clamp(Math.round(m), 0, 127), 0] });
    }
    return track(ev);
  };
  const tracks = [track(t0), notesTrack('Bird (flute)', 0, 73, r.mel), notesTrack('Harmony (strings)', 1, 48, r.chords), notesTrack('Bass (cello)', 2, 42, r.bass)];
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...head, ...tracks.flat()]);
}
function keyFifths(k) { const maj = k.minor ? (k.root + 3) % 12 : k.root; return { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 }[maj]; }
function musicXML(r) {
  const ts = r.timeSig || { n: 4, d: 4 }, barQ = ts.n * 4 / ts.d;
  const DIV = 4, MEAS = Math.round(barQ * DIV), total = Math.ceil(r.beats / barQ) * MEAS, flats = keyUsesFlats(r.key);
  const items = []; let cur = 0;
  for (const n of r.mel) { const s = Math.round(n.t * DIV), d = Math.max(1, Math.round(n.d * DIV)); if (s < cur) continue; if (s > cur) items.push({ s: cur, d: s - cur, m: null }); items.push({ s, d, m: n.m }); cur = s + d; }
  if (cur < total) items.push({ s: cur, d: total - cur, m: null });
  const ALLOWED = [16, 12, 8, 6, 4, 3, 2, 1]; const TYPE = { 16: ['whole', 0], 12: ['half', 1], 8: ['half', 0], 6: ['quarter', 1], 4: ['quarter', 0], 3: ['eighth', 1], 2: ['eighth', 0], 1: ['16th', 0] };
  const measures = Array.from({ length: total / MEAS }, () => []);
  for (const it of items) {
    let s = it.s, left = it.d; const parts = [];
    while (left > 0) { const mIdx = Math.floor(s / MEAS); const room = (mIdx + 1) * MEAS - s; let take = Math.min(left, room); let d = ALLOWED.find(a => a <= take); parts.push({ mIdx, d }); s += d; left -= d; }
    parts.forEach((p, i) => measures[p.mIdx] && measures[p.mIdx].push({ d: p.d, m: it.m, tieStart: it.m != null && i < parts.length - 1, tieStop: it.m != null && i > 0 }));
  }
  const kindOf = tri => { const a = tri[1] - tri[0], b = tri[2] - tri[0]; return b === 6 ? 'diminished' : (a === 3 ? 'minor' : 'major'); };
  const harmAt = new Map(r.harm.map(h => [Math.round(h.t / barQ), h]));
  const pitchXML = m => { const name = (flats ? FLATS : SHARPS)[((m % 12) + 12) % 12]; const alter = name.length > 1 ? (name[1] === '#' ? 1 : -1) : 0; return `<pitch><step>${name[0]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${Math.floor(m / 12) - 1}</octave></pitch>`; };
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let body = '';
  measures.forEach((ms, i) => {
    body += `<measure number="${i + 1}">`;
    if (i === 0) body += `<attributes><divisions>${DIV}</divisions><key><fifths>${keyFifths(r.key)}</fifths><mode>${r.key.minor ? 'minor' : 'major'}</mode></key><time><beats>${ts.n}</beats><beat-type>${ts.d}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${r.tempo}</per-minute></metronome></direction-type><sound tempo="${r.tempo}"/></direction>`;
    const h = harmAt.get(i);
    if (h) { const rootPc = (r.key.root + h.tri[0]) % 12; const nm = (flats ? FLATS : SHARPS)[rootPc]; body += `<harmony><root><root-step>${nm[0]}</root-step>${nm.length > 1 ? `<root-alter>${nm[1] === '#' ? 1 : -1}</root-alter>` : ''}</root><kind>${kindOf(h.tri)}</kind></harmony>`; }
    for (const n of ms) {
      const [type, dot] = TYPE[n.d];
      body += n.m == null ? `<note><rest/><duration>${n.d}</duration><type>${type}</type>${dot ? '<dot/>' : ''}</note>`
        : `<note>${pitchXML(n.m)}<duration>${n.d}</duration>${n.tieStop ? '<tie type="stop"/>' : ''}${n.tieStart ? '<tie type="start"/>' : ''}<type>${type}</type>${dot ? '<dot/>' : ''}${n.tieStart || n.tieStop ? `<notations>${n.tieStop ? '<tied type="stop"/>' : ''}${n.tieStart ? '<tied type="start"/>' : ''}</notations>` : ''}</note>`;
    }
    body += '</measure>';
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${esc(r.title)}</work-title></work><identification><creator type="composer">The Twittering Machine and its visitors</creator></identification><part-list><score-part id="P1"><part-name>Bird</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`;
}
async function renderGuide(r, melodyOnly) {
  const sr = 44100, spb = 60 / r.tempo, len = r.beats * spb + 3;
  const oc = new OfflineAudioContext(2, Math.ceil(sr * len), sr);
  const out = oc.createGain(); out.gain.value = 0.8; out.connect(oc.destination);
  const tone = (type, m, t, d, lvl, att) => {
    const o = oc.createOscillator(); o.type = type; o.frequency.value = mtof(m);
    const g = oc.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + att);
    g.gain.setValueAtTime(lvl * 0.8, t + Math.max(att, d - 0.05)); g.gain.linearRampToValueAtTime(0, t + d + 0.04);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.06);
  };
  for (const n of r.mel) tone('triangle', n.m, n.t * spb, n.d * spb * 0.95, 0.35 * n.v / 100, 0.01);
  if (!melodyOnly) {
    for (const n of r.bass) tone('sine', n.m, n.t * spb, n.d * spb, 0.28 * n.v / 100, 0.05);
    for (const c of r.chords) for (const m of c.ms) tone('sine', m, c.t * spb, c.d * spb, 0.07 * c.v / 100, 0.4);
  }
  return oc.startRendering();
}
// the composition as the bird would perform it: its own voice, optionally over the drone,
// with fragments of sounds remembered from the session drifting through
async function renderBird(r, { drone, bassLine, samples }) {
  const sr = A.sr || 44100, spb = 60 / r.tempo, len = r.beats * spb + 6;
  const oc = new OfflineAudioContext(2, Math.ceil(sr * len), sr);
  const out = oc.createDynamicsCompressor(); out.threshold.value = -16; out.ratio.value = 4; out.connect(oc.destination);
  const verb = oc.createConvolver(); verb.buffer = makeIR(oc, 5.5); const vr = oc.createGain(); vr.gain.value = 0.85; verb.connect(vr); vr.connect(out);
  const bus = (lvl, dry, wet) => { const g = oc.createGain(); g.gain.value = lvl; const d = oc.createGain(); d.gain.value = dry; const w = oc.createGain(); w.gain.value = wet; g.connect(d); d.connect(out); g.connect(w); w.connect(verb); return g; };
  const voiceBus = bus(S.voiceVol, 1, 0.35), bedBus = bus(S.bedVol, 0.7, 0.6), smpBus = bus(S.samplesVol * 0.7, 0.4, 0.9);
  // bird voice, lifted into its whistling register
  const ms = r.mel.map(n => n.m); let oct = 12 * Math.round((84 - median(ms)) / 12);
  while (Math.max(...ms) + oct > 100) oct -= 12; while (Math.min(...ms) + oct < 67) oct += 12;
  for (const n of r.mel) {
    const t = n.t * spb + 0.5, d = Math.max(0.06, n.d * spb * 0.9), f = mtof(n.m + oct), v = 0.5 + 0.4 * (n.v / 110);
    const o = oc.createOscillator(), o2 = oc.createOscillator(), mod = oc.createOscillator();
    const gi = rand(0.9, 0.96), fl = rand(1.0, 1.04);
    for (const [osc, k] of [[o, 1], [o2, 2]]) {
      osc.frequency.setValueAtTime(f * k * gi, t); osc.frequency.exponentialRampToValueAtTime(f * k, t + Math.min(0.03, d * 0.3));
      osc.frequency.setValueAtTime(f * k, t + d * 0.75); osc.frequency.exponentialRampToValueAtTime(f * k * fl, t + d);
    }
    mod.frequency.value = rand(14, 30); const mg = oc.createGain(); mg.gain.value = f * rand(0.004, 0.012); mod.connect(mg); mg.connect(o.frequency);
    const g = oc.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 0.3, t + 0.012);
    g.gain.setValueAtTime(v * 0.25, t + Math.max(0.02, d * 0.8)); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.06);
    const g2 = oc.createGain(); g2.gain.value = 0.14; o2.connect(g2); g2.connect(g); o.connect(g);
    const pan = oc.createStereoPanner(); pan.pan.value = rand(-0.2, 0.2); g.connect(pan); pan.connect(voiceBus);
    for (const x of [o, o2, mod]) { x.start(t); x.stop(t + d + 0.1); }
  }
  // the drone, following the composition's harmony bar by bar, at a constant level
  if (drone) {
    const sc = r.key.minor ? MIN : MAJ;
    const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.4;
    const amp = oc.createGain(); amp.gain.setValueAtTime(0, 0); amp.gain.linearRampToValueAtTime(0.75, 3); amp.gain.setValueAtTime(0.75, len - 4); amp.gain.linearRampToValueAtTime(0, len - 0.5);
    lp.connect(amp); amp.connect(bedBus);
    const lfo = oc.createOscillator(); lfo.frequency.value = 0.031; const lg = oc.createGain(); lg.gain.value = 300; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(0);
    const vs = [0, 1, 2, 3, 4].map(i => { const o = oc.createOscillator(); o.type = i < 2 ? 'sine' : 'triangle'; o.detune.value = rand(-7, 7); const g = oc.createGain(); g.gain.value = i < 2 ? 0.2 : 0.07; o.connect(g); g.connect(lp); o.start(0); o.stop(len); return o; });
    // tri: the chord's tones in semitones above the key's root (scores and plans both supply it)
    const chordAt = (tri, t) => {
      const bass = 36 + (r.key.root + tri[0]) % 12;
      const ns = [bass, bass + 7, ...tri.map(x => { let m = 60 + r.key.root + x; while (m > 72) m -= 12; while (m < 60) m += 12; return m; })];
      vs.forEach((o, i) => i === 0 && t === 0 ? o.frequency.setValueAtTime(mtof(ns[i]), 0) : o.frequency.setTargetAtTime(mtof(ns[i]), t, 1.2));
    };
    let last = ''; for (const h of r.harm) { const tri = h.tri || triad(h.deg, r.key), k = tri.join(); if (k !== last) { chordAt(tri, last ? h.t * spb + 0.5 : 0); last = k; } }
    if (!r.harm.length) chordAt([0, r.key.minor ? 3 : 4, 7], 0);
  }
  // the composition's bass line: a soft bowed-and-plucked low voice under the drone
  if (bassLine && r.bass.length) {
    const bassBus = bus(S.bedVol * 1.6, 0.8, 0.3);
    for (const n of r.bass) {
      const t = n.t * spb + 0.5, d = Math.max(0.12, n.d * spb * 0.95), f = mtof(n.m), v = 0.35 + 0.35 * (n.v / 110);
      const o = oc.createOscillator(), o2 = oc.createOscillator(); o.type = 'triangle'; o2.type = 'sine';
      o.frequency.value = f; o2.frequency.value = f * 2; o.detune.value = rand(-4, 4);
      const lp = oc.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
      lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(420, t + Math.min(0.4, d));
      const g2 = oc.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(lp); o.connect(lp);
      const g = oc.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * 0.5, t + 0.015);
      g.gain.exponentialRampToValueAtTime(v * 0.3, t + Math.min(0.25, d * 0.5)); g.gain.setValueAtTime(v * 0.3, t + d * 0.85);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.08);
      lp.connect(g); g.connect(bassBus);
      for (const x of [o, o2]) { x.start(t); x.stop(t + d + 0.12); }
    }
  }
  // fragments of the session's remembered sounds, sparse and mostly in the gaps
  if (samples && SAMPLES.length) {
    const busy = t => r.mel.some(n => t >= n.t * spb + 0.3 && t <= (n.t + n.d) * spb + 0.8);
    let t = rand(2, 5);
    while (t < len - 5) {
      if (!busy(t) || Math.random() < 0.3) {
        const s = pickWeighted(SAMPLES, x => smeta(x.id).w), buf = s.buffer, total = rand(1.2, 3.5), n = Math.floor(total * rand(6, 12));
        const shift = s.speech ? 0 : pick([-12, -5, 0, 0, 7]);
        for (let i = 0; i < n; i++) {
          const tt = t + (i / n) * total + rand(-0.04, 0.04), gl = s.speech ? rand(0.04, 0.09) : rand(0.08, 0.3);
          const rate = Math.pow(2, (shift + (s.speech ? rand(-5, 5) : 0)) / 12);
          const src = oc.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
          const g = oc.createGain(), lvl = rand(0.25, 0.6) * Math.sin(Math.PI * (i + 0.5) / n);
          g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(lvl, tt + gl / 2); g.gain.linearRampToValueAtTime(0, tt + gl);
          const pan = oc.createStereoPanner(); pan.pan.value = rand(-0.8, 0.8);
          src.connect(g); g.connect(pan); pan.connect(smpBus);
          src.start(tt, rand(0, Math.max(0, buf.duration - gl * rate)), gl * rate + 0.01);
        }
        t += total + rand(5, 14);
      } else t += 1;
    }
  }
  return oc.startRendering();
}
function wavBlob(buf) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, ab = new ArrayBuffer(44 + n * ch * 2), v = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVE'); ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i)); let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { v.setInt16(o, clamp(chans[c][i], -1, 1) * 32767, true); o += 2; }
  return new Blob([ab], { type: 'audio/wav' });
}
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
const slug = s => (s || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/* ============================================================
   PANEL
   ============================================================ */
const P = {
  open: false, logDirty: true, compDirty: true, repRev: -1, selVer: -1,
  init() {
    const panel = $('#panel');
    panel.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      if (el.type === 'checkbox') el.checked = !!S[k]; else el.value = S[k];
      el.addEventListener('change', () => {
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'number' || el.type === 'range') v = parseFloat(v);
        if (el.type === 'password') { v = String(v).trim(); el.value = v; }
        if (typeof v === 'number' && isNaN(v)) return;
        S[k] = v; saveSettings(); this.applySetting(k);
      });
      if (el.type === 'range') el.addEventListener('input', () => { S[k] = parseFloat(el.value); this.applySetting(k); });
    });
    $('#bStart').onclick = () => wake();
    $('#bSleep').onclick = () => A.asleep || !A.started ? wake() : sleep();
    if (ADMIN) { const g = $('#admin'); g.hidden = false; g.onclick = e => { e.stopPropagation(); this.toggle(); }; }
    $('#bCal').onclick = () => calibrate();
    $('#bClose').onclick = () => this.toggle(false);
    $('#bFull').onclick = toggleFull;
    $('#bArrange').onclick = () => arrange();
    $('#bJudge').onclick = () => { if (!ST.gemCands.length) return log('no candidate gems waiting'); judgeGems(); };
    $('#bAudition').onclick = async () => {
      if (O.audition) { O.stopAudition(); $('#bAudition').textContent = 'Audition'; return; }
      const v = this.version(); if (!v || !A.ctx) return log('nothing to audition yet (wake the machine and arrange first)', 'err');
      const buf = await renderGuide(renderComp(v), false);
      $('#bAudition').textContent = 'Stop'; O.playBuffer(buf, () => { $('#bAudition').textContent = 'Audition'; });
    };
    $('#bMidi').onclick = () => { const v = this.version(); if (!v) return; const r = renderComp(v); download(new Blob([midiFile(r)], { type: 'audio/midi' }), slug(r.title) + '.mid'); };
    $('#bAbc').onclick = () => { const v = this.version(); if (!v) return; if (v.kind !== 'score') return log('ABC is only available for written scores', 'err'); download(new Blob([v.abc], { type: 'text/plain' }), slug(v.arr.title) + '.abc'); };
    $('#bXml').onclick = () => { const v = this.version(); if (!v) return; const r = renderComp(v); download(new Blob([musicXML(r)], { type: 'application/vnd.recordare.musicxml+xml' }), slug(r.title) + '.musicxml'); };
    $('#bWav').onclick = async () => { const v = this.version(); if (!v) return; const r = renderComp(v); download(wavBlob(await renderGuide(r, false)), slug(r.title) + '-guide.wav'); };
    $('#bWavBird').onclick = async () => {
      const v = this.version(); if (!v) return; const r = renderComp(v);
      if (S.exportSamples && !SAMPLES.length) log('no remembered sounds loaded — wake the machine first to include them', 'err');
      const b = $('#bWavBird'); b.textContent = 'Rendering…';
      try { download(wavBlob(await renderBird(r, { drone: S.exportDrone, bassLine: S.exportBass, samples: S.exportSamples })), slug(r.title) + '-bird.wav'); } finally { b.textContent = 'Bird WAV'; }
    };
    $('#bWavMel').onclick = async () => { const v = this.version(); if (!v) return; const r = renderComp(v); download(wavBlob(await renderGuide(r, true)), slug(r.title) + '-melody.wav'); };
    $('#verSel').onchange = e => { this.selVer = +e.target.value; this.compDirty = true; };
    $('#bAllSounds').onclick = async () => {
      const b = $('#bAllSounds'); if (b.disabled) return; b.disabled = true; const label = b.textContent; b.textContent = 'collecting…';
      try {
        const recs = (await DB.all()).filter(r => r.pcm && r.pcm.byteLength).sort((x, y) => x.t - y.t);
        if (!recs.length) { log('no kept sounds to export', 'err'); return; }
        const sr = recs[0].sr || 44100, gap = Math.round(sr * 0.5);
        // resample (linear) any sound stored at a different rate, then join with silence between
        const parts = recs.map(r => {
          const src = new Int16Array(r.pcm), rs = r.sr || sr; if (rs === sr) return src;
          const n = Math.round(src.length * sr / rs), out = new Int16Array(n);
          for (let i = 0; i < n; i++) { const x = i * rs / sr, j = Math.floor(x), f = x - j; out[i] = Math.round(src[j] * (1 - f) + (src[Math.min(j + 1, src.length - 1)] || 0) * f); }
          return out;
        });
        const total = parts.reduce((a, p) => a + p.length, 0) + gap * (parts.length + 1);
        const ab = new ArrayBuffer(44 + total * 2), v = new DataView(ab), ws = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
        ws(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); ws(8, 'WAVE'); ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, total * 2, true);
        const pcm = new Int16Array(ab, 44); let o = gap; for (const p of parts) { pcm.set(p, o); o += p.length + gap; }
        download(new Blob([ab], { type: 'audio/wav' }), 'twittering-machine-kept-sounds.wav');
        log(`exported ${recs.length} kept sounds, ${(total / sr / 60).toFixed(1)} min`, 'good');
      } catch (e) { log('could not export kept sounds: ' + e.message, 'err'); }
      finally { b.disabled = false; b.textContent = label; }
    };
    $('#bExport').onclick = () => download(new Blob([JSON.stringify({ exported: new Date().toISOString(), settings: Object.fromEntries(Object.entries(S).filter(([k]) => !/key/i.test(k))), state: ST, samples: SAMPLES.map(s => ({ id: s.id, t: s.t, label: s.label, speech: s.speech, melodic: s.melodic, dur: s.dur, ...smeta(s.id) })) }, null, 1)], { type: 'application/json' }), 'twittering-machine-state.json');
    $('#bImport').onclick = () => $('#fImport').click();
    $('#fImport').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const j = safeJSON(await f.text()); if (!j || !j.state || !j.state.motifs) return log('that file is not a state export', 'err');
      ST = Object.assign(freshState(), j.state); O.markovDirty = true; saveState(); this.compDirty = true; log('state imported (audio samples are not included in exports)', 'good');
    };
    const bR = $('#bReset'); let armed = 0;
    bR.onclick = async () => {
      if (!armed) { armed = setTimeout(() => { armed = 0; bR.textContent = 'Reset run…'; }, 4000); bR.textContent = 'Click again to erase everything'; return; }
      clearTimeout(armed); armed = 0; bR.textContent = 'Reset run…';
      ST = freshState(); SAMPLES.length = 0; try { await DB.clear(); } catch (e) {} O.markovDirty = true; saveState(); this.compDirty = true; log('run reset — the bird has forgotten everything', 'good');
    };
    // hot corner
    let taps = [];
    addEventListener('pointerdown', e => {
      if (e.clientX < 80 && e.clientY < 80) { const now = Date.now(); taps = taps.filter(t => now - t < 3000); taps.push(now); if (taps.length >= 5) { taps = []; this.toggle(); } }
    });
    addEventListener('keydown', e => {
      if (e.target.matches && e.target.matches('input,textarea,select')) return;
      if (e.key === '`' || e.key === '§' || e.key === '¬' || e.key === 'p' || e.key === 'P') { e.preventDefault(); this.toggle(); }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
      else if ((e.key === 'd' || e.key === 'D') && ADMIN) { S.showDiag = !S.showDiag; saveSettings(); this.syncInputs(); }
      else if (e.key === 'Escape' && this.open) this.toggle(false);
      else if ((e.key === 'z' || e.key === 'Z') && ADMIN) { A.asleep || !A.started ? wake() : sleep(); }
    });
    setInterval(() => this.update(), 120);
  },
  syncSleep() { const b = $('#bSleep'); if (b) b.textContent = A.asleep || !A.started ? 'Wake' : 'Sleep'; },
  syncInputs() { $('#panel').querySelectorAll('[data-k]').forEach(el => { const k = el.dataset.k; if (el.type === 'checkbox') el.checked = !!S[k]; else el.value = S[k]; }); },
  applySetting(k) {
    if (/Vol$/.test(k)) O.applyVolumes();
    if (k === 'camera') { S.camera ? (A.started && startCamera()) : stopCamera(); }
    if (['apiKey', 'openaiKey', 'provider', 'model', 'openaiModel'].includes(k)) setStatus('api', keyStatus());
    if (k === 'density' || k === 'presenceMode') { if (A.started) { O.schedulePhrase(); O.scheduleSample(); } }
    if (k === 'micDevice') log('microphone change applies after reload');
    if (k === 'showThoughts' && !S.showThoughts) $('#thought').style.opacity = 0;
  },
  toggle(force) { if (!ADMIN && force !== false) return; this.open = force != null ? force : !this.open; $('#panel').hidden = !this.open; if (this.open) { this.logDirty = this.compDirty = true; this.repRev = -1; } },
  version() { const vs = ST.comp.versions; if (!vs.length) { log('no composition yet — press Arrange now', 'err'); return null; } return vs[this.selVer >= 0 && this.selVer < vs.length ? this.selVer : vs.length - 1]; },
  update() {
    if (!this.open) return;
    const p = plasticity(), day = runDaysElapsed();
    $('#stat').innerHTML = [
      ['audio', STATUS.audio], ['YAMNet', STATUS.yam], ['camera', STATUS.camera + (A.video ? ` · ${A.faces} face(s)` : '')], ['composer', STATUS.api],
      ['run day', day.toFixed(2) + ' of ' + S.runDays], ['plasticity', p.toFixed(3) + (S.plasticityOverride >= 0 ? ' (fixed)' : '')],
      ['room key', keyName(A.key) + (A.key.conf ? ` (r=${A.key.conf.toFixed(2)})` : ' (default)')],
      ['phrases', ST.motifs.length], ['sounds kept', SAMPLES.length], ['events noticed', ST.heard],
      ['attention', A.state + ' · salience ' + A.sal.toFixed(2)]
    ].map(([a, b]) => `<b>${a}</b><span>${b}</span>`).join('');
    $('#heard').textContent = A.yamTop.length ? 'hearing: ' + A.yamTop.map(c => `${c.categoryName} ${(c.score * 100).toFixed(0)}%`).join(' · ') : '';
    this.drawMeters();
    if (this.repRev !== ST.rev) { this.repRev = ST.rev; this.renderRep(); this.renderGems(); this.compDirty = true; }
    if (this.gemsDirty) { this.gemsDirty = false; this.renderGems(); }
    if (this.compDirty) { this.compDirty = false; this.renderComp(); }
    if (this.logDirty) { this.logDirty = false; $('#log').innerHTML = LOG.map(l => `<div class="${l.cls}">${l.t}  ${l.msg.replace(/</g, '&lt;')}</div>`).join(''); }
  },
  drawMeters() {
    const c = $('#meters'), g = c.getContext('2d'), W = c.width, H = c.height; g.clearRect(0, 0, W, H);
    const tr = A.trace, n = tr.length; if (!n) return;
    const maxS = S.threshold * 3, ys = s => H - 6 - clamp(s / maxS, 0, 1) * (H - 12);
    g.strokeStyle = '#6b5640'; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(0, ys(S.threshold)); g.lineTo(W, ys(S.threshold)); g.stroke();
    g.strokeStyle = '#4a4137'; g.beginPath(); g.moveTo(0, ys(S.threshold * S.hysteresis)); g.lineTo(W, ys(S.threshold * S.hysteresis)); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#e0a050'; g.lineWidth = 2; g.beginPath();
    tr.forEach((f, i) => { const x = W - (n - i) * (W / 400); i ? g.lineTo(x, ys(f.sal)) : g.moveTo(x, ys(f.sal)); }); g.stroke(); g.lineWidth = 1;
    tr.forEach((f, i) => { if (!f.hz) return; const x = W - (n - i) * (W / 400); const y = H - 6 - clamp((ftom(f.hz) - 40) / 70, 0, 1) * (H - 12); g.fillStyle = f.self ? '#5b8fd1' : '#f1e3c4'; g.fillRect(x - 1.5, y - 1.5, 3, 3); });
    if (A.state === 'active') { g.fillStyle = 'rgba(224,160,80,0.12)'; g.fillRect(0, 0, W, H); }
  },
  renderRep() {
    const top = [...ST.motifs].sort((a, b) => b.w - a.w).slice(0, 30); const el = $('#rep');
    if (!top.length) { el.innerHTML = '<div class="hint">nothing learned yet — whistle at it</div>'; return; }
    el.innerHTML = '';
    for (const m of top) {
      const row = document.createElement('div'); row.className = 'motif';
      const cv = document.createElement('canvas'); cv.width = 280; cv.height = 52;
      row.innerHTML = `<span>#${m.id}</span>`; row.appendChild(cv);
      const info = document.createElement('span'); info.textContent = `w ${m.w.toFixed(2)}${m.mus != null ? ' · mus ' + m.mus.toFixed(2) : ''} · heard ${m.hits} · sung ${m.sung || 0}${m.label ? ' · ' + m.label : ''}`; row.appendChild(info);
      row.onclick = () => { if (A.ctx) O.answer(m); };
      el.appendChild(row);
      const g = cv.getContext('2d'); let pp = 0; const rels = m.toks.map(t => (pp += t.iv)); const lo = Math.min(...rels), hi = Math.max(...rels, lo + 6);
      const tot = m.toks.reduce((a, t) => a + t.du, 0); let x = 4;
      m.toks.forEach((t, i) => { const w = t.du / tot * 270; const y = 46 - (rels[i] - lo) / (hi - lo) * 40; g.fillStyle = '#e0a050'; g.fillRect(x, y - 3, Math.max(3, w - 2), 5); x += w; });
    }
  },
  renderGems() {
    const el = $('#gems'); if (!el) return;
    const esc = x => String(x).replace(/</g, '&lt;');
    const head = `<div class="hint">${ST.gems.length} of ${S.maxGems} gems · ${ST.gemCands.length} candidate${ST.gemCands.length === 1 ? '' : 's'} waiting${ST.gemCands.length ? ` · judged ${S.gemEveryMin} min after the last judgement` : ''}</div>`;
    el.innerHTML = head + ST.gems.map(g => { let p = g.first; const notes = g.toks.map(t => noteName(p += t.iv, false)).join(' ');
      return `<div class="sec gem" data-g="${g.id}"><b>${esc(g.name)}</b>${g.known ? ` <i>(${esc(g.known)})</i>` : ''} · mus ${g.mus.toFixed(2)} · heard ${g.heard || 1}<br>${esc(notes)}<br><span class="hint">${esc(g.reason)}</span><br><button data-sing="${g.id}">Sing</button><button data-del="${g.id}">Remove</button></div>`; }).join('');
    el.querySelectorAll('[data-sing]').forEach(b => b.onclick = () => { const g = ST.gems.find(x => x.id === +b.dataset.sing); if (g && A.ctx) O.answer({ ...gemAsMotif(g) }); });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const i = ST.gems.findIndex(x => x.id === +b.dataset.del); if (i >= 0) { log(`gem removed by hand: “${ST.gems[i].name}”`); ST.gems.splice(i, 1); ST.learnRev++; saveState(); this.renderGems(); } });
  },
  renderComp() {
    const vs = ST.comp.versions, sel = $('#verSel');
    sel.innerHTML = vs.map((v, i) => `<option value="${i}">${i + 1}. ${v.kind === 'score' ? '[score]' : '[plan]'} ${new Date(v.t).toLocaleString('en-GB')} — ${v.arr.title.replace(/</g, '&lt;')}</option>`).join('');
    if (!vs.length) { $('#comp').innerHTML = '<div class="hint">no composition yet</div>'; return; }
    const i = this.selVer >= 0 && this.selVer < vs.length ? this.selVer : vs.length - 1; sel.value = i;
    const v = vs[i], a = v.arr, r = renderComp(v), mins = r.beats * 60 / r.tempo / 60;
    const esc = s => String(s).replace(/</g, '&lt;');
    if (v.kind === 'score') {
      const rp = v.report || { gems: [], sections: [], derivedPct: 0 };
      $('#comp').innerHTML = `<p><b>${esc(a.title)}</b> <span class="hint">[written score]</span><br>${keyName(r.key)} · ${r.timeSig.n}/${r.timeSig.d} · ♩=${r.tempo} · ${mins.toFixed(1)} min · ${esc(v.source)} · plasticity ${(v.plasticity || 0).toFixed(2)}</p>` +
        (rp.barCheck ? `<div class="hint">${rp.barCheck.bars} bars · ${rp.barCheck.checked ? (rp.barCheck.checked - rp.barCheck.wrong) + ' of ' + rp.barCheck.checked + ' inner bars fit the metre' : ''}${rp.revised ? ' · revised once after checking' : ''}${rp.problems && rp.problems.length ? ' · still: ' + esc(rp.problems.join('; ')) : ''}</div>` : '') +
        `<p>${rp.derivedPct}% of ${rp.melodyNotes} melody notes belong to five-note figures found in the visitors' material (as heard, transposed, inverted or reversed).</p>` +
        (rp.gems.length ? `<div class="hint">gems: ${rp.gems.map(g => `${g.id} ${g.status}${g.bar ? ' (bar ' + g.bar + ')' : ''}`).join(' · ')}</div>` : '') +
        (v.derivation || []).map((d, k) => { const c = rp.sections[k] && rp.sections[k].match; return `<div class="sec">bars ${esc(d.bars)} — ${esc(d.source)} · ${esc(d.treatment)}${c ? ` · matched ${c.longest} of ${c.of} notes${c.how && c.how !== 'as' ? ' ' + c.how : ''}` : ''}${d.note ? '<br><span class="hint">' + esc(d.note) + '</span>' : ''}</div>`; }).join('') +
        (a.thought ? `<p><i>“${esc(a.thought)}”</i></p>` : '') + (a.rationale ? `<p class="hint">${esc(a.rationale)}</p>` : '') +
        `<details><summary>ABC</summary><pre style="white-space:pre-wrap">${esc(v.abc)}</pre></details>`;
      return;
    }
    $('#comp').innerHTML = `<p><b>${esc(a.title)}</b> <span class="hint">[plan]</span><br>${keyName(v.key)} · ♩=${a.tempo} · ${mins.toFixed(1)} min · ${esc(v.source)} · plasticity ${(v.plasticity || 0).toFixed(2)}</p>` +
      a.sections.map(s => `<div class="sec">${esc(s.name)} — #${s.motif}, ${s.bars} bars, ${s.transform}${s.transpose ? ', ' + (s.transpose > 0 ? '+' : '') + s.transpose : ''}, ${s.dynamics}, ${s.texture} · ${s.harmony.map(esc).join(' ')}</div>`).join('') +
      (a.thought ? `<p><i>“${esc(a.thought)}”</i></p>` : '') + (a.rationale ? `<p class="hint">${esc(a.rationale)}</p>` : '');
  }
};
async function listMics() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
    const sel = $('#panel select[data-k="micDevice"]');
    sel.innerHTML = '<option value="">default</option>' + devs.map(d => `<option value="${d.deviceId}">${(d.label || 'microphone').replace(/</g, '&lt;')}</option>`).join('');
    sel.value = S.micDevice;
  } catch (e) {}
}
function toggleFull() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }

function updateDiag() {
  const el = $('#diag'); if (!S.showDiag) { el.hidden = true; return; } el.hidden = false;
  const live = A.live || { db: -120, hz: 0 }; const maxS = S.threshold * 3;
  const bar = clamp(A.sal / maxS, 0, 1) * 100, thr = clamp(S.threshold / maxS, 0, 1) * 100;
  const note = live.hz ? noteName(Math.round(ftom(live.hz)), false) + (live.self ? ' (own voice)' : '') : '—';
  const age = A.lastVerdictT ? Math.round((Date.now() - A.lastVerdictT) / 1000) + ' s ago' : '';
  el.innerHTML = `<div class="bar"><i style="width:${bar}%;background:${A.state === 'active' ? '#e8a54e' : '#b9a27e'}"></i><b style="left:${thr}%"></b></div>` +
    `<div>${!A.started ? 'asleep — click to wake' : !A.micOk ? 'no microphone — ' + (A.micErr || '') : A.state === 'active' ? 'LISTENING TO YOU' : 'waiting'} · level ${live.db.toFixed(0)} dB · pitch ${note}</div>` +
    `<div>last: ${A.lastVerdict ? A.lastVerdict + ' · ' + age : 'nothing noticed yet'}</div>` +
    (A.lastNotes ? `<div>notes: ${A.lastNotes}${A.lastMus != null ? ' · musicality ' + A.lastMus.toFixed(2) : ''}</div>` : '') + `<div>${ST.motifs.length} phrases · ${SAMPLES.length} sounds · plasticity ${plasticity().toFixed(2)}${O.roomQuiet() ? '' : ' · waiting for the room to finish'}${A.yam ? '' : ' · no YAMNet'}</div>`;
}

/* ---------------- boot ---------------- */
let idleT = 0;
addEventListener('pointermove', () => { document.body.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('idle'), 3000); });
(async function boot() {
  P.init();
  await V.init();
  $('#wake').addEventListener('click', () => wake());
  if (S.autostart) {
    try { const c = new AudioContext(); if (c.state === 'running') { c.close(); wake(); } else c.close(); } catch (e) {}
  }
  setInterval(decayTick, 60000);
  setInterval(updateDiag, 100);
  setInterval(() => { if (A.started) estimateKey(); }, 3000);
  setInterval(() => {
    if (S.autoArrange && A.started && !A.asleep && ST.motifs.length >= 2 && ST.learnRev !== ST.arrangedRev && Date.now() - Math.max(ST.lastArrange, ST.runStart) > S.arrangeEveryMin * 60000) arrange();
    if (S.gemsOn && A.started && ST.gemCands.length && Date.now() - ST.lastJudge > S.gemEveryMin * 60000) judgeGems();
  }, 30000);
  log('ready — click the painting to wake the machine');
})();
