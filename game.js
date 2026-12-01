// ================================================================
//  SKY JUMPER — PewPlay
//  @bg #7cc7f2
//  @accent #ff7a59
//  @files art.js
//  Rimbalza da una piattaforma all'altra sempre più in alto.
//  Molle, piattaforme mobili e assi che si spezzano. Bordi a pacman.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;

  const GAME_ID = 'sky-jumper';
  const VW = 400;                       // larghezza logica del mondo

  let plats, hero, camY, maxY, over, best, clouds, birds, input, tiltX;
  let geo = {};

  function newPlat(y) {
    const h = -y / 100;                             // altezza in "metri"
    const r = Math.random();
    let kind = 'wood';
    if (h > 20 && r < Math.min(0.25, h / 400)) kind = 'move';
    else if (h > 10 && r < 0.12 + Math.min(0.15, h / 600)) kind = 'break';
    const p = { x: rand(10, VW - 80), y, w: 70, kind, vx: kind === 'move' ? rand(40, 90) * (Math.random() < 0.5 ? -1 : 1) : 0, spring: kind !== 'break' && Math.random() < 0.07, broken: 0 };
    return p;
  }
  function prep() {
    plats = [];
    let y = 560;
    plats.push({ x: VW / 2 - 35, y: 600, w: 70, kind: 'wood', vx: 0, spring: false, broken: 0 });
    while (y > -800) { plats.push(newPlat(y)); y -= rand(55, 90); }
    hero = { x: VW / 2, y: 560, vy: -620, vx: 0, face: 1, squash: 0 };
    camY = 0; maxY = 0; over = false; best = store.get('best', 0);
    clouds = Array.from({ length: 10 }, (_, i) => ({ x: Math.random() * VW, y: Math.random() * 1400 - 800, s: rand(0.6, 1.4), d: rand(0.2, 0.6) }));
    birds = []; tiltX = 0;
  }
  let auto = false;
  function start() { auto = false; prep(); store.set('played', store.get('played', 0) + 1); }
  const score = () => Math.max(0, Math.floor(-maxY / 10));

  function update(dt) {
    if (!plats || over) return;
    dt = Math.min(dt, 1 / 30);
    // input orizzontale: frecce, inclinazione o dito
    if (auto) {
      const apex = hero.y - (hero.vy < 0 ? hero.vy * hero.vy / 2700 : 0);
      const cand = plats.filter(q => q.kind !== 'break' && !q.broken && (hero.vy < 0 ? q.y >= apex - 5 && q.y < hero.y : q.y > hero.y)).sort((a, b) => (hero.vy < 0 ? a.y - b.y : a.y - b.y));
      const p = cand[0]; input = p ? p.x + p.w / 2 : null;
    }
    let target = 0;
    if (PP.keys.ArrowLeft || PP.keys.KeyA) target = -1;
    if (PP.keys.ArrowRight || PP.keys.KeyD) target = 1;
    if (input !== null && input !== undefined) target = clamp((input - hero.x) / 60, -1, 1);
    if (Math.abs(tiltX) > 0.05) target = clamp(tiltX * 2.2, -1, 1);
    hero.vx = lerp(hero.vx, target * 330, Math.min(1, dt * 10));
    if (target) hero.face = Math.sign(target);
    hero.x += hero.vx * dt;
    if (hero.x < -15) hero.x += VW + 30; if (hero.x > VW + 15) hero.x -= VW + 30;
    hero.vy += 1350 * dt;
    const prevY = hero.y;
    hero.y += hero.vy * dt;
    hero.squash = Math.max(0, hero.squash - dt * 5);
    // piattaforme
    for (const p of plats) {
      if (p.kind === 'move') { p.x += p.vx * dt; if (p.x < 0 || p.x + p.w > VW) p.vx *= -1; }
      if (p.broken) p.broken += dt;
      if (hero.vy > 0 && !p.broken && prevY <= p.y && hero.y >= p.y && hero.x > p.x - 12 && hero.x < p.x + p.w + 12) {
        if (p.kind === 'break') { p.broken = 0.001; sfx.noise(0.15, 0.08, 1500); continue; }
        hero.y = p.y; hero.vy = p.spring && Math.abs(hero.x - (p.x + p.w * 0.7)) < 18 ? -1150 : -640;
        hero.squash = 1;
        if (hero.vy < -1000) { sfx.tone(300, 0.25, 'sine', 0.08, 1200); PP.floatText('Boing!', hero.x * geo.s + geo.x0, (p.y - camY) * geo.s, '#ff7a59', 16); }
        else sfx.tone(420 + Math.random() * 60, 0.06, 'triangle', 0.07);
      }
    }
    maxY = Math.min(maxY, hero.y - 560);
    // telecamera: segue solo in salita
    const want = hero.y - 330;
    if (want < camY) camY = want;
    // nuove piattaforme sopra, via quelle sotto
    let top = Math.min(...plats.map(p => p.y));
    while (top > camY - 200) { top -= rand(60, 85 + Math.min(70, -top / 120)); plats.push(newPlat(top)); }
    plats = plats.filter(p => p.y < camY + 760 && !(p.broken > 0.6));
    for (const c of clouds) if (c.y - camY * c.d > 900) { c.y -= 1500; c.x = Math.random() * VW; }
    // uccelli (ostacoli) più in alto
    if (score() > 300 && Math.random() < dt * 0.15 && birds.length < 2) birds.push({ x: Math.random() < 0.5 ? -40 : VW + 40, y: camY + rand(40, 260), vx: 0 });
    for (const b of birds) { if (!b.vx) b.vx = b.x < 0 ? 110 : -110; b.x += b.vx * dt; if (Math.hypot(b.x - hero.x, b.y - (hero.y - 18)) < 26) { if (hero.vy > 0 && hero.y < b.y) { hero.vy = -700; b.dead = true; sfx.tone(700, 0.1, 'square', 0.06); PP.floatText('Stomp!', b.x * geo.s + geo.x0, (b.y - camY) * geo.s, '#fff', 15); } else return fall(); } }
    birds = birds.filter(b => !b.dead && b.x > -60 && b.x < VW + 60);
    if (hero.y - camY > 720) fall();
  }
  function fall() {
    if (auto) { hero.vy = -1150; hero.y = camY + 690; return; }
    over = true;
    const s = score(), rec = s > best;
    if (rec) { best = s; store.set('best', s); }
    sfx.tone(500, 0.6, 'sine', 0.07, 120);
    PP.game.overDelay = 700;
    PP.result({ title: 'You fell!', score: s, label: 'metres high', record: rec && s > 0, best });
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H;
    const s = Math.min(W / VW, H / 620);
    geo = { W, H, s, x0: (W - VW * s) / 2 };
  }
  function cloud(ctx, x, y, s) {
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.beginPath(); ctx.arc(x, y, 22 * s, 0, 7); ctx.arc(x + 24 * s, y - 10 * s, 26 * s, 0, 7); ctx.arc(x + 52 * s, y, 20 * s, 0, 7); ctx.arc(x + 26 * s, y + 8 * s, 22 * s, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(180,210,235,.35)'; ctx.beginPath(); ctx.ellipse(x + 26 * s, y + 18 * s, 44 * s, 8 * s, 0, 0, 7); ctx.fill();
  }
  function platform(ctx, p) {
    const s = geo.s, x = geo.x0 + p.x * s, y = (p.y - camY) * s, w = p.w * s, h = 12 * s;
    if (p.kind === 'break') {
      const k = p.broken ? p.broken * 2 : 0;
      ctx.save(); ctx.globalAlpha = 1 - clamp(p.broken * 1.6, 0, 1);
      for (const half of [0, 1]) {
        ctx.save(); ctx.translate(x + (half ? w * 0.75 : w * 0.25), y + h / 2 + k * 160 * s * k); ctx.rotate((half ? 1 : -1) * k * 0.8);
        ctx.beginPath(); ctx.roundRect(-w / 4, -h / 2, w / 2 - 2, h, 4); ctx.clip();
        A.fillTex(ctx, 'wood', { color: '#a5714a', dark: '#6b4426', rings: 26, seed: 4, warp: 0.4 }, -w / 4, -h / 2, w / 2, h);
        ctx.restore();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(60,30,10,.5)'; ctx.lineWidth = 1.5; if (!p.broken) { ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2 - 3, y + h / 2); ctx.lineTo(x + w / 2 + 2, y + h); ctx.stroke(); }
      return;
    }
    A.shadow(ctx, x + w / 2, y + h + 6 * s, w * 0.45, 4 * s, 0.25);
    if (p.kind === 'move') {
      const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#9fdcff'); g.addColorStop(1, '#3a8fd0');
      ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(x + 6, y + 2, w - 12, 2);
    } else {
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.clip();
      A.fillTex(ctx, 'wood', { color: '#b7854f', dark: '#7a4b22', rings: 26, seed: 3, warp: 0.4 }, x, y, w, h);
      ctx.restore();
      // erba sopra
      ctx.fillStyle = '#5fbf4a'; ctx.beginPath(); ctx.roundRect(x - 2, y - 3 * s, w + 4, 6 * s, 3 * s); ctx.fill();
      ctx.fillStyle = '#7fd86a'; ctx.fillRect(x + 2, y - 3 * s, w - 4, 2);
    }
    if (p.spring) {
      const sx = x + w * 0.7, sy = y;
      ctx.strokeStyle = '#9aa4b0'; ctx.lineWidth = 2.5 * s; ctx.beginPath();
      for (let k = 0; k < 4; k++) { ctx.moveTo(sx - 7 * s, sy - k * 4 * s); ctx.lineTo(sx + 7 * s, sy - (k + 0.5) * 4 * s); }
      ctx.stroke(); ctx.fillStyle = '#e8463c'; ctx.fillRect(sx - 9 * s, sy - 18 * s, 18 * s, 4 * s);
    }
  }
  function critter(ctx, x, y, s, face, squash, vy) {
    const sq = 1 + squash * 0.25, st = 1 - squash * 0.18 + (vy < -600 ? 0.06 : 0);
    ctx.save(); ctx.translate(x, y); ctx.scale(face * sq, st);
    // zampe
    ctx.fillStyle = '#e06a3c'; ctx.beginPath(); ctx.ellipse(-7 * s, -2 * s, 6 * s, 3 * s, 0, 0, 7); ctx.ellipse(8 * s, -2 * s, 6 * s, 3 * s, 0, 0, 7); ctx.fill();
    // corpo
    A.ball(ctx, 0, -18 * s, 17 * s, '#ff7a59', { light: 0.45 });
    // pancia
    ctx.fillStyle = '#ffd7b8'; ctx.beginPath(); ctx.ellipse(3 * s, -12 * s, 9 * s, 8 * s, 0, 0, 7); ctx.fill();
    // occhi
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(5 * s, -24 * s, 6 * s, 7 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1d1d24'; ctx.beginPath(); ctx.arc(7 * s, -23 * s + (vy > 0 ? 2 * s : -1 * s), 3 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(8 * s, -25 * s, 1 * s, 0, 7); ctx.fill();
    // antenna
    ctx.strokeStyle = '#c9512f'; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(-4 * s, -33 * s); ctx.quadraticCurveTo(-8 * s, -44 * s, -2 * s, -46 * s); ctx.stroke();
    A.ball(ctx, -2 * s, -46 * s, 3.5 * s, '#ffd23f');
    ctx.restore();
  }
  function bird(ctx, b) {
    const s = geo.s, x = geo.x0 + b.x * s, y = (b.y - camY) * s, f = Math.sin(PP.time * 14) * 8 * s;
    ctx.save(); ctx.translate(x, y); if (b.vx < 0) ctx.scale(-1, 1);
    A.ball(ctx, 0, 0, 11 * s, '#4a3a5a');
    ctx.fillStyle = '#3a2a4a'; ctx.beginPath(); ctx.moveTo(-4 * s, 0); ctx.lineTo(-16 * s, -8 * s - f); ctx.lineTo(4 * s, -2 * s); ctx.fill();
    ctx.fillStyle = '#ffb13b'; ctx.beginPath(); ctx.moveTo(10 * s, -2 * s); ctx.lineTo(18 * s, 0); ctx.lineTo(10 * s, 3 * s); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(5 * s, -4 * s, 3 * s, 0, 7); ctx.fill(); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(6 * s, -4 * s, 1.5 * s, 0, 7); ctx.fill();
    ctx.restore();
  }
  function draw(ctx, W, H) {
    if (!plats) prep();
    layout();
    // cielo che cambia con l'altezza: azzurro → tramonto → notte stellata
    const h = clamp(score() / 2500, 0, 1);
    const top = A.mix(A.mix('#4fa8e8', '#ff9a6a', clamp(h * 2, 0, 1)), '#1a1440', clamp(h * 2 - 1, 0, 1));
    const bot = A.mix(A.mix('#bfe6ff', '#ffd2a8', clamp(h * 2, 0, 1)), '#3a2a70', clamp(h * 2 - 1, 0, 1));
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (h > 0.5) for (let k = 0; k < 60; k++) { ctx.fillStyle = `rgba(255,255,255,${(h - 0.5) * 1.6 * (0.4 + (k % 5) / 8)})`; ctx.fillRect((k * 137.3) % W, (k * 89.1 + -camY * 0.05) % H, 1.5, 1.5); }
    const { s, x0 } = geo;
    for (const c of clouds) cloud(ctx, x0 + c.x * s, (c.y - camY * c.d) * s, c.s * s);
    // bordi del mondo su schermi larghi
    if (x0 > 0) { ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(0, 0, x0, H); ctx.fillRect(x0 + VW * s, 0, x0, H); }
    for (const p of plats) platform(ctx, p);
    for (const b of birds) bird(ctx, b);
    if (hero && !(over && hero.y - camY > 760)) critter(ctx, x0 + hero.x * s, (hero.y - camY) * s, s, hero.face, hero.squash, hero.vy);
    PP.drawFx();
    PP.text(`${score()} m`, 14, 30, 28, '#fff', 'left', 900);
    PP.text(`best ${Math.max(best || 0, score())} m`, 14, 52, 12, 'rgba(255,255,255,.85)', 'left', 700);
    A.grain(ctx, W, H, 0.03);
  }

  function pointerDown(p) { input = (p.x - geo.x0) / geo.s; }
  function pointerMove(p) { if (input !== null && input !== undefined) input = (p.x - geo.x0) / geo.s; }
  function pointerUp() { input = null; }
  window.addEventListener('deviceorientation', e => { if (e.gamma !== null) tiltX = clamp(e.gamma / 30, -1, 1) * (Math.abs(e.gamma) > 3 ? 1 : 0); });

  function demo(n) {
    start();
    auto = true;
    for (let k = 0; k < [0, 500, 1600, 60][n]; k++) { update(1 / 60); if (over) { prep(); } }
    input = null; PP.clearFx(); auto = true;
  }

  function icon(c, S) {
    const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#4fa8e8'); g.addColorStop(1, '#bfe6ff'); c.fillStyle = g; c.fillRect(0, 0, S, S);
    cloud(c, S * 0.05, S * 0.2, S / 260); cloud(c, S * 0.62, S * 0.12, S / 340);
    const sv = { s: S / 300, x0: 0 };
    const plat = (x, y, w) => { c.save(); c.beginPath(); c.roundRect(x, y, w, S * 0.04, 4); c.clip(); A.fillTex(c, 'wood', { color: '#b7854f', dark: '#7a4b22', rings: 26, seed: 3 }, x, y, w, S * 0.04); c.restore(); c.fillStyle = '#5fbf4a'; c.fillRect(x - 2, y - S * 0.01, w + 4, S * 0.02); };
    plat(S * 0.1, S * 0.82, S * 0.3); plat(S * 0.55, S * 0.62, S * 0.3); plat(S * 0.2, S * 0.4, S * 0.25);
    critter(c, S * 0.5, S * 0.48, S / 150, 1, 0, -500);
    void sv;
  }

  PP.run({
    id: GAME_ID,
    title: 'Sky Jumper',
    intro: 'Bounce from platform to platform and climb as high as you can.\nSteer with the arrow keys, by tilting your phone or by touching where you want to go.',
    stats: () => [{ label: 'Best', value: `${store.get('best', 0)} m`, hi: true }, { label: 'Games', value: store.get('played', 0) }],
    playLabel: 'Jump',
    pauseText: () => `${score()} m`,
    start, update, draw, pointerDown, pointerMove, pointerUp, demo, icon,
  });
})();
