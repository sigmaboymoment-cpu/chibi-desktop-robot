const EVENT_LABELS = {
  startup: '🚀 Запуск',
  click: '🖱 Клик',
  hover: '✨ Наведение',
  walk: '🚶 Прогулка',
  drag: '✋ Перетаскивание',
  throw_flying: '💨 Бросок за экран',
  throw_return_1: '↩ Возврат #1',
  throw_return_2: '↩ Возврат #2',
  throw_return_3: '↩ Возврат #3+',
  snow_react: '❄ Реакция на снег',
  snowball_threat: '😈 Угроза снежком',
  snowball_hit: '💥 Попадание снежка',
  secret_huss: '🤫 Секрет (huss huss huss)',
  ai_open: '🤖 ИИ: открытие',
  ai_chat: '🤖 ИИ: ответ',
  ai_error: '🤖 ИИ: ошибка',
  boxing_start: '🥊 Бокс: вызов',
  boxing_punch: '🥊 Бокс: удар (huss)',
  boxing_lose: '🥊 Бокс: поражение робота',
  boxing_win: '🥊 Бокс: победа робота',
  custom: '⭐ Пользовательское',
};

const EMOTION_LABELS = {
  happy: '😊 happy',
  smirk: '😏 smirk',
  angry: '😠 angry',
  wide: '😲 wide',
  blink: '😌 blink',
};

const ANIMS = [
  'interact', 'idle', 'walk', 'drag', 'pick_snow_and_throw', 'secret_huss',
  'typing', 'boxing_idle', 'boxing_punch', 'boxing_hit', 'defeat',
];

let state = { settings: {}, lines: [], hasGeminiKey: false, geminiKeyMasked: '' };
let toastTimer = null;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    let err = 'Ошибка запроса';
    try { err = (await res.json()).error || err; } catch {}
    throw new Error(err);
  }
  return res.json();
}

async function loadState() {
  try {
    state = await api('/api/state');
    document.getElementById('status-pill').classList.remove('offline');
    document.getElementById('status-text').textContent = 'Робот подключён';
    renderAll();
  } catch {
    document.getElementById('status-pill').classList.add('offline');
    document.getElementById('status-text').textContent = 'Нет связи с приложением';
  }
}

async function loadAiInfo() {
  try {
    const info = await api('/api/ai/info');
    const grid = document.getElementById('ai-commands-list');
    grid.innerHTML = (info.commands || [])
      .map((c) => `<div class="cmd-item"><b>${escapeHtml(c.cmd)}</b><span>${escapeHtml(c.desc)}</span></div>`)
      .join('');
    updateAiBadges(info.hasGeminiKey, info.geminiKeyMasked);
  } catch {}
}

function updateAiBadges(hasKey, masked) {
  const badge = document.getElementById('ai-mode-badge');
  const status = document.getElementById('ai-key-status');
  if (hasKey) {
    badge.textContent = '✨ Gemini API активен';
    badge.className = 'badge audio-ok';
    status.textContent = masked || 'подключён';
  } else {
    badge.textContent = '⚡ Офлайн (без ключа)';
    badge.className = 'badge';
    status.textContent = 'не задан';
  }
}

function renderAll() {
  renderSettings();
  renderLines();
  renderScript();
}

