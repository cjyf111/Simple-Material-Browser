#!/usr/bin/env node
/*
 * 图标对比工具（开发期专用，不随软件发布）
 *
 * 用途：把软件当前用 jar 生成的图标，和一套参考图（IconExporter 导出目录，
 * 或者旧的第三方图标缓存目录）按物品 ID 排在一起，生成 compare.html。
 *
 * 用法：
 *   node tools/icon-compare.js --app "C:\...\数据\icons\26.3" --ref "C:\...\icon-exports-x128" --out "C:\...\compare"
 *   node tools/icon-compare.js --app "C:\...\26.3" --ref "C:\...\icons\26.3" --out "C:\...\compare-old"
 *
 * --app 与 --ref 都可以是：
 *   1) 一个目录，里面有 index.json（软件自己的图标缓存）：用 ids + iconKey(id).png
 *   2) 一个目录，里面是 IconExporter 导出的 PNG：按文件名匹配 ID
 *      （支持 diamond_sword.png / minecraft_diamond_sword.png / 子目录）
 *
 * 注意：参考图只用于开发期对比，不要打包进安装包，也不要发布。
 */
'use strict';

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app') out.app = argv[++i];
    else if (a === '--ref') out.ref = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--ids') out.ids = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--limit') out.limit = parseInt(argv[++i], 10);
    else if (a === '-h' || a === '--help') out.help = true;
  }
  return out;
}

function fnvKey(s) {
  let h = 2166136261 >>> 0;
  const t = String(s);
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0') + t.length.toString(16);
}

function readIndex(dir) {
  const p = path.join(dir, 'index.json');
  if (!fs.existsSync(p)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!Array.isArray(j.ids)) return null;
    return j;
  } catch (e) {
    return null;
  }
}

// 目录里的 PNG：文件名 -> 绝对路径
function listPng(dir) {
  const map = new Map();
  const walk = d => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.png$/i.test(ent.name)) map.set(ent.name.toLowerCase(), p);
    }
  };
  walk(dir);
  return map;
}

function normalizeId(name) {
  let n = name.replace(/\.png$/i, '').toLowerCase();
  n = n.replace(/^minecraft[:._-]/, '');
  return n;
}

// 给一个目录建立 id -> 图片路径
function buildRefMap(dir) {
  const map = new Map();
  const idx = readIndex(dir);
  if (idx) {
    // 软件自己的缓存：文件名是 iconKey(id).png
    const png = new Map();
    const walk = d => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) walk(p);
        else if (/\.png$/i.test(ent.name)) png.set(ent.name.toLowerCase(), p);
      }
    };
    walk(dir);
    for (const id of idx.ids) {
      const f = png.get((fnvKey(id) + '.png').toLowerCase());
      if (f) map.set(id, f);
    }
    return map;
  }
  // IconExporter 导出目录：文件名匹配 ID
  const png = new Map();
  const walk = d => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.png$/i.test(ent.name)) png.set(normalizeId(ent.name), p);
    }
  };
  walk(dir);
  for (const [id, p] of png) map.set(id, p);
  return map;
}

function copyTo(src, destDir, destName) {
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, destName);
  fs.copyFileSync(src, dest);
  return dest;
}

function main() {
  const a = parseArgs(process.argv);
  if (a.help || !a.app || !a.ref || !a.out) {
    console.log('usage: node tools/icon-compare.js --app <app icon dir> --ref <reference dir> --out <output dir> [--ids id1,id2] [--limit N]');
    process.exit(a.help ? 0 : 2);
  }

  const appIdx = readIndex(a.app);
  if (!appIdx) {
    console.error('app 目录里没有 index.json: ' + a.app);
    process.exit(2);
  }
  const refMap = buildRefMap(a.ref);
  const appPng = new Map();
  for (const ent of fs.readdirSync(a.app)) {
    if (/\.png$/i.test(ent)) appPng.set(ent.toLowerCase(), path.join(a.app, ent));
  }

  let ids = (a.ids && a.ids.length) ? a.ids : appIdx.ids.slice();
  ids = ids.filter(id => appPng.has((fnvKey(id) + '.png').toLowerCase()));
  if (a.limit > 0) ids = ids.slice(0, a.limit);

  const outDir = path.resolve(a.out);
  const oldDir = path.join(outDir, 'ref');
  const newDir = path.join(outDir, 'app');
  fs.mkdirSync(oldDir, { recursive: true });
  fs.mkdirSync(newDir, { recursive: true });

  const rows = [];
  let withRef = 0;
  for (const id of ids) {
    const appFile = appPng.get((fnvKey(id) + '.png').toLowerCase());
    if (!appFile) continue;
    const nf = fnvKey(id) + '.png';
    copyTo(appFile, newDir, nf);
    let rf = null;
    if (refMap.has(id)) {
      const src = refMap.get(id);
      rf = path.join(oldDir, nf);
      fs.copyFileSync(src, rf);
      withRef++;
    }
    rows.push({ id, ref: rf ? 'ref/' + nf : '', app: 'app/' + nf });
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!doctype html><meta charset="utf-8"><title>图标对比 ${rows.length}</title>
<style>
body{background:#1e1e1e;color:#ddd;font:13px/1.4 "Microsoft YaHei",sans-serif;margin:16px}
h1{font-size:16px} .meta{color:#999;margin-bottom:12px}
table{border-collapse:collapse} td,th{border-bottom:1px solid #333;padding:4px 8px;text-align:center;vertical-align:middle}
th{position:sticky;top:0;background:#252526;z-index:1} td.id{font-family:Consolas,monospace;font-size:12px;color:#9cdcfe;text-align:left;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
img{width:96px;height:96px;image-rendering:pixelated;background:#111;border:1px solid #3a3a3a}
.ph{width:96px;height:96px;line-height:96px;color:#555;border:1px dashed #444}
</style>
<h1>图标对比：${rows.length} 个（有参考图 ${withRef}）</h1>
<div class="meta">左：参考图（IconExporter 或旧第三方缓存） · 右：软件当前 jar 生成</div>
<table><tr><th>ID</th><th>参考</th><th>当前</th></tr>
${rows.map(r => `<tr><td class="id" title="${esc(r.id)}">${esc(r.id)}</td><td>${r.ref ? `<img src="${esc(r.ref)}" loading="lazy">` : '<div class="ph">无</div>'}</td><td><img src="${esc(r.app)}" loading="lazy"></td></tr>`).join('\n')}
</table>`;
  fs.writeFileSync(path.join(outDir, 'compare.html'), html, 'utf8');
  console.log('wrote ' + path.join(outDir, 'compare.html') + ' rows=' + rows.length + ' withRef=' + withRef);
}

main();
