/* 简单的材质游览器 · 前端（创造模式物品栏风格）
   data.js: MC.meta={gen,versions:[{v,fmt}],sha:[hash]}
            MC.items=[[id,type,[[from,to,zh,en,state,itemdef,[models],[files],[shaIdx]]…]]]
*/
(function () {
  'use strict';
  const M = window.MC, VERS = M.meta.versions, SHA = M.meta.sha;
  const LAST_VER = VERS[VERS.length - 1].v;   /* 红河素材站的图标是一套按最新版做的 */
  const COLS = 9;
let ROWS = 6, PER = COLS * ROWS;
/* 窗口越高放越多行，格子大小不变——省得每页翻来翻去 */
function fitRows() {
  const n = Math.floor((window.innerHeight - 300) / 58);
  ROWS = Math.max(5, Math.min(10, n || 6));
  PER = COLS * ROWS;
}


  const $ = s => document.querySelector(s);
  const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };

  const qEl = $('#q'), onlyEl = $('#only'), ghostEl = $('#ghost'), gridEl = $('#grid'),
    trackEl = $('#track'), thumbEl = $('#thumb'), countEl = $('#count'), detailEl = $('#detail'),
    tipEl = $('#tip'), toastEl = $('#toast'), fmtEl = $('#fmt'), verSel = $('#ver'),
    tabTopEl = $('#tabstop'), tabBotEl = $('#tabsbot'), catNameEl = $('#catname'),
    cntEl = $('#cnt'), subEl = $('#sub'), prepEl = $('#prep');
  const modelEl = $('#model'), nomodelEl = $('#nomodel'), diffEl = $('#diff');
  const packSel = $('#packSel'), qhistEl = $('#qhist'), dirnote = $('#dirnote');
  const modalEl = $('#modal'), modalBody = $('#modalBody'), modalX = $('#modalX');
  const extractEl = $('#extract'), extractText = $('#extractText'),
    extractFill = $('#extractFill'), extractPct = $('#extractPct'),
    btnJar = $('#btnJar'), btnUnzip = $('#btnUnzip'), btnJarDir = $('#btnJarDir'), jarnote = $('#jarnote'),
    btnIcons = $('#btnIcons'), btnDiag = $('#btnDiag'), btnSettings = $('#btnSettings'), btnUpdate = $('#btnUpdate'), btnBlockbench = $('#btnBlockbench'), btnInstallPack = $('#btnInstallPack'), btnPack = $('#btnPack'), btnNewPack = $('#btnNewPack'), btnOther = $('#btnOther'), btnRefresh = $('#btnRefresh'), gapNote = $('#gapNote'), bbLabelEl = $('#bbLabel'),
    btnGameDir = $('#btnGameDir'), btnScanGames = $('#btnScanGames'), btnIconDir = $('#btnIconDir'), btnExtractDir = $('#btnExtractDir'), btnPackDir = $('#btnPackDir');

  const ITEMS = M.items.map(([id, type, ranges]) => ({ id, type, ranges }));
  const CATS = (M.meta.cats || []).filter(c => c.id !== 'all');
  const CATMAP = M.meta.cat || {};
  const catKey = it => it.id + '|' + it.type;
  const catsOf = it => CATMAP[catKey(it)] || ['other'];
  /* 生物分类：在原有分类之后追加，不改动物品分类；生物来自刷怪蛋+实体贴图。 */
  {
    CATS.push({ id: 'mobs', zh: '生物', hint: 'zombie_head', icon: 'zombie_head' });
  CATS.push({ id: 'ents', zh: '其他实体', hint: 'minecart', icon: 'minecart' });
    CATS.push({ id: 'armor', zh: '穿戴装甲', hint: 'diamond_chestplate', icon: 'diamond_chestplate' });
    /* 游戏UI：Minecraft 自带的全部界面贴图（textures/gui/**），紧挨着穿戴装甲 */
    CATS.push({ id: 'gui', zh: '游戏UI', hint: 'book', icon: '' });
  }
  const PARAMS = new URLSearchParams(location.search);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('mcv_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('mcv_' + k, JSON.stringify(v)); } catch (e) { } }
  };

  let vi = VERS.length - 1;
  let packFillToken = 0;
  let MOBS = [], mobsVer = '', mobsToken = 0;
  /* 非生物实体：贴图相对 assets/minecraft/，模型走 CEM（没有模板就生成骨架） */
  const OTHER_ENTS = [
    { key: 'armor_stand', zh: '盔甲架', en: 'Armor Stand', tex: ['textures/entity/armorstand/wood.png'], dir: 'textures/entity/armorstand/' },
    { key: 'boat', zh: '船', en: 'Boat', tex: ['textures/entity/boat/oak.png'], dir: 'textures/entity/boat/' },
    { key: 'chest_boat', zh: '运输船', en: 'Chest Boat', tex: ['textures/entity/chest_boat/oak.png'], dir: 'textures/entity/chest_boat/' },
    { key: 'minecart', zh: '矿车', en: 'Minecart', tex: ['textures/entity/minecart.png'], dir: 'textures/entity/minecart' },
    { key: 'end_crystal', zh: '末地水晶', en: 'End Crystal', tex: ['textures/entity/end_crystal/end_crystal.png'], dir: 'textures/entity/end_crystal/' },
    { key: 'trident', zh: '三叉戟', en: 'Trident', tex: ['textures/entity/trident.png'], dir: 'textures/entity/trident' },
    { key: 'arrow', zh: '箭', en: 'Arrow', tex: ['textures/entity/projectiles/arrow.png'], dir: 'textures/entity/projectiles/arrow' },
    { key: 'spectral_arrow', zh: '光灵箭', en: 'Spectral Arrow', tex: ['textures/entity/projectiles/spectral_arrow.png'], dir: 'textures/entity/projectiles/spectral_arrow' },
    { key: 'evoker_fangs', zh: '唤魔者尖牙', en: 'Evoker Fangs', tex: ['textures/entity/illager/evoker_fangs.png'], dir: 'textures/entity/illager/evoker_fangs' },
    { key: 'dragon_fireball', zh: '末影龙火球', en: 'Dragon Fireball', tex: ['textures/entity/enderdragon/dragon_fireball.png'], dir: 'textures/entity/enderdragon/dragon_fireball' },
    { key: 'bell', zh: '铃铛', en: 'Bell', tex: ['textures/entity/bell/bell_body.png'], dir: 'textures/entity/bell/' },
    { key: 'conduit', zh: '潮涌核心', en: 'Conduit', tex: ['textures/entity/conduit/base.png'], dir: 'textures/entity/conduit/' },
    { key: 'beacon_beam', zh: '信标光柱', en: 'Beacon Beam', tex: ['textures/entity/beacon_beam.png'], dir: 'textures/entity/beacon_beam' },
    { key: 'chest', zh: '箱子', en: 'Chest', tex: ['textures/entity/chest/normal.png'], dir: 'textures/entity/chest/' },
    { key: 'ender_chest', zh: '末影箱', en: 'Ender Chest', tex: ['textures/entity/chest/ender.png'], dir: 'textures/entity/chest/ender' },
    { key: 'bed', zh: '床', en: 'Bed', tex: ['textures/entity/bed/red.png'], dir: 'textures/entity/bed/' },
    { key: 'banner', zh: '旗帜', en: 'Banner', tex: ['textures/entity/banner/base.png'], dir: 'textures/entity/banner/' },
    { key: 'sign', zh: '告示牌', en: 'Sign', tex: ['textures/entity/signs/oak.png'], dir: 'textures/entity/signs/' },
    { key: 'shield', zh: '盾牌', en: 'Shield', tex: ['textures/entity/shield/base.png'], dir: 'textures/entity/shield/' },
    { key: 'painting', zh: '画', en: 'Painting', tex: ['textures/painting/kebab.png'], dir: 'textures/painting/' }
  ];
  let ARMOR = [], armorVer = '', armorToken = 0;
  let GUI = [], guiVer = '', guiToken = 0;
  { const want = PARAMS.get('v'); if (want) { const k = VERS.findIndex(x => x.v === want); if (k >= 0) vi = k; } }

  const st = {
    q: PARAMS.get('q') || '', cat: PARAMS.get('cat') || 'all', only: PARAMS.get('only') === '1',
    ghost: PARAMS.get('ghost') === '1', model: false, nomodel: false, diff: false,
    pack: null, hist: LS.get('hist', []), view: [], cur: 0, page: 0, chip: 0, zoom: 1
  };
  /* 记住上次看的版本 / 分类 / 搜索 / 筛选，启动直接回到原处（带 URL 参数时以参数为准） */
  try {
    const last = LS.get('last', null);
    if (last) {
      if (!PARAMS.get('v') && Number.isInteger(last.vi)) vi = Math.max(0, Math.min(VERS.length - 1, last.vi));
      if (!PARAMS.get('q') && typeof last.q === 'string') st.q = last.q;
      if (!PARAMS.get('cat') && last.cat) st.cat = last.cat;
      if (!PARAMS.get('only') && last.only) st.only = true;
      if (!PARAMS.get('ghost') && last.ghost) st.ghost = true;
      st.model = !!last.model; st.nomodel = !!last.nomodel; st.diff = !!last.diff;
      if (last.pack && last.pack.path) st.pack = last.pack;
    }
  } catch (e) { }

  const recOf = (it, v) => { for (const r of it.ranges) if (r[0] <= v && v <= r[1]) return r; return null; };
  /* 网页版没有游戏目录，也不再打包 Mojang 缩略图：用 1×1 透明占位；桌面版不会走到这里 */
  const hex = i => (i >= 0 ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : '');
  const NATIVE = !!(window.mcapi && window.mcapi.locate);
  const encSeg = p => p.split('/').map(encodeURIComponent).join('/');
  const texSrc = rel => texSrcVer(rel, VERS[vi].v);
  const texSrcVer = (rel, ver) => 'mcimg://v/' + encodeURIComponent(ver) + '/' + encSeg(rel);
  const iconSrc = (r, i) => (NATIVE ? texSrc(r[7][i]) : hex(r[8][i]));

  /* 本机装了哪些版本（拿不到就当作全都有，网页版走 thumbs 不需要） */
  let INSTALLED = null;
  if (NATIVE && window.mcapi.game) {
    window.mcapi.game().then(g => { INSTALLED = new Set((g && g.versions) || []); }).catch(() => { INSTALLED = null; });
  }
  const GEN_EGG = /^textures\/item\/spawn_egg(_overlay)?\.png$/;
  const IDMAP = new Map();
  ITEMS.forEach(x => { if (!IDMAP.has(x.id + '|' + x.type)) IDMAP.set(x.id + '|' + x.type, x); });
  const OTHER = { '方块': '物品', '物品': '方块' };
  const eggMob = id => (id.endsWith('_spawn_egg') ? id.slice(0, -'_spawn_egg'.length) : '');
  function loadMobs() {
    if (!NATIVE || !window.mcapi || !window.mcapi.entityMobs) { MOBS = []; mobsVer = ''; return; }
    const ver = VERS[vi].v;
    const token = ++mobsToken;
    const defs = [];
    const seen = new Set();
    for (const it of ITEMS) {
      if (!/_spawn_egg$/.test(it.id)) continue;
      const r = recOf(it, vi) || it.ranges[it.ranges.length - 1];
      if (!r) continue;
      const key = eggMob(it.id);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      defs.push({ key, zh: String(r[2] || key).replace(/刷怪蛋$/, '').trim(), en: String(r[3] || '').replace(/ Spawn Egg$/, '').trim() });
    }
    window.mcapi.entityMobs(ver, defs.map(d => d.key), st.pack ? st.pack.path : '', st.pack ? st.pack.kind : '').then(res => {
      if (token !== mobsToken) return;
      mobsVer = ver;
      MOBS = defs.map(d => {
        const h = res && res[d.key];
        return { key: d.key, zh: d.zh, en: d.en, files: (h && h.files) || [], total: (h && h.total) || 0, packFiles: (h && h.packFiles) || [] };
      }).filter(m => m.files.length);
      if (st.cat === 'mobs') {
        st.view = buildView();
        st.cur = Math.min(st.cur, Math.max(0, st.view.length - 1));
        st.page = Math.floor(st.cur / PER);
        renderGrid();
        renderDetail(st.view[st.cur] || null);
      }
    }).catch(() => { });
  }
  let PACK_BUST = Date.now();
  function packImgUrl(packPath, packKind, rel) {
    const u = window.mcapi.packImg(packPath, packKind, rel);
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + 't=' + PACK_BUST;
  }
  function mobSrc(m, file, ver) {
    if (m && file && st.pack && m.packFiles && m.packFiles.indexOf(file) >= 0 && window.mcapi.packImg) {
      return packImgUrl(st.pack.path, st.pack.kind, file);
    }
    return texSrcVer(file, ver);
  }
  /* 不再打包 Mojang 头颅缩略图：预览一律走运行时图标缓存（a.thumb）或物品/穿戴贴图 */
  function armorName(key, label) {
    if (label) return { zh: label, en: label };
    const headZh = { carved_pumpkin: '雕刻南瓜', zombie_head: '僵尸头', skeleton_skull: '骷髅头', wither_skeleton_skull: '凋灵骷髅头', creeper_head: '苦力怕头', piglin_head: '猪灵头', dragon_head: '龙首', player_head: '玩家头' };
    const horseZh = { leather_horse_armor: '皮革马铠', iron_horse_armor: '铁马铠', golden_horse_armor: '金质马铠', diamond_horse_armor: '钻石马铠', copper_horse_armor: '铜质马铠', netherite_horse_armor: '下界合金马铠' };
    const colorZh = { white: '白色', orange: '橙色', magenta: '品红色', light_blue: '淡蓝色', yellow: '黄色', lime: '黄绿色', pink: '粉红色', gray: '灰色', light_gray: '淡灰色', cyan: '青色', purple: '紫色', blue: '蓝色', brown: '棕色', green: '绿色', red: '红色', black: '黑色' };
    if (headZh[key]) return { zh: headZh[key], en: key };
    if (horseZh[key]) return { zh: horseZh[key], en: key };
    if (key === 'turtle_helmet') return { zh: '海龟壳', en: key };
    if (key === 'elytra') return { zh: '鞘翅', en: key };
    if (key === 'shield') return { zh: '盾牌', en: key };
    if (key === 'wolf_armor') return { zh: '狼铠', en: key };
    if (key === 'saddle') return { zh: '鞍', en: key };
    if (key === 'cape') return { zh: '披风', en: key };
    const cm = key.match(/^(white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)_carpet$/);
    if (cm) return { zh: colorZh[cm[1]] + '地毯', en: key };
    const hm = key.match(/^(leather|chainmail|copper|golden|iron|diamond|netherite)_(helmet|chestplate|leggings|boots)$/);
    if (hm) {
      const mat = { leather: '皮革', chainmail: '锁链', copper: '铜质', golden: '金质', iron: '铁质', diamond: '钻石', netherite: '下界合金' }[hm[1]];
      const slot = { helmet: '头盔', chestplate: '胸甲', leggings: '护腿', boots: '靴子' }[hm[2]];
      return { zh: mat + slot, en: key };
    }
    const it = IDMAP.get(key + '|物品');
    const r = it ? recOf(it, vi) : null;
    return { zh: String((r && r[2]) || key), en: String((r && r[3]) || key) };
  }
  function loadArmor() {
    if (st.cat !== 'armor') return;
    if (!NATIVE || !window.mcapi || !window.mcapi.armorSets) { ARMOR = []; armorVer = ''; return; }
    const ver = VERS[vi].v;
    const token = ++armorToken;
    const pack = st.pack;
    window.mcapi.armorSets(ver, pack ? pack.path : '', pack ? pack.kind : '').then(res => {
      if (token !== armorToken) return;
      armorVer = ver;
      ARMOR = ((res && res.sets) || []).map(s => Object.assign({}, s, armorName(s.key, s.label)));
      if (st.cat === 'armor') {
        st.view = buildView();
        st.cur = Math.min(st.cur, Math.max(0, st.view.length - 1));
        st.page = Math.floor(st.cur / PER);
        renderGrid();
        renderDetail(st.view[st.cur] || null);
      }
    }).catch(() => { });
  }
  /* ---------------- 游戏UI：textures/gui/** 全部界面贴图 ----------------
     目录只用来分组，文件名按词元翻成中文；查词表缺的就保留英文原词。 */
  const GUI_GROUP = {
    'advancements/backgrounds': '进度背景', 'advancements': '进度界面',
    'container/creative_inventory': '创造物品栏', 'container': '容器界面',
    'title/background': '标题画面', 'title': '标题画面',
    'hanging_signs': '悬挂告示牌', 'presets': '世界预设', 'realms': 'Realms 菜单',
    'sprites/advancements': '进度界面', 'sprites/boss_bar': 'Boss血条',
    'sprites/container/anvil': '铁砧', 'sprites/container/beacon': '信标',
    'sprites/container/blast_furnace': '高炉', 'sprites/container/brewing_stand': '酿造台',
    'sprites/container/bundle': '收纳袋', 'sprites/container/cartography_table': '制图台',
    'sprites/container/crafter': '合成器', 'sprites/container/creative_inventory': '创造物品栏',
    'sprites/container/enchanting_table': '附魔台', 'sprites/container/furnace': '熔炉',
    'sprites/container/grindstone': '砂轮', 'sprites/container/horse': '马',
    'sprites/container/inventory': '物品栏界面', 'sprites/container/loom': '织布机',
    'sprites/container/slot': '槽位图标', 'sprites/container/smithing': '锻造台',
    'sprites/container/smoker': '烟熏炉', 'sprites/container/stonecutter': '切石机',
    'sprites/container/villager': '村民交易', 'sprites/container': '容器部件',
    'sprites/dialog': '对话框', 'sprites/gamemode_switcher': '游戏模式切换',
    'sprites/hud/heart': '生命值', 'sprites/hud/locator_bar_dot': '定位条',
    'sprites/hud': '状态栏图标', 'sprites/icon': '图标', 'sprites/notification': '通知',
    'sprites/pending_invite': '待处理邀请', 'sprites/player_list': '玩家列表',
    'sprites/popup': '弹窗', 'sprites/realm_status': 'Realms 状态',
    'sprites/recipe_book': '配方书', 'sprites/server_list': '服务器列表',
    'sprites/social_interactions': '社交菜单', 'sprites/spectator': '旁观者菜单',
    'sprites/statistics': '统计', 'sprites/toast': '成就提示', 'sprites/tooltip': '提示框',
    'sprites/transferable_list': '传送列表', 'sprites/widget': '控件',
    'sprites/world_list': '世界列表', 'sprites': '界面部件'
  };
  const GUI_WORD = {
    /* 状态 / 修饰 */
    full: '满', half: '半', empty: '空', blinking: '闪烁', hardcore: '极限',
    highlighted: '高亮', selected: '选中', unselected: '未选中', disabled: '禁用', enabled: '启用',
    obtained: '已达成', unobtained: '未达成', progress: '进度', background: '背景', overlay: '叠加层',
    locked: '锁定', unlocked: '解锁', default: '默认', craftable: '可合成', uncraftable: '不可合成',
    marked: '已标记', unseen: '未读', new: '新的', expired: '已过期', expires: '将过期', used: '已使用',
    available: '可用', modified: '已修改', incompatible: '不兼容', draft: '草稿', demo: '演示',
    legacy: '旧版', snapshot: '快照', broken: '损坏', unknown: '未知', unreachable: '无法连接',
    duplicated: '重复', soon: '敬请期待', more: '更多', many: '多个', of: '的', to: '至', no: '无',
    bursting: '破裂', hovered: '悬停', seen: '已读', current: '当前', playing: '播放中',
    /* HUD */
    heart: '心', absorbing: '伤害吸收', poisoned: '中毒', withered: '凋零', frozen: '冰冻',
    vehicle: '载具', container: '外框', air: '氧气泡', bubbles: '气泡', armor: '护甲',
    food: '饥饿值', hunger: '饥饿', crosshair: '准星', attack: '攻击', indicator: '指示器',
    jump: '跳跃', cooldown: '冷却', locator: '定位', bar: '条', arrow: '箭头',
    experience: '经验', hotbar: '快捷栏', offhand: '副手', left: '左', right: '右',
    selection: '选中框', effect: '状态效果', ambient: '环境',
    /* 控件 */
    tab: '页签', tabs: '页签', button: '按钮', checkbox: '复选框', slider: '滑块',
    handle: '手柄', scroller: '滚动条', page: '页', backward: '上一页', forward: '下一页',
    cross: '关闭', text: '文本', field: '输入框', slot: '槽位', frame: '框', icon: '图标',
    icons: '图标', widgets: '控件图集', bars: '状态条', toast: '提示条', notification: '通知',
    checkmark: '对勾', strikethrough: '删除线', /* 菜单 / 列表 */
    recipe: '配方', book: '书', advancement: '进度', task: '任务', goal: '目标',
    challenge: '挑战', title: '标题', panorama: '全景', realm: 'Realms', realms: 'Realms',
    status: '状态', world: '世界', list: '列表', server: '服务器', ping: '延迟',
    pinging: '测延迟', player: '玩家', social: '社交', interactions: '交互',
    spectator: '旁观者', statistics: '统计', dialog: '对话框', popup: '弹窗',
    gamemode: '游戏模式', switcher: '切换器',
    /* 容器 */
    bundle: '收纳袋', crafting: '合成', table: '台', furnace: '熔炉', smoker: '烟熏炉',
    blast: '高炉', beacon: '信标', anvil: '铁砧', brewing: '酿造', stand: '台',
    cartography: '制图', grindstone: '砂轮', loom: '织布机', smithing: '锻造',
    stonecutter: '切石机', villager: '村民', horse: '马', inventory: '物品栏',
    generic: '通用', creative: '创造', shulker: '潜影盒', chest: '箱子', hopper: '漏斗',
    dispenser: '发射器', crafter: '合成器', enchanting: '附魔', enchantment: '附魔',
    fuel: '燃料', lit: '燃烧', burn: '燃烧', flame: '火焰',
    /* 方位 */
    top: '上', bottom: '下', middle: '中', above: '上方', below: '下方', up: '上',
    down: '下', front: '前', back: '后',
    /* 贸易 / 素材 */
    filter: '筛选', move: '移动', stock: '库存', trade: '交易', discount: '折扣',
    keys: '按键', banner: '旗帜', pattern: '图案', dye: '染料', lapis: '青金石',
    lazuli: '青金石', emerald: '绿宝石', diamond: '钻石', amethyst: '紫水晶',
    shard: '碎片', quartz: '石英', ingot: '锭', redstone: '红石', dust: '粉末',
    axe: '斧', pickaxe: '镐', shovel: '锹', hoe: '锄', sword: '剑', shield: '盾牌',
    helmet: '头盔', chestplate: '胸甲', leggings: '护腿', boots: '靴子', saddle: '鞍',
    potion: '药水', map: '地图',
    /* 杂项 */
    resource: '资源', packs: '资源包', options: '选项', music: '音乐', language: '语言',
    accessibility: '无障碍', tutorial: '教程', credits: '制作人员', edition: '版本',
    minceraft: 'Minceraft', mojangstudios: 'Mojang Studios', scroll: '滚动',
    sort: '排序', search: '搜索', info: '信息', notes: '备注', news: '新闻',
    confirm: '确认', cancel: '取消', accept: '接受', reject: '拒绝', join: '加入',
    invite: '邀请', upload: '上传', stream: '直播', teleport: '传送', mute: '静音',
    unmute: '取消静音', white: '白色', yellow: '黄色', green: '绿色', blue: '蓝色',
    red: '红色', pink: '粉色', purple: '紫色', bowtie: '领结', large: '大', small: '小',
    /* 复合词（优先于逐词翻译） */
    crafting_table: '工作台', blast_furnace: '高炉', brewing_stand: '酿造台',
    cartography_table: '制图台', enchanting_table: '附魔台', smithing_table: '锻造台',
    creative_inventory: '创造物品栏', recipe_book: '配方书', server_list: '服务器列表',
    world_list: '世界列表', player_list: '玩家列表', social_interactions: '社交菜单',
    gamemode_switcher: '游戏模式切换', locator_bar: '定位条', experience_bar: '经验条',
    jump_bar: '跳跃条', attack_indicator: '攻击指示器', slot_frame: '槽位框',
    text_field: '输入框', cross_button: '关闭按钮', locked_button: '锁定按钮',
    unlocked_button: '解锁按钮', food_empty: '饥饿值空', food_full: '饥饿值满',
    food_half: '饥饿值半', food_empty_hunger: '饥饿值空·饿', food_full_hunger: '饥饿值满·饿',
    food_half_hunger: '饥饿值半·饿', smithing_template_armor_trim: '锻造模板·盔甲纹饰',
    smithing_template_netherite_upgrade: '锻造模板·下界合金升级', armor_trim: '盔甲纹饰',
    netherite_upgrade: '下界合金升级', llama_armor: '羊驼装饰', horse_armor: '马铠',
    redstone_dust: '红石粉', lapis_lazuli: '青金石', amethyst_shard: '紫水晶碎片',
    brewing_fuel: '酿造燃料', resource_packs: '资源包界面', options_background: '选项背景',
    light_dirt_background: '浅色泥土背景', demo_background: '演示模式背景',
    locator_bar_arrow: '定位条箭头', boss_bar: 'Boss血条',
    /* 补充：实测 26.3 里还在冒英文的词 */
    friends: '好友', inspiration: '灵感', minigames: '小游戏', adventure: '冒险',
    notched: '刻痕', separator: '分隔线', menu: '菜单', inworld: '游戏内',
    header: '顶端', footer: '底端', error: '错误', warning: '警告', report: '举报',
    box: '框', highlight: '高亮', link: '链接', dark: '深色', light: '浅色',
    remove: '移除', select: '选中', unselect: '取消选中', template: '模板',
    video: '视频', operator: '管理员', progressbar: '进度条', nautilus: '鹦鹉螺',
    mouse: '鼠标', item: '物品', level: '等级', block: '方块', make: '制作',
    nether: '下界', mined: '挖掘', crafted: '合成', picked: '拾取', dropped: '丢弃',
    closed: '关闭', oak: '橡木', spruce: '云杉', birch: '白桦', jungle: '丛林',
    acacia: '金合欢', cherry: '樱花', crimson: '绯红', warped: '诡异',
    mangrove: '红树', pale: '苍白', poplar: '白杨', dirt: '泥土', stone: '石头',
    grass: '草', sand: '沙子', wood: '木头', planks: '木板', glass: '玻璃',
    pane: '板', button: '按钮', beam: '光束', portal: '传送门', fog: '雾',
    vignette: '暗角', tint: '色调', decal: '贴花', marker: '标记',
    bamboo: '竹木', wooden: '木制', tree: '树', spawn: '出生点', survival: '生存',
    brew: '酿造', husbandry: '畜牧业', end: '末地', out: '外部', open: '开启',
    close: '关闭', click: '点击', now: '现在', system: '系统', team: '队伍',
    request: '请求', chat: '聊天', reporting: '举报中', trial: '试炼',
    movement: '移动', border: '边框', length: '长度', window: '窗口',
    private: '私有', isles: '岛屿', result: '结果', spear: '矛',
    illustrations: '插图', send: '发送', loading: '加载中', scaled: '缩放',
    fill: '填充', preedit: '预编辑', unpowered: '未充能', powered: '充能',
    bug: '缺陷', slots: '槽位',
    '0': '零', '1': '一', '2': '二', '3': '三', '4': '四', '5': '五',
    '6': '六', '7': '七', '8': '八', '9': '九', '10': '十',
    '11': '十一', '12': '十二', '13': '十三', '14': '十四', '15': '十五',
    '16': '十六', '17': '十七', '18': '十八', '19': '十九', '20': '二十'
  };
  /* 少数整图给个更顺口的名字 */
  const GUI_EXACT = {
    'container/inventory': '物品栏（背包）',
    'container/generic_54': '通用容器（大箱子·54格）',
    'container/generic_27': '通用容器（27格）',
    'container/creative_inventory/tab_items': '创造物品栏 · 物品页签',
    'container/creative_inventory/tab_inventory': '创造物品栏 · 物品栏页签',
    'widgets': '控件图集（旧版）',
    'icons': '状态图标图集',
    'bars': '状态条图集',
    'book': '书本阅读界面',
    'checkbox': '复选框（旧版）',
    'presets': '世界预设图标',
    'title/mojangstudios': '标题画面 · Mojang Studios',
    'title/minceraft': '标题画面 · Minceraft 彩蛋'
  };
  function guiGroupOf(dirs) {
    if (!dirs.length) return '通用界面';
    for (let n = Math.min(dirs.length, 3); n >= 1; n--) {
      const k = dirs.slice(0, n).join('/');
      if (GUI_GROUP[k]) return GUI_GROUP[k];
    }
    return '界面';
  }
  function guiWords(name) {
    const parts = String(name || '').toLowerCase().split('_').filter(Boolean);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      let hit = '', used = 0;
      for (let n = 3; n >= 1; n--) {
        if (i + n > parts.length) continue;
        const k = parts.slice(i, i + n).join('_');
        if (GUI_WORD[k]) { hit = GUI_WORD[k]; used = n; break; }
      }
      if (hit) { out.push(hit); i += used - 1; }
      else out.push(parts[i]);
    }
    return out.join(' ');
  }
  /* rel 形如 'sprites/hud/heart/full.png'（相对 textures/gui/） */
  function guiLabel(rel) {
    const segs = String(rel || '').split('/');
    const file = (segs.pop() || '').replace(/\.png$/i, '');
    const group = guiGroupOf(segs);
    const exact = GUI_EXACT[segs.concat(file).join('/')];
    return { zh: exact || (group + ' · ' + guiWords(file)), en: file, group };
  }
  function guiSrc(g, ver) {
    const rel = String(g.path || '').replace(/^assets\/minecraft\//, '');
    if (st.pack && g.packFiles && g.packFiles.indexOf(rel) >= 0 && window.mcapi && window.mcapi.packImg) {
      return packImgUrl(st.pack.path, st.pack.kind, rel);
    }
    return texSrcVer(rel, ver);
  }
  function loadGui() {
    if (st.cat !== 'gui') return Promise.resolve();
    if (!NATIVE || !window.mcapi || !window.mcapi.guiTextures) { GUI = []; guiVer = ''; return Promise.resolve(); }
    const ver = VERS[vi].v;
    const token = ++guiToken;
    const pack = st.pack;
    return window.mcapi.guiTextures(ver, pack ? pack.path : '', pack ? pack.kind : '').then(res => {
      if (token !== guiToken) return;
      guiVer = ver;
      const packFiles = (res && res.packFiles) || [];
      GUI = ((res && res.files) || []).map(p => {
        const path = String(p).replace(/^assets\/minecraft\//, '');
        const rel = path.replace(/^textures\/gui\//i, '');
        const lab = guiLabel(rel);
        return { path, rel, zh: lab.zh, en: lab.en, group: lab.group, packFiles };
      });
      if (st.cat === 'gui') {
        st.view = buildView();
        st.cur = Math.min(st.cur, Math.max(0, st.view.length - 1));
        st.page = Math.floor(st.cur / PER);
        renderGrid();
        renderDetail(st.view[st.cur] || null);
      }
    }).catch(() => { });
  }
  function iconPick(it, v) {
    const r = recOf(it, v);
    if (!r) return null;
    if (r[7].length) return { files: r[7], shas: r[8], ver: VERS[v].v, borrowed: false };
    if (NATIVE && it.id.indexOf('_wall_') >= 0) {
      const baseId = it.id.replace('_wall_', '_');
      const wb = IDMAP.get(baseId + '|' + it.type);
      if (wb) {
        const wr = recOf(wb, v);
        if (wr && wr[7].length) return { files: wr[7], shas: wr[8], ver: VERS[v].v, borrowed: true, sibling: true };
        const wa = wb.ranges.filter(x => x[7].length);
        for (const x of wa) {
          for (let k = Math.min(x[1], v); k >= x[0]; k--) {
            if (!INSTALLED || INSTALLED.has(VERS[k].v)) {
              return { files: x[7], shas: x[8], ver: VERS[k].v, borrowed: true, sibling: true };
            }
          }
        }
      }
    }
    if (NATIVE) {
      const sib = IDMAP.get(it.id + '|' + (OTHER[it.type] || ''));
      if (sib) {
        const sr = recOf(sib, v);
        if (sr && sr[7].length) return { files: sr[7], shas: sr[8], ver: VERS[v].v, borrowed: true, sibling: true };
        const sa = sib.ranges.filter(x => x[7].length);
        if (sa.length) {
          for (const x of sa) {
            for (let k = Math.min(x[1], v); k >= x[0]; k--) {
              if (!INSTALLED || INSTALLED.has(VERS[k].v)) {
                return { files: x[7], shas: x[8], ver: VERS[k].v, borrowed: true, sibling: true };
              }
            }
          }
        }
      }
    }
    if (!NATIVE) return { files: [], shas: [], ver: VERS[v].v, borrowed: false };
    const cands = it.ranges.filter(x => x[7].length && x[0] <= v).slice().sort((a, b) => (b[0] - a[0]));
    const pickIn = x => { for (let k = Math.min(x[1], v); k >= x[0]; k--) if (!INSTALLED || INSTALLED.has(VERS[k].v)) return VERS[k].v; return null; };
    for (const x of cands) {
      const got = pickIn(x);
      if (got) return { files: x[7], shas: x[8], ver: got, borrowed: true };
    }
    return { files: [], shas: [], ver: VERS[v].v, borrowed: false };
  }
  const pickSrc = (pick, i) => (NATIVE ? texSrcVer(pick.files[i], pick.ver) : hex(pick.shas[i]));
  const base = f => f.split('/').pop();
  const verText = rr => (rr[0] === rr[1] ? VERS[rr[0]].v : VERS[rr[0]].v + ' – ' + VERS[rr[1]].v);
  const hasAsset = rr => !!(rr[7].length || rr[4] || rr[5] || (rr[6] && rr[6].length));
  const hasModel = rr => !!(rr && ((rr[6] && rr[6].length) || rr[5]));
  /* 当前版本的模型存在性以 jar 为准；没扫到时退回 data.js 的记录 */
  const MDL_MAP = new Map();
  let mdlVer = '', mdlPending = null;
  function modelOf(it, rr) {
    const m = MDL_MAP.get(it.id);
    return m === undefined ? hasModel(rr) : m;
  }
  function ensureModelMap(ver) {
    if (mdlVer === ver) return mdlPending || Promise.resolve();
    mdlVer = ver;
    MDL_MAP.clear();
    const my = ver;
    mdlPending = window.mcapi.modelPresence(ver, ITEMS.map(it => it.id)).then(res => {
      if (mdlVer !== my) return;
      for (const k of Object.keys(res || {})) MDL_MAP.set(k, !!res[k]);
      mdlPending = null;
    }).catch(() => { if (mdlVer === my) mdlPending = null; });
    return mdlPending;
  }
  const itemDiffers = it => {
    if (it._diff != null) return it._diff;
    let d = false;
    for (let i = 1; i < it.ranges.length; i++) {
      const a = it.ranges[i - 1], b = it.ranges[i];
      if (a[7].join('|') !== b[7].join('|') || JSON.stringify(a[6]) !== JSON.stringify(b[6]) ||
          a[4] !== b[4] || a[5] !== b[5]) { d = true; break; }
    }
    it._diff = d;
    return d;
  };
  const packShort = p => (p && p.label ? String(p.label).split(' · ').slice(-1)[0] : '');

  /* 模型文件名 → 人话（多出来的那段后缀就是「另一个外形」） */
  const TOK = {
    on: '燃烧中', off: '熄灭', lit: '点亮', powered: '通电', unpowered: '断电',
    front: '正面', side: '侧面', top: '顶面', bottom: '底面', inner: '内角', outer: '外角',
    straight: '直路', upper: '上半', lower: '下半', left: '左侧', right: '右侧',
    open: '打开', closed: '关闭', trim: '纹饰', stage: '生长阶段',
    amethyst: '紫水晶', copper: '铜', diamond: '钻石', emerald: '绿宝石', gold: '金',
    iron: '铁', lapis: '青金石', netherite: '下界合金', quartz: '石英', resin: '树脂',
    redstone: '红石', snow: '积雪', snowy: '积雪', crack: '裂纹', dot: '点状', line: '线状',
    cross: '十字', core: '核心', base: '底座', head: '头部', foot: '底部', post: '柱', wall: '墙面',
    slab: '台阶', stairs: '楼梯', corner: '转角', side_alt: '侧面（变体）'
  };
  const modelLabel = (rel, id) => {
    const name = rel.replace(/^models\//, '').replace(/\.json$/, '').split('/').pop();
    let suf;
    if (name === id) return '';
    const p = id + '_';
    suf = name.indexOf(p) === 0 ? name.slice(p.length) : name;
    if (!suf) return '';
    return suf.split('_').map(t => TOK[t] || t).join('·');
  };
  const texId = f => 'minecraft:' + f.replace(/^textures\//, '').replace(/\.png$/, '');
  /* 显示用短路径：去掉 assets/minecraft/，太长就只留「…/文件名」——文件名才是区分不同模型的关键 */
  const prettyPath = v => {
    const short = v.replace(/^assets\/minecraft\//, '');
    if (short.length <= 42) return short;
    const i = short.lastIndexOf('/');
    const file = short.slice(i + 1);
    if (file.length <= 42) return '…/' + file;
    return file.slice(0, 18) + '…' + file.slice(-22);
  };
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  /* ---------------- 版本下拉 ---------------- */
  function fillVers() {
    for (let i = VERS.length - 1; i >= 0; i--) {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = VERS[i].v;
      verSel.appendChild(o);
    }
    verSel.value = String(vi);
    fmtEl.textContent = VERS[vi].fmt ? '资源包格式 ' + VERS[vi].fmt : '';
    subEl.textContent = VERS[0].v + ' – ' + VERS[VERS.length - 1].v + ' · ' + VERS.length + ' 个版本';
  }

  /* ---------------- 分类页签（原版创造模式那排） ---------------- */
  const ALL_CAT = (M.meta.cats || []).find(c => c.id === 'all') || { id: 'all', zh: '全部', icon: '' };
  const TOP_CATS = CATS.slice(0, 7);
  const BOT_CATS = CATS.slice(7);
  const catZh = id => (id === 'all' ? ALL_CAT.zh : (CATS.find(c => c.id === id) || { zh: id }).zh);

  /* 分类页签的图标：桌面版按 data.js 的 hint（游戏内页签图标物品）渲染，网页版读预生成的 thumbs */
  function fillIcon(slot, res, size, ver) {
    if (!res) return false;
    if (res.type === 'canvas') {
      res.canvas.className = 'iso';
      slot.replaceChildren(res.canvas);
      return true;
    }
    if (res.texture && res.tint && window.MCIso && MCIso.flatCanvas) {
      MCIso.flatCanvas(ver, res.texture, res.tint, size).then(c => {
        if (c) { c.className = 'iso'; slot.replaceChildren(c); }
      });
      return true;
    }
    if (res.texture) {
      const im = el('img');
      im.src = texSrcVer(res.texture, ver);
      im.alt = '';
      slot.replaceChildren(im);
      return true;
    }
    return false;
  }

  function tabIcon(c) {
    const slot = el('span', 'ticon');
    /* 游戏UI：先用文字占位，3D 物品图标渲染好之后由 fillIcon 整块替换 */
    if (c.id === 'gui') {
      const t = el('span', 'tglyph'); t.textContent = 'UI'; t.title = '游戏UI';
      slot.appendChild(t);
    }
    if (!NATIVE) {
      const t = el('span', 'tglyph'); t.textContent = c.zh ? c.zh.slice(0, 1) : '?';
      slot.appendChild(t);
      return slot;
    }
    const ver = (VERS[vi] || VERS[0] || {}).v;
    const isMob = c.id === 'mobs';
    const hint = c.hint || (isMob ? 'zombie_head' : 'compass');
    /* 没有打包缩略图：先用文字占位，3D 图标 / 图标缓存到了再替换 */
    const thumb = () => {
      if (slot.querySelector('img') || slot.querySelector('.tglyph')) return;
      const t = el('span', 'tglyph'); t.textContent = c.zh ? c.zh.slice(0, 1) : '?';
      slot.replaceChildren(t);
    };
    thumb();
    if (isMob && ver) {
      /* 生物页签图标：从当前版本 jar 的僵尸皮肤裁 8×8 头部正面，取不到再退回图标缓存/文字 */
      const cv = el('canvas');
      cv.width = 16; cv.height = 16;
      cv.title = '生物'; cv.setAttribute('aria-label', '生物');
      cv.style.imageRendering = 'pixelated';
      const ctx = cv.getContext('2d');
      const img = new Image();
      img.onload = () => {
        try {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 16, 16);
          slot.replaceChildren(cv);
        } catch (e) { thumb(); }
      };
      img.onerror = () => {
        if (window.mcapi && window.mcapi.iconUrl && ICON_CACHE.ready && ICON_CACHE.ver === ver) {
          const im2 = el('img');
          im2.alt = '生物'; im2.title = '生物';
          im2.onerror = () => thumb();
          im2.src = window.mcapi.iconUrl(ver, 'zombie_head', 'png');
          slot.replaceChildren(im2);
        } else thumb();
      };
      img.src = texSrcVer('textures/entity/zombie/zombie.png', ver);
      return slot;
    }
    if (ver && window.MCIso && (isMob ? MCIso.icon : MCIso.item)) {
      if (isMob && MCIso.icon) {
        MCIso.icon(ver, 'block/zombie_head', 64).then(res => {
          if (res && fillIcon(slot, res, 64, ver)) return;
          if (MCIso.item) MCIso.item(ver, 'zombie_head', 64).then(r2 => {
            if (r2 && fillIcon(slot, r2, 64, ver)) return;
            thumb();
          }).catch(() => { });
        }).catch(() => { });
      } else {
        MCIso.item(ver, hint, 64).then(res => {
          if (!res) return;
          if (fillIcon(slot, res, 64, ver)) return;
          thumb();
        }).catch(() => { });
      }
    }
    return slot;
  }

  function tabBtn(c) {
    const b = el('button', 'tab' + (st.cat === c.id ? ' on' : ''));
    b.title = c.zh;
    b.setAttribute('aria-label', c.zh);
    b.appendChild(tabIcon(c));
    b.addEventListener('click', () => setCat(c.id));
    return b;
  }

  function renderTabs() {
    tabTopEl.replaceChildren(tabBtn(ALL_CAT), ...TOP_CATS.map(tabBtn));
    tabBotEl.replaceChildren(...BOT_CATS.map(tabBtn));
    catNameEl.textContent = catZh(st.cat);
  }

  function setCat(id) {
    st.cat = id;
    st.cur = 0; st.page = 0; st.chip = 0;
    renderTabs();
    animateSwap = true;
    loadMobs();
    loadArmor();
    loadGui();
    renderGrid();
    renderDetail(st.view[0] || null);
    saveState();
  }

  /* 启动 / 切版本：主进程后台把该版本资源预解包，点「文件位置」直接打开已有文件 */
  let prepToken = 0, prepBusy = false;
  function setExtract(show, text, pct, indet) {
    if (!extractEl) return;
    if (!show) { extractEl.hidden = true; return; }
    extractEl.hidden = false;
    extractText.textContent = text || '正在提取文件…';
    const v = pct == null ? 0 : Math.max(0, Math.min(100, pct));
    extractPct.textContent = v + '%';
    extractFill.style.width = indet ? '100%' : (Math.max(2, v) + '%');
    extractFill.classList.toggle('indet', !!indet);
  }
  function prepFiles(ver) {
    if (!NATIVE || !window.mcapi || !window.mcapi.prep) return;
    const token = ++prepToken;
    prepBusy = true;
    clearInterval(prepEl._poll);
    clearTimeout(prepEl._t);
    prepEl.textContent = '';
    setExtract(true, '正在提取 ' + ver + ' 文件…', 0);
    const stop = () => { clearInterval(prepEl._poll); prepEl._poll = 0; };
    let finished = false;
    const finish = () => {
      if (finished || token !== prepToken) return;
      finished = true;
      prepBusy = false;
      stop();
      prepEl.textContent = '';
      setExtract(true, '文件已就绪', 100);
      clearTimeout(prepEl._t);
      prepEl._t = setTimeout(() => { if (token === prepToken) setExtract(false); }, 900);
    };
    prepEl._poll = setInterval(async () => {
      try {
        const s = await window.mcapi.prepStatus(ver);
        if (token !== prepToken) return;
        if (s && s.status === 'done') { finish(); return; }
        if (s && s.status === 'running' && s.total) {
          const p = Math.min(100, Math.round(100 * s.done / s.total));
          prepEl.textContent = '正在提取 ' + ver + ' 文件… ' + p + '%';
          setExtract(true, '正在提取 ' + ver + ' 文件…', p);
        }
      } catch (e) { }
    }, 300);
    window.mcapi.prep(ver).then(r => {
      if (token !== prepToken) return;
      finish();
      ensureIconCache(ver);
    }).catch(() => {
      if (token === prepToken) { prepBusy = false; stop(); setExtract(false); }
    });
  }

  /* ---------------- 图标磁盘缓存：生成一次，下次启动直接读 PNG ---------------- */
  let cacheToken = 0;
  const ICON_CACHE = { ver: '', ready: false, ids: new Set() };
  let ICON_SOURCE = '';
  let ICON_PREF = 'auto';
  let SETTINGS = {};
  /* 当前版本是否有这张网站图标；有才用网站成品图，没有就回退 jar */
  function thirdIconReady(ver, id) {
    return !!(ICON_CACHE.ready && ICON_CACHE.ver === ver && ICON_CACHE.ids && ICON_CACHE.ids.has(id));
  }
  async function ensureIconCache(ver, forceThird) {
    if (!NATIVE || !window.mcapi || !window.mcapi.iconCacheStatus || !window.MCIso) return;
    const token = ++cacheToken;
    const pref = ICON_PREF || 'auto';
    const offline = !!(SETTINGS && SETTINGS.offline);
    const useCache = async (src) => {
      let s = null;
      try { s = await window.mcapi.iconCacheStatus(ver, src); } catch (e) { }
      if (token !== cacheToken) return null;
      if (!s || !s.ready) return null;
      ICON_SOURCE = src;
      ICON_CACHE.ver = ver;
      ICON_CACHE.ready = true;
      ICON_CACHE.ids = new Set(s.ids || []);
      renderGrid();
      return s;
    };
    /* 设置「本机 jar」：只认 jar 缓存，没有就现生成 */
    if (pref === 'jar') {
      if (await useCache('jar')) return;
    } else {
      /* 网站 / 自动：先看网站缓存 */
      if (await useCache('third')) return;
      /* 自动：网站缓存没有但 jar 缓存现成，先复用，不阻塞界面 */
      if (pref === 'auto' && !forceThird && await useCache('jar')) return;
      /* 离线：跳过网站，直接用本机 jar */
      if (!offline && window.mcapi.thirdIcons) {
        setExtract(true, '正在从图标源下载 ' + ver + ' 的图标…', 0, true);
        let r = null;
        try { r = await window.mcapi.thirdIcons(ver, ITEMS, MOBS); } catch (e) { }
        if (token !== cacheToken) return;
        if (r && r.ok && r.total > 0 && r.count > 0 && await useCache('third')) { setExtract(false); return; }
        setExtract(false);
      }
      ICON_SOURCE = 'jar';
      try { await window.mcapi.setIconSource('jar'); } catch (e) { }
      if (await useCache('jar')) return;
    }
    ICON_CACHE.ver = ver;
    ICON_CACHE.ready = false;
    clearTimeout(prepEl._t);
    clearInterval(prepEl._poll);
    prepEl.textContent = '正在生成图标…';
    setExtract(true, '正在生成 ' + ver + ' 的图标…', 0);
    const list = ITEMS;
    const total = list.length;
    let done = 0, saved = 0, batch = [], savedIds = [];
    for (const it of list) {
      if (token !== cacheToken) return;
      let data = null;
      try {
        const ip = iconPick(it, vi);
        const leatherNow = !!(ip && ip.files.length && !ip.borrowed && leatherIdx(ip.files) >= 0);
        if (!leatherNow) {
          const r = recOf(it, vi);
          let res = null;
          try { res = await window.MCIso.item(ver, it.id, 96); } catch (e) { }
          if (res && res.type === 'canvas' && res.canvas) {
            data = res.canvas.toDataURL('image/png');
          } else if (res && res.type === 'texture' && window.MCIso.flatCanvas) {
            try {
              const c = await window.MCIso.flatCanvas(ver, res.texture, res.tint, 96);
              if (c && c.toDataURL) data = c.toDataURL('image/png');
            } catch (e) { }
          }
          /* 物品模型缺失：退回当前版本的方块模型，再退回当前版本贴图（和界面上的兜底一致） */
          if (!data) {
            const bm = (r && r[6] && r[6][0]) || ('block/' + it.id);
            try {
              const c = await window.MCIso.icon(ver, bm, 96);
              if (c && c.toDataURL) data = c.toDataURL('image/png');
            } catch (e) { }
          }
          /* 普通方块/物品的平面贴图可以兜底；实体贴图（textures/entity/*）是图集，绝不能当图标 */
          if (!data && ip && !ip.borrowed && ip.files.length && !/^textures\/entity\//i.test(ip.files[0])) {
            try {
              const c = await window.MCIso.flatCanvas(ver, ip.files[0], null, 96);
              if (c && c.toDataURL) data = c.toDataURL('image/png');
            } catch (e) { }
          }
        }
      } catch (e) { }
      if (data) { batch.push({ id: it.id, data }); savedIds.push(it.id); }
      done++;
      if (batch.length >= 15 || done === total) {
        try {
          await window.mcapi.saveIcons(ver, batch, false, 0, total);
          saved += batch.length;
        } catch (e) { }
        batch = [];
        prepEl.textContent = '正在生成图标… ' + done + '/' + total;
        setExtract(true, '正在生成 ' + ver + ' 的图标…', Math.round(done / total * 100));
        await new Promise(r => setTimeout(r, 0));
      } else if (done % 10 === 0) {
        prepEl.textContent = '正在生成图标… ' + done + '/' + total;
        setExtract(true, '正在生成 ' + ver + ' 的图标…', Math.round(done / total * 100));
      }
    }
    if (token !== cacheToken) return;
    try { await window.mcapi.saveIcons(ver, [], true, saved, total, savedIds); } catch (e) { }
    ICON_CACHE.ver = ver;
    ICON_CACHE.ready = true;
    ICON_CACHE.ids = new Set(savedIds);
    prepEl.textContent = '';
    setExtract(true, '图标已生成', 100);
    prepEl._t = setTimeout(() => { if (token === cacheToken) setExtract(false); }, 900);
    renderGrid();
  }

  async function startSource() {
    if (!NATIVE) return;
    /* 图标来源跟着设置走；离线时一律本机 jar */
    const pref = (SETTINGS && SETTINGS.offline) ? 'jar' : (ICON_PREF || 'auto');
    ICON_SOURCE = pref === 'jar' ? 'jar' : 'third';
    prepFiles(VERS[vi].v);
  }
  /* 启动 / 切换分类后，后台先把当前分类的图标渲染进缓存，翻页不再闪“?” */
  let warmToken = 0;
  const warmInfo = { total: 0, done: 0 };
  function warmIcons() {
    if (prepBusy) return;
    if (document.hidden) return;               /* 窗口在后台就不预热，把 CPU 让给真正在用的程序 */
    if (!NATIVE || !window.MCIso || !MCIso.item) return;
    if (ICON_SOURCE === 'third') return;
    const token = ++warmToken;
    const ver = VERS[vi].v;
    const start = st.page * PER;
    const list = st.view.slice(start, start + PER * 2).map(x => x.it);
    warmInfo.total = list.length;
    warmInfo.done = 0;
    window.__warm = warmInfo;
    let i = 0;
    const step = () => {
      if (token !== warmToken) return;
      if (prepBusy) return;
      let n = 0;
      while (i < list.length && n < 6) {
        const it = list[i++];
        MCIso.item(ver, it.id, 96).catch(() => { });
        n++;
      }
      warmInfo.done = i;
      if (i < list.length) setTimeout(step, 25);
    };
    setTimeout(step, 1500);
  }

  /* ---------------- 过滤 ---------------- */
  function buildView() {
    const terms = st.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (st.cat === 'armor') {
      const out = [];
      for (const a of ARMOR) {
        const hay = [a.zh, a.en, a.key, (a.worn || []).join(' '), (a.equipment || []).join(' '),
          (a.itemModels || []).join(' '), (a.itemTextures || []).join(' ')].join(' ').toLowerCase();
        if (terms.length && !terms.every(t => hay.indexOf(t) >= 0)) continue;
        out.push({ it: { id: 'armor:' + a.key, type: '铠甲', ranges: [] }, r: [0, 0, a.zh, a.en, '', '', [], (a.worn || []).slice(), [], null], armor: a });
      }
      return out;
    }
    if (st.cat === 'ents') {
      const out = [];
      for (const e of OTHER_ENTS) {
        const hay = [e.zh, e.en, e.key].join(' ').toLowerCase();
        if (terms.length && !terms.every(t => hay.indexOf(t) >= 0)) continue;
        out.push({ it: { id: 'ent:' + e.key, type: '实体', ranges: [] }, r: [0, 0, e.zh, e.en, '', '', [], (e.tex || []).slice(), [], null], ent: e });
      }
      out.sort((a, b) => String(a.ent.zh).localeCompare(String(b.ent.zh), 'zh'));
      return out;
    }
    if (st.cat === 'mobs') {
      const out = [];
      for (const m of MOBS) {
        const hay = [m.zh, m.en, m.key].join(' ').toLowerCase();
        if (terms.length && !terms.every(t => hay.indexOf(t) >= 0)) continue;
        out.push({ it: { id: 'mob:' + m.key, type: '生物', ranges: [] }, r: [0, 0, m.zh, m.en, '', '', [], m.files.slice(), [], null], mob: m });
      }
      out.sort((a, b) => String(a.r[2]).localeCompare(String(b.r[2]), 'zh'));
      return out;
    }
    if (st.cat === 'gui') {
      const out = [];
      for (const g of GUI) {
        const hay = [g.zh, g.en, g.path, g.group].join(' ').toLowerCase();
        if (terms.length && !terms.every(t => hay.indexOf(t) >= 0)) continue;
        out.push({ it: { id: 'gui:' + g.path, type: '界面', ranges: [] }, r: [0, 0, g.zh, g.en, '', '', [], [g.path], [], null], gui: g });
      }
      out.sort((a, b) => a.gui.path.localeCompare(b.gui.path, 'en'));
      return out;
    }
    const out = [];
    for (const it of ITEMS) {
      const r = recOf(it, vi);
      if (!r) continue;
      if (!st.ghost && !hasAsset(r)) continue;
      if (st.cat !== 'all' && catsOf(it).indexOf(st.cat) < 0) continue;
      if (st.only && !r[7].length) continue;
      if (st.model && !modelOf(it, r)) continue;
      if (st.nomodel && modelOf(it, r)) continue;
      if (st.diff && !itemDiffers(it)) continue;
      if (terms.length) {
        const py = (window.MCPY && window.MCPY[r[2]] || []).join(' ');
        const hay = [r[2], r[3], it.id, r[7].join(' '), (r[6] || []).join(' '), r[5], r[4], py].join(' ').toLowerCase();
        if (!terms.every(t => hay.indexOf(t) >= 0)) continue;
      }
      out.push({ it, r: st.cat === 'mobs' ? Object.assign(r.slice(), { 2: String(r[2] || it.id).replace(/刷怪蛋$/, ''), 3: String(r[3] || '').replace(/ Spawn Egg$/, '') }) : r });
    }
    out.sort((a, b) => {
      if (a.it.type !== b.it.type) return a.it.type === '方块' ? -1 : 1;
      return String(a.r[2] || a.it.id).localeCompare(String(b.r[2] || b.it.id), 'zh');
    });
    return out;
  }

  const pageCount = () => Math.max(1, Math.ceil(st.view.length / PER));

  /* ---------------- 图标缺口 ---------------- */
  let GAPS = new Set(), gapsVer = '';
  function paintGaps() {
    if (!gapNote) return;
    const n = GAPS.size;
    gapNote.textContent = n ? '缺 ' + n + ' 个图标' : (gapsVer ? '图标齐全' : '');
    gapNote.classList.toggle('warn', n > 0);
    gapNote.title = n ? '当前版本还差 ' + n + ' 个图标；点这里或「补全图标」只补缺的' : '当前版本的图标已齐';
    document.querySelectorAll('#grid .slot[data-id]').forEach(s => {
      s.classList.toggle('gap', GAPS.has(s.dataset.id));
    });
  }
  async function refreshGaps() {
    const ver = VERS[vi].v;
    try {
      const miss = await window.mcapi.iconGaps(ver, ITEMS.map(it => it.id));
      GAPS = new Set(miss || []); gapsVer = ver; paintGaps();
    } catch (e) { }
  }
  if (gapNote) gapNote.addEventListener('click', () => { if (GAPS.size && btnIcons) btnIcons.click(); });

  /* ---------------- 物品格 ---------------- */
  let animateSwap = false;
  function renderGrid() {
    st.view = buildView();
    const pages = pageCount();
    st.page = clamp(st.page, 0, pages - 1);
    st.cur = clamp(st.cur, 0, Math.max(0, st.view.length - 1));
    st.page = Math.floor(st.cur / PER);

    const frag = document.createDocumentFragment();
    const start = st.page * PER;
    for (let i = 0; i < PER; i++) {
      const idx = start + i;
      const slot = el('div', 'slot');
      const pick = st.view[idx];
      if (!pick) { slot.classList.add('empty'); frag.appendChild(slot); continue; }

      const r = pick.r;
      slot.dataset.id = pick.it.id;
      if (idx === st.cur) slot.classList.add('sel');
      if (!hasAsset(r)) slot.classList.add('gone');
      const ip = iconPick(pick.it, vi);
      const leatherNow = !!(ip && ip.files.length && !ip.borrowed && leatherIdx(ip.files) >= 0);
      /* 本机：只显示当前版本的游戏物品模型；缺图就显示“?”，绝不拿别的版本顶替。 */
      if (pick.ent) {
        const et = pick.ent;
        const etv = VERS[vi].v;
        if (et.tex && et.tex.length) {
          const im = el('img', 'iso mobtex');
          im.alt = '';
          im.src = texSrcVer(et.tex[0], etv);
          im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
          im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
          slot.appendChild(im);
        } else slot.classList.add('noimg');
      } else if (pick.mob) {
        const mobVer = VERS[vi].v;
        const mobId = 'mob:' + pick.mob.key;
        if (thirdIconReady(mobVer, mobId)) {
          const im = el('img', 'iso');
          im.alt = '';
          im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
          im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
          im.src = window.mcapi.iconUrl(mobVer, mobId, 'webp');
          slot.appendChild(im);
        } else {
          const holder = el('div', 'mobicon');
          holder.style.cssText = 'width:96%;height:96%;display:flex;align-items:center;justify-content:center';
          slot.appendChild(holder);
          const fallback = () => {
            holder.remove();
            if (pick.mob.files.length) {
              const im = el('img', 'iso mobtex');
              im.alt = '';
              im.src = mobSrc(pick.mob, pick.mob.files[0], mobVer);
              im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
              im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
              slot.appendChild(im);
            } else slot.classList.add('noimg');
          };
          if (window.MCIso && MCIso.mob) {
            MCIso.mob(mobVer, pick.mob.key, pick.mob.files, 96).then(res => {
              if (!slot.isConnected) return;
              if (res && res.canvas) {
                res.canvas.style.width = '100%';
                res.canvas.style.height = '100%';
                res.canvas.style.imageRendering = 'pixelated';
                holder.replaceChildren(res.canvas);
              } else fallback();
            }).catch(fallback);
          } else fallback();
        }
      } else if (pick.armor) {
        const a = pick.armor, verNow = VERS[vi].v;
        if (/^leather_/.test(a.key) && a.itemTextures && a.itemTextures.length) {
          slot.replaceChildren(leatherIcon(a.itemTextures.map(f => f.replace(/^assets\/minecraft\//, '')), null, 96));
          slot.classList.remove('loading', 'noimg');
        } else {
        const humanoid = ['helmet', 'chestplate', 'leggings', 'boots'].includes(a.slot) && a.worn && a.worn.length;
        const im = el('img', humanoid ? 'iso armorfig' : 'iso');
        im.alt = '';
        const fallback = () => {
          /* 不画史蒂夫：网络图标缺失时只用物品贴图 / 头颅缩略图 / 穿戴贴图。 */
          const tex = (a.itemTextures && a.itemTextures[0]) || '';
          const thumb = a.thumb || '';
          im.className = 'iso';
          if (a.id === 'cape') im.src = capeIconData();
          else if (tex) im.src = texSrcVer(tex.replace(/^assets\/minecraft\//, ''), verNow);
          else if (thumb) im.src = thumb;
          else if (a.worn && a.worn.length) im.src = texSrcVer(a.worn[0].replace(/^assets\/minecraft\//, ''), verNow);
        };
        fallback();
        if (!im.getAttribute('src')) { slot.classList.add('noimg'); }
        else {
          im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
          im.onerror = im.onerror || (() => { im.remove(); slot.classList.add('noimg'); });
          slot.appendChild(im);
        }
        }
      } else if (pick.gui) {
        /* 游戏UI：贴图原样按比例塞进格子，不借用物品图标流程 */
        const g = pick.gui, guiVerNow = VERS[vi].v;
        const im = el('img', 'iso guitex');
        im.alt = '';
        im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
        im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
        im.src = guiSrc(g, guiVerNow);
        slot.appendChild(im);
      } else if (NATIVE) {
        const verNow = VERS[vi].v;
        if (ICON_CACHE.ready && ICON_CACHE.ver === verNow && !leatherNow && ICON_CACHE.ids.has(pick.it.id)) {
          /* 已生成过磁盘缓存：直接读 PNG，不再现场渲染 */
          const im = el('img', 'iso');
          im.alt = '';
          im.onload = () => { if (slot.isConnected) { slot.classList.remove('loading'); slot.classList.remove('noimg'); } };
          im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
          im.src = window.mcapi.iconUrl(verNow, pick.it.id);
          slot.appendChild(im);
        } else if (leatherNow) {
          slot.replaceChildren(leatherIcon(ip.files, ip.shas, 96));
          slot.classList.remove('loading', 'noimg');
        } else {
          slot.classList.add('loading');
          if (window.MCIso && MCIso.item) {
            MCIso.item(verNow, pick.it.id, 96).then(res => {
              if (!slot.isConnected) return;
              slot.classList.remove('loading');
              const done = () => { slot.classList.remove('noimg'); slot.classList.remove('loading'); };
              if (!res) {
                /* 实体/特殊模型：只尝试方块模型，失败就显示占位，不回退实体贴图 */
                const bm = (r[6] && r[6][0]) || ('block/' + pick.it.id);
                const noModel = () => { slot.classList.add('noimg'); };
                if (MCIso.icon) {
                  MCIso.icon(verNow, bm, 96).then(c => {
                    if (!slot.isConnected) return;
                    if (c) { c.className = 'iso'; slot.replaceChildren(c); done(); }
                    else noModel();
                  }).catch(noModel);
                } else noModel();
                return;
              }
              if (res.type === 'canvas') {
                res.canvas.className = 'iso';
                slot.replaceChildren(res.canvas);
                done();
              } else if (res.texture && res.tint && MCIso.flatCanvas) {
                MCIso.flatCanvas(verNow, res.texture, res.tint, 96).then(c => {
                  if (!c || !slot.isConnected) return;
                  c.className = 'iso';
                  slot.replaceChildren(c);
                  done();
                }).catch(() => { slot.classList.add('noimg'); });
              } else if (res.texture) {
                const im = el('img');
                im.alt = '';
                im.onload = () => { if (slot.isConnected) done(); };
                im.onerror = () => { im.remove(); slot.classList.add('noimg'); };
                im.src = texSrcVer(res.texture, verNow);
                slot.replaceChildren(im);
              } else {
                slot.classList.add('noimg');
              }
            }).catch(() => { slot.classList.remove('loading'); slot.classList.add('noimg'); });
          } else {
            slot.classList.remove('loading');
            slot.classList.add('noimg');
          }
        }
      } else {
        /* 网页版：沿用 data.js 的缩略图（本机版不走这里） */
        if (ip && ip.files.length) {
          const img = el('img');
          img.src = pickSrc(ip, 0);
          img.alt = '';
          img.loading = 'lazy';
          img.onerror = function () { this.remove(); slot.classList.add('noimg'); };
          slot.appendChild(img);
          if (ip.borrowed) {
            const bd = el('i', 'brw');
            bd.textContent = '借';
            bd.title = '本机没有这个版本的贴图，借用了 ' + ip.ver + ' 的同名贴图';
            slot.appendChild(bd);
          }
          if (ip.files.length > 1) {
            const n = el('b', 'num');
            n.textContent = ip.files.length;
            slot.appendChild(n);
          }
        } else {
          slot.classList.add('noimg');
        }
      }
      slot.addEventListener('click', () => select(idx));
      slot.addEventListener('mouseenter', e => showTip(pick, e));
      slot.addEventListener('mousemove', moveTip);
      slot.addEventListener('mouseleave', hideTip);
      frag.appendChild(slot);
    }

    if (!st.view.length) {
      const e = el('div', 'empty');
      e.style.gridColumn = '1/-1';
      e.style.gridRow = '1 / span ' + ROWS;
      e.textContent = '这个分类下没有匹配的物品';
      frag.appendChild(e);
    }
    gridEl.replaceChildren(frag);
    paintGaps();

    /* 滚动条 */
    const trackH = trackEl.clientHeight || 180;
    trackEl.style.display = pages > 1 ? '' : 'none';
    thumbEl.style.display = pages > 1 ? 'block' : 'none';
    const th = Math.max(20, Math.round(trackH * Math.min(1, PER / Math.max(1, st.view.length))));
    thumbEl.style.height = th + 'px';
    thumbEl.style.top = Math.round((trackH - th) * (st.page / Math.max(1, pages - 1))) + 'px';

    countEl.textContent = '第 ' + (st.page + 1) + '/' + pages + ' 页 · ' + st.view.length + ' 条 · ' + VERS[vi].v;
    cntEl.textContent = st.view.length + ' 条';

    /* 右栏跟左栏一样高：内容更长就在右栏内部滚动 */
    syncPanelHeight();

    if (animateSwap) {
      animateSwap = false;
      gridEl.parentNode.classList.remove('swap');
      void gridEl.offsetWidth;
      gridEl.parentNode.classList.add('swap');
    }
  }

  function syncPanelHeight() {
    const invPanel = document.querySelector('.panel.inv');
    if (!invPanel) return;
    const h = Math.max(420, Math.round(invPanel.getBoundingClientRect().height));
    if (detailEl.style.height !== h + 'px') detailEl.style.height = h + 'px';
  }
  window.addEventListener('resize', () => {
    const oldRows = ROWS;
    fitRows();
    if (ROWS !== oldRows) { st.page = 0; renderGrid(); }
    syncPanelHeight();
  });

  function select(idx) {
    if (!st.view.length) { renderDetail(null); return; }
    const target = clamp(idx, 0, st.view.length - 1);
    if (Math.floor(target / PER) !== st.page) animateSwap = true;   // 键盘翻页也要有过渡
    st.cur = target;
    st.chip = 0;
    renderGrid();
    renderDetail(st.view[st.cur]);
  }

  function goPage(p) {
    const target = clamp(p, 0, pageCount() - 1);
    if (target === st.page) return;
    const row = st.cur % PER;
    st.page = target;
    st.cur = Math.min(target * PER + row, Math.max(0, st.view.length - 1));
    animateSwap = true;
    renderGrid();
    renderDetail(st.view[st.cur] || null);
  }

  /* ---------------- 悬停提示 ---------------- */
  function showTip(pick, e) {
    if (pick.armor) {
      const a = pick.armor;
      tipEl.replaceChildren();
      const b = el('b'); b.textContent = a.zh || a.key; tipEl.appendChild(b);
      const id = el('small', 'tid'); id.textContent = 'minecraft:' + a.icon; tipEl.appendChild(id);
      const meta = el('small'); meta.textContent = '铠甲 · ' + a.total + ' 个相关文件'; tipEl.appendChild(meta);
      tipEl.style.display = 'block';
      moveTip(e);
      return;
    }
    if (pick.mob) {
      const m = pick.mob;
      tipEl.replaceChildren();
      const b = el('b'); b.textContent = m.zh || m.key; tipEl.appendChild(b);
      const id = el('small', 'tid'); id.textContent = 'minecraft:' + m.key; tipEl.appendChild(id);
      const meta = el('small'); meta.textContent = '生物 · ' + m.files.length + ' 张实体贴图'; tipEl.appendChild(meta);
      tipEl.style.display = 'block';
      moveTip(e);
      return;
    }
    if (pick.gui) {
      const g = pick.gui;
      tipEl.replaceChildren();
      const b = el('b'); b.textContent = g.zh; tipEl.appendChild(b);
      const id = el('small', 'tid'); id.textContent = g.rel; tipEl.appendChild(id);
      const meta = el('small'); meta.textContent = '界面 · ' + g.group; tipEl.appendChild(meta);
      tipEl.style.display = 'block';
      moveTip(e);
      return;
    }
    const it = pick.it, r = pick.r;
    tipEl.replaceChildren();
    const b = el('b'); b.textContent = r[2] || it.id; tipEl.appendChild(b);
    const id = el('small', 'tid'); id.textContent = 'minecraft:' + it.id; tipEl.appendChild(id);
    const meta = el('small');
    meta.textContent = it.type + ' · ' + (hasAsset(r) ? (r[7].length ? r[7].length + ' 张贴图' : '无独立贴图') : '这个版本还没有');
    tipEl.appendChild(meta);
    tipEl.style.display = 'block';
    moveTip(e);
  }
  function moveTip(e) {
    const pad = 14, w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y + h > innerHeight - 8) y = e.clientY - h - pad;
    tipEl.style.left = Math.max(4, x) + 'px';
    tipEl.style.top = Math.max(4, y) + 'px';
  }
  function hideTip() { tipEl.style.display = 'none'; }

  /* 放大贴图：用 canvas 关掉平滑，保证像素边缘不被糊掉 */
  function pixelImg(src, size) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;
    const im = new Image();
    im.onload = () => {
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(im, 0, 0, size, size);
    };
    im.src = src;
    return cv;
  }
  function pixelImgWH(src, w, h) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    if (ctx) ctx.imageSmoothingEnabled = false;
    const im = new Image();
    im.onload = () => {
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(im, 0, 0, w, h);
    };
    im.src = src;
    return cv;
  }

  /* 皮革类：底层贴图 × 默认染色(#A06540) + overlay 叠层，和游戏里看到的一致 */
  const LEATHER_TINT = 'rgb(160,101,64)';
  const LEATHER_RE = /leather_(helmet|chestplate|leggings|boots|horse_armor)\.png$/;
  const leatherIdx = files => files.findIndex(f => LEATHER_RE.test(f));
  function leatherIcon(files, shas, px) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    cv.className = 'lic';
    cv.style.width = px + 'px';
    cv.style.height = px + 'px';
    cv.style.display = 'block';
    const ctx = cv.getContext('2d');
    const bi = leatherIdx(files);
    if (!ctx || bi < 0 || (!shas && !NATIVE)) return cv;
    const oi = files.findIndex(f => /_overlay\.png$/.test(f));
    const base = new Image();
    base.onload = function () {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, px, px);
      ctx.drawImage(base, 0, 0, px, px);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = LEATHER_TINT;
      ctx.fillRect(0, 0, px, px);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(base, 0, 0, px, px);
      ctx.globalCompositeOperation = 'source-over';
      if (oi >= 0) {
        const ov = new Image();
        ov.onload = function () {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(ov, 0, 0, px, px);
        };
        ov.src = (NATIVE ? texSrc(files[oi]) : hex(shas[oi]));
      }
    };
    base.src = (NATIVE ? texSrc(files[bi]) : hex(shas[bi]));
    return cv;
  }

  function pathsFor(f, verName) {
    return [['贴图路径', 'assets/minecraft/' + f, '这个路径在 ' + (verName || VERS[vi].v) + ' 的客户端 jar 里']];
  }

  function normalizeTrimPath(value) {
    return String(value).replace(
      /^(assets\/minecraft\/)?textures\/trims\/items\/(helmet|chestplate|leggings|boots)_trim_[^/]+\.png$/i,
      (_, prefix, piece) => (prefix || '') + 'textures/trims/items/' + piece + '_trim.png'
    );
  }

  /* rows: [标签, 路径, 备注]；第三列始终是「复制路径」，桌面版再多一个「文件位置」跳转按钮 */
  const CODE_MODEL_IDS = new Set(['shield', 'trident', 'decorated_pot', 'conduit', 'bell']);
  function isCodeModelItem(id) {
    const s = String(id || '');
    return CODE_MODEL_IDS.has(s) ||
      /_(banner|wall_banner|bed|sign|hanging_sign|shulker_box)$/.test(s) ||
      /_chest$/.test(s) ||
      /_(head|skull)$/.test(s);
  }

  function needsModModel(id) {
    const s = String(id || '');
    return isCodeModelItem(s) || s === 'armor_stand' || s === 'end_crystal' || s === 'elytra' ||
      /(^|_)minecart$/.test(s) || /(^|_)boat$/.test(s);
  }

  function pathTable(rows, verName, pack, opts) {
    opts = opts || {};
    const t = el('table', 'paths');
    const tb = el('tbody');
    const checks = [];
    rows.forEach(([label, rawValue, note]) => {
      const value = normalizeTrimPath(rawValue);
      const tr = el('tr');
      const td1 = el('td', 'pl'); td1.textContent = label;
      const td2 = el('td');
      const rel = value.replace(/^assets\/minecraft\//, '');
      const inPack = !!(pack && /^assets\/minecraft\//.test(value));
      const fullInPack = inPack && pack.kind === 'dir'
        ? pack.path + '\\assets\\minecraft\\' + rel.replace(/\//g, '\\')
        : '';
      const code = el('div', 'pv'); code.textContent = prettyPath(value);
      code.title = fullInPack || value;
      code.addEventListener('click', () => copy(value));
      td2.appendChild(code);
      if (note) {
        const nt = el('div', 'pnote');
        nt.textContent = inPack && /客户端 jar/.test(note)
          ? '这个路径在资源包「' + packShort(pack) + '」里'
          : note;
        td2.appendChild(nt);
      }
      const td3 = el('td', 'pbtn');
      const btn = el('button', 'btn'); btn.textContent = '复制路径';
      btn.addEventListener('click', () => copy(value));
      td3.appendChild(btn);
      if (NATIVE && window.mcapi.locateEntry && !opts.noJump) {
        const jb = el('button', 'btn jump');
        jb.textContent = '文件位置';
        jb.title = inPack ? '在这个资源包里选中这个文件' : '把 jar 里的这个文件解出来，在资源管理器里选中它';
        jb.addEventListener('click', async () => {
          let r;
          if (inPack && window.mcapi.locateInPack) {
            r = await window.mcapi.locateInPack(pack.path, pack.kind, rel);
            if (r && r.ok) { toast('已定位：' + r.path); return; }
            r = await window.mcapi.locateEntry(verName || VERS[vi].v, rel);
            if (r && r.ok) {
              toast('资源包里没有这个文件，已定位到客户端 jar 的原文件');
              return;
            }
          } else {
            r = await window.mcapi.locateEntry(verName || VERS[vi].v, rel);
          }
          if (!r || !r.ok) {
            toast(r && r.reason === 'no-jar'
              ? '本机没有 ' + VERS[vi].v + ' 的 client jar：先在游戏里装这个版本'
              : '没有找到这个文件');
            return;
          }
          toast(r.out ? '已解包并选中：' + r.out
                      : '已选中 ' + VERS[vi].v + ' 的 client jar，但里面没有 ' + r.entry);
        });
        td3.appendChild(jb);
      }
      const fs = el('span', 'fstat no');
      fs.textContent = '— 无替换文件';
      fs.title = pack ? '当前材质包：' + packShort(pack) : '当前预览是原版，未选择材质包';
      td3.appendChild(fs);
      const canImportBB = !!pack && (/^textures\/.*\.png$/i.test(rel) || /^models\//.test(rel));
      if (NATIVE && window.mcapi.openInBlockbench && canImportBB && !opts.noImport) {
        const bb = el('button', 'btn bbimport');
        bb.textContent = (opts && opts.bbLabel) || '导入 Blockbench';
        bb.title = '把模型和它引用的贴图整理好，用 Blockbench 打开';
        bb.addEventListener('click', async () => {
          const old = bb.textContent;
          bb.disabled = true;
          bb.textContent = '正在打开…';
          try {
            let res = await window.mcapi.openInBlockbench({
              ver: verName || VERS[vi].v,
              rel,
              packPath: pack ? pack.path : '',
              packKind: pack ? pack.kind : ''
            });
            if (res && res.reason === 'no-blockbench' && window.mcapi.pickBlockbench) {
              const pk = await window.mcapi.pickBlockbench();
              if (pk && pk.ok) {
                setBlockbenchInstalled(true);
                res = await window.mcapi.openInBlockbench({
                  ver: verName || VERS[vi].v,
                  rel,
                  packPath: pack ? pack.path : '',
                  packKind: pack ? pack.kind : ''
                });
              }
              else if (pk && pk.reason === 'cancelled') { toast('已取消选择 Blockbench'); return; }
            }
            if (res && res.ok) {
              setBlockbenchInstalled(true);
              toast(res.source === 'pack'
                ? '已在 Blockbench 中打开（材质包：' + (res.packName || '当前包') + '）'
                : '已在 Blockbench 中打开（原版）');
            }
            else if (res && res.reason === 'no-blockbench') toast('没有找到 Blockbench，请选择 Blockbench.exe');
            else if (res && res.reason === 'no-model') toast('没有找到这个模型文件');
            else toast('打开 Blockbench 失败：' + ((res && res.reason) || '未知错误'));
          } catch (err) {
            toast('打开 Blockbench 失败：' + ((err && err.message) || err));
          } finally {
            bb.disabled = false;
            bb.textContent = old;
          }
        });
        td3.appendChild(bb);
      }
      /* 所有贴图都能丢给 PS 画：原版只读时不显示，选了资源包才出现。
         目录型资源包直接打开包内真实文件，改完即生效。 */
      const canImportPS = !!pack && /\.png$/i.test(rel) && !opts.noImport;
      if (NATIVE && window.mcapi.openInPhotoshop && canImportPS) {
        const ps = el('button', 'btn psimport');
        ps.textContent = '导入 PS';
        ps.title = '第一次点击会自动扫描电脑找 Photoshop（找到后记住，以后直接打开）'
          + (pack && pack.kind === 'dir'
            ? '；打开的是资源包里的文件，改完直接生效'
            : '；会取出副本到 解包/_ps，改完再导入回资源包');
        ps.addEventListener('click', async () => {
          const old = ps.textContent;
          ps.disabled = true;
          ps.textContent = '正在查找…';
          try {
            const args = {
              ver: verName || VERS[vi].v,
              rel,
              packPath: pack ? pack.path : '',
              packKind: pack ? pack.kind : ''
            };
            let res = await window.mcapi.openInPhotoshop(args);
            if (res && res.reason === 'no-photoshop' && window.mcapi.pickPhotoshop) {
              const pk = await window.mcapi.pickPhotoshop();
              if (pk && pk.ok) res = await window.mcapi.openInPhotoshop(args);
              else if (pk && pk.reason === 'cancelled') { toast('已取消选择 Photoshop'); return; }
            }
            if (res && res.ok) {
              const who = res.editor === 'custom' ? '外部编辑器' : 'Photoshop';
              toast(res.copy ? '已在' + who + '中打开（原版贴图副本）' : '已在' + who + '中打开');
            }
            else if (res && res.reason === 'no-photoshop') toast('没有找到 Photoshop，请在「设置」里选择外部编辑器或 Photoshop.exe');
            else if (res && res.reason === 'no-texture') toast('没有找到这张贴图');
            else toast('打开 Photoshop 失败：' + ((res && res.reason) || '未知错误'));
          } catch (err) {
            toast('打开 Photoshop 失败：' + ((err && err.message) || err));
          } finally {
            ps.disabled = false;
            ps.textContent = old;
          }
        });
        td3.appendChild(ps);
      }
      if (inPack && pack) checks.push({ rel, fs });
      tr.append(td1, td2, td3);
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    if (checks.length && pack && NATIVE && window.mcapi.packDiff) {
      const rels = [...new Set(checks.map(c => c.rel))];
      checks.forEach(c => { c.fs.textContent = '… 检查中'; });
      window.mcapi.packDiff(pack.path, pack.kind, verName || VERS[vi].v, rels).then(res => {
        if (!t.isConnected) return;
        if (!res || !res.ok) {
          const why = res && res.reason === 'no-jar' ? '本机没有这个版本的 client jar' : '读取材质包失败';
          checks.forEach(c => { c.fs.textContent = '— 无替换文件'; c.fs.title = why; });
          return;
        }
        const changed = new Set(res.changed || []);
        checks.forEach(c => {
          const hit = changed.has(c.rel);
          c.fs.classList.toggle('ok', hit);
          c.fs.classList.toggle('no', !hit);
          c.fs.textContent = hit ? '✓ 有替换文件' : '— 无替换文件';
          c.fs.title = (hit ? '这个文件在材质包里被替换了' : '这个文件在材质包里没有改动') +
            ' · 当前材质包：' + packShort(pack);
        });
      }).catch(() => {
        if (!t.isConnected) return;
        checks.forEach(c => { c.fs.textContent = '— 无替换文件'; c.fs.title = '读取材质包失败'; });
      });
    }
    return t;
  }

  /* 本机 jar 补全：blockstate / 物品定义 / 模型链 / 最终贴图 / 语言条目 */
  const RELATED_CACHE = new Map();
  const REL_LIMIT = 240;
  async function collectRelated(ver, id) {
    const key = ver + '|' + id;
    if (RELATED_CACHE.has(key)) return RELATED_CACHE.get(key);
    const J = rel => window.mcapi.readJarJson(ver, rel);
    const norm = m => {
      let s = String(m || '').replace(/^minecraft:/i, '').replace(/^models\//i, '');
      if (s && !/\.json$/i.test(s)) s += '.json';
      return s;
    };
    const rows = [];
    const seen = new Set();
    const models = new Map();
    const parents = new Set();
    const textures = new Set();
    const push = (label, rel, note) => {
      if (!rel || rows.length >= REL_LIMIT || seen.has(label + '|' + rel)) return;
      seen.add(label + '|' + rel);
      rows.push([label, 'assets/minecraft/' + rel, note || '']);
    };
    const addModel = m => { const r = norm(m); if (r) models.set(r, true); };
    const walk = x => {
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (!x || typeof x !== 'object') return;
      for (const k of Object.keys(x)) {
        if (k === 'model' && typeof x[k] === 'string') addModel(x[k]);
        else if (k === 'base' && typeof x[k] === 'string') addModel(x[k]); // special 物品的 base 模型
        else walk(x[k]);
      }
    };

    let found = false;
    const bs = await J('blockstates/' + id + '.json');
    if (bs) { found = true; push('blockstate', 'blockstates/' + id + '.json', '方块状态定义'); walk(bs); }
    const def = await J('items/' + id + '.json');
    if (def) { found = true; push('物品定义', 'items/' + id + '.json', '1.21.4 起的新版物品定义'); walk(def); }
    if (await J('models/item/' + id + '.json')) { found = true; addModel('item/' + id + '.json'); }
    if (/_spear$/i.test(id) && await J('models/item/' + id + '_in_hand.json')) addModel('item/' + id + '_in_hand.json');
    if (id === 'trident' && await J('models/item/trident_in_hand.json')) addModel('item/trident_in_hand.json');

    const chain = async (rel, depth, map) => {
      if (depth > 8) return map;
      const j = await J('models/' + rel);
      if (!j) return map;
      if (typeof j.parent === 'string') {
        const p = norm(j.parent);
        if (p && !parents.has(p)) parents.add(p);
        map = await chain(p, depth + 1, map);
      }
      if (j.textures && typeof j.textures === 'object') {
        for (const k in j.textures) {
          if (k === 'particle') continue; // 粒子贴图不等于物品外观，避免误配
          if (typeof j.textures[k] === 'string') map[k] = j.textures[k];
        }
      }
      return map;
    };
    // 旧版（1.20.1 等）把 bow_pulling / crossbow_arrow 等变体写在模型 overrides 里，
    // 这里继续展开模型自身引用，保证变体模型/贴图也进入相关文件。
    for (let pass = 0; pass < 8; pass++) {
      const before = models.size;
      for (const m of [...models.keys()]) {
        const j = await J('models/' + m);
        if (j) walk(j);
      }
      if (models.size === before) break;
    }
    const modelList = [...models.keys()];
    const trimMask = raw => {
      const s = String(raw || '').replace(/^minecraft:/i, '').replace(/^textures\//i, '').replace(/\.png$/i, '');
      const m = s.match(/^trims\/items\/(helmet|chestplate|leggings|boots)_trim_.+$/i);
      return m ? 'trims/items/' + m[1] + '_trim' : s;
    };
    for (const m of modelList) {
      const map = await chain(m, 0, {});
      for (const raw of Object.values(map)) {
        let v = raw, guard = 0;
        while (typeof v === 'string' && v[0] === '#' && guard++ < 10) {
          const nx = map[v.slice(1)];
          if (typeof nx !== 'string') break;
          v = nx;
        }
        if (typeof v !== 'string' || v[0] === '#') continue;
        v = trimMask(v);
        if (/\.(png|mcmeta)$/i.test(v)) { textures.add(v); continue; }
        textures.add('textures/' + v.replace(/^textures\//i, '') + '.png');
      }
    }

    const primary = models.has('item/' + id + '.json') ? 'item/' + id + '.json' : (modelList[0] || '');
    if (primary) push('主要模型', 'models/' + primary, '这个物品平时看到的样子');
    modelList.filter(m => m !== primary).forEach(m => push('其他外形', 'models/' + m, /_in_hand\.json$/i.test(m) ? '手持模型' : ''));
    const parentRows = [];
    for (const p of parents) {
      if (models.has(p)) continue;
      if (await J('models/' + p)) parentRows.push(p);
    }
    parentRows.forEach(p => push('父模型', 'models/' + p, '模型继承链上的父级'));
    [...textures].forEach(t => {
      const isTrimMask = /^textures\/trims\/items\/(helmet|chestplate|leggings|boots)_trim\.png$/i.test(t);
      if (isTrimMask) push('盔甲纹饰', t, '纹饰遮罩；颜色由纹饰材料调色板决定');
      else push('贴图', t, '模型引用的最终贴图');
    });

    /* 代码模型/实体贴图：模型在客户端代码里，资源包能改的是这些实体贴图 */
    const hasRow = rel => rows.some(r => r[1] === 'assets/minecraft/' + rel);
    const addEntity = (label, rel, note) => { if (!hasRow(rel)) push(label, rel, note); };
    if (id === 'trident') {
      addEntity('实体贴图', 'textures/entity/trident/trident.png', '三叉戟手持/实体渲染贴图');
      addEntity('实体贴图', 'textures/entity/trident/trident_riptide.png', '三叉戟激流贴图');
    }
    if (id === 'end_crystal') {
      addEntity('实体贴图', 'textures/entity/end_crystal/end_crystal.png', '末地水晶实体贴图');
      addEntity('实体贴图', 'textures/entity/end_crystal/end_crystal_beam.png', '末地水晶光束贴图');
    }
    if (id === 'minecart' || /_minecart$/.test(id)) addEntity('实体贴图', 'textures/entity/minecart/minecart.png', '矿车实体贴图');
    if (id === 'armor_stand') addEntity('实体贴图', 'textures/entity/armorstand/armorstand.png', '盔甲架实体贴图');
    if (id === 'arrow') addEntity('实体贴图', 'textures/entity/projectiles/arrow.png', '箭实体贴图');
    if (id === 'spectral_arrow') addEntity('实体贴图', 'textures/entity/projectiles/arrow_spectral.png', '光灵箭实体贴图');
    if (id === 'tipped_arrow') addEntity('实体贴图', 'textures/entity/projectiles/arrow_tipped.png', '药箭实体贴图');
    if (id === 'wind_charge') addEntity('实体贴图', 'textures/entity/projectiles/wind_charge.png', '风弹实体贴图');
    if (id === 'lead') addEntity('实体贴图', 'textures/entity/lead_knot/lead_knot.png', '拴绳结实体贴图');
    if (id === 'fishing_rod') addEntity('实体贴图', 'textures/entity/fishing/fishing_hook.png', '浮漂实体贴图');
    if (/_boat$/.test(id)) {
      const chest = /_chest_boat$/.test(id);
      const wood = id.replace(chest ? /_chest_boat$/ : /_boat$/, '');
      addEntity('实体贴图', 'textures/entity/' + (chest ? 'chest_boat/' : 'boat/') + wood + '.png', (chest ? '带箱船' : '船') + '实体贴图');
    }

    let langFile = '';
    const zh = await J('lang/zh_cn.json'), en = await J('lang/en_us.json');
    if (zh) langFile = 'lang/zh_cn.json'; else if (en) langFile = 'lang/en_us.json';
    if (langFile) {
      for (const k of ['item.minecraft.' + id, 'block.minecraft.' + id]) {
        const z = zh && typeof zh[k] === 'string' ? zh[k] : '';
        const e = en && typeof en[k] === 'string' ? en[k] : '';
        if (z || e) { found = true; push('语言条目', langFile, k + ' = ' + [z, e].filter(Boolean).join(' / ')); }
      }
    }

    let noJar = false;
    if (!found) { try { noJar = !(await J('pack.mcmeta')); } catch (e) { noJar = true; } }
    const out = { rows, noJar };
    RELATED_CACHE.set(key, out);
    return out;
  }

  const DESKTOP = !!(window.mcapi && window.mcapi.locate);
  const SERVED = location.protocol === 'http:' || location.protocol === 'https:';
  function jumpTo(full) {
    if (DESKTOP) { window.mcapi.locate(full); return; }
    if (SERVED) { window.location.href = 'mcview:' + encodeURIComponent(full); return; }
    copy(full);
    toast('要用「启动.bat」打开本页才能跳到文件（路径已复制）');
  }

  /* ---------------- 本机检测 ---------------- */
  function scanSection(r, ver) {
    const frag = document.createDocumentFragment();
    const sh = el('div', 'sh');
    sh.textContent = '本机检测 · 这些文件在你电脑上的哪里';
    frag.appendChild(sh);

    const rels = [...new Set([...(r[7] || []), r[4], r[5], ...(r[6] || [])].filter(Boolean))];
    const S = window.SCAN;
    if (!S || !S.gen) {
      const p = el('div', 'pnote');
      p.textContent = '还没检测过：双击本文件夹里的「检测本机文件.bat」，跑完刷新本页（F5），这里就会逐个列出文件在你电脑上的位置。';
      frag.appendChild(p);
      return frag;
    }

    const roots = el('div', 'pnote');
    roots.textContent = '扫描位置：' + S.roots.map(x => x.label).join(' · ') + '（检测于 ' + S.gen + '）';
    frag.appendChild(roots);

    let found = 0;
    const t = el('table', 'scan');
    const tb = el('tbody');
    rels.forEach(rel => {
      const hits = S.files[rel] || [];
      if (hits.length) found++;
      const tr = el('tr');
      const td1 = el('td', 'spv');
      const dirHits = hits.filter(i => S.roots[i] && S.roots[i].kind === 'dir');
      const pickIdx = dirHits.length ? dirHits[0] : (hits.length ? hits[0] : -1);
      const rt = pickIdx >= 0 ? S.roots[pickIdx] : null;
      const inner = 'assets\\minecraft\\' + rel.replace(/\//g, '\\');
      const full = rt ? (rt.kind === 'dir' ? rt.path.replace(/[\\/]+$/, '') + '\\' + inner : rt.path) : '';
      let code;
      if (full && SERVED && !DESKTOP) {
        code = document.createElement('a');
        code.className = 'pv jump';
        code.href = 'mcview:' + encodeURIComponent(full);
        code.textContent = prettyPath(rel);
        code.title = rt.kind === 'dir'
          ? full + '\n点一下：在资源管理器里定位这个文件'
          : '这个文件在 jar 里：' + full + '\n点一下：在资源管理器里选中这个 jar（jar 内路径：' + inner + '）';
        if (rt.kind !== 'dir') code.addEventListener('click', () => copy(inner));
      } else {
        code = el('code', 'pv');
        code.textContent = prettyPath(rel);
        if (full) {
          code.classList.add('jump');
          code.title = DESKTOP
            ? full + '\n点一下：在资源管理器里定位这个文件'
            : full + '\n本地文件模式不能直接打开资源管理器，点一下复制路径（用 启动.bat 打开就能跳转）';
          code.addEventListener('click', () => jumpTo(full));
        } else {
          code.title = rel;
          code.addEventListener('click', () => copy(rel));
        }
      }
      td1.appendChild(code);
      const td2 = el('td', 'sres');
      if (hits.length) {
        hits.forEach(i => {
          const rt = S.roots[i];
          if (!rt) return;
          const chip = el('span', 'schip ok');
          chip.textContent = '✓ ' + rt.label.replace(/^本机\s*/, '');
          chip.title = rt.kind === 'dir'
            ? (rt.path.replace(/[\\/]+$/, '') + '\\assets\\minecraft\\' + rel.replace(/\//g, '\\'))
            : (rt.path + '  ›  ' + rel);
          chip.addEventListener('click', () => copy(chip.title));
          td2.appendChild(chip);
        });
      } else {
        const chip = el('span', 'schip no');
        chip.textContent = '✗ 没找到';
        td2.appendChild(chip);
      }
      tr.append(td1, td2);
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    frag.appendChild(t);

    const sum = el('div', 'pnote');
    sum.textContent = '这个条目 ' + rels.length + ' 个文件，本机找到 ' + found + ' 个。' + (SERVED
      ? '点文件名 → 在资源管理器里定位（第一次要先双击一次「安装定位功能.bat」）；'
      : '现在是双击 html 打开的（file://）模式，点文件名只能复制路径——用「启动.bat」打开才能跳转；')
      + '点绿色标签 → 复制完整路径。换了文件或装了新资源包，重跑「检测本机文件.bat」再刷新。';
    frag.appendChild(sum);
    return frag;
  }

  /* ---------------- 详情 ---------------- */

  /* 本机装了的 mod / 材质包：哪些覆盖了这个物品的文件 */
  function overridesSection(r) {
    const wrap = el('div', 'ovr');
    const sh = el('div', 'sh'); sh.textContent = '本物品在 mod / 材质包内的相关文件 · 扫描中…';
    wrap.appendChild(sh);
    const rels = [];
    if (r[4]) rels.push(r[4]);
    if (r[5]) rels.push(r[5]);
    (r[6] || []).forEach(x => rels.push(x));
    r[7].forEach(x => rels.push(x));
    const uniq = Array.from(new Set(rels));
    window.mcapi.overrides(uniq).then(res => {
      if (!res || !res.map) { sh.textContent = '本物品在 mod / 材质包内的相关文件 · 读取失败'; return; }
      const rows = [];
      uniq.forEach(rel => (res.map[rel] || []).forEach(pk => rows.push([pk.label, rel, pk])));
      sh.textContent = rows.length
        ? '本物品在 mod / 材质包内的相关文件 · ' + rows.length + ' 个'
        : '本物品在 mod / 材质包内的相关文件 · 没有找到';
      if (!rows.length) return;
      rows.forEach(([label, rel, pk]) => {
        const row = el('div', 'ovrrow');
        const head = el('div', 'ovrl');
        head.textContent = label;
        head.title = label;
        const body = el('div', 'ovrb');
        const code = el('div', 'pv');
        code.textContent = rel;
        code.title = 'assets/minecraft/' + rel;
        code.addEventListener('click', () => copy('assets/minecraft/' + rel));
        const jb = el('button', 'btn jump');
        jb.textContent = '文件位置';
        jb.addEventListener('click', async () => {
          const rr = await window.mcapi.locateInPack(pk.path, pk.kind, rel);
          if (rr && rr.ok) toast('已定位：' + rr.path);
          else toast('这个包里没有该文件，已打开它所在的位置');
        });
        body.append(code, jb);
        row.append(head, body);
        wrap.appendChild(row);
      });
    }).catch(() => { sh.textContent = '本物品在 mod / 材质包内的相关文件 · 读取失败'; });
    return wrap;
  }

  /* ---------------- 弹窗 / 大图 / 动画贴图 ---------------- */
  function openModal(nodes) {
    modalBody.replaceChildren(...nodes);
    modalEl.hidden = false;
  }
  function closeModal() {
    modalEl.hidden = true;
    modalBody.replaceChildren();
  }
  function confirmDialog(title, message, okText) {
    return new Promise(resolve => {
      const box = el('div', 'packdlg confirmdlg');
      const h = el('h3'); h.textContent = title;
      const p = el('p', 'packhint'); p.textContent = message;
      const btns = el('div', 'packbtns');
      const ok = el('button', 'btn'); ok.textContent = okText || '替换';
      const cancel = el('button', 'btn'); cancel.textContent = '取消';
      btns.append(ok, cancel);
      box.append(h, p, btns);
      const done = v => { closeModal(); resolve(v); };
      ok.addEventListener('click', () => done(true));
      cancel.addEventListener('click', () => done(false));
      openModal([box]);
      ok.focus();
    });
  }
  modalX.addEventListener('click', closeModal);
  modalEl.addEventListener('click', e => { if (e.target === modalEl) closeModal(); });
  function loadImage(src) {
    return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  }
  async function animatedCanvas(ver, rel, src) {
    if (!NATIVE || !window.mcapi.readJarJson || !rel) return null;
    let meta = null;
    try { meta = await window.mcapi.readJarJson(ver, rel + '.mcmeta'); } catch (e) { }
    if (!meta || !meta.animation) return null;
    const im = await loadImage(src);
    if (!im || !im.width) return null;
    const n = Math.max(1, Math.floor(im.height / im.width));
    const a = meta.animation;
    const frames = Array.isArray(a.frames) && a.frames.length
      ? a.frames.map(f => (typeof f === 'number' ? f : (f && Number(f.index)) || 0))
      : Array.from({ length: n }, (_, i) => i);
    const ft = Math.max(1, Number(a.frametime) || 1) * 50;
    const cv = el('canvas', 'lightimg');
    cv.width = im.width; cv.height = im.width;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    let k = 0;
    const draw = () => {
      const idx = Math.max(0, Math.min(n - 1, frames[k % frames.length]));
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(im, 0, idx * im.width, im.width, im.width, 0, 0, im.width, im.width);
    };
    draw();
    const timer = setInterval(() => {
      if (!cv.isConnected) { clearInterval(timer); return; }
      k++; draw();
    }, ft);
    return cv;
  }
  async function framesCanvas(ver, files) {
    if (!files || files.length < 2) return null;
    const pat = /^(.*_)(\d{2})\.png$/;
    const ms = files.map(f => pat.exec(f));
    if (!ms.every(Boolean) || !ms.every(m => m[1] === ms[0][1])) return null;
    const ims = await Promise.all(files.map(f => loadImage(texSrcVer(f, ver))));
    if (ims.some(i => !i || !i.width)) return null;
    const cv = el('canvas', 'lightimg');
    cv.width = ims[0].width;
    cv.height = ims[0].height;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    let k = 0;
    const draw = () => {
      const im = ims[k % ims.length];
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(im, 0, 0, cv.width, cv.height);
    };
    draw();
    const timer = setInterval(() => {
      if (!cv.isConnected) { clearInterval(timer); return; }
      k++; draw();
    }, 120);
    return cv;
  }
  function fitLightBox(el) {
    if (!el) return;
    const nw = el.naturalWidth || el.width || 0;
    const nh = el.naturalHeight || el.height || 0;
    if (!nw || !nh) return;
    const maxW = Math.min(window.innerWidth * 0.8, 960);
    const maxH = Math.max(240, window.innerHeight * 0.72);
    const scale = Math.min(maxW / nw, maxH / nh, 32);
    el.style.width = Math.max(1, Math.round(nw * scale)) + 'px';
    el.style.height = Math.max(1, Math.round(nh * scale)) + 'px';
  }
  async function showBig(pick, src, rel, pack, files) {
    const nodes = [];
    const h3 = el('h3');
    const rr = pick ? recOf(pick.it, vi) : null;
    h3.textContent = (pack ? '资源包预览 · ' + packShort(pack) + ' · ' : '') + (rr ? (rr[2] || pick.it.id) : base(rel || ''));
    nodes.push(h3);
    const holder = el('div', 'bigview');
    nodes.push(holder);
    let shown = false;
    let animated = false;
    if (!pack && files && files.length > 1) {
      const cvf = await framesCanvas(VERS[vi].v, files);
      if (cvf) { holder.appendChild(cvf); shown = true; animated = true; }
    }
    if (!shown && !pack) {
      const cv = await animatedCanvas(VERS[vi].v, rel, src);
      if (cv) { holder.appendChild(cv); fitLightBox(cv); shown = true; animated = true; }
    }
    if (!shown && !pack && pick && NATIVE && window.MCIso && MCIso.item) {
      try {
        const res = await window.MCIso.item(VERS[vi].v, pick.it.id, 480);
        if (res && res.type === 'canvas' && res.canvas) {
          res.canvas.className = 'lightimg';
          holder.appendChild(res.canvas);
          fitLightBox(res.canvas);
          shown = true;
        }
      } catch (e) { }
    }
    if (!shown) {
      const cv = pack ? null : await animatedCanvas('', rel, src);
      if (cv) { holder.appendChild(cv); fitLightBox(cv); shown = true; animated = true; }
    }
    if (!shown) {
      const im = el('img', 'lightimg');
      im.src = src;
      im.alt = '';
      im.onload = () => fitLightBox(im);
      holder.appendChild(im);
    }
    const note = el('div', 'pnote');
    note.textContent = pack
      ? '这张图来自资源包里的覆盖文件；点空白处或按 Esc 关闭。'
      : (animated ? '动画贴图：按 .mcmeta 的帧序列自动播放；点空白处或按 Esc 关闭。' : '点空白处或按 Esc 关闭。');
    nodes.push(note);
    openModal(nodes);
  }

  async function exportCurrent(it, r) {
    const rels = [...new Set([...detailEl.querySelectorAll('.pv')]
      .map(e => String(e.title || e.textContent || ''))
      .map(v => v.replace(/^assets\/minecraft\//, ''))
      .filter(v => v && !/^https?:/i.test(v)))];
    if (!rels.length) { toast('还没有可导出的文件'); return; }
    const res = await window.mcapi.exportItem({
      ver: VERS[vi].v, id: it.id, name: (r && r[2]) || it.id,
      en: (r && r[3]) || '', type: it.type || '', rels
    });
    if (!res || !res.ok) {
      if (!res || res.reason !== 'cancel') toast('导出失败：' + ((res && res.reason) || '未知错误'));
      return;
    }
    toast('已导出 ' + res.count + ' 个文件' + (res.missing ? '，缺失 ' + res.missing + ' 个' : '') + '：' + res.path);
  }

  /* ---------------- 打包材质包 ---------------- */
  async function openPackFolder(kind) {
    if (!NATIVE || !window.mcapi.openPackFolder) { toast('仅桌面版支持'); return; }
    const r = await window.mcapi.openPackFolder(kind);
    if (r && r.ok) toast('已打开：' + r.path);
    else toast('打开失败：' + ((r && r.reason) || '未知原因'));
  }

  async function openPackDialog() {
    const ver = VERS[vi].v;
    const box = el('div', 'packdlg');
    const h = el('h3'); h.textContent = '打包材质包';
    const hint = el('p', 'packhint');
    hint.textContent = '把「我的材质包」里修改过的文件打成 zip，并写入封面和描述；生成的文件可以直接放进游戏的 resourcepacks 使用。取消勾选「只打包已更改的物品」会把整个材质包完整打包。';
    let my = { packs: [], home: '' };
    try { my = await window.mcapi.listMyPacks() || my; } catch (e) { }
    const rowPack = el('div', 'packrow');
    const lPack = el('label'); lPack.textContent = '我的包'; lPack.htmlFor = 'pkPack';
    const packSel = el('select', 'packinput'); packSel.id = 'pkPack';
    if (!my.packs.length) {
      const o = el('option'); o.value = ''; o.textContent = '（还没有，先点「新建属于自己的材质包」）'; packSel.appendChild(o);
    } else {
      my.packs.forEach(pk => { const o = el('option'); o.value = pk.name; o.textContent = pk.name + '（格式 ' + pk.fmt + '）'; packSel.appendChild(o); });
    }
    rowPack.append(lPack, packSel);
    const rowName = el('div', 'packrow');
    const lName = el('label'); lName.textContent = '包名'; lName.htmlFor = 'pkName';
    const name = el('input', 'packinput'); name.id = 'pkName'; name.value = (my.packs[0] && my.packs[0].name) || ('材质包-' + ver);
    rowName.append(lName, name);
    const rowDesc = el('div', 'packrow');
    const lDesc = el('label'); lDesc.textContent = '描述'; lDesc.htmlFor = 'pkDesc';
    const desc = el('textarea', 'packinput packdesc'); desc.id = 'pkDesc'; desc.rows = 3; desc.value = (my.packs[0] && my.packs[0].desc) || '我的材质包（' + ver + '）';
    rowDesc.append(lDesc, desc);
    /* 跨版本打包：目标版本（默认当前版本） */
    const rowTgt = el('div', 'packrow');
    const lTgt = el('label'); lTgt.textContent = '目标版本'; lTgt.htmlFor = 'pkTarget';
    const tgtSel = el('select', 'packinput'); tgtSel.id = 'pkTarget';
    VERS.forEach((v, k) => {
      const o = el('option'); o.value = v.v;
      o.textContent = v.v + (k === vi ? '（当前）' : '') + (v.fmt ? ' · 格式 ' + v.fmt : '');
      tgtSel.appendChild(o);
    });
    tgtSel.value = ver;
    rowTgt.append(lTgt, tgtSel);
    const tgtNote = el('p', 'packhint');
    const verNum = s => {
      const m = String(s || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
      return m ? (+m[1]) * 1000000 + (+(m[2] || 0)) * 1000 + (+(m[3] || 0)) : 0;
    };
    const syncTgtNote = () => {
      const t = tgtSel.value;
      if (t === ver) {
        tgtNote.textContent = '目标版本与当前版本相同：pack_format 按该版本写。目标版本是 1.20.x 及更老时，带 3D 几何的物品模型会去掉 item/generated、item/handheld 这类父模型。';
      } else if (verNum(t) < verNum(ver)) {
        tgtNote.textContent = '跨版本降级打包（' + ver + ' → ' + t + '）：带 3D 几何的物品模型会去掉 item/generated、item/handheld 这类「靠 layerN 贴图拼形状」的父模型和 builtin/entity，避免游戏忽略模型自带的几何体；没有几何体的纯贴图模型保持原样。';
      } else {
        tgtNote.textContent = '目标版本高于当前版本：只改写 pack.mcmeta，模型父模型不做处理。';
      }
    };
    tgtSel.addEventListener('change', syncTgtNote);
    syncTgtNote();
    const norm = p => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    const curIdx = st.pack ? my.packs.findIndex(pk => norm(pk.path) === norm(st.pack.path)) : -1;
    const chosen = curIdx >= 0 ? curIdx : 0;
    if (my.packs.length) {
      packSel.value = my.packs[chosen].name;
      name.value = my.packs[chosen].name;
      desc.value = my.packs[chosen].desc || ('我的材质包（' + ver + '）');
    }
    if (st.pack && curIdx < 0) {
      hint.textContent += '\n当前预览的包不是「我的材质包」，这里默认选第一个可打包的包；要打包当前预览，请先选中它对应的「我的材质包」。';
    }
    packSel.addEventListener('change', () => {
      const pk = my.packs.find(x => x.name === packSel.value);
      if (!pk) return;
      name.value = pk.name;
      desc.value = pk.desc || ('我的材质包（' + ver + '）');
    });
    const rowCover = el('div', 'packrow');
    const lCover = el('label'); lCover.textContent = '封面'; lCover.htmlFor = 'pkCover';
    const coverWrap = el('div', 'packcover');
    const cover = el('input', 'packfile'); cover.id = 'pkCover'; cover.type = 'file'; cover.accept = 'image/*';
    const cv = el('canvas', 'packcv'); cv.width = 128; cv.height = 128; cv.hidden = true;
    coverWrap.append(cover, cv);
    rowCover.append(lCover, coverWrap);
    const rowOnly = el('div', 'packcheckline');
    const only = el('input', 'packcheck'); only.id = 'pkOnly'; only.type = 'checkbox'; only.checked = true;
    const onlyText = el('label', 'packchecktext'); onlyText.htmlFor = 'pkOnly';
    onlyText.textContent = '只打包已更改的物品';
    rowOnly.append(only, onlyText);
    const prog = el('div', 'packprog'); prog.id = 'pkProg';
    const btns = el('div', 'packbtns');
    const openMine = el('button', 'btn'); openMine.textContent = '打开我的材质包';
    const openOut = el('button', 'btn'); openOut.textContent = '打开打包文件夹';
    const go = el('button', 'btn'); go.textContent = '开始打包';
    const cancel = el('button', 'btn'); cancel.textContent = '取消';
    btns.append(openMine, openOut, go, cancel);
    box.append(h, hint, rowPack, rowTgt, tgtNote, rowName, rowDesc, rowCover, rowOnly, prog, btns);
    openModal([box]);
    cancel.addEventListener('click', closeModal);
    openMine.addEventListener('click', () => openPackFolder('mine'));
    openOut.addEventListener('click', () => openPackFolder('out'));

    let coverPng = '';
    cover.addEventListener('change', () => {
      const f = cover.files && cover.files[0];
      if (!f) return;
      const img = new Image();
      img.onload = () => {
        const s = Math.min(img.width, img.height);
        const sx = (img.width - s) / 2, sy = (img.height - s) / 2;
        const ctx = cv.getContext('2d');
        ctx.clearRect(0, 0, 128, 128);
        ctx.drawImage(img, sx, sy, s, s, 0, 0, 128, 128);
        cv.hidden = false;
        coverPng = cv.toDataURL('image/png');
        prog.textContent = '封面已选（自动裁成 1:1，128×128）';
      };
      img.src = URL.createObjectURL(f);
    });

    const doPack = async overwrite => {
      const packName = packSel.value;
      if (!packName) { prog.textContent = '还没有自己的材质包，先点「新建属于自己的材质包」'; return; }
      const nm = name.value.trim();
      if (!nm) { prog.textContent = '请先给打包后的文件起个名字'; return; }
      if (!desc.value.trim()) { prog.textContent = '请写一段材质包描述'; return; }
      go.disabled = true; cancel.disabled = true; go.textContent = '正在打包…';
      prog.textContent = '正在对比我的材质包和原版资源…';
      try {
        const tgtV = tgtSel.value;
        const tgtMeta = VERS.find(x => x.v === tgtV) || {};
        const res = await window.mcapi.packResource({
          ver, packName, name: nm, desc: desc.value.trim(), fmt: VERS[vi].fmt, coverPng,
          targetVer: tgtV === ver ? '' : tgtV, targetFmt: tgtMeta.fmt,
          onlyChanged: only.checked, overwrite
        });
        go.disabled = false; cancel.disabled = false; go.textContent = '开始打包';
        if (res && res.ok) {
          const tag = res.fixedModels ? '；其中 ' + res.fixedModels + ' 个 3D 物品模型已去掉不兼容父模型' : '';
          prog.textContent = '打包完成：' + res.count + ' 个文件（共扫描 ' + res.scanned + ' 个）' + tag +
            ' → ' + res.path + '（目标 ' + (res.targetVer || ver) + '，可直接放进 resourcepacks）';
          toast('已打包：' + res.path);
          return;
        }
        if (res && res.reason === 'exists') {
          prog.textContent = '已存在同名材质包文件：' + res.path;
          if (await confirmDialog('材质包已存在', '已存在「' + nm + '.zip」。\n继续会替换原来的文件，确定替换吗？', '替换')) {
            await doPack(true);
          }
          return;
        }
        const why = {
          'no-pack': '找不到这个「我的材质包」文件夹',
          'no-jar': '本机没有 ' + ver + ' 的客户端 jar',
          'no-assets': '这个材质包里没有 assets/minecraft 目录',
          'no-changes': '这个材质包里还没有任何被替换或新增的文件'
        }[(res && res.reason) || ''] || ('打包失败：' + ((res && res.reason) || '未知错误'));
        prog.textContent = why;
      } catch (e) {
        go.disabled = false; cancel.disabled = false; go.textContent = '开始打包';
        prog.textContent = '打包失败：' + String((e && e.message) || e);
      }
    };
    go.addEventListener('click', () => doPack(false));
  }

  /* ---------------- 安装材质包到资源包目录 ---------------- */
  async function installPackTo(pack, game, ver, overwrite) {
    const res = await window.mcapi.installPack({
      ver,
      fmt: VERS[vi].fmt,
      packPath: pack.path,
      target: game.path,
      overwrite
    });
    if (res && res.ok) {
      toast('已安装「' + pack.name + '」到游戏 resourcepacks；进游戏后在 选项→资源包 里启用');
      if (res.cem) { try { await ensureCemPrereqs(game, VERS[vi].v, pack.name); } catch (e) { } }
      return true;
    }
    if (res && res.reason === 'exists') {
      if (await confirmDialog('材质包已安装', '目标资源包目录里已经有「' + pack.name + '」。\n继续会替换原来的文件，确定替换吗？', '替换')) {
        return installPackTo(pack, game, ver, true);
      }
      return false;
    }
    const why = {
      'pack-not-found': '找不到这个打包结果，请重新打包',
      'target-not-found': '找不到这个资源包目录',
      'no-selection': '材质包或资源包目录没有选',
      'locked': '目标材质包正被游戏占用（游戏开着就替换不了），请先退出游戏再点安装'
    }[(res && res.reason) || ''] || ('安装失败：' + ((res && res.reason) || '未知错误'));
    toast(why);
    return false;
  }

  /* 从游戏目录路径推断 MC 版本与加载器，用于下载 CEM 前置模组 */
  function cemEnv(game, ver) {
    const p = String((game && game.path) || '').replace(/[\\/]+$/, '');
    const seg = p.split(/[\\/]/);
    const i = seg.lastIndexOf('versions');
    const inst = i >= 0 && seg[i + 1] ? seg[i + 1] : '';
    const src = inst || String(ver || '');
    const mm = src.match(/\d+\.\d+(?:\.\d+)?/);
    const mcVersion = mm ? mm[0] : String(ver || '1.20.1');
    let loader = 'fabric';
    if (/neoforge/i.test(src)) loader = 'neoforge';
    else if (/forge/i.test(src)) loader = 'forge';
    else if (/quilt/i.test(src)) loader = 'quilt';
    const modsDir = p.replace(/[\\/]+resourcepacks$/i, '') + '\\mods';
    return { mcVersion, loader, modsDir };
  }

  /* 装完带 CEM 的包后，提示并下载 EMF + ETF */
  async function ensureCemPrereqs(game, ver, packName) {
    const env = cemEnv(game, ver);
    const yes = await confirmDialog('需要 CEM 前置模组',
      '「' + (packName || '这个材质包') + '」里包含生物模型（optifine/cem）。' + '\n' +
      '游戏需要 EMF + ETF 才能显示这些模型，否则会自动忽略。' + '\n\n' +
      '要现在下载并安装到：' + '\n' + env.modsDir + '\n' +
      '（' + env.mcVersion + ' · ' + env.loader + '，需要联网；装完重启游戏生效）',
      '下载安装');
    if (!yes) { toast('已跳过前置模组，这些生物模型在游戏里不会显示'); return; }
    toast('正在下载 EMF / ETF …');
    let r = null;
    try { r = await window.mcapi.installCemPrereqs({ mcVersion: env.mcVersion, loader: env.loader, modsDir: env.modsDir }); } catch (e) { r = null; }
    if (!r) { toast('前置模组安装失败：无法连接下载服务'); return; }
    if (r.ok) {
      const parts = [];
      if (r.installed.length) parts.push('已安装 ' + r.installed.map(x => x.label).join('、'));
      if (r.already.length) parts.push('已存在 ' + r.already.map(x => x.label).join('、'));
      toast((parts.join('；') || '前置模组已就绪') + '，重启游戏生效');
    } else {
      const miss = (r.failed || []).map(x => x.label + '：' + x.reason).join('；');
      toast('前置模组未装全：' + (miss || '未知原因'));
    }
  }

  async function openInstallPackDialog() {
    if (!NATIVE || !window.mcapi.installPackCandidates || !window.mcapi.installPack) {
      toast('仅桌面版支持安装材质包');
      return;
    }
    const ver = VERS[vi].v;
    let r;
    try { r = await window.mcapi.installPackCandidates(ver, VERS[vi].fmt); } catch (e) { r = null; }
    if (!r || !r.ok) { toast('读取安装信息失败：' + ((r && r.reason) || '未知错误')); return; }
    let packs = r.packs || [], games = r.games || [];
    if (!packs.length) { toast('还没有 ' + ver + ' 的打包结果，请先点「打包材质包」生成 zip'); return; }
    if (!games.length) { toast('没有找到 ' + ver + ' 的资源包目录'); return; }
    const norm = p => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    let curPk = -1;
    if (st.pack) {
      if (st.pack.kind === 'archive') curPk = packs.findIndex(p => norm(p.path) === norm(st.pack.path));
      if (curPk < 0) {
        const base = String(st.pack.path || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/\.zip$/i, '');
        curPk = packs.findIndex(p => String(p.name || '').replace(/\.zip$/i, '') === base);
      }
      if (curPk > 0) packs = [packs[curPk], ...packs.filter((_, i) => i !== curPk)];
    }

    if (packs.length === 1 && games.length === 1) {
      await installPackTo(packs[0], games[0], ver, false);
      return;
    }

    const box = el('div', 'packdlg');
    const h = el('h3'); h.textContent = '安装材质包';
    const hint = el('p', 'packhint');
    hint.textContent = '把当前版本的材质包复制到选中版本的 resourcepacks 目录，重复安装会直接覆盖同名包。游戏开着时目标 zip 可能被占用而替换失败，遇到就先把游戏退出再装。';
    box.append(h, hint);

    let packSel = null, gameSel = null;
    if (packs.length > 1) {
      const row = el('div', 'packrow');
      const lab = el('label'); lab.textContent = '材质包'; lab.htmlFor = 'ipPack';
      packSel = el('select', 'packinput'); packSel.id = 'ipPack';
      packs.forEach((p, i) => {
        const o = el('option'); o.value = String(i);
        o.textContent = p.name + '  ·  格式 ' + p.fmt + (p.desc ? '  ·  ' + p.desc : '');
        packSel.appendChild(o);
      });
      row.append(lab, packSel); box.appendChild(row);
    }
    if (games.length > 1) {
      const row = el('div', 'packrow');
      const lab = el('label'); lab.textContent = '资源包目录'; lab.htmlFor = 'ipGame';
      gameSel = el('select', 'packinput'); gameSel.id = 'ipGame';
      games.forEach((g, i) => {
        const o = el('option'); o.value = String(i);
        o.textContent = g.label;
        o.title = g.path;
        gameSel.appendChild(o);
      });
      row.append(lab, gameSel); box.appendChild(row);
    }

    const pathNote = el('p', 'packhint');
    const refreshPath = () => {
      const p = packs[packSel ? Number(packSel.value) : 0];
      const g = games[gameSel ? Number(gameSel.value) : 0];
      pathNote.textContent = '将安装到：' + (g && g.path ? g.path : '');
      if (p) pathNote.title = p.path;
    };
    refreshPath();
    if (packSel) packSel.addEventListener('change', refreshPath);
    if (gameSel) gameSel.addEventListener('change', refreshPath);
    box.appendChild(pathNote);

    const btns = el('div', 'packbtns');
    const go = el('button', 'btn'); go.textContent = '安装';
    const cancel = el('button', 'btn'); cancel.textContent = '取消';
    btns.append(go, cancel); box.appendChild(btns);
    openModal([box]);
    cancel.addEventListener('click', closeModal);

    go.addEventListener('click', async () => {
      const p = packs[packSel ? Number(packSel.value) : 0];
      const g = games[gameSel ? Number(gameSel.value) : 0];
      if (!p || !g) { toast('请选择材质包和资源包目录'); return; }
      go.disabled = true; cancel.disabled = true; go.textContent = '正在安装…';
      const ok = await installPackTo(p, g, ver);
      go.disabled = false; cancel.disabled = false; go.textContent = '安装';
      if (ok) closeModal();
    });
  }

  /* ---------------- 新建属于自己的材质包 ---------------- */
  async function openNewPackDialog() {
    const ver = VERS[vi].v;
    const box = el('div', 'packdlg');
    const h = el('h3'); h.textContent = '新建属于自己的材质包';
    const hint = el('p', 'packhint');
    hint.textContent = '把软件已经解包好的 ' + ver + ' 资源（assets/minecraft）复制成一个新的材质包文件夹，默认放在软件安装目录下的「材质包」里；直接改里面的贴图和模型，之后用「打包材质包」只把改过的文件打成资源包。';
    const rowName = el('div', 'packrow');
    const lName = el('label'); lName.textContent = '名称'; lName.htmlFor = 'npName';
    const name = el('input', 'packinput'); name.id = 'npName'; name.value = '我的材质包-' + ver;
    rowName.append(lName, name);
    const rowDesc = el('div', 'packrow');
    const lDesc = el('label'); lDesc.textContent = '说明'; lDesc.htmlFor = 'npDesc';
    const desc = el('input', 'packinput'); desc.id = 'npDesc'; desc.value = '我的材质包（' + ver + '）';
    rowDesc.append(lDesc, desc);
    const prog = el('div', 'packprog'); prog.id = 'npProg';
    const btns = el('div', 'packbtns');
    const openHome = el('button', 'btn'); openHome.textContent = '打开我的材质包文件夹';
    const go = el('button', 'btn'); go.textContent = '创建并打开';
    const cancel = el('button', 'btn'); cancel.textContent = '取消';
    btns.append(openHome, go, cancel);
    box.append(h, hint, rowName, rowDesc, prog, btns);
    openModal([box]);
    cancel.addEventListener('click', closeModal);
    openHome.addEventListener('click', () => openPackFolder('mine'));
    go.addEventListener('click', async () => {
      if (go.disabled) return;
      const nm = name.value.trim();
      if (!nm) { prog.textContent = '请先给材质包起个名字'; return; }
      go.disabled = true; cancel.disabled = true;
      prog.textContent = '正在复制软件解包好的资源，稍等…';
      const doCreate = async overwrite => {
        const res = await window.mcapi.createPack({
          ver, name: nm, desc: desc.value.trim(), fmt: VERS[vi].fmt, overwrite
        });
        if (res && res.ok) {
          const warn = Array.isArray(res.warnings) ? res.warnings : [];
          prog.textContent = '已创建：' + res.path + '（' + res.count + ' 个文件）'
            + (warn.length ? '；打包提醒 ' + warn.length + ' 条：' + warn.slice(0, 3).join('；') : '');
          go.disabled = false; cancel.disabled = false;
          try {
            await fillPacks(true);
            let opt = Array.from(packSel.options).find(o => o.dataset.path === res.path);
            if (!opt) {
              await new Promise(r => setTimeout(r, 250));
              await fillPacks(true);
              opt = Array.from(packSel.options).find(o => o.dataset.path === res.path);
            }
            if (opt) {
              packSel.value = opt.value;
              st.pack = { kind: opt.dataset.kind, path: opt.dataset.path, label: opt.textContent };
              renderDetail(st.view[st.cur] || null);
              saveState();
              prog.textContent += '；预览已切换到「' + opt.textContent + '」';
              toast('已创建「' + nm + '」，预览已切换到这个材质包' + (warn.length ? '；有 ' + warn.length + ' 条打包提醒' : ''));
            } else {
              toast('已创建「' + nm + '」：' + res.path);
            }
          } catch (e) {
            toast('已创建「' + nm + '」：' + res.path);
          }
          return;
        }
        go.disabled = false; cancel.disabled = false;
        if (res && res.reason === 'exists') {
          prog.textContent = '已存在同名材质包：' + res.path;
          if (await confirmDialog('材质包名称已存在', '已存在同名材质包「' + nm + '」。\n替换会删除原来的文件夹并重新复制，确定替换吗？', '替换')) {
            go.disabled = true; cancel.disabled = true; prog.textContent = '正在覆盖…';
            await doCreate(true);
          }
          return;
        }
        const msg = (res && res.reason === 'no-jar') ? '本机没有 ' + ver + ' 的客户端 jar，先点「定位对应版本 jar」' : ('创建失败：' + ((res && res.reason) || '未知错误'));
        prog.textContent = msg;
      };
      try { await doCreate(false); } catch (e) { prog.textContent = '创建失败：' + String((e && e.message) || e); go.disabled = false; cancel.disabled = false; }
    });
  }

  function openCompare(pick) {
    const it = pick.it;
    const lbl = (() => { const rr = recOf(it, vi); return (rr && (rr[2] || rr[3])) || it.id; })();
    const wrap = el('div', 'cmpwrap');
    const makeSide = initVer => {
      const col = el('div', 'cmpcol');
      const sel = el('select', 'cmpsel');
      VERS.forEach((v, i) => {
        const o = el('option'); o.value = String(i); o.textContent = v.v;
        if (i === initVer) o.selected = true;
        sel.appendChild(o);
      });
      const head = el('div', 'cmphead');
      const iconBox = el('div', 'cmpicon');
      const body = el('div', 'cmpbody');
      col.append(sel, head, iconBox, body);
      const render = async () => {
        const k = clamp(parseInt(sel.value, 10) || 0, 0, VERS.length - 1);
        const v = VERS[k].v;
        head.textContent = v;
        iconBox.replaceChildren();
        body.replaceChildren();
        try {
          const res = await window.MCIso.item(v, it.id, 160);
          if (res && res.type === 'canvas') { res.canvas.className = 'cmpimg'; iconBox.appendChild(res.canvas); }
          else if (res && res.type === 'texture') {
            const im = el('img', 'cmpimg'); im.src = texSrcVer(res.texture, v); im.alt = '';
            iconBox.appendChild(im);
          }
        } catch (e) { }
        const rr = recOf(it, k);
        if (!rr || !hasAsset(rr)) {
          const p = el('div', 'pnote'); p.textContent = '这个版本没有资源。'; body.appendChild(p); return;
        }
        const rel = await collectRelated(v, it.id);
        const rows = rel.rows || [];
        const models = rows.filter(x => /模型/.test(x[0]));
        const textures = rows.filter(x => /贴图/.test(x[0]));
        const langs = rows.filter(x => /语言/.test(x[0]));
        const sum = el('div', 'cmpsum');
        sum.textContent = '模型 ' + models.length + ' · 贴图 ' + textures.length + ' · 语言 ' + langs.length + ' · ' + (models.length ? '有模型' : '无模型');
        body.appendChild(sum);
        const show = [...models.slice(0, 4), ...textures.slice(0, 4), ...langs.slice(0, 2)];
        if (show.length) body.appendChild(pathTable(show, v));
        else {
          const p = el('div', 'pnote');
          p.textContent = '本机 jar 里没扫到相关文件（这个版本可能没装）。';
          body.appendChild(p);
        }
      };
      sel.addEventListener('change', render);
      return { col, render };
    };
    const a = makeSide(vi);
    const b = makeSide(vi > 0 ? vi - 1 : Math.min(VERS.length - 1, 1));
    wrap.append(a.col, b.col);
    const h3 = el('h3');
    h3.textContent = '版本并排对比 · ' + lbl;
    openModal([h3, wrap]);
    a.render();
    b.render();
  }

  let armorViewer = null;
  const ARMOR_ICON_CACHE = new Map();

  const ARMOR_ICON_BASE = {
    head: [8, 8, 8, 8, 32, 8, 16, 16],
    body: [20, 20, 8, 12, 32, 24, 16, 24],
    armR: [44, 20, 4, 12, 48, 24, 8, 24],
    armL: [36, 52, 4, 12, 24, 24, 8, 24],
    legR: [4, 20, 4, 12, 40, 48, 8, 24],
    legL: [20, 52, 4, 12, 32, 48, 8, 24]
  };
  const ARMOR_ICON_ARMOR = { head: [8, 8, 8, 8], body: [20, 20, 8, 12], arm: [44, 20, 4, 12], leg: [4, 20, 4, 12] };

  async function armorIconData(a, ver) {
    if (!a.worn || !a.worn.length) return '';
    const key = [a.key, ver, st.pack ? st.pack.path : '', a.worn[0]].join('|');
    if (ARMOR_ICON_CACHE.has(key)) return ARMOR_ICON_CACHE.get(key);
    const [armorIm, skinIm] = await Promise.all([
      loadArmorImage(await armorImageUrl(a, ver)),
      loadArmorImage(texSrcVer('textures/entity/player/wide/steve.png', ver))
    ]);
    if (!armorIm) { ARMOR_ICON_CACHE.set(key, ''); return ''; }
    const c = document.createElement('canvas');
    c.width = 80; c.height = 80;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const put = (im, reg, dst) => { if (im) g.drawImage(im, reg[0], reg[1], reg[2], reg[3], dst[0], dst[1], dst[2], dst[3]); };
    if (skinIm) {
      put(skinIm, ARMOR_ICON_BASE.legR, [40, 48, 8, 24]);
      put(skinIm, ARMOR_ICON_BASE.legL, [32, 48, 8, 24]);
      put(skinIm, ARMOR_ICON_BASE.body, [32, 24, 16, 24]);
      put(skinIm, ARMOR_ICON_BASE.armR, [48, 24, 8, 24]);
      put(skinIm, ARMOR_ICON_BASE.armL, [24, 24, 8, 24]);
      put(skinIm, ARMOR_ICON_BASE.head, [32, 8, 16, 16]);
    }
    if (a.slot === 'helmet') put(armorIm, ARMOR_ICON_ARMOR.head, [32, 8, 16, 16]);
    if (a.slot === 'chestplate') {
      put(armorIm, ARMOR_ICON_ARMOR.body, [32, 24, 16, 24]);
      put(armorIm, ARMOR_ICON_ARMOR.arm, [48, 24, 8, 24]);
      put(armorIm, ARMOR_ICON_ARMOR.arm, [24, 24, 8, 24]);
    }
    if (a.slot === 'leggings' || a.slot === 'boots') {
      put(armorIm, ARMOR_ICON_ARMOR.leg, [40, 48, 8, 24]);
      put(armorIm, ARMOR_ICON_ARMOR.leg, [32, 48, 8, 24]);
    }
    try {
      const url = c.toDataURL('image/png');
      ARMOR_ICON_CACHE.set(key, url);
      return url;
    } catch (e) { return ''; }
  }

  async function specialIconData(a, ver) {
    const key = ['special', a.key, ver, st.pack ? st.pack.path : '', (a.worn || [])[0] || '', a.thumb || ''].join('|');
    if (ARMOR_ICON_CACHE.has(key)) return ARMOR_ICON_CACHE.get(key);
    const [wornIm, skinIm, thumbIm] = await Promise.all([
      loadArmorImage(await armorAnyUrl(a, ver)),
      loadArmorImage(texSrcVer('textures/entity/player/wide/steve.png', ver)),
      a.thumb ? loadArmorImage(a.thumb) : Promise.resolve(null)
    ]);
    if (!skinIm && !wornIm) { ARMOR_ICON_CACHE.set(key, ''); return ''; }
    const c = document.createElement('canvas');
    c.width = 80; c.height = 80;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const put = (im, reg, dst) => { if (im) g.drawImage(im, reg[0], reg[1], reg[2], reg[3], dst[0], dst[1], dst[2], dst[3]); };
    const beast = a.slot === 'horse' || a.slot === 'wolf' || a.id === 'saddle';
    if (beast) {
      const saddle = a.id === 'saddle';
      if (wornIm) put(wornIm, [0, 0, wornIm.width, wornIm.height], [24, 30, 32, 24]);
      else { g.fillStyle = '#7a5136'; g.fillRect(24, 30, 32, 24); }
      if (!wornIm) { g.fillStyle = '#5b3a26'; g.fillRect(24, 30, 32, 24); }
      g.fillStyle = '#5b3a26';
      g.fillRect(48, 22, 14, 14); g.fillRect(26, 50, 5, 18);
      g.fillRect(36, 50, 5, 18); g.fillRect(48, 50, 5, 18); g.fillRect(58, 50, 5, 18);
      if (saddle && wornIm) put(wornIm, [0, 0, wornIm.width, wornIm.height], [30, 30, 18, 12]);
    } else {
      if (a.id === 'cape') { g.fillStyle = '#9e2d2d'; g.fillRect(26, 16, 28, 40); }
      if (a.id === 'elytra' && wornIm) { put(wornIm, [0, 0, wornIm.width, wornIm.height], [8, 18, 18, 38]); put(wornIm, [0, 0, wornIm.width, wornIm.height], [54, 18, 18, 38]); }
      if (skinIm) {
        put(skinIm, ARMOR_ICON_BASE.legR, [40, 48, 8, 24]);
        put(skinIm, ARMOR_ICON_BASE.legL, [32, 48, 8, 24]);
        put(skinIm, ARMOR_ICON_BASE.body, [32, 24, 16, 24]);
        put(skinIm, ARMOR_ICON_BASE.armR, [48, 24, 8, 24]);
        put(skinIm, ARMOR_ICON_BASE.armL, [24, 24, 8, 24]);
        put(skinIm, ARMOR_ICON_BASE.head, [32, 8, 16, 16]);
      }
      if (a.id === 'shield') {
        g.fillStyle = '#3a3a3a'; g.beginPath();
        g.moveTo(4, 28); g.lineTo(22, 28); g.lineTo(21, 44); g.lineTo(13, 54); g.lineTo(5, 44);
        g.closePath(); g.fill();
        g.fillStyle = '#9aa7b0'; g.beginPath();
        g.moveTo(7, 31); g.lineTo(19, 31); g.lineTo(18, 43); g.lineTo(13, 49); g.lineTo(8, 43);
        g.closePath(); g.fill();
        g.fillStyle = '#d8b44a'; g.fillRect(11, 36, 4, 4);
      }
      const heads = { carved_pumpkin: 1, zombie_head: 1, skeleton_skull: 1, wither_skeleton_skull: 1, creeper_head: 1, piglin_head: 1, dragon_head: 1, player_head: 1 };
      if (heads[a.id] && thumbIm) put(thumbIm, [0, 0, thumbIm.width, thumbIm.height], [32, 8, 16, 16]);
      else if (heads[a.id] && wornIm) put(wornIm, [8, 8, 8, 8], [32, 8, 16, 16]);
    }
    try {
      const url = c.toDataURL('image/png');
      ARMOR_ICON_CACHE.set(key, url);
      return url;
    } catch (e) { return ''; }
  }

  let CAPE_ICON_DATA = '';
  function capeIconData() {
    if (CAPE_ICON_DATA) return CAPE_ICON_DATA;
    const c = document.createElement('canvas');
    c.width = 80; c.height = 80;
    const g = c.getContext('2d');
    g.fillStyle = '#7c1d22';
    g.beginPath(); g.moveTo(22, 12); g.lineTo(58, 12); g.lineTo(54, 64); g.lineTo(26, 64); g.closePath(); g.fill();
    g.fillStyle = '#b52b32';
    g.beginPath(); g.moveTo(26, 17); g.lineTo(54, 17); g.lineTo(51, 60); g.lineTo(29, 60); g.closePath(); g.fill();
    g.fillStyle = '#d8b44a'; g.fillRect(29, 12, 22, 4);
    try { CAPE_ICON_DATA = c.toDataURL('image/png'); } catch (e) { CAPE_ICON_DATA = ''; }
    return CAPE_ICON_DATA;
  }

  const ARMOR_REG = {
    head: { front: [8, 8, 8, 8], back: [24, 8, 8, 8], left: [16, 8, 8, 8], right: [0, 8, 8, 8], top: [8, 0, 8, 8], bottom: [16, 0, 8, 8] },
    body: { front: [20, 20, 8, 12], back: [32, 20, 8, 12], left: [16, 20, 4, 12], right: [28, 20, 4, 12], top: [20, 16, 8, 4], bottom: [28, 16, 8, 4] },
    armR: { front: [44, 20, 4, 12], back: [52, 20, 4, 12], left: [40, 20, 4, 12], right: [48, 20, 4, 12], top: [44, 16, 4, 4], bottom: [48, 16, 4, 4] },
    armL: { front: [36, 52, 4, 12], back: [44, 52, 4, 12], left: [32, 52, 4, 12], right: [40, 52, 4, 12], top: [36, 48, 4, 4], bottom: [40, 48, 4, 4] },
    legR: { front: [4, 20, 4, 12], back: [12, 20, 4, 12], left: [0, 20, 4, 12], right: [8, 20, 4, 12], top: [4, 16, 4, 4], bottom: [8, 16, 4, 4] },
    legL: { front: [20, 52, 4, 12], back: [28, 52, 4, 12], left: [16, 52, 4, 12], right: [24, 52, 4, 12], top: [20, 48, 4, 4], bottom: [24, 48, 4, 4] }
  };
  const ARMOR_FACES = ['right', 'left', 'top', 'bottom', 'front', 'back'];
  const ARMOR_HUMANOID = { helmet: ['head'], chestplate: ['body', 'armR', 'armL'], leggings: ['legR', 'legL'], boots: ['legR', 'legL'] };

  function disposeArmorViewer() {
    if (!armorViewer) return;
    try { cancelAnimationFrame(armorViewer.raf); } catch (e) { }
    try { armorViewer.renderer.dispose(); } catch (e) { }
    try { armorViewer.el.remove(); } catch (e) { }
    armorViewer = null;
  }

  async function armorImageUrl(a, ver) {
    const rel = String((a.worn || [])[0] || '').replace(/^assets\/minecraft\//, '');
    if (!rel) return '';
    if (st.pack && window.mcapi && window.mcapi.packHas && window.mcapi.packImg) {
      try {
        const r = await window.mcapi.packHas(st.pack.path, st.pack.kind, [rel]);
        if (r && r.rel) return packImgUrl(st.pack.path, st.pack.kind, r.rel);
      } catch (e) { }
    }
    return texSrcVer(rel, ver);
  }

  async function armorAnyUrl(a, ver) {
    const rels = [...(a.worn || []), ...(a.equipment || [])].filter(x => /\.png$/i.test(x));
    if (!rels.length) return '';
    const rel = rels[0].replace(/^assets\/minecraft\//, '');
    if (st.pack && window.mcapi && window.mcapi.packHas && window.mcapi.packImg) {
      try {
        const r = await window.mcapi.packHas(st.pack.path, st.pack.kind, [rel]);
        if (r && r.rel) return packImgUrl(st.pack.path, st.pack.kind, r.rel);
      } catch (e) { }
    }
    return texSrcVer(rel, ver);
  }

  function loadArmorImage(url) {
    return new Promise(resolve => {
      if (!url) { resolve(null); return; }
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  function armorFaceTexture(tex, region, mirror) {
    const t = tex.clone();
    t.needsUpdate = true;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    const [x, y, w, h] = region;
    if (mirror) {
      t.repeat.set(-w / tex.image.width, h / tex.image.height);
      t.offset.set((x + w) / tex.image.width, 1 - (y + h) / tex.image.height);
    } else {
      t.repeat.set(w / tex.image.width, h / tex.image.height);
      t.offset.set(x / tex.image.width, 1 - (y + h) / tex.image.height);
    }
    return t;
  }

  function armorMeshBox(w, h, d, pos, reg, tex, mirror, transparent) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mats = ARMOR_FACES.map(face => new THREE.MeshBasicMaterial({
      map: armorFaceTexture(tex, reg[face], mirror),
      transparent: !!transparent,
      alphaTest: transparent ? 0.02 : 0,
      side: THREE.FrontSide
    }));
    const mesh = new THREE.Mesh(geo, mats);
    mesh.position.set(pos[0], pos[1], pos[2]);
    return mesh;
  }

  async function renderArmor3D(a, ver, host) {
    if (!window.THREE || !a.worn || !a.worn.length) return false;
    const THREE = window.THREE;
    host.textContent = '';
    const cap = el('div', 'avcap'); cap.textContent = '玩家穿戴预览 · ' + (a.zh || a.key);
    const hint = el('div', 'avhint'); hint.textContent = '拖动旋转';
    host.append(cap, hint);
    const armorUrl = await armorImageUrl(a, ver);
    const [armorIm, skinIm] = await Promise.all([
      loadArmorImage(armorUrl),
      loadArmorImage(texSrcVer('textures/entity/player/wide/steve.png', ver))
    ]);
    if (!armorIm) { host.append(el('div', 'avcap', '这个版本没有可用的穿戴贴图')); return false; }
    const armorTex = new THREE.Texture(armorIm);
    armorTex.needsUpdate = true;
    const skinTex = skinIm ? new THREE.Texture(skinIm) : null;
    if (skinTex) skinTex.needsUpdate = true;

    const W = 360, H = 340;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.insertBefore(renderer.domElement, cap);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, W / H, 0.1, 300);
    camera.position.set(0, 18, 66);
    camera.lookAt(0, 16, 0);
    const group = new THREE.Group();
    scene.add(group);
    const armored = new Set(ARMOR_HUMANOID[a.slot] || []);
    const partDefs = [
      ['head', 8, 8, 8, [0, 28, 0]],
      ['body', 8, 12, 4, [0, 18, 0]],
      ['armR', 4, 12, 4, [6, 18, 0]],
      ['armL', 4, 12, 4, [-6, 18, 0]],
      ['legR', 4, 12, 4, [2, 6, 0]],
      ['legL', 4, 12, 4, [-2, 6, 0]]
    ];
    for (const [part, w, h, d, pos] of partDefs) {
      /* 底层皮肤始终显示，避免铠甲透明镂空处露出黑底 */
      if (skinTex) group.add(armorMeshBox(w, h, d, pos, ARMOR_REG[part], skinTex, false, false));
      if (armored.has(part)) {
        /* 64x32 的装备层没有左臂/左腿 UV，左右都复用右侧 */
        const reg = part === 'armL' ? ARMOR_REG.armR : (part === 'legL' ? ARMOR_REG.legR : ARMOR_REG[part]);
        const over = armorMeshBox(w, h, d, pos, reg, armorTex, false, true);
        over.scale.set(1.04, 1.04, 1.04);
        over.renderOrder = 2;
        group.add(over);
      }
    }
    group.rotation.set(0, -0.35, 0);
    let drag = null, spin = 0.0035, raf = 0;
    const tick = () => {
      if (!drag) group.rotation.y += spin;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const onDown = e => { drag = { x: e.clientX, y: group.rotation.y }; host.setPointerCapture && host.setPointerCapture(e.pointerId); };
    const onMove = e => { if (drag) group.rotation.y = drag.y + (e.clientX - drag.x) * 0.01; };
    const onUp = e => { drag = null; try { host.releasePointerCapture(e.pointerId); } catch (err) { } };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointercancel', onUp);
    tick();
    armorViewer = { el: host, renderer, raf, cleanup: () => { cancelAnimationFrame(raf); renderer.dispose(); } };
    return true;
  }

  function makeThreeStage(host, caption) {
    const THREE = window.THREE;
    host.textContent = '';
    const cap = el('div', 'avcap'); cap.textContent = caption;
    const hint = el('div', 'avhint'); hint.textContent = '拖动旋转';
    host.append(cap, hint);
    const W = 360, H = 340;
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.insertBefore(renderer.domElement, cap);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, W / H, 0.1, 300);
    camera.position.set(0, 18, 66);
    camera.lookAt(0, 16, 0);
    const group = new THREE.Group();
    scene.add(group);
    let drag = null, spin = 0.0035, raf = 0;
    const tick = () => {
      if (!drag) group.rotation.y += spin;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const onDown = e => { drag = { x: e.clientX, y: group.rotation.y }; host.setPointerCapture && host.setPointerCapture(e.pointerId); };
    const onMove = e => { if (drag) group.rotation.y = drag.y + (e.clientX - drag.x) * 0.01; };
    const onUp = e => { drag = null; try { host.releasePointerCapture(e.pointerId); } catch (err) { } };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointercancel', onUp);
    const start = (yaw) => {
      group.rotation.set(0, typeof yaw === 'number' ? yaw : -0.55, 0);
      tick();
      armorViewer = { el: host, renderer, raf, cleanup: () => { cancelAnimationFrame(raf); renderer.dispose(); } };
    };
    return { THREE, renderer, scene, camera, group, start };
  }

  async function renderSpecial3D(a, ver, host) {
    if (!window.THREE) return false;
    const THREE = window.THREE;
    const [wornIm, skinIm] = await Promise.all([
      loadArmorImage(await armorImageUrl(a, ver)),
      loadArmorImage(texSrcVer('textures/entity/player/wide/steve.png', ver))
    ]);
    if (!skinIm) return false;
    const stage = makeThreeStage(host, '穿戴预览 · ' + (a.zh || a.key));
    const { group } = stage;
    const skinTex = new THREE.Texture(skinIm); skinTex.needsUpdate = true;
    const wornTex = wornIm ? new THREE.Texture(wornIm) : null; if (wornTex) wornTex.needsUpdate = true;
    const partDefs = [
      ['head', 8, 8, 8, [0, 28, 0]],
      ['body', 8, 12, 4, [0, 18, 0]],
      ['armR', 4, 12, 4, [6, 18, 0]],
      ['armL', 4, 12, 4, [-6, 18, 0]],
      ['legR', 4, 12, 4, [2, 6, 0]],
      ['legL', 4, 12, 4, [-2, 6, 0]]
    ];
    for (const [part, w, h, d, pos] of partDefs) {
      group.add(armorMeshBox(w, h, d, pos, ARMOR_REG[part], skinTex, false, false));
    }
    const headIds = new Set(['carved_pumpkin', 'zombie_head', 'skeleton_skull', 'wither_skeleton_skull', 'creeper_head', 'piglin_head', 'dragon_head', 'player_head']);
    if (headIds.has(a.id) && wornTex && a.id !== 'carved_pumpkin') {
      const head = armorMeshBox(8, 8, 8, [0, 28, 0], ARMOR_REG.head, wornTex, false, false);
      head.scale.set(1.05, 1.05, 1.05);
      head.renderOrder = 3;
      group.add(head);
    }
    if (a.id === 'carved_pumpkin' && wornTex) {
      const pumpkin = new THREE.Mesh(new THREE.BoxGeometry(8.4, 8.4, 8.4), new THREE.MeshBasicMaterial({ map: wornTex }));
      pumpkin.position.set(0, 28, 0);
      pumpkin.renderOrder = 4;
      group.add(pumpkin);
    }
    if (a.id === 'elytra') {
      const mat = new THREE.MeshBasicMaterial({ color: 0x3b3b46, side: THREE.DoubleSide });
      const edge = new THREE.MeshBasicMaterial({ color: 0x8a8a99, side: THREE.DoubleSide });
      const shape = new THREE.Shape();
      shape.moveTo(0, 10); shape.lineTo(6, 7); shape.lineTo(5, -3); shape.lineTo(0, 0); shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(geo, mat);
        wing.scale.x = side;
        wing.position.set(side * 4, 20, -4);
        wing.rotation.z = side * 0.18;
        group.add(wing);
        const rim = new THREE.Mesh(geo, edge);
        rim.scale.set(side * 1.04, 1.04, 1.04);
        rim.position.set(side * 4, 20, -4.2);
        rim.rotation.z = side * 0.18;
        group.add(rim);
      }
    }
    if (a.id === 'shield') {
      const shieldShape = (k) => {
        const sh = new THREE.Shape();
        sh.moveTo(-6 * k, 8 * k); sh.lineTo(6 * k, 8 * k); sh.lineTo(5 * k, -2 * k);
        sh.lineTo(0, -8 * k); sh.lineTo(-5 * k, -2 * k); sh.closePath();
        return sh;
      };
      const outer = new THREE.Mesh(new THREE.ExtrudeGeometry(shieldShape(1), { depth: 1.2, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: 0x3a3a3a }));
      outer.position.set(-10, 18, 2.0); outer.rotation.y = 0.25; group.add(outer);
      const face = new THREE.Mesh(new THREE.ExtrudeGeometry(shieldShape(0.86), { depth: 1.4, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: 0x9aa7b0 }));
      face.position.set(-10, 18, 2.5); face.rotation.y = 0.25; group.add(face);
      const boss = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 1.6), new THREE.MeshBasicMaterial({ color: 0xd8b44a }));
      boss.position.set(-10, 18, 3.2); boss.rotation.y = 0.25; group.add(boss);
    }
    if (a.id === 'cape') {
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(9, 20), new THREE.MeshBasicMaterial({ color: 0x9e2d2d, side: THREE.DoubleSide }));
      cape.position.set(0, 17, -5);
      cape.rotation.x = 0.08;
      group.add(cape);
    }
    stage.start(a.id === 'elytra' || a.id === 'cape' ? Math.PI * 0.9 : -0.55);
    return true;
  }

  async function renderBeast3D(a, ver, host) {
    if (!window.THREE) return false;
    const THREE = window.THREE;
    const wornIm = await loadArmorImage(await armorAnyUrl(a, ver));
    if (!wornIm) return false;
    const stage = makeThreeStage(host, '生物穿戴预览 · ' + (a.zh || a.key));
    const { group } = stage;
    const tex = new THREE.Texture(wornIm); tex.needsUpdate = true;
    const wolf = a.slot === 'wolf';
    const saddle = a.id === 'saddle';
    const key = String(a.key || '');
    let bodyColor = 0x8a5a3a;
    if (wolf) bodyColor = 0xb0a08a;
    else if (/netherite/.test(key)) bodyColor = 0x5a4a4a;
    else if (/diamond/.test(key)) bodyColor = 0x4de0d0;
    else if (/gold/.test(key)) bodyColor = 0xf0c040;
    else if (/iron/.test(key)) bodyColor = 0xd8d8d8;
    else if (/copper/.test(key)) bodyColor = 0xc07a4a;
    else if (/leather/.test(key) && !saddle) bodyColor = 0x8a5a3a;
    const bodyMat = new THREE.MeshBasicMaterial({ color: bodyColor });
    const dark = new THREE.MeshBasicMaterial({ color: saddle ? 0x4a2d1a : 0x6b5a4a });
    const box = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      group.add(m);
      return m;
    };
    if (wolf) {
      box(8, 8, 15, 0, 14, 0, bodyMat);
      box(6, 6, 7, 0, 21, 9, dark);
      box(2, 6, 2, -3, 7, 5, dark); box(2, 6, 2, 3, 7, 5, dark);
      box(2, 6, 2, -3, 7, -5, dark); box(2, 6, 2, 3, 7, -5, dark);
      box(1.5, 1.5, 3.5, -2.2, 24, 8, dark); box(1.5, 1.5, 3.5, 2.2, 24, 8, dark);
    } else {
      box(12, 10, 20, 0, 16, 0, bodyMat);
      box(7, 8, 7, 0, 22, 8, dark);
      box(8, 8, 10, 0, 27, 14, dark);
      box(1.5, 4, 1.5, -3, 31, 12, dark); box(1.5, 4, 1.5, 3, 31, 12, dark);
      box(6, 2, 3, 0, 26, 19, dark);
      box(2, 14, 2, -5, 8, 6, dark); box(2, 14, 2, 5, 8, 6, dark);
      box(2, 14, 2, -5, 8, -6, dark); box(2, 14, 2, 5, 8, -6, dark);
      box(2, 8, 2, 0, 18, -10, dark);
      if (saddle) {
        const blanket = new THREE.Mesh(new THREE.BoxGeometry(12.8, 1.4, 12.8), new THREE.MeshBasicMaterial({ color: 0x8e2f2f }));
        blanket.position.set(0, 21.1, 0);
        group.add(blanket);
        const s = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 10), new THREE.MeshBasicMaterial({ map: tex }));
        s.position.set(0, 23, 0);
        group.add(s);
      }
    }
    stage.start(Math.PI / 2);
    return true;
  }

  function renderArmorDetail(pick) {
    disposeArmorViewer();
    const a = pick.armor, ver = VERS[vi].v;
    const slotZh = { helmet: '头盔', chestplate: '胸甲', leggings: '护腿', boots: '靴子', horse: '马铠', wolf: '狼铠', nautilus: '鹦鹉螺铠', happy_ghast: '乐魂挽具' };
    const head = el('div', 'dhead');
    const dn = el('div', 'dn'); dn.textContent = a.zh || a.key; head.appendChild(dn);
    const sub = el('div', 'dsub');
    const tag = el('span'); tag.textContent = '铠甲 · ' + (a.slotName || slotZh[a.slot] || '装备'); sub.appendChild(tag);
    const did = el('span', 'did'); did.textContent = 'minecraft:' + (a.id || a.icon); sub.appendChild(did);
    const cp = el('button', 'btn'); cp.textContent = '复制 ID';
    cp.addEventListener('click', () => copy('minecraft:' + (a.id || a.icon)));
    sub.appendChild(cp);
    head.appendChild(sub); detailEl.appendChild(head);
    const big = el('div', 'big');
    const fixedThumb = a.thumb || '';
    const itemTex = (a.itemTextures && a.itemTextures[0]) || '';
    const imgFile = (a.worn && a.worn[0]) || '';
    if (fixedThumb) big.appendChild(pixelImgWH(fixedThumb, 160, 160));
    else if (/^leather_/.test(a.key) && a.itemTextures && a.itemTextures.length) {
      big.appendChild(leatherIcon(a.itemTextures.map(f => f.replace(/^assets\/minecraft\//, '')), null, 160));
    }
    else if (itemTex) big.appendChild(pixelImgWH(texSrcVer(itemTex.replace(/^assets\/minecraft\//, ''), ver), 160, 160));
    else if (a.id === 'cape') big.appendChild(pixelImgWH(capeIconData(), 160, 160));
    else if (imgFile) big.appendChild(pixelImgWH(texSrcVer(imgFile.replace(/^assets\/minecraft\//, ''), ver), 160, 160));
    else big.textContent = '没有网络图标；这个条目也没有可显示的物品贴图';
    detailEl.appendChild(big);
    const aChips = (a.worn || []).map(f => String(f).replace(/^assets\/minecraft\//, '')).filter(f => /\.png$/i.test(f));
    let aSel = aChips[0] || '';
    if (aChips.length > 1) {
      chipsStyles();
      const ac = texChips(aChips, ver, 48, i => { aSel = aChips[i]; big.replaceChildren(pixelImgWH(texSrcVer(aSel, ver), 160, 160)); aBuildRow(); }, 0);
      detailEl.appendChild(ac.wrap);
    }
    const sh = el('div', 'sh');
    sh.textContent = '穿戴相关文件 · ' + (a.zh || a.key) + '（跟随预览图，1 个）';
    detailEl.appendChild(sh);
    const note = el('div', 'pnote modnote');
    note.textContent = '⚠ 穿戴模型是游戏内置几何：纯贴图包只能换皮肤，改形状要用 OptiFine / EMF 的 CEM 模型';
    detailEl.appendChild(note);
    if (a.note) {
      const custom = el('div', 'pnote');
      custom.textContent = a.note;
      detailEl.appendChild(custom);
    }
    const wornLabel = f => {
      const over = /_overlay/.test(f);
      if (/horse_body\/|horse\/armor\//.test(f)) return over ? '马身染色' : '马身';
      if (/wolf_body\/|wolf\/wolf_armor/.test(f)) return over ? '狼身染色' : '狼身';
      if (/nautilus_body\//.test(f)) return over ? '鹦鹉螺身染色' : '鹦鹉螺身';
      if (/happy_ghast_body\//.test(f)) return '乐魂挽具';
      if (/equipment\/wings\/|entity\/elytra\.png$/.test(f)) return '翅膀';
      if (/llama_body\/|llama\/decor\//.test(f)) return '羊驼';
      if (/_saddle\/saddle\.png$/.test(f)) {
        if (/wolf/.test(f)) return '鞍·狼';
        if (/horse/.test(f)) return '鞍·马';
        if (/pig/.test(f)) return '鞍·猪';
        return '鞍';
      }
      if (/cape\.png$/i.test(f)) return '披风';
      if (/humanoid_leggings\//.test(f)) return over ? '护腿染色' : '护腿';
      if (/humanoid\//.test(f)) return over ? '染色层' : '上身';
      if (/_layer_2/.test(f)) return over ? '护腿染色' : '护腿';
      if (/_layer_1/.test(f)) return over ? '染色层' : '上身';
      if (/\/textures\/entity\/player\/wide\//.test(f)) return '玩家皮肤·宽';
      if (/\/textures\/entity\/player\/slim\//.test(f)) return '玩家皮肤·瘦';
      if (/\/textures\/entity\/(zombie|skeleton|creeper|piglin|enderdragon)\//.test(f)) return '头颅贴图';
      if (/\/textures\/block\/carved_pumpkin\.png$/.test(f)) return '南瓜贴图';
      if (/shield_base_nopattern/.test(f)) return '盾面·无花纹';
      if (/\/textures\/entity\/shield\/base\.png$/.test(f)) return '盾面·新版';
      if (/\/textures\/entity\/shield_base\.png$/.test(f)) return '盾面·经典';
      return '穿戴贴图';
    };
    const pathOf = f => 'assets/minecraft/' + String(f).replace(/^assets\/minecraft\//, '');
    const armorOpts = { noImport: a.kind === 'special' };
    const aRowBox = el('div');
    function aBuildRow() {
      aRowBox.replaceChildren();
      if (!aSel) return;
      aRowBox.appendChild(pathTable([[wornLabel(aSel), pathOf(aSel)]], ver, st.pack, armorOpts));
    }
    const extraRows = [];
    const pushExtra = (label, f) => {
      const p = pathOf(f);
      if (!extraRows.some(r => r[1] === p)) extraRows.push([label, p]);
    };
    (a.equipment || []).forEach(f => pushExtra('装备定义', f));
    (a.itemModels || []).forEach(f => pushExtra(/(^|\/)items\//.test(f) ? '物品定义' : '物品模型', f));
    (a.itemTextures || []).forEach(f => pushExtra('物品贴图', f));
    detailEl.appendChild(aRowBox);
    aBuildRow();
    if (extraRows.length) {
      const more = el('details', 'morefiles');
      const sum = el('summary'); sum.textContent = '装备定义 / 物品模型 / 物品贴图（可选资源文件）';
      more.appendChild(sum);
      more.appendChild(pathTable(extraRows, ver, st.pack, armorOpts));
      detailEl.appendChild(more);
    }
    /* 装甲 CEM 模型（EMF 扩展）：写 player_outer_armor.jem / player_inner_armor.jem */
    const wornN = (a.worn || []).map(f => String(f).replace(/^assets\/minecraft\//, ''));
    const layerTex = wornN.find(f => /_layer_1\.png$/i.test(f)) || wornN.find(f => /_layer_2\.png$/i.test(f)) || '';
    if (NATIVE && window.mcapi.blockbenchCem && layerTex) {
      const inner = /_layer_2\.png$/i.test(layerTex);
      const targetRel = 'optifine/cem/player_' + (inner ? 'inner' : 'outer') + '_armor.jem';
      const mt = pathTable([['装甲模型（EMF）', 'assets/minecraft/' + targetRel]], ver, st.pack, { noJump: true });
      const pbtn = mt.querySelector('tbody tr td.pbtn');
      if (pbtn) {
        const mb = el('button', 'btn psimport');
        mb.textContent = '模型 → Blockbench';
        mb.title = '生成标准人形装甲模型（6 段）并在 Blockbench 打开；游戏内显示需要 EMF 模组；编辑后 Ctrl+Shift+Alt+M 写回材质包';
        mb.addEventListener('click', () => importArmorToBlockbench(a, layerTex, mb));
        pbtn.appendChild(mb);
      }
      detailEl.appendChild(mt);
    }
    /* 其它穿戴物（头/鞘翅/披风/盾/鞍/马铠）的 CEM 模型 */
    const equipTex = (a.worn || []).map(f => String(f).replace(/^assets\/minecraft\//, '')).find(f => /\.png$/i.test(f) && /^textures\/entity\/(equipment\/(nautilus_body|happy_ghast_body|wolf_body|horse_body)\/|wolf\/wolf_armor)/.test(f)) || '';
    aSel = equipTex || aSel;
    aBuildRow();
    const wc = WORN_CEM[a.id];
    if (NATIVE && window.mcapi.blockbenchCem && wc) {
      const targetRel = 'optifine/cem/' + wc.ent + '.jem';
      const wt = pathTable([['穿戴模型（' + (wc.zh || wc.ent) + '）', 'assets/minecraft/' + targetRel]], ver, st.pack, { noJump: true });
      const wbtn = wt.querySelector('tbody tr td.pbtn');
      if (wbtn) {
        const wb = el('button', 'btn psimport');
        wb.textContent = '模型 \u2192 Blockbench';
        wb.title = '在 Blockbench 打开这张穿戴物对应的实体 CEM 模板并带上贴图；游戏内显示需要 EMF/OptiFine；编辑后 Ctrl+Shift+Alt+M 写回材质包';
        wb.addEventListener('click', () => importWornToBlockbench(a, wc, wb, aSel));
        wbtn.appendChild(wb);
      }
      detailEl.appendChild(wt);
    }
  }


/* 穿戴物对应的 CEM 模型：这些物品由实体/玩家渲染，名字对应 CEM 模板里的实体 key */
const WORN_CEM = {
  leather_horse_armor: { ent: 'horse', tex: 'textures/entity/horse/armor/horse_armor_leather.png', zh: '马铠（皮革）' },
  iron_horse_armor: { ent: 'horse', tex: 'textures/entity/horse/armor/horse_armor_iron.png', zh: '马铠（铁）' },
  golden_horse_armor: { ent: 'horse', tex: 'textures/entity/horse/armor/horse_armor_gold.png', zh: '马铠（金）' },
  diamond_horse_armor: { ent: 'horse', tex: 'textures/entity/horse/armor/horse_armor_diamond.png', zh: '马铠（钻石）' },
  creeper_head: { ent: 'creeper', tex: 'textures/entity/creeper/creeper.png', zh: '苦力怕头' },
  dragon_head: { ent: 'head_dragon', tex: 'textures/entity/enderdragon/dragon.png', zh: '龙首' },
  piglin_head: { ent: 'head_piglin', tex: 'textures/entity/piglin/piglin.png', zh: '猪灵头' },
  player_head: { ent: 'head_player', tex: 'textures/entity/player/wide/steve.png', zh: '玩家头' },
  skeleton_skull: { ent: 'skeleton', tex: 'textures/entity/skeleton/skeleton.png', zh: '骷髅头' },
  wither_skeleton_skull: { ent: 'wither_skeleton', tex: 'textures/entity/skeleton/wither_skeleton.png', zh: '凋灵骷髅头' },
  zombie_head: { ent: 'zombie', tex: 'textures/entity/zombie/zombie.png', zh: '僵尸头' },
  elytra: { ent: 'elytra', tex: 'textures/entity/elytra.png', zh: '鞘翅' },
  shield: { ent: 'shield', tex: 'textures/entity/shield_base.png', zh: '盾牌' },
  cape: { ent: 'cape', tex: 'textures/entity/player/wide/steve.png', zh: '披风' },
  saddle: { ent: 'pig', tex: 'textures/entity/pig/pig.png', zh: '鞍' }
};
/* 1.21.9+ 的鹦鹉螺铠 / 快乐恶魂挽具 */
const HARNESS_ZH = { white: '白色', orange: '橙色', magenta: '品红色', light_blue: '淡蓝色', yellow: '黄色', lime: '黄绿色', pink: '粉红色', gray: '灰色', light_gray: '淡灰色', cyan: '青色', purple: '紫色', blue: '蓝色', brown: '棕色', green: '绿色', red: '红色', black: '黑色' };
['copper', 'iron', 'golden', 'diamond', 'netherite'].forEach(m => { WORN_CEM[m + '_nautilus_armor'] = { ent: 'nautilus', tex: 'textures/entity/nautilus/nautilus.png', zh: m + '鹦鹉螺铠' }; });
Object.keys(HARNESS_ZH).forEach(c => { WORN_CEM[c + '_harness'] = { ent: 'happy_ghast', tex: 'textures/entity/ghast/happy_ghast.png', zh: HARNESS_ZH[c] + '挽具' }; });
WORN_CEM['wolf_armor'] = { ent: 'wolf', tex: 'textures/entity/equipment/wolf_body/armadillo_scute.png', zh: '狼铠' };

async function importWornToBlockbench(a, wc, btn, texOverride) {
  const ver = VERS[vi].v;
  const pack = st.pack || null;
  const targetRel = 'optifine/cem/' + wc.ent + '.jem';
  if (btn) { btn.disabled = true; btn.textContent = '生成中\u2026'; }
  try {
    const res = await window.mcapi.blockbenchCem({
      entity: wc.ent,
      ver,
      packPath: pack ? pack.path : '',
      packKind: pack ? pack.kind : '',
      targetRel: targetRel,
      texRel: texOverride || wc.tex,
      projectName: wc.ent
    });
    if (!res || !res.ok) {
      let why = '打开失败';
      if (!res) why = '调用失败';
      else if (res.reason === 'no-blockbench') why = '没找到 Blockbench：请先在上方的「Blockbench」按钮里指定它的位置';
      else if (res.reason === 'no-template-data') why = 'CEM 模板数据下载失败，需要联网，请稍后再试';
      else if (res.reason === 'blockbench-timeout') why = 'Blockbench 没响应调试端口：请先彻底退出 Blockbench 再试';
      else why = res.message || res.reason || '未知错误';
      toast(why);
      return;
    }
    toast('已在 Blockbench 打开「' + a.zh + '」对应的 CEM 模型（' + res.cubes + ' 段）\u00b7 改完 Ctrl+Shift+Alt+M 写回 ' + targetRel);
  } catch (e) {
    toast('打开失败：' + (e && e.message ? e.message : e));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '模型 \u2192 Blockbench'; }
  }
}

  /* 装甲 CEM 模型：EMF 扩展（player_outer_armor.jem / player_inner_armor.jem），标准人形骨架 + 装甲层贴图 */
  function armorCemPreset(texRel) {
    const pathTex = String(texRel || '').replace(/^textures\//, '').replace(/\.png$/i, '');
    const part = (name, c, tuv) => ({ part: name, id: name, invertAxis: 'xy', translate: [0, 24, 0], boxes: [{ coordinates: c, textureOffset: tuv }] });
    return {
      credit: 'Made with Blockbench',
      textureSize: [64, 32],
      texture: pathTex,
      models: [
        part('head', [-4, 24, -4, 8, 8, 8], [0, 0]),
        part('body', [-4, 12, -2, 8, 12, 4], [16, 16]),
        part('right_arm', [-8, 12, -2, 4, 12, 4], [40, 16]),
        part('left_arm', [4, 12, -2, 4, 12, 4], [40, 16]),
        part('right_leg', [-4, 0, -2, 4, 12, 4], [0, 16]),
        part('left_leg', [0, 0, -2, 4, 12, 4], [0, 16])
      ]
    };
  }

  async function importArmorToBlockbench(a, layerTex, btn) {
    const ver = VERS[vi].v;
    const pack = st.pack || null;
    const inner = /_layer_2\.png$/i.test(layerTex);
    const targetRel = 'optifine/cem/player_' + (inner ? 'inner' : 'outer') + '_armor.jem';
    const mat = (String(layerTex).match(/armor\/(.+?)_layer_[12]\.png$/i) || [])[1] || 'armor';
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    try {
      const res = await window.mcapi.blockbenchCem({
        entity: 'player',
        ver,
        packPath: pack ? pack.path : '',
        packKind: pack ? pack.kind : '',
        presetCfg: armorCemPreset(layerTex),
        targetRel: targetRel,
        texRel: layerTex,
        projectName: 'armor_' + mat + (inner ? '_inner' : '_outer')
      });
      if (!res || !res.ok) {
        let why = '打开失败';
        if (!res) why = '调用失败';
        else if (res.reason === 'no-blockbench') why = '没找到 Blockbench：请先在上方的「Blockbench」按钮里指定它的位置';
        else if (res.reason === 'no-template-data') why = 'CEM 模板数据下载失败，需要联网，请稍后再试';
        else if (res.reason === 'blockbench-timeout') why = 'Blockbench 没响应调试端口：请先彻底退出 Blockbench 再试';
        else if (res.reason === 'inject-fail') why = '注入失败：' + (res.message || '');
        else why = res.message || res.reason || '未知错误';
        toast(why);
        return;
      }
      toast('已在 Blockbench 打开「' + (a.zh || a.key) + '」的装甲模型（' + (res.cubes || 0) + ' 段）+ 贴图 · 存为 ' + targetRel + ' · 模型 Ctrl+Shift+Alt+M，贴图 Ctrl+Shift+Alt+T');
    } catch (err) {
      toast('打开失败：' + String((err && err.message) || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '模型 → Blockbench'; }
    }
  }

  /* 生物模型：用 CEM 模板生成模型并送进 Blockbench；编辑后 Ctrl+Shift+S 由主进程写回材质包 */
  function chipsStyles() {
    if (document.getElementById('texchips-css')) return;
    const st = document.createElement('style'); st.id = 'texchips-css';
    st.textContent = '.texchips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}.texchip{padding:2px;border:2px solid #57534a;background:#8b8b8b;cursor:pointer;line-height:0}.texchip.on{border-color:#3fc03f;box-shadow:inset 0 0 0 2px #3fc03f}.texchip img{width:100%;height:100%;display:block}';
    document.head.appendChild(st);
  }
  function showTexPreview(host, tex, ver) {
    let box = host.querySelector('#texprev');
    if (!box) {
      box = el('div', 'big'); box.id = 'texprev';
      const anchor = host.querySelector('.texchips');
      host.insertBefore(box, anchor ? anchor.nextSibling : null);
    }
    box.replaceChildren(pixelImgWH(texSrcVer(tex, ver), 160, 160));
  }
  function texChips(list, ver, size, onPick, initial) {
    const wrap = el('div', 'texchips');
    let cur = initial || 0;
    list.forEach((f, i) => {
      const b = el('button', 'texchip' + (i === cur ? ' on' : ''));
      b.title = f; b.style.width = size + 'px';
      b.appendChild(pixelImgWH(texSrcVer(f, ver), size, size));
      b.addEventListener('click', () => {
        cur = i;
        wrap.querySelectorAll('.texchip').forEach((x, j) => x.classList.toggle('on', j === i));
        onPick(i);
      });
      wrap.appendChild(b);
    });
    return { wrap: wrap, get index() { return cur; } };
  }

  async function importMobToBlockbench(m, btn, tex) {
    const ver = VERS[vi].v;
    const pack = st.pack || null;
    if (btn) { btn.disabled = true; btn.textContent = '生成中…'; }
    try {
      const res = await window.mcapi.blockbenchCem({
        entity: m.key,
        ver,
        packPath: pack ? pack.path : '',
        packKind: pack ? pack.kind : '',
        texRel: tex || '',
        texOverride: tex || ''
      });
      if (!res || !res.ok) {
        let why = '打开失败';
        if (!res) why = '调用失败';
        else if (res.reason === 'no-blockbench') why = '没找到 Blockbench：请先在上方的「Blockbench」按钮里指定它的位置';
        else if (res.reason === 'no-template-data') why = 'CEM 模板数据下载失败，需要联网，请稍后再试';
        else if (res.reason === 'blockbench-timeout') why = 'Blockbench 没响应调试端口：请先彻底退出 Blockbench 再试';
        else if (res.reason === 'inject-fail') why = '注入失败：' + (res.message || '');
        else why = res.message || res.reason || '未知错误';
        toast(why);
        return;
      }
      if (res.skeleton) toast('「' + (m.zh || m.key) + '」没有官方 CEM 模板，已生成空白骨架（1 个部件，8×8×8）：在 Blockbench 里加部件即可 · 模型 Ctrl+Shift+Alt+M，贴图 Ctrl+Shift+Alt+T');
      else toast('已在 Blockbench 打开「' + (m.zh || m.key) + '」的 CEM 模型（' + (res.cubes || 0) + ' 段）+ 贴图 · 模型 Ctrl+Shift+Alt+M，贴图 Ctrl+Shift+Alt+T，都写回' + (res.inPack ? '材质包' : '临时目录'));
    } catch (err) {
      toast('打开失败：' + String((err && err.message) || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '模型 → Blockbench'; }
    }
  }

  function renderMobDetail(pick) {
    const m = pick.mob, ver = VERS[vi].v;
    const head = el('div', 'dhead');
    const dn = el('div', 'dn');
    dn.textContent = m.zh || m.key; head.appendChild(dn);
    const sub = el('div', 'dsub');
    const tag = el('span'); tag.textContent = '生物'; sub.appendChild(tag);
    const did = el('span', 'did'); did.textContent = 'minecraft:' + m.key; sub.appendChild(did);
    const cp = el('button', 'btn'); cp.textContent = '复制 ID'; cp.addEventListener('click', () => copy('minecraft:' + m.key)); sub.appendChild(cp);
    head.appendChild(sub); detailEl.appendChild(head);
    const warn = el('div', 'pnote modnote');
    warn.textContent = '⚠ 暂不支持修改实体模型哦';
    detailEl.appendChild(warn);
    const big = el('div', 'big');
    const mobId = 'mob:' + m.key;
    const note = el('div', 'pnote');
    note.textContent = '没有可用的渲染图，显示整张实体贴图。';
    const fallback = () => {
    note.textContent = '没有可用的渲染图，显示整张实体贴图。';
      if (m.files.length) big.replaceChildren(pixelImg(mobSrc(m, m.files[0], ver), 160));
      else big.textContent = '没有实体贴图';
    };
    const renderJar = () => {
      if (window.MCIso && MCIso.mob) {
        big.textContent = '渲染中…';
        MCIso.mob(ver, m.key, m.files, 160).then(res => {
          if (!big.isConnected) return;
          if (res && res.canvas) {
            res.canvas.style.width = '160px';
            res.canvas.style.height = '160px';
            res.canvas.style.imageRendering = 'pixelated';
            big.replaceChildren(res.canvas);
            note.textContent = '内置渲染：直接显示实体贴图（整张）；完整模型仍需游戏内查看。';
            note.classList.remove('modnote');
          } else fallback();
        }).catch(fallback);
      } else fallback();
    };
    if (thirdIconReady(ver, mobId) && window.mcapi.iconUrl) {
      const im = el('img', 'mobiconbig'); im.alt = '';
      im.onerror = () => { im.remove(); renderJar(); };
      im.src = window.mcapi.iconUrl(ver, mobId, 'webp');
      big.replaceChildren(im);
      note.textContent = '网站图标：来自 honghemc 的成品图标。';
      note.classList.remove('modnote');
    } else {
      renderJar();
    }
    detailEl.appendChild(big);
    const mChips = (m.files || []).map(f => String(f).replace(/^assets\/minecraft\//, '')).filter(f => /\.png$/i.test(f));
    let mSel = mChips[0] || '';
    const mRowBox = el('div');
    function mBuildRow() {
      mRowBox.replaceChildren();
      if (!mSel) return;
      const pt = pathTable([['实体贴图', 'assets/minecraft/' + mSel]], ver, st.pack, { bbLabel: '贴图 → Blockbench' });
      if (NATIVE && window.mcapi.blockbenchCem) {
        const mtb = pt.querySelector('tbody');
        if (mtb) {
          const tr = el('tr');
          const t1 = el('td', 'pl'); t1.textContent = '生物模型';
          const t2 = el('td');
          const pv = el('div', 'pv'); pv.textContent = 'optifine/cem/' + m.key + '.jpm';
          pv.title = 'CEM 模型文件：用 Blockbench 编辑，Ctrl+Shift+Alt+M 写回材质包';
          pv.addEventListener('click', () => copy('optifine/cem/' + m.key + '.jpm'));
          t2.appendChild(pv);
          const t3 = el('td', 'pbtn');
          const mb = el('button', 'btn psimport');
          mb.textContent = '模型 → Blockbench';
          mb.title = '用 CEM 模板生成这个生物的 3D 模型并在 Blockbench 打开；编辑后按 Ctrl+Shift+Alt+M 写回；贴图改完用 Ctrl+Shift+Alt+T 保存';
          mb.addEventListener('click', () => importMobToBlockbench(m, mb, mSel));
          t3.appendChild(mb);
          tr.append(t1, t2, t3);
          mtb.appendChild(tr);
        }
      }
      mRowBox.appendChild(pt);
    }
    if (mChips.length > 1) {
      chipsStyles();
      const mc = texChips(mChips, ver, 48, i => { mSel = mChips[i]; big.replaceChildren(pixelImgWH(texSrcVer(mSel, ver), 160, 160)); mBuildRow(); }, 0);
      detailEl.appendChild(mc.wrap);
    }
    const sh = el('div', 'sh'); sh.textContent = '生物贴图 · ' + m.key + '（跟随预览图，1 个）'; detailEl.appendChild(sh);
    detailEl.appendChild(note);
    detailEl.appendChild(mRowBox);
    mBuildRow();
  }

  /* 其他实体详情：大图 + 全部贴图缩略图（点缩略图切大图），外加 CEM 模型入口 */
  function renderEntDetail(pick) {
    const e = pick.ent, ver = VERS[vi].v;
    const head = el('div', 'dhead');
    const dn = el('div', 'dn'); dn.textContent = e.zh || e.key; head.appendChild(dn);
    const sub = el('div', 'dsub');
    const tag = el('span'); tag.textContent = '实体'; sub.appendChild(tag);
    const did = el('span', 'did'); did.textContent = 'minecraft:' + e.key; sub.appendChild(did);
    const cp = el('button', 'btn'); cp.textContent = '复制 ID'; cp.addEventListener('click', () => copy('minecraft:' + e.key)); sub.appendChild(cp);
    head.appendChild(sub); detailEl.appendChild(head);

    const declared = (e.tex || []).map(f => String(f).replace(/^assets\/minecraft\//, '')).filter(f => /\.png$/i.test(f));
    let list = declared.slice();
    let eSel = list[0] || '';

    chipsStyles();
    const big = el('div', 'big');
    const chipHost = el('div');
    const infoHost = el('div');
    detailEl.append(big, chipHost, infoHost);

    function paintBig() {
      if (!eSel) { big.textContent = '没有实体贴图'; big.classList.add('noimg'); return; }
      big.classList.remove('noimg');
      big.replaceChildren(pixelImgWH(texSrcVer(eSel, ver), 160, 160));
    }
    function paintChips() {
      chipHost.replaceChildren();
      if (list.length < 2) return;
      const ec = texChips(list, ver, 56, i => { eSel = list[i]; paintBig(); paintInfo(); }, Math.max(0, list.indexOf(eSel)));
      chipHost.appendChild(ec.wrap);
    }
    function paintInfo() {
      infoHost.replaceChildren();
      const sh = el('div', 'sh');
      sh.textContent = '实体贴图 · ' + e.key + '（跟随预览图，1 个）';
      infoHost.appendChild(sh);
      const note = el('div', 'pnote modnote'); note.textContent = '⚠ 暂不支持修改实体模型哦'; infoHost.appendChild(note);
      if (!eSel) return;
      const rows = [['实体贴图', 'assets/minecraft/' + eSel]];
      const pt = pathTable(rows, ver, st.pack, { bbLabel: '贴图 → Blockbench' });
      if (NATIVE && window.mcapi.blockbenchCem) {
        const mtb = pt.querySelector('tbody');
        if (mtb) {
          const tr = el('tr');
          const t1 = el('td', 'pl'); t1.textContent = '实体模型';
          const t2 = el('td');
          const pv = el('div', 'pv'); pv.textContent = 'optifine/cem/' + e.key + '.jpm';
          pv.title = 'CEM 模型文件：用 Blockbench 编辑，Ctrl+Shift+Alt+M 写回材质包';
          pv.addEventListener('click', () => copy('optifine/cem/' + e.key + '.jpm'));
          t2.appendChild(pv);
          const t3 = el('td', 'pbtn');
          const mb = el('button', 'btn psimport');
          mb.textContent = '模型 → Blockbench';
          mb.title = '生成这个实体的 CEM 模型并在 Blockbench 打开；编辑后 Ctrl+Shift+Alt+M 写回，贴图 Ctrl+Shift+Alt+T 保存';
          mb.addEventListener('click', () => importMobToBlockbench(e, mb, eSel));
          t3.appendChild(mb);
          tr.append(t1, t2, t3);
          mtb.appendChild(tr);
        }
      }
      infoHost.appendChild(pt);
    }

    paintBig(); paintChips(); paintInfo();

    /* 一个实体常常有好几张贴图（眼睛/笼子/风场…），把 jar 里该目录下的全部 png 都列出来 */
    const dir = e.dir || '';
    if (NATIVE && window.mcapi.jarList && dir) {
      window.mcapi.jarList(ver, dir).then(res => {
        if (!big.isConnected) return;
        const extra = ((res && res.files) || []).filter(f => /\.png$/i.test(f) && list.indexOf(f) < 0).sort();
        if (!extra.length) return;
        list = list.concat(extra);
        if (!eSel) eSel = list[0] || '';
        paintBig(); paintChips(); paintInfo();
      }).catch(() => { });
    }
  }

  /* 游戏UI详情：大图按整数倍放大，方便看清像素；路径表沿用物品详情的做法 */
  function renderGuiDetail(pick) {
    const g = pick.gui, ver = VERS[vi].v;
    const head = el('div', 'dhead');
    const dn = el('div', 'dn'); dn.textContent = g.zh; head.appendChild(dn);
    const sub = el('div', 'dsub');
    const tag = el('span'); tag.textContent = '界面 · ' + g.group; sub.appendChild(tag);
    const did = el('span', 'did'); did.textContent = g.rel; sub.appendChild(did);
    const cp = el('button', 'btn'); cp.textContent = '复制路径';
    cp.addEventListener('click', () => copy('assets/minecraft/' + g.path));
    sub.appendChild(cp);
    head.appendChild(sub);
    detailEl.appendChild(head);

    const cell = el('div', 'pcell guicell');
    const big = el('div', 'bigslot guibigslot');
    const cap = el('div', 'cap'); cap.textContent = '界面贴图';
    const im = el('img', 'guibigimg'); im.alt = '';
    im.onload = () => {
      if (!im.isConnected) return;
      const w = im.naturalWidth || 1, h = im.naturalHeight || 1;
      const m = Math.max(w, h), capv = 300;
      if (m > capv) {
        const s = capv / m;
        im.style.width = Math.round(w * s) + 'px';
        im.style.height = Math.round(h * s) + 'px';
        cap.textContent = '原图 ' + w + ' × ' + h + ' 像素（已缩到面板内）';
      } else {
        const k = Math.max(1, Math.min(8, Math.floor(capv / m)));
        im.style.width = (w * k) + 'px';
        im.style.height = (h * k) + 'px';
        cap.textContent = '原图 ' + w + ' × ' + h + ' 像素' + (k > 1 ? '（放大 ' + k + ' 倍显示）' : '（实际大小）');
      }
    };
    im.onerror = () => {
      im.remove();
      big.textContent = '这个版本里没有这张界面贴图';
      cap.textContent = '';
    };
    im.src = guiSrc(g, ver);
    big.appendChild(im);
    cell.append(big, cap);
    detailEl.appendChild(cell);

    const sh = el('div', 'sh');
    sh.textContent = '界面贴图 · ' + (g.group || '界面');
    detailEl.appendChild(sh);
    const note = el('div', 'pnote');
    note.textContent = '游戏界面贴图：只需替换资源包里同名文件即可，不用做 mod。';
    detailEl.appendChild(note);
    detailEl.appendChild(pathTable([['界面贴图', 'assets/minecraft/' + g.path]], ver, st.pack));
  }

  function renderDetail(pick) {
    disposeArmorViewer();
    detailEl.replaceChildren();
    detailEl.classList.remove('swap');
    const lab = el('div', 'dlabel');
    lab.textContent = '物品详情 · ' + VERS[vi].v;
    detailEl.appendChild(lab);

    if (!pick) {
      const e = el('div', 'empty');
      e.textContent = '左边点一个物品，这里显示它的贴图、路径和各版本对照。';
      detailEl.appendChild(e);
      return;
    }
    if (pick.mob) {
      lab.textContent = '生物详情 · ' + VERS[vi].v;
      renderMobDetail(pick);
      return;
    }
    if (pick.ent) {
      lab.textContent = '实体详情 · ' + VERS[vi].v;
      renderEntDetail(pick);
      return;
    }
    if (pick.armor) {
      lab.textContent = '铠甲详情 · ' + VERS[vi].v;
      renderArmorDetail(pick);
      return;
    }
    if (pick.gui) {
      lab.textContent = '界面详情 · ' + VERS[vi].v;
      renderGuiDetail(pick);
      return;
    }

    const it = pick.it, r = pick.r || recOf(it, vi), ver = VERS[vi].v;
    const codeModel = isCodeModelItem(it.id);

    const head = el('div', 'dhead');
    const dn = el('div', 'dn');
    dn.textContent = (r && r[2]) || it.id;
    head.appendChild(dn);

    const sub = el('div', 'dsub');
    const tag = el('span'); tag.textContent = it.type; sub.appendChild(tag);
    const did = el('span', 'did'); did.textContent = 'minecraft:' + it.id; sub.appendChild(did);
    const cp = el('button', 'btn'); cp.textContent = '复制 ID';
    cp.addEventListener('click', () => copy('minecraft:' + it.id));
    sub.appendChild(cp);
    const exb = el('button', 'btn'); exb.textContent = '导出此项';
    exb.title = '把这个物品的模型、贴图、语言条目从 jar 里取出来，打成一个 zip';
    exb.addEventListener('click', () => exportCurrent(it, r));
    sub.appendChild(exb);
    const cmpb = el('button', 'btn'); cmpb.textContent = '版本对比';
    cmpb.title = '选两个版本并排看同一个物品的模型、贴图和语言条目';
    cmpb.addEventListener('click', () => openCompare(pick));
    sub.appendChild(cmpb);
    if (r && r[3]) { const en = el('span', 'den'); en.textContent = r[3]; sub.appendChild(en); }
    head.appendChild(sub);
    detailEl.appendChild(head);
    if (needsModModel(it.id)) {
      const hint = el('div', 'pnote codehint modnote');
      hint.textContent = '⚠ 此物品的3D模型在游戏代码里：纯贴图包改不了形状，换形状要用模组/数据包';
      detailEl.appendChild(hint);
    }

    if (!r) {
      const n = el('div', 'nofile');
      n.innerHTML = '';
      const b = el('b'); b.textContent = ver + ' 里没有这个条目。'; n.appendChild(b);
      const p = el('p'); p.textContent = '它出现在：' + it.ranges.map(verText).join('、'); n.appendChild(p);
      detailEl.appendChild(n);
      return;
    }

    if (!hasAsset(r)) {
      const n = el('div', 'nofile');
      const b = el('b'); b.textContent = ver + ' 里没有这个条目。'; n.appendChild(b);
      const p1 = el('p');
      p1.textContent = '中文语言文件里有它的名字，但 ' + ver + ' 的游戏资源（blockstate / 模型 / 贴图）里找不到它，通常是更晚的版本才加入。';
      n.appendChild(p1);
      const real = it.ranges.filter(hasAsset).map(verText).join('、');
      if (real) { const p2 = el('p'); p2.textContent = '它实际存在于：' + real; n.appendChild(p2); }
      detailEl.appendChild(n);
      detailEl.appendChild(renderCompare(it));
      return;
    }

    /* 预览：本机版只显示当前版本的游戏物品模型，不再借别的版本贴图 */
    const ip = iconPick(it, vi);
    let texRowBox = null;
    if (ip && ip.files.length) {
      if (st.chip >= ip.files.length) st.chip = 0;
      if (ip.borrowed && !NATIVE) {
        const nb = el('div', 'nofile');
        const b = el('b'); b.textContent = '本机没有 ' + ver + ' 的这个贴图，下面借用 ' + ip.ver + ' 的同名贴图。';
        nb.appendChild(b);
        detailEl.appendChild(nb);
      }
      st.chip = 0;
      const src = pickSrc(ip, st.chip);
      const pvw = el('div', 'pvw');
      const c1 = el('div', 'pcell');
      const big = el('div', 'bigslot');
      const isL = !ip.borrowed && leatherIdx(ip.files) >= 0;
      const thirdReady = false;
      let cap1;
      if (thirdReady) {
        const im = pixelImg(window.mcapi.iconUrl(ver, pick.it.id, 'webp'), 128);
        im.addEventListener('error', () => {
          big.replaceChildren(pixelImg(pickSrc(ip, st.chip), 160));
        });
        big.appendChild(im);
      } else if (isL) {
        big.appendChild(leatherIcon(ip.files, ip.shas, 128));
      } else if (NATIVE && /banner$/.test(pick.it.id)) {
        big.classList.add('bigwait');
        big.textContent = '生成中…';
        if (window.MCIso && MCIso.item) {
          MCIso.item(VERS[vi].v, pick.it.id, 160).then(res => {
            if (!big.isConnected) return;
            big.classList.remove('bigwait');
            if (!res) {
              const bm = (r[6] && r[6][0]) || ('block/' + pick.it.id);
              const noModel = () => {
                big.textContent = '?';
                big.classList.add('noimg');
                if (cap1) cap1.textContent = '该物品使用实体/特殊模型，暂不支持静态预览';
              };
              if (MCIso.icon) {
                MCIso.icon(VERS[vi].v, bm, 160).then(c => {
                  if (!big.isConnected) return;
                  if (c) {
                    big.replaceChildren(c);
                    c.className = 'iso big';
                    if (cap1) cap1.textContent = '游戏里的样子（3D）';
                  } else noModel();
                }).catch(noModel);
              } else noModel();
              return;
            }
            if (res.type === 'canvas') {
              big.replaceChildren(res.canvas);
              res.canvas.className = 'iso big';
              if (cap1) cap1.textContent = res.flat ? '游戏里的样子' : '游戏里的样子（3D）';
            } else if (res.texture && res.tint && MCIso.flatCanvas) {
              MCIso.flatCanvas(VERS[vi].v, res.texture, res.tint, 160).then(c => {
                if (!c || !big.isConnected) return;
                big.replaceChildren(c);
                c.className = 'iso big';
                if (cap1) cap1.textContent = '游戏里的样子';
              });
            } else if (res.texture) {
              big.replaceChildren(pixelImg(texSrcVer(res.texture, VERS[vi].v), 128));
              if (cap1) cap1.textContent = '单张 · ' + base(res.texture);
            }
          }).catch(() => {
            if (!big.isConnected) return;
            big.classList.remove('bigwait');
            big.textContent = '?';
            big.classList.add('noimg');
            if (cap1) cap1.textContent = '当前版本没有可显示的图标';
          });
        } else {
          big.textContent = '?';
          big.classList.add('noimg');
        }
      } else {
        big.appendChild(pixelImg(src, NATIVE ? 160 : 128));
      }
      cap1 = el('div', 'cap');
      cap1.textContent = isL ? '游戏里的样子' : (NATIVE ? '生成中…' : '单张 · ' + base(ip.files[st.chip]));
      cap1.title = isL ? '皮革类按游戏规则合成：底层贴图 × 默认染色 #A06540 + 纹饰叠层' : '';
      c1.append(big);
      big.addEventListener('click', () => showBig(pick, pickSrc(ip, st.chip), ip.files[st.chip], null, ip.files));
      pvw.append(c1);

      /* 原版物品：额外给一个材质替换预览，可临时选一个本机资源包，不改全局预览状态 */
      const packOpts = Array.from(packSel.options).filter(o => o.dataset && o.dataset.path);
      if (!st.pack && NATIVE && window.mcapi.packHas && packOpts.length) {
        const packCell = el('div', 'pcell packcell packpreviewcell');
        const pb = el('div', 'bigslot');
        pb.textContent = '读取中…';
        const pcap = el('div', 'cap');
        pcap.textContent = '材质替换预览';
        const psel = el('select', 'packinput packpreview');
        psel.title = '选一个本机材质包，预览这个物品被替换后的贴图';
        packOpts.forEach(o => {
          const op = el('option');
          op.value = o.dataset.path;
          op.textContent = packShort({ label: o.textContent });
          op.dataset.kind = o.dataset.kind || 'dir';
          psel.appendChild(op);
        });
        packCell.append(pb, pcap, psel);
        pvw.appendChild(packCell);
        const rels = ip.files.slice();
        const loadPackPreview = async () => {
          const opt = psel.selectedOptions && psel.selectedOptions[0];
          if (!opt) return;
          pb.textContent = '读取中…';
          pb.classList.remove('packnone');
          pcap.textContent = '材质替换预览';
          try {
            const r = await window.mcapi.packHas(opt.value, opt.dataset.kind || 'dir', rels);
            if (!packCell.isConnected) return;
            if (r && r.rel) {
              const im = el('img');
              im.alt = '';
              im.src = packImgUrl(opt.value, opt.dataset.kind || 'dir', r.rel);
              pb.replaceChildren(im);
              pcap.textContent = '材质替换预览 · ' + base(r.rel);
              pb.addEventListener('click', () => showBig(pick, im.src, r.rel, { path: opt.value, kind: opt.dataset.kind || 'dir', label: opt.textContent }));
            } else {
              pb.textContent = '这个材质包没有替换该物品贴图';
              pb.classList.add('packnone');
              pcap.textContent = '材质替换预览 · 原版';
            }
          } catch (err) {
            if (packCell.isConnected) { pb.textContent = '读取失败'; pb.classList.add('packnone'); }
          }
        };
        psel.addEventListener('change', loadPackPreview);
        loadPackPreview();
      }
      /* 资源包预览：放在物品图标右边，套用选中的本机资源包 */
      if (st.pack && NATIVE && window.mcapi.packHas) {
        const packCell = el('div', 'pcell packcell');
        const pb = el('div', 'bigslot');
        pb.textContent = '读取中…';
        const pcap = el('div', 'cap');
        pcap.textContent = '资源包 · ' + packShort(st.pack);
        packCell.append(pb, pcap);
        pvw.appendChild(packCell);
        const rels = ip.files.slice();
        window.mcapi.packHas(st.pack.path, st.pack.kind, rels).then(r => {
          if (!packCell.isConnected) return;
          if (r && r.rel) {
            const im = el('img');
            im.alt = '';
            im.src = packImgUrl(st.pack.path, st.pack.kind, r.rel);
            pb.replaceChildren(im);
            pcap.textContent = '资源包 · ' + packShort(st.pack) + ' · ' + base(r.rel);
            pb.addEventListener('click', () => showBig(pick, im.src, r.rel, st.pack));
          } else {
            pb.textContent = '这个资源包没有覆盖该物品的贴图';
            pb.classList.add('packnone');
          }
        }).catch(() => { if (packCell.isConnected) pb.textContent = '读取失败'; });
      }
      if (!isL && !NATIVE) {
        const c2 = el('div', 'pcell');
        const tile = el('div', 'tileslot');
        tile.style.backgroundImage = 'url("' + src + '")';
        const cap2 = el('div', 'cap'); cap2.textContent = '3×3 平铺';
        c2.append(tile, cap2);
        pvw.append(c2);
      }
      detailEl.appendChild(pvw);

      const row = el('div', 'texrow');
      const renderTexRow = (i) => {
        if (!texRowBox) return;
        const idx = Math.max(0, Math.min(i, ip.files.length - 1));
        texRowBox.replaceChildren(pathTable(pathsFor(ip.files[idx], ip.ver), ip.ver, st.pack));
      };
      ip.files.forEach((f, i) => {
        const s2 = el('div', 'tslot' + (i === st.chip ? ' on' : ''));
        s2.title = f;
        { const im = el('img'); im.src = pickSrc(ip, i); im.alt = ''; s2.appendChild(im); }
        s2.addEventListener('click', () => {
          st.chip = i;
          row.querySelectorAll('.tslot').forEach(x => x.classList.toggle('on', x === s2));
          big.classList.remove('bigwait', 'noimg');
          big.replaceChildren(pixelImg(pickSrc(ip, i), 160));
          renderTexRow(i);
        });
        row.appendChild(s2);
      });
      detailEl.appendChild(row);

    } else {
      /* 实体/特殊物品：jar 里没有平面贴图，但有内置 3D 渲染 */
      if (NATIVE && window.MCIso && it && it.id) {
        const pc = el('div', 'pcell');
        const big = el('div', 'bigslot bigrender');
        big.textContent = '渲染中…';
        const cap = el('div', 'cap');
        cap.textContent = '游戏里的样子（内置渲染）';
        pc.append(big);
        detailEl.appendChild(pc);
        window.MCIso.item(ver, it.id, 160).then(res => {
          if (!pc.isConnected) return;
          if (res && res.type === 'canvas' && res.canvas) big.replaceChildren(res.canvas);
          else if (res && res.type === 'texture') big.textContent = '该物品没有内置模型预览';
          else big.textContent = '暂不支持静态预览';
        }).catch(() => { if (pc.isConnected) big.textContent = '渲染失败'; });
      }
      const n = el('div', 'nofile');
      const b = el('b');
      b.textContent = NATIVE && !INSTALLED ? '读取本机版本列表…' : '这个版本没有可显示的贴图文件。';
      n.appendChild(b);
      const p = el('p');
      p.textContent = (it.type === '方块')
        ? '这个版本没有该物品的平面贴图；上面的内置渲染是按 jar 里的模型/贴图重建的近似效果。'
        : '这个物品在游戏里是代码渲染的，jar 里没有独立贴图；上面是内置近似渲染。';
      n.appendChild(p);
      detailEl.appendChild(n);
    }

    /* 生物蛋：先占位，异步填内容，位置在贴图之后 */
    let eggBox = null;
    if (NATIVE && window.mcapi.entityTextures && eggMob(it.id)) {
      eggBox = el('div', 'entbox');
      detailEl.appendChild(eggBox);
    }

    /* 生物蛋：生物的实体贴图（不是蛋的贴图） */
    if (eggBox) {
      const mob = eggMob(it.id);
      const box = eggBox;
      const h = el('div', 'sh');
      h.textContent = '生物贴图 / 模型 · ' + mob;
      box.appendChild(h);
      window.mcapi.entityTextures(ver, mob, st.pack ? st.pack.path : '', st.pack ? st.pack.kind : '').then(res => {
        if (res && res.files && res.files.length) {
          h.textContent = '生物贴图 / 模型 · ' + mob + '（textures/entity 下 ' + res.total + ' 个文件）';
          const note = el('div', 'pnote');
          note.textContent = '这些是这个生物的实体贴图，不是刷怪蛋的贴图。Java 版的生物模型写在客户端代码里（资源包里没有模型文件），改外观就是改下面这些图。';
          box.appendChild(note);
          box.appendChild(pathTable(res.files.map(f => ['实体贴图', 'assets/minecraft/' + f, '']), ver, st.pack));
        } else {
          const e = el('div', 'pnote');
          e.textContent = '本机 ' + ver + ' 的 jar 里没找到 ' + mob + ' 的实体贴图（版本没下载或命名不同）。';
          box.appendChild(e);
        }
      }).catch(() => {
        const e = el('div', 'pnote'); e.textContent = '读取实体贴图失败。'; box.appendChild(e);
      });
    }

    /* 本机检测：只有本机跑过扫描才显示 */
    if (window.SCAN) detailEl.appendChild(scanSection(r, ver));

    /* 分类：贴图 / 模型 / 物品定义与语言 / 父模型 / 其他 mod、材质包文件 */
    const models = Array.isArray(r[6]) ? r[6] : [];
    const mainModel = models.find(m => !modelLabel(m, it.id)) || models[0] || '';
    const others = models.filter(m => m !== mainModel);
    const jsons = [];
    if (r[4]) jsons.push(['blockstate', 'assets/minecraft/' + r[4], '']);
    if (r[5]) jsons.push(['物品定义', 'assets/minecraft/' + r[5], '']);
    if (mainModel) jsons.push(['主要模型', 'assets/minecraft/' + mainModel, '这个物品平时看到的样子']);
    others.forEach(m => {
      const lb = modelLabel(m, it.id);
      jsons.push(['其他外形', 'assets/minecraft/' + m, lb ? '外形：' + lb : '同一物品的另一个模型']);
    });

    const catHost = el('div', 'entbox');
    detailEl.appendChild(catHost);
    const catLoading = el('div', 'pnote');
    catLoading.textContent = '正在整理相关文件…';
    catHost.appendChild(catLoading);

    const addCategory = (title, rows) => {
      const seen = new Set();
      const unique = [];
      (rows || []).forEach(row => {
        const key = row[0] + '|' + row[1];
        if (seen.has(key)) return;
        seen.add(key); unique.push(row);
      });
      if (!unique.length) return;
      const h = el('div', 'sh');
      h.textContent = title + ' · ' + unique.length + ' 个';
      catHost.append(h, pathTable(unique, ver, st.pack));
    };

    const finishCategories = rows => {
      catLoading.remove();
      const all = rows && rows.length ? rows.slice() : jsons.slice();
      if (rows && rows.length && ip && ip.files && ip.files.length) {
        const have = new Set(all.map(x => x[1]));
        pathsFor(ip.files[st.chip], ip.ver).forEach(row => {
          if (!have.has(row[1])) all.push(row);
        });
      }
      const isParent = x => x[0] === '父模型';
      const isTexture = x => /贴图|盔甲纹饰/.test(x[0]) || /\/textures\//.test(x[1]);
      const isDefinition = x => /^(物品定义|语言条目)$/.test(x[0]) || /\/lang\//.test(x[1]) || /\/items\//.test(x[1]);
      const isModel = x => /模型|外形|blockstate/i.test(x[0]) || /\/models\//.test(x[1]) || /\/blockstates\//.test(x[1]);

      const parentRows = all.filter(isParent);
      const textureRows = all.filter(x => !isParent(x) && isTexture(x));
      const modelRows = all.filter(x => !isParent(x) && !isTexture(x) && isModel(x));
      const definitionRows = all.filter(x => !isParent(x) && !isTexture(x) && !isModel(x) && isDefinition(x));
      const otherRows = all.filter(x => !isParent(x) && !isTexture(x) && !isModel(x) && !isDefinition(x));

      if (ip && ip.files && ip.files.length) {
        const th = el('div', 'sh');
        th.textContent = '贴图相关 · 1 个';
        texRowBox = el('div');
        texRowBox.appendChild(pathTable(pathsFor(ip.files[st.chip], ip.ver), ip.ver, st.pack));
        catHost.append(th, texRowBox);
      } else {
        addCategory('贴图相关', textureRows);
      }
      addCategory('模型相关', modelRows);
      addCategory('物品定义与语言', definitionRows);
      addCategory('父模型', parentRows);

      if (!textureRows.length && !modelRows.length && !definitionRows.length && !parentRows.length) {
        const p = el('div', 'pnote');
        p.textContent = '没有找到可列出的相关文件；这个版本可能没有安装 client jar。';
        catHost.appendChild(p);
      }
    };

    if (NATIVE && window.mcapi.readJarJson) {
      collectRelated(ver, it.id).then(res => {
        if (!catHost.isConnected) return;
        finishCategories(res && res.rows ? res.rows : []);
      }).catch(() => { if (catHost.isConnected) finishCategories([]); });
    } else {
      finishCategories([]);
    }

    if (NATIVE && window.mcapi.overrides) detailEl.appendChild(overridesSection(r));

    detailEl.appendChild(renderCompare(it));
  }

  function badgeOf(rr, prev) {
    if (!hasAsset(rr)) return '未实装';
    if (!prev) return '本表最早';
    if (!hasAsset(prev)) return '开始有资源';
    if (rr[0] > prev[1] + 1) return '重新出现';
    if (rr[7].join('|') !== prev[7].join('|') || (rr[8] || []).join('|') !== (prev[8] || []).join('|')) return '贴图改版';
    if (JSON.stringify(rr[6]) !== JSON.stringify(prev[6]) || rr[4] !== prev[4] || rr[5] !== prev[5]) return '模型改版';
    if (rr[2] !== prev[2] || rr[3] !== prev[3]) return '译名更新';
    return '未变';
  }

  function renderCompare(it) {
    const frag = document.createDocumentFragment();
    const sh = el('div', 'sh');
    sh.textContent = '各版本对照 · ' + VERS[0].v + ' → ' + VERS[VERS.length - 1].v;
    frag.appendChild(sh);

    it.ranges.forEach((rr, idx) => {
      const prev = it.ranges[idx - 1];
      const row = el('div', 'cmrow' + (rr[0] <= vi && vi <= rr[1] ? ' cur' : ''));
      const vl = el('span', 'cmv');
      if (hasAsset(rr) && rr[7] && rr[7].length) {
        const im = el('img', 'cmthumb');
        im.src = texSrcVer(rr[7][0], VERS[rr[0]].v);
        im.alt = '';
        im.loading = 'lazy';
        vl.appendChild(im);
      }
      const vt = el('span');
      vt.textContent = verText(rr);
      vl.appendChild(vt);
      const bd = el('span', 'badge');
      bd.dataset.b = badgeOf(rr, prev);
      bd.textContent = bd.dataset.b;
      const n = el('span', 'cmn');
      n.textContent = hasAsset(rr) ? (rr[7].length ? rr[7].length + ' 张' : '无贴图') : '未收录';

      const files = el('div', 'cmfiles');
      if (hasAsset(rr) && rr[7].length) {
        rr[7].slice(0, 3).forEach(f => {
          const c = el('span', 'cmfile');
          c.textContent = base(f);
          c.title = f;
          c.addEventListener('click', e => { e.stopPropagation(); copy(f); });
          files.appendChild(c);
        });
        if (rr[7].length > 3) {
          const m = el('span', 'cmfile more');
          m.textContent = '+' + (rr[7].length - 3);
          files.appendChild(m);
        }
      }

      row.append(vl, bd, n);
      if (files.childNodes.length) row.appendChild(files);
      row.addEventListener('click', () => {
        if (rr[0] !== vi) {
          if (!hasAsset(rr) && !st.ghost) { st.ghost = true; ghostEl.checked = true; }
          setVersion(rr[0]);
        }
      });
      frag.appendChild(row);
    });

    if (it.ranges[0][0] > 0 || it.ranges[it.ranges.length - 1][1] < VERS.length - 1) {
      const gaps = [];
      let at = 0;
      for (const rr of it.ranges) {
        if (rr[0] > at) gaps.push(VERS[at].v + ' – ' + VERS[rr[0] - 1].v);
        at = rr[1] + 1;
      }
      if (at < VERS.length) gaps.push(VERS[at].v + ' – ' + VERS[VERS.length - 1].v);
      const miss = el('div', 'nofile');
      const b = el('b'); b.textContent = '这些版本没有该条目：'; miss.appendChild(b);
      const p = el('p'); p.textContent = gaps.join('、'); miss.appendChild(p);
      frag.appendChild(miss);
    }
    return frag;
  }

  /* ---------------- 交互 ---------------- */
  function setVersion(k) {
    const keepKey = st.view[st.cur] ? st.view[st.cur].it.id + '|' + st.view[st.cur].it.type : '';
    warmToken++;
    cacheToken++;
    ICON_CACHE.ver = '';
    ICON_CACHE.ready = false;
    ICON_CACHE.ids = new Set();
    if (window.MCIso && MCIso.reset) MCIso.reset();
    vi = clamp(k, 0, VERS.length - 1);
    MOBS = [];
    verSel.value = String(vi);
    MDL_MAP.clear(); mdlVer = ''; mdlPending = null;
    ensureModelMap(VERS[vi].v).then(() => {
      if ((st.model || st.nomodel) && VERS[vi].v === mdlVer) { renderGrid(); renderDetail(st.view[st.cur] || null); }
    });
    refreshGaps();
    fmtEl.textContent = VERS[vi].fmt ? '资源包格式 ' + VERS[vi].fmt : '';
    st.chip = 0;
    st.view = buildView();
    let idx = 0;
    if (keepKey) {
      const found = st.view.findIndex(x => x.it.id + '|' + x.it.type === keepKey);
      if (found >= 0) idx = found;
    }
    st.cur = idx;
    st.page = Math.floor(idx / PER);
    animateSwap = true;
    renderTabs();
    renderGrid();
    renderDetail(st.view[st.cur] || null);
    startSource();
    saveState();
    loadMobs();
    loadArmor();
    loadGui();
    fillPacks().then(() => { if (st.view[st.cur]) renderDetail(st.view[st.cur]); }).catch(() => { });
    updatePanorama();
  }

  /* ---------- 游戏标题画面全景背景：从当前版本 jar 里读 panorama_0..3 ---------- */
  let panoVer = '', panoToken = 0;
  function updatePanorama() {
    const box = document.getElementById('pano');
    const strip = document.getElementById('panoStrip');
    if (!box || !strip) return;
    const ver = (VERS[vi] && VERS[vi].v) || '';
    if (!NATIVE || !ver || ver === panoVer) return;
    panoVer = ver;
    const token = ++panoToken;
    const urls = [0, 1, 2, 3].map(i => texSrcVer('textures/gui/title/background/panorama_' + i + '.png', ver));
    let done = 0, ok = true;
    const finish = () => {
      if (token !== panoToken) return;
      if (!ok) { box.classList.remove('on'); strip.innerHTML = ''; return; }
      strip.innerHTML = '';
      for (let n = 0; n < 8; n++) {
        const d = document.createElement('div');
        d.className = 'pano-tile';
        d.style.backgroundImage = 'url("' + urls[n % 4] + '")';
        strip.appendChild(d);
      }
      box.classList.add('on');
    };
    const probe = i => {
      const im = new Image();
      im.onload = () => {
        if (im.naturalWidth < 8 || im.naturalHeight < 8) ok = false;   // 1×1 占位图视为该版本没有全景
        if (++done === 4) finish();
      };
      im.onerror = () => { ok = false; if (++done === 4) finish(); };
      im.src = urls[i];
    };
    [0, 1, 2, 3].forEach(probe);
  }

  let timer = 0;
  qEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      st.q = qEl.value;
      st.cur = 0; st.page = 0;
      animateSwap = true;
      renderGrid();
      renderDetail(st.view[0] || null);
      saveState();
    }, 70);
  });

  onlyEl.addEventListener('change', () => { st.only = onlyEl.checked; st.cur = 0; st.page = 0; animateSwap = true; renderGrid(); renderDetail(st.view[0] || null); });
  ghostEl.addEventListener('change', () => { st.ghost = ghostEl.checked; st.cur = 0; st.page = 0; animateSwap = true; renderGrid(); renderDetail(st.view[0] || null); });
  verSel.addEventListener('change', () => setVersion(parseInt(verSel.value, 10) || 0));

  /* ---- 筛选：有模型 / 无模型 / 跨版本差异 ---- */
  const applyQuick = () => {
    st.cur = 0; st.page = 0; animateSwap = true;
    renderGrid(); renderDetail(st.view[0] || null);
    warmIcons();
    saveState();
  };
  modelEl.addEventListener('change', () => { st.model = modelEl.checked; if (st.model) { st.nomodel = false; nomodelEl.checked = false; } applyQuick(); });
  nomodelEl.addEventListener('change', () => { st.nomodel = nomodelEl.checked; if (st.nomodel) { st.model = false; modelEl.checked = false; } applyQuick(); });
  diffEl.addEventListener('change', () => { st.diff = diffEl.checked; applyQuick(); });

  function saveState() {
    LS.set('last', { q: st.q, cat: st.cat, only: st.only, ghost: st.ghost, vi, pack: st.pack, model: st.model, nomodel: st.nomodel, diff: st.diff });
  }

  /* ---- 资源包下拉：套用本机资源包，在详情里看覆盖后的图标 ---- */
  async function fillPacks(fresh) {
    if (!NATIVE || !window.mcapi.packList) return [];
    const token = ++packFillToken;
    const fmt = VERS[vi].fmt;
    const ver = VERS[vi].v;
    try {
      const r = await window.mcapi.packList(fmt, ver, !!fresh);
      if (token !== packFillToken) return [];
      const packs = (r && r.packs) || [];
      while (packSel.options.length > 1) packSel.remove(1);
      packSel.disabled = false;
      if (!packs.length) {
        packSel.value = '';
        packSel.disabled = true;
        packSel.title = '这个版本没有找到兼容的资源包';
        st.pack = null;
        return [];
      }
      for (const p of packs) {
        const o = document.createElement('option');
        o.value = p.kind + '|' + p.path;
        o.textContent = p.label || base(p.path);
        o.dataset.kind = p.kind;
        o.dataset.path = p.path;
        packSel.appendChild(o);
      }
      const cur = st.pack ? st.pack.path : '';
      let matched = false;
      if (cur) {
        for (const o of packSel.options) {
          if (o.dataset.path === cur) { packSel.value = o.value; matched = true; break; }
        }
      }
      if (!matched) { packSel.value = ''; st.pack = null; }
      packSel.title = '选一个资源包，物品图标右边会显示这个包覆盖后的样子';
      return packs;
    } catch (e) { if (token === packFillToken) packSel.disabled = true; return []; }
  }
  packSel.addEventListener('change', () => {
    const o = packSel.selectedOptions && packSel.selectedOptions[0];
    st.pack = (o && o.value) ? { kind: o.dataset.kind, path: o.dataset.path, label: o.textContent } : null;
    watchCurrentPack();
    renderDetail(st.view[st.cur] || null);
    saveState();
    loadMobs();
    loadArmor();
    loadGui();
  });

  /* ---- 自动刷新：焦点/可见 + 当前材质包监听，只刷当前视图 ---- */
  let autoRefreshTimer = 0;
  let watchKey = '';
  async function watchCurrentPack() {
    if (!NATIVE || !window.mcapi || !window.mcapi.watchPack) return;
    const key = st.pack ? (st.pack.kind + '|' + st.pack.path) : '';
    if (key === watchKey) return;
    watchKey = key;
    try { await window.mcapi.unwatchPack(); } catch (e) { }
    if (st.pack) {
      try { await window.mcapi.watchPack({ path: st.pack.path, kind: st.pack.kind }); } catch (e) { }
    }
  }
  function scheduleAutoRefresh(ms) {
    if (!NATIVE) return;
    clearTimeout(autoRefreshTimer);
    autoRefreshTimer = setTimeout(() => { autoRefreshNow(); }, ms || 500);
  }
  async function autoRefreshNow() {
    if (prepBusy) { scheduleAutoRefresh(900); return; }
    try {
      PACK_BUST = Date.now();
      if (st.cat === 'mobs') await loadMobs();
      else if (st.cat === 'armor') await loadArmor();
      else if (st.cat === 'gui') await loadGui();
      else buildView();
      renderGrid();
      renderDetail(st.view[st.cur] || null);
    } catch (e) { }
  }
  window.addEventListener('focus', () => scheduleAutoRefresh(250));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleAutoRefresh(250);
  });
  if (window.mcapi && window.mcapi.onPackChanged) {
    window.mcapi.onPackChanged(() => scheduleAutoRefresh(500));
  }

  async function refreshAll() {
    if (!NATIVE) { toast('仅桌面版支持刷新'); return; }
    if (btnRefresh.disabled) return;
    btnRefresh.disabled = true;
    try {
      PACK_BUST = Date.now();
      if (window.mcapi.refreshPacks) await window.mcapi.refreshPacks();
      await fillPacks(true);
      if (st.cat === 'mobs') await loadMobs();
      else if (st.cat === 'armor') await loadArmor();
      else if (st.cat === 'gui') await loadGui();
      renderGrid();
      renderDetail(st.view[st.cur] || null);
      toast('已刷新资源包列表和文件缓存');
    } catch (e) {
      toast('刷新失败：' + String((e && e.message) || e));
    } finally {
      btnRefresh.disabled = false;
    }
  }
  btnRefresh.addEventListener('click', refreshAll);

  fillPacks();
  watchCurrentPack();

  /* ---- 补全图标：用本机 jar 重新生成当前版本，全部本地完成 ---- */
  btnIcons.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi || !window.mcapi.clearIconCache) { toast('仅桌面版支持'); return; }
    if (btnIcons.disabled) return;
    const ver = VERS[vi].v;
    btnIcons.disabled = true;
    btnIcons.textContent = '生成中…';
    setExtract(true, '正在用本机 ' + ver + ' 的 jar 重新生成图标…', 0, true);
    try {
      await window.mcapi.clearIconCache(ver);
      ICON_CACHE.ver = ''; ICON_CACHE.ready = false; ICON_CACHE.ids = new Set();
      cacheToken++;
      await ensureIconCache(ver);
      renderGrid();
      renderDetail(st.view[st.cur] || null);
      toast('已用本机 ' + ver + ' 的 jar 重新生成图标');
    } catch (e) {
      toast('生成失败：' + String((e && e.message) || e));
    }
    setExtract(false);
    btnIcons.disabled = false;
    btnIcons.textContent = '补全图标';
  });
  /* ---- 设置：图标来源 / 离线 / 外部编辑器 / 更新源 ---- */
  async function openSettingsDialog() {
    if (!NATIVE || !window.mcapi || !window.mcapi.settingsGet) { toast('仅桌面版支持'); return; }
    let s = {};
    try { s = (await window.mcapi.settingsGet()) || {}; } catch (e) { }
    const wrap = el('div', 'setgrid');
    const row = (label, node) => { const r = el('div', 'setrow'); const l = el('div', 'setlabel'); l.textContent = label; r.append(l, node); return r; };

    const iconSel = el('select', 'cmpsel');
    [['auto', '自动：网站图标优先，缺了用本机 jar'], ['site', '只用网站图标（红河素材站）'], ['jar', '只用本机 jar 生成']]
      .forEach(([v, t]) => { const o = el('option'); o.value = v; o.textContent = t; o.selected = (s.iconPrefer || 'auto') === v; iconSel.appendChild(o); });

    const offlineBox = el('input'); offlineBox.type = 'checkbox'; offlineBox.checked = !!s.offline;
    const offlineLabel = el('label', 'setcheck'); offlineLabel.append(offlineBox, document.createTextNode(' 离线模式：不访问任何外部网站（同时跳过更新检查）'));

    const edInput = el('input', 'packinput'); edInput.value = s.externalEditor || ''; edInput.placeholder = '留空 = 自动查找 Photoshop';
    const btnPickEd = el('button', 'btn mini'); btnPickEd.textContent = '选择…';
    const btnClearEd = el('button', 'btn mini quiet'); btnClearEd.textContent = '清空';
    const edWrap = el('div', 'setline'); edWrap.append(edInput, btnPickEd, btnClearEd);

    const feedInput = el('input', 'packinput'); feedInput.value = s.updateFeed || ''; feedInput.placeholder = '留空 = 内置更新地址';
    const chk = el('input'); chk.type = 'checkbox'; chk.checked = s.checkUpdates !== false;
    const chkLabel = el('label', 'setcheck'); chkLabel.append(chk, document.createTextNode(' 启动时检查更新'));

    const dataLine = el('div', 'setline');
    const btnData = el('button', 'btn mini'); btnData.textContent = '打开数据目录';
    const btnDiagExp = el('button', 'btn mini quiet'); btnDiagExp.textContent = '导出诊断';
    dataLine.append(btnData, btnDiagExp);

    const save = el('button', 'btn'); save.textContent = '保存';
    const cancel = el('button', 'btn quiet'); cancel.textContent = '取消';
    const btns = el('div', 'packbtns'); btns.append(save, cancel);

    wrap.append(row('图标来源', iconSel), row('', offlineLabel), row('外部编辑器', edWrap), row('更新源', feedInput), row('', chkLabel), row('数据', dataLine));
    const h = el('h2', 'diagh'); h.textContent = '设置';
    const box = el('div', 'diagbox'); box.append(h, wrap, btns);
    openModal([box]);
    cancel.addEventListener('click', closeModal);
    btnPickEd.addEventListener('click', async () => {
      try { const r = await window.mcapi.pickExternalEditor(); if (r && r.ok) edInput.value = r.path; } catch (e) { }
    });
    btnClearEd.addEventListener('click', () => { edInput.value = ''; });
    btnData.addEventListener('click', () => { if (s.dataDir) window.mcapi.openPath(s.dataDir); });
    btnDiagExp.addEventListener('click', async () => {
      try { const r = await window.mcapi.diagExport(); toast(r && r.ok ? '诊断文件已导出：' + r.path : '导出失败'); } catch (e) { toast('导出失败'); }
    });
    save.addEventListener('click', async () => {
      if (save.disabled) return;
      save.disabled = true;
      const patch = {
        iconPrefer: iconSel.value,
        offline: !!offlineBox.checked,
        checkUpdates: !!chk.checked,
        externalEditor: edInput.value.trim(),
        updateFeed: feedInput.value.trim()
      };
      try {
        const r = await window.mcapi.settingsSet(patch);
        if (!r || !r.ok) { toast('保存失败：' + ((r && r.reason) || '未知错误')); save.disabled = false; return; }
        SETTINGS = Object.assign({}, SETTINGS, patch);
        ICON_PREF = patch.iconPrefer;
        ICON_CACHE.ver = ''; ICON_CACHE.ready = false; ICON_CACHE.ids = new Set(); cacheToken++;
        closeModal();
        toast('设置已保存');
        await startSource();
      } catch (e) { toast('保存失败：' + String((e && e.message) || e)); save.disabled = false; }
    });
  }
  btnSettings.addEventListener('click', openSettingsDialog);

  /* ---- 检查更新 ---- */
  let UPDATE_LATEST = null;
  function checkUpdatesOnBoot() {
    if (!NATIVE || !SETTINGS || SETTINGS.offline || SETTINGS.checkUpdates === false) return;
    if (!window.mcapi || !window.mcapi.updateCheck) return;
    (async () => {
      try {
        const r = await window.mcapi.updateCheck({});
        if (r && r.ok && r.newer) {
          UPDATE_LATEST = r;
          btnUpdate.hidden = false;
          btnUpdate.textContent = '新版本 ' + r.latest;
          toast('发现新版本 ' + r.latest + '，点右上角「新版本」查看');
        }
      } catch (e) { }
    })();
  }
  btnUpdate.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi) { toast('仅桌面版支持'); return; }
    btnUpdate.disabled = true;
    let r = UPDATE_LATEST;
    if (!r) { try { r = await window.mcapi.updateCheck({}); } catch (e) { } }
    btnUpdate.disabled = false;
    if (!r || !r.ok) { toast('检查更新失败：' + ((r && r.reason) || '网络不可用')); return; }
    if (!r.newer) { toast('已经是最新版本 ' + r.current); return; }
    UPDATE_LATEST = r;
    const h = el('h2', 'diagh'); h.textContent = '发现新版本 ' + r.latest;
    const cur = el('p', 'diagrow');
    const b = el('b'); b.textContent = '当前版本';
    const sp = el('span'); sp.textContent = r.current;
    cur.append(b, sp);
    const notes = el('pre', 'updnotes'); notes.textContent = String(r.notes || '（没有更新说明）');
    const prog = el('div', 'packprog');
    const go = el('button', 'btn'); go.textContent = '下载并安装';
    const cancel = el('button', 'btn quiet'); cancel.textContent = '以后再说';
    const btns = el('div', 'packbtns'); btns.append(go, cancel);
    const box = el('div', 'diagbox'); box.append(h, cur, notes, prog, btns);
    openModal([box]);
    cancel.addEventListener('click', closeModal);
    go.addEventListener('click', async () => {
      if (go.disabled) return;
      go.disabled = true; cancel.disabled = true;
      prog.textContent = '正在下载更新…';
      try {
        const d = await window.mcapi.updateDownload();
        if (!d || !d.ok) { prog.textContent = '下载失败：' + ((d && d.reason) || '网络不可用'); go.disabled = false; cancel.disabled = false; return; }
        prog.textContent = '下载完成（' + Math.round((d.size || 0) / 1048576) + ' MB），即将退出并启动安装程序…';
        setTimeout(async () => { try { await window.mcapi.updateRun(); } catch (e) { } }, 700);
      } catch (e) { prog.textContent = '下载失败：' + String((e && e.message) || e); go.disabled = false; cancel.disabled = false; }
    });
  });

  /* ---- 诊断页：给人看的说明，而不是一串 JSON ---- */
  const fmtSize = n => {
    n = Number(n) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
    return n + ' B';
  };
  function diagSection(title, rows, hint) {
    const s = el('div', 'diagsec');
    const h = el('h4'); h.textContent = title; s.appendChild(h);
    for (const [k, v] of rows) {
      const r = el('div', 'diagrow');
      const b = el('b'); b.textContent = k;
      const sp = el('span'); sp.textContent = v;
      r.append(b, sp); s.appendChild(r);
    }
    if (hint) { const p = el('p', 'diaghint'); p.textContent = hint; s.appendChild(p); }
    return s;
  }
  function renderDiag(d) {
    const out = [];
    const a = d.app || {}, g = d.game || {}, ic = d.icons || {}, pk = d.packs || {};
    out.push(diagSection('基本信息', [
      ['软件版本', a.version || ''],
      ['数据目录', a.userData || ''],
      ['便携模式', a.portable ? '是（数据写在 exe 同级的 userdata 里）' : '否（数据写到 %APPDATA%\\PackViewer）']
    ]));
    const jars = (g.jars || []).map(j => j.ver + '  ' + fmtSize(j.size)).join('\n');
    const gameDirs = Array.isArray(g.dirs) && g.dirs.length ? g.dirs : (g.dir ? [g.dir] : []);
    out.push(diagSection('游戏与 client jar', [
      ['游戏目录', gameDirs.join('\n') || '还没找到（点「扫描所有游戏版本」重新搜索）'],
      ['识别到的版本', String(g.versions || 0) + ' 个'],
      ['最大的几个 jar', jars || '（没有找到 client jar）']
    ], '软件会合并这里所有游戏目录的版本；点「扫描所有游戏版本」可重新搜索本机。'));
    const ex = g.extract || {};
    out.push(diagSection('解包缓存', [
      ['目录', g.extractRoot || ''],
      ['已解出', String(ex.files || 0) + ' 个文件'],
      ['占用空间', fmtSize(ex.bytes)]
    ], '点「文件位置」时优先用这里已经解出来的文件；清空后下次点会重新解压。'));
    const rows = (ic.list || []).map(x => x.ver + '  ' + x.count + ' 张');
    out.push(diagSection('图标缓存', [
      ['目录', ic.root || ''],
      ['已缓存版本', rows.join('\n') || '（还没有缓存）']
    ], '这些是界面格子里用的小图标，和 jar 里的原始贴图是两套东西。'));
    out.push(diagSection('资源包索引', [
      ['发现资源包', String(pk.count || 0) + ' 个'],
      ['已建立索引', String(pk.indexed || 0) + ' 个']
    ], pk.count ? '资源包下拉里能选的包来自游戏目录的 resourcepacks 和 versions/*/resourcepacks。' : '一个都没找到：检查游戏目录下的 resourcepacks 或 versions/<版本>/resourcepacks。'));
    return out;
  }
  btnDiag.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi.diag) { toast('仅桌面版支持'); return; }
    const h3 = el('h3'); h3.textContent = '诊断';
    const box = el('div', 'diagbox'); box.textContent = '正在统计…';
    const bar = el('div', 'diagbtns');
    const reload = async () => {
      try { box.replaceChildren(...renderDiag(await window.mcapi.diag())); }
      catch (e) { box.textContent = '统计失败：' + ((e && e.message) || e); }
    };
    const mk = (label, fn) => { const b = el('button', 'btn mini'); b.textContent = label; b.addEventListener('click', fn); return b; };
    bar.append(
      mk('打开数据目录', () => window.mcapi.openDir('user')),
      mk('打开游戏目录', () => window.mcapi.openDir('game')),
      mk('打开解包目录', () => window.mcapi.openDir('extract')),
      mk('清空图标缓存', async () => { if (confirm('清空图标缓存？下次启动会自动重新生成。')) { await window.mcapi.clearCache('icons'); toast('图标缓存已清空'); reload(); } }),
      mk('清空解包缓存', async () => { if (confirm('清空解包缓存？下次点「文件位置」会重新解压。')) { await window.mcapi.clearCache('extract'); toast('解包缓存已清空'); reload(); } })
    );
    openModal([h3, box, bar]);
    await reload();
  });

  btnBlockbench.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi.openUrl) { window.open('https://blockbench.net/', '_blank'); return; }
    const r = await window.mcapi.openUrl('https://blockbench.net/');
    if (r && r.ok) toast('已在浏览器打开 Blockbench 官网');
    else toast('打开失败：' + ((r && r.reason) || '未知原因'));
  });
  if (btnInstallPack) btnInstallPack.addEventListener('click', () => openInstallPackDialog());
  if (btnPack) btnPack.addEventListener('click', () => {
    if (!NATIVE || !window.mcapi.packResource) { toast('仅桌面版支持打包材质包'); return; }
    openPackDialog();
  });
  if (btnNewPack) btnNewPack.addEventListener('click', () => {
    if (!NATIVE || !window.mcapi.createPack) { toast('仅桌面版支持新建材质包'); return; }
    openNewPackDialog();
  });
  if (btnOther) btnOther.addEventListener('click', () => {
    const box = el('div', 'otherbox');
    const h = el('h3'); h.textContent = '其他功能';
    const hint = el('p', 'otherhint');
    hint.textContent = '原来散落在版本、预览和目录旁边的工具都收在这里了。';
    const groups = [
      ['版本 jar', [btnJar, btnUnzip, btnJarDir]],
      ['游戏目录', [btnGameDir, btnScanGames]],
      ['目录 / 资源包', [btnIconDir, btnExtractDir, btnPackDir]],
      ['其他', [btnIcons, btnDiag]]
    ];
    box.append(h, hint);
    for (const [title, list] of groups) {
      const g = el('div', 'othergroup');
      const t = el('h4'); t.textContent = title;
      const grid = el('div', 'othergrid');
      for (const src of list) {
        if (!src) continue;
        const b = el('button', 'btn otheritem');
        b.type = 'button';
        b.textContent = src.textContent;
        b.title = src.title || '';
        b.addEventListener('click', () => { closeModal(); src.click(); });
        grid.appendChild(b);
      }
      g.append(t, grid);
      box.appendChild(g);
    }
    const helpGroup = el('div', 'othergroup');
    const helpTitle = el('h4'); helpTitle.textContent = '帮助';
    const helpGrid = el('div', 'othergrid');
    const helpBtn = el('button', 'btn otheritem');
    helpBtn.type = 'button'; helpBtn.textContent = '新手教程';
    helpBtn.addEventListener('click', () => { closeModal(); showTutorial(true); });
    helpGrid.appendChild(helpBtn);
    helpGroup.append(helpTitle, helpGrid);
    box.appendChild(helpGroup);
    openModal([box]);
  });

  /* ---- 一键打开目录 ---- */
  const openDir = async kind => {
    if (!NATIVE || !window.mcapi.openDir) { toast('仅桌面版支持'); return; }
    try {
      const r = await window.mcapi.openDir(kind);
      if (r && r.ok) { dirnote.textContent = '已打开：' + r.path; toast('已打开目录'); }
      else {
        const why = ({ 'no-game': '还没选择游戏目录，先点「定位对应版本 jar」选一次',
          'game-missing': '游戏目录不存在：' + ((r && r.path) || ''),
          'no-packs': '没找到资源包目录（游戏目录下 resourcepacks / versions/*/resourcepacks 都为空）' })[(r && r.reason) || ''] || (r && r.reason) || '未知错误';
        dirnote.textContent = '打开失败：' + why; toast(why);
      }
    } catch (e) { toast('打开失败'); }
  };
  btnGameDir.addEventListener('click', () => openDir('game'));
  btnScanGames.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi.scanGames) { toast('仅桌面版支持'); return; }
    if (btnScanGames.disabled) return;
    btnScanGames.disabled = true;
    btnScanGames.textContent = '正在扫描…';
    dirnote.textContent = '正在扫描所有游戏版本…';
    try {
      const r = await window.mcapi.scanGames();
      if (!r || !r.ok) throw new Error((r && r.reason) || '扫描失败');
      INSTALLED = new Set(r.versions || []);
      await fillPacks();
      const n = (r.dirs || []).length;
      const m = (r.versions || []).length;
      dirnote.textContent = '扫描完成：' + n + ' 个游戏目录，' + m + ' 个版本' + (r.added ? '（新增 ' + r.added + ' 个目录）' : '');
      toast('扫描完成：' + n + ' 个游戏目录，' + m + ' 个版本');
    } catch (e) {
      dirnote.textContent = '扫描失败：' + ((e && e.message) || e);
      toast('扫描失败');
    } finally {
      btnScanGames.disabled = false;
      btnScanGames.textContent = '扫描所有游戏版本';
    }
  });
  btnIconDir.addEventListener('click', () => openDir('icons'));
  btnExtractDir.addEventListener('click', () => openDir('extract'));
  btnPackDir.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi) { toast('仅桌面版支持'); return; }
    if (!st.pack) { openDir('packs'); return; }
    try {
      const r = await window.mcapi.openPackLocation(st.pack.path, st.pack.kind);
      if (r && r.ok) {
        dirnote.textContent = '已打开：' + r.path;
        toast(r.kind === 'archive' ? '已在资源管理器定位资源包' : '已打开资源包目录');
      } else {
        dirnote.textContent = '打开失败：' + ((r && r.reason) || '未知原因');
        toast('打开失败');
      }
    } catch (e) { toast('打开失败'); }
  });

  /* ---- 搜索历史 ---- */
  function pushHist(q) {
    const v = String(q || '').trim();
    if (!v) return;
    st.hist = [v].concat((st.hist || []).filter(x => x !== v)).slice(0, 30);
    LS.set('hist', st.hist);
    fillHist();
  }
  function fillHist() {
    qhistEl.replaceChildren(...(st.hist || []).map(h => { const o = document.createElement('option'); o.value = h; return o; }));
  }
  fillHist();
  qEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { pushHist(qEl.value); }
  });

  document.addEventListener('keydown', e => {
    if (!modalEl.hidden) { if (e.key === 'Escape') closeModal(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) { e.preventDefault(); window.mcapi.setZoom((st.zoom || 1) + 0.1); st.zoom = (st.zoom || 1) + 0.1; return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '-') { e.preventDefault(); window.mcapi.setZoom((st.zoom || 1) - 0.1); st.zoom = (st.zoom || 1) - 0.1; return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '0') { e.preventDefault(); window.mcapi.setZoom(1); st.zoom = 1; return; }
  });

  btnJar.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi || !window.mcapi.locateJar) { toast('仅桌面版支持'); return; }
    try {
      const r = await window.mcapi.locateJar(VERS[vi].v);
      if (r && r.ok) { jarnote.textContent = '已定位：' + r.jar.split(/[\\/]/).pop(); toast('已在资源管理器定位 jar'); }
      else if (r && r.reason === 'cancelled') { jarnote.textContent = '已取消'; toast('已取消'); }
      else { jarnote.textContent = '未找到 jar'; toast('找不到这个版本的 jar'); }
    } catch (e) { jarnote.textContent = '定位失败'; toast('定位失败'); }
  });

  btnUnzip.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi || !window.mcapi.extractJar) { toast('仅桌面版支持'); return; }
    if (btnUnzip.disabled) return;
    const ver = VERS[vi].v;
    btnUnzip.disabled = true;
    jarnote.textContent = '正在解压…';
    setExtract(true, '正在解压 ' + ver + ' 的 jar…', 0, true);
    try {
      const r = await window.mcapi.extractJar(ver);
      if (r && r.ok) {
        jarnote.textContent = '完成（' + (r.tool === '7z' ? '7-Zip' : '内置') + '）';
        setExtract(true, (r.tool === '7z' ? '7-Zip' : '内置') + ' 解压完成，已打开目录', 100);
        toast((r.tool === '7z' ? '已用 7-Zip 解压' : '已用内置解压') + '：' + r.out);
      } else if (r && r.reason === 'cancelled') {
        jarnote.textContent = '已取消';
        setExtract(false);
        toast('已取消');
      } else {
        jarnote.textContent = '解压失败';
        setExtract(true, '解压失败：' + ((r && r.reason) || '未知错误'), 100);
      }
    } catch (e) {
      jarnote.textContent = '解压失败';
      setExtract(true, '解压失败', 100);
    }
    setTimeout(() => { extractFill.classList.remove('indet'); btnUnzip.disabled = false; }, 2000);
    setTimeout(() => setExtract(false), 2600);
  });

  btnJarDir.addEventListener('click', async () => {
    if (!NATIVE || !window.mcapi || !window.mcapi.openJarDir) { toast('仅桌面版支持'); return; }
    try {
      const r = await window.mcapi.openJarDir(VERS[vi].v);
      if (r && r.ok) { jarnote.textContent = '已打开解压文件夹'; toast('已打开解压文件夹'); }
      else if (r && r.reason === 'cancelled') { jarnote.textContent = '已取消'; toast('已取消'); }
      else { jarnote.textContent = r && r.reason === 'not-extracted' ? '还没有解压，请先点自动解压 jar' : '打开失败'; toast('解压文件夹不存在或打开失败'); }
    } catch (e) { jarnote.textContent = '打开失败'; toast('打开失败'); }
  });

  gridEl.addEventListener('mouseleave', hideTip);
  window.addEventListener('blur', hideTip);

  gridEl.addEventListener('wheel', e => {
    if (!pageCount || pageCount() < 2) return;
    e.preventDefault();
    goPage(st.page + (e.deltaY > 0 ? 1 : -1));
  }, { passive: false });

  /* 滚动条拖动 */
  let dragging = false;
  thumbEl.addEventListener('mousedown', e => {
    dragging = true;
    e.preventDefault();
    const move = ev => {
      if (!dragging) return;
      const r = trackEl.getBoundingClientRect();
      const h = thumbEl.offsetHeight;
      const ratio = clamp((ev.clientY - r.top - h / 2) / Math.max(1, r.height - h), 0, 1);
      const p = Math.round(ratio * (pageCount() - 1));
      if (p !== st.page) goPage(p);
    };
    const up = () => { dragging = false; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); thumbEl.style.cursor = 'grab'; };
    thumbEl.style.cursor = 'grabbing';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  trackEl.addEventListener('click', e => {
    if (e.target === thumbEl) return;
    const r = trackEl.getBoundingClientRect();
    const ratio = clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1);
    goPage(Math.round(ratio * (pageCount() - 1)));
  });

  document.addEventListener('keydown', e => {
    const typing = document.activeElement === qEl;
    if (e.key === '/' && !typing) { e.preventDefault(); qEl.focus(); qEl.select(); return; }
    if (e.key === 'Escape') {
      if (typing) { qEl.blur(); return; }
      if (qEl.value) { qEl.value = ''; st.q = ''; st.cur = 0; st.page = 0; animateSwap = true; renderGrid(); renderDetail(st.view[0] || null); }
      return;
    }
    if (typing) {
      if (e.key === 'Enter') { e.preventDefault(); qEl.blur(); }
      return;
    }
    if (!st.view.length) return;
    let idx = st.cur;
    if (e.key === 'ArrowRight') idx += 1;
    else if (e.key === 'ArrowLeft') idx -= 1;
    else if (e.key === 'ArrowDown') idx += COLS;
    else if (e.key === 'ArrowUp') idx -= COLS;
    else if (e.key === 'PageDown') idx += PER;
    else if (e.key === 'PageUp') idx -= PER;
    else if (e.key === 'Home') idx = 0;
    else if (e.key === 'End') idx = st.view.length - 1;
    else return;
    e.preventDefault();
    select(clamp(idx, 0, st.view.length - 1));
  });

  /* ---------------- 复制 / 提示 ---------------- */
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('show'), 1200);
  }

  function copy(text) {
    const fallback = () => {
      let ta = document.createElement('textarea');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      if (!ok) toast('复制失败，请手动选中');
      return ok;
    };
    const brief = text.length > 42 ? text.slice(0, 42) + '…' : text;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => toast('已复制：' + brief), () => { if (fallback()) toast('已复制：' + brief); });
    } else if (fallback()) {
      toast('已复制：' + brief);
    }
  }

  /* ---------------- Blockbench 安装状态 ---------------- */
  function setBlockbenchInstalled(found) {
    if (!bbLabelEl) return;
    bbLabelEl.classList.toggle('bb-missing', !found);
    bbLabelEl.innerHTML = found
      ? 'Blockbench'
      : '<span class="bbmiss">您还没有安装</span><span class="bbname">Blockbench</span>';
    bbLabelEl.title = found ? 'Blockbench' : '您还没有安装 Blockbench，点按钮打开官网';
  }

  async function refreshBlockbenchStatus() {
    if (!NATIVE || !window.mcapi.blockbenchStatus) return;
    let r = null;
    /* 启动扫描最多 5 秒；多等 2 秒，避免扫描还没结束就误报未安装 */
    for (let i = 0; i < 10; i++) {
      try { r = await window.mcapi.blockbenchStatus(); } catch (e) { break; }
      if (r && (r.scanned || r.found)) break;
      await new Promise(res => setTimeout(res, 700));
    }
    if (r) setBlockbenchInstalled(!!r.found);
  }

  /* ---------------- 新手教程：聚光灯式引导 ---------------- */
  function showTutorial(force) {
    if (!force && LS.get('tutorialSeen', false)) return;
    const secHead = (name) => {
      const hs = document.querySelectorAll('#detail .sh');
      for (const h of hs) { if (h.textContent.indexOf(name) === 0) return h; }
      return null;
    };
    const steps = [
      { sel: '#ver', t: '先选游戏版本', b: '左上角的下拉框决定当前查看哪个版本。不同版本的物品和模型可能不一样。' },
      { sel: '#q', t: '搜索，或者切换分类', b: '搜索框支持中文名、英文名、ID、贴图路径和模型路径；上面的分类按钮可以只看方块、物品、生物或穿戴装甲。' },
      { sel: () => secHead('贴图相关') || document.querySelector('#detail'), t: '贴图相关：游戏里实际用的贴图', b: '「贴图相关」列出这个物品在游戏里实际使用的贴图路径。你选中哪张预览图，下面就是哪张的路径；可以复制路径、替换贴图、导入 PS。' },
      { sel: () => secHead('模型相关') || document.querySelector('#detail'), t: '模型相关：方块状态和模型文件', b: '「模型相关」列出方块状态和模型文件。要改模型，点「导入 Blockbench」会把文件放进解包目录再打开。' },
      { sel: '#packSel', t: '原版和材质包，对照着看', b: '选中一个资源包后，详情会显示它替换后的贴图。原版详情也能临时选包预览替换效果。' },
      { sel: '#btnNewPack', t: '开始制作前，先新建自己的材质包', b: '点这个按钮，把当前版本的资源复制成一份可编辑的包。之后的贴图和模型替换，都写进这个包里。', e: '想开始制作，记得先新建一个自己的材质包哦' },
      { sel: '#btnPack', t: '改完就打包', b: '替换完成后，点这里把改过的文件打包成 zip，直接放进游戏的 resourcepacks 就能使用。' },
      { sel: '#btnBlockbench', t: '需要改模型，就用 Blockbench', b: 'Blockbench 负责模型和贴图。资源包预览里，模型旁边的「导入 Blockbench」会把文件放进解包目录再打开。' }
    ];
    let idx = 0;
    let target = null;
    const ov = el('div', 'tutspot-overlay');
    const hole = el('div', 'tutspot-hole');
    const tip = el('div', 'tutspot-tip');
    tip.innerHTML = `
      <div class="tutspot-head">
        <span class="tutspot-brand"><i></i>新手教程</span>
        <button type="button" class="tutspot-skip">跳过</button>
      </div>
      <div class="tutspot-body">
        <div class="tutspot-step"><b class="tutspot-num">01</b> <span>/ ${String(steps.length).padStart(2, '0')}</span></div>
        <h3 class="tutspot-title"></h3>
        <p class="tutspot-text"></p>
        <div class="tutspot-emph" hidden></div>
        <div class="tutspot-dots"></div>
      </div>
      <div class="tutspot-actions">
        <button type="button" class="tutspot-prev">上一步</button>
        <button type="button" class="tutspot-next">下一步</button>
      </div>`;
    ov.append(hole, tip);
    document.body.appendChild(ov);
    const title = tip.querySelector('.tutspot-title');
    const text = tip.querySelector('.tutspot-text');
    const emph = tip.querySelector('.tutspot-emph');
    const num = tip.querySelector('.tutspot-num');
    const dots = tip.querySelector('.tutspot-dots');
    const prev = tip.querySelector('.tutspot-prev');
    const next = tip.querySelector('.tutspot-next');
    const skip = tip.querySelector('.tutspot-skip');
    steps.forEach(() => dots.appendChild(el('i')));

    const place = () => {
      if (!target || !target.isConnected) return;
      const r = target.getBoundingClientRect();
      const pad = 8;
      hole.style.left = (r.left - pad) + 'px';
      hole.style.top = (r.top - pad) + 'px';
      hole.style.width = (r.width + pad * 2) + 'px';
      hole.style.height = (r.height + pad * 2) + 'px';
      const tw = tip.offsetWidth || 360;
      const th = tip.offsetHeight || 230;
      let left = r.right + 28;
      let side = 'right';
      if (left + tw > innerWidth - 12) {
        left = Math.max(12, r.left - tw - 28);
        side = 'left';
      }
      let top = r.top + r.height / 2 - th / 2;
      top = Math.max(12, Math.min(innerHeight - th - 12, top));
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
      tip.classList.toggle('tutspot-left', side === 'left');
      tip.classList.toggle('tutspot-right', side === 'right');
    };

    const finish = () => {
      LS.set('tutorialSeen', true);
      document.removeEventListener('click', guard, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      ov.classList.add('tutspot-out');
      setTimeout(() => ov.remove(), 180);
    };
    const guard = (e) => {
      if (!tip.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowRight' && idx < steps.length - 1) { idx++; render(); }
      else if (e.key === 'ArrowLeft' && idx > 0) { idx--; render(); }
    };
    const render = () => {
      const s = steps[idx];
      target = typeof s.sel === 'function' ? s.sel() : document.querySelector(s.sel);
      if (!target) { idx++; if (idx < steps.length) render(); else finish(); return; }
      try { target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); } catch (e) { }
      title.textContent = s.t;
      text.textContent = s.b;
      emph.textContent = s.e || '';
      emph.hidden = !s.e;
      num.textContent = String(idx + 1).padStart(2, '0');
      prev.disabled = idx === 0;
      next.textContent = idx === steps.length - 1 ? '开始探索' : '下一步';
      Array.from(dots.children).forEach((d, i) => d.classList.toggle('on', i <= idx));
      place();
      setTimeout(place, 260);
    };
    prev.addEventListener('click', () => { if (idx > 0) { idx--; render(); } });
    next.addEventListener('click', () => { if (idx === steps.length - 1) finish(); else { idx++; render(); } });
    skip.addEventListener('click', finish);
    document.addEventListener('click', guard, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    render();
    requestAnimationFrame(() => ov.classList.add('tutspot-show'));
  }

  /* ---------------- 启动 ---------------- */
  const booted = (NATIVE && window.mcapi.game)
    ? window.mcapi.game().then(g => {
        INSTALLED = new Set((g && g.versions) || []);
        const a = g && g.autoScan;
        if (a && (a.dirs || []).length) {
          dirnote.textContent = '已自动扫描：' + a.dirs.length + ' 个游戏目录，' + (a.versions || []).length + ' 个版本';
        }
      }).catch(() => { })
    : Promise.resolve();
  fitRows();
  fillVers();
  if (!st.cat || (st.cat !== 'all' && !CATS.some(c => c.id === st.cat))) st.cat = 'all';
  if (st.q) qEl.value = st.q;
  onlyEl.checked = st.only;
  ghostEl.checked = st.ghost;
  modelEl.checked = st.model;
  nomodelEl.checked = st.nomodel;
  diffEl.checked = st.diff;
  renderTabs();
  booted.then(async () => {
    refreshBlockbenchStatus();
    try { if (NATIVE && window.mcapi.settingsGet) SETTINGS = (await window.mcapi.settingsGet()) || {}; } catch (e) { SETTINGS = {}; }
    ICON_PREF = (SETTINGS.iconPrefer === 'jar' || SETTINGS.iconPrefer === 'site') ? SETTINGS.iconPrefer : 'auto';
    ICON_SOURCE = (ICON_PREF === 'jar' || (SETTINGS && SETTINGS.offline)) ? 'jar' : 'third';
    loadMobs();
    loadArmor();
    loadGui();
    renderGrid();
    renderDetail(st.view[0] || null);
    updatePanorama();
    ensureModelMap(VERS[vi].v);
    if (!LS.get('tutorialSeen', false)) setTimeout(() => showTutorial(), 650);
    refreshGaps();
    if (st.model || st.nomodel) ensureModelMap(VERS[vi].v).then(() => { renderGrid(); renderDetail(st.view[st.cur] || null); });
    await startSource();
    setTimeout(checkUpdatesOnBoot, 5000);
  });
})();











