# 世界征服者 — UI 设计规格书

---

## 〇、画布与全局参数

| 参数 | 值 | 源文件:行 |
|------|-----|-----------|
| 画布宽 | 1400px | config.js:21 |
| 画布高 | 800px | config.js:22 |
| 六边形半径 | 37px | config.js:24 |
| 六边宽/高 | 64px / 74px | config.js:25-26 |
| 地图列/行 | 20 × 12 | config.js:29-30 |
| 视口偏移 | (50, 50) | game.js:54-55 |
| Canvas CSS 滤镜 | `contrast(1.15) brightness(0.95)` | main.css:357-358 |
| 起始金钱 | 1000 | config.js:187 |

---

## 一、棋子（Unit Token）

### 1.1 分层渲染（底→顶）

| # | 层 | 规格 |
|---|-----|------|
| 1 | 落影 | `shadowBlur=12`, `shadowOffsetY=6`, `shadowColor=rgba(0,0,0,0.6)`, `fillStyle=rgba(0,0,0,0.4)`, 椭圆 `radius*1.1 × radius*0.5` |
| 2 | 将领光环(有将领时) | 旋转六边形金环 `#FFD700`, `shadowBlur=20`, `lineWidth=4`, alpha 正弦呼吸 `0.5+sin(t/150)*0.5` |
| 2b | 光环友军(非将受光环) | 椭圆 `rgba(255,215,0,0.15)` 填充 + `rgba(255,215,0,0.5)` 虚线 `[4,4]` 描边 |
| 3 | 底座侧面 | `darkenColor(阵营色, 50)`, 矩形柱体 `(x-r,y) → (x+r,y+5)` |
| 4 | 底座顶面 | 线性渐变 `lighten(阵营色,30) → 阵营色 → darken(阵营色,30)`, 椭圆 `radius × radius*0.85` |
| 5 | 金属刻线 | `rgba(255,255,255,0.2)`, `lineWidth=1`, 同心椭圆半径 75% / 50% |
| 6 | 发光边框 | 首单位: `#FFD700`, `lineWidth=3`, `shadowBlur=10` ; 其余: `lighten(阵营色,20)`, `lineWidth=2`, `shadowBlur=4` |
| 7 | 单位图标 | 白色 `#FFF` 填充+描边, `lineWidth=2.5`, `shadowBlur=4`, `shadowOffsetY=1`, `lineCap='round'` `lineJoin='round'` |
| 8 | 血条 | 见第二章 |
| 9 | 星级/皇冠 | 见 §1.7 |
| 10 | 损伤裂痕 | HP<70%: 1-3条 `rgba(0,0,0,0.6)` 对角线, `lineWidth=1`, `lineCap='round'` |
| 11 | 受击闪烁 | 200ms红光: `shadowColor=#FF4040`, `shadowBlur=14`, ±1px抖动; 其后红环: `rgba(255,80,80,0.95)`, `lineWidth=4`, `lighter` 混合 |

### 1.2 棋子尺寸

| 属性 | 首单位 | 其他单位 |
|------|--------|----------|
| 半径 | 14px | 12px |
| 图标缩放 | 1.1× | 0.9× |
| 最大堆叠 | 3 | 3 |
| 棋子间距 | 20px | 20px |

### 1.3 颜色工具函数

```js
lightenColor(color, percent)  // RGB 各通道 +2.55*percent, 上限 255
darkenColor(color, percent)   // RGB 各通道 -2.55*percent, 下限 0
```

### 1.4 单位类型图标

所有图标白色 `#FFF`, `lineWidth=2.5`, `lineCap='round'`, `lineJoin='round'`。

#### 步兵 (INFANTRY)
- 钢盔: `arc(0,-4,3, PI→0)` + 帽檐线 `(-4,-4)→(4,-4)` `lineWidth=1`
- 躯干: `fillRect(-2,-3,4,6)` + 背包 `rgba(255,255,255,0.7)` `fillRect(-3,-2,1,4)`
- 斜挎步枪: `(-4,3)→(5,-5)` `lineWidth=1.5`
- 跨立双腿: `(-1,3)→(-3,8)` + `(1,3)→(3,8)` `lineWidth=2`

#### 坦克 (TANK, 1.25×)
- 倾斜前装底盘: 多边形 `(-7,4)→(7,4)→(9,6)→(-9,6)`
- 车体: `fillRect(-6,0,12,4)`
- 流线炮塔: 多边形 `(-4,0)→(-2,-3)→(2,-3)→(4,0)`
- 主炮: `(2,-1)→(10,-1)` `lineWidth=2.5`
- 负重轮: 5个 `rgba(0,0,0,0.4)` 矩形, 步进3, 遍历 -7~7

