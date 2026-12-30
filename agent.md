# agent.md — 黄金矿工 · 像素矿山

> 给接手这个仓库的 AI Agent（以及人类开发者）的工作手册。先读这一页，再动手改。
> 最后核对：2026-12-30 · 规则测试 24 项通过 · Chrome 端到端测试通过。

## 1. 项目是什么

零依赖、纯前端、固定 480×720 Canvas 的 **像素风黄金矿工** 小游戏。玩家操纵会左右摆动的钩爪，在倒计时内把金块、钻石、神秘袋拉上来，达到目标金额后过关，在矿工商店升级装备，连续通过 5 关。视觉必须有 **蓝天、白云、像素矿工**；矿工是 **勒布朗·詹姆斯** 的像素形象（白色头带、络腮胡、紫金 23 号球衣、黑色护臂、紫金球鞋），音效由 Web Audio API 实时合成。

- 游玩入口：`index.html`（双击即可，`file://` 可用，也可用任意静态服务器）。
- 当前没有 npm / 打包器 / 远程字体 / 图片资源 / 网络请求。保持这一点，除非任务明确要求引入构建链。
- 游戏界面语言：简体中文。像素街机标签（`MINI ARCADE`、`PIXEL GOLD RUSH`、`LEVEL CLEAR` 等）用英文点阵/等宽风格。

## 2. 环境与命令

本机（DSH Windows 工作区）提示：

- 仓库：`D:\Mini-Games`
- 若 `node` 不在 PATH，用 `C:\Users\Lenovo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`，或先调用 `load_workspace_dependencies` 获取运行时路径。
- Chrome：`C:\Program Files\Google\Chrome\Application\chrome.exe`；其他机器用 `CHROME_PATH` 指定。
- Python 可用 `python -m http.server 8080` 起本地服务器。

常用命令（在仓库根目录执行）：

```powershell
# 规则层回归测试：24 项，零依赖，毫秒级
node tests/core.test.cjs

# 端到端试玩：Node 22+ 与本机 Chrome；会用真实输入并重写 screenshots/
node tests/e2e.mjs

# 只跑测试、不刷新截图
$env:SKIP_SHOTS = '1'; node tests/e2e.mjs
```

- E2E 会清空该 `file://` 页面的 `localStorage`（只清 `file://` 本页面来源），并在结束时删除 `.tmp/e2e-profile-*`。
- 不要提交 `.tmp/` 下的 Chrome 用户目录或临时裁剪图。
- 没有 `package.json` / `node_modules`；不要为了跑测试去安装依赖。

## 3. 目录与职责

| 路径 | 职责 | 可以依赖 |
| --- | --- | --- |
| `index.html` | 页面骨架、顶栏、Canvas、HUD、侧栏、`<script>` 加载顺序 | 无 |
| `styles.css` | 全部 CSS：主题变量、像素边框/硬阴影、舞台、HUD、对话框、商店卡片、侧栏、响应式 | 无 |
| `js/core.js` | 纯规则/数据层，UMD（浏览器 `GoldRushCore` / Node `module.exports`）：关卡、物品、升级、数值公式、关卡生成、钩爪几何、碰撞 | 无 |
| `js/art.js` | Canvas 像素美术与静态场景层，挂载 `window.GoldRushArt`：点阵精灵、程序化图标、天空/陆地/矿层/道具分层、云、像素文字 | `GoldRushCore`、DOM |
| `js/game.js` | 游戏本体：状态、主循环、输入、音效、界面同步、对话框、对外的 `window.GoldRush` / `window.GoldRushDebug` | 以上两者、DOM、Web Audio |
| `favicon.svg` | 像素金块图标 | 无 |
| `tests/core.test.cjs` | 规则/关卡/几何/公式的 Node 回归测试（24 项） | `js/core.js` |
| `tests/e2e.mjs` | 真实 Chrome 的 CDP 端到端试玩 + 截图；覆盖桌面、键盘、鼠标、触摸、暂停、商店、失败、通关、手机、320px | 本机 Chrome |
| `screenshots/` | E2E 生成的关键截图（交付资产，可随视觉改动刷新） | e2e |
| `README.md` | 给玩家的说明：玩法、数值表、操作、截图、工程结构、测试 | 无 |
| `agent.md` | 本文件 | 无 |

`index.html` 底部脚本顺序固定：`js/core.js` → `js/art.js` → `js/game.js`。全部是经典 `<script>`（不是 ES Module），不要在 `file://` 下依赖模块加载或 `fetch`。

依赖方向：`core`（纯函数）← `art`（画图）← `game`（状态与交互）。规则和数值只写在 `core.js`，`game.js` 不另起一套。

## 4. 规则真源（改数值看这里）

### 4.1 流程

```text
menu ──开始──▶ playing ──达标──▶ shop ──下一关──▶ playing …
                  │                 └──第 5 关后──▶ victory ──再挖一轮──▶ playing(第 1 关)
                  ├──P/Esc/顶栏──▶ paused ──继续──▶ playing
                  └──时间到且未达标──▶ gameover ──再试一次──▶ playing(同一关) / 重新开始──▶ 第 1 关
```

- 正常游玩从 `menu` 开始；`startRun()` 会重置 **升级、钱包、run 统计**，从第 1 关开始。
- `retryLevel()` 只在 `gameover` 可用：保留 `upgrades`、`wallet`、`run`，重新生成同一关（同种子），恢复完整时间和矿图，本关得分清零。
- `restart` / `victory-restart` 都走 `startRun()`。
- `victory` 由商店中最后一关的“查看通关战绩”触发 `enterVictory()`。

### 4.2 关卡表（`Core.LEVELS`）

