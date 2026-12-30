/*
 * 端到端试玩脚本（零依赖，Node 22+ + 本机 Chrome）
 *
 * 运行：node tests/e2e.mjs
 * 可选：set CHROME_PATH=... 指定浏览器；set SKIP_SHOTS=1 跳过截图。
 *
 * 它会真实启动 headless Chrome，用鼠标/键盘事件开始游戏、下钩、暂停、
 * 自动瞄准通关第一关、进商店买升级，并用 ?debug=1 的调试接口快速走到
 * 失败 / 通关 / 移动端布局分支，最后把关键画面写入 screenshots/。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9400 + Math.floor(Math.random() * 400);
const PROFILE = path.join(ROOT, '.tmp', 'e2e-profile-' + PORT);
const SHOTS = path.join(ROOT, 'screenshots');
const SHOT_ENABLED = process.env.SKIP_SHOTS !== '1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

if (!fs.existsSync(CHROME)) {
  throw new Error('找不到 Chrome：' + CHROME + '。请设置环境变量 CHROME_PATH。');
}

const browser = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--autoplay-policy=no-user-gesture-required',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + PROFILE,
  '--window-size=1440,900',
  'about:blank'
], { stdio: 'ignore' });

let ws = null;
let nextId = 1;
const pending = new Map();
const pageErrors = [];
let send = null;
let evaluate = null;

function fail(message) {
  throw new Error('E2E 断言失败：' + message);
}

async function waitForHttp(url, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch (error) { /* Chrome 还没起来 */ }
    await sleep(100);
  }
  throw new Error('Chrome 调试端口没有在限定时间内就绪');
}

async function waitForJs(expression, timeoutMs, label, intervalMs) {
  const started = Date.now();
  let last;
  while (Date.now() - started < (timeoutMs || 10000)) {
    try {
      last = await evaluate(expression);
      if (last) return last;
    } catch (error) {
      last = String(error);
    }
    await sleep(intervalMs || 80);
  }
  throw new Error('等待超时：' + (label || expression) + '（最后结果：' + JSON.stringify(last) + '）');
}

async function gameState() {
  return evaluate('JSON.parse(JSON.stringify(window.GoldRush.getState()))');
}

async function screenshot(name) {
  if (!SHOT_ENABLED) return;
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(result.data, 'base64'));
  console.log('  📸 screenshots/' + name);
}

async function mouseClick(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}

