const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('robotAPI', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('set-ignore-mouse', !!ignore),
  focusOverlay: (focus) => ipcRenderer.send('focus-overlay', !!focus),
  getInitialState: () => ipcRenderer.invoke('get-initial-state'),
  openStudio: () => ipcRenderer.send('open-studio'),
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  reportEvent: (payload) => ipcRenderer.send('robot-event', payload),
  onTracker: (cb) => ipcRenderer.on('tracker', (_e, data) => cb(data)),
  onStateUpdated: (cb) => ipcRenderer.on('state-updated', (_e, state) => cb(state)),
  onCommand: (cb) => ipcRenderer.on('command', (_e, cmd) => cb(cmd)),
  onBoundsChanged: (cb) => ipcRenderer.on('bounds-changed', (_e, bounds) => cb(bounds)),
});