| # | 名称 | 目标 | 基础限时 | 种子 | 物品数 | 非袋账面总值 |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| 1 | 初探矿脉 | $650 | 60s | `0x51A7E1` | 13 | $1,605 |
| 2 | 金色斜坡 | $1,050 | 60s | `0x51A7E2` | 20 | $2,810 |
| 3 | 深层矿道 | $1,500 | 58s | `0x51A7E3` | 22 | $3,140 |
| 4 | 宝石迷宫 | $1,950 | 58s | `0x51A7E4` | 26 | $3,955 |
| 5 | 黄金矿主 | $2,450 | 56s | `0x51A7E5` | 29 | $4,360 |

- `validateLevel(i)` 要求：非袋账面总值 ≥ 目标 × 1.4；数量与 `haul` 一致；每个物品圆心与占位半径在边界/深度内；任意两物品圆心距 ≥ 两者 `spaceRadius` 之和 + 4。
- 种子固定：同一关每次重试/重开都是同一张矿图。改种子会改变布局，也会影响 E2E 截图与自动试玩，慎重。
- `MAX_LEVEL` 目前是 `core.js` 中硬编码的 `5`，`LEVELS.length` 也是 5。新增关卡时必须把 `MAX_LEVEL` 改成新关数，并同步更新 `tests/core.test.cjs`、`tests/e2e.mjs`（断言了第 5 关的 29 个物品、2450 目标等）、`README.md` 和本文件。

### 4.3 物品（`Core.ITEM_TYPES`）

| key | 名称 | 基础价值 | 重量 | hitRadius | spaceRadius | 说明 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `gold_small` | 小金块 | 80 | 1.2 | 11 | 15 | 快、补分 |
| `gold_medium` | 中金块 | 180 | 2.1 | 15 | 20 | 均衡 |
| `gold_large` | 大金块 | 350 | 3.6 | 19 | 25 | 重，收益高 |
| `diamond` | 钻石 | 550 | 1.1 | 14 | 17 | 最值钱且轻 |
| `rock_small` | 石块 | 20 | 2.8 | 13 | 16 | 时间陷阱 |
| `rock_large` | 巨石 | 40 | 4.8 | 18 | 22 | 最重的废石 |
| `bone` | 骨头 | 5 | 1.7 | 10 | 14 | 价值极低 |
| `bag` | 神秘袋 | 0（隐藏） | 1.6 | 12 | 16 | `hidden: true`，按 `secretValue` 结算 |

- 神秘袋 `secretValue` 在生成时由种子确定：90% 概率取 100~360（10 的倍数），10% 概率为 460。普通物品 `secretValue` 为 `null`。
- 价值公式：`roundToFive(raw × (1 + 0.15 × clover))`，`roundToFive` 加了 `1e-9` 修正浮点误差，`.5` 向上取整到 5 的倍数。
- 各类型有 `scale`、`depth`（允许的中心 y 范围）、`colors`（粒子色）、`sfx`（入袋音效名）和 `sprite`（对应 `SPRITE_SIZE` 尺寸元数据，渲染与实际尺寸以 `art.js` 的精灵画布为准）。
- 生成顺序固定为 `PLACEMENT_ORDER`：`diamond, gold_large, bag, gold_medium, gold_small, rock_large, rock_small, bone`（先高价值，后石头骨头填空）。

### 4.4 升级（`Core.UPGRADES`）

| key | 名称 | 每级效果 | 价格（1/2/3 级） | 上限 |
| --- | --- | --- | --- | ---: |
| `winch` | 强力绞盘 | 收钩速度 +18% | 140 / 220 / 320 | 3 |
| `hourglass` | 加时沙漏 | 每关开局时间 +8 秒 | 120 / 180 / 260 | 3 |
| `clover` | 幸运四叶草 | 战利品价值 +15% | 160 / 240 / 340 | 3 |

- 购买用 `Core.getUpgradeCost(key, owned)`；满级返回 `null`。
- 所有升级在本轮 `startRun` 内永久生效；新一轮会清零。
- 加时沙漏在 `setupLevel()` 里通过 `Core.getStartTime(index, upgrades)` 生效，因此商店里刚买的沙漏影响 **下一关**；第 5 关满沙漏是 56 + 24 = 80 秒。
- 绞盘/四叶草在结算与收钩时即时读取当前等级。四叶草作用于所有物品（袋子、石头、骨头都会乘倍率后再取整到 5）。

### 4.5 得分、计时、奖励与纪录

- 目标判定：**物品拉回枢轴并入袋的那一刻** 加 `score`，之后 `if (score >= target) pendingWin = 0.62`。`pendingWin > 0` 时主循环冻结计时与钩爪，只播放粒子/浮字，倒计时结束调用 `completeLevel()`。
- 过关结算：`bonus = Core.getTimeBonus(timeLeft) = floor(timeLeft) × 3`；`earned = score + bonus`；`wallet += earned`；`run.totalCollected += score`；`run.totalEarned += earned`；`levelSettled = true`。星数：`timeLeft ≥ timeMax × 0.25 → 3 星`，`≥ 0.1 → 2 星`，否则 1 星。
- 总淘金展示值 `totalCollected() = run.totalCollected + (levelSettled ? 0 : score)`，用 `levelSettled` 防止过关后重复计数。新增结算路径时保持这个不变量。
- 计时归零的“最后一钩”规则：如果时间到时钩爪在 `shoot` 或 `pull`，不立刻判负；禁止继续下钩，允许这一钩完成，回到 `swing` 时结算——命中目标则过关（奖励为 0），否则失败。`state.timeUp` 标记这个宽限阶段。
- 失败不扣除钱包/装备；本关得分不计入 `run.totalCollected` / `run.totalEarned`。`bestCleared` / `bestEarned` 只在过关/通关时更新。
- 提前达标会立即进入结算（不要求耗完时间），这是给“更快更准”的正反馈。
- `localStorage`：
  - `goldRushPixel.records.v1` → `{ bestCleared: 0..5, bestEarned: number }`
  - `goldRushPixel.sound.v1` → `'on' | 'off'`（缺省为开）
  - 全部读写都在 `storageGet` / `storageSet` 里 `try/catch`；`file://` 下来源按路径区分是正常现象。

