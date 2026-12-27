const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen, shell, nativeImage } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { handleAssistantCommand, testGeminiKey, SUPPORTED_COMMANDS } = require('./src/ai_assistant');

const APP_DIR = __dirname;
const ASSETS_DIR = path.join(APP_DIR, 'assets');
const AUDIO_DIR = path.join(ASSETS_DIR, 'audio');
const WEB_DIR = path.join(APP_DIR, 'web');
const DATA_DIR = path.join(APP_DIR, 'data');
const DEFAULT_LINES_PATH = path.join(DATA_DIR, 'default_lines.json');
const STATE_PATH = path.join(DATA_DIR, 'state.json');
const TRACKER_EXE = path.join(APP_DIR, 'native', 'WinTracker.exe');

const PORT = 4173;
const HOST = '127.0.0.1';

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// State persistence with safe builtin migration (preserves user edits & audio!)
// ---------------------------------------------------------------------------
function loadState() {
  const def = JSON.parse(fs.readFileSync(DEFAULT_LINES_PATH, 'utf-8'));
  try {
    if (fs.existsSync(STATE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8'));
      const mergedSettings = Object.assign({}, def.settings, raw.settings || {});
      const existingLines = Array.isArray(raw.lines) ? raw.lines : [];
      const existingIds = new Set(existingLines.map((l) => l.id));

      // Attach builtin default audio files if user hasn't uploaded a custom file yet
      const defMap = new Map(def.lines.map((l) => [l.id, l]));
      const mergedLines = existingLines.map((l) => {
        const d = defMap.get(l.id);
        if (d && !l.audio && d.audio && fs.existsSync(path.join(AUDIO_DIR, d.audio))) {
          return Object.assign({}, l, { audio: d.audio });
        }
        return l;
      });
      // Append any newly introduced builtin lines
      for (const dl of def.lines) {
        if (!existingIds.has(dl.id)) mergedLines.push(dl);
      }

      const finalState = { settings: mergedSettings, lines: mergedLines };
      saveState(finalState);
      return finalState;
    }
  } catch (err) {
    console.error('[state] load error:', err);
  }
  saveState(def);
  return def;
}

function saveState(st) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(st, null, 2), 'utf-8');
}

function maskApiKey(k) {
  const s = String(k || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return s.slice(0, 4) + '••••' + s.slice(-4);
}

let state = loadState();
let overlayWin = null;
let tray = null;
let trackerProc = null;
let httpServer = null;
let currentIgnoreMouse = true;
let isPaused = false;
let isOverlayVisible = true;
let registeredHotkeys = [];

function broadcastState() {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('state-updated', publicStateForRenderer());
  }
}

function publicStateForRenderer() {
  const safeSettings = Object.assign({}, state.settings);
  delete safeSettings.geminiApiKey; // keep key strictly in main process!
  return { settings: safeSettings, lines: state.lines };
}

function sendCommand(cmd) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('command', cmd);
  }
}

function setOverlayEnabled(enabled) {
  isOverlayVisible = Boolean(enabled);
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (isOverlayVisible) {
    overlayWin.showInactive();
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    isPaused = false;
    sendCommand({ type: 'set_paused', paused: false });
    sendCommand({ type: 'woken_up' });
  } else {
    isPaused = true;
    sendCommand({ type: 'set_paused', paused: true });
    sendCommand({ type: 'exit_boxing' });
    overlayWin.hide();
  }
  updateTrayMenu();
}