#### 重型坦克 (HEAVY_TANK, 1.15×)
- 厚重倾斜底盘: 多边形 `(-11,3)→(8,3)→(11,6)→(9,8)→(-12,8)`
- 车体上层: `fillRect(-10,-1,16,4)`
- 排气栅: `rgba(0,0,0,0.5)` `fillRect(-9,-1,1.5,4)` + `fillRect(-6.5,-1,1.5,4)`
- 巨型炮塔: 多边形 `(-7,-1)→(-5,-6)→(4,-6)→(7,-1)`
- 炮塔侧装甲: `rgba(0,0,0,0.2)` 多边形 `(-4,-2)→(-3,-4)→(3,-4)→(4,-2)`
- 车长塔: `fillRect(-4,-7.5,3,1.5)`
- 长身管主炮: `lineWidth=3.5`, `lineCap='butt'`, `(6,-3)→(16.5,-3)`
- 炮盾: `arc(6,-3,2.5, ±PI/2)`
- 制退器: `fillRect(14.5,-4.5,2,3)`
- 履带: `rgba(0,0,0,0.3)` `fillRect(-11,5.5,21,2.5)`
- 交错负重轮: 5个圆 `radius=1.5`, 步进3.5, 遍历 -9~8, 加 `rgba(0,0,0,0.6)` 描边

#### 反坦克炮 (ARTILLERY)
- 梯形防盾: 多边形 `(-5,1)→(-3,-5)→(3,-5)→(5,1)`
- 观察缝: `rgba(0,0,0,0.6)` `fillRect(-2.5,-3,1.5,1.5)` + `fillRect(1,-3,1.5,1.5)`
- 炮管: `lineWidth=3.5`, `lineCap='butt'`, `(0,-1)→(8,-7)`
- 制退器: 旋转 -0.64rad, `fillRect(-1.5,-2.5,3,5)` + `fillRect(2,-2,2,4)`
- 缓冲器: `fillRect(-2,-1,4,3)`
- 炮架: `fillRect(-4,0,8,4)`
- 车轮: 2圆 `radius=3` 在 (±3,3), `lineWidth=2.5`, 轮毂 `radius=1`
- 驻锄: `(-3,2)→(-9,6)` `lineWidth=2.5` `lineCap='round'`, 铲盘 `fillRect(-10,5,2,3)`

#### 轻型火炮 (LIGHT_ARTILLERY)
- 炮管: `(0,0)→(7,-6)` `lineWidth=2.5`
- 炮膛: `fillRect(-2,0,4,3)`
- 垂直护盾: 多边形 `(-2,-3)→(-1,3)→(1,3)→(2,-3)`
- 辐条车轮: `arc(-2,4,3, 0→2π)` `lineWidth=2`
- 炮架+驻锄: `(0,3)→(-6,7)` `lineWidth=2`, 锚 `fillRect(-7,6,2,2)`

#### 战斗机 (FIGHTER)
- 流线机身: 多边形 `(0,-9)→(-2,-2)→(-2,5)→(0,7)→(2,5)→(2,-2)`
- 后掠主翼: 多边形 `(-2,-1)→(-9,3)→(-9,5)→(-2,2)` + 镜像
- 尾翼: 多边形 `(-1,4)→(-4,6)→(-4,7)→(-1,6)` + 镜像
- 玻璃座舱: `rgba(0,191,255,0.8)` 椭圆 `(0,-1, 1,2.5)`

#### 轰炸机 (BOMBER)
- 宽大机身: 多边形 `(0,-8)→(-3,-4)→(-3,3)→(-1,8)→(1,8)→(3,3)→(3,-4)`
- 平直主翼: 多边形 `(-2,-3)→(-14,-1)→(-14,2)→(-2,2)` + 镜像
- 引擎×4: `fillRect(-6,-3,2,4)`, `fillRect(-11,-2,1.5,3)` + `fillRect(4,-3,2,4)`, `fillRect(9.5,-2,1.5,3)`
- 水平尾翼: 多边形 `(-1,5)→(-6,6)→(-6,8)→(-1,7)` + 镜像
- 领航窗: `rgba(0,191,255,0.7)` `fillRect(-1.5,-6,3,2)` + `arc(0,-8,1,0→2π)`

### 1.5 堆叠标记
- 位置: `(x - 37*0.7, y - 37*0.7)` 六边形左上
- 底圆: `rgba(0,0,0,0.8)`, `radius=8`
- 边框: `#fbbf24`, `lineWidth=1.5`
- 文字: `×N`, `#ffffff`, `bold 11px Arial`

### 1.6 单位数据

