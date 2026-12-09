/* 等轴测方块/物品图标渲染器：纯前端、零依赖。
   输入：版本目录 + 模型 JSON 路径，输出 <canvas>。
   支持：elements 方块模型、parent 继承、element rotation、#texture 引用、
         物品模型（items/<id>.json 优先，其次 models/item/<id>.json）、
         grass/foliage/water 染色、display.gui 忽略（固定等轴测）。 */
(function () {
  'use strict';

  const ANG = Math.PI / 6;
  const CX = Math.cos(ANG);
  const CY = Math.sin(ANG);

  const FACE_BRIGHT = { up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };
  const FACE_NORMAL = {
    up: [0, 1, 0], down: [0, -1, 0],
    north: [0, 0, -1], south: [0, 0, 1],
    east: [1, 0, 0], west: [-1, 0, 0]
  };

  /* 游戏里的群系默认色（平原/森林/水），用于没有客户端 tint 数据的场景 */
  const TINT = { grass: '#91BD59', foliage: '#59AE30', water: '#3F76E4' };

  const TREE = new Map();      // ver|path -> {elements,textures}
  const ICON = new Map();      // ver|model|size|tint -> canvas|null
  const INFLIGHT = new Map();  // 同上，渲染中的 Promise
  const IMG = new Map();       // url -> Promise<Image|null>
  const TINTED = new Map();    // url|color -> Promise<canvas|null>
  const LAYER = new Map();     // ver|layers|size|tint -> Promise<canvas|null>

  const encSeg = s => String(s).split('/').map(encodeURIComponent).join('/');
  const texUrl = (ver, rel) => 'mcimg://v/' + encodeURIComponent(ver) + '/' + encSeg(rel);

  function readJson(ver, rel) {
    try {
      if (!window.mcapi || !window.mcapi.readJarJson) return Promise.resolve(null);
      const p = window.mcapi.readJarJson(ver, rel);
      return p && p.catch ? p.catch(() => null) : Promise.resolve(p);
    } catch (e) { return Promise.resolve(null); }
  }

  function loadImage(ver, rel) {
    const url = texUrl(ver, rel);
    if (IMG.has(url)) return IMG.get(url);
    const p = new Promise(resolve => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
    IMG.set(url, p);
    return p;
  }

  function tintedTex(ver, rel, color) {
    if (!color) return loadImage(ver, rel);
    const key = texUrl(ver, rel) + '|' + color;
    if (TINTED.has(key)) return TINTED.get(key);
    const p = loadImage(ver, rel).then(im => {
      if (!im) return null;
      const w = im.naturalWidth || 16, h = im.naturalHeight || 16;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(im, 0, 0);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'destination-in';
      x.drawImage(im, 0, 0);
      x.globalCompositeOperation = 'source-over';
      return c;
    }).catch(() => null);
    TINTED.set(key, p);
    return p;
  }

  function loadTree(ver, rel) {
    const key = ver + '|' + rel;
    if (TREE.has(key)) return TREE.get(key);
    const p = (async () => {
      const j = await readJson(ver, 'models/' + rel + '.json');
      if (!j) return null;
      let base = null;
      let textures = j.textures || {};
      let elements = j.elements || null;
      let parent = j.parent ? String(j.parent).replace(/^minecraft:/, '') : '';
      if (parent && parent !== 'builtin/generated' && parent !== 'builtin/entity') {
        base = await loadTree(ver, parent);
        if (base) {
          if (base.textures) textures = Object.assign({}, base.textures, textures);
          if (!elements && base.elements) elements = base.elements;
        }
      }
      return {
        elements: elements || null,
        textures,
        guiLight: j.gui_light || (base && base.guiLight) || 'side',
        display: j.display || (base && base.display) || null,
        entity: j.parent === 'builtin/entity' || !!(base && base.entity)
      };
    })();
    TREE.set(key, p);
    return p;
  }

  function resolveTex(tree, ref, depth) {
    if (!ref || !tree || !tree.textures) return null;
    if (typeof ref === 'object') ref = ref.sprite || ref.texture || null;
    if (!ref) return null;
    depth = depth || 0;
    if (depth > 10) return null;
    let s = String(ref).replace(/^minecraft:/, '');
    if (s.charAt(0) === '#') return resolveTex(tree, tree.textures[s.slice(1)], depth + 1);
    if (/\.png$/.test(s)) return s;
    return 'textures/' + s + '.png';
  }

  function tintColor(type) {
    if (!type) return null;
    if (/foliage/i.test(type)) return TINT.foliage;
    if (/water/i.test(type)) return TINT.water;
    if (/grass/i.test(type)) return TINT.grass;
    return null;                 /* 皮革/红石等未知 tint 宁可不着色，也不要错染成绿色 */
  }

  function defaultUV(dir) {
    if (dir === 'down') return [0, 0, 16, 0, 16, 16, 0, 16];
    if (dir === 'up') return [0, 16, 16, 16, 16, 0, 0, 0];
    const t = (dir === 'north' || dir === 'south') ? 16 : 0;
    return [t, 16, 0, 16, 0, 0, t, 0];
  }

  function rotPoint(p, rot) {
    if (!rot || !rot.angle) return p;
    const a = (rot.angle * Math.PI) / 180;
    const c = Math.cos(a), s = Math.sin(a);
    const o = rot.origin || [8, 8, 8];
    let x = p[0] - o[0], y = p[1] - o[1], z = p[2] - o[2];
    if (rot.axis === 'x') {
      const ny = y * c - z * s, nz = y * s + z * c;
      y = ny; z = nz;
    } else if (rot.axis === 'y') {
      const nx = x * c + z * s, nz = -x * s + z * c;
      x = nx; z = nz;
    } else {
      const nx = x * c - y * s, ny = x * s + y * c;
      x = nx; y = ny;
    }
    return [x + o[0], y + o[1], z + o[2]];
  }

  function rotVec(v, rot) {
    if (!rot || !rot.angle) return v;
    const p = rotPoint(v, { angle: rot.angle, axis: rot.axis, origin: [0, 0, 0] });
    return p;
  }

  /* 面 uv 旋转：模型格式里的 rotation 只支持 0/90/180/270，绕 uv 框中心转 */
  function rotateUV(uv, deg) {
    const r = ((Number(deg) % 360) + 360) % 360;
    if (!r || r % 90 !== 0) return uv;
    const pts = [[uv[0], uv[1]], [uv[2], uv[3]], [uv[4], uv[5]], [uv[6], uv[7]]];
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const p of pts) {
      if (p[0] < minU) minU = p[0];
      if (p[1] < minV) minV = p[1];
      if (p[0] > maxU) maxU = p[0];
      if (p[1] > maxV) maxV = p[1];
    }
    const cx = (minU + maxU) / 2, cy = (minV + maxV) / 2;
    const a = (r * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const out = [];
    for (const p of pts) {
      const dx = p[0] - cx, dy = p[1] - cy;
      out.push(cx + dx * c - dy * s, cy + dx * s + dy * c);
    }
    return out;
  }

  function faceQuad(el, faceName, def) {
    const dir = def.direction || faceName;
    const src = def.face || def;
    let uv = src.uv;
    if (uv && uv.length === 4) {
      /* Minecraft 允许 4 值 UV（左上、右下）；等价展开成 8 值四角 */
      uv = [uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]];
    }
    if (!uv || uv.length !== 8) {
      uv = null;
      if (el.faces) {
        for (const k of Object.keys(el.faces)) {
          const ff = el.faces[k];
          if (ff && ff.uv && ff.uv.length === 8) { uv = ff.uv; break; }
        }
      }
      if (!uv) uv = defaultUV(dir);
    }
    const rot = src && src.rotation;
    if (rot) uv = rotateUV(uv, rot);
    const [x1, y1, z1] = el.from, [x2, y2, z2] = el.to;
    let pts;
    if (dir === 'north') pts = [[x1, y2, z1], [x2, y2, z1], [x2, y1, z1], [x1, y1, z1]];
    else if (dir === 'south') pts = [[x2, y2, z2], [x1, y2, z2], [x1, y1, z2], [x2, y1, z2]];
    else if (dir === 'west') pts = [[x1, y2, z2], [x1, y2, z1], [x1, y1, z1], [x1, y1, z2]];
    else if (dir === 'east') pts = [[x2, y2, z1], [x2, y2, z2], [x2, y1, z2], [x2, y1, z1]];
    else if (dir === 'up') pts = [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]];
    else if (dir === 'down') pts = [[x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [x1, y1, z1]];
    else return null;
    const q = pts.map(p => rotPoint(p, el.rotation));
    return { dir, p0: q[0], p1: q[1], p2: q[2], p3: q[3], uv };
  }

  function proj(x, y, z) {
    return [(x - z) * CX, (x + z) * CY - y];
  }

  /* gui_light: front 的物品只在正面受光，其余面压暗；side 仍是六面亮度 */
  function faceBright(dir, guiLight) {
    if (guiLight === 'front') return dir === 'south' ? 1.0 : 0.8;
    return FACE_BRIGHT[dir] || 0.8;
  }

  function tintFor(rel, faceDef, tintType) {
    if (faceDef && faceDef.tintindex !== undefined && faceDef.tintindex !== null && tintType) return tintType;
    if (/grass_block_top|grass_block_side_overlay|short_grass|tall_grass|fern|large_fern|sugar_cane|lily_pad|vine\/vine/.test(rel)) return tintType || 'grass';
    if (/_leaves\.png$/.test(rel)) return tintType || 'foliage';
    if (/water_/.test(rel)) return tintType || 'water';
    return null;
  }

  function render(ver, tree, size, tintType) {
    if (!tree || !tree.elements || !tree.elements.length) return Promise.resolve(null);
    const faces = [];
    for (const el of tree.elements) {
      if (!el.faces) continue;
      for (const faceName of Object.keys(el.faces)) {
        const def = el.faces[faceName];
        if (!def) continue;
        const rel = resolveTex(tree, def.texture);
        if (!rel) continue;
        const quad = faceQuad(el, faceName, def);
        if (!quad) continue;
        const n = rotVec(FACE_NORMAL[quad.dir] || [0, 1, 0], el.rotation);
        /* 不再按法线剔除背面：楼梯/台阶/墙有朝后的切口面，剔除会缺面；
           统一用画家算法从后往前画，正面的贴图会盖住背面。 */
        const screen = [quad.p0, quad.p1, quad.p2, quad.p3].map(p => proj(p[0], p[1], p[2]));
        const area = (screen[1][0] - screen[0][0]) * (screen[2][1] - screen[0][1]) -
                     (screen[2][0] - screen[0][0]) * (screen[1][1] - screen[0][1]);
        if (Math.abs(area) < 1e-6) continue;
        faces.push({
          screen,
          uv: quad.uv,
          rel,
          tint: tintFor(rel, def, tintType),
          bright: faceBright(quad.dir, tree.guiLight),
          depth: (quad.p0[0] + quad.p1[0] + quad.p2[0] + quad.p3[0]) / 4 +
                 (quad.p0[1] + quad.p1[1] + quad.p2[1] + quad.p3[1]) / 4 +
                 (quad.p0[2] + quad.p1[2] + quad.p2[2] + quad.p3[2]) / 4
        });
      }
    }
    if (!faces.length) return Promise.resolve(null);

    const jobs = faces.map(f => f.tint ? tintedTex(ver, f.rel, tintColor(f.tint)) : loadImage(ver, f.rel));
    return Promise.all(jobs).then(imgs => {
      for (let i = 0; i < faces.length; i++) faces[i].img = imgs[i];
      const keep = faces.filter(f => f.img);
      if (!keep.length) return null;

      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const f of keep) for (const p of f.screen) {
        if (p[0] < minx) minx = p[0];
        if (p[1] < miny) miny = p[1];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] > maxy) maxy = p[1];
      }
      const w = Math.max(4, maxx - minx), h = Math.max(4, maxy - miny);
      const scale = (size / Math.max(w, h)) * 0.94;
      const ox = (size - w * scale) / 2 - minx * scale;
      const oy = (size - h * scale) / 2 - miny * scale;
      const sx = p => p[0] * scale + ox;
      const sy = p => p[1] * scale + oy;

      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;

      keep.sort((a, b) => a.depth - b.depth);
      for (const f of keep) {
        const p = f.screen.map(q => [sx(q), sy(q)]);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p[0][0], p[0][1]);
        ctx.lineTo(p[1][0], p[1][1]);
        ctx.lineTo(p[2][0], p[2][1]);
        ctx.lineTo(p[3][0], p[3][1]);
        ctx.closePath();
        ctx.clip();
        ctx.transform(p[1][0] - p[0][0], p[1][1] - p[0][1],
                      p[3][0] - p[0][0], p[3][1] - p[0][1],
                      p[0][0], p[0][1]);
        const u = f.uv;
        const im = f.img;
        /* 动画贴图是竖着叠帧的，uv 只对应第一帧；用帧高而不是整张图高 */
        const frameH = im.height > im.width ? im.width : im.height;
        const us = [u[0], u[2], u[4], u[6]];
        const vs = [u[1], u[3], u[5], u[7]];
        const minU = Math.min.apply(null, us), maxU = Math.max.apply(null, us);
        const minV = Math.min.apply(null, vs), maxV = Math.max.apply(null, vs);
        let srcX = Math.max(0, (minU / 16) * im.width);
        let srcY = Math.max(0, (minV / 16) * frameH);
        let srcW = Math.max(1, ((maxU - minU) / 16) * im.width);
        let srcH = Math.max(1, ((maxV - minV) / 16) * frameH);
        if (srcW < 2 || srcH < 2) { srcX = 0; srcY = 0; srcW = im.width; srcH = im.height; }
        ctx.drawImage(im, srcX, srcY, srcW, srcH, 0, 0, 1, 1);
        if (f.bright < 0.999) {
          ctx.globalCompositeOperation = 'source-atop';
          ctx.fillStyle = 'rgba(0,0,0,' + (1 - f.bright).toFixed(3) + ')';
          ctx.fillRect(0, 0, 1, 1);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.restore();
      }
      return canvas;
    });
  }

  /* 实体物品用的通用面片渲染：输入已计算好的 screen/uv/depth，复用同一套画布流程 */
  function renderFaces(ver, faces, size) {
    const jobs = faces.map(f => f.color ? tintedTex(ver, f.rel, f.color)
      : (f.tint ? tintedTex(ver, f.rel, tintColor(f.tint)) : loadImage(ver, f.rel)));
    return Promise.all(jobs).then(imgs => {
      for (let i = 0; i < faces.length; i++) faces[i].img = imgs[i];
      const keep = faces.filter(f => f.img);
      if (!keep.length) return null;

      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const f of keep) for (const p of f.screen) {
        if (p[0] < minx) minx = p[0];
        if (p[1] < miny) miny = p[1];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] > maxy) maxy = p[1];
      }
      const w = Math.max(4, maxx - minx), h = Math.max(4, maxy - miny);
      const scale = (size / Math.max(w, h)) * 0.94;
      const ox = (size - w * scale) / 2 - minx * scale;
      const oy = (size - h * scale) / 2 - miny * scale;
      const sx = p => p[0] * scale + ox;
      const sy = p => p[1] * scale + oy;

      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;

      keep.sort((a, b) => a.depth - b.depth);
      for (const f of keep) {
        const p = f.screen.map(q => [sx(q), sy(q)]);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p[0][0], p[0][1]);
        ctx.lineTo(p[1][0], p[1][1]);
        ctx.lineTo(p[2][0], p[2][1]);
        ctx.lineTo(p[3][0], p[3][1]);
        ctx.closePath();
        ctx.clip();
        ctx.transform(p[1][0] - p[0][0], p[1][1] - p[0][1],
                      p[3][0] - p[0][0], p[3][1] - p[0][1],
                      p[0][0], p[0][1]);
        const u = f.uv;
        const im = f.img;
        const frameH = im.height > im.width ? im.width : im.height;
        const uw = f.uvW || 16;   /* 方块模型 uv 是 16 格；实体贴图 uv 是像素坐标（64/32） */
        const uh = f.uvH || 16;
        const us = [u[0], u[2], u[4], u[6]];
        const vs = [u[1], u[3], u[5], u[7]];
        const minU = Math.min.apply(null, us), maxU = Math.max.apply(null, us);
        const minV = Math.min.apply(null, vs), maxV = Math.max.apply(null, vs);
        let srcX = Math.max(0, (minU / uw) * im.width);
        let srcY = Math.max(0, (minV / uh) * frameH);
        let srcW = Math.max(1, ((maxU - minU) / uw) * im.width);
        let srcH = Math.max(1, ((maxV - minV) / uh) * frameH);
        if (srcW < 2 || srcH < 2) { srcX = 0; srcY = 0; srcW = im.width; srcH = im.height; }
        ctx.drawImage(im, srcX, srcY, srcW, srcH, 0, 0, 1, 1);
        if (f.bright < 0.999) {
          ctx.globalCompositeOperation = 'source-atop';
          ctx.fillStyle = 'rgba(0,0,0,' + (1 - f.bright).toFixed(3) + ')';
          ctx.fillRect(0, 0, 1, 1);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.restore();
      }
      return canvas;
    });
  }

  function renderCached(ver, modelKey, tree, size, tint) {
    const key = ver + '|' + modelKey + '|' + size + '|' + (tint || '');
    if (ICON.has(key)) return Promise.resolve(ICON.get(key));
    if (INFLIGHT.has(key)) return INFLIGHT.get(key);
    const p = render(ver, tree, size, tint).then(c => {
      ICON.set(key, c);
      INFLIGHT.delete(key);
      return c;
    }).catch(() => {
      INFLIGHT.delete(key);
      return null;
    });
    INFLIGHT.set(key, p);
    return p;
  }

  /* 递归解析物品定义里可能出现的 model/condition/select/range_dispatch/composite */
  function defModel(obj) {
    if (!obj) return null;
    if (typeof obj === 'string') return { path: obj, tint: null };
    const type = obj.type || '';
    if (type === 'minecraft:special' || type === 'special') return null;
    if (type === 'minecraft:composite' || type === 'composite') {
      for (const m of (obj.models || [])) {
        const r = defModel(m);
        if (r) return r;
      }
      return null;
    }
    if (obj.model !== undefined && obj.model !== null) {
      if (typeof obj.model === 'string') {
        return { path: obj.model, tint: (obj.tints && obj.tints[0] && obj.tints[0].type) || null };
      }
      const r = defModel(obj.model);
      if (r) {
        if (!r.tint && obj.tints && obj.tints[0] && obj.tints[0].type) r.tint = obj.tints[0].type;
        return r;
      }
      return null;
    }
    if (type === 'minecraft:condition' || type === 'condition') {
      return defModel(obj.on_false) || defModel(obj.on_true);
    }
    if (type === 'minecraft:select' || type === 'select') {
      for (const c of (obj.cases || [])) {
        const r = defModel(c && c.model);
        if (r) return r;
      }
      return defModel(obj.fallback);
    }
    if (type === 'minecraft:range_dispatch' || type === 'range_dispatch') {
      /* 指南针/时钟等取第一个阈值模型（通常是游戏内的默认帧），比 fallback 更贴近图标 */
      for (const e of (obj.entries || [])) {
        const r2 = defModel(e && e.model);
        if (r2) return r2;
      }
      return defModel(obj.fallback);
    }
    return null;
  }

  /* ---- 实体物品（箱子/旗帜/头颅/盾牌/装饰罐等）：jar 里只有贴图，几何按原版模型手写 ---- */
  const ENTITY = new Map();
  const MOB = new Map();
  /* 生物头部尺寸/UV：默认 8x8x8 头，按实体贴图的头部区域取图 */
  /* 生物头部尺寸/UV：只取头部正面一块做头像；不同模型族正面位置不同 */
  const MOB_HEAD = {
    ghast: { w: 16, h: 16, d: 16, u: 0, v: 0, front: [0, 0, 16, 16] },
    guardian: { w: 12, h: 12, d: 12, u: 0, v: 0, front: [0, 0, 12, 12] },
    elder_guardian: { w: 12, h: 12, d: 12, u: 0, v: 0, front: [0, 0, 12, 12] },
    shulker: { w: 16, h: 8, d: 16, u: 0, v: 0, front: [0, 0, 16, 8] },
    spider: { w: 8, h: 8, d: 8, u: 32, v: 4, front: [32, 4, 40, 12] },
    cave_spider: { w: 8, h: 8, d: 8, u: 32, v: 4, front: [32, 4, 40, 12] },
    ender_dragon: { w: 12, h: 5, d: 16, u: 112, v: 30, front: [112, 30, 128, 46] }
  };
  /* 人形模型正面在 (8,8)-(16,16)；四足/多数生物正面在左上 (0,0)-(8,8) */
  const MOB_UV = {allay:[5,5,10,10], armadillo:[45,17,48,22], axolotl:[5,6,13,11], bat:[6,6,12,12], blaze:[8,8,16,16], bogged:[8,8,16,16], breeze:[8,8,16,16], camel:[28,7,35,21], cat:[5,5,10,9], chicken:[3,3,7,9], cod:[14,3,16,7], copper_golem:[10,10,18,15], cow:[6,6,14,14], creaking:[12,40,21,54], creeper:[8,8,16,16], dolphin:[6,6,14,13], drowned:[8,8,16,16], enderman:[8,8,16,16], ender_dragon:[128,46,144,62], fox:[6,6,14,12], frog:[9,22,16,25], goat:[44,56,49,63], guardian:[16,16,28,28], hoglin:[80,20,94,26], husk:[8,8,16,16], iron_golem:[8,8,16,18], llama:[6,20,14,38], nautilus:[16,16,30,26], ocelot:[5,5,10,9], panda:[9,15,22,25], parched:[8,8,16,16], parrot:[4,4,6,7], phantom:[5,5,12,8], pig:[8,8,16,16], pillager:[8,8,16,18], polar_bear:[7,7,14,14], rabbit:[37,5,42,9], ravager:[16,16,32,36], salmon:[25,3,27,7], sheep:[8,8,14,14], shulker:[6,58,12,64], skeleton:[8,8,16,16], sniffer:[19,26,32,44], snow_golem:[8,8,16,16], spider:[40,12,48,20], stray:[8,8,16,16], turtle:[8,6,14,11], vex:[5,5,10,10], villager:[8,8,16,18], vindicator:[8,8,16,18], warden:[10,42,26,58], wolf:[4,4,10,10], zombie:[8,8,16,16], zombie_villager:[8,8,16,18]};
  MOB_UV.mooshroom = MOB_UV.cow;
  MOB_UV.brown_mooshroom = MOB_UV.cow;
  MOB_UV.elder_guardian = MOB_UV.guardian;
  MOB_UV.trader_llama = MOB_UV.llama;
  const MOB_FACE = {
    zombie: [8, 8, 16, 16], husk: [8, 8, 16, 16], drowned: [8, 8, 16, 16],
    skeleton: [8, 8, 16, 16], stray: [8, 8, 16, 16], wither_skeleton: [8, 8, 16, 16], bogged: [8, 8, 16, 16],
    player: [8, 8, 16, 16], giant: [8, 8, 16, 16],
    piglin: [8, 8, 16, 16], zombified_piglin: [8, 8, 16, 16], piglin_brute: [8, 8, 16, 16],
allay: [8, 8, 16, 16],
    villager: [8, 8, 16, 16], wandering_trader: [8, 8, 16, 16], zombie_villager: [8, 8, 16, 16],
    witch: [8, 8, 16, 16], evoker: [8, 8, 16, 16], vindicator: [8, 8, 16, 16],
    pillager: [8, 8, 16, 16], illusioner: [8, 8, 16, 16],
    enderman: [8, 8, 16, 16], vex: [8, 8, 16, 16]
  };
  function mobTex(key, files) {
    const k = String(key || '').replace(/^minecraft:/, '').toLowerCase();
    const list = (files || []).filter(f => /\.png$/i.test(f));
    const hit = list.find(f => f.toLowerCase().indexOf('/' + k + '/') >= 0)
      || list.find(f => f.toLowerCase().indexOf(k) >= 0);
    return hit || ('textures/entity/' + k + '/' + k + '.png');
  }
  async function mob(ver, key, files, size) {
    const ck = ver + '|' + key + '|' + size + '|' + (files || []).join('|');
    if (MOB.has(ck)) return MOB.get(ck);
    const p = (async () => {
      const rel = mobTex(key, files);
      if (!rel) return null;
      const im = await loadImage(ver, rel);
      if (!im) return null;
      /* 生物分类：直接显示整张实体贴图，不再裁头部 */
      const cv = document.createElement('canvas');
      cv.width = size; cv.height = size;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      const scale = Math.min(size / im.width, size / im.height);
      const dw = Math.max(1, Math.round(im.width * scale)), dh = Math.max(1, Math.round(im.height * scale));
      g.drawImage(im, 0, 0, im.width, im.height,
        Math.floor((size - dw) / 2), Math.floor((size - dh) / 2), dw, dh);
      return { type: 'canvas', canvas: cv, flat: true };
    })().catch(() => null);
    MOB.set(ck, p);
    return p;
  }
  const BANNER_COLORS = {
    white: '#F9FFFE', orange: '#F9801D', magenta: '#C74EBD', light_blue: '#3AB3DA',
    yellow: '#FED83D', lime: '#80C71F', pink: '#F38BAA', gray: '#474F52',
    light_gray: '#9D9D97', cyan: '#169C9C', purple: '#8932B8', blue: '#3C44AA',
    brown: '#835432', green: '#5E7C16', red: '#B02E26', black: '#1D1D21'
  };
  const HEAD_TEX = {
    skeleton: 'textures/entity/skeleton/skeleton.png',
    wither_skeleton: 'textures/entity/skeleton/wither_skeleton.png',
    zombie: 'textures/entity/zombie/zombie.png',
    creeper: 'textures/entity/creeper/creeper.png',
    piglin: 'textures/entity/piglin/piglin.png',
    dragon: 'textures/entity/enderdragon/dragon.png',
    player: 'textures/entity/player/wide/steve.png'
  };

  function boxUV(w, h, d, u, v) {
    return {
      up:    [u + d, v, u + d + w, v + d],
      down:  [u + d + w, v, u + d + w + w, v + d],
      north: [u + d, v + d, u + d + w, v + d + h],
      south: [u + 2 * d + w, v + d, u + 2 * d + w + w, v + d + h],
      west:  [u, v + d, u + d, v + d + h],
      east:  [u + d + w, v + d, u + d + w + d, v + d + h]
    };
  }

  function addBox(faces, from, to, rects, rel, bright, color, uvW, uvH) {
    const [x1, y1, z1] = from, [x2, y2, z2] = to;
    const b = bright == null ? 0.9 : bright;
    const defs = {
      north: [[x1, y2, z1], [x2, y2, z1], [x2, y1, z1], [x1, y1, z1]],
      south: [[x2, y2, z2], [x1, y2, z2], [x1, y1, z2], [x2, y1, z2]],
      west:  [[x1, y2, z2], [x1, y2, z1], [x1, y1, z1], [x1, y1, z2]],
      east:  [[x2, y2, z1], [x2, y2, z2], [x2, y1, z2], [x2, y1, z1]],
      up:    [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]],
      down:  [[x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [x1, y1, z1]]
    };
    for (const dir of Object.keys(defs)) {
      const r = rects[dir];
      if (!r) continue;
      const uv = [r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]];
      const pts = defs[dir];
      const screen = pts.map(p => proj(p[0], p[1], p[2]));
      const area = (screen[1][0] - screen[0][0]) * (screen[2][1] - screen[0][1]) -
                   (screen[2][0] - screen[0][0]) * (screen[1][1] - screen[0][1]);
      if (Math.abs(area) < 1e-6) continue;
      faces.push({
        screen, uv, rel, bright: b,
        depth: (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4 +
               (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4 +
               (pts[0][2] + pts[1][2] + pts[2][2] + pts[3][2]) / 4,
        color: color || null, tint: null,
        uvW: uvW || 16, uvH: uvH || 16
      });
    }
  }

  function specialOf(obj) {
    if (!obj || typeof obj === 'string') return null;
    const type = String(obj.type || '').replace(/^minecraft:/, '');
    if (type === 'special') return obj;
    if (type === 'condition') return specialOf(obj.on_false) || specialOf(obj.on_true);
    if (type === 'select') {
      const d = specialOf(obj.fallback);
      if (d) return d;
      for (const c of (obj.cases || [])) {
        const r = specialOf(c && c.model);
        if (r) return r;
      }
      return null;
    }
    if (type === 'composite') {
      for (const m of (obj.models || [])) {
        const r = specialOf(m);
        if (r) return r;
      }
      return null;
    }
    if (obj.model && typeof obj.model === 'object') return specialOf(obj.model);
    return null;
  }

  function chestCanvas(ver, texture, size) {
    const name = String(texture || 'normal').replace(/^minecraft:/, '');
    const rel = 'textures/entity/chest/' + name + '.png';
    const faces = [];
    addBox(faces, [-7, 0, -7], [7, 10, 7], boxUV(14, 10, 14, 0, 19), rel, 0.9, null, 64, 64);
    const lid = boxUV(14, 4, 14, 0, 0);
    lid.up = [14, 19, 28, 33];   // 顶面用木纹，避免采到锁扣/镂空区
    addBox(faces, [-7, 10, -7], [7, 14, 7], lid, rel, 0.96, null, 64, 64);
    /* 搭扣在原版正前方（物品栏里朝观察者）；贴在 +z 面，避免被箱体挡住 */
    addBox(faces, [-1, 8, 7], [1, 12, 8], {
      south: [0, 0, 2, 4], north: [0, 0, 2, 4],
      up: [2, 0, 4, 1], down: [4, 0, 6, 1],
      west: [0, 1, 1, 5], east: [2, 1, 3, 5]
    }, rel, 0.95, null, 64, 64);
    return renderFaces(ver, faces, size);
  }

  function bannerCanvas(ver, color, size) {
    const rel = 'textures/entity/banner/banner_base.png';
    const col = BANNER_COLORS[String(color || '').replace(/^minecraft:/, '')] || '#ffffff';
    const faces = [];
    /* 旗面：薄板；贴图左上 14x20 是白旗区域，按颜色乘色 */
    addBox(faces, [0, 0, 0], [14, 20, 1], {
      south: [1, 0, 43, 40], north: [1, 0, 43, 40],
      east: [2, 2, 3, 39], west: [2, 2, 3, 39],
      up: [2, 2, 3, 3], down: [2, 2, 3, 3]
    }, rel, 0.96, col, 64, 64);
    /* 旗杆在旗面左侧，取贴图 44..52 的棕色杆 */
    addBox(faces, [-2, 0, 0], [0, 20, 1], {
      south: [44, 0, 52, 40], north: [44, 0, 52, 40],
      west: [45, 5, 46, 39], east: [45, 5, 46, 39],
      up: [45, 5, 46, 6], down: [45, 5, 46, 6]
    }, rel, 0.8, null, 64, 64);
    /* 底部横杆：取贴图里一块实心木色，避免透明像素出现白点 */
    addBox(faces, [-2, -1, 0], [14, 0, 1], {
      south: [45, 20, 46, 21], north: [45, 20, 46, 21],
      west: [45, 20, 46, 21], east: [45, 20, 46, 21],
      up: [45, 20, 46, 21], down: [45, 20, 46, 21]
    }, rel, 0.8, null, 64, 64);
    return renderFaces(ver, faces, size);
  }

  function headCanvas(ver, kind, size) {
    const k = String(kind || 'skeleton').replace(/^minecraft:/, '');
    const rel = HEAD_TEX[k] || HEAD_TEX[k.replace(/^wither_/, '')] || HEAD_TEX.skeleton;
    const faces = [];
    if (k === 'dragon') {
      /* 末影龙头：upperhead(112,30) + upperlip(176,44)，贴图 256x256 */
      addBox(faces, [-6, 0, -8], [6, 5, 8], boxUV(12, 5, 16, 112, 30), rel, 0.92, null, 256, 256);
      addBox(faces, [-6, -1, 8], [6, 4, 16], boxUV(12, 5, 8, 176, 44), rel, 0.9, null, 256, 256);
      return renderFaces(ver, faces, size);
    }
    const headH = (k === 'skeleton' || k === 'wither_skeleton' || k === 'creeper') ? 32 : 64;
    const rects = {
      up: [8, 0, 16, 8], down: [16, 0, 24, 8],
      south: [8, 8, 16, 16], north: [24, 8, 32, 16],
      west: [0, 8, 8, 16], east: [16, 8, 24, 16]
    };
    addBox(faces, [-4, 0, -4], [4, 8, 4], rects, rel, 0.92, null, 64, headH);
    if (k === 'piglin') {
      addBox(faces, [-6, 3, -1], [-4, 7, 1], {
        north: [0, 8, 2, 12], south: [0, 8, 2, 12],
        west: [0, 8, 2, 12], east: [0, 8, 2, 12],
        up: [0, 8, 2, 10], down: [0, 10, 2, 12]
      }, rel, 0.85, null, 64, headH);
      addBox(faces, [4, 3, -1], [6, 7, 1], {
        north: [0, 8, 2, 12], south: [0, 8, 2, 12],
        west: [0, 8, 2, 12], east: [0, 8, 2, 12],
        up: [0, 8, 2, 10], down: [0, 10, 2, 12]
      }, rel, 0.85, null, 64, headH);
    }
    return renderFaces(ver, faces, size);
  }

  function shieldCanvas(ver, size) {
    const rel = 'textures/entity/shield/shield_base_nopattern.png';
    const faces = [];
    addBox(faces, [-6, 0, -1], [6, 22, 1], {
      south: [0, 0, 12, 22], north: [0, 0, 12, 22],
      west: [12, 0, 14, 22], east: [12, 0, 14, 22],
      up: [0, 0, 12, 2], down: [0, 20, 12, 22]
    }, rel, 0.92, null, 64, 64);
    addBox(faces, [-1, 4, 1], [1, 18, 2], {
      south: [24, 0, 26, 14], north: [24, 0, 26, 14],
      west: [22, 0, 24, 14], east: [24, 0, 26, 14],
      up: [24, 0, 26, 2], down: [24, 12, 26, 14]
    }, rel, 0.78, null, 64, 64);
    return renderFaces(ver, faces, size);
  }

  function potCanvas(ver, size) {
    const side = 'textures/entity/decorated_pot/decorated_pot_side.png';
    const base = 'textures/entity/decorated_pot/decorated_pot_base.png';
    const faces = [];
    /* 内胆先用陶土底色垫一层，避免侧面透明纹理露出背景 */
    addBox(faces, [-5.5, 0, -5.5], [5.5, 10, 5.5], boxUV(11, 10, 11, 0, 0), base, 0.9, null, 32, 32);
    addBox(faces, [-6, 0, -6], [6, 10, 6], {
      south: [0, 0, 16, 16], north: [0, 0, 16, 16],
      west: [0, 0, 16, 16], east: [0, 0, 16, 16],
      up: [0, 0, 16, 16], down: [0, 0, 16, 16]
    }, side, 0.9, null, 16, 16);
    addBox(faces, [-5, 10, -5], [5, 14, 5], {
      south: [0, 0, 16, 16], north: [0, 0, 16, 16],
      west: [0, 0, 16, 16], east: [0, 0, 16, 16],
      up: [0, 0, 16, 16], down: [0, 0, 16, 16]
    }, side, 0.95, null, 16, 16);
    addBox(faces, [-6, 10, -6], [6, 11, 6], {
      up: [0, 0, 16, 16], down: [0, 0, 16, 16]
    }, base, 1.0, null, 32, 32);
    return renderFaces(ver, faces, size);
  }

  function entityCanvas(ver, id, sp, size) {
    const key = ver + '|' + id + '|' + size;
    if (ENTITY.has(key)) return ENTITY.get(key);
    const p = (async () => {
      const model = (sp && sp.model) || {};
      const type = String(model.type || '').replace(/^minecraft:/, '');
      if (type === 'chest') return chestCanvas(ver, model.texture, size);
      if (type === 'head') return headCanvas(ver, model.kind, size);
      if (type === 'player_head') return headCanvas(ver, 'player', size);
      if (type === 'banner') return bannerCanvas(ver, model.color, size);
      if (type === 'shield') return shieldCanvas(ver, size);
      if (type === 'decorated_pot') return potCanvas(ver, size);
      return null;
    })().catch(() => null);
    ENTITY.set(key, p);
    return p;
  }

  /* 现代 2D 物品：按 layer0..layer4 顺序叠层，只给 layer0 上 tint */
  async function layerCanvas(ver, layers, size, tintType) {
    const key = ver + '|' + layers.join('|') + '|' + size + '|' + (tintType || '');
    if (LAYER.has(key)) return LAYER.get(key);
    const p = (async () => {
      const color = tintColor(tintType);
      const imgs = await Promise.all(layers.map((rel, i) =>
        (i === 0 && color) ? tintedTex(ver, rel, color) : loadImage(ver, rel)));
      if (!imgs.some(Boolean)) return null;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      for (const im of imgs) {
        if (!im) continue;
        const frameH = im.height > im.width ? im.width : im.height;
        x.drawImage(im, 0, 0, im.width, frameH, 0, 0, size, size);
      }
      return c;
    })().catch(() => null);
    LAYER.set(key, p);
    return p;
  }

  function flatCanvas(ver, rel, tintType, size) {
    return (async () => {
      if (!rel) return null;
      const img = tintType ? await tintedTex(ver, rel, tintColor(tintType)) : await loadImage(ver, rel);
      if (!img) return null;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      const frameH = img.height > img.width ? img.width : img.height;
      x.drawImage(img, 0, 0, img.width, frameH, 0, 0, size, size);
      return c;
    })();
  }

  /* ---- 旧版本生物蛋：白蛋底 + 斑点，按主色/副色上色 ---- */
  const EGG = new Map();

  function eggTable() {
    return (typeof window !== 'undefined' && window.EGG_COLORS) || {};
  }

  function distHex(a, b) {
    const pa = [1, 3, 5].map(i => parseInt(a.substr(i, 2), 16));
    const pb = [1, 3, 5].map(i => parseInt(b.substr(i, 2), 16));
    return Math.sqrt(pa.reduce((s, v, i) => s + (v - pb[i]) * (v - pb[i]), 0));
  }

  async function latestEggTexture(id) {
    const vers = ((window.MC && window.MC.meta && window.MC.meta.versions) || []).map(x => x.v);
    for (let i = vers.length - 1; i >= 0; i--) {
      const im = await loadImage(vers[i], 'textures/item/' + id + '_spawn_egg.png');
      if (im) return im;
    }
    return null;
  }

  function modalColors(im) {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth || 16;
    c.height = im.naturalHeight || 16;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const cnt = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
      cnt.set(key, (cnt.get(key) || 0) + 1);
    }
    const arr = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1]);
    if (!arr.length) return null;
    const hex = k => '#' + [(k >> 8) & 15, (k >> 4) & 15, k & 15].map(v => (v * 17).toString(16).padStart(2, '0')).join('');
    const prim = hex(arr[0][0]);
    let sec = prim;
    for (const pair of arr) {
      const h = hex(pair[0]);
      if (distHex(prim, h) > 60) { sec = h; break; }
    }
    return [prim, sec];
  }

  async function eggColors(ver, id) {
    const t = eggTable()[id];
    if (t) return t;
    const im = await latestEggTexture(id);
    return im ? modalColors(im) : null;
  }

  async function eggCanvas(ver, id, layer0, layer1, size) {
    const key = ver + '|' + id + '|' + size;
    if (EGG.has(key)) return EGG.get(key);
    const p = (async () => {
      const cols = await eggColors(ver, id);
      if (!cols) return null;
      const a = await tintedTex(ver, layer0, cols[0]);
      if (!a) return null;
      const b = await tintedTex(ver, layer1, cols[1]);
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(a, 0, 0, size, size);
      if (b) x.drawImage(b, 0, 0, size, size);
      return c;
    })().catch(() => null);
    EGG.set(key, p);
    return p;
  }

  async function item(ver, id, size) {
    if (!id) return null;
    size = size || 96;
    let tint = null;
    const def = await readJson(ver, 'items/' + id + '.json');
    if (def) {
      const sp = specialOf(def.model);
      if (sp) {
        const c = await entityCanvas(ver, id, sp, size);
        if (c) return { type: 'canvas', canvas: c };
        return null;   /* 实体物品渲染失败不要退回图集，宁可占位 */
      }
    }
    if (id === 'sign') {
      const sc = await flatCanvas(ver, 'textures/item/oak_sign.png', null, size);
      if (sc) return { type: 'canvas', canvas: sc, flat: true };
    }
    const m = def ? defModel(def) : null;
    if (m && m.path) {
      const modelPath = String(m.path).replace(/^minecraft:/, '');
      tint = m.tint || null;
      const tree = await loadTree(ver, modelPath);
      /* builtin/entity（箱子/床/旗帜/头颅/盾牌等）由游戏代码渲染，jar 里没有可用的元素模型；
         不要再退回贴图，否则会把实体贴图图集当成物品图标（箱子会变成拼布）。 */
      if (tree && tree.entity) return null;
      if (tree && tree.elements && tree.elements.length) {
        const c = await renderCached(ver, 'def|' + modelPath, tree, size, tint);
        if (c) return { type: 'canvas', canvas: c };
      }
      if (tree) {
        /* 刷怪蛋：现代/旧版模型都是白蛋 + 斑点，用颜色表合成，别当普通 2D 叠层 */
        if (tint && /spawn_egg/i.test(tint)) {
          const e0 = resolveTex(tree, tree.textures.layer0);
          const e1 = resolveTex(tree, tree.textures.layer1);
          if (e0 && e1) {
            const ec = await eggCanvas(ver, id, e0, e1, size);
            if (ec) return { type: 'canvas', canvas: ec, flat: true };
          }
        }
        const layers = [];
        for (let i = 0; i <= 4; i++) {
          const t = resolveTex(tree, tree.textures['layer' + i]);
          if (t) layers.push(t);
        }
        if (layers.length) {
          const lc = await layerCanvas(ver, layers, size, tint);
          if (lc) return { type: 'canvas', canvas: lc, flat: true };
        }
        const tex = resolveTex(tree, tree.textures.layer0 || tree.textures.all || tree.textures.texture || '');
        if (tex) return { type: 'texture', texture: tex, tint };
      }
    }
    const tree2 = await loadTree(ver, 'item/' + id);
    if (tree2 && tree2.entity) return null;
    if (tree2) {
      const e0 = resolveTex(tree2, tree2.textures && tree2.textures.layer0);
      const e1 = resolveTex(tree2, tree2.textures && tree2.textures.layer1);
      if (e0 && e1 && /spawn_egg/.test(e0 + ' ' + e1)) {
        const ec = await eggCanvas(ver, id, e0, e1, size);
        if (ec) return { type: 'canvas', canvas: ec, flat: true };
      }
      if (tree2.elements && tree2.elements.length) {
        const c = await renderCached(ver, 'legacy|' + id, tree2, size, tint);
        if (c) return { type: 'canvas', canvas: c };
      }
      let tex = resolveTex(tree2, tree2.textures.layer0 || tree2.textures.all || tree2.textures.texture || '');
      if (!tex && tree2.textures) {
        for (const k of Object.keys(tree2.textures)) {
          if (k === 'particle') continue;
          tex = resolveTex(tree2, tree2.textures[k]);
          if (tex) break;
        }
      }
      if (tex) return { type: 'texture', texture: tex, tint };
    }
    /* 盆栽等方块物品没有 items/<id>.json 和 item/<id> 模型，回退到 block/<id> 方块模型 */
    const tree3 = await loadTree(ver, 'block/' + id);
    if (tree3 && !tree3.entity && tree3.elements && tree3.elements.length) {
      const c = await renderCached(ver, 'blockitem|' + id, tree3, size, tint);
      if (c) return { type: 'canvas', canvas: c };
    }
    return null;
  }

  function icon(ver, modelPath, size, onDone) {
    const path = String(modelPath || '')
      .replace(/^minecraft:/, '').replace(/^models\//, '').replace(/\.json$/, '');
    const p = loadTree(ver, path).then(tree => tree ? renderCached(ver, 'icon|' + path, tree, size || 96, null) : null)
      .catch(() => null);
    if (typeof onDone === 'function') p.then(c => onDone(c)).catch(() => onDone(null));
    return p;
  }

  function reset() { TREE.clear(); ICON.clear(); INFLIGHT.clear(); IMG.clear(); TINTED.clear(); LAYER.clear(); }
  window.MCIso = { item, icon, flatCanvas, tint: TINT, readJson, reset, eggCanvas, mob };
})();

