/**
 * snow.js — Ultra-polished realistic desktop snow & snowman engine (2D Canvas, 60 FPS on Intel UHD)
 * Features:
 *  - 3 cached snowflake sprites: delicate 6-point hexagonal crystal, soft bokeh flake, fine powder dust
 *  - Smooth dynamic wind gusts with turbulence & parallax depth layers
 *  - Plush bottom snowdrift & OS window-top snow caps with icy blue AO shadow, sunlit crest & twinkling sparkles
 *  - Autonomous / on-demand adorable Snowmen built stage-by-stage on the bottom snowdrift
 *    (3 shaded snowballs, coal eyes & smile, carrot nose, fluttering red scarf, stick arms, mini top hat!)
 *  - Realistic snowball flight + icy crystalline radial glass splat with slush halo, chunks, sparkles & drips
 */

const BUCKET_PX = 6;

export class SnowEngine {
  constructor(snowCanvas, splatCanvas) {
    this.canvas = snowCanvas;
    this.ctx = snowCanvas.getContext('2d');
    this.splatCanvas = splatCanvas;
    this.sctx = splatCanvas.getContext('2d');

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.workBottom = this.height;

    this.enabled = true;
    this.windowSnowEnabled = true;
    this.intensity = 0.78;
    this.time = 0;

    this.flakes = [];
    this.clumps = [];
    this.sparks = [];
    this.snowmen = []; // [{ x, stage: 1..4, scale, hat, wobble, scarfPhase, userBuilt }]
    this.userBalls = []; // [{ id, x, y, r, vx, vy, rot, held, onGround, speckles }]
    this.nextBallId = 1;
    this.heldBall = null;
    this.stackHint = null; // { x, y, r } glowing guide when dragging over valid stack base!
    this.sparkles = [];
    this.onBallHitRobot = null;
    this.onUserSnowmanBuilt = null;

    this.bottomBuckets = 0;
    this.bottomH = new Float32Array(0);
    this.windows = new Map();
    this.activeWins = [];

    this.flyingBall = null;
    this.splats = [];
    this.lastShake = { x: 0, y: 0, mag: 0 };

    this.sprites = {
      bokeh: this._makeBokehSprite(),
      crystal: this._makeCrystalSprite(),
      dust: this._makeDustSprite(),
    };

    this.resize(this.width, this.height);
    this._seedStarterDrift();
    this._seedFlakes();
  }

  _seedStarterDrift() {
    // Cozy undulating starter snow layer so user can immediately roll snowballs & play!
    for (let i = 0; i < this.bottomBuckets; i++) {
      const t = i / Math.max(1, this.bottomBuckets);
      const h = 15 + Math.sin(t * Math.PI * 5.0) * 5.5 + Math.sin(t * Math.PI * 13.0) * 2.5;
      this.bottomH[i] = Math.max(9, Math.min(26, h));
    }
  }

  _makeBokehSprite() {
    const c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(24, 24, 1, 24, 24, 22);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
    grad.addColorStop(0.35, 'rgba(232, 245, 255, 0.72)');
    grad.addColorStop(0.75, 'rgba(195, 226, 255, 0.22)');
    grad.addColorStop(1.0, 'rgba(185, 220, 255, 0.0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 48, 48);
    return c;
  }

  _makeDustSprite() {
    const c = document.createElement('canvas');
    c.width = 20; c.height = 20;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(10, 10, 0.5, 10, 10, 9);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.5, 'rgba(220, 240, 255, 0.55)');
    grad.addColorStop(1.0, 'rgba(200, 230, 255, 0.0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 20, 20);
    return c;
  }

  _makeCrystalSprite() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.translate(32, 32);

    // Soft icy aura behind crystal
    const aura = g.createRadialGradient(0, 0, 2, 0, 0, 28);
    aura.addColorStop(0, 'rgba(255,255,255,0.62)');
    aura.addColorStop(0.6, 'rgba(208,236,255,0.18)');
    aura.addColorStop(1, 'rgba(200,232,255,0)');
    g.fillStyle = aura;
    g.beginPath();
    g.arc(0, 0, 28, 0, Math.PI * 2);
    g.fill();

    // 6-branch dendritic snow crystal!
    g.strokeStyle = 'rgba(255, 255, 255, 0.96)';
    g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      g.save();
      g.rotate((i * Math.PI) / 3);
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -24);
      g.stroke();