function renderSettings() {
  const s = state.settings || {};
  document.getElementById('btn-toggle-snow').textContent = s.snowEnabled ? '❄ Снег: ВКЛ' : '❄ Снег: ВЫКЛ';
  document.getElementById('btn-toggle-hat').textContent = s.santaHat ? '🎅 Шапка: ВКЛ' : '🎅 Шапка: ВЫКЛ';

  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

  setVal('set-volume', s.volume ?? 0.85);
  document.getElementById('val-volume').textContent = `${Math.round((s.volume ?? 0.85) * 100)}%`;

  setVal('set-scale', s.robotScale ?? 1.0);
  document.getElementById('val-scale').textContent = `${Math.round((s.robotScale ?? 1.0) * 100)}%`;

  setChk('set-hat', s.santaHat ?? false);
  setChk('set-typing-peek', s.typingPeekEnabled ?? true);
  setChk('set-subtitles', s.showSubtitles ?? true);
  setChk('set-snow', s.snowEnabled ?? true);
  setChk('set-winsnow', s.windowSnowEnabled ?? true);

  setVal('set-intensity', s.snowIntensity ?? 0.75);
  document.getElementById('val-intensity').textContent = `${Math.round((s.snowIntensity ?? 0.75) * 100)}%`;

  setVal('set-walk-idle', s.walkIdleSeconds ?? 20);
  document.getElementById('val-walk-idle').textContent = `${s.walkIdleSeconds ?? 20} с`;

  setVal('set-ball-idle', s.snowballIdleSeconds ?? 90);
  document.getElementById('val-ball-idle').textContent = `${s.snowballIdleSeconds ?? 90} с`;

  setVal('set-secret', s.secretRandomChance ?? 0.04);
  document.getElementById('val-secret').textContent = `${Math.round((s.secretRandomChance ?? 0.04) * 100)}%`;

  setVal('ai-model', s.geminiModel || 'gemini-3.8-flash');
  setVal('set-ai-off-chance', s.aiOfflineOpenVoiceChance ?? 0.5);
  document.getElementById('val-ai-off-chance').textContent = `${Math.round((s.aiOfflineOpenVoiceChance ?? 0.5) * 100)}%`;
  setVal('set-ai-api-chance', s.aiApiOpenVoiceChance ?? 1.0);
  document.getElementById('val-ai-api-chance').textContent = `${Math.round((s.aiApiOpenVoiceChance ?? 1.0) * 100)}%`;

  setChk('set-enable-hide-hk', s.enableHideHotkey ?? true);
  setVal('set-hk-show', s.hotkeyShow || 'CommandOrControl+M');
  setVal('set-hk-hide', s.hotkeyHide || 'CommandOrControl+F');
  document.getElementById('lbl-hk-hide').textContent = (s.hotkeyHide || 'Ctrl+F').replace('CommandOrControl', 'Ctrl');

  updateAiBadges(state.hasGeminiKey, state.geminiKeyMasked);
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderLines() {
  const filter = document.getElementById('filter-event').value;
  const listEl = document.getElementById('lines-list');
  const lines = (state.lines || []).filter((l) => filter === 'all' || l.event === filter);
  document.getElementById('lines-count').textContent = `${lines.length} реплик`;

  listEl.innerHTML = lines.map((line) => {
    const isSpecial = line.event === 'secret_huss' || line.event.startsWith('boxing_');
    const hasAudio = Boolean(line.audio);
    const eventOptions = Object.entries(EVENT_LABELS)
      .map(([k, lbl]) => `<option value="${k}" ${line.event === k ? 'selected' : ''}>${lbl}</option>`).join('');
    const emotionOptions = Object.entries(EMOTION_LABELS)
      .map(([k, lbl]) => `<option value="${k}" ${line.emotion === k ? 'selected' : ''}>${lbl}</option>`).join('');
    const animOptions = ANIMS
      .map((a) => `<option value="${a}" ${line.animation === a ? 'selected' : ''}>${a}</option>`).join('');

    return `
      <div class="line-card ${isSpecial ? 'is-secret' : ''}" data-id="${escapeHtml(line.id)}">
        <div class="line-top">
          <span class="badge">${EVENT_LABELS[line.event] || escapeHtml(line.event)}</span>
          <span class="badge emotion">${EMOTION_LABELS[line.emotion] || escapeHtml(line.emotion)}</span>
          <span class="badge ${hasAudio ? 'audio-ok' : 'audio-none'}">${hasAudio ? '🔊 ' + escapeHtml(line.audio) : 'Без аудио (сигнал)'}</span>
        </div>
        <div class="line-controls">
          <input class="line-text-input" type="text" value="${escapeHtml(line.text)}" data-field="text" />
          <button class="btn btn-primary btn-sm" data-act="test">▶ Тест</button>
        </div>
        <div class="line-bottom">
          <select data-field="event">${eventOptions}</select>
          <select data-field="emotion">${emotionOptions}</select>
          <select data-field="animation">${animOptions}</select>
          <label class="btn btn-sm upload-label">
            📁 Загрузить аудио
            <input type="file" accept=".mp3,.wav,.ogg,.m4a,.webm,audio/*" data-act="upload" />
          </label>
          ${hasAudio ? `<audio class="audio-preview" controls src="/audio/${encodeURIComponent(line.audio)}"></audio>` : ''}
          ${hasAudio ? `<button class="btn btn-sm btn-ghost" data-act="remove-audio" title="Убрать аудио">✕ Аудио</button>` : ''}
          <div class="spacer"></div>
          <button class="btn btn-sm btn-danger" data-act="delete" title="Удалить">🗑</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.line-card').forEach((card) => {
    const id = card.dataset.id;
    card.querySelectorAll('[data-field]').forEach((input) => {
      input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'blur', async () => {
        try {
          await api(`/api/lines/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ [input.dataset.field]: input.value }),
          });
          toast('Сохранено');
          await loadState();
        } catch (err) { toast('Ошибка: ' + err.message); }
      });
    });
    card.querySelector('[data-act="test"]').addEventListener('click', async () => {
      try {
        await api('/api/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lineId: id }),
        });
        toast('Проигрываю на роботе!');
      } catch (err) { toast('Ошибка: ' + err.message); }
    });
    const uploadInput = card.querySelector('[data-act="upload"]');
    uploadInput.addEventListener('change', async () => {
      const file = uploadInput.files[0];
      if (!file) return;
      try {
        await api(`/api/lines/${encodeURIComponent(id)}/audio`, {
          method: 'POST',
          headers: { 'X-Filename': encodeURIComponent(file.name) },
          body: file,
        });
        toast(`Загружено: ${file.name}`);
        await loadState();
      } catch (err) { toast('Ошибка загрузки: ' + err.message); }
    });
    const rmBtn = card.querySelector('[data-act="remove-audio"]');
    if (rmBtn) {
      rmBtn.addEventListener('click', async () => {
        try {
          await api(`/api/lines/${encodeURIComponent(id)}/audio`, { method: 'DELETE' });
          toast('Аудио отвязано');
          await loadState();
        } catch (err) { toast('Ошибка: ' + err.message); }
      });
    }
    card.querySelector('[data-act="delete"]').addEventListener('click', async () => {
      if (!confirm('Удалить эту реплику?')) return;
      try {
        await api(`/api/lines/${encodeURIComponent(id)}`, { method: 'DELETE' });
        toast('Удалено');
        await loadState();
      } catch (err) { toast('Ошибка: ' + err.message); }
    });
  });
}