| 单位 | 名称 | 费用 | 攻 | 防 | 移 | HP | 射程 | 特性 |
|------|------|------|-----|-----|-----|-----|------|------|
| INFANTRY | 步兵 | 150 | 6 | 4 | 3 | 11 | 1 | 可通过: 陆/山/城/林 |
| TANK | 坦克 | 600 | 12 | 9 | 3 | 16 | 1 | 可通过: 陆/山/城/林 |
| HEAVY_TANK | 重型坦克 | 900 | 15 | 11 | 2 | 20 | 1 | 击杀返1移, 可通过: 陆/山/城/林 |
| ARTILLERY | 反坦克炮 | 500 | 13 | 3 | 2 | 9 | 2 | 对坦克/重坦 +60% |
| LIGHT_ARTILLERY | 轻型火炮 | 600 | 11 | 2 | 3 | 8 | 2 | 攻击后可再移1格 |
| FIGHTER | 战斗机 | 800 | 16 | 6 | 5 | 12 | 1 | 可通过: 陆/水/山/城/林 |
| BOMBER | 轰炸机 | 1200 | 18 | 4 | 4 | 14 | 2 | 范围攻击, 可通过: 全地形 |

### 1.7 老兵与将领

| 系统 | 属性 | 值 |
|------|------|-----|
| 老兵 | 最大等级 | 3 |
| 老兵 | XP 阈值 | [0, 30, 70, 120] |
| 老兵 | 每级攻/防加成 | +20% |
| 将领 | 基础费用 | 1000 金 |
| 将领 | 阵亡后涨价 | 1.4× |
| 将领 | 属性倍率 | 2.0× (攻/防/HP) |
| 将领 | 每回合回血 | 25% 最大 HP |
| 将领 | 光环范围 | 2 格 |
| 将领 | 光环加成 | +20% 攻/防 |

**将领皇冠:**
- 尺寸: 14×8px, 位置 `y - r - 10`
- 填充: 阵营色, 描边: `#FFD700` `lineWidth=1.5`
- 三颗宝珠: `#FFD700` `radius=1.5`

**老兵星级:**
- 外径: 5px, 间距: 2px, 位置 `y - r - 10`
- 填充: `#FFD700`, 描边: `rgba(0,0,0,0.7)` `lineWidth=1`
- 1-3 颗标准五角星

---

## 二、血条（HP Bar）

### 2.1 布局

| 属性 | 值 |
|------|-----|
| 宽度 | `r × 1.8` (首 ~25.2px, 其余 ~21.6px) |
| 高度 | 4.5px |
| 位置 | `y + r + 3` (棋子正下方) |
| 底槽填充 | `rgba(20,20,20,0.8)` |
| 底槽描边 | `rgba(0,0,0,0.9)`, `lineWidth=1` |
| 分隔线 | 每 `barWidth/ceil(maxHP/2)` 一格, `rgba(0,0,0,0.5)` |
| 高光条 | `rgba(255,255,255,0.2)`, 高度 `barHeight/2.5 ≈ 1.8px` |
| 铆钉×2 | `#444`, 2×4.5px, 左右各一 |

### 2.2 颜色分段

| HP 比例 | 色值 | 名称 |
|---------|------|------|
| > 60% | `#609040` | 军绿 |
| 30% – 60% | `#B09030` | 火药黄 |
| ≤ 30% | `#A03030` | 暗沉红 |

---

## 三、地图渲染

### 3.1 地形颜色

| 地形 | 基色 | 暗纹 | config.js 键 |
|------|------|------|-------------|
| 平原 | `#B2A894` | `#9E9480` | LAND / LAND_DARK |
| 森林 | `#54633A` | `#3E4A27` | FOREST / FOREST_DARK |
| 山地 | `#807365` | `#66594B` | MOUNTAIN / MOUNTAIN_DARK |
| 水域 | `#4F7080` | `#3A5563` | WATER / WATER_DARK |
| 浅水 | `#5A7B8A` | — | WATER_SHALLOW |

渲染: 径向渐变 `addColorStop(0, 基色)` → `addColorStop(1, 暗纹)`, 中心 `0.1*r` → 边缘 `1.2*r`。

### 3.2 地形纹理

**所有地形共通 — 等高线:**
- `strokeStyle = rgba(0,0,0,0.05)`, `lineWidth = 0.5`
- 8px 纵向间隔的二次贝塞尔曲线

**水域 — 波浪:**
- 3 条线, `strokeStyle = rgba(255,255,255,0.15)`, `lineWidth = 1.5`
- 每条: `quadraticCurve(x-12,y+yoff±4 → x, y+yoff → x+12, y+yoff±4)`