async function clickSelector(selector) {
  const point = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: el.textContent.trim(), disabled: !!el.disabled };
  })()`);
  if (!point) fail('找不到可点击元素：' + selector);
  if (point.disabled) fail('元素处于禁用状态，无法点击：' + selector + '（' + point.text + '）');
  await mouseClick(point.x, point.y);
  return point;
}

async function pressKey(key, code, vk) {
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk
  });
}

async function touchTap(x, y) {
  await send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]
  });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function setViewport(width, height, mobile, scale) {
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: scale || 1, mobile: !!mobile,
    screenWidth: width, screenHeight: height
  });
  await sleep(120);
}

async function waitForLoadAndGame() {
  await waitForJs("document.readyState === 'complete' && !!window.GoldRush", 12000, '页面加载完成');
  await waitForJs("window.GoldRush.getState().mode === 'menu'", 5000, '进入主菜单');
  await sleep(850);
}

async function reloadGame() {
  await send('Page.reload', { ignoreCache: true });
  await waitForLoadAndGame();
}

const AUTO_PLAY_JS = `(() => {
  if (window.__autoTimer) clearInterval(window.__autoTimer);
  const PIVOT = { x: 246, y: 250 };
  const VALUE = {
    diamond: 550, gold_large: 350, bag: 255, gold_medium: 180, gold_small: 80
  };
  function entry(obj, angle) {
    const dx = obj.x - PIVOT.x;
    const dy = obj.y - PIVOT.y;
    const dirx = Math.sin(angle);
    const diry = Math.cos(angle);
    const proj = dx * dirx + dy * diry;
    if (proj <= 0) return Infinity;
    const perp2 = dx * dx + dy * dy - proj * proj;
    const r = obj.hitRadius;
    if (perp2 > r * r) return Infinity;
    return proj - Math.sqrt(Math.max(0, r * r - perp2));
  }
  function boundaryLength(angle) {
    const dirx = Math.sin(angle);
    const diry = Math.cos(angle);
    let limit = 688;
    if (dirx > 0.000001) limit = Math.min(limit, (462 - PIVOT.x) / dirx);
    if (dirx < -0.000001) limit = Math.min(limit, (PIVOT.x - 18) / -dirx);
    if (diry > 0.000001) limit = Math.min(limit, (704 - PIVOT.y) / diry);
    return limit;
  }
  function chooseTarget(s) {
    let best = null;
    for (const obj of s.objects) {
      const base = VALUE[obj.type] || 0;
      if (!base) continue;
      const angle = Math.atan2(obj.x - PIVOT.x, obj.y - PIVOT.y);
      if (Math.abs(angle) > 1.04) continue;
      const own = entry(obj, angle);
      if (!Number.isFinite(own) || own > boundaryLength(angle) - 3) continue;
      let blocked = false;
      for (const other of s.objects) {
        if (other.id === obj.id) continue;
        if (entry(other, angle) < own - 0.5) { blocked = true; break; }
      }
      if (blocked) continue;
      if (!best || base > best.value) best = { angle, value: base, id: obj.id };
    }
    return best;
  }
  window.__autoTimer = setInterval(() => {
    const s = GoldRush.getState();
    if (s.mode !== 'playing' || s.pendingWin > 0 || s.timeUp) return;
    if (s.hook.state !== 'swing') return;
    const target = chooseTarget(s);
    if (!target) return;
    if (Math.abs(s.hook.angle - target.angle) < 0.032) {
      GoldRush.shoot();
    }
  }, 5);
  return true;
})()`;

async function stopAutoPlay() {
  await evaluate('(() => { if (window.__autoTimer) { clearInterval(window.__autoTimer); window.__autoTimer = 0; } return true; })()');
}

let exitCode = 0;

try {
  await waitForHttp('http://127.0.0.1:' + PORT + '/json/version', 15000);
  const targets = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
  const pageTarget = targets.find((target) => target.type === 'page');
  if (!pageTarget) throw new Error('没有找到 Chrome page target');

  ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id && pending.has(message.id)) {
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item.reject(new Error(JSON.stringify(message.error)));
      else item.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      pageErrors.push('Runtime.exceptionThrown: ' + JSON.stringify(message.params.exceptionDetails).slice(0, 1200));
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      pageErrors.push('console.error: ' + message.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 1200));
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      pageErrors.push('Log.error: ' + message.params.entry.text.slice(0, 1200));
    }
  });

  send = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error('页面内求值异常：' + JSON.stringify(result.exceptionDetails).slice(0, 1500));
    }
    return result.result ? result.result.value : undefined;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await setViewport(1440, 900, false, 1);
  const baseUrl = pathToFileURL(path.join(ROOT, 'index.html')).href + '?debug=1';
  await send('Page.navigate', { url: baseUrl });
  await waitForLoadAndGame();
  // 每次从头开始，清掉上一轮纪录和音效偏好
  await evaluate('(() => { try { localStorage.clear(); } catch (e) {} return true; })()');
  await reloadGame();

  console.log('1) 菜单与初始状态');
  let state = await gameState();
  assert.equal(state.mode, 'menu', '初始应为菜单模式');
  assert.equal(state.level, 1, '初始关卡应为第 1 关');
  assert.equal(state.target, 650, '第 1 关目标应为 650');
  assert.equal(state.timeMax, 60, '第 1 关初始时间应为 60 秒');
  assert.equal(state.overlayVisible, true, '菜单遮罩应显示');
  assert.equal(state.soundEnabled, true, '音效默认开启');
  const menuInfo = await evaluate(`(() => ({
    title: document.title,
    startText: document.querySelector('[data-action="start"]')?.textContent.trim(),
    codexIcons: document.querySelectorAll('.codex-grid canvas[data-icon]').length,
    titleVisible: document.querySelector('#start-title')?.getBoundingClientRect().width > 0,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    scrollH: document.documentElement.scrollHeight,
    innerH: window.innerHeight,
    activeText: document.activeElement?.textContent?.trim().slice(0, 20)
  }))()`);
  assert.equal(menuInfo.title, '黄金矿工 · 像素矿山', '页面标题');
  assert.match(menuInfo.startText, /开始挖矿/, '开始按钮文案');
  assert.equal(menuInfo.codexIcons, 6, '图鉴应有 6 个像素图标');
  assert.equal(menuInfo.titleVisible, true, '菜单标题应渲染');
  assert.ok(menuInfo.overflowX <= 1, '桌面端不应有横向滚动');
  assert.ok(menuInfo.scrollH <= menuInfo.innerH + 1, '1440×900 下应一屏放下（实际 ' + menuInfo.scrollH + 'px）');
  await screenshot('menu-desktop.png');

  console.log('2) 点击“开始挖矿”进入第 1 关');
  await clickSelector('[data-action="start"]');
  await waitForJs("window.GoldRush.getState().mode === 'playing' && !window.GoldRush.getState().overlayVisible", 3000, '开始游戏');
  state = await gameState();
  assert.equal(state.level, 1, '开始后应为第 1 关');
  assert.equal(state.timeLeft > 55, true, '开始后倒计时应运行');
  const uiAfterStart = await evaluate(`(() => ({
    covered: document.querySelector('#stage').classList.contains('is-covered'),
    hudVisible: getComputedStyle(document.querySelector('#hud')).visibility !== 'hidden',
    bannerTarget: GoldRush.getState() && document.querySelector('#overlay').hidden
  }))()`);
  assert.equal(uiAfterStart.covered, false, '游戏开始后遮罩类应移除');
  assert.equal(uiAfterStart.hudVisible, true, '游戏开始后 HUD 应可见');
  await sleep(2250);
  await screenshot('gameplay-level1.png');

  console.log('3) 真实键盘空格下钩');
  await pressKey(' ', 'Space', 32);
  await sleep(60);
  state = await gameState();
  assert.notEqual(state.hook.state, 'swing', '按空格后钩爪应离开摆动状态');
  assert.equal(state.mode, 'playing', '下钩后仍在游戏中');
  await waitForJs("['swing','shop','gameover'].includes(window.GoldRush.getState().hook.state) || window.GoldRush.getState().mode !== 'playing'", 9000, '钩爪回收', 80);
  if ((await gameState()).mode === 'playing') {
    await waitForJs("window.GoldRush.getState().hook.state === 'swing'", 5000, '钩爪回到摆动');
  }
  console.log('  空格下钩完成，当前得分：', (await gameState()).score);

  console.log('4) 真实键盘 P 暂停 / 继续 + 倒计时冻结');
  await pressKey('p', 'KeyP', 80);
  await waitForJs("window.GoldRush.getState().mode === 'paused'", 1500, '进入暂停');
  const pausedA = await gameState();
  await sleep(650);
  const pausedB = await gameState();
  assert.equal(pausedB.mode, 'paused', '暂停状态保持');
  assert.equal(pausedB.timeLeft, pausedA.timeLeft, '暂停时倒计时必须冻结');
  assert.equal(pausedB.overlayVisible, true, '暂停遮罩显示');
  assert.equal(pausedB.modalMode, 'paused', '暂停对话框');
  assert.equal(await evaluate("document.querySelector('#pause-btn').getAttribute('aria-label')"), '继续游戏', '暂停时顶栏按钮应改为“继续游戏”');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#pause-btn .icon-play')).display !== 'none'"), true, '暂停时顶栏应显示播放图标');
  await screenshot('pause.png');
  await pressKey('p', 'KeyP', 80);
  await waitForJs("window.GoldRush.getState().mode === 'playing'", 1500, '继续游戏');
  await sleep(120);
  const resumed = await gameState();
  assert.ok(resumed.timeLeft < pausedB.timeLeft, '继续后倒计时恢复');
  assert.equal(await evaluate("document.querySelector('#pause-btn').getAttribute('aria-label')"), '暂停游戏', '继续后顶栏按钮应恢复“暂停游戏”');

  console.log('5) 真实键盘 M 开关音效');
  await pressKey('m', 'KeyM', 77);
  await waitForJs("window.GoldRush.getState().soundEnabled === false", 1200, '音效关闭');
  assert.equal(await evaluate("document.querySelector('#sound-toggle').getAttribute('aria-pressed')"), 'false', '音效按钮 aria-pressed');
  await pressKey('m', 'KeyM', 77);
  await waitForJs("window.GoldRush.getState().soundEnabled === true", 1200, '音效开启');
  assert.equal(await evaluate("document.querySelector('#sound-toggle').getAttribute('aria-pressed')"), 'true', '音效按钮 aria-pressed 恢复');

  console.log('6) 自动瞄准通关第 1 关');
  const scoreBeforeAuto = (await gameState()).score;
  await evaluate(AUTO_PLAY_JS);
  let sawShop = false;
  const autoStart = Date.now();
  while (Date.now() - autoStart < 55000) {
    await sleep(200);
    state = await gameState();
    if (state.mode === 'shop') { sawShop = true; break; }
    if (state.mode !== 'playing') break;
  }
  await stopAutoPlay();
  state = await gameState();
  if (!sawShop) {
    fail('自动瞄准未能通关第 1 关：mode=' + state.mode + ' score=' + state.score + ' timeLeft=' + state.timeLeft + ' hook=' + state.hook.state);
  }
  console.log('  通关用时约 ' + ((Date.now() - autoStart) / 1000).toFixed(1) + ' 秒；得分 ' + state.score + '，剩余 ' + state.timeLeft.toFixed(1) + ' 秒');
  assert.equal(state.mode, 'shop', '达标后应进入商店');
  assert.ok(state.score >= 650, '通关得分不低于目标');
  assert.ok(state.timeLeft > 0, '提前达标应保留剩余时间');
  assert.ok(state.overlayVisible && state.modalMode === 'shop', '商店对话框显示');
  assert.ok(state.shop && state.shop.earned === state.score + state.shop.bonus, '结算：入账 = 淘金 + 时间奖励');
  assert.equal(state.shop.bonus, Math.floor(state.shop.timeLeft) * 3, '时间奖励 = 剩余整秒 × 3');
  assert.ok(state.shop.stars >= 1 && state.shop.stars <= 3, '星级范围 1~3');
  assert.equal(state.wallet, state.shop.earned, '第一关钱包应等于本关入账');
  assert.ok(state.score > scoreBeforeAuto || state.score >= 650, '自动瞄准有实际得分');
  await sleep(420);
  await screenshot('shop.png');

  console.log('7) 在商店购买“强力绞盘”并进入第 2 关');
  const beforeBuy = await gameState();
  const beforeShopDom = await evaluate(`(() => ({
    cards: document.querySelectorAll('.shop-card').length,
    buttons: document.querySelectorAll('.buy-btn').length,
    walletText: document.querySelector('.shop-head__wallet')?.textContent.trim(),
    nextText: document.querySelector('[data-action="next-level"]')?.textContent.trim()
  }))()`);
  assert.equal(beforeShopDom.cards, 3, '商店应有 3 张升级卡');
  assert.equal(beforeShopDom.buttons, 3, '商店应有 3 个购买按钮');
  assert.match(beforeShopDom.nextText, /进入第 2 关/, '下一关按钮文案');
  await clickSelector('button[data-upgrade="winch"]');
  await sleep(240);
  const afterBuy = await gameState();
  assert.equal(afterBuy.mode, 'shop', '购买后仍停留在商店');
  assert.equal(afterBuy.upgrades.winch, 1, '绞盘升到 1 级');
  assert.equal(beforeBuy.wallet - afterBuy.wallet, 140, '绞盘首级价格 140');
  assert.equal(afterBuy.modalMode, 'shop', '商店重绘后仍打开');
  await screenshot('shop-upgraded.png');
  const nextLabel = await evaluate("document.querySelector('[data-action=\"next-level\"]').textContent.trim()");
  await clickSelector('[data-action="next-level"]');
  await waitForJs("window.GoldRush.getState().mode === 'playing' && window.GoldRush.getState().levelIndex === 1 && !window.GoldRush.getState().overlayVisible", 3000, '进入第 2 关');
  state = await gameState();
  assert.equal(state.level, 2, '进入第 2 关');
  assert.equal(state.target, 1050, '第 2 关目标 1050');
  assert.equal(state.upgrades.winch, 1, '绞盘升级跨关保留');
  assert.equal(state.wallet, afterBuy.wallet, '钱包余额跨关保留');
  assert.equal(state.score, 0, '新关卡得分清零');
  console.log('  已进入第 2 关，钱包', state.wallet, '；按钮：', nextLabel);
  await sleep(260);

  console.log('8) 真实鼠标点击画布下钩');
  const canvasPoint = await evaluate(`(() => { const r = document.querySelector('#game-canvas').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height * 0.62) }; })()`);
  await mouseClick(canvasPoint.x, canvasPoint.y);
  await sleep(70);
  state = await gameState();
  assert.notEqual(state.hook.state, 'swing', '点击画布后钩爪应出发');
  await waitForJs("window.GoldRush.getState().mode !== 'playing' || window.GoldRush.getState().hook.state === 'swing'", 9000, '第 2 关首次下钩结束', 90);
  if ((await gameState()).mode === 'playing') {
    await waitForJs("window.GoldRush.getState().hook.state === 'swing'", 5000, '第 2 关钩爪回摆');
  }

  console.log('9) 跳到第 5 关检查高密度矿图');
  assert.equal(await evaluate('GoldRushDebug.skipToLevel(5)'), true, '调试跳关');
  await sleep(80);
  state = await gameState();
  assert.equal(state.level, 5, '调试后为第 5 关');
  assert.equal(state.objects.length, 29, '第 5 关应有 29 个物品');
  assert.equal(state.target, 2450, '第 5 关目标 2450');
  await sleep(2250);
  await screenshot('gameplay-level5.png');

  console.log('10) 失败 / 重试流程');
  assert.equal(await evaluate('GoldRushDebug.fail()'), true, '调试触发失败');
  await waitForJs("window.GoldRush.getState().mode === 'gameover'", 2000, '进入失败画面');
  state = await gameState();
  assert.equal(state.modalMode, 'gameover', '失败对话框');
  assert.equal(state.timeLeft, 0, '失败时时间为 0');
  assert.ok(state.score < state.target, '失败时得分低于目标');
  await sleep(420);
  await screenshot('gameover.png');
  await clickSelector('[data-action="retry"]');
  await waitForJs("window.GoldRush.getState().mode === 'playing' && window.GoldRush.getState().levelIndex === 4", 2500, '重试第 5 关');
  state = await gameState();
  assert.equal(state.score, 0, '重试后本关得分清零');
  assert.equal(state.upgrades.winch, 1, '重试保留装备');
  assert.ok(state.timeLeft > state.timeMax - 2.5, '重试恢复完整时间');
  assert.ok(state.objects.length === 29, '重试恢复完整矿图');
  await sleep(250);

  console.log('11) 第 5 关过关 -> 通关画面 -> 再挖一轮');
  assert.equal(await evaluate('GoldRushDebug.win()'), true, '调试完成第 5 关');
  await waitForJs("window.GoldRush.getState().mode === 'shop'", 2500, '第 5 关过关商店');
  state = await gameState();
  assert.equal(state.modalMode, 'shop', '第 5 关过关仍进入商店');
  assert.match(await evaluate("document.querySelector('[data-action=\"next-level\"]').textContent.trim()"), /查看通关战绩/, '最终关按钮为查看战绩');
  await clickSelector('[data-action="next-level"]');
  await waitForJs("window.GoldRush.getState().mode === 'victory'", 2500, '进入通关画面');
  state = await gameState();
  assert.equal(state.modalMode, 'victory', '通关对话框');
  assert.equal(state.run.cleared, 5, 'run.cleared 应为 5');
  assert.equal(state.records.bestCleared, 5, '最佳纪录应为五关通关');
  assert.ok(state.records.bestEarned >= state.run.totalEarned - 0.001, '最佳收入已更新');
  const victorySide = await evaluate(`(() => ({
    heading: document.querySelector('#mission-heading').textContent.trim(),
    badge: document.querySelector('#mission-badge').textContent.trim(),
    name: document.querySelector('#mission-name').textContent.trim(),
    targetLabel: document.querySelector('#mission-label-target').textContent.trim(),
    remaining: document.querySelector('#mission-remaining').textContent.trim()
  }))()`);
  assert.equal(victorySide.heading, '本局战绩', '通关后侧栏标题应切换为战绩');
  assert.equal(victorySide.badge, 'ALL CLEAR', '通关后侧栏徽章应切换为 ALL CLEAR');
  assert.match(victorySide.name, /五关通关/, '通关后侧栏名称应显示通关状态');
  assert.equal(victorySide.targetLabel, '累计入账', '通关后侧栏读法应切为战绩');
  assert.equal(victorySide.remaining, '5 / 5', '通关后侧栏应显示 5 / 5');
  await sleep(520);
  await screenshot('victory.png');
  await clickSelector('[data-action="victory-restart"]');
  await waitForJs("window.GoldRush.getState().mode === 'playing' && window.GoldRush.getState().levelIndex === 0 && !window.GoldRush.getState().overlayVisible", 3000, '再挖一轮');
  state = await gameState();
  assert.equal(state.level, 1, '新一轮回到第 1 关');
  assert.equal(state.wallet, 0, '新一轮钱包清零');
  assert.deepEqual(state.upgrades, { winch: 0, hourglass: 0, clover: 0 }, '新一轮装备清零');
  assert.equal(state.score, 0, '新一轮得分清零');
  assert.equal(await evaluate("document.querySelector('#mission-label-target').textContent.trim()"), '目标金额', '新一轮侧栏标签应恢复');
  assert.equal(await evaluate("document.querySelector('#mission-badge').textContent.trim()"), 'LV.1', '新一轮侧栏徽章应恢复');
  assert.equal(await evaluate("document.querySelector('#mission-heading').textContent.trim()"), '本关任务', '新一轮侧栏标题应恢复');

  console.log('12) 检查 1366×768 桌面视口一屏容纳');
  await setViewport(1366, 768, false, 1);
  await sleep(200);
  const fit768 = await evaluate(`(() => ({ overflowX: document.documentElement.scrollWidth - window.innerWidth, scrollH: document.documentElement.scrollHeight, innerH: window.innerHeight }))()`);
  assert.ok(fit768.overflowX <= 1, '1366×768 不应横向滚动');
  assert.ok(fit768.scrollH <= fit768.innerH + 1, '1366×768 应一屏容纳（实际 ' + fit768.scrollH + 'px）');

  console.log('13) 移动端 390×844 布局与触摸入口');
  await setViewport(390, 844, true, 2);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await evaluate('(() => { try { localStorage.clear(); } catch (e) {} return true; })()');
  await reloadGame();
  state = await gameState();
  assert.equal(state.mode, 'menu', '移动端加载后应回到菜单');
  const mobileMenu = await evaluate(`(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const start = document.querySelector('[data-action="start"]').getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      stageW: Math.round(stage.width), stageH: Math.round(stage.height),
      innerW: window.innerWidth, innerH: window.innerHeight,
      startVisible: start.top >= 0 && start.bottom <= window.innerHeight,
      sidebarTop: Math.round(document.querySelector('.sidebar').getBoundingClientRect().top),
      stageBottom: Math.round(stage.bottom)
    };
  })()`);
  assert.ok(mobileMenu.overflowX <= 1, '移动端不应有横向滚动');
  assert.ok(mobileMenu.stageW <= 390 - 16, '移动端舞台不超过视口宽度');
  assert.ok(mobileMenu.sidebarTop >= mobileMenu.stageBottom, '移动端侧栏应排在舞台下方');
  assert.equal(mobileMenu.startVisible, true, '移动端开始按钮应直接可见');
  await screenshot('menu-mobile.png');
  await clickSelector('[data-action="start"]');
  await waitForJs("window.GoldRush.getState().mode === 'playing' && !window.GoldRush.getState().overlayVisible", 3000, '移动端开始游戏');
  await sleep(2250);
  const mobileGame = await evaluate(`(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const chips = Array.from(document.querySelectorAll('.hud-chip')).map((el) => el.getBoundingClientRect());
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      chipsInside: chips.every((r) => r.left >= stage.left - 1 && r.right <= stage.right + 1 && r.top >= stage.top - 1 && r.bottom <= stage.bottom + 1),
      canvasW: Math.round(document.querySelector('#game-canvas').getBoundingClientRect().width),
      stageW: Math.round(stage.width)
    };
  })()`);
  assert.ok(mobileGame.overflowX <= 1, '移动端游戏中不应有横向滚动');
  assert.equal(mobileGame.chipsInside, true, '移动端 HUD 三个信息块应都在舞台内');
  assert.ok(Math.abs(mobileGame.canvasW - (mobileGame.stageW - 8)) <= 2, 'canvas 应填满舞台内容区');
  await screenshot('gameplay-mobile.png');
  // 真实触摸事件下钩：pointerdown(pointerType=touch) 与键盘走同一个 attemptShoot 入口
  const touchPoint = await evaluate(`(() => { const r = document.querySelector('#game-canvas').getBoundingClientRect(); return { x: Math.round(r.left + r.width * 0.45), y: Math.round(r.top + r.height * 0.6) }; })()`);
  await touchTap(touchPoint.x, touchPoint.y);
  await sleep(80);
  state = await gameState();
  assert.notEqual(state.hook.state, 'swing', '移动端触摸画布下钩应生效');

  console.log('14) 移动端商店与 320px 极窄视口');
  // 等这一钩收回，确保进入商店前不在空中
  await waitForJs("window.GoldRush.getState().mode !== 'playing' || window.GoldRush.getState().hook.state === 'swing'", 9000, '移动端首钩结束', 90);
  if ((await gameState()).mode === 'playing' && (await gameState()).hook.state !== 'swing') {
    await waitForJs("window.GoldRush.getState().hook.state === 'swing'", 5000, '移动端钩爪回摆');
  }
  assert.equal(await evaluate('GoldRushDebug.skipToLevel(5)'), true, '移动端跳到第 5 关');
  await sleep(2200);
  assert.equal(await evaluate('GoldRushDebug.win()'), true, '移动端完成第 5 关');
  await waitForJs("window.GoldRush.getState().mode === 'shop'", 2500, '移动端过关商店');
  await sleep(450);
  const mobileShop = await evaluate(`(() => {
    const overlay = document.querySelector('#overlay');
    const dialog = overlay.querySelector('.dialog');
    const r = dialog.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      dialogInsideX: r.left >= 0 && r.right <= window.innerWidth + 1,
      scrollable: overlay.scrollHeight > overlay.clientHeight,
      overlayClientH: overlay.clientHeight,
      dialogH: Math.round(r.height),
      buyButtons: overlay.querySelectorAll('.buy-btn').length
    };
  })()`);
  assert.ok(mobileShop.overflowX <= 1, '移动端商店不应横向溢出');
  assert.equal(mobileShop.dialogInsideX, true, '移动端商店应在视口宽度内');
  assert.equal(mobileShop.buyButtons, 3, '移动端商店仍有 3 个购买按钮');
  await screenshot('shop-mobile.png');
  await setViewport(320, 568, true, 2);
  await sleep(250);
  const tiny = await evaluate(`(() => {
    const overlay = document.querySelector('#overlay');
    const dialog = overlay.querySelector('.dialog');
    const r = dialog.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      dialogLeft: Math.round(r.left), dialogRight: Math.round(r.right), innerW: window.innerWidth,
      overlayScrollable: overlay.scrollHeight > overlay.clientHeight
    };
  })()`);
  assert.ok(tiny.overflowX <= 1, '320px 视口不应横向滚动');
  assert.ok(tiny.dialogLeft >= 0 && tiny.dialogRight <= tiny.innerW, '320px 下商店对话框不超出视口');
  assert.equal(tiny.overlayScrollable, true, '极窄视口下商店应可在遮罩内滚动查看');
  await screenshot('shop-mobile-320.png');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });

  if (pageErrors.length) {
    throw new Error('页面中出现了以下错误：\n' + pageErrors.join('\n'));
  }
  console.log('\n全部端到端检查通过 ✅');
} catch (error) {
  exitCode = 1;
  console.error('\n❌ ' + (error && error.stack ? error.stack : error));
  if (pageErrors.length) console.error('页面错误：\n' + pageErrors.join('\n'));
} finally {
  try { if (ws) ws.close(); } catch (error) { /* ignore */ }
  browser.kill();
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (error) { /* ignore */ }
  process.exit(exitCode);
}
