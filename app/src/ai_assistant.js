/**
 * ai_assistant.js — Safe Jarvis-style desktop command engine for Chibi Robot.
 * Works in TWO seamless modes:
 *  1) Offline mode (NO API key): instant fuzzy Russian/English matcher for opening
 *     YouTube, Google Chrome, Terminal, Steam, VS Code, Telegram, Discord, Explorer,
 *     Notepad, Calculator, Settings, Task Manager, web/YouTube search, time, jokes,
 *     minimize windows, and controlling the robot/snow!
 *     Plays "Сейчас открою, пупсик!" with 50% probability (configurable).
 *  2) Gemini API mode (with user's GEMINI_API_KEY stored locally): calls the
 *     current Gemini Interactions API (v1beta/interactions) with structured JSON
 *     output to handle natural free-form Russian requests AND invoke whitelisted
 *     desktop actions safely. Plays "Сейчас открою, пупсик!" with 100% probability
 *     whenever an open/command action runs (so user only needs 1 voiced AI clip!).
 */

const fs = require('fs');
const { spawn } = require('child_process');
const { shell } = require('electron');

// ---------------------------------------------------------------------------
// Whitelisted local apps & web destinations (never executes arbitrary shell!)
// ---------------------------------------------------------------------------
const APPS = {
  chrome: {
    label: 'Google Chrome',
    launch: () => trySpawn([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ], [], 'chrome'),
  },
  terminal: {
    label: 'Терминал',
    launch: () => trySpawn([
      `${process.env.LOCALAPPDATA}\\Microsoft\\WindowsApps\\wt.exe`,
      'wt.exe',
      'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ], []),
  },
  powershell: {
    label: 'PowerShell',
    launch: () => trySpawn(['C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'], []),
  },
  cmd: {
    label: 'Командная строка',
    launch: () => trySpawn(['C:\\WINDOWS\\system32\\cmd.exe'], []),
  },
  steam: {
    label: 'Steam',
    launch: async () => {
      const ok = trySpawn([
        'C:\\Program Files (x86)\\Steam\\steam.exe',
        'C:\\Program Files\\Steam\\steam.exe',
      ], []);
      if (!ok) {
        await shell.openExternal('steam://open/main');
      }
      return true;
    },
  },
  vscode: {
    label: 'VS Code',
    launch: () => trySpawn([
      `${process.env.LOCALAPPDATA}\\Programs\\Microsoft VS Code\\Code.exe`,
      'C:\\Program Files\\Microsoft VS Code\\Code.exe',
    ], []),
  },
  telegram: {
    label: 'Telegram',
    launch: async () => {
      const ok = trySpawn([
        `${process.env.APPDATA}\\Telegram Desktop\\Telegram.exe`,
      ], []);
      if (!ok) {
        await shell.openExternal('tg://');
      }
      return true;
    },
  },
  discord: {
    label: 'Discord',
    launch: async () => {
      const ok = trySpawn([
        `${process.env.LOCALAPPDATA}\\Discord\\Update.exe`,
      ], ['--processStart', 'Discord.exe']);
      if (!ok) {
        await shell.openExternal('discord://');
      }
      return true;
    },
  },
  explorer: {
    label: 'Проводник',
    launch: () => trySpawn(['C:\\WINDOWS\\explorer.exe'], []),
  },
  notepad: {
    label: 'Блокнот',
    launch: () => trySpawn(['C:\\WINDOWS\\system32\\notepad.exe'], []),
  },
  calc: {
    label: 'Калькулятор',
    launch: () => trySpawn(['C:\\WINDOWS\\system32\\calc.exe'], []),
  },
  taskmgr: {
    label: 'Диспетчер задач',
    launch: () => trySpawn(['C:\\WINDOWS\\system32\\Taskmgr.exe'], []),
  },
  settings: {
    label: 'Параметры Windows',
    launch: async () => {
      await shell.openExternal('ms-settings:');
      return true;
    },
  },
};

const SITES = {
  youtube: { label: 'YouTube', url: 'https://www.youtube.com' },
  google: { label: 'Google', url: 'https://www.google.com' },
  github: { label: 'GitHub', url: 'https://github.com' },
  twitch: { label: 'Twitch', url: 'https://www.twitch.tv' },
  vk: { label: 'ВКонтакте', url: 'https://vk.com' },
  spotify: { label: 'Spotify', url: 'https://open.spotify.com' },
  chatgpt: { label: 'ChatGPT', url: 'https://chatgpt.com' },
  gemini: { label: 'Gemini', url: 'https://gemini.google.com' },
  reddit: { label: 'Reddit', url: 'https://www.reddit.com' },
};

const JOKES = [
  'Почему роботы никогда не боятся зимы? Потому что у них вместо сердца — обогреваемый процессор!',
  'Я хотела убрать твой рабочий стол, но потом решила, что сугробы на окнах выглядят уютнее.',
  'У программиста два состояния: «всё сломалось, паника» и «ничего не трогай, оно само заработало».',
  'Если долго смотреть на код, код начинает смотреть на тебя и просить чай.',
  'Секрет продуктивности: открыть десять вкладок, погладить робота и случайно уйти на YouTube.',
];

const SUPPORTED_COMMANDS = [
  { cmd: 'Открой YouTube', desc: 'Открывает YouTube (и умеет искать: «найди на ютубе lofi»)' },
  { cmd: 'Открой Chrome', desc: 'Запускает Google Chrome' },
  { cmd: 'Открой Терминал', desc: 'Открывает Windows Terminal / PowerShell / CMD' },
  { cmd: 'Открой Steam', desc: 'Запускает Steam' },
  { cmd: 'Открой VS Code', desc: 'Запускает Visual Studio Code' },
  { cmd: 'Открой Telegram / Discord', desc: 'Запускает мессенджеры' },
  { cmd: 'Открой Проводник / Блокнот / Калькулятор', desc: 'Системные утилиты Windows' },
  { cmd: 'Открой Настройки / Диспетчер задач', desc: 'Параметры Windows и Task Manager' },
  { cmd: 'Открой GitHub / Twitch / Spotify / VK', desc: 'Популярные сайты' },
  { cmd: 'Загугли <запрос>', desc: 'Открывает поиск в Google' },
  { cmd: 'Сверни все окна', desc: 'Показывает рабочий стол' },
  { cmd: 'Который час? / Расскажи шутку', desc: 'Время и дата или весёлая мини-шутка' },
  { cmd: 'Кинь снежок / Сбрось снег / Выключи снег', desc: 'Управление роботом и снегопадом' },
  { cmd: 'Слепи снеговика / Снеговик', desc: 'Робот строит снеговика прямо в сугробе!' },
  { cmd: 'Надень шапку / Сними шапку', desc: 'Надевает или снимает шапку Деда Мороза' },
  { cmd: 'Бокс / Вызываю на бой', desc: 'Запускает мини-игру бокс с роботом!' },
  { cmd: 'Помаши / Прогуляйся / huss', desc: 'Прямое управление анимациями' },
];

function trySpawn(candidates, args = [], startName = null) {
  for (const exe of candidates) {
    try {
      if (exe.includes('\\') && !fs.existsSync(exe)) continue;
      const p = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false });
      p.unref();
      return true;
    } catch {
      // try next candidate
    }
  }
  if (startName) {
    try {
      const p = spawn('cmd.exe', ['/c', 'start', '', startName], { detached: true, stdio: 'ignore', windowsHide: true });
      p.unref();
      return true;
    } catch {}
  }
  return false;
}

function isSafeHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Execute whitelisted action safely
// ---------------------------------------------------------------------------
async function executeAction(actionObj, callbacks = {}) {
  if (!actionObj || !actionObj.action || actionObj.action === 'none') {
    return { executed: false, isOpenAction: false };
  }

  const { action, target, query } = actionObj;

  if (action === 'open_app') {
    const appDef = APPS[String(target || '').toLowerCase()];
    if (!appDef) return { executed: false, isOpenAction: false, error: `Неизвестное приложение: ${target}` };
    const ok = await appDef.launch();
    return { executed: Boolean(ok), isOpenAction: true, label: appDef.label };
  }

  if (action === 'open_url') {
    const key = String(target || '').toLowerCase();
    const url = SITES[key] ? SITES[key].url : (isSafeHttpUrl(target) ? target : null);
    if (!url) return { executed: false, isOpenAction: false, error: 'Небезопасная или неизвестная ссылка' };
    await shell.openExternal(url);
    return { executed: true, isOpenAction: true, label: SITES[key]?.label || url };
  }

  if (action === 'search_google') {
    const q = String(query || target || '').trim();
    if (!q) return { executed: false, isOpenAction: false };
    await shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
    return { executed: true, isOpenAction: true, label: `Google: ${q}` };
  }

  if (action === 'search_youtube') {
    const q = String(query || target || '').trim();
    if (!q) return { executed: false, isOpenAction: false };
    await shell.openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
    return { executed: true, isOpenAction: true, label: `YouTube: ${q}` };
  }

  if (action === 'robot_action') {
    const cmd = String(target || '').toLowerCase();
    if (callbacks.onRobotAction) callbacks.onRobotAction(cmd);
    return { executed: true, isOpenAction: false, label: cmd };
  }

  if (action === 'system_action') {
    const cmd = String(target || '').toLowerCase();
    if (cmd === 'minimize_all') {
      const p = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', '(New-Object -ComObject Shell.Application).ToggleDesktop()'], {
        detached: true, stdio: 'ignore', windowsHide: true,
      });
      p.unref();
      return { executed: true, isOpenAction: false, label: 'Свернуть все окна' };
    }
    if (cmd === 'time') {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      const dateStr = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
      return { executed: true, isOpenAction: false, overrideReply: `Сейчас ${timeStr}, ${dateStr}.` };
    }
    if (cmd === 'joke') {
      const joke = JOKES[Math.floor(Math.random() * JOKES.length)];
      return { executed: true, isOpenAction: false, overrideReply: joke };
    }
  }

  return { executed: false, isOpenAction: false };
}