**山地 — 三角山峰:**
- 3 座峰, 坐标 `{x:-6,y:4,s:1.2}`, `{x:4,y:6,s:1.5}`, `{x:0,y:-2,s:1.8}`
- 阴影面: `rgba(0,0,0,0.2)`, 受光面: `rgba(255,255,255,0.1)`, 轮廓: `rgba(255,255,255,0.2)` `lineWidth=1`

**森林 — 树冠:**
- 4 个圆, 坐标 `{x:-8,y:-5,r:5}`, `{x:6,y:-4,r:6}`, `{x:0,y:4,r:7}`, `{x:-4,y:6,r:4}`
- 填充: `rgba(30,45,15,0.4)`, 描边: `rgba(0,0,0,0.3)` `lineWidth=1`

**平原 — 虚线十字:**
- `strokeStyle = rgba(0,0,0,0.08)`, `setLineDash([2,4])`
- 竖线 `(x, y-r+5) → (x, y+r-5)`, 横线 `(x-r+5, y) → (x+r-5, y)`

### 3.3 领土标识

**渐变覆盖 (玩家拥有地块):**
- 中心 `0.4*r` → 边缘 `r`
- `addColorStop(0, 阵营色+00)` — 全透
- `addColorStop(0.8, 阵营色+20)` — 12.5% 不透明
- `addColorStop(1, 阵营色+60)` — 37.5% 不透明

**领土边框:**
- 拥有: `brightenColor(阵营色, 0.24)`, `lineWidth=2.2`
- 中立: `rgba(255,255,255,0.05)`, `lineWidth=0.5`, `globalAlpha=0.5`
- 争夺中: 阵营色条纹 `lineWidth=2`, `globalAlpha=0.18`, 间距 6px

**选中地块:**
- `strokeStyle=#FFFFFF`, `lineWidth=2.5`
- 四角括号 `#FF3333`, `lineWidth=3`, 偏移 `0.9*r`, 臂长 5px

### 3.4 军事网格 (drawMilitaryGrid)

| 要素 | 样式 |
|------|------|
| 六边轮廓 | `rgba(255,255,255,0.03)`, `lineWidth=0.5` |
| 顶点十字 | `rgba(255,255,255,0.06)`, `lineWidth=0.8`, 每向 2px |
| 坐标数字 | `rgba(255,255,255,0.12)`, `8px monospace`, 截取 q+10 / r+10 末两位, 偏移 `y + r*0.78` |

### 3.5 高亮与覆盖

| 类型 | 样式 |
|------|------|
| 可移动 | 外圈 `#3b82f6` `shadowBlur=12` `lineWidth=2.5` `alpha=0.85` ; 内圈 `rgba(59,130,246,0.4)` `lineWidth=1.5` 缩进-3 |
| 可攻击 | 外圈 `#ef4444` `shadowBlur=16` `lineWidth=3` 正弦脉冲 `sin(t/400)*0.3+0.7` ; 内圈 `rgba(239,68,68,0.5)` `lineWidth=1.5` 缩进-3 |
| 威胁区域 | 填充 `rgba(239,68,68, min(0.4, 0.15+重叠数*0.05))` ; 虚线边框 `rgba(239,68,68,0.6)` `lineWidth=1.5` `[3,3]` |
| 攻击箭头 | 虚线 `rgba(239,68,68,0.6)` `lineWidth=2` `[5,5]` ; 三角箭头 `rgba(239,68,68,0.8)` `size=8` ±30° 扩展 |
| 威胁预测 | 虚血条 `rgba(239,68,68,0.6)` ; 圆形 `rgba(0,0,0,0.7) r=10` + 图标: 💀`#10b981` / ⚠️`#ef4444` / ⚔️`#f59e0b` |

---

## 四、城市与基地标识

### 4.1 六边形徽章

| 城市类型 | 收入 | 尺寸 | 主题色 (浅 → 中 → 深) |
|---------|------|------|------------------------|
| 普通城市 | 300 | 11px | `#f5c842` `#daa520` `#b8860b` |
| 基地 | 300 | 14px | `#ffd700` `#ffa500` `#ff8c00` |
| 大都市 | 800 | 11px | `#ff9999` `#ff4d4d` `#cc0000` |
| 导弹基地 | 50 | 11px | `#cc99ff` `#9933ff` `#6600cc` |
| 补给站 | 50 | 11px | `#b3ffb3` `#33cc33` `#009900` |
| 机场 | 100 | 11px | `#99ccff` `#4aa3ff` `#0066cc` |
| 工业城市 | 100 | 11px | `#cccccc` `#999999` `#666666` |

