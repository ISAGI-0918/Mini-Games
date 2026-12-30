/*
 * 黄金矿工 · 像素矿山 — 规则层回归测试
 * 运行：node tests/core.test.cjs   （零依赖）
 */
'use strict';

const assert = require('node:assert/strict');
const Core = require('../js/core.js');

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ✓ ' + name);
  } catch (error) {
    failures.push({ name, error });
    console.error('  ✗ ' + name + '\n    ' + (error && error.message ? error.message : error));
  }
}

function approx(actual, expected, epsilon, message) {
  assert.ok(
    Math.abs(actual - expected) <= (epsilon === undefined ? 1e-9 : epsilon),
    (message || '数值不接近') + '：期望 ' + expected + '，实际 ' + actual
  );
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

console.log('\n基础数据');

test('棋盘尺寸与钩爪基准参数符合 2:3 像素画布', () => {
  assert.deepEqual(Core.VIEW, { width: 480, height: 720 });
  assert.deepEqual(Core.PIVOT, { x: 246, y: 250 });
  assert.equal(Core.HOOK.minLength, 50);
  assert.equal(Core.HOOK.shootSpeed, 640);
  assert.equal(Core.HOOK.returnSpeed, 720);
  assert.equal(Core.TIME_BONUS_RATE, 3);
  assert.ok(Core.HOOK.swingAmplitude > 0.8 && Core.HOOK.swingAmplitude < 1.4);
});

test('共 5 关，目标、限时、种子与名称完整且冻结', () => {
  assert.equal(Core.LEVELS.length, 5);
  assert.equal(Core.MAX_LEVEL, 5);
  assert.deepEqual(Core.LEVELS.map((l) => l.target), [650, 1050, 1500, 1950, 2450]);
  assert.deepEqual(Core.LEVELS.map((l) => l.time), [60, 60, 58, 58, 56]);
  const seeds = Core.LEVELS.map((l) => l.seed);
  assert.equal(new Set(seeds).size, 5, '五个关卡的随机种子必须互不相同');
  for (const level of Core.LEVELS) {
    assert.ok(level.name.length >= 2, '关卡名不能为空');
    assert.ok(level.tip.length >= 6, '关卡提示不能为空');
    assert.ok(Object.isFrozen(level), '关卡定义应冻结');
  }
});

test('物品图鉴：8 种物品，字段完整，隐藏袋没有公开基础价值', () => {
  const keys = Object.keys(Core.ITEM_TYPES);
  assert.equal(keys.length, 8);
  for (const key of keys) {
    const item = Core.ITEM_TYPES[key];
    assert.ok(item.name && item.sprite, key + ' 缺少名称或精灵');
    assert.ok(item.scale > 0 && item.weight > 0, key + ' 的缩放或重量非法');
    assert.ok(item.hitRadius > 0 && item.spaceRadius >= item.hitRadius, key + ' 的碰撞/占位半径非法');
    assert.ok(Array.isArray(item.depth) && item.depth[0] < item.depth[1], key + ' 的深度范围非法');
    assert.equal(item.colors.length, 3, key + ' 应提供 3 个粒子色');
    const size = Core.SPRITE_SIZE[item.sprite];
    assert.ok(size && size.w > 0 && size.h > 0, key + ' 引用了不存在的精灵尺寸');
  }
  assert.equal(Core.ITEM_TYPES.bag.hidden, true);
  assert.equal(Core.ITEM_TYPES.bag.baseValue, 0);
  assert.equal(Core.ITEM_TYPES.diamond.baseValue, 550);
  assert.equal(Core.ITEM_TYPES.gold_large.baseValue, 350);
  const weights = keys.map((k) => Core.ITEM_TYPES[k].weight);
  assert.ok(weights.every((w) => w >= 1 && w <= 5), '重量应保持在 1~5 的可玩区间');
});

test('升级项：3 个，各 3 级，价格递增且满级后无价', () => {
  assert.deepEqual(Core.UPGRADE_KEYS, ['winch', 'hourglass', 'clover']);
  assert.equal(Core.UPGRADES.winch.costs.length, 3);
  assert.equal(Core.UPGRADES.hourglass.costs.length, 3);
  assert.equal(Core.UPGRADES.clover.costs.length, 3);
  for (const key of Core.UPGRADE_KEYS) {
    const def = Core.UPGRADES[key];
    assert.equal(def.max, 3);
    assert.ok(def.costs[0] < def.costs[1] && def.costs[1] < def.costs[2], key + ' 价格必须严格递增');
    assert.equal(Core.getUpgradeCost(key, 0), def.costs[0]);
    assert.equal(Core.getUpgradeCost(key, 1), def.costs[1]);
    assert.equal(Core.getUpgradeCost(key, 2), def.costs[2]);
    assert.equal(Core.getUpgradeCost(key, 3), null);
  }
  assert.equal(Core.getUpgradeCost('unknown', 0), null);
  assert.equal(Core.getUpgradeCost('winch', 9), null);
});

test('createUpgrades 每次返回独立对象', () => {
  const a = Core.createUpgrades();
  const b = Core.createUpgrades();
  assert.deepEqual(a, { winch: 0, hourglass: 0, clover: 0 });
  a.winch = 2;
  assert.equal(b.winch, 0, '修改一个对象不应污染另一个');
  assert.equal(Core.createUpgrades().winch, 0);
});

console.log('\n数值与公式');

test('四叶草价值倍率与取整规则', () => {
  assert.equal(Core.getValueMultiplier({ clover: 0 }), 1);
  approx(Core.getValueMultiplier({ clover: 1 }), 1.15);
  approx(Core.getValueMultiplier({ clover: 3 }), 1.45);
  assert.equal(Core.roundToFive(0), 0);
  assert.equal(Core.roundToFive(92.4), 90);
  assert.equal(Core.roundToFive(92.5), 95);
  assert.equal(Core.roundToFive(116), 115);
  assert.equal(Core.roundToFive(-8), 0);
});

test('物品结算价值随四叶草提升，神秘袋按隐藏价值结算', () => {
  const base = { type: 'gold_small' };
  assert.equal(Core.getItemValue(base, { clover: 0 }), 80);
  assert.equal(Core.getItemValue(base, { clover: 1 }), 90);
  assert.equal(Core.getItemValue(base, { clover: 3 }), 115);
  assert.equal(Core.getItemValue({ type: 'gold_large' }, { clover: 1 }), 405);
  assert.equal(Core.getItemValue({ type: 'diamond' }, { clover: 1 }), 635);
  assert.equal(Core.getItemValue({ type: 'diamond' }, { clover: 3 }), 800);
  assert.equal(Core.getItemValue({ type: 'rock_large' }, { clover: 3 }), 60);
  const bag = { type: 'bag', secretValue: 300 };
  assert.equal(Core.getItemValue(bag, { clover: 0 }), 300);
  assert.equal(Core.getItemValue(bag, { clover: 1 }), 345);
  const generatedBag = Core.generateLevel(0).objects.find((o) => o.type === 'bag');
  assert.ok(generatedBag, '第 1 关应有神秘袋');
  assert.equal('hidden' in generatedBag, false, '生成器不应在实例上冗余 hidden 字段');
  assert.equal(
    Core.getItemValue(generatedBag, { clover: 0 }),
    generatedBag.secretValue,
    '生成器产出的神秘袋必须按 secretValue 结算，而不是 baseValue=0'
  );
  assert.equal(Core.getItemValue({ type: 'unknown' }, { clover: 0 }), 0);
  assert.equal(Core.getItemValue({}, { clover: 0 }), 0);
});

test('加时沙漏：每级 +8 秒，逐关生效', () => {
  assert.equal(Core.getStartTime(0, { hourglass: 0 }), 60);
  assert.equal(Core.getStartTime(0, { hourglass: 2 }), 76);
  assert.equal(Core.getStartTime(4, { hourglass: 3 }), 80);
  assert.equal(Core.getStartTime(2, { hourglass: 1 }), 66);
  assert.equal(Core.getStartTime(99, { hourglass: 3 }), 0);
});

test('收钩速度：越重越慢，绞盘按 18%/级 提升', () => {
  const light = Core.getPullSpeed(1.1, { winch: 0 });
  const medium = Core.getPullSpeed(2.1, { winch: 0 });
  const large = Core.getPullSpeed(3.6, { winch: 0 });
  const rock = Core.getPullSpeed(4.8, { winch: 0 });
  assert.ok(light > medium && medium > large && large > rock, '收钩速度应随重量严格递减');
  approx(Core.getPullSpeed(1.2, { winch: 0 }), 540 / 0.93, 1e-9);
  approx(Core.getPullSpeed(1.2, { winch: 1 }), (540 / 0.93) * 1.18, 1e-9);
  approx(Core.getPullSpeed(1.2, { winch: 3 }), (540 / 0.93) * 1.54, 1e-9);
  approx(Core.getPullSpeed(4.8, { winch: 3 }), (540 / 2.37) * 1.54, 1e-9);
  assert.ok(Core.getPullSpeed(4.8, { winch: 3 }) < 400, '满级后巨石仍然应该是慢的');
  assert.ok(Core.getPullSpeed(1.2, { winch: 3 }) > Core.HOOK.shootSpeed * 0.9);
});

test('时间奖励：每个完整剩余秒 × 3，向下取整', () => {
  assert.equal(Core.getTimeBonus(0), 0);
  assert.equal(Core.getTimeBonus(0.99), 0);
  assert.equal(Core.getTimeBonus(1), 3);
  assert.equal(Core.getTimeBonus(23.9), 69);
  assert.equal(Core.getTimeBonus(60), 180);
  assert.equal(Core.getTimeBonus(-5), 0);
  assert.equal(Core.getTimeBonus(1e-7), 0, '浮点误差不应多送 1 秒');
});

test('星级评价阈值：25% 与 10%', () => {
  assert.equal(Core.getStars(15, 60), 3);
  assert.equal(Core.getStars(14.999, 60), 2);
  assert.equal(Core.getStars(6, 60), 2);
  assert.equal(Core.getStars(5.999, 60), 1);
  assert.equal(Core.getStars(0, 60), 1);
  assert.equal(Core.getStars(20, 80), 3);
  assert.equal(Core.getStars(8, 80), 2);
  assert.equal(Core.getStars(4, 80), 1);
});

test('mulberry32 可复现、范围正确且不同种子不同序列', () => {
  const a = Core.mulberry32(42);
  const b = Core.mulberry32(42);
  const c = Core.mulberry32(43);
  const seqA = Array.from({ length: 16 }, () => a());
  const seqB = Array.from({ length: 16 }, () => b());
  const seqC = Array.from({ length: 16 }, () => c());
  assert.deepEqual(seqA, seqB, '同一种子必须得到同一序列');
  assert.notDeepEqual(seqA, seqC, '不同种子应得到不同序列');
  assert.ok(seqA.every((v) => v >= 0 && v < 1), '随机数必须落在 [0, 1)');
  assert.ok(new Set(seqA).size > 8, '序列不应退化');
});

test('shuffle 不修改入参并保留全部元素', () => {
  const source = [1, 2, 3, 4, 5, 6, 7, 8];
  const snapshot = source.slice();
  const result = Core.shuffle(source, Core.mulberry32(7));
  assert.deepEqual(source, snapshot, '原数组不应被修改');
  assert.notEqual(result, source, '应返回新数组');
  assert.deepEqual(result.slice().sort((x, y) => x - y), snapshot, '不应丢失或重复元素');
});

console.log('\n关卡生成');

test('五关全部通过 validateLevel 校验（边界、深度、数量、压叠、价值）', () => {
  for (let i = 0; i < Core.MAX_LEVEL; i += 1) {
    const problems = Core.validateLevel(i);
    assert.deepEqual(problems, [], '第 ' + (i + 1) + ' 关存在问题：' + JSON.stringify(problems));
  }
  assert.deepEqual(Core.validateLevel(-1), ['未知关卡']);
  assert.deepEqual(Core.validateLevel(5), ['未知关卡']);
});

test('每关物品数量、类型与 haul 配置一致，账面价值足以支撑目标', () => {
  for (let i = 0; i < Core.MAX_LEVEL; i += 1) {
    const level = Core.LEVELS[i];
    const generated = Core.generateLevel(i);
    assert.equal(generated.index, i);
    const counts = {};
    for (const item of generated.objects) counts[item.type] = (counts[item.type] || 0) + 1;
    for (const type of Object.keys(level.haul)) {
      assert.equal(counts[type], level.haul[type], '第 ' + (i + 1) + ' 关 ' + type + ' 数量不符');
    }
    assert.equal(Object.keys(counts).length, Object.keys(level.haul).length);
    const total = Core.getBaseHaulValue(i);
    assert.ok(total >= level.target * 1.4, '第 ' + (i + 1) + ' 关账面总值偏低');
    assert.equal(Core.getBaseHaulValue(99), 0);
    assert.equal(generated.objects.length, Object.values(level.haul).reduce((a, b) => a + b, 0));
  }
  assert.deepEqual(
    Array.from({ length: 5 }, (_, i) => Core.generateLevel(i).objects.length),
    [13, 20, 22, 26, 29]
  );
});

test('同一关重复生成完全一致，修改结果不会污染下一次生成', () => {
  for (let i = 0; i < Core.MAX_LEVEL; i += 1) {
    const first = Core.generateLevel(i);
    const second = Core.generateLevel(i);
    assert.deepEqual(plain(second), plain(first), '第 ' + (i + 1) + ' 关必须可复现');
    assert.notEqual(first, second, '每次应返回新对象');
    assert.notEqual(first.objects, second.objects, '物品数组应是新数组');
    first.objects[0].x = -999;
    first.objects.pop();
    const third = Core.generateLevel(i);
    assert.deepEqual(plain(third), plain(second), '修改旧结果不应影响后续生成');
  }
});

test('物品 ID 连续，坐标与深度在允许范围内，且没有压叠', () => {
  for (let i = 0; i < Core.MAX_LEVEL; i += 1) {
    const objects = Core.generateLevel(i).objects;
    assert.deepEqual(objects.map((o) => o.id), objects.map((_, index) => index), 'ID 应从 0 连续递增');
    for (const obj of objects) {
      const spec = Core.ITEM_TYPES[obj.type];
      assert.ok(Number.isFinite(obj.x) && Number.isFinite(obj.y));
      assert.ok(obj.y >= spec.depth[0] && obj.y <= spec.depth[1], obj.type + ' 超出深度范围');
      assert.ok(obj.x - spec.spaceRadius >= Core.PLACEMENT_BOUNDS.left, obj.type + ' 越过左矿壁');
      assert.ok(obj.x + spec.spaceRadius <= Core.PLACEMENT_BOUNDS.right, obj.type + ' 越过右矿壁');
      assert.ok(obj.y - spec.spaceRadius >= Core.PLACEMENT_BOUNDS.top, obj.type + ' 越过表土层');
      assert.ok(obj.y + spec.spaceRadius <= Core.PLACEMENT_BOUNDS.bottom, obj.type + ' 越过矿底');
      assert.ok(obj.phase >= 0 && obj.phase < Math.PI * 2, '闪光相位应在 [0, 2π)');
    }
    for (let a = 0; a < objects.length; a += 1) {
      for (let b = a + 1; b < objects.length; b += 1) {
        const left = objects[a];
        const right = objects[b];
        const gap = Core.ITEM_TYPES[left.type].spaceRadius + Core.ITEM_TYPES[right.type].spaceRadius + 4;
        const distance = Math.hypot(left.x - right.x, left.y - right.y);
        assert.ok(distance >= gap, '物品压叠：' + left.type + '#' + left.id + ' 与 ' + right.type + '#' + right.id);
      }
    }
  }
});

test('神秘袋的价值在 100~460 之间且为 10 的倍数，普通物品不带 secretValue', () => {
  const seen = new Set();
  for (let i = 0; i < Core.MAX_LEVEL; i += 1) {
    for (const obj of Core.generateLevel(i).objects) {
      const spec = Core.ITEM_TYPES[obj.type];
      if (spec.hidden) {
        assert.equal(obj.baseValue, 0);
        assert.ok(Number.isInteger(obj.secretValue), '神秘袋隐藏价值应为整数');
        assert.ok(obj.secretValue >= 100 && obj.secretValue <= 460, '神秘袋价值越界：' + obj.secretValue);
        assert.equal(obj.secretValue % 10, 0, '神秘袋价值应为 10 的倍数');
        seen.add(obj.secretValue);
      } else {
        assert.equal(obj.secretValue, null, '普通物品不应带 secretValue');
        assert.equal(obj.baseValue, spec.baseValue);
      }
    }
  }
  assert.ok(seen.size >= 8, '五关的神秘袋应出现足够多样的价值');
});

test('关卡顺序遵循“高价值先放、石头骨头填空”的稳定策略', () => {
  const order = Core.generateLevel(4).objects.map((o) => o.type);
  const firstRock = Math.min(
    order.indexOf('rock_large') === -1 ? Infinity : order.indexOf('rock_large'),
    order.indexOf('rock_small') === -1 ? Infinity : order.indexOf('rock_small')
  );
  const lastValuable = Math.max(order.lastIndexOf('diamond'), order.lastIndexOf('gold_large'), order.lastIndexOf('gold_medium'));
  assert.ok(lastValuable < firstRock, '高价值物品应先于石头放置');
});

console.log('\n钩爪几何与碰撞');

test('钩爪方向与端点坐标公式正确', () => {
  assert.deepEqual(Core.getHookDirection(0), { x: 0, y: 1 });
  approx(Core.getHookDirection(Math.PI / 2).x, 1, 1e-12);
  approx(Core.getHookDirection(Math.PI / 2).y, 0, 1e-12);
  const right = Core.getHookDirection(0.6);
  const left = Core.getHookDirection(-0.6);
  approx(right.x, -left.x, 1e-12);
  approx(right.y, left.y, 1e-12);
  const tip = Core.getHookTip(0, 50);
  approx(tip.x, 246, 1e-12);
  approx(tip.y, 300, 1e-12);
  const diag = Core.getHookTip(Math.PI / 4, 100);
  approx(diag.x, 246 + 100 * Math.SQRT1_2, 1e-9);
  approx(diag.y, 250 + 100 * Math.SQRT1_2, 1e-9);
  approx(diag.dx, Math.sin(Math.PI / 4), 1e-12);
  approx(diag.dy, Math.cos(Math.PI / 4), 1e-12);
});

test('边界长度：竖直 454，斜向不越界，且永远不小于最短绳长', () => {
  approx(Core.getBoundaryLength(0), 454, 1e-9);
  approx(Core.getBoundaryLength(Math.PI / 4), (462 - 246) / Math.sin(Math.PI / 4), 1e-9);
  for (let i = 0; i <= 44; i += 1) {
    const angle = -Core.HOOK.swingAmplitude + (2 * Core.HOOK.swingAmplitude * i) / 44;
    const length = Core.getBoundaryLength(angle);
    assert.ok(length >= Core.HOOK.minLength, '边界长度不应短于最短绳长');
    assert.ok(length <= Core.HOOK.maxLength, '边界长度不应超过最大绳长');
    const tip = Core.getHookTip(angle, length);
    assert.ok(tip.x >= 18 - 1e-6 && tip.x <= 462 + 1e-6, 'x 越界：' + tip.x);
    assert.ok(tip.y <= 704 + 1e-6, 'y 越界：' + tip.y);
    // 再多伸 1px 就必然越过某条边界或达到最大绳长
    const extra = Core.getHookTip(angle, length + 1);
    const hitMax = length + 1 >= Core.HOOK.maxLength;
    const leavesStage = extra.x < 18 - 1e-6 || extra.x > 462 + 1e-6 || extra.y > 704 + 1e-6;
    assert.ok(hitMax || leavesStage, '边界长度没有贴住可用极限');
  }
});

test('线段与圆求交：命中、错过、相切、起点在圆内、圆在身后', () => {
  approx(Core.segmentCircleHit(0, 0, 10, 0, 5, 0, 2), 0.3, 1e-12);
  approx(Core.segmentCircleHit(0, 0, 10, 0, 5, 5, 2), null);
  approx(Core.segmentCircleHit(0, 0, 10, 0, 5, 2, 2), 0.5, 1e-12);
  approx(Core.segmentCircleHit(0, 0, 10, 0, 11, 0, 2), 0.9, 1e-12, '应返回进入圆时的 t');
  approx(Core.segmentCircleHit(0, 0, 10, 0, 5, 0, 10), 0, 1e-12, '起点在圆内时返回 0');
  approx(Core.segmentCircleHit(0, 0, 10, 0, -5, 0, 2), null, 1e-12);
  approx(Core.segmentCircleHit(0, 0, 0, 0, 1, 1, 2), null, 1e-12, '零长度线段不命中');
  approx(Core.segmentCircleHit(0, 0, 10, 0, 5, 0, 2.5), 0.25, 1e-12);
});

test('第 1 关钻石可以被从枢轴沿中心方向的一钩命中', () => {
  const objects = Core.generateLevel(0).objects;
  const diamond = objects.find((o) => o.type === 'diamond');
  assert.ok(diamond, '第 1 关应有钻石');
  const angle = Math.atan2(diamond.x - Core.PIVOT.x, diamond.y - Core.PIVOT.y);
  assert.ok(Math.abs(angle) <= Core.HOOK.swingAmplitude, '钻石应在摆动范围内');
  const hit = Core.segmentCircleHit(
    Core.PIVOT.x, Core.PIVOT.y,
    diamond.x, diamond.y,
    diamond.x, diamond.y, Core.ITEM_TYPES.diamond.hitRadius
  );
  assert.ok(hit !== null && hit > 0 && hit < 1, '中心方向的线段必然穿过钻石碰撞圆');
  const tip = Core.getHookTip(angle, Core.getBoundaryLength(angle));
  assert.ok(Math.hypot(tip.x - diamond.x, tip.y - diamond.y) > 100, '实际边界应远在钻石之后');
});

test('getLevelLabel 输出“第 N 关 · 名称”', () => {
  assert.equal(Core.getLevelLabel(0), '第 1 关 · 初探矿脉');
  assert.equal(Core.getLevelLabel(4), '第 5 关 · 黄金矿主');
});

console.log('\n' + '-'.repeat(56));
if (failures.length) {
  console.error('失败 ' + failures.length + ' 项，通过 ' + passed + ' 项。');
  process.exitCode = 1;
} else {
  console.log('全部 ' + passed + ' 项规则测试通过 ✅');
}
