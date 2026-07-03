// 地图类
// ── 地形贴图管理器 ──
class TileSpriteManager {
    // sprites[terrain][variant] = Image | null
    static sprites = {};
    static loaded = false;
    static loadedCount = 0;
    static totalCount = 0;
    static onAllLoaded = null; // 回调：全部加载完成后触发

    static init() {
        if (TileSpriteManager.loaded) return;
        const terrains = ['land', 'water', 'mountain', 'forest'];
        const variants = [1, 2, 3];
        TileSpriteManager.totalCount = terrains.length * variants.length;
        TileSpriteManager.loadedCount = 0;

        terrains.forEach(terrain => {
            TileSpriteManager.sprites[terrain] = {};
            variants.forEach(v => {
                const img = new Image();
                img.onload = () => {
                    TileSpriteManager.loadedCount++;
                    if (TileSpriteManager.loadedCount >= TileSpriteManager.totalCount) {
                        TileSpriteManager.loaded = true;
                        console.log('地形贴图已全部加载');
                        if (TileSpriteManager.onAllLoaded) TileSpriteManager.onAllLoaded();
                    }
                };
                img.onerror = () => {
                    TileSpriteManager.loadedCount++;
                    console.warn(`地形贴图加载失败: assets/terrain/${terrain}_${v}.png`);
                    if (TileSpriteManager.loadedCount >= TileSpriteManager.totalCount) {
                        TileSpriteManager.loaded = true;
                        if (TileSpriteManager.onAllLoaded) TileSpriteManager.onAllLoaded();
                    }
                };
                img.src = `assets/terrain/${terrain}_${v}.png`;
                TileSpriteManager.sprites[terrain][v] = img;
            });
        });
    }

    // 根据坐标确定性选择变体（帧间不变）
    static getVariant(tile) {
        let h = tile.q * 374761 + tile.r * 668265;
        h = (h ^ (h >> 13)) * 1274126177;
        return 1 + ((h ^ (h >> 16)) & 0x7fffffff) % 3;
    }

    // 获取格子对应的贴图，失败返回 null
    static getSprite(tile) {
        const terrain = tile.terrain;
        if (!TileSpriteManager.sprites[terrain]) return null;
        const variant = TileSpriteManager.getVariant(tile);
        const img = TileSpriteManager.sprites[terrain][variant];
        if (img && img.complete && img.naturalWidth > 0) return img;
        return null;
    }
}

class GameMap {
    // 城市图标缓存
    static cityIcons = {};
    static flagIcon = null;
    static iconsLoaded = false;