渲染: 径向渐变 `addColorStop(0, 浅) → addColorStop(0.7, 中) → addColorStop(1, 深)`
- 拥有者: 描边 阵营色, `lineWidth=3.5`(基地)/`3`(城市)
- 中立: 描边 `#8b4513`(基地)/`#8b7355`(城市), `lineWidth=2.5/2`
- 图标: 白色 `★`, `bold 14/12px Arial`, `shadowBlur=8` `rgba(0,0,0,0.4)` `shadowOffsetY=2`

### 4.2 主权城市呼吸脉冲

| 属性 | 值 |
|------|-----|
| 脉冲周期 | 500ms (CITY_PULSE_PERIOD) |
| 外圈光晕 | `lighter` 混合, `lineWidth=14`, alpha = `min(0.22×pulse, 0.5)` |
| 主边框 | `brightenColor(阵营色, 0.5)`, `lineWidth=6`, alpha = `min(0.7×pulse, 1.0)` |
| 内高光 | `rgba(255,255,255,0.08)`, `lineWidth=1.6`, alpha = `0.9×pulse` |
| 脉冲值 | `0.7 + 0.45 × (sin(Date.now()/period)/2 + 0.5)` |

### 4.3 所有者旗帜
- 位置: `(x+r-2, y-r+2)`
- 外白圆: `radius=8`, `shadowBlur=4`, `shadowColor=rgba(0,0,0,0.6)`
- 内色圆: `radius=7`, 阵营色
- 图标: `⚑`, `bold 8px Arial`, `#ffffff`

### 4.4 占领进度条
- 位置: `y - r - 12` (六边形上方)
- 尺寸: 40×5px
- 背景: `rgba(0,0,0,0.6)`
- 填充: `#4caf50`, 按 `progress/maxProgress` 比例
- 边境: `rgba(255,255,255,0.3)`, `lineWidth=1`

### 4.5 占领常数

| 属性 | 值 |
|------|-----|
| 城市耐久 | 10 |
| 基地耐久 | 20 |
| 步兵占领速率 | 5/步兵/回合 |

---

## 五、地形加成

### 5.1 防御加成

| 地形 | 加成 |
|------|------|
| 基地 | +120% |
| 山地 | +80% |
| 城市 | +40% |
| 森林 | +30% |

### 5.2 攻击加成 (TERRAIN_ATTACK_BONUS)

| 地形 | 单位 | 加成 |
|------|------|------|
| 森林 | 步兵 | +30% |
| 平原 | 坦克 | +20% |
| 平原 | 重型坦克 | +20% |

---

## 六、视觉特效

### 6.1 特效总表

| 特效 | 持续 | 规格 |
|------|------|------|
| 枪口火焰 | 110ms | 椭圆 `r=0→18→0`, 径向: 白→青→琥珀→透, 核心热斑 `rgba(255,255,240,...)` |
| 弹丸曳光 | 220ms | 线性格拉: 透→0.8→0.95→白, `lineWidth=4`(加农)/`2.2`(弹) |
| 炮弹弧线 | 550ms | `rgba(255,220,120,0.98)` `lineWidth=2.4` `[4,4]` 虚线, 抛物线弧高80 |
| 爆炸 | 380ms | 核心闪白 → 7碎粒 `rgba(170,140,120,...)` → 冲击波环 `rgba(80,50,20,...)`, r_max=20~34 |
| 烟雾 | 1000ms | 随机漂移 `±0.25`, 径向: 灰白→灰→透, `lighter` 混合, r=2→5 |
| 浮动文字 | 1000ms | `Orbitron` 粗斜体, 上漂25px, 弹入 1.5→1×, 淡出, `shadowBlur=8` |
| 战略脉冲 | 2000ms | 导弹红/补给绿/大都市黄, 3圈扩散 `[12,8]` 虚线, 核心辉光 |
| 屏幕闪白 | 400-600ms | 径向渐变 `alpha = life²×0.25`, 边缘浓中央淡 |
| 屏幕震动 | 300-500ms | 随机偏移, 最大幅度 16(导弹)/6(补给) |
| 全局VFX阴影 | 持续 | `shadowColor=rgba(180,205,255,0.55)`, `shadowBlur=14` |

### 6.2 武器冲击延迟

| 单位 | 飞行(ms) | 击中延迟(ms) |
|------|----------|-------------|
| 步兵 | 220 | 120 |
| 坦克 | 220 | 200 |
| 重型坦克 | 220 | 280 |
| 反坦克炮 | 550 | 420 |
| 轰炸机 | 220 | 360 |
| 战斗机 | 220 | 160 |
| 默认 | 220 | 160 |

---

## 七、阵营色系统

### 7.1 主色

