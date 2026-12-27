/**
 * renderer.js — Full interactive desktop companion controller:
 *  - Three.js PBR dark-chrome chibi robot with 11 Blender NLA animations + 7 eye morph targets
 *  - Toggleable Santa Hat (Robot_SantaHat) & automatic boxing gloves / holographic mini-keyboard
 *  - Dynamic click-through everywhere except robot, snowballs, splats, and active Boxing HUD
 *  - Typing peek & mini-keyboard mirroring (reacts to global typing activity pulses from WinTracker)
 *  - Throw-off-screen physics with screaming voice line + 5s boomerang return (escalating 3 reactions!)
 *  - Interactive Boxing Mini-Game (HP bars, punch/block/telegraph, huss huss huss on robot punch, defeat KO!)
 *  - OS-idle-driven snow walk & snowball throw prank + melting glass splats
 *  - All 15 voiced MP3s + YouTube huss sound + universal Gemini AI speech clip ("Сейчас открою, пупсик!")
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SnowEngine } from './snow.js';

const BASE_PORT = 4173;
const ROBOT_GLB_URL = '../assets/chibi_robot.glb';

// ---------------------------------------------------------------------------
// DOM & Snow Engine
// ---------------------------------------------------------------------------
const snowCanvas = document.getElementById('snow-canvas');
const splatCanvas = document.getElementById('splat-canvas');
const robotCanvas = document.getElementById('robot-canvas');
const bubbleEl = document.getElementById('speech-bubble');
const koStarsEl = document.getElementById('ko-stars');
const telegraphEl = document.getElementById('boxing-telegraph');
const flashEl = document.getElementById('boxing-flash');
const bxHudEl = document.getElementById('boxing-hud');
const bxPlayerHpEl = document.getElementById('bx-player-hp');
const bxPlayerHpTxt = document.getElementById('bx-player-hp-txt');
const bxRobotHpEl = document.getElementById('bx-robot-hp');
const bxRobotHpTxt = document.getElementById('bx-robot-hp-txt');
const bxHintEl = document.getElementById('bx-hint');
const bxBtnPunch = document.getElementById('bx-btn-punch');
const bxBtnBlock = document.getElementById('bx-btn-block');
const bxBtnExit = document.getElementById('bx-btn-exit');
const qmEl = document.getElementById('quick-menu');
const qmClose = document.getElementById('qm-close');
const qmInput = document.getElementById('qm-input');
const qmGo = document.getElementById('qm-go');

const snow = new SnowEngine(snowCanvas, splatCanvas);

// React when user finishes building a snowman!
snow.onUserSnowmanBuilt = () => {
  showBubble('Вау, какой классный снеговик у тебя получился!', 'normal', 3600);
  setEmotionOverride('happy', 3.0);
  playSynthChirp('happy');
  if (mode === 'idle') {
    mode = 'interact';
    playAnim('interact', 0.18, true);
  }
};

// React when a user-thrown snowball bonks the robot!
snow.onBallHitRobot = (bx, by, br, vx, vy) => {
  if (!robotModel || mode === 'thrown_out') return false;
  const s = ROBOT_BASE_PX * (appState.settings.robotScale || 1.0) * (boxing.active ? 1.24 : 1.0);
  const hitW = s * 0.36 + br;
  const hitTop = posY - s * 1.04 - br;
  const hitBot = posY + 12 + br;
  if (bx < posX - hitW || bx > posX + hitW || by < hitTop || by > hitBot) return false;

  scalePop = 0.88;
  snow.lastShake.mag = 6.0;
  if (boxing.active && boxing.state !== 'over') {
    playerPunchRobot();
    return true;
  }
  playSynthChirp('angry');
  const lines = [
    'Ай! Холодно же! Ну сейчас получишь обратно!',
    'Эй! Прямо в мой глянцевый хром!',
    'Ого, снежки? Ладно, держись!',
  ];
  showBubble(lines[Math.floor(Math.random() * lines.length)], 'threat', 3000);
  setEmotionOverride('angry', 2.4);
  if (mode === 'idle' || mode === 'walk') {
    mode = 'interact';
    playAnim('boxing_hit', 0.08, true);
    setTimeout(() => {
      if (mode === 'interact' && Math.random() < 0.55) {
        startSnowballSequence();
      } else if (mode === 'interact') {
        mode = 'idle';
        playAnim('idle', 0.28);
      }
    }, 800);
  }
  return true;
};

let width = window.innerWidth;
let height = window.innerHeight;
let workBottom = height;
let cursorX = -9999;
let cursorY = -9999;
let osIdleSec = 0;
let isUserTyping = false;

// ---------------------------------------------------------------------------
// State & Audio Engine
// ---------------------------------------------------------------------------
let appState = {
  settings: {
    volume: 0.85,
    snowEnabled: true,
    windowSnowEnabled: true,
    snowIntensity: 0.75,
    walkIdleSeconds: 20,
    snowballIdleSeconds: 45,
    robotScale: 1.0,
    showSubtitles: true,
    secretRandomChance: 0.04,
    hoverCooldownSeconds: 10,
    santaHat: false,
    typingPeekEnabled: true,
  },
  lines: [],
};
let isPaused = false;
let currentAudio = null;
let audioCtx = null;
let bubbleTimer = null;
const audioBlobCache = new Map(); // preloaded blob URLs for ZERO-latency playback!

function preloadAudioFile(fileName) {
  if (!fileName || audioBlobCache.has(fileName)) return;
  audioBlobCache.set(fileName, null);
  fetch(`http://127.0.0.1:${BASE_PORT}/audio/${encodeURIComponent(fileName)}`)
    .then((r) => (r.ok ? r.blob() : null))
    .then((blob) => {
      if (blob) audioBlobCache.set(fileName, URL.createObjectURL(blob));
    })
    .catch(() => audioBlobCache.delete(fileName));
}

function preloadAllLineAudios(lines) {
  if (!Array.isArray(lines)) return;
  for (const l of lines) {
    if (l && l.audio) preloadAudioFile(l.audio);
  }
}

function ensureAudioCtx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playSynthChirp(mood = 'happy') {
  const vol = appState.settings.volume ?? 0.85;
  if (vol <= 0.01) return;
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const patterns = {
    happy: [520, 680, 880],
    smirk: [440, 560, 490],
    angry: [340, 260, 220],
    wide: [620, 960, 740],
    secret: [420, 525, 420, 640, 840],
    throw: [310, 420, 210],
    punch: [220, 120],
    block: [780, 580],
    ko: [380, 290, 210, 130],
    scream: [760, 920, 840, 680],
  };
  const notes = patterns[mood] || patterns.happy;
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = mood === 'angry' || mood === 'punch' || mood === 'ko' ? 'triangle' : 'sine';
    const t0 = now + i * 0.072;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * (mood === 'punch' || mood === 'ko' ? 0.5 : 1.08), t0 + 0.075);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.06 * vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.11);
  });
}

function playSplatSound() {
  const vol = appState.settings.volume ?? 0.85;
  if (vol <= 0.01) return;
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * 0.22);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.055));
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1100, now);
  filter.Q.setValueAtTime(1.1, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.24 * vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
}

function stopCurrentAudio() {
  if (currentAudio) {
    try { currentAudio.pause(); currentAudio.src = ''; } catch {}
    currentAudio = null;
  }
}

function showBubble(text, style = 'normal', durationMs = 3500) {
  if (!appState.settings.showSubtitles || !text) return;
  bubbleEl.textContent = text;
  bubbleEl.className = 'visible' + (style === 'secret' ? ' secret' : style === 'threat' ? ' threat' : style === 'boxing' ? ' boxing' : '');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubbleEl.classList.remove('visible'), durationMs);
}

function pickLineForEvent(eventName) {
  const candidates = (appState.lines || []).filter((l) => l.event === eventName);
  if (!candidates.length) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function playAudioFile(fileName, { volumeBoost = 1.0, fallbackMood = 'happy' } = {}) {
  stopCurrentAudio();
  if (fileName) {
    const cachedUrl = audioBlobCache.get(fileName);
    const src = cachedUrl || `http://127.0.0.1:${BASE_PORT}/audio/${encodeURIComponent(fileName)}`;
    const audio = new Audio(src);
    audio.volume = Math.max(0, Math.min(1, (appState.settings.volume ?? 0.85) * volumeBoost));
    currentAudio = audio;
    audio.play().catch(() => playSynthChirp(fallbackMood));
  } else {
    playSynthChirp(fallbackMood);
  }
}

function playVoiceLine(line, { forceStyle = null, durationMs = 3600, volumeBoost = 1.0 } = {}) {
  if (!line) return;
  const style = forceStyle || (
    line.event === 'secret_huss' || line.event === 'boxing_punch' ? 'secret' :
    line.event === 'snowball_threat' || line.event === 'throw_flying' ? 'threat' :
    line.event?.startsWith('boxing_') ? 'boxing' : 'normal'
  );
  showBubble(line.text, style, durationMs);
  if (line.emotion) setEmotionOverride(line.emotion, Math.max(2.0, durationMs / 1000));
  const fallback = line.event === 'secret_huss' || line.event === 'boxing_punch' ? 'secret' : line.event === 'throw_flying' ? 'scream' : line.emotion || 'happy';
  playAudioFile(line.audio, { volumeBoost, fallbackMood: fallback });
}

// ---------------------------------------------------------------------------
// Three.js WebGL Stage
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  canvas: robotCanvas,
  alpha: true,
  antialias: true,
  powerPreference: 'default',
  premultipliedAlpha: true,
});
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(width, height, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(0, width, height, 0, -600, 600);
camera.position.set(0, 0, 300);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 1.05;

scene.add(new THREE.HemisphereLight(0xd8f0ff, 0x263242, 0.95));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
keyLight.position.set(-220, 420, 380);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xaad8ff, 1.15);
fillLight.position.set(280, 180, 220);
scene.add(fillLight);
const rimLight = new THREE.DirectionalLight(0x6fe8ff, 1.85);
rimLight.position.set(120, 320, -240);
scene.add(rimLight);

function makeGlowSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(135, 248, 255, 0.85)');
  grad.addColorStop(0.35, 'rgba(65, 224, 255, 0.36)');
  grad.addColorStop(0.75, 'rgba(30, 185, 255, 0.08)');
  grad.addColorStop(1.0, 'rgba(0, 160, 255, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const glowTex = makeGlowSpriteTexture();

function createHaloSprite(scale, opacity = 0.72) {
  return new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  }));
}

// ---------------------------------------------------------------------------
// Robot Rig, Props & FSM State
// ---------------------------------------------------------------------------
const robotGroup = new THREE.Group();
scene.add(robotGroup);

let robotModel = null;
let mixer = null;
let actions = {};
let activeActionName = null;
let eyesMesh = null;
let chestBone = null;
let handRightBone = null;
let headBone = null;
let keyboardBone = null;
let upperArmLBone = null;
let upperArmRBone = null;
let forearmLBone = null;
let forearmRBone = null;
let cyberKb = null; // Beautiful procedural 3D cyber-deck keyboard facing the robot!
let santaHatObjs = [];
let gloveObjs = [];
let keyboardObjs = [];
let snowballObjs = [];
let allHitMeshes = [];
let coreHalo = null;
let headHalo = null;

const ROBOT_BASE_PX = 188;
let posX = Math.round(width * 0.76);
let posY = Math.round(workBottom);
let facingYaw = -0.22;
let targetYaw = -0.22;
let spinZ = 0;
let scalePop = 1.0;

// Behavioral mode
let mode = 'idle';
// 'idle' | 'walk' | 'interact' | 'drag' | 'thrown_out' | 'returning' | 'snowball' | 'secret' | 'typing' | 'boxing' | 'defeat'

let walkTargetX = posX;
let walkStepTimer = 0;
let lastHoverTime = -999;
let lastSnowReactTime = -999;
let lastIdleWalkTime = 0;
let lastSnowballTime = -999;
let isDragging = false;
let dragOffsetX = 0;
let dragOffsetY = 0;
let dragLinePlayed = false;
let dragStartTime = 0;
let pointerDownPos = null;
let dragSamples = []; // [{ x, y, t }] for throw velocity!
let hoverInside = false;
let currentIgnore = true;
let coreClickTimes = [];
let bodyClickTimes = [];
let quickMenuOpen = false;
let snowmanPhase = null; // { targetX, elapsed, stage }
let lastSnowmanTime = -999;
let lastTauntTime = -999;
let lastIdleActionTime = 0;
let idleCycleIdx = 0;
let isDraggingSnow = false;
let snowDragSamples = [];
let emotionOverride = null;
let clockSec = 0;
let snowballPhase = null;

// Throw-off-screen boomerang state
let throwCount = 0;
let throwVelX = 0;
let throwVelY = 0;
let throwReturnTimer = null;
let lastThrowSide = 1;

// Boxing mini-game state
const boxing = {
  active: false,
  playerHp: 100,
  robotHp: 100,
  blocking: false,
  state: 'idle', // 'idle' | 'telegraph' | 'punching' | 'stunned' | 'over'
  timer: 0,
  attackCooldown: 1.6,
  playerCooldown: 0,
  combo: 0,
  endedTimer: 0,
  winner: null,
};

// ---------------------------------------------------------------------------
// Load GLB
// ---------------------------------------------------------------------------
new GLTFLoader().load(
  ROBOT_GLB_URL,
  (gltf) => {
    robotModel = gltf.scene;
    robotGroup.add(robotModel);

    // Collect ALL multi-material sub-meshes AND parent groups for toggleable props!
    robotModel.traverse((obj) => {
      const nm = (obj.name || '').toLowerCase();
      if (nm.includes('santahat')) santaHatObjs.push(obj);
      if (nm.includes('boxingglove')) gloveObjs.push(obj);
      if (nm.includes('minikeyboard')) keyboardObjs.push(obj);
      if (nm.includes('snowball') && !obj.isBone) snowballObjs.push(obj);
      if (obj.isMesh) {
        allHitMeshes.push(obj);
        if (obj.name.includes('Eyes')) eyesMesh = obj;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if (m.name.includes('Glow')) {
            m.emissiveIntensity = Math.max(m.emissiveIntensity || 1.0, 1.35);
            m.toneMapped = false;
          } else if (m.name.includes('DarkChrome') || m.name.includes('GunmetalTrim')) {
            m.envMapIntensity = 1.45;
          } else if (m.name.includes('VisorGlass')) {
            m.envMapIntensity = 1.75;
          }
        }
      }
      if (obj.isBone) {
        if (obj.name === 'Chest') chestBone = obj;
        if (obj.name === 'Hand.R' || obj.name === 'Hand_R') handRightBone = obj;
        if (obj.name === 'Head') headBone = obj;
        if (obj.name === 'KeyboardBone') keyboardBone = obj;
        if (obj.name === 'UpperArm.L' || obj.name === 'UpperArm_L') upperArmLBone = obj;
        if (obj.name === 'UpperArm.R' || obj.name === 'UpperArm_R') upperArmRBone = obj;
        if (obj.name === 'Forearm.L' || obj.name === 'Forearm_L') forearmLBone = obj;
        if (obj.name === 'Forearm.R' || obj.name === 'Forearm_R') forearmRBone = obj;
      }
    });

    // Remove reliance on old blocky Blender keyboard; keep it hidden and attach sleek 3D Cyber-Deck!
    if (!cyberKb) {
      cyberKb = createCyberKeyboard3D();
      robotGroup.add(cyberKb.group);
    }

    // Apply initial prop visibility
    syncPropVisibility();

    if (chestBone) {
      coreHalo = createHaloSprite(0.18, 0.72);
      coreHalo.scale.set(0.18, 0.18, 1);
      coreHalo.position.set(0, 0.008, 0.116);
      chestBone.add(coreHalo);
    }
    if (headBone) {
      headHalo = createHaloSprite(0.38, 0.22);
      headHalo.scale.set(0.38, 0.38, 1);
      headHalo.position.set(0, 0.205, 0.225);
      headBone.add(headHalo);
    }

    mixer = new THREE.AnimationMixer(robotModel);
    const loopClips = new Set(['idle', 'walk', 'drag', 'typing', 'boxing_idle']);
    for (const clip of gltf.animations) {
      const act = mixer.clipAction(clip);
      const isLoop = loopClips.has(clip.name);
      act.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
      act.clampWhenFinished = !isLoop;
      actions[clip.name] = act;
    }

    mixer.addEventListener('finished', (ev) => {
      const name = ev.action.getClip().name;
      if (name === 'interact' && mode === 'interact') {
        mode = 'idle';
        playAnim('idle', 0.28);
      } else if (name === 'secret_huss' && mode === 'secret') {
        mode = 'idle';
        playAnim('idle', 0.30);
      } else if (name === 'pick_snow_and_throw' && mode === 'snowball') {
        mode = 'idle';
        snowballPhase = null;
        playAnim('idle', 0.30);
      } else if (boxing.active && (name === 'boxing_hit' || name === 'boxing_punch')) {
        if (boxing.state !== 'over') {
          boxing.state = 'idle';
          playAnim('boxing_idle', 0.16);
        }
      }
    });

    playAnim('idle', 0.0);
    updateRobotTransform();

    setTimeout(() => {
      const line = pickLineForEvent('startup');
      playVoiceLine(line, { durationMs: 4200 });
      if (line && line.animation === 'interact') {
        mode = 'interact';
        playAnim('interact', 0.20);
      }
    }, 900);
  },
  undefined,
  (err) => {
    console.error('[GLB] load error:', err);
    showBubble('Ошибка загрузки 3D-модели!', 'threat', 5000);
  }
);

function syncPropVisibility() {
  const showHat = Boolean(appState.settings.santaHat);
  const showGloves = boxing.active || mode === 'defeat' || activeActionName === 'boxing_punch' || activeActionName === 'boxing_idle' || activeActionName === 'boxing_hit';
  const showKb = (mode === 'typing' && activeActionName === 'typing' && isUserTyping);
  const showBall = (activeActionName === 'pick_snow_and_throw');
  for (const h of santaHatObjs) h.visible = showHat;
  for (const g of gloveObjs) g.visible = showGloves;
  // Always hide old simple Blender keyboard; show sleek 3D cyber-deck keyboard instead!
  for (const k of keyboardObjs) k.visible = false;
  if (cyberKb) cyberKb.group.visible = showKb;
  for (const b of snowballObjs) b.visible = showBall;
}

function playAnim(name, fadeSec = 0.22, restart = false) {
  if (!mixer || !actions[name]) return;
  if (activeActionName === name && !restart) return;
  const next = actions[name];
  if (activeActionName && actions[activeActionName] && activeActionName !== name) {
    actions[activeActionName].fadeOut(fadeSec);
  }
  next.reset();
  next.setEffectiveTimeScale(1.0);
  next.setEffectiveWeight(1.0);
  next.fadeIn(fadeSec).play();
  activeActionName = name;
  syncPropVisibility();
}

function setEmotionOverride(emotionName, durationSec = 2.4) {
  const valid = ['happy', 'angry', 'wide', 'smirk', 'blink', 'wink_l', 'wink_r'];
  const key = String(emotionName || '').toLowerCase();
  if (!valid.includes(key)) return;
  emotionOverride = { name: key, until: clockSec + durationSec };
}

function applyEmotionOverride(dt) {
  if (!eyesMesh || !eyesMesh.morphTargetDictionary || !eyesMesh.morphTargetInfluences) return;
  if (!emotionOverride || clockSec > emotionOverride.until) return;
  const map = { happy: 'Happy', angry: 'Angry', wide: 'Wide', smirk: 'Smirk', blink: 'Blink', wink_l: 'Wink_L', wink_r: 'Wink_R' };
  const targetName = map[emotionOverride.name];
  for (const [k, idx] of Object.entries(eyesMesh.morphTargetDictionary)) {
    const goal = k === targetName ? 1.0 : 0.0;
    eyesMesh.morphTargetInfluences[idx] += (goal - eyesMesh.morphTargetInfluences[idx]) * Math.min(1, dt * 12);
  }
}

function updateRobotTransform() {
  const scaleBoost = boxing.active ? 1.24 : 1.0;
  const s = ROBOT_BASE_PX * (appState.settings.robotScale || 1.0) * scalePop * scaleBoost;
  const threeY = height - posY + snow.lastShake.y;
  robotGroup.position.set(posX + snow.lastShake.x, threeY, 0);
  robotGroup.scale.set(s, s, s);
  robotGroup.rotation.set(0, facingYaw, spinZ);
}

function getWorldScreenPos(obj, offset = new THREE.Vector3()) {
  const v = offset.clone();
  if (obj) obj.localToWorld(v);
  return { x: v.x, y: height - v.y };
}

function updateOverlayAnchors() {
  const s = ROBOT_BASE_PX * (appState.settings.robotScale || 1.0) * (boxing.active ? 1.24 : 1.0);
  const headTop = posY - s * (appState.settings.santaHat ? 1.22 : 1.05);
  const bx = Math.max(150, Math.min(width - 150, posX));
  const by = Math.max(boxing.active ? 148 : 88, headTop);
  if (bubbleEl.classList.contains('visible')) {
    bubbleEl.style.left = `${bx}px`;
    bubbleEl.style.top = `${by}px`;
  }
  if (telegraphEl.classList.contains('active')) {
    telegraphEl.style.left = `${posX}px`;
    telegraphEl.style.top = `${Math.max(120, headTop - 16)}px`;
  }
  if (koStarsEl.classList.contains('active')) {
    koStarsEl.style.left = `${posX}px`;
    koStarsEl.style.top = `${Math.max(95, posY - s * 0.85)}px`;
  }
}

// ---------------------------------------------------------------------------
// Gorgeous 3D Cyber-Deck Holographic Keyboard (mounted directly in her hands,
// physically angled facing HER visor + integrated translucent holo key display!)
// ---------------------------------------------------------------------------
const KB_ROWS = [
  ['1','2','3','4','5','6','7','8','9','0','-','BS'],
  ['Q','W','E','R','T','Y','U','I','O','P','[',']'],
  ['A','S','D','F','G','H','J','K','L',';',"'",'ENTER'],
  ['SHIFT','Z','X','C','V','B','N','M',',','.','/'],
  ['SPACE'],
];
const KEY_META = new Map();
const keyLitTimers = new Map();
const handTap = { L: 0, R: 0, lx: 0, rx: 0, ly: 0, ry: 0 };
let lastKeyLabel = '';
let lastKeyLabelUntil = 0;

function roundRectCanvas(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function createCyberKeyboard3D() {
  const group = new THREE.Group();
  // Positioned right in front of her waist/hands; rotated -20° around X so
  // the top keybed physically slopes UP away from her tummy -> FACES THE ROBOT!
  group.position.set(0, 0.365, 0.335);
  group.rotation.x = THREE.MathUtils.degToRad(-20);
  group.visible = false;

  // Live high-res 768x320 CanvasTexture showing EVERY individual sculpted keycap!
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  // Precompute pixel rects & 3D normalized positions for every key
  const keyRects = [];
  const padX = 24, padY = 22, innerW = 768 - padX * 2, innerH = 320 - padY * 2;
  const rowH = (innerH - 4 * 10) / 5;
  KB_ROWS.forEach((row, rIdx) => {
    const y = padY + rIdx * (rowH + 10);
    if (rIdx === 4) {
      const w = 360;
      const x = (768 - w) * 0.5;
      keyRects.push({ k: 'SPACE', label: 'SPACE', x, y, w, h: rowH, r: rIdx, xFrac: 0, yFrac: 0, hand: 'both' });
      KEY_META.set('SPACE', { r: rIdx, xFrac: 0, yFrac: 0, hand: 'both' });
      return;
    }
    const weights = row.map((k) => (k === 'ENTER' || k === 'BS' ? 1.55 : k === 'SHIFT' ? 1.85 : 1.0));
    const totalW = weights.reduce((a, b) => a + b, 0);
    const gap = 8;
    const availW = innerW - gap * (row.length - 1);
    let curX = padX;
    row.forEach((k, cIdx) => {
      const w = (weights[cIdx] / totalW) * availW;
      const cx = curX + w * 0.5;
      const xFrac = ((cx - 384) / 360);
      const yFrac = (3 - Math.min(3, rIdx)) / 3;
      const hand = xFrac < 0.04 ? 'L' : 'R';
      const label = k === 'BS' ? '⌫' : k === 'ENTER' ? '↵' : k === 'SHIFT' ? '⇧' : k;
      keyRects.push({ k, label, x: curX, y, w, h: rowH, r: rIdx, xFrac, yFrac, hand });
      KEY_META.set(k, { r: rIdx, xFrac, yFrac, hand });
      curX += w + gap;
    });
  });

  // 1. Sleek rounded dark-chrome aluminum chassis matching robot armor
  const chShape = new THREE.Shape();
  const cw = 0.275, cd = 0.118, cr = 0.022;
  chShape.moveTo(-cw + cr, -cd);
  chShape.lineTo(cw - cr, -cd);
  chShape.quadraticCurveTo(cw, -cd, cw, -cd + cr);
  chShape.lineTo(cw, cd - cr);
  chShape.quadraticCurveTo(cw, cd, cw - cr, cd);
  chShape.lineTo(-cw + cr, cd);
  chShape.quadraticCurveTo(-cw, cd, -cw, cd - cr);
  chShape.lineTo(-cw, -cd + cr);
  chShape.quadraticCurveTo(-cw, -cd, -cw + cr, -cd);
  const chGeo = new THREE.ExtrudeGeometry(chShape, {
    depth: 0.016, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 3,
  });
  chGeo.rotateX(Math.PI * 0.5);
  chGeo.translate(0, 0.008, 0);
  const chMat = new THREE.MeshStandardMaterial({
    color: 0x161d28, metalness: 0.88, roughness: 0.24, envMapIntensity: 1.5,
  });
  group.add(new THREE.Mesh(chGeo, chMat));

  // 2. Thin glowing cyan RGB perimeter strip wrapping chassis!
  const rimGeo = new THREE.EdgesGeometry(chGeo, 35);
  const rimMat = new THREE.LineBasicMaterial({ color: 0x56f0ff, transparent: true, opacity: 0.82 });
  group.add(new THREE.LineSegments(rimGeo, rimMat));

  // 3. Soft translucent cyan bottom under-glow rail
  const glowBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.51, 0.004, 0.006),
    new THREE.MeshBasicMaterial({ color: 0x67f2ff, transparent: true, opacity: 0.9 })
  );
  glowBar.position.set(0, -0.002, 0.12);
  group.add(glowBar);

  // 4. Live mechanical keybed surface lying flat ON TOP facing the robot!
  const bedGeo = new THREE.PlaneGeometry(0.52, 0.215);
  const bedMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.98, side: THREE.DoubleSide,
  });
  const bedMesh = new THREE.Mesh(bedGeo, bedMat);
  // Rotate so top face (+Z local) points UP (+Y) facing the robot's visor!
  bedMesh.rotation.x = -Math.PI * 0.5;
  // Flip X horizontally? Wait: from robot's viewpoint (facing +Z), her left is +X!
  // Keeping standard camera reading order on the integrated holo-projection makes it crystal clear.
  bedMesh.position.set(0, 0.0145, 0);
  group.add(bedMesh);

  // 5. Compact crystal-clear translucent holographic projection right on the keyboard!
  //    (stays low & airy so her chest core glows right through and her eyes stay 100% clear!)
  const holoGeo = new THREE.PlaneGeometry(0.46, 0.16);
  const holoMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0.76, side: THREE.DoubleSide, depthWrite: false,
  });
  const holoMesh = new THREE.Mesh(holoGeo, holoMat);
  holoMesh.position.set(0, 0.092, 0.122);
  holoMesh.rotation.x = THREE.MathUtils.degToRad(16);
  group.add(holoMesh);

  // Thin crisp frame bracket holding the holographic screen onto the keyboard
  const framePts = new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.466, 0.166));
  const holoFrame = new THREE.LineSegments(
    framePts,
    new THREE.LineBasicMaterial({ color: 0x7ef8ff, transparent: true, opacity: 0.72 })
  );
  holoFrame.position.copy(holoMesh.position);
  holoFrame.rotation.copy(holoMesh.rotation);
  group.add(holoFrame);

  // 6. Pop-up 3D physical white-cyan keycap flash directly on the keybed!
  const flashGeo = new THREE.BoxGeometry(0.036, 0.014, 0.032);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xbaffff, transparent: true, opacity: 0.96 });
  const flashMesh = new THREE.Mesh(flashGeo, flashMat);
  flashMesh.visible = false;
  group.add(flashMesh);

  // Integrated single-key glyph canvas badge floating right at top center of the keyboard hologram
  const badgeCanvas = document.createElement('canvas');
  badgeCanvas.width = 256;
  badgeCanvas.height = 96;
  const bctx = badgeCanvas.getContext('2d');
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  const badgeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.20, 0.075),
    new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  );
  badgeMesh.position.set(0, 0.214, 0.138);
  badgeMesh.rotation.x = THREE.MathUtils.degToRad(18);
  badgeMesh.visible = false;
  group.add(badgeMesh);

  function redrawKeybed() {
    ctx.clearRect(0, 0, 768, 320);
    // Sleek glassy deck background
    const bg = ctx.createLinearGradient(0, 0, 0, 320);
    bg.addColorStop(0, 'rgba(8, 22, 38, 0.92)');
    bg.addColorStop(1, 'rgba(12, 34, 54, 0.88)');
    roundRectCanvas(ctx, 6, 6, 756, 308, 26);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(92, 238, 255, 0.78)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Draw every sculpted keycap!
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const kr of keyRects) {
      const litUntil = keyLitTimers.get(kr.k) || 0;
      const isLit = litUntil > clockSec;

      roundRectCanvas(ctx, kr.x, kr.y + (isLit ? 3 : 0), kr.w, kr.h - (isLit ? 2 : 0), 9);
      if (isLit) {
        ctx.fillStyle = '#c8fcff';
        ctx.shadowColor = '#55f2ff';
        ctx.shadowBlur = 22;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#041422';
      } else {
        const kg = ctx.createLinearGradient(0, kr.y, 0, kr.y + kr.h);
        kg.addColorStop(0, 'rgba(32, 68, 98, 0.90)');
        kg.addColorStop(1, 'rgba(14, 34, 54, 0.92)');
        ctx.fillStyle = kg;
        ctx.fill();
        ctx.strokeStyle = 'rgba(98, 232, 255, 0.42)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#bef6ff';
      }
      ctx.font = kr.k === 'SPACE' ? 'bold 18px "Segoe UI", sans-serif' : 'bold 21px "Segoe UI", sans-serif';
      ctx.fillText(kr.label, kr.x + kr.w * 0.5, kr.y + kr.h * 0.52 + (isLit ? 3 : 0));
    }
    tex.needsUpdate = true;
  }

  function drawBadge(label) {
    bctx.clearRect(0, 0, 256, 96);
    roundRectCanvas(bctx, 18, 12, 220, 72, 18);
    bctx.fillStyle = 'rgba(10, 32, 52, 0.92)';
    bctx.fill();
    bctx.strokeStyle = '#7ef8ff';
    bctx.lineWidth = 4;
    bctx.stroke();
    bctx.fillStyle = '#eaffff';
    bctx.font = 'bold 34px "Segoe UI", sans-serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText(label, 128, 49);
    badgeTex.needsUpdate = true;
  }

  let dirty = true;
  redrawKeybed();

  return {
    group,
    flashMesh,
    badgeMesh,
    keyRects,
    markDirty() { dirty = true; },
    setBadge(label) {
      drawBadge(label);
      badgeMesh.visible = true;
    },
    update(dt, nowSec) {
      // Gentle sci-fi hovering bob while typing!
      group.position.y = 0.365 + Math.sin(nowSec * 3.4) * 0.008;
      if (flashMesh.visible && nowSec > (flashMesh.userData.until || 0)) {
        flashMesh.visible = false;
      }
      if (badgeMesh.visible && nowSec > lastKeyLabelUntil) {
        badgeMesh.visible = false;
      }
      // Clear expired lit keys and repaint only when needed (super light on Intel UHD!)
      for (const [k, until] of keyLitTimers.entries()) {
        if (nowSec > until) {
          keyLitTimers.delete(k);
          dirty = true;
        }
      }
      if (dirty) {
        dirty = false;
        redrawKeybed();
      }
    },
  };
}

function registerLiveKeys(keys) {
  if (!Array.isArray(keys) || !keys.length) return;
  const now = clockSec;
  for (const rawKey of keys) {
    const k = String(rawKey || '').toUpperCase();
    const mappedKey = k === '=' ? '-' : k === '\\' ? ']' : k === 'TAB' ? 'Q' : k;
    const meta = KEY_META.get(mappedKey);
    if (!meta) continue;
    keyLitTimers.set(mappedKey, now + 0.28);

    if (meta.hand === 'L' || meta.hand === 'both') {
      handTap.L = 1.0; handTap.lx = meta.xFrac; handTap.ly = meta.yFrac;
    }
    if (meta.hand === 'R' || meta.hand === 'both') {
      handTap.R = 1.0; handTap.rx = meta.xFrac; handTap.ry = meta.yFrac;
    }

    if (cyberKb) {
      cyberKb.markDirty();
      const kr = cyberKb.keyRects.find((it) => it.k === mappedKey);
      if (kr) {
        const fx = ((kr.x + kr.w * 0.5) / 768 - 0.5) * 0.52;
        const fz = ((kr.y + kr.h * 0.5) / 320 - 0.5) * 0.215;
        cyberKb.flashMesh.position.set(fx, 0.017, fz);
        cyberKb.flashMesh.scale.set(kr.k === 'SPACE' ? 4.2 : 1.0, 1.0, 1.0);
        cyberKb.flashMesh.visible = true;
        cyberKb.flashMesh.userData.until = now + 0.16;
      }
      const badgeTxt = k === 'BS' ? '⌫ BS' : k === 'SPACE' ? '␣ SPACE' : k === 'ENTER' ? '↵ ENTER' : k === 'SHIFT' ? '⇧ SHIFT' : k;
      cyberKb.setBadge(badgeTxt);
    }
    lastKeyLabel = k;
    lastKeyLabelUntil = now + 0.60;
  }
}

function updateLiveKeyboardVisuals(dt) {
  if (cyberKb && cyberKb.group.visible) {
    cyberKb.update(dt, clockSec);
  }
  handTap.L = Math.max(0, handTap.L - dt * 5.2);
  handTap.R = Math.max(0, handTap.R - dt * 5.2);
}

function applyExactKeyHandTargets() {
  if (mode !== 'typing') return;
  if (upperArmLBone) {
    upperArmLBone.rotation.z += handTap.lx * 0.26;
    upperArmLBone.rotation.x += handTap.L * 0.28 - handTap.ly * 0.08;
  }
  if (forearmLBone) forearmLBone.rotation.x += handTap.L * 0.36;
  if (upperArmRBone) {
    upperArmRBone.rotation.z += handTap.rx * 0.26;
    upperArmRBone.rotation.x += handTap.R * 0.28 - handTap.ry * 0.08;
  }
  if (forearmRBone) forearmRBone.rotation.x += handTap.R * 0.36;
}

// ---------------------------------------------------------------------------
// Throw-Off-Screen & 5-Second Return Mechanic
// ---------------------------------------------------------------------------
function launchRobotOffScreen(vx, vy) {
  if (boxing.active) exitBoxing();
  isDragging = false;
  pointerDownPos = null;
  mode = 'thrown_out';
  snowballPhase = null;
  clearTimeout(throwReturnTimer);

  // Ensure a brisk dramatic toss direction toward closest horizontal edge!
  const speed = Math.hypot(vx, vy);
  if (speed < 500) {
    lastThrowSide = posX < width * 0.5 ? -1 : 1;
    throwVelX = lastThrowSide * 1350;
    throwVelY = -520;
  } else {
    lastThrowSide = vx >= 0 ? 1 : -1;
    const scale = Math.min(2200, Math.max(1150, speed)) / speed;
    throwVelX = vx * scale;
    throwVelY = Math.min(-240, vy * scale);
  }

  playAnim('drag', 0.12, true);
  const screamLine = pickLineForEvent('throw_flying') || {
    text: 'А-а-а! Куда-а-а ты меня бросаешь?!',
    event: 'throw_flying',
    emotion: 'wide',
    audio: null,
  };
  playVoiceLine(screamLine, { forceStyle: 'threat', durationMs: 2800, volumeBoost: 1.0 });

  // Schedule guaranteed dramatic return after 5 seconds!
  throwReturnTimer = setTimeout(returnFromThrow, 5000);
}

function returnFromThrow() {
  throwCount += 1;
  mode = 'returning';
  spinZ = 0;
  posX = lastThrowSide < 0 ? -110 : width + 110;
  posY = workBottom - 26;
  targetYaw = lastThrowSide < 0 ? 0.25 : -0.25;
  walkTargetX = Math.max(150, Math.min(width - 150, lastThrowSide < 0 ? 220 : width - 220));
  playAnim('walk', 0.18, true);

  let evKey = 'throw_return_1';
  let volBoost = 1.0;
  let style = 'normal';
  let fallbackText = 'От меня ты не избавишься!';
  if (throwCount === 2) {
    evKey = 'throw_return_2';
    fallbackText = 'Ничего у тебя не получится, пупсик! Я всегда буду рядом.';
  } else if (throwCount >= 3) {
    evKey = 'throw_return_3';
    volBoost = 1.2;
    style = 'threat';
    fallbackText = 'Хватит меня бросать!';
  }

  setTimeout(() => {
    const line = pickLineForEvent(evKey) || { text: fallbackText, event: evKey, emotion: throwCount >= 3 ? 'angry' : 'smirk', audio: null };
    playVoiceLine(line, { forceStyle: style, durationMs: 3900, volumeBoost: volBoost });
  }, 380);
}

// ---------------------------------------------------------------------------
// Interactive Boxing Mini-Game!
// ---------------------------------------------------------------------------
function updateBoxingHud() {
  bxPlayerHpEl.style.width = `${Math.max(0, boxing.playerHp)}%`;
  bxPlayerHpTxt.textContent = String(Math.max(0, Math.round(boxing.playerHp)));
  bxRobotHpEl.style.width = `${Math.max(0, boxing.robotHp)}%`;
  bxRobotHpTxt.textContent = String(Math.max(0, Math.round(boxing.robotHp)));
}

function flashScreen(type = 'hit') {
  flashEl.className = type;
  setTimeout(() => { flashEl.className = ''; }, 170);
}

function startBoxing() {
  if (!robotModel) return;
  if (mode === 'thrown_out') return;
  clearTimeout(throwReturnTimer);
  isDragging = false;
  boxing.active = true;
  boxing.playerHp = 100;
  boxing.robotHp = 100;
  boxing.blocking = false;
  boxing.state = 'idle';
  boxing.attackCooldown = 1.9;
  boxing.playerCooldown = 0;
  boxing.combo = 0;
  boxing.winner = null;
  boxing.endedTimer = 0;
  mode = 'boxing';
  spinZ = 0;
  koStarsEl.classList.remove('active');
  telegraphEl.classList.remove('active');

  // Step dramatically to center arena!
  posX = Math.round(width * 0.5);
  posY = Math.round(workBottom);
  targetYaw = 0.0;
  scalePop = 1.1;

  bxHudEl.classList.add('active');
  bxHintEl.innerHTML = 'Клик по роботу / <b>Пробел</b> — удар • <b>Shift / ПКМ</b> — блок • <b>Esc</b> — выход';
  updateBoxingHud();
  window.robotAPI.setIgnoreMouse(false);
  window.robotAPI.focusOverlay(true);

  playAnim('boxing_idle', 0.20, true);
  syncPropVisibility();

  const line = pickLineForEvent('boxing_start') || {
    text: 'Ого, решил вызвать меня на бой? Ну держись, пупсик, я надеваю перчатки!',
    event: 'boxing_start',
    emotion: 'smirk',
    audio: null,
  };
  playVoiceLine(line, { forceStyle: 'boxing', durationMs: 4000 });
}

function exitBoxing() {
  boxing.active = false;
  boxing.blocking = false;
  boxing.state = 'idle';
  bxHudEl.classList.remove('active');
  telegraphEl.classList.remove('active');
  koStarsEl.classList.remove('active');
  flashEl.className = '';
  if (mode === 'boxing' || mode === 'defeat') {
    mode = 'idle';
    playAnim('idle', 0.28);
  }
  syncPropVisibility();
  window.robotAPI.setIgnoreMouse(true);
  currentIgnore = true;
}

function playerPunchRobot() {
  if (!boxing.active || boxing.state === 'over' || boxing.playerCooldown > 0) return;
  boxing.playerCooldown = 0.28;
  boxing.combo += 1;
  const dmg = 11 + Math.min(6, boxing.combo * 1.5);
  boxing.robotHp = Math.max(0, boxing.robotHp - dmg);
  scalePop = 0.90;
  snow.lastShake.mag = 6.5;
  playSynthChirp('punch');
  updateBoxingHud();

  // Burst cute impact stars at robot!
  for (let k = 0; k < 10; k++) {
    snow.sparks.push({
      x: posX + (Math.random() - 0.5) * 90,
      y: posY - 125 + (Math.random() - 0.5) * 80,
      vx: (Math.random() - 0.5) * 280,
      vy: -60 - Math.random() * 190,
      r: 3 + Math.random() * 4,
      life: 0.42,
      maxLife: 0.42,
    });
  }

  if (boxing.robotHp <= 0) {
    finishBoxing('player');
    return;
  }
  if (boxing.state !== 'telegraph') {
    boxing.state = 'stunned';
    playAnim('boxing_hit', 0.08, true);
  }
}

function finishBoxing(winner) {
  boxing.state = 'over';
  boxing.winner = winner;
  boxing.endedTimer = 0;
  telegraphEl.classList.remove('active');

  if (winner === 'player') {
    // Player wins! Robot plays comical defeat/KO slump + dizzy stars!
    mode = 'defeat';
    playAnim('defeat', 0.16, true);
    koStarsEl.classList.add('active');
    bxHintEl.innerHTML = '🏆 <b>ТЫ ПОБЕДИЛ!</b> Нажми «Выход» или подожди...';
    playSynthChirp('ko');
    const line = pickLineForEvent('boxing_lose') || {
      text: 'Ай-ай, всё-всё, сдаюсь! У тебя тяжёлая рука, пупсик... реванш потом!',
      event: 'boxing_lose',
      emotion: 'blink',
      audio: null,
    };
    playVoiceLine(line, { forceStyle: 'boxing', durationMs: 5200 });
  } else {
    // Robot wins! Celebratory secret_huss dance!
    playAnim('secret_huss', 0.18, true);
    bxHintEl.innerHTML = '🤖 <b>НОКАУТ!</b> Робот победил! Нажми «Выход»...';
    const line = pickLineForEvent('boxing_win') || {
      text: 'Хе-хе, нокаут! Не зря у меня титановые кулачки!',
      event: 'boxing_win',
      emotion: 'happy',
      audio: null,
    };
    playVoiceLine(line, { forceStyle: 'boxing', durationMs: 4800 });
  }
}

// Boxing controls (HUD buttons + keyboard!)
bxBtnPunch.addEventListener('click', (e) => { e.stopPropagation(); playerPunchRobot(); });
bxBtnBlock.addEventListener('pointerdown', (e) => { e.stopPropagation(); boxing.blocking = true; });
bxBtnBlock.addEventListener('pointerup', () => { boxing.blocking = false; });
bxBtnBlock.addEventListener('pointerleave', () => { boxing.blocking = false; });
bxBtnExit.addEventListener('click', (e) => { e.stopPropagation(); exitBoxing(); });

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && quickMenuOpen) { closeQuickMenu(); return; }
  if (!boxing.active) return;
  if (e.code === 'Space') { e.preventDefault(); playerPunchRobot(); }
  if (e.key === 'Shift') boxing.blocking = true;
  if (e.key === 'Escape') exitBoxing();
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'Shift') boxing.blocking = false;
});

// ---------------------------------------------------------------------------
// High-level actions
// ---------------------------------------------------------------------------
function startAutonomousWalk(targetX = null, speak = true) {
  if (isPaused || !robotModel || boxing.active || mode === 'thrown_out') return;
  const margin = 110;
  if (targetX === null) {
    const side = posX > width * 0.5 ? -1 : 1;
    const dist = 160 + Math.random() * Math.min(340, width * 0.35);
    walkTargetX = Math.max(margin, Math.min(width - margin, posX + side * dist));
  } else {
    walkTargetX = Math.max(margin, Math.min(width - margin, targetX));
  }
  mode = 'walk';
  playAnim('walk', 0.25);
  lastIdleWalkTime = clockSec;
  if (speak && Math.random() < 0.72) playVoiceLine(pickLineForEvent('walk'), { durationMs: 3200 });
}

function openQuickMenu() {
  if (boxing.active || mode === 'thrown_out') return;
  quickMenuOpen = true;
  const menuW = 288;
  const menuH = 330;
  const left = Math.max(16, Math.min(width - menuW - 16, posX - menuW * 0.5));
  const top = Math.max(16, Math.min(workBottom - menuH - 12, posY - 190 - menuH));
  qmEl.style.left = `${left}px`;
  qmEl.style.top = `${top}px`;
  qmEl.classList.add('active');
  window.robotAPI.setIgnoreMouse(false);
  currentIgnore = false;
  window.robotAPI.focusOverlay(true);
  setTimeout(() => qmInput.focus(), 60);
}

function closeQuickMenu() {
  if (!quickMenuOpen) return;
  quickMenuOpen = false;
  qmEl.classList.remove('active');
  qmInput.blur();
  if (!boxing.active && !isDragging) {
    window.robotAPI.setIgnoreMouse(true);
    currentIgnore = true;
  }
}

async function runQuickCommandText(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  closeQuickMenu();
  try {
    const res = await fetch(`http://127.0.0.1:${BASE_PORT}/api/ai/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean }),
    });
    const data = await res.json();
    if (!data.ok && data.reply) showBubble(data.reply, 'threat', 3600);
  } catch {
    showBubble('Нет связи с локальным сервером!', 'threat', 3000);
  }
}

qmClose.addEventListener('click', (e) => { e.stopPropagation(); closeQuickMenu(); });
qmGo.addEventListener('click', (e) => { e.stopPropagation(); const v = qmInput.value; qmInput.value = ''; runQuickCommandText(v); });
qmInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { const v = qmInput.value; qmInput.value = ''; runQuickCommandText(v); }
  if (e.key === 'Escape') closeQuickMenu();
});
qmEl.querySelectorAll('[data-qcmd]').forEach((btn) => {
  btn.addEventListener('click', (e) => { e.stopPropagation(); runQuickCommandText(btn.dataset.qcmd); });
});
qmEl.querySelectorAll('[data-qaction]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const act = btn.dataset.qaction;
    closeQuickMenu();
    fetch(`http://127.0.0.1:${BASE_PORT}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: act }),
    }).catch(() => {});
  });
});

function startBuildSnowman() {
  if (!robotModel || boxing.active || mode === 'drag' || mode === 'thrown_out' || mode === 'snowman') return;
  closeQuickMenu();
  const offset = posX > width * 0.5 ? -86 : 86;
  const smX = Math.max(110, Math.min(width - 110, posX + offset));
  mode = 'snowman';
  snowmanPhase = { targetX: smX, elapsed: 0, stage: 0 };
  lastSnowmanTime = clockSec;
  targetYaw = smX > posX ? 0.8 : -0.8;
  playAnim('interact', 0.2, true);
  showBubble('Сейчас слеплю тебе классного снеговика!', 'normal', 3200);
  playSynthChirp('happy');
}

function startSnowballSequence() {
  if (isPaused || !robotModel || boxing.active || mode === 'drag' || mode === 'snowball' || mode === 'thrown_out') return;
  closeQuickMenu();
  mode = 'snowball';
  targetYaw = 0.0;
  snowballPhase = { elapsed: 0, scooped: false, threatened: false, thrown: false };
  lastSnowballTime = clockSec;
  playAnim('pick_snow_and_throw', 0.18, true);
  // Slightly paced to 0.88x so the full 4.36s snowball_threat_1.mp3 finishes right on release!
  if (actions.pick_snow_and_throw) actions.pick_snow_and_throw.setEffectiveTimeScale(0.88);
  // Start audio immediately (preloaded blob = zero lag!) so the chuckle matches crouching
  // and "Сейчас ты у меня получишь!" lands right during aim -> throw!
  snowballPhase.threatened = true;
  playVoiceLine(pickLineForEvent('snowball_threat'), { forceStyle: 'threat', durationMs: 4100 });
}

function triggerSecretHuss() {
  if (!robotModel || mode === 'drag' || mode === 'thrown_out') return;
  mode = 'secret';
  targetYaw = 0.0;
  playAnim('secret_huss', 0.18, true);
  const line = pickLineForEvent('secret_huss') || { text: 'huss huss huss', event: 'secret_huss', emotion: 'smirk', audio: 'secret_huss_1.mp3' };
  playVoiceLine(line, { forceStyle: 'secret', durationMs: 3100 });
}

function triggerInteractWave() {
  if (!robotModel || mode === 'drag' || mode === 'thrown_out') return;
  mode = 'interact';
  targetYaw = posX > width * 0.55 ? -0.18 : 0.18;
  playAnim('interact', 0.18, true);
  playVoiceLine(pickLineForEvent('click'), { durationMs: 3100 });
}

// ---------------------------------------------------------------------------
// Hit-Testing & Pointer Events
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

function hitTestRobot(mx, my) {
  if (!robotModel || !allHitMeshes.length || mode === 'thrown_out') return { hit: false, core: false };
  const s = ROBOT_BASE_PX * (appState.settings.robotScale || 1.0) * (boxing.active ? 1.24 : 1.0);
  if (mx < posX - s * 0.52 || mx > posX + s * 0.52 || my < posY - s * 1.25 || my > posY + 14) {
    return { hit: false, core: false };
  }
  ndc.x = (mx / width) * 2 - 1;
  ndc.y = -((my / height) * 2 - 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(allHitMeshes, false);
  if (!hits.length) return { hit: false, core: false };

  const objName = hits[0].object.name || '';
  let coreHit = objName.includes('CoreGlow') || objName.includes('CoreBezel');
  if (!coreHit && chestBone) {
    const cp = getWorldScreenPos(chestBone, new THREE.Vector3(0, 0.008, 0.106));
    if (Math.hypot(mx - cp.x, my - cp.y) < 22 * (appState.settings.robotScale || 1.0)) coreHit = true;
  }
  return { hit: true, core: coreHit };
}

function startTaunt() {
  if (!robotModel || boxing.active || mode !== 'idle') return;
  lastTauntTime = clockSec;
  targetYaw = 0.0;
  // Use expressive voiced teasing lines or playful provocation bubbles!
  const roll = Math.random();
  if (roll < 0.35) {
    const l = pickLineForEvent('click');
    playVoiceLine(l, { durationMs: 3200 });
    mode = 'interact';
    playAnim('interact', 0.18, true);
  } else if (roll < 0.65) {
    const l = pickLineForEvent('hover');
    playVoiceLine(l, { durationMs: 3000 });
    mode = 'interact';
    playAnim('interact', 0.20, true);
  } else {
    const teases = [
      'Эй, уснул что ли? Смотри, сейчас снежок прилетит!',
      'Скучно-о-о... Может побоксируем? Нажми Ctrl+Alt+B!',
      'Если не будешь со мной играть — я закидаю экран снегом!',
      'Псс! Попробуй слепить снеговика из сугроба внизу!',
      'Я тут вообще-то жду внимания! 3× клик по мне — меню команд!',
    ];
    showBubble(teases[Math.floor(Math.random() * teases.length)], 'normal', 4000);
    setEmotionOverride('smirk', 3.0);
    playSynthChirp('smirk');
    mode = 'interact';
    playAnim('interact', 0.20, true);
  }
}

function updateClickThrough() {
  if (boxing.active || isDragging || isDraggingSnow || quickMenuOpen) {
    if (currentIgnore) {
      currentIgnore = false;
      window.robotAPI.setIgnoreMouse(false);
    }
    return;
  }
  const rHit = hitTestRobot(cursorX, cursorY);
  const sHit = snow.hitTestInteractive(cursorX, cursorY);
  const shouldIgnore = !(rHit.hit || Boolean(sHit));
  if (shouldIgnore !== currentIgnore) {
    currentIgnore = shouldIgnore;
    window.robotAPI.setIgnoreMouse(shouldIgnore);
  }
  if (rHit.hit && !hoverInside && !isPaused && (mode === 'idle' || mode === 'typing')) {
    hoverInside = true;
    scalePop = 1.045;
    if (clockSec - lastHoverTime > (appState.settings.hoverCooldownSeconds || 10)) {
      lastHoverTime = clockSec;
      const line = pickLineForEvent('hover');
      playVoiceLine(line, { durationMs: 2500 });
      if (line && line.animation === 'interact') {
        mode = 'interact';
        playAnim('interact', 0.18, true);
      }
    }
  } else if (!rHit.hit) {
    hoverInside = false;
  }
}

window.addEventListener('pointerdown', (e) => {
  cursorX = e.clientX;
  cursorY = e.clientY;
  if (quickMenuOpen) {
    if (!qmEl.contains(e.target)) closeQuickMenu();
    else return;
  }
  if (boxing.active) {
    if (e.button === 2) {
      boxing.blocking = true;
      return;
    }
    if (e.button === 0 && hitTestRobot(e.clientX, e.clientY).hit) {
      playerPunchRobot();
    }
    return;
  }
  if (e.button !== 0) return;
  const poked = snow.pokeAt(e.clientX, e.clientY);
  if (poked) {
    playSynthChirp('happy');
    return;
  }
  const rHit = hitTestRobot(e.clientX, e.clientY);
  if (rHit.hit) {
    pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now(), core: rHit.core };
    dragOffsetX = posX - e.clientX;
    dragOffsetY = posY - e.clientY;
    dragStartTime = clockSec;
    dragLinePlayed = false;
    dragSamples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    return;
  }
  // Grab existing user snowball OR scoop a brand-new snowball straight from the snowdrift!
  const grabbed = snow.grabSnowAt(e.clientX, e.clientY);
  if (grabbed) {
    isDraggingSnow = true;
    snowDragSamples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    playSynthChirp('happy');
    window.robotAPI.setIgnoreMouse(false);
    currentIgnore = false;
  }
});

window.addEventListener('pointermove', (e) => {
  cursorX = e.clientX;
  cursorY = e.clientY;
  if (boxing.active) return;

  if (isDraggingSnow) {
    const now = performance.now();
    snow.dragHeldBall(e.clientX, e.clientY);
    snowDragSamples.push({ x: e.clientX, y: e.clientY, t: now });
    while (snowDragSamples.length > 8 || (snowDragSamples.length > 2 && now - snowDragSamples[0].t > 130)) {
      snowDragSamples.shift();
    }
    return;
  }

  if (pointerDownPos && !isDragging) {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 9) {
      isDragging = true;
      mode = 'drag';
      snowballPhase = null;
      playAnim('drag', 0.16, true);
      if (!dragLinePlayed) {
        dragLinePlayed = true;
        playVoiceLine(pickLineForEvent('drag'), { durationMs: 3200 });
      }
    }
  }
  if (isDragging) {
    const now = performance.now();
    posX = e.clientX + dragOffsetX;
    posY = Math.max(85, Math.min(workBottom + 24, e.clientY + dragOffsetY));
    dragSamples.push({ x: e.clientX, y: e.clientY, t: now });
    while (dragSamples.length > 8 || (dragSamples.length > 2 && now - dragSamples[0].t > 130)) {
      dragSamples.shift();
    }
  }
});

window.addEventListener('pointerup', (e) => {
  if (boxing.active) {
    if (e.button === 2) boxing.blocking = false;
    return;
  }
  if (e.button !== 0) return;

  if (isDraggingSnow) {
    isDraggingSnow = false;
    let vx = 0, vy = 0;
    if (snowDragSamples.length >= 2) {
      const a = snowDragSamples[0];
      const b = snowDragSamples[snowDragSamples.length - 1];
      const dt = Math.max(0.016, (b.t - a.t) / 1000);
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    const res = snow.releaseHeldBall(vx, vy);
    if (res && res.event === 'snowman_stack') {
      playSynthChirp('happy');
      if (res.stage < 4) {
        showBubble('Ого! Кати ещё один снежок сверху — получится снеговик!', 'normal', 2900);
      }
    }
    return;
  }

  if (isDragging) {
    let vx = 0, vy = 0;
    if (dragSamples.length >= 2) {
      const a = dragSamples[0];
      const b = dragSamples[dragSamples.length - 1];
      const dt = Math.max(0.016, (b.t - a.t) / 1000);
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    const speed = Math.hypot(vx, vy);
    const nearEdge = posX < 55 || posX > width - 55;
    // Throw off screen on brisk fling OR dragging past the screen edge!
    if (speed > 880 || nearEdge) {
      launchRobotOffScreen(vx, vy);
      return;
    }
    isDragging = false;
    mode = 'idle';
    spinZ = 0;
    playAnim('idle', 0.28);
    pointerDownPos = null;
    return;
  }

  if (!pointerDownPos) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  const wasCore = pointerDownPos.core;
  pointerDownPos = null;

  if (dist < 10) {
    scalePop = 1.09;
    const nowMs = performance.now();
    if (wasCore) {
      coreClickTimes = coreClickTimes.filter((t) => nowMs - t < 1100);
      coreClickTimes.push(nowMs);
      if (coreClickTimes.length >= 3) {
        coreClickTimes = [];
        bodyClickTimes = [];
        triggerSecretHuss();
        return;
      }
    } else {
      bodyClickTimes = bodyClickTimes.filter((t) => nowMs - t < 1050);
      bodyClickTimes.push(nowMs);
      if (bodyClickTimes.length >= 3) {
        bodyClickTimes = [];
        coreClickTimes = [];
        openQuickMenu();
        return;
      }
    }
    if (Math.random() < (appState.settings.secretRandomChance ?? 0.04)) {
      triggerSecretHuss();
      return;
    }
    triggerInteractWave();
  }
});

window.addEventListener('contextmenu', (e) => {
  if (boxing.active) {
    e.preventDefault();
    return;
  }
  if (hitTestRobot(e.clientX, e.clientY).hit) {
    e.preventDefault();
    window.robotAPI.openStudio();
  }
});

// ---------------------------------------------------------------------------
// IPC Wiring
// ---------------------------------------------------------------------------
function applyState(nextState) {
  if (!nextState) return;
  appState = nextState;
  snow.setSettings({
    enabled: Boolean(appState.settings.snowEnabled),
    windowSnowEnabled: Boolean(appState.settings.windowSnowEnabled),
    intensity: Number(appState.settings.snowIntensity ?? 0.75),
  });
  preloadAllLineAudios(appState.lines);
  syncPropVisibility();
}

window.robotAPI.getInitialState().then((init) => {
  if (init && init.state) applyState(init.state);
  if (init && init.bounds) handleResize(init.bounds.width, init.bounds.height);
  if (init && typeof init.paused === 'boolean') isPaused = init.paused;
});

window.robotAPI.onStateUpdated((nextState) => applyState(nextState));
window.robotAPI.onBoundsChanged((b) => handleResize(b.width, b.height));

window.robotAPI.onTracker((data) => {
  cursorX = data.cx;
  cursorY = data.cy;
  if (data.work) workBottom = Math.min(height, Math.max(120, data.work.y + data.work.h));
  osIdleSec = (data.idle || 0) / 1000;
  isUserTyping = Boolean(data.typing);
  if (appState.settings.typingPeekEnabled !== false && Array.isArray(data.keys) && data.keys.length) {
    registerLiveKeys(data.keys);
  }
  snow.updateWindows(data);
});

window.robotAPI.onCommand((cmd) => {
  if (!cmd || !cmd.type) return;
  switch (cmd.type) {
    case 'reset_snow': snow.resetSnow(); break;
    case 'wave_now': triggerInteractWave(); break;
    case 'walk_now': startAutonomousWalk(null, true); break;
    case 'throw_snowball': startSnowballSequence(); break;
    case 'build_snowman': startBuildSnowman(); break;
    case 'toggle_quick_menu':
      if (quickMenuOpen) closeQuickMenu();
      else openQuickMenu();
      break;
    case 'secret_huss': triggerSecretHuss(); break;
    case 'test_throw': launchRobotOffScreen(posX < width * 0.5 ? -1500 : 1500, -560); break;
    case 'start_boxing': startBoxing(); break;
    case 'exit_boxing': exitBoxing(); break;
    case 'woken_up':
      if (mode === 'idle') {
        playAnim('interact', 0.18, true);
        mode = 'interact';
        playVoiceLine(pickLineForEvent('startup'), { durationMs: 3200 });
      }
      break;
    case 'set_paused':
      isPaused = Boolean(cmd.paused);
      if (isPaused && !boxing.active) {
        mode = 'idle';
        playAnim('idle', 0.25);
      }
      break;
    case 'ai_speak':
      showBubble(cmd.text, 'normal', 4200);
      if (cmd.emotion) setEmotionOverride(cmd.emotion, 3.0);
      if (cmd.audio) {
        playAudioFile(cmd.audio, { fallbackMood: cmd.emotion || 'happy' });
      } else {
        playSynthChirp(cmd.emotion || 'happy');
      }
      if (mode === 'idle') {
        mode = 'interact';
        playAnim('interact', 0.18, true);
      }
      break;
    case 'play_line':
      if (cmd.line) {
        const l = cmd.line;
        if (l.event === 'throw_flying') {
          launchRobotOffScreen(1450, -520);
        } else if (l.animation === 'pick_snow_and_throw') {
          startSnowballSequence();
        } else if (l.animation === 'secret_huss' && l.event === 'secret_huss') {
          triggerSecretHuss();
        } else if (l.animation === 'defeat') {
          mode = 'defeat';
          playAnim('defeat', 0.18, true);
          koStarsEl.classList.add('active');
          playVoiceLine(l, { forceStyle: 'boxing', durationMs: 4200 });
          setTimeout(() => { if (mode === 'defeat' && !boxing.active) { koStarsEl.classList.remove('active'); mode = 'idle'; playAnim('idle', 0.35); } }, 4500);
        } else if (l.animation === 'walk') {
          startAutonomousWalk(null, false);
          playVoiceLine(l, { durationMs: 3200 });
        } else if (l.animation === 'drag') {
          mode = 'idle';
          playAnim('drag', 0.18, true);
          playVoiceLine(l, { durationMs: 2800 });
          setTimeout(() => { if (mode === 'idle' && !isDragging) playAnim('idle', 0.30); }, 2000);
        } else if (l.animation === 'boxing_punch') {
          gloveObjs.forEach((g) => g.visible = true);
          playAnim('boxing_punch', 0.12, true);
          playVoiceLine(l, { forceStyle: 'secret', durationMs: 3000 });
          setTimeout(() => { if (!boxing.active) { syncPropVisibility(); playAnim('idle', 0.25); } }, 1800);
        } else if (l.animation === 'boxing_idle') {
          startBoxing();
        } else {
          if (l.animation && actions[l.animation]) {
            mode = l.animation === 'interact' ? 'interact' : 'idle';
            playAnim(l.animation, 0.18, true);
          }
          playVoiceLine(l, { durationMs: 3600 });
        }
      }
      break;
  }
});

function handleResize(w, h) {
  width = Math.max(320, Math.round(w));
  height = Math.max(240, Math.round(h));
  camera.right = width;
  camera.top = height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  snow.resize(width, height);
  posX = Math.max(60, Math.min(width - 60, posX));
  workBottom = Math.min(height, workBottom);
}
window.addEventListener('resize', () => handleResize(window.innerWidth, window.innerHeight));

// ---------------------------------------------------------------------------
// Main 60 FPS Loop
// ---------------------------------------------------------------------------
let lastFrameTime = performance.now();

function tick(nowMs) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameTime) / 1000));
  lastFrameTime = nowMs;
  clockSec += dt;

  snow.update(dt);
  snow.render();

  // Throw-off-screen flight physics
  if (mode === 'thrown_out') {
    throwVelY += 1180 * dt;
    posX += throwVelX * dt;
    posY += throwVelY * dt;
    spinZ += (throwVelX > 0 ? -9.5 : 9.5) * dt;
  } else if (mode === 'returning') {
    const dx = walkTargetX - posX;
    if (Math.abs(dx) < 8) {
      mode = 'idle';
      targetYaw = posX > width * 0.5 ? -0.20 : 0.20;
      playAnim('idle', 0.26);
    } else {
      posX += Math.sign(dx) * Math.min(Math.abs(dx), 145 * dt);
      targetYaw = Math.sign(dx) > 0 ? 1.05 : -1.05;
    }
    const snowH = snow.enabled ? Math.min(26, snow.getBottomSnowHeightAt(posX) * 0.65) : 0;
    posY += ((workBottom - snowH) - posY) * Math.min(1, dt * 8.0);
  } else if (!isDragging) {
    const snowH = snow.enabled ? Math.min(26, snow.getBottomSnowHeightAt(posX) * 0.65) : 0;
    posY += ((workBottom - snowH) - posY) * Math.min(1, dt * 8.0);
  }

  scalePop += (1.0 - scalePop) * Math.min(1, dt * 10.0);

  if (coreHalo) {
    coreHalo.material.opacity = 0.66 + Math.sin(clockSec * 2.8) * 0.12 + (mode === 'secret' || boxing.active ? 0.25 : 0);
  }

  // Boxing mini-game AI loop!
  if (boxing.active) {
    boxing.playerCooldown = Math.max(0, boxing.playerCooldown - dt);
    if (boxing.state === 'over') {
      boxing.endedTimer += dt;
      if (boxing.endedTimer > 5.8) exitBoxing();
    } else if (boxing.state === 'idle' || boxing.state === 'stunned') {
      boxing.attackCooldown -= dt;
      if (boxing.attackCooldown <= 0) {
        boxing.state = 'telegraph';
        boxing.timer = 0.68;
        telegraphEl.classList.add('active');
        setEmotionOverride('angry', 1.4);
      }
    } else if (boxing.state === 'telegraph') {
      boxing.timer -= dt;
      if (boxing.timer <= 0) {
        telegraphEl.classList.remove('active');
        boxing.state = 'punching';
        playAnim('boxing_punch', 0.08, true);
        // Play "huss huss huss" RIGHT when she throws punches!
        const punchVoice = pickLineForEvent('boxing_punch') || pickLineForEvent('secret_huss');
        playAudioFile(punchVoice?.audio || 'secret_huss_1.mp3', { fallbackMood: 'secret' });
        showBubble('huss huss huss!', 'secret', 1350);

        setTimeout(() => {
          if (!boxing.active || boxing.state === 'over') return;
          if (boxing.blocking) {
            flashScreen('block');
            playSynthChirp('block');
            boxing.playerHp = Math.max(0, boxing.playerHp - 3);
            showBubble('Ой, заблокировал!', 'boxing', 1200);
          } else {
            flashScreen('hit');
            snow.lastShake.mag = 12.0;
            playSynthChirp('punch');
            boxing.playerHp = Math.max(0, boxing.playerHp - 16);
          }
          updateBoxingHud();
          if (boxing.playerHp <= 0) {
            finishBoxing('robot');
          } else {
            boxing.attackCooldown = 1.65 + Math.random() * 1.1;
          }
        }, 280);
      }
    }
  }
  // Normal autonomous AI + typing peek!
  else if (!isPaused && robotModel && !isDragging && mode !== 'thrown_out' && mode !== 'returning') {
    const typingEnabled = appState.settings.typingPeekEnabled !== false;
    if (typingEnabled && isUserTyping && mode === 'idle') {
      mode = 'typing';
      // 3/4 side view so you clearly see the keyboard facing HER visor AND all glowing keys!
      targetYaw = posX > width * 0.5 ? -0.46 : 0.46;
      playAnim('typing', 0.22, true);
    } else if (mode === 'typing' && !isUserTyping) {
      mode = 'idle';
      playAnim('idle', 0.28);
    }

    const walkIdleThreshold = Math.max(8, Number(appState.settings.walkIdleSeconds ?? 20));
    const ballIdleThreshold = Math.max(walkIdleThreshold + 10, Number(appState.settings.snowballIdleSeconds ?? 45));

    // Lively autonomous idle behavior when user isn't touching her:
    // cycles smoothly through strolling, provoking/taunting, snowball throwing & snowman building!
    if (mode === 'idle' && osIdleSec >= walkIdleThreshold && clockSec - lastIdleActionTime >= 11) {
      lastIdleActionTime = clockSec;
      const cycle = idleCycleIdx % 4;
      idleCycleIdx += 1;

      if (osIdleSec >= ballIdleThreshold && clockSec - lastSnowballTime >= ballIdleThreshold * 0.85) {
        startSnowballSequence();
      } else if (cycle === 0) {
        startAutonomousWalk(null, true);
      } else if (cycle === 1) {
        startTaunt();
      } else if (cycle === 2 && snow.enabled && snow.getTotalBottomSnowVolume() > 8 && snow.getSnowmanCount() < 2 && clockSec - lastSnowmanTime > 55) {
        startBuildSnowman();
      } else if (cycle === 3 && snow.enabled) {
        startSnowballSequence();
      } else {
        startAutonomousWalk(null, true);
      }
    }

    if (mode === 'snowman' && snowmanPhase) {
      snowmanPhase.elapsed += dt;
      const st = snowmanPhase.elapsed;
      const targetStage = st < 0.55 ? 0 : st < 1.25 ? 1 : st < 1.95 ? 2 : st < 2.65 ? 3 : 4;
      if (targetStage > snowmanPhase.stage) {
        snowmanPhase.stage = targetStage;
        snow.buildSnowmanAt(snowmanPhase.targetX, targetStage);
        playAnim('interact', 0.16, true);
        scalePop = 1.07;
      }
      if (st >= 3.25) {
        snowmanPhase = null;
        mode = 'idle';
        targetYaw = posX > width * 0.5 ? -0.2 : 0.2;
        playAnim('idle', 0.30);
        showBubble('Готово! Посмотри, какой милашка!', 'normal', 3200);
        playSynthChirp('happy');
      }
    }

    if (mode === 'idle' && snow.enabled && snow.getTotalWindowSnowPeak() > 11 && clockSec - lastSnowReactTime > 95) {
      lastSnowReactTime = clockSec;
      playVoiceLine(pickLineForEvent('snow_react'), { durationMs: 3600 });
    }

    if (mode === 'walk') {
      const dx = walkTargetX - posX;
      if (Math.abs(dx) < 8) {
        mode = 'idle';
        targetYaw = posX > width * 0.55 ? -0.22 : 0.22;
        playAnim('idle', 0.28);
      } else {
        const dir = Math.sign(dx);
        posX += dir * Math.min(Math.abs(dx), 88 * dt);
        targetYaw = dir > 0 ? 1.15 : -1.15;
        walkStepTimer += dt;
        if (walkStepTimer > 0.22) {
          walkStepTimer = 0;
          snow.depressSnowAt(posX, 38, 0.22);
        }
      }
    }

    if (mode === 'snowball' && snowballPhase) {
      snowballPhase.elapsed += dt;
      const t = snowballPhase.elapsed;
      // Synced to 0.88x clip speed + snowball_threat_1.mp3 waveform!
      // 0.33-0.67s giggle -> 0.82s scoop! -> 1.61-3.93s threat -> 3.94s throw! -> hit immediately plays snowball_hit!
      if (!snowballPhase.scooped && t >= 0.82) {
        snowballPhase.scooped = true;
        snow.scoopSnowAt(posX);
      }
      if (!snowballPhase.thrown && t >= 3.94) {
        snowballPhase.thrown = true;
        playSynthChirp('throw');
        const launchPt = handRightBone ? getWorldScreenPos(handRightBone) : { x: posX - 24, y: posY - 125 };
        snow.launchSnowball(launchPt.x, launchPt.y, () => {
          playSplatSound();
          // Immediate reaction audio (zero extra delay, preloaded in memory!)
          playVoiceLine(pickLineForEvent('snowball_hit'), { durationMs: 4200 });
        });
      }
    }
  }

  facingYaw += (targetYaw - facingYaw) * Math.min(1, dt * 6.0);
  if (mixer) mixer.update(dt);
  applyExactKeyHandTargets();
  applyEmotionOverride(dt);
  syncPropVisibility();
  updateLiveKeyboardVisuals(dt);
  updateRobotTransform();
  updateOverlayAnchors();
  updateClickThrough();
  renderer.render(scene, camera);
}

requestAnimationFrame(tick);
