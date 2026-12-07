import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Api, ChatEvent } from '../shared/types'

const api: Api = {
  getInitialState: () => ipcRenderer.invoke('state:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  saveTree: (t) => ipcRenderer.invoke('tree:save', t),
  loadSession: (id) => ipcRenderer.invoke('session:load', id),
  saveSession: (d) => ipcRenderer.invoke('session:save', d),
  deleteSession: (id) => ipcRenderer.invoke('session:delete', id),
  chatStart: (req) => ipcRenderer.invoke('chat:start', req),
  chatAbort: (id) => ipcRenderer.invoke('chat:abort', id),
  onChatEvent: (cb) => {
    const listener = (_e: IpcRendererEvent, ev: ChatEvent): void => cb(ev)
    ipcRenderer.on('chat:event', listener)
    return () => ipcRenderer.removeListener('chat:event', listener)
  },
  listModels: (p) => ipcRenderer.invoke('provider:listModels', p),
  testProvider: (p, model) => ipcRenderer.invoke('provider:test', p, model),
  testNetwork: (proxy, targets) => ipcRenderer.invoke('network:test', proxy, targets),
  setNativeTheme: (mode) => ipcRenderer.invoke('theme:set', mode),
  setTitleBar: (opts) => ipcRenderer.invoke('titlebar:set', opts),
  openDataDir: () => ipcRenderer.invoke('data:open'),
  exportBackup: () => ipcRenderer.invoke('data:export'),
  importBackup: () => ipcRenderer.invoke('data:import'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  renderDiagram: (kind, code, plantumlServer) => ipcRenderer.invoke('render:diagram', kind, code, plantumlServer),
  htmlPreview: (html) => ipcRenderer.invoke('render:htmlPreview', html),
  fetchText: (url) => ipcRenderer.invoke('net:fetchText', url),
  saveImage: (name, variants) => ipcRenderer.invoke('file:saveImage', name, variants),
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  importFiles: (sessionId, files) => ipcRenderer.invoke('files:import', sessionId, files),
  deleteFiles: (sessionId, ids) => ipcRenderer.invoke('files:delete', sessionId, ids),
  openPickedFile: (path) => ipcRenderer.invoke('files:openPicked', path),
  openFile: (sessionId, id, name) => ipcRenderer.invoke('files:open', sessionId, id, name),
  checkRemoteFiles: (sessionId, provider, list) => ipcRenderer.invoke('files:checkRemote', sessionId, provider, list),
  updateFromSource: (sessionId, file) => ipcRenderer.invoke('files:updateFromSource', sessionId, file),
  onFlushRequest: (cb) => {
    ipcRenderer.on('app:flush', async () => {
      try {
        await cb()
      } finally {
        ipcRenderer.send('app:flushed')
      }
    })
  }
}

contextBridge.exposeInMainWorld('api', api)