      // Secondary V-barbs
      g.lineWidth = 1.6;
      for (const [yy, len] of [[-9, 6.5], [-16, 8.2], [-21, 4.2]]) {
        g.beginPath();
        g.moveTo(0, yy);
        g.lineTo(-len, yy - len * 0.72);
        g.moveTo(0, yy);
        g.lineTo(len, yy - len * 0.72);
        g.stroke();
      }
      g.restore();
    }
    // Bright crisp hexagonal core
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, 0, 3.2, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  resize(w, h) {
    this.width = Math.max(320, Math.round(w));
    this.height = Math.max(240, Math.round(h));
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    for (const c of [this.canvas, this.splatCanvas]) {
      c.width = Math.round(this.width * this.dpr);
      c.height = Math.round(this.height * this.dpr);
      c.style.width = `${this.width}px`;
      c.style.height = `${this.height}px`;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.sctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const newCount = Math.ceil(this.width / BUCKET_PX) + 1;
    if (newCount !== this.bottomBuckets) {
      const next = new Float32Array(newCount);
      for (let i = 0; i < Math.min(newCount, this.bottomH.length); i++) next[i] = this.bottomH[i];
      this.bottomH = next;
      this.bottomBuckets = newCount;
    }
    if (this.workBottom > this.height || this.workBottom < this.height - 160) {
      this.workBottom = this.height;
    }
  }

  _targetFlakeCount() {
    if (!this.enabled) return 0;
    return Math.round(70 + this.intensity * 260);
  }

  _seedFlakes() {
    this.flakes = [];
    const target = this._targetFlakeCount();
    for (let i = 0; i < target; i++) this.flakes.push(this._spawnFlake(true));
  }

  _spawnFlake(randomY = false) {
    const roll = Math.random();
    let kind, r, vy, alpha, depth;
    if (roll < 0.36) {
      // Distant crisp fine powder dust
      kind = 'dust';
      r = 1.4 + Math.random() * 1.4;
      vy = 20 + Math.random() * 20;
      alpha = 0.42 + Math.random() * 0.30;
      depth = 0.55;
    } else if (roll < 0.74) {
      // Mid soft bokeh snowflake
      kind = 'bokeh';
      r = 2.8 + Math.random() * 2.8;
      vy = 36 + Math.random() * 28;
      alpha = 0.62 + Math.random() * 0.30;
      depth = 0.9;
    } else {
      // Detailed rotating 6-point hexagonal crystal flake!
      kind = 'crystal';
      r = 4.6 + Math.random() * 4.8;
      vy = 48 + Math.random() * 34;
      alpha = 0.78 + Math.random() * 0.22;
      depth = 1.25;
    }
    return {
      kind,
      depth,
      x: Math.random() * this.width,
      y: randomY ? Math.random() * this.height : -16 - Math.random() * 36,
      r,
      vy,
      vxBase: (Math.random() - 0.5) * 18 * depth,
      phase: Math.random() * Math.PI * 2,
      freq: 0.6 + Math.random() * 1.4,
      amp: (10 + Math.random() * 26) * depth,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 2.2,
      alpha,
      mass: r * 0.34,
    };
  }

  resetSnow() {
    this.bottomH.fill(0);
    this.windows.clear();
    this.clumps = [];
    this.splats = [];
    this.sparks = [];
    this.snowmen = [];
    this.userBalls = [];
    this.heldBall = null;
    this.stackHint = null;
    this.sparkles = [];
    this.flyingBall = null;
  }

  setSettings({ enabled, windowSnowEnabled, intensity }) {
    if (typeof enabled === 'boolean') this.enabled = enabled;
    if (typeof windowSnowEnabled === 'boolean') this.windowSnowEnabled = windowSnowEnabled;
    if (typeof intensity === 'number') this.intensity = Math.max(0, Math.min(1, intensity));
  }

  updateWindows(trackerData) {
    if (!trackerData) return;
    if (trackerData.work) {
      this.workBottom = Math.min(this.height, Math.max(120, trackerData.work.y + trackerData.work.h));
    }
    const now = this.time;
    const seen = new Set();
    const list = Array.isArray(trackerData.wins) ? trackerData.wins : [];
    this.activeWins = list;

    for (const w of list) {
      seen.add(w.id);
      const prev = this.windows.get(w.id);
      const nBuckets = Math.max(1, Math.ceil(w.w / BUCKET_PX) + 1);
      if (!prev) {
        this.windows.set(w.id, {
          id: w.id, x: w.x, y: w.y, w: w.w, h: w.h,
          spans: w.sp || [[w.x, w.x + w.w]],
          caps: new Float32Array(nBuckets),
          lastSeen: now,
        });
        continue;
      }
      const dx = w.x - prev.x;
      const dy = w.y - prev.y;
      const speed = Math.hypot(dx, dy);

      if (nBuckets !== prev.caps.length) {
        const nextCaps = new Float32Array(nBuckets);
        const copyLen = Math.min(nBuckets, prev.caps.length);
        for (let i = 0; i < copyLen; i++) nextCaps[i] = prev.caps[i];
        for (let i = copyLen; i < prev.caps.length; i++) {
          if (prev.caps[i] > 1.0) this._emitClump(prev.x + i * BUCKET_PX, prev.y - prev.caps[i] * 0.4, dx * 0.3, -15, prev.caps[i]);
        }
        prev.caps = nextCaps;
      }

      if (speed > 2.5) {
        const shedFrac = Math.min(0.92, (speed - 2.0) * 0.032 + Math.abs(dy) * 0.025);
        for (let i = 0; i < prev.caps.length; i++) {
          const val = prev.caps[i];
          if (val > 0.6) {
            const shed = val * shedFrac;
            if (shed > 0.35 && Math.random() < 0.6) {
              this._emitClump(
                prev.x + i * BUCKET_PX, prev.y - val * 0.3,
                -dx * 1.4 + (Math.random() - 0.5) * 40,
                Math.min(40, -dy * 1.2) - Math.random() * 24,
                shed
              );
            }
            prev.caps[i] = Math.max(0, val - shed);
          }
        }
      }

      const spans = w.sp || [[w.x, w.x + w.w]];
      for (let i = 0; i < prev.caps.length; i++) {
        if (prev.caps[i] <= 0.4) continue;
        const wx = w.x + i * BUCKET_PX;
        let visible = false;
        for (const sp of spans) if (wx >= sp[0] && wx <= sp[1]) { visible = true; break; }
        if (!visible) {
          if (Math.random() < 0.45) this._emitClump(wx, w.y, (Math.random() - 0.5) * 24, 15, prev.caps[i]);
          prev.caps[i] *= 0.25;
        }
      }
      prev.x = w.x; prev.y = w.y; prev.w = w.w; prev.h = w.h;
      prev.spans = spans; prev.lastSeen = now;
    }

    for (const [id, win] of this.windows.entries()) {
      if (!seen.has(id) && now - win.lastSeen > 0.08) {
        for (let i = 0; i < win.caps.length; i += 2) {
          if (win.caps[i] > 1.0) {
            this._emitClump(win.x + i * BUCKET_PX, win.y - win.caps[i] * 0.3, (Math.random() - 0.5) * 32, -10 + Math.random() * 25, win.caps[i] * 1.1);
          }
        }
        this.windows.delete(id);
      }
    }
  }

  _emitClump(x, y, vx, vy, amount) {
    if (this.clumps.length > 360) return;
    this.clumps.push({
      x, y, vx, vy,
      r: Math.max(2.2, Math.min(9.5, 2.2 + amount * 0.48)),
      mass: Math.max(0.8, amount * 0.62),
      alpha: 0.94,
      life: 4.5,
    });
  }

  _emitPowderPuff(x, y, count = 4) {
    for (let k = 0; k < count; k++) {
      if (this.sparks.length > 260) break;
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y - 1,
        vx: (Math.random() - 0.5) * 65,
        vy: -18 - Math.random() * 48,
        r: 1.5 + Math.random() * 2.8,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
      });
    }
  }

  getBottomSnowHeightAt(screenX) {
    const idx = Math.max(0, Math.min(this.bottomBuckets - 1, Math.round(screenX / BUCKET_PX)));
    return this.bottomH[idx] || 0;
  }

  getTotalBottomSnowVolume() {
    let sum = 0;
    for (let i = 0; i < this.bottomBuckets; i++) sum += this.bottomH[i];
    return sum / Math.max(1, this.bottomBuckets);
  }

  getTotalWindowSnowPeak() {
    let peak = 0;
    for (const win of this.windows.values()) {
      for (let i = 0; i < win.caps.length; i++) if (win.caps[i] > peak) peak = win.caps[i];
    }
    return peak;
  }

  getSnowmanCount() {
    return this.snowmen.length;
  }

  /** Start or advance a cute Snowman at `screenX`! */
  buildSnowmanAt(screenX, stage = 4) {
    const x = Math.max(95, Math.min(this.width - 95, screenX));
    // Check if there's already an unfinished snowman near x
    let sm = this.snowmen.find((m) => Math.abs(m.x - x) < 72);
    if (!sm) {
      if (this.snowmen.length >= 2) this.snowmen.shift(); // keep desktop tidy (max 2 snowmen!)
      sm = {
        x,
        stage: 0,
        targetStage: stage,
        scale: 0.92 + Math.random() * 0.16,
        hat: Math.random() < 0.7,
        wobble: 0.25,
        scarfPhase: Math.random() * Math.PI * 2,
      };
      this.snowmen.push(sm);
    }
    sm.stage = Math.max(sm.stage, stage);
    sm.wobble = 0.22;
    const baseY = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(x) * 0.65);
    this._emitPowderPuff(x, baseY - stage * 18, 12);
    // Scoop tiny pile around snowman feet
    this.depressSnowAt(x - 36, 26, 0.25);
    this.depressSnowAt(x + 36, 26, 0.25);
    return sm;
  }

  depressSnowAt(screenX, widthPx = 42, strength = 0.22) {
    const c = Math.round(screenX / BUCKET_PX);
    const rad = Math.max(2, Math.round(widthPx / BUCKET_PX));
    let kicked = false;
    for (let i = c - rad; i <= c + rad; i++) {
      if (i < 0 || i >= this.bottomBuckets) continue;
      if (this.bottomH[i] <= 1.2) continue;
      kicked = true;
      const dist = Math.abs(i - c) / rad;
      const falloff = Math.cos(dist * Math.PI * 0.5);
      const removed = this.bottomH[i] * falloff * strength;
      this.bottomH[i] = Math.max(0, this.bottomH[i] - removed);
      if (i - 1 >= 0 && dist > 0.45) this.bottomH[i - 1] = Math.min(48, this.bottomH[i - 1] + removed * 0.25);
      if (i + 1 < this.bottomBuckets && dist > 0.45) this.bottomH[i + 1] = Math.min(48, this.bottomH[i + 1] + removed * 0.25);
    }
    if (kicked) {
      const y = this.workBottom - this.getBottomSnowHeightAt(screenX);
      this._emitPowderPuff(screenX, y, 2);
    }
  }

  scoopSnowAt(screenX) {
    const c = Math.round(screenX / BUCKET_PX);
    const rad = 9;
    const scoopY = this.workBottom - this.getBottomSnowHeightAt(screenX);
    for (let i = c - rad; i <= c + rad; i++) {
      if (i < 0 || i >= this.bottomBuckets) continue;
      const dist = Math.abs(i - c) / rad;
      this.bottomH[i] = Math.max(0, this.bottomH[i] - 9.5 * Math.cos(dist * Math.PI * 0.5));
    }
    for (let k = 0; k < 26; k++) {
      this.sparks.push({
        x: screenX + (Math.random() - 0.5) * 52,
        y: scoopY - 2,
        vx: (Math.random() - 0.5) * 165,
        vy: -85 - Math.random() * 155,
        r: 2.0 + Math.random() * 4.2,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.0,
      });
    }
  }

  launchSnowball(fromX, fromY, onHit) {
    const targetX = this.width * (0.48 + (Math.random() - 0.5) * 0.16);
    const targetY = this.height * (0.42 + (Math.random() - 0.5) * 0.14);
    this.flyingBall = {
      x: fromX, y: fromY,
      startX: fromX, startY: fromY,
      targetX, targetY,
      t: 0, duration: 0.44, radius: 18, trail: [], onHit,
    };
  }

  /** Interactive user snowball helpers: scoop, roll-to-grow, stack into Snowman, or fling! */
  spawnUserBall(screenX, screenY = null) {
    const x = Math.max(40, Math.min(this.width - 40, screenX));
    const bh = this.getBottomSnowHeightAt(x);
    const r = 14;
    const y = screenY !== null ? screenY : this.workBottom - Math.min(22, bh * 0.6) - r;
    const speckles = [];
    for (let i = 0; i < 6; i++) {
      speckles.push({ a: Math.random() * Math.PI * 2, d: 0.25 + Math.random() * 0.55, s: 1.5 + Math.random() * 2.2 });
    }
    const ball = { id: this.nextBallId++, x, y, r, vx: 0, vy: 0, rot: 0, held: false, onGround: true, speckles };
    if (this.userBalls.length >= 8) this.userBalls.shift();
    this.userBalls.push(ball);
    this._emitPowderPuff(x, y + r * 0.5, 8);
    return ball;
  }

  grabSnowAt(mx, my) {
    // 1. Grab existing user snowball first
    for (let i = this.userBalls.length - 1; i >= 0; i--) {
      const b = this.userBalls[i];
      if (Math.hypot(mx - b.x, my - b.y) <= b.r + 12) {
        b.held = true;
        b.vx = 0; b.vy = 0;
        this.heldBall = b;
        return b;
      }
    }
    // 2. Otherwise scoop a brand new snowball right from the snowdrift!
    if (this.enabled && this._isOnSnowDrift(mx, my)) {
      const b = this.spawnUserBall(mx, my);
      b.held = true;
      this.heldBall = b;
      this.depressSnowAt(mx, 30, 0.22);
      return b;
    }
    return null;
  }

  dragHeldBall(mx, my) {
    const b = this.heldBall;
    if (!b) return;
    const dx = mx - b.x;
    const prevGround = this.workBottom - Math.min(22, this.getBottomSnowHeightAt(b.x) * 0.65);
    b.x = Math.max(b.r + 6, Math.min(this.width - b.r - 6, mx));
    b.y = Math.max(b.r + 6, Math.min(prevGround - b.r + 6, my));

    // Roll-to-grow physics when dragged along the snowdrift!
    const groundY = this.workBottom - Math.min(22, this.getBottomSnowHeightAt(b.x) * 0.65);
    const touchingSnow = b.y + b.r >= groundY - 12 && this.getBottomSnowHeightAt(b.x) > 2.5;
    if (touchingSnow && Math.abs(dx) > 0.4) {
      b.rot += dx / Math.max(10, b.r);
      const growth = Math.abs(dx) * 0.048;
      if (b.r < 34) b.r = Math.min(34, b.r + growth);
      this.depressSnowAt(b.x, b.r * 1.4, 0.14);
      if (Math.random() < 0.42) this._emitPowderPuff(b.x, groundY, 2);
      b.onGround = true;
    } else {
      b.onGround = false;
    }

    // Highlight valid stacking target (another ball OR incomplete snowman!)
    this.stackHint = this._findStackTarget(b);
  }

  _findStackTarget(ball) {
    // Check incomplete snowmen (stage 1..3)
    for (const sm of this.snowmen) {
      if (sm.stage < 4) {
        const sy = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(sm.x) * 0.65);
        const topY = sy - (sm.stage === 1 ? 48 : sm.stage === 2 ? 76 : 96) * sm.scale;
        if (Math.hypot(ball.x - sm.x, ball.y - topY) < 62) {
          return { kind: 'snowman', obj: sm, x: sm.x, y: topY, r: 22 };
        }
      }
    }
    // Check resting ground userBalls
    for (const other of this.userBalls) {
      if (other.id === ball.id || other.held || !other.onGround) continue;
      const topY = other.y - other.r;
      if (Math.hypot(ball.x - other.x, ball.y - topY) < other.r + ball.r + 22) {
        return { kind: 'ball', obj: other, x: other.x, y: topY, r: other.r * 0.8 };
      }
    }
    return null;
  }

  releaseHeldBall(vx, vy) {
    const b = this.heldBall;
    if (!b) return null;
    this.heldBall = null;
    b.held = false;
    const hint = this._findStackTarget(b);
    this.stackHint = null;

    if (hint) {
      // Remove the dragged ball and advance/create a snowman!
      this.userBalls = this.userBalls.filter((u) => u.id !== b.id);
      if (hint.kind === 'ball') {
        const base = hint.obj;
        this.userBalls = this.userBalls.filter((u) => u.id !== base.id);
        const sm = this.buildSnowmanAt(base.x, 2);
        sm.userBuilt = true;
        return { event: 'snowman_stack', stage: 2, x: sm.x };
      }
      if (hint.kind === 'snowman') {
        const nextStage = hint.obj.stage === 2 ? 4 : Math.min(4, hint.obj.stage + 1);
        hint.obj.stage = nextStage;
        hint.obj.wobble = 0.25;
        const sy = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(hint.obj.x) * 0.65);
        this._emitPowderPuff(hint.obj.x, sy - 64, 16);
        if (nextStage === 4 && this.onUserSnowmanBuilt) this.onUserSnowmanBuilt(hint.obj);
        return { event: 'snowman_stack', stage: nextStage, x: hint.obj.x };
      }
    }

    // Apply throw velocity!
    b.vx = Math.max(-1600, Math.min(1600, vx));
    b.vy = Math.max(-1400, Math.min(900, vy));
    b.onGround = false;
    return { event: 'released', speed: Math.hypot(b.vx, b.vy) };
  }

  _isOnSnowDrift(mx, my) {
    if (!this.enabled) return false;
    const sh = this.getBottomSnowHeightAt(mx);
    if (sh < 2.5) return false;
    // Leave bottom 4px transparent so auto-hide taskbar can still pop up cleanly!
    return my >= this.workBottom - Math.max(24, sh + 12) && my <= this.workBottom - 4;
  }

  hitTestInteractive(mx, my) {
    if (this.flyingBall && Math.hypot(mx - this.flyingBall.x, my - this.flyingBall.y) < this.flyingBall.radius * 1.45) {
      return 'flying_snowball';
    }
    for (let i = this.userBalls.length - 1; i >= 0; i--) {
      const b = this.userBalls[i];
      if (Math.hypot(mx - b.x, my - b.y) <= b.r + 10) return 'user_ball';
    }
    for (const sp of this.splats) {
      if (sp.alpha > 0.25 && Math.hypot(mx - sp.x, my - sp.y) < sp.radius * 1.1) return 'splat';
    }
    for (const sm of this.snowmen) {
      const sy = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(sm.x) * 0.65);
      if (Math.hypot(mx - sm.x, my - (sy - 48 * sm.scale)) < 44 * sm.scale) return 'snowman';
    }
    if (this._isOnSnowDrift(mx, my)) return 'snow_drift';
    return null;
  }

  pokeAt(mx, my) {
    // Wipe splat
    for (const sp of this.splats) {
      if (Math.hypot(mx - sp.x, my - sp.y) < sp.radius * 1.2) {
        sp.age = Math.max(sp.age, sp.holdDuration);
        sp.fadeSpeed = 2.6;
        this._emitPowderPuff(mx, my, 12);
        return 'splat';
      }
    }
    // Wobble snowman playfully!
    for (const sm of this.snowmen) {
      const sy = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(sm.x) * 0.65);
      if (Math.hypot(mx - sm.x, my - (sy - 48 * sm.scale)) < 48 * sm.scale) {
        sm.wobble = 0.28;
        this._emitPowderPuff(sm.x, sy - 64 * sm.scale, 10);
        return 'snowman';
      }
    }
    return null;
  }

  _createSplat(x, y) {
    const baseR = 112 + Math.random() * 28;
    // Fluffy inner packed snow chunks
    const blobs = [];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.pow(Math.random(), 0.72) * baseR * 0.85;
      blobs.push({ ox: Math.cos(a) * d, oy: Math.sin(a) * d, r: baseR * (0.16 + Math.random() * 0.28) });
    }
    // Crisp radial jagged burst spikes / slush rays!
    const rays = [];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const len = baseR * (1.1 + Math.random() * 0.72);
      rays.push({ a, len, w: 6 + Math.random() * 14 });
    }
    // Outer flying snow droplets
    const droplets = [];
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = baseR * (1.02 + Math.random() * 0.85);
      droplets.push({ ox: Math.cos(a) * d, oy: Math.sin(a) * d, r: 3 + Math.random() * 11 });
    }
    // Slow realistic melting water rivulets!
    const drips = [];
    for (let i = 0; i < 11; i++) {
      drips.push({
        ox: (Math.random() - 0.5) * baseR * 1.25,
        oy: Math.random() * baseR * 0.35,
        speed: 14 + Math.random() * 34,
        len: 10 + Math.random() * 18,
        curY: 0,
        r: 2.2 + Math.random() * 3.6,
      });
    }
    this.splats.push({
      x, y, radius: baseR, blobs, rays, droplets, drips,
      age: 0,
      holdDuration: 3.8,
      fadeDuration: 2.6,
      fadeSpeed: 1.0,
      alpha: 1.0,
    });
    for (let k = 0; k < 58; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 140 + Math.random() * 440;
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 45,
        r: 2.2 + Math.random() * 5.2,
        life: 0.5 + Math.random() * 0.55,
        maxLife: 1.0,
      });
    }
    this.lastShake.mag = 10.5;
  }

  _depositOnBottom(x, amount) {
    const idx = Math.max(0, Math.min(this.bottomBuckets - 1, Math.round(x / BUCKET_PX)));
    // Strict cozy accumulation limit so snowdrift never turns into a tall wall!
    const maxH = 26;
    this.bottomH[idx] = Math.min(maxH, this.bottomH[idx] + amount * 0.72);
    if (idx > 0) this.bottomH[idx - 1] = Math.min(maxH, this.bottomH[idx - 1] + amount * 0.30);
    if (idx + 1 < this.bottomBuckets) this.bottomH[idx + 1] = Math.min(maxH, this.bottomH[idx + 1] + amount * 0.30);
  }

  _depositOnWindow(win, x, amount) {
    const localIdx = Math.round((x - win.x) / BUCKET_PX);
    if (localIdx < 0 || localIdx >= win.caps.length) return;
    // Clean slim pillow cap limit on window tops!
    const maxCap = 11;
    win.caps[localIdx] = Math.min(maxCap, win.caps[localIdx] + amount * 0.65);
    if (localIdx > 0) win.caps[localIdx - 1] = Math.min(maxCap, win.caps[localIdx - 1] + amount * 0.28);
    if (localIdx + 1 < win.caps.length) win.caps[localIdx + 1] = Math.min(maxCap, win.caps[localIdx + 1] + amount * 0.28);
  }

  _smoothHeightfield(arr, len, maxSlope = 1.45) {
    for (let i = 0; i < len - 1; i++) {
      const diff = arr[i] - arr[i + 1];
      if (diff > maxSlope) {
        const shift = (diff - maxSlope) * 0.34;
        arr[i] -= shift; arr[i + 1] += shift;
      } else if (diff < -maxSlope) {
        const shift = (-diff - maxSlope) * 0.34;
        arr[i] += shift; arr[i + 1] -= shift;
      }
    }
  }

  update(dt) {
    const cdt = Math.min(0.05, Math.max(0.001, dt));
    this.time += cdt;

    if (this.lastShake.mag > 0.1) {
      this.lastShake.x = (Math.random() - 0.5) * this.lastShake.mag * 2;
      this.lastShake.y = (Math.random() - 0.5) * this.lastShake.mag * 2;
      this.lastShake.mag *= Math.pow(0.025, cdt);
    } else {
      this.lastShake.x = 0; this.lastShake.y = 0; this.lastShake.mag = 0;
    }

    const target = this._targetFlakeCount();
    while (this.flakes.length < target) this.flakes.push(this._spawnFlake(false));
    if (this.flakes.length > target) this.flakes.length = target;

    // Layered realistic wind gusts!
    const windGust = Math.sin(this.time * 0.22) * 26 + Math.sin(this.time * 0.67) * 12;

    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      const prevY = f.y;
      f.y += f.vy * cdt;
      f.x += (f.vxBase + windGust * f.depth + Math.sin(this.time * f.freq + f.phase) * f.amp) * cdt;
      f.rot += f.rotSpeed * cdt;

      if (f.x < -18) f.x += this.width + 36;
      if (f.x > this.width + 18) f.x -= this.width + 36;

      let landed = false;
      if (this.windowSnowEnabled && this.activeWins.length > 0 && f.y > 8) {
        for (let wi = 0; wi < this.activeWins.length; wi++) {
          const w = this.activeWins[wi];
          const winObj = this.windows.get(w.id);
          if (!winObj) continue;
          if (prevY <= w.y + 2 && f.y >= w.y - 2) {
            for (const sp of w.sp) {
              if (f.x >= sp[0] + 6 && f.x <= sp[1] - 6) {
                this._depositOnWindow(winObj, f.x, f.mass * 0.36);
                if (Math.random() < 0.08) this._emitPowderPuff(f.x, w.y, 1);
                landed = true;
                break;
              }
            }
            if (landed) break;
          }
        }
      }
      if (!landed) {
        const bh = this.getBottomSnowHeightAt(f.x);
        if (f.y >= this.workBottom - bh * 0.85) {
          this._depositOnBottom(f.x, f.mass * 0.32);
          if (Math.random() < 0.06) this._emitPowderPuff(f.x, this.workBottom - bh, 1);
          landed = true;
        }
      }
      if (landed || f.y > this.height + 20) this.flakes[i] = this._spawnFlake(false);
    }

    this._smoothHeightfield(this.bottomH, this.bottomBuckets, 1.35);
    for (const win of this.windows.values()) this._smoothHeightfield(win.caps, win.caps.length, 1.05);

    // Gentle equilibrium melt so snowdrifts stay lush and realistic instead of saturating flat!
    const meltRate = 0.012 * cdt;
    for (let i = 0; i < this.bottomBuckets; i++) {
      if (this.bottomH[i] > 14) this.bottomH[i] -= (this.bottomH[i] - 14) * meltRate;
    }
    for (const win of this.windows.values()) {
      for (let i = 0; i < win.caps.length; i++) {
        if (win.caps[i] > 8.5) win.caps[i] -= (win.caps[i] - 8.5) * meltRate * 1.4;
      }
    }

    // Subtle twinkling ice sparkles on resting snowdrifts
    if (this.enabled && Math.random() < 0.32 && this.sparkles.length < 28) {
      const sx = Math.random() * this.width;
      const sh = this.getBottomSnowHeightAt(sx);
      if (sh > 3.5) {
        this.sparkles.push({ x: sx, y: this.workBottom - sh * (0.2 + Math.random() * 0.72), life: 0.55 + Math.random() * 0.6, maxLife: 1.0 });
      }
    }
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      this.sparkles[i].life -= cdt;
      if (this.sparkles[i].life <= 0) this.sparkles.splice(i, 1);
    }

    // Update snowman wobble decay
    for (const sm of this.snowmen) {
      sm.wobble *= Math.pow(0.08, cdt);
      sm.scarfPhase += cdt * (3.2 + Math.abs(windGust) * 0.08);
    }

    // Update interactive user snowballs (gravity, rolling-to-grow, bounce, bonk robot!)
    for (let i = this.userBalls.length - 1; i >= 0; i--) {
      const b = this.userBalls[i];
      if (b.held) continue;
      b.vy += 980 * cdt;
      b.x += b.vx * cdt;
      b.y += b.vy * cdt;

      // Soft bounce off left/right screen walls
      if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.55; }
      if (b.x + b.r > this.width) { b.x = this.width - b.r; b.vx = -Math.abs(b.vx) * 0.55; }

      const groundY = this.workBottom - Math.min(22, this.getBottomSnowHeightAt(b.x) * 0.65);
      if (b.y + b.r >= groundY) {
        b.y = groundY - b.r;
        if (Math.abs(b.vy) > 130) {
          b.vy = -b.vy * 0.28;
          this._emitPowderPuff(b.x, groundY, 5);
        } else {
          b.vy = 0;
          b.onGround = true;
        }
        // Friction + rolling growth along snowdrift!
        if (Math.abs(b.vx) > 6) {
          const stepDx = b.vx * cdt;
          b.rot += stepDx / Math.max(10, b.r);
          if (b.r < 34 && this.getBottomSnowHeightAt(b.x) > 2.5) {
            b.r = Math.min(34, b.r + Math.abs(stepDx) * 0.036);
            this.depressSnowAt(b.x, b.r * 1.2, 0.08);
          }
          if (Math.random() < 0.25) this._emitPowderPuff(b.x, groundY, 1);
          b.vx *= Math.pow(0.16, cdt);
        } else {
          b.vx = 0;
        }
      } else {
        b.onGround = false;
        b.rot += (b.vx / 140) * cdt;
        // Check if flying user snowball bonks the robot!
        if (this.onBallHitRobot && Math.hypot(b.vx, b.vy) > 190) {
          if (this.onBallHitRobot(b.x, b.y, b.r, b.vx, b.vy)) {
            this._emitPowderPuff(b.x, b.y, 18);
            this.userBalls.splice(i, 1);
          }
        }
      }
    }

    for (let i = this.clumps.length - 1; i >= 0; i--) {
      const c = this.clumps[i];
      c.vy += 420 * cdt; c.x += c.vx * cdt; c.y += c.vy * cdt;
      c.vx *= Math.pow(0.6, cdt); c.life -= cdt;
      const bh = this.getBottomSnowHeightAt(c.x);
      if (c.y >= this.workBottom - bh * 0.7) {
        this._depositOnBottom(c.x, c.mass * 0.55);
        this._emitPowderPuff(c.x, this.workBottom - bh, 3);
        this.clumps.splice(i, 1);
      } else if (c.life <= 0 || c.y > this.height + 40) {
        this.clumps.splice(i, 1);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.vy += 260 * cdt; s.x += s.vx * cdt; s.y += s.vy * cdt;
      s.vx *= Math.pow(0.35, cdt); s.life -= cdt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }

    if (this.flyingBall) {
      const b = this.flyingBall;
      b.t += cdt / b.duration;
      const p = Math.min(1, b.t);
      const ease = 1 - Math.pow(1 - p, 2);
      b.x = b.startX + (b.targetX - b.startX) * ease;
      b.y = b.startY + (b.targetY - b.startY) * ease + Math.sin(p * Math.PI) * -98;
      b.radius = 18 + Math.pow(p, 1.85) * 102;
      b.trail.push({ x: b.x, y: b.y, r: b.radius * 0.72, a: 0.50 });
      if (b.trail.length > 10) b.trail.shift();
      for (const tr of b.trail) tr.a *= 0.80;
      if (p >= 1) {
        const hitX = b.targetX, hitY = b.targetY, cb = b.onHit;
        this.flyingBall = null;
        this._createSplat(hitX, hitY);
        if (cb) cb(hitX, hitY);
      }
    }

    for (let i = this.splats.length - 1; i >= 0; i--) {
      const sp = this.splats[i];
      sp.age += cdt * sp.fadeSpeed;
      if (sp.age > sp.holdDuration) {
        const fadeT = (sp.age - sp.holdDuration) / sp.fadeDuration;
        sp.alpha = Math.max(0, 1 - fadeT * fadeT);
        for (const d of sp.drips) d.curY += d.speed * cdt;
      }
      if (sp.alpha <= 0.01) this.splats.splice(i, 1);
    }
  }

  _drawSnowCapStrip(ctx, startX, baseY, heights, startIdx, endIdx, isWindow = false) {
    if (endIdx - startIdx < 3) return;
    let hasSnow = false;
    let peakH = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      if (heights[i] > peakH) peakH = heights[i];
      if (heights[i] > 0.65) hasSnow = true;
    }
    if (!hasSnow) return;

    const pts = [];
    const spanLen = Math.max(1, endIdx - startIdx);
    const fadeBuckets = isWindow ? Math.min(6, Math.max(3, Math.floor(spanLen * 0.16))) : 3;
    for (let i = startIdx; i <= endIdx; i++) {
      const px = startX + i * BUCKET_PX;
      let edgeFade = 1.0;
      if (isWindow) {
        const dEdge = Math.min(i - startIdx, endIdx - i) / fadeBuckets;
        edgeFade = Math.sin(Math.min(1, Math.max(0, dEdge)) * Math.PI * 0.5);
      } else {
        edgeFade = Math.min(1, (i - startIdx) / 2.5, (endIdx - i) / 2.5);
      }
      pts.push({ x: px, y: baseY - heights[i] * edgeFade });
    }

    ctx.save();
    ctx.beginPath();
    const xFirst = pts[0].x;
    const xLast = pts[pts.length - 1].x;
    // Soft rounded base hugging cleanly right onto the top edge (zero rectangular overhang!)
    ctx.moveTo(xFirst, baseY + (isWindow ? 0.5 : 2.5));
    for (let i = 0; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(xLast, baseY + (isWindow ? 0.5 : 2.5));
    ctx.closePath();

    // Soft cool snow gradient scaled to actual peak height (natural depth!)
    const gradTop = baseY - Math.max(6, peakH + 2);
    const grad = ctx.createLinearGradient(0, gradTop, 0, baseY + 2);
    grad.addColorStop(0.00, 'rgba(255, 255, 255, 0.98)');
    grad.addColorStop(0.55, 'rgba(232, 244, 255, 0.94)');
    grad.addColorStop(1.00, isWindow ? 'rgba(182, 214, 242, 0.72)' : 'rgba(154, 192, 226, 0.88)');
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(95, 150, 205, 0.30)';
    ctx.shadowBlur = isWindow ? 4 : 6;
    ctx.fill();

    // Crisp sunlit snow rim only along the curved top crest!
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = isWindow ? 1.2 : 1.7;
    ctx.stroke();
    ctx.restore();
  }

  _drawSnowman(ctx, sm) {
    const groundY = this.workBottom - Math.min(20, this.getBottomSnowHeightAt(sm.x) * 0.65);
    const sc = sm.scale;
    const tilt = Math.sin(this.time * 9.0) * sm.wobble;
    ctx.save();
    ctx.translate(sm.x, groundY);
    ctx.rotate(tilt);
    ctx.scale(sc, sc);

    const drawBall = (cy, r) => {
      const g = ctx.createRadialGradient(-r * 0.30, cy - r * 0.30, r * 0.1, 0, cy, r);
      g.addColorStop(0.0, 'rgba(255, 255, 255, 0.99)');
      g.addColorStop(0.62, 'rgba(226, 240, 255, 0.97)');
      g.addColorStop(1.0, 'rgba(165, 198, 232, 0.95)');
      ctx.fillStyle = g;
      ctx.shadowColor = 'rgba(65, 115, 165, 0.35)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(0, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    // Stage 1: plump bottom snowball
    if (sm.stage >= 1) {
      drawBall(-22, 26);
    }
    // Stage 2: middle torso + coal buttons + stick arms!
    if (sm.stage >= 2) {
      // Stick arms
      ctx.strokeStyle = '#5c3c28';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-18, -56); ctx.lineTo(-42, -68);
      ctx.moveTo(-36, -65); ctx.lineTo(-42, -74);
      ctx.moveTo(18, -56); ctx.lineTo(42, -68);
      ctx.moveTo(36, -65); ctx.lineTo(42, -74);
      ctx.stroke();

      drawBall(-56, 20);
      ctx.fillStyle = '#1e2430';
      for (const by of [-62, -52, -42]) {
        ctx.beginPath(); ctx.arc(0, by, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Stage 3: head snowball
    if (sm.stage >= 3) {
      drawBall(-84, 15);
    }
    // Stage 4: carrot nose, coal eyes/smile, fluttering red scarf & mini bucket/top hat!
    if (sm.stage >= 4) {
      // Cozy red scarf wrapping neck + fluttering tail
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.roundRect(-15, -74, 30, 8, 4);
      ctx.fill();
      const sway = Math.sin(sm.scarfPhase) * 6;
      ctx.beginPath();
      ctx.moveTo(8, -68);
      ctx.quadraticCurveTo(18 + sway * 0.5, -56, 14 + sway, -44);
      ctx.lineTo(7 + sway, -45);
      ctx.quadraticCurveTo(11 + sway * 0.5, -57, 2, -68);
      ctx.closePath();
      ctx.fill();

      // Coal eyes & smile
      ctx.fillStyle = '#181c26';
      ctx.beginPath();
      ctx.arc(-5.5, -88, 2.1, 0, Math.PI * 2);
      ctx.arc(5.5, -88, 2.1, 0, Math.PI * 2);
      ctx.fill();
      for (const [sx, sy] of [[-5, -79], [-2, -77], [2, -77], [5, -79]]) {
        ctx.beginPath(); ctx.arc(sx, sy, 1.35, 0, Math.PI * 2); ctx.fill();
      }
      // Bright orange carrot nose!
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, -85);
      ctx.lineTo(14, -82);
      ctx.lineTo(0, -80);
      ctx.closePath();
      ctx.fill();

      // Cute mini top hat!
      if (sm.hat) {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.roundRect(-17, -100, 34, 5, 2.5);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(-11, -118, 22, 19, 3);
        ctx.fill();
        ctx.fillStyle = '#e11d48';
        ctx.fillRect(-11, -104, 22, 3.5);
      }
    }
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Window-top snow caps (smoothly curved, inset inside rounded corners!)
    if (this.windowSnowEnabled && this.enabled) {
      for (const win of this.windows.values()) {
        for (const sp of win.spans) {
          const sIdx = Math.max(0, Math.floor((sp[0] - win.x) / BUCKET_PX));
          const eIdx = Math.min(win.caps.length - 1, Math.ceil((sp[1] - win.x) / BUCKET_PX));
          this._drawSnowCapStrip(ctx, win.x, win.y, win.caps, sIdx, eIdx, true);
        }
      }
    }

    // 2. Cute snowmen standing behind front snowdrift lip!
    for (const sm of this.snowmen) this._drawSnowman(ctx, sm);

    // 3. Bottom taskbar snowdrift
    if (this.enabled) {
      this._drawSnowCapStrip(ctx, 0, this.workBottom, this.bottomH, 0, this.bottomBuckets - 1, false);
    }

    // 3b. Glowing stack guide ring when dragging a snowball over another ball/snowman!
    if (this.stackHint) {
      ctx.save();
      ctx.strokeStyle = 'rgba(105, 244, 255, 0.92)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.shadowColor = '#55efff';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(this.stackHint.x, this.stackHint.y, this.stackHint.r + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3c. User-rolled interactive snowballs!
    for (const b of this.userBalls) {
      const groundY = this.workBottom - Math.min(22, this.getBottomSnowHeightAt(b.x) * 0.65);
      // Soft contact shadow on snowdrift
      const shadowScale = Math.max(0.2, 1 - Math.max(0, groundY - (b.y + b.r)) / 140);
      ctx.save();
      ctx.fillStyle = `rgba(92, 136, 180, ${0.32 * shadowScale})`;
      ctx.beginPath();
      ctx.ellipse(b.x, groundY + 1, b.r * 0.95 * shadowScale, Math.max(2, b.r * 0.24 * shadowScale), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3D shaded rolling snowball
      ctx.save();
      ctx.translate(b.x, b.y);
      const bg = ctx.createRadialGradient(-b.r * 0.30, -b.r * 0.32, b.r * 0.08, 0, 0, b.r);
      bg.addColorStop(0.0, 'rgba(255, 255, 255, 0.99)');
      bg.addColorStop(0.65, 'rgba(226, 241, 255, 0.98)');
      bg.addColorStop(1.0, 'rgba(155, 194, 230, 0.96)');
      ctx.fillStyle = bg;
      ctx.shadowColor = b.held ? 'rgba(98, 235, 255, 0.65)' : 'rgba(80, 125, 175, 0.35)';
      ctx.shadowBlur = b.held ? 14 : 6;
      ctx.beginPath();
      ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Rotating packed snow texture speckles so rolling reads clearly!
      ctx.rotate(b.rot);
      ctx.fillStyle = 'rgba(182, 212, 240, 0.55)';
      for (const sp of b.speckles) {
        ctx.beginPath();
        ctx.arc(Math.cos(sp.a) * sp.d * b.r, Math.sin(sp.a) * sp.d * b.r, sp.s * (b.r / 20), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Twinkling ice sparkles along snowdrift!
    for (const sp of this.sparkles) {
      const a = Math.sin((sp.life / sp.maxLife) * Math.PI);
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = '#e8fbff';
      ctx.translate(sp.x, sp.y);
      ctx.fillRect(-3.5, -0.6, 7, 1.2);
      ctx.fillRect(-0.6, -3.5, 1.2, 7);
      ctx.restore();
    }

    // 5. Realistic multi-layer falling snowflakes (dust + bokeh + rotating hexagonal crystals!)
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      ctx.globalAlpha = f.alpha;
      if (f.kind === 'crystal') {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        const d = f.r * 2.4;
        ctx.drawImage(this.sprites.crystal, -d * 0.5, -d * 0.5, d, d);
        ctx.restore();
      } else {
        const img = f.kind === 'dust' ? this.sprites.dust : this.sprites.bokeh;
        const d = f.r * 2.5;
        ctx.drawImage(img, f.x - d * 0.5, f.y - d * 0.5, d, d);
      }
    }
    ctx.globalAlpha = 1;

    // 6. Sliding snow clumps
    for (let i = 0; i < this.clumps.length; i++) {
      const c = this.clumps[i];
      ctx.globalAlpha = Math.min(1, c.life * 0.8) * c.alpha;
      ctx.drawImage(this.sprites.bokeh, c.x - c.r * 1.3, c.y - c.r * 1.3, c.r * 2.6, c.r * 2.6);
    }
    ctx.globalAlpha = 1;

    // --- Top overlay canvas: flying snowball, sparks & realistic crystalline splat ---
    const sctx = this.sctx;
    sctx.clearRect(0, 0, this.width, this.height);

    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      sctx.globalAlpha = Math.max(0, Math.min(1, s.life / s.maxLife));
      sctx.drawImage(this.sprites.bokeh, s.x - s.r * 1.4, s.y - s.r * 1.4, s.r * 2.8, s.r * 2.8);
    }
    sctx.globalAlpha = 1;

    for (const sp of this.splats) {
      sctx.save();
      sctx.globalAlpha = sp.alpha;
      sctx.translate(sp.x, sp.y);

      // Soft translucent frosted glass halo
      const halo = sctx.createRadialGradient(0, 0, sp.radius * 0.12, 0, 0, sp.radius * 1.6);
      halo.addColorStop(0.0, 'rgba(242, 250, 255, 0.88)');
      halo.addColorStop(0.50, 'rgba(205, 232, 255, 0.45)');
      halo.addColorStop(1.0, 'rgba(175, 220, 255, 0.0)');
      sctx.fillStyle = halo;
      sctx.beginPath();
      sctx.arc(0, 0, sp.radius * 1.6, 0, Math.PI * 2);
      sctx.fill();

      // Radial jagged impact splash rays!
      for (const ray of sp.rays) {
        sctx.save();
        sctx.rotate(ray.a);
        const rg = sctx.createLinearGradient(0, 0, ray.len, 0);
        rg.addColorStop(0, 'rgba(255, 255, 255, 0.88)');
        rg.addColorStop(0.7, 'rgba(218, 240, 255, 0.55)');
        rg.addColorStop(1, 'rgba(200, 232, 255, 0.0)');
        sctx.fillStyle = rg;
        sctx.beginPath();
        sctx.moveTo(0, -ray.w * 0.5);
        sctx.lineTo(ray.len, 0);
        sctx.lineTo(0, ray.w * 0.5);
        sctx.closePath();
        sctx.fill();
        sctx.restore();
      }

      // Layered realistic packed snow blobs
      for (const b of sp.blobs) {
        const bg = sctx.createRadialGradient(b.ox - b.r * 0.28, b.oy - b.r * 0.28, 2, b.ox, b.oy, b.r);
        bg.addColorStop(0.0, 'rgba(255, 255, 255, 0.98)');
        bg.addColorStop(0.68, 'rgba(222, 240, 255, 0.88)');
        bg.addColorStop(1.0, 'rgba(172, 210, 242, 0.0)');
        sctx.fillStyle = bg;
        sctx.beginPath();
        sctx.arc(b.ox, b.oy, b.r, 0, Math.PI * 2);
        sctx.fill();
      }

      // Splatter chunks & droplets
      for (const dr of sp.droplets) {
        sctx.fillStyle = 'rgba(244, 251, 255, 0.88)';
        sctx.beginPath();
        sctx.arc(dr.ox, dr.oy, dr.r, 0, Math.PI * 2);
        sctx.fill();
      }

      // Melting water rivulets sliding down glass!
      if (sp.age > sp.holdDuration) {
        sctx.fillStyle = 'rgba(215, 240, 255, 0.70)';
        for (const d of sp.drips) {
          sctx.beginPath();
          sctx.roundRect(d.ox - d.r * 0.45, d.oy, d.r * 0.9, d.len + d.curY, d.r * 0.5);
          sctx.fill();
        }
      }
      sctx.restore();
    }

    if (this.flyingBall) {
      const b = this.flyingBall;
      for (const tr of b.trail) {
        sctx.globalAlpha = tr.a;
        sctx.drawImage(this.sprites.bokeh, tr.x - tr.r, tr.y - tr.r, tr.r * 2, tr.r * 2);
      }
      sctx.globalAlpha = 1;
      const g = sctx.createRadialGradient(b.x - b.radius * 0.28, b.y - b.radius * 0.28, b.radius * 0.1, b.x, b.y, b.radius);
      g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
      g.addColorStop(0.65, 'rgba(228, 242, 255, 0.98)');
      g.addColorStop(1.0, 'rgba(165, 204, 236, 0.92)');
      sctx.fillStyle = g;
      sctx.shadowColor = 'rgba(200, 232, 255, 0.75)';
      sctx.shadowBlur = 20;
      sctx.beginPath();
      sctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      sctx.fill();
      sctx.shadowBlur = 0;
    }
  }
}
