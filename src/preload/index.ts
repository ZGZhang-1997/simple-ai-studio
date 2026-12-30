import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { Api, AuxWindowAction, AuxWindowData, ChatEvent, OAuthStatus, UpdateProgress } from '../shared/types'
import type { AppMenuCommand } from '../shared/platform'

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
  oauthLogin: (id, mode) => ipcRenderer.invoke('oauth:login', id, mode),
  oauthCancel: (id) => ipcRenderer.invoke('oauth:cancel', id),
  oauthLogout: (id) => ipcRenderer.invoke('oauth:logout', id),
  onOAuthStatus: (cb) => {
    ipcRenderer.on('oauth:status', (_e: IpcRendererEvent, id: string, status: OAuthStatus) => cb(id, status))
  },
  testNetwork: (proxy) => ipcRenderer.invoke('network:test', proxy),
  setNativeTheme: (mode) => ipcRenderer.invoke('theme:set', mode),
  setTitleBar: (opts) => ipcRenderer.invoke('titlebar:set', opts),
  openDataDir: () => ipcRenderer.invoke('data:open'),
  exportBackup: (tree) => ipcRenderer.invoke('data:export', tree),
  pickBackup: () => ipcRenderer.invoke('data:pickBackup'),
  copySessionFiles: (from, to) => ipcRenderer.invoke('files:copySession', from, to),
  pickImportMarkdown: () => ipcRenderer.invoke('import:pickMarkdown'),
  pickImportZip: (source) => ipcRenderer.invoke('import:pickZip', source),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  renderDiagram: (kind, code) => ipcRenderer.invoke('render:diagram', kind, code),
  htmlPreview: (html) => ipcRenderer.invoke('render:htmlPreview', html),
  fetchText: (url) => ipcRenderer.invoke('net:fetchText', url),
  saveImage: (name, variants) => ipcRenderer.invoke('file:saveImage', name, variants),
  pickFiles: (dir) => ipcRenderer.invoke('files:pick', dir),
  addDroppedFiles: (paths) => ipcRenderer.invoke('files:addDropped', paths),
  pathForFile: (file) => webUtils.getPathForFile(file),
  importFiles: (sessionId, files) => ipcRenderer.invoke('files:import', sessionId, files),
  deleteFiles: (sessionId, ids) => ipcRenderer.invoke('files:delete', sessionId, ids),
  openPickedFile: (path) => ipcRenderer.invoke('files:openPicked', path),
  openFile: (sessionId, id, name) => ipcRenderer.invoke('files:open', sessionId, id, name),
  checkRemoteFiles: (sessionId, provider, list) => ipcRenderer.invoke('files:checkRemote', sessionId, provider, list),
  updateFromSource: (sessionId, file) => ipcRenderer.invoke('files:updateFromSource', sessionId, file),
  auxWindowShow: (rect) => ipcRenderer.send('auxwin:show', rect),
  auxWindowHide: () => ipcRenderer.send('auxwin:hide'),
  auxWindowData: (data) => ipcRenderer.send('auxwin:data', data),
  auxWindowDockArea: (rect) => ipcRenderer.send('auxwin:dockArea', rect),
  auxWindowDrag: (drag) => ipcRenderer.send('auxwin:drag', drag),
  onAuxWindowAction: (cb) => {
    ipcRenderer.on('auxwin:action', (_e: IpcRendererEvent, a: AuxWindowAction) => cb(a))
  },
  auxWindowGetData: () => ipcRenderer.invoke('auxwin:getData'),
  onAuxWindowData: (cb) => {
    const listener = (_e: IpcRendererEvent, d: AuxWindowData): void => cb(d)
    ipcRenderer.on('auxwin:data', listener)
    return () => ipcRenderer.removeListener('auxwin:data', listener)
  },
  auxWindowAction: (a) => ipcRenderer.send('auxwin:action', a),
  onFlushRequest: (cb) => {
    ipcRenderer.on('app:flush', async () => {
      try {
        await cb()
      } finally {
        ipcRenderer.send('app:flushed')
      }
    })
  },
  platform:
    process.argv.find((a) => a.startsWith('--sas-platform='))?.slice('--sas-platform='.length) ?? process.platform,
  onFullScreen: (cb) => {
    const listener = (_e: IpcRendererEvent, full: boolean): void => cb(full)
    ipcRenderer.on('win:fullscreen', listener)
    return () => ipcRenderer.removeListener('win:fullscreen', listener)
  },
  onAppMenu: (cb) => {
    const listener = (_e: IpcRendererEvent, cmd: AppMenuCommand): void => cb(cmd)
    ipcRenderer.on('app:menu', listener)
    return () => ipcRenderer.removeListener('app:menu', listener)
  },
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  onUpdateProgress: (cb) => {
    const listener = (_e: IpcRendererEvent, p: UpdateProgress): void => cb(p)
    ipcRenderer.on('update:progress', listener)
    return () => ipcRenderer.removeListener('update:progress', listener)
  },
  installUpdate: () => ipcRenderer.invoke('update:install')
}

contextBridge.exposeInMainWorld('api', api)
