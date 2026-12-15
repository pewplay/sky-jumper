// ================================================================
//  SKY JUMPER — PewPlay original, revised.
//  Bounce from platform to platform ever higher: grassy planks,
//  sliding blue platforms, cracked planks, springs and birds,
//  from blue morning to starry night. Screen edges wrap.
//  Classic keeps the original numbers (gravity 1350, bounce -640,
//  spring -1150, platform width 70, gaps and odds as before);
//  Gentle widens and calms, Turbo scores x1.5 with wider gaps.
//  All graphics and sounds are generated in code. No network.
// ================================================================
(function () {
  'use strict';

  var VW = 400;                 // logical world width (original)
  var GRAV = 1350, BOUNCE = -640, SPRING = -1150, STOMP = -700;
  var STEP = 1 / 120;           // fixed simulation step
  var MODES = [
    { name: 'Gentle',  w: 86, gapMin: 50, gapMax: 78,  gapGrow: 40, spring: 0.10, birds: 450, mult: 1,   bestKey: 'best-gentle' },
    { name: 'Classic', w: 70, gapMin: 60, gapMax: 85,  gapGrow: 70, spring: 0.07, birds: 300, mult: 1,   bestKey: 'best' },
    { name: 'Turbo',   w: 64, gapMin: 66, gapMax: 95,  gapGrow: 80, spring: 0.06, birds: 250, mult: 1.5, bestKey: 'best-turbo' }
  ];

  // ── storage: old keys keep their names and JSON formats ──────
  function storeGet(key, fallback) {
    try {
      var v = localStorage.getItem('sky-jumper:' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function storeSet(key, value) {
    try { localStorage.setItem('sky-jumper:' + key, JSON.stringify(value)); } catch (e) { /* full/blocked */ }
  }
  function storeDel(key) {
    try { localStorage.removeItem('sky-jumper:' + key); } catch (e) { /* ignore */ }
  }

  // ── seeded RNG so a climb can be saved and resumed exactly ───
  var rngState = 1;
  function rng() {
    rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rand(a, b) { return a + rng() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ── sound: tiny WebAudio synth, generated in code ────────────
  var ac = null, master = null;
  var muted = !!storeGet('muted', false);
  function audio() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.5;
      master.connect(ac.destination);
    } catch (e) { ac = null; }
    return ac;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (!audio() || muted) return;
    var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.07, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (!audio() || muted) return;
    var t = ac.currentTime, n = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 1500;
    var g = ac.createGain(); g.gain.value = vol || 0.08;
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  var sfx = {
    bounce: function () { tone(420 + Math.random() * 60, 0.06, 'triangle', 0.06); },
    spring: function () { tone(300, 0.25, 'sine', 0.08, 1200); },
    crack: function () { noise(0.15, 0.08, 1500); },
    stomp: function () { tone(700, 0.1, 'square', 0.05); },
    fall: function () { tone(500, 0.6, 'sine', 0.07, 120); },
    mile: function () { tone(660, 0.09, 'triangle', 0.06); setTimeout(function () { tone(880, 0.12, 'triangle', 0.06); }, 90); },
    click: function () { tone(520, 0.05, 'triangle', 0.05); }
  };

  // ── DOM ───────────────────────────────────────────────────────
  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var hud = $('hud'), chipMain = $('chip-main'), chipBest = $('chip-best'), chipMode = $('chip-mode');
  var msgEl = $('msg'), keysHint = $('keys-hint'), corner = $('corner'), pad = $('pad');
  var startEl = $('start'), overlay = $('overlay');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    layout();
  }
  window.addEventListener('resize', resize);

  // ── state ─────────────────────────────────────────────────────
  var mode = clamp(storeGet('mode', 1) | 0, 0, 2);
  var state = 'menu';           // menu | play | pause | over
  var plats = [], hero = null, camY = 0, maxY = 0, clouds = [], birds = [];
  var bounces = 0, springs = 0, stomps = 0, lastMile = 0, birdWarned = false, lastGenBreak = false;
  var overAt = 0, geo = { s: 1, x0: 0 };
  var keys = {}, pointerX = null, tiltX = 0, padDir = 0;
  var msgTimer = 0, hintShown = false;

  function M() { return MODES[mode]; }
  function metres() { return Math.max(0, Math.floor(-maxY / 10)); }
  function points() { return Math.round(metres() * M().mult); }
  function best() { return storeGet(M().bestKey, 0) || 0; }

  function announce(text) { $('sr-status').textContent = text; }
  function showMsg(text, ms) {
    msgEl.textContent = text; msgEl.classList.remove('hidden');
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { msgEl.classList.add('hidden'); }, ms || 1600);
    announce(text);
  }

  // ── world generation (original odds, per-mode tweaks) ────────
  function newPlat(y) {
    var h = -y / 100;                       // height in "metres"-ish
    var r = rng(), kind = 'wood';
    if (h > 20 && r < Math.min(0.25, h / 400)) kind = 'move';
    else if (h > 10 && r < 0.12 + Math.min(0.15, h / 600)) kind = 'break';
    if (lastGenBreak && kind === 'break') kind = 'wood'; // never two cracked in a row
    var w = M().w;
    return {
      x: rand(10, VW - w - 10), y: y, w: w, kind: kind,
      vx: kind === 'move' ? rand(40, 90) * (rng() < 0.5 ? -1 : 1) : 0,
      spring: kind !== 'break' && rng() < M().spring, broken: 0
    };
  }
  function pushPlat(p) {
    plats.push(p);
    if (p.kind === 'break') {
      // a solid companion at the same height: the climb is always
      // possible, the cracked plank is a trap beside the real step
      plats.push({ x: (p.x + VW / 2) % (VW - p.w), y: p.y, w: p.w, kind: 'wood', vx: 0, spring: false, broken: 0 });
    }
  }
  function prep(seed) {
    rngState = (seed == null ? (Math.random() * 0xffffffff) : seed) | 0;
    plats = [];
    var w = M().w;
    plats.push({ x: VW / 2 - w / 2, y: 600, w: w, kind: 'wood', vx: 0, spring: false, broken: 0 });
    var y = 560;
    while (y > -800) { pushPlat(newPlat(y)); y -= rand(55, 90); }
    hero = { x: VW / 2, y: 560, vy: -620, vx: 0, face: 1, squash: 0 };
    camY = 0; maxY = 0; birds = []; tiltX = 0; pointerX = null; padDir = 0;
    bounces = 0; springs = 0; stomps = 0; lastMile = 0; birdWarned = false; lastGenBreak = false;
    clouds = [];
    for (var i = 0; i < 10; i++) clouds.push({ x: rng() * VW, y: rng() * 1400 - 800, s: rand(0.6, 1.4), d: rand(0.2, 0.6) });
  }

  // ── Continue autosave ─────────────────────────────────────────
  function save() {
    if (state !== 'play' && state !== 'pause') return;
    storeSet('save', {
      mode: mode, rng: rngState, plats: plats, hero: hero, camY: camY,
      maxY: maxY, birds: birds, clouds: clouds, bounces: bounces,
      springs: springs, stomps: stomps, lastMile: lastMile, lastGenBreak: lastGenBreak
    });
    refreshContinue();
  }
  function loadSave() {
    var s = storeGet('save', null);
    if (!s || !s.hero || !s.plats) return false;
    mode = clamp(s.mode | 0, 0, 2); rngState = s.rng | 0;
    plats = s.plats; hero = s.hero; camY = s.camY; maxY = s.maxY;
    birds = s.birds || []; clouds = s.clouds || [];
    bounces = s.bounces || 0; springs = s.springs || 0;
    stomps = s.stomps || 0; lastMile = s.lastMile || 0;
    birdWarned = birds.length > 0; lastGenBreak = !!s.lastGenBreak;
    return true;
  }
  function refreshContinue() {
    var s = storeGet('save', null);
    var btn = $('btn-continue');
    if (s && s.hero) {
      var m = Math.max(0, Math.floor(-(s.maxY || 0) / 10));
      btn.textContent = 'Continue climb — ' + MODES[clamp(s.mode | 0, 0, 2)].name + ', ' + m + ' m';
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
  }

  // ── flow ──────────────────────────────────────────────────────
  function showPlayUI(on) {
    hud.classList.toggle('hidden', !on);
    corner.classList.toggle('hidden', !on);
    pad.classList.toggle('hidden', !on);
    keysHint.classList.toggle('hidden', !on);
  }
  function startGame(newMode, seed) {
    if (newMode != null) { mode = newMode; storeSet('mode', mode); }
    prep(seed);
    storeSet('played', (storeGet('played', 0) || 0) + 1);
    storeDel('save');
    enterPlay();
    announce(M().name + ' climb started. Steer left and right to land on platforms.');
  }
  function enterPlay() {
    state = 'play';
    startEl.classList.add('hidden');
    overlay.classList.add('hidden');
    showPlayUI(true);
    updateHud();
    canvas.focus && canvas.setAttribute('tabindex', '-1');
  }
  function toMenu() {
    if (state === 'play' || state === 'pause') save();
    state = 'menu';
    overlay.classList.add('hidden');
    showPlayUI(false);
    startEl.classList.remove('hidden');
    refreshStart();
  }
  function pause() {
    if (state !== 'play') return;
    state = 'pause'; save();
    $('ov-title').textContent = 'Paused';
    $('ov-name').textContent = 'Sky Jumper';
    $('ov-text').textContent = 'You are ' + metres() + ' m up in ' + M().name + '. The critter is frozen mid-bounce.';
    fillStats();
    $('ov-primary').textContent = 'Resume';
    $('ov-secondary').textContent = 'Main menu';
    overlay.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function resume() {
    if (state !== 'pause') return;
    state = 'play'; overlay.classList.add('hidden');
  }
  function fillStats() {
    var unit = M().mult > 1 ? ' pts' : ' m';
    $('ov-stats').innerHTML =
      '<div class="ov-stat"><b>' + metres() + ' m</b><span>Height</span></div>' +
      '<div class="ov-stat"><b>' + points() + unit + '</b><span>Score</span></div>' +
      '<div class="ov-stat"><b>' + bounces + '</b><span>Bounces</span></div>' +
      '<div class="ov-stat"><b>' + springs + '</b><span>Springs</span></div>';
  }
  function fall() {
    state = 'over'; overAt = performance.now();
    storeDel('save'); refreshContinue();
    var s = points(), rec = s > best() && s > 0;
    if (rec) storeSet(M().bestKey, s);
    sfx.fall();
    var unit = M().mult > 1 ? ' points' : ' metres';
    $('ov-title').textContent = rec ? 'New best!' : 'You fell!';
    $('ov-name').textContent = 'Sky Jumper';
    $('ov-text').textContent = 'You climbed ' + metres() + ' m in ' + M().name +
      (M().mult > 1 ? ' — ' + s + ' points with the Turbo bonus.' : '.') +
      ' Best: ' + Math.max(best(), s) + unit + '.' +
      (stomps ? ' Birds stomped: ' + stomps + '.' : '');
    fillStats();
    $('ov-primary').textContent = 'Jump again';
    $('ov-secondary').textContent = 'Main menu';
    setTimeout(function () {
      if (state !== 'over') return;
      overlay.classList.remove('hidden');
      $('ov-primary').focus();
    }, reduced ? 150 : 700);
    announce('You fell at ' + metres() + ' metres.' + (rec ? ' New best!' : ''));
    updateHud();
  }

  // ── simulation (fixed step, original numbers) ────────────────
  function steerTarget() {
    var target = 0;
    if (keys.ArrowLeft || keys.KeyA) target = -1;
    if (keys.ArrowRight || keys.KeyD) target = 1;
    if (padDir) target = padDir;
    if (pointerX !== null) target = clamp((pointerX - hero.x) / 60, -1, 1);
    if (Math.abs(tiltX) > 0.05) target = clamp(tiltX * 2.2, -1, 1);
    return target;
  }
  function update(dt) {
    if (state !== 'play' || !hero) return;
    var target = steerTarget();
    hero.vx = lerp(hero.vx, target * 330, Math.min(1, dt * 10));
    if (target) hero.face = target > 0 ? 1 : -1;
    hero.x += hero.vx * dt;
    if (hero.x < -15) hero.x += VW + 30;
    if (hero.x > VW + 15) hero.x -= VW + 30;
    hero.vy += GRAV * dt;
    var prevY = hero.y;
    hero.y += hero.vy * dt;
    hero.squash = Math.max(0, hero.squash - dt * 5);

    for (var i = 0; i < plats.length; i++) {
      var p = plats[i];
      if (p.kind === 'move') {
        p.x += p.vx * dt;
        if (p.x < 0) { p.x = 0; p.vx = Math.abs(p.vx); }
        if (p.x + p.w > VW) { p.x = VW - p.w; p.vx = -Math.abs(p.vx); }
      }
      if (p.broken) p.broken += dt;
      if (hero.vy > 0 && !p.broken && prevY <= p.y && hero.y >= p.y &&
          hero.x > p.x - 12 && hero.x < p.x + p.w + 12) {
        if (p.kind === 'break') {
          p.broken = 0.001; sfx.crack();
          showMsg('Cracked plank — no bounce!', 1100);
          continue;
        }
        hero.y = p.y;
        var onSpring = p.spring && Math.abs(hero.x - (p.x + p.w * 0.7)) < 18;
        hero.vy = onSpring ? SPRING : BOUNCE;
        hero.squash = 1; bounces++;
        if (onSpring) { springs++; sfx.spring(); showMsg('Boing!', 700); }
        else sfx.bounce();
      }
    }
    maxY = Math.min(maxY, hero.y - 560);
    var want = hero.y - 330;
    if (want < camY) camY = want;

    var top = Infinity;
    for (var j = 0; j < plats.length; j++) if (plats[j].y < top) top = plats[j].y;
    if (!isFinite(top)) top = camY;
    while (top > camY - 200) {
      // fairness cap: a normal bounce rises ~152, so spacing never
      // exceeds 145, and the solid after a cracked plank is close
      var gap = rand(M().gapMin, M().gapMax + Math.min(M().gapGrow, -top / 120));
      gap = Math.min(gap, lastGenBreak ? 100 : 145);
      top -= gap;
      var np = newPlat(top);
      lastGenBreak = np.kind === 'break';
      pushPlat(np);
    }
    plats = plats.filter(function (p) { return p.y < camY + 760 && !(p.broken > 0.6); });
    for (var c = 0; c < clouds.length; c++) {
      if (clouds[c].y - camY * clouds[c].d > 900) { clouds[c].y -= 1500; clouds[c].x = rng() * VW; }
    }

    // birds arrive high up (original: past 300 m in Classic)
    if (metres() > M().birds && rng() < dt * 0.15 && birds.length < 2) {
      var fromLeft = rng() < 0.5;
      birds.push({ x: fromLeft ? -40 : VW + 40, y: camY + rand(40, 260), vx: fromLeft ? 110 : -110 });
      if (!birdWarned) { birdWarned = true; showMsg('Birds! Stomp from above or dodge.', 1800); }
      else announce('A bird is crossing.');
    }
    for (var b = 0; b < birds.length; b++) {
      var bird = birds[b];
      bird.x += bird.vx * dt;
      if (Math.hypot(bird.x - hero.x, bird.y - (hero.y - 18)) < 26) {
        if (hero.vy > 0 && hero.y - 18 < bird.y) { // feet above the bird's centre
          hero.vy = STOMP; bird.dead = true; stomps++;
          sfx.stomp(); showMsg('Stomp!', 800);
        } else { fall(); return; }
      }
    }
    birds = birds.filter(function (x) { return !x.dead && x.x > -60 && x.x < VW + 60; });

    var mile = Math.floor(metres() / 250);
    if (mile > lastMile) {
      lastMile = mile; sfx.mile();
      showMsg(mile * 250 + ' m up!', 1400);
    }
    if (hero.y - camY > 720) fall();
    updateHud();
  }
  function updateHud() {
    chipMain.textContent = '▲ ' + metres() + ' m';
    var unit = M().mult > 1 ? ' pts' : ' m';
    chipBest.textContent = '★ Best ' + Math.max(best(), points()) + unit;
    chipMode.textContent = M().name + (M().mult > 1 ? ' ×1.5' : '');
  }

  // ── drawing ───────────────────────────────────────────────────
  function layout() {
    var s = Math.min(W / VW, H / 620);
    geo = { s: s, x0: (W - VW * s) / 2 };
  }
  function parseCol(c) {
    if (c.charAt(0) === '#') {
      return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    }
    return c.match(/\d+/g).slice(0, 3).map(Number);
  }
  function mixHex(a, b, t) {
    var pa = parseCol(a), pb = parseCol(b);
    return 'rgb(' + pa.map(function (v, i) { return Math.round(v + (pb[i] - v) * t); }).join(',') + ')';
  }
  function ball(x, y, r, color) {
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
    g.addColorStop(0, mixHex(color, '#ffffff', 0.45));
    g.addColorStop(1, color);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  function cloud(x, y, s, dark) {
    ctx.fillStyle = dark ? 'rgba(200,205,240,.28)' : 'rgba(255,255,255,.85)';
    ctx.beginPath();
    ctx.arc(x, y, 22 * s, 0, 7); ctx.arc(x + 24 * s, y - 10 * s, 26 * s, 0, 7);
    ctx.arc(x + 52 * s, y, 20 * s, 0, 7); ctx.arc(x + 26 * s, y + 8 * s, 22 * s, 0, 7);
    ctx.fill();
    ctx.fillStyle = dark ? 'rgba(90,90,160,.18)' : 'rgba(180,210,235,.35)';
    ctx.beginPath(); ctx.ellipse(x + 26 * s, y + 18 * s, 44 * s, 8 * s, 0, 0, 7); ctx.fill();
  }
  function wood(x, y, w, h, base, darkLine) {
    ctx.fillStyle = base;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    ctx.strokeStyle = darkLine; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + h * 0.38); ctx.quadraticCurveTo(x + w / 2, y + h * 0.3, x + w - 4, y + h * 0.42);
    ctx.moveTo(x + 4, y + h * 0.72); ctx.quadraticCurveTo(x + w / 2, y + h * 0.8, x + w - 4, y + h * 0.66);
    ctx.stroke();
  }
  function platform(p) {
    var s = geo.s, x = geo.x0 + p.x * s, y = (p.y - camY) * s, w = p.w * s, h = 12 * s;
    if (y < -40 || y > H + 40) return;
    if (p.kind === 'break') {
      var k = p.broken ? p.broken * 2 : 0;
      ctx.save(); ctx.globalAlpha = 1 - clamp(p.broken * 1.6, 0, 1);
      for (var half = 0; half < 2; half++) {
        ctx.save();
        ctx.translate(x + (half ? w * 0.75 : w * 0.25), y + h / 2 + k * k * 160 * s);
        ctx.rotate((half ? 1 : -1) * k * 0.8);
        wood(-w / 4, -h / 2, w / 2 - 2, h, '#a5714a', 'rgba(107,68,38,.7)');
        ctx.restore();
      }
      ctx.restore();
      if (!p.broken) {
        // crack + ✕ marks: never colour alone
        ctx.strokeStyle = 'rgba(60,30,10,.75)'; ctx.lineWidth = Math.max(1.5, 2 * s);
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2 - 3 * s, y + h / 2); ctx.lineTo(x + w / 2 + 2 * s, y + h);
        var cx1 = x + w * 0.22, cx2 = x + w * 0.8, cy = y + h / 2, r = 3.4 * s;
        ctx.moveTo(cx1 - r, cy - r); ctx.lineTo(cx1 + r, cy + r);
        ctx.moveTo(cx1 + r, cy - r); ctx.lineTo(cx1 - r, cy + r);
        ctx.moveTo(cx2 - r, cy - r); ctx.lineTo(cx2 + r, cy + r);
        ctx.moveTo(cx2 + r, cy - r); ctx.lineTo(cx2 - r, cy + r);
        ctx.stroke();
      }
      return;
    }
    // soft shadow under the plank
    ctx.fillStyle = 'rgba(20,30,70,.18)';
    ctx.beginPath(); ctx.ellipse(x + w / 2, y + h + 6 * s, w * 0.45, 4 * s, 0, 0, 7); ctx.fill();
    if (p.kind === 'move') {
      var g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, '#9fdcff'); g.addColorStop(1, '#3a8fd0');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.fillRect(x + 6 * s, y + 2 * s, w - 12 * s, 2 * s);
      // ⇄ arrows so sliding reads without colour
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.6, 2.2 * s); ctx.lineCap = 'round';
      var my = y + h / 2, mx = x + w / 2, aw = 13 * s, ah = 4.5 * s;
      ctx.beginPath();
      ctx.moveTo(mx - aw, my); ctx.lineTo(mx + aw, my);
      ctx.moveTo(mx - aw, my); ctx.lineTo(mx - aw + ah, my - ah);
      ctx.moveTo(mx - aw, my); ctx.lineTo(mx - aw + ah, my + ah);
      ctx.moveTo(mx + aw, my); ctx.lineTo(mx + aw - ah, my - ah);
      ctx.moveTo(mx + aw, my); ctx.lineTo(mx + aw - ah, my + ah);
      ctx.stroke();
    } else {
      wood(x, y, w, h, '#b7854f', 'rgba(122,75,34,.65)');
      ctx.fillStyle = '#5fbf4a';
      ctx.beginPath(); ctx.roundRect(x - 2 * s, y - 3 * s, w + 4 * s, 6 * s, 3 * s); ctx.fill();
      ctx.fillStyle = '#7fd86a';
      ctx.fillRect(x + 2 * s, y - 3 * s, w - 4 * s, 2 * s);
    }
    if (p.spring) {
      var sx = x + w * 0.7, sy = y;
      ctx.strokeStyle = '#9aa4b0'; ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      for (var q = 0; q < 4; q++) {
        ctx.moveTo(sx - 7 * s, sy - q * 4 * s);
        ctx.lineTo(sx + 7 * s, sy - (q + 0.5) * 4 * s);
      }
      ctx.stroke();
      ctx.fillStyle = '#e8463c';
      ctx.beginPath(); ctx.roundRect(sx - 9 * s, sy - 18 * s, 18 * s, 4 * s, 2 * s); ctx.fill();
    }
  }
  function critter(x, y, s, face, squash, vy) {
    var sq = 1 + (reduced ? squash * 0.1 : squash * 0.25);
    var st = 1 - squash * 0.18 + (vy < -600 ? 0.06 : 0);
    ctx.save(); ctx.translate(x, y); ctx.scale(face * sq, st);
    ctx.fillStyle = '#e06a3c';
    ctx.beginPath();
    ctx.ellipse(-7 * s, -2 * s, 6 * s, 3 * s, 0, 0, 7);
    ctx.ellipse(8 * s, -2 * s, 6 * s, 3 * s, 0, 0, 7);
    ctx.fill();
    ball(0, -18 * s, 17 * s, '#ff7a59');
    ctx.fillStyle = '#ffd7b8';
    ctx.beginPath(); ctx.ellipse(3 * s, -12 * s, 9 * s, 8 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(5 * s, -24 * s, 6 * s, 7 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1d1d24';
    ctx.beginPath(); ctx.arc(7 * s, -23 * s + (vy > 0 ? 2 * s : -1 * s), 3 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(8 * s, -25 * s, 1 * s, 0, 7); ctx.fill();
    ctx.strokeStyle = '#c9512f'; ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.moveTo(-4 * s, -33 * s);
    ctx.quadraticCurveTo(-8 * s, -44 * s, -2 * s, -46 * s); ctx.stroke();
    ball(-2 * s, -46 * s, 3.5 * s, '#ffd23f');
    ctx.restore();
  }
  function drawBird(b, time) {
    var s = geo.s, x = geo.x0 + b.x * s, y = (b.y - camY) * s;
    var f = reduced ? 0 : Math.sin(time * 14) * 8 * s;
    ctx.save(); ctx.translate(x, y); if (b.vx < 0) ctx.scale(-1, 1);
    ball(0, 0, 11 * s, '#4a3a5a');
    ctx.fillStyle = '#3a2a4a';
    ctx.beginPath(); ctx.moveTo(-4 * s, 0); ctx.lineTo(-16 * s, -8 * s - f); ctx.lineTo(4 * s, -2 * s); ctx.fill();
    ctx.fillStyle = '#ffb13b';
    ctx.beginPath(); ctx.moveTo(10 * s, -2 * s); ctx.lineTo(18 * s, 0); ctx.lineTo(10 * s, 3 * s); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(5 * s, -4 * s, 3 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(6 * s, -4 * s, 1.5 * s, 0, 7); ctx.fill();
    ctx.restore();
  }
  function draw(time) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!hero) prep(7);
    layout();
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    // sky changes with height: morning → sunset → starry night;
    // the dark theme starts at dusk.
    var h = clamp(metres() / 2500 + (dark ? 0.45 : 0), 0, 1);
    var top = mixHex(mixHex('#4fa8e8', '#ff9a6a', clamp(h * 2, 0, 1)), '#1a1440', clamp(h * 2 - 1, 0, 1));
    var bot = mixHex(mixHex('#bfe6ff', '#ffd2a8', clamp(h * 2, 0, 1)), '#3a2a70', clamp(h * 2 - 1, 0, 1));
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (h > 0.5) {
      for (var k = 0; k < 60; k++) {
        ctx.fillStyle = 'rgba(255,255,255,' + ((h - 0.5) * 1.6 * (0.4 + (k % 5) / 8)).toFixed(3) + ')';
        var sx = (k * 137.3) % W, sy = ((k * 89.1 - camY * 0.05) % H + H) % H;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
    }
    var s = geo.s, x0 = geo.x0;
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      cloud(x0 + c.x * s, (c.y - camY * c.d) * s, c.s * s, h > 0.6);
    }
    if (x0 > 0) {
      ctx.fillStyle = dark ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.10)';
      ctx.fillRect(0, 0, x0, H); ctx.fillRect(x0 + VW * s, 0, x0, H);
    }
    for (var j = 0; j < plats.length; j++) platform(plats[j]);
    for (var b = 0; b < birds.length; b++) drawBird(birds[b], time);
    if (hero && !(state === 'over' && hero.y - camY > 760)) {
      var hx = x0 + hero.x * s, hy = (hero.y - camY) * s;
      critter(hx, hy, s, hero.face, hero.squash, hero.vy);
      // wrapped copy peeking in from the other edge
      if (hero.x < 20) critter(hx + VW * s, hy, s, hero.face, hero.squash, hero.vy);
      if (hero.x > VW - 20) critter(hx - VW * s, hy, s, hero.face, hero.squash, hero.vy);
    }
  }

  // ── main loop: fixed-step simulation, render each frame ──────
  var lastT = 0, acc = 0, saveTick = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (t - lastT) / 1000 || 0);
    lastT = t;
    if (state === 'play') {
      acc += dt;
      var n = 0;
      while (acc >= STEP && n < 24) { update(STEP); acc -= STEP; n++; }
      if (n === 24) acc = 0;
      saveTick += dt;
      if (saveTick > 2) { saveTick = 0; save(); }
    } else acc = 0;
    draw(t / 1000);
  }

  // ── input ─────────────────────────────────────────────────────
  window.addEventListener('keydown', function (e) {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Space') e.preventDefault();
    keys[e.code] = true;
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (state === 'play') pause();
      else if (state === 'pause') resume();
    }
    if (state === 'play' && (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'ArrowUp' || e.code === 'KeyW') && !hintShown) {
      hintShown = true;
      showMsg('Jumping is automatic — just steer ◀ ▶', 1800);
    }
    if (state === 'menu' && (e.code === 'Enter' || e.code === 'Space') &&
        document.activeElement && document.activeElement.tagName !== 'BUTTON') {
      e.preventDefault(); startGame(mode);
    }
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; if (state === 'play') pause(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'play') pause();
  });

  function pointerWorldX(e) { return (e.clientX - geo.x0) / geo.s; }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'play') return;
    audio();
    pointerX = pointerWorldX(e);
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (pointerX !== null && state === 'play') pointerX = pointerWorldX(e);
  });
  function pointerEnd() { pointerX = null; }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);

  function bindPad(id, dir) {
    var el = $(id);
    function on(e) { e.preventDefault(); audio(); padDir = dir; el.classList.add('held'); }
    function off() { if (padDir === dir) padDir = 0; el.classList.remove('held'); }
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('keydown', function (e) { if (e.code === 'Enter' || e.code === 'Space') on(e); });
    el.addEventListener('keyup', off);
    el.addEventListener('blur', off);
  }
  bindPad('pad-left', -1);
  bindPad('pad-right', 1);

  // tilt steering (original), with the iOS permission dance
  window.addEventListener('deviceorientation', function (e) {
    if (e.gamma !== null && e.gamma !== undefined) {
      tiltX = clamp(e.gamma / 30, -1, 1) * (Math.abs(e.gamma) > 3 ? 1 : 0);
    }
  });
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    var tiltBtn = $('btn-tilt');
    tiltBtn.classList.remove('hidden');
    tiltBtn.addEventListener('click', function () {
      DeviceOrientationEvent.requestPermission().then(function (res) {
        if (res === 'granted') { tiltBtn.classList.add('hidden'); showMsg('Tilt steering on', 1400); }
        else showMsg('Tilt not allowed — touch and hold instead', 2200);
      }).catch(function () { showMsg('Tilt unavailable — touch and hold instead', 2200); });
    });
  }

  // ── start screen ──────────────────────────────────────────────
  function refreshStart() {
    for (var i = 0; i < 3; i++) $('mode-' + i).setAttribute('aria-pressed', i === mode ? 'true' : 'false');
    $('btn-play').textContent = 'Jump — ' + M().name;
    var g = storeGet('best-gentle', 0) || 0, c = storeGet('best', 0) || 0, t = storeGet('best-turbo', 0) || 0;
    var played = storeGet('played', 0) || 0;
    $('record').textContent =
      'Best — Gentle ' + g + ' m · Classic ' + c + ' m · Turbo ' + t + ' pts' +
      (played ? ' · ' + played + (played === 1 ? ' climb' : ' climbs') : '');
    refreshContinue();
  }
  for (var mi = 0; mi < 3; mi++) {
    (function (i) {
      $('mode-' + i).addEventListener('click', function () {
        mode = i; storeSet('mode', mode); sfx.click(); refreshStart();
      });
    })(mi);
  }
  $('btn-play').addEventListener('click', function () { audio(); sfx.click(); startGame(mode); });
  $('btn-continue').addEventListener('click', function () {
    audio(); sfx.click();
    if (loadSave()) { enterPlay(); announce('Climb resumed at ' + metres() + ' metres.'); }
    else { storeDel('save'); refreshContinue(); }
  });
  $('btn-pause').addEventListener('click', function () { if (state === 'play') pause(); });
  var soundBtn = $('btn-sound');
  function refreshSound() {
    soundBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  soundBtn.addEventListener('click', function () {
    muted = !muted; storeSet('muted', muted);
    if (master) master.gain.value = muted ? 0 : 0.5;
    refreshSound();
    if (!muted) sfx.click();
  });
  $('ov-primary').addEventListener('click', function () {
    audio(); sfx.click();
    if (state === 'pause') resume();
    else if (state === 'over') startGame(mode);
  });
  $('ov-secondary').addEventListener('click', function () { sfx.click(); toMenu(); });

  // ── deterministic scenes for screenshots / tests ─────────────
  function arrange(n) {
    startGame(n === 2 ? 2 : 1, 1234 + n * 777);
    // deterministic scene at the wanted height: shift the whole
    // world up, then let the real simulation run a few steps
    var targetM = [60, 1400, 2300][n] || 60;
    var dy = -targetM * 10;
    hero.y += dy; camY = hero.y - 330; maxY = hero.y - 560; lastMile = Math.floor(targetM / 250);
    plats.forEach(function (p) { p.y += dy; });
    clouds.forEach(function (c) { c.y += dy * c.d; });
    // make sure the frame shows the cast: a spring below, a slider
    // and a cracked plank above, a bird high up
    var below = plats.filter(function (p) { return p.y > hero.y; })
      .sort(function (a, b) { return a.y - b.y; })[0];
    if (below) { below.kind = 'wood'; below.spring = true; }
    var above = plats.filter(function (p) { return p.y < hero.y - 60; })
      .sort(function (a, b) { return b.y - a.y; });
    if (above[0]) { above[0].kind = 'move'; above[0].vx = 60; above[0].spring = false; }
    if (above[1]) { above[1].kind = 'break'; above[1].spring = false;
      plats.push({ x: (above[1].x + VW / 2) % (VW - above[1].w), y: above[1].y, w: above[1].w, kind: 'wood', vx: 0, spring: false, broken: 0 }); }
    if (n > 0) birds.push({ x: 90, y: hero.y - 150, vx: 110 });
    hero.vy = -520;
    for (var i = 0; i < 24; i++) update(STEP);
    state = 'play';
    overlay.classList.add('hidden');
    updateHud();
  }

  // ── boot ──────────────────────────────────────────────────────
  prep(7);
  resize();
  refreshStart();
  refreshSound();
  showPlayUI(false);
  requestAnimationFrame(frame);

  // small test/debug surface (also used by the screenshot recipe)
  window.__skyJumper = {
    state: function () {
      return {
        state: state, mode: mode, metres: metres(), points: points(),
        bounces: bounces, springs: springs, stomps: stomps,
        hero: hero && { x: hero.x, y: hero.y, vx: hero.vx, vy: hero.vy },
        camY: camY, plats: plats.length, birds: birds.length,
        kinds: plats.reduce(function (a, p) { a[p.kind] = (a[p.kind] || 0) + 1; return a; }, {})
      };
    },
    start: function (m, seed) { startGame(m == null ? mode : m, seed); },
    arrange: arrange,
    pause: pause, resume: resume, toMenu: toMenu,
    setHero: function (x, y, vy) { hero.x = x; hero.y = y; hero.vy = vy; hero.vx = 0; },
    setPointer: function (x) { pointerX = x; },
    addBird: function (x, y, vx) { birds.push({ x: x, y: y, vx: vx }); },
    plats: function () { return plats; },
    hero: function () { return hero; },
    step: function (n) { for (var i = 0; i < (n || 1); i++) update(STEP); }
  };
})();