### 4.6 钩爪物理常量（`Core.HOOK` / `Core.PIVOT`）

| 常量 | 值 | 含义 |
| --- | ---: | --- |
| `VIEW` | 480×720 | Canvas 内部分辨率（2:3） |
| `PIVOT` | (246, 250) | 绞盘下方的绳索枢轴 |
| `MINE_TOP` | 270 | 矿层静态背景在 Canvas 中的起始 y |
| `GROUND_Y` | 260 | 地表草皮顶部 |
| `HOOK.minLength` | 50 | 摆动/收回到位时的最短绳长 |
| `HOOK.maxLength` | 688 | 最大绳长上限 |
| `HOOK.shootSpeed` | 640 px/s | 下钩速度（不受升级影响） |
| `HOOK.returnSpeed` | 720 px/s | 空钩回收速度 |
| `HOOK.swingAmplitude` | 1.1 rad | 摆幅（约 ±63°） |
| `HOOK.swingSpeed` | 1.9 rad/s | 相位速度；角度 = `sin(phase) × 1.1` |

- 收钩速度：`Core.getPullSpeed(weight, upgrades) = 540 / (0.45 + 0.4 × weight) × (1 + 0.18 × winch)`；挂物时用它，空钩用 720。
- 边界：`Core.getBoundaryLength(angle)` 取 688、左右 x=18/462、底 y=704 三者的最小允许长度（从枢轴量起）；斜向留给绳子的长度会变短。`segmentCircleHit` 返回线段参数 `t∈[0,1]`，`shoot` 每帧对线段与所有物体碰撞圆求最早交点，命中第一个即挂住。
- 挂住后物体中心保持在 `tip + dir × (hitRadius + 2)`；只有回到 `h.length ≤ minLength` 才移除物体并 `awardObject`。
- 钩爪方向：`x = PIVOT.x + sin(angle) × length`，`y = PIVOT.y + cos(angle) × length`。

## 5. 运行时状态机与不变量（`js/game.js`）

### 5.1 `state.mode`

`menu | playing | paused | shop | gameover | victory`。只有 `playing` 会更新计时/钩爪、隐藏遮罩；其余模式都显示 `#overlay` 中由 `overlayMarkup()` 生成的对话框。

- `renderOverlay()`：`playing` 时隐藏 `#overlay`、移除 `#stage.is-covered`；其他模式重建 `innerHTML`、加 `is-covered`（CSS 隐藏 HUD）、`paintIcons(overlay)`、恢复滚动位置、`requestAnimationFrame` 聚焦 `[data-autofocus]` 或 `.dialog`。对话框都有 `role="dialog" aria-modal="true"` 和 `tabindex="-1"`。
- 商店内购买后调用 `renderOverlay({ focus: false, skipAnimation: true, keepScroll: true })`，再手动聚焦同一升级按钮（仍可购买时）或“下一关/战绩”按钮。
- 目前**没有**焦点陷阱（Tab 仍可能到顶栏）；若要补，放在 `onKeyDown` 里对 overlay 内可聚焦元素做循环，并保留初始 autofocus 逻辑。

### 5.2 `state.hook.state`

`swing → shoot → pull → swing`。

- `swing`：`phase += dt × 1.9`，`angle = sin(phase) × 1.1`，`length = 50`；每次回到 `swing` 时 `phase=0, angle=0`。
- `shoot`：长度按 640 px/s 增加；每帧对 `[旧 tip, 新 tip]` 做线段-圆求交，最早命中者挂住并转 `pull`；到达 `getBoundaryLength` 则空钩转 `pull`。
- `pull`：按物品重量/绞盘或空钩速度缩短；回到 50 时若有物品则移除 + `awardObject()`，然后必须检查 `pendingWin` 和 `timeUp`。
- `menu` 下 `update()` 也会让钩爪按 `sin(ambientTime × 0.65) × 0.78` 慢摆（纯展示），开始游戏后从正中重新起摆。

### 5.3 每帧顺序

`update(dt)`（`dt` 被限制在 ≤ 0.034s）：

1. `mode === 'paused'` 直接 return（所有东西冻结）。
2. `ambientTime += dt`、更新粒子/浮字、衰减抖动。
3. `menu`：只让钩爪展示性摆动后 return。
4. 非 `playing`：return（商店/失败/通关时背景云仍会飘，因为 `ambientTime` 已累加）。
5. `pendingWin > 0`：递减；到 0 调 `completeLevel()` 后 return（此分支冻结计时和钩爪）。
6. 横幅倒计时。
7. 未 `timeUp` 时扣计时并更新 HUD 秒数（最后 5 秒播放 tick）、归零处理（在 `swing` 立即 `failLevel()`；否则进入最后一钩宽限）。
8. `updateHook(dt)`。

`frame(now)` 只负责 `update` + `render` + 下一帧 `requestAnimationFrame`。`boot()` 构建精灵/静态层、绑定事件、`setupLevel(0)`、设置 `mode='menu'`、同步 UI、渲染菜单遮罩、绘制图标、开始循环。`DOMContentLoaded` 前会等事件；否则直接启动。

### 5.4 输入与音效

