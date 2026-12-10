const { app, BrowserWindow, ipcMain, shell, dialog, protocol, net, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const vm = require('vm');
const execFileP = promisify(execFile);
const crypto = require('crypto');
const fsp = fs.promises;

/* 数据目录：安装版放 %APPDATA%\PackViewer（可写、卸载不丢），
   便携版（exe 旁有 portable.txt）仍用 exe 旁的 userdata；
   旧版数据（%APPDATA%\mcpackviewer、安装目录「数据」）首次启动时迁移。 */
const LEGACY_EXE_DIR = process.defaultApp ? process.cwd() : path.dirname(process.execPath);
const LEGACY_DATA_DIR = path.join(LEGACY_EXE_DIR, '数据');
let DATA_OLD = null;
try {
  const dirs = [];
  if (!process.defaultApp && fs.existsSync(path.join(LEGACY_EXE_DIR, 'portable.txt'))) {
    dirs.push(path.join(LEGACY_EXE_DIR, 'userdata'));
  } else {
    dirs.push(path.join(app.getPath('appData'), 'PackViewer'));
  }
  dirs.push(LEGACY_DATA_DIR);
  for (const d of dirs) {
    try {
      fs.mkdirSync(d, { recursive: true });
      fs.accessSync(d, fs.constants.W_OK);
      DATA_OLD = app.getPath('userData');
      app.setPath('userData', d);
      break;
    } catch (e) { }
  }
} catch (e) { }

/* ---------------------------------------------------------------- 设置 */

const USER = app.getPath('userData');
const SETTINGS = path.join(USER, 'settings.json');

function readSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) || {};
    /* 设置文件里可能写成双反斜杠：统一成 Windows 正常路径 */
    if (s.gameDir) s.gameDir = String(s.gameDir).replace(/\\{2,}/g, '\\');
    if (Array.isArray(s.gameDirs)) {
      s.gameDirs = s.gameDirs.map(d => String(d || '').replace(/\\{2,}/g, '\\')).filter(Boolean);
    }
    return s;
  } catch (e) { return {}; }
}
function writeSettings(o) {
  try { fs.mkdirSync(USER, { recursive: true }); fs.writeFileSync(SETTINGS, JSON.stringify(o, null, 2)); } catch (e) { }
}

/* ---------------------------------------------------------------- 设置读写（渲染层可改的白名单） */
const DEFAULT_UPDATE_FEED = 'https://honghemc.cn/app/update.json';

/* 只接受主窗口（file://…/index.html）发来的设置/更新请求，防止被导航到外部页面后调用 */
function isAppSender(e) {
  try {
    const u = (e && e.senderFrame && e.senderFrame.url) || '';
    return u.indexOf('file://') === 0 && u.indexOf('/app/index.html') > 0;
  } catch (err) { return false; }
}

function publicSettings() {
  const s = readSettings();
  return {
    iconPrefer: (s.iconPrefer === 'site' || s.iconPrefer === 'jar') ? s.iconPrefer : 'auto',
    offline: !!s.offline,
    externalEditor: String(s.externalEditor || ''),
    updateFeed: String(s.updateFeed == null ? DEFAULT_UPDATE_FEED : s.updateFeed),
    checkUpdates: s.checkUpdates !== false,
    iconMirror: String(s.iconMirror || ''),
    dataDir: USER
  };
}

ipcMain.handle('settingsGet', () => publicSettings());

ipcMain.handle('settingsSet', async (e, patch) => {
  if (!isAppSender(e)) return { ok: false, reason: 'forbidden' };
  if (!patch || typeof patch !== 'object') return { ok: false, reason: 'bad-patch' };
  const s = readSettings();
  let changed = false;
  if ('iconPrefer' in patch) {
    if (!['auto', 'site', 'jar'].includes(patch.iconPrefer)) return { ok: false, reason: 'bad-iconPrefer' };
    s.iconPrefer = patch.iconPrefer; changed = true;
  }
  if ('offline' in patch) { s.offline = !!patch.offline; changed = true; }
  if ('externalEditor' in patch) {
    const v = String(patch.externalEditor || '').trim();
    if (v && (!/\.exe$/i.test(v) || !fs.existsSync(v))) return { ok: false, reason: 'bad-editor' };
    s.externalEditor = v; changed = true;
  }
  if ('updateFeed' in patch) {
    const v = String(patch.updateFeed || '').trim();
    if (v && !/^https?:\/\//i.test(v)) return { ok: false, reason: 'bad-feed' };
    s.updateFeed = v; changed = true;
  }
  if ('checkUpdates' in patch) { s.checkUpdates = !!patch.checkUpdates; changed = true; }
  if ('iconMirror' in patch) {
    const v = String(patch.iconMirror || '').trim().replace(/\/+$/, '');
    if (v && !/^https?:\/\//i.test(v)) return { ok: false, reason: 'bad-mirror' };
    s.iconMirror = v; changed = true;
  }
  if (changed) writeSettings(s);
  return { ok: true, settings: publicSettings() };
});

function candidates() {
  const list = [];
  const appdata = process.env.APPDATA || '';
  if (appdata) list.push(path.join(appdata, '.minecraft'));
  const home = app.getPath('home');
  list.push(path.join(home, '.minecraft'));
  list.push(path.join(home, 'AppData', 'Roaming', '.minecraft'));
  return list.filter(p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } });
}

/* 游戏目录必须有 versions 文件夹；只有 assets 的残留目录不算客户端 */
function looksLikeGameDir(d) {
  try {
    return fs.statSync(path.join(d, 'versions')).isDirectory();
  } catch (e) { return false; }
}

let gameDir = '';
let gameDirs = [];   /* 主目录 + 扫描到的其它客户端目录，版本/资源包会合并 */
let bootScan = null; /* 首次启动自动扫描的结果，给界面提示用 */
function initGameDir() {
  const s = readSettings();
  const list = [];
  const add = d => {
    if (!d) return;
    d = String(d).replace(/\\{2,}/g, '\\').replace(/[\\/]+$/, '');
    if (!d || list.some(x => x.toLowerCase() === d.toLowerCase())) return;
    if (looksLikeGameDir(d)) list.push(d);
  };
  if (s.gameDir) add(s.gameDir);
  if (Array.isArray(s.gameDirs)) for (const d of s.gameDirs) add(d);
  /* 设置里没有可用目录时才回落到候选目录，避免把只有 assets 的残留目录混进来 */
  if (!list.length) for (const c of candidates()) add(c);
  gameDirs = list;
  gameDir = list[0] || '';
  if (gameDir) {
    const before = JSON.stringify({ gameDir: s.gameDir || '', gameDirs: s.gameDirs || [] });
    const after = JSON.stringify({ gameDir, gameDirs });
    if (before !== after) writeSettings({ ...s, gameDir, gameDirs });
    return true;
  }
  return false;
}

/* ------------------------------------------------- 扫描所有游戏版本 */
const SCAN_SKIP = new Set([
  'windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin',
  'system volume information', 'recovery', 'perflogs', 'node_modules', '.git',
  'appdata', 'application data', 'local settings', 'temp', 'tmp', 'cache',
  'microsoft', 'packages', 'windowsapps', 'steamapps', 'common', 'bin', 'obj',
  'dist', 'build', 'out', 'target', 'assets', 'libraries', 'versions',
  'saves', 'mods', 'resourcepacks', 'shaderpacks', 'config', 'logs',
  'crash-reports', 'screenshots', 'backups'
]);
const SCAN_BUDGET_MS = 4000;
const SCAN_MAX_DEPTH = 3;

async function pathExists(p) {
  try { await fsp.access(p); return true; } catch (e) { return false; }
}

/* 完整客户端目录：有 versions + assets，并且至少有一个版本 jar */
async function isClientGameDir(d) {
  const vdir = path.join(d, 'versions');
  if (!(await pathExists(vdir)) || !(await pathExists(path.join(d, 'assets')))) return false;
  let ents = [];
  try { ents = await fsp.readdir(vdir, { withFileTypes: true }); } catch (e) { return false; }
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    let files = [];
    try { files = await fsp.readdir(path.join(vdir, e.name)); } catch (e) { continue; }
    if (files.some(f => /\.jar$/i.test(f))) return true;
  }
  return false;
}

function scanSeeds() {
  const out = [];
  const add = p => {
    if (!p) return;
    p = String(p).replace(/\\{2,}/g, '\\').replace(/[\\/]+$/, '');
    if (!out.some(x => x.toLowerCase() === p.toLowerCase())) out.push(p);
  };
  for (const d of gameDirs) add(d);
  if (gameDir) add(gameDir);
  for (const c of candidates()) add(c);
  const home = app.getPath('home');
  const appdata = process.env.APPDATA || '';
  add(path.join(home, '.minecraft'));
  add(path.join(home, 'Documents', 'curseforge', 'minecraft', 'Instances'));
  add(path.join(home, 'curseforge', 'minecraft', 'Instances'));
  add(path.join(appdata, 'PrismLauncher', 'instances'));
  add(path.join(appdata, 'MultiMC', 'instances'));
  add(path.join(appdata, 'ModrinthApp', 'profiles'));
  add(path.join(appdata, 'com.modrinth.theseus', 'profiles'));
  add(path.join(appdata, 'CurseForge', 'minecraft', 'Instances'));
  add(path.join(appdata, 'BakaXL'));
  add(path.join(appdata, 'HMCL'));
  add(path.join(appdata, 'PCL'));
  return out;
}