    static initCityIcons() {
        if (GameMap.iconsLoaded) return;
        const types = ['normal', 'industrial', 'airport', 'base', 'missile', 'supply', 'metropolis', 'port'];
        let loaded = 0;
        types.forEach(type => {
            const img = new Image();
            img.onload = () => {
                loaded++;
                if (loaded >= types.length) console.log('城市图标已全部加载');
            };
            img.onerror = () => {
                loaded++;
                console.warn(`城市图标加载失败: assets/city_icons/${type === 'port' ? 'port' : 'city_' + type}.png，回退矢量`);
            };
            img.src = `assets/city_icons/${type === 'port' ? 'port' : 'city_' + type}.png`;
            GameMap.cityIcons[type] = img;
        });
        // 所有者旗帜
        GameMap.flagIcon = new Image();
        GameMap.flagIcon.onload = () => console.log('旗帜图标已加载');
        GameMap.flagIcon.onerror = () => console.warn('旗帜图标加载失败，回退矢量');
        GameMap.flagIcon.src = 'assets/city_icons/owner_flag.png';
        GameMap.iconsLoaded = true;
    }

    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.tiles = [];
        this.generate();
    }
    
    // 生成地图
    generate() {
        // 第1步：初始化地形
        for (let r = 0; r < this.rows; r++) {
            for (let q = 0; q < this.cols; q++) {
                const tile = {
                    q: q - Math.floor(r / 2),
                    r: r,
                    terrain: this.generateTerrain(q, r),
                    owner: null,
                    units: [],
                    isCity: false,
                    isBase: false,
                    captureProgress: 0,  // 占领进度
                    maxCaptureProgress: 0,  // 最大占领进度（城市10，基地20）
                    capturingPlayer: null,  // 正在占领的玩家ID
                    income: 0  // 固定收入值（将在后面计算）
                };
                this.tiles.push(tile);
            }
        }
        
        // 第2步：执行地形平滑（2-3次）
        for (let i = 0; i < 2; i++) {
            this.smoothTerrain();
        }
        
        // 第2.5步：生成初始山脉
        this.generateMountainRanges();
        
        // 【低成本改进3】清理孤立地形碎片
        this.cleanIsolatedTerrain();
        
        // 【低成本改进5】扩展内陆水连续性
        this.expandWaterClusters();
        
        // 第3步：生成城市（带最小间距约束）
        this.generateCities();
        
        // 第4步：为玩家分配公平的起始基地
        this.assignStartingCities();
        
        // 第4.5步：在基地间生成战略山脉
        this.generateMountainBetweenBases();
        
        // 第5步：验证战略路径（如果失败则微调地图）
        this.validateStrategicPaths();
        
        // 最后步：为每个地块生成固定的收入值
        this.generateTileIncome();

        // 第5.5步：区域分层结构（安全区 / 缓冲区 / 中央争夺区）
        this.applyZoneStructure();

        // 第6步：平衡双方经济潜力（保全争夺区结构）
        this.balanceEconomicPotential();
    }

    // 从战役场景生成地图
    generateFromScenario(scenario) {
        // 清空构造函数中 generate() 产生的随机地图数据
        this.tiles = [];

        const mapCfg = scenario.map;
        const fixedTiles = (mapCfg.fixedTiles || []).map(t => {
            // 支持网格坐标 (col, row) 自动转换为轴向坐标 (q, r)
            const r = t.r !== undefined ? t.r : t.row;
            const q = t.q !== undefined ? t.q : (t.col - Math.floor(r / 2));
            return { ...t, q, r };
        });
        // 收集需要设为城市的坐标集合
        const fixedCityCoords = new Set(
            fixedTiles.filter(t => t.cityType).map(t => `${t.q},${t.r}`)
        );

        // 第1步：初始化地形（支持 terrainGrid 完全固定地形）
        const hasFixedTerrain = mapCfg.terrainGrid && mapCfg.terrainGrid.length > 0;
        if (hasFixedTerrain) {
            console.warn(`[战役·地图] 使用完全固定地形 (terrainGrid, ${mapCfg.terrainGrid[0].length}×${mapCfg.terrainGrid.length})`);
            this.generateFromTerrainGrid(mapCfg.terrainGrid);
        } else {
            console.log('[战役] 使用随机地形 + 固定地块叠加');
            for (let r = 0; r < this.rows; r++) {
                for (let q = 0; q < this.cols; q++) {
                    const tile = {
                        q: q - Math.floor(r / 2),
                        r: r,
                        terrain: this.generateTerrain(q, r),
                        owner: null,
                        units: [],
                        isCity: false,
                        isBase: false,
                        captureProgress: 0,
                        maxCaptureProgress: 0,
                        capturingPlayer: null,
                        income: 0
                    };
                    this.tiles.push(tile);
                }
            }

            // 第2步：地形平滑（仅随机地形需要）
            for (let i = 0; i < 2; i++) {
                this.smoothTerrain();
            }
            this.generateMountainRanges();
            this.cleanIsolatedTerrain();
            this.expandWaterClusters();
        }

        // 第3步：覆盖固定地块（城市 / 基地 / 特殊地形）
        console.log(`[战役] 应用 ${fixedTiles.length} 个固定地块`);
        for (const ft of fixedTiles) {
            const tile = this.getTile(ft.q, ft.r);
            if (!tile) continue;
            if (ft.terrain) tile.terrain = ft.terrain;
            if (ft.cityType) {
                tile.isCity = true;
                tile.cityType = ft.cityType;
                if (ft.cityType === 'base') {
                    tile.isBase = true;
                    tile.baseOwner = ft.baseOwner;
                    tile.owner = ft.owner;
                    tile.maxCaptureProgress = CONFIG.CAPTURE ? CONFIG.CAPTURE.BASE_DURABILITY : 20;
                } else {
                    tile.maxCaptureProgress = CONFIG.CAPTURE ? CONFIG.CAPTURE.CITY_DURABILITY : 10;
                }
            }
            if (ft.owner !== undefined) tile.owner = ft.owner;
            if (ft.baseOwner !== undefined) {
                tile.baseOwner = ft.baseOwner;
                tile.isBase = true;
            }
        }

        // 第4步：生成额外随机城市（仅随机地形场景才需要）
        if (!hasFixedTerrain) {
            this.generateCitiesExcluding(fixedCityCoords);
        }

        // 第4.5步：领土填充
        this.assignScenarioTerritory();

        // 第5步：验证路径（仅随机地图，固定地形跳过——避免破坏预设的河流/海峡布局）
        if (!hasFixedTerrain) {
            this.validateStrategicPaths();
        }

        // 第6步：生成收入
        this.generateTileIncome();

        // 第7步：区域结构与经济平衡 —— 仅对随机地图生效，固定地形场景跳过（避免破坏预设布局）
        if (!hasFixedTerrain) {
            this.applyZoneStructure();
            this.balanceEconomicPotential();
        } else {
            console.log('[战役] 跳过区域结构/经济平衡（固定地形场景）');
        }
    }

    // 从 terrainGrid 字符串数组生成固定地形
    generateFromTerrainGrid(grid) {
        const terrainMap = {
            'G': 'land', 'g': 'land',
            'F': 'forest', 'f': 'forest',
            'M': 'mountain', 'm': 'mountain',
            'W': 'water', 'w': 'water',
            '.': 'land'
        };
        for (let r = 0; r < this.rows; r++) {
            const row = (grid[r] || '');
            for (let col = 0; col < this.cols; col++) {
                const ch = col < row.length ? row[col] : 'G';
                const terrain = terrainMap[ch] || 'land';
                const tile = {
                    q: col - Math.floor(r / 2),
                    r: r,
                    terrain: terrain,
                    owner: null,
                    units: [],
                    isCity: false,
                    isBase: false,
                    captureProgress: 0,
                    maxCaptureProgress: 0,
                    capturingPlayer: null,
                    income: 0
                };
                this.tiles.push(tile);
            }
        }
    }

    // 从己方城市洪泛填充领土所有权（让每个可通行的六边形归属于最近己方城市）
    // 战役模式在 endTurn 中每回合调用，保持领土描边紧跟战线
    assignScenarioTerritory() {
        // 使用所有己方城市作为"引力源"（不仅仅是基地）
        const ownedCities = this.tiles.filter(t => t.isCity && t.owner !== null && t.owner !== undefined);
        if (ownedCities.length === 0) return;
        console.log(`[领土] 重新分配领土，己方城市: ${ownedCities.length}`);

        const landTiles = this.tiles.filter(t => t.terrain !== 'water');
        let assigned = 0;

        // 对每个非城市非基地地形地块，分配到最近的己方城市
        for (const tile of landTiles) {
            if (tile.isCity || tile.isBase) continue;

            let bestCity = null, bestDist = Infinity;
            for (const city of ownedCities) {
                const d = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (d < bestDist) {
                    bestDist = d;
                    bestCity = city;
                } else if (d === bestDist && bestCity && bestCity.owner !== city.owner) {
                    // 等距且归属不同 → 设为中立
                    bestCity = null;
                }
            }
            if (bestCity) {
                tile.owner = bestCity.owner;
                assigned++;
            } else {
                tile.owner = null;
            }
        }

        console.log(`[领土] 分配完成: ${assigned} 个地块着色，红方=${landTiles.filter(t=>t.owner===0&&!t.isCity&&!t.isBase).length}, 蓝方=${landTiles.filter(t=>t.owner===1&&!t.isCity&&!t.isBase).length}, 中立=${landTiles.filter(t=>t.owner===null&&!t.isCity&&!t.isBase).length}`);
    }

    // 生成城市但排除已固定的坐标
    generateCitiesExcluding(excludeSet) {
        const baseCount = 0; // 基地由场景固定，不再随机生成
        const cityCountTarget = Math.floor(this.cols * this.rows * 0.11);
        const types = ['normal', 'normal', 'normal', 'industrial', 'airport', 'supply', 'missile'];
        let attempts = 0;
        const minDistrict = 3;

        while (this.tiles.filter(t => t.isCity).length < cityCountTarget && attempts < 500) {
            attempts++;
            const t = this.tiles[Math.floor(Math.random() * this.tiles.length)];
            const key = `${t.q},${t.r}`;
            if (t.isCity || t.isBase || excludeSet.has(key)) continue;
            if (t.terrain === 'water') continue;

            // 避让已固定的城市
            let tooClose = false;
            for (const ck of excludeSet) {
                const [cq, cr] = ck.split(',').map(Number);
                if (Math.abs(t.q - cq) + Math.abs(t.r - cr) < minDistrict) {
                    tooClose = true; break;
                }
            }
            if (tooClose) continue;

            t.isCity = true;
            t.cityType = types[Math.floor(Math.random() * types.length)];
            t.maxCaptureProgress = CONFIG.CAPTURE ? CONFIG.CAPTURE.CITY_DURABILITY : 10;
        }
    }
    
    // 为每个地块生成固定的收入值
    generateTileIncome() {
        this.tiles.forEach(tile => {
            // 城市和基地有固定配置，不需要在这里设置
            if (tile.isCity || tile.isBase) {
                return;
            }
            
            // 根据地形类型生成随机收入
            const terrainRange = CONFIG.INCOME.TERRAIN[tile.terrain];
            if (terrainRange) {
                const min = terrainRange[0];
                const max = terrainRange[1];
                tile.income = Math.floor(Math.random() * (max - min + 1)) + min;
            } else {
                tile.income = 0;
            }
        });
    }

    // 区域分层结构：安全区（基地周边）→ 缓冲区 → 中央争夺区
    // 保障前期稳定收入 55-70%，中央争夺区占 30-45%
    applyZoneStructure() {
        const cfg = CONFIG.ZONE;
        if (!cfg || !cfg.ENABLED) return;

        const bases = this.tiles.filter(t => t.isBase);
        if (bases.length !== 2) return;

        const base0 = bases.find(b => b.owner === 0);
        const base1 = bases.find(b => b.owner === 1);
        if (!base0 || !base1) return;

        const safeRadius = cfg.SAFE_RADIUS || 3;
        const contestedMargin = cfg.CONTESTED_MARGIN || 2;
        const targetMin = cfg.CONTESTED_INCOME_MIN || 0.30;
        const targetMax = cfg.CONTESTED_INCOME_MAX || 0.45;
        const minCityDist = cfg.MIN_CITY_DISTANCE || 2;

        // 区域分类
        const safeTiles = [];
        const contestedTiles = [];
        const bufferTiles = [];

        for (const tile of this.tiles) {
            if (tile.terrain === CONFIG.TERRAIN.WATER) continue;
            if (tile.isBase) continue;

            const d0 = Utils.hexDistance(tile.q, tile.r, base0.q, base0.r);
            const d1 = Utils.hexDistance(tile.q, tile.r, base1.q, base1.r);

            if (d0 <= safeRadius || d1 <= safeRadius) {
                safeTiles.push(tile);
            } else if (Math.abs(d0 - d1) <= contestedMargin) {
                contestedTiles.push(tile);
            } else {
                bufferTiles.push(tile);
            }
        }

        const tileInc = (t) => t.isCity ? ((CONFIG.CITY_CONFIG[t.cityType] || {}).income || 0) : (t.income || 0);
        const cityInc = (t) => t.isCity ? ((CONFIG.CITY_CONFIG[t.cityType] || {}).income || 0) : 0;

        const allTiles = [...safeTiles, ...contestedTiles, ...bufferTiles];
        const totalInc = allTiles.reduce((s, t) => s + tileInc(t), 0);
        if (totalInc === 0) return;

        const contestedInc = contestedTiles.reduce((s, t) => s + tileInc(t), 0);
        const contestedCityInc = contestedTiles.reduce((s, t) => s + cityInc(t), 0);
        const safeInc = safeTiles.reduce((s, t) => s + tileInc(t), 0);
        const contestedRatio = contestedInc / totalInc;
        const safeRatio = safeInc / totalInc;

        console.log(`[区域结构] 安全区 ${(safeRatio * 100).toFixed(1)}% | 争夺区 ${(contestedRatio * 100).toFixed(1)}% (城市${contestedCityInc}) | 目标 ${targetMin * 100}-${targetMax * 100}%`);

        if (contestedRatio >= targetMin && contestedRatio <= targetMax) {
            console.log(`[区域结构] 争夺区占比在目标范围内，无需调整`);
            return;
        }

        if (contestedRatio < targetMin) {
            // 争夺区收入不足 → 升级已有城市 / 在争夺区新建城市
            let needInc = totalInc * targetMin - contestedInc;
            console.log(`[区域结构] 争夺区收入不足，需增加 ${Math.ceil(needInc)} 金`);

            // 策略1：升级争夺区内机场/工业城市为普通城市（保护最少保留数）
            const contestedCities = contestedTiles.filter(t => t.isCity);
            const airInContest = contestedCities.filter(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
            const indInContest = contestedCities.filter(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
            const minAir = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_AIRPORT) || 1;
            const minInd = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_INDUSTRIAL) || 1;
            const safeAirUp = Math.max(0, airInContest.length - minAir);
            const safeIndUp = Math.max(0, indInContest.length - minInd);
            const upgradeList = [
                ...airInContest.slice(0, safeAirUp),
                ...indInContest.slice(0, safeIndUp)
            ];

            for (const tile of upgradeList) {
                if (needInc <= 0) break;
                const oldInc = CONFIG.CITY_CONFIG[tile.cityType].income;
                tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                const newInc = CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income;
                needInc -= (newInc - oldInc);
                console.log(`[区域结构] 争夺区(${tile.q},${tile.r}) ${CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].name}(+${newInc - oldInc})`);
            }

            // 策略2：在争夺区空地新建城市
            if (needInc > 0) {
                const citySet = new Set(this.tiles.filter(t => t.isCity || t.isBase));
                const candidates = contestedTiles.filter(t => {
                    if (t.isCity || t.isBase) return false;
                    if (t.terrain !== CONFIG.TERRAIN.LAND && t.terrain !== CONFIG.TERRAIN.FOREST) return false;
                    for (const ct of citySet) {
                        if (Utils.hexDistance(t.q, t.r, ct.q, ct.r) < minCityDist) return false;
                    }
                    return true;
                });

                // 按战略评分排序
                candidates.sort((a, b) => this.calculateStrategicScore(b) - this.calculateStrategicScore(a));

                for (const tile of candidates) {
                    if (needInc <= 0) break;

                    tile.isCity = true;
                    // 多样化新建城市类型：80%普通 10%工业 10%机场
                    const typeRand = Math.random();
                    if (typeRand < 0.8) {
                        tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                    } else if (typeRand < 0.9) {
                        tile.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
                    } else {
                        tile.cityType = CONFIG.CITY_TYPES.AIRPORT;
                    }
                    tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                    citySet.add(tile);
                    const newCityInc = CONFIG.CITY_CONFIG[tile.cityType].income;
                    needInc -= newCityInc;
                    console.log(`[区域结构] 争夺区(${tile.q},${tile.r}) 新建${CONFIG.CITY_CONFIG[tile.cityType].name}(+${newCityInc})`);
                }
            }

            // 策略3：缓冲区边缘城市升级（保护最少保留数）
            if (needInc > 0) {
                const bufferCities = bufferTiles.filter(t => t.isCity);
                const bufAir = bufferCities.filter(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                const bufInd = bufferCities.filter(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                const safeBufAir = Math.max(0, bufAir.length - minAir);
                const safeBufInd = Math.max(0, bufInd.length - minInd);
                const bufUpgrade = [
                    ...bufAir.slice(0, safeBufAir),
                    ...bufInd.slice(0, safeBufInd)
                ];
                for (const tile of bufUpgrade) {
                    if (needInc <= 0) break;
                    const oldInc = CONFIG.CITY_CONFIG[tile.cityType].income;
                    tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                    needInc -= (CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income - oldInc);
                    console.log(`[区域结构] 缓冲区(${tile.q},${tile.r}) 升级为普通城市(+${CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income - oldInc})`);
                }
            }

        } else {
            // 争夺区收入过高 → 降级 / 移除争夺区城市
            let excessInc = contestedInc - totalInc * targetMax;
            console.log(`[区域结构] 争夺区收入过高，需减少 ${Math.ceil(excessInc)} 金`);

            const contestedCities = contestedTiles.filter(t => t.isCity);

            // 策略1：普通城市降级为工业/机场（保留 MIN_NORMAL）
            const normals = contestedCities.filter(t => t.cityType === CONFIG.CITY_TYPES.NORMAL);
            const minNor = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_NORMAL) || 2;
            const safeNorDown = Math.max(0, normals.length - minNor);
            const toDowngrade = normals.slice(0, safeNorDown);
            for (const tile of toDowngrade) {
                if (excessInc <= 0) break;
                const oldInc = CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income;
                const newType = Math.random() < 0.5 ? CONFIG.CITY_TYPES.INDUSTRIAL : CONFIG.CITY_TYPES.AIRPORT;
                const newInc = CONFIG.CITY_CONFIG[newType].income;
                tile.cityType = newType;
                excessInc -= (oldInc - newInc);
                console.log(`[区域结构] 争夺区(${tile.q},${tile.r}) normal → ${newType}(-${oldInc - newInc})`);
            }

            // 策略2：移除争夺区边缘城市（保留 MIN_AIRPORT / MIN_INDUSTRIAL）
            if (excessInc > 0) {
                const centerQ = (base0.q + base1.q) / 2;
                const centerR = (base0.r + base1.r) / 2;
                const allAir = contestedCities.filter(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                const allInd = contestedCities.filter(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                const safeRemoveAir = Math.max(0, allAir.length - minAir);
                const safeRemoveInd = Math.max(0, allInd.length - minInd);
                const lowValue = [
                    ...allAir.slice(0, safeRemoveAir),
                    ...allInd.slice(0, safeRemoveInd)
                ].sort((a, b) => {
                    const da = Utils.hexDistance(a.q, a.r, centerQ, centerR);
                    const db = Utils.hexDistance(b.q, b.r, centerQ, centerR);
                    return db - da;
                });

                for (const tile of lowValue) {
                    if (excessInc <= 0) break;
                    const removedInc = CONFIG.CITY_CONFIG[tile.cityType].income;
                    tile.isCity = false;
                    tile.cityType = null;
                    tile.maxCaptureProgress = 0;
                    excessInc -= removedInc;
                    console.log(`[区域结构] 争夺区(${tile.q},${tile.r}) 移除城市(-${removedInc})`);
                }
            }
        }

        const finalContested = contestedTiles.reduce((s, t) => s + tileInc(t), 0);
        const finalTotal = allTiles.reduce((s, t) => s + tileInc(t), 0);
        console.log(`[区域结构] 调整完成：争夺区 ${(finalContested / finalTotal * 100).toFixed(1)}%`);
    }

    // 经济平衡：缩小双方自然扩张区的收入潜能差距
    balanceEconomicPotential() {
        const cfg = CONFIG.BALANCE;
        if (!cfg) return;

        const bases = this.tiles.filter(t => t.isBase);
        if (bases.length !== 2) return;

        const base0 = bases.find(b => b.owner === 0);
        const base1 = bases.find(b => b.owner === 1);
        if (!base0 || !base1) return;

        // 按到基地的距离划分半场（等距地块不归属任何一方）
        const half0 = [];
        const half1 = [];

        for (const tile of this.tiles) {
            if (tile.terrain === CONFIG.TERRAIN.WATER) continue;
            if (tile.isBase) continue;

            const d0 = Utils.hexDistance(tile.q, tile.r, base0.q, base0.r);
            const d1 = Utils.hexDistance(tile.q, tile.r, base1.q, base1.r);

            if (d0 < d1) half0.push(tile);
            else if (d1 < d0) half1.push(tile);
        }

        // 计算单个地块收入
        const tileIncome = (tile) => {
            if (tile.isCity) return (CONFIG.CITY_CONFIG[tile.cityType] && CONFIG.CITY_CONFIG[tile.cityType].income) || 0;
            return tile.income || 0;
        };
        const cityIncome = (tile) => {
            if (tile.isCity) return (CONFIG.CITY_CONFIG[tile.cityType] && CONFIG.CITY_CONFIG[tile.cityType].income) || 0;
            return 0;
        };

        const income0 = half0.reduce((s, t) => s + tileIncome(t), 0);
        const income1 = half1.reduce((s, t) => s + tileIncome(t), 0);
        const cityInc0 = half0.reduce((s, t) => s + cityIncome(t), 0);
        const cityInc1 = half1.reduce((s, t) => s + cityIncome(t), 0);

        const diff = Math.abs(income0 - income1);
        const threshold = cfg.THRESHOLD || 300;

        if (diff <= threshold) {
            console.log(`[经济平衡] 红方 ${income0} 金 vs 蓝方 ${income1} 金，差值 ${diff} ≤ ${threshold}，无需调整`);
            return;
        }

        console.log(`[经济平衡] 红方 ${income0} 金 (城市${cityInc0}) vs 蓝方 ${income1} 金 (城市${cityInc1})，差值 ${diff} > ${threshold}，开始调整...`);

        let disHalf, advHalf, disIncome, advIncome, disName, advName;
        if (income0 < income1) {
            disHalf = half0; advHalf = half1;
            disIncome = income0; advIncome = income1;
            disName = '红方'; advName = '蓝方';
        } else {
            disHalf = half1; advHalf = half0;
            disIncome = income1; advIncome = income0;
            disName = '蓝方'; advName = '红方';
        }

        let gap = advIncome - disIncome;

        const minInd = cfg.MIN_INDUSTRIAL || 1;
        const minAir = cfg.MIN_AIRPORT || 1;
        const minNor = cfg.MIN_NORMAL || 2;

        // 统计各半场城市类型数量
        const countByType = (half, type) => half.filter(t => t.isCity && t.cityType === type).length;

        // 计算安全升级/降级上限（争夺区排序：升级优先争夺区，降级避开争夺区）
        const zoneCfg = CONFIG.ZONE;
        const safeR = zoneCfg && zoneCfg.SAFE_RADIUS ? zoneCfg.SAFE_RADIUS : 4;
        const contestM = zoneCfg && zoneCfg.CONTESTED_MARGIN ? zoneCfg.CONTESTED_MARGIN : 4;
        const isContestedTile = (tile) => {
            if (tile.isBase) return false;
            const d0 = Utils.hexDistance(tile.q, tile.r, base0.q, base0.r);
            const d1 = Utils.hexDistance(tile.q, tile.r, base1.q, base1.r);
            if (d0 <= safeR || d1 <= safeR) return false;
            return Math.abs(d0 - d1) <= contestM;
        };

        const getUpgradeList = (half) => {
            const airports = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.AIRPORT);
            const industrials = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
            // 争夺区优先升级 → 同时增加争夺区收入
            airports.sort((a, b) => (isContestedTile(b) ? 1 : 0) - (isContestedTile(a) ? 1 : 0));
            industrials.sort((a, b) => (isContestedTile(b) ? 1 : 0) - (isContestedTile(a) ? 1 : 0));
            const safeAir = Math.max(0, airports.length - minAir);
            const safeInd = Math.max(0, industrials.length - minInd);
            return [
                ...airports.slice(0, safeAir),
                ...industrials.slice(0, safeInd)
            ];
        };

        const getDowngradeList = (half) => {
            const normals = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.NORMAL);
            // 非争夺区优先降级 → 保护争夺区收入
            normals.sort((a, b) => (isContestedTile(a) ? 1 : 0) - (isContestedTile(b) ? 1 : 0));
            const safeNor = Math.max(0, normals.length - minNor);
            return normals.slice(0, safeNor);
        };

        // 交替升级弱势方 / 降级强势方，各轮一次，分担转换负担
        const disUpList = cfg.CITY_UPGRADE ? getUpgradeList(disHalf) : [];
        const advDownList = cfg.CITY_DOWNGRADE ? getDowngradeList(advHalf) : [];

        let disIdx = 0;
        let advIdx = 0;
        let upgradedDis = 0;
        let downgradedAdv = 0;

        while (gap > threshold && (disIdx < disUpList.length || advIdx < advDownList.length)) {
            // 弱势方升级一次
            if (disIdx < disUpList.length && gap > threshold) {
                const tile = disUpList[disIdx++];
                const oldType = tile.cityType;
                const oldInc = CONFIG.CITY_CONFIG[oldType].income;
                tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                const newInc = CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income;
                gap -= (newInc - oldInc);
                disIncome += (newInc - oldInc);
                upgradedDis++;
                console.log(`[经济平衡] ${disName} (${tile.q},${tile.r}) ${oldType}(${oldInc}) → normal(${newInc})，差 -${newInc - oldInc}金`);
            }

            // 强势方降级一次
            if (advIdx < advDownList.length && gap > threshold) {
                const tile = advDownList[advIdx++];
                const oldInc = CONFIG.CITY_CONFIG[CONFIG.CITY_TYPES.NORMAL].income;
                const newType = Math.random() < 0.5 ? CONFIG.CITY_TYPES.INDUSTRIAL : CONFIG.CITY_TYPES.AIRPORT;
                const newInc = CONFIG.CITY_CONFIG[newType].income;
                tile.cityType = newType;
                gap -= (oldInc - newInc);
                advIncome -= (oldInc - newInc);
                downgradedAdv++;
                console.log(`[经济平衡] ${advName} (${tile.q},${tile.r}) normal(${oldInc}) → ${newType}(${newInc})，差 -${oldInc - newInc}金`);
            }
        }

        if (upgradedDis > 0) console.log(`[经济平衡] ${disName} 共升级 ${upgradedDis} 个城市`);
        if (downgradedAdv > 0) console.log(`[经济平衡] ${advName} 共降级 ${downgradedAdv} 个城市`);

        // 地形收入补足：消除剩余差距
        if (cfg.TERRAIN_NORMALIZE && gap > threshold) {
            const terrainRange = CONFIG.INCOME.TERRAIN;
            const disTerrain = disHalf.filter(t => !t.isCity && !t.isBase);

            disTerrain.sort((a, b) => {
                const rA = terrainRange[a.terrain];
                const rB = terrainRange[b.terrain];
                const roomA = rA ? rA[1] - a.income : 0;
                const roomB = rB ? rB[1] - b.income : 0;
                return roomB - roomA;
            });

            let terrainAdjusted = 0;
            for (const tile of disTerrain) {
                if (gap <= threshold) break;

                const range = terrainRange[tile.terrain];
                if (!range || tile.income >= range[1]) continue;

                const maxInc = range[1] - tile.income;
                const increase = Math.min(maxInc, gap);
                tile.income += increase;
                gap -= increase;
                disIncome += increase;
                terrainAdjusted += increase;
            }

            if (terrainAdjusted > 0) {
                console.log(`[经济平衡] ${disName} 地形收入共提升 ${terrainAdjusted} 金`);
            }
        }

        // 输出最终结果与各类型保留数
        const finalRed = (income0 < income1) ? disIncome : advIncome;
        const finalBlue = (income0 < income1) ? advIncome : disIncome;
        const r0Ind = countByType(half0, CONFIG.CITY_TYPES.INDUSTRIAL);
        const r0Air = countByType(half0, CONFIG.CITY_TYPES.AIRPORT);
        const r0Nor = countByType(half0, CONFIG.CITY_TYPES.NORMAL);
        const r1Ind = countByType(half1, CONFIG.CITY_TYPES.INDUSTRIAL);
        const r1Air = countByType(half1, CONFIG.CITY_TYPES.AIRPORT);
        const r1Nor = countByType(half1, CONFIG.CITY_TYPES.NORMAL);
        console.log(`[经济平衡] 完成：红方 ${finalRed} 金 (工业${r0Ind} 机场${r0Air} 普通${r0Nor}) vs 蓝方 ${finalBlue} 金 (工业${r1Ind} 机场${r1Air} 普通${r1Nor})，差值 ${gap} 金`);
    }

    // 地形平滑算法（cellular automata）
    smoothTerrain() {
        const changes = [];
        
        for (const tile of this.tiles) {
            const neighbors = this.getNeighborTiles(tile.q, tile.r);
            const waterCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER).length;
            const mountainCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.MOUNTAIN).length;
            const landCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.LAND).length;
            
            let newTerrain = tile.terrain;
            
            if (tile.terrain === CONFIG.TERRAIN.LAND) {
                // 平原被水域包围，有概率变水域
                if (waterCount >= 3 && Math.random() < 0.5) {
                    newTerrain = CONFIG.TERRAIN.WATER;
                }
                // 平原被山地包围，有概率变山地
                else if (mountainCount >= 3 && Math.random() < 0.4) {
                    newTerrain = CONFIG.TERRAIN.MOUNTAIN;
                }
            } else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
                // 山地被平原包围，有概率变平原
                if (landCount >= 4 && Math.random() < 0.3) {
                    newTerrain = CONFIG.TERRAIN.LAND;
                }
            } else if (tile.terrain === CONFIG.TERRAIN.WATER) {
                // 水域被平原包围，有概率变平原
                if (landCount >= 4 && Math.random() < 0.2) {
                    newTerrain = CONFIG.TERRAIN.LAND;
                }
            }
            
            if (newTerrain !== tile.terrain) {
                changes.push({ tile, newTerrain });
            }
        }
        
        // 应用所有变化
        for (const change of changes) {
            change.tile.terrain = change.newTerrain;
        }
    }
    
    // 生成地形
    generateTerrain(q, r) {
        const rand = Math.random();
        const axialQ = q - Math.floor(r / 2);
        
        // 【低成本改进1】基地保护圈：预留基地位置强制平原
        const baseProtection = this.protectBaseArea(axialQ, r);
        if (baseProtection) return baseProtection;
        
        // 随机选择1-2个边作为主要海域（方向性海岸）
        const mainSeaSides = this.mainSeaSides || this.chooseMainSeaSides();
        
        // 计算到边缘的距离
        const distToLeft = q;
        const distToRight = this.cols - q - 1;
        const distToTop = r;
        const distToBottom = this.rows - r - 1;
        const edgeDistance = Math.min(distToLeft, distToRight, distToTop, distToBottom);
        
        // 判断是否在主要海域边
        let isMainSeaEdge = false;
        if (mainSeaSides.includes('left') && distToLeft < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('right') && distToRight < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('top') && distToTop < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('bottom') && distToBottom < 2) isMainSeaEdge = true;
        
        // 【低成本改进4】边缘水域精简：只生成1格厚边界水
        if (edgeDistance === 0 && isMainSeaEdge && rand < 0.8) {
            return CONFIG.TERRAIN.WATER;
        }
        
        // 【低成本改进2】邻居影响生成：检查已生成的邻居
        const neighborInfluence = this.getNeighborTerrainInfluence(axialQ, r, rand);
        if (neighborInfluence) return neighborInfluence;
        
        // 内陆地形（降低碎片概率，提升平原比例）
        if (rand < 0.07) {
            return CONFIG.TERRAIN.WATER;   // 7%（从8%微降，保证种子）
        } else if (rand < 0.24) {
            return CONFIG.TERRAIN.MOUNTAIN; // 17%（增加山地比例）
        } else if (rand < 0.40) {
            return CONFIG.TERRAIN.FOREST;  // 16%（减少森林比例）
        } else {
            return CONFIG.TERRAIN.LAND;    // 60%（从50%提升）
        }
    }
    
    // 【低成本改进3】清理孤立地形碎片
    cleanIsolatedTerrain() {
        let changesCount = 0;
        
        this.tiles.forEach(tile => {
            // 只处理山地和水域（战术障碍）
            if (tile.terrain !== CONFIG.TERRAIN.MOUNTAIN && tile.terrain !== CONFIG.TERRAIN.WATER) {
                return;
            }
            
            const neighbors = this.getNeighbors(tile.q, tile.r);
            const sameTypeCount = neighbors.filter(n => n.terrain === tile.terrain).length;
            
            // 完全孤立：转为平原
            if (sameTypeCount === 0) {
                tile.terrain = CONFIG.TERRAIN.LAND;
                changesCount++;
            }
            // 单连接山地：50%转为森林（软化屏障）
            else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN && sameTypeCount === 1) {
                if (Math.random() < 0.5) {
                    tile.terrain = CONFIG.TERRAIN.FOREST;
                    changesCount++;
                }
            }
        });
        
        console.log(`地形清理：移除${changesCount}个孤立地块`);
    }
    
    // 【低成本改进5】扩展内陆水连续性（确保至少3格连续）
    expandWaterClusters() {
        const waterTiles = this.tiles.filter(t => 
            t.terrain === CONFIG.TERRAIN.WATER && 
            !this.isEdgeTile(t)
        );
        
        let expandCount = 0;
        
        waterTiles.forEach(tile => {
            const neighbors = this.getNeighbors(tile.q, tile.r);
            const waterNeighbors = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER);
            
            // 如果是孤立或单连接水域，扩展1-2格
            if (waterNeighbors.length <= 1) {
                const landNeighbors = neighbors.filter(n => 
                    n.terrain === CONFIG.TERRAIN.LAND || 
                    n.terrain === CONFIG.TERRAIN.FOREST
                );
                
                const expandNum = Math.min(2, landNeighbors.length);
                for (let i = 0; i < expandNum; i++) {
                    landNeighbors[i].terrain = CONFIG.TERRAIN.WATER;
                    expandCount++;
                }
            }
        });
        
        console.log(`水域扩展：连续化${expandCount}个地块`);
    }
    
    // 获取所有邻居（用于后处理）
    getNeighbors(q, r) {
        const directions = [
            [+1, 0], [+1, -1], [0, -1],
            [-1, 0], [-1, +1], [0, +1]
        ];
        
        const neighbors = [];
        for (const [dq, dr] of directions) {
            const tile = this.tiles.find(t => t.q === q + dq && t.r === r + dr);
            if (tile) neighbors.push(tile);
        }
        
        return neighbors;
    }
    
    // 判断是否为边缘地块
    isEdgeTile(tile) {
        const q = tile.q;
        const r = tile.r;
        const distToLeft = q + Math.floor(r / 2);
        const distToRight = this.cols - distToLeft - 1;
        const distToTop = r;
        const distToBottom = this.rows - r - 1;
        const edgeDistance = Math.min(distToLeft, distToRight, distToTop, distToBottom);
        
        return edgeDistance <= 1;
    }
    
    // 【低成本改进1】基地保护：基地周边2格内强制平原
    protectBaseArea(q, r) {
        // 预设基地位置（左上和右下角）
        const base1Q = -Math.floor(this.cols * 0.2);
        const base1R = Math.floor(this.rows * 0.2);
        const base2Q = Math.floor(this.cols * 0.3);
        const base2R = Math.floor(this.rows * 0.8);
        
        // 计算与预设基地的距离
        const distToBase1 = Utils.hexDistance(q, r, base1Q, base1R);
        const distToBase2 = Utils.hexDistance(q, r, base2Q, base2R);
        
        // 基地2格内强制平原
        if (distToBase1 <= 2 || distToBase2 <= 2) {
            return CONFIG.TERRAIN.LAND;
        }
        
        return null; // 继续正常生成
    }
    
    // 【低成本改进2】邻居影响：地形聚类生成
    getNeighborTerrainInfluence(q, r, rand) {
        const neighbors = this.getExistingNeighbors(q, r);
        if (neighbors.length === 0) return null;
        
        // 统计邻居地形
        const mountainCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.MOUNTAIN).length;
        const forestCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.FOREST).length;
        const waterCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER).length;
        
        // 聚类加成：山挨山、林挨林、水挨水
        if (mountainCount >= 2 && rand < 0.45) return CONFIG.TERRAIN.MOUNTAIN;
        if (forestCount >= 2 && rand < 0.40) return CONFIG.TERRAIN.FOREST;
        if (waterCount >= 2 && rand < 0.40) return CONFIG.TERRAIN.WATER;
        
        // 单邻居聚类（放宽水域条件）
        if (waterCount >= 1 && rand < 0.25) return CONFIG.TERRAIN.WATER;  // 水域更容易扩展
        
        // 林靠山：森林倾向于在山地周围
        if (mountainCount >= 1 && rand < 0.35) return CONFIG.TERRAIN.FOREST;
        
        return null; // 继续正常生成
    }
    
    // 获取已生成的邻居（用于生成时的影响判断）
    getExistingNeighbors(q, r) {
        const directions = [
            [+1, 0], [+1, -1], [0, -1],
            [-1, 0], [-1, +1], [0, +1]
        ];
        
        const neighbors = [];
        for (const [dq, dr] of directions) {
            const tile = this.tiles.find(t => t.q === q + dq && t.r === r + dr);
            if (tile) neighbors.push(tile);
        }
        
        return neighbors;
    }
    
    // 选择主要海域方向
    chooseMainSeaSides() {
        const sides = ['left', 'right', 'top', 'bottom'];
        const numSides = Math.random() < 0.5 ? 1 : 2;
        const chosen = [];
        
        for (let i = 0; i < numSides; i++) {
            const index = Math.floor(Math.random() * sides.length);
            chosen.push(sides[index]);
            sides.splice(index, 1);
        }
        
        this.mainSeaSides = chosen;
        return chosen;
    }
    
    // 生成城市（带最小间距约束）
    generateCities() {
        const minDistance = 2; // 城市最小间距
        const landTiles = this.tiles.filter(t => t.terrain === CONFIG.TERRAIN.LAND || t.terrain === CONFIG.TERRAIN.FOREST);

        const cities = [];

        // -- 生成中立战略设施 --
        const centerQStr = Math.floor(this.cols / 2) - Math.floor(Math.floor(this.rows / 2) / 2);
        const centerRStr = Math.floor(this.rows / 2);

        // 中央中立战略设施一局只生成一个
        const possibleFacilities = [CONFIG.CITY_TYPES.METROPOLIS, CONFIG.CITY_TYPES.MISSILE, CONFIG.CITY_TYPES.SUPPLY];
        const facIndex = Math.floor(Math.random() * possibleFacilities.length);
        const facilities = [possibleFacilities[facIndex]];
        
        let centerTiles = landTiles.map(t => ({
            tile: t,
            dist: Utils.hexDistance(t.q, t.r, centerQStr, centerRStr) // Requires Utils
        })).sort((a, b) => a.dist - b.dist);
        
        for(let fac of facilities) {
            for(let ct of centerTiles) {
                let t = ct.tile;
                let tooClose = false;
                for(const city of cities) {
                    if(Utils.hexDistance(t.q, t.r, city.q, city.r) < 3) {
                        tooClose = true; break;
                    }
                }
                if(!tooClose && !t.isCity) {
                    t.isCity = true;
                    t.cityType = fac;
                    t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY * 1.5;
                    cities.push(t);
                    break;
                }
            }
        }
        
        // 为每个地块计算战略价值评分
        const tilesWithScore = landTiles.map(tile => ({
            tile,
            score: this.calculateStrategicScore(tile)
        }));
        
        // 按战略价值排序（高分优先）
        tilesWithScore.sort((a, b) => b.score - a.score);
        
        for (const { tile, score } of tilesWithScore) {
            // 检查与现有城市的距离
            let tooClose = false;
            for (const city of cities) {
                const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (dist < minDistance) {
                    tooClose = true;
                    break;
                }
            }
            
            // 战略位置更容易生成城市（高分地块概率更高）
            const baseChance = 0.18; // 提高基础生成概率
            const scoreBonus = score * 0.05; // 增强战略分数对生成概率的加成
            const finalChance = Math.min(baseChance + scoreBonus, 0.45); // 提高上限
            
            if (!tooClose && Math.random() < finalChance) {
                // 确保不要覆盖已经是战略设施或基地的格
                if (!tile.isCity && !tile.isBase) {
                    tile.isCity = true;
                    tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                    
                    // 城市分类权重
                    const typeRand = Math.random();
                    if (typeRand < 0.4) {
                        tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                    } else if (typeRand < 0.7) {
                        tile.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
                    } else {
                        tile.cityType = CONFIG.CITY_TYPES.AIRPORT;
                    }
                    
                    cities.push(tile);
                }
            }
        }
    }
    
    // 计算地块的战略价值（用于城市放置）
    calculateStrategicScore(tile) {
        let score = 0;
        
        // 1. 靠近山脉加分（山口、山脚位置）
        const neighbors = this.getNeighborTiles(tile.q, tile.r);
        let mountainNeighbors = 0;
        let waterNeighbors = 0;
        
        for (const neighbor of neighbors) {
            if (neighbor.terrain === CONFIG.TERRAIN.MOUNTAIN) mountainNeighbors++;
            if (neighbor.terrain === CONFIG.TERRAIN.WATER) waterNeighbors++;
        }
        
        // 靠近1-2座山（山口位置）得分最高
        if (mountainNeighbors === 1) score += 2;
        else if (mountainNeighbors === 2) score += 3;
        else if (mountainNeighbors === 3) score += 1.5;
        
        // 2. 靠近海岸加分（港口位置）
        if (waterNeighbors === 1) score += 1.5;
        else if (waterNeighbors === 2) score += 2;
        else if (waterNeighbors === 3) score += 1;
        
        // 3. 远离地图边缘加分（避免边角废地）
        const centerDistance = Math.sqrt(
            Math.pow(tile.q - this.cols / 2, 2) + 
            Math.pow(tile.r - this.rows / 2, 2)
        );
        const maxDistance = Math.sqrt(
            Math.pow(this.cols / 2, 2) + 
            Math.pow(this.rows / 2, 2)
        );
        const centerScore = 1 - (centerDistance / maxDistance);
        score += centerScore * 2;
        
        return score;
    }
    
    // 生成山脉系统
    generateMountainRanges() {
        const numRanges = 3 + Math.floor(Math.random() * 3); // 3-5条山脉
        
        for (let i = 0; i < numRanges; i++) {
            this.generateSingleMountainRange();
        }
    }
    
    // 生成单条山脉
    generateSingleMountainRange() {
        // 在内陆选择山脉起点（避开边缘）
        const centerTiles = this.tiles.filter(t => {
            const distToEdge = Math.min(
                Math.abs(t.q),
                Math.abs(t.r),
                Math.abs(this.cols - t.q - 1),
                Math.abs(this.rows - t.r - 1)
            );
            return distToEdge >= 3 && t.terrain === CONFIG.TERRAIN.LAND;
        });
        
        if (centerTiles.length === 0) return;
        
        const startTile = centerTiles[Math.floor(Math.random() * centerTiles.length)];
        startTile.terrain = CONFIG.TERRAIN.MOUNTAIN;
        
        // 选择一个随机方向（6个邻居方向之一）
        const directions = [
            { dq: 1, dr: 0 },   // 右
            { dq: 1, dr: -1 },  // 右上
            { dq: 0, dr: -1 },  // 左上
            { dq: -1, dr: 0 },  // 左
            { dq: -1, dr: 1 },  // 左下
            { dq: 0, dr: 1 }    // 右下
        ];
        
        let currentDir = directions[Math.floor(Math.random() * directions.length)];
        let currentQ = startTile.q;
        let currentR = startTile.r;
        
        const length = 5 + Math.floor(Math.random() * 5); // 5-9格长度
        
        for (let step = 0; step < length; step++) {
            // 20%概率改变方向
            if (Math.random() < 0.2) {
                currentDir = directions[Math.floor(Math.random() * directions.length)];
            }
            
            currentQ += currentDir.dq;
            currentR += currentDir.dr;
            
            const tile = this.getTile(currentQ, currentR);
            if (tile && tile.terrain === CONFIG.TERRAIN.LAND) {
                tile.terrain = CONFIG.TERRAIN.MOUNTAIN;
            }
        }
    }
    
    // 在两个基地之间生成战略山脉
    generateMountainBetweenBases() {
        const bases = this.tiles.filter(t => t.isCity && t.isBase);
        if (bases.length < 2) return;
        
        const base1 = bases[0];
        const base2 = bases[1];
        
        // 找到基地间的中线
        const midQ = (base1.q + base2.q) / 2;
        const midR = (base1.r + base2.r) / 2;
        
        // 计算垂直于基地连线的方向
        const dq = base2.q - base1.q;
        const dr = base2.r - base1.r;
        
        // 垂直方向（旋转90度）
        const perpQ = -dr;
        const perpR = dq;
        const perpLength = Math.sqrt(perpQ * perpQ + perpR * perpR);
        
        if (perpLength === 0) return; // 基地重叠，跳过
        
        // 归一化
        const normPerpQ = perpQ / perpLength;
        const normPerpR = perpR / perpLength;
        
        // 山脉长度为基地距离的50%-70%
        const baseDistance = Utils.hexDistance(base1.q, base1.r, base2.q, base2.r);
        const rangeLength = Math.floor(baseDistance * (0.5 + Math.random() * 0.2));
        
        // 从中点开始，沿垂直方向延伸
        let currentQ = Math.round(midQ);
        let currentR = Math.round(midR);
        
        // 随机选择延伸方向（正向或负向）
        const direction = Math.random() < 0.5 ? 1 : -1;
        
        for (let i = 0; i < rangeLength; i++) {
            const tile = this.getTile(currentQ, currentR);
            if (tile && tile.terrain !== 'water' && !tile.isCity) {
                tile.terrain = 'mountain';
            }
            
            // 沿垂直方向前进，带随机偏移
            currentQ += Math.round(direction * normPerpQ + (Math.random() - 0.5) * 0.6);
            currentR += Math.round(direction * normPerpR + (Math.random() - 0.5) * 0.6);
        }
    }
    
    // 分配起始城市（左下角和右上角，提高地图利用率）
    assignStartingCities() {
        const cities = this.tiles.filter(t => t.isCity);
        
        if (cities.length < 2) {
            console.warn('城市数量不足，无法分配基地');
            return;
        }
        
        // 选取两座“步兵路径”距离（绕开水域）最远的城市作为双方基地
        // 优先使用 BFS 路径长度（步兵无法穿越水域），若路径不可达则回退到六边格距离
        let bestPair = null;
        let bestDist = -1;
        for (let i = 0; i < cities.length; i++) {
            for (let j = i + 1; j < cities.length; j++) {
                const c1 = cities[i];
                const c2 = cities[j];
                let d = -1;
                try {
                    // 使用 findPathBFS 计算连通路径（findPathBFS 已会避免水域）
                    const path = this.findPathBFS(c1, c2, []);
                    if (path && path.length > 0) {
                        // 使用路径步数作为距离指标（格数）
                        d = path.length - 1; // path 包含起点，所以减1
                    } else {
                        // 不可达时回退到轴向六边格距离，作为次优度量
                        d = Utils.hexDistance(c1.q, c1.r, c2.q, c2.r) / 2; // 降权，优先连通性
                    }
                } catch (e) {
                    d = Utils.hexDistance(c1.q, c1.r, c2.q, c2.r);
                }

                if (d > bestDist) {
                    bestDist = d;
                    bestPair = [c1, c2];
                }
            }
        }

        if (!bestPair) {
            console.warn('未找到合适的两座城市用于生成基地');
            return;
        }

        // 计算像素 x 坐标判断左右
        const pA = Utils.axialToPixel(bestPair[0].q, bestPair[0].r, CONFIG.HEX_RADIUS);
        const pB = Utils.axialToPixel(bestPair[1].q, bestPair[1].r, CONFIG.HEX_RADIUS);

        let leftCity = bestPair[0];
        let rightCity = bestPair[1];
        if (pB.x < pA.x) {
            leftCity = bestPair[1];
            rightCity = bestPair[0];
        }

        const base1 = leftCity;  // 红方（靠左）
        const base2 = rightCity; // 蓝方（靠右）

        console.log(`选择的最远城市距离: ${bestDist} 格`);
        console.log(`玩家1基地(左): (${base1.q},${base1.r})`);
        console.log(`玩家2基地(右): (${base2.q},${base2.r})`);
        
        if (base1 && base2) {
            // 玩家1在左下角，玩家2在右上角（不随机交换，保持固定布局）
            
            // 玩家1的基地（左下角）
            base1.owner = 0;
            base1.isBase = true;
            base1.baseOwner = 0;
            base1.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;
            base1.captureProgress = 0; // 已占领，进度为0
            
            // 玩家2的基地
            base2.owner = 1;
            base2.isBase = true;
            base2.baseOwner = 1;
            base2.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;
            base2.captureProgress = 0; // 已占领，进度为0
            
            // 创建基地周围的安全区
            this.createBaseSafeZone(base1);
            this.createBaseSafeZone(base2);
            
            // 【后手补偿】为蓝色方(玩家2)生成补偿城市
            this.generateSecondPlayerCompensation(base2, cities);

            // 平衡双方半场城市数量（消除前期占领数量差异）
            this.balanceCityCount(base1, base2);

            // 保证每方都有基础生产类型（工业城/机场/普通城）
            this.ensureTypeDiversity(base1, base2);
        }
    }
    
    // 【后手补偿机制】为后手玩家(蓝色方)生成额外中立城市和地形优势
    generateSecondPlayerCompensation(base2, existingCities) {
        console.log('【后手补偿】为蓝色方生成补偿...');
        
        // 补偿1：在蓝色方基地3-5格范围内生成1-2个额外中立城市
        const compensationCities = this.generateCompensationCities(base2, existingCities);
        console.log(`【后手补偿】生成了${compensationCities}个补偿城市`);
        
        // 补偿2：优化蓝色方基地周围地形（更多平原便于快速扩张）
        this.optimizeSecondPlayerTerrain(base2);
    }
    
    // 在后手方基地附近生成补偿城市
    generateCompensationCities(base, existingCities) {
        const minDistance = 2;
        const compCfg = (CONFIG.COMPENSATION) || {};
        const targetCount = (compCfg.EXTRA_CITIES !== undefined) ? compCfg.EXTRA_CITIES : (1 + (Math.random() < 0.5 ? 2 : 1));
        const compensationRange = { min: compCfg.RANGE_MIN || 2, max: compCfg.RANGE_MAX || 4 };
        if (targetCount <= 0) return 0;
        let generatedCount = 0;
        
        // 找到基地附近3-5格的平原地块
        const candidates = this.tiles.filter(tile => {
            if (tile.terrain !== CONFIG.TERRAIN.LAND) return false;
            if (tile.isCity || tile.isBase) return false;
            
            const distToBase = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            if (distToBase < compensationRange.min || distToBase > compensationRange.max) return false;
            
            // 检查与现有城市的距离
            for (const city of existingCities) {
                const distToCity = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (distToCity < minDistance) return false;
            }
            
            return true;
        });
        
        // 按到基地的距离排序（优先近的）
        candidates.sort((a, b) => {
            const distA = Utils.hexDistance(a.q, a.r, base.q, base.r);
            const distB = Utils.hexDistance(b.q, b.r, base.q, base.r);
            return distA - distB;
        });
        
        // 生成补偿城市
        for (const tile of candidates) {
            if (generatedCount >= targetCount) break;
            
            // 再次检查与已生成补偿城市的距离
            let tooClose = false;
            for (const city of existingCities) {
                const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (dist < minDistance) {
                    tooClose = true;
                    break;
                }
            }
            
            if (!tooClose) {
                tile.isCity = true;
                // 【修复】补偿城市多样化类型（避免全是普通城镇）
                const typeRand = Math.random();
                if (typeRand < 0.40) {
                    tile.cityType = CONFIG.CITY_TYPES.NORMAL;
                } else if (typeRand < 0.75) {
                    tile.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
                } else {
                    tile.cityType = CONFIG.CITY_TYPES.AIRPORT;
                }
                tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                existingCities.push(tile);
                generatedCount++;
                const typeName = tile.cityType === 'industrial' ? '工业城市' : (tile.cityType === 'airport' ? '机场' : '普通城镇');
                console.log(`【后手补偿】在(${tile.q},${tile.r})生成${typeName}，距基地${Utils.hexDistance(tile.q, tile.r, base.q, base.r)}格`);
            }
        }
        
        return generatedCount;
    }
    
    // 优化后手方基地周围地形
    optimizeSecondPlayerTerrain(base) {
        const optimizeRadius = 3; // 优化范围3格
        let optimizedCount = 0;
        
        for (const tile of this.tiles) {
            const dist = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            
            if (dist > 0 && dist <= optimizeRadius) {
                // 将森林转为平原（便于快速移动）
                if (tile.terrain === CONFIG.TERRAIN.FOREST && !tile.isCity) {
                    // 50%概率转为平原
                    if (Math.random() < 0.5) {
                        tile.terrain = CONFIG.TERRAIN.LAND;
                        optimizedCount++;
                    }
                }
                // 将山地转为平原（便于快速移动）
                if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN && !tile.isCity) {
                    // 30%概率转为平原
                    if (Math.random() < 0.3) {
                        tile.terrain = CONFIG.TERRAIN.LAND;
                        optimizedCount++;
                    }
                }
            }
        }
        
        console.log(`【后手补偿】优化了${optimizedCount}个地形为平原`);
    }

    // 平衡双方半场城市数量 —— 弱势方补充城市至差距 ≤1
    balanceCityCount(base0, base1) {
        const half0 = [];
        const half1 = [];
        for (const tile of this.tiles) {
            if (tile.terrain === CONFIG.TERRAIN.WATER || tile.isBase) continue;
            const d0 = Utils.hexDistance(tile.q, tile.r, base0.q, base0.r);
            const d1 = Utils.hexDistance(tile.q, tile.r, base1.q, base1.r);
            if (d0 < d1) half0.push(tile);
            else if (d1 < d0) half1.push(tile);
        }

        const cities0 = half0.filter(t => t.isCity).length;
        const cities1 = half1.filter(t => t.isCity).length;
        const countDiff = Math.abs(cities0 - cities1);

        if (countDiff <= 1) {
            console.log(`[城市数量] 红方 ${cities0} vs 蓝方 ${cities1}，差距 ≤1，无需调整`);
            return;
        }

        const disHalf = cities0 < cities1 ? half0 : half1;
        const disName = cities0 < cities1 ? '红方' : '蓝方';
        console.log(`[城市数量] ${disName}少 ${countDiff} 城，开始补充...`);

        const existing = this.tiles.filter(t => t.isCity || t.isBase);
        let added = 0;

        const candidates = disHalf.filter(t => {
            if (t.isCity || t.isBase) return false;
            if (t.terrain !== CONFIG.TERRAIN.LAND && t.terrain !== CONFIG.TERRAIN.FOREST) return false;
            for (const city of existing) {
                if (Utils.hexDistance(t.q, t.r, city.q, city.r) < 2) return false;
            }
            return true;
        });

        candidates.sort((a, b) => this.calculateStrategicScore(b) - this.calculateStrategicScore(a));

        for (const tile of candidates) {
            if (added >= countDiff - 1) break; // 差 N 个只需补 N-1 个（留 1 个容差）

            tile.isCity = true;
            // 类型分布保持与随机生成一致：40%普通 35%工业 25%机场
            const r = Math.random();
            if (r < 0.40) tile.cityType = CONFIG.CITY_TYPES.NORMAL;
            else if (r < 0.75) tile.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
            else tile.cityType = CONFIG.CITY_TYPES.AIRPORT;
            tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
            existing.push(tile);
            added++;
            console.log(`[城市数量] ${disName}(${tile.q},${tile.r}) 新建${CONFIG.CITY_CONFIG[tile.cityType].name}`);
        }

        const final0 = half0.filter(t => t.isCity).length;
        const final1 = half1.filter(t => t.isCity).length;
        console.log(`[城市数量] 完成：红方 ${final0} vs 蓝方 ${final1}`);
    }

    // 保证每方都有基础生产类型（至少 MIN 个工业/机场/普通）
    ensureTypeDiversity(base0, base1) {
        const minInd = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_INDUSTRIAL) || 1;
        const minAir = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_AIRPORT) || 1;
        const minNor = (CONFIG.BALANCE && CONFIG.BALANCE.MIN_NORMAL) || 2;

        const half0 = [], half1 = [];
        for (const tile of this.tiles) {
            if (tile.terrain === CONFIG.TERRAIN.WATER || tile.isBase) continue;
            const d0 = Utils.hexDistance(tile.q, tile.r, base0.q, base0.r);
            const d1 = Utils.hexDistance(tile.q, tile.r, base1.q, base1.r);
            if (d0 < d1) half0.push(tile);
            else if (d1 < d0) half1.push(tile);
        }

        const ensureHalf = (half, name) => {
            const cities = half.filter(t => t.isCity);
            let ind = cities.filter(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
            let air = cities.filter(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
            let nor = cities.filter(t => t.cityType === CONFIG.CITY_TYPES.NORMAL);

            // 补工业
            while (ind.length < minInd) {
                // 优先转换不重要的类型
                const toConvert = nor.find(t => t.cityType === CONFIG.CITY_TYPES.NORMAL) ||
                                  air.find(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                if (toConvert) {
                    toConvert.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
                    console.log(`[类型保障] ${name}(${toConvert.q},${toConvert.r}) → industrial`);
                } else {
                    // 没有可转换的，新建
                    const existing = this.tiles.filter(t => t.isCity || t.isBase);
                    const candidates = half.filter(t => {
                        if (t.isCity || t.isBase) return false;
                        if (t.terrain !== CONFIG.TERRAIN.LAND && t.terrain !== CONFIG.TERRAIN.FOREST) return false;
                        for (const ct of existing) {
                            if (Utils.hexDistance(t.q, t.r, ct.q, ct.r) < 2) return false;
                        }
                        return true;
                    });
                    candidates.sort((a, b) => this.calculateStrategicScore(b) - this.calculateStrategicScore(a));
                    if (candidates.length > 0) {
                        const t = candidates[0];
                        t.isCity = true;
                        t.cityType = CONFIG.CITY_TYPES.INDUSTRIAL;
                        t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                        existing.push(t);
                        console.log(`[类型保障] ${name}(${t.q},${t.r}) 新建industrial`);
                    } else break;
                }
                ind = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                air = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                nor = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.NORMAL);
            }

            // 补机场
            while (air.length < minAir) {
                const toConvert = nor.find(t => t.cityType === CONFIG.CITY_TYPES.NORMAL) ||
                                  ind.find(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                if (toConvert) {
                    toConvert.cityType = CONFIG.CITY_TYPES.AIRPORT;
                    console.log(`[类型保障] ${name}(${toConvert.q},${toConvert.r}) → airport`);
                } else {
                    const existing = this.tiles.filter(t => t.isCity || t.isBase);
                    const candidates = half.filter(t => {
                        if (t.isCity || t.isBase) return false;
                        if (t.terrain !== CONFIG.TERRAIN.LAND && t.terrain !== CONFIG.TERRAIN.FOREST) return false;
                        for (const ct of existing) {
                            if (Utils.hexDistance(t.q, t.r, ct.q, ct.r) < 2) return false;
                        }
                        return true;
                    });
                    candidates.sort((a, b) => this.calculateStrategicScore(b) - this.calculateStrategicScore(a));
                    if (candidates.length > 0) {
                        const t = candidates[0];
                        t.isCity = true;
                        t.cityType = CONFIG.CITY_TYPES.AIRPORT;
                        t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                        existing.push(t);
                        console.log(`[类型保障] ${name}(${t.q},${t.r}) 新建airport`);
                    } else break;
                }
                ind = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                air = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                nor = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.NORMAL);
            }

            // 补普通
            while (nor.length < minNor) {
                const toConvert = ind.find(t => t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL) ||
                                  air.find(t => t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                if (toConvert) {
                    toConvert.cityType = CONFIG.CITY_TYPES.NORMAL;
                    console.log(`[类型保障] ${name}(${toConvert.q},${toConvert.r}) → normal`);
                } else {
                    const existing = this.tiles.filter(t => t.isCity || t.isBase);
                    const candidates = half.filter(t => {
                        if (t.isCity || t.isBase) return false;
                        if (t.terrain !== CONFIG.TERRAIN.LAND && t.terrain !== CONFIG.TERRAIN.FOREST) return false;
                        for (const ct of existing) {
                            if (Utils.hexDistance(t.q, t.r, ct.q, ct.r) < 2) return false;
                        }
                        return true;
                    });
                    candidates.sort((a, b) => this.calculateStrategicScore(b) - this.calculateStrategicScore(a));
                    if (candidates.length > 0) {
                        const t = candidates[0];
                        t.isCity = true;
                        t.cityType = CONFIG.CITY_TYPES.NORMAL;
                        t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                        existing.push(t);
                        console.log(`[类型保障] ${name}(${t.q},${t.r}) 新建normal`);
                    } else break;
                }
                ind = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.INDUSTRIAL);
                air = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.AIRPORT);
                nor = half.filter(t => t.isCity && t.cityType === CONFIG.CITY_TYPES.NORMAL);
            }
        };

        ensureHalf(half0, '红方');
        ensureHalf(half1, '蓝方');
    }

    // 创建基地周围安全区（2格范围内）
    createBaseSafeZone(base) {
        const radius = 2;
        
        for (const tile of this.tiles) {
            const dist = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            
            if (dist <= radius && dist > 0) { // 不包括基地本身
                // 规则1：禁止水域（防止基地被海封死）
                if (tile.terrain === CONFIG.TERRAIN.WATER) {
                    tile.terrain = Math.random() < 0.8 ? CONFIG.TERRAIN.LAND : CONFIG.TERRAIN.MOUNTAIN;
                }
                
                // 规则2：限制山地数量（最多1个）
                const nearbyMountains = this.tiles.filter(t => {
                    const d = Utils.hexDistance(t.q, t.r, base.q, base.r);
                    return d <= radius && d > 0 && t.terrain === CONFIG.TERRAIN.MOUNTAIN;
                });
                
                if (nearbyMountains.length > 1 && tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
                    tile.terrain = CONFIG.TERRAIN.LAND;
                }
            }
        }
    }
    
    // 根据坐标获取地块
    getTile(q, r) {
        return this.tiles.find(t => t.q === q && t.r === r);
    }
    
    // 获取相邻地块
    getNeighborTiles(q, r) {
        const neighbors = Utils.getNeighbors(q, r);
        return neighbors
            .map(n => this.getTile(n.q, n.r))
            .filter(t => t !== undefined);
    }

    // 获取指定 hex 距离范围内的所有地块
    getTilesInRange(q, r, range) {
        const results = [];
        for (let dq = -range; dq <= range; dq++) {
            for (let dr = Math.max(-range, -dq - range); dr <= Math.min(range, -dq + range); dr++) {
                const tile = this.getTile(q + dq, r + dr);
                if (tile) results.push(tile);
            }
        }
        return results;
    }
    
    // 战略路径检测：检测两个位置间的独立路径数量
    countIndependentPaths(start, end, maxPaths = 3) {
        // 使用BFS寻找多条路径
        const paths = [];
        
        for (let attempt = 0; attempt < maxPaths; attempt++) {
            const path = this.findPathBFS(start, end, paths);
            if (!path) break;
            paths.push(path);
        }
        
        return paths.length;
    }
    
    // BFS寻找路径（避开已使用的路径）
    // BFS 寻路（可选传入 unit 以启用地形代价加权，返回 { path, cost } 对象）
    findPathBFS(start, end, usedPaths, unit = null) {
        // 加权模式：使用 Dijkstra 算法，边权重 = 地形移动代价
        if (unit) {
            const result = this._findPathWeighted(start, end, usedPaths, unit);
            if (!result) return null;
            // 返回兼容对象：path 为数组，cost 为累计移动代价
            return { path: result.path, cost: result.cost };
        }
        
        const queue = [{ tile: start, path: [start] }];
        const visited = new Set();
        visited.add(`${start.q},${start.r}`);
        
        // 标记已使用路径的核心格子（避免重复使用）
        const blockedTiles = new Set();
        for (const usedPath of usedPaths) {
            for (let i = 1; i < usedPath.length - 1; i++) {
                const tile = usedPath[i];
                blockedTiles.add(`${tile.q},${tile.r}`);
            }
        }
        
        while (queue.length > 0) {
            const { tile, path } = queue.shift();
            
            if (tile.q === end.q && tile.r === end.r) {
                return path;
            }
            
            const neighbors = this.getNeighborTiles(tile.q, tile.r);
            for (const neighbor of neighbors) {
                const key = `${neighbor.q},${neighbor.r}`;
                
                // 跳过已访问、阻挡、不可通行格子
                if (visited.has(key) || blockedTiles.has(key)) {
                    continue;
                }
                if (!this.isPassable(neighbor, unit)) {
                    continue;
                }
                
                visited.add(key);
                queue.push({ tile: neighbor, path: [...path, neighbor] });
            }
        }
        
        return null;
    }
    
    // 带地形代价的 Dijkstra 寻路
    _findPathWeighted(start, end, usedPaths, unit) {
        const queue = [{ tile: start, path: [start], cost: 0 }];
        const visited = new Map();
        visited.set(`${start.q},${start.r}`, 0);
        
        const blockedTiles = new Set();
        for (const usedPath of usedPaths) {
            for (let i = 1; i < usedPath.length - 1; i++) {
                const tile = usedPath[i];
                blockedTiles.add(`${tile.q},${tile.r}`);
            }
        }
        
        while (queue.length > 0) {
            let minIdx = 0;
            for (let i = 1; i < queue.length; i++) {
                if (queue[i].cost < queue[minIdx].cost) minIdx = i;
            }
            const { tile, path, cost } = queue.splice(minIdx, 1)[0];
            
            if (tile.q === end.q && tile.r === end.r) {
                return { path, cost };
            }
            
            const neighbors = this.getNeighborTiles(tile.q, tile.r);
            for (const neighbor of neighbors) {
                const key = `${neighbor.q},${neighbor.r}`;
                
                if (blockedTiles.has(key)) continue;
                if (!this.isPassable(neighbor, unit)) continue;
                
                const moveCost = this.getTerrainMovementCost(neighbor, unit);
                const newCost = cost + moveCost;
                
                const prevCost = visited.get(key);
                if (prevCost !== undefined && prevCost <= newCost) continue;
                
                visited.set(key, newCost);
                queue.push({ tile: neighbor, path: [...path, neighbor], cost: newCost });
            }
        }
        
        return null;
    }
    
    // 验证战略路径（确保基地间有至少2条独立路径）
    validateStrategicPaths() {
        const bases = this.tiles.filter(t => t.isCity && t.isBase);
        if (bases.length < 2) return; // 需要至少2个基地
        
        const base1 = bases[0];
        const base2 = bases[1];
        
        const pathCount = this.countIndependentPaths(base1, base2, 3);
        console.log(`独立路径数量: ${pathCount}`);
        
        // 如果路径数量少于2，尝试修复
        if (pathCount < 2) {
            console.log('路径不足，尝试移除阻塞地形...');
            this.improveConnectivity(base1, base2);
            
            // 再次验证
            const newPathCount = this.countIndependentPaths(base1, base2, 3);
            console.log(`修复后路径数量: ${newPathCount}`);
        }
    }
    
    // 改善连通性（移除基地间的水域障碍）
    improveConnectivity(base1, base2) {
        // 在中间区域移除一些水域，创建陆地桥
        for (let q = 0; q < this.cols; q++) {
            for (let r = 0; r < this.rows; r++) {
                const axial = Utils.offsetToAxial(q, r);
                const dist1 = Utils.hexDistance(axial.q, axial.r, base1.q, base1.r);
                const dist2 = Utils.hexDistance(axial.q, axial.r, base2.q, base2.r);
                
                // 如果在基地间的路径上且是水域
                if (dist1 + dist2 <= Utils.hexDistance(base1.q, base1.r, base2.q, base2.r) + 3) {
                    const tile = this.getTile(axial.q, axial.r);
                    if (tile && tile.terrain === CONFIG.TERRAIN.WATER) {
                        // 50%概率转为平原
                        if (Math.random() < 0.5) {
                            tile.terrain = CONFIG.TERRAIN.LAND;
                        }
                    }
                }
            }
        }
    }
    
    // 检查地块是否可通行（需要传入单位）
    isPassable(tile, unit) {
        if (!tile) return false;
        
        // 检查格子是否已满（最多3个单位）
        if (tile.units && tile.units.length >= 3) {
            return false;
        }
        
        // 水域海军堆叠规则：一格最多1个海军单位
        if (tile.terrain === CONFIG.TERRAIN.WATER && unit && tile.units && tile.units.length > 0) {
            const isNaval = ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type);
            if (isNaval) {
                const hasNaval = tile.units.some(u =>
                    ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(u.type)
                );
                if (hasNaval) return false;
            }
            // 检查同一玩家
            if (tile.units[0].owner !== unit.owner) return false;
        }
        
        // 检查格子是否有其他玩家的单位
        if (tile.units && tile.units.length > 0 && unit && tile.terrain !== CONFIG.TERRAIN.WATER) {
            if (tile.units[0].owner !== unit.owner) {
                return false;
            }
        }
        
        // 敌方基地：非步兵/非特种兵最多1个进入（步兵和特种兵可无限进入占领）
        if (unit && tile.isBase && tile.hasOwnProperty('baseOwner') && tile.baseOwner !== unit.owner) {
            if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO') {
                if (tile.units) {
                    const nonCapturerCount = tile.units.filter(
                        u => u.owner === unit.owner && u.type !== 'INFANTRY' && u.type !== 'COMMANDO'
                    ).length;
                    if (nonCapturerCount >= 1) {
                        return false;
                    }
                }
            }
        }
        
        if (!unit) {
            return tile.terrain !== CONFIG.TERRAIN.WATER;
        }
        
        // 海军天赋Lv1：解锁运输船能力，可进入水域
        if (unit._canEnterWater && tile.terrain === CONFIG.TERRAIN.WATER) {
            return true;
        }
        
        const unitType = CONFIG.UNIT_TYPES[unit.type];
        if (!unitType || !unitType.passableTerrain) {
            return tile.terrain !== CONFIG.TERRAIN.WATER;
        }
        
        // 装甲 Lv3：无视地形（但水域仍不可通行）
        if (unit._talentIgnoreTerrain && tile.terrain !== CONFIG.TERRAIN.WATER) {
            return true;
        }
        
        return unitType.passableTerrain.includes(tile.terrain);
    }
    
    // 获取地形移动代价
    getTerrainMovementCost(tile, unit) {
        if (!tile || !unit) return 1;
        
        const unitType = unit.type;
        const terrain = tile.terrain;
        
        // 水域：海军单位正常移动，飞行单位正常通过，陆军需运输能力
        if (terrain === CONFIG.TERRAIN.WATER) {
            if (unitType === 'FIGHTER' || unitType === 'BOMBER') {
                return 1;
            }
            if (['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unitType)) {
                return 1;
            }
            // 陆军运输能力：可进入水域（实际消耗在handleMove中处理）
            if (unit._canEnterWater) {
                return 1;
            }
            return Infinity;
        }
        
        // 基础移动代价
        let cost = 1;
        
        // P0优化: 山地地形移动代价差异化
        if (terrain === CONFIG.TERRAIN.MOUNTAIN) {
            if (unitType === 'TANK' || unitType === 'HEAVY_TANK' || unitType === 'ARTILLERY' || unitType === 'SUPPLY_TRUCK') {
                cost = 2; // 坦克、重型坦克、火炮和补给车在山地消耗2移动点
            } else if (unitType === 'INFANTRY') {
                cost = 1; // P0优化: 步兵在山地保持1点消耗，赋予山地机动优势
            }
        }
        
        // 方案B: 森林地形移动代价（步兵有优势）
        if (terrain === CONFIG.TERRAIN.FOREST) {
            if (unitType === 'INFANTRY') {
                cost = 1; // 步兵在森林正常移动
            } else if (unitType === 'TANK' || unitType === 'HEAVY_TANK' || unitType === 'SUPPLY_TRUCK') {
                cost = 2; // 坦克、重型坦克和补给车在森林移动受阻
            }
        }
        
        return cost;
    }
    
    // 绘制地图
    draw(ctx, cameraX, cameraY, cameraScale, selectedTile, attackRangeTiles = [], movableTiles = [], threatRangeTiles = [], game = null) {
        this._renderScale = cameraScale;
        this._renderRadius = CONFIG.HEX_RADIUS * cameraScale;
        Unit.renderScale = cameraScale;
        
        // 先绘制军事网格线（战术地图感）
        this.drawMilitaryGrid(ctx, cameraX, cameraY);
        
        // Z 序：按 Y 升序（北先画→南后画，南在前遮挡北）
        const sortedTiles = [...this.tiles].map(tile => {
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            return { tile, x: pos.x * cameraScale + cameraX, y: pos.y * cameraScale + cameraY };
        }).sort((a, b) => a.y - b.y);

        // ====== 第一遍：地形底（缓存，仅填充+纹理，不含领土色/边框） ======
        if (this._terrainCache && this._cacheCameraX === cameraX && this._cacheCameraY === cameraY && this._cacheScale === cameraScale) {
            ctx.drawImage(this._terrainCache, 0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
        } else {
            for (const { tile, x, y } of sortedTiles) {
                this.drawHexagon(ctx, x, y, tile, false, true);
            }
        }

        // ====== 第二遍：领土色 + 边框（Z序：clip缓存底图覆盖下层边框）+ 城市动态 ======
        for (const { tile, x, y } of sortedTiles) {
            this.drawHexagonOverlay(ctx, x, y, tile, tile === selectedTile);
        }

        // ====== 第二遍：道路、城市、高亮、单位等前景元素 ======
        // 先画道路（在所有 overlay 之下，但在地形之上）
        this.drawCityRoads(ctx, cameraX, cameraY, cameraScale);

        for (const { tile, x, y } of sortedTiles) {
            const isInAttackRange = attackRangeTiles.some(t => t.q === tile.q && t.r === tile.r);
            const isMovable = movableTiles.some(t => t.q === tile.q && t.r === tile.r);
            const isInThreatRange = threatRangeTiles.some(t => t.q === tile.q && t.r === tile.r);
            
            // 如果在移动范围内，绘制战术虚线边框（无发光）
            if (isMovable) {
                ctx.save();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([5, 3]);
                ctx.globalAlpha = 0.7;
                this.drawHexagonOutline(ctx, x, y);
                ctx.restore();
            }
            
            // 如果在攻击范围内，绘制四角准星标记（无发光）
            if (isInAttackRange) {
                ctx.save();
                ctx.strokeStyle = '#c0392b';
                ctx.lineWidth = 2;
                const offset = (this._renderRadius || CONFIG.HEX_RADIUS) * 0.85;
                ctx.beginPath();
                // 左上
                ctx.moveTo(x - offset + 6, y - offset); ctx.lineTo(x - offset, y - offset); ctx.lineTo(x - offset, y - offset + 6);
                // 右上
                ctx.moveTo(x + offset - 6, y - offset); ctx.lineTo(x + offset, y - offset); ctx.lineTo(x + offset, y - offset + 6);
                // 左下
                ctx.moveTo(x - offset + 6, y + offset); ctx.lineTo(x - offset, y + offset); ctx.lineTo(x - offset, y + offset - 6);
                // 右下
                ctx.moveTo(x + offset - 6, y + offset); ctx.lineTo(x + offset, y + offset); ctx.lineTo(x + offset, y + offset - 6);
                ctx.stroke();
                ctx.restore();
            }
            
            // 如果在威胁范围内，仅虚线警告边框（无填充色块）
            if (isInThreatRange) {
                ctx.save();
                ctx.strokeStyle = 'rgba(200, 60, 40, 0.5)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([3, 4]);
                this.drawHexagonOutline(ctx, x, y);
                ctx.setLineDash([]);
                ctx.restore();
            }

            // 如果在将领光环范围内，金色虚线边框
            if (game && game.auraRangeTiles && game.auraRangeTiles.some(t => t.q === tile.q && t.r === tile.r)) {
                ctx.save();
                ctx.strokeStyle = 'rgba(212, 168, 68, 0.6)';
                ctx.lineWidth = 1.8;
                ctx.setLineDash([5, 5]);
                this.drawHexagonOutline(ctx, x, y);
                ctx.setLineDash([]);
                ctx.restore();
            }
            
            // 绘制城市设施图标（圆形徽章 + 归属色边框 + 设施本色）
            if (tile.isCity) {
                const cfg = this.getCityIconConfig(tile.cityType || 'normal', tile.isBase);
                const s = this._renderScale || 1;
                const scaledBadgeR = cfg.badgeR * s;
                const scaledIconSize = cfg.iconSize * s;
                const iconY = y - (this._renderRadius || CONFIG.HEX_RADIUS) * 0.57;
                const iconX = x;
                const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
                const hasOwner = tile.owner !== null;
                const borderColor = hasOwner ? ownerColors[tile.owner] : '#8a8a7a';

                // ── 1. 圆形徽章底（设施本色 + 归属色边框） ──
                ctx.save();
                ctx.shadowBlur = 3;
                ctx.shadowColor = 'rgba(0,0,0,0.35)';
                ctx.shadowOffsetY = 1;
                // 设施本色填充（100% 不透明，保留微透质感）
                ctx.fillStyle = this._hexToRgba(cfg.color, 1.00);
                ctx.beginPath();
                ctx.arc(iconX, iconY, scaledBadgeR, 0, Math.PI * 2);
                ctx.fill();
                // 归属色边框（外黑 + 主色 + 内黑，三层描边）
                ctx.shadowBlur = 0;
                ctx.shadowOffsetY = 0;
                // 外层黑边（3.5px）
                ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                ctx.lineWidth = 3.5;
                ctx.beginPath();
                ctx.arc(iconX, iconY, scaledBadgeR, 0, Math.PI * 2);
                ctx.stroke();
                // 主色边（2.5px，居中）
                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(iconX, iconY, scaledBadgeR, 0, Math.PI * 2);
                ctx.stroke();
                // 内层黑边（1.2px）
                ctx.strokeStyle = 'rgba(0,0,0,0.45)';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(iconX, iconY, scaledBadgeR - 1.5 * s, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();

                // ── 2. 图标（略压边框，设施本色） ──
                let cityIcon = null;
                if (tile.isBase) {
                    cityIcon = GameMap.cityIcons['base'];
                } else if (tile.cityType && GameMap.cityIcons[tile.cityType]) {
                    cityIcon = GameMap.cityIcons[tile.cityType];
                } else {
                    cityIcon = GameMap.cityIcons['normal'];
                }

                ctx.save();
                ctx.shadowBlur = 3;
                ctx.shadowColor = 'rgba(0,0,0,0.3)';
                ctx.shadowOffsetY = 1;
                if (cityIcon && cityIcon.complete && cityIcon.naturalWidth > 0) {
                    const aspect = cityIcon.naturalWidth / cityIcon.naturalHeight;
                    const iw = scaledIconSize * aspect;
                    const ih = scaledIconSize;
                    ctx.drawImage(cityIcon, iconX - iw/2, iconY - ih/2, iw, ih);
                } else {
                    this.drawMilitaryFacilityIcon(ctx, iconX, iconY, tile.cityType || 'normal', tile.isBase, scaledIconSize, tile.owner, cfg.color);
                }
                ctx.restore();

                // ── 3. 所有者旗帜（徽章右上方） ──
                this.drawOwnerFlag(ctx, iconX, iconY, scaledBadgeR, tile, ownerColors);
                
                // ── 4. 占领进度条 ──
                if (tile.maxCaptureProgress > 0 && tile.captureProgress > 0 && tile.captureProgress < tile.maxCaptureProgress) {
                    ctx.save();
                    const barWidth = 40;
                    const barHeight = 4;
                    const barX = x - barWidth / 2;
                    const barY = y - (this._renderRadius || CONFIG.HEX_RADIUS) - 10;
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
                    ctx.fillRect(barX, barY, barWidth, barHeight);
                    ctx.fillStyle = '#4caf50';
                    ctx.fillRect(barX, barY, (tile.captureProgress / tile.maxCaptureProgress) * barWidth, barHeight);
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
                    ctx.lineWidth = 0.8;
                    ctx.strokeRect(barX, barY, barWidth, barHeight);
                    ctx.restore();
                }
            }
            
            // 绘制单位（堆叠渲染：顶层兵模 + 下层底座）
            if (tile.units && tile.units.length > 0) {
                const unitCount = tile.units.length;
                
                if (unitCount === 1) {
                    // 单单位：正常绘制（Y 偏移 +4 使棋子更靠下，不要漂浮在格子中上部）
                    tile.units[0].draw(ctx, x, y + 4, true);
                    if (game && isInAttackRange) {
                        const selectedUnit = selectedTile?.units?.[game.selectedUnitIndex];
                        if (selectedUnit && tile.units[0].owner !== selectedUnit.owner) {
                            this.drawThreatIndicator(ctx, x, y + 4, selectedUnit, tile.units[0], game);
                        }
                    }
                } else {
                    // 多单位堆叠：如果选中了当前格子中的下层单位，将其显示在最顶层
                    const isSelectedTile = game && selectedTile && selectedTile.q === tile.q && selectedTile.r === tile.r;
                    const selectedIdx = isSelectedTile ? game.selectedUnitIndex : 0;
                    const topIdx = selectedIdx; // 选中的单位放在最顶层显示
                    // 下层只画底座（跳过顶层单位）
                    for (let i = unitCount - 1; i >= 0; i--) {
                        const layer = unitCount - 1 - i;
                        if (i === topIdx) continue; // 顶层单位稍后完整绘制
                        tile.units[i].drawPedestalOnly(ctx, x, y + 4, layer);
                    }
                    // 顶层的选中单位完整绘制
                    tile.units[topIdx].draw(ctx, x, y + 4, true);
                    // 威胁提示（仅对显示的顶层）
                    if (game && isInAttackRange) {
                        const selectedUnit = selectedTile?.units?.[game.selectedUnitIndex];
                        if (selectedUnit && tile.units[topIdx].owner !== selectedUnit.owner) {
                            this.drawThreatIndicator(ctx, x, y + 4, selectedUnit, tile.units[topIdx], game);
                        }
                    }
                }
                
                // 堆叠计数角标 — 六边形金属军标徽章（素材）
                if (unitCount > 1) {
                    const r = (this._renderRadius || CONFIG.HEX_RADIUS);
                    const sc = this._renderScale || 1;
                    const badgeX = x - r * 0.72;
                    const badgeY = y - r * 0.68;
                    const badgeSprite = Unit.badgeImages && Unit.badgeImages[unitCount];

                    ctx.save();
                    if (badgeSprite && badgeSprite.complete && badgeSprite.naturalWidth > 0) {
                        // 使用素材图片
                        const displaySize = 36 * sc;
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.filter = 'brightness(1.05)';
                        ctx.drawImage(badgeSprite, badgeX - displaySize / 2, badgeY - displaySize / 2, displaySize, displaySize);
                        ctx.filter = 'none';
                    } else {
                        // 回退：Canvas绘制的六边形徽章
                        const badgeSize = 9.5 * sc;
                        const roman = { 2: 'II', 3: 'III', 4: 'IV' }[unitCount] || unitCount;

                        ctx.fillStyle = '#2a2a2a';
                        ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
                        ctx.lineWidth = 1.2;
                        ctx.beginPath();
                        for (let i = 0; i < 6; i++) {
                            const a = Math.PI / 3 * i - Math.PI / 6;
                            const hx = badgeX + badgeSize * Math.cos(a);
                            const hy = badgeY + badgeSize * Math.sin(a);
                            i === 0 ? ctx.moveTo(hx, hy) : ctx.lineTo(hx, hy);
                        }
                        ctx.closePath();
                        ctx.fill(); ctx.stroke();

                        const innerGrad = ctx.createLinearGradient(badgeX, badgeY - badgeSize * 0.7, badgeX, badgeY + badgeSize * 0.7);
                        innerGrad.addColorStop(0, '#4a4a4a');
                        innerGrad.addColorStop(0.45, '#3a3a3a');
                        innerGrad.addColorStop(0.55, '#3d3d3d');
                        innerGrad.addColorStop(1, '#505050');
                        ctx.fillStyle = innerGrad;
                        ctx.beginPath();
                        for (let i = 0; i < 6; i++) {
                            const a = Math.PI / 3 * i - Math.PI / 6;
                            const hx = badgeX + (badgeSize - 1.5 * sc) * Math.cos(a);
                            const hy = badgeY + (badgeSize - 1.5 * sc) * Math.sin(a);
                            i === 0 ? ctx.moveTo(hx, hy) : ctx.lineTo(hx, hy);
                        }
                        ctx.closePath();
                        ctx.fill();

                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
                        ctx.lineWidth = 0.8;
                        ctx.stroke();

                        ctx.fillStyle = '#d4a84b';
                        ctx.font = `bold ${Math.round(9 * sc)}px "Georgia", "Times New Roman", serif`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
                        ctx.shadowBlur = 0.5;
                        ctx.shadowOffsetY = 0.5;
                        ctx.fillText(roman, badgeX, badgeY + 0.5);
                        ctx.shadowColor = 'transparent';
                    }
                    ctx.restore();
                }
            }
        }
        
        // 第二遍：绘制攻击箭头（在所有单位之上）
        if (selectedTile && selectedTile.units && selectedTile.units.length > 0 && game) {
            const selectedUnit = selectedTile.units[game.selectedUnitIndex];
            if (selectedUnit) {
                const fromPos = Utils.axialToPixel(selectedTile.q, selectedTile.r, CONFIG.HEX_RADIUS);
                const fromX = fromPos.x * cameraScale + cameraX;
                const fromY = fromPos.y * cameraScale + cameraY;
                
                attackRangeTiles.forEach(targetTile => {
                    if (targetTile.units && targetTile.units.length > 0) {
                        const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                        const toX = toPos.x * cameraScale + cameraX;
                        const toY = toPos.y * cameraScale + cameraY;
                        
                        this.drawAttackArrow(ctx, fromX, fromY, toX, toY);
                    }
                });
            }
        }
    }
    
    // 绘制六边形
    // 极淡军事网格 — 几乎不可见，仅提供最低限度的结构感
    drawMilitaryGrid(ctx, cameraX, cameraY) {
        const r = this._renderRadius || CONFIG.HEX_RADIUS;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.01)';
        ctx.lineWidth = 0.4;
        this.tiles.forEach(tile => {
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            const scale = this._renderScale || 1;
            const x = pos.x * scale + cameraX;
            const y = pos.y * scale + cameraY;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i;
                const hx = x + r * Math.cos(angle);
                const hy = y + r * Math.sin(angle);
                if (i === 0) ctx.moveTo(hx, hy);
                else ctx.lineTo(hx, hy);
            }
            ctx.closePath();
            ctx.stroke();
        });
        ctx.restore();
    }

    // 预渲染地形到离屏 canvas（静态：地形填充+纹理，不含动态边框/城市脉冲）
    _terrainCache = null;
    _cacheCameraX = -1;
    _cacheCameraY = -1;
    _cacheScale = -1;

    renderTerrainCache(dpr, cameraX, cameraY, cameraScale) {
        this._renderScale = cameraScale;
        this._renderRadius = CONFIG.HEX_RADIUS * cameraScale;
        const w = CONFIG.CANVAS_WIDTH;
        const h = CONFIG.CANVAS_HEIGHT;
        const can = document.createElement('canvas');
        can.width = w * dpr;
        can.height = h * dpr;
        const octx = can.getContext('2d');
        octx.scale(dpr, dpr);
        octx.fillStyle = '#1a1a1a';
        octx.fillRect(0, 0, w, h);
        this.drawMilitaryGrid(octx, 0, 0);
        const sortedTiles = [...this.tiles].map(tile => {
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            return { tile, x: pos.x * cameraScale + cameraX, y: pos.y * cameraScale + cameraY };
        }).sort((a, b) => a.y - b.y);
        for (const { tile, x, y } of sortedTiles) {
            this.drawHexagon(octx, x, y, tile, false, true); // cacheMode=跳过动态
        }
        this._terrainCache = can;
        this._cacheCameraX = cameraX;
        this._cacheCameraY = cameraY;
        this._cacheScale = cameraScale;
    }

    drawHexagon(ctx, x, y, tile, isSelected, cacheMode = false) {
        ctx.save();
        const radius = (this._renderRadius || CONFIG.HEX_RADIUS);

        const createHexPath = () => {
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i;
                const hx = x + radius * Math.cos(angle);
                const hy = y + radius * Math.sin(angle);
                if (i === 0) ctx.moveTo(hx, hy);
                else ctx.lineTo(hx, hy);
            }
            ctx.closePath();
        };

        // ── 伪随机（基于坐标，帧间不变） ──
        const prng = (s) => { let h = tile.q * 374761 + tile.r * 668265 + s * 1274126; h = (h ^ (h >> 13)) * 1274126177; return (h ^ (h >> 16)) / 2147483648; };

        // ── 0. 尝试加载地形贴图（软边缘溢出绘制） ──
        const terrainSprite = TileSpriteManager.getSprite(tile);
        if (terrainSprite) {
            // 贴图显示尺寸 = 六边形对角径 + 两侧溢出（每侧约 14px 羽化区）
            const spriteDisplaySize = Math.round(radius * 2.35);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(terrainSprite, x - spriteDisplaySize / 2, y - spriteDisplaySize / 2, spriteDisplaySize, spriteDisplaySize);
            // 贴图模式下跳过程序化基色和纹理
        } else {
            // ── 1. 地形基础色（回退：军事地图风格） ──
            createHexPath();
            let base, shadow, light;
            switch (tile.terrain) {
                case CONFIG.TERRAIN.WATER:
                    base = '#425A6E'; shadow = '#2F4252'; light = '#6A8A9E'; break;
                case CONFIG.TERRAIN.MOUNTAIN:
                    base = '#8B8275'; shadow = '#625A50'; light = '#A89D8E'; break;
                case CONFIG.TERRAIN.FOREST:
                    base = '#5E6E44'; shadow = '#3F4F2A'; light = '#7D8E5A'; break;
                default:
                    base = '#B8A87A'; shadow = '#9B8D62'; light = '#D4C69A'; break;
            }

            const lightGrad = ctx.createLinearGradient(x - radius * 0.8, y - radius * 0.8, x + radius * 0.8, y + radius * 0.8);
            lightGrad.addColorStop(0, light);
            lightGrad.addColorStop(0.45, base);
            lightGrad.addColorStop(1, shadow);
            ctx.fillStyle = lightGrad;
            ctx.fill();

            // ── 2. 地形纹理（clip 到 hex 内） ──
            ctx.save();
            createHexPath();
            ctx.clip();

        // 基础等高线（纸张感）
        ctx.strokeStyle = 'rgba(0,0,0,0.04)';
        ctx.lineWidth = 0.5;
        for (let i = -radius; i < radius; i += 8) {
            ctx.beginPath();
            ctx.moveTo(x - radius, y + i);
            ctx.quadraticCurveTo(x, y + i + 3, x + radius, y + i - 1);
            ctx.stroke();
        }

        // 噪点叠加（纸质颗粒感）
        if (GameMap.noisePattern) {
            ctx.globalAlpha = 0.08;
            ctx.fillStyle = GameMap.noisePattern;
            ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
            ctx.globalAlpha = 1;
        }

        if (tile.terrain === CONFIG.TERRAIN.WATER) {
            // 水域：波浪线 + 岸边暗化
            ctx.strokeStyle = 'rgba(255,255,255,0.12)';
            ctx.lineWidth = 1.2;
            for (let i = 0; i < 3; i++) {
                ctx.beginPath();
                const wy = y + i * 9 - 9;
                ctx.moveTo(x - 14, wy);
                ctx.quadraticCurveTo(x - 6, wy - 3, x, wy);
                ctx.quadraticCurveTo(x + 6, wy + 3, x + 14, wy);
                ctx.stroke();
            }
            // 岸边暗化 — 靠近陆地邻居时边缘加深
            let nearLand = false;
            try {
                const neighbors = this.getNeighborTiles(tile.q, tile.r);
                nearLand = neighbors.some(n => n.terrain !== CONFIG.TERRAIN.WATER);
            } catch (e) {}
            if (nearLand) {
                const shoreGrad = ctx.createRadialGradient(x, y, radius * 0.55, x, y, radius * 1.15);
                shoreGrad.addColorStop(0, 'rgba(0,0,0,0)');
                shoreGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
                ctx.fillStyle = shoreGrad;
                ctx.fillRect(x - radius - 2, y - radius - 2, radius * 2 + 4, radius * 2 + 4);
            }
        } else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
            // 山地：加强山脊明暗对比
            const peaks = [
                { px: -5, py: 4, s: 1.2 }, { px: 4, py: 6, s: 1.6 }, { px: 0, py: -3, s: 2.0 },
                { px: -3 + prng(10) * 6, py: -5 + prng(11) * 2, s: 1.3 }
            ];
            peaks.forEach(p => {
                ctx.beginPath();
                ctx.moveTo(x + p.px, y + p.py - 8 * p.s);
                ctx.lineTo(x + p.px + 7 * p.s, y + p.py + 4 * p.s);
                ctx.lineTo(x + p.px - 7 * p.s, y + p.py + 4 * p.s);
                ctx.closePath();
                ctx.fillStyle = 'rgba(0,0,0,0.28)';
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(x + p.px, y + p.py - 8 * p.s);
                ctx.lineTo(x + p.px, y + p.py + 4 * p.s);
                ctx.lineTo(x + p.px - 7 * p.s, y + p.py + 4 * p.s);
                ctx.closePath();
                ctx.fillStyle = 'rgba(255,255,255,0.12)';
                ctx.fill();
                ctx.strokeStyle = 'rgba(0,0,0,0.3)';
                ctx.lineWidth = 0.8;
                ctx.stroke();
            });
            // 随机小碎石（更明显）
            if (prng(30) < 0.5) {
                for (let i = 0; i < 5; i++) {
                    const rx = x + (prng(40 + i) - 0.5) * radius * 1.3;
                    const ry = y + (prng(50 + i) - 0.5) * radius * 1.3;
                    ctx.fillStyle = 'rgba(0,0,0,0.25)';
                    ctx.beginPath();
                    ctx.arc(rx, ry, 1.0 + prng(55 + i) * 1.0, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        } else if (tile.terrain === CONFIG.TERRAIN.FOREST) {
            // 森林：随机位树冠（每格不同，消除重复感）
            const treeCount = 5 + Math.floor(prng(1) * 4);
            for (let i = 0; i < treeCount; i++) {
                const tx = x + (prng(20 + i * 2) - 0.5) * radius * 1.5;
                const ty = y + (prng(21 + i * 2) - 0.5) * radius * 1.3;
                const tr = 3.5 + prng(22 + i) * 4;
                ctx.fillStyle = 'rgba(20,35,10,0.35)';
                ctx.beginPath();
                ctx.arc(tx, ty, tr, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = 'rgba(0,0,0,0.22)';
                ctx.lineWidth = 0.6;
                ctx.stroke();
            }
            // 偶尔的小草丛
            if (prng(31) < 0.3) {
                for (let i = 0; i < 3; i++) {
                    const gx = x + (prng(60 + i) - 0.5) * radius * 1.6;
                    const gy = y + (prng(70 + i) - 0.5) * radius * 1.6;
                    ctx.strokeStyle = 'rgba(50,80,30,0.3)';
                    ctx.lineWidth = 0.7;
                    ctx.beginPath();
                    ctx.moveTo(gx, gy + 2);
                    ctx.lineTo(gx, gy - 2);
                    ctx.stroke();
                }
            }
        } else {
            // 平原：虚线十字 + 随机地表装饰
            ctx.strokeStyle = 'rgba(0,0,0,0.06)';
            ctx.setLineDash([2, 4]);
            ctx.lineWidth = 0.5;
            ctx.beginPath();
            ctx.moveTo(x, y - radius + 5);
            ctx.lineTo(x, y + radius - 5);
            ctx.moveTo(x - radius + 5, y);
            ctx.lineTo(x + radius - 5, y);
            ctx.stroke();
            ctx.setLineDash([]);
            // 35% 格子随机装饰（更明显）
            if (prng(32) < 0.35) {
                for (let i = 0; i < 4; i++) {
                    const dx = x + (prng(80 + i) - 0.5) * radius * 1.5;
                    const dy = y + (prng(90 + i) - 0.5) * radius * 1.5;
                    if (prng(100 + i) < 0.5) {
                        // 小石子
                        ctx.fillStyle = 'rgba(0,0,0,0.18)';
                        ctx.beginPath();
                        ctx.arc(dx, dy, 1.2, 0, Math.PI * 2);
                        ctx.fill();
                    } else {
                        // 草丛
                        ctx.strokeStyle = 'rgba(80,95,45,0.35)';
                        ctx.lineWidth = 0.8;
                        ctx.beginPath();
                        ctx.moveTo(dx, dy + 3);
                        ctx.lineTo(dx, dy - 3);
                        ctx.stroke();
                    }
                }
            }
        }

        ctx.restore();

        } // end else (程序化纹理回退)

        // 缓存模式：到此为止（仅地形填充+纹理，不含领土色/边框）
        if (cacheMode) {
            ctx.restore();
            return;
        }

        // ── 3. 玩家领土叠加（明显着色，保留地形质感） ──
        if (tile.owner !== null) {
            const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
            const ownerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            const gradient = ctx.createRadialGradient(x, y, radius * 0.4, x, y, radius);
            gradient.addColorStop(0, ownerColor + '18');
            gradient.addColorStop(0.6, ownerColor + '45');
            gradient.addColorStop(1, ownerColor + 'A0');
            createHexPath();
            ctx.fillStyle = gradient;
            ctx.fill();
        }

        // ── 4. 边框 ──
        createHexPath();
        if (isSelected) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.strokeStyle = '#FF3333';
            ctx.lineWidth = 3;
            const offset = radius * 0.9;
            ctx.beginPath();
            ctx.moveTo(x - offset + 5, y - offset); ctx.lineTo(x - offset, y - offset); ctx.lineTo(x - offset, y - offset + 5);
            ctx.moveTo(x + offset - 5, y - offset); ctx.lineTo(x + offset, y - offset); ctx.lineTo(x + offset, y - offset + 5);
            ctx.moveTo(x - offset + 5, y + offset); ctx.lineTo(x - offset, y + offset); ctx.lineTo(x - offset, y + offset - 5);
            ctx.moveTo(x + offset - 5, y + offset); ctx.lineTo(x + offset, y + offset); ctx.lineTo(x + offset, y + offset - 5);
            ctx.stroke();
        }

        if (tile.owner !== null) {
            const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
            const rawOwnerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            const territoryBrighten = (CONFIG.VISUALS && CONFIG.VISUALS.BORDER_BRIGHTEN_TERRITORY) || 0.12;
            ctx.strokeStyle = this.brightenColor ? this.brightenColor(rawOwnerColor, territoryBrighten) : rawOwnerColor;
            ctx.lineWidth = 2.5;
            ctx.stroke();
        } else {
            ctx.strokeStyle = CONFIG.COLORS.GRID;
            ctx.lineWidth = 0.3;
            ctx.globalAlpha = 0.15;
            ctx.stroke();
            ctx.globalAlpha = 1.0;
        }

        // 城市/基地占有特效（脉冲发光 + 争夺斜纹）
        if (tile.isCity && tile.owner !== null) {
            try {
                const rawOwnerColor = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3][tile.owner] || CONFIG.COLORS.NEUTRAL;
                const cityBorderColor = this.brightenColor ? this.brightenColor(rawOwnerColor, 0.5) : rawOwnerColor;
                const period = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_PULSE_PERIOD) || 500;
                const pulse = 0.7 + 0.45 * (Math.sin(Date.now() / period) * 0.5 + 0.5);
                ctx.save(); ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = cityBorderColor; ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_GLOW_WIDTH) || 14;
                ctx.globalAlpha = Math.min(0.22 * pulse, 0.5); createHexPath(); ctx.stroke(); ctx.restore();
                ctx.save(); ctx.strokeStyle = cityBorderColor; ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_BORDER_WIDTH) || 6.0;
                ctx.globalAlpha = Math.min(0.7 * pulse, 1.0); createHexPath(); ctx.stroke(); ctx.restore();
                ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1.6;
                ctx.globalAlpha = 0.9 * Math.min(pulse, 1.0); createHexPath(); ctx.stroke(); ctx.restore();
            } catch (e) {}
        }
        if (tile.isCity && tile.isContested) {
            this.drawStripePattern(ctx, x, y, radius, [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2][tile.owner] || CONFIG.COLORS.NEUTRAL);
        }
        
        ctx.restore(); // 恢复Canvas状态
    }

    // 领土叠层：Z序 clip+drawImage 恢复地形（覆盖下层边框）→ 领土色 → 边框 → 城市动画
    drawHexagonOverlay(ctx, x, y, tile, isSelected) {
        const radius = (this._renderRadius || CONFIG.HEX_RADIUS);
        const createHexPath = () => {
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i;
                const hx = x + radius * Math.cos(angle);
                const hy = y + radius * Math.sin(angle);
                if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
            }
            ctx.closePath();
        };

        ctx.save();

        // 1. 绘制本格贴图（不 clip，软边缘溢出覆盖下层）
        const terrainSprite = TileSpriteManager.getSprite(tile);
        if (terrainSprite) {
            const spriteDisplaySize = Math.round(radius * 2.35);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(terrainSprite, x - spriteDisplaySize / 2, y - spriteDisplaySize / 2, spriteDisplaySize, spriteDisplaySize);
        }

        // 2. 从缓存恢复本格程序化地形（clip 到六边形内，覆盖下层边框但保留领土色）
        if (this._terrainCache) {
            createHexPath();
            ctx.save();
            ctx.clip();
            ctx.drawImage(this._terrainCache, 0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
            ctx.restore();
        }

        // 3. 领土径向渐变
        if (tile.owner !== null) {
            const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
            const ownerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            const gradient = ctx.createRadialGradient(x, y, radius * 0.4, x, y, radius);
            gradient.addColorStop(0, ownerColor + '18');
            gradient.addColorStop(0.6, ownerColor + '45');
            gradient.addColorStop(1, ownerColor + 'A0');
            createHexPath();
            ctx.fillStyle = gradient;
            ctx.fill();
        }

        // 3. 选中态高亮
        if (isSelected) {
            createHexPath();
            ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.stroke();
            ctx.strokeStyle = '#FF3333'; ctx.lineWidth = 3;
            const offset = radius * 0.9;
            ctx.beginPath();
            ctx.moveTo(x - offset + 5, y - offset); ctx.lineTo(x - offset, y - offset); ctx.lineTo(x - offset, y - offset + 5);
            ctx.moveTo(x + offset - 5, y - offset); ctx.lineTo(x + offset, y - offset); ctx.lineTo(x + offset, y - offset + 5);
            ctx.moveTo(x - offset + 5, y + offset); ctx.lineTo(x - offset, y + offset); ctx.lineTo(x - offset, y + offset - 5);
            ctx.moveTo(x + offset - 5, y + offset); ctx.lineTo(x + offset, y + offset); ctx.lineTo(x + offset, y + offset - 5);
            ctx.stroke();
        }

        // 4. 边框（完整六边形，下层已由步骤1覆盖，无重叠）
        createHexPath();
        if (tile.owner !== null) {
            const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
            const rawOwnerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            const territoryBrighten = (CONFIG.VISUALS && CONFIG.VISUALS.BORDER_BRIGHTEN_TERRITORY) || 0.12;
            ctx.strokeStyle = this.brightenColor ? this.brightenColor(rawOwnerColor, territoryBrighten) : rawOwnerColor;
            ctx.lineWidth = 2.0;
            ctx.stroke();
        } else {
            ctx.strokeStyle = CONFIG.COLORS.GRID; ctx.lineWidth = 0.3; ctx.globalAlpha = 0.15;
            ctx.stroke(); ctx.globalAlpha = 1.0;
        }

        // 5. 城市发光脉冲
        if (tile.isCity && tile.owner !== null) {
            try {
                const rawOwnerColor = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3][tile.owner] || CONFIG.COLORS.NEUTRAL;
                const cityBorderColor = this.brightenColor ? this.brightenColor(rawOwnerColor, 0.5) : rawOwnerColor;
                const period = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_PULSE_PERIOD) || 500;
                const pulse = 0.7 + 0.45 * (Math.sin(Date.now() / period) * 0.5 + 0.5);
                ctx.save(); ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = cityBorderColor; ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_GLOW_WIDTH) || 14;
                ctx.globalAlpha = Math.min(0.22 * pulse, 0.5); createHexPath(); ctx.stroke(); ctx.restore();
                ctx.save(); ctx.strokeStyle = cityBorderColor; ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_BORDER_WIDTH) || 6.0;
                ctx.globalAlpha = Math.min(0.7 * pulse, 1.0); createHexPath(); ctx.stroke(); ctx.restore();
                ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1.6;
                ctx.globalAlpha = 0.9 * Math.min(pulse, 1.0); createHexPath(); ctx.stroke(); ctx.restore();
            } catch (e) {}
        }

        // 6. 争夺斜纹
        if (tile.isCity && tile.isContested) {
            this.drawStripePattern(ctx, x, y, radius, [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2][tile.owner] || CONFIG.COLORS.NEUTRAL);
        }

        ctx.restore();
    }

    // 绘制城市间道路连线（淡棕色虚线，增强地图真实感）
    drawCityRoads(ctx, cameraX, cameraY, cameraScale) {
        const cities = this.tiles.filter(t => t.isCity);
        if (cities.length < 2) return;
        const maxDist = 7; // 最大连接距离（格数）
        const drawn = new Set();

        ctx.save();
        ctx.strokeStyle = 'rgba(140, 120, 80, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 5]);

        for (let i = 0; i < cities.length; i++) {
            for (let j = i + 1; j < cities.length; j++) {
                const a = cities[i], b = cities[j];
                const key = [a.q, a.r, b.q, b.r].sort().join(',');
                if (drawn.has(key)) continue;
                const dist = Math.abs(a.q - b.q) + Math.abs(a.r - b.r);
                if (dist > maxDist) continue;
                drawn.add(key);
                const pa = Utils.axialToPixel(a.q, a.r, CONFIG.HEX_RADIUS);
                const pb = Utils.axialToPixel(b.q, b.r, CONFIG.HEX_RADIUS);
                const scale = cameraScale || 1;
                ctx.beginPath();
                ctx.moveTo(pa.x * scale + cameraX, pa.y * scale + cameraY);
                // 微微弯曲（避免直线感）
                const midX = (pa.x + pb.x) / 2 * scale + cameraX + (Math.random() - 0.5) * 8;
                const midY = (pa.y + pb.y) / 2 * scale + cameraY + (Math.random() - 0.5) * 8;
                ctx.quadraticCurveTo(midX, midY, pb.x * scale + cameraX, pb.y * scale + cameraY);
                ctx.stroke();
            }
        }
        ctx.setLineDash([]);
        ctx.restore();
    }

    // 辅助：在六边形顶点处绘制小十字，用于网格精密感
    drawCornerCross(ctx, x, y, r) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 0.8;
        for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 3 * i;
            const hx = x + r * Math.cos(angle);
            const hy = y + r * Math.sin(angle);
            const s = 2;
            ctx.beginPath();
            ctx.moveTo(hx - s, hy);
            ctx.lineTo(hx + s, hy);
            ctx.moveTo(hx, hy - s);
            ctx.lineTo(hx, hy + s);
            ctx.stroke();
        }
        ctx.restore();
    }

    // 辅助：绘制占领条纹（对争夺地块使用）
    drawStripePattern(ctx, x, y, r, color) {
        ctx.save();
        // 裁剪到六边形
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const a = Math.PI / 3 * i;
            const hx = x + r * Math.cos(a);
            const hy = y + r * Math.sin(a);
            if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.clip();

        // 绘制斜纹
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.18;
        const spacing = 6;
        for (let dx = -r; dx <= r; dx += spacing) {
            ctx.beginPath();
            ctx.moveTo(x - r + dx, y - r);
            ctx.lineTo(x + r + dx, y + r);
            ctx.stroke();
        }

        ctx.restore();
    }

    // 获取城市图标配置（大小 + 设施本色）
    getCityIconConfig(cityType, isBase) {
        const configs = {
            'base':       { iconSize: 48, badgeR: 22, color: '#e6be4a' },
            'missile':    { iconSize: 42, badgeR: 20, color: '#e85545' },
            'supply':     { iconSize: 42, badgeR: 20, color: '#5cb85c' },
            'metropolis': { iconSize: 42, badgeR: 20, color: '#d4a76a' },
            'industrial': { iconSize: 38, badgeR: 18, color: '#b0b7bd' },
            'airport':    { iconSize: 38, badgeR: 18, color: '#5b9fd4' },
            'normal':     { iconSize: 38, badgeR: 18, color: '#e0d4b8' },
        };
        const key = isBase ? 'base' : (cityType && configs[cityType] ? cityType : 'normal');
        return configs[key];
    }

    // 将 hex 颜色提亮（返回 hex）
    _lightenHex(hex, amount) {
        const h = hex.replace('#', '');
        const r = Math.min(255, Math.round(parseInt(h.substring(0, 2), 16) + (255 - parseInt(h.substring(0, 2), 16)) * amount));
        const g = Math.min(255, Math.round(parseInt(h.substring(2, 4), 16) + (255 - parseInt(h.substring(2, 4), 16)) * amount));
        const b = Math.min(255, Math.round(parseInt(h.substring(4, 6), 16) + (255 - parseInt(h.substring(4, 6), 16)) * amount));
        return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    }

    // hex 颜色转 rgba（用于半透明叠色）
    _hexToRgba(hex, alpha) {
        const h = hex.replace('#', '');
        const r = parseInt(h.substring(0, 2), 16);
        const g = parseInt(h.substring(2, 4), 16);
        const b = parseInt(h.substring(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }

    // 绘制所有者旗帜（旗杆 + 三角旗面）
    drawOwnerFlag(ctx, iconX, iconY, badgeR, tile, ownerColors) {
        if (tile.owner === null) return;
        const ownerColor = ownerColors[tile.owner];
        const flagX = iconX + badgeR * 0.65;
        const flagY = iconY - badgeR * 0.7;
        const s = badgeR / 12; // 相对缩放

        ctx.save();
        // 旗杆
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(flagX - 4 * s, flagY + 5 * s);
        ctx.lineTo(flagX - 4 * s, flagY - 5 * s);
        ctx.stroke();
        // 旗面三角
        ctx.fillStyle = ownerColor;
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 0.6;
        ctx.shadowBlur = 2;
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowOffsetY = 0.5;
        ctx.beginPath();
        ctx.moveTo(flagX - 4 * s, flagY - 4 * s);
        ctx.lineTo(flagX + 4 * s, flagY - 0.5 * s);
        ctx.lineTo(flagX - 4 * s, flagY + 3 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    // 绘制军事风格设施图标（纯Canvas矢量回退，无PNG依赖）
    // color: 设施本色，用于图标主体着色
    drawMilitaryFacilityIcon(ctx, cx, cy, cityType, isBase, size, owner, color) {
        const s = size / 22;
        const fillMain = color || '#e8e0d0';
        const fillDark = 'rgba(0,0,0,0.25)';
        // 高光（用于窗户、十字等强调元素）
        const fillLight = this._lightenHex(fillMain, 0.3);

        ctx.save();
        // 光晕（浅色底光，代替暗色阴影——暗徽章上暗影不可见）
        ctx.shadowBlur = 4;
        ctx.shadowColor = 'rgba(255,255,255,0.18)';
        ctx.shadowOffsetY = 0;
        ctx.lineWidth = 1.0;
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.fillStyle = fillMain;

        if (isBase || cityType === 'base') {
            // ── 基地：菱形指挥所 + 内星 ──
            ctx.beginPath();
            ctx.moveTo(cx, cy - 9 * s);
            ctx.lineTo(cx + 7 * s, cy);
            ctx.lineTo(cx, cy + 6 * s);
            ctx.lineTo(cx - 7 * s, cy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // 顶部小三角（天线/塔）
            ctx.beginPath();
            ctx.moveTo(cx - 2 * s, cy - 9 * s);
            ctx.lineTo(cx, cy - 12 * s);
            ctx.lineTo(cx + 2 * s, cy - 9 * s);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // 星标
            ctx.shadowBlur = 0;
            ctx.fillStyle = fillLight;
            ctx.font = `bold ${11*s}px Arial`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('★', cx, cy + 0.5 * s);
        } else if (cityType === 'industrial') {
            // ── 工业区：厂房 + 三烟囱 + 齿轮 ──
            const by = cy + 4 * s;
            ctx.fillRect(cx - 10 * s, cy - 1.5 * s, 20 * s, 6.5 * s);
            ctx.strokeRect(cx - 10 * s, cy - 1.5 * s, 20 * s, 6.5 * s);
            for (let i = -1; i <= 1; i++) {
                ctx.fillRect(cx + i * 5.5 * s - 1.8 * s, cy - 10 * s, 3.6 * s, 8.5 * s);
                ctx.strokeRect(cx + i * 5.5 * s - 1.8 * s, cy - 10 * s, 3.6 * s, 8.5 * s);
            }
            // 齿轮
            ctx.fillStyle = fillDark;
            ctx.beginPath();
            ctx.arc(cx, cy - 5 * s, 3 * s, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.stroke();
        } else if (cityType === 'airport') {
            // ── 机场：跑道 + 飞机剪影 ──
            ctx.fillStyle = fillDark;
            ctx.fillRect(cx - 12 * s, cy + 1 * s, 24 * s, 2.5 * s);
            ctx.strokeStyle = 'rgba(255,255,255,0.5)';
            ctx.setLineDash([2.5, 2.5]);
            ctx.beginPath();
            ctx.moveTo(cx - 10 * s, cy + 2.3 * s);
            ctx.lineTo(cx + 10 * s, cy + 2.3 * s);
            ctx.stroke();
            ctx.setLineDash([]);
            // 飞机
            ctx.fillStyle = fillMain;
            ctx.strokeStyle = 'rgba(0,0,0,0.5)';
            ctx.beginPath();
            ctx.moveTo(cx, cy - 7 * s);
            ctx.lineTo(cx + 6 * s, cy - 2.5 * s);
            ctx.lineTo(cx + 3 * s, cy - 2.5 * s);
            ctx.lineTo(cx + 1.5 * s, cy + 0.5 * s);
            ctx.lineTo(cx - 1.5 * s, cy + 0.5 * s);
            ctx.lineTo(cx - 3 * s, cy - 2.5 * s);
            ctx.lineTo(cx - 6 * s, cy - 2.5 * s);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (cityType === 'missile') {
            // ── 导弹基地：圆形井 + 导弹三角 ──
            ctx.fillStyle = fillDark;
            ctx.beginPath();
            ctx.ellipse(cx, cy + 5 * s, 9 * s, 3.5 * s, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = fillMain;
            ctx.beginPath();
            ctx.moveTo(cx, cy - 8 * s);
            ctx.lineTo(cx + 2 * s, cy + 3 * s);
            ctx.lineTo(cx - 2 * s, cy + 3 * s);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // 尾焰
            ctx.strokeStyle = 'rgba(255,130,40,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx, cy + 3 * s);
            ctx.lineTo(cx, cy + 6 * s);
            ctx.stroke();
        } else if (cityType === 'supply') {
            // ── 补给站：仓库三角顶 + 十字 ──
            ctx.fillRect(cx - 8 * s, cy - 3 * s, 16 * s, 8 * s);
            ctx.strokeRect(cx - 8 * s, cy - 3 * s, 16 * s, 8 * s);
            ctx.beginPath();
            ctx.moveTo(cx - 10 * s, cy - 3 * s);
            ctx.lineTo(cx, cy - 10 * s);
            ctx.lineTo(cx + 10 * s, cy - 3 * s);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            // 医疗十字
            ctx.fillStyle = fillLight;
            ctx.shadowBlur = 0;
            ctx.fillRect(cx - 1.8 * s, cy - 2.5 * s, 3.6 * s, 7 * s);
            ctx.fillRect(cx - 3.5 * s, cy - 0.8 * s, 7 * s, 3.6 * s);
        } else if (cityType === 'metropolis') {
            // ── 大都市：三座高低错落的高楼 ──
            const bldgs = [
                { hx: -5.5 * s, w: 5 * s, h: 9 * s },
                { hx: 0, w: 5.5 * s, h: 12 * s },
                { hx: 5.5 * s, w: 4.5 * s, h: 7.5 * s },
            ];
            const baseY = cy + 3 * s;
            bldgs.forEach(b => {
                ctx.fillStyle = fillMain;
                ctx.fillRect(b.hx - b.w / 2, baseY - b.h, b.w, b.h);
                ctx.strokeRect(b.hx - b.w / 2, baseY - b.h, b.w, b.h);
                // 窗户
                ctx.fillStyle = fillDark;
                ctx.shadowBlur = 0;
                for (let r = 0; r < Math.floor(b.h / (4 * s)); r++) {
                    for (let c = 0; c < Math.floor(b.w / (3.5 * s)); c++) {
                        ctx.fillRect(
                            b.hx - b.w * 0.3 + c * 3.5 * s,
                            baseY - b.h + 2.5 * s + r * 4 * s,
                            2 * s, 2 * s
                        );
                    }
                }
            });
        } else {
            // ── 普通城市：楼群剪影 ──
            const bx = cx - 7 * s;
            const by = cy - 4 * s;
            ctx.fillRect(bx, by, 7 * s, 10 * s);
            ctx.strokeRect(bx, by, 7 * s, 10 * s);
            ctx.fillRect(bx + 7.5 * s, by + 4 * s, 6 * s, 7 * s);
            ctx.strokeRect(bx + 7.5 * s, by + 4 * s, 6 * s, 7 * s);
            ctx.fillRect(bx + 3 * s, by - 3 * s, 5 * s, 6 * s);
            ctx.strokeRect(bx + 3 * s, by - 3 * s, 5 * s, 6 * s);
            // 窗户
            ctx.fillStyle = fillDark;
            ctx.shadowBlur = 0;
            ctx.fillRect(bx + 2 * s, by + 2 * s, 2 * s, 2 * s);
            ctx.fillRect(bx + 2 * s, by + 5 * s, 2 * s, 2 * s);
            ctx.fillRect(bx + 10 * s, by + 5 * s, 2 * s, 2 * s);
            ctx.fillRect(bx + 5 * s, by - 1 * s, 2 * s, 2 * s);
        }
        ctx.restore();
    }

    // 辅助：将颜色变亮（支持 #rrggbb 与 rgba(...)）
    brightenColor(col, amount = 0.2) {
        try {
            // hex 形式
            if (col[0] === '#') {
                const hex = col.replace('#', '');
                const r = parseInt(hex.substring(0,2),16);
                const g = parseInt(hex.substring(2,4),16);
                const b = parseInt(hex.substring(4,6),16);
                const nr = Math.min(255, Math.round(r + (255 - r) * amount));
                const ng = Math.min(255, Math.round(g + (255 - g) * amount));
                const nb = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${nr}, ${ng}, ${nb}, 1)`;
            }

            // rgba(r,g,b,a) 形式
            if (col.startsWith('rgba')) {
                const parts = col.replace(/rgba\(|\)|\s/g,'').split(',');
                let r = parseInt(parts[0],10);
                let g = parseInt(parts[1],10);
                let b = parseInt(parts[2],10);
                const a = parts[3] ? parseFloat(parts[3]) : 1;
                r = Math.min(255, Math.round(r + (255 - r) * amount));
                g = Math.min(255, Math.round(g + (255 - g) * amount));
                b = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${r}, ${g}, ${b}, ${a})`;
            }

            // rgb(...) 形式或其他，尝试简单替换为 rgba
            if (col.startsWith('rgb')) {
                const parts = col.replace(/rgb\(|\)|\s/g,'').split(',');
                let r = parseInt(parts[0],10);
                let g = parseInt(parts[1],10);
                let b = parseInt(parts[2],10);
                r = Math.min(255, Math.round(r + (255 - r) * amount));
                g = Math.min(255, Math.round(g + (255 - g) * amount));
                b = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${r}, ${g}, ${b}, 1)`;
            }
        } catch (e) {
            return col; // 失败则返回原色
        }
        return col;
    }
    
    // 绘制六边形轮廓（用于攻击范围高亮）
    drawHexagonOutline(ctx, x, y, offset = 0) {
        const radius = (this._renderRadius || CONFIG.HEX_RADIUS) + offset;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 3 * i;
            const hx = x + radius * Math.cos(angle);
            const hy = y + radius * Math.sin(angle);
            if (i === 0) {
                ctx.moveTo(hx, hy);
            } else {
                ctx.lineTo(hx, hy);
            }
        }
        ctx.closePath();
        ctx.stroke();
    }
    
    // 绘制攻击箭头（从选中单位到目标）
    drawAttackArrow(ctx, fromX, fromY, toX, toY) {
        ctx.save();
        
        // 计算方向和距离
        const dx = toX - fromX;
        const dy = toY - fromY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);
        
        // 缩短箭头，不要覆盖单位
        const offset = 25;
        const startX = fromX + Math.cos(angle) * offset;
        const startY = fromY + Math.sin(angle) * offset;
        const endX = toX - Math.cos(angle) * offset;
        const endY = toY - Math.sin(angle) * offset;
        
        // 绘制虚线
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);
        
        // 绘制箭头头部
        const arrowSize = 8;
        ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle - Math.PI / 6),
            endY - arrowSize * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle + Math.PI / 6),
            endY - arrowSize * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
        
        ctx.restore();
    }
    
    // 绘制威胁指示器（在敌方单位上方）
    drawThreatIndicator(ctx, x, y, attacker, defender, game) {
        ctx.save();
        
        // 预测战斗结果
        const distance = Utils.hexDistance(
            game.selectedTile.q, game.selectedTile.r,
            this.getTileAt(defender).q, this.getTileAt(defender).r
        );
        
        // 计算地形加成
        const defenderTile = this.tiles.find(t => 
            t.units && t.units.some(u => u === defender)
        );
        let terrainBonus = 0;
        if (defenderTile) {
            if (defenderTile.isBase) terrainBonus = 1.2;
            else if (defenderTile.terrain === 'mountain') terrainBonus = 0.8;
            else if (defenderTile.terrain === 'forest') terrainBonus = 0.3;
            else if (defenderTile.isCity) terrainBonus = 0.4;
        }
        
        const prediction = attacker.predictCombat(defender, terrainBonus, distance);
        
        // 【方案A-2】Ghost Damage：在敌人HP条上绘制预扣伤害阴影
        const radius = 14;
        const barWidth = radius * 1.6;
        const barHeight = 3;
        const barY = y + radius + 5;
        const currentHP = defender.currentHealth;
        const maxHP = defender.stats.health;
        const damageToTake = prediction.damage;
        const hpAfterDamage = Math.max(0, currentHP - damageToTake);
        
        // 绘制预扣损失的HP（暗红色半透明）
        const currentPercent = currentHP / maxHP;
        const afterPercent = hpAfterDamage / maxHP;
        const lossPercent = currentPercent - afterPercent;
        
        if (lossPercent > 0) {
            const lossWidth = barWidth * lossPercent;
            const lossX = x - barWidth / 2 + barWidth * afterPercent;
            
            // 半透明红色覆盖层（Ghost Damage）
            ctx.fillStyle = 'rgba(239, 68, 68, 0.6)';
            ctx.fillRect(lossX, barY, lossWidth, barHeight);
            
            // 虚线边框标识预扣区域
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 2]);
            ctx.strokeRect(lossX, barY, lossWidth, barHeight);
            ctx.setLineDash([]);
        }
        
        // 根据战斗结果显示图标
        const iconY = y - 24;
        ctx.font = '14px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // 背景圆
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.beginPath();
        ctx.arc(x, iconY, 10, 0, Math.PI * 2);
        ctx.fill();
        
        // 图标
        if (prediction.targetDestroyed) {
            // 可一击击杀
            ctx.fillStyle = '#10b981';
            ctx.fillText('💀', x, iconY);
        } else if (prediction.attackerDestroyed) {
            // 反击会被击杀
            ctx.fillStyle = '#ef4444';
            ctx.fillText('⚠️', x, iconY);
        } else if (prediction.counterDamage > 0) {
            // 会反击
            ctx.fillStyle = '#f59e0b';
            ctx.fillText('⚔️', x, iconY);
        }
        
        ctx.restore();
    }
    
    // 辅助方法：根据单位找到其所在tile
    getTileAt(unit) {
        return this.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    // ==================== 海战模式地图生成 ====================
    generateNavalMap() {
        const cols = this.cols;
        const rows = this.rows;
        const cfg = CONFIG.NAVAL_BALANCE;
        const allTiles = this.tiles;
        const T = CONFIG.TERRAIN;

        // ---------- 工具函数 ----------
        const hexDist = (q1, r1, q2, r2) =>
            (Math.abs(q2 - q1) + Math.abs(q2 + r2 - q1 - r1) + Math.abs(r2 - r1)) / 2;

        const key = (q, r) => q + ',' + r;

        // 全图初始化水域
        const tileMap = {};
        for (let r = 0; r < rows; r++) {
            for (let q = 0; q < cols; q++) {
                const tile = {
                    q: q - Math.floor(r / 2), r: r,
                    terrain: T.WATER, owner: null, units: [],
                    isCity: false, isBase: false,
                    captureProgress: 0, maxCaptureProgress: 0,
                    capturingPlayer: null, income: 0
                };
                allTiles.push(tile);
                tileMap[key(tile.q, tile.r)] = tile;
            }
        }

        const getTile = (q, r) => tileMap[key(q, r)] || null;

        // 环形生长岛屿（中心密、边缘疏，自然海岸线）
        const growIsland = (cq, cr, radius, fillRate) => {
            const island = [];
            for (let dq = -radius; dq <= radius; dq++) {
                for (let dr = -radius; dr <= radius; dr++) {
                    const q = cq + dq, r = cr + dr;
                    const tile = getTile(q, r);
                    if (!tile || tile.terrain !== T.WATER) continue;
                    const dist = hexDist(cq, cr, q, r);
                    if (dist <= radius) {
                        const edgeFactor = dist / Math.max(1, radius);
                        const rate = fillRate - edgeFactor * 0.3;
                        if (Math.random() < Math.max(0.45, rate)) {
                            tile.terrain = T.LAND;
                            island.push(tile);
                        }
                    }
                }
            }
            return island;
        };

        // 沿海判定
        const isCoastal = (tile) =>
            Utils.getNeighbors(tile.q, tile.r).some(n => {
                const t = getTile(n.q, n.r);
                return t && t.terrain === T.WATER;
            });

        // 验证沿海水域是否连通外海（BFS洪水填充，至少12格 → 排除内陆湖）
        const isOpenSea = (tile) => {
            const waterNeighbors = Utils.getNeighbors(tile.q, tile.r)
                .map(n => getTile(n.q, n.r))
                .filter(t => t && t.terrain === T.WATER);
            if (waterNeighbors.length === 0) return false;
            // 从任一邻水格出发BFS，统计可达水域格数
            const start = waterNeighbors[0];
            const visited = new Set();
            const queue = [start];
            visited.add(key(start.q, start.r));
            let count = 0;
            while (queue.length > 0 && count < 12) {
                const cur = queue.shift();
                count++;
                // 到达地图边界 → 肯定是外海
                if (cur.q <= 0 || cur.q >= cols - 2 || cur.r <= 0 || cur.r >= rows - 2) {
                    return true;
                }
                for (const n of Utils.getNeighbors(cur.q, cur.r)) {
                    const nt = getTile(n.q, n.r);
                    if (!nt || nt.terrain !== T.WATER) continue;
                    const nk = key(nt.q, nt.r);
                    if (!visited.has(nk)) {
                        visited.add(nk);
                        queue.push(nt);
                    }
                }
            }
            return count >= 12;
        };

        // —— 港口放置（优选多面环水 + 连通外海） ——
        const placePort = (island, owner, minWaterNeighbors = 2) => {
            let cand = island.filter(t =>
                !t.isCity && !t.isBase && isCoastal(t) && isOpenSea(t) &&
                (owner === null || t.owner === owner)
            );
            // 回退：若无连通外海的，放宽到仅要求沿海
            if (cand.length === 0) {
                cand = island.filter(t =>
                    !t.isCity && !t.isBase && isCoastal(t) &&
                    (owner === null || t.owner === owner)
                );
            }
            if (cand.length === 0) return null;
            cand.sort((a, b) => {
                const aw = Utils.getNeighbors(a.q, a.r).filter(n => getTile(n.q, n.r) && getTile(n.q, n.r).terrain === T.WATER).length;
                const bw = Utils.getNeighbors(b.q, b.r).filter(n => getTile(n.q, n.r) && getTile(n.q, n.r).terrain === T.WATER).length;
                return bw - aw;
            });
            const p = cand[0];
            p.isCity = true; p.cityType = 'port';
            p.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
            if (owner !== null) p.owner = owner;
            return p;
        };

        // —— 城市放置 ——
        const placeCities = (island, count, types, owner) => {
            const avail = island.filter(t => !t.isCity && !t.isBase);
            for (let i = avail.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [avail[i], avail[j]] = [avail[j], avail[i]];
            }
            for (let i = 0; i < Math.min(count, avail.length); i++) {
                const t = avail[i];
                t.isCity = true;
                t.cityType = types[Math.floor(Math.random() * types.length)];
                t.owner = owner;
                t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
            }
        };

        // 到最近陆地的距离（用于Poisson-disc判重）
        const distToLand = (q, r, maxR) => {
            for (let d = 1; d <= (maxR || 12); d++) {
                for (let dq = -d; dq <= d; dq++) {
                    for (let dr = -d; dr <= d; dr++) {
                        if (hexDist(0, 0, dq, dr) !== d) continue;
                        const t = getTile(q + dq, r + dr);
                        if (t && t.terrain !== T.WATER) return d;
                    }
                }
            }
            return Infinity;
        };

        // ============================================================
        //  主岛：红方 NW（左上），蓝方 SE（右下）
        // ============================================================
        const mainRad = Utils.randomInt(cfg.MAIN_ISLAND_RADIUS[0], cfg.MAIN_ISLAND_RADIUS[1]);

        // --- 红方主岛 ---
        const redCQ = Utils.randomInt(mainRad, Math.floor(cols * 0.22));
        const redCR = Utils.randomInt(mainRad, Math.floor(rows * 0.22));
        const redIsland = growIsland(redCQ, redCR, mainRad, 0.88);

        // 基地（最靠近中心）
        const redBase = redIsland.reduce((best, t) => {
            const d = hexDist(t.q, t.r, redCQ, redCR);
            return (!best || d < best.d) ? { tile: t, d } : best;
        }, null).tile;
        redBase.isCity = true; redBase.isBase = true; redBase.cityType = 'base';
        redBase.baseOwner = 0; redBase.owner = 0;
        redBase.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;

        for (const t of redIsland) { if (t.owner === null) t.owner = 0; }

        placePort(redIsland, 0);
        // 红方主岛 2-3 个港口（确保海军投放能力）
        for (let pi = 0; pi < Utils.randomInt(1, 2); pi++) placePort(redIsland, 0);
        const redCityN = Utils.randomInt(cfg.MAIN_ISLAND_CITIES[0], cfg.MAIN_ISLAND_CITIES[1]);
        placeCities(redIsland, redCityN,
            ['normal', 'normal', 'normal', 'industrial', 'airport'], 0);

        // --- 蓝方主岛 ---
        const blueCQ = Utils.randomInt(Math.floor(cols * 0.76), cols - mainRad - 1);
        const blueCR = Utils.randomInt(Math.floor(rows * 0.76), rows - mainRad - 1);
        const blueIsland = growIsland(blueCQ, blueCR, mainRad, 0.88);

        const blueBase = blueIsland.reduce((best, t) => {
            const d = hexDist(t.q, t.r, blueCQ, blueCR);
            return (!best || d < best.d) ? { tile: t, d } : best;
        }, null).tile;
        blueBase.isCity = true; blueBase.isBase = true; blueBase.cityType = 'base';
        blueBase.baseOwner = 1; blueBase.owner = 1;
        blueBase.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;

        for (const t of blueIsland) { if (t.owner === null) t.owner = 1; }

        placePort(blueIsland, 1);
        // 蓝方主岛 2-3 个港口
        for (let pi = 0; pi < Utils.randomInt(1, 2); pi++) placePort(blueIsland, 1);
        const blueCityN = Utils.randomInt(cfg.MAIN_ISLAND_CITIES[0], cfg.MAIN_ISLAND_CITIES[1]);
        placeCities(blueIsland, blueCityN,
            ['normal', 'normal', 'normal', 'industrial', 'airport'], 1);

        // ============================================================
        //  中型群岛：Poisson-disc 分布（最少间距 = 岛半径 + GAP）
        // ============================================================
        const midCount = Utils.randomInt(cfg.MID_ISLAND_COUNT[0], cfg.MID_ISLAND_COUNT[1]);
        const midCenters = [];
        const midIslands = [];

        for (let att = 0; att < 350 && midCenters.length < midCount; att++) {
            const cq = Utils.randomInt(2, cols - 3);
            const cr = Utils.randomInt(2, rows - 3);
            if (!getTile(cq, cr) || getTile(cq, cr).terrain !== T.WATER) continue;

            const rad = Utils.randomInt(cfg.MID_ISLAND_RADIUS[0], cfg.MID_ISLAND_RADIUS[1]);
            const minDist = rad + cfg.ISLAND_GAP + 1;

            // 不与已有陆地过近
            if (distToLand(cq, cr, minDist + mainRad) < minDist) continue;

            // 不与已确定的中岛中心过近
            let conflict = false;
            for (const mc of midCenters) {
                if (hexDist(cq, cr, mc.q, mc.r) < minDist + mc.radius) { conflict = true; break; }
            }
            if (conflict) continue;

            const isl = growIsland(cq, cr, rad, 0.82);
            if (isl.length < 3) {
                for (const t of isl) t.terrain = T.WATER;
                continue;
            }

            midCenters.push({ q: cq, r: cr, radius: rad });
            midIslands.push(isl);
        }

        // 中型岛放城市 & 港口（每个岛必配1港，50%概率双港）
        for (const isl of midIslands) {
            placePort(isl, null);
            if (Math.random() < 0.5) placePort(isl, null);
            const n = Utils.randomInt(cfg.MID_ISLAND_CITIES[0], cfg.MID_ISLAND_CITIES[1]);
            placeCities(isl, n, ['normal', 'normal', 'industrial', 'airport'], null);
        }

        // ============================================================
        //  小型环礁 / 裸岩（无城市，纯地形收入）
        // ============================================================
        const smallCount = Utils.randomInt(cfg.SMALL_ISLAND_COUNT[0], cfg.SMALL_ISLAND_COUNT[1]);
        let smallPlaced = 0;
        for (let att = 0; att < 200 && smallPlaced < smallCount; att++) {
            const sq = Utils.randomInt(2, cols - 3);
            const sr = Utils.randomInt(2, rows - 3);
            if (!getTile(sq, sr) || getTile(sq, sr).terrain !== T.WATER) continue;
            if (distToLand(sq, sr, 6) < cfg.ISLAND_GAP + 1) continue;

            const rad = Utils.randomInt(cfg.SMALL_ISLAND_RADIUS[0], cfg.SMALL_ISLAND_RADIUS[1]);
            const isl = growIsland(sq, sr, rad, 0.65);
            if (isl.length >= 2) { smallPlaced++; continue; }
            for (const t of isl) t.terrain = T.WATER;
        }

        // ============================================================
        //  后处理：填水洼、去孤立点、加森林、确保港口、生成收入
        // ============================================================
        // 填小水洼（四周 5+ 陆地 → 变陆地）
        const neighborsOf = (tile) =>
            Utils.getNeighbors(tile.q, tile.r).map(n => getTile(n.q, n.r)).filter(Boolean);

        for (const tile of allTiles) {
            if (tile.terrain === T.WATER && !tile.isCity && !tile.isBase) {
                const landN = neighborsOf(tile).filter(n => n.terrain !== T.WATER).length;
                if (landN >= 5) tile.terrain = T.LAND;
            }
        }

        // 去孤立 1-2 格陆地碎片
        for (const tile of allTiles) {
            if (tile.terrain !== T.WATER || tile.isCity || tile.isBase) continue;
            const waterN = neighborsOf(tile).filter(n => n.terrain === T.WATER).length;
            if (waterN >= 6) tile.terrain = T.WATER;
        }

        // 随机洒森林（视觉 & 步兵战术增益）
        const forestRate = cfg.FOREST_RATE || 0.12;
        for (const tile of allTiles) {
            if (tile.terrain === T.LAND && !tile.isCity && !tile.isBase && Math.random() < forestRate) {
                tile.terrain = T.FOREST;
            }
        }

        // 兜底：双方至少 1 个港口
        if (!allTiles.some(t => t.cityType === 'port' && t.owner === 0)) {
            placePort(redIsland.filter(t => t.owner === 0), 0);
        }
        if (!allTiles.some(t => t.cityType === 'port' && t.owner === 1)) {
            placePort(blueIsland.filter(t => t.owner === 1), 1);
        }

        // 生成地块收入
        this.generateTileIncome();

        // ============================================================
        //  海军经济平衡：以双方基地为锚点，平衡双方半场收入潜力
        // ============================================================
        const navalBalanceThreshold = (cfg.BALANCE_THRESHOLD !== undefined) ? cfg.BALANCE_THRESHOLD : 250;
        let redIncomePotential = 0;
        let blueIncomePotential = 0;

        for (const tile of allTiles) {
            if (tile.terrain === T.WATER) continue;
            const dRed = hexDist(tile.q, tile.r, redBase.q, redBase.r);
            const dBlue = hexDist(tile.q, tile.r, blueBase.q, blueBase.r);
            const isRedSide = dRed <= dBlue;
            if (dRed === dBlue) continue; // 等距地块忽略（争夺区）

            let tileIncome = 0;
            if (tile.isCity) {
                if (tile.cityType === 'port') tileIncome = 150;
                else if (tile.isBase) tileIncome = 260;
                else tileIncome = (CONFIG.CITY_CONFIG[tile.cityType] && CONFIG.CITY_CONFIG[tile.cityType].income) || 200;
            } else {
                tileIncome = tile.income || 0;
            }

            if (isRedSide) redIncomePotential += tileIncome;
            else blueIncomePotential += tileIncome;
        }

        const incomeGap = Math.abs(redIncomePotential - blueIncomePotential);
        console.log(`[海战平衡] 红方潜力: ${redIncomePotential}金 | 蓝方潜力: ${blueIncomePotential}金 | 差值: ${incomeGap}`);

        if (incomeGap > navalBalanceThreshold) {
            const weakerOwner = redIncomePotential < blueIncomePotential ? 0 : 1;
            const weakIsland = weakerOwner === 0 ? redIsland.filter(t => t.owner === 0 || t.owner === null) : blueIsland.filter(t => t.owner === 1 || t.owner === null);
            const weakName = weakerOwner === 0 ? '红方' : '蓝方';
            // 每250金差值补1座城市（优先港口，后续普通城市）
            const citiesToAdd = Math.max(1, Math.min(4, Math.floor(incomeGap / 250)));

            console.log(`[海战平衡] ${weakName}经济落后${incomeGap}金，补充${citiesToAdd}座城市`);
            for (let i = 0; i < citiesToAdd; i++) {
                // 第一个补港口（海军核心即可招船），后续补高收入普通城市
                if (i === 0 && placePort(weakIsland, weakerOwner)) {
                    console.log(`[海战平衡]   +港口 (收入+150)`);
                } else {
                    const avail = weakIsland.filter(t => !t.isCity && !t.isBase && t.terrain !== T.WATER);
                    if (avail.length > 0) {
                        const t = avail[Math.floor(Math.random() * avail.length)];
                        t.isCity = true;
                        t.cityType = 'normal';
                        t.owner = weakerOwner;
                        t.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                        console.log(`[海战平衡]   +普通城市 (收入+200)`);
                    }
                }
            }
        }

        const landTotal = allTiles.filter(t => t.terrain !== T.WATER).length;
        const cityTotal = allTiles.filter(t => t.isCity).length;
        const portTotal = allTiles.filter(t => t.cityType === 'port').length;
        const forestTotal = allTiles.filter(t => t.terrain === T.FOREST).length;
        console.log(
            `[海战地图] ${cols}×${rows} | 主岛2(半径${mainRad}) | 群岛${midIslands.length}个 | 环礁${smallPlaced}个 | ` +
            `陆地${landTotal}格(${(landTotal / allTiles.length * 100).toFixed(0)}%) | ` +
            `城市${cityTotal}(港${portTotal}) | 森林${forestTotal}`
        );
    }
    
    _bfsTerritory(start, owner, maxDist) {
        const visited = new Set();
        const queue = [{ q: start.q, r: start.r, dist: 0 }];
        visited.add(`${start.q},${start.r}`);
        
        while (queue.length > 0) {
            const { q, r, dist } = queue.shift();
            if (dist > maxDist) continue;
            
            const tile = this.tiles.find(t => t.q === q && t.r === r);
            if (tile && tile.terrain !== CONFIG.TERRAIN.WATER && !tile.owner) {
                tile.owner = owner;
            }
            
            const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
            for (const [dq, dr] of dirs) {
                const nq = q + dq;
                const nr = r + dr;
                const key = `${nq},${nr}`;
                if (!visited.has(key)) {
                    visited.add(key);
                    queue.push({ q: nq, r: nr, dist: dist + 1 });
                }
            }
        }
    }
}
