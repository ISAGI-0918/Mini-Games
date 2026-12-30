/*
 * 黄金矿工 · 像素矿山 — 游戏状态机、交互、音效与渲染调度
 * 依赖：js/core.js（规则/数据）、js/art.js（像素美术）
 */
(function () {
  'use strict';

  const Core = window.GoldRushCore;
  const Art = window.GoldRushArt;
  if (!Core || !Art) throw new Error('game.js 需要先加载 js/core.js 与 js/art.js。');

  const {
    VIEW, PIVOT, HOOK, ITEM_TYPES, LEVELS, UPGRADES, UPGRADE_KEYS,
    MAX_LEVEL, TIME_BONUS_RATE, MINE_TOP
  } = Core;
  const W = VIEW.width;
  const H = VIEW.height;

  /* ------------------------------------------------------------------ */
  /* DOM 与通用工具                                                      */
  /* ------------------------------------------------------------------ */

  const $ = (selector, root) => (root || document).querySelector(selector);

  const dom = {
    canvas: $('#game-canvas'),
    stage: $('#stage'),
    overlay: $('#overlay'),
    liveRegion: $('#live-region'),
    soundToggle: $('#sound-toggle'),
    pauseBtn: $('#pause-btn'),
    pauseLabel: $('#pause-btn .btn-label'),
    hudLevel: $('#hud-level'),
    hudTarget: $('#hud-target'),
    hudScore: $('#hud-score'),
    hudProgress: $('#hud-progress'),
    hudProgressTrack: $('#hud-progress-track'),
    hudTime: $('#hud-time'),
    hudTimer: $('#hud-timer'),
    missionHeading: $('#mission-heading'),
    missionBadge: $('#mission-badge'),
    missionName: $('#mission-name'),
    missionTarget: $('#mission-target'),
    missionRemaining: $('#mission-remaining'),
    missionWallet: $('#mission-wallet'),
    missionCollected: $('#mission-collected'),
    missionLabelTarget: $('#mission-label-target'),
    missionLabelRemaining: $('#mission-label-remaining'),
    missionLabelWallet: $('#mission-label-wallet'),
    missionLabelCollected: $('#mission-label-collected'),
    missionTip: $('#mission-tip'),
    bestRecord: $('#best-record')
  };

  const ctx = dom.canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const STORAGE_KEYS = {
    records: 'goldRushPixel.records.v1',
    sound: 'goldRushPixel.sound.v1'
  };

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (error) { return false; }
  }

  function readRecords() {
    const fallback = { bestCleared: 0, bestEarned: 0 };
    try {
      const raw = storageGet(STORAGE_KEYS.records);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const cleared = Number.isInteger(parsed.bestCleared)
        ? Math.max(0, Math.min(MAX_LEVEL, parsed.bestCleared)) : 0;
      const earned = Number.isFinite(parsed.bestEarned)
        ? Math.max(0, Math.round(parsed.bestEarned)) : 0;
      return { bestCleared: cleared, bestEarned: earned };
    } catch (error) {
      return fallback;
    }
  }

  let records = readRecords();

  function saveRecords() {
    storageSet(STORAGE_KEYS.records, JSON.stringify(records));
  }

  function readSoundPref() {
    const value = storageGet(STORAGE_KEYS.sound);
    return value !== 'off';
  }

  function money(value) {
    const rounded = Math.max(0, Math.round(Number(value) || 0));
    return '$' + String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function plainMoney(value) {
    return '$' + Math.max(0, Math.round(Number(value) || 0));
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /* ------------------------------------------------------------------ */
  /* 8-bit 合成音效（Web Audio API，无外部音频文件）                      */
  /* ------------------------------------------------------------------ */

  class SoundBoard {
    constructor() {
      this.enabled = readSoundPref();
      this.ctx = null;
      this.master = null;
    }

    ensure() {
      if (!this.enabled) return null;
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!this.ctx) {
        try {
          this.ctx = new AudioCtor();
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.5;
          this.master.connect(this.ctx.destination);
        } catch (error) {
          this.ctx = null;
          this.master = null;
          return null;
        }
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function ignore() {});
      }
      return this.ctx;
    }

    unlock() {
      return this.ensure();
    }

    setEnabled(enabled) {
      this.enabled = enabled;
      storageSet(STORAGE_KEYS.sound, enabled ? 'on' : 'off');
      if (enabled) {
        this.ensure();
        if (this.master) this.master.gain.value = 0.5;
      } else if (this.master) {
        this.master.gain.value = 0;
      }
    }

    tone(freq, duration, options) {
      if (!this.enabled) return;
      const audio = this.ensure();
      if (!audio) return;
      const opts = options || {};
      const start = audio.currentTime + (opts.delay || 0);
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = opts.type || 'square';
      osc.frequency.setValueAtTime(Math.max(20, freq), start);
      if (opts.slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), start + duration);
      }
      const peak = Math.max(0.0002, opts.volume === undefined ? 0.05 : opts.volume);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.01, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(start);
      osc.stop(start + duration + 0.03);
    }

    seq(freqs, gap, options) {
      const opts = options || {};
      for (let i = 0; i < freqs.length; i += 1) {
        this.tone(freqs[i], opts.duration || gap * 0.82, {
          type: opts.type || 'square',
          volume: opts.volume === undefined ? 0.055 : opts.volume,
          delay: i * gap
        });
      }
    }

    play(name) {
      if (!this.enabled) return;
      switch (name) {
        case 'click':
          this.tone(340, 0.045, { type: 'square', volume: 0.04, slideTo: 260 });
          break;
        case 'start':
          this.seq([392, 523.25, 659.25, 783.99], 0.065, { type: 'square', volume: 0.055 });
          break;
        case 'shoot':
          this.tone(580, 0.1, { type: 'square', volume: 0.055, slideTo: 190 });
          break;
        case 'grab':
          this.tone(280, 0.055, { type: 'triangle', volume: 0.06, slideTo: 520 });
          break;
        case 'gold':
          this.seq([659.25, 880, 1108.73], 0.052, { type: 'square', volume: 0.05 });
          this.tone(329.63, 0.1, { type: 'triangle', volume: 0.05, delay: 0.02 });
          break;
        case 'diamond':
          this.seq([880, 1108.73, 1318.51, 1760], 0.048, { type: 'square', volume: 0.045 });
          this.tone(2637, 0.18, { type: 'triangle', volume: 0.045, delay: 0.16 });
          break;
        case 'bag':
          this.seq([523.25, 783.99, 1046.5, 1318.51], 0.058, { type: 'triangle', volume: 0.075 });
          break;
        case 'rock':
          this.tone(95, 0.2, { type: 'square', volume: 0.085, slideTo: 48 });
          this.tone(140, 0.12, { type: 'sawtooth', volume: 0.045, slideTo: 60 });
          break;
        case 'bone':
          this.seq([220, 196], 0.055, { type: 'triangle', volume: 0.06 });
          break;
        case 'empty':
          this.tone(190, 0.13, { type: 'square', volume: 0.045, slideTo: 90 });
          break;
        case 'tick':
          this.tone(1100, 0.035, { type: 'square', volume: 0.04 });
          break;
        case 'timeup':
          this.seq([880, 659.25, 440], 0.09, { type: 'square', volume: 0.06 });
          break;
        case 'win':
          this.seq([523.25, 659.25, 783.99, 1046.5, 1318.51], 0.085, { type: 'square', volume: 0.06 });
          this.tone(261.63, 0.42, { type: 'triangle', volume: 0.06, delay: 0.04 });
          this.tone(1568, 0.24, { type: 'triangle', volume: 0.04, delay: 0.46 });
          break;
        case 'fail':
          this.seq([392, 329.63, 261.63, 196], 0.13, { type: 'triangle', volume: 0.085 });
          this.tone(98, 0.32, { type: 'square', volume: 0.04, delay: 0.4, slideTo: 70 });
          break;
        case 'buy':
          this.seq([1046.5, 1318.51, 1567.98], 0.055, { type: 'square', volume: 0.05 });
          break;
        case 'denied':
          this.tone(150, 0.11, { type: 'square', volume: 0.055, slideTo: 105 });
          break;
        case 'pause':
          this.seq([392, 329.63], 0.065, { type: 'triangle', volume: 0.06 });
          break;
        case 'resume':
          this.seq([329.63, 392], 0.065, { type: 'triangle', volume: 0.06 });
          break;
        case 'victory':
          this.seq([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093], 0.095, { type: 'square', volume: 0.06 });
          this.tone(261.63, 0.55, { type: 'triangle', volume: 0.065 });
          this.tone(130.81, 0.55, { type: 'square', volume: 0.04 });
          break;
        default:
          break;
      }
    }
  }

  const sfx = new SoundBoard();

  /* ------------------------------------------------------------------ */
  /* 状态                                                                */
  /* ------------------------------------------------------------------ */

  let sprites = null;
  let layers = null;
  let cloudSprites = null;

  // 云的位置是“起始 x / 顶部 y / 速度 / 透明度”，x 会随环境时间循环滚动。
  const CLOUDS = [
    { key: 'B', x: 112, y: 74, speed: 7.0, alpha: 0.94 },
    { key: 'A', x: 228, y: 92, speed: 6.0, alpha: 0.9 },
    { key: 'A', x: 54, y: 134, speed: 5.0, alpha: 1 },
    { key: 'B', x: 438, y: 86, speed: 8.0, alpha: 0.92 },
    { key: 'C', x: 304, y: 140, speed: 4.0, alpha: 1 }
  ];

  const state = {
    mode: 'menu',
    levelIndex: 0,
    score: 0,
    timeLeft: 0,
    timeMax: 0,
    wallet: 0,
    upgrades: Core.createUpgrades(),
    objects: [],
    hook: { state: 'swing', phase: 0, angle: 0, length: HOOK.minLength, heldId: null },
    particles: [],
    floaters: [],
    shake: 0,
    ambientTime: 0,
    pendingWin: 0,
    timeUp: false,
    levelSettled: false,
    shop: null,
    banner: null,
    collectedCount: 0,
    lastTickSecond: 0,
    run: { totalCollected: 0, totalEarned: 0, cleared: 0 }
  };

  /* ------------------------------------------------------------------ */
  /* 关卡初始化与 UI 同步                                                */
  /* ------------------------------------------------------------------ */

  function getLevelDef() {
    return LEVELS[state.levelIndex];
  }

  function findObject(id) {
    for (let i = 0; i < state.objects.length; i += 1) {
      if (state.objects[i].id === id) return state.objects[i];
    }
    return null;
  }

  function totalCollected() {
    return state.run.totalCollected + (state.levelSettled ? 0 : state.score);
  }

  function setupLevel(index) {
    const level = LEVELS[index];
    const generated = Core.generateLevel(index);
    state.levelIndex = index;
    state.objects = generated.objects;
    state.score = 0;
    state.pendingWin = 0;
    state.timeUp = false;
    state.levelSettled = false;
    state.timeMax = Core.getStartTime(index, state.upgrades);
    state.timeLeft = state.timeMax;
    state.lastTickSecond = Math.ceil(state.timeLeft);
    state.hook = { state: 'swing', phase: 0, angle: 0, length: HOOK.minLength, heldId: null };
    state.particles = [];
    state.floaters = [];
    state.shake = 0;
    state.banner = null;
    state.shop = null;
    state.collectedCount = 0;
    dom.canvas.setAttribute(
      'aria-label',
      '像素风矿山：蓝天上飘着白云，戴着白色头带、身穿紫金 23 号球衣的勒布朗·詹姆斯在草地上操纵绞盘，地下埋着金块、钻石、石头、骨头和神秘袋。当前为第 '
        + (index + 1) + ' 关“' + level.name + '”，目标 ' + level.target + ' 美元，限时 ' + Math.round(state.timeMax) + ' 秒。'
    );
  }

  function bestRecordText() {
    if (records.bestCleared <= 0) return '最佳纪录：暂无，等你来挖第一桶金。';
    if (records.bestCleared >= MAX_LEVEL) {
      return '最佳纪录：五关通关 · 累计收入 ' + money(records.bestEarned);
    }
    return '最佳纪录：第 ' + records.bestCleared + ' 关 · 累计收入 ' + money(records.bestEarned);
  }

  function startBestMarkup() {
    if (records.bestCleared <= 0) return '最佳纪录：暂无，等你来挖第一桶金。';
    if (records.bestCleared >= MAX_LEVEL) {
      return '最佳纪录：<b>五关通关</b> · 累计收入 <b>' + money(records.bestEarned) + '</b>';
    }
    return '最佳纪录：<b>第 ' + records.bestCleared + ' 关</b> · 累计收入 <b>' + money(records.bestEarned) + '</b>';
  }

  function updateHud() {
    const target = getLevelDef().target;
    dom.hudLevel.textContent = (state.levelIndex + 1) + ' / ' + MAX_LEVEL;
    dom.hudTarget.textContent = plainMoney(target);
    dom.hudScore.textContent = plainMoney(state.score);
    const ratio = clamp(state.score / target, 0, 1);
    dom.hudProgress.style.width = Math.round(ratio * 100) + '%';
    dom.hudProgressTrack.setAttribute('aria-valuemax', String(target));
    dom.hudProgressTrack.setAttribute('aria-valuenow', String(Math.min(state.score, target)));
    dom.hudProgressTrack.classList.toggle('is-full', state.score >= target);
    dom.hudTime.textContent = state.timeUp ? '0' : String(Math.max(0, Math.ceil(state.timeLeft - 1e-9)));
    const urgent = !state.timeUp && state.timeLeft > 0 && state.timeLeft <= 10
      && (state.mode === 'playing' || state.mode === 'paused');
    const frozen = state.mode === 'paused' || state.timeUp || state.pendingWin > 0;
    dom.hudTimer.classList.toggle('is-urgent', urgent);
    dom.hudTimer.classList.toggle('is-frozen', frozen);
  }

  function updateControls() {
    const canToggle = (state.mode === 'playing' && state.pendingWin <= 0) || state.mode === 'paused';
    const paused = state.mode === 'paused';
    dom.pauseBtn.setAttribute('aria-disabled', String(!canToggle));
    dom.pauseBtn.classList.toggle('is-resume', paused);
    dom.pauseBtn.setAttribute('aria-label', paused ? '继续游戏' : '暂停游戏');
    dom.pauseLabel.textContent = paused ? '继续' : '暂停';
    dom.pauseBtn.title = paused ? '继续游戏 (P)' : '暂停游戏 (P)';
    dom.soundToggle.setAttribute('aria-pressed', String(sfx.enabled));
    dom.soundToggle.title = sfx.enabled ? '音效：开 (M)' : '音效：关 (M)';
  }

  function updateSidebar() {
    const def = getLevelDef();
    if (state.mode === 'victory') {
      // 通关后侧栏改为“战绩”读法，避免还显示上一关的剩余矿石和目标
      dom.missionHeading.textContent = '本局战绩';
      dom.missionBadge.textContent = 'ALL CLEAR';
      dom.missionName.textContent = '五关通关 · 矿山大亨';
      dom.missionLabelTarget.textContent = '累计入账';
      dom.missionLabelRemaining.textContent = '本局通关';
      dom.missionLabelWallet.textContent = '钱包余额';
      dom.missionLabelCollected.textContent = '累计淘金';
      dom.missionTarget.textContent = money(state.run.totalEarned);
      dom.missionRemaining.textContent = state.run.cleared + ' / ' + MAX_LEVEL;
      dom.missionWallet.textContent = money(state.wallet);
      dom.missionCollected.textContent = money(state.run.totalCollected);
      dom.missionTip.textContent = '五座矿脉全部攻克，矿镐可以收起来啦！';
      dom.bestRecord.textContent = bestRecordText();
      return;
    }
    dom.missionHeading.textContent = '本关任务';
    dom.missionBadge.textContent = 'LV.' + (state.levelIndex + 1);
    dom.missionName.textContent = '第 ' + (state.levelIndex + 1) + ' 关 · ' + def.name
      + ' · ' + Math.round(state.timeMax) + ' 秒';
    dom.missionLabelTarget.textContent = '目标金额';
    dom.missionLabelRemaining.textContent = '剩余矿石';
    dom.missionLabelWallet.textContent = '我的钱包';
    dom.missionLabelCollected.textContent = '累计淘金';
    dom.missionTarget.textContent = money(def.target);
    dom.missionRemaining.textContent = state.objects.length + ' 块';
    dom.missionWallet.textContent = money(state.wallet);
    dom.missionCollected.textContent = money(totalCollected());
    dom.missionTip.textContent = def.tip;
    dom.bestRecord.textContent = bestRecordText();
  }

  function updateUI() {
    updateHud();
    updateControls();
    updateSidebar();
  }

  let announceTimer = 0;

  function announce(message) {
    window.clearTimeout(announceTimer);
    dom.liveRegion.textContent = '';
    announceTimer = window.setTimeout(function () {
      dom.liveRegion.textContent = message;
    }, 40);
  }

  function showBanner(title, subtitle, duration) {
    const life = duration || 1.9;
    state.banner = { title: title, subtitle: subtitle || '', time: life, maxTime: life };
  }

  function showLevelBanner(isRetry) {
    const def = getLevelDef();
    showBanner(
      '第 ' + (state.levelIndex + 1) + ' 关 · ' + def.name,
      (isRetry ? '再来一次！ ' : '') + '目标 ' + money(def.target) + ' · 限时 ' + Math.round(state.timeMax) + ' 秒',
      2.0
    );
  }

  /* ------------------------------------------------------------------ */
  /* 图标绘制                                                            */
  /* ------------------------------------------------------------------ */

  function paintIcon(canvasEl, key) {
    const g = canvasEl.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvasEl.width, canvasEl.height);
    const size = Math.min(canvasEl.width, canvasEl.height);
    const special = sprites.icons[key];
    if (special) {
      g.drawImage(special, (canvasEl.width - size) / 2, (canvasEl.height - size) / 2, size, size);
      return;
    }
    const spec = ITEM_TYPES[key];
    if (!spec) return;
    const source = sprites[spec.sprite];
    const maxSide = size * 0.84;
    const scale = Math.min(maxSide / source.width, maxSide / source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const x = Math.round((canvasEl.width - width) / 2);
    const y = Math.round((canvasEl.height - height) / 2);
    g.drawImage(source, x, y, width, height);
    if (key === 'bag') Art.drawBagMark(g, sprites, x, y, width, height);
  }

  function paintIcons(rootEl) {
    const icons = rootEl.querySelectorAll('canvas[data-icon]');
    for (let i = 0; i < icons.length; i += 1) {
      paintIcon(icons[i], icons[i].dataset.icon);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 对话框 HTML                                                         */
  /* ------------------------------------------------------------------ */

  function starsMarkup(count, total) {
    const max = total || 3;
    let html = '<span class="stars" role="img" aria-label="获得 ' + count + ' 星，共 ' + max + ' 星">';
    for (let i = 0; i < max; i += 1) {
      html += '<span class="' + (i < count ? '' : 'star--dim') + '" aria-hidden="true">★</span>';
    }
    return html + '</span>';
  }

  function shopCardsMarkup() {
    let html = '';
    for (let i = 0; i < UPGRADE_KEYS.length; i += 1) {
      const key = UPGRADE_KEYS[i];
      const def = UPGRADES[key];
      const owned = state.upgrades[key];
      const cost = Core.getUpgradeCost(key, owned);
      const maxed = cost === null;
      const canBuy = !maxed && state.wallet >= cost;
      let pips = '';
      for (let n = 0; n < def.max; n += 1) {
        pips += '<span class="pip' + (n < owned ? ' is-on' : '') + '"></span>';
      }
      html += '<article class="shop-card' + (maxed ? ' is-maxed' : '') + '">'
        + '<div class="shop-card__icon"><canvas data-icon="' + def.icon + '" width="40" height="40" aria-hidden="true"></canvas></div>'
        + '<div class="shop-card__info">'
        + '<div class="shop-card__name">' + def.name
        + '<span class="pips" role="img" aria-label="已升级 ' + owned + ' / ' + def.max + ' 级">' + pips + '</span></div>'
        + '<p class="shop-card__desc">' + def.desc + (maxed ? ' · 已满级' : '') + '</p>'
        + '</div>'
        + '<button class="pixel-btn buy-btn" type="button" data-action="buy" data-upgrade="' + key + '"'
        + (canBuy ? '' : ' disabled')
        + ' title="' + (maxed ? '已达到最高等级' : (canBuy ? '购买 ' + def.name : '金币不足')) + '"'
        + ' aria-label="' + (maxed
          ? def.name + ' 已满级'
          : (canBuy ? '购买' + def.name + '，价格 ' + cost + ' 美元' : def.name + '，金币不足，价格 ' + cost + ' 美元')) + '">'
        + (maxed ? '已满级' : plainMoney(cost))
        + '</button>'
        + '</article>';
    }
    return html;
  }

  function overlayMarkup() {
    switch (state.mode) {
      case 'menu':
        return '<div class="dialog dialog--start" role="dialog" aria-modal="true" aria-labelledby="start-title" tabindex="-1">'
          + '<div class="dialog__ribbon">MINI ARCADE · 像素街机</div>'
          + '<h2 class="dialog__title" id="start-title">黄金矿工</h2>'
          + '<p class="dialog__sub">PIXEL GOLD RUSH</p>'
          + '<p class="start-pitch">倒计时结束前挖够目标金额！摆好角度下钩，把钻石和大金块拉上来。</p>'
          + '<ul class="start-highlights"><li>5 关挑战</li><li>矿工商店</li><li>8-bit 音效</li></ul>'
          + '<div class="dialog__actions"><button class="pixel-btn pixel-btn--primary start-primary" type="button" data-action="start" data-autofocus>开始挖矿</button></div>'
          + '<p class="start-best">' + startBestMarkup() + '</p>'
          + '</div>';

      case 'paused':
        return '<div class="dialog dialog--pause" role="dialog" aria-modal="true" aria-labelledby="pause-title" tabindex="-1">'
          + '<div class="dialog__ribbon">PAUSED</div>'
          + '<h2 class="dialog__title" id="pause-title">暂停中</h2>'
          + '<p class="dialog__body">矿洞里的时间停住了，喝口水再回来。</p>'
          + '<div class="dialog__actions">'
          + '<button class="pixel-btn pixel-btn--primary" type="button" data-action="resume" data-autofocus>继续挖矿</button>'
          + '<button class="pixel-btn" type="button" data-action="restart">重新开始</button>'
          + '</div>'
          + '<p class="dialog__footnote">按 P 或 Esc 也可以继续</p>'
          + '</div>';

      case 'gameover': {
        const def = getLevelDef();
        const gap = Math.max(0, def.target - state.score);
        return '<div class="dialog dialog--over" role="dialog" aria-modal="true" aria-labelledby="over-title" tabindex="-1">'
          + '<div class="dialog__ribbon">TIME\'S UP</div>'
          + '<h2 class="dialog__title" id="over-title">矿镐落空</h2>'
          + '<p class="dialog__body">时间到！还差 <strong>' + money(gap) + '</strong> 就达标。别灰心，装备和钱包都会保留。</p>'
          + '<div class="result-card">'
          + '<div class="result-card__row"><span>本关淘金</span><b>' + money(state.score) + '</b></div>'
          + '<div class="result-card__row"><span>目标金额</span><b>' + money(def.target) + '</b></div>'
          + '<div class="result-card__row result-card__gap"><span>还差</span><b>' + money(gap) + '</b></div>'
          + '</div>'
          + '<div class="dialog__actions dialog__actions--row">'
          + '<button class="pixel-btn pixel-btn--primary" type="button" data-action="retry" data-autofocus>再试一次</button>'
          + '<button class="pixel-btn" type="button" data-action="restart">重新开始</button>'
          + '</div>'
          + '<p class="dialog__footnote">重试本关会恢复完整时间和同一张矿图。</p>'
          + '</div>';
      }

      case 'shop': {
        const def = getLevelDef();
        const shop = state.shop || { bonus: 0, earned: state.score, stars: 1, timeLeft: state.timeLeft };
        const isFinalLevel = state.levelIndex >= MAX_LEVEL - 1;
        const nextLabel = state.levelIndex >= MAX_LEVEL - 1 ? '查看通关战绩' : '进入第 ' + (state.levelIndex + 2) + ' 关';
        return '<div class="dialog dialog--shop" role="dialog" aria-modal="true" aria-labelledby="shop-title" tabindex="-1">'
          + '<div class="shop-heading">'
          + '<div><div class="dialog__ribbon">LEVEL CLEAR</div>'
          + '<h2 class="dialog__title" id="shop-title">过关！</h2></div>'
          + '<div class="shop-heading__meta">' + starsMarkup(shop.stars) + ''
          + '<p class="dialog__sub">第 ' + (state.levelIndex + 1) + ' 关 · ' + def.name + '</p></div>'
          + '</div>'
          + '<div class="receipt">'
          + '<div class="receipt__row"><span>本关淘金</span><b>+' + money(state.score) + '</b></div>'
          + '<div class="receipt__row"><span>时间奖励（剩余 ' + Math.max(0, Math.floor(shop.timeLeft))
          + ' 秒 × ' + TIME_BONUS_RATE + '）</span><b>+' + money(shop.bonus) + '</b></div>'
          + '<div class="receipt__row receipt__row--total"><span>本关入账</span><b>+' + money(shop.earned) + '</b></div>'
          + '</div>'
          + '<div class="shop-head"><span>矿工商店</span><span class="shop-head__wallet">钱包 <b>' + money(state.wallet) + '</b></span></div>'
          + '<div class="shop-list">' + shopCardsMarkup() + '</div>'
          + '<div class="dialog__actions"><button class="pixel-btn pixel-btn--primary" type="button" data-action="next-level">' + nextLabel + '</button></div>'
          + '<p class="dialog__footnote">' + (isFinalLevel
            ? '升级永久生效；查看通关战绩后结束本轮挑战。'
            : '升级永久生效，钱包余额会带到下一关。') + '</p>'
          + '</div>';
      }

      case 'victory': {
        let gear = '';
        for (let i = 0; i < UPGRADE_KEYS.length; i += 1) {
          const key = UPGRADE_KEYS[i];
          gear += '<span>' + UPGRADES[key].name + ' Lv.' + state.upgrades[key] + '</span>';
        }
        return '<div class="dialog dialog--victory" role="dialog" aria-modal="true" aria-labelledby="victory-title" tabindex="-1">'
          + '<div class="dialog__ribbon">MINE MASTER</div>'
          + '<h2 class="dialog__title" id="victory-title">矿山大亨！</h2>'
          + '<div class="victory-stars" aria-hidden="true">★★★★★</div>'
          + '<p class="dialog__body">五座矿脉全部攻克！你挖出了 <strong>' + money(state.run.totalCollected)
          + '</strong> 的战利品，累计入账 <strong>' + money(state.run.totalEarned) + '</strong>。</p>'
          + '<div class="receipt">'
          + '<div class="receipt__row"><span>累计淘金</span><b>' + money(state.run.totalCollected) + '</b></div>'
          + '<div class="receipt__row"><span>累计入账（含时间奖励）</span><b>' + money(state.run.totalEarned) + '</b></div>'
          + '<div class="receipt__row receipt__row--total"><span>钱包余额</span><b>' + money(state.wallet) + '</b></div>'
          + '</div>'
          + '<div class="victory-gear">' + gear + '</div>'
          + '<div class="dialog__actions"><button class="pixel-btn pixel-btn--primary" type="button" data-action="victory-restart" data-autofocus>再挖一轮</button></div>'
          + '<p class="dialog__footnote">' + bestRecordText() + '</p>'
          + '</div>';
      }

      default:
        return '';
    }
  }

  function renderOverlay(options) {
    const opts = options || {};
    if (state.mode === 'playing') {
      if (!dom.overlay.hidden) {
        if (dom.overlay.contains(document.activeElement)) {
          try { document.activeElement.blur(); } catch (error) { /* ignore */ }
        }
        dom.overlay.hidden = true;
        dom.overlay.innerHTML = '';
        dom.overlay.dataset.mode = '';
      }
      dom.stage.classList.remove('is-covered');
      return;
    }
    const markup = overlayMarkup();
    if (!markup) {
      dom.overlay.hidden = true;
      dom.overlay.innerHTML = '';
      dom.stage.classList.remove('is-covered');
      return;
    }
    const previousScroll = opts.keepScroll ? dom.overlay.scrollTop : 0;
    dom.overlay.innerHTML = markup;
    dom.overlay.hidden = false;
    dom.overlay.dataset.mode = state.mode;
    dom.stage.classList.add('is-covered');
    if (opts.skipAnimation) {
      const dialog = dom.overlay.querySelector('.dialog');
      if (dialog) dialog.style.animation = 'none';
    }
    paintIcons(dom.overlay);
    dom.overlay.scrollTop = previousScroll;
    if (opts.focus !== false) {
      window.requestAnimationFrame(function () {
        if (state.mode === 'playing') return;
        const targetEl = dom.overlay.querySelector('[data-autofocus]') || dom.overlay.querySelector('.dialog');
        if (targetEl) targetEl.focus({ preventScroll: true });
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* 粒子与浮字                                                          */
  /* ------------------------------------------------------------------ */

  function spawnBurst(colors, count, x, y, power) {
    const strength = power === undefined ? 1 : power;
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
      const speed = (70 + Math.random() * 175) * strength;
      const life = 0.42 + Math.random() * 0.48;
      state.particles.push({
        x: x + (Math.random() * 12 - 6),
        y: y + (Math.random() * 8 - 4),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        gravity: 290,
        life: life,
        maxLife: life,
        size: Math.random() < 0.38 ? 4 : 3,
        color: colors[Math.floor(Math.random() * colors.length)]
      });
    }
  }

  function addFloater(text, x, y, color, size) {
    state.floaters.push({
      text: text,
      x: x,
      y: y,
      life: 1.05,
      maxLife: 1.05,
      color: color || '#FFE680',
      size: size || 17
    });
  }

  function updateEffects(dt) {
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.floaters.length - 1; i >= 0; i -= 1) {
      const f = state.floaters[i];
      f.y -= 34 * dt;
      f.life -= dt;
      if (f.life <= 0) state.floaters.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 游戏流程                                                            */
  /* ------------------------------------------------------------------ */

  function startRun() {
    sfx.unlock();
    sfx.play('start');
    state.upgrades = Core.createUpgrades();
    state.wallet = 0;
    state.run = { totalCollected: 0, totalEarned: 0, cleared: 0 };
    setupLevel(0);
    state.mode = 'playing';
    showLevelBanner(false);
    updateUI();
    renderOverlay();
    announce('第 1 关开始。目标 ' + LEVELS[0].target + ' 美元，限时 ' + Math.round(state.timeMax) + ' 秒。');
  }

  function retryLevel() {
    if (state.mode !== 'gameover') return;
    sfx.unlock();
    sfx.play('start');
    setupLevel(state.levelIndex);
    state.mode = 'playing';
    showLevelBanner(true);
    updateUI();
    renderOverlay();
    announce('重新挑战第 ' + (state.levelIndex + 1) + ' 关。');
  }

  function pauseGame() {
    if (state.mode !== 'playing' || state.pendingWin > 0) return;
    state.mode = 'paused';
    sfx.play('pause');
    updateUI();
    renderOverlay();
    announce('游戏已暂停。按 P 或 Esc 继续。');
  }

  function resumeGame() {
    if (state.mode !== 'paused') return;
    sfx.unlock();
    state.mode = 'playing';
    sfx.play('resume');
    updateUI();
    renderOverlay();
    announce('继续游戏。');
  }

  function togglePause() {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
  }

  function completeLevel() {
    const bonus = Core.getTimeBonus(state.timeLeft);
    const earned = state.score + bonus;
    state.run.totalCollected += state.score;
    state.run.totalEarned += earned;
    state.wallet += earned;
    state.run.cleared = Math.max(state.run.cleared, state.levelIndex + 1);
    state.levelSettled = true;
    state.shop = {
      bonus: bonus,
      earned: earned,
      stars: Core.getStars(state.timeLeft, state.timeMax),
      timeLeft: state.timeLeft
    };
    state.banner = null;
    state.pendingWin = 0;
    state.mode = 'shop';
    records.bestCleared = Math.max(records.bestCleared, state.levelIndex + 1);
    records.bestEarned = Math.max(records.bestEarned, state.run.totalEarned);
    saveRecords();
    sfx.play('win');
    updateUI();
    renderOverlay();
    announce('过关！本关入账 ' + earned + ' 美元。可以进入矿工商店升级装备。');
  }

  function failLevel() {
    if (state.mode !== 'playing') return;
    state.timeLeft = 0;
    state.timeUp = true;
    state.pendingWin = 0;
    state.banner = null;
    state.mode = 'gameover';
    sfx.play('fail');
    updateUI();
    renderOverlay();
    const gap = Math.max(0, getLevelDef().target - state.score);
    announce('时间到，本关还差 ' + gap + ' 美元。装备和钱包会保留。');
  }

  function nextLevel() {
    if (state.mode !== 'shop') return;
    if (state.levelIndex >= MAX_LEVEL - 1) {
      enterVictory();
      return;
    }
    sfx.unlock();
    sfx.play('start');
    setupLevel(state.levelIndex + 1);
    state.mode = 'playing';
    showLevelBanner(false);
    updateUI();
    renderOverlay();
    announce('第 ' + (state.levelIndex + 1) + ' 关开始。目标 ' + getLevelDef().target + ' 美元。');
  }

  function enterVictory() {
    state.mode = 'victory';
    state.shop = null;
    records.bestCleared = MAX_LEVEL;
    records.bestEarned = Math.max(records.bestEarned, state.run.totalEarned);
    saveRecords();
    sfx.play('victory');
    updateUI();
    renderOverlay();
    announce('恭喜通关！累计淘金 ' + state.run.totalCollected + ' 美元，累计入账 ' + state.run.totalEarned + ' 美元。');
  }

  function buyUpgrade(key) {
    if (state.mode !== 'shop' || !UPGRADES[key]) return false;
    const cost = Core.getUpgradeCost(key, state.upgrades[key]);
    if (cost === null || state.wallet < cost) {
      sfx.play('denied');
      return false;
    }
    state.wallet -= cost;
    state.upgrades[key] += 1;
    sfx.play('buy');
    updateUI();
    renderOverlay({ focus: false, skipAnimation: true, keepScroll: true });
    const nextBtn = dom.overlay.querySelector('button[data-upgrade="' + key + '"]:not(:disabled)')
      || dom.overlay.querySelector('[data-action="next-level"]');
    if (nextBtn) nextBtn.focus({ preventScroll: true });
    announce('已购买 ' + UPGRADES[key].name + '，现在 ' + state.upgrades[key] + ' 级。');
    return true;
  }

  function attemptShoot() {
    if (state.mode !== 'playing' || state.timeUp || state.pendingWin > 0) return false;
    if (state.hook.state !== 'swing') return false;
    state.hook.state = 'shoot';
    sfx.unlock();
    sfx.play('shoot');
    return true;
  }

  function toggleSound() {
    const next = !sfx.enabled;
    sfx.setEnabled(next);
    updateControls();
    if (next) sfx.play('click');
    announce(next ? '音效已开启。' : '音效已关闭。');
  }

  function syncHeldObject() {
    const h = state.hook;
    if (h.heldId === null) return;
    const obj = findObject(h.heldId);
    if (!obj) return;
    const spec = ITEM_TYPES[obj.type];
    const tip = Core.getHookTip(h.angle, h.length);
    obj.x = tip.x + tip.dx * (spec.hitRadius + 2);
    obj.y = tip.y + tip.dy * (spec.hitRadius + 2);
  }

  function awardObject(obj) {
    const spec = ITEM_TYPES[obj.type];
    const value = Core.getItemValue(obj, state.upgrades);
    state.objects = state.objects.filter(function (other) { return other.id !== obj.id; });
    state.score += value;
    state.collectedCount += 1;
    let count = 12;
    if (spec.sfx === 'diamond') count = 18;
    else if (spec.sfx === 'rock') count = 8;
    else if (spec.sfx === 'bone') count = 6;
    spawnBurst(spec.colors, count, PIVOT.x, PIVOT.y + 30, spec.sfx === 'diamond' ? 1.15 : 1);
    addFloater('+' + money(value), PIVOT.x, 196, spec.colors[0], spec.sfx === 'diamond' ? 19 : 17);
    if (spec.sfx === 'rock') state.shake = 5;
    else if (obj.type === 'gold_large') state.shake = 3;
    else state.shake = Math.max(state.shake, 2);
    sfx.play(spec.sfx);
    announce(spec.name + ' 到手，加 ' + value + ' 美元。');
    updateUI();
    if (state.score >= getLevelDef().target) {
      state.pendingWin = 0.62;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 每帧更新：时间、钩爪物理                                            */
  /* ------------------------------------------------------------------ */

  function updateHook(dt) {
    const h = state.hook;

    if (h.state === 'swing') {
      h.phase += dt * HOOK.swingSpeed;
      h.angle = Math.sin(h.phase) * HOOK.swingAmplitude;
      h.length = HOOK.minLength;
      return;
    }

    const dir = Core.getHookDirection(h.angle);

    if (h.state === 'shoot') {
      const startLen = h.length;
      const startX = PIVOT.x + dir.x * startLen;
      const startY = PIVOT.y + dir.y * startLen;
      const boundary = Core.getBoundaryLength(h.angle);
      const endLen = Math.min(startLen + HOOK.shootSpeed * dt, boundary);
      const endX = PIVOT.x + dir.x * endLen;
      const endY = PIVOT.y + dir.y * endLen;

      let best = null;
      for (let i = 0; i < state.objects.length; i += 1) {
        const obj = state.objects[i];
        if (obj.id === h.heldId) continue;
        const spec = ITEM_TYPES[obj.type];
        const t = Core.segmentCircleHit(startX, startY, endX, endY, obj.x, obj.y, spec.hitRadius);
        if (t !== null && (best === null || t < best.t)) best = { obj: obj, t: t };
      }

      if (best) {
        // 停在碰撞点稍靠里一点的位置，立刻挂住物品
        h.length = startLen + (endLen - startLen) * best.t + 2;
        const hit = Core.getHookTip(h.angle, h.length);
        h.heldId = best.obj.id;
        h.state = 'pull';
        syncHeldObject();
        spawnBurst(ITEM_TYPES[best.obj.type].colors, 5, hit.x, hit.y, 0.45);
        sfx.play('grab');
        return;
      }

      h.length = endLen;
      if (endLen >= boundary - 1e-6) {
        h.state = 'pull';
        h.heldId = null;
        sfx.play('empty');
      }
      return;
    }

    if (h.state === 'pull') {
      const held = h.heldId === null ? null : findObject(h.heldId);
      const speed = held
        ? Core.getPullSpeed(ITEM_TYPES[held.type].weight, state.upgrades)
        : HOOK.returnSpeed;
      h.length -= speed * dt;

      if (h.length <= HOOK.minLength) {
        h.length = HOOK.minLength;
        h.heldId = null;
        h.state = 'swing';
        h.phase = 0;
        h.angle = 0;
        if (held) awardObject(held);
        if (state.mode !== 'playing' || state.pendingWin > 0) return;
        if (state.timeUp) failLevel();
        return;
      }

      if (held) syncHeldObject();
    }
  }

  function update(dt) {
    if (state.mode === 'paused') return;
    state.ambientTime += dt;
    updateEffects(dt);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 28);

    if (state.mode === 'menu') {
      // 标题界面让钩爪慢悠悠地左右摆动，画面不死板
      state.hook.state = 'swing';
      state.hook.phase = 0;
      state.hook.heldId = null;
      state.hook.length = HOOK.minLength;
      state.hook.angle = Math.sin(state.ambientTime * 0.65) * 0.78;
      return;
    }
    if (state.mode !== 'playing') return;

    if (state.pendingWin > 0) {
      state.pendingWin -= dt;
      if (state.pendingWin <= 0) {
        state.pendingWin = 0;
        completeLevel();
      }
      return;
    }

    if (state.banner) {
      state.banner.time -= dt;
      if (state.banner.time <= 0) state.banner = null;
    }

    if (!state.timeUp) {
      state.timeLeft = Math.max(0, state.timeLeft - dt);
      const second = Math.ceil(state.timeLeft - 1e-9);
      if (second !== state.lastTickSecond) {
        state.lastTickSecond = second;
        if (second > 0 && second <= 5) sfx.play('tick');
        updateUI();
      }
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        state.timeUp = true;
        if (state.hook.state === 'swing') {
          failLevel();
          return;
        }
        // 时间到的瞬间钩爪还在外面：允许收完这一钩，再结算
        showBanner('时间到！', '收完这一钩就结算', 1.35);
        sfx.play('timeup');
        updateUI();
      }
    }

    updateHook(dt);
  }

  /* ------------------------------------------------------------------ */
  /* 渲染                                                                */
  /* ------------------------------------------------------------------ */

  function drawClouds(g) {
    for (let i = 0; i < CLOUDS.length; i += 1) {
      const cloud = CLOUDS[i];
      const sprite = cloudSprites[cloud.key];
      const span = W + sprite.width;
      const x = (cloud.x + state.ambientTime * cloud.speed) % span;
      g.save();
      g.globalAlpha = cloud.alpha;
      g.imageSmoothingEnabled = false;
      g.drawImage(sprite, Math.round(x), cloud.y);
      g.restore();
    }
  }

  function drawBird(g, cx, cy, size, flap) {
    const s = 2;
    const up = flap ? -2 * s : 0;
    const blocks = [
      [-3, up], [-2, up + s], [-1, 0], [0, 0],
      [1, 0], [2, up + s], [3, up]
    ];
    g.fillStyle = '#2B4D6C';
    for (let i = 0; i < blocks.length; i += 1) {
      g.fillRect(Math.round(cx + blocks[i][0] * s * size), Math.round(cy + blocks[i][1] * size), 2, 2);
    }
  }

  function drawBirds(g) {
    // 让鸟群从太阳右侧起飞，避免深色小鸟正好压在太阳上被看成“脏点”
    const cycle = state.ambientTime % 30;
    if (cycle > 16 || state.mode === 'paused') return;
    const progress = cycle / 16;
    const bx = 160 + progress * (W - 20);
    const by = 92 + Math.sin(cycle * 0.9) * 4;
    const flap = Math.floor(state.ambientTime * 8) % 2 === 0;
    drawBird(g, bx, by, 1, flap);
    drawBird(g, bx + 24, by + 10, 0.85, flap);
    drawBird(g, bx - 20, by + 14, 0.8, flap);
    drawBird(g, bx + 42, by + 2, 0.75, flap);
  }

  function drawItem(g, item, time) {
    const spec = ITEM_TYPES[item.type];
    const source = sprites[spec.sprite];
    const width = source.width * spec.scale;
    const height = source.height * spec.scale;
    const x = Math.round(item.x - width / 2);
    const y = Math.round(item.y - height / 2);
    const w = Math.round(width);
    const h = Math.round(height);
    g.imageSmoothingEnabled = false;
    g.drawImage(source, x, y, w, h);
    if (spec.sprite === 'bag') Art.drawBagMark(g, sprites, x, y, w, h);

    if (spec.sprite === 'gold' || spec.sprite === 'diamond') {
      const cycle = (time * 0.85 + item.phase) % 2.6;
      if (cycle < 0.34) {
        const alpha = Math.sin((cycle / 0.34) * Math.PI);
        const sparkleX = Math.round(x + w * (spec.sprite === 'gold' ? 0.8 : 0.24));
        const sparkleY = Math.round(y + h * (spec.sprite === 'gold' ? 0.25 : 0.2));
        g.save();
        g.globalAlpha = Math.max(0, alpha) * 0.95;
        Art.drawSparkle(g, sparkleX, sparkleY, spec.sprite === 'diamond' ? 4 : 3, '#FFFFFF');
        g.restore();
      }
    }
  }

  function drawObjects(g, time) {
    const sorted = state.objects
      .filter(function (item) { return item.id !== state.hook.heldId; })
      .sort(function (a, b) { return a.y - b.y; });
    for (let i = 0; i < sorted.length; i += 1) drawItem(g, sorted[i], time);
  }

  function drawWinchAndMiner(g) {
    // 地上的小阴影
    g.fillStyle = 'rgba(20, 32, 20, 0.35)';
    g.fillRect(228, 260, 36, 3);
    g.fillRect(180, 260, 48, 3);

    // 绞盘立柱与底座
    g.fillStyle = '#2B1A0F';
    g.fillRect(239, 238, 14, 25);
    g.fillStyle = '#7A4F2C';
    g.fillRect(241, 241, 10, 22);
    g.fillStyle = '#9A693F';
    g.fillRect(242, 242, 3, 20);
    g.fillStyle = '#55351C';
    g.fillRect(249, 242, 2, 20);
    g.fillStyle = '#2B1A0F';
    g.fillRect(230, 254, 32, 8);
    g.fillStyle = '#885A33';
    g.fillRect(232, 256, 28, 5);
    g.fillStyle = '#B67D4B';
    g.fillRect(234, 256, 24, 2);
    g.fillStyle = '#5E3B1F';
    g.fillRect(232, 260, 28, 2);

    // 卷筒
    g.drawImage(sprites.winchWheel, 230, 216, 32, 32);

    // 摇把伸向勒布朗·詹姆斯的右手
    Art.pixelLine(g, 246, 232, 226, 246, 4, '#2B1A0F');
    Art.pixelLine(g, 246, 232, 226, 246, 2, '#C28A4F');
    g.fillStyle = '#2B1A0F';
    g.fillRect(223, 243, 8, 8);
    g.fillStyle = '#F2B43B';
    g.fillRect(225, 245, 4, 4);
    g.fillStyle = '#FFE68A';
    g.fillRect(225, 245, 2, 2);

    // 勒布朗·詹姆斯像素矿工：24×30 网格按 2 倍放大成 48×60，右手正好盖住摇把末端
    g.drawImage(sprites.miner, 180, 200, 48, 60);
  }

  function drawAimDots(g) {
    const h = state.hook;
    if (state.mode !== 'playing' || state.pendingWin > 0 || state.timeUp || h.state !== 'swing') return;
    const dir = Core.getHookDirection(h.angle);
    for (let i = 0; i < HOOK.aimDots; i += 1) {
      const dist = h.length + 16 + i * 11;
      const x = Math.round(PIVOT.x + dir.x * dist);
      const y = Math.round(PIVOT.y + dir.y * dist);
      g.fillStyle = 'rgba(255, 246, 208, ' + Math.max(0.16, 0.44 - i * 0.06).toFixed(2) + ')';
      g.fillRect(x - 1, y - 1, 3, 3);
    }
  }

  function drawRopeAndHook(g, time) {
    const h = state.hook;
    const held = h.heldId === null ? null : findObject(h.heldId);
    const tip = Core.getHookTip(h.angle, h.length);
    const dx = tip.x - PIVOT.x;
    const dy = tip.y - PIVOT.y;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / 2.4));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = Math.round(PIVOT.x + dx * t);
      const y = Math.round(PIVOT.y + dy * t);
      g.fillStyle = '#2B190D';
      g.fillRect(x - 2, y - 2, 4, 4);
      g.fillStyle = i % 2 === 0 ? '#E7C27A' : '#B88E4D';
      g.fillRect(x - 1, y - 1, 2, 2);
    }

    // 钩爪：以绳端为转轴，沿绳索方向旋转
    const hookW = Math.round(sprites.hook.width * 1.35);
    const hookH = Math.round(sprites.hook.height * 1.35);
    g.save();
    g.translate(Math.round(PIVOT.x + dx), Math.round(PIVOT.y + dy));
    g.rotate(h.angle);
    g.imageSmoothingEnabled = false;
    g.drawImage(sprites.hook, -Math.round(hookW / 2), -hookH, hookW, hookH);
    g.restore();

    if (held) drawItem(g, held, time);
  }

  function drawParticles(g) {
    for (let i = 0; i < state.particles.length; i += 1) {
      const p = state.particles[i];
      const alpha = clamp(p.life / (p.maxLife * 0.45), 0, 1);
      g.save();
      g.globalAlpha = alpha;
      g.fillStyle = '#2B190D';
      g.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, p.size + 2, p.size + 2);
      g.fillStyle = p.color;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      g.restore();
    }
  }

  function drawFloaters(g) {
    for (let i = 0; i < state.floaters.length; i += 1) {
      const f = state.floaters[i];
      const alpha = clamp(f.life / 0.24, 0, 1);
      Art.drawOutlinedText(g, f.text, f.x, Math.round(f.y), {
        size: f.size, fill: f.color, stroke: '#23140B', strokeWidth: 4, alpha: alpha
      });
    }
  }

  function drawBanner(g) {
    const b = state.banner;
    if (!b || state.mode !== 'playing') return;
    const age = b.maxTime - b.time;
    const alpha = clamp(Math.min(age / 0.16, b.time / 0.28), 0, 1);
    if (alpha <= 0) return;
    const width = 316;
    const height = 58;
    const x = Math.round((W - width) / 2);
    const y = 88;
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(4, 12, 22, 0.35)';
    g.fillRect(x + 5, y + 5, width, height);
    g.fillStyle = '#2A1A10';
    g.fillRect(x, y, width, height);
    g.fillStyle = '#F5B73E';
    g.fillRect(x + 2, y + 2, width - 4, 2);
    g.fillRect(x + 2, y + height - 4, width - 4, 2);
    g.fillRect(x + 2, y + 2, 2, height - 4);
    g.fillRect(x + width - 4, y + 2, 2, height - 4);
    g.fillStyle = '#15334B';
    g.fillRect(x + 5, y + 5, width - 10, height - 10);
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    g.fillRect(x + 8, y + 7, width - 16, 2);
    g.fillStyle = '#FFE27A';
    g.fillRect(x + 9, y + 9, 4, 4);
    g.fillRect(x + width - 13, y + 9, 4, 4);
    g.fillRect(x + 9, y + height - 13, 4, 4);
    g.fillRect(x + width - 13, y + height - 13, 4, 4);
    Art.drawOutlinedText(g, b.title, W / 2, y + 21, {
      size: 19, fill: '#FFF0C0', stroke: '#1F120A', strokeWidth: 4
    });
    if (b.subtitle) {
      Art.drawOutlinedText(g, b.subtitle, W / 2, y + 42, {
        size: 11.5, weight: 700, fill: '#BFE1F8', stroke: '#10283B', strokeWidth: 3
      });
    }
    g.restore();
  }

  function render() {
    const g = ctx;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#2D8CDD';
    g.fillRect(0, 0, W, H);
    g.save();
    if (state.shake > 0.2 && state.mode === 'playing') {
      const sx = Math.round((Math.random() * 2 - 1) * state.shake);
      const sy = Math.round((Math.random() * 2 - 1) * state.shake);
      g.translate(sx, sy);
    }
    // 位移时多铺一圈底色，避免边缘露白
    g.fillStyle = '#2D8CDD';
    g.fillRect(-8, -8, W + 16, H + 16);
    g.drawImage(layers.sky, 0, 0);
    drawClouds(g);
    drawBirds(g);
    g.drawImage(layers.underground, 0, MINE_TOP);
    g.drawImage(layers.land, 0, 0);
    drawObjects(g, state.ambientTime);
    g.drawImage(layers.props, 0, 0);
    drawWinchAndMiner(g);
    drawAimDots(g);
    drawRopeAndHook(g, state.ambientTime);
    drawParticles(g);
    drawFloaters(g);
    g.restore();
    drawBanner(g);
  }

  /* ------------------------------------------------------------------ */
  /* 输入与事件                                                          */
  /* ------------------------------------------------------------------ */

  function isInteractive(element) {
    return !!(element && element.closest && element.closest('button, a, input, select, textarea, [role="button"]'));
  }

  function onCanvasPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (state.mode !== 'playing') return;
    event.preventDefault();
    sfx.unlock();
    attemptShoot();
  }

  function onKeyDown(event) {
    const code = event.code;
    if (code === 'KeyM') {
      if (!event.repeat) toggleSound();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (state.mode === 'playing' || state.mode === 'paused') {
        if (!event.repeat) {
          event.preventDefault();
          togglePause();
        }
      }
      return;
    }
    if (code === 'Space' || code === 'ArrowDown' || code === 'KeyS') {
      if (state.mode === 'playing') {
        event.preventDefault();
        if (!event.repeat) {
          sfx.unlock();
          attemptShoot();
        }
        return;
      }
      if (state.mode === 'menu' && !event.repeat && !isInteractive(document.activeElement)) {
        event.preventDefault();
        startRun();
      }
      return;
    }
    if (code === 'Enter' && state.mode === 'menu' && !event.repeat && !isInteractive(document.activeElement)) {
      event.preventDefault();
      startRun();
    }
  }

  function onOverlayClick(event) {
    const button = event.target.closest ? event.target.closest('button[data-action]') : null;
    if (!button || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'buy') {
      buyUpgrade(button.dataset.upgrade);
      return;
    }
    if (action === 'start' || action === 'restart' || action === 'victory-restart') {
      sfx.play('click');
      startRun();
      return;
    }
    if (action === 'resume') {
      resumeGame();
      return;
    }
    if (action === 'retry') {
      retryLevel();
      return;
    }
    if (action === 'next-level') {
      sfx.play('click');
      nextLevel();
    }
  }

  function bindEvents() {
    dom.canvas.addEventListener('pointerdown', onCanvasPointerDown);
    window.addEventListener('keydown', onKeyDown);
    dom.overlay.addEventListener('click', onOverlayClick);
    dom.soundToggle.addEventListener('click', toggleSound);
    dom.pauseBtn.addEventListener('click', function () {
      if (state.mode === 'playing' || state.mode === 'paused') {
        sfx.play('click');
        togglePause();
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.mode === 'playing' && state.pendingWin <= 0) pauseGame();
    });
  }

  /* ------------------------------------------------------------------ */
  /* 对外只读状态与调试接口                                              */
  /* ------------------------------------------------------------------ */

  function publicState() {
    const h = state.hook;
    const tip = Core.getHookTip(h.angle, h.length);
    return {
      mode: state.mode,
      levelIndex: state.levelIndex,
      level: state.levelIndex + 1,
      score: state.score,
      target: getLevelDef().target,
      timeLeft: state.timeLeft,
      timeMax: state.timeMax,
      wallet: state.wallet,
      upgrades: Object.assign({}, state.upgrades),
      objects: state.objects.map(function (obj) {
        return {
          id: obj.id, type: obj.type, x: obj.x, y: obj.y,
          hitRadius: ITEM_TYPES[obj.type].hitRadius
        };
      }),
      hook: {
        state: h.state, phase: h.phase, angle: h.angle, length: h.length,
        heldId: h.heldId, tipX: tip.x, tipY: tip.y
      },
      timeUp: state.timeUp,
      pendingWin: state.pendingWin,
      remaining: state.objects.length,
      run: Object.assign({}, state.run),
      records: Object.assign({}, records),
      shop: state.shop ? Object.assign({}, state.shop) : null,
      overlayVisible: !dom.overlay.hidden,
      modalMode: dom.overlay.hidden ? null : (dom.overlay.dataset.mode || null),
      soundEnabled: sfx.enabled
    };
  }

  window.GoldRush = Object.freeze({
    getState: publicState,
    startRun: startRun,
    retryLevel: retryLevel,
    nextLevel: nextLevel,
    buyUpgrade: buyUpgrade,
    togglePause: togglePause,
    toggleSound: toggleSound,
    shoot: attemptShoot
  });

  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    window.GoldRushDebug = Object.freeze({
      grant: function (amount) {
        if (state.mode !== 'playing' || state.pendingWin > 0) return false;
        const value = Math.max(0, Math.round(Number(amount) || 0));
        state.score += value;
        updateUI();
        if (state.score >= getLevelDef().target) state.pendingWin = 0.12;
        return true;
      },
      win: function () {
        if (state.mode !== 'playing' || state.pendingWin > 0) return false;
        state.score = Math.max(state.score, getLevelDef().target);
        state.pendingWin = 0.12;
        updateUI();
        return true;
      },
      fail: function () {
        if (state.mode !== 'playing' || state.pendingWin > 0) return false;
        state.score = Math.min(state.score, getLevelDef().target - 1);
        state.hook = { state: 'swing', phase: 0, angle: 0, length: HOOK.minLength, heldId: null };
        state.timeLeft = 0;
        state.timeUp = true;
        failLevel();
        return true;
      },
      setTime: function (seconds) {
        if (state.mode !== 'playing') return false;
        state.timeLeft = Math.max(0, Math.min(state.timeMax, Number(seconds) || 0));
        state.lastTickSecond = Math.ceil(state.timeLeft);
        updateUI();
        return true;
      },
      setWallet: function (amount) {
        state.wallet = Math.max(0, Math.round(Number(amount) || 0));
        updateUI();
        if (state.mode === 'shop') renderOverlay({ focus: false, skipAnimation: true, keepScroll: true });
        return true;
      },
      skipToLevel: function (levelNumber) {
        const index = clamp(Math.round(Number(levelNumber) || 1) - 1, 0, MAX_LEVEL - 1);
        state.run.cleared = Math.max(state.run.cleared, index);
        setupLevel(index);
        state.mode = 'playing';
        showLevelBanner(false);
        updateUI();
        renderOverlay();
        return true;
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */

  let lastFrame = 0;

  function frame(now) {
    const dt = Math.min(0.034, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    update(dt);
    render();
    window.requestAnimationFrame(frame);
  }

  function boot() {
    sprites = Art.buildSprites();
    layers = {
      sky: Art.buildSkyBase(),
      clouds: Art.buildCloudSprites(),
      land: Art.buildLandBase(),
      underground: Art.buildUndergroundBase(),
      props: Art.buildPropsLayer()
    };
    cloudSprites = layers.clouds;
    bindEvents();
    setupLevel(0);
    state.mode = 'menu';
    updateUI();
    renderOverlay();
    paintIcons(document);
    render();
    lastFrame = performance.now();
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