- 画布：`pointerdown` 仅在 `playing` 且主键时 `preventDefault` 并 `attemptShoot()`。触摸点按走同一 `pointerdown` 路径。`attemptShoot()` 仅在 `playing && !timeUp && pendingWin<=0 && hook.state==='swing'` 时把钩爪切到 `shoot` 并播放 `shoot` 音效。
- 键盘（window keydown）：`Space` / `ArrowDown` / `KeyS` = 下钩（仅 `playing`；菜单且焦点不在交互元素时 `Space`/`Enter` 可直接开始）；`P` / `Escape` = 暂停/继续（仅 `playing`/`paused`）；`M` = 开关音效。`event.repeat` 防止长按连发。
- 画布外的按钮（开始、继续、购买、下一关等）全部通过 `#overlay` 的点击事件委托处理，匹配 `button[data-action]`；禁用按钮（`disabled`）不会触发。购买时用 `data-upgrade`。
- `visibilitychange`：页面隐藏且正在 `playing`、没有 `pendingWin` 时自动 `pauseGame()`。
- 音效：`SoundBoard` 用振荡器 + 指数/线性包络实时合成，主增益 0.5；`ensure()` 延迟创建 `AudioContext` 并在挂起时 `resume()`；浏览器不支持时静默降级。启用时首次手势（开始/下钩/点击）解锁。音效名在 `SoundBoard.play()` 的 `switch` 中，物品入袋用的名字是 `ITEM_TYPES[type].sfx`（`gold`/`diamond`/`bag`/`rock`/`bone`），不要漏加。
- 焦点：`renderOverlay()` 在 rAF 中把焦点放到 `[data-autofocus]` 或对话框本身；开始后移除遮罩时若焦点在遮罩内会 blur。`updateControls()` 同步顶栏暂停按钮的 `aria-disabled`、文字、`is-resume` 类（切换播放/暂停 SVG）、`aria-label` 与 `title`；音效按钮的 `aria-pressed` 和 `title` 也在那里更新。手机断点隐藏 `.btn-label`，因此图标必须有 `aria-label`。
- `announce()` 用 `#live-region`（`aria-live="polite"`）播报开始、入袋、过关、失败、购买等。

## 6. 美术与渲染（`js/art.js` + `game.js#render`）

### 6.1 画布与层次

Canvas 固定 480×720，CSS 负责放大、`image-rendering: pixelated`，所有 `getContext('2d')` 都保持 `imageSmoothingEnabled = false`。**不要**按 devicePixelRatio 改内部缓冲尺寸；所有坐标都是 480×720 逻辑像素，否则像素网格和物理边界会一起失配。

静态层只在 `boot()` 构建一次：

- `sky`：480×280，8 条蓝色渐变色带（每 34px），带 4px 像素抖动；像素太阳圆心 (60,113)，径向三层 `#FFD45C / #FFE17A / #FFF0A3`，8 方向 4×4 射线。天空区域约占 y=0..170+，给足蓝天。
- `clouds`：`buildCloudSprites()` 生成 A/B/C 三朵不同轮廓的白云（椭圆并集 → 逐格判定；主体 `#FFFFFF`、底缘 `#E1F5FF`、暗部 `#C5EAFC`）。`CLOUDS` 数组（在 `game.js`）配置起始 x、顶部 y、速度、alpha 和 sprite key；`span = 480 + sprite.width`，`x = (起始x + ambientTime × speed) % span`，从太阳右侧进入、向右飘出。要调“白云很多/很少/速度”，改这里。太阳在 x=60 附近，鸟群从 x=160 起步，避免遮住太阳。
- `land`：480×280。远山（带雪顶，`#8CBDE9/#77ABDD` 与雪 `#F1FAFF/#D5ECFA`，雪线 h≥62）→ 近山（`#659CD4/#528AC3`）→ 两层绿色山丘（`#57B96E/#7ED782`、`#3B9E59/#64C977`，4px 阶梯量化）→ 地表（`y=258` 起 `#7ED57B / #58BA6B / #3D9957`，`y=272` 深色土壤线）→ 草尖、野花。
- `underground`：480×450（对应 Canvas y=270..720），四段土色、像素抖动、斑驳、断续沉积线、石粒、树根、两侧 18px 石墙、顶部/底部暗角与裂缝。全部由 `mulberry32(0xD1A7)` 固定种子生成，每次启动一致。
- `props`：480×280。木箱 (`drawCrate` at 294,238)、GOLD 木牌 (`drawSign` at 389,214)、鹤嘴锄 (`drawPickaxe`)，都带地面小阴影。GOLD 用 3×5 点阵字 `drawPixelText`，不是浏览器字体。

`render()` 绘制顺序（改图层时保持这个顺序）：

1. 填底色 `#2D8CDD`；`save()`；`playing` 且有 `shake` 时整场景随机整数位移 ±shake。
2. 底色再铺一圈；→ `sky` → 云 → 鸟 (`drawBirds`) → `underground`（在 y=270）→ `land`（盖住矿层顶缝）→ 物品（按 y 排序，跳过当前 `heldId`）→ `props` → 绞盘/卷筒/摇把/矿工 → 瞄准点 (`drawAimDots`) → 绳索、钩爪、挂着的物品 → 粒子 → 浮字。
3. `restore()`；最后画横幅 (`drawBanner`，不随抖动)。

### 6.2 精灵