| 键 | 色值 | 用途 |
|----|------|------|
| PLAYER1 | `#d9382b` | 红方棋子底座、领土色、UI 红方标识 |
| PLAYER2 | `#2388e0` | 蓝方棋子底座、领土色、UI 蓝方标识 |
| PLAYER3 | `#6B7A4D` | 第三方 (未使用) |
| PLAYER1_DARK | `#9e2626` | 红方暗色 |
| PLAYER2_DARK | `#186aa6` | 蓝方暗色 |
| PLAYER3_DARK | `#53603E` | 第三方暗色 |
| PLAYER1_GLOW | `rgba(217,56,43,0.45)` | 红方辉光 |
| PLAYER2_GLOW | `rgba(35,136,224,0.45)` | 蓝方辉光 |

### 7.2 UI 辅助色

| 键 | 色值 | 用途 |
|----|------|------|
| NEUTRAL | `#6b7280` | 中立色 |
| MOVE_HIGHLIGHT | `#3b82f6` | 可移动格亮显 |
| ATTACK_HIGHLIGHT | `#ef4444` | 可攻击格亮显 |
| GRID | `rgba(255,255,255,0.05)` | 网格线 |
| SELECTED | `#E6C15A` | 选中 (旧) |
| HIGHLIGHT | `#E0B94F` | 亮显 (旧) |
| DANGER | `#FF4444` | 危险 (旧) |
| FRONTLINE | `rgba(255,255,255,0.15)` | 前线叠加 |
| SUPPLY_LINE | `#E6C15A` | 补给线 |
| FOG_OF_WAR | `rgba(18,22,26,0.7)` | 战争迷雾 |
| CITY_NEUTRAL | `#A8A082` | 中立城市 |
| CITY_CAPITAL | `#E6C15A` | 首都 |
| BASE_FIXED | `#454545` | 固定基地 |
| CITY_OWNED | `#DAD6CF` | 已占领城市 |

---

## 八、CSS 样式

### 8.1 CSS 变量 (:root)

```css
--bg-primary: #0f1724;
--bg-secondary: #1a2332;
--bg-tertiary: #252d3d;
--glass-bg: rgba(15, 23, 36, 0.45);
--glass-border: rgba(255, 255, 255, 0.08);
--player1-color: #d9382b;
--player2-color: #2388e0;
--accent-orange: #d97706;
--accent-gold: rgba(245, 158, 11, 0.9);
--accent-green: #10b981;
--text-primary: #f8f9fa;
--text-secondary: #adb5bd;
--text-dim: #6b7280;
--border-color: rgba(255, 255, 255, 0.15);
--border-highlight: rgba(217, 119, 6, 0.6);
--shadow-sm: 0 4px 6px rgba(0, 0, 0, 0.5);
--shadow-md: 0 8px 16px rgba(0, 0, 0, 0.6);
--shadow-lg: 0 12px 32px rgba(0, 0, 0, 0.7);
--glow-text: 0 0 10px rgba(255, 255, 255, 0.3);
--font-primary: 'Inter', 'Microsoft YaHei', sans-serif;
--font-display: 'Orbitron', monospace;
--panel-width: 320px;
--command-bar-height: 72px;
```

### 8.2 字体

| 用途 | 字体栈 |
|------|--------|
| 主 UI | `'Inter', 'Microsoft YaHei', sans-serif` |
| 数字/标题 | `'Orbitron', monospace` |
| Canvas 图标/徽章 | `'Arial'` |
| 网格坐标 | `'monospace'` |
| 浮动文字 | `italic bold {size}px 'Orbitron', 'Microsoft YaHei', sans-serif` |
| 外部字体 | Google Fonts: Inter (400,500,600,700) + Orbitron (500,700,900) |

### 8.3 Canvas

```css
#game-canvas {
    background: #1a2332;
    cursor: crosshair;
    box-shadow: inset 0 0 20px rgba(0, 0, 0, 0.3);
    filter: contrast(1.15) brightness(0.95);
    -webkit-filter: contrast(1.15) brightness(0.95);
    will-change: filter;
}
```

### 8.4 后处理 (CSS 伪元素)

**body::before — CRT 扫描线:**
```css
z-index: 2; opacity: 0.15; pointer-events: none;
background-size: 100% 2px, 3px 100%;
/* 水平扫描线: rgba(18,16,16,0) 50% → rgba(0,0,0,0.25) 50% */
/* 垂直色边: rgba(255,0,0,0.06) → rgba(0,255,0,0.02) → rgba(0,0,255,0.06) */
```

**body::after — 暗角:**
```css
z-index: 1; pointer-events: none;
radial-gradient(circle, rgba(0,0,0,0) 40%, rgba(0,0,0,0.8) 120%)
```

