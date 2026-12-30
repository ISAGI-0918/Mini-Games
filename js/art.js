/*
 * 黄金矿工 · 像素矿山 — 像素美术与静态场景层
 * 所有图案都在 <canvas> 上逐像素/逐格绘制，不依赖任何外部图片或字体。
 * 依赖：js/core.js（GoldRushCore）
 */
(function (root) {
  'use strict';

  const Core = root.GoldRushCore;
  if (!Core) throw new Error('GoldRushArt 需要先加载 js/core.js（GoldRushCore）。');

  const { VIEW, GROUND_Y, MINE_TOP } = Core;
  const W = VIEW.width;
  const H = VIEW.height;

  const FONT_UI = '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Heiti SC", sans-serif';
  const FONT_PIXEL = '"Cascadia Mono", "Consolas", "Courier New", monospace';

  /* ------------------------------------------------------------------ */
  /* 基础工具                                                            */
  /* ------------------------------------------------------------------ */

  function makeCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    return canvas;
  }

  function fill(g, color, x, y, width, height) {
    g.fillStyle = color;
    g.fillRect(x, y, width, height);
  }

  function drawPixelLine(g, x0, y0, x1, y1, thickness, color) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 1.4));
    g.fillStyle = color;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = Math.round(x0 + dx * t - thickness / 2);
      const y = Math.round(y0 + dy * t - thickness / 2);
      g.fillRect(x, y, thickness, thickness);
    }
  }

  function drawOutlinedText(g, text, x, y, options) {
    const opts = options || {};
    const size = opts.size || 14;
    const weight = opts.weight || 900;
    const font = opts.font || FONT_UI;
    g.save();
    g.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    g.font = weight + ' ' + size + 'px ' + font;
    g.textAlign = opts.align || 'center';
    g.textBaseline = opts.baseline || 'middle';
    g.lineJoin = 'round';
    g.miterLimit = 2;
    g.strokeStyle = opts.stroke || '#24140b';
    g.lineWidth = opts.strokeWidth || Math.max(3, Math.round(size / 4));
    g.strokeText(text, x, y);
    g.fillStyle = opts.fill || '#fff1c0';
    g.fillText(text, x, y);
    g.restore();
  }

  /* ------------------------------------------------------------------ */
  /* 手绘像素网格                                                        */
  /* ------------------------------------------------------------------ */

  const GRIDS = {
    gold: [
      '......HHHHHHHH........',
      '....HHGGGGGGGGHH......',
      '...HGGGGLLLLGGGGH.....',
      '..HGGGGLLGGGGGGGGH....',
      '..HGGGLLGGGGGGGGGGH...',
      '.HGGGGLGGGGGGGGGGGGH..',
      '.HGGGGGGGGGGGGGGGGGH..',
      'HGGGGGGGGGGGGGGGGDGGH.',
      'HGGGGGGGGGGGGGGGDDGGH.',
      'HGGGGGGGGGGGGGGDDDGGH.',
      '.HGGGGGGGGGGGGDDDGGH..',
      '.HGGGGGGGGGGGDDDDGH...',
      '..HGGGGGGGGDDDDDGH....',
      '...HGGGGGDDDDDDGH.....',
      '....HHGGGDDDDDH.......',
      '......HHHHHHH.........'
    ],
    diamond: [
      '.......HHHHHH.....',
      '......HLLLLLLH....',
      '.....HLLWWLLLLH...',
      '....HLLWWLLLLLLH..',
      '...HLLWWLLLLLLLLH.',
      '..HLLLLLLLLLLLLDLH',
      '..HLLLLLLLLLLLDDDH',
      '.HLLLLLLLLLLLLDDDH',
      '.HLLLLLLLLLLLDDDDH',
      '.HLLLLLLLLLLDDDDDH',
      '..HLLLLLLLLLDDDDH.',
      '..HLLLLLLLLDDDDH..',
      '...HLLLLLLLDDDDH..',
      '...HLLLLLLDDDDH...',
      '....HLLLLLDDDDH...',
      '....HLLLLDDDDH....',
      '.....HLLLDDDDH....',
      '.....HLLDDDDH.....',
      '......HLDDDH......',
      '.......HHHH.......'
    ],
    rock: [
      '.......HHHHHHHHHH.......',
      '.....HHLLLLLLGGGGHH.....',
      '....HLLLLGGGGGGGGGGH....',
      '...HLLLGGGGGGGGDGGGGH...',
      '..HLLGGGGGGGGGDDGGGGGH..',
      '..HLGGGGGDGGGGDDGGGGGGH.',
      '.HLGGGGGDDGGGGDDDGGGGGH.',
      '.HGGGGGGDDGGGGGDDGGGGGH.',
      'HGGGDGGGGGGGGGGDGGGGDDGH',
      'HGGDDGGGGGGGGGGGGGGGGDDH',
      'HGGGDDDGGGGGGGGGGGGGDDGH',
      '.HGGGGGDDDGGGGGGGGDDDDH.',
      '.HGGGGGGGGDDDDDDDDDDGH..',
      '..HGGGGGGGGGGGGGDDDGH...',
      '...HHGGGGGGGGGGDDDDH....',
      '.....HHHGGGGGGDDDH......',
      '........HHHHHHHH........'
    ],
    bag: [
      '......HHHHHH......',
      '.....HBBBBBBH.....',
      '....HBBBBBBBBH....',
      '....HHHHHHHHHH....',
      '......HTTTTH......',
      '......HTTTTH......',
      '....HBBBBBBBBH....',
      '...HBBBBBBBBBBH...',
      '..HBBBBBBBBBBBBH..',
      '..HBBBBBBBBBBBBH..',
      '.HBBBBBBBBBBBBBBH.',
      '.HBBBBBBBBBBBBSSH.',
      '.HBBBBBBBBBBBSSSH.',
      '.HBBBBBBBBBBSSSSH.',
      '..HBBBBBBBBBBBBH..',
      '..HBBBBBBBBBSSSH..',
      '...HBBBBBBBBSSH...',
      '...HBBBBBBBSSH....',
      '....HBBBBBBBH.....',
      '.....HHHHHHHH.....'
    ],
    hook: [
      '....HHHHHH....',
      '....HLSSSH....',
      '....HLSSSH....',
      '....HSSSSH....',
      '.....HSSH.....',
      '.....HSSH.....',
      '....HHSSHH....',
      '...HSSSSSSH...',
      '..HSSHHHHSSH..',
      '.HSSH....HSSH.',
      '.HSH......HSH.',
      '.HSH......HSH.',
      '.HH........HH.'
    ],
    // 勒布朗·詹姆斯像素矿工：白色头带、络腮胡、紫金 23 号球衣、黑色护臂和紫金球鞋。
    // 24×30 网格与原矿工保持同样的画布占位，右手正好落在绞盘摇把上。
    miner: [
      '........HHHHHHHH........',
      '.......HbbbbbbbbH.......',
      '......HbbbbbbbbbbH......',
      '..HHHHHHHHHHHHHHHHHHHH..',
      '..HWWWWWWWWWWWWWWWWWWH..',
      '..HwwwwwwwwwwwwwwwwwwH..',
      '...HSSSSSSSSSSSSSSSSH...',
      '...HSSSSbbSSSSbbSSSSH...',
      '...HSSSSKKSSSSKKSSSSH...',
      '...HSSSSSSSsLSSSSSSSH...',
      '...HSSBBBBBBBBBBBBSSH...',
      '...HSBBBBBBHHBBBBBBSH...',
      '.....HBBBBBBBBBBBBH.....',
      '....HYYPPPSSSSPPPYYH....',
      'YYYHYYYYPPPYYPPPYYYYHYYY',
      'YYYHYYYYYYPYYYYPYYYYHYYY',
      'PPPHYYYYPPPYYPPPYYYYHPPP',
      'LSSHYYYYPYYYYYYPYYYYHGGg',
      'LSSHYYYYPPPYYPPPYYYYHGGg',
      'LSSHPPPPPPPPPPPPPPPPHGGg',
      'LSSHYYPPPPPPPPPPPPYYHGGg',
      'LSSHYYPPPPPPPPPPPPYYHGGg',
      'GGGHYYPPPPPPPPPPPPYYHGGg',
      'SSSHYYPPPPP..PPPPPYYHSSS',
      'SSSHYYPPPPP..PPPPPYYHSSS',
      '.....HLSSSH..HLSSSH.....',
      '.....HLSSSH..HLSSSH.....',
      '.....HPWWPH..HPWWPH.....',
      '....HYYPYYH..HYYPYYH....',
      '....HWWWWWH..HWWWWWH....'
    ]
  };

  const PALETTES = {
    gold: { H: '#7A3F0D', G: '#F2B53A', L: '#FFE680', D: '#C98016' },
    diamond: { H: '#123B5C', L: '#A8ECFF', W: '#FFFFFF', D: '#42B7E3' },
    rock: { H: '#2D313C', L: '#C3CEDB', G: '#8B97AA', D: '#596579' },
    bag: { H: '#4A2E18', B: '#C99556', S: '#9C6C3B', T: '#6B4226' },
    hook: { H: '#3A2A1C', S: '#C8D4E0', L: '#F5FAFF' },
    miner: {
      H: '#2A140D', b: '#3A2318', B: '#4B2A17',
      S: '#9A5B2E', s: '#7B4522', L: '#BC7A44', K: '#160B07',
      W: '#F7F2E6', w: '#CBC4B4',
      Y: '#F2B631', y: '#C98A20', P: '#5B2A86', p: '#3F1B61',
      G: '#26201E', g: '#4B4340'
    }
  };

  function gridSprite(name, rows, palette) {
    const width = rows[0].length;
    const height = rows.length;
    for (let y = 0; y < height; y += 1) {
      if (rows[y].length !== width) {
        throw new Error('像素网格 ' + name + ' 第 ' + y + ' 行宽度应为 ' + width + '，实际为 ' + rows[y].length);
      }
    }
    const canvas = makeCanvas(width, height);
    const g = canvas.getContext('2d');
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const key = rows[y][x];
        if (key === '.') continue;
        const color = palette[key];
        if (!color) throw new Error('像素网格 ' + name + ' 使用了未定义的颜色键：' + key);
        fill(g, color, x, y, 1, 1);
      }
    }
    return canvas;
  }

  /* ------------------------------------------------------------------ */
  /* 程序化像素精灵                                                      */
  /* ------------------------------------------------------------------ */

  /** 骨头：一根圆角横杆 + 四个圆头，用像素圆心判断保证边缘是硬阶梯。 */
  function buildBoneSprite() {
    const width = 24;
    const height = 12;
    const canvas = makeCanvas(width, height);
    const g = canvas.getContext('2d');
    const knobs = [[4.2, 3.6], [4.2, 8.4], [19.8, 3.6], [19.8, 8.4]];
    const inside = (x, y) => {
      if (x >= 4 && x <= 20 && y >= 4 && y <= 8) return true;
      const px = x + 0.5;
      const py = y + 0.5;
      return knobs.some(([cx, cy]) => {
        const dx = px - cx;
        const dy = py - cy;
        return dx * dx + dy * dy <= 2.75 * 2.75;
      });
    };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!inside(x, y)) continue;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        let color = (y >= 8 || x >= 17) ? '#D8D1C0' : '#FBF7EA';
        if (edge) color = '#3D342E';
        else if (y <= 5 && x <= 8) color = '#FFFFFF';
        fill(g, color, x, y, 1, 1);
      }
    }
    return canvas;
  }

  function makeGlyphStrip(rows, color) {
    const canvas = makeCanvas(rows[0].length, rows.length);
    const g = canvas.getContext('2d');
    for (let y = 0; y < rows.length; y += 1) {
      for (let x = 0; x < rows[y].length; x += 1) {
        if (rows[y][x] === 'Q') fill(g, color, x, y, 1, 1);
      }
    }
    return canvas;
  }

  const BAG_GLYPH = [
    '.QQQ.',
    'Q...Q',
    '....Q',
    '...Q.',
    '..Q..',
    '.....',
    '..Q..'
  ];

  /** 在神秘袋上叠加一个像素问号（阴影 + 奶油色字），dest 为袋子的绘制矩形。 */
  function drawBagMark(g, sprites, x, y, width, height) {
    const scale = Math.min(width / 18, height / 20);
    const markW = Math.max(4, Math.round(5 * scale));
    const markH = Math.max(6, Math.round(7 * scale));
    const mx = Math.round(x + width / 2 - markW / 2);
    const my = Math.round(y + height * 0.58 - markH / 2);
    g.drawImage(sprites.bagMarkShadow, mx + 1, my + 1, markW, markH);
    g.drawImage(sprites.bagMark, mx, my, markW, markH);
  }

  /** 绞盘卷筒：32×32，缠绕的绳索 + 木辐条 + 金色轴心。 */
  function makeWinchWheel() {
    const size = 32;
    const canvas = makeCanvas(size, size);
    const g = canvas.getContext('2d');
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x + 0.5 - 16;
        const dy = y + 0.5 - 16;
        const r = Math.hypot(dx, dy);
        if (r > 14) continue;
        const angle = Math.atan2(dy, dx);
        let color;
        if (r > 12.8) {
          color = '#2B1A0F';
        } else if (r > 10.2) {
          // 缠绕在卷筒上的绳索：斜向纹理
          const stripe = Math.floor((angle + Math.PI) / (Math.PI / 9)) % 2;
          color = stripe ? '#D9B16B' : '#A17A47';
          if (dx + dy < -6 && r < 12.3) color = stripe ? '#F0CF8A' : '#BD965C';
        } else if (r > 9.1) {
          color = '#2B1A0F';
        } else if (r > 3.7) {
          const spoke = Math.abs(Math.sin(angle * 2)) < 0.24;
          if (spoke) color = '#3A2414';
          else if (r > 8.3) color = (dx + dy) < 0 ? '#C28A4F' : '#98612F';
          else color = (dx + dy) < 0 ? '#B57B43' : '#8A562C';
        } else if (r > 2.5) {
          color = '#2B1A0F';
        } else {
          color = (dx + dy) < 0 ? '#FFD76B' : '#F2B43B';
        }
        fill(g, color, x, y, 1, 1);
      }
    }
    fill(g, '#FFF2B4', 10, 8, 3, 2);
    return canvas;
  }

  /** 升级图标：金色齿轮。 */
  function makeGearIcon() {
    const size = 40;
    const canvas = makeCanvas(size, size);
    const g = canvas.getContext('2d');
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x + 0.5 - 20;
        const dy = y + 0.5 - 20;
        const r = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const tooth = Math.cos(angle * 8) > 0.1 ? 4.3 : 0;
        const outer = 12.4 + tooth;
        if (r < 3.2 || r > outer) continue;
        let color;
        if (r > outer - 1.9 || r < 5.1) {
          color = '#3A240F';
        } else if (r < 8.2) {
          color = (-dx - dy) > 3 ? '#FFE27A' : '#D89627';
        } else {
          color = (-dx - dy) > 2 ? '#FFD35E' : '#E9A52C';
        }
        fill(g, color, x, y, 1, 1);
      }
    }
    // 一点高光，让齿轮看起来是金属的
    fill(g, '#FFF1AC', 15, 12, 3, 2);
    fill(g, '#FFF1AC', 13, 14, 2, 2);
    return canvas;
  }

  /** 升级图标：像素沙漏。 */
  function makeHourglassIcon() {
    const size = 40;
    const canvas = makeCanvas(size, size);
    const g = canvas.getContext('2d');
    const cx = 20;
    // 两侧立柱
    for (const px of [8, 29]) {
      fill(g, '#2E1B0F', px, 5, 3, 31);
      fill(g, '#B47635', px + 1, 7, 1, 27);
    }
    // 玻璃与沙子
    for (let y = 9; y <= 31; y += 1) {
      const half = y <= 19
        ? 9.7 - 9.0 * ((y - 9) / 10)
        : 0.8 + 9.0 * ((y - 20) / 11);
      for (let x = 8; x <= 31; x += 1) {
        const dx = x + 0.5 - cx;
        const adx = Math.abs(dx);
        if (adx > half) continue;
        const rim = half - adx < 1.35;
        let color = '#B7EEFF';
        if (rim) color = (y <= 10 || y >= 30) ? '#2E1B0F' : '#17455D';
        else if (dx < -1 && dx > -half * 0.65 && y >= 12 && y <= 16) color = '#F3FDFF';
        // 上半部的沙子
        if (!rim && y >= 15 && y <= 19 && adx <= 1.2 + (y - 15) * 1.8) {
          color = y === 15 ? '#FFE38A' : '#F2B43B';
        }
        // 下落的一线沙
        if (!rim && y >= 20 && y <= 24 && adx <= 1.0) color = '#F2B43B';
        // 下半部的沙堆
        if (!rim && y >= 25 && y <= 29) {
          const surface = 25.2 + Math.max(0, 4.2 - Math.max(0, (half - adx) * 0.9));
          if (y + 0.5 >= surface) color = y <= 26 ? '#FFD66B' : '#F2B43B';
        }
        fill(g, color, x, y, 1, 1);
      }
    }
    // 顶部与底部的木框
    fill(g, '#2E1B0F', 7, 5, 26, 5);
    fill(g, '#A8682D', 8, 6, 24, 3);
    fill(g, '#DBA154', 9, 6, 22, 1);
    fill(g, '#2E1B0F', 7, 31, 26, 5);
    fill(g, '#A8682D', 8, 32, 24, 3);
    fill(g, '#DBA154', 9, 32, 22, 1);
    fill(g, '#5A381D', 8, 35, 24, 1);
    return canvas;
  }

  /** 升级图标：四叶草。 */
  function makeCloverIcon() {
    const size = 40;
    const canvas = makeCanvas(size, size);
    const g = canvas.getContext('2d');
    const leaves = [[13, 13], [27, 13], [13, 26], [27, 26]];
    const inside = (x, y) => {
      const px = x + 0.5;
      const py = y + 0.5;
      for (let i = 0; i < leaves.length; i += 1) {
        const [cx, cy] = leaves[i];
        // 每片叶子是“两瓣圆 + 下方一圆”的心形，叶尖朝向中心
        if (Math.hypot(px - (cx - 3.1), py - (cy - 1.6)) <= 4.7) return true;
        if (Math.hypot(px - (cx + 3.1), py - (cy - 1.6)) <= 4.7) return true;
        if (Math.hypot(px - cx, py - (cy + 1.9)) <= 5.0) return true;
      }
      return false;
    };
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (!inside(x, y)) continue;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        let color;
        if (edge) color = '#18482A';
        else if (x < 19 && y < 20) color = '#8FE07A';
        else if (y > 24 || x > 27) color = '#3F9850';
        else color = '#5DBC63';
        fill(g, color, x, y, 1, 1);
      }
    }
    // 茎
    drawPixelLine(g, 20, 27, 23, 38, 4, '#18482A');
    drawPixelLine(g, 20, 28, 22, 36, 2, '#4FAE59');
    // 金色花心
    fill(g, '#18482A', 17, 17, 7, 7);
    fill(g, '#F2B43B', 18, 18, 5, 5);
    fill(g, '#FFE38A', 19, 19, 2, 2);
    return canvas;
  }

  function makeBrandIcon(sprites) {
    const canvas = makeCanvas(40, 40);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(sprites.gold, 4, 12, 33, 24);
    // 两颗像素闪光
    fill(g, '#FFF8D8', 33, 4, 2, 8);
    fill(g, '#FFF8D8', 30, 7, 8, 2);
    fill(g, '#FFE27A', 33, 6, 2, 4);
    fill(g, '#FFF8D8', 8, 5, 2, 6);
    fill(g, '#FFF8D8', 6, 7, 6, 2);
    return canvas;
  }

  function buildSprites() {
    const sprites = {
      gold: gridSprite('gold', GRIDS.gold, PALETTES.gold),
      diamond: gridSprite('diamond', GRIDS.diamond, PALETTES.diamond),
      rock: gridSprite('rock', GRIDS.rock, PALETTES.rock),
      bag: gridSprite('bag', GRIDS.bag, PALETTES.bag),
      hook: gridSprite('hook', GRIDS.hook, PALETTES.hook),
      miner: gridSprite('miner', GRIDS.miner, PALETTES.miner),
      bone: buildBoneSprite(),
      bagMark: makeGlyphStrip(BAG_GLYPH, '#FFF1C9'),
      bagMarkShadow: makeGlyphStrip(BAG_GLYPH, '#4A2D18'),
      winchWheel: makeWinchWheel()
    };
    sprites.icons = {
      winch: makeGearIcon(),
      hourglass: makeHourglassIcon(),
      clover: makeCloverIcon()
    };
    sprites.icons.brand = makeBrandIcon(sprites);
    return sprites;
  }

  /* ------------------------------------------------------------------ */
  /* 像素字体与星形装饰                                                  */
  /* ------------------------------------------------------------------ */

  const PIXEL_GLYPHS = {
    G: ['111', '100', '101', '101', '111'],
    O: ['111', '101', '101', '101', '111'],
    L: ['100', '100', '100', '100', '111'],
    D: ['110', '101', '101', '101', '110'],
    A: ['010', '101', '111', '101', '101'],
    R: ['110', '101', '110', '101', '101'],
    M: ['101', '111', '111', '101', '101'],
    I: ['111', '010', '010', '010', '111'],
    N: ['101', '111', '111', '101', '101'],
    E: ['111', '100', '110', '100', '111'],
    '!': ['1', '1', '1', '0', '1']
  };

  /** 用 3×5 点阵绘制英文大写字母（用于木牌 GOLD 等）。 */
  function drawPixelText(g, text, x, y, scale, color) {
    let cursor = x;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === ' ') {
        cursor += 2 * scale;
        continue;
      }
      const rows = PIXEL_GLYPHS[ch];
      if (!rows) {
        cursor += 4 * scale;
        continue;
      }
      g.fillStyle = color;
      for (let ry = 0; ry < rows.length; ry += 1) {
        for (let rx = 0; rx < rows[ry].length; rx += 1) {
          if (rows[ry][rx] === '1') {
            g.fillRect(cursor + rx * scale, y + ry * scale, scale, scale);
          }
        }
      }
      cursor += (rows[0].length + 1) * scale;
    }
  }

  function pixelTextWidth(text, scale) {
    let width = 0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === ' ') {
        width += 2 * scale;
        continue;
      }
      const rows = PIXEL_GLYPHS[ch];
      width += ((rows ? rows[0].length : 3) + 1) * scale;
    }
    return Math.max(0, width - scale);
  }

  /** 四角星闪光：以 (cx, cy) 为中心，arm 为臂长。 */
  function drawSparkle(g, cx, cy, arm, color) {
    g.fillStyle = color;
    g.fillRect(cx - 1, cy - arm, 2, arm * 2 + 1);
    g.fillRect(cx - arm, cy - 1, arm * 2 + 1, 2);
    g.fillStyle = '#FFFFFF';
    g.fillRect(cx - 1, cy - 1, 2, 2);
  }

  /* ------------------------------------------------------------------ */
  /* 天空层                                                              */
  /* ------------------------------------------------------------------ */

  function drawPixelDisc(g, cx, cy, radius, color) {
    const step = 2;
    for (let y = Math.floor(cy - radius); y <= cy + radius; y += step) {
      const mid = y + step / 2 - cy;
      if (Math.abs(mid) > radius) continue;
      const half = Math.sqrt(radius * radius - mid * mid);
      const x0 = Math.round(cx - half);
      const x1 = Math.round(cx + half);
      fill(g, color, x0, y, x1 - x0, step);
    }
  }

  function buildSkyBase() {
    const canvas = makeCanvas(W, 280);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const bands = ['#2d8cdd', '#3899e7', '#48a7ed', '#5cb5f1', '#72c2f5', '#8ccff8', '#a8ddfa', '#c4e9fc'];
    const bandHeight = 34;
    for (let i = 0; i < bands.length; i += 1) {
      fill(g, bands[i], 0, i * bandHeight, W, bandHeight);
    }
    fill(g, bands[bands.length - 1], 0, bands.length * bandHeight, W, 280 - bands.length * bandHeight);

    // 在色带边缘加 4px 像素抖动，避免渐变太“平滑”
    const dither = Core.mulberry32(0x5C1E5);
    for (let i = 1; i < bands.length; i += 1) {
      const y = i * bandHeight;
      for (let x = 0; x < W; x += 4) {
        const roll = dither();
        if (roll < 0.32) fill(g, bands[i - 1], x, y, 4, 4);
        else if (roll > 0.74) fill(g, bands[i], x, y - 4, 4, 4);
      }
    }

    // 像素太阳（位于左上，HUD 下方）
    const sx = 60;
    const sy = 113;
    const rayDirs = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707]
    ];
    for (let i = 0; i < rayDirs.length; i += 1) {
      const diag = i >= 4;
      for (const dist of diag ? [32, 40] : [33, 43]) {
        const rx = Math.round(sx + rayDirs[i][0] * dist) - 2;
        const ry = Math.round(sy + rayDirs[i][1] * dist) - 2;
        fill(g, '#FFD45C', rx, ry, 4, 4);
        fill(g, '#FFE989', rx + 1, ry + 1, 2, 2);
      }
    }
    drawPixelDisc(g, sx, sy, 25, '#FFD45C');
    drawPixelDisc(g, sx, sy, 21, '#FFE17A');
    drawPixelDisc(g, sx, sy, 16, '#FFF0A3');
    fill(g, '#FFF9DA', sx - 11, sy - 9, 6, 4);
    fill(g, '#FFF9DA', sx - 13, sy - 5, 4, 4);
    return canvas;
  }

  /* ------------------------------------------------------------------ */
  /* 白云                                                                */
  /* ------------------------------------------------------------------ */

  function createCloud(cols, rows, cell, lobes) {
    const canvas = makeCanvas(cols * cell, rows * cell);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const inside = (x, y) => {
      if (y < 0 || y >= rows) return false;
      for (let i = 0; i < lobes.length; i += 1) {
        const lobe = lobes[i];
        const nx = (x + 0.5 - lobe.x) / lobe.rx;
        const ny = (y + 0.5 - lobe.y) / lobe.ry;
        if (nx * nx + ny * ny <= 1) return true;
      }
      return false;
    };
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (!inside(x, y)) continue;
        let color = '#FFFFFF';
        if (!inside(x, y + 1)) color = '#C5EAFC';
        else if (!inside(x, y + 2)) color = '#E1F5FF';
        fill(g, color, x * cell, y * cell, cell, cell);
      }
    }
    return canvas;
  }

  function buildCloudSprites() {
    return {
      A: createCloud(34, 13, 3, [
        { x: 17, y: 9.4, rx: 14, ry: 2.9 },
        { x: 10.5, y: 8.0, rx: 6.2, ry: 3.9 },
        { x: 17.6, y: 6.4, rx: 7.0, ry: 5.0 },
        { x: 24.3, y: 8.2, rx: 5.6, ry: 3.5 },
        { x: 6.9, y: 9.6, rx: 3.1, ry: 2.2 }
      ]),
      B: createCloud(26, 11, 3, [
        { x: 13, y: 7.8, rx: 10.5, ry: 2.6 },
        { x: 8.0, y: 6.8, rx: 4.4, ry: 3.1 },
        { x: 13.5, y: 5.2, rx: 5.5, ry: 3.8 },
        { x: 18.5, y: 6.8, rx: 4.6, ry: 2.9 }
      ]),
      C: createCloud(38, 14, 3, [
        { x: 19, y: 10.1, rx: 16, ry: 3.2 },
        { x: 11.5, y: 8.8, rx: 7.2, ry: 4.2 },
        { x: 19.6, y: 7.0, rx: 8.0, ry: 5.4 },
        { x: 27, y: 9.0, rx: 6.6, ry: 3.9 },
        { x: 6.4, y: 10.2, rx: 4.2, ry: 2.5 }
      ])
    };
  }

  /* ------------------------------------------------------------------ */
  /* 远景山脉与草地                                                      */
  /* ------------------------------------------------------------------ */

  function drawMountainLayer(g, peaks, baseY, options) {
    const step = 4;
    const opts = options || {};
    const ordered = peaks.slice().sort((a, b) => a.h - b.h);
    for (let i = 0; i < ordered.length; i += 1) {
      const p = ordered[i];
      for (let x = Math.floor((p.x - p.w) / step) * step; x < p.x + p.w; x += step) {
        const center = x + step / 2;
        const local = 1 - Math.abs(center - p.x) / p.w;
        if (local <= 0) continue;
        const h = Math.round((p.h * local) / step) * step;
        if (h <= 0) continue;
        const lit = center < p.x;
        fill(g, lit ? p.color : p.shade, x, baseY - h, step, h);
        if (p.h >= (opts.snowMin || Infinity)) {
          const cap = Math.min(opts.snowH || 8, Math.round((h * 0.22) / step) * step);
          if (cap > 0) fill(g, lit ? opts.snowLit : opts.snowShade, x, baseY - h, step, cap);
        }
      }
    }
  }

  function drawFlower(g, cx, baseY, color, height) {
    const stemTop = baseY - height;
    fill(g, '#2D7C43', cx - 1, stemTop, 2, height + 2);
    fill(g, '#4AA45A', cx - 2, stemTop + Math.floor(height * 0.55), 2, 2);
    fill(g, '#69C074', cx + 1, stemTop + Math.floor(height * 0.72), 2, 2);
    const py = stemTop - 3;
    fill(g, '#2D7C43', cx - 4, py - 1, 2, 2);
    fill(g, color, cx - 5, py - 2, 3, 3);
    fill(g, color, cx + 2, py - 2, 3, 3);
    fill(g, color, cx - 2, py - 5, 3, 3);
    fill(g, color, cx - 2, py + 1, 3, 3);
    fill(g, '#FFD45C', cx - 1, py - 1, 3, 3);
    fill(g, '#FFF2B0', cx - 1, py - 1, 2, 2);
  }

  function buildLandBase() {
    const canvas = makeCanvas(W, 280);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const rng = Core.mulberry32(0x1A2D);

    // 远山（带雪顶）
    drawMountainLayer(g, [
      { x: 34, w: 84, h: 48, color: '#8CBDE9', shade: '#77ABDD' },
      { x: 118, w: 88, h: 84, color: '#8CBDE9', shade: '#77ABDD' },
      { x: 204, w: 68, h: 42, color: '#8CBDE9', shade: '#77ABDD' },
      { x: 292, w: 98, h: 70, color: '#8CBDE9', shade: '#77ABDD' },
      { x: 382, w: 86, h: 50, color: '#8CBDE9', shade: '#77ABDD' },
      { x: 462, w: 70, h: 64, color: '#8CBDE9', shade: '#77ABDD' }
    ], 253, { snowMin: 62, snowH: 10, snowLit: '#F1FAFF', snowShade: '#D5ECFA' });

    // 近山
    drawMountainLayer(g, [
      { x: 14, w: 76, h: 36, color: '#659CD4', shade: '#528AC3' },
      { x: 96, w: 72, h: 48, color: '#659CD4', shade: '#528AC3' },
      { x: 170, w: 70, h: 30, color: '#659CD4', shade: '#528AC3' },
      { x: 264, w: 84, h: 38, color: '#659CD4', shade: '#528AC3' },
      { x: 346, w: 78, h: 30, color: '#659CD4', shade: '#528AC3' },
      { x: 446, w: 88, h: 42, color: '#659CD4', shade: '#528AC3' }
    ], 255, {});

    // 远处的绿色山丘
    for (let x = 0; x < W; x += 4) {
      const h = Math.max(0, Math.round((17 + 7 * Math.sin(x * 0.017 + 0.7) + 3 * Math.sin(x * 0.047 + 2.1)) / 4) * 4);
      if (h > 0) {
        fill(g, '#57B96E', x, GROUND_Y - h, 4, h);
        fill(g, '#7ED782', x, GROUND_Y - h, 4, 4);
      }
    }
    // 近处的绿色山丘
    for (let x = 0; x < W; x += 4) {
      const h = Math.max(0, Math.round((10 + 5.5 * Math.sin(x * 0.024 + 2.4) + 2.5 * Math.sin(x * 0.061)) / 4) * 4);
      if (h > 0) {
        fill(g, '#3B9E59', x, GROUND_Y - h, 4, h);
        fill(g, '#64C977', x, GROUND_Y - h, 4, 3);
      }
    }
    // 山丘上的暗部小色块，增加层次
    for (let i = 0; i < 48; i += 1) {
      const x = Math.floor((rng() * W) / 4) * 4;
      const y = GROUND_Y - 4 - Math.floor(rng() * 11) * 2;
      fill(g, 'rgba(24, 92, 60, 0.25)', x, y, 4, 2);
    }

    // 草地与地表
    fill(g, '#7ED57B', 0, 258, W, 5);
    fill(g, '#58BA6B', 0, 263, W, 5);
    fill(g, '#3D9957', 0, 268, W, 4);
    fill(g, '#332116', 0, 272, W, 3);
    // 草地高光与斑驳
    for (let x = 0; x < W; x += 4) {
      const roll = rng();
      if (roll < 0.3) fill(g, '#A3E896', x, 258, 4, 2);
      else if (roll > 0.7) fill(g, '#4AAE67', x, 262, 4, 3);
      const roll2 = rng();
      if (roll2 < 0.22) fill(g, '#31894D', x, 268, 4, 2);
      else if (roll2 > 0.8) fill(g, '#72CB78', x, 267, 4, 2);
    }
    // 草尖
    for (let x = 4; x < W; x += 5 + Math.floor(rng() * 7)) {
      const h = 3 + Math.floor(rng() * 4);
      fill(g, rng() < 0.5 ? '#72CE77' : '#5ABB6F', x, 258 - h, 2, h);
      if (rng() < 0.35) fill(g, '#98E28A', x - 2, 256 - Math.floor(h / 2), 2, h - 1);
    }

    // 小野花（避开矿工与绞盘）
    const flowers = [
      [26, '#FFF4EE', 6], [92, '#FFE17A', 7], [146, '#FFA08E', 5],
      [336, '#BDEBFF', 6], [368, '#FFF4EE', 7], [458, '#FFE17A', 5]
    ];
    for (let i = 0; i < flowers.length; i += 1) {
      drawFlower(g, flowers[i][0], 260, flowers[i][1], flowers[i][2]);
    }
    return canvas;
  }

  /* ------------------------------------------------------------------ */
  /* 地下矿层                                                            */
  /* ------------------------------------------------------------------ */

  function drawRoot(g, x, y, length, lean, thick, rng, depth) {
    const steps = Math.max(3, Math.round(length / 4));
    let cx = x;
    let cy = y;
    let angle = lean;
    for (let i = 0; i < steps; i += 1) {
      angle += (rng() - 0.5) * 0.38;
      const nx = cx + Math.sin(angle) * 4;
      const ny = cy + Math.cos(angle) * 4;
      if (ny > 55) break;
      drawPixelLine(g, cx, cy, nx, ny, thick + 2, '#342117');
      drawPixelLine(g, cx, cy, nx, ny, thick, '#855637');
      if (i % 2 === 0) {
        fill(g, '#B27A4E', Math.round(nx) - 1, Math.round(ny) - 1, 1, 2);
      }
      cx = nx;
      cy = ny;
      if (depth < 2 && i >= 1 && i <= 2 && rng() < 0.8) {
        drawRoot(g, cx, cy, length * 0.52, angle + (rng() < 0.5 ? -0.75 : 0.75), Math.max(1, thick - 1), rng, depth + 1);
      }
    }
  }

  function buildUndergroundBase() {
    const canvas = makeCanvas(W, H - MINE_TOP);
    const height = H - MINE_TOP;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    const rng = Core.mulberry32(0xD1A7);

    // 四段土色，越深越暗
    const bands = [
      [0, 56, '#6C422C'],
      [56, 190, '#744830'],
      [190, 320, '#693C29'],
      [320, height, '#56301F']
    ];
    for (let i = 0; i < bands.length; i += 1) {
      fill(g, bands[i][2], 0, bands[i][0], W, bands[i][1] - bands[i][0]);
    }
    // 土层边界的像素抖动
    for (let i = 1; i < bands.length; i += 1) {
      const y = bands[i][0];
      const prev = bands[i - 1][2];
      const next = bands[i][2];
      for (let x = 0; x < W; x += 8) {
        const roll = rng();
        if (roll < 0.34) fill(g, next, x, y, 8, 8);
        else if (roll > 0.72) fill(g, prev, x, y - 8, 8, 8);
      }
    }

    // 大块斑驳
    const mottleColors = ['rgba(22, 12, 8, 0.13)', 'rgba(255, 224, 180, 0.045)', 'rgba(40, 21, 12, 0.16)', 'rgba(255, 205, 150, 0.03)'];
    for (let i = 0; i < 240; i += 1) {
      const x = Math.floor((rng() * (W - 20)) / 2) * 2 + 8;
      const y = 8 + Math.floor((rng() * (height - 24)) / 2) * 2;
      const w = 4 + Math.floor(rng() * 4) * 4;
      const h = 4 + Math.floor(rng() * 3) * 2;
      fill(g, mottleColors[Math.floor(rng() * mottleColors.length)], x, y, w, h);
    }

    // 断续的沉积线
    const strata = [50, 98, 150, 206, 258, 310, 358, 408];
    for (let i = 0; i < strata.length; i += 1) {
      const y = strata[i];
      let x = 10 + Math.floor(rng() * 10);
      while (x < W - 12) {
        const len = 8 + Math.floor(rng() * 7) * 4;
        if (rng() < 0.78) fill(g, 'rgba(38, 20, 12, 0.36)', x, y, len, 2);
        if (rng() < 0.55) fill(g, 'rgba(255, 208, 146, 0.08)', x, y + 2, len, 2);
        x += len + 4 + Math.floor(rng() * 6) * 4;
      }
    }

    // 小石粒与土块
    for (let i = 0; i < 44; i += 1) {
      const x = 26 + Math.floor((rng() * (W - 56)) / 2) * 2;
      const y = 30 + Math.floor((rng() * (height - 58)) / 2) * 2;
      const kind = rng();
      if (kind < 0.5) {
        fill(g, 'rgba(38, 25, 18, 0.35)', x, y, 7, 4);
        fill(g, 'rgba(190, 158, 124, 0.22)', x + 1, y, 4, 2);
      } else {
        fill(g, 'rgba(38, 25, 18, 0.32)', x, y, 4, 3);
        fill(g, 'rgba(213, 180, 138, 0.2)', x, y - 2, 2, 2);
      }
    }

    // 表土层里的树根
    for (let i = 0; i < 8; i += 1) {
      const x = 34 + i * 56 + Math.floor(rng() * 18);
      drawRoot(g, x, 2, 18 + rng() * 24, (rng() - 0.5) * 1.2, 2, rng, 0);
    }

    // 左右矿壁：一层层堆叠的深色石块
    const wallW = 18;
    const stonePalette = ['#3B2A24', '#49332B', '#523A31', '#402D27'];
    for (const side of [0, 1]) {
      const wallX = side === 0 ? 0 : W - wallW;
      for (let y = 6; y < height; y += 11) {
        fill(g, '#261812', wallX, y, wallW, 11);
        const shade = stonePalette[Math.floor(rng() * stonePalette.length)];
        fill(g, shade, wallX + 2, y + 2, wallW - 4, 8);
        fill(g, 'rgba(255, 226, 188, 0.1)', wallX + 3, y + 2, wallW - 6, 1);
        if (rng() < 0.45) fill(g, '#2C1D17', wallX + 5 + Math.floor(rng() * 6), y + 4, 2, 4);
        if (rng() < 0.3) fill(g, 'rgba(19, 11, 8, 0.45)', wallX + 2, y + 7, wallW - 4, 2);
      }
      // 墙脚投影：越靠矿壁越暗，向矿道内逐渐散开
      const shadowX = side === 0 ? wallW : W - wallW - 36;
      for (let y = 6; y < height; y += 4) {
        const a = 0.12 + 0.05 * Math.sin(y * 0.07);
        fill(g, 'rgba(7, 9, 12, ' + a.toFixed(3) + ')', shadowX, y, 36, 4);
      }
    }

    // 顶部与底部的环境暗角
    for (let y = 0; y < 18; y += 2) {
      fill(g, 'rgba(7, 8, 10, ' + (0.22 * (1 - y / 18)).toFixed(3) + ')', 0, y, W, 2);
    }
    for (let y = height - 70; y < height; y += 10) {
      const t = (y - (height - 70)) / 70;
      fill(g, 'rgba(6, 8, 12, ' + (0.025 + t * 0.12).toFixed(3) + ')', 0, y, W, 10);
    }
    // 几条小裂缝
    for (let i = 0; i < 12; i += 1) {
      const x = 30 + Math.floor(rng() * (W - 60));
      const y = 50 + Math.floor(rng() * (height - 90));
      const len = 8 + Math.floor(rng() * 4) * 4;
      drawPixelLine(g, x, y, x + (rng() < 0.5 ? -6 : 6), y + len, 2, 'rgba(32, 18, 12, 0.5)');
      if (rng() < 0.5) drawPixelLine(g, x + 2, y + 4, x + 10, y + 8, 1, 'rgba(32, 18, 12, 0.4)');
    }

    return canvas;
  }

  /* ------------------------------------------------------------------ */
  /* 地面道具：木箱、GOLD 木牌、鹤嘴锄                                    */
  /* ------------------------------------------------------------------ */

  function drawCrate(g, x, y, width, height) {
    fill(g, 'rgba(18, 31, 19, 0.35)', x - 2, y + height, width + 4, 3);
    fill(g, '#2B1A0F', x - 2, y - 2, width + 4, height + 4);
    fill(g, '#8B5A2F', x, y, width, height);
    fill(g, '#B77B43', x, y, width, 4);
    fill(g, '#A26C3A', x, y + 4, 4, height - 8);
    fill(g, '#5E3A20', x + width - 4, y + 4, 4, height - 4);
    fill(g, '#5E3A20', x, y + height - 4, width, 4);
    fill(g, 'rgba(43, 26, 15, 0.55)', x, y + 8, width, 2);
    fill(g, 'rgba(43, 26, 15, 0.55)', x, y + 15, width, 2);
    drawPixelLine(g, x + 4, y + 5, x + width - 5, y + height - 5, 3, '#4A2D18');
    drawPixelLine(g, x + 4, y + 5, x + width - 5, y + height - 5, 1, '#B57D48');
    fill(g, '#FFDA7A', x + 2, y + 2, 2, 2);
    fill(g, '#FFDA7A', x + width - 4, y + 2, 2, 2);
    fill(g, '#FFDA7A', x + 2, y + height - 4, 2, 2);
    fill(g, '#FFDA7A', x + width - 4, y + height - 4, 2, 2);
  }

  function drawSign(g, boardX, boardY, boardW, boardH) {
    const centerX = boardX + boardW / 2;
    const postX = Math.round(centerX) - 3;
    fill(g, 'rgba(18, 31, 19, 0.35)', boardX + 2, GROUND_Y, boardW - 4, 3);
    // 木桩
    fill(g, '#2B1A0F', postX - 2, boardY + boardH - 2, 10, GROUND_Y - (boardY + boardH) + 4);
    fill(g, '#6F4728', postX, boardY + boardH - 2, 6, GROUND_Y - (boardY + boardH) + 2);
    fill(g, '#8E5E37', postX, boardY + boardH - 2, 2, GROUND_Y - (boardY + boardH) + 2);
    fill(g, '#4C301B', postX + 4, boardY + boardH, 2, GROUND_Y - (boardY + boardH));
    // 牌面
    fill(g, '#2B1A0F', boardX, boardY, boardW, boardH);
    fill(g, '#A96C35', boardX + 2, boardY + 2, boardW - 4, boardH - 4);
    fill(g, '#C38A4F', boardX + 2, boardY + 2, boardW - 4, 3);
    fill(g, '#7E4F29', boardX + 2, boardY + boardH - 5, boardW - 4, 3);
    fill(g, '#5C3A20', boardX + 6, boardY + 8, boardW - 12, 1);
    fill(g, 'rgba(64, 39, 21, 0.55)', boardX + 6, boardY + boardH - 8, boardW - 12, 1);
    fill(g, 'rgba(255, 219, 163, 0.35)', boardX + 8, boardY + 10, boardW - 16, 1);
    fill(g, '#FFE08A', boardX + 4, boardY + 4, 2, 2);
    fill(g, '#FFE08A', boardX + boardW - 6, boardY + 4, 2, 2);
    fill(g, '#FFE08A', boardX + 4, boardY + boardH - 6, 2, 2);
    fill(g, '#FFE08A', boardX + boardW - 6, boardY + boardH - 6, 2, 2);
    // 点阵文字 GOLD
    const text = 'GOLD';
    const scale = 2;
    const tw = pixelTextWidth(text, scale);
    const tx = Math.round(centerX - tw / 2);
    const ty = Math.round(boardY + boardH / 2 - (5 * scale) / 2);
    drawPixelText(g, text, tx + 1, ty + 2, scale, '#E1B36E');
    drawPixelText(g, text, tx, ty, scale, '#3A2112');
  }

  function drawPickaxe(g) {
    // 手柄：从左下斜向右上
    drawPixelLine(g, 47, GROUND_Y - 2, 72, 222, 5, '#2A190E');
    drawPixelLine(g, 47, GROUND_Y - 2, 72, 222, 3, '#8A5A2F');
    drawPixelLine(g, 48, GROUND_Y - 3, 71, 223, 1, '#C28A55');
    fill(g, 'rgba(18, 31, 19, 0.35)', 43, GROUND_Y, 12, 3);
    // 镐头：横跨手柄顶端，带一点弧度
    drawPixelLine(g, 60, 233, 83, 215, 6, '#26313F');
    drawPixelLine(g, 61, 231, 82, 217, 4, '#99A7B8');
    drawPixelLine(g, 63, 228, 75, 220, 2, '#DDE5EE');
    fill(g, '#26313F', 58, 230, 4, 6);
    fill(g, '#26313F', 82, 211, 4, 6);
    fill(g, '#DDE5EE', 60, 231, 2, 2);
    fill(g, '#DDE5EE', 82, 214, 2, 2);
    // 捆在镐头与手柄交界处的一圈绳子
    fill(g, '#2A190E', 67, 222, 9, 2);
    fill(g, '#E4BE7B', 68, 222, 7, 1);
    fill(g, '#2A190E', 69, 220, 2, 6);
    fill(g, '#C4924F', 70, 221, 1, 4);
  }

  function buildPropsLayer() {
    const canvas = makeCanvas(W, 280);
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawCrate(g, 294, 238, 24, 24);
    drawSign(g, 389, 214, 58, 23);
    drawPickaxe(g);
    return canvas;
  }

  /* ------------------------------------------------------------------ */
  /* 导出                                                                */
  /* ------------------------------------------------------------------ */

  root.GoldRushArt = {
    FONT_UI,
    FONT_PIXEL,
    makeCanvas,
    makeCanvasUtils: { fill, drawPixelLine },
    buildSprites,
    buildSkyBase,
    buildCloudSprites,
    buildLandBase,
    buildUndergroundBase,
    buildPropsLayer,
    drawOutlinedText,
    drawPixelText,
    pixelTextWidth,
    pixelLine: drawPixelLine,
    drawSparkle,
    drawBagMark
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