- 手绘网格在 `art.js#GRIDS`：`gold`(22×16)、`diamond`(18×20)、`rock`(24×18)、`bag`(18×20)、`hook`(14×13)、`miner`(24×30，勒布朗·詹姆斯像素矿工)。`gridSprite(name, rows, palette)` 会校验每行等宽和调色键存在，**改网格必须保持行宽一致**。`miner` 的调色键在 `PALETTES.miner`（`Y/y` 紫金球衣、`P` 紫色、`S/s/L` 肤色、`W/w` 白色头带/球袜、`B/b` 胡须、`G/g` 黑色护臂/腕带），不要套用其他精灵的调色含义。
- `bone` 是程序化像素圆：按圆心并集 + 邻域判断描边；`winchWheel` 32×32 程序化卷筒；`icons.winch/hourglass/clover/brand` 均为 40×40 程序化图标。
- 神秘袋问号 `BAG_GLYPH`（5×7 点阵）由 `drawBagMark()` 叠在袋子中下部（阴影 + 奶油色字）。
- 矿工（勒布朗·詹姆斯）：`sprites.miner` 在 (180,200) 处以 48×60 绘制（脚踩 y=260）。他扎着白色头带、留络腮胡，穿紫金 23 号球衣和紫色短裤，右臂戴黑色护臂，脚穿紫金球鞋；球衣号码“23”用 3×5 紫色点阵排在胸口。绞盘卷筒在 (230,216) 画 32×32，底座/立柱为整数像素矩形；摇把从 (246,232) 画到 (226,246)，末端被他的右手盖住。若移动 `PIVOT` 或改矿工大小/位置，必须同时改 `core.js`、绞盘/矿工绘制坐标、ARIA 描述、HUD 说明和测试。
- 钩爪：宽高 = `sprite.width×1.35` / `sprite.height×1.35`，平移到绳端、`rotate(h.angle)`、锚点底部贴绳端；`drawRopeAndHook()` 用 4×4 深色 + 2×2 金色块的离散台阶画绳（每 2.4px 一步），以保持像素感。挂着的矿石不旋转，只平移，是刻意选择。
- 物品尺寸 = `sprites[sprite].width/height × ITEM_TYPES[type].scale`；四角星闪光对金块/钻石按 `(ambientTime×0.85 + obj.phase) % 2.6` 的周期绘制；`held` 物品也走 `drawItem`。
- 粒子与浮字在 `spawnBurst()` / `addFloater()`；`updateEffects()` 每帧按重力/寿命更新。入袋爆发从 `PIVOT.y + 30` 的矿层顶部喷出，分数浮字在 `(PIVOT.x, 196)`。抖动用 `state.shake`（石头 5、大金块 3、其他 2），在 `update()` 中每帧衰减。

### 6.3 像素 UI / 响应式 / 无障碍

- 视觉风格：硬 2~3px 黑边、向下硬阴影、2px 圆角、无渐变按钮、字幕式 `text-shadow`、色块高光；不要引入大圆角/毛玻璃/柔和渐变，除非整体换风格并同步截图。
- 主题色在 `styles.css` 的 `:root`：`--night / --panel / --gold / --paper / --ink / --sky` 等；改色优先改变量。
- 舞台外框：3px 金线 + 深色底 + 硬投影。`.stage.is-covered .hud` 会在菜单/暂停/商店/失败/通关时隐藏 HUD（由 `renderOverlay()` 切类），以免 HUD 被遮罩压暗。新增 HUD 块时注意 320px 宽下必须放得下（`tests/e2e.mjs` 会检查 HUD 各块在舞台内）。
- 布局：`--stage-w: min(420px, calc((100vh - 126px) * 2/3), calc(100vw - 360px))`。>720px 为 `舞台 + 312px 侧栏` 两列；≤720px 单列居中，舞台/侧栏最大 420px；≤520px 进一步收紧对话框、商店内边距、HUD；≤390px 隐藏顶栏按钮文字；≤350px 的极窄屏 HUD 隐藏 kicker 并把失败面板按钮改单列。1366×768 与 1440×900 应无纵向滚动（E2E 检查前者和后者）。
- 对话框在 `.overlay` 中滚动（`align-items:flex-start` + `.dialog { margin:auto 0 }` 的安全居中）：极窄/矮屏内容比遮罩高时，从顶部可见并可滚动，不要改回“垂直居中 + overflow hidden”。滚动条用细金色像素条。
- 侧栏：任务面板（目标/剩余矿石/钱包/累计淘金/提示/最佳纪录）、矿工手册、矿山图鉴。`updateSidebar()` 在 `mode === 'victory'` 时把第一张面板切成战绩读法（徽章 `ALL CLEAR`、累计入账 / 本局通关 / 钱包余额 / 累计淘金，以及总结提示）；其他模式会恢复 LV 徽章和默认标签。改标签时要同时处理这两条分支。图鉴的静态价值数字在 `index.html` 里手写，改 `ITEM_TYPES` 价值时记得同步。图鉴/商店/品牌的 `<canvas data-icon="…">` 由 `paintIcons()` 统一绘制，重新渲染 overlay 后 `renderOverlay()` 会自动调 `paintIcons(overlay)`；新增动态图标区域时别忘记这一步。
- 无障碍：所有按钮是真实 `<button>`；封面主按钮 `data-autofocus`，对话框 `role="dialog" aria-modal="true"` + `aria-labelledby`；Canvas 有 `role="img"` 与每关更新的 `aria-label`；图鉴与装饰用 `aria-hidden`；`#live-region` 播报关键事件；`prefers-reduced-motion` 关闭对话框/计时器脉冲/进度条过渡动画（游戏物理不降级）。
- 可访问性已知缺口：没有焦点陷阱；没有对游戏画面本身的屏幕阅读器可玩替代（只有状态播报与 DOM 信息）。若任务要求 WCAG 审计，从这里开始。

## 7. 对外接口与调试

`window.GoldRush`（始终可用，只读快照 + 控制函数）：