// ---------------------------------------------------------------------------
// Global Hotkeys (Ctrl+M = launch/show, Ctrl+F = hide/disable, Ctrl+Alt+H = secret)
// ---------------------------------------------------------------------------
function registerHotkeys() {
  for (const hk of registeredHotkeys) {
    try { globalShortcut.unregister(hk); } catch {}
  }
  registeredHotkeys = [];

  const hkSecret = 'CommandOrControl+Alt+H';
  try {
    if (globalShortcut.register(hkSecret, () => {
      if (!isOverlayVisible) setOverlayEnabled(true);
      sendCommand({ type: 'secret_huss' });
    })) {
      registeredHotkeys.push(hkSecret);
    }
  } catch (err) {
    console.warn('[hotkey] secret error:', err);
  }

  const extras = [
    ['CommandOrControl+Alt+B', 'start_boxing'],
    ['CommandOrControl+Alt+S', 'build_snowman'],
    ['CommandOrControl+Alt+Q', 'toggle_quick_menu'],
  ];
  for (const [hk, act] of extras) {
    try {
      if (globalShortcut.register(hk, () => {
        if (!isOverlayVisible) setOverlayEnabled(true);
        dispatchRobotAction(act);
      })) {
        registeredHotkeys.push(hk);
      }
    } catch (err) {
      console.warn('[hotkey] failed', hk, err);
    }
  }

  const hkShow = String(state.settings.hotkeyShow || 'CommandOrControl+M').trim();
  if (hkShow) {
    try {
      if (globalShortcut.register(hkShow, () => {
        setOverlayEnabled(true);
      })) {
        registeredHotkeys.push(hkShow);
      }
    } catch (err) {
      console.warn('[hotkey] show error:', err);
    }
  }

  const hkHide = String(state.settings.hotkeyHide || 'CommandOrControl+F').trim();
  if (state.settings.enableHideHotkey !== false && hkHide) {
    try {
      if (globalShortcut.register(hkHide, () => {
        setOverlayEnabled(false);
      })) {
        registeredHotkeys.push(hkHide);
      }
    } catch (err) {
      console.warn('[hotkey] hide error:', err);
    }
  }
}

// ---------------------------------------------------------------------------
// Execute robot action triggered from Jarvis AI or API
// ---------------------------------------------------------------------------
function dispatchRobotAction(act) {
  if (!isOverlayVisible && act !== 'hide') setOverlayEnabled(true);
  switch (act) {
    case 'toggle_snow':
      state.settings.snowEnabled = !state.settings.snowEnabled;
      saveState(state);
      broadcastState();
      updateTrayMenu();
      break;
    case 'hat_on':
      state.settings.santaHat = true;
      saveState(state);
      broadcastState();
      updateTrayMenu();
      break;
    case 'hat_off':
      state.settings.santaHat = false;
      saveState(state);
      broadcastState();
      updateTrayMenu();
      break;
    case 'toggle_hat':
      state.settings.santaHat = !state.settings.santaHat;
      saveState(state);
      broadcastState();
      updateTrayMenu();
      break;
    case 'toggle_pause':
      isPaused = !isPaused;
      sendCommand({ type: 'set_paused', paused: isPaused });
      updateTrayMenu();
      break;
    case 'show_overlay':
      setOverlayEnabled(true);
      break;
    case 'hide_overlay':
      setOverlayEnabled(false);
      break;
    default:
      sendCommand({ type: act });
      break;
  }
}

// ---------------------------------------------------------------------------
// Procedural glowing cyan chibi robot Tray icon
// ---------------------------------------------------------------------------
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, t, data, crc]);
}

