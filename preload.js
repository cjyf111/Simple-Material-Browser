const { contextBridge, ipcRenderer } = require('electron');
const iconKey = s => { let h = 2166136261 >>> 0; const t = String(s); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0') + t.length.toString(16); };
/* sandbox 下没有 Buffer：自己按 UTF-8 做 base64url（只用于把资源包路径塞进 protocol URL） */
const B64T = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const b64url = s => {
  const bytes = new TextEncoder().encode(String(s || ''));
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64T[b0 >> 2];
    out += B64T[((b0 & 3) << 4) | ((b1 || 0) >> 4)];
    out += b1 === undefined ? '' : B64T[((b1 & 15) << 2) | ((b2 || 0) >> 6)];
    out += b2 === undefined ? '' : B64T[b2 & 63];
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
contextBridge.exposeInMainWorld('mcapi', {
  locate: p => ipcRenderer.invoke('locate', p),
  locateEntry: (ver, rel) => ipcRenderer.invoke('locateEntry', ver, rel),
  overrides: rels => ipcRenderer.invoke('overrides', rels),
  locateInPack: (packPath, kind, rel) => ipcRenderer.invoke('locateInPack', packPath, kind, rel),
  openPath: p => ipcRenderer.invoke('openPath', p),
  openUrl: url => ipcRenderer.invoke('openUrl', url),
  pickDir: title => ipcRenderer.invoke('pickDir', title),
  game: () => ipcRenderer.invoke('game'),
  scanGames: () => ipcRenderer.invoke('scanGames'),
  prep: ver => ipcRenderer.invoke('prep', ver),
  prepStatus: ver => ipcRenderer.invoke('prepStatus', ver),
  locateJar: ver => ipcRenderer.invoke('locateJar', ver),
  extractJar: ver => ipcRenderer.invoke('extractJar', ver),
  openJarDir: ver => ipcRenderer.invoke('openJarDir', ver),
  iconUrl: (ver, id, ext) => 'iconimg://v/' + encodeURIComponent(ver) + '/' + iconKey(id) + '.' + (ext || 'png'),
  iconCacheStatus: (ver, source) => ipcRenderer.invoke('iconCacheStatus', ver, source),
  hasJar: (ver) => ipcRenderer.invoke('hasJar', ver),
  saveIcons: (ver, batch, final, count, total, ids) => ipcRenderer.invoke('saveIcons', ver, batch, final, count, total, ids),
  getIconSource: () => ipcRenderer.invoke('getIconSource'),
  setIconSource: src => ipcRenderer.invoke('setIconSource', src),
  thirdStatus: ver => ipcRenderer.invoke('thirdStatus', ver),
  thirdIcons: (ver, list, mobs) => ipcRenderer.invoke('thirdIcons', ver, list, mobs),
  clearIconCache: ver => ipcRenderer.invoke('clearIconCache', ver),
  readJarJson: (ver, rel) => ipcRenderer.invoke('readJarJson', ver, rel),
  iconFallback: (ver, id) => ipcRenderer.invoke('iconFallback', ver, id),
  entityTextures: (ver, mob, packPath, packKind) => ipcRenderer.invoke('entityTextures', ver, mob, packPath, packKind),
  entityMobs: (ver, mobs, packPath, packKind) => ipcRenderer.invoke('entityMobs', ver, mobs, packPath, packKind),
  jarList: (ver, prefix) => ipcRenderer.invoke('jarList', ver, prefix),
  armorSets: (ver, packPath, packKind) => ipcRenderer.invoke('armorSets', ver, packPath, packKind),
  guiTextures: (ver, packPath, packKind) => ipcRenderer.invoke('guiTextures', ver, packPath, packKind),
  openDir: kind => ipcRenderer.invoke('openDir', kind),
  openPackLocation: (packPath, kind) => ipcRenderer.invoke('openPackLocation', packPath, kind),
  packList: (fmt, ver, fresh) => ipcRenderer.invoke('packList', fmt, ver, !!fresh),
  packHas: (packPath, kind, rels) => ipcRenderer.invoke('packHas', packPath, kind, rels),
  packDiff: (packPath, kind, ver, rels) => ipcRenderer.invoke('packDiff', packPath, kind, ver, rels),
  packImg: (packPath, kind, rel) => 'packimg://p/' + b64url(String(packPath || '')) + '/' + String(rel || '').split('/').map(encodeURIComponent).join('/') + '?k=' + encodeURIComponent(kind || 'archive'),
  diag: () => ipcRenderer.invoke('diag'),
  clearCache: kind => ipcRenderer.invoke('clearCache', kind),
  refreshPacks: () => ipcRenderer.invoke('refreshPacks'),
  watchPack: p => ipcRenderer.invoke('watchPack', p),
  unwatchPack: () => ipcRenderer.invoke('unwatchPack'),
  onPackChanged: cb => { const h = () => cb(); ipcRenderer.on('pack-changed', h); return () => ipcRenderer.removeListener('pack-changed', h); },
  setZoom: f => ipcRenderer.invoke('zoom', f),
  iconGaps: (ver, ids) => ipcRenderer.invoke('iconGaps', ver, ids),
  modelPresence: (ver, ids) => ipcRenderer.invoke('modelPresence', ver, ids),
  exportItem: payload => ipcRenderer.invoke('exportItem', payload),
  openInBlockbench: payload => ipcRenderer.invoke('openInBlockbench', payload),
  pickBlockbench: () => ipcRenderer.invoke('pickBlockbench'),
  blockbenchStatus: () => ipcRenderer.invoke('blockbenchStatus'),
  openInPhotoshop: payload => ipcRenderer.invoke('openInPhotoshop', payload),
  pickPhotoshop: () => ipcRenderer.invoke('pickPhotoshop'),
  packResource: payload => ipcRenderer.invoke('packResource', payload),
  createPack: payload => ipcRenderer.invoke('createPack', payload),
  listMyPacks: () => ipcRenderer.invoke('listMyPacks'),
  installPackCandidates: (ver, fmt) => ipcRenderer.invoke('installPackCandidates', ver, fmt),
  installPack: payload => ipcRenderer.invoke('installPack', payload),
  installCemPrereqs: payload => ipcRenderer.invoke('installCemPrereqs', payload),
  blockbenchCem: payload => ipcRenderer.invoke('blockbenchCem', payload),
  cemProbe: payload => ipcRenderer.invoke('cemProbe', payload),
  openPackFolder: kind => ipcRenderer.invoke('openPackFolder', kind),
  settingsGet: () => ipcRenderer.invoke('settingsGet'),
  settingsSet: patch => ipcRenderer.invoke('settingsSet', patch),
  pickExternalEditor: () => ipcRenderer.invoke('pickExternalEditor'),
  diagExport: () => ipcRenderer.invoke('diagExport'),
  updateCheck: opts => ipcRenderer.invoke('updateCheck', opts),
  updateDownload: () => ipcRenderer.invoke('updateDownload'),
  updateRun: () => ipcRenderer.invoke('updateRun')
});