```js
GoldRush.getState()
// {
//   mode, levelIndex, level, score, target, timeLeft, timeMax, wallet,
//   upgrades, objects:[{id,type,x,y,hitRadius}], hook:{state,phase,angle,length,heldId,tipX,tipY},
//   timeUp, pendingWin, remaining, run:{totalCollected,totalEarned,cleared},
//   records:{bestCleared,bestEarned}, shop, overlayVisible, modalMode, soundEnabled
// }
GoldRush.startRun()          // 新的一轮
GoldRush.retryLevel()        // 仅 gameover
GoldRush.nextLevel()         // 仅 shop；最后一关后进入 victory
GoldRush.buyUpgrade(key)     // 仅 shop；'winch' | 'hourglass' | 'clover'
GoldRush.togglePause()
GoldRush.toggleSound()
GoldRush.shoot()             // 等同按空格；受状态守卫约束
```

- `getState()` 故意不暴露神秘袋的 `secretValue`；E2E 只用 `objects` 坐标/类型/半径做自动瞄准，不读取隐藏价值。
- `GoldRush.shoot()` 不是作弊加速，只调用与空格/点击相同的 `attemptShoot()`。
- `?debug=1` 时才挂载 `window.GoldRushDebug`：`grant(amount)`、`win()`、`fail()`、`setTime(seconds)`、`setWallet(amount)`、`skipToLevel(1..5)`。只服务自动化与截图；正常页面不加载。不要把它做成可见按钮或默认开启。
- E2E 的自动试玩（`tests/e2e.mjs` 里的 `AUTO_PLAY_JS`）用 `GoldRush.getState()` 读取坐标，按“路径上第一个被撞到的物体就是目标”计算可抓目标，再用 5ms 定时器在摆角对齐时调用 `GoldRush.shoot()`。它不是产品代码；如果改第 1 关目标/物品分布，可能需要更新其中的价值表或测试断言。

## 8. 修改配方

### 改数值/平衡

1. 在 `js/core.js` 改 `LEVELS` / `ITEM_TYPES` / `UPGRADES` / 常量。
2. 跑 `node tests/core.test.cjs`；若断言值过期，按新规则更新测试（不要默默放宽 `validateLevel`）。
3. 改 `tests/e2e.mjs` 中写死的期望（第 1 关 650、第 5 关 29 个、2450、绞盘首级 140 等）。
4. 更新 `README.md` 与本文件的数值表。
5. 若影响第 1 关，重新验证自动试玩仍能通关。

### 加一个关卡

1. 在 `LEVELS` 追加对象：`name, target, time, seed`（唯一）, `haul`, `tip`。
2. 把 `MAX_LEVEL` 从 5 改为新关数（或后续重构为派生值，但需同步所有引用）。
3. 设计 `haul` 时保证 `getBaseHaulValue() ≥ target × 1.4`，并确认 `validateLevel(i)` 返回空数组；不满足会抛“无法摆放物品”或校验失败。可增加区域/占位半径或种子来解决，不要直接放宽压叠校验来掩盖问题。
4. 更新 `tests/core.test.cjs` 的数量/目标/时间/总值数组、`tests/e2e.mjs` 对第 5 关的“最后一关”假设（现在写死第 5 关为最终关）、关卡表文档、`README.md` 表格。
5. 重新跑两个测试并刷新 `screenshots/gameplay-level5.png` 等。若新关出现在 5 关之后，把 E2E 的 `skipToLevel(5)` 改成新最后一关并更新相关截图名/断言。

### 加/改物品或升级

- 新物品：`ITEM_TYPES` 加定义 → `art.js` 做精灵并加入 `buildSprites()` → 如需要新尺寸，更新 `SPRITE_SIZE` → 更新图鉴 HTML、`README`、E2E 若涉及 → 加 `SoundBoard.play` 的 `case`（`sfx` 名）。占位半径决定能否挤下，别把 `hitRadius` 设得比视觉小太多。
- 改精灵：保持 `GRIDS` 每行等宽；`gridSprite` 和 `buildSprites` 在启动时直接报错。怪物/新道具记得考虑 29 个物品的 5 关密度。
- 升级：在 `UPGRADES` 改 `costs/max/effect/desc/icon`；若新增 key，要加图标（`art.js#makeXxxIcon` + `buildSprites` + `sprites.icons`）、`createUpgrades` 的默认值、`getValueMultiplier`/`getStartTime`/`getPullSpeed` 等读取逻辑、商店卡自动按 `UPGRADE_KEYS` 渲染无需手改 HTML、测试里的 deepEqual、README/agent.md。`shopCardsMarkup()` 与 `paintIcons()` 依赖图标 key 存在。

### 改画面/UI

- 改主题：先改 `styles.css :root` 的 CSS 变量，再调整与 `art.js` 中 `PALETTES` / 天空色带 / 云色 / 土层色带相关的硬编码色。改完必须用 E2E 刷新并亲自看 `screenshots/`（`menu-desktop.png`、`gameplay-level1.png`、`shop.png`、`gameplay-mobile.png` 至少四张）。
- 改 Canvas 场景顺序或坐标：`core.js` 的 `PIVOT/MINE_TOP/GROUND_Y` 与 `art.js`、`game.js#render`、矿工/绞盘绘制、测试里的边界断言是一套，要整组改。改 `PIVOT` 会让自动试玩脚本里的 `{x:246,y:250}` 过期。
- 改 HUD/对话框/侧栏 DOM：`js/game.js` 顶部 `dom` 缓存了一组 id（`hud-level`、`hud-target`、`hud-score`、`hud-progress`、`hud-progress-track`、`hud-time`、`hud-timer`、`mission-heading`、`mission-badge`、`mission-name`、`mission-target`、`mission-remaining`、`mission-wallet`、`mission-collected`、`mission-label-target`、`mission-label-remaining`、`mission-label-wallet`、`mission-label-collected`、`mission-tip`、`best-record`、`overlay`、`live-region`、`sound-toggle`、`pause-btn` 等）。改 id 必须同时改 HTML 与 JS；改 `data-action` 必须同时改 `overlayMarkup()` 与 `onOverlayClick()`。
- 改布局/断点：用 Chrome 在 1440×900、1366×768、721×900、720×900、390×844、320×568 手动或 E2E 检查无横向溢出、一屏规则、对话框可滚动可达。E2E 只自动覆盖其中一部分。
- 截图：`SKIP_SHOTS=1` 不截图；否则 E2E 会覆盖 `screenshots/` 中的同名文件（`menu-desktop.png`、`gameplay-level1.png`、`pause.png`、`shop.png`、`shop-upgraded.png`、`gameplay-level5.png`、`gameover.png`、`victory.png`、`menu-mobile.png`、`gameplay-mobile.png`、`shop-mobile.png`、`shop-mobile-320.png`）。新增/改名后同步 README 的图片引用。