function createTrayIcon() {
  const size = 32;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const nx = (x - 15.5) / 13.5;
      const ny = (y - 15.5) / 13.0;
      const d = Math.pow(Math.abs(nx), 2.5) + Math.pow(Math.abs(ny), 2.5);
      let r = 0, g = 0, b = 0, a = 0;
      if (d <= 1.0) {
        const rim = Math.max(0, 1.0 - Math.abs(d - 0.85) * 4.5);
        r = 34 + rim * 40;
        g = 40 + rim * 48;
        b = 52 + rim * 60;
        a = 255;
        const vx = Math.abs(nx) / 0.74;
        const vy = (ny - 0.04) / 0.56;
        if (Math.pow(vx, 3.0) + Math.pow(Math.abs(vy), 3.0) <= 1.0) {
          r = 10; g = 14; b = 22;
          const el = Math.hypot((nx + 0.31) / 0.22, (ny - 0.02) / 0.26);
          const er = Math.hypot((nx - 0.31) / 0.22, (ny - 0.02) / 0.26);
          const e = Math.min(el, er);
          if (e < 0.88 && ny < 0.19) {
            r = 115; g = 238; b = 255;
          } else if (e < 1.25 && ny < 0.25) {
            const gMix = Math.max(0, 1 - (e - 0.88) / 0.37) * 0.55;
            r = Math.round(r + (70 - r) * gMix);
            g = Math.round(g + (225 - g) * gMix);
            b = Math.round(b + (255 - b) * gMix);
          }
        }
      } else if (Math.abs(nx) > 0.92 && Math.abs(nx) < 1.15 && Math.abs(ny) < 0.42) {
        r = 65; g = 220; b = 255; a = 240;
      }
      raw[px] = Math.min(255, Math.max(0, Math.round(r)));
      raw[px + 1] = Math.min(255, Math.max(0, Math.round(g)));
      raw[px + 2] = Math.min(255, Math.max(0, Math.round(b)));
      raw[px + 3] = Math.min(255, Math.max(0, Math.round(a)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return nativeImage.createFromBuffer(png);
}

// ---------------------------------------------------------------------------
// Built-in Localhost Voice Studio & Jarvis AI HTTP Server
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
};

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function readBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('File too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function safeStaticPath(baseDir, relPath) {
  const cleaned = path.normalize(decodeURIComponent(relPath)).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.join(baseDir, cleaned);
  if (!full.startsWith(baseDir)) return null;
  return full;
}

function sanitizeExt(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return ['.mp3', '.wav', '.ogg', '.m4a', '.webm'].includes(ext) ? ext : '.mp3';
}

function startHttpServer() {
  httpServer = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);
      const p = urlObj.pathname;

      res.setHeader('Access-Control-Allow-Origin', `http://${HOST}:${PORT}`);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Filename');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (p === '/api/state' && req.method === 'GET') {
        const pub = Object.assign({}, state.settings);
        const hasKey = Boolean(pub.geminiApiKey && String(pub.geminiApiKey).trim());
        const maskedKey = maskApiKey(pub.geminiApiKey);
        delete pub.geminiApiKey;
        return sendJson(res, 200, {
          settings: pub,
          hasGeminiKey: hasKey,
          geminiKeyMasked: maskedKey,
          lines: state.lines,
          paused: isPaused,
          visible: isOverlayVisible,
          port: PORT,
        });
      }

      if (p === '/api/settings' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const patch = JSON.parse(buf.toString('utf-8') || '{}');
        const allowed = [
          'volume', 'snowEnabled', 'windowSnowEnabled', 'snowIntensity',
          'walkIdleSeconds', 'snowballIdleSeconds', 'robotScale',
          'showSubtitles', 'secretRandomChance', 'hoverCooldownSeconds',
          'geminiApiKey', 'geminiModel', 'aiEnabled',
          'aiOfflineOpenVoiceChance', 'aiApiOpenVoiceChance',
          'santaHat', 'typingPeekEnabled',
          'hotkeyShow', 'hotkeyHide', 'enableHideHotkey',
        ];
        let hkChanged = false;
        for (const k of allowed) {
          if (Object.prototype.hasOwnProperty.call(patch, k)) {
            if (k === 'hotkeyShow' || k === 'hotkeyHide' || k === 'enableHideHotkey') hkChanged = true;
            state.settings[k] = patch[k];
          }
        }
        saveState(state);
        if (hkChanged) registerHotkeys();
        broadcastState();
        updateTrayMenu();
        const pub = Object.assign({}, state.settings);
        const hasKey = Boolean(pub.geminiApiKey && String(pub.geminiApiKey).trim());
        const maskedKey = maskApiKey(pub.geminiApiKey);
        delete pub.geminiApiKey;
        return sendJson(res, 200, { ok: true, settings: pub, hasGeminiKey: hasKey, geminiKeyMasked: maskedKey });
      }

      // ---- Jarvis AI endpoints ----
      if (p === '/api/ai/info' && req.method === 'GET') {
        const hasKey = Boolean(state.settings.geminiApiKey && String(state.settings.geminiApiKey).trim());
        return sendJson(res, 200, {
          hasGeminiKey: hasKey,
          geminiKeyMasked: maskApiKey(state.settings.geminiApiKey),
          geminiModel: state.settings.geminiModel || 'gemini-3.8-flash',
          aiEnabled: state.settings.aiEnabled !== false,
          aiOfflineOpenVoiceChance: state.settings.aiOfflineOpenVoiceChance ?? 0.5,
          aiApiOpenVoiceChance: state.settings.aiApiOpenVoiceChance ?? 1.0,
          commands: SUPPORTED_COMMANDS,
        });
      }

      if (p === '/api/ai/test-key' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const body = JSON.parse(buf.toString('utf-8') || '{}');
        const keyToTest = body.apiKey !== undefined ? body.apiKey : state.settings.geminiApiKey;
        const model = body.model || state.settings.geminiModel || 'gemini-3.8-flash';
        const result = await testGeminiKey(keyToTest, model);
        return sendJson(res, 200, result);
      }

      if (p === '/api/ai/command' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const body = JSON.parse(buf.toString('utf-8') || '{}');
        const text = String(body.text || '').trim();
        const result = await handleAssistantCommand(text, state.settings, {
          onRobotAction: (act) => dispatchRobotAction(act),
        });
        // Speak reply + optional universal voiced clip ("Сейчас открою, пупсик!") on robot!
        if (result.reply && !['throw_snowball', 'build_snowman', 'secret_huss', 'start_boxing'].includes(result.action === 'robot_action' ? result.label : '')) {
          let audioFile = null;
          if (result.playVoice && result.voiceEvent) {
            const voiceLine = state.lines.find((l) => l.event === result.voiceEvent && l.audio);
            if (voiceLine) audioFile = voiceLine.audio;
          }
          sendCommand({
            type: 'ai_speak',
            text: result.reply,
            emotion: result.emotion || 'happy',
            audio: audioFile,
          });
        }
        return sendJson(res, 200, result);
      }

      // ---- Voice lines CRUD ----
      if (p === '/api/lines' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const body = JSON.parse(buf.toString('utf-8') || '{}');
        if (!body.text || !String(body.text).trim()) {
          return sendJson(res, 400, { error: 'Текст реплики не может быть пустым' });
        }
        const id = 'custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        const entry = {
          id,
          event: String(body.event || 'click').trim(),
          text: String(body.text).trim(),
          emotion: String(body.emotion || 'happy').trim(),
          animation: String(body.animation || 'interact').trim(),
          audio: null,
          builtin: false,
          note: String(body.note || 'Пользовательская реплика').trim(),
        };
        state.lines.push(entry);
        saveState(state);
        broadcastState();
        return sendJson(res, 201, { ok: true, line: entry });
      }

      const audioMatch = p.match(/^\/api\/lines\/([^/]+)\/audio$/);
      if (audioMatch) {
        const id = decodeURIComponent(audioMatch[1]);
        const line = state.lines.find((l) => l.id === id);
        if (!line) return sendJson(res, 404, { error: 'Реплика не найдена' });

        if (req.method === 'POST') {
          const buf = await readBody(req, 25 * 1024 * 1024);
          if (!buf.length) return sendJson(res, 400, { error: 'Пустой аудиофайл' });
          const origName = req.headers['x-filename'] ? decodeURIComponent(String(req.headers['x-filename'])) : 'voice.mp3';
          const ext = sanitizeExt(origName);
          const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
          const fileName = `${safeId}_${Date.now()}${ext}`;

          if (line.audio) {
            const oldPath = path.join(AUDIO_DIR, path.basename(line.audio));
            if (fs.existsSync(oldPath)) {
              try { fs.unlinkSync(oldPath); } catch {}
            }
          }
          fs.writeFileSync(path.join(AUDIO_DIR, fileName), buf);
          line.audio = fileName;
          saveState(state);
          broadcastState();
          return sendJson(res, 200, { ok: true, audio: fileName, url: `/audio/${encodeURIComponent(fileName)}` });
        }

        if (req.method === 'DELETE') {
          if (line.audio) {
            const oldPath = path.join(AUDIO_DIR, path.basename(line.audio));
            if (fs.existsSync(oldPath)) {
              try { fs.unlinkSync(oldPath); } catch {}
            }
            line.audio = null;
            saveState(state);
            broadcastState();
          }
          return sendJson(res, 200, { ok: true });
        }
      }

      const lineMatch = p.match(/^\/api\/lines\/([^/]+)$/);
      if (lineMatch) {
        const id = decodeURIComponent(lineMatch[1]);
        const idx = state.lines.findIndex((l) => l.id === id);
        if (idx === -1) return sendJson(res, 404, { error: 'Реплика не найдена' });

        if (req.method === 'PUT') {
          const buf = await readBody(req, 1024 * 1024);
          const patch = JSON.parse(buf.toString('utf-8') || '{}');
          const target = state.lines[idx];
          if (patch.text !== undefined) target.text = String(patch.text).trim();
          if (patch.event !== undefined) target.event = String(patch.event).trim();
          if (patch.emotion !== undefined) target.emotion = String(patch.emotion).trim();
          if (patch.animation !== undefined) target.animation = String(patch.animation).trim();
          if (patch.note !== undefined) target.note = String(patch.note).trim();
          saveState(state);
          broadcastState();
          return sendJson(res, 200, { ok: true, line: target });
        }

        if (req.method === 'DELETE') {
          const removed = state.lines[idx];
          if (removed.audio) {
            const oldPath = path.join(AUDIO_DIR, path.basename(removed.audio));
            if (fs.existsSync(oldPath)) {
              try { fs.unlinkSync(oldPath); } catch {}
            }
          }
          state.lines.splice(idx, 1);
          saveState(state);
          broadcastState();
          return sendJson(res, 200, { ok: true });
        }
      }

      if (p === '/api/test' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const body = JSON.parse(buf.toString('utf-8') || '{}');
        if (!isOverlayVisible) setOverlayEnabled(true);
        if (body.lineId) {
          const line = state.lines.find((l) => l.id === body.lineId);
          if (!line) return sendJson(res, 404, { error: 'Реплика не найдена' });
          sendCommand({ type: 'play_line', line });
          return sendJson(res, 200, { ok: true });
        }
        if (body.action) {
          dispatchRobotAction(body.action);
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 400, { error: 'Missing lineId or action' });
      }

      if (p === '/api/action' && req.method === 'POST') {
        const buf = await readBody(req, 1024 * 1024);
        const body = JSON.parse(buf.toString('utf-8') || '{}');
        dispatchRobotAction(String(body.action || ''));
        return sendJson(res, 200, {
          ok: true,
          snowEnabled: state.settings.snowEnabled,
          santaHat: state.settings.santaHat,
          paused: isPaused,
          visible: isOverlayVisible,
        });
      }

      // ---- Static files ----
      if (p.startsWith('/audio/')) {
        const filePath = safeStaticPath(AUDIO_DIR, p.slice('/audio/'.length));
        if (!filePath || !fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Not found' });
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      if (p.startsWith('/assets/')) {
        const filePath = safeStaticPath(ASSETS_DIR, p.slice('/assets/'.length));
        if (!filePath || !fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Not found' });
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      const rel = p === '/' ? 'index.html' : p.slice(1);
      const webPath = safeStaticPath(WEB_DIR, rel);
      if (webPath && fs.existsSync(webPath) && fs.statSync(webPath).isFile()) {
        const ext = path.extname(webPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        fs.createReadStream(webPath).pipe(res);
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch (err) {
      console.error('[http] error:', err);
      sendJson(res, 500, { error: err.message || 'Server error' });
    }
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`[server] Voice Studio & Jarvis AI listening at http://${HOST}:${PORT}`);
  });
}

// ---------------------------------------------------------------------------
// Native Windows Window, Idle & Privacy-Safe Typing Tracker
// ---------------------------------------------------------------------------
function startTracker() {
  if (!fs.existsSync(TRACKER_EXE)) {
    console.warn('[tracker] WinTracker.exe not found at', TRACKER_EXE);
    return;
  }
  trackerProc = spawn(TRACKER_EXE, ['--exclude-pid', String(process.pid), '--interval', '40'], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });

  let buf = '';
  trackerProc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf-8');
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const data = JSON.parse(line);
        if (overlayWin && !overlayWin.isDestroyed() && isOverlayVisible) {
          overlayWin.webContents.send('tracker', data);
        }
      } catch {}
    }
  });

  trackerProc.on('exit', () => {
    trackerProc = null;
  });
}