async function discoverGameDirs() {
  const t0 = Date.now();
  const found = new Set();
  const seen = new Set();
  const queue = [];
  let scanned = 0;
  const enqueue = (p, depth) => {
    if (!p) return;
    p = path.resolve(p);
    if (seen.has(p)) return;
    seen.add(p);
    queue.push({ p, depth });
  };

  for (const seed of scanSeeds()) {
    if (!(await pathExists(seed))) continue;
    if (await isClientGameDir(seed)) { found.add(seed); continue; }
    let ents = [];
    try { ents = await fsp.readdir(seed, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      const q = path.join(seed, e.name);
      if (await isClientGameDir(q)) found.add(q);
      else enqueue(q, 1);
      if (Date.now() - t0 > SCAN_BUDGET_MS) break;
    }
  }

  for (let code = 67; code <= 90; code++) {
    const root = String.fromCharCode(code) + ':\\';
    try { if (fs.existsSync(root)) enqueue(root, 0); } catch (e) { }
  }

  while (queue.length && Date.now() - t0 < SCAN_BUDGET_MS) {
    const batch = queue.splice(0, 64);
    await Promise.all(batch.map(async item => {
      if (Date.now() - t0 > SCAN_BUDGET_MS) return;
      scanned++;
      let ents = [];
      try { ents = await fsp.readdir(item.p, { withFileTypes: true }); } catch (e) { return; }
      for (const e of ents) {
        if (!e.isDirectory()) continue;
        const name = e.name.toLowerCase();
        if (SCAN_SKIP.has(name)) continue;
        const q = path.join(item.p, e.name);
        if (await isClientGameDir(q)) found.add(q);
        else if (item.depth < SCAN_MAX_DEPTH) enqueue(q, item.depth + 1);
        if (Date.now() - t0 > SCAN_BUDGET_MS) break;
      }
    }));
  }

  const score = d => {
    try { return fs.readdirSync(path.join(d, 'versions'), { withFileTypes: true }).filter(e => e.isDirectory()).length; }
    catch (e) { return 0; }
  };
  const dirs = [...found].sort((a, b) => score(b) - score(a) || a.localeCompare(b));
  return { dirs, scanned, elapsedMs: Date.now() - t0 };
}

/* 首次启动（或设置里没有可用目录）时自动扫一遍，找不到再弹目录选择 */
async function autoScanAtStartup() {
  if (gameDir) return false;
  try {
    const r = await discoverGameDirs();
    const map = new Map();
    for (const d of r.dirs) {
      if (!d) continue;
      const key = String(d).toLowerCase();
      if (!map.has(key) && looksLikeGameDir(d)) map.set(key, d);
    }
    const dirs = [...map.values()];
    if (!dirs.length) return false;
    gameDirs = dirs;
    gameDir = dirs[0];
    writeSettings({ ...readSettings(), gameDir, gameDirs });
    jarCache.clear();
    PLIST = null;
    PACK_NAMES.clear();
    buildIndex();
    bootScan = {
      dirs: gameDirs.slice(),
      versions: Object.keys(jarIndex || {}).sort(),
      elapsedMs: r.elapsedMs
    };
    return true;
  } catch (e) {
    return false;
  }
}

/* ------------------------------------------------------- 版本 → jar 索引 */

let jarIndex = null;   // { '1.20.1': 'F:\\...\\1.20.1-Fabric_0.20.1.jar', ... }
let jarIndexAll = {};  // { '1.20.1': [{ jar, root, versionDir }, ...] } 同版本可能有多份
const ENTITY_NAMES = new Map();   // jar 路径 → textures/entity 条目名
let jarCache = new Map(); // jar 路径 → Buffer（读一次就够）

function versionOfJar(jarPath) {
  try {
    const buf = readJar(jarPath);
    const entry = findEntry(buf, 'version.json');
    if (!entry) return '';
    const v = JSON.parse(entry.toString('utf8'));
    if (v && v.id) return String(v.id);
  } catch (e) { }
  return path.basename(jarPath, '.jar').replace(/-client$/, '');
}

function buildIndex() {
  jarIndex = {};
  jarIndexAll = {};
  const roots = gameDirs.length ? gameDirs : (gameDir ? [gameDir] : []);
  for (const root of roots) {
    const vdir = path.join(root, 'versions');
    let dirs = [];
    try { dirs = fs.readdirSync(vdir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(vdir, d.name)); } catch (e) { }
    for (const d of dirs) {
      let files = [];
      try { files = fs.readdirSync(d).filter(f => f.toLowerCase().endsWith('.jar')); } catch (e) { }
      for (const f of files) {
        const full = path.join(d, f);
        const id = versionOfJar(full);
        if (!id) continue;
        if (!jarIndex[id]) jarIndex[id] = full;
        if (!jarIndexAll[id]) jarIndexAll[id] = [];
        if (!jarIndexAll[id].some(x => x.jar === full)) jarIndexAll[id].push({ jar: full, root, versionDir: d });
      }
    }
  }
  return jarIndex;
}

/* ------------------------------------------------------------ zip 读取 */

const EOCD = 0x06054b50, CDFH = 0x02014b50, LFH = 0x04034b50;

/* 遍历 zip 中央目录：返回 [{name,dir}]（不解压，供复制整包用） */
function zipNames(buf) {
  const out = [];
  const n = buf.length;
  let eo = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
  if (eo < 0) return out;
  const count = buf.readUInt16LE(eo + 10);
  let p = buf.readUInt32LE(eo + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CDFH) break;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.push({ name, dir: /\/$/.test(name) });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

function readJar(p) {
  if (jarCache.has(p)) return jarCache.get(p);
  const buf = fs.readFileSync(p);
  jarCache.set(p, buf);
  return buf;
}

function findEntryList(buf) {
  const names = [];
  try {
    const n = buf.length;
    let eo = -1;
    for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
    if (eo < 0) return names;
    const count = buf.readUInt16LE(eo + 10);
    let p = buf.readUInt32LE(eo + 16);
    for (let k = 0; k < count; k++) {
      if (buf.readUInt32LE(p) !== CDFH) break;
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const cmtLen = buf.readUInt16LE(p + 32);
      names.push(buf.toString('latin1', p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + cmtLen;
    }
  } catch (e) { }
  return names;
}

function findEntry(buf, want) {
  const n = buf.length;
  let eo = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
  if (eo < 0) return null;
  const count = buf.readUInt16LE(eo + 10);
  let p = buf.readUInt32LE(eo + 16);
  const low = want.toLowerCase();
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CDFH) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (name.toLowerCase() === low) {
      const nl = buf.readUInt16LE(lho + 26);
      const el = buf.readUInt16LE(lho + 28);
      const start = lho + 30 + nl + el;
      const raw = buf.subarray(start, start + csize);
      return method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    }
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return null;
}

/* ---------------------------------------------------------- 贴图协议 */

const TEX_CACHE = path.join(USER, 'tex');

function texPath(ver, rel) {
  return path.join(TEX_CACHE, ver, rel.replace(/\//g, path.sep));
}

function assetIndexId(ver) {
  if (!jarIndex) buildIndex();
  const dirs = [];
  if (jarIndexAll[ver]) for (const x of jarIndexAll[ver]) if (x.versionDir) dirs.push(x.versionDir);
  if (!dirs.length) {
    const roots = gameDirs.length ? gameDirs : (gameDir ? [gameDir] : []);
    for (const root of roots) {
      const vdir = path.join(root, 'versions');
      let all = [];
      try { all = fs.readdirSync(vdir, { withFileTypes: true }).filter(x => x.isDirectory()); } catch (e) { }
      for (const ent of all) {
        const d = path.join(vdir, ent.name);
        const jar = path.join(d, ent.name + '.jar');
        try { if (versionOfJar(jar) === ver) dirs.push(d); } catch (e) { }
      }
    }
  }
  for (const d of dirs) {
    try {
      const name = path.basename(d);
      let file = path.join(d, name + '.json');
      if (!fs.existsSync(file)) {
        const cand = fs.readdirSync(d).find(f => f.toLowerCase().endsWith('.json'));
        if (!cand) continue;
        file = path.join(d, cand);
      }
      const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
      const id = meta.assetIndex && typeof meta.assetIndex === 'object' ? meta.assetIndex.id : (meta.assetIndex || meta.assets);
      if (id) return String(id);
    } catch (e) { }
  }
  return null;
}

const PACK_INDEX_CACHE = new Map();
function assetObject(ver, rel) {
  const id = assetIndexId(ver);
  if (!id) return null;
  let idx = PACK_INDEX_CACHE.get(id);
  if (idx === undefined) {
    try {
      idx = JSON.parse(fs.readFileSync(path.join(gameDir, 'assets', 'indexes', id + '.json'), 'utf8'));
    } catch (e) { idx = null; }
    PACK_INDEX_CACHE.set(id, idx);
  }
  if (!idx || !idx.objects) return null;
  const key = 'minecraft/' + rel.replace(/^assets\/minecraft\//, '').replace(/^\/+/, '');
  const ent = idx.objects[key];
  if (!ent || !ent.hash) return null;
  const h = ent.hash;
  try { return fs.readFileSync(path.join(gameDir, 'assets', 'objects', h.slice(0, 2), h)); } catch (e) { return null; }
}

function getTexture(ver, rel) {
  const cached = texPath(ver, rel);
  /* 缓存里可能是旧版写入的 1×1 占位图：小于 1KB 时不用缓存，重新从 jar/assets 解析并覆盖 */
  try { const c = fs.readFileSync(cached); if (c.length >= 1024) return c; } catch (e) { }
  if (!jarIndex) buildIndex();
  let data = null;
  const jar = jarIndex[ver];
  if (jar) {
    try { data = findEntry(readJar(jar), 'assets/minecraft/' + rel); } catch (e) { data = null; }
  }
  if (!data) data = assetObject(ver, rel);
  if (data && data.length < 1024) {
    const asset = assetObject(ver, rel);
    if (asset && asset.length > data.length) data = asset;
  }
  if (!data) return null;
  try {
    fs.mkdirSync(path.dirname(cached), { recursive: true });
    fs.writeFileSync(cached, data);
  } catch (e) { }
  return data;
}

let askedForDir = false;
async function ensureDir() {
  if (gameDir) return true;
  if (initGameDir()) { buildIndex(); return true; }
  if (askedForDir) return false;
  askedForDir = true;
  const r = await dialog.showOpenDialog({
    title: '第一次使用：请选择你的《我的世界》目录（含 .minecraft 或 versions 的那一级）',
    properties: ['openDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return false;
  let d = r.filePaths[0];
  if (path.basename(d).toLowerCase() === 'versions') d = path.dirname(d);
  gameDir = d;
  gameDirs = [d];
  writeSettings({ ...readSettings(), gameDir: d, gameDirs: [d] });
  jarCache.clear();
  buildIndex();
  return true;
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'mcimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'iconimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'packimg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

function registerTexProtocol() {
  protocol.handle('mcimg', async (req) => {
    const url = new URL(req.url);
    const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
    const ver = parts.shift() || '';
    const rel = parts.join('/');
    if (!gameDir) await ensureDir();
    const data = getTexture(ver, rel);
    if (!data) {
      console.error('[mcimg404]', req.url, 'dir=' + gameDir, 'jars=' + Object.keys(jarIndex || {}).length);
      return new Response('', { status: 404 });
    }
    return new Response(data, { headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' } });
  });
}

function registerIconProtocol() {
  protocol.handle('iconimg', async (req) => {
    try {
      const url = new URL(req.url);
      const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
      const ver = parts.shift() || '';
      const file = parts.join('/');
      if (!ver || !/^[0-9a-f]{9,20}\.(png|webp)$/i.test(file)) return new Response('', { status: 404 });
      const full = path.join(ICON_ROOT, ver, file);
      if (!full.startsWith(ICON_ROOT + path.sep)) return new Response('', { status: 404 });
      let target = full;
      if (!fs.existsSync(target)) {
        /* 生物图标跨版本共用一个资源站目录：例如 1.20.1 没单独下载 mob 图标，
           就复用 26.3 或其他版本里同 hash 的 mob 图标。 */
        try {
          for (const d of fs.readdirSync(ICON_ROOT, { withFileTypes: true })) {
            if (!d.isDirectory()) continue;
            const alt = path.join(ICON_ROOT, d.name, file);
            if (alt.startsWith(ICON_ROOT + path.sep) && fs.existsSync(alt)) { target = alt; break; }
          }
        } catch (e) { }
      }
      const data = fs.readFileSync(target);
      const type = /\.webp$/i.test(file) ? 'image/webp' : 'image/png';
      return new Response(data, { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
    } catch (err) {
      return new Response('', { status: 404 });
    }
  });
}


/* ------------------------------------------------ 本机 mod / 材质包扫描 */

let packIndex = null;
let packScanAt = 0;
const tick = () => new Promise(r => setImmediate(r));

function listNames(buf) {
  const n = buf.length;
  let eo = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
  if (eo < 0) return [];
  const count = buf.readUInt16LE(eo + 10);
  let p = buf.readUInt32LE(eo + 16);
  const out = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CDFH) break;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    out.push(buf.toString('utf8', p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

/* 中央目录一次解析成带 offset 的条目，批量解包时不用反复扫描 */
function listEntries(buf) {
  const n = buf.length;
  let eo = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
  if (eo < 0) return [];
  const count = buf.readUInt16LE(eo + 10);
  let p = buf.readUInt32LE(eo + 16);
  const out = [];
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== CDFH) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    out.push({ name: buf.toString('utf8', p + 46, p + 46 + nameLen), method, csize, lho });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

function readEntry(buf, e) {
  const nl = buf.readUInt16LE(e.lho + 26);
  const el = buf.readUInt16LE(e.lho + 28);
  const start = e.lho + 30 + nl + el;
  const raw = buf.subarray(start, start + e.csize);
  return e.method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
}

/* 只读中央目录，不把整个 jar 读进来（Better MC 那种几百个 mod 的实例也能秒开） */
function namesOfArchive(p) {
  const fd = fs.openSync(p, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(65536, size);
    const tail = Buffer.allocUnsafe(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eo = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === EOCD) { eo = i; break; }
    if (eo < 0) return [];
    const count = tail.readUInt16LE(eo + 10);
    const cdSize = tail.readUInt32LE(eo + 12);
    const cdOff = tail.readUInt32LE(eo + 16);
    if (!cdSize || cdOff >= size) return [];
    const cd = Buffer.allocUnsafe(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOff);
    const out = [];
    let q = 0;
    for (let k = 0; k < count; k++) {
      if (q + 46 > cd.length || cd.readUInt32LE(q) !== CDFH) break;
      const nameLen = cd.readUInt16LE(q + 28);
      const extraLen = cd.readUInt16LE(q + 30);
      const cmtLen = cd.readUInt16LE(q + 32);
      out.push(cd.toString('utf8', q + 46, q + 46 + nameLen));
      q += 46 + nameLen + extraLen + cmtLen;
    }
    return out;
  } finally {
    fs.closeSync(fd);
  }
}

function walkDir(dir, base, out) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const it of items) {
    const full = path.join(dir, it.name);
    if (it.isDirectory()) walkDir(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
}

function packRoots() {
  const roots = [];
  if (!gameDir) return roots;
  roots.push({ dir: path.join(gameDir, 'resourcepacks'), label: '资源包' });
  roots.push({ dir: path.join(gameDir, 'mods'), label: '模组' });
  try {
    for (const d of fs.readdirSync(path.join(gameDir, 'versions'))) {
      roots.push({ dir: path.join(gameDir, 'versions', d, 'mods'), label: '模组 · ' + d });
      roots.push({ dir: path.join(gameDir, 'versions', d, 'resourcepacks'), label: '资源包 · ' + d });
    }
  } catch (e) { }
  return roots;
}

async function buildPackIndex() {
  const now = Date.now();
  if (packIndex && now - packScanAt < 15000) return packIndex;
  const packs = [];
  const byRel = new Map();
  const add = (label, kind, p, names) => {
    const idx = packs.length;
    const pk = { label, kind, path: p, count: 0, modAssets: 0, namespaces: [] };
    packs.push(pk);
    const seenNs = new Set();
    for (const nm of names) {
      if (!nm.startsWith('assets/') || nm.endsWith('/')) continue;
      const seg = nm.split('/');
      const ns = seg[1] || '';
      if (ns && !seenNs.has(ns)) { seenNs.add(ns); pk.namespaces.push(ns); }
      if (ns !== 'minecraft') { pk.modAssets++; continue; }   /* 模组自己的贴图只计数，不建索引 */
      if (!byRel.has(nm)) byRel.set(nm, []);
      byRel.get(nm).push(idx);
      pk.count++;
    }
  };
  for (const r of packRoots()) {
    let items = [];
    try { items = fs.readdirSync(r.dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const it of items) {
      const full = path.join(r.dir, it.name);
      const label = r.label + ' · ' + it.name;
      try {
        if (it.isDirectory()) {
          const names = [];
          walkDir(full, full, names);
          if (names.some(n => n.startsWith('assets/'))) add(label, 'dir', full, names);
        } else if (/\.(jar|zip)$/i.test(it.name)) {
          const names = namesOfArchive(full);
          if (names.some(n => n.startsWith('assets/'))) add(label, 'archive', full, names);
        }
      } catch (e) { }
      await tick();
    }
  }
  packIndex = { gen: new Date().toLocaleTimeString('zh-CN', { hour12: false }), packs, byRel };
  packScanAt = Date.now();
  return packIndex;
}

/* ---------------- 资源包预览：列表 / 是否有覆盖 / 从包里读图 ---------------- */
/* 只读 zip 里的一个小条目（pack.mcmeta），不把整个资源包读进内存 */
function zipEntryFromFile(file, want) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    if (size < 22) return null;
    const tailLen = Math.min(size, 65557);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eo = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === EOCD) { eo = i; break; }
    if (eo < 0) return null;
    const count = tail.readUInt16LE(eo + 10);
    const cdSize = tail.readUInt32LE(eo + 12);
    const cdOff = tail.readUInt32LE(eo + 16);
    if (!cdSize || cdOff + cdSize > size) return null;
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOff);
    let p = 0;
    for (let k = 0; k < count; k++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== CDFH) break;
      const method = cd.readUInt16LE(p + 10);
      const csize = cd.readUInt32LE(p + 20);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const cmtLen = cd.readUInt16LE(p + 32);
      const localOff = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
      if (name === want && localOff + 30 <= size) {
        const lh = Buffer.alloc(30);
        fs.readSync(fd, lh, 0, 30, localOff);
        const lNameLen = lh.readUInt16LE(26), lExtraLen = lh.readUInt16LE(28);
        const dataOff = localOff + 30 + lNameLen + lExtraLen;
        if (dataOff + csize > size) return null;
        const data = Buffer.alloc(csize);
        fs.readSync(fd, data, 0, csize, dataOff);
        if (method === 0) return data;
        if (method === 8) return zlib.inflateRawSync(data);
        return null;
      }
      p += 46 + nameLen + extraLen + cmtLen;
    }
  } catch (e) { }
  finally { if (fd != null) { try { fs.closeSync(fd); } catch (e) { } } }
  return null;
}

const PACK_META_CACHE = new Map();
function packMetaRange(p) {
  const key = p.path + '|' + p.kind;
  let mtime = 0;
  try { mtime = fs.statSync(p.path).mtimeMs; } catch (e) { return null; }
  const hit = PACK_META_CACHE.get(key);
  if (hit && hit.mtime === mtime) return hit.range;
  let raw = null;
  try {
    raw = p.kind === 'dir'
      ? fs.readFileSync(path.join(p.path, 'pack.mcmeta'))
      : zipEntryFromFile(p.path, 'pack.mcmeta');
  } catch (e) { }
  let range = null;
  try {
    const j = JSON.parse(String(raw || '').replace(/^\uFEFF/, ''));
    const m = (j && j.pack) || {};
    const num = v => Array.isArray(v) ? Number(v[0]) : Number(v);
    if (m.min_format != null || m.max_format != null) {
      const min = num(m.min_format);
      const max = num(m.max_format);
      if (Number.isFinite(min)) range = { min, max: Number.isFinite(max) ? max : min };
    } else if (m.supported_formats != null) {
      const sf = m.supported_formats;
      if (Array.isArray(sf)) {
        const min = Number(sf[0]), max = Number(sf[1] != null ? sf[1] : sf[0]);
        if (Number.isFinite(min)) range = { min, max: Number.isFinite(max) ? max : min };
      } else if (sf && typeof sf === 'object') {
        const min = num(sf.min_inclusive != null ? sf.min_inclusive : sf.min);
        const max = num(sf.max_inclusive != null ? sf.max_inclusive : sf.max);
        if (Number.isFinite(min)) range = { min, max: Number.isFinite(max) ? max : min };
      } else {
        const f = Number(sf);
        if (Number.isFinite(f)) range = { min: f, max: f };
      }
    } else if (m.pack_format != null) {
      const f = Number(m.pack_format);
      if (Number.isFinite(f)) range = { min: f, max: f };
    }
  } catch (e) { }
  PACK_META_CACHE.set(key, { mtime, range });
  return range;
}
function packSupports(p, fmt) {
  if (!Number.isFinite(fmt) || fmt <= 0) return true;
  const r = packMetaRange(p);
  return !!(r && fmt >= r.min && fmt <= r.max);
}
let PLIST = null, PLIST_AT = 0;
/* 旧版 1.6.83 可能生成缺少外层 "pack" 的 pack.mcmeta；
   这是应用自己写坏的文件，列包时原地修复，避免它永远不出现在预览里。 */
function repairBarePackMeta(dir) {
  const file = path.join(dir, 'pack.mcmeta');
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!j || j.pack || j.description == null) return;
    const pack = { description: j.description };
    for (const k of ['min_format', 'max_format', 'pack_format', 'supported_formats']) {
      if (j[k] != null) pack[k] = j[k];
    }
    fs.writeFileSync(file, JSON.stringify({ pack }, null, 2) + '\n', 'utf8');
    PACK_META_CACHE.delete(dir + '|dir');
  } catch (e) { }
}
function listPackEntries() {
  const now = Date.now();
  if (PLIST && now - PLIST_AT < 15000) return PLIST;
  const out = [];
  const roots = [{ dir: PACK_HOME, label: '我的材质包', scope: 'mine' }];
  const gds = gameDirs.length ? gameDirs : (gameDir ? [gameDir] : []);
  for (const gd of gds) {
    const tag = gd === gameDir ? '资源包' : '资源包 · ' + path.basename(gd);
    roots.push({ dir: path.join(gd, 'resourcepacks'), label: tag, scope: 'global' });
    try {
      const vdir = path.join(gd, 'versions');
      for (const d of fs.readdirSync(vdir, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        roots.push({ dir: path.join(vdir, d.name, 'resourcepacks'), label: '资源包 · ' + d.name, scope: 'version', version: d.name });
      }
    } catch (e) { }
  }
  const seen = new Set();
  for (const r of roots) {
    let items = [];
    try { items = fs.readdirSync(r.dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const it of items) {
      const full = path.join(r.dir, it.name);
      if (seen.has(full)) continue;
      try {
        if (it.isDirectory()) {
          if (r.scope === 'mine') repairBarePackMeta(full);
          out.push({ label: r.label + ' · ' + it.name, path: full, kind: 'dir', scope: r.scope, version: r.version || '' });
        } else if (/\.(zip|jar)$/i.test(it.name)) out.push({ label: r.label + ' · ' + it.name, path: full, kind: 'archive', scope: r.scope, version: r.version || '' });
        seen.add(full);
      } catch (e) { }
    }
  }
  PLIST = out; PLIST_AT = now;
  return out;
}
const PACK_NAMES = new Map();
function packNames(packPath, kind) {
  const key = packPath + '|' + kind;
  if (PACK_NAMES.has(key)) return PACK_NAMES.get(key);
  let set = new Set();
  try {
    if (kind === 'dir') { const names = []; walkDir(packPath, packPath, names); set = new Set(names); }
    else set = new Set(namesOfArchive(packPath));
  } catch (e) { }
  PACK_NAMES.set(key, set);
  return set;
}
function packEntry(packPath, kind, rel) {
  const entry = 'assets/minecraft/' + rel;
  try {
    if (kind === 'dir') {
      const p = path.join(packPath, entry.replace(/\//g, path.sep));
      return fs.existsSync(p) ? p : null;
    }
    const buf = readJar(packPath);
    if (!buf) return null;
    return findEntry(buf, entry);
  } catch (e) { return null; }
}
function registerPackProtocol() {
  protocol.handle('packimg', async (req) => {
    try {
      const u = new URL(req.url);
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length < 2) return new Response('', { status: 404 });
      const pack = Buffer.from(parts.shift().replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      const rel = parts.map(decodeURIComponent).join('/');
      const kind = u.searchParams.get('k') === 'dir' ? 'dir' : 'archive';
      const got = packEntry(pack, kind, rel);
      if (!got) return new Response('', { status: 404 });
      const data = Buffer.isBuffer(got) ? got : fs.readFileSync(got);
      const ct = /\.(png)$/i.test(rel) ? 'image/png' : 'application/octet-stream';
      return new Response(data, { headers: { 'content-type': ct, 'cache-control': 'no-cache' } });
    } catch (e) { return new Response('', { status: 404 }); }
  });
}

/* ------------------------------------------------------------ 窗口 */

function createWindow() {
  const s = readSettings();
  const b = (s.winBounds && typeof s.winBounds === 'object') ? s.winBounds : {};
  const win = new BrowserWindow({
    width: b.width || 1500,
    height: b.height || 980,
    x: typeof b.x === 'number' ? b.x : undefined,
    y: typeof b.y === 'number' ? b.y : undefined,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#000000',
    title: '简单的材质游览器',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (ev) => { try { ev.preventDefault(); } catch (e) { } });
    win.webContents.on('will-attach-webview', (ev) => ev.preventDefault());
    win.webContents.session.setPermissionRequestHandler((wc, permission, cb) => cb(false));
  } catch (e) { }
  try { if (s.zoom && s.zoom >= 0.75 && s.zoom <= 1.6) win.webContents.setZoomFactor(s.zoom); } catch (e) { }
  const saveBounds = () => {
    try {
      if (win.isDestroyed() || win.isMaximized() || win.isMinimized()) return;
      const bb = win.getBounds();
      writeSettings({ ...readSettings(), winBounds: bb });
    } catch (e) { }
  };
  win.on('close', saveBounds);
  const qa = process.argv.find(a => a.startsWith('--q='));
  const va = process.argv.find(a => a.startsWith('--v='));
  const query = {};
  if (qa) query.q = decodeURIComponent(qa.slice(4));
  if (va) query.v = decodeURIComponent(va.slice(4));
  const opts = Object.keys(query).length ? { query } : undefined;
  win.loadFile(path.join(__dirname, 'app', 'index.html'), opts);
}

ipcMain.handle('zoom', async (e, factor) => {
  try {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return 1;
    const f = Math.max(0.75, Math.min(1.6, Number(factor) || 1));
    w.webContents.setZoomFactor(f);
    writeSettings({ ...readSettings(), zoom: f });
    return f;
  } catch (err) { return 1; }
});


/* 在资源管理器里选中文件：只调用一次，避免弹两个资源管理器窗口。 */
function revealPath(p) {
  try {
    if (!p) return false;
    let abs = path.resolve(String(p));
    try { abs = fs.realpathSync.native ? fs.realpathSync.native(abs) : fs.realpathSync(abs); } catch (err) { }
    if (!fs.existsSync(abs)) return false;
    let st;
    try { st = fs.statSync(abs); } catch (err) { return false; }
    if (st.isDirectory()) {
      shell.openPath(abs);
      return true;
    }
    /* 资源管理器对超长路径会退化成只打开文件夹：先复制到短临时路径再选中 */
    let target = abs;
    if (target.length > 250) {
      try {
        const dir = path.join(process.env.TEMP || process.env.TMP || '.', 'mcpack-locate');
        fs.mkdirSync(dir, { recursive: true });
        const ext = path.extname(target).toLowerCase();
        const dest = path.join(dir, 'locate-' + Date.now() + ext);
        fs.copyFileSync(target, dest);
        target = dest;
      } catch (err) { /* 复制失败就退回原路径 */ }
    }
    /* shell.showItemInFolder 在部分路径上会静默失败只打开文件夹；explorer /select 更稳 */
    const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
    try {
      spawn(explorer, ['/select,', target], { detached: true, stdio: 'ignore' }).unref();
      return true;
    } catch (err) {
      shell.showItemInFolder(target);
      return true;
    }
  } catch (err) { return false; }
}

ipcMain.handle('locate', async (e, p) => {
  if (!p) return false;
  return revealPath(p);
});

/* 把 jar/zip 里的一个文件解出来落盘，再让资源管理器选中这个真实文件 */
/* 解包目录默认放在软件安装目录下（可写时）；旧版在 %APPDATA%\材质包观览器\解包，
   启动后会把旧目录里的内容搬到新位置。 */
const LEGACY_EXTRACT_ROOT = path.join(USER, '解包');
function pickExtractRoot() {
  if (!app.isPackaged) return LEGACY_EXTRACT_ROOT;
  const dir = path.join(path.dirname(process.execPath), '解包');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.wtest');
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return dir;
  } catch (e) {
    return LEGACY_EXTRACT_ROOT;
  }
}
const EXTRACT_ROOT = pickExtractRoot();
/* 用户自己的材质包与打包输出默认也放在软件安装目录 */
function pickAppSub(name) {
  if (!app.isPackaged) return path.join(path.dirname(process.execPath), name);
  const dir = path.join(path.dirname(process.execPath), name);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.wtest');
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return dir;
  } catch (e) {
    return path.join(USER, name);
  }
}
const PACK_HOME = pickAppSub('材质包');
const PACK_OUT = pickAppSub('打包结果');
/* 跨盘搬迁：逐个文件复制（Electron 38 的 fs.cpSync 会直接崩溃，不能用） */
async function copyTree(src, dst) {
  await fs.promises.mkdir(dst, { recursive: true });
  const ents = await fs.promises.readdir(src, { withFileTypes: true });
  let idx = 0;
  const worker = async () => {
    while (idx < ents.length) {
      const ent = ents[idx++];
      const s = path.join(src, ent.name);
      const d = path.join(dst, ent.name);
      if (ent.isDirectory()) await copyTree(s, d);
      else if (ent.isFile()) await fs.promises.copyFile(s, d);
      else if (ent.isSymbolicLink()) { try { const link = await fs.promises.readlink(s); await fs.promises.symlink(link, d); } catch (e) { } }
    }
  };
  const n = Math.max(1, Math.min(8, ents.length));
  await Promise.all(Array.from({ length: n }, worker));
}
/* 旧版本数据在 %APPDATA%\材质包观览器：首次转到安装目录时把设置和图标缓存搬过来 */
async function migrateUserData(oldRoot, newRoot) {
  if (!oldRoot || oldRoot === newRoot) return;
  try {
    const oldSet = path.join(oldRoot, 'settings.json');
    const newSet = path.join(newRoot, 'settings.json');
    if (!fs.existsSync(newSet) && fs.existsSync(oldSet)) fs.copyFileSync(oldSet, newSet);
    for (const sub of ['icons', 'tex']) {
      const a = path.join(oldRoot, sub);
      const b = path.join(newRoot, sub);
      if (!fs.existsSync(b) && fs.existsSync(a)) await copyTree(a, b);
    }
  } catch (e) { }
}
async function migrateLegacyExtract() {
  if (EXTRACT_ROOT === LEGACY_EXTRACT_ROOT) return;
  if (!fs.existsSync(LEGACY_EXTRACT_ROOT)) return;
  try {
        const names = fs.readdirSync(LEGACY_EXTRACT_ROOT);
    for (const name of names) {
      const src = path.join(LEGACY_EXTRACT_ROOT, name);
      const dst = path.join(EXTRACT_ROOT, name);
      if (fs.existsSync(dst)) continue;
      let renamed = false;
      try { fs.renameSync(src, dst); renamed = true; } catch (e) { }
      if (!renamed) {
        try { await copyTree(src, dst); fs.rmSync(src, { recursive: true, force: true }); }
        catch (e) { }
      }
    }
    try { if (!fs.readdirSync(LEGACY_EXTRACT_ROOT).length) fs.rmdirSync(LEGACY_EXTRACT_ROOT); } catch (e) { }
  } catch (e) { }
}
const ICON_ROOT = path.join(USER, 'icons');
const iconKey = s => { let h = 2166136261 >>> 0; const t = String(s); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0') + t.length.toString(16); };
const ICON_INDEX = 'index.json';

/* --------------------------------------------------- 启动预解包（文件位置秒开） */
/* 启动/切版本时把该版本要用的资源整目录解出来，点「文件位置」时直接打开已有文件 */
const PREP_PREFIXES = [
  'assets/minecraft/textures/',
  'assets/minecraft/models/',
  'assets/minecraft/blockstates/',
  'assets/minecraft/items/'
];
const PREP_MARKER = '.prep.json';
const PREP_STATE = new Map();
const PREP_RUNS = new Map();

function prepReady(ver) {
  const jar = jarIndex && jarIndex[ver];
  if (!jar) return false;
  try {
    const st = JSON.parse(fs.readFileSync(path.join(EXTRACT_ROOT, ver, PREP_MARKER), 'utf8'));
    const js = fs.statSync(jar);
    return !!(st.complete && st.jarSize === js.size && st.jarMtimeMs === js.mtimeMs);
  } catch (e) { return false; }
}

async function prepVersion(ver) {
  if (!ver) return { ok: false, reason: 'bad-args' };
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { ok: false, reason: 'no-jar' };
  const js = fs.statSync(jar);
  const outRoot = path.join(EXTRACT_ROOT, ver);
  const marker = path.join(outRoot, PREP_MARKER);
  try {
    const st = JSON.parse(fs.readFileSync(marker, 'utf8'));
    if (st.complete && st.jarSize === js.size && st.jarMtimeMs === js.mtimeMs) {
      PREP_STATE.set(ver, { ver, status: 'done', done: st.total || 0, total: st.total || 0, cached: true });
      return { ok: true, cached: true, total: st.total || 0 };
    }
    /* jar 换过：清掉旧缓存，避免打开旧文件 */
    if (st && st.complete) { try { fs.rmSync(outRoot, { recursive: true, force: true }); } catch (e) { } }
  } catch (e) { }
  if (PREP_RUNS.has(ver)) return PREP_RUNS.get(ver);
  const run = (async () => {
    const buf = readJar(jar);
    const entries = listEntries(buf).filter(e => !e.name.endsWith('/') && PREP_PREFIXES.some(p => e.name.startsWith(p)));
    const total = entries.length;
    let done = 0;
    const dirs = new Set([outRoot]);
    const update = () => PREP_STATE.set(ver, { ver, status: 'running', done, total, cached: false });
    update();
    await fs.promises.mkdir(outRoot, { recursive: true });
    let next = 0;
    const worker = async () => {
      while (next < entries.length) {
        const e = entries[next++];
        const target = path.join(outRoot, e.name.replace(/\//g, path.sep));
        try {
          if (!fs.existsSync(target)) {
            const d = path.dirname(target);
            if (!dirs.has(d)) { await fs.promises.mkdir(d, { recursive: true }); dirs.add(d); }
            const data = readEntry(buf, e);
            await fs.promises.writeFile(target, data);
          }
        } catch (err) { /* 单个文件失败不影响其它 */ }
        done++;
        if (done % 80 === 0) { update(); await tick(); }
      }
    };
    await Promise.all(Array.from({ length: 12 }, worker));
    try { fs.writeFileSync(marker, JSON.stringify({ jarSize: js.size, jarMtimeMs: js.mtimeMs, complete: true, total, at: Date.now() })); } catch (e) { }
    PREP_STATE.set(ver, { ver, status: 'done', done: total, total, cached: false });
    return { ok: true, cached: false, total };
  })();
  PREP_RUNS.set(ver, run);
  try { return await run; } finally { PREP_RUNS.delete(ver); }
}

const DIR_DONE = new Set();

// 把目标文件所在目录整目录解出来（这样资源管理器里不是孤零零一个文件）
function saveDir(zipPath, entryName, sub) {
  const dirName = entryName.slice(0, entryName.lastIndexOf('/') + 1);
  const outDir = path.join(EXTRACT_ROOT, sub, dirName.replace(/\//g, path.sep));
  const key = zipPath + '|' + outDir;
  let data = null;
  try { data = readJar(zipPath); } catch (err) { data = null; }
  if (!data) return null;
  if (!DIR_DONE.has(key)) {
    let list = [];
    try { list = listNames(data).filter(n => n.startsWith(dirName) && !n.endsWith('/') && n.indexOf('/', dirName.length) < 0); }
    catch (err) { list = []; }
    for (const name of list.slice(0, 4000)) {
      const target = path.join(EXTRACT_ROOT, sub, name.replace(/\//g, path.sep));
      try {
        if (fs.existsSync(target)) continue;
        const buf = findEntry(data, name);
        if (!buf) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, buf);
      } catch (err) { /* 单个文件失败不影响其它 */ }
    }
    DIR_DONE.add(key);
  }
  const out = path.join(EXTRACT_ROOT, sub, entryName.replace(/\//g, path.sep));
  try {
    if (!fs.existsSync(out)) {
      const buf = findEntry(data, entryName);
      if (!buf) return null;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, buf);
    }
  } catch (err) { return null; }
  return out;
}

ipcMain.handle('locateEntry', async (e, ver, rel) => {
  if (!ver || !rel) return { ok: false, reason: 'bad-args' };
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { ok: false, reason: 'no-jar' };
  const fallbackRel = String(rel).replace(
    /^textures\/trims\/items\/(helmet|chestplate|leggings|boots)_trim_[^/]+\.png$/i,
    'textures/trims/items/$1_trim.png'
  );
  const candidates = fallbackRel !== rel ? [rel, fallbackRel] : [rel];
  for (const candidate of candidates) {
    const entry = 'assets/minecraft/' + candidate;
    /* 启动时已经预解包过：直接打开，资源管理器不用再等 */
    const direct = path.join(EXTRACT_ROOT, ver, entry.replace(/\//g, path.sep));
    try {
      if (fs.existsSync(direct) && revealPath(direct)) return { ok: true, out: direct, jar, entry, inJar: true, cached: true };
    } catch (err) { }
    const out = saveDir(jar, entry, ver);
    if (out && revealPath(out)) return { ok: true, out, jar, entry, inJar: true };
  }
  shell.showItemInFolder(jar);
  return { ok: true, jar, entry: 'assets/minecraft/' + rel, inJar: false };
});

/* ---------------- 定位 / 解压客户端 jar ---------------- */
function find7z() {
  const cands = [];
  for (const env of ['ProgramW6432', 'ProgramFiles', 'ProgramFiles(x86)']) {
    if (process.env[env]) {
      cands.push(path.join(process.env[env], '7-Zip', '7z.exe'));
      cands.push(path.join(process.env[env], '7-Zip', '7za.exe'));
    }
  }
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    cands.push(path.join(dir, '7z.exe'));
    cands.push(path.join(dir, '7za.exe'));
  }
  for (const p of cands) { try { if (fs.existsSync(p)) return p; } catch (err) { } }
  return '';
}

function jarHash(jar) {
  let h = 2166136261 >>> 0;
  const s = String(jar);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16);
}
function extractDirFor(ver, jar) {
  const list = (jarIndexAll && jarIndexAll[ver]) || [];
  if (list.length <= 1) return path.join(EXTRACT_ROOT, ver, 'jar');
  const base = (path.basename(jar, '.jar').replace(/[^\w.-]+/g, '_').slice(0, 48) || 'jar');
  return path.join(EXTRACT_ROOT, ver, base + '-' + jarHash(jar).slice(0, 8), 'jar');
}
async function pickJar(ver) {
  if (!jarIndex) buildIndex();
  const list = (jarIndexAll && jarIndexAll[ver]) || [];
  if (!list.length) return (jarIndex && jarIndex[ver]) || null;
  if (list.length === 1) return list[0].jar;
  const buttons = list.map(x => path.basename(x.jar) + ' · ' + path.basename(x.root));
  const detail = list.map((x, i) => (i + 1) + '. ' + x.jar).join('\n');
  const r = await dialog.showMessageBox({
    type: 'question',
    title: '选择版本 jar',
    message: ver + ' 找到 ' + list.length + ' 个 jar，请选择要使用的那一个：',
    detail,
    buttons: buttons.concat('取消'),
    cancelId: list.length,
    defaultId: 0,
    noLink: true
  });
  if (r.response < 0 || r.response >= list.length) return '';
  return list[r.response].jar;
}

ipcMain.handle('locateJar', async (e, ver) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = await pickJar(ver);
  if (!jar) return { ok: false, reason: jar === null ? 'no-jar' : 'cancelled' };
  shell.showItemInFolder(jar);
  return { ok: true, jar };
});

ipcMain.handle('extractJar', async (e, ver) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = await pickJar(ver);
  if (!jar) return { ok: false, reason: jar === null ? 'no-jar' : 'cancelled' };
  const out = extractDirFor(ver, jar);
  try {
    fs.mkdirSync(out, { recursive: true });
    /* 优先用 7-Zip（用户机器装了就直接用），没有就用内置 zip 解压 */
    const seven = find7z();
    if (seven) {
      await execFileP(seven, ['x', '-y', '-o' + out, jar], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      shell.openPath(out);
      return { ok: true, out, tool: '7z', exe: seven };
    }
    const buf = readJar(jar);
    const entries = listEntries(buf);
    let n = 0;
    for (const en of entries) {
      if (en.name.endsWith('/')) continue;
      const dest = path.join(out, en.name.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      await fs.promises.writeFile(dest, readEntry(buf, en));
      if (++n % 200 === 0) await new Promise(r => setImmediate(r));
    }
    shell.openPath(out);
    return { ok: true, out, tool: 'node', count: n, entries: entries.length };
  } catch (err) {
    return { ok: false, reason: 'error', message: String((err && err.message) || err), out };
  }
});

/* ---------------- 第三方图标（网站下载，运行时写入本地缓存，不打包） ---------------- */
const THIRD_STATE = new Map();
const THIRD_CATALOG = new Map();
const THIRD_MOB_FILES = new Map();
const THIRD_VANILLA_CATEGORIES = new Set(['10. Items', '20. Blocks']);

function normName(s) {
  return String(s || '').toLowerCase().replace(/_/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function thirdBases() {
  const s = readSettings();
  const list = [];
  if (s.iconMirror) list.push(String(s.iconMirror).replace(/\/+$/, ''));
  list.push('https://honghemc.cn', 'https://www.honghemc.cn');
  return [...new Set(list.filter(Boolean))];
}

async function fetchWithTimeout(url, opts = {}, ms = 20000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await net.fetch(url, { ...opts, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* 目录清单缓存：内存 + 磁盘 24 小时；断网时沿用上次清单，不阻塞图标显示 */
const THIRD_FILES = new Map();
function thirdCatalogCacheFile() { return path.join(USER, 'icon-catalog.json'); }
function readThirdCatalogCache(base) {
  try {
    const o = JSON.parse(fs.readFileSync(thirdCatalogCacheFile(), 'utf8'));
    if (!o || o.base !== base || !Array.isArray(o.files)) return null;
    if (Date.now() - Number(o.fetchedAt || 0) > 24 * 3600 * 1000) return null;
    return o.files;
  } catch (err) { return null; }
}
function writeThirdCatalogCache(base, files) {
  try { fs.writeFileSync(thirdCatalogCacheFile(), JSON.stringify({ base, fetchedAt: Date.now(), files }), 'utf8'); } catch (err) { }
}
async function thirdCatalogFiles(base, force) {
  if (!force && THIRD_FILES.has(base)) return THIRD_FILES.get(base);
  if (!force) {
    const cached = readThirdCatalogCache(base);
    if (cached) { THIRD_FILES.set(base, cached); return cached; }
  }
  const res = await fetchWithTimeout(base + '/assets.json', {
    headers: { 'User-Agent': 'mcpackviewer/' + app.getVersion() }
  }, 20000);
  if (!res.ok) throw new Error('catalog ' + res.status);
  const j = await res.json();
  const files = (j && j[1] && j[1].files) || [];
  THIRD_FILES.set(base, files);
  writeThirdCatalogCache(base, files);
  return files;
}

async function getThirdCatalog(base) {
  if (THIRD_CATALOG.has(base)) return THIRD_CATALOG.get(base);
  const files = await thirdCatalogFiles(base);
  const map = new Map();
  for (const f of files) {
    if (!f || !f.file) continue;
    if (!THIRD_VANILLA_CATEGORIES.has(f.category)) continue;
    map.set(normName(f.file.replace(/\.png$/i, '')), f);
  }
  THIRD_CATALOG.set(base, map);
  return map;
}

async function getThirdMobFiles(base) {
  if (THIRD_MOB_FILES.has(base)) return THIRD_MOB_FILES.get(base);
  const files = await thirdCatalogFiles(base);
  /* 只取原版生物分类：排除 MC Legends / Dungeons / 未使用条目 */
  const MOB_VANILLA_SUBCATS = new Set(['1. Passive', '2. Neutral', '3. Hostile', '4. Boss']);
  const out = files.filter(f => f && f.file && f.category === '15.$ Mobs' && MOB_VANILLA_SUBCATS.has(f.subcategory));
  THIRD_MOB_FILES.set(base, out);
  return out;
}

function mobLookupName(files, name) {
  const target = normName(name);
  if (!target) return null;
  const list = (files || []).map(f => ({ f, n: normName(f.file.replace(/\.(png|webp)$/i, '')) }));
  const preferred = {
    skeleton: 'skeleton right handed',
    piglin: 'piglin sword',
    villager: 'villager plains',
    'zombie villager': 'zombie villager adult plains',
    cat: 'tabby cat adult',
    guardian: 'guardian extended',
    parrot: 'parrot red'
  };
  if (preferred[target]) {
    const hit = list.find(x => x.n === preferred[target]);
    if (hit) return hit.f;
  }
  const exact = list.find(x => x.n === target);
  if (exact) return exact.f;
  for (const p of [target + ' adult', target + ' temperate', target + ' red', target + ' plains', target + ' oak']) {
    const hit = list.find(x => x.n === p);
    if (hit) return hit.f;
  }
  const prefix = list.filter(x => x.n.startsWith(target + ' '));
  if (prefix.length) return (prefix.find(x => / adult$/.test(x.n)) || prefix[0]).f;
  const contains = list.filter(x => (' ' + x.n + ' ').indexOf(' ' + target + ' ') >= 0);
  if (contains.length) return (contains.find(x => / adult$/.test(x.n)) || contains[0]).f;
  return null;
}

function thirdLookup(map, name) {
  const n = normName(name);
  if (!n) return null;
  if (map.has(n)) return map.get(n);
  const alts = [];
  let m = n.match(/^block of (.+)$/); if (m) alts.push(m[1] + ' block');
  m = n.match(/^(.+) wall head$/); if (m) alts.push(m[1] + ' head');
  m = n.match(/^(.+) candle cake$/); if (m) alts.push('cake');
  if (n === 'redstone comparator') alts.push('comparator');
  if (n === 'cocoa') alts.push('cocoa beans');
  if (n === 'bamboo shoot') alts.push('bamboo sapling');
  if (n === 'scute') alts.push('turtle scute');
  if (n === 'ice ball') alts.push('snowball');
  if (n === 'sign') alts.push('oak sign');
  if (n === 'leather cap') alts.push('leather helmet');
  if (n === 'leather tunic') alts.push('leather chestplate');
  if (n === 'leather pants') alts.push('leather leggings');
  if (n === 'turtle shell') alts.push('turtle helmet');
  for (const a of alts) if (map.has(a)) return map.get(a);
  return null;
}

async function downloadThirdFrom(base, ver, list, mobs) {
  const map = await getThirdCatalog(base);
  const mobFiles = await getThirdMobFiles(base);
  const dir = path.join(ICON_ROOT, ver);
  fs.mkdirSync(dir, { recursive: true });

  const targets = [];
  const seen = new Set();
  for (const it of (list || [])) {
    if (!it || !it.id || !it.name) continue;
    const f = thirdLookup(map, it.name);
    if (f && !seen.has(it.id)) { seen.add(it.id); targets.push({ id: it.id, f }); }
  }
  for (const m of (mobs || [])) {
    if (!m || !m.key || !m.name) continue;
    const id = 'mob:' + m.key;
    if (seen.has(id)) continue;
    const f = mobLookupName(mobFiles, m.name);
    if (f) { seen.add(id); targets.push({ id, f }); }
  }

  const st = { status: 'running', done: 0, total: targets.length };
  THIRD_STATE.set(ver, st);
  const ids = [];
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const i = cursor++;
      if (i >= targets.length) break;
      const { id, f } = targets[i];
      const ext = /\.webp$/i.test(f.file) ? '.webp' : '.png';
      const out = path.join(dir, iconKey(id) + ext);
      try {
        if (fs.existsSync(out) && fs.statSync(out).size > 0) { ids.push(id); st.done++; continue; }
      } catch (e) { }
      try {
        const p = [f.category, f.subcategory, f.file].map(encodeURIComponent).join('/');
        const url = base + '/images/' + p;
        let res = null, lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            res = await fetchWithTimeout(url, {
              headers: { 'User-Agent': 'mcpackviewer/' + app.getVersion() }
            }, 20000);
            if (res.ok) break;
            lastErr = new Error('http ' + res.status);
            res = null;
          } catch (e) { lastErr = e; }
          if (attempt < 2) await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
        }
        if (!res || !res.ok) throw lastErr || new Error('http ' + (res ? res.status : 'err'));
        const buf = Buffer.from(await res.arrayBuffer());
        if (ext === '.webp') fs.writeFileSync(out, buf);
        else {
          const img = nativeImage.createFromBuffer(buf);
          if (img.isEmpty()) throw new Error('decode');
          fs.writeFileSync(out, img.resize({ width: 128, height: 128, quality: 'best' }).toPNG());
        }
        ids.push(id);
      } catch (e) { }
      st.done++;
      if (st.done % 20 === 0) await new Promise(r => setImmediate(r));
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  const meta = {
    fmt: 9, rev: 1, source: 'third', ver,
    count: ids.length, total: targets.length,
    ids, generatedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(dir, ICON_INDEX), JSON.stringify(meta, null, 1));
  st.status = 'done';
  st.count = ids.length;
  return { ok: true, count: ids.length, total: targets.length, matched: targets.length, base };
}

/* 先试自定义镜像，再试红河素材站；全部失败才抛错。 */
async function downloadThird(ver, list, mobs) {
  let lastErr = null;
  for (const base of thirdBases()) {
    try {
      return await downloadThirdFrom(base, ver, list, mobs);
    } catch (err) {
      lastErr = err;
      THIRD_STATE.set(ver, { status: 'error', done: 0, total: 0, base, message: String((err && err.message) || err) });
    }
  }
  throw lastErr || new Error('no icon source');
}

function loadDefaultIconItems() {
  const code = fs.readFileSync(path.join(__dirname, 'app', 'data.js'), 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(code, ctx, { timeout: 120000 });
  const MC = ctx.window.MC;
  const vers = (MC && MC.meta && MC.meta.versions) || [];
  if (!vers.length) throw new Error('data.js: empty versions');
  const vi = vers.length - 1;
  const list = [];
  const mobs = [];
  const seenMob = new Set();
  for (const it of (MC.items || [])) {
    let rec = null;
    for (const r of (it[2] || [])) {
      if (r[0] <= vi && vi <= r[1]) { rec = r; break; }
    }
    const name = rec && rec[3];
    if (!name) continue;
    list.push({ id: it[0], name });
    if (!/_spawn_egg$/.test(it[0])) continue;
    const key = it[0].replace(/_spawn_egg$/, '');
    const en = String(name).replace(/ Spawn Egg$/, '');
    if (!en || seenMob.has(key)) continue;
    seenMob.add(key);
    mobs.push({ key, name: en });
  }
  return { ver: vers[vi].v, list, mobs };
}

function iconDownloadHtml() {
  return '<!doctype html><html><head><meta charset="utf-8"><style>'
    + 'html,body{margin:0;height:100%;background:#17181c;color:#e8e8ea;font:14px/1.6 "Microsoft YaHei UI","Segoe UI",sans-serif;overflow:hidden}'
    + '.box{padding:22px 26px}h1{font-size:17px;margin:0 0 12px;font-weight:600}'
    + '#msg{margin:0 0 14px;color:#c9c9cf}.bar{height:8px;border-radius:4px;background:#2c2d33;overflow:hidden}'
    + '#fill{height:100%;width:0;background:#4f8cff;transition:width .2s}'
    + '#count{margin:8px 0 0;color:#8f909a;font-size:12px}'
    + '</style></head><body><div class="box"><h1>正在下载原版图标资源</h1>'
    + '<p id="msg">正在连接图标源…</p>'
    + '<div class="bar"><div id="fill"></div></div><p id="count"></p></div>'
    + '<script>function setProgress(done,total,msg){'
    + 'var p=total?Math.round(100*done/total):0;'
    + 'document.getElementById("fill").style.width=p+"%";'
    + 'document.getElementById("count").textContent=total?(done+" / "+total+"  ("+p+"%)"):"";'
    + 'if(msg)document.getElementById("msg").textContent=msg;}'
    + '</script></body></html>';
}

async function runIconDownloadMode() {
  let win = null;
  try {
    win = new BrowserWindow({
      width: 520, height: 230, frame: false, resizable: false, show: false,
      backgroundColor: '#17181c', skipTaskbar: false,
      webPreferences: { sandbox: true }
    });
    win.setMenuBarVisibility(false);
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(iconDownloadHtml()));
    win.show();

    const { ver, list, mobs } = loadDefaultIconItems();
    const timer = setInterval(() => {
      const st = THIRD_STATE.get(ver);
      if (!st || st.status !== 'running') return;
      win.webContents.executeJavaScript(
        'setProgress(' + (st.done || 0) + ',' + (st.total || 0) + ',"正在下载原版图标资源…")'
      ).catch(() => { });
    }, 300);

    let code = 1;
    try {
      const r = await downloadThird(ver, list, mobs);
      const total = r.matched || r.total || 0;
      const count = r.count || 0;
      if (count > 0 && total > 0) {
        writeSettings({ ...readSettings(), iconSource: 'third' });
        code = 0;
        await win.webContents.executeJavaScript(
          'setProgress(' + count + ',' + total + ',"下载完成，共 ' + count + ' 个原版图标")'
        ).catch(() => { });
      } else {
        try { fs.unlinkSync(path.join(ICON_ROOT, ver, ICON_INDEX)); } catch (e) { }
        await win.webContents.executeJavaScript(
          'setProgress(' + count + ',' + total + ',"下载未完成，软件会回退到本机 jar 生成")'
        ).catch(() => { });
      }
    } catch (err) {
      try { fs.unlinkSync(path.join(ICON_ROOT, ver, ICON_INDEX)); } catch (e) { }
      await win.webContents.executeJavaScript(
        'setProgress(0,0,"下载失败，软件会回退到本机 jar 生成")'
      ).catch(() => { });
    }
    clearInterval(timer);
    await new Promise(r => setTimeout(r, 900));
    app.exit(code);
  } catch (err) {
    if (win) { try { win.destroy(); } catch (e) { } }
    app.exit(1);
  }
}

ipcMain.handle('getIconSource', () => readSettings().iconSource || 'jar');
ipcMain.handle('setIconSource', (e, src) => {
  if (src !== 'third' && src !== 'jar') return { ok: false, reason: 'bad-source' };
  writeSettings({ ...readSettings(), iconSource: src });
  return { ok: true, source: src };
});
ipcMain.handle('thirdStatus', (e, ver) => THIRD_STATE.get(ver) || { status: 'idle', done: 0, total: 0 });
ipcMain.handle('thirdIcons', async (e, ver, list, mobs) => {
  if (!ver || !/^[0-9A-Za-z._-]+$/.test(ver)) return { ok: false, reason: 'bad-ver' };
  if (!Array.isArray(list)) return { ok: false, reason: 'bad-list' };
  if (readSettings().offline) return { ok: false, reason: 'offline' };
  try {
    return await downloadThird(ver, list, Array.isArray(mobs) ? mobs : []);
  } catch (err) {
    const st = THIRD_STATE.get(ver);
    if (st) st.status = 'error';
    return { ok: false, reason: 'error', message: String((err && err.message) || err) };
  }
});

/* ---------------- 当前材质包监听：文件一变就通知界面软刷新 ---------------- */
let packWatch = null;
function stopPackWatch() {
  if (packWatch) { try { packWatch.close(); } catch (err) { } packWatch = null; }
}
ipcMain.handle('watchPack', async (e, payload) => {
  stopPackWatch();
  const p = payload || {};
  if (!p.path) return { ok: false, reason: 'no-path' };
  const wc = e.sender;
  const notify = () => { if (wc && !wc.isDestroyed()) wc.send('pack-changed'); };
  try {
    if (p.kind === 'dir') {
      let timer = 0;
      const w = fs.watch(p.path, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(notify, 450);
      });
      packWatch = { close: () => { clearTimeout(timer); w.close(); } };
    } else {
      let last = 0;
      try { last = fs.statSync(p.path).mtimeMs; } catch (err) { }
      const timer = setInterval(() => {
        try {
          const s = fs.statSync(p.path);
          if (s.mtimeMs !== last) { last = s.mtimeMs; notify(); }
        } catch (err) { }
      }, 1000);
      packWatch = { close: () => clearInterval(timer) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});
ipcMain.handle('unwatchPack', () => { stopPackWatch(); return { ok: true }; });
app.on('before-quit', stopPackWatch);

/* ---------------- 图标磁盘缓存 ---------------- */
ipcMain.handle('iconCacheStatus', async (e, ver, source) => {
  try {
    if (!jarIndex) buildIndex();
    const src = source || readSettings().iconSource || 'jar';
    const idx = JSON.parse(fs.readFileSync(path.join(ICON_ROOT, ver, ICON_INDEX), 'utf8'));
    const jar = jarIndex && jarIndex[ver];
    const st = jar ? fs.statSync(jar) : null;
    const common = !!(idx && idx.count > 0 && Array.isArray(idx.ids) && idx.ids.length > 0);
    const sameJar = !!(st && idx.jarSize === st.size
      && Math.abs((Number(idx.jarMtimeMs) || 0) - st.mtimeMs) < 5);
    const ready = src === 'third'
      ? !!(common && idx.fmt === 9 && idx.source === 'third')
      : !!(common && idx.fmt === 8 && idx.rev === 3 && idx.source !== 'third' && sameJar);
    return { ready, source: src, count: idx.count || 0, total: idx.total || 0, ids: Array.isArray(idx.ids) ? idx.ids : [], cached: ready };
  } catch (err) {
    return { ready: false, count: 0, total: 0, ids: [] };
  }
});


ipcMain.handle('hasJar', async (e, ver) => {
  try {
    if (!jarIndex) buildIndex();
    return !!(ver && jarIndex && jarIndex[ver]);
  } catch (err) { return false; }
});

ipcMain.handle('saveIcons', async (e, ver, batch, final, count, total, ids) => {
  if (!ver || !/^[0-9A-Za-z._-]+$/.test(ver)) return { ok: false, reason: 'bad-ver' };
  const dir = path.join(ICON_ROOT, ver);
  try {
    fs.mkdirSync(dir, { recursive: true });
    let written = 0;
    for (const it of (batch || [])) {
      if (!it || !it.id || typeof it.data !== 'string') continue;
      const comma = it.data.indexOf(',');
      if (comma < 0) continue;
      const buf = Buffer.from(it.data.slice(comma + 1), 'base64');
      if (!buf.length) continue;
      fs.writeFileSync(path.join(dir, iconKey(it.id) + '.png'), buf);
      written++;
    }
    if (final) {
      const jar = jarIndex && jarIndex[ver];
      let st = null;
      try { st = jar ? fs.statSync(jar) : null; } catch (err) { }
      const meta = {
        fmt: 8,
        rev: 3,
        source: 'jar',
        ver,
        jarSize: st ? st.size : 0,
        jarMtimeMs: st ? Math.round(st.mtimeMs) : 0,
        count: Number(count) || 0,
        total: Number(total) || 0,
        ids: Array.isArray(ids) ? ids : [],
        generatedAt: new Date().toISOString()
      };
      fs.writeFileSync(path.join(dir, ICON_INDEX), JSON.stringify(meta, null, 1));
    }
    return { ok: true, written };
  } catch (err) {
    return { ok: false, reason: 'error', message: String((err && err.message) || err) };
  }
});

ipcMain.handle('openJarDir', async (e, ver) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = await pickJar(ver);
  if (!jar) return { ok: false, reason: jar === null ? 'no-jar' : 'cancelled' };
  const dir = extractDirFor(ver, jar);
  try {
    if (!fs.existsSync(dir)) return { ok: false, reason: 'not-extracted', dir, jar };
    const err = await shell.openPath(dir);
    return err ? { ok: false, reason: err, dir, jar } : { ok: true, dir, jar };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err), dir, jar };
  }
});

/* ---------------- 目录 / 导出 / 诊断 ---------------- */
function dirStats(dir, limit = 300000) {
  let files = 0, bytes = 0;
  const walk = d => {
    let items = [];
    try { items = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      if (files >= limit) return;
      const full = path.join(d, it.name);
      try {
        if (it.isDirectory()) walk(full);
        else { const st = fs.statSync(full); files++; bytes += st.size; }
      } catch (e) { }
    }
  };
  walk(dir);
  return { files, bytes };
}

ipcMain.handle('openDir', async (e, kind) => {
  let dir = '';
  try {
    if (kind === 'game') {
      if (!gameDir) await ensureDir();
      if (!gameDir) return { ok: false, reason: 'no-game' };
      if (!fs.existsSync(gameDir)) return { ok: false, reason: 'game-missing', path: gameDir };
      dir = gameDir;
    } else if (kind === 'extract') {
      dir = EXTRACT_ROOT;
      fs.mkdirSync(dir, { recursive: true });
    } else if (kind === 'icons') {
      dir = ICON_ROOT;
      fs.mkdirSync(dir, { recursive: true });
    } else if (kind === 'packs') {
      if (!gameDir) await ensureDir();
      if (!gameDir) return { ok: false, reason: 'no-game' };
      const gds = gameDirs.length ? gameDirs : [gameDir];
      const cands = [];
      for (const gd of gds) {
        cands.push(path.join(gd, 'resourcepacks'));
        try {
          const vdir = path.join(gd, 'versions');
          for (const d of fs.readdirSync(vdir, { withFileTypes: true })) {
            if (d.isDirectory()) cands.push(path.join(vdir, d.name, 'resourcepacks'));
          }
        } catch (err) { }
      }
      const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } };
      const hasItem = d => { try { return isDir(d) && fs.readdirSync(d).length > 0; } catch (e) { return false; } };
      /* 优先打开真正有资源包的那个目录，避免打开空的 resourcepacks */
      dir = cands.find(hasItem) || cands.find(isDir) || '';
      if (!dir) {
        try { fs.mkdirSync(cands[0], { recursive: true }); dir = cands[0]; }
        catch (err) { return { ok: false, reason: 'no-packs' }; }
      }
    } else if (kind === 'user') {
      dir = USER;
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!dir) return { ok: false, reason: 'unknown' };
    const err = await shell.openPath(dir);
    return err ? { ok: false, reason: err, path: dir } : { ok: true, path: dir };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err), path: dir };
  }
});

ipcMain.handle('openPackLocation', async (e, packPath, kind) => {
  if (!packPath) return { ok: false, reason: 'no-pack' };
  try {
    const isDir = kind === 'dir' || (() => { try { return fs.statSync(packPath).isDirectory(); } catch (err) { return false; } })();
    if (isDir) {
      const err = await shell.openPath(packPath);
      return err ? { ok: false, reason: err, path: packPath } : { ok: true, path: packPath, kind: 'dir' };
    }
    shell.showItemInFolder(packPath);
    return { ok: true, path: packPath, kind: 'archive' };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err), path: packPath };
  }
});

ipcMain.handle('packList', async (e, fmt, ver, fresh) => {
  if (fresh) PLIST = null;
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const all = listPackEntries();
  const n = Number(fmt);
  const v = String(ver || '');
  const allowed = new Set(((jarIndexAll && jarIndexAll[v]) || []).map(x => path.basename(x.versionDir)));
  return {
    ok: true,
    packs: all.filter(p => {
      if (p.scope === 'version') {
        const okVer = allowed.size ? allowed.has(p.version) : (v ? String(p.version).startsWith(v) : true);
        if (!okVer) return false;
      }
      return !(Number.isFinite(n) && n > 0) || packSupports(p, n);
    })
  };
});

ipcMain.handle('packHas', async (e, packPath, kind, rels) => {
  if (!packPath || !Array.isArray(rels)) return { ok: false };
  const set = packNames(packPath, kind === 'dir' ? 'dir' : 'archive');
  for (const rel of rels) {
    if (typeof rel === 'string' && set.has('assets/minecraft/' + rel)) return { ok: true, rel };
  }
  return { ok: true, rel: '' };
});

/* 判断资源包里的文件是否真的改过：与当前版本 client jar 的同名条目逐字节比较。
   注意资源包是整份复制出来的，仅“存在”不能算替换。 */
ipcMain.handle('packDiff', async (e, packPath, kind, ver, rels) => {
  if (!packPath || !Array.isArray(rels)) return { ok: false, changed: [] };
  if (!jarIndex) buildIndex();
  const jar = jarIndex && jarIndex[ver];
  if (!jar) return { ok: false, reason: 'no-jar', changed: [] };
  let jarBuf;
  try { jarBuf = readJar(jar); } catch (err) { return { ok: false, reason: 'read-jar', changed: [] }; }
  const changed = [];
  for (const rel of rels) {
    if (typeof rel !== 'string' || !rel) continue;
    const pe = packEntry(packPath, kind === 'dir' ? 'dir' : 'archive', rel);
    if (!pe) continue;
    let pb;
    try { pb = Buffer.isBuffer(pe) ? pe : fs.readFileSync(pe); } catch (err) { continue; }
    const vb = findEntry(jarBuf, 'assets/minecraft/' + rel);
    if (!vb) { changed.push(rel); continue; }
    if (!pb.equals(vb)) changed.push(rel);
  }
  return { ok: true, changed };
});

async function buildDiag() {
  try {
    if (!gameDir) await ensureDir();
    if (!jarIndex) buildIndex();
    const jars = [];
    for (const v of Object.keys(jarIndex || {})) {
      try { const st = fs.statSync(jarIndex[v]); jars.push({ ver: v, size: st.size }); } catch (e) { }
    }
    jars.sort((a, b) => b.size - a.size);
    const ex = dirStats(EXTRACT_ROOT);
    const ic = [];
    try {
      for (const d of fs.readdirSync(ICON_ROOT, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        let idx = null;
        try { idx = JSON.parse(fs.readFileSync(path.join(ICON_ROOT, d.name, ICON_INDEX), 'utf8')); } catch (e) { }
        ic.push({ ver: d.name, count: (idx && idx.count) || 0, source: (idx && idx.source) || '', files: dirStats(path.join(ICON_ROOT, d.name)).files });
      }
    } catch (e) { }
    const packs = listPackEntries();
    const pi = packIndex || null;
    const portDir = path.dirname(process.execPath);
    return {
      ok: true,
      app: { version: app.getVersion(), userData: USER, portable: USER.toLowerCase().indexOf(portDir.toLowerCase()) === 0, settings: publicSettings() },
      game: { dir: gameDir || '', dirs: gameDirs.slice(), versions: Object.keys(jarIndex || {}).length, jars: jars.slice(0, 12), extractRoot: EXTRACT_ROOT, extract: ex },
      icons: { root: ICON_ROOT, list: ic },
      packs: { count: packs.length, indexed: pi ? pi.packs.length : 0, gen: pi ? pi.gen : '' }
    };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
}
ipcMain.handle('diag', async () => buildDiag());
ipcMain.handle('diagExport', async (e) => {
  if (!isAppSender(e)) return { ok: false, reason: 'forbidden' };
  const d = await buildDiag();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const r = await dialog.showSaveDialog({
    title: '导出诊断信息',
    defaultPath: path.join(app.getPath('desktop'), 'PackViewer-diag-' + stamp + '.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
  try {
    fs.writeFileSync(r.filePath, JSON.stringify(d, null, 2), 'utf8');
    return { ok: true, path: r.filePath };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* ---------------- 自动更新：清单由发布方的 update.json 提供，地址可配置 ---------------- */
let UPDATE_INFO = null;
function verParts(v) {
  const m = String(v || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : [0, 0, 0];
}
function verNewer(a, b) {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
ipcMain.handle('updateCheck', async (e, opts) => {
  if (!isAppSender(e)) return { ok: false, reason: 'forbidden' };
  const s = readSettings();
  const feed = String((opts && opts.feed) || (s.updateFeed == null ? DEFAULT_UPDATE_FEED : s.updateFeed)).trim();
  if (!feed) return { ok: false, reason: 'no-feed' };
  if (!/^https?:\/\//i.test(feed)) return { ok: false, reason: 'bad-feed' };
  try {
    const res = await fetchWithTimeout(feed, {
      headers: { 'User-Agent': 'mcpackviewer/' + app.getVersion(), 'Cache-Control': 'no-cache' }
    }, 12000);
    if (!res.ok) return { ok: false, reason: 'http', status: res.status };
    const j = await res.json();
    const version = String((j && j.version) || '').trim();
    const url = String((j && j.url) || '').trim();
    if (!version || !/^https?:\/\//i.test(url)) return { ok: false, reason: 'bad-manifest' };
    UPDATE_INFO = {
      version, url,
      notes: String((j && j.notes) || ''),
      sha256: String((j && j.sha256) || '').trim().toLowerCase()
    };
    return {
      ok: true, current: app.getVersion(), latest: version,
      newer: verNewer(version, app.getVersion()),
      notes: UPDATE_INFO.notes, sha256: UPDATE_INFO.sha256
    };
  } catch (err) {
    return { ok: false, reason: 'network', message: String((err && err.message) || err) };
  }
});
ipcMain.handle('updateDownload', async (e) => {
  if (!isAppSender(e)) return { ok: false, reason: 'forbidden' };
  if (!UPDATE_INFO) return { ok: false, reason: 'not-checked' };
  try {
    const res = await fetchWithTimeout(UPDATE_INFO.url, {
      headers: { 'User-Agent': 'mcpackviewer/' + app.getVersion() }
    }, 600000);
    if (!res.ok) return { ok: false, reason: 'http', status: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    if (UPDATE_INFO.sha256) {
      const h = crypto.createHash('sha256').update(buf).digest('hex');
      if (h !== UPDATE_INFO.sha256) return { ok: false, reason: 'hash-mismatch' };
    }
    const dir = path.join(USER, 'update');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'setup-' + UPDATE_INFO.version + '.exe');
    fs.writeFileSync(out, buf);
    return { ok: true, path: out, size: buf.length };
  } catch (err) {
    return { ok: false, reason: 'network', message: String((err && err.message) || err) };
  }
});
ipcMain.handle('updateRun', async (e) => {
  if (!isAppSender(e)) return { ok: false, reason: 'forbidden' };
  if (!UPDATE_INFO) return { ok: false, reason: 'not-checked' };
  const out = path.join(USER, 'update', 'setup-' + UPDATE_INFO.version + '.exe');
  try {
    if (!fs.existsSync(out)) return { ok: false, reason: 'no-file' };
    spawn(out, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => { try { app.quit(); } catch (err) { } }, 800);
    return { ok: true, path: out };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

ipcMain.handle('clearCache', async (e, kind) => {
  try {
    if (kind === 'icons') { fs.rmSync(ICON_ROOT, { recursive: true, force: true }); return { ok: true }; }
    if (kind === 'extract') { fs.rmSync(EXTRACT_ROOT, { recursive: true, force: true }); return { ok: true }; }
    if (kind === 'packlist') { PLIST = null; return { ok: true }; }
    return { ok: false, reason: 'unknown' };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* 只清某个版本的图标缓存，用于“补全图标”重新生成 */
ipcMain.handle('clearIconCache', async (e, ver) => {
  if (!ver || !/^[0-9A-Za-z._-]+$/.test(ver)) return { ok: false, reason: 'bad-ver' };
  try {
    fs.rmSync(path.join(ICON_ROOT, ver), { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* 刷新按钮：丢掉资源包列表、包内文件名、pack.mcmeta、zip 内容和覆盖索引缓存 */
ipcMain.handle('refreshPacks', async () => {
  PLIST = null;
  PLIST_AT = 0;
  PACK_NAMES.clear();
  PACK_META_CACHE.clear();
  jarCache.clear();
  packIndex = null;
  return { ok: true };
});

/* 图标缺口：返回当前版本还没有缓存图标的物品 id（只查文件，不联网） */
ipcMain.handle('iconGaps', (e, ver, ids) => {
  const dir = path.join(ICON_ROOT, String(ver));
  const out = [];
  for (const id of (ids || [])) {
    try {
      const st = fs.statSync(path.join(dir, iconKey(id) + '.png'));
      if (!st.size) out.push(id);
    } catch (err) { out.push(id); }
  }
  return out;
});

/* 模型存在性：按 jar 中央目录判断，避免再读模型内容 */
const ENTRY_CACHE = new WeakMap();
function entrySet(buf) {
  let set = ENTRY_CACHE.get(buf);
  if (set) return set;
  set = new Set();
  try {
    const n = buf.length;
    let eo = -1;
    for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (buf.readUInt32LE(i) === EOCD) { eo = i; break; }
    if (eo < 0) return set;
    const count = buf.readUInt16LE(eo + 10);
    let p = buf.readUInt32LE(eo + 16);
    for (let k = 0; k < count; k++) {
      if (buf.readUInt32LE(p) !== CDFH) break;
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const cmtLen = buf.readUInt16LE(p + 32);
      set.add(buf.toString('utf8', p + 46, p + 46 + nameLen).toLowerCase());
      p += 46 + nameLen + extraLen + cmtLen;
    }
  } catch (err) { }
  ENTRY_CACHE.set(buf, set);
  return set;
}

ipcMain.handle('modelPresence', (e, ver, ids) => {
  if (!jarIndex) buildIndex();
  const jar = jarIndex && jarIndex[ver];
  let set = null;
  try { set = jar ? entrySet(readJar(jar)) : null; } catch (err) { set = null; }
  const out = {};
  for (const id of (ids || [])) {
    const key = String(id).toLowerCase();
    out[id] = !!(set && (
      set.has('assets/minecraft/blockstates/' + key + '.json') ||
      set.has('assets/minecraft/items/' + key + '.json') ||
      set.has('assets/minecraft/models/item/' + key + '.json') ||
      set.has('assets/minecraft/models/block/' + key + '.json')
    ));
  }
  return out;
});

/* 单物品导出：把当前显示的相关文件从 jar 里取出来，打成一个 zip */
ipcMain.handle('exportItem', async (e, payload) => {
  try {
    const p = payload || {};
    const rels = [...new Set((p.rels || []).filter(r => typeof r === 'string' && r && r.indexOf('..') < 0))];
    if (!jarIndex) buildIndex();
    const jar = jarIndex && jarIndex[p.ver];
    const buf = jar ? readJar(jar) : null;
    const r = await dialog.showSaveDialog({
      title: '导出这个物品的相关文件',
      defaultPath: path.join(app.getPath('downloads'), (p.id || 'item') + '-' + p.ver + '.zip'),
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false, reason: 'cancel' };
    const os = require('os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcv-export-'));
    const stage = path.join(tmp, 'export');
    fs.mkdirSync(stage, { recursive: true });
    let n = 0;
    const missing = [];
    for (const rel of rels) {
      let data = buf ? findEntry(buf, 'assets/minecraft/' + rel) : null;
      /* 盔甲纹饰：1.21.x 只有共用遮罩，没有 *_trim_<材质>.png。
         Blockbench 不认纹饰调色板，导出时为按材质路径补一份遮罩别名，
         让导出的模型自带可加载的贴图。 */
      if (!data) {
        const fallback = String(rel).replace(
          /^textures\/trims\/items\/(helmet|chestplate|leggings|boots)_trim_[^/]+\.png$/i,
          'textures/trims/items/$1_trim.png'
        );
        if (fallback !== rel) data = buf ? findEntry(buf, 'assets/minecraft/' + fallback) : null;
      }
      if (!data) { missing.push(rel); continue; }
      const out = path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
      n++;
    }
    /* Blockbench 不会按纹饰材料找共用遮罩：导出时读取已导出的
       *_trim.json，把其中引用的 trims/items/*_trim_<材质> 路径补成
       同名遮罩副本，导出的 zip 直接打开模型就不会缺贴图。 */
    let aliases = 0;
    for (const rel of rels) {
      if (!/^models\/item\/.*_trim\.json$/i.test(rel)) continue;
      const src = path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      let model = null;
      try { model = JSON.parse(fs.readFileSync(src, 'utf8')); } catch (err) { continue; }
      for (const raw of Object.values(model.textures || {})) {
        const ref = String(raw).replace(/^minecraft:/, '');
        const m = ref.match(/^(trims\/items\/(helmet|chestplate|leggings|boots)_trim)_[^/]+$/i);
        if (!m) continue;
        const target = path.join(stage, 'assets', 'minecraft', 'textures', (ref + '.png').replace(/\//g, path.sep));
        if (fs.existsSync(target)) continue;
        const base = buf ? findEntry(buf, 'assets/minecraft/textures/' + m[1] + '.png') : null;
        if (!base) continue;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, base);
        aliases++;
      }
    }

    const lines = [
      '物品：' + (p.name || '') + '（' + (p.id || '') + '）',
      '中文名：' + (p.name || ''),
      '英文名：' + (p.en || ''),
      '类型：' + (p.type || ''),
      '版本：' + (p.ver || ''),
      '导出文件：' + n + ' 个' + (missing.length ? '，缺失 ' + missing.length + ' 个' : ''),
      'Blockbench 纹饰别名：' + aliases + ' 个',
      '说明：以下条目从该版本客户端 jar 里取出，路径相对 assets/minecraft/。',
      '',
      ...rels,
      ...(missing.length ? ['', '以下条目在本机 jar 里没有找到：', ...missing] : [])
    ];
    fs.writeFileSync(path.join(stage, '清单.txt'), lines.join('\r\n'), 'utf8');
    await zipDir(stage, r.filePath);
    fs.rmSync(tmp, { recursive: true, force: true });
    return { ok: true, path: r.filePath, count: n, missing: missing.length, aliases };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

function findBlockbenchExe() {
  const s = readSettings();
  const cands = [];
  if (s.blockbenchPath) cands.push(s.blockbenchPath);
  cands.push(
    'D:\\blockbench\\Blockbench.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Blockbench', 'Blockbench.exe'),
    'C:\\Program Files\\Blockbench\\Blockbench.exe',
    'C:\\Program Files (x86)\\Blockbench\\Blockbench.exe'
  );
  try {
    const lnk = path.join(app.getPath('desktop'), 'Blockbench.lnk');
    if (fs.existsSync(lnk)) {
      const t = shell.readShortcutLink(lnk);
      if (t && t.target) cands.push(t.target);
    }
  } catch (err) { }
  for (const p of cands) {
    try { if (p && fs.existsSync(p)) return p; } catch (err) { }
  }
  return null;
}

/* 把模型和它引用的贴图整理成一个临时资源包，再让 Blockbench 打开模型。
   Blockbench 会按模型文件的资源包根目录解析 textures/...，因此
   纹饰按材质路径补一份共用遮罩别名，打开后不会再缺图。 */
ipcMain.handle('pickBlockbench', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择 Blockbench.exe',
    properties: ['openFile'],
    filters: [{ name: 'Blockbench', extensions: ['exe'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'cancelled' };
  const p = r.filePaths[0];
  const s = readSettings();
  s.blockbenchPath = p;
  writeSettings(s);
  return { ok: true, path: p };
});

ipcMain.handle('blockbenchStatus', () => {
  const s = readSettings();
  const p = findBlockbenchExe();
  return { ok: true, found: !!p, path: p || null, scanned: !!s.blockbenchScanned };
});

ipcMain.handle('openInBlockbench', async (e, payload) => {
  try {
    const p = payload || {};
    const ver = String(p.ver || '');
    let rel = String(p.rel || '').replace(/^assets\/minecraft\//, '');
    if (!rel) return { ok: false, reason: 'bad-args' };
    const exe = findBlockbenchExe();
    if (!exe) return { ok: false, reason: 'no-blockbench' };
    if (!jarIndex) buildIndex();
    const jar = jarIndex && jarIndex[ver];
    const buf = jar ? readJar(jar) : null;
    const os = require('os');
    let directModel = '';
    if (p.packPath && p.packKind === 'dir') {
      const dm = path.join(p.packPath, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      try { if (fs.existsSync(dm)) directModel = dm; } catch (err) { }
    }
    // 直接使用“解包”目录，Blockbench 的导出默认路径也落在这里
    // 原版：解包/<版本>；资源包 zip：解包/_blockbench/<版本|pack>，避免覆盖原版缓存；目录包：直接打开包内文件
    /* 一律落在 解包/_blockbench 下：选了材质包就按包名分目录，
       绝不覆盖 解包/<版本> 里的原版缓存（原版预览和导入的包内容互不影响） */
    const packTag = p.packPath
      ? (String(path.basename(p.packPath)).replace(/\.[^.]+$/, '').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 40) || 'pack')
      : '';
    let stage;
    try {
      stage = path.join(EXTRACT_ROOT, '_blockbench', packTag ? (ver || 'pack') + '__' + packTag : (ver || 'pack'));
      fs.mkdirSync(stage, { recursive: true });
    } catch (err) {
      return { ok: false, reason: 'extract-root-unwritable: ' + String((err && err.message) || err) };
    }
    /* 来源标记：这个文件是从当前预览的材质包里取到的，还是回落到原版 jar */
    const inPack = (r) => !!(p.packPath && packEntry(p.packPath, p.packKind === 'dir' ? 'dir' : 'archive', r));
    let srcPack = false;
    const get = (r) => {
      if (p.packPath) {
        const got = packEntry(p.packPath, p.packKind === 'dir' ? 'dir' : 'archive', r);
        if (got) return Buffer.isBuffer(got) ? got : fs.readFileSync(got);
      }
      return buf ? findEntry(buf, 'assets/minecraft/' + r) : null;
    };
    const put = (r, data) => {
      const out = path.join(stage, 'assets', 'minecraft', r.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
      return out;
    };
    if (/\.png$/i.test(rel)) {
      // Blockbench 不能直接打开一张贴图；生成一个最小的 generated 模型包住它，
      // 打开后纹理面板里就有这张图，可直接绘制/保存。
      const texData = get(rel);
      if (!texData) return { ok: false, reason: 'no-texture' };
      srcPack = inPack(rel);
      const texRef = rel.replace(/^textures\//i, '').replace(/\.png$/i, '');
      const base = path.basename(rel, '.png').replace(/[^a-z0-9_]/gi, '_') || 'texture';
      const wrapperRel = 'models/item/_bbtex_' + base + '.json';
      put(rel, texData);
      put(wrapperRel, Buffer.from(JSON.stringify({
        parent: 'minecraft:item/generated',
        textures: { layer0: 'minecraft:' + texRef }
      }), 'utf8'));
      rel = wrapperRel;
      directModel = '';
    }
    if (!/^models\/item\/_bbtex_/.test(rel)) srcPack = inPack(rel);
    let modelData = /^models\/item\/_bbtex_/.test(rel)
      ? fs.readFileSync(path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep)))
      : get(rel);
    if (!modelData) return { ok: false, reason: 'no-model' };
    put(rel, modelData);
    const queue = [rel];
    const seen = new Set();
    const textures = new Set();
    while (queue.length) {
      const mr = queue.shift();
      if (seen.has(mr)) continue;
      seen.add(mr);
      const data = mr === rel ? modelData : get(mr);
      if (!data) continue;
      let model = null;
      try { model = JSON.parse(data.toString('utf8')); } catch (err) { continue; }
      for (const raw of Object.values(model.textures || {})) {
        let ref = String(raw).replace(/^minecraft:/, '');
        if (!/\.png$/i.test(ref)) ref += '.png';
        textures.add(ref);
      }
      if (model.parent) {
        const parent = String(model.parent).replace(/^minecraft:/, '');
        const pr = 'models/' + parent.replace(/^models\//, '') + '.json';
        const pd = get(pr);
        if (pd) { put(pr, pd); queue.push(pr); }
      }
    }
    for (const ref of textures) {
      let data = get('textures/' + ref);
      if (!data) {
        const fb = ref.replace(
          /^trims\/items\/(helmet|chestplate|leggings|boots)_trim_[^/]+\.png$/i,
          'trims/items/$1_trim.png'
        );
        if (fb !== ref) data = get('textures/' + fb);
      }
      if (data) put('textures/' + ref, data);
    }
    const modelPath = directModel || path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
    let wasRunning = false;
    try {
      const t = await execFileP('tasklist.exe', ['/FI', 'IMAGENAME eq Blockbench.exe', '/NH'], { windowsHide: true });
      wasRunning = /Blockbench\.exe/i.test(String(t.stdout || ''));
    } catch (err) { }
    if (!wasRunning) {
      const blank = spawn(exe, [], { detached: true, stdio: 'ignore' });
      blank.unref();
      await new Promise(r => setTimeout(r, 2500));
    }
    const child = spawn(exe, [modelPath], { detached: true, stdio: 'ignore' });
    child.unref();
    return { ok: true, exe, model: modelPath, path: directModel ? path.dirname(directModel) : stage, wasRunning,
      source: srcPack ? 'pack' : 'jar', packName: p.packPath ? path.basename(p.packPath) : '' };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* ---- 用 Photoshop 打开贴图 ----
   每台机器的 PS 版本、安装盘、目录名都不一样（还有不少绿色版），所以按
   设置里记过的路径 → 注册表 / 开始菜单快捷方式 / 正在运行的进程 → 常见目录扫描
   依次查找；都落空时让用户指一次 Photoshop.exe，指过就记进设置。
   资源包是目录时贴图就是磁盘上的真实文件，直接打开（改完即生效）；
   压缩包资源包与原版贴图则取出来复制到 解包/_ps 下再打开。 */
const PS_PROBE = String.raw`
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
$out = New-Object System.Collections.Generic.List[string]
$keys = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Photoshop.exe','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Photoshop.exe','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Photoshop.exe')
foreach ($k in $keys) { try { $v = (Get-ItemProperty -Path $k -ErrorAction Stop).'(default)'; if ($v) { [void]$out.Add([string]$v) } } catch { } }
try { Get-ChildItem 'HKLM:\SOFTWARE\Adobe\Photoshop' -ErrorAction Stop | ForEach-Object { try { $a = (Get-ItemProperty $_.PSPath).ApplicationPath; if ($a) { $x = Join-Path $a 'Photoshop.exe'; if (Test-Path $x) { [void]$out.Add($x) } } } catch { } } } catch { }
try { Get-Process -Name 'Photoshop*' -ErrorAction Stop | ForEach-Object { try { if ($_.Path) { [void]$out.Add($_.Path) } } catch { } } } catch { }
$sh = $null
try { $sh = New-Object -ComObject WScript.Shell } catch { }
if ($sh) {
  $dirs = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs","$env:APPDATA\Microsoft\Windows\Start Menu\Programs")
  foreach ($d in $dirs) { try { Get-ChildItem -Path $d -Recurse -Filter '*Photoshop*.lnk' -ErrorAction SilentlyContinue | ForEach-Object { try { $t = $sh.CreateShortcut($_.FullName).TargetPath; if ($t) { [void]$out.Add($t) } } catch { } } } catch { } }
}
$unins = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*')
foreach ($r in $unins) {
  try {
    Get-ItemProperty $r -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Photoshop*' } | ForEach-Object {
      $ic = [string]$_.DisplayIcon
      if ($ic) { $p = ($ic -replace ',\s*-?\d+$','').Trim().Trim('"'); if ($p -like '*.exe') { [void]$out.Add($p) } }
      $il = [string]$_.InstallLocation
      if ($il) { $x = Join-Path $il 'Photoshop.exe'; if (Test-Path $x) { [void]$out.Add($x) } }
    }
  } catch { }
}
$out | Select-Object -Unique
`;
function psYear(p) {
  const m = String(p).match(/(20[0-9]{2})/);
  return m ? Number(m[1]) : 0;
}
/* 名字判断：真正的入口是 Photoshop.exe；别的像 PhotoshopPrefsManager.exe 这种
   组件 exe 不能当成 PS 本体（盗版整合包里这种小工具特别多）。 */
function psExeRank(p) {
  const base = path.basename(String(p)).toLowerCase();
  if (base === 'photoshop.exe') return 0;
  if (/^photoshop.*\.exe$/.test(base) && !/prefs|manager|helper|crash|update|uninstall|install|node|host|service|widget|log/i.test(base)) return 1;
  return 9;
}
function psFilter(list) {
  const seen = new Set();
  const out = [];
  for (const raw of list || []) {
    const p = String(raw || '').trim().replace(/^"+|"+$/g, '');
    if (!p || !/\.exe$/i.test(p) || !/photoshop/i.test(p)) continue;
    if (psExeRank(p) >= 9) continue;
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    try { if (!fs.existsSync(p)) continue; } catch (err) { continue; }
    out.push(p);
  }
  return out.sort((a, b) => psExeRank(a) - psExeRank(b) || psYear(b) - psYear(a) || b.length - a.length);
}
/* 注册表/快捷方式都没登记时（精简版、解压即用版），扫一遍常见目录。
   限深两层，且只跟名字里带 photoshop/adobe/软件 的目录，避免拖慢。 */
function psScanDirs() {
  const list = [];
  const read = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return []; } };
  const probe = (dir) => { const p = path.join(dir, 'Photoshop.exe'); try { if (fs.existsSync(p)) list.push(p); } catch (err) { } };
  const drives = [];
  for (const d of 'CDEFGHIJ') { try { if (fs.existsSync(d + ':\\')) drives.push(d + ':\\'); } catch (err) { } }
  for (const drv of drives) {
    for (const root of ['Program Files\\Adobe', 'Program Files (x86)\\Adobe', 'Adobe', 'Program Files', 'Program Files (x86)', '软件', 'soft']) {
      const dir = path.join(drv, root);
      for (const ent of read(dir)) {
        if (!ent.isDirectory()) continue;
        probe(path.join(dir, ent.name));
        if (!/photoshop|adobe/i.test(ent.name)) continue;
        for (const sub of read(path.join(dir, ent.name))) {
          if (sub.isDirectory()) probe(path.join(dir, ent.name, sub.name));
        }
      }
    }
    for (const ent of read(drv)) {
      if (!ent.isDirectory() || !/photoshop|adobe|软件|soft/i.test(ent.name)) continue;
      probe(path.join(drv, ent.name));
      for (const sub of read(path.join(drv, ent.name))) {
        if (sub.isDirectory()) probe(path.join(drv, ent.name, sub.name));
      }
    }
  }
  return list;
}
let psCache = null;
/* 最后一层兜底：所有盘限深找 Photoshop*.exe（跳过系统目录）。系统盘（有 \Windows 的盘）
   的常见安装位置已经在前两步查过，这里直接跳过，省得安装时干等；树很大，所以异步遍历、
   每 200 个条目让出事件循环，界面不会假死；超时即返回。 */
async function psDeepScan(budgetMs) {
  const t0 = Date.now();
  const hits = [];
  const seen = new Set();
  const skip = /^(windows|windowsapps|programdata|appdata|node_modules|\.git|system volume information|\$recycle\.bin|winsxs|driverstore|steamapps|windows\.old)$/i;
  const drives = [];
  for (const d of 'CDEFGHIJ') {
    try {
      if (!fs.existsSync(d + ':\\')) continue;
      if (fs.existsSync(d + ':\\Windows\\explorer.exe')) continue; // 系统盘交给前面的探测
      drives.push(d + ':\\');
    } catch (err) { }
  }
  let ticks = 0;
  const over = () => Date.now() - t0 > budgetMs || hits.length >= 6;
  const walk = async (dir, depth) => {
    if (over()) return;
    if (++ticks % 200 === 0) await new Promise(res => setImmediate(res));
    let ents = [];
    try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (err) { return; }
    for (const ent of ents) {
      if (over()) return;
      if (ent.isFile()) {
        if (psExeRank(ent.name) < 9) {
          const full = path.join(dir, ent.name);
          const k = full.toLowerCase();
          if (!seen.has(k)) { seen.add(k); hits.push(full); }
        }
      } else if (ent.isDirectory() && depth > 0 && !skip.test(ent.name)) {
        await walk(path.join(dir, ent.name), depth - 1);
      }
    }
  };
  for (const drv of drives) { await walk(drv, 4); if (over()) break; }
  return hits;
}
/* 设置里记过的 → 注册表/快捷方式/进程 → 常见目录；都没有时按需再做一次
   全盘限深扫描（deep=true：点按钮时、安装时；启动预热只做前两步，不拖慢开机）。 */
async function findPhotoshopExe(opts) {
  const deep = !!(opts && opts.deep);
  const budgetMs = Math.max(3000, Number((opts && opts.budgetMs) || 12000));
  const s = readSettings();
  const saved = String(s.photoshopPath || '');
  if (saved) { try { if (fs.existsSync(saved)) return saved; } catch (err) { } }
  if (psCache) { try { if (fs.existsSync(psCache)) return psCache; } catch (err) { psCache = null; } }
  let list = [];
  try {
    const r = await execFileP('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_PROBE], { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
    list = String((r && r.stdout) || '').split(/\r?\n/);
  } catch (err) { list = []; }
  let found = psFilter(list);
  if (!found.length) found = psFilter(psScanDirs());
  if (!found.length && deep) found = psFilter(await psDeepScan(budgetMs));
  const hit = found[0] || null;
  if (hit) {
    psCache = hit;
    try { s.photoshopPath = hit; writeSettings(s); } catch (err) { }
  }
  return hit;
}
/* 启动时后台预热一次：只查设置/注册表/常见目录（一两秒），找到就缓存。
   找不到时不再全盘深扫——等用户真正点「用 PS 编辑」时再限时深扫
   （openInPhotoshop 里 deep=true，12 秒预算），避免每次开机卡磁盘。 */
async function scanPhotoshopAtStartup() {
  try {
    const s = readSettings();
    const saved = String(s.photoshopPath || '');
    if (saved) { try { if (fs.existsSync(saved)) { psCache = saved; return; } } catch (err) { } }
    await findPhotoshopExe({ deep: false });
  } catch (err) { }
}
ipcMain.handle('pickPhotoshop', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择 Photoshop.exe',
    properties: ['openFile'],
    filters: [{ name: 'Photoshop', extensions: ['exe'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'cancelled' };
  const p = r.filePaths[0];
  const s = readSettings();
  s.photoshopPath = p;
  writeSettings(s);
  psCache = p;
  return { ok: true, path: p };
});
ipcMain.handle('pickExternalEditor', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择外部编辑器（任意图片程序）',
    properties: ['openFile'],
    filters: [{ name: '程序', extensions: ['exe'] }]
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'cancelled' };
  const s = readSettings();
  s.externalEditor = r.filePaths[0];
  writeSettings(s);
  return { ok: true, path: r.filePaths[0] };
});
ipcMain.handle('openInPhotoshop', async (e, payload) => {
  try {
    const q = payload || {};
    const ver = String(q.ver || '');
    const rel = String(q.rel || '').replace(/^assets\/minecraft\//, '');
    if (!rel || !/\.png$/i.test(rel)) return { ok: false, reason: 'bad-args' };
    const custom = String(readSettings().externalEditor || '').trim();
    const exe = (custom && fs.existsSync(custom)) ? custom : await findPhotoshopExe({ deep: true });
    if (!exe) return { ok: false, reason: 'no-photoshop' };
    /* 直接 spawn 一个文件参数；PS 已在运行时会交给现有窗口，不会开第二个。
       等 600ms 看有没有立刻报错（破解版被改坏、路径失效），好让界面提示。 */
    const launch = async (file) => {
      const child = spawn(exe, [file], { detached: true, stdio: 'ignore' });
      const failed = await new Promise(res => {
        let done = false;
        const finish = (v) => { if (!done) { done = true; res(v); } };
        child.on('error', err => finish(err));
        setTimeout(() => finish(null), 600);
      });
      try { child.unref(); } catch (err) { }
      return failed ? String((failed && failed.message) || failed) : '';
    };
    if (q.packPath && q.packKind === 'dir') {
      const f = path.join(q.packPath, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      try {
        if (fs.existsSync(f)) {
          const err = await launch(f);
          if (err) return { ok: false, reason: 'launch-failed: ' + err };
          return { ok: true, exe, editor: custom ? 'custom' : 'photoshop', file: f, copy: false };
        }
      } catch (err) { }
    }
    if (!jarIndex) buildIndex();
    const jar = jarIndex && jarIndex[ver];
    const buf = jar ? readJar(jar) : null;
    let data = null;
    if (q.packPath) {
      try {
        const got = packEntry(q.packPath, q.packKind === 'dir' ? 'dir' : 'archive', rel);
        if (got) data = Buffer.isBuffer(got) ? got : fs.readFileSync(got);
      } catch (err) { }
    }
    if (!data && buf) data = findEntry(buf, 'assets/minecraft/' + rel);
    if (!data) return { ok: false, reason: 'no-texture' };
    const stage = path.join(EXTRACT_ROOT, '_ps', ver || 'pack');
    const out = path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, data);
    } catch (err) {
      return { ok: false, reason: 'extract-root-unwritable: ' + String((err && err.message) || err) };
    }
    const err = await launch(out);
    if (err) return { ok: false, reason: 'launch-failed: ' + err };
    return { ok: true, exe, editor: custom ? 'custom' : 'photoshop', file: out, copy: true };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* 1.21.9（资源包格式 69）起，pack.mcmeta 用 min_format / max_format；
   旧版本仍使用 pack_format。单整数 max_format 表示该主版本下任意次版本，
   例如 26.3 的资源格式是 97.1，写 [97,0] 会把它排除。 */
const NEW_META_FMT = 69;
function packMeta(fmt, description) {
  const n = Number(fmt) || 15;
  const pack = { description: String(description || '由 简单的材质游览器 打包') };
  if (n >= NEW_META_FMT) {
    pack.min_format = n;
    pack.max_format = n;
  } else {
    pack.pack_format = n;
  }
  return { pack };
}
/* 读取选中版本客户端 jar 的 version.json，按实际资源包版本写 pack.mcmeta。
   1.20.1 的 pack_version.resource=15；26.3 的 resource_major=97、resource_minor=1。
   找不到 jar 时才回退到界面传入的静态格式。 */
function packVersionInfo(ver, fallbackFmt) {
  const jar = jarIndex && jarIndex[ver];
  if (jar) {
    try {
      const buf = readJar(jar);
      const entry = findEntry(buf, 'version.json');
      if (entry) {
        const v = JSON.parse(entry.toString('utf8'));
        const pv = (v && v.pack_version) || {};
        if (pv.resource_major != null || pv.resource_minor != null) {
          return { mode: 'modern', major: Number(pv.resource_major) || 0, minor: Number(pv.resource_minor) || 0, source: 'jar' };
        }
        if (pv.resource != null) {
          return { mode: 'legacy', format: Number(pv.resource) || 15, source: 'jar' };
        }
      }
    } catch (e) { }
  }
  const n = Number(fallbackFmt) || 15;
  return n >= NEW_META_FMT
    ? { mode: 'modern', major: n, minor: 0, source: 'fallback' }
    : { mode: 'legacy', format: n, source: 'fallback' };
}
function packMetaFor(ver, fallbackFmt, description) {
  const info = packVersionInfo(ver, fallbackFmt);
  const pack = { description: String(description || '由 简单的材质游览器 打包') };
  if (info.mode === 'modern') {
    const major = Math.max(0, info.major);
    const minor = Math.max(0, info.minor);
    pack.min_format = [major, minor];
    pack.max_format = [major, minor];
  } else {
    pack.pack_format = info.format;
  }
  return { pack, info };
}
function packFmtOf(meta) {
  const p = meta && meta.pack;
  if (!p) return 0;
  if (Array.isArray(p.min_format)) return Number(p.min_format[0]) || 0;
  if (typeof p.min_format === 'number') return p.min_format || 0;
  return Number(p.pack_format) || 0;
}
function fmtPair(v) {
  if (Array.isArray(v)) return [Number(v[0]) || 0, Number(v[1]) || 0];
  if (typeof v === 'number') return [v, 0];
  if (typeof v === 'string' && v.trim()) {
    const a = v.trim().split('.').map(Number);
    if (a.length) return [a[0] || 0, a[1] || 0];
  }
  return null;
}
function cmpPair(a, b) {
  return (a[0] - b[0]) || (a[1] - b[1]);
}
function packMetaMatchesVersion(meta, info) {
  const p = meta && meta.pack;
  if (!p) return false;
  if (info.mode === 'legacy') {
    return Number(p.pack_format) === Number(info.format);
  }
  const target = [info.major || 0, info.minor || 0];
  const min = fmtPair(p.min_format);
  const max = fmtPair(p.max_format);
  if (min || max) {
    const lo = min || max;
    let hi = max || min;
    /* 旧版只写 major 的包按同 major 兼容；新包写完整 major.minor。 */
    if (hi[1] === 0 && hi[0] === target[0] && target[1] > 0) hi = target.slice();
    return cmpPair(lo, target) <= 0 && cmpPair(target, hi) <= 0;
  }
  const majorOnly = Number(p.pack_format);
  return Number.isFinite(majorOnly) && majorOnly === target[0];
}
function readZipJson(file, rel) {
  try {
    const entry = findEntry(readJar(file), rel);
    return entry ? JSON.parse(entry.toString('utf8')) : null;
  } catch (e) { return null; }
}
function listInstallPacks(ver, fallbackFmt) {
  const info = packVersionInfo(ver, fallbackFmt);
  const out = [];
  try {
    if (!fs.existsSync(PACK_OUT)) return { info, packs: [] };
    for (const x of fs.readdirSync(PACK_OUT, { withFileTypes: true })) {
      if (!x.isFile() || !/\.zip$/i.test(x.name)) continue;
      const file = path.join(PACK_OUT, x.name);
      const meta = readZipJson(file, 'pack.mcmeta');
      if (!meta || !packMetaMatchesVersion(meta, info)) continue;
      const d = meta.pack && meta.pack.description;
      out.push({
        name: x.name,
        path: file,
        fmt: packFmtOf(meta),
        desc: typeof d === 'string' ? d : (d ? JSON.stringify(d) : ''),
        mtime: (() => { try { return fs.statSync(file).mtimeMs; } catch (e) { return 0; } })()
      });
    }
    out.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name, 'zh'));
  } catch (e) { }
  return { info, packs: out };
}
function listInstallTargets(ver) {
  const roots = [...new Set([...(gameDirs || []), gameDir].filter(Boolean))];
  const out = [], seen = new Set();
  const add = (label, rp, root, folder, scope) => {
    const key = path.resolve(rp).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, path: rp, root, folder, scope });
  };
  for (const root of roots) {
    let matched = false;
    const vroot = path.join(root, 'versions');
    try {
      if (fs.existsSync(vroot)) {
        for (const ent of fs.readdirSync(vroot, { withFileTypes: true })) {
          if (!ent.isDirectory()) continue;
          const vdir = path.join(vroot, ent.name);
          let id = '';
          try { id = JSON.parse(fs.readFileSync(path.join(vdir, 'version.json'), 'utf8')).id || ''; } catch (e) { }
          /* PCL 的版本目录通常没有 version.json，客户端 jar 里有；用 jar 内 id 识别。 */
          if (!id) {
            try {
              const jars = fs.readdirSync(vdir).filter(n => /\.jar$/i.test(n));
              for (const jn of jars) {
                const vj = readZipJson(path.join(vdir, jn), 'version.json');
                if (vj && vj.id) { id = String(vj.id); break; }
              }
            } catch (e) { }
          }
          if (id !== ver && ent.name !== ver && !ent.name.startsWith(ver + '-')) continue;
          matched = true;
          const savesDir = path.join(vdir, 'saves');
          let worlds = [];
          try { worlds = fs.readdirSync(savesDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch (e) { }
          const label = ent.name + '  ·  版本隔离' + (worlds.length ? '  ·  存档 ' + worlds.slice(0, 2).join('、') + (worlds.length > 2 ? ' 等' : '') : '');
          add(label, path.join(vdir, 'resourcepacks'), root, ent.name, 'version');
        }
      }
      if (!matched) {
        let id = '';
        try { id = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).id || ''; } catch (e) { }
        if (id === ver || path.basename(root) === ver) add(path.basename(root) + '  ·  根目录', path.join(root, 'resourcepacks'), root, path.basename(root), 'root');
      }
    } catch (e) { }
  }
  return out;
}
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}
/* Compress-Archive 在 Windows 上会把 zip 条目名写成反斜杠，
   Minecraft 按 assets/... 查不到，于是显示材质包损坏。这里手动写正斜杠。 */
async function zipDir(src, dst) {
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.IO.Compression',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '$src=' + psQuote(src),
    '$dst=' + psQuote(dst),
    'if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Force }',
    '$zip=[System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)',
    'try {',
    '  Get-ChildItem -LiteralPath $src -Recurse -File -Force | ForEach-Object {',
    "    $rel=$_.FullName.Substring($src.Length+1).Replace('\\','/')",
    '    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null',
    '  }',
    '} finally { $zip.Dispose() }'
  ].join('; ');
  await execFileP('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true });
}

/* ---------- 跨版本打包：物品 3D 模型的父模型兼容 ----------
   高版本里「带真实几何体的物品模型」常把 parent 写成 item/generated、
   item/handheld 这类靠 layerN 贴图拼出平面形状的模型。降级打到 1.20.1 时，
   挂着这种父模型会让游戏按 layerN 重新生成平面形状、把模型自带的 elements
   丢掉（看起来"3D 模型被忽略了"）。所以降级打包时把这类父模型摘掉，
   并把父链里的 display / gui_light / overrides / 字面量贴图内联下来，
   保证手持角度、光照模式等表现不变。没有 elements 的纯贴图模型一律不动。 */
const LAYER_SHAPE_PARENTS = new Set([
  'item/generated', 'item/handheld', 'item/handheld_rod',
  'item/handheld_mace', 'item/handheld_spear', 'item/template_spawn_egg'
]);
const ENTITY_PARENTS = new Set(['builtin/entity']);
const MODEL_CARRY_KEYS = ['display', 'gui_light', 'overrides', 'ambientocclusion'];
function verScore(v) {
  const m = String(v || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return 0;
  return Number(m[1]) * 1000000 + Number(m[2] || 0) * 1000 + Number(m[3] || 0);
}
function modelIdOf(id) {
  return String(id == null ? '' : id).trim().toLowerCase()
    .replace(/^minecraft:/, '').replace(/^models\//, '').replace(/\.json$/, '');
}
function modelHasElements(m) {
  return !!(m && Array.isArray(m.elements) && m.elements.length > 0);
}
/* 父模型读取：先看「我的材质包」自己，再看该版本客户端 jar */
function modelParentLookup(packDir, ver) {
  const jarPath = (typeof jarIndex !== 'undefined' && jarIndex) ? jarIndex[ver] : null;
  return id => {
    const rel = 'models/' + id + '.json';
    try {
      const local = path.join(packDir, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
    } catch (e) { }
    if (!jarPath) return null;
    try {
      const entry = findEntry(readJar(jarPath), 'assets/minecraft/' + rel);
      return entry ? JSON.parse(entry.toString('utf8')) : null;
    } catch (e) { return null; }
  };
}
/* 这个父模型是不是「靠 layerN 贴图生成形状」的那类 */
function isLayerShapeParent(id, lookup) {
  if (ENTITY_PARENTS.has(id) || LAYER_SHAPE_PARENTS.has(id)) return true;
  if (!id || id.charAt(0) === '#' || !id.startsWith('item/')) return false;
  const j = lookup(id);
  if (!j || modelHasElements(j)) return false;
  const tex = j.textures || {};
  return Object.keys(tex).some(k => /^layer\d+$/i.test(k));
}
/* 改写单个物品模型：有几何体、且父链里命中上面两类父模型时摘掉父模型 */
function patchItemModelForTarget(json, lookup) {
  if (!modelHasElements(json)) return null;
  let cur = modelIdOf(json.parent);
  if (!cur) return null;
  const carried = {}, litTex = {}, disp = {};
  let hit = null, hop = 0;
  while (cur && hop++ < 8) {
    const pj = lookup(cur);
    if (pj) {
      /* display 按槽位从近到远合并：子模型优先，祖先补缺，避免丢掉 ground/head/fixed 等槽位 */
      const pd = pj.display || {};
      for (const slot of Object.keys(pd)) {
        if (disp[slot] === undefined) disp[slot] = pd[slot];
      }
      for (const k2 of MODEL_CARRY_KEYS) {
        if (k2 === 'display') continue;
        if (carried[k2] === undefined && pj[k2] !== undefined) carried[k2] = pj[k2];
      }
      const pt = pj.textures || {};
      for (const tk of Object.keys(pt)) {
        const v = pt[tk];
        if (typeof v === 'string' && v.charAt(0) !== '#' && litTex[tk] === undefined) litTex[tk] = v;
      }
    }
    if (isLayerShapeParent(cur, lookup)) hit = cur;
    if (!pj) break;
    const nxt = modelIdOf(pj.parent);
    if (!nxt) break;
    cur = nxt;
  }
  if (!hit) return null;
  const out = Object.assign({}, json);
  delete out.parent;
  for (const k2 of MODEL_CARRY_KEYS) {
    if (k2 === 'display') continue;
    if (out[k2] === undefined && carried[k2] !== undefined) out[k2] = carried[k2];
  }
  const ownDisp = out.display || {};
  const merged = {};
  for (const slot of Object.keys(disp)) { if (ownDisp[slot] === undefined) merged[slot] = disp[slot]; }
  for (const slot of Object.keys(ownDisp)) merged[slot] = ownDisp[slot];
  if (Object.keys(merged).length) out.display = merged;
  out.textures = Object.assign({}, litTex, out.textures || {});
  return { json: out, from: hit };
}

/* 打包材质包：对比「我的材质包」和软件解包出来的原版资源，
   只把被替换/新增的文件打成一个可直接放进 resourcepacks 的 zip。 */
ipcMain.handle('packResource', async (e, payload) => {
  try {
    const p = payload || {};
    const packName = String(p.packName || '').replace(/[\\/:*?"<>|]/g, '_').trim();
    if (!packName) return { ok: false, reason: 'no-pack' };
    const packDir = path.join(PACK_HOME, packName);
    if (!fs.existsSync(packDir)) return { ok: false, reason: 'no-pack' };
    if (!jarIndex) buildIndex();
    if (!jarIndex || !jarIndex[p.ver]) return { ok: false, reason: 'no-jar' };
    const origRoot = path.join(EXTRACT_ROOT, p.ver, 'assets', 'minecraft');
    if (!fs.existsSync(origRoot)) {
      const r = await prepVersion(p.ver);
      if (!r || !r.ok) return { ok: false, reason: 'no-jar' };
    }
    const mineRoot = path.join(packDir, 'assets', 'minecraft');
    if (!fs.existsSync(mineRoot)) return { ok: false, reason: 'no-assets' };
    const onlyChanged = p.onlyChanged !== false;
    const changed = [];
    const all = [];
    let scanned = 0;
    const walk = (dir, relBase) => {
      for (const x of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, x.name);
        const rel = (relBase ? relBase + '/' : '') + x.name;
        if (x.isDirectory()) { walk(full, rel); continue; }
        scanned++;
        all.push(rel);
        let same = false;
        try {
          const a = fs.statSync(full), b = fs.statSync(path.join(origRoot, rel));
          if (a.size === b.size) same = fs.readFileSync(full).equals(fs.readFileSync(path.join(origRoot, rel)));
        } catch (err) { same = false; }
        if (!same) changed.push(rel);
      }
    };
    walk(mineRoot, '');
    const files = onlyChanged ? changed : all;
    if (!files.length) return { ok: false, reason: 'no-changes', scanned };
    /* 跨版本：目标版本低于当前版本（降级）时，处理带几何体的物品模型 */
    const targetVer = String(p.targetVer || '').trim();
    const crossTarget = !!targetVer && targetVer !== p.ver;
    const downgrade = crossTarget && verScore(targetVer) > 0 && verScore(targetVer) < verScore(p.ver);
    /* 只在目标版本为 1.20.x 及更老（pack_format <= 22）时修 3D 物品模型；
       目标为 26.x 等新版本时保持原样，避免影响新版本打包结果 */
    const targetFmtNum = p.targetFmt != null ? Number(p.targetFmt) : null;
    const legacyTarget = targetFmtNum != null
      ? targetFmtNum <= 22
      : verScore(targetVer || p.ver) < 1210000;
    const fixModels = p.fixItemModels !== false && legacyTarget;
    const parentLookup = fixModels ? modelParentLookup(packDir, p.ver) : null;
    const fixedList = [];
    let fixedModels = 0;
    const safeName = String(p.name || packName).replace(/[\\/:*?"<>|]/g, '_').trim() || packName;
    const os = require('os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcv-pack-'));
    const stage = path.join(tmp, 'pack');
    fs.mkdirSync(stage, { recursive: true });
    for (const rel of files) {
      const src = path.join(mineRoot, rel.replace(/\//g, path.sep));
      const dst = path.join(stage, 'assets', 'minecraft', rel.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      if (fixModels && /^models\/.+\.json$/i.test(rel)) {
        try {
          const patched = patchItemModelForTarget(JSON.parse(fs.readFileSync(src, 'utf8')), parentLookup);
          if (patched) {
            fs.writeFileSync(dst, JSON.stringify(patched.json, null, 2) + '\n', 'utf8');
            fixedModels++;
            if (fixedList.length < 40) fixedList.push(rel + ' <- ' + patched.from);
          }
        } catch (err) { }
      }
    }
    const desc = String(p.desc || '由 简单的材质游览器 打包');
    const meta = packMetaFor(targetVer || p.ver, p.targetFmt != null ? p.targetFmt : p.fmt, desc);
    fs.writeFileSync(path.join(stage, 'pack.mcmeta'), JSON.stringify({ pack: meta.pack }, null, 2) + '\n', 'utf8');
    if (p.coverPng) {
      try {
        const b64 = String(p.coverPng).replace(/^data:image\/\w+;base64,/, '');
        fs.writeFileSync(path.join(stage, 'pack.png'), Buffer.from(b64, 'base64'));
      } catch (err) { }
    }
    fs.mkdirSync(PACK_OUT, { recursive: true });
    const zipPath = path.join(PACK_OUT, safeName + '.zip');
    if (fs.existsSync(zipPath) && p.overwrite !== true) {
      fs.rmSync(tmp, { recursive: true, force: true });
      return { ok: false, reason: 'exists', path: zipPath };
    }
    if (p.overwrite === true) fs.rmSync(zipPath, { force: true });
    await zipDir(stage, zipPath);
    fs.rmSync(tmp, { recursive: true, force: true });
    return { ok: true, path: zipPath, dir: PACK_OUT, count: files.length, scanned, onlyChanged,
      targetVer: targetVer || p.ver, downgrade, fixedModels, fixedList };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

ipcMain.handle('prep', async (e, ver) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  return prepVersion(ver);
});

/* 新建属于自己的材质包：复制软件自己解包出来的该版本 assets/minecraft，
   默认放到软件安装目录下的「材质包」文件夹，方便直接编辑。 */
/* 打包前检查：Minecraft 只认小写 ASCII 资源路径，大小写/中文文件名会静默失效 */
function lintPackDir(dir) {
  const warns = [];
  const names = [];
  try {
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const q = path.join(d, ent.name);
        if (ent.isDirectory()) walk(q);
        else names.push(path.relative(dir, q).replace(/\\/g, '/'));
      }
    };
    walk(dir);
  } catch (err) { return warns; }
  const lower = new Map();
  for (const n of names) {
    if (/[A-Z]/.test(n)) warns.push('文件名含大写，游戏会找不到：' + n);
    if (/[^\x20-\x7e]/.test(n)) warns.push('文件名含非 ASCII 字符：' + n);
    const k = n.toLowerCase();
    if (lower.has(k)) warns.push('仅大小写不同的重名文件：' + lower.get(k) + ' / ' + n);
    else lower.set(k, n);
    if (warns.length >= 40) break;
  }
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'pack.mcmeta'), 'utf8'));
    if (!m || !m.pack) warns.push('pack.mcmeta 缺少 pack 字段');
  } catch (err) { warns.push('pack.mcmeta 无法解析'); }
  return warns;
}

ipcMain.handle('createPack', async (e, payload) => {
  try {
    const p = payload || {};
    if (!gameDir) await ensureDir();
    if (!jarIndex) buildIndex();
    if (!jarIndex || !jarIndex[p.ver]) return { ok: false, reason: 'no-jar' };
    const safeName = String(p.name || '').replace(/[\\/:*?"<>|]/g, '_').trim();
    if (!safeName) return { ok: false, reason: 'no-name' };
    const src = path.join(EXTRACT_ROOT, p.ver, 'assets', 'minecraft');
    if (!fs.existsSync(src)) {
      const r = await prepVersion(p.ver);
      if (!r || !r.ok) return { ok: false, reason: 'no-jar' };
    }
    const dir = path.join(PACK_HOME, safeName);
    if (fs.existsSync(dir)) {
      if (p.overwrite !== true) return { ok: false, reason: 'exists', path: dir };
      fs.rmSync(dir, { recursive: true, force: true });
    }
    fs.mkdirSync(dir, { recursive: true });
    await copyTree(src, path.join(dir, 'assets', 'minecraft'));
    let count = 0;
    const walk = d => { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, x.name); if (x.isDirectory()) walk(q); else count++; } };
    try { walk(path.join(dir, 'assets', 'minecraft')); } catch (e) { }
    const meta = packMetaFor(p.ver, p.fmt, String(p.desc || '由 简单的材质游览器 创建'));
    fs.writeFileSync(path.join(dir, 'pack.mcmeta'), JSON.stringify({ pack: meta.pack }, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'README.txt'),
      '这是你自己的材质包：' + safeName + '\r\n' +
      '来源：软件已解包的 ' + (p.ver || '') + ' 资源（assets/minecraft，共 ' + count + ' 个文件）。\r\n' +
      '位置：' + dir + '\r\n' +
      '用法：直接修改这里的贴图 / 模型；改完回到软件点「打包材质包」，只把改过的文件打成资源包。\r\n', 'utf8');
    /* 新建/覆盖后让预览下拉立刻能读到这个包 */
    PLIST = null;
    PACK_NAMES.delete(dir + '|dir');
    revealPath(dir);
    return { ok: true, path: dir, count, home: PACK_HOME, warnings: lintPackDir(dir) };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* 列出「我的材质包」文件夹里已存在的包 */
ipcMain.handle('listMyPacks', async () => {
  try {
    const out = [];
    for (const x of fs.readdirSync(PACK_HOME, { withFileTypes: true })) {
      if (!x.isDirectory()) continue;
      const dir = path.join(PACK_HOME, x.name);
      let fmt = 0, desc = '';
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, 'pack.mcmeta'), 'utf8'));
        fmt = packFmtOf(m);
        desc = (m && m.pack && m.pack.description) || '';
      } catch (e) { }
      out.push({ name: x.name, path: dir, fmt, desc });
    }
    out.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    return { ok: true, home: PACK_HOME, packs: out };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err), home: PACK_HOME, packs: [] };
  }
});

ipcMain.handle('installPackCandidates', async (e, ver, fallbackFmt) => {
  try {
    if (!gameDir) await ensureDir();
    if (!jarIndex) buildIndex();
    const v = String(ver || '');
    if (!v) return { ok: false, reason: 'no-version' };
    const { info, packs } = listInstallPacks(v, Number(fallbackFmt) || 15);
    const games = listInstallTargets(v);
    return { ok: true, ver: v, info, packs, games };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

ipcMain.handle('installPack', async (e, payload) => {
  try {
    const p = payload || {};
    const v = String(p.ver || '');
    const packPath = path.resolve(String(p.packPath || ''));
    const target = path.resolve(String(p.target || ''));
    if (!v || !packPath || !target) return { ok: false, reason: 'no-selection' };
    const candidates = listInstallPacks(v, Number(p.fmt) || 15).packs;
    if (!candidates.some(x => path.resolve(x.path).toLowerCase() === packPath.toLowerCase())) {
      return { ok: false, reason: 'pack-not-found' };
    }
    const games = listInstallTargets(v);
    if (!games.some(g => path.resolve(g.path).toLowerCase() === target.toLowerCase())) {
      return { ok: false, reason: 'target-not-found' };
    }
    fs.mkdirSync(target, { recursive: true });
    const dest = path.join(target, path.basename(packPath));
    const had = fs.existsSync(dest);
    if (had && p.overwrite !== true) {
      return { ok: false, reason: 'exists', path: dest };
    }
    /* 游戏开着时目标 zip 可能被进程占用：直接删/覆盖会 EBUSY 甚至卡住。
       改成先写到同目录的临时文件，再用 rename 原子替换——占用时 rename 会立刻失败而不是阻塞。 */
    const tmp = dest + '.tmp-' + process.pid + '-' + Date.now();
    let moveErr = null;
    try {
      fs.copyFileSync(packPath, tmp);
      fs.renameSync(tmp, dest);
    } catch (err) {
      moveErr = err;
      try { fs.rmSync(tmp, { force: true }); } catch (e2) { }
    }
    if (moveErr) {
      return { ok: false, reason: 'locked', message: String((moveErr && moveErr.message) || moveErr), path: dest };
    }
    let cem = [];
    try { cem = packCemFiles(packPath); } catch (err) { cem = []; }
    return { ok: true, path: dest, target, name: path.basename(packPath), cem: cem.length, cemSample: cem.slice(0, 3) };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* ---------------- CEM 生物模型的包检测 + 前置模组安装 ---------------- */

/* 资源包里出现 optifine/cem/*.jpm 就说明这个包用了 CEM 生物模型 */
function packCemFiles(p) {
  const out = [];
  let names = [];
  try { names = zipNames(fs.readFileSync(p)).map(o => o.name); } catch (err) { return out; }
  for (const n of names) {
    const low = n.toLowerCase();
    if (/(^|\/)optifine\/cem\/[^/]+\.jpm$/.test(low)) out.push(n);
  }
  return out;
}

/* CEM 需要这两个客户端模组：EMF 负责模型，ETF 是它的前置 */
const CEM_PREREQS = [
  { slug: 'entity-model-features', re: /^entity_model_features.*\.jar$/i, label: 'EMF（实体模型）' },
  { slug: 'entitytexturefeatures', re: /^entity_texture_features.*\.jar$/i, label: 'ETF（实体贴图）' }
];

async function httpJson(url, ms) {
  const ctl = new AbortController();
  const tid = setTimeout(() => ctl.abort(), ms || 15000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'mcpackviewer/1.6.99' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(tid); }
}

/* 从 resourcepacks 路径推出同级 mods 目录 */
function modsDirFor(target) {
  const t = path.resolve(String(target || ''));
  return path.join(path.dirname(t), 'mods');
}

ipcMain.handle('installCemPrereqs', async (e, payload) => {
  const p = payload || {};
  const mc = String(p.mcVersion || '1.20.1');
  const loader = String(p.loader || 'fabric');
  const modsDir = p.modsDir ? path.resolve(String(p.modsDir)) : modsDirFor(p.target);
  try { fs.mkdirSync(modsDir, { recursive: true }); } catch (err) {
    return { ok: false, reason: 'mods-dir: ' + String((err && err.message) || err), modsDir, installed: [], already: [], failed: [] };
  }
  const installed = [], already = [], failed = [];
  for (const m of CEM_PREREQS) {
    let files = [];
    try { files = fs.readdirSync(modsDir); } catch (err) { files = []; }
    const hits = files.filter(f => m.re.test(f) && !/\.disabled$/i.test(f));
    const hit = hits.find(f => !mc || f.includes(mc));
    if (hit) { already.push({ label: m.label, file: hit }); continue; }
    /* 同名模组存在但不是这个游戏版本：装新的之前把旧的改名留档，不直接覆盖 */
    const stale = hits.find(f => !/.bak-/i.test(f));
    try {
      const q = '?game_versions=' + encodeURIComponent(JSON.stringify([mc])) + '&loaders=' + encodeURIComponent(JSON.stringify([loader]));
      const list = await httpJson('https://api.modrinth.com/v2/project/' + m.slug + '/version' + q, 20000);
      const v = Array.isArray(list) ? list[0] : null;
      if (!v) { failed.push({ label: m.label, reason: '没有 ' + mc + ' / ' + loader + ' 的版本' }); continue; }
      const file = (v.files || [])[0];
      if (!file || !file.url) { failed.push({ label: m.label, reason: '没有可下载的文件' }); continue; }
      let buf = null, lastErr = null;
      for (let attempt = 0; attempt < 3 && !buf; attempt++) {
        const ctl = new AbortController();
        const tid = setTimeout(() => ctl.abort(), 180000);
        try {
          const r = await fetch(file.url, { signal: ctl.signal, headers: { 'User-Agent': 'mcpackviewer/1.6.99' } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          buf = Buffer.from(await r.arrayBuffer());
        } catch (err) {
          lastErr = err;
        } finally { clearTimeout(tid); }
      }
      if (!buf) throw new Error(String((lastErr && lastErr.message) || '下载失败'));
      const want = file.hashes && file.hashes.sha512;
      if (want) {
        const got = crypto.createHash('sha512').update(buf).digest('hex').toLowerCase();
        if (got !== String(want).toLowerCase()) { failed.push({ label: m.label, reason: 'SHA512 校验失败' }); continue; }
      }
      const out = path.join(modsDir, path.basename(file.filename || (m.slug + '.jar')));
      if (stale) {
        try {
          const st = new Date();
          const stamp = st.getFullYear() + String(st.getMonth() + 1).padStart(2, '0') + String(st.getDate()).padStart(2, '0');
          fs.renameSync(path.join(modsDir, stale), path.join(modsDir, stale + '.bak-' + stamp));
        } catch (e2) { }
      }
      const tmp = out + '.part';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, out);
      installed.push({ label: m.label, file: path.basename(out), size: buf.length, version: v.version_number });
    } catch (err) {
      failed.push({ label: m.label, reason: String((err && err.message) || err) });
    }
  }
  return { ok: failed.length === 0, modsDir, mc, loader, installed, already, failed };
});

/* ===== CEM 生物模型（路线A）：把 OptiFine CEM 模板直接注入 Blockbench =====
   原版生物几何在客户端代码里，纯资源包改不了；OptiFine / EMF 的 CEM(.jpm) 是唯一
   "用资源包换形状"的官方外方式。这里用插件作者公开的模板库 cem_template_models.json
   生成模型，再通过 DevTools 协议注入到 Blockbench（格式 optifine_entity）；用户编辑后
   按 Ctrl+Shift+Alt+M，主进程把当前模型写回材质包 optifine/cem/<实体>.jpm。
   全程不依赖任何 Blockbench 插件，所以"没装 CEM Template Loader"也能用。 */
const BB_CEM_PORT = 9334;
const BB_CEM_URLS = [
  'https://gh-proxy.com/https://raw.githubusercontent.com/ewanhowell5195/wynem/main/src/assets/json/cem_template_models.json',
  'https://raw.githubusercontent.com/ewanhowell5195/wynem/main/src/assets/json/cem_template_models.json',
  'https://cdn.jsdelivr.net/gh/ewanhowell5195/wynem/src/assets/json/cem_template_models.json',
  'https://wynem.com/assets/json/cem_template_models.json'
];
let bbCemTimer = null;

function cemDataFile() { return path.join(USER, 'cem_template_models.json'); }
function sleepMs(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchText(url, ms) {
  const ctl = new AbortController();
  const tid = setTimeout(() => ctl.abort(), ms || 60000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'mcpackviewer/1.6.99' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(tid); }
}

async function getCemData(force) {
  const f = cemDataFile();
  if (!force) {
    try {
      if (fs.existsSync(f)) {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (d && d.models && d.categories) return d;
      }
    } catch (err) { }
  }
  let lastErr = null;
  for (const u of BB_CEM_URLS) {
    try {
      const t = await fetchText(u, 90000);
      const d = JSON.parse(t);
      if (d && d.models && d.categories) {
        try { fs.writeFileSync(f, JSON.stringify(d), 'utf8'); } catch (err) { }
        return d;
      }
      lastErr = new Error('bad-json');
    } catch (err) { lastErr = err; }
  }
  throw new Error('模板数据下载失败：' + String((lastErr && lastErr.message) || lastErr));
}

function normCemId(s) { return String(s || '').replace(/^minecraft:/i, '').toLowerCase().trim(); }

const CEM_ALIAS = { ender_dragon: 'dragon', tropical_fish: 'tropical_fish', skeleton_horse: 'skeleton_horse' };
function cemVerNum(v) {
  const m = String(v || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return 0;
  return parseInt(m[1], 10) * 10000 + parseInt(m[2], 10) * 100 + parseInt(m[3] || '0', 10);
}
function cemPickKey(models, base, verNum) {
  if (models[base] && models[base].model) {
    let best = null, bestN = -1;
    for (const k of Object.keys(models)) {
      if (k.indexOf(base + '_') !== 0) continue;
      const rec = models[k];
      if (!rec || !rec.model) continue;
      const num = cemVerNum(k.slice(base.length + 1).replace(/^v/, '').replace(/_/g, '.'));
      if (num && num <= verNum && num > bestN) { bestN = num; best = k; }
    }
    return best || base;
  }
  return null;
}
function cemRepickBySize(data, hit, w, h) {
  const models = (data && data.models) || {};
  const base = String(hit.key || '').replace(/_\d.*$/, '');
  const want = w + 'x' + h;
  const cands = [];
  for (const k of Object.keys(models)) {
    if (k !== base && k.indexOf(base + '_') !== 0) continue;
    const rec = models[k];
    if (!rec || !rec.model) continue;
    let cfg = rec.model;
    if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch (err) { continue; } }
    const ts = cfg && cfg.textureSize;
    if (!ts || ts.length !== 2) continue;
    cands.push({ key: k, cfg: cfg, size: ts[0] + 'x' + ts[1] });
  }
  const exact = cands.find(c => c.size === want);
  const pick = exact || cands.find(c => c.size === want.replace(/^\d+x/, ''));
  if (!pick) return null;
  return { entity: hit.entity, key: pick.key, config: pick.cfg };
}
function cemLookup(data, entityId, ver) {
  const want = CEM_ALIAS[normCemId(entityId)] || normCemId(entityId);
  if (!want || !data) return null;
  const models = data.models || {};
  for (const cat of (data.categories || [])) {
    for (const ent of (cat.entities || [])) {
      if (!ent || ent.type === 'heading' || !ent.id) continue;
      if (normCemId(ent.id) !== want) continue;
      const baseKey = String(ent.model || ent.id).replace(/_?\d.*$/, '');
      const key = cemPickKey(models, baseKey, cemVerNum(ver)) || baseKey;
      const rec = models[key] || models[ent.model || ent.id];
      if (!rec || !rec.model) continue;
      let cfg = rec.model;
      if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch (err) { continue; } }
      if (cfg && typeof cfg === 'object') return { entity: normCemId(ent.id), key, config: cfg };
    }
  }
  return null;
}

/* 实体贴图常见位置（CEM 只换形状，贴图仍走 textures/entity） */
function pngSize(buf) {
  try {
    if (!buf || buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  } catch (e) { return null; }
}

function cemTextureCandidates(entity, jarBuf) {
  const id = normCemId(entity);
  const map = {
    creeper: 'creeper/creeper',
    ocelot: 'cat/ocelot', cat: 'cat/ocelot', wolf: 'wolf/wolf', fox: 'fox/fox',
    parrot: 'parrot/parrot_red_blue', villager: 'villager/villager', wanderer_trader: 'wandering_trader/wandering_trader',
    zombified_piglin: 'zombified_piglin/zombified_piglin', piglin: 'piglin/piglin', piglin_brute: 'piglin/piglin_brute',
    llama: 'llama/llama_creamy', trader_llama: 'llama/trader_llama', horse: 'horse/horse_white',
    donkey: 'horse/donkey', mule: 'horse/mule', skeleton_horse: 'horse/horse_skeleton', zombie_horse: 'horse/zombie_horse',
    bat: 'bat/bat', squid: 'squid/squid', glow_squid: 'squid/glow_squid', guardian: 'guardian/guardian',
    elder_guardian: 'guardian/elder_guardian', shulker: 'shulker/shulker', ender_dragon: 'enderdragon/dragon',
    wither: 'wither/wither', armor_stand: 'armorstand/wood', minecart: 'minecart', boat: 'boat/oak',
    pufferfish: 'fish/pufferfish', tropical_fish: 'fish/tropical_a',
    chest_boat: 'chest_boat/oak', end_crystal: 'end_crystal/end_crystal', trident: 'trident',
    arrow: 'projectiles/arrow', spectral_arrow: 'projectiles/spectral_arrow',
    evoker_fangs: 'illager/evoker_fangs', dragon_fireball: 'enderdragon/dragon_fireball',
    bell: 'bell/bell_body', conduit: 'conduit/base', beacon_beam: 'beacon_beam',
    chest: 'chest/normal', ender_chest: 'chest/ender', bed: 'bed/red',
    banner: 'banner/base', sign: 'signs/oak', shield: 'shield/base',
    creeper: 'creeper/creeper.png',
    charged_creeper: 'creeper/creeper_armor.png',
    painting: 'textures/painting/kebab.png',
    polar_bear: 'bear/polarbear', turtle: 'turtle/big_sea_turtle', mooshroom: 'cow/red_mooshroom',
    magma_cube: 'slime/magmacube', frog: 'frog/temperate_frog', llama: 'llama/creamy',
    rabbit: 'rabbit/brown', zombie_horse: 'horse/horse_zombie', skeleton_horse: 'horse/horse_skeleton',
    axolotl: 'axolotl/axolotl_leucistic', guardian: 'guardian/guardian', elder_guardian: 'guardian/elder_guardian'
  };
  const out = [];
  if (map[id]) out.push(map[id].indexOf('textures/') === 0 ? map[id] : 'textures/entity/' + map[id] + '.png');
  if (jarBuf) {
    try {
      const pref = 'assets/minecraft/textures/entity/';
      const flat = id.replace(/_/g, '');
      const got = [];
      const names = findEntryList ? findEntryList(jarBuf) : [];
      names.forEach(n => {
        if (n.indexOf(pref) !== 0 || !/\.png$/i.test(n)) return;
        const rel = n.slice('assets/minecraft/'.length);
        const base = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.png$/i, '');
        const flatBase = base.replace(/_/g, '');
        let score = -1;
        if (flatBase === flat) score = 0;
        else if (flatBase.indexOf(flat) === 0) score = 1;
        else if (rel.indexOf('/' + id + '/') >= 0) score = 2;
        else if (flatBase.indexOf(flat) > 0) score = 3;
        if (score >= 0) got.push({ rel: rel, score: score, depth: rel.split('/').length });
      });
      got.sort((a, b) => a.score - b.score || a.depth - b.depth || a.rel.length - b.rel.length);
      got.forEach(g => { if (out.indexOf(g.rel) < 0) out.push(g.rel); });
    } catch (e) { }
  }
  ['textures/entity/' + id + '.png', 'textures/entity/' + id + '/' + id + '.png'].forEach(x => { if (out.indexOf(x) < 0) out.push(x); });
  const extra = {
    elder_guardian: ['guardian/elder_guardian.png', 'guardian_elder.png', 'guardian/guardian_elder.png'],
    guardian: ['guardian/guardian.png', 'guardian.png'],
    beacon_beam: ['beacon/beacon_beam.png', 'beacon_beam.png'],
    bed: ['bed/red.png'],
    sign: ['signs/oak.png', 'sign/oak.png'],
    chest: ['chest/normal.png', 'chest.png'],
    ender_chest: ['chest/ender.png'],
    shield: ['shield/base.png'],
    boat: ['boat/oak.png'],
    minecart: ['minecart.png'],
    arrow: ['projectiles/arrow.png'],
    spectral_arrow: ['projectiles/spectral_arrow.png'],
    trident: ['trident.png'],
    bell: ['bell/bell_body.png'],
    conduit: ['conduit/base.png'],
    end_crystal: ['end_crystal/end_crystal.png'],
    dragon_fireball: ['enderdragon/dragon_fireball.png'],
    evoker_fangs: ['illager/evoker_fangs.png'],
    armor_stand: ['armorstand/wood.png'],
    chest_boat: ['chest_boat/oak.png'],
    painting: ['textures/painting/kebab.png']
  };
  (extra[id] || []).forEach(x => { const rel = x.indexOf('textures/') === 0 ? x : 'textures/entity/' + x; if (out.indexOf(rel) < 0) out.push(rel); });
  try {
    if (map[id]) {
      const mrel = 'textures/entity/' + String(map[id]).replace(/\.png$/i, '') + '.png';
      const i0 = out.indexOf(mrel);
      if (i0 > 0) { out.splice(i0, 1); }
      if (out.indexOf(mrel) < 0) out.unshift(mrel);
    }
  } catch (e) { }
  return out;
}

/* 多贴图实体：部位名 → 原版贴图 + 该贴图自己的 UV 空间（box UV 布局正好铺满各自贴图）。
   - base  6x6x6  → base.png 32x16（box UV 占 24x12）
   - cage  8x8x8  → cage.png 32x16（正好 32x16）
   - eye   8x8 平面 → open_eye.png 16x16（整张贴图贴平面）
   - wind 16x16x16 → wind.png 64x704（每帧 64x32，正好一张 box UV） */
function cemMultiTexturePlan(entity) {
  const id = normCemId(entity);
  if (id === 'conduit') {
    return [
      { part: 'base', rel: 'textures/entity/conduit/base.png', uv: [32, 16] },
      { part: 'cage', rel: 'textures/entity/conduit/cage.png', uv: [32, 16] },
      { part: 'eye', rel: 'textures/entity/conduit/open_eye.png', uv: [16, 16], flat: true },
      { part: 'wind', rel: 'textures/entity/conduit/wind.png', uv: [64, 32] }
    ];
  }
  return [];
}

function bbPortOpen() {
  return new Promise(resolve => {
    try {
      const req = require('http').get('http://127.0.0.1:' + BB_CEM_PORT + '/json/list', r => {
        let d = '';
        r.on('data', c => (d += c));
        r.on('end', () => {
          try { resolve(JSON.parse(d) || []); } catch (err) { resolve([]); }
        });
      });
      req.setTimeout(3000, () => { try { req.destroy(); } catch (err) { } resolve([]); });
      req.on('error', () => resolve([]));
    } catch (err) { resolve([]); }
  });
}

/* 页面出现 ≠ 应用就绪：等 Blockbench 把全局 API 挂上再注入 */
async function bbWaitReady() {
  for (let j = 0; j < 30; j++) {
    try {
      const t = await bbEval('typeof newProject + "|" + typeof Formats', 4000);
      if (String(t) === 'function|object') return true;
    } catch (err) { }
    await sleepMs(500);
  }
  return false;
}

async function bbEnsureRunning() {
  const opened = await bbPortOpen();
  if (opened.find(t => t.type === 'page')) {
    if (await bbWaitReady()) return { ok: true, started: false };
    return { ok: false, reason: 'blockbench-timeout' };
  }
  const exe = findBlockbenchExe();
  if (!exe) return { ok: false, reason: 'no-blockbench' };
  try {
    spawn(exe, ['--remote-debugging-port=' + BB_CEM_PORT], {
      cwd: path.dirname(exe), detached: true, stdio: 'ignore'
    }).unref();
  } catch (err) { return { ok: false, reason: 'blockbench-spawn', message: String((err && err.message) || err) }; }
  for (let i = 0; i < 40; i++) {
    await sleepMs(500);
    const l = await bbPortOpen();
    if (l.find(t => t.type === 'page')) {
      if (await bbWaitReady()) return { ok: true, started: true };
      return { ok: false, reason: 'blockbench-timeout' };
    }
  }
  return { ok: false, reason: 'blockbench-timeout' };
}

/* 通过 CDP 在 Blockbench 渲染进程里求值（Node 22 自带全局 WebSocket） */
async function bbEval(expr, ms) {
  const list = await bbPortOpen();
  const page = list.find(t => t.type === 'page');
  if (!page) throw new Error('no-page');
  return await new Promise((resolve, reject) => {
    let done = false;
    let ws = null;
    const tid = setTimeout(() => finish(new Error('eval-timeout')), ms || 20000);
    function finish(err, val) {
      if (done) return;
      done = true;
      clearTimeout(tid);
      try { if (ws) ws.close(); } catch (e) { }
      if (err) reject(err); else resolve(val);
    }
    try {
      ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch (err) { return finish(err); }
    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
      } catch (err) { finish(err); }
    };
    ws.onerror = () => finish(new Error('ws-error'));
    ws.onmessage = ev => {
      let m = null;
      try { m = JSON.parse(ev.data); } catch (err) { return; }
      if (!m || m.id !== 1) return;
      const res = m.result || {};
      if (res.exceptionDetails) return finish(new Error('js: ' + String(res.exceptionDetails.text || '')));
      finish(null, res.result ? res.result.value : null);
    };
  });
}

function cemWatchStart(target, texRel) {
  cemWatchStop();
  bbCemTimer = setInterval(async () => {
    try {
      const v = await bbEval('window.__MCV_OUT || ""', 12000);
      if (typeof v !== 'string' || v.length < 3) return;
      await bbEval('window.__MCV_OUT = ""', 8000).catch(() => { });
      if (/^ERR:/.test(v)) return;
      if (v.trim().charAt(0) !== '{') return;
      try {
        let out = v;
        try {
          const o = JSON.parse(v);
          if (o && typeof o.texture === 'string' && o.texture.indexOf('/') < 0 && texRel) { o.texture = texRel; out = JSON.stringify(o, null, '\t'); }
        } catch (e2) { }
        fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, out, 'utf8');
      } catch (err) { }
    } catch (err) { /* Blockbench 关了 / 页面没了就静默 */ }
  }, 1500);
  if (bbCemTimer.unref) bbCemTimer.unref();
}
function cemWatchStop() { if (bbCemTimer) { clearInterval(bbCemTimer); bbCemTimer = null; } }

ipcMain.handle('cemProbe', async (ev, p) => {
  p = p || {};
  const ids = Array.isArray(p.ids) ? p.ids : (p.id ? [p.id] : []);
  const ver = String(p.ver || '');
  const out = [];
  try {
    if (!jarIndex) buildIndex();
    const jarBuf = (jarIndex && jarIndex[ver]) ? readJar(jarIndex[ver]) : null;
    const cdata = await getCemData(false);
    for (const id of ids) {
      const hit = cemLookup(cdata, id);
      const row = { id: id, key: hit ? hit.entity : '', tpl: !!hit, tex: '', size: null, src: '' };
      if (hit) {
        const cands = cemTextureCandidates(hit.entity, jarBuf);
        for (const rel of cands) {
          let buf = null, src = '';
          if (p.packPath) { const got = packEntry(String(p.packPath), p.packKind === 'dir' ? 'dir' : 'archive', rel); if (got) { buf = Buffer.isBuffer(got) ? got : fs.readFileSync(got); src = 'pack'; } }
          if (!buf && jarBuf) { buf = findEntry(jarBuf, 'assets/minecraft/' + rel); src = 'jar'; }
          if (buf && buf.length) { row.tex = rel; row.src = src; row.size = pngSize(buf); break; }
        }
      }
      out.push(row);
    }
  } catch (err) { return { ok: false, message: String((err && err.message) || err), rows: out }; }
  return { ok: true, rows: out };
});

ipcMain.handle('blockbenchCem', async (e, payload) => {
  const p = payload || {};
  const entity = normCemId(p.entity);
  if (!entity) return { ok: false, reason: 'bad-args' };
  const exe = findBlockbenchExe();
  if (!exe) return { ok: false, reason: 'no-blockbench' };
  let data = null;
  try { data = await getCemData(false); } catch (err) { return { ok: false, reason: 'no-template-data', message: String((err && err.message) || err) }; }
  let hit = cemLookup(data, entity, p.ver);
  let skeleton = false;
  const presetCfg = (p.presetCfg && typeof p.presetCfg === 'object') ? p.presetCfg : null;
  if (presetCfg) { skeleton = false; hit = { entity, key: entity, config: presetCfg }; }
  if (!hit) {
    skeleton = true;
    hit = { entity, key: entity, config: { texture: 'textures/entity/' + entity + '.png', textureSize: [64, 32], models: [{ part: 'body', id: 'body', invertAxis: 'xy', translate: [0, 0, 0], boxes: [{ coordinates: [-4, -4, -4, 8, 8, 8], textureOffset: [0, 0] }] }] } };
  }

  /* 目标文件：材质包目录内直接写 optifine/cem；其它情况落 解包/_cem */
  const relTarget = (typeof p.targetRel === 'string' && p.targetRel) ? p.targetRel : ('optifine/cem/' + hit.entity + '.jpm');
  let target = '';
  try {
    if (p.packPath && p.packKind === 'dir' && fs.existsSync(String(p.packPath))) {
      const dir = path.join(String(p.packPath), 'assets', 'minecraft', path.dirname(relTarget));
      fs.mkdirSync(dir, { recursive: true });
      target = path.join(dir, path.basename(relTarget));
    } else {
      const dir = path.join(EXTRACT_ROOT, '_cem');
      fs.mkdirSync(dir, { recursive: true });
      target = path.join(dir, path.basename(relTarget));
      /* 临时目录才预写模板；材质包目录等用户按 Ctrl+Shift+S 保存时才产生文件 */
      fs.writeFileSync(target, JSON.stringify(hit.config, null, 1), 'utf8');
    }
  } catch (err) {
    return { ok: false, reason: 'write-fail', message: String((err && err.message) || err) };
  }

  /* 贴图：优先当前材质包，其次原版 jar */
  let texB64 = '', texRel = '';
  let jarBufAll = null;
  try {
    if (!jarIndex) buildIndex();
    const jar = jarIndex && jarIndex[String(p.ver || '')];
    const jarBuf = jar ? readJar(jar) : null;
    jarBufAll = jarBuf;
    const cands = skeleton ? cemTextureCandidates(entity, jarBuf) : cemTextureCandidates(hit.entity, jarBuf);
    /* 用户在软件里点选的贴图（生物/实体详情里的缩略图）优先；两种字段名都认，老前端只发 texOverride */
    const wantTex = String(p.texRel || p.texOverride || '');
    if (wantTex) {
      const norm = wantTex.replace(/^assets\/minecraft\//i, '').replace(/\\/g, '/');
      const at = cands.indexOf(norm);
      if (at > 0) cands.splice(at, 1);
      cands.unshift(norm);
    }
    for (const rel of cands) {
      let buf = null;
      if (p.packPath) {
        const got = packEntry(String(p.packPath), p.packKind === 'dir' ? 'dir' : 'archive', rel);
        if (got) buf = Buffer.isBuffer(got) ? got : fs.readFileSync(got);
      }
      if (!buf && jarBuf) buf = findEntry(jarBuf, 'assets/minecraft/' + rel);
      if (buf && buf.length) {
        texB64 = buf.toString('base64'); texRel = rel;
        let szPng = null; try { szPng = pngSize(buf); } catch (e) { }
        hit.config.texture = rel;
        if (!skeleton && !presetCfg) {
          try {
            if (szPng) {
              /* 模板的 textureSize 是 UV 空间，不能替换成贴图实际分辨率：
                 Minecraft 与 Blockbench 都按「声明尺寸」把 UV 归一化，
                 贴图比它大/小 (例如 128x64 贴图配 64x32 的 UV 空间) 时会自动等比缩放。
                 只有模板另存等尺寸变体时才换模板（cemRepickBySize 内会精确比对）。 */
              const re = cemRepickBySize(data, hit, szPng[0], szPng[1]);
              if (re && re.key !== hit.key) { hit = re; hit.config.texture = rel; }
              try { fs.writeFileSync(target, JSON.stringify(hit.config, null, 1), 'utf8'); } catch (e2) { }
            }
          } catch (e3) { }
        }
        break;
      }
    }
  } catch (err) { }

  /* 一个 CEM 模型只能贴一张图，但原版有些实体是多贴图拼出来的（潮涌核心：base/cage/眼睛/风）。
   这些部位各自有独立的 UV 空间，塞进同一张图必然错位 —— 逐部位单独给贴图。 */
  const planePlan = [];
  try {
    if (!skeleton && !presetCfg) {
      for (const pl of cemMultiTexturePlan(hit.entity)) {
        if (pl.rel === texRel) { planePlan.push({ part: pl.part, reuse: true, uv: pl.uv, flat: !!pl.flat }); continue; }
        let pbuf = null;
        try {
          if (p.packPath) {
            const got = packEntry(String(p.packPath), p.packKind === 'dir' ? 'dir' : 'archive', pl.rel);
            if (got) pbuf = Buffer.isBuffer(got) ? got : fs.readFileSync(got);
          }
          if (!pbuf && jarBufAll) pbuf = findEntry(jarBufAll, 'assets/minecraft/' + pl.rel);
          if (!pbuf) {
            try {
              const up = path.join(EXTRACT_ROOT, String(p.ver || ''), 'assets', 'minecraft', pl.rel.split('/').join(path.sep));
              if (fs.existsSync(up)) pbuf = fs.readFileSync(up);
            } catch (e2) { }
          }
        } catch (e) { pbuf = null; }
        if (!pbuf || !pbuf.length) continue;
        let pAbs = '';
        try {
          const pBase = (p.packPath && p.packKind === 'dir' && fs.existsSync(String(p.packPath)))
            ? path.join(String(p.packPath), 'assets', 'minecraft')
            : path.join(EXTRACT_ROOT, '_cem');
          pAbs = path.join(pBase, pl.rel.split('/').join(path.sep));
          if (!fs.existsSync(pAbs)) { fs.mkdirSync(path.dirname(pAbs), { recursive: true }); fs.writeFileSync(pAbs, pbuf); }
        } catch (e) { pAbs = ''; }
        planePlan.push({ part: pl.part, tex: 'data:image/png;base64,' + pbuf.toString('base64'), texPath: pAbs, uv: pl.uv, flat: !!pl.flat });
      }
    }
  } catch (e) { }

  /* 贴图要有真实落盘路径：Blockbench 的「保存纹理」才会存回材质包里的同一位置 */
  let texAbs = '';
  if (texB64 && texRel) {
    try {
      const baseDir = (p.packPath && p.packKind === 'dir' && fs.existsSync(String(p.packPath)))
        ? path.join(String(p.packPath), 'assets', 'minecraft')
        : path.join(EXTRACT_ROOT, '_cem');
      texAbs = path.join(baseDir, texRel.split('/').join(path.sep));
      if (!fs.existsSync(texAbs)) { fs.mkdirSync(path.dirname(texAbs), { recursive: true }); fs.writeFileSync(texAbs, Buffer.from(texB64, 'base64')); }
    } catch (err) { texAbs = ''; }
  }

  const run = await bbEnsureRunning();
  if (!run.ok) return run;

  const projName = (typeof p.projectName === 'string' && p.projectName) ? p.projectName : hit.entity;
  try { if (hit.config && hit.config.texture) { hit.config = Object.assign({}, hit.config); delete hit.config.texture; } } catch (e) {}
  const payloadJs = JSON.stringify({ name: projName, cfg: hit.config, tex: texB64 ? 'data:image/png;base64,' + texB64 : '', texPath: texAbs, texName: texAbs ? path.basename(texAbs).replace(/\.png$/i, '') : '', planes: planePlan });
  const code = [
    '(() => {',
    'try {',
    '  const P = ' + payloadJs + ';',
    "  try { if (typeof settings !== 'undefined' && settings.dialog_loose_texture) { window.__mcvLT = settings.dialog_loose_texture.value; settings.dialog_loose_texture.set(false); } } catch (e) {}",
    '  newProject(Formats.optifine_entity);',
    '  let pr = null;',
    '  try { if (typeof Project === "object" && Project) pr = Project; } catch (e) {}',
    '  if (!pr) { try { pr = Blockbench.Project; } catch (e) {} }',
    '  if (pr) pr.name = P.name;',
    '  Formats.optifine_entity.codec.parse(P.cfg, "");',
    '  if (P.tex) { try {',
    '    let t = (typeof Texture !== "undefined" && Texture.all && Texture.all.length) ? Texture.all[0] : null;',
    '    if (!t) { t = new Texture({ name: P.name }).fromDataURL(P.tex); if (t) t.add(); }',
    '    if (t) {',
    '      if (P.texPath) { try { t.path = P.texPath; t.mode = "link"; if (t.generateFolder) t.generateFolder(P.texPath); } catch (e) {} }',
    '      try { t.name = (P.texName || P.name); } catch (e) {}',
    '      t.use_as_default = true;',
    '    }',
    '  } catch (e) {} }',
    "  if (P.planes && P.planes.length) { try {",
    "    const TMAP = {}, FLAT = {};",
    "    P.planes.forEach(function (pl) {",
    "      if (!pl || !pl.part) return;",
    "      let tx = null;",
    "      if (pl.reuse) { tx = (typeof Texture !== 'undefined' && Texture.all && Texture.all.length) ? Texture.all[0] : null; }",
    "      else if (pl.tex) { try { tx = new Texture({ name: pl.part }).fromDataURL(pl.tex); } catch (e) { tx = null; } try { if (tx && tx.add) tx.add(); } catch (e) {} }",
    "      if (!tx) return;",
    "      try { if (pl.texPath) { tx.path = pl.texPath; tx.mode = 'link'; if (tx.generateFolder) tx.generateFolder(pl.texPath); } } catch (e) {}",
    "      try { if (pl.uv && pl.uv.length === 2) { tx.uv_width = pl.uv[0]; tx.uv_height = pl.uv[1]; } } catch (e) {}",
    "      TMAP[pl.part] = tx; if (pl.flat) FLAT[pl.part] = 1;",
    "    });",
    "    const FACE_KEYS = ['north', 'south', 'east', 'west', 'up', 'down'];",
    "    try { (typeof Group !== 'undefined' && Group.all ? Group.all : []).forEach(function (g) { var gt = g && TMAP[g.name]; if (gt && gt.uuid) g.texture = gt.uuid; }); } catch (e) {}",
    "    (typeof Cube !== 'undefined' && Cube.all ? Cube.all : []).forEach(function (cube) {",
    "      const part = (cube.parent && cube.parent.name) || '';",
    "      const tx = TMAP[part]; if (!tx) return;",
    "      const flat = !!FLAT[part];",
    "      try { cube.box_uv = !flat; if (!flat) cube.uv_offset = [0, 0]; } catch (e) {}",
    "      FACE_KEYS.forEach(function (f) {",
    "        try {",
    "          const cf = cube.faces[f]; if (!cf) return;",
    "          if (flat && f !== 'north' && f !== 'south') { cf.texture = null; return; }",
    "          cf.texture = tx.uuid;",
    "          if (flat) { const fw = Math.abs(cube.to[0] - cube.from[0]) || (tx.uv_width || 16); const fh = Math.abs(cube.to[1] - cube.from[1]) || (tx.uv_height || 16); cf.uv = [0, 0, fw, fh]; }",
    "        } catch (e) {}",
    "      });",
    "      try { if (cube.preview_controller && cube.preview_controller.updateUV) cube.preview_controller.updateUV(cube); } catch (e) {}",
    "    });",
    "    try { (Cube.all || []).forEach(function (cb) { if (cb && cb.parent && cb.parent.name === 'wind') cb.visibility = false; }); } catch (e) {}",
    "  } catch (e) {} }",
    "  try { if (typeof window.__mcvLT === 'boolean' && typeof settings !== 'undefined' && settings.dialog_loose_texture) settings.dialog_loose_texture.set(window.__mcvLT); } catch (e) {}",
    '  try { if (window.BarItems && BarItems["mcv_cem_save"]) BarItems["mcv_cem_save"].delete(); } catch (e) {}',
  '  const a = new Action("mcv_cem_save", {',
    '    name: "保存到材质包",',
    '    description: "把当前 CEM 模型写回材质包 optifine/cem",',
    '    icon: "fa-save",',
    '    keybind: { key: 77, ctrl: true, alt: true, shift: true },',
    '    click() { try { window.__MCV_OUT = String(Formats.optifine_entity.codec.compile()); } catch (e) { window.__MCV_OUT = "ERR:" + String(e); } }',
    '  });',
  '  try { if (window.BarItems && BarItems["mcv_tex_save"]) BarItems["mcv_tex_save"].delete(); } catch (e) {}',
    '  try { MenuBar.addAction(a, "file"); } catch (e) {}',
'  const at = new Action("mcv_tex_save", {',
'    name: "保存贴图到材质包",',
'    description: "把贴图写回它在材质包里的原路径",',
'    icon: "fa-image",',
'    keybind: { key: 84, ctrl: true, alt: true, shift: true },',
'    click() { try { (Texture.all || []).forEach(t => { try { if (t && t.path) t.save(); } catch (e) {} }); if (Blockbench.showQuickMessage) Blockbench.showQuickMessage("贴图已保存到材质包", 3000); } catch (e) {} }',
'  });',
'  try { MenuBar.addAction(at, "file"); } catch (e) {}',
    '  try { if (Blockbench.showQuickMessage) Blockbench.showQuickMessage("已载入 CEM 模型 + 贴图 · 模型 Ctrl+Shift+Alt+M，贴图 Ctrl+Shift+Alt+T", 8000); } catch (e) {}',
    '  return JSON.stringify({ name: (pr && pr.name) || "", cubes: (typeof Cube !== "undefined" && Cube.all) ? Cube.all.length : 0, tex: (typeof Texture !== "undefined" && Texture.all) ? Texture.all.length : 0 });',
    '} catch (e) { return "ERR:" + String((e && e.stack) || e); }',
    '})()'
  ].join('\n');

  let out = '';
  try { out = String(await bbEval(code, 30000)); } catch (err) { return { ok: false, reason: 'inject-fail', message: String((err && err.message) || err) }; }
  if (out.indexOf('ERR:') === 0) return { ok: false, reason: 'inject-fail', message: out.slice(0, 400) };
  cemWatchStart(target, texRel);
  let info = {};
  try { info = JSON.parse(out) || {}; } catch (err) { }
  return { ok: true, skeleton, entity: hit.entity, key: hit.key, path: target, inPack: !!(p.packPath && p.packKind === 'dir'), cubes: info.cubes || 0, tex: info.tex || 0 };
});

ipcMain.handle('openPackFolder', async (e, kind) => {
  const dir = kind === 'out' ? PACK_OUT : PACK_HOME;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const r = await shell.openPath(dir);
    return { ok: !r, path: dir, reason: r || '' };
  } catch (err) { return { ok: false, reason: String((err && err.message) || err), path: dir }; }
});

ipcMain.handle('prepStatus', (e, ver) => PREP_STATE.get(ver) || { ver, status: 'idle', done: 0, total: 0 });

ipcMain.handle('overrides', async (e, rels) => {
  if (!gameDir) await ensureDir();
  const idx = await buildPackIndex();
  const out = {};
  for (const rel of (rels || [])) {
    const full = 'assets/minecraft/' + rel;
    const list = idx.byRel.get(full) || [];
    out[rel] = list.map(i => ({ label: idx.packs[i].label, kind: idx.packs[i].kind, path: idx.packs[i].path }));
  }
  const nsCount = new Map();
  let modAssets = 0, modPacks = 0;
  for (const pk of idx.packs) {
    if (pk.modAssets > 0) { modPacks++; modAssets += pk.modAssets; }
    for (const ns of (pk.namespaces || [])) if (ns !== 'minecraft') nsCount.set(ns, (nsCount.get(ns) || 0) + 1);
  }
  const nsTop = Array.from(nsCount.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
  return { gen: idx.gen, packs: idx.packs.length, files: idx.byRel.size, map: out, modPacks, modAssets, nsTop };
});

ipcMain.handle('locateInPack', async (e, packPath, kind, rel) => {
  if (!packPath || !rel) return { ok: false, reason: 'bad-args' };
  const fallbackRel = String(rel).replace(
    /^textures\/trims\/items\/(helmet|chestplate|leggings|boots)_trim_[^/]+\.png$/i,
    'textures/trims/items/$1_trim.png'
  );
  const candidates = fallbackRel !== rel ? [rel, fallbackRel] : [rel];
  try {
    if (kind === 'dir') {
      for (const candidate of candidates) {
        const entry = 'assets/minecraft/' + candidate;
        const p = path.join(packPath, entry.replace(/\//g, path.sep));
        if (fs.existsSync(p) && revealPath(p)) return { ok: true, path: p };
      }
      return { ok: false, reason: 'missing-in-dir', path: packPath };
    }
    const sub = path.basename(packPath).replace(/\.[^.]+$/, '');
    for (const candidate of candidates) {
      const entry = 'assets/minecraft/' + candidate;
      const out = saveDir(packPath, entry, sub);
      if (out && revealPath(out)) return { ok: true, path: out };
    }
    shell.showItemInFolder(packPath);
    return { ok: false, reason: 'missing-in-archive', path: packPath };
  } catch (err) { return { ok: false, reason: 'error' }; }
});

  const COLORS = ['white','orange','magenta','light_blue','yellow','lime','pink','gray',
    'light_gray','cyan','purple','blue','brown','green','red','black'];
  function entityIconCandidates(id) {
    const out = [];
    for (const c of COLORS) {
      if (id === c + '_bed') out.push('textures/entity/bed/' + c + '.png');
      if (id === c + '_shulker_box') out.push('textures/entity/shulker/shulker_' + c + '.png');
    }
    if (id === 'chest') out.push('textures/entity/chest/normal.png');
    if (id === 'ender_chest') out.push('textures/entity/chest/ender.png');
    if (/_(head|skull)$/.test(id)) {
      const mob = id.replace(/_(head|skull)$/, '');
      out.push('textures/entity/' + mob + '/' + mob + '.png');
      const m2 = mob.replace(/^zombie_/, '');
      out.push('textures/entity/' + m2 + '/' + m2 + '.png');
    }
    if (/_(banner|wall_banner)$/.test(id)) out.push('textures/entity/banner/base.png');
    return out;
  }
  const JSON_CACHE = new Map();
  ipcMain.handle('readJarJson', async (e, ver, rel) => {
    if (!jarIndex) buildIndex();
    const jar = jarIndex[ver];
    if (!jar) return null;
    const key = jar + '|' + rel;
    if (JSON_CACHE.has(key)) return JSON_CACHE.get(key);
    let out = null;
    try {
      const buf = findEntry(readJar(jar), 'assets/minecraft/' + rel);
      if (buf) out = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
    } catch (err) { out = null; }
    JSON_CACHE.set(key, out);
    return out;
  });

  ipcMain.handle('iconFallback', async (e, ver, id) => {
    if (!jarIndex) buildIndex();
    const order = [ver].concat(Object.keys(jarIndex || {}).sort().reverse());
    for (const v of order) {
      const jar = jarIndex[v];
      if (!jar) continue;
      const all = new Set(listNames(readJar(jar)));
      for (const rel of entityIconCandidates(id)) {
        if (all.has('assets/minecraft/' + rel)) return { ver: v, rel };
      }
    }
    return null;
  });

const ENTITY_ALIAS = { snow_golem: 'snowman', ender_dragon: 'enderdragon' };
const ENTITY_FILE_ALIAS = {
  zombie_horse: ['assets/minecraft/textures/entity/horse/horse_zombie.png'],
  skeleton_horse: ['assets/minecraft/textures/entity/horse/horse_skeleton.png'],
  mooshroom: ['assets/minecraft/textures/entity/cow/red_mooshroom.png', 'assets/minecraft/textures/entity/cow/brown_mooshroom.png', 'assets/minecraft/textures/entity/cow/mooshroom.png'],
  elder_guardian: ['assets/minecraft/textures/entity/guardian_elder.png', 'assets/minecraft/textures/entity/guardian/elder_guardian.png'],
  magma_cube: ['assets/minecraft/textures/entity/slime/magmacube.png', 'assets/minecraft/textures/entity/slime/magma_cube.png'],
  polar_bear: ['assets/minecraft/textures/entity/bear/polarbear.png', 'assets/minecraft/textures/entity/bear/polar_bear.png'],
  tropical_fish: ['assets/minecraft/textures/entity/fish/tropical_a.png', 'assets/minecraft/textures/entity/fish/tropical_b.png'],
  ender_dragon: ['assets/minecraft/textures/entity/enderdragon/dragon.png'],
  horse: [
    'assets/minecraft/textures/entity/horse/horse_white.png',
    'assets/minecraft/textures/entity/horse/horse_creamy.png',
    'assets/minecraft/textures/entity/horse/horse_chestnut.png',
    'assets/minecraft/textures/entity/horse/horse_brown.png',
    'assets/minecraft/textures/entity/horse/horse_black.png',
    'assets/minecraft/textures/entity/horse/horse_gray.png',
    'assets/minecraft/textures/entity/horse/horse_darkbrown.png'
  ]
};
const ENTITY_SKIP_FOLDERS = new Set(['banner', 'shield', 'armor', 'particle']);

function entityHitList(names, mob) {
  const low = String(mob || '').toLowerCase();
  const alias = ENTITY_ALIAS[low] || low;
  const wanted = ENTITY_FILE_ALIAS[low] || [];
  if (wanted.length) {
    const hit = names.filter(n => wanted.indexOf(n) >= 0).map(n => n.replace(/^assets\/minecraft\//, ''));
    if (hit.length) return hit;
  }
  const exact = [], fallback = [];
  for (const n of names) {
    if (!/\.png$/i.test(n)) continue;
    const rel = n.replace(/^assets\/minecraft\//, '');
    const parts = rel.slice('textures/entity/'.length).split('/');
    const base = parts[parts.length - 1].replace(/\.png$/i, '');
    const folder = parts.length > 1 ? parts[0] : '';
    if (ENTITY_SKIP_FOLDERS.has(folder)) continue;
    /* 先精确文件名：cow 只拿 cow.png，不把 mooshroom 算成 cow；
       wither_skeleton 只拿 wither_skeleton，不拿 skeleton。 */
    if (base === low || base === alias) exact.push(rel);
    else if (folder === low || folder === alias) fallback.push(rel);
  }
  return exact.length ? exact : fallback;
}

function entityFileNames(jar, packPath, packKind) {
  let names = ENTITY_NAMES.get(jar);
  if (!names) {
    let all = [];
    try { all = listNames(readJar(jar)); } catch (err) { all = []; }
    names = all.filter(n => n.indexOf('assets/minecraft/textures/entity/') === 0);
    ENTITY_NAMES.set(jar, names);
  }
  let packNamesList = [];
  if (packPath) {
    try {
      packNamesList = [...packNames(packPath, packKind === 'dir' ? 'dir' : 'archive')].map(n => {
        const s = String(n).replace(/\\/g, '/');
        return s.indexOf('assets/') === 0 ? s : 'assets/minecraft/' + s;
      }).filter(n => n.indexOf('assets/minecraft/textures/entity/') === 0);
    } catch (err) { packNamesList = []; }
  }
  const packSet = new Set(packNamesList);
  const merged = packNamesList.concat(names.filter(n => !packSet.has(n)));
  return { names: merged, packFiles: packNamesList.map(n => n.replace(/^assets\/minecraft\//, '')) };
}

ipcMain.handle('entityTextures', async (e, ver, mob, packPath, packKind) => {
  if (!mob) return { files: [], total: 0 };
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { files: [], total: 0, reason: 'no-jar' };
  const { names, packFiles } = entityFileNames(jar, packPath, packKind);
  const hits = entityHitList(names, mob);
  return { files: hits.slice(0, 64), total: hits.length, packFiles, jar };
});

/* 通用目录列举：给「其他实体」详情列出某个贴图目录/前缀下的全部 png */
const JAR_ALL_NAMES = new Map();
ipcMain.handle('jarList', async (e, ver, prefix) => {
  if (!prefix) return { files: [], total: 0 };
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { files: [], total: 0, reason: 'no-jar' };
  let all = JAR_ALL_NAMES.get(jar);
  if (!all) {
    try { all = listNames(readJar(jar)); } catch (err) { all = []; }
    JAR_ALL_NAMES.set(jar, all);
  }
  const pre = 'assets/minecraft/' + String(prefix).replace(/^\/+/, '');
  const hits = all.filter(n => n.indexOf(pre) === 0 && /\.png$/i.test(n)).map(n => n.replace(/^assets\/minecraft\//, ''));
  return { files: hits.slice(0, 300), total: hits.length };
});

ipcMain.handle('entityMobs', async (e, ver, mobs, packPath, packKind) => {
  if (!Array.isArray(mobs) || !mobs.length) return {};
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return {};
  const { names, packFiles } = entityFileNames(jar, packPath, packKind);
  const out = {};
  for (const mob of mobs) {
    const hits = entityHitList(names, mob);
    if (hits.length) out[mob] = { files: hits.slice(0, 64), total: hits.length, packFiles };
  }
  return out;
});

/* ── 界面贴图：textures/gui/** 下全部 png（原版 jar + 选中资源包） ────────── */
const GUI_PREFIX = 'assets/minecraft/textures/gui/';
function packGuiNames(packPath, packKind) {
  if (!packPath) return [];
  let list = [];
  try { list = [...packNames(packPath, packKind === 'dir' ? 'dir' : 'archive')]; } catch (err) { return []; }
  return list.map(n => {
    const s = String(n).replace(/\\/g, '/');
    return s.indexOf('assets/') === 0 ? s : 'assets/minecraft/' + s;
  }).filter(n => n.indexOf(GUI_PREFIX) === 0 && /\.png$/i.test(n));
}

ipcMain.handle('guiTextures', async (e, ver, packPath, packKind) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { ok: false, reason: 'no-jar', files: [], packFiles: [], total: 0 };
  let jarNames = [];
  try { jarNames = listNames(readJar(jar)); } catch (err) { jarNames = []; }
  const packList = packGuiNames(packPath, packKind);
  const packSet = new Set(packList);
  const inGui = n => n.indexOf(GUI_PREFIX) === 0 && /\.png$/i.test(n);
  const all = packList.concat(jarNames.filter(n => inGui(n) && !packSet.has(n)));
  const strip = n => n.replace(/^assets\/minecraft\//, '');
  const files = [...new Set(all.map(strip))].sort();
  const packFiles = [...new Set(packList.map(strip))];
  return { ok: true, files, packFiles, total: files.length, jar };
});

ipcMain.handle('armorSets', async (e, ver, packPath, packKind) => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  const jar = jarIndex[ver];
  if (!jar) return { ok: false, reason: 'no-jar', sets: [] };
  let jarNames = [];
  try { jarNames = listNames(readJar(jar)); } catch (err) { jarNames = []; }
  let packList = [];
  if (packPath) {
    try { packList = [...packNames(packPath, packKind === 'dir' ? 'dir' : 'archive')]; } catch (err) { packList = []; }
    packList = packList.map(n => {
      const s = String(n).replace(/\\/g, '/');
      return s.indexOf('assets/') === 0 ? s : 'assets/minecraft/' + s;
    });
  }
  const all = new Set([].concat(jarNames, packList));
  const has = rel => all.has('assets/minecraft/' + rel);
  const abs = rel => 'assets/minecraft/' + rel;
  const buckets = { humanoid: [], humanoidLeg: [], old1: [], old2: [], elytra: [], horse: [], wolf: [], nautilus: [], happy_ghast: [], llama: [], saddle: [], cape: [] };
  for (const f of all) {
    if (f.indexOf('/textures/entity/equipment/humanoid/') >= 0) buckets.humanoid.push(f);
    else if (f.indexOf('/textures/entity/equipment/humanoid_leggings/') >= 0) buckets.humanoidLeg.push(f);
    else if (/\/textures\/models\/armor\/[^/]+_layer_1(?:_overlay)?\.png$/.test(f)) buckets.old1.push(f);
    else if (/\/textures\/models\/armor\/[^/]+_layer_2(?:_overlay)?\.png$/.test(f)) buckets.old2.push(f);
    else if (/\/textures\/entity\/(?:equipment\/wings\/elytra|elytra)\.png$/.test(f)) buckets.elytra.push(f);
    else if (/\/textures\/entity\/(?:equipment\/horse_body\/|horse\/armor\/horse_armor_)/.test(f)) buckets.horse.push(f);
    else if (/\/textures\/entity\/(?:equipment\/wolf_body\/|wolf\/wolf_armor)/.test(f)) buckets.wolf.push(f);
    else if (f.indexOf('/textures/entity/equipment/nautilus_body/') >= 0) buckets.nautilus.push(f);
    else if (f.indexOf('/textures/entity/equipment/happy_ghast_body/') >= 0) buckets.happy_ghast.push(f);
    else if (/\/textures\/entity\/(?:equipment\/llama_body\/|llama\/decor\/)/.test(f)) buckets.llama.push(f);
    else if (/\/textures\/entity\/.*_saddle\/saddle\.png$/.test(f)) buckets.saddle.push(f);
    else if (/\/textures\/entity\/.*cape\.png$/i.test(f)) buckets.cape.push(f);
  }
  const baseOf = f => String(f).split('/').pop().replace(/\.png$/i, '');
  const pickByBase = (arr, names) => arr.filter(f => names.indexOf(baseOf(f)) >= 0);
  const relsHas = rels => rels.filter(rel => has(rel)).map(abs);
  const itemModelPaths = id => {
    const out = [];
    for (const rel of ['models/item/' + id + '.json', 'items/' + id + '.json']) if (has(rel)) out.push(abs(rel));
    return [...new Set(out)];
  };
  const itemTexturePaths = id => relsHas(['textures/item/' + id + '.png']);
  const sets = new Map();
  const add = (id, slot, material, worn, equipment, label, icon, itemModels, itemTextures, extra) => {
    if (!id) return;
    const w = [...new Set(worn || [])];
    const eq = [...new Set(equipment || [])];
    const im = [...new Set(itemModels || [])];
    const it = [...new Set(itemTextures || [])];
    if (!w.length && !im.length && !it.length) return;
    const x = extra || {};
    sets.set(id, {
      id, key: id, slot, material, label: label || '', icon: icon || id,
      kind: x.kind || 'armor', slotName: x.slotName || '', specialOrder: x.specialOrder || 0,
      note: x.note || '',
      worn: w, equipment: eq, itemModels: im, itemTextures: it, item: [...im, ...it]
    });
  };
  const addSpecial = (id, label, wornCandidates, opts) => {
    const o = opts || {};
    const w = relsHas(wornCandidates || []);
    const im = o.itemModel === false ? [] : itemModelPaths(o.itemModel || id);
    const it = relsHas(o.itemTextures || []);
    add(id, 'special', 'special', w, [], label, o.icon || id, im, it, Object.assign({ kind: 'special' }, o));
  };
  const mats = [
    ['leather', 'leather', 'leather'], ['chainmail', 'chainmail', 'chainmail'],
    ['copper', 'copper', 'copper'], ['gold', 'golden', 'gold'],
    ['iron', 'iron', 'iron'], ['diamond', 'diamond', 'diamond'],
    ['netherite', 'netherite', 'netherite'], ['turtle_scute', 'turtle', 'turtle']
  ];
  for (const [mat, prefix, oldMat] of mats) {
    for (const slot of ['helmet', 'chestplate', 'leggings', 'boots']) {
      if (mat === 'turtle_scute' && slot !== 'helmet') continue;
      const id = mat === 'turtle_scute' ? 'turtle_helmet' : prefix + '_' + slot;
      if (!has('models/item/' + id + '.json') && !has('textures/item/' + id + '.png')) continue;
      const worn = [];
      if (slot === 'leggings') {
        worn.push(...pickByBase(buckets.humanoidLeg, [mat, mat + '_overlay']));
        worn.push(...pickByBase(buckets.old2, [oldMat + '_layer_2', oldMat + '_layer_2_overlay']));
      } else {
        worn.push(...pickByBase(buckets.humanoid, [mat, mat + '_overlay']));
        worn.push(...pickByBase(buckets.old1, [oldMat + '_layer_1', oldMat + '_layer_1_overlay']));
      }
      const equipment = has('equipment/' + mat + '.json') ? [abs('equipment/' + mat + '.json')] : [];
      add(id, slot, mat, worn, equipment, '', id, itemModelPaths(id), itemTexturePaths(id));
    }
  }
  const horseArmor = [
    ['leather_horse_armor', 'leather'], ['iron_horse_armor', 'iron'],
    ['golden_horse_armor', 'gold'], ['diamond_horse_armor', 'diamond'],
    ['copper_horse_armor', 'copper'], ['netherite_horse_armor', 'netherite']
  ];
  for (const [id, mat] of horseArmor) {
    const worn = buckets.horse.filter(f => baseOf(f) === mat || baseOf(f) === 'horse_armor_' + mat);
    add(id, 'horse', mat, worn, [], '', id, itemModelPaths(id), itemTexturePaths(id));
  }
  add('wolf_armor', 'wolf', 'wolf', buckets.wolf,
    has('equipment/wolf_armor.json') ? [abs('equipment/wolf_armor.json')] : [],
    '', 'wolf_armor', itemModelPaths('wolf_armor'), itemTexturePaths('wolf_armor'));
  const nautilusArmor = [
    ['copper_nautilus_armor', 'copper'],
    ['iron_nautilus_armor', 'iron'],
    ['golden_nautilus_armor', 'gold'],
    ['diamond_nautilus_armor', 'diamond'],
    ['netherite_nautilus_armor', 'netherite']
  ];
  for (const [id, mat] of nautilusArmor) {
    const worn = buckets.nautilus.filter(f => baseOf(f) === mat);
    add(id, 'nautilus', mat, worn, [], '', id, itemModelPaths(id), itemTexturePaths(id), { slotName: '鹦鹉螺铠' });
  }

  const harnessColors = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
  for (const color of harnessColors) {
    const id = color + '_harness';
    const worn = buckets.happy_ghast.filter(f => baseOf(f) === id);
    const equipment = has('equipment/' + id + '.json') ? [abs('equipment/' + id + '.json')] : [];
    add(id, 'happy_ghast', color, worn, equipment, '', id, itemModelPaths(id), itemTexturePaths(id), { slotName: '乐魂挽具' });
  }

  /* 头颅/南瓜/鞘翅/盾牌/披风/鞍：穿在身上的特殊装备。
     头颅没有独立物品贴图，物品模型是 template_skull，预览用实体贴图；
     披风来自玩家皮肤/披风服务，资源包里没有独立文件。 */
  const headWorn = {
    zombie_head: 'textures/entity/zombie/zombie.png',
    skeleton_skull: 'textures/entity/skeleton/skeleton.png',
    wither_skeleton_skull: 'textures/entity/skeleton/wither_skeleton.png',
    creeper_head: 'textures/entity/creeper/creeper.png',
    piglin_head: 'textures/entity/piglin/piglin.png',
    dragon_head: 'textures/entity/enderdragon/dragon.png',
    player_head: 'textures/entity/player/wide/steve.png'
  };
  const headNames = {
    zombie_head: '僵尸头', skeleton_skull: '骷髅头', wither_skeleton_skull: '凋灵骷髅头',
    creeper_head: '苦力怕头', piglin_head: '猪灵头', dragon_head: '龙首', player_head: '玩家头'
  };
  addSpecial('carved_pumpkin', '雕刻南瓜', ['textures/block/carved_pumpkin.png'], {
    itemTextures: ['textures/block/carved_pumpkin.png'], slotName: '头部', specialOrder: 1,
    note: '雕刻南瓜的物品模型引用方块模型，穿戴时使用方块贴图。'
  });
  for (const [id, label] of Object.entries(headNames)) {
    addSpecial(id, label, [headWorn[id]], {
      slotName: '头部', specialOrder: 2,
      note: '头颅没有独立物品贴图，物品模型为 template_skull；穿戴预览使用实体贴图' + (id === 'player_head' ? '（玩家皮肤）' : '') + '。'
    });
  }
  addSpecial('elytra', '鞘翅', ['textures/entity/elytra.png', 'textures/entity/equipment/wings/elytra.png'], {
    itemTextures: ['textures/item/elytra.png'], slotName: '背部', specialOrder: 9,
    note: '鞘翅的穿戴贴图是翅膀贴图；物品模型是 item/elytra.json。'
  });
  addSpecial('shield', '盾牌', ['textures/entity/shield_base.png', 'textures/entity/shield/base.png', 'textures/entity/shield_base_nopattern.png'], {
    itemTextures: [], slotName: '副手', specialOrder: 10,
    note: '盾牌物品由实体渲染，没有独立物品贴图；这里显示盾面基础贴图，花纹在 entity/shield/ 下。'
  });
  addSpecial('cape', '披风', ['textures/entity/player/wide/steve.png', 'textures/entity/player/slim/alex.png'], {
    itemModel: false, itemTextures: [], slotName: '披风', specialOrder: 11,
    note: '原版披风来自玩家皮肤/披风服务，资源包里没有独立的披风模型或贴图；这里用玩家皮肤作参考。'
  });
  addSpecial('saddle', '鞍', ['textures/entity/pig/pig_saddle.png', 'textures/entity/equipment/pig_saddle/saddle.png', 'textures/entity/equipment/horse_saddle/saddle.png'], {
    itemTextures: ['textures/item/saddle.png'], slotName: '鞍', specialOrder: 12,
    note: '鞍是生物穿戴装备；物品模型/贴图是 item/saddle，穿戴贴图按猪/马取对应鞍贴图。'
  });
  const slotOrder = { helmet: 0, chestplate: 1, leggings: 2, boots: 3, horse: 8, wolf: 9, nautilus: 10, happy_ghast: 11, special: 20 };
  const matOrder = { leather: 0, chainmail: 1, copper: 2, gold: 3, iron: 4, diamond: 5, netherite: 6, turtle_scute: 7, wolf: 8, saddle: 9 };
  const horseOrder = ['leather', 'iron', 'gold', 'diamond', 'netherite', 'copper'];
  const list = [...sets.values()].sort((a, b) => {
    const sa = slotOrder[a.slot] ?? 99, sb = slotOrder[b.slot] ?? 99;
    if (sa !== sb) return sa - sb;
    if (a.slot === 'special' || b.slot === 'special') {
      return (a.specialOrder || 0) - (b.specialOrder || 0) || a.key.localeCompare(b.key);
    }
    if (a.slot === 'horse') return horseOrder.indexOf(a.material) - horseOrder.indexOf(b.material);
    if (a.slot === 'happy_ghast') return harnessColors.indexOf(a.material) - harnessColors.indexOf(b.material);
    const ma = matOrder[a.material] ?? 99, mb = matOrder[b.material] ?? 99;
    if (ma !== mb) return ma - mb;
    return a.key.localeCompare(b.key);
  }).map(s => ({
    ...s,
    total: new Set([].concat(s.worn, s.equipment, s.itemModels || [], s.itemTextures || [])).size
  }));
  return { ok: true, sets: list };
});

ipcMain.handle('openPath', async (e, p) => {
  try {
    const abs = path.resolve(String(p || ''));
    if (!abs) return 'invalid';
    const st = await fs.promises.stat(abs).catch(() => null);
    if (!st) return 'not-found';
    /* 只允许打开已存在的文件/目录；拒绝可执行与脚本类扩展名，防止渲染进程被利用后拉起任意程序 */
    if (st.isFile() && /\.(exe|bat|cmd|ps1|psm1|msi|scr|com|vbs|vbe|js|jse|wsf|wsh|lnk|hta|reg|msc|cpl|jar)$/i.test(abs)) return 'blocked';
    return await shell.openPath(abs);
  } catch (err) {
    return String((err && err.message) || err);
  }
});

ipcMain.handle('openUrl', async (e, url) => {
  try {
    const u = String(url || '');
    if (!/^https?:\/\//i.test(u)) return { ok: false, reason: 'bad-url' };
    await shell.openExternal(u);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

ipcMain.handle('pickDir', async (e, title) => {
  const r = await dialog.showOpenDialog({ title: title || '选择文件夹', properties: ['openDirectory'] });
  return r.canceled ? '' : r.filePaths[0];
});

ipcMain.handle('game', async () => {
  if (!gameDir) await ensureDir();
  if (!jarIndex) buildIndex();
  return { dir: gameDir, dirs: gameDirs.slice(), versions: Object.keys(jarIndex || {}).sort(), autoScan: bootScan };
});

ipcMain.handle('scanGames', async () => {
  try {
    const r = await discoverGameDirs();
    const before = new Set(gameDirs.map(d => d.toLowerCase()));
    const map = new Map();
    for (const d of [...gameDirs, ...(gameDir ? [gameDir] : []), ...r.dirs]) {
      if (!d) continue;
      const key = String(d).toLowerCase();
      if (!map.has(key) && looksLikeGameDir(d)) map.set(key, d);
    }
    const dirs = [...map.values()];
    dirs.sort((a, b) => {
      if (a.toLowerCase() === gameDir.toLowerCase()) return -1;
      if (b.toLowerCase() === gameDir.toLowerCase()) return 1;
      return 0;
    });
    const added = dirs.filter(d => !before.has(d.toLowerCase())).length;
    gameDirs = dirs;
    if (!gameDir && dirs[0]) gameDir = dirs[0];
    writeSettings({ ...readSettings(), gameDir, gameDirs });
    jarCache.clear();
    PLIST = null;
    PACK_NAMES.clear();
    buildIndex();
    return {
      ok: true,
      dirs: gameDirs.slice(),
      versions: Object.keys(jarIndex || {}).sort(),
      added,
      scanned: r.scanned,
      elapsedMs: r.elapsedMs
    };
  } catch (err) {
    return { ok: false, reason: String((err && err.message) || err) };
  }
});

/* 启动时只查常见位置和桌面快捷方式，不做全盘扫描；找不到就等用户点
   「模型 → Blockbench」时再手动选 exe（app.js 会弹 pickBlockbench），
   避免首启/每次开机扫磁盘，也避免把「没扫完」误记成「没装」。 */
async function scanBlockbenchAtStartup() {
  if (readSettings().blockbenchPath) return null;
  const hit = findBlockbenchExe();
  if (hit) {
    writeSettings({ ...readSettings(), blockbenchPath: hit, blockbenchScanned: true });
    return hit;
  }
  return null;
}

app.whenReady().then(async () => {
  if (process.argv.indexOf('--download-icons') >= 0) { await runIconDownloadMode(); return; }
  /* 安装程序装完会调一次：把 PS 位置直接写进设置，用户头一次点按钮就秒开 */
  if (process.argv.indexOf('--detect-ps') >= 0) { await findPhotoshopExe({ deep: true, budgetMs: 45000 }); app.quit(); return; }
  await migrateUserData(DATA_OLD, USER);
  if (LEGACY_DATA_DIR !== USER) await migrateUserData(LEGACY_DATA_DIR, USER);
  initGameDir();
  if (!gameDir) await autoScanAtStartup();
  if (gameDir && !jarIndex) buildIndex();
  registerTexProtocol();
  registerIconProtocol();
  registerPackProtocol();
  createWindow();
  scanBlockbenchAtStartup().catch(() => { });
  scanPhotoshopAtStartup().catch(() => { });
  setTimeout(migrateLegacyExtract, 1500);
  ensureDir().then(ok => { if (ok && !Object.keys(jarIndex || {}).length) buildIndex(); });
});
app.on('window-all-closed', () => { app.quit(); });