### 加音效

在 `SoundBoard.play()` 加 `case`，用 `this.tone(freq, duration, { type, volume, slideTo, delay })` 或 `this.seq([...], gap, { type, volume })`；确认 `volume` 不会盖过主增益（主增益固定 0.5），并检查音效关闭时无声、首次手势可解锁。不要把音频放成外部文件。

## 9. 测试与验收

### 自动测试覆盖

`tests/core.test.cjs`（24 项）：基础数据冻结与关卡表、物品/升级字段、倍率与取整、沙漏、收钩速度单调性与数值、时间奖励向下取整、星级阈值、RNG 可复现、shuffle 不变性、五关 `validateLevel` 全通过、数量/账面价值/ID/深度/边界/无压叠、神秘袋取值、先高价值后石头骨头的顺序、钩爪端点与边界、线段-圆求交各种边界、第 1 关钻石可被中心方向命中、关卡标签。

`tests/e2e.mjs`（真实 Chrome headless，自起 CDP 连接）：初始菜单结构与桌面一屏、真实鼠标点击开始、真实空格下钩、真实 P 暂停并断言倒计时冻结、再次 P 继续、真实 M 开关音效并检查 `aria-pressed`、自动瞄准通关第 1 关并走真实商店购买与进入第 2 关、真实鼠标点击画布下钩、`skipToLevel(5)` 检查 29 个物品的密集矿图、`fail()` 失败画面与真实“再试一次”、`win()` 第 5 关过关 → 通关画面 → 真实“再挖一轮”、1366×768 一屏、390×844 移动端菜单/游戏/触摸下钩、移动端商店与 320×568 极窄屏滚动可达。它还会收集页面异常/`console.error`/`Log.error`，任一出现即失败。

### 验收清单（每次改完至少过一遍）

- [ ] `node tests/core.test.cjs` 全部通过。
- [ ] `node tests/e2e.mjs` 全部通过（没有页面异常）。
- [ ] 直接双击 `index.html` 仍能运行（不依赖服务器，控制台无网络/模块错误）。
- [ ] 蓝天、白云、太阳、勒布朗·詹姆斯像素矿工（头带、胡须、紫金 23 号球衣可辨）、绞盘、矿层内容在 `screenshots/gameplay-level1.png` 中实际可见，未被 HUD/对话框永久遮住。
- [ ] 键盘（空格/P/Esc/M）、鼠标点击画布、触屏点按都能完成核心操作；暂停时倒计时冻结。
- [ ] 自动试玩第 1 关时没有卡在商店/失败/无法回收的钩爪；商店购买后钱包/装备/下一关状态正确。
- [ ] 失败重试保留装备/钱包、恢复同一矿图和完整时间；`再挖一轮` 重置全部。
- [ ] 1440×900、1366×768 桌面无横向/纵向滚动；390×844 手机无横向滚动，开始按钮、HUD、商店可访问；320px 极窄屏商店可在遮罩内滚动。
- [ ] `README.md`、`agent.md` 中的数值/行为描述与代码一致（本文件里有硬编码表格，容易过期）。
- [ ] 没有新增外部资源、框架、构建步骤或默认可见的调试 UI；`?debug=1` 才挂 `GoldRushDebug`。
- [ ] 改动视觉后 `screenshots/` 已刷新，`README.md` 里引用的图片路径存在。
- [ ] 清理 `.tmp/`（Chrome profile、裁剪图等）再交付；`screenshots/` 保留。

### Definition of Done

在本仓库，“完成”意味着：核心规则改动有 `core` 测试和文档同步；涉及玩法/UI 的改动有 E2E 或明确的手动验证记录；`file://` 可玩；没有页面报错；没有把调试接口暴露给普通页面；视觉仍保持统一的像素街机风格（硬边框、硬阴影、有限调色板、蓝天白云可见）；关键画面已人工检查。只改代码不跑测试、或只跑测试不看截图，都不算完成。

## 10. 已知边界与常见坑