function renderScript() {
  const out = document.getElementById('script-output');
  const lines = state.lines || [];
  const rows = lines.map((l, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const ev = (EVENT_LABELS[l.event] || l.event).replace(/^[^\wА-Яа-я]+\s*/, '');
    const status = l.audio ? `✅ [файл: ${l.audio}]` : '🎙 [НУЖНА ОЗВУЧКА]';
    return `${num}. ${status} [${ev} | эмоция: ${l.emotion} | анимация: ${l.animation}]\n    «${l.text}»`;
  });
  out.textContent = rows.join('\n\n');
}

// ---------------------------------------------------------------------------
// Jarvis AI Command Console
// ---------------------------------------------------------------------------
function appendAiLog(text, kind = 'bot') {
  const log = document.getElementById('ai-log');
  const div = document.createElement('div');
  div.className = `ai-msg ${kind}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function runAiCommand(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  appendAiLog(clean, 'user');
  document.getElementById('ai-input').value = '';
  try {
    const res = await api('/api/ai/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean }),
    });
    const tag = res.mode === 'gemini' ? ' [Gemini]' : res.mode === 'offline_fallback' ? ' [офлайн-резерв]' : '';
    const vTag = res.playVoice ? ' 🔊' : '';
    appendAiLog((res.reply || 'Выполнено!') + tag + vTag, res.ok ? 'bot' : 'err');
  } catch (err) {
    appendAiLog('Ошибка: ' + err.message, 'err');
  }
}

document.getElementById('btn-ai-send').addEventListener('click', () => runAiCommand(document.getElementById('ai-input').value));
document.getElementById('ai-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runAiCommand(e.target.value);
});
document.querySelectorAll('.ai-chip').forEach((chip) => {
  chip.addEventListener('click', () => runAiCommand(chip.dataset.cmd));
});

document.getElementById('btn-ai-save-key').addEventListener('click', async () => {
  const key = document.getElementById('ai-key-input').value.trim();
  const model = document.getElementById('ai-model').value;
  if (!key) return toast('Вставь API-ключ Gemini');
  try {
    const res = await api('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey: key, geminiModel: model }),
    });
    document.getElementById('ai-key-input').value = '';
    state.hasGeminiKey = res.hasGeminiKey;
    state.geminiKeyMasked = res.geminiKeyMasked;
    updateAiBadges(res.hasGeminiKey, res.geminiKeyMasked);
    toast('API-ключ сохранён локально!');
  } catch (err) { toast('Ошибка: ' + err.message); }
});

document.getElementById('btn-ai-test-key').addEventListener('click', async () => {
  const typed = document.getElementById('ai-key-input').value.trim();
  const model = document.getElementById('ai-model').value;
  toast('Проверяю ключ Gemini...');
  try {
    const res = await api('/api/ai/test-key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(typed ? { apiKey: typed, model } : { model }),
    });
    if (res.ok) {
      appendAiLog(`Тест Gemini ОК: ${res.reply}`, 'bot');
      toast('Gemini отвечает! Всё супер.');
    } else {
      appendAiLog(`Ошибка ключа: ${res.error}`, 'err');
      toast(res.error);
    }
  } catch (err) {
    appendAiLog(`Ошибка проверки: ${err.message}`, 'err');
    toast('Ошибка проверки');
  }
});

document.getElementById('btn-ai-clear-key').addEventListener('click', async () => {
  try {
    const res = await api('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiApiKey: '' }),
    });
    state.hasGeminiKey = res.hasGeminiKey;
    state.geminiKeyMasked = '';
    updateAiBadges(false, '');
    toast('Ключ удалён (работает офлайн-режим)');
  } catch (err) { toast('Ошибка: ' + err.message); }
});

document.getElementById('ai-model').addEventListener('change', (e) => patchSettings({ geminiModel: e.target.value }));

// ---------------------------------------------------------------------------
// Global UI Events
// ---------------------------------------------------------------------------
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
  });
});

document.querySelectorAll('.quick-bar [data-action]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const action = btn.dataset.action;
    try {
      await api('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      toast('Выполнено!');
      if (action === 'toggle_snow' || action === 'toggle_hat') await loadState();
    } catch (err) { toast('Ошибка: ' + err.message); }
  });
});

document.getElementById('filter-event').addEventListener('change', renderLines);
document.getElementById('btn-open-add').addEventListener('click', () => document.getElementById('add-card').classList.toggle('hidden'));
document.getElementById('btn-cancel-new').addEventListener('click', () => document.getElementById('add-card').classList.add('hidden'));
document.getElementById('btn-save-new').addEventListener('click', async () => {
  const text = document.getElementById('new-text').value.trim();
  if (!text) return toast('Введите текст реплики');
  try {
    await api('/api/lines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        event: document.getElementById('new-event').value,
        emotion: document.getElementById('new-emotion').value,
        animation: document.getElementById('new-anim').value,
      }),
    });
    document.getElementById('new-text').value = '';
    document.getElementById('add-card').classList.add('hidden');
    toast('Реплика добавлена!');
    await loadState();
  } catch (err) { toast('Ошибка: ' + err.message); }
});

async function patchSettings(patch) {
  try {
    const res = await api('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    state.settings = res.settings;
    state.hasGeminiKey = res.hasGeminiKey;
    state.geminiKeyMasked = res.geminiKeyMasked;
    renderSettings();
  } catch (err) { toast('Ошибка: ' + err.message); }
}

function bindSlider(id, key, fmtId, fmtFn) {
  const el = document.getElementById(id);
  el.addEventListener('input', () => { document.getElementById(fmtId).textContent = fmtFn(Number(el.value)); });
  el.addEventListener('change', () => { patchSettings({ [key]: Number(el.value) }); toast('Сохранено'); });
}

bindSlider('set-volume', 'volume', 'val-volume', (v) => `${Math.round(v * 100)}%`);
bindSlider('set-scale', 'robotScale', 'val-scale', (v) => `${Math.round(v * 100)}%`);
bindSlider('set-intensity', 'snowIntensity', 'val-intensity', (v) => `${Math.round(v * 100)}%`);
bindSlider('set-walk-idle', 'walkIdleSeconds', 'val-walk-idle', (v) => `${v} с`);
bindSlider('set-ball-idle', 'snowballIdleSeconds', 'val-ball-idle', (v) => `${v} с`);
bindSlider('set-secret', 'secretRandomChance', 'val-secret', (v) => `${Math.round(v * 100)}%`);
bindSlider('set-ai-off-chance', 'aiOfflineOpenVoiceChance', 'val-ai-off-chance', (v) => `${Math.round(v * 100)}%`);
bindSlider('set-ai-api-chance', 'aiApiOpenVoiceChance', 'val-ai-api-chance', (v) => `${Math.round(v * 100)}%`);

document.getElementById('set-hat').addEventListener('change', (e) => patchSettings({ santaHat: e.target.checked }));
document.getElementById('set-typing-peek').addEventListener('change', (e) => patchSettings({ typingPeekEnabled: e.target.checked }));
document.getElementById('set-subtitles').addEventListener('change', (e) => patchSettings({ showSubtitles: e.target.checked }));
document.getElementById('set-snow').addEventListener('change', (e) => patchSettings({ snowEnabled: e.target.checked }));
document.getElementById('set-winsnow').addEventListener('change', (e) => patchSettings({ windowSnowEnabled: e.target.checked }));
document.getElementById('set-enable-hide-hk').addEventListener('change', (e) => patchSettings({ enableHideHotkey: e.target.checked }));

document.getElementById('btn-save-hotkeys').addEventListener('click', () => {
  patchSettings({
    hotkeyShow: document.getElementById('set-hk-show').value.trim() || 'CommandOrControl+M',
    hotkeyHide: document.getElementById('set-hk-hide').value.trim() || 'CommandOrControl+F',
    enableHideHotkey: document.getElementById('set-enable-hide-hk').checked,
  });
  toast('Горячие клавиши обновлены!');
});

document.getElementById('btn-copy-script').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById('script-output').textContent);
    toast('Список реплик скопирован!');
  } catch { toast('Выделите текст вручную и нажмите Ctrl+C'); }
});

loadState();
loadAiInfo();