**#game-container::after — 画布暗角+扫描线:**
```css
z-index: 12; pointer-events: none; mix-blend-mode: multiply; opacity: 0.95;
/* 暗角: radial-gradient(circle at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.32) 100%) */
/* 扫描线: repeating-linear-gradient(0deg, rgba(0,0,0,0.04) 0/1px, rgba(0,0,0,0) 2/4px) */
```

### 8.5 指挥条

```css
background: linear-gradient(180deg, rgba(8,12,18,0.8) 0%, rgba(15,23,36,0.6) 100%);
backdrop-filter: blur(12px) saturate(140%);
border-bottom: 1px solid var(--glass-border);
height: 72px; padding: 0 24px;
box-shadow: 0 4px 30px rgba(0,0,0,0.5);
/* 顶部: 2px 装饰线 linear-gradient(90deg, transparent, var(--accent-orange) 50%, transparent) */
```

### 8.6 战术面板

```css
background: linear-gradient(180deg, rgba(8,12,18,0.4) 0%, rgba(15,23,36,0.6) 50%, rgba(8,12,18,0.4) 100%);
backdrop-filter: blur(16px) saturate(150%);
border-left: 1px solid var(--glass-border);
box-shadow: -8px 0 32px rgba(0,0,0,0.7), inset 1px 0 2px rgba(255,255,255,0.1);
transition: transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
/* 折叠按钮: 40×80px, border-radius: 8px 0 0 8px */
/* 滚动条: 6px宽, 轨道 rgba(0,0,0,0.2), 滑块 rgba(217,119,6,0.4)→hover 0.6 */
```

### 8.7 信息卡片

```css
background: linear-gradient(135deg, rgba(37,45,61,0.25) 0%, rgba(26,35,50,0.4) 100%);
backdrop-filter: blur(8px);
border: 1px solid var(--glass-border); border-radius: 12px;
box-shadow: 0 4px 16px rgba(0,0,0,0.3), inset 0 1px 2px rgba(255,255,255,0.08);
margin-bottom: 20px; overflow: hidden;
/* ::before 顶线: 1px linear-gradient(90deg, transparent, rgba(217,119,6,0.4) 50%, transparent) */
```

### 8.8 动作按钮

```css
background: linear-gradient(135deg, rgba(37,45,61,0.4) 0%, rgba(26,35,50,0.6) 100%);
backdrop-filter: blur(6px);
border: 1px solid rgba(255,255,255,0.2); border-radius: 10px;
padding: 14px 18px; font: 14px/600;
/* hover: border var(--accent-orange), translateX(-4px) scale(1.02), amber glow */
/* disabled: opacity 0.4, 无hover */
```

### 8.9 玩家徽章

```css
48×48px circle, border-radius: 50%;
background: linear-gradient(135deg, rgba(255,255,255,0.1), rgba(0,0,0,0.2));
border: 3px solid var(--player-color);
box-shadow: 0 0 16px rgba(217,56,43,0.4), inset 0 2px 4px rgba(255,255,255,0.1);
/* ::before: ⭐, 24px */
```

### 8.10 资源显示

```css
background: rgba(255,255,255,0.05);
border: 1px solid var(--border-color); border-radius: 8px;
padding: 8px 16px; gap: 8px;
/* value: Orbitron 18px/700, color: var(--accent-gold), min-width: 60px */
```

### 8.11 六边形提示框

```css
background: rgba(15,23,36,0.95);
border: 1px solid rgba(217,119,6,0.4); border-radius: 6px;
padding: 8px 12px; font: 12px;
box-shadow: var(--shadow-md); z-index: 1000;
max-width: 200px; opacity: 0→1; transition: 0.15s;
/* label: var(--text-secondary) */
/* value: var(--accent-gold), 600 */
```

### 8.12 经济卡片

```css
background: linear-gradient(135deg, rgba(30,41,59,0.9) 0%, rgba(15,23,42,0.95) 100%);
/* row: padding 10px 12px, border-radius 6px, background rgba(0,0,0,0.2), border 1px solid rgba(255,255,255,0.05) */
/* .player1: border-left 3px solid #ef4444 */
/* .player2: border-left 3px solid #3b82f6 */
/* value: Orbitron 15px/700 */
```

### 8.13 胜利弹窗

```css
background: rgba(0,0,0,0.85); backdrop-filter: blur(8px); z-index: 9999;
/* content: border 3px transparent, border-image amber gradient, border-radius 16px, padding 48px 64px */
/* 标题: Orbitron 42px/900, #f59e0b, text-shadow glow, letter-spacing 2px */
/* 图标: 🏆 80px, 弹跳动画 1s */
/* 按钮: padding 16px 48px, linear-gradient(135deg, #d97706, #f59e0b) */
```

### 8.14 战斗预测弹窗