- **不要改成 ES Module**：`file://` 双击是主要交付方式。保持经典脚本与 UMD 的 `core.js`。也不要引入 `fetch('...')` 加载 JSON/图片/字体。
- **Canvas 分辨率固定 480×720**：CSS 缩放即可；按 DPR 放大内部缓冲会改变像素感，并让测试/坐标全变。`imageSmoothingEnabled=false` 在每个新建上下文里都设。
- **双份数字**：物品价值在图鉴 HTML、README、agent.md、测试和 `core.js` 里都有；改价值时要搜全仓库（`grep` 旧数字）。`MAX_LEVEL=5` 同时在 `LEVELS.length`、E2E 最终关假设和文档里。
- **浮点取整**：`roundToFive` 的 `1e-9` 修正不能删，否则 `350×1.15` 会从 405 变 400，测试与展示会不一致。
- **`levelSettled`**：`totalCollected()` 依赖它防止过关后把已入账的本关得分再加一次。新增结算路径时只在“本关分数已并入 `run.totalCollected`”之后置 true，并在 `setupLevel()` 清零。
- **最后一钩**：`timeUp` 后仍可完成当前那一钩；不要在计时归零时立刻无脑 `failLevel()`，否则会吞掉已经挂住的物品。只有 `swing` 状态且未达标时才直接失败。
- **自动暂停**：不要去掉 `visibilitychange` 的暂停逻辑；但注意暂停时 `update()` 提前返回、`overlay` 用 DOM 绘制，计时冻结只由 update 顺序保证。
- **对话框滚动**：`.overlay` 必须保持可滚动并让内容从顶部可达；320px 截图依赖它。
- **`innerHTML` 注入**：当前所有插入内容来自内部数据/数字（`money()` 只输出数字与 `$`）。若将来展示玩家输入/昵称/分享文案，先在 JS 里做 HTML 转义再拼字符串。
- **焦点**：`renderOverlay` 的 rAF 自动聚焦可能把滚动位置带跑（所以用 `preventScroll:true`），且购买后若手动 `focus()` 丢失会导致键盘体验断裂；新增操作按钮时检查 `data-autofocus` 与 `onOverlayClick()`。
- **手机顶栏**：≤390px 时 `.btn-label` 被 `display:none`，可访问名称靠 `aria-label`；改顶栏按钮时保留这个。
- **音效与手势**：`AudioContext` 必须在用户手势后解锁；不要在 `boot()` 里就播放。`ensure()` 返回 null 时所有 `play()` 静默跳过。
- **CSS 动效与减少动态**：`prefers-reduced-motion` 只关装饰动画；如果加入更强烈的闪烁/抖屏，请扩展该媒体查询或提供一个关闭选项，避免可访问性问题。
- **本地存储**：`file://` 与 `http://localhost` 是不同来源；存档不互通是预期行为。`storageGet/Set` 已包 `try/catch`，不要直接裸用 `localStorage`。
- **E2E 的固定假设**：它断言第 1 关目标 650、初始时间 60、第 5 关 29 个物品与目标 2450、绞盘首级 140、三张商店卡、六步流程里的截图名等。改这些内容时改测试而不是绕过测试。
- **自动试玩的价值表**：`AUTO_PLAY_JS` 把 `bag` 记为 255、金币/钻石按账面值；如果调整第 1 关物品、目标或物理参数，自动试玩可能不再通关。E2E 只自动证明第 1 关可通关，不证明第 2~5 关的完整平衡；调整后请用自动瞄准思路/手动试玩检查总价值、时间和钩爪速度。
- **未实现（不要声称已有）**：关卡选择、存档续玩、按关卡最佳分数、音乐、多人、云同步、分享图、成就、可选的钩爪皮肤、焦点陷阱、完整屏幕阅读器可玩模式、国际化。README/agent.md 提到这些词时都是“未来可扩展”，不是现状。
- **环境差异**：Windows 路径、Chrome 位置、`node` 不在 PATH 都按第 2 节处理；E2E 从脚本自身位置算仓库根目录，因此在任意当前目录运行都行（只要 Node 能启动脚本）。

## 11. 常用文件定位（改之前先看）

- 关卡/物品/升级数值：`js/core.js` 顶部 `ITEM_TYPES`、`UPGRADES`、`LEVELS`、`PLACEMENT_ORDER`。
- 生成算法与压叠：`js/core.js#generateLevel`、`randomSpot`、`scannedSpot`、`fits`、`validateLevel`。
- 钩爪公式/碰撞/边界：`js/core.js#getHookDirection`、`getHookTip`、`segmentCircleHit`、`getBoundaryLength`、`getPullSpeed`、`getTimeBonus`。
- 状态、流程、UI 同步、主循环：`js/game.js#startRun`、`retryLevel`、`completeLevel`、`failLevel`、`nextLevel`、`enterVictory`、`update`、`updateHook`、`awardObject`、`updateUI`。
- 对话框 HTML 与焦点：`js/game.js#overlayMarkup`、`renderOverlay`、`onOverlayClick`、`updateControls`。
- 渲染顺序：`js/game.js#render`；静态层：`js/art.js#buildSkyBase / buildCloudSprites / buildLandBase / buildUndergroundBase / buildPropsLayer`；精灵：`buildSprites`、`GRIDS`、`PALETTES`。
- 主题/布局：`styles.css` 的 `:root`、`.stage`、`.hud`、`.overlay`、`.dialog`、`.sidebar` 与末尾的媒体查询。
- 页面 id / data-action：`index.html`；脚本缓存：`js/game.js` 的 `dom` 对象。
- 测试入口：`tests/core.test.cjs`、`tests/e2e.mjs`。

## 12. 建议的下一步（未做，按价值排序）

1. 用模拟/自动试玩检查第 2~5 关的目标可达成率（当前 E2E 只自动打第 1 关，其余用调试跳转验证流程）；必要时微调目标、时间或物品价值。
2. 增加焦点陷阱与更完整的键盘/读屏支持（对话框内 Tab 循环、Esc 行为与当前模式的交互矩阵）。
3. 给每关加最佳成绩与“关卡选择 / 继续上局”（会涉及额外 `localStorage` 键与 UI，不要破坏现有 `goldRushPixel.records.v1` 的读取兼容）。
4. 在保留 480×720 逻辑分辨率和像素感的前提下，考虑更丰富的天气/矿洞装饰或可选皮肤；每次都要重新审视 29 个物品的 5 关可读性。
5. 若需部署到静态托管，保持纯静态即可直接上传；不要提交 `.tmp/` 和测试生成的 Chrome profile。