function matchPhrase(text, alts) {
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}_])(?:${alts})(?:$|[^\\p{L}\\p{N}_])`, 'iu');
  return re.test(text);
}

// ---------------------------------------------------------------------------
// Offline Local Command Parser (ZERO API key required!)
// ---------------------------------------------------------------------------
function parseOfflineCommand(rawText) {
  const text = String(rawText || '').trim();
  const t = text.toLowerCase().replace(/ё/g, 'е');

  // YouTube search: "найди на ютубе X", "включи на ютубе X", "ютуб X"
  const ytSearch = t.match(/(?:найд[ие]|поищ[ие]|включ[ие]|открой|покаж[ие])\s+(?:на\s+|в\s+)?(?:ютуб[еа]?|youtube)\s+(.+)/iu);
  if (ytSearch && ytSearch[1].trim().length > 1) {
    const q = text.slice(text.length - ytSearch[1].length).trim();
    return { action: 'search_youtube', query: q, reply: `Ищу на YouTube: «${q}»`, emotion: 'happy' };
  }

  // Google search: "загугли X", "найди в гугле X", "поиск X"
  const gSearch = t.match(/(?:загугл[ие]|погугл[ие]|найди\s+в\s+(?:гугл[еа]?|интернет[еа]?|google)|поищ[ие]\s+в\s+гугле|^поиск)\s+(.+)/iu);
  if (gSearch && gSearch[1].trim().length > 1) {
    const q = text.slice(text.length - gSearch[1].length).trim();
    return { action: 'search_google', query: q, reply: `Гуглю: «${q}»`, emotion: 'happy' };
  }

  // Direct site/app matching (Unicode-safe Cyrillic & Latin boundaries!)
  const rules = [
    { alts: 'ютуб\\p{L}*|youtube|yt|ютьюб\\p{L}*', action: 'open_url', target: 'youtube', reply: 'Сейчас открою YouTube, пупсик!' },
    { alts: 'хром\\p{L}*|chrome|гугл\\s+хром\\p{L}*|google\\s+chrome|браузер\\p{L}*', action: 'open_app', target: 'chrome', reply: 'Сейчас открою Google Chrome, пупсик!' },
    { alts: 'терминал\\p{L}*|terminal|консол\\p{L}*|wt', action: 'open_app', target: 'terminal', reply: 'Открываю терминал — пора хакать!' },
    { alts: 'powershell|павершел\\p{L}*|пауэршел\\p{L}*', action: 'open_app', target: 'powershell', reply: 'Запускаю PowerShell!' },
    { alts: 'cmd|командн\\p{L}+\\s+строк\\p{L}+', action: 'open_app', target: 'cmd', reply: 'Открываю командную строку!' },
    { alts: 'стим\\p{L}*|steam|игры', action: 'open_app', target: 'steam', reply: 'Сейчас открою Steam, пупсик! Во что играем?' },
    { alts: 'vs\\s*code|вскод|vscode|редактор\\p{L}*', action: 'open_app', target: 'vscode', reply: 'Открываю VS Code! Удачи с кодом.' },
    { alts: 'телеграм\\p{L}*|телег\\p{L}*|telegram|тг|tg', action: 'open_app', target: 'telegram', reply: 'Сейчас открою Telegram, пупсик!' },
    { alts: 'дискорд\\p{L}*|discord|дс', action: 'open_app', target: 'discord', reply: 'Запускаю Discord!' },
    { alts: 'проводник\\p{L}*|explorer|файлы|папки', action: 'open_app', target: 'explorer', reply: 'Открываю Проводник!' },
    { alts: 'блокнот\\p{L}*|notepad|заметки', action: 'open_app', target: 'notepad', reply: 'Открываю Блокнот!' },
    { alts: 'калькулятор\\p{L}*|calc|посчитай', action: 'open_app', target: 'calc', reply: 'Держи калькулятор!' },
    { alts: 'диспетчер\\p{L}*|taskmgr|task\\s*manager|процессы', action: 'open_app', target: 'taskmgr', reply: 'Открываю Диспетчер задач!' },
    { alts: 'настройк\\p{L}*|параметр\\p{L}*|settings', action: 'open_app', target: 'settings', reply: 'Открываю параметры Windows!' },
    { alts: 'гитхаб\\p{L}*|github', action: 'open_url', target: 'github', reply: 'Открываю GitHub!' },
    { alts: 'твич\\p{L}*|twitch', action: 'open_url', target: 'twitch', reply: 'Открываю Twitch!' },
    { alts: 'спотифай\\p{L}*|spotify|музык\\p{L}*', action: 'open_url', target: 'spotify', reply: 'Открываю Spotify!' },
    { alts: 'вк|вконтакте|vk', action: 'open_url', target: 'vk', reply: 'Открываю ВКонтакте!' },
    { alts: 'гугл\\p{L}*|google', action: 'open_url', target: 'google', reply: 'Открываю Google!' },
    { alts: 'chatgpt|чатгпт|гпт', action: 'open_url', target: 'chatgpt', reply: 'Открываю ChatGPT!' },
    { alts: 'gemini|джемини|гемини', action: 'open_url', target: 'gemini', reply: 'Открываю Gemini!' },
    // System actions
    { alts: 'сверни|рабочий\\s+стол|свернуть\\s+все|minimize', action: 'system_action', target: 'minimize_all', reply: 'Сворачиваю окна!' },
    { alts: 'время|который\\s+час|сколько\\s+времени|дата|день\\s+недели', action: 'system_action', target: 'time', reply: '' },
    { alts: 'шутк\\p{L}*|рассмеши|анекдот\\p{L}*|прикол\\p{L}*|подбодри', action: 'system_action', target: 'joke', reply: '' },
    // Hat, Boxing & Robot actions
    { alts: '(?:надень|одень|включи|покажи)\\s+(?:шапк|колпак|новогод)\\p{L}*', action: 'robot_action', target: 'hat_on', reply: 'Хо-хо-хо! Как я тебе в шапке Деда Мороза?', emotion: 'happy' },
    { alts: '(?:сними|убери|выключи)\\s+(?:шапк|колпак|новогод)\\p{L}*', action: 'robot_action', target: 'hat_off', reply: 'Хорошо, снимаю шапку!', emotion: 'smirk' },
    { alts: 'шапк\\p{L}*|колпак\\p{L}*|дед\\s*мороз\\p{L}*', action: 'robot_action', target: 'toggle_hat', reply: 'Переключила шапку Деда Мороза!', emotion: 'happy' },
    { alts: 'бокс\\p{L}*|побокс\\p{L}*|драться|подраться|вызываю\\s+на\\s+бой|ринг|бой|сразимся', action: 'robot_action', target: 'start_boxing', reply: 'Ого, решил вызвать меня на бой? Ну держись, пупсик!', emotion: 'smirk' },
    { alts: 'снежок\\p{L}*|кинь|брось\\s+снег|snowball', action: 'robot_action', target: 'throw_snowball', reply: 'О-о-о, держись!', emotion: 'angry' },
    { alts: 'снеговик\\p{L}*|слепи\\s+снеговик\\p{L}*|snowman', action: 'robot_action', target: 'build_snowman', reply: 'Ура, сейчас слеплю тебе классного снеговика!', emotion: 'happy' },
    { alts: 'сбрось\\s+снег|убери\\s+снег|почисти\\s+снег|сугроб\\p{L}*', action: 'robot_action', target: 'reset_snow', reply: 'Уф, всё расчистила!', emotion: 'happy' },
    { alts: 'выключи\\s+снег|включи\\s+снег|снег', action: 'robot_action', target: 'toggle_snow', reply: 'Переключила снегопад!', emotion: 'happy' },
    { alts: 'помаши|привет|хай|здарова', action: 'robot_action', target: 'wave_now', reply: 'Привет-привет, пупсик!', emotion: 'happy' },
    { alts: 'погуляй|прогуляйся|походи|иди', action: 'robot_action', target: 'walk_now', reply: 'Окей, пошла гулять!', emotion: 'happy' },
    { alts: 'huss|хасс|танцуй|танец|секрет\\p{L}*', action: 'robot_action', target: 'secret_huss', reply: 'huss huss huss', emotion: 'smirk' },
    { alts: 'брос\\p{L}*|выкин\\p{L}*|улетай', action: 'robot_action', target: 'test_throw', reply: 'Эй, только аккуратно!', emotion: 'wide' },
  ];

  for (const r of rules) {
    if (matchPhrase(t, r.alts)) {
      return { action: r.action, target: r.target, reply: r.reply, emotion: r.emotion || 'happy' };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Gemini API (Interactions API v1beta/interactions — current May 2026+ schema)
// ---------------------------------------------------------------------------
async function callGemini(userText, apiKey, model = 'gemini-3.8-flash') {
  const systemPrompt = [
    'Ты — милый, живой, слегка дерзкий женский чиби-робот-помощник на рабочем столе Windows (в стиле мини-Джарвиса).',
    'Отвечай коротко и дружелюбно по-русски (1–2 фразы максимум, чтобы красиво помещалось в облачко речи).',
    'Определи, нужно ли выполнить безопасное действие из списка ниже, и верни СТРОГО JSON:',
    'Допустимые action:',
    '- "open_app" (target: chrome | terminal | powershell | cmd | steam | vscode | telegram | discord | explorer | notepad | calc | taskmgr | settings)',
    '- "open_url" (target: youtube | google | github | twitch | vk | spotify | chatgpt | gemini | reddit | либо корректный https:// URL)',
    '- "search_google" (query: поисковый запрос)',
    '- "search_youtube" (query: что найти на YouTube)',
    '- "robot_action" (target: wave_now | walk_now | throw_snowball | build_snowman | secret_huss | reset_snow | toggle_snow | hat_on | hat_off | toggle_hat | start_boxing)',
    '- "system_action" (target: minimize_all | time | joke)',
    '- "none" (если это просто вопрос/общение без запуска программ)',
    '',
    `Сообщение пользователя: ${userText}`,
  ].join('\n');

  const url = `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(apiKey)}`;
  const body = {
    model: model || 'gemini-3.8-flash',
    input: systemPrompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          emotion: { type: 'string', enum: ['happy', 'smirk', 'angry', 'wide', 'blink'] },
          action: {
            type: 'string',
            enum: ['none', 'open_app', 'open_url', 'search_google', 'search_youtube', 'robot_action', 'system_action'],
          },
          target: { type: 'string' },
          query: { type: 'string' },
        },
        required: ['reply', 'emotion', 'action'],
      },
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 220)}`);
  }

  const data = await res.json();
  let rawJson = data.output_text || '';
  if (!rawJson && Array.isArray(data.outputs) && data.outputs.length) {
    const last = data.outputs[data.outputs.length - 1];
    rawJson = last.text || '';
  }
  if (!rawJson) {
    throw new Error('Gemini вернул пустой ответ');
  }
  return JSON.parse(rawJson);
}