// ---------------------------------------------------------------------------
// Overlay Window (visible across all virtual desktops!) & Tray
// ---------------------------------------------------------------------------
function createOverlayWindow() {
  const primary = screen.getPrimaryDisplay();
  const { x, y, width, height } = primary.bounds;

  overlayWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    fullscreenable: false,
    focusable: true,
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  // Keep robot visible on ALL virtual desktops (Win11 workspaces) & over fullscreen apps!
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  currentIgnoreMouse = true;

  overlayWin.loadFile(path.join(APP_DIR, 'src', 'overlay.html'));

  screen.on('display-metrics-changed', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const b = screen.getPrimaryDisplay().bounds;
    overlayWin.setBounds(b);
    overlayWin.webContents.send('bounds-changed', b);
  });

  setInterval(() => {
    if (overlayWin && !overlayWin.isDestroyed() && isOverlayVisible) {
      overlayWin.setAlwaysOnTop(true, 'screen-saver');
      overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
  }, 3500);
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'Chibi Robot Companion • © 2026 ctMaster', enabled: false },
    { type: 'separator' },
    {
      label: '🎙 Студия озвучки и Джарвис ИИ',
      click: () => shell.openExternal(`http://${HOST}:${PORT}`),
    },
    { type: 'separator' },
    {
      label: isOverlayVisible ? '🙈 Скрыть / выключить (Ctrl+F)' : '👁 Показать / запустить (Ctrl+M)',
      click: () => setOverlayEnabled(!isOverlayVisible),
    },
    {
      label: state.settings.santaHat ? '🎅 Шапка Деда Мороза: ВКЛ' : '🎅 Шапка Деда Мороза: ВЫКЛ',
      click: () => dispatchRobotAction('toggle_hat'),
    },
    {
      label: '🥊 Боксировать с роботом! (Ctrl+Alt+B)',
      click: () => dispatchRobotAction('start_boxing'),
    },
    {
      label: '⚡ Быстрые запросы (Ctrl+Alt+Q)',
      click: () => dispatchRobotAction('toggle_quick_menu'),
    },
    {
      label: '⛄ Слепить снеговика (Ctrl+Alt+S)',
      click: () => dispatchRobotAction('build_snowman'),
    },
    { type: 'separator' },
    {
      label: '👋 Помахать',
      click: () => dispatchRobotAction('wave_now'),
    },
    {
      label: '🚶 Прогуляться',
      click: () => dispatchRobotAction('walk_now'),
    },
    {
      label: '⛄ Кинуть снежок!',
      click: () => dispatchRobotAction('throw_snowball'),
    },
    {
      label: '🚀 Бросить за экран (тест)',
      click: () => dispatchRobotAction('test_throw'),
    },
    {
      label: '🤫 Секрет: huss huss huss (Ctrl+Alt+H)',
      click: () => dispatchRobotAction('secret_huss'),
    },
    { type: 'separator' },
    {
      label: state.settings.snowEnabled ? '❄ Снег: ВКЛ' : '❄ Снег: ВЫКЛ',
      click: () => dispatchRobotAction('toggle_snow'),
    },
    {
      label: '🧹 Сбросить сугробы',
      click: () => dispatchRobotAction('reset_snow'),
    },
    {
      label: isPaused ? '▶ Возобновить' : '⏸ Пауза',
      click: () => dispatchRobotAction('toggle_pause'),
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Chibi Robot © 2026 ctMaster (Ctrl+M / Ctrl+F)');
  tray.on('double-click', () => shell.openExternal(`http://${HOST}:${PORT}`));
  updateTrayMenu();
}