```css
backdrop-filter: blur(20px); z-index: 10001;
/* content: border 2px solid rgba(217,119,6,0.6), border-radius 16px */
/* header: linear-gradient(135deg, #d97706, #f59e0b), padding 20px */
/* 标题: Orbitron 28px/900, white, letter-spacing 2px */
/* attacker section: border-color rgba(59,130,246,0.5) */
/* defender section: border-color rgba(239,68,68,0.5) */
/* VS: Orbitron 32px/900, #f59e0b, pulseGlow 动画 (scale 1→1.1, shadow 展开) */
/* HP条: 24px高, 背景 rgba(0,0,0,0.4) */
/*   attacker fill: linear-gradient(90deg, #3b82f6, #60a5fa) */
/*   defender fill: linear-gradient(90deg, #ef4444, #f87171) */
/* warning states: .danger (红), .caution (琥珀), .favorable (绿) */
/* 取消: rgba(100,116,139,0.3); 确认: linear-gradient(135deg, #d97706, #f59e0b) */
```

### 8.15 消息弹窗

```css
z-index: 10000; transparent bg; padding-top: 80px;
/* content: border 2px amber gradient, border-radius 12px, padding 20px 32px */
/* icon: 32px */
/*   ℹ️ info, ✓ #10b981 success, ⚠️ warning, ✗ #ef4444 error, ⚔️ combat, 💰 income, 🎖️ recruit, 🏳️ capture */
/* text: 16px, var(--text-primary), 500, line-height 1.5 */
/* auto-hide: success 2500/3000ms (spectator/normal), 其余 800/2000ms */
```

### 8.16 玩家选择弹窗

```css
background: radial-gradient(circle, rgba(15,23,36,0.7) 0%, rgba(0,0,0,0.9) 100%);
backdrop-filter: blur(12px) saturate(120%); z-index: 10000;
/* content: blur(20px), border 2px solid rgba(255,255,255,0.15), border-radius 20px, min-width 500px, max-width 600px */
/* title: Orbitron 32px/900, #f59e0b, letter-spacing 3px */
/* subtitle: 14px, var(--text-secondary) */
/* option: bg rgba(255,255,255,0.05), border 2px solid rgba(255,255,255,0.1), border-radius 10px, padding 16px 12px */
/* option checked: bg rgba(217,119,6,0.15), border #f59e0b, amber glow */
/* VS: Orbitron 24px/900, var(--text-dim), 两侧横线 */
/* 开始: padding 18px 60px, linear-gradient(135deg, #d97706, #f59e0b), border-radius 10px, Orbitron 18px/700, letter-spacing 2px */
```

### 8.17 观战控制

```css
/* control-btn: 50×50px, linear-gradient(135deg, #d97706, #f59e0b), border-radius 8px, 20px font */
/* 暂停态: linear-gradient(135deg, #059669, #10b981) */
/* speed-select: 50px高, bg rgba(26,35,50,0.8), border 2px solid rgba(217,119,6,0.5), border-radius 8px, 14px/600 */
```

### 8.18 结束回合按钮

```css
background: linear-gradient(135deg, #d97706 0%, #b45309 100%);
padding: 12px 28px; border-radius: 8px;
font: Orbitron 14px/700; letter-spacing: 1px; uppercase;
box-shadow: 0 4px 12px rgba(217,119,6,0.3), inset 0 1px 2px rgba(255,255,255,0.2);
/* hover: translateY(-2px) + ::before 横扫光亮 */
```

---

## 九、AI 观战速度

| 速度 | 延迟 |
|------|------|
| very-slow | 2000ms |
| slow | 1000ms |
| normal | 500ms |
| fast | 100ms |
| instant | 10ms |

---

## 十、战略设施

| 设施 | 效果 | 数值 |
|------|------|------|
| 导弹基地 | 对全体敌方单位每回合 | 2 HP 伤害 |
| 补给站 | 对全体己方单位每回合 | 4 HP 治疗 |

**维修恢复:**
| 位置 | 恢复率 |
|------|--------|
| 基地 | 15% 最大 HP |
| 城市 | 10% 最大 HP |

---

## 十一、视觉参数 (config.js VISUALS)

| 键 | 值 |
|----|-----|
| BORDER_BRIGHTEN_TERRITORY | 0.24 |
| BORDER_BRIGHTEN_CITY | 0.26 |
| CITY_PULSE_PERIOD | 500ms |
| CITY_BORDER_WIDTH | 6.0px |
| CITY_GLOW_WIDTH | 14px |

---

*文件生成时间: 2026-04-29 | 覆盖源文件: config.js / map.js / unit.js / ui.js / visual-effects.js / game.js / main.css*