// ---------------------------------------------------------------------------
// Public entry point: handle user command (with or without Gemini API key!)
// ---------------------------------------------------------------------------
async function handleAssistantCommand(userText, settings = {}, callbacks = {}) {
  const input = String(userText || '').trim();
  if (!input) {
    return { ok: false, error: 'Пустая команда' };
  }

  const apiKey = String(settings.geminiApiKey || '').trim();
  const hasKey = Boolean(apiKey);
  const offlineChance = typeof settings.aiOfflineOpenVoiceChance === 'number' ? settings.aiOfflineOpenVoiceChance : 0.5;
  const apiChance = typeof settings.aiApiOpenVoiceChance === 'number' ? settings.aiApiOpenVoiceChance : 1.0;

  // Mode A: Gemini API key is configured!
  if (hasKey && settings.aiEnabled !== false) {
    try {
      const plan = await callGemini(input, apiKey, settings.geminiModel || 'gemini-3.8-flash');
      const exec = await executeAction(plan, callbacks);
      const reply = exec.overrideReply || plan.reply || 'Готово!';
      const isOpen = exec.isOpenAction || (plan.action && plan.action !== 'none');
      // 100% chance of playing reusable voiced clip "Сейчас открою, пупсик!" for Gemini open actions!
      const playOpenVoice = exec.isOpenAction && Math.random() < apiChance;
      return {
        ok: true,
        mode: 'gemini',
        reply,
        emotion: plan.emotion || 'happy',
        action: plan.action || 'none',
        executed: exec.executed,
        label: exec.label || null,
        voiceEvent: playOpenVoice ? 'ai_open' : (exec.executed ? null : 'ai_chat'),
        playVoice: playOpenVoice,
        isOpenAction: isOpen,
      };
    } catch (err) {
      // Gracefully fall back to offline parser if Gemini fails or network is down!
      const offline = parseOfflineCommand(input);
      if (offline) {
        const exec = await executeAction(offline, callbacks);
        const playOpenVoice = exec.isOpenAction && Math.random() < offlineChance;
        return {
          ok: true,
          mode: 'offline_fallback',
          warning: err.message,
          reply: exec.overrideReply || offline.reply || 'Сделано!',
          emotion: offline.emotion || 'happy',
          action: offline.action,
          executed: exec.executed,
          voiceEvent: playOpenVoice ? 'ai_open' : null,
          playVoice: playOpenVoice,
        };
      }
      return {
        ok: false,
        mode: 'gemini_error',
        reply: 'Ой, не смогла связаться с Gemini. Проверь API-ключ или интернет.',
        emotion: 'wide',
        error: err.message,
        voiceEvent: 'ai_error',
        playVoice: false,
      };
    }
  }

  // Mode B: Offline built-in Jarvis mode (NO API key!)
  const offline = parseOfflineCommand(input);
  if (offline) {
    const exec = await executeAction(offline, callbacks);
    const playOpenVoice = exec.isOpenAction && Math.random() < offlineChance;
    return {
      ok: true,
      mode: 'offline',
      reply: exec.overrideReply || offline.reply || 'Готово!',
      emotion: offline.emotion || 'happy',
      action: offline.action,
      executed: exec.executed,
      label: exec.label || null,
      voiceEvent: playOpenVoice ? 'ai_open' : null,
      playVoice: playOpenVoice,
      voiceChanceUsed: offlineChance,
    };
  }

  return {
    ok: true,
    mode: 'offline',
    reply: 'Я пока без API-ключа — умею открывать YouTube, Chrome, Терминал, Steam, VS Code, Telegram, Discord, искать в Google/YouTube и управлять снегом!',
    emotion: 'smirk',
    action: 'none',
    executed: false,
    voiceEvent: null,
    playVoice: false,
  };
}

async function testGeminiKey(apiKey, model = 'gemini-3.8-flash') {
  const k = String(apiKey || '').trim();
  if (!k) return { ok: false, error: 'Введите API-ключ' };
  const result = await callGemini('скажи просто «привет, тест прошёл!» и ничего не открывай', k, model);
  return { ok: true, reply: result.reply || 'OK' };
}

module.exports = {
  handleAssistantCommand,
  testGeminiKey,
  SUPPORTED_COMMANDS,
};
