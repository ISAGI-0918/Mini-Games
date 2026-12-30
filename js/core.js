/*
 * 黄金矿工 · 像素矿山 — 纯数据与规则层
 * 同时支持浏览器全局变量（GoldRushCore）和 Node CommonJS（require）。
 * 这里不碰 DOM，方便用 Node 直接做关卡与物理公式的回归测试。
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.GoldRushCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VIEW = Object.freeze({ width: 480, height: 720 });
  const PIVOT = Object.freeze({ x: 246, y: 250 });
  const GROUND_Y = 260;
  const MINE_TOP = 270;

  const HOOK = Object.freeze({
    minLength: 50,
    maxLength: 688,
    shootSpeed: 640,
    returnSpeed: 720,
    swingAmplitude: 1.1,
    swingSpeed: 1.9,
    aimDots: 5
  });

  const TIME_BONUS_RATE = 3;
  const MAX_LEVEL = 5;

  /**
   * 物品定义。
   * baseValue: 未计四叶草加成的账面价值；bag 为 0，开启后按 secretValue 结算。
   * hitRadius: 钩爪尖端与物品中心的碰撞半径。
   * spaceRadius: 关卡生成时用于避免物品互相压住的占位半径。
   * depth: 允许出现的中心点 y 范围。
   */
  const ITEM_TYPES = Object.freeze({
    gold_small: Object.freeze({
      name: '小金块', sprite: 'gold', scale: 1, baseValue: 80, weight: 1.2,
      hitRadius: 11, spaceRadius: 15, depth: [326, 676],
      colors: ['#FFE27A', '#F3B83B', '#FFF3B0'], sfx: 'gold'
    }),
    gold_medium: Object.freeze({
      name: '中金块', sprite: 'gold', scale: 1.45, baseValue: 180, weight: 2.1,
      hitRadius: 15, spaceRadius: 20, depth: [342, 676],
      colors: ['#FFE27A', '#F3B83B', '#FFF3B0'], sfx: 'gold'
    }),
    gold_large: Object.freeze({
      name: '大金块', sprite: 'gold', scale: 2, baseValue: 350, weight: 3.6,
      hitRadius: 19, spaceRadius: 25, depth: [382, 664],
      colors: ['#FFE27A', '#F3B83B', '#FFF3B0'], sfx: 'gold'
    }),
    diamond: Object.freeze({
      name: '钻石', sprite: 'diamond', scale: 1.55, baseValue: 550, weight: 1.1,
      hitRadius: 14, spaceRadius: 17, depth: [462, 678],
      colors: ['#C9F6FF', '#FFFFFF', '#55C9EE'], sfx: 'diamond'
    }),
    rock_small: Object.freeze({
      name: '石块', sprite: 'rock', scale: 1, baseValue: 20, weight: 2.8,
      hitRadius: 13, spaceRadius: 16, depth: [318, 612],
      colors: ['#C3CEDB', '#8B97AA', '#596579'], sfx: 'rock'
    }),
    rock_large: Object.freeze({
      name: '巨石', sprite: 'rock', scale: 1.5, baseValue: 40, weight: 4.8,
      hitRadius: 18, spaceRadius: 22, depth: [318, 636],
      colors: ['#C3CEDB', '#8B97AA', '#596579'], sfx: 'rock'
    }),
    bone: Object.freeze({
      name: '骨头', sprite: 'bone', scale: 1.15, baseValue: 5, weight: 1.7,
      hitRadius: 10, spaceRadius: 14, depth: [324, 678],
      colors: ['#FFFFFF', '#F2EEE2', '#B9B4A6'], sfx: 'bone'
    }),
    bag: Object.freeze({
      name: '神秘袋', sprite: 'bag', scale: 1.35, baseValue: 0, weight: 1.6,
      hitRadius: 12, spaceRadius: 16, depth: [334, 676],
      colors: ['#FFE08A', '#FFF3CD', '#C99556'], sfx: 'bag', hidden: true
    })
  });

  /** 物品在“世界”中的呈现尺寸（未取整），供绘制与关卡排版共用。 */
  const SPRITE_SIZE = Object.freeze({
    gold: Object.freeze({ w: 22, h: 16 }),
    diamond: Object.freeze({ w: 18, h: 20 }),
    rock: Object.freeze({ w: 24, h: 18 }),
    bone: Object.freeze({ w: 24, h: 12 }),
    bag: Object.freeze({ w: 18, h: 20 })
  });

  const UPGRADES = Object.freeze({
    winch: Object.freeze({
      name: '强力绞盘', icon: 'winch', max: 3, costs: [140, 220, 320],
      effect: 0.18, unit: '%',
      desc: '收钩速度 +18% / 级'
    }),
    hourglass: Object.freeze({
      name: '加时沙漏', icon: 'hourglass', max: 3, costs: [120, 180, 260],
      effect: 8, unit: 's',
      desc: '每关开局时间 +8 秒 / 级'
    }),
    clover: Object.freeze({
      name: '幸运四叶草', icon: 'clover', max: 3, costs: [160, 240, 340],
      effect: 0.15, unit: '%',
      desc: '战利品价值 +15% / 级'
    })
  });
  const UPGRADE_KEYS = Object.freeze(Object.keys(UPGRADES));

  /**
   * 五个关卡。布局由 seed 决定：同一关每次重试都是同一张矿图，
   * 方便玩家记住宝石位置，也让回归测试稳定。
   */
  const LEVELS = Object.freeze([
    Object.freeze({
      name: '初探矿脉', target: 650, time: 60, seed: 0x51A7E1,
      haul: Object.freeze({ gold_small: 3, gold_medium: 2, gold_large: 1, diamond: 1, rock_small: 3, rock_large: 1, bone: 1, bag: 1 }),
      tip: '先拿金块找手感，钻石藏在更深处。'
    }),
    Object.freeze({
      name: '金色斜坡', target: 1050, time: 60, seed: 0x51A7E2,
      haul: Object.freeze({ gold_small: 4, gold_medium: 3, gold_large: 2, diamond: 2, rock_small: 3, rock_large: 2, bone: 2, bag: 2 }),
      tip: '大金块很沉，别让它挡住你的时间。'
    }),
    Object.freeze({
      name: '深层矿道', target: 1500, time: 58, seed: 0x51A7E3,
      haul: Object.freeze({ gold_small: 3, gold_medium: 3, gold_large: 3, diamond: 2, rock_small: 4, rock_large: 3, bone: 2, bag: 2 }),
      tip: '石头只会浪费时间，瞄准发光的宝贝。'
    }),
    Object.freeze({
      name: '宝石迷宫', target: 1950, time: 58, seed: 0x51A7E4,
      haul: Object.freeze({ gold_small: 4, gold_medium: 4, gold_large: 3, diamond: 3, rock_small: 4, rock_large: 3, bone: 3, bag: 2 }),
      tip: '升级绞盘后，大金块也能拉得飞快。'
    }),
    Object.freeze({
      name: '黄金矿主', target: 2450, time: 56, seed: 0x51A7E5,
      haul: Object.freeze({ gold_small: 4, gold_medium: 4, gold_large: 4, diamond: 3, rock_small: 5, rock_large: 4, bone: 2, bag: 3 }),
      tip: '最后一关！把时间奖励也一起带回家。'
    })
  ]);

  /** 先摆高价值物品，再用石头与骨头填入缝隙，矿图会更“耐看”。 */
  const PLACEMENT_ORDER = Object.freeze([
    'diamond', 'gold_large', 'bag', 'gold_medium', 'gold_small',
    'rock_large', 'rock_small', 'bone'
  ]);

  const PLACEMENT_BOUNDS = Object.freeze({ left: 28, right: 452, top: 312, bottom: 696 });

  function createUpgrades() {
    return { winch: 0, hourglass: 0, clover: 0 };
  }

  /** mulberry32：小而快的确定性伪随机数生成器，返回 [0, 1)。 */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rng) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function roundToFive(value) {
    // 加一个极小量，避免 350 × 1.15 = 402.49999999999994 这类二进制浮点误差
    // 让“五入”变成“四舍”。规则上仍是最接近的 5 的倍数，.5 朝上。
    return Math.max(0, Math.round(value / 5 + 1e-9) * 5);
  }

  function getUpgradeCost(key, owned) {
    const def = UPGRADES[key];
    if (!def) return null;
    if (owned >= def.max) return null;
    return def.costs[owned];
  }

  function getStartTime(levelIndex, upgrades) {
    const level = LEVELS[levelIndex];
    if (!level) return 0;
    const hourglasses = upgrades && upgrades.hourglass ? upgrades.hourglass : 0;
    return level.time + hourglasses * UPGRADES.hourglass.effect;
  }

  function getValueMultiplier(upgrades) {
    const clovers = upgrades && upgrades.clover ? upgrades.clover : 0;
    return 1 + clovers * UPGRADES.clover.effect;
  }

  /** 结算一个物品的真实价值（已含四叶草并取整到 5）。 */
  function getItemValue(item, upgrades) {
    const type = ITEM_TYPES[item.type];
    if (!type) return 0;
    // 用类型定义判断“隐藏价值”，不要依赖实例上是否冗余了 hidden 字段：
    // generateLevel() 产出的物品只有 type / baseValue / secretValue。
    const raw = type.hidden ? (item.secretValue || 0) : type.baseValue;
    return roundToFive(raw * getValueMultiplier(upgrades));
  }

  /** 收钩速度：物品越重越慢；空钩回收使用更快的固定速度。 */
  function getPullSpeed(weight, upgrades) {
    const winches = upgrades && upgrades.winch ? upgrades.winch : 0;
    const boost = 1 + winches * UPGRADES.winch.effect;
    return (540 / (0.45 + weight * 0.4)) * boost;
  }

  /** 时间奖励：剩余秒数 × 3，向下取整的剩余秒数不折算，避免 0.1 秒误差。 */
  function getTimeBonus(timeLeft) {
    return Math.max(0, Math.floor(timeLeft + 1e-6)) * TIME_BONUS_RATE;
  }

  function getStars(timeLeft, timeMax) {
    if (timeLeft >= timeMax * 0.25) return 3;
    if (timeLeft >= timeMax * 0.1) return 2;
    return 1;
  }

  function bagRoll(rng) {
    // 神秘袋：100~360，偶尔摸到 460 的大奖。
    const roll = rng();
    if (roll > 0.9) return 460;
    return 100 + Math.floor(rng() * 27) * 10;
  }

  function insideBounds(item, spec, x, y) {
    const b = PLACEMENT_BOUNDS;
    return x - spec.spaceRadius >= b.left
      && x + spec.spaceRadius <= b.right
      && y - spec.spaceRadius >= b.top
      && y + spec.spaceRadius <= b.bottom;
  }

  function fits(item, placed, x, y, gap) {
    const ownSpec = ITEM_TYPES[item.type];
    for (let i = 0; i < placed.length; i += 1) {
      const other = placed[i];
      const otherSpec = ITEM_TYPES[other.type];
      const dx = x - other.x;
      const dy = y - other.y;
      const minDist = ownSpec.spaceRadius + otherSpec.spaceRadius + gap;
      if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    return true;
  }

  function randomSpot(item, spec, placed, rng, gap) {
    const b = PLACEMENT_BOUNDS;
    const minX = b.left + spec.spaceRadius;
    const maxX = b.right - spec.spaceRadius;
    const minY = Math.max(b.top + spec.spaceRadius, spec.depth[0]);
    const maxY = Math.min(b.bottom - spec.spaceRadius, spec.depth[1]);
    if (maxX < minX || maxY < minY) return null;
    for (let attempt = 0; attempt < 420; attempt += 1) {
      const x = Math.round(minX + rng() * (maxX - minX));
      const y = Math.round(minY + rng() * (maxY - minY));
      if (fits(item, placed, x, y, gap)) return { x, y };
    }
    return null;
  }

  /** 兜底：当随机采样挤不下时，在网格里找离其他物品最远、同时满足间距的落点。 */
  function scannedSpot(item, spec, placed, rng, gap, step) {
    const b = PLACEMENT_BOUNDS;
    const minX = b.left + spec.spaceRadius;
    const maxX = b.right - spec.spaceRadius;
    const minY = Math.max(b.top + spec.spaceRadius, spec.depth[0]);
    const maxY = Math.min(b.bottom - spec.spaceRadius, spec.depth[1]);
    const candidates = [];
    for (let y = maxY; y >= minY; y -= step) {
      for (let x = minX; x <= maxX; x += step) {
        if (!fits(item, placed, x, y, gap)) continue;
        let nearest = Infinity;
        for (let i = 0; i < placed.length; i += 1) {
          const other = placed[i];
          const dx = x - other.x;
          const dy = y - other.y;
          nearest = Math.min(nearest, Math.sqrt(dx * dx + dy * dy) - spec.spaceRadius - ITEM_TYPES[other.type].spaceRadius);
        }
        candidates.push({ x, y, nearest });
      }
    }
    if (!candidates.length) return null;
    // 在“离邻居最远”的一批候选里随机选一个，避免所有兜底物品都贴右下角。
    candidates.sort((a, b2) => b2.nearest - a.nearest);
    const pool = candidates.slice(0, Math.min(8, candidates.length));
    return pool[Math.floor(rng() * pool.length)];
  }

  function placeOne(item, spec, placed, rng) {
    for (const gap of [10, 7, 4]) {
      const spot = randomSpot(item, spec, placed, rng, gap)
        || scannedSpot(item, spec, placed, rng, gap, gap >= 7 ? 5 : 3);
      if (spot) return spot;
    }
    return null;
  }

  /**
   * 生成某一关的全部矿石。纯函数：相同 levelIndex 永远得到相同布局。
   * 物品顺序即放置顺序；绘制时游戏会按 y 重新排序，保证遮挡自然。
   */
  function generateLevel(levelIndex) {
    const def = LEVELS[levelIndex];
    if (!def) throw new Error('Unknown level index: ' + levelIndex);
    const rng = mulberry32(def.seed);
    const placed = [];
    let nextId = 0;

    for (const type of PLACEMENT_ORDER) {
      const count = def.haul[type] || 0;
      if (!count) continue;
      const spec = ITEM_TYPES[type];
      for (let n = 0; n < count; n += 1) {
        const item = {
          id: nextId,
          type,
          x: 0,
          y: 0,
          baseValue: spec.baseValue,
          secretValue: spec.hidden ? bagRoll(rng) : null,
          phase: Math.floor(rng() * 6.283),
          wobble: Math.floor(rng() * 4)
        };
        nextId += 1;
        const spot = placeOne(item, spec, placed, rng);
        if (!spot) {
          throw new Error('关卡 ' + (levelIndex + 1) + ' 无法摆放物品：' + type + '。请检查物品数量或占位半径。');
        }
        item.x = spot.x;
        item.y = spot.y;
        placed.push(item);
      }
    }

    return { index: levelIndex, objects: placed, rng };
  }

  /** 关卡账面总值（不含神秘袋、不计升级），用于测试/调参。 */
  function getBaseHaulValue(levelIndex) {
    const def = LEVELS[levelIndex];
    if (!def) return 0;
    let total = 0;
    for (const type of Object.keys(def.haul)) {
      total += (ITEM_TYPES[type] ? ITEM_TYPES[type].baseValue : 0) * def.haul[type];
    }
    return total;
  }

  function getLevelLabel(levelIndex) {
    return '第 ' + (levelIndex + 1) + ' 关 · ' + LEVELS[levelIndex].name;
  }

  /**
   * 钩爪方向：angle 为与竖直向下方向的夹角（弧度，右正左负）。
   * phase 从 0 开始，sin 摆动保证每次收钩后从正中重新起摆。
   */
  function getHookDirection(angle) {
    return { x: Math.sin(angle), y: Math.cos(angle) };
  }

  function getHookTip(angle, length) {
    const dir = getHookDirection(angle);
    return {
      x: PIVOT.x + dir.x * length,
      y: PIVOT.y + dir.y * length,
      dx: dir.x,
      dy: dir.y
    };
  }

  /** 求线段与圆的首个交点参数 t ∈ [0,1]，没有交点返回 null。 */
  function segmentCircleHit(x0, y0, x1, y1, cx, cy, radius) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const fx = x0 - cx;
    const fy = y0 - cy;
    const a = dx * dx + dy * dy;
    const c = fx * fx + fy * fy - radius * radius;
    if (c <= 0) return 0;
    if (a === 0) return null;
    const b = 2 * (fx * dx + fy * dy);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * a);
    if (t1 >= 0 && t1 <= 1) return t1;
    const t2 = (-b + sq) / (2 * a);
    if (t2 >= 0 && t2 <= 1) return t2;
    return null;
  }

  /** 钩爪到边界（左右墙、矿底或最大绳长）还能伸出的距离。 */
  function getBoundaryLength(angle) {
    const dir = getHookDirection(angle);
    const px = PIVOT.x;
    const py = PIVOT.y;
    let limit = HOOK.maxLength;
    if (dir.x > 1e-6) limit = Math.min(limit, (462 - px) / dir.x);
    if (dir.x < -1e-6) limit = Math.min(limit, (px - 18) / -dir.x);
    if (dir.y > 1e-6) limit = Math.min(limit, (704 - py) / dir.y);
    return Math.max(HOOK.minLength, limit);
  }

  /** 校验一个关卡：数量、边界、互不重叠、账面总值足够。测试和调试使用。 */
  function validateLevel(levelIndex) {
    const def = LEVELS[levelIndex];
    if (!def) return ['未知关卡'];
    const problems = [];
    let result;
    try {
      result = generateLevel(levelIndex);
    } catch (error) {
      return [error.message];
    }
    const counts = {};
    for (const obj of result.objects) {
      counts[obj.type] = (counts[obj.type] || 0) + 1;
      const spec = ITEM_TYPES[obj.type];
      if (!insideBounds(obj, spec, obj.x, obj.y)) {
        problems.push(obj.type + '#' + obj.id + ' 超出边界');
      }
      if (obj.y < spec.depth[0] || obj.y > spec.depth[1]) {
        problems.push(obj.type + '#' + obj.id + ' 深度不在设定范围');
      }
      if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y)) {
        problems.push(obj.type + '#' + obj.id + ' 坐标非法');
      }
    }
    for (const type of Object.keys(def.haul)) {
      if ((counts[type] || 0) !== def.haul[type]) {
        problems.push(type + ' 数量不符：期望 ' + def.haul[type] + '，实际 ' + (counts[type] || 0));
      }
    }
    for (let i = 0; i < result.objects.length; i += 1) {
      for (let j = i + 1; j < result.objects.length; j += 1) {
        const a = result.objects[i];
        const b = result.objects[j];
        const sa = ITEM_TYPES[a.type];
        const sb = ITEM_TYPES[b.type];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minDist = sa.spaceRadius + sb.spaceRadius + 4;
        if (dx * dx + dy * dy < minDist * minDist) {
          problems.push('物品压叠：' + a.type + '#' + a.id + ' 与 ' + b.type + '#' + b.id);
        }
      }
    }
    if (getBaseHaulValue(levelIndex) < def.target * 1.4) {
      problems.push('账面总值偏低，可能无法稳定达成目标');
    }
    return problems;
  }

  return {
    VIEW,
    PIVOT,
    GROUND_Y,
    MINE_TOP,
    HOOK,
    TIME_BONUS_RATE,
    MAX_LEVEL,
    ITEM_TYPES,
    SPRITE_SIZE,
    UPGRADES,
    UPGRADE_KEYS,
    LEVELS,
    PLACEMENT_ORDER,
    PLACEMENT_BOUNDS,
    createUpgrades,
    mulberry32,
    shuffle,
    roundToFive,
    getUpgradeCost,
    getStartTime,
    getValueMultiplier,
    getItemValue,
    getPullSpeed,
    getTimeBonus,
    getStars,
    generateLevel,
    getBaseHaulValue,
    getLevelLabel,
    getHookDirection,
    getHookTip,
    segmentCircleHit,
    getBoundaryLength,
    validateLevel
  };
});