// ---------------------------------------------------------------------------
// IPC Handlers
// ---------------------------------------------------------------------------
ipcMain.on('set-ignore-mouse', (_e, ignore) => {
  const next = !!ignore;
  if (overlayWin && !overlayWin.isDestroyed() && next !== currentIgnoreMouse) {
    currentIgnoreMouse = next;
    if (next) {
      overlayWin.setIgnoreMouseEvents(true, { forward: true });
    } else {
      overlayWin.setIgnoreMouseEvents(false);
    }
  }
});

ipcMain.on('focus-overlay', (_e, wantFocus) => {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (wantFocus) {
    overlayWin.focus();
  } else {
    overlayWin.blur();
  }
});

ipcMain.handle('get-initial-state', () => ({
  state: publicStateForRenderer(),
  port: PORT,
  paused: isPaused,
  visible: isOverlayVisible,
  bounds: screen.getPrimaryDisplay().bounds,
}));

ipcMain.on('open-studio', () => {
  shell.openExternal(`http://${HOST}:${PORT}`);
});

ipcMain.handle('update-settings', (_e, patch) => {
  Object.assign(state.settings, patch || {});
  saveState(state);
  broadcastState();
  updateTrayMenu();
  return publicStateForRenderer().settings;
});

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
    startHttpServer();
    createOverlayWindow();
    createTray();
    startTracker();
    registerHotkeys();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (trackerProc) {
      try { trackerProc.kill(); } catch {}
    }
    if (httpServer) {
      try { httpServer.close(); } catch {}
    }
  });

  app.on('window-all-closed', (e) => {
    e.preventDefault();
  });
}
