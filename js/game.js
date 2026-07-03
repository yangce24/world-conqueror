// 游戏主类
class Game {
    constructor(playerConfig = null, scenarioConfig = null, gameMode = null) {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d');
        
        // HiDPI 缩放
        this.dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
        this.canvas.width = CONFIG.CANVAS_WIDTH * this.dpr;
        this.canvas.height = CONFIG.CANVAS_HEIGHT * this.dpr;
        this.canvas.style.width = CONFIG.CANVAS_WIDTH + 'px';
        this.canvas.style.height = CONFIG.CANVAS_HEIGHT + 'px';
        if (this.ctx.scale) {
            this.ctx.scale(this.dpr, this.dpr);
        }
        if (this.ctx.imageSmoothingQuality !== undefined) {
            this.ctx.imageSmoothingQuality = 'high';
        }
        
        // 玩家配置
        this.playerConfig = playerConfig || {
            red: 'advanced-ai',
            blue: 'advanced-ai'
        };
        
        // 游戏模式：null=标准大陆, 'naval'=海战群岛
        // 场景可指定 gameMode; 若构造函数未传入则使用场景的
        this.gameMode = gameMode || (scenarioConfig && scenarioConfig.gameMode) || null;
        
        // 战役场景配置
        this.scenarioConfig = scenarioConfig || null;
        this.isCampaign = !!scenarioConfig;
        
        // 初始化地图
        if (scenarioConfig && scenarioConfig.map) {
            console.log(`[Game] 战役模式: ${scenarioConfig.name}`);
            const mapCfg = scenarioConfig.map;
            this.map = new GameMap(mapCfg.cols, mapCfg.rows);
            this.map.generateFromScenario(scenarioConfig);
        } else if (this.gameMode === 'naval') {
            console.log('[Game] 海战模式');
            const cols = CONFIG.NAVAL_MAP_COLS || 24;
            const rows = CONFIG.NAVAL_MAP_ROWS || 16;
            this.map = new GameMap(cols, rows);
            this.map.tiles = [];
            this.map.generateNavalMap();
        } else {
            console.log('[Game] 随机地图模式');
            this.map = new GameMap(CONFIG.MAP_COLS, CONFIG.MAP_ROWS);
        }
        
        // 根据配置设置玩家名称（战役模式使用场景中的名称）
        const redName = (scenarioConfig && scenarioConfig.players && scenarioConfig.players.red)
            ? scenarioConfig.players.red.name
            : this.getPlayerName(0, this.playerConfig.red);
        const blueName = (scenarioConfig && scenarioConfig.players && scenarioConfig.players.blue)
            ? scenarioConfig.players.blue.name
            : this.getPlayerName(1, this.playerConfig.blue);
        
        this.players = [
            new Player(0, redName, CONFIG.COLORS.PLAYER1),
            new Player(1, blueName, CONFIG.COLORS.PLAYER2)
        ];
        this.currentPlayerIndex = 0;
        this.turnNumber = 1;
        this.combatSystem = new CombatSystem();
        this.combatSystem.gameRef = this;
        
        // AI系统 - 根据配置创建
        this.aiPlayers = [null, null];
        this.setupAI(0, this.playerConfig.red);
        this.setupAI(1, this.playerConfig.blue);
        
        this.isAIThinking = false;
        this.gameOver = false;      // 游戏结束标志
        this.sound = window.soundManager;
        // 战争简史数据收集
        this.warHistory = [];       // 每回合双方快照数组
        this._totalKills = [0, 0];  // 累计击杀 [红方, 蓝方]
        this._totalLosses = [0, 0]; // 累计阵亡 [红方, 蓝方]
        this._warEvents = [];        // 关键事件 [{ turn, text, type, side }]
        this._prevMoraleTier = [0, 0]; // 上回合士气等级(用于检测等级切换)
        this._prevWorldSupportTier = [0, 0]; // 上回合世界支持度等级
        this._chronicleCommandoKills = [0, 0]; // 特种兵隐匿击杀数 [红方, 蓝方]
        // AI叙事（异步加载）
        this._chronicleAINarrative = null;   // AI生成的战争叙事
        this._chronicleAIAnalysis = null;    // AI生成的战后分析
        this._chronicleAILoading = false;    // 是否正在请求AI
        // 天气系统
        this.currentWeather = 'clear';
        this.weatherTurnsLeft = Utils.randomInt(CONFIG.WEATHER.MIN_DURATION, CONFIG.WEATHER.MAX_DURATION);
        try { if (this.sound) { this.sound.initAmbience(); this.sound.startAmbience(); } } catch (e) {}
        // 国际声望与随机事件系统
        this.pendingWorldEvent = null;     // 待处理的世界事件 { event, choices }
        this.worldEventCooldownBilateral = 0;   // 双边事件冷却
        this.worldEventCooldownUnilateral = 0;  // 单边事件冷却
        this._eventChoiceResolve = null;   // Promise resolve for human choice
        this._eventModalShown = false;     // 防止每帧重复弹出事件弹窗
        this._pendingAidResults = [null, null]; // 国际援助结果缓存（用于UI显示）
        // 预加载背景音乐（异步，不阻塞游戏启动）
        this._initMusic();
        // 观战模式：双方都是AI时启用
        const redIsAI = this.playerConfig.red !== 'player';
        const blueIsAI = this.playerConfig.blue !== 'player';
        this.spectatorMode = redIsAI && blueIsAI;
        this.autoPlaySpeed = 2000;  // AI行动间隔(ms) - 默认极慢
        this.isPaused = false;      // 暂停状态
        
        console.log(`玩家配置: 红方=${this.playerConfig.red}, 蓝方=${this.playerConfig.blue}`);
        console.log(`观战模式: ${this.spectatorMode}`);
        
        // 更新观战模式UI显示
        this.updateSpectatorUI();
        
        // 相机系统 - 平移/缩放
        this.cameraX = 50;      // 相机世界坐标偏移X（屏幕空间）
        this.cameraY = 50;
        this.cameraScale = 1.0; // 缩放倍率 (0.5~2.0)
        this._isDragging = false;
        this._dragStartMouseX = 0;
        this._dragStartMouseY = 0;
        this._dragStartCameraX = 0;
        this._dragStartCameraY = 0;

        // 特效管理器（用于短促、冷峻的交火视觉）
        this.vfxManager = new VisualEffectManager();

        // 天气视觉特效管理器
        this.weatherVFX = new WeatherVFXManager(CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);

        // 预加载兵模精灵图
        Unit.initSprites();

        // 预加载城市图标
        GameMap.initCityIcons();

        // 预加载地形贴图（加载完成后刷新地形缓存）
        TileSpriteManager.init();
        TileSpriteManager.onAllLoaded = () => {
            try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) {}
        };

        // 纸张纹理叠加层（用于做旧地图质感）
        this.parchmentTexture = null;
        this.noiseCanvas = null;
        this.initPaperTexture();
        
        // 选中状态
        this.selectedTile = null;
        this.selectedUnitIndex = 0; // 选中的单位索引
        this.movableTiles = []; // 可移动的格子
        this.attackableTiles = []; // 可攻击的格子
        this.threatRangeTiles = []; // 敌方威胁范围（红色云图）
        this.auraRangeTiles = []; // 将领光环范围
        
        // UI控制器
        this.ui = new UIController(this);
        
        // 添加初始单位（战役模式使用场景预设兵力，普通模式自动分配）
        if (this.scenarioConfig) {
            this.addScenarioStartingUnits(this.scenarioConfig);
        } else {
            this.addStartingUnits();
        }
        
        // 开局触发首回合玩家的战略设施效果（导弹基地/补给中心），确保首回合即生效
        const firstPlayer = this.getCurrentPlayer();
        const effects = this.processStrategicFacilities(firstPlayer);
        if (effects.length > 0) {
            this.ui.showMessage(effects.join('\n'), 'info');
        }
        
        // 绑定事件
        this.bindEvents();
        
        // 开始游戏循环（使用 requestAnimationFrame 的时间戳以获得 deltaTime）
        this.lastTimestamp = performance.now();
        requestAnimationFrame((t) => this.gameLoop(t));
        
        console.log('游戏初始化完成');
        console.log('地图大小:', this.map.cols, 'x', this.map.rows);
        console.log('地块数量:', this.map.tiles.length);
        console.log('观战模式:', this.spectatorMode);
        
        // 观战模式：延迟启动第一个AI回合
        if (this.spectatorMode) {
            console.log('1秒后启动AI对战...');
            setTimeout(() => {
                if (!this.isPaused) {
                    this.executeAITurn();
                }
            }, 1000);
        } else {
            // 非观战模式：如果当前玩家是AI，执行AI回合
            this.checkAndExecuteAI();
        }
    }

    // 异步加载背景音乐（首次用户交互后开始）
    async _initMusic() {
        try {
            if (!this.sound) return;
            const tracks = [
                ['battle', 'audio/music/battle.flac'],
                ['victory', 'audio/music/victory.flac']
            ];
            for (const [name, url] of tracks) {
                const ok = await this.sound.loadMusic(name, url);
                if (ok) {
                    console.log(`[音乐] ${name} 加载完成`);
                }
            }
            if (!this.gameOver && this.sound._musicElements['battle']) {
                this.sound.playMusic('battle');
                console.log('[音乐] 开始播放战斗音乐');
            } else if (!this.sound._musicElements['battle']) {
                console.log('[音乐] battle.flac 未找到，跳过音乐（将 FLAC 文件放入 audio/music/ 目录）');
            }
        } catch (e) {
            console.log('[音乐] 初始化失败:', e.message);
        }
    }
    
    // 获取玩家名称
    getPlayerName(playerId, type) {
        const colorName = playerId === 0 ? '红方' : '蓝方';
        switch(type) {
            case 'player': return `玩家${colorName}`;
            case 'ai': return `AI${colorName}`;
            case 'advanced-ai': return `强力AI${colorName}`;
            default: return `${colorName}`;
        }
    }
    
    // 设置AI
    setupAI(playerId, type) {
        switch(type) {
            case 'player':
                this.aiPlayers[playerId] = null;
                break;
            case 'ai':
                this.aiPlayers[playerId] = new AIPlayer(this, playerId, 'normal');
                console.log(`玩家${playerId}使用标准AI`);
                break;
            case 'advanced-ai':
                // 人格系统：双方走不同的天赋路径（增加观战博弈趣味性）
                if (!this.assignedPersonalities) {
                    // 战役模式：使用场景指定人格；否则随机
                    if (this.scenarioConfig && this.scenarioConfig.players) {
                        this.assignedPersonalities = {};
                        const redCfg = this.scenarioConfig.players.red || {};
                        const blueCfg = this.scenarioConfig.players.blue || {};
                        this.assignedPersonalities[0] = redCfg.aiPersonality || 'ARMOR_RUSH';
                        this.assignedPersonalities[1] = blueCfg.aiPersonality || 'ARTILLERY_FOCUS';
                        console.log(`人格分配(战役): 红方=${CONFIG.AI_PERSONALITIES[this.assignedPersonalities[0]].name}, 蓝方=${CONFIG.AI_PERSONALITIES[this.assignedPersonalities[1]].name}`);
                    } else {
                        this.assignedPersonalities = this.pickPersonalities();
                    }
                }
                const personality = this.assignedPersonalities[playerId];
                this.aiPlayers[playerId] = new AdvancedAI(this, playerId, 'hard', personality);
                console.log(`玩家${playerId}使用强力AI (人格: ${CONFIG.AI_PERSONALITIES[personality].name})`);
                break;
        }
    }

    // 选择双方人格（确保不同）
    pickPersonalities() {
        const keys = Object.keys(CONFIG.AI_PERSONALITIES);
        // 随机打乱后取前两个
        const shuffled = [...keys].sort(() => Math.random() - 0.5);
        const result = {};
        result[0] = shuffled[0];
        result[1] = shuffled[1];
        console.log(`人格分配: 红方=${CONFIG.AI_PERSONALITIES[result[0]].name}, 蓝方=${CONFIG.AI_PERSONALITIES[result[1]].name}`);
        return result;
    }
    
    // 更新观战模式UI
    updateSpectatorUI() {
        const spectatorControls = document.getElementById('spectator-controls');
        const endTurnBtn = document.getElementById('end-turn-btn');
        const modeLabel = document.getElementById('mode-label');
        
        if (this.spectatorMode) {
            // 观战模式：显示速度控制，隐藏结束回合按钮
            if (spectatorControls) spectatorControls.style.display = 'flex';
            if (endTurnBtn) endTurnBtn.style.display = 'none';
            if (modeLabel) modeLabel.textContent = '观战模式 · 双AI对战';
        } else {
            // 玩家模式：隐藏速度控制，显示结束回合按钮
            if (spectatorControls) spectatorControls.style.display = 'none';
            if (endTurnBtn) endTurnBtn.style.display = 'flex';
            
            // 更新模式标签
            const redType = this.playerConfig.red === 'player' ? '玩家' : 'AI';
            const blueType = this.playerConfig.blue === 'player' ? '玩家' : 'AI';
            if (modeLabel) modeLabel.textContent = `${redType} vs ${blueType}`;
        }
    }
    
    // 检查并执行AI回合（非观战模式用）
    checkAndExecuteAI() {
        if (this.gameOver) return;
        
        const currentAI = this.aiPlayers[this.currentPlayerIndex];
        if (currentAI) {
            // 当前玩家是AI
            setTimeout(() => {
                if (!this.gameOver) {
                    this.executeAITurn();
                }
            }, 500);
        }
    }
    
    addStartingUnits() {
        // 为每个玩家在起始城市添加一些单位
        this.players.forEach(player => {
            const cities = this.map.tiles.filter(t => t.isCity && t.owner === player.id);
            cities.forEach(city => {
                const unit = new Unit('INFANTRY', player.id);
                city.units.push(unit);
                player.units.push(unit);
            });
        });
    }

    // 战役场景：放置预设兵力、设置初始资源
    addScenarioStartingUnits(scenario) {
        const cfg = scenario.players;
        // 红方 (player 0)
        if (cfg.red) {
            const p = this.players[0];
            if (cfg.red.gold != null) p.money = cfg.red.gold;
            if (cfg.red.morale != null) p.morale = cfg.red.morale;
            if (cfg.red.talentLevels) {
                for (const [talent, level] of Object.entries(cfg.red.talentLevels)) {
                    p.talents = p.talents || {};
                    p.talents[talent] = level;
                }
            }
            if (cfg.red.incomeMultiplier != null) p._scenarioIncomeMult = cfg.red.incomeMultiplier;
            if (cfg.red.startingUnits) {
                this.placeUnits(cfg.red.startingUnits, 0);
            }
        }
        // 蓝方 (player 1)
        if (cfg.blue) {
            const p = this.players[1];
            if (cfg.blue.gold != null) p.money = cfg.blue.gold;
            if (cfg.blue.morale != null) p.morale = cfg.blue.morale;
            if (cfg.blue.talentLevels) {
                for (const [talent, level] of Object.entries(cfg.blue.talentLevels)) {
                    p.talents = p.talents || {};
                    p.talents[talent] = level;
                }
            }
            if (cfg.blue.incomeMultiplier != null) p._scenarioIncomeMult = cfg.blue.incomeMultiplier;
            if (cfg.blue.startingUnits) {
                this.placeUnits(cfg.blue.startingUnits, 1);
            }
        }
    }

    // 在指定位置放置单位
    placeUnits(unitDefs, playerId) {
        const player = this.players[playerId];
        if (!player) return;
        for (const def of unitDefs) {
            // 支持网格坐标 (col, row) 自动转换为轴向坐标 (q, r)
            const r = def.r !== undefined ? def.r : def.row;
            const q = def.q !== undefined ? def.q : (def.col - Math.floor(r / 2));
            const tile = this.map.getTile(q, r);
            if (!tile) continue;
            const unit = new Unit(def.type, playerId);
            if (def.veteran) {
                unit.level = def.veteran;
                const thresholds = CONFIG.VETERANCY ? CONFIG.VETERANCY.XP_THRESHOLDS : [0, 30, 70, 120];
                unit.xp = thresholds[def.veteran] || 0;
            }
            tile.units.push(unit);
            player.units.push(unit);
            // 应用天赋加成与天气效果
            try { player.applyTalentToUnit(unit); } catch(e) {}
            try { player.applyWeatherToNewUnit(unit); } catch(e) {}
            // 特种兵默认隐匿
            if (def.type === 'COMMANDO') {
                unit._isHidden = true;
            }
            // 预设将领
            if (def.general) {
                unit.isGeneral = true;
                unit.level = 3;
                unit.stats.attack = Math.round(unit.stats.attack * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.stats.defense = Math.round(unit.stats.defense * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.stats.health = Math.round(unit.stats.health * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.currentHealth = unit.stats.health;
                player.hasGeneral = true;
            }
        }
    }
    
    // 检测胜利条件
    checkVictory() {
        // 获取所有基地
        const bases = this.map.tiles.filter(t => t.isBase);
        
        console.log('检查胜利条件，基地数量:', bases.length);
        
        for (const base of bases) {
            console.log('基地信息:', {
                baseOwner: base.baseOwner,
                units: base.units.length,
                firstUnitOwner: base.units.length > 0 ? base.units[0].owner : 'none'
            });
            
            // 检查基地是否被对手占领（有对手的单位）
            if (base.units && base.units.length > 0) {
                const occupyingPlayer = base.units[0].owner;
                const originalOwner = base.baseOwner;
                
                console.log('占领玩家:', occupyingPlayer, '原始所有者:', originalOwner);
                
                if (occupyingPlayer !== originalOwner) {
                    // 对手占领了基地，游戏结束
                    console.log('检测到胜利！');
                    return {
                        gameOver: true,
                        winner: occupyingPlayer,
                        loser: originalOwner
                    };
                }
            }
        }
        
        return { gameOver: false };
    }
    
    // ==================== 战争简史 ====================
    
    // 每回合结束记录双方状态快照 + 事件检测
    recordTurnHistory() {
        const turn = this.turnNumber - 1;
        const snap = { turn, red: null, blue: null, events: [] };
        for (const p of this.players) {
            const cityTiles = this.map.tiles.filter(t => (t.isCity || t.isBase) && t.owner === p.id);
            const income = p._lastIncomeTotal != null ? p._lastIncomeTotal : cityTiles.reduce((s, t) => {
                if (t.cityType && CONFIG.CITY_CONFIG[t.cityType]) return s + CONFIG.CITY_CONFIG[t.cityType].income;
                return s;
            }, 0);
            const unitBreakdown = {};
            let militaryPower = 0;
            for (const u of p.units) {
                unitBreakdown[u.type] = (unitBreakdown[u.type] || 0) + 1;
                militaryPower += (u.stats?.cost || 150) * (u.currentHealth / (u.stats?.health || 10));
            }
            const talentSum = Object.values(p.talents || {}).reduce((a, b) => a + b, 0);
            const data = {
                money: p.money,
                income,
                unitCount: p.units.length,
                militaryPower: Math.round(militaryPower),
                unitBreakdown,
                cityCount: cityTiles.length,
                morale: p.morale,
                worldSupport: p.worldSupport,
                totalKills: this._totalKills[p.id],
                totalLosses: this._totalLosses[p.id],
                talentSum,
                hasGeneral: p.hasGeneral
            };
            if (p.id === 0) snap.red = data; else snap.blue = data;
        }
        // 检测关键事件
        const prev = this.warHistory.length > 0 ? this.warHistory[this.warHistory.length - 1] : null;
        this._detectWarEvents(snap, prev, turn);
        this.warHistory.push(snap);
    }
    
    // 检测关键战争事件（城市得失、士气转折、天赋突破等）
    _detectWarEvents(cur, prev, turn) {
        const names = [this.players[0]?.name || '红方', this.players[1]?.name || '蓝方'];
        const sides = ['red', 'blue'];
        for (let i = 0; i < 2; i++) {
            const s = sides[i]; const p = cur[s]; const pp = prev ? prev[s] : null;
            if (!p) continue;
            // 城市得失
            if (pp && p.cityCount > pp.cityCount) {
                this._addEvent(turn, `${names[i]} 占领新城市 (${p.cityCount}座)`, s, 'capture');
            } else if (pp && p.cityCount < pp.cityCount) {
                this._addEvent(turn, `${names[i]} 失去城市 (剩余${p.cityCount}座)`, s, 'loss');
            }
            // 士气等级切换（包含delta数据）
            const tier = (m) => m >= 150 ? 5 : m >= 60 ? 4 : m >= -59 ? 3 : m >= -149 ? 2 : 1;
            const curTier = tier(p.morale);
            if (curTier !== this._prevMoraleTier[i]) {
                const tierNames = ['崩溃', '动摇', '正常', '振奋', '激昂'];
                const delta = pp ? p.morale - pp.morale : 0;
                const deltaStr = delta !== 0 ? (delta > 0 ? `↑${delta}` : `↓${Math.abs(delta)}`) : '';
                if (curTier > this._prevMoraleTier[i] && curTier >= 4) {
                    this._addEvent(turn, `${names[i]} 士气进入"${tierNames[curTier]}"${deltaStr ? ` (${deltaStr})` : ''}`, s, 'morale');
                } else if (curTier < this._prevMoraleTier[i] && curTier <= 2) {
                    this._addEvent(turn, `${names[i]} 士气跌入"${tierNames[curTier]}"${deltaStr ? ` (${deltaStr})` : ''}`, s, 'morale');
                }
                this._prevMoraleTier[i] = curTier;
            }
            // 世界支持度等级切换
            const supTier = (s) => s >= 60 ? 3 : s >= 20 ? 2 : s >= -19 ? 1 : s >= -60 ? 0 : -1;
            const curSupTier = supTier(p.worldSupport);
            if (curSupTier !== this._prevWorldSupportTier[i]) {
                const supNames = { '-1': '国际孤立', '0': '声望低迷', '1': '声望中立', '2': '声望良好', '3': '国际领袖' };
                const supLabel = supNames[curSupTier] || '声望变化';
                if (curSupTier >= 3) {
                    this._addEvent(turn, `🌍 ${names[i]} 国际声望达到"${supLabel}"(支持度${p.worldSupport})`, s, 'world_support');
                } else if (curSupTier <= -1) {
                    this._addEvent(turn, `🌍 ${names[i]} 陷入"${supLabel}"(支持度${p.worldSupport})`, s, 'world_support');
                }
                this._prevWorldSupportTier[i] = curSupTier;
            }
            // 天赋突破
            if (pp && p.talentSum > pp.talentSum && p.talentSum % 3 === 0) {
                this._addEvent(turn, `${names[i]} 解锁关键天赋`, s, 'talent');
            }
            // 将军阵亡/获得
            if (pp && pp.hasGeneral && !p.hasGeneral) {
                this._addEvent(turn, `${names[i]} 将军阵亡！`, s, 'general');
            } else if (pp && !pp.hasGeneral && p.hasGeneral) {
                this._addEvent(turn, `${names[i]} 晋升将军`, s, 'general');
            }
            // 击杀突破（每累计10击杀）
            if (pp && Math.floor(p.totalKills / 10) > Math.floor(pp.totalKills / 10)) {
                this._addEvent(turn, `${names[i]} 累计击杀达 ${Math.floor(p.totalKills / 10) * 10}`, s, 'kill');
            }
            // 特种兵成军（首次招募 / 规模突破）
            const nowCmd = p.unitBreakdown?.COMMANDO || 0;
            const prevCmd = pp?.unitBreakdown?.COMMANDO || 0;
            if (nowCmd >= 3 && prevCmd < 3) {
                this._addEvent(turn, `🎭 ${names[i]} 特种兵成军(隐匿部队${nowCmd}人)`, s, 'commando');
            } else if (nowCmd >= 5 && prevCmd < 5) {
                this._addEvent(turn, `🎭 ${names[i]} 特种兵规模突破(${nowCmd}人)`, s, 'commando');
            }
        }
    }
    
    _addEvent(turn, text, side, type) {
        this._warEvents.push({ turn, text, side: side || 'neutral', type: type || 'info' });
    }
    
    // 获取士气等级名
    _moraleTierName(m) {
        if (m >= 120) return '激昂'; if (m >= 40) return '振奋';
        if (m >= -39) return '正常'; if (m >= -119) return '动摇'; return '崩溃';
    }
    
    // 综合实力 = 归一化加权 (军力35% + 经济25% + 士气20% + 国库10% + 国际声望5% + 击杀5%)
    // 各维度先归一化到可比量级，避免军力原始值(5000-15000)碾压经济(500-3000)
    _calcStrength(data) {
        if (!data) return 0;
        // 归一化：除以典型中后期基准值使各维度落在0-150区间
        const military  = (data.militaryPower || 0) / 60;          // 3000-9000 → 50-150
        const economy   = (data.income || 0) / 18;                 // 500-2500 → 28-140
        const morale    = ((data.morale || 0) + 200) / 3.2;        // -200~200 → 0-125
        const treasury  = (data.money || 0) / 50;                  // 0-5000 → 0-100
        const support   = ((data.worldSupport || 0) + 100) / 2.5;  // -100~100 → 0-80
        const kills     = (data.totalKills || 0) * 1.2;            // 0-20 → 0-24
        // 权重
        return military * 0.35 + economy * 0.25 + morale * 0.20 + treasury * 0.10 + support * 0.05 + kills * 0.05;
    }
    
    // 战争阶段检测：基于实力差的变化趋势
    _detectPhases(history) {
        if (history.length < 3) return [{ start: history[0]?.turn || 1, end: history[history.length - 1]?.turn || 1, label: '全程' }];
        const diffs = history.map(h => this._calcStrength(h.red) - this._calcStrength(h.blue));
        const phases = [];
        let phaseStart = 0;
        let trend = diffs[1] > diffs[0] ? 1 : (diffs[1] < diffs[0] ? -1 : 0);
        for (let i = 2; i < diffs.length; i++) {
            const newTrend = diffs[i] > diffs[i - 1] ? 1 : (diffs[i] < diffs[i - 1] ? -1 : 0);
            if (newTrend !== trend && trend !== 0 && newTrend !== 0) {
                const startTurn = history[phaseStart].turn;
                const endTurn = history[i - 1].turn;
                const first = history[phaseStart];
                const last = history[i - 1];
                const redGain = this._calcStrength(last.red) - this._calcStrength(first.red);
                const blueGain = this._calcStrength(last.blue) - this._calcStrength(first.blue);
                let label = '';
                if (trend > 0) {
                    label = redGain > blueGain ? '红方扩张' : '红方渐优';
                } else {
                    label = blueGain > redGain ? '蓝方扩张' : '蓝方渐优';
                }
                if (startTurn === endTurn) label = `第${startTurn}回合`;
                phases.push({ start: startTurn, end: endTurn, label });
                phaseStart = i;
                trend = newTrend;
            }
        }
        // 末段
        if (phaseStart < diffs.length - 1) {
            const startTurn = history[phaseStart].turn;
            const endTurn = history[history.length - 1].turn;
            const first = history[phaseStart];
            const last = history[history.length - 1];
            const redFinal = this._calcStrength(last.red);
            const blueFinal = this._calcStrength(last.blue);
            let label = redFinal > blueFinal ? '红方决胜' : (blueFinal > redFinal ? '蓝方决胜' : '终局僵持');
            if (startTurn === endTurn) label += ` (第${startTurn}回合)`;
            phases.push({ start: startTurn, end: endTurn, label });
        }
        return phases.length > 0 ? phases : [{ start: history[0].turn, end: history[history.length - 1].turn, label: '全程' }];
    }
    
    // 生成战争标签
    _generateWarTags(history) {
        const tags = [];
        const last = history[history.length - 1];
        const first = history[0];
        const totalTurns = history.length;
        if (totalTurns <= 8) tags.push('⚡ 闪电战');
        else if (totalTurns <= 15) tags.push('⚔️ 速决战');
        else if (totalTurns >= 30) tags.push('🏰 持久战');
        
        const redKillRatio = last.red?.totalLosses > 0 ? last.red.totalKills / last.red.totalLosses : 99;
        const blueKillRatio = last.blue?.totalLosses > 0 ? last.blue.totalKills / last.blue.totalLosses : 99;
        if (redKillRatio >= 2.5 || blueKillRatio >= 2.5) tags.push('🎯 高效猎杀');
        if (redKillRatio <= 0.6 || blueKillRatio <= 0.6) tags.push('💀 惨烈消耗');
        
        const redCityGain = (last.red?.cityCount || 0) - (first.red?.cityCount || 0);
        const blueCityGain = (last.blue?.cityCount || 0) - (first.blue?.cityCount || 0);
        if (redCityGain >= 5 || blueCityGain >= 5) tags.push('🌍 领土扩张');
        
        const maxRedMorale = Math.max(...history.map(h => h.red?.morale || 0));
        const maxBlueMorale = Math.max(...history.map(h => h.blue?.morale || 0));
        if (maxRedMorale >= 120 || maxBlueMorale >= 120) tags.push('💪 士气高昂');
        const minRedMorale = Math.min(...history.map(h => h.red?.morale || 0));
        const minBlueMorale = Math.min(...history.map(h => h.blue?.morale || 0));
        if (minRedMorale <= -120 || minBlueMorale <= -120) tags.push('😱 士气崩溃');
        
        if (last.red?.talentSum >= 9 || last.blue?.talentSum >= 9) tags.push('📚 天赋压制');
        if (last.red?.hasGeneral && !last.blue?.hasGeneral || !last.red?.hasGeneral && last.blue?.hasGeneral) tags.push('⭐ 将军决胜');
        
        const redIncome = last.red?.income || 0;
        const blueIncome = last.blue?.income || 0;
        if (Math.abs(redIncome - blueIncome) > 1000 && totalTurns > 10) tags.push('💰 经济碾压');
        
        // 特种兵相关
        const redCmd = last.red?.unitBreakdown?.COMMANDO || 0;
        const blueCmd = last.blue?.unitBreakdown?.COMMANDO || 0;
        if (redCmd >= 4 || blueCmd >= 4) tags.push('🎭 特种作战');
        
        // 国际支持度相关
        const maxRedSup = Math.max(...history.map(h => h.red?.worldSupport || 0));
        const maxBlueSup = Math.max(...history.map(h => h.blue?.worldSupport || 0));
        if (maxRedSup >= 60 || maxBlueSup >= 60) tags.push('🌍 国际声援');
        const minRedSup = Math.min(...history.map(h => h.red?.worldSupport || 0));
        const minBlueSup = Math.min(...history.map(h => h.blue?.worldSupport || 0));
        if (minRedSup <= -60 || minBlueSup <= -60) tags.push('🚫 众叛亲离');
        
        return tags;
    }
    
    // 生成战争叙事（同步模板，作为AI不可用时的回退）
    _generateNarrative(history, phases, winnerId) {
        const winnerName = this.players[winnerId]?.name || '胜方';
        const loserName = this.players[1 - winnerId]?.name || '败方';
        const totalTurns = history.length;
        const last = history[history.length - 1];
        const first = history[0];
        const winnerLast = winnerId === 0 ? last.red : last.blue;
        const loserLast = winnerId === 0 ? last.blue : last.red;
        const killDiff = (winnerLast?.totalKills || 0) - (loserLast?.totalKills || 0);
        const cityDiff = (winnerLast?.cityCount || 0) - (loserLast?.cityCount || 0);

        let narrative = `${winnerName} 在第 ${totalTurns} 回合攻占 ${loserName} 基地，战争结束。`;

        // 人格刻画
        const personalities = this.assignedPersonalities;
        if (personalities) {
            const wKey = personalities[winnerId];
            const lKey = personalities[1 - winnerId];
            const wPersona = CONFIG.AI_PERSONALITIES[wKey];
            const lPersona = CONFIG.AI_PERSONALITIES[lKey];
            if (wPersona && lPersona) {
                narrative += ` ${winnerName} 采用"${wPersona.name}"（${wPersona.desc}），${loserName} 采用"${lPersona.name}"（${lPersona.desc}）。`;
            }
        }

        // 阶段分述
        if (phases.length >= 2) {
            narrative += ` 战争分为${phases.length}个阶段：`;
            for (const ph of phases) {
                narrative += `"${ph.label}"(第${ph.start}-${ph.end}回合)、`;
            }
            narrative = narrative.replace(/、$/, '。');
        }

        // 关键因果：击杀→士气
        if (killDiff > 5) {
            narrative += ` ${winnerName} 以 +${killDiff} 的击杀差建立军事优势`;
            const wMorale = winnerLast?.morale || 0;
            if (wMorale >= 100) narrative += `，连续破敌令士气高涨(+${wMorale})`;
            narrative += '。';
        }

        // 贷款翻盘点
        const loanEvents = this._warEvents.filter(e => e.type === 'loan');
        if (loanEvents.length > 0) {
            for (const le of loanEvents) {
                narrative += ` 第${le.turn}回合${le.text}。`;
            }
        }

        // 经济碾压
        const wCity = winnerLast?.cityCount || 0;
        const lCity = loserLast?.cityCount || 0;
        if (wCity > lCity * 1.3) {
            narrative += ` 经济上控制${wCity}座城市(vs ${lCity}座)，收入碾压。`;
        }

        // 国际支持度
        const wSupport = winnerLast?.worldSupport || 0;
        const lSupport = loserLast?.worldSupport || 0;
        if (wSupport >= 50) narrative += ` ${winnerName} 国际声望鼎盛(支持度${wSupport})，赢得列国援助。`;
        else if (lSupport <= -50) narrative += ` ${loserName} 国际孤立(支持度${lSupport})，举目无援。`;

        // 特种兵
        const wCmd = winnerLast?.unitBreakdown?.COMMANDO || 0;
        const lCmd = loserLast?.unitBreakdown?.COMMANDO || 0;
        if (wCmd >= 3) narrative += ` ${winnerName} 特种兵部队(${wCmd}人)隐匿渗透，屡建奇功。`;
        if (lCmd >= 3 && wCmd === 0) narrative += ` ${loserName} ${lCmd}支特种兵虽善战，终无力回天。`;

        // 终局点睛
        const wMorale = winnerLast?.morale || 0;
        const lMorale = loserLast?.morale || 0;
        const wIncome = winnerLast?.income || 0;
        const lIncome = loserLast?.income || 0;
        if (wMorale >= 100) narrative += ` ${winnerName} 终局士气${wMorale}（激昂），军队战无不克。`;
        else if (lMorale <= -100) narrative += ` ${loserName} 士气崩溃至${lMorale}，败局已定。`;
        if (wIncome > lIncome * 2) narrative += ` ${winnerName} 经济产出${wIncome}金/回合，是对方${lIncome}金的${(wIncome/lIncome).toFixed(1)}倍。`;

        // 天赋里程碑
        const wTalent = winnerLast?.talentSum || 0;
        const lTalent = loserLast?.talentSum || 0;
        if (wTalent > lTalent + 3) narrative += ` ${winnerName} 科技天赋全面领先(${wTalent}级 vs ${lTalent}级)。`;

        return narrative;
    }

    // 异步获取AI生成的战争叙事（替换模板文本）
    async _fetchAIGeneratedNarrative(history, phases, winnerId, tags) {
        if (this._chronicleAILoading) return;
        this._chronicleAILoading = true;

        // 收集双方人格数据
        const personalityList = [];
        const personalities = this.assignedPersonalities;
        if (personalities) {
            for (let i = 0; i < 2; i++) {
                const key = personalities[i];
                const persona = CONFIG.AI_PERSONALITIES[key];
                if (persona) {
                    personalityList.push({
                        name: this.players[i]?.name || (i === 0 ? '红方' : '蓝方'),
                        style: persona.name,
                        desc: persona.desc
                    });
                }
            }
        }

        const warData = {
            winnerName: this.players[winnerId]?.name || '胜方',
            loserName: this.players[1 - winnerId]?.name || '败方',
            totalTurns: history.length,
            phases,
            tags,
            personalities: personalityList,
            events: this._warEvents,
            finalSnapshot: history.length > 0 ? history[history.length - 1] : null,
            historyLength: history.length
        };

        // 并行请求叙事和分析
        try {
            const [narrative, analysis] = await Promise.all([
                window.chronicleAI?.generateWarNarrative(warData) || Promise.resolve(null),
                window.chronicleAI?.generatePostWarAnalysis(warData) || Promise.resolve(null)
            ]);

            if (narrative) {
                this._chronicleAINarrative = narrative;
                const el = document.getElementById('chronicle-narrative');
                if (el) {
                    el.innerHTML = `<span class="chronicle-ai-badge">🤖 AI叙事</span>` + narrative.replace(/\n/g, '<br>');
                }
            }

            if (analysis) {
                this._chronicleAIAnalysis = analysis;
                const el = document.getElementById('chronicle-ai-analysis');
                if (el) {
                    el.innerHTML = `<h4>📊 AI战局分析</h4><p>` + analysis.replace(/\n/g, '<br>') + `</p>`;
                }
            }
        } catch (e) {
            console.warn('[ChronicleAI] 叙事加载失败:', e.message);
        }

        this._chronicleAILoading = false;
    }
    
    // ==================== 胜利界面 ====================
    
    // 当前选中的图表类型
    _chronicleChart = 'power';
    
    // 渲染战争简史（画布 + DOM 时间轴 + 统计表）
    renderWarChronicle() {
        const canvas = document.getElementById('chronicle-canvas');
        if (!canvas || this.warHistory.length < 2) return;
        const history = this.warHistory;
        const winnerId = this._winnerId ?? -1;
        const phases = this._detectPhases(history);
        const tags = this._generateWarTags(history);
        
        // 渲染非画布元素
        this._renderChroniclePersonalities();
        this._renderChronicleTags(tags);
        this._renderChroniclePhases(phases, winnerId);
        this._renderChronicleTimeline();
        this._renderChronicleNarrative(history, phases, winnerId, tags);
        this._renderChronicleAIAnalysis();
        this._renderChronicleStats(history, winnerId);
        // 初始化标签页切换
        this._initChronicleTabs(history);
        // 画默认图表
        this._drawChronicleChart(canvas, history, 'power');
    }
    
    _renderChroniclePersonalities() {
        const el = document.getElementById('chronicle-personalities');
        if (!el) return;
        const personalities = this.assignedPersonalities;
        if (!personalities) { el.innerHTML = ''; return; }
        const colors = ['red', 'blue'];
        const names = [this.players[0]?.name || '红方', this.players[1]?.name || '蓝方'];
        let html = '';
        for (let i = 0; i < 2; i++) {
            const key = personalities[i];
            const persona = CONFIG.AI_PERSONALITIES[key];
            if (!persona) continue;
            html += `<div class="chronicle-persona ${colors[i]}">
                <div class="chronicle-persona-name">${names[i]}</div>
                <div class="chronicle-persona-style">🎯 ${persona.name} — ${persona.desc}</div>
            </div>`;
        }
        el.innerHTML = html;
    }

    _renderChronicleTags(tags) {
        const el = document.getElementById('chronicle-tags');
        if (!el) return;
        el.innerHTML = tags.map(t => `<span class="chronicle-tag">${t}</span>`).join('');
    }
    
    _renderChroniclePhases(phases, winnerId) {
        const el = document.getElementById('chronicle-phases');
        if (!el || phases.length < 2) { if (el) el.innerHTML = ''; return; }
        const wName = this.players[winnerId]?.name || '胜方';
        el.innerHTML = `${wName} 在第 ${this.warHistory.length} 回合取得胜利<br>` +
            phases.map((p, i) => 
                `<span>第${p.start}-${p.end}回合：${p.label}</span>${i < phases.length - 1 ? '<span class="chronicle-phase-arrow">→</span>' : ''}`
            ).join('');
    }
    
    _renderChronicleTimeline() {
        const el = document.getElementById('chronicle-timeline');
        if (!el) return;
        const events = this._warEvents.filter(e => e.type !== 'kill'); // 不显示琐碎击杀计数
        if (events.length === 0) { el.innerHTML = '<p style="color:var(--text-dim);text-align:center;font-size:12px;">无关键事件记录</p>'; return; }
        // 最多显示最近30条
        const shown = events.slice(-30);
        el.innerHTML = shown.map(e => {
            let icon = '';
            if (e.type === 'loan') icon = '💰 ';
            else if (e.type === 'capture') icon = '🏴 ';
            else if (e.type === 'loss') icon = '💥 ';
            else if (e.type === 'morale') icon = '⚔️ ';
            else if (e.type === 'talent') icon = '🔬 ';
            else if (e.type === 'general') icon = '⭐ ';
            else if (e.type === 'weather') icon = '🌤️ ';
            return `<div class="chronicle-event ${e.side}"><span class="chronicle-event-turn">第${e.turn}回合</span><span class="chronicle-event-text">${icon}${e.text}</span></div>`;
        }).join('');
    }
    
    _renderChronicleNarrative(history, phases, winnerId, tags) {
        const el = document.getElementById('chronicle-narrative');
        if (!el) return;
        // 先显示内置模板叙事
        const templateText = this._generateNarrative(history, phases, winnerId);
        el.innerHTML = templateText;

        // 若AI可用，异步替换为AI叙事 + 显示战后分析
        if (window.chronicleAI?.isAvailable()) {
            el.innerHTML += '<span class="chronicle-ai-loading"> ⏳ AI正在生成战报...</span>';
            this._fetchAIGeneratedNarrative(history, phases, winnerId, tags);
        }
    }

    _renderChronicleAIAnalysis() {
        // AI分析由 _fetchAIGeneratedNarrative 异步填充
        const el = document.getElementById('chronicle-ai-analysis');
        if (!el) return;
        if (window.chronicleAI?.isAvailable()) {
            el.innerHTML = '<span class="chronicle-ai-loading"> ⏳ AI正在分析战局...</span>';
        } else {
            el.innerHTML = '';
        }
    }
    
    _renderChronicleStats(history, winnerId) {
        const statsEl = document.getElementById('chronicle-stats');
        if (!statsEl) return;
        const last = history[history.length - 1];
        const first = history[0];
        const fmt = (v) => v != null ? v : '—';
        const renderRow = (label, vRed, vBlue) => {
            const wr = winnerId === 0 ? ' stat-winner' : '';
            const wb = winnerId === 1 ? ' stat-winner' : '';
            return `<tr><td class="stat-label">${label}</td><td class="stat-red${wr}">${fmt(vRed)}</td><td class="stat-blue${wb}">${fmt(vBlue)}</td></tr>`;
        };
        let html = `<table class="chronicle-table">
            <thead><tr><th>指标</th><th>${this.players[0]?.name || '红方'}</th><th>${this.players[1]?.name || '蓝方'}</th></tr></thead><tbody>`;
        html += renderRow('最终兵力', last.red?.unitCount, last.blue?.unitCount);
        html += renderRow('军力价值', '$' + (last.red?.militaryPower || 0), '$' + (last.blue?.militaryPower || 0));
        html += renderRow('控制城市', last.red?.cityCount, last.blue?.cityCount);
        html += renderRow('累计击杀', last.red?.totalKills, last.blue?.totalKills);
        html += renderRow('累计阵亡', last.red?.totalLosses, last.blue?.totalLosses);
        html += renderRow('击杀比', last.red?.totalLosses > 0 ? (last.red.totalKills / last.red.totalLosses).toFixed(2) : '∞',
                              last.blue?.totalLosses > 0 ? (last.blue.totalKills / last.blue.totalLosses).toFixed(2) : '∞');
        html += renderRow('最终士气', last.red?.morale, last.blue?.morale);
        html += renderRow('国际支持度', last.red?.worldSupport, last.blue?.worldSupport);
        html += renderRow('天赋等级总和', last.red?.talentSum, last.blue?.talentSum);
        html += renderRow('回合收入', '$' + (last.red?.income || 0), '$' + (last.blue?.income || 0));
        html += renderRow('当前资金', '$' + (last.red?.money || 0), '$' + (last.blue?.money || 0));
        html += renderRow('将军', last.red?.hasGeneral ? '有' : '无', last.blue?.hasGeneral ? '有' : '无');
        html += '</tbody></table>';
        const breakdown = (bd) => {
            if (!bd) return '—';
            return Object.entries(bd).map(([k, v]) => {
                const names = { INFANTRY: '步', TANK: '坦', HEAVY_TANK: '重坦', ARTILLERY: '炮', LIGHT_ARTILLERY: '轻炮', FIGHTER: '战', BOMBER: '轰', COMMANDO: '特', SUPPLY_TRUCK: '补' };
                return `${names[k] || k}×${v}`;
            }).join(' ');
        };
        html += `<br><table class="chronicle-table">
            <thead><tr><th>兵种组成</th><th>${this.players[0]?.name || '红方'}</th><th>${this.players[1]?.name || '蓝方'}</th></tr></thead><tbody>`;
        html += renderRow('最终', breakdown(last.red?.unitBreakdown), breakdown(last.blue?.unitBreakdown));
        html += renderRow('开局', breakdown(first.red?.unitBreakdown), breakdown(first.blue?.unitBreakdown));
        html += '</tbody></table>';
        html += `<p style="color:var(--text-secondary);font-size:11px;margin-top:12px;text-align:center;">
             综合实力 = 军力35% + 经济25% + 士气20% + 国库10% + 声望5% + 击杀5% &nbsp;|&nbsp; 共 ${history.length} 回合 &nbsp;|&nbsp; 收入 = 城市+地形+士气修正+天赋修正</p>`;
        statsEl.innerHTML = html;
    }
    
    // 初始化标签页切换
    _initChronicleTabs(history) {
        const canvas = document.getElementById('chronicle-canvas');
        if (!canvas) return;
        const tabs = document.querySelectorAll('.chronicle-tab');
        tabs.forEach(tab => {
            tab.onclick = () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                const chart = tab.dataset.chart;
                this._chronicleChart = chart;
                this._drawChronicleChart(canvas, history, chart);
            };
        });
    }
    
    // 绘制图表（支持多类型切换）
    _drawChronicleChart(canvas, history, chartType) {
        const dpr = window.devicePixelRatio || 1;
        const W = 800, H = 400;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        const ctx = canvas.getContext('2d');
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, W, H);
        
        const turns = history.map(h => h.turn);
        const pad = { top: 28, right: 16, bottom: 44, left: 56 };
        const cw = W - pad.left - pad.right;
        const ch = H - pad.top - pad.bottom;
        
        // 根据图表类型选择数据
        let redData, blueData, yLabel, yMax;
        switch (chartType) {
            case 'economy':
                redData = history.map(h => h.red?.income || 0);
                blueData = history.map(h => h.blue?.income || 0);
                yLabel = '收入($)';
                break;
            case 'military':
                redData = history.map(h => h.red?.militaryPower || 0);
                blueData = history.map(h => h.blue?.militaryPower || 0);
                yLabel = '军力价值($)';
                break;
            case 'morale':
                redData = history.map(h => h.red?.morale || 0);
                blueData = history.map(h => h.blue?.morale || 0);
                yLabel = '士气';
                break;
            case 'worldSupport':
                redData = history.map(h => h.red?.worldSupport || 0);
                blueData = history.map(h => h.blue?.worldSupport || 0);
                yLabel = '国际支持度';
                break;
            default: // power
                redData = history.map(h => this._calcStrength(h.red));
                blueData = history.map(h => this._calcStrength(h.blue));
                yLabel = '综合实力';
        }
        
        const allVals = [...redData, ...blueData];
        const rawMax = Math.max(...allVals, 1);
        const absMax = Math.abs(rawMax);
        // 士气/国际支持度图表支持负值Y轴
        const hasNeg = chartType === 'morale' || chartType === 'worldSupport';
        if (hasNeg) {
            const absMaxVal = Math.max(Math.abs(Math.min(...allVals)), Math.abs(Math.max(...allVals)), 50);
            yMax = Math.ceil(absMaxVal / 50) * 50;
        } else {
            yMax = Math.ceil(rawMax / (rawMax > 2000 ? 500 : 200)) * (rawMax > 2000 ? 500 : 200) + (rawMax > 2000 ? 500 : 200);
        }
        
        const yToPixel = (v) => {
            if (hasNeg) return pad.top + ch / 2 - (v / yMax) * (ch / 2);
            return pad.top + ch - (v / yMax) * ch;
        };
        
        // 背景
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(0, 0, W, H);
        
        // 网格线 + Y轴标签
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 0.5;
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.font = '9px "Courier New", monospace';
        ctx.textAlign = 'right';
        
        if (hasNeg) {
            // 双向Y轴（士气）
            for (let y = -yMax; y <= yMax; y += Math.max(20, Math.floor(yMax / 5))) {
                const py = yToPixel(y);
                ctx.beginPath(); ctx.moveTo(pad.left, py); ctx.lineTo(pad.left + cw, py); ctx.stroke();
                ctx.fillText(y, pad.left - 6, py + 3);
            }
            // 零线加粗
            ctx.strokeStyle = 'rgba(255,255,255,0.18)';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(pad.left, yToPixel(0)); ctx.lineTo(pad.left + cw, yToPixel(0)); ctx.stroke();
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
            ctx.lineWidth = 0.5;
        } else {
            const gridStep = yMax > 4000 ? 1000 : (yMax > 2000 ? 500 : 200);
            for (let y = 0; y <= yMax; y += gridStep) {
                const py = yToPixel(y);
                ctx.beginPath(); ctx.moveTo(pad.left, py); ctx.lineTo(pad.left + cw, py); ctx.stroke();
                ctx.fillText(y, pad.left - 6, py + 3);
            }
        }
        
        // X轴
        ctx.textAlign = 'center';
        const step = Math.max(1, Math.floor(turns.length / 14));
        for (let i = 0; i < turns.length; i += step) {
            const px = pad.left + (i / (turns.length - 1)) * cw;
            ctx.fillText(turns[i], px, pad.top + ch + 16);
        }
        // Y轴标签
        ctx.save();
        ctx.translate(10, pad.top + ch / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillText(yLabel, 0, 0);
        ctx.restore();
        
        // 绘制曲线
        const drawCurve = (data, color, fillColor) => {
            if (data.length < 2) return;
            const pts = data.map((v, i) => ({
                x: pad.left + (i / (data.length - 1)) * cw,
                y: yToPixel(v)
            }));
            const baseline = hasNeg ? yToPixel(0) : pad.top + ch;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, baseline);
            for (const p of pts) ctx.lineTo(p.x, p.y);
            ctx.lineTo(pts[pts.length - 1].x, baseline);
            ctx.closePath();
            ctx.fillStyle = fillColor;
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.0;
            ctx.stroke();
            for (let i = 0; i < pts.length; i += step) {
                ctx.beginPath();
                ctx.arc(pts[i].x, pts[i].y, 3, 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
            }
        };
        
        const winnerId = this._winnerId ?? -1;
        const loserId = winnerId >= 0 ? 1 - winnerId : -1;
        if (loserId === 1) {
            drawCurve(blueData, '#3A63B3', 'rgba(58,99,179,0.18)');
            drawCurve(redData, '#B33A3A', 'rgba(179,58,58,0.22)');
        } else {
            drawCurve(redData, '#B33A3A', 'rgba(179,58,58,0.18)');
            drawCurve(blueData, '#3A63B3', 'rgba(58,99,179,0.22)');
        }
        
        // 图例
        const lx = pad.left + cw - 120, ly = pad.top + 4;
        ctx.fillStyle = this.players[0]?.color || '#B33A3A';
        ctx.fillRect(lx, ly, 10, 10);
        ctx.fillStyle = '#fff'; ctx.font = '10px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(this.players[0]?.name || '红方', lx + 14, ly + 9);
        ctx.fillStyle = this.players[1]?.color || '#3A63B3';
        ctx.fillRect(lx + 60, ly, 10, 10);
        ctx.fillText(this.players[1]?.name || '蓝方', lx + 74, ly + 9);
    }
    
    // 显示胜利界面
    showVictoryScreen(winnerName, loserName) {
        // 胜利时清除双方债务
        this.players.forEach(p => { p.activeLoan = null; });
        try { if (this.sound) { this.sound.playVictory(); this.sound.stopAmbience(); this.sound.crossfadeMusic('victory'); } } catch (e) {}
        // 确定胜者 ID（供简史使用）
        this._winnerId = this.players.find(p => p.name === winnerName)?.id ?? -1;
        const modal = document.getElementById('victory-modal');
        const title = document.getElementById('victory-title');
        const message = document.getElementById('victory-message');
        
        title.textContent = `${winnerName} 胜利！`;
        message.textContent = `成功攻占了 ${loserName} 的基地，赢得了战争！`;
        modal.style.display = 'flex';
        
        // 渲染战争简史（延迟确保 DOM 就绪）
        setTimeout(() => this.renderWarChronicle(), 80);
    }
    
    // 重启游戏
    restartGame() {
        console.log('重启游戏...');
        
        // 隐藏胜利弹窗
        const modal = document.getElementById('victory-modal');
        modal.style.display = 'none';
        
        // 显示玩家选择弹窗
        const selectModal = document.getElementById('player-select-modal');
        selectModal.style.display = 'flex';
    }
    
    // 真正的重启逻辑（在选择玩家后调用）
    doRestart(playerConfig, scenarioConfig = null, gameMode = null) {
        console.log('开始新游戏...', playerConfig, '模式:', gameMode || '继承');
        
        // 更新玩家配置
        this.playerConfig = playerConfig;
        this.scenarioConfig = scenarioConfig || null;
        this.isCampaign = !!scenarioConfig;
        if (gameMode !== undefined) this.gameMode = gameMode;
        
        // 重新初始化游戏
        this.currentPlayerIndex = 0;
        this.turnNumber = 1;
        this.selectedTile = null;
        this.selectedUnitIndex = 0;
        this.movableTiles = [];
        this.attackableTiles = [];
        this.threatRangeTiles = [];
        this.auraRangeTiles = [];
        this.gameOver = false;      // 重置游戏结束标志
        this.isAIThinking = false;  // 重置AI思考状态
        this.isPaused = false;      // 重置暂停状态
        this._totalKills = [0, 0];
        this._totalLosses = [0, 0];
        this._warEvents = [];
        this._chronicleAINarrative = null;
        this._chronicleAIAnalysis = null;
        this._chronicleAILoading = false;
        this.pendingWorldEvent = null;
        this.worldEventCooldownBilateral = 0;
        this.worldEventCooldownUnilateral = 0;
        this._eventModalShown = false;
        this.cameraX = 50;
        this.cameraY = 50;
        this.cameraScale = 1.0;
        this._isDragging = false;
        this.vfxManager = new VisualEffectManager();
        
        // 重新生成地图（战役场景用固定地图，海战用群岛，否则随机大陆）
        if (scenarioConfig && scenarioConfig.map) {
            const mapCfg = scenarioConfig.map;
            this.map = new GameMap(mapCfg.cols, mapCfg.rows);
            this.map.generateFromScenario(scenarioConfig);
        } else if (this.gameMode === 'naval') {
            const cols = CONFIG.NAVAL_MAP_COLS || 36;
            const rows = CONFIG.NAVAL_MAP_ROWS || 24;
            this.map = new GameMap(cols, rows);
            this.map.tiles = [];
            this.map.generateNavalMap();
        } else {
            this.map = new GameMap(CONFIG.MAP_COLS, CONFIG.MAP_ROWS);
        }
        
        // 根据配置设置玩家名称
        const redName = (scenarioConfig && scenarioConfig.players && scenarioConfig.players.red)
            ? scenarioConfig.players.red.name
            : this.getPlayerName(0, this.playerConfig.red);
        const blueName = (scenarioConfig && scenarioConfig.players && scenarioConfig.players.blue)
            ? scenarioConfig.players.blue.name
            : this.getPlayerName(1, this.playerConfig.blue);
        
        // 重新创建玩家
        this.players = [
            new Player(0, redName, CONFIG.COLORS.PLAYER1),
            new Player(1, blueName, CONFIG.COLORS.PLAYER2)
        ];
        
        // 重新设置AI
        this.aiPlayers = [null, null];
        this.assignedPersonalities = null; // 重置人格分配以便重新匹配场景
        this.setupAI(0, this.playerConfig.red);
        this.setupAI(1, this.playerConfig.blue);
        
        // 更新观战模式
        const redIsAI = this.playerConfig.red !== 'player';
        const blueIsAI = this.playerConfig.blue !== 'player';
        this.spectatorMode = redIsAI && blueIsAI;
        
        // 更新观战UI
        this.updateSpectatorUI();
        
        // 添加初始单位
        if (scenarioConfig) {
            this.addScenarioStartingUnits(scenarioConfig);
        } else {
            this.addStartingUnits();
        }
        
        // 重置UI
        this.ui.update();
        this.render();
        
        console.log('游戏已重启');
        
        // 启动AI
        if (this.spectatorMode) {
            setTimeout(() => {
                if (!this.isPaused) {
                    this.executeAITurn();
                }
            }, 1000);
        } else {
            this.checkAndExecuteAI();
        }
    }
    
    // 预测战斗结果
    predictBattle(attacker, defender, defenderTile, distance = 1) {
        // 计算地形防御加成
        let terrainBonus = 0;
        if (defenderTile.isBase) {
            terrainBonus = 1.2;
        } else if (defenderTile.terrain === 'mountain') {
            terrainBonus = 0.8;
        } else if (defenderTile.terrain === 'forest') {
            terrainBonus = 0.3; // 森林+30%防御
        } else if (defenderTile.isCity) {
            terrainBonus = 0.4;
        }
        
        return attacker.predictCombat(defender, terrainBonus, distance);
    }
    
    bindEvents() {
        this.canvas.addEventListener('click', (e) => this.handleClick(e));
        this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
        this.canvas.addEventListener('mouseleave', (e) => this.handleMouseUp(e));
        this.canvas.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });
        this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('keydown', (e) => this.handleKeyDown(e));
        
        // 初始渲染地形缓存
        try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) {}
        
        // 初始化tooltip
        this.tooltip = document.getElementById('hex-tooltip');
    }
    
    handleClick(e) {
        // AI回合禁止操作
        if (this.isAIThinking) return;
        
        const rect = this.canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left - this.cameraX) / this.cameraScale;
        const y = (e.clientY - rect.top - this.cameraY) / this.cameraScale;
        
        const coords = Utils.pixelToAxial(x, y, CONFIG.HEX_RADIUS);
        const tile = this.map.getTile(coords.q, coords.r);
        
        if (!tile) return;

        // 编辑器：输出坐标 或 拦截点击
        const gridCol = coords.q + Math.floor(coords.r / 2);
        if (window.editor && window.editor._active) {
            if (window.editor.onHexClick(tile, gridCol, coords.r)) return;
        } else {
            console.log(
                '%c▣ hex%c col:' + gridCol + ' row:' + coords.r + '  q:' + coords.q + ' r:' + coords.r +
                (tile.isCity ? ' 🏙 ' + tile.cityType + ' owner:' + tile.owner : '') +
                (tile.units.length ? ' ⚔ ' + tile.units.length + ' units' : ''),
                'color:#aaa', 'color:#fff'
            );
        }
        
        // 当前玩家是AI时禁止操作
        if (this.aiPlayers[this.currentPlayerIndex]) return;
        
        // 智能判断点击意图
        const isMovable = this.movableTiles && this.movableTiles.some(t => t.q === tile.q && t.r === tile.r);
        const isAttackable = this.attackableTiles && this.attackableTiles.some(t => t.q === tile.q && t.r === tile.r);
        
        if (isAttackable && tile.units && tile.units.length > 0) {
            // 点击可攻击的敌方单位
            this.handleAttack(tile);
        } else if (isMovable) {
            // 点击可移动的格子
            this.handleMove(tile);
        } else if (tile.units && tile.units.length > 0 && tile.units[0].owner !== this.currentPlayerIndex) {
            // 点击敌方单位：显示威胁云图
            this.showThreatRange(tile);
        } else {
            // 选择新格子
            this.selectTile(tile);
        }
    }
    
    // 检查是否在攻击范围内
    isWithinAttackRange(fromTile, toTile, unit) {
        const distance = Utils.hexDistance(fromTile.q, fromTile.r, toTile.q, toTile.r);
        const baseRange = unit.stats.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        return distance <= range;
    }
    
    // 获取单位的攻击范围内的所有格子
    getAttackRangeTiles(tile, unit) {
        const baseRange = unit.stats.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats.minRange || 1;
        // 榴弹炮在雾天（射程上限为1，但最小射程为2）无法攻击任何目标
        if (minRange > range) return [];
        const tiles = [];
        
        for (const t of this.map.tiles) {
            const distance = Utils.hexDistance(tile.q, tile.r, t.q, t.r);
            if (distance >= minRange && distance <= range) {
                tiles.push(t);
            }
        }
        
        return tiles;
    }
    
    // 获取单位可移动的格子（仅显示相邻的、一次移动能到达的格子）
    getMovableTiles(tile, unit) {
        if (!unit || unit.movementLeft === 0) return [];
        
        const tiles = [];
        
        // 只检查相邻格子
        const neighbors = this.map.getNeighborTiles(tile.q, tile.r);
        
        for (const neighbor of neighbors) {
            // 检查是否可通行
            if (!this.map.isPassable(neighbor, unit)) continue;
            
            // 计算移动代价
            const moveCost = this.map.getTerrainMovementCost(neighbor, unit);
            
            // 检查是否有足够的移动力
            if (moveCost <= unit.movementLeft) {
                tiles.push(neighbor);
            }
        }
        
        return tiles;
    }
    
    // 获取可攻击的格子（有敌方单位的格子）
    getAttackableTiles(tile, unit) {
        // 检查是否有足够的移动力攻击（火炮、榴弹炮和轰炸机需要2点，其他单位需要1点）
        const attackCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER' || unit.type === 'LIGHT_ARTILLERY' || unit.type === 'HOWITZER' || unit.type === 'BATTLESHIP') ? 2 : 1;
        if (unit.movementLeft < attackCost) {
            return []; // 移动力不足，无法攻击
        }
        
        const allInRange = this.getAttackRangeTiles(tile, unit);
        const currentPlayer = this.getCurrentPlayer();
        const isRanged = (unit.stats.range || 1) > 1;
        
        // 只返回有敌方单位的格子（隐匿特种兵对远程单位不可见）
        return allInRange.filter(t => {
            if (!t.units || t.units.length === 0) return false;
            if (t.units[0].owner === currentPlayer.id) return false;
            // 远程单位不能将隐匿特种兵作为目标
            if (isRanged) {
                const enemyUnits = t.units.filter(u => u.owner !== currentPlayer.id);
                const allHiddenCommandos = enemyUnits.length > 0 && enemyUnits.every(u => u.type === 'COMMANDO' && u._isHidden);
                if (allHiddenCommandos) return false;
            }
            return true;
        });
    }
    
    handleMouseMove(e) {
        if (this._isDragging) {
            this.cameraX = this._dragStartCameraX + (e.clientX - this._dragStartMouseX);
            this.cameraY = this._dragStartCameraY + (e.clientY - this._dragStartMouseY);
            return;
        }
        
        const rect = this.canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left - this.cameraX) / this.cameraScale;
        const y = (e.clientY - rect.top - this.cameraY) / this.cameraScale;
        
        const coords = Utils.pixelToAxial(x, y, CONFIG.HEX_RADIUS);
        const tile = this.map.getTile(coords.q, coords.r);
        
        if (!tile) {
            this.hideTooltip();
            return;
        }
        
        // 优先显示城市/基地信息
        if (tile.isCity || tile.isBase) {
            this.showTooltip(e.clientX, e.clientY, tile);
        } else if (this.selectedTile && this.selectedTile.units && this.selectedTile.units.length > 0) {
            // 如果有选中单位，显示该格子的地形加成预览
            const selectedUnit = this.selectedTile.units[this.selectedUnitIndex];
            if (selectedUnit.owner === this.currentPlayerIndex) {
                this.showTerrainDefensePreview(e.clientX, e.clientY, tile, selectedUnit);
            } else {
                this.hideTooltip();
            }
        } else {
            this.hideTooltip();
        }
    }
    
    handleMouseDown(e) {
        if (e.button === 1 || (e.button === 2) || (e.button === 0 && e.shiftKey)) {
            e.preventDefault();
            this._isDragging = true;
            this._dragStartMouseX = e.clientX;
            this._dragStartMouseY = e.clientY;
            this._dragStartCameraX = this.cameraX;
            this._dragStartCameraY = this.cameraY;
            this.canvas.style.cursor = 'grabbing';
        }
    }
    
    handleMouseUp(e) {
        if (this._isDragging) {
            this._isDragging = false;
            this.canvas.style.cursor = 'crosshair';
            try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) {}
        }
    }
    
    handleWheel(e) {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const worldX = (mouseX - this.cameraX) / this.cameraScale;
        const worldY = (mouseY - this.cameraY) / this.cameraScale;
        const delta = e.deltaY > 0 ? -0.1 : 0.1;
        const newScale = Math.max(0.5, Math.min(2.0, this.cameraScale + delta));
        if (newScale !== this.cameraScale) {
            this.cameraX = mouseX - worldX * newScale;
            this.cameraY = mouseY - worldY * newScale;
            this.cameraScale = newScale;
            try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) {}
        }
    }
    
    handleKeyDown(e) {
        // 编辑器快捷键
        if (window.editor && window.editor._active && window.editor.onKey(e)) {
            e.preventDefault();
            return;
        }
        const panSpeed = 40;
        switch (e.key) {
            case 'ArrowUp': case 'w': case 'W': this.cameraY += panSpeed; break;
            case 'ArrowDown': case 's': case 'S': this.cameraY -= panSpeed; break;
            case 'ArrowLeft': case 'a': case 'A': this.cameraX += panSpeed; break;
            case 'ArrowRight': case 'd': case 'D': this.cameraX -= panSpeed; break;
            case '+': case '=':
                this.cameraScale = Math.min(2.0, this.cameraScale + 0.1);
                break;
            case '-': case '_':
                this.cameraScale = Math.max(0.5, this.cameraScale - 0.1);
                break;
            case '0':
                this.cameraScale = 1.0; this.cameraX = 50; this.cameraY = 50;
                break;
            default: return;
        }
        e.preventDefault();
        try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) {}
    }
    
    showTooltip(x, y, tile) {
        const currentPlayer = this.getCurrentPlayer();
        const isOwned = tile.owner === currentPlayer.id;
        
        let cityName = '🏛️ 普通城镇';
        let income = tile.isBase ? CONFIG.CITIES.BASE_INCOME : CONFIG.CITIES.CITY_INCOME;
        let specialTag = '';
        
        let cType = tile.cityType || 'normal';
        if (tile.isBase) {
            cityName = '🏰 总部基地';
            income = CONFIG.CITIES.BASE_INCOME;
            specialTag = '<span style="color:#ffcc00; font-size:10px; margin-left:6px;">[核心]</span>';
        } else {
            if (cType === 'metropolis') { cityName = '★ 大都市'; specialTag = '<span style="color:#ff4d4d; font-size:10px; margin-left:6px;">[大量收入]</span>'; }
            else if (cType === 'missile') { cityName = '★ 导弹基地'; specialTag = '<span style="color:#ff4d4d; font-size:10px; margin-left:6px;">[回合伤害]</span>'; }
            else if (cType === 'supply') { cityName = '★ 补给中心'; specialTag = '<span style="color:#33cc33; font-size:10px; margin-left:6px;">[回合治疗]</span>'; }
            else if (cType === 'airport') { cityName = '✈️ 航空枢纽'; specialTag = '<span style="color:#4aa3ff; font-size:10px; margin-left:6px;">[空军]</span>'; }
            else if (cType === 'industrial') { cityName = '🏭 工业城'; specialTag = '<span style="color:#cccccc; font-size:10px; margin-left:6px;">[装甲]</span>'; }
            else { cityName = '🏛️ 普通城镇'; }

            if (CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[cType] && CONFIG.CITY_CONFIG[cType].income) {
                income = CONFIG.CITY_CONFIG[cType].income;
            }
        }
        
        let content = `<div class="tooltip-row">`;
        content += `<span class="tooltip-label">${cityName}${specialTag}</span>`;
        content += `</div>`;
        
        content += `<div class="tooltip-row">`;
        content += `<span class="tooltip-label">💰 回合收入</span>`;
        content += `<span class="tooltip-value">+${income}</span>`;
        content += `</div>`;
        
        if (isOwned) {
            
            if (tile.isBase) {
                content += `<div class="tooltip-row">`;
                content += `<span class="tooltip-label">⚙️ 工业</span>`;
                content += `<span class="tooltip-value">+${CONFIG.CITIES.BASE_INDUSTRY}</span>`;
                content += `</div>`;
            }
            
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">🎖️ 招募</span>`;
            content += `<span class="tooltip-value">可用</span>`;
            content += `</div>`;
        } else {
            const ownerName = tile.owner === 0 ? '玩家1' : tile.owner === 1 ? '玩家2' : '中立';
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">所属</span>`;
            content += `<span class="tooltip-value">${ownerName}</span>`;
            content += `</div>`;
        }
        
        this.tooltip.querySelector('.tooltip-content').innerHTML = content;
        this.tooltip.style.left = x + 15 + 'px';
        this.tooltip.style.top = y + 15 + 'px';
        this.tooltip.classList.add('visible');
    }
    
    hideTooltip() {
        this.tooltip.classList.remove('visible');
    }
    
    // 显示地形防御加成预览
    showTerrainDefensePreview(x, y, tile, unit) {
        // 计算基础防御和地形加成后的防御
        const baseDefense = unit.stats.defense;
        const baseAttack = unit.stats.attack;
        let defenseBonus = 0;
        let attackBonus = 0;
        let terrainName = '平原';
        
        if (tile.isBase) {
            defenseBonus = 1.2;
            terrainName = '基地';
        } else if (tile.terrain === 'mountain') {
            defenseBonus = 0.8;
            terrainName = '山地';
        } else if (tile.terrain === 'forest') {
            defenseBonus = 0.3;
            terrainName = '森林';
            // 步兵在森林获得攻击加成
            if (unit.type === 'INFANTRY') {
                attackBonus = 0.3;
            }
        } else if (tile.isCity) {
            defenseBonus = 0.4;
            terrainName = '城市';
        } else if (tile.terrain === 'land') {
            // 坦克在平原获得攻击加成
            if (unit.type === 'TANK') {
                attackBonus = 0.2;
            }
        }
        
        const effectiveDefense = baseDefense * (1 + defenseBonus);
        const effectiveAttack = baseAttack * (1 + attackBonus);
        const defenseBonusPercent = Math.round(defenseBonus * 100);
        const attackBonusPercent = Math.round(attackBonus * 100);
        
        let content = `<div class="tooltip-row">`;
        content += `<span class="tooltip-label">⛰️ ${terrainName}</span>`;
        content += `</div>`;
        
        // 显示攻击加成
        if (attackBonus > 0) {
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label" style="color:#ef4444;">⚔️ 攻击加成</span>`;
            content += `<span class="tooltip-value" style="color:#ef4444;">+${attackBonusPercent}%</span>`;
            content += `</div>`;
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">有效攻击</span>`;
            content += `<span class="tooltip-value">${baseAttack} → ${effectiveAttack.toFixed(1)}</span>`;
            content += `</div>`;
        }
        
        // 显示防御加成
        if (defenseBonus > 0) {
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label" style="color:#3b82f6;">🛡️ 防御加成</span>`;
            content += `<span class="tooltip-value" style="color:#3b82f6;">+${defenseBonusPercent}%</span>`;
            content += `</div>`;
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">有效防御</span>`;
            content += `<span class="tooltip-value">${baseDefense} → ${effectiveDefense.toFixed(1)}</span>`;
            content += `</div>`;
        } else {
            // 无防御加成时仍显示基础防御
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">防御力</span>`;
            content += `<span class="tooltip-value">${baseDefense}</span>`;
            content += `</div>`;
        }
        
        this.tooltip.querySelector('.tooltip-content').innerHTML = content;
        this.tooltip.style.left = x + 15 + 'px';
        this.tooltip.style.top = y + 15 + 'px';
        this.tooltip.classList.add('visible');
    }
    
    // 显示敌方单位的威胁范围（红色云图）
    showThreatRange(tile) {
        this.selectedTile = tile;
        this.selectedUnitIndex = 0;
        this.movableTiles = [];
        this.attackableTiles = [];
        this.threatRangeTiles = [];
        this.auraRangeTiles = [];
        
        if (tile && tile.units && tile.units.length > 0) {
            const unit = tile.units[0];
            this.threatRangeTiles = this.getAttackRangeTiles(tile, unit);
        }
        
        this.ui.updateTileInfo(tile);
        this.ui.updateUnitInfo(null);
    }
    
    selectTile(tile) {
        this.selectedTile = tile;
        this.selectedUnitIndex = 0; // 默认选择第一个单位
        
        // 清空威胁范围
        this.threatRangeTiles = [];
        this.auraRangeTiles = [];
        
        // 计算可移动和可攻击范围
        this.movableTiles = [];
        this.attackableTiles = [];
        
        if (tile && tile.units && tile.units.length > 0) {
            const unit = tile.units[this.selectedUnitIndex];
            const currentPlayer = this.getCurrentPlayer();
            
            // 只有己方单位才显示范围
            if (unit.owner === currentPlayer.id) {
                this.movableTiles = this.getMovableTiles(tile, unit);
                this.attackableTiles = this.getAttackableTiles(tile, unit);
                // 将领光环范围
                if (unit.isGeneral) {
                    this.auraRangeTiles = this.map.getTilesInRange(tile.q, tile.r, CONFIG.GENERAL.AURA_RANGE);
                }
            }
        }
        
        this.ui.update();
    }
    
    // 选择格子上的特定单位
    selectUnit(index) {
        if (this.selectedTile && this.selectedTile.units && index < this.selectedTile.units.length) {
            this.selectedUnitIndex = index;
            
            // 重新计算范围
            const unit = this.selectedTile.units[index];
            const currentPlayer = this.getCurrentPlayer();
            
            if (unit.owner === currentPlayer.id) {
                this.movableTiles = this.getMovableTiles(this.selectedTile, unit);
                this.attackableTiles = this.getAttackableTiles(this.selectedTile, unit);
                this.auraRangeTiles = unit.isGeneral
                    ? this.map.getTilesInRange(this.selectedTile.q, this.selectedTile.r, CONFIG.GENERAL.AURA_RANGE)
                    : [];
            } else {
                this.movableTiles = [];
                this.attackableTiles = [];
                this.auraRangeTiles = [];
            }
            
            this.ui.update();
        }
    }
    
    // 交换两个单位的位置
    swapUnits(index1, index2) {
        if (!this.selectedTile || !this.selectedTile.units) return;
        
        const units = this.selectedTile.units;
        if (index1 < 0 || index1 >= units.length || index2 < 0 || index2 >= units.length) return;
        
        // 只能交换同一玩家的单位
        if (units[index1].owner !== units[index2].owner) {
            this.ui.showMessage('只能调整自己的单位顺序', 'warning');
            return;
        }
        
        // 交换
        [units[index1], units[index2]] = [units[index2], units[index1]];
        this.ui.update();
    }
    
    async handleAttack(targetTile) {
        if (!this.selectedTile || !this.selectedTile.units || this.selectedTile.units.length === 0) {
            return;
        }
        
        const attacker = this.selectedTile.units[this.selectedUnitIndex];
        const defender = targetTile.units ? targetTile.units[0] : null;
        
        if (!defender) {
            this.ui.showMessage('目标位置没有单位', 'warning');
            return;
        }
        
        if (defender.owner === attacker.owner) {
            this.ui.showMessage('不能攻击自己的单位', 'warning');
            return;
        }
        
        // 检查是否在攻击范围内
        if (!this.isWithinAttackRange(this.selectedTile, targetTile, attacker)) {
            this.ui.showMessage('目标不在攻击范围内', 'warning');
            return;
        }
        
        // 计算距离（用于判断是否远程攻击）
        const attackDistance = Utils.hexDistance(this.selectedTile.q, this.selectedTile.r, targetTile.q, targetTile.r);
        
        // 显示战斗预测并要求确认
        const prediction = this.predictBattle(attacker, defender, targetTile, attackDistance);
        const confirmed = await this.ui.showBattlePrediction(prediction);
        
        if (!confirmed) {
            return;
        }

        // 设置兵模朝向攻击目标
        attacker.facingRight = targetTile.q > this.selectedTile.q;
        
        // 触发特效（视觉层）
        try {
            if (this.vfxManager) {
                const fromPos = Utils.axialToPixel(this.selectedTile.q, this.selectedTile.r, CONFIG.HEX_RADIUS);
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const startPos = { x: fromPos.x * this.cameraScale + this.cameraX, y: fromPos.y * this.cameraScale + this.cameraY };
                const endPos = { x: toPos.x * this.cameraScale + this.cameraX, y: toPos.y * this.cameraScale + this.cameraY };
                this.vfxManager.triggerAttack(startPos, endPos, attacker.type);
            }
        } catch (e) {}

        // 触发特效（视觉层）

        let travelTime = 0;
        let impactDelay = 160;
        try {
            if (this.vfxManager) {
                const fromPos = Utils.axialToPixel(this.selectedTile.q, this.selectedTile.r, CONFIG.HEX_RADIUS);
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const startPos = { x: fromPos.x * this.cameraScale + this.cameraX, y: fromPos.y * this.cameraScale + this.cameraY };
                const endPos = { x: toPos.x * this.cameraScale + this.cameraX, y: toPos.y * this.cameraScale + this.cameraY };
                const vfxInfo = this.vfxManager.triggerAttack(startPos, endPos, attacker.type) || {};
                travelTime = vfxInfo.travelTime || 0;
                impactDelay = vfxInfo.impactDelay || impactDelay;
            }
        } catch (e) {}

        // 等待弹道到达
        await new Promise(resolve => setTimeout(resolve, travelTime));

        // 触发命中爆炸 + 火花飞溅（榴弹炮：中心+6格溅射同时触发）
        try {
            if (this.vfxManager) {
                const ePos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const ex = ePos.x * this.cameraScale + this.cameraX;
                const ey = ePos.y * this.cameraScale + this.cameraY;
                this.vfxManager.addEffect(new ExplosionEffect(ex, ey, attacker.type));
                if (typeof HitSparks !== 'undefined') {
                    this.vfxManager.addEffect(new HitSparks(ex, ey));
                }
                // 榴弹炮重炮屏幕震动
                if (attacker.type === 'HOWITZER') {
                    this.vfxManager.triggerShake(12, 400);
                }
                // 榴弹炮：同时触发6格溅射爆炸VFX（与中心爆炸同步）
                if (attacker.type === 'HOWITZER' && this.map) {
                    const surrounding = this.map.getNeighbors(targetTile.q, targetTile.r);
                    for (const nb of surrounding) {
                        if (!nb || !nb.units || !nb.units.some(u => u.owner !== attacker.owner)) continue;
                        const nbPos = Utils.axialToPixel(nb.q, nb.r, CONFIG.HEX_RADIUS);
                        this.vfxManager.addEffect(new ExplosionEffect(nbPos.x * this.cameraScale + this.cameraX, nbPos.y * this.cameraScale + this.cameraY, attacker.type));
                        this.vfxManager.addEffect(new HitSparks(nbPos.x * this.cameraScale + this.cameraX, nbPos.y * this.cameraScale + this.cameraY));
                    }
                }
            }
        } catch (e) {}

        const result = this.combatSystem.executeCombat(
            attacker, defender, this.selectedTile, targetTile, attackDistance
        );

        if (!result.success) {
            this.ui.showMessage(result.message, 'error');
            this.ui.update();
            return;
        }

        // 战斗混音：压低环境音突出战斗音效
        try { if (this.sound) { this.sound.duck('combat'); clearTimeout(this._duckTimer); this._duckTimer = setTimeout(() => this.sound.duck('normal'), 1200); } } catch (e) {}

        // 氛围强度脉冲
        try { if (this.sound) this.sound.pulseCombatIntensity(0.12); } catch (e) {}

        // 先更新UI显示（剩余生命），稍后再做移除/推进以同步视觉
        this.ui.update();

        // 击杀：立即触发增强爆炸（与命中爆炸重叠，无延迟）
        if (result.result.targetDestroyed) {
            try {
                if (this.vfxManager) {
                    const ePos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                    this.vfxManager.addEffect(new ExplosionEffect(ePos.x * this.cameraScale + this.cameraX, ePos.y * this.cameraScale + this.cameraY, defender.type, true));
                }
            } catch (e) {}
        }

        await new Promise(resolve => setTimeout(resolve, impactDelay));

        // 处理战斗结果
        if (result.result.attackerDestroyed) {
            // 攻击者被消灭（死于反击）—— 防守方获得击杀士气
            const attackerPlayer = this.players[attacker.owner];
            attackerPlayer.removeUnit(attacker);
            this.selectedTile.units.splice(this.selectedUnitIndex, 1);
            // 士气：防守方击杀攻击方
            this.applyKillMorale(defender.owner, attacker);
            // 经济 Lv3：击杀返金
            this.applyKillRefund(defender.owner, attacker);
        } else {
            // 攻击者存活，消耗移动力
            const movementCost = (attacker.type === 'ARTILLERY' || attacker.type === 'BOMBER' || attacker.type === 'LIGHT_ARTILLERY' || attacker.type === 'HOWITZER' || attacker.type === 'BATTLESHIP') ? 2 : 1;
            attacker.movementLeft = Math.max(0, attacker.movementLeft - movementCost);
            // 轻型火炮打完可跑：攻击后返还1移动力（水上不返还）
            if (attacker.stats.shootAndScoot && !attacker._isOnWater) {
                attacker.movementLeft = Math.min(attacker.stats.movement, attacker.movementLeft + 1);
            }
        }

        if (result.result.targetDestroyed) {
            const defenderPlayer = this.players[defender.owner];
            defenderPlayer.removeUnit(defender);
            // 确保移除的是被击毁的目标单位（原代码直接 shift 可能移除错误的单位）
            const defIndex = targetTile.units.findIndex(u => u === defender || u.id === defender.id);
            if (defIndex > -1) {
                targetTile.units.splice(defIndex, 1);
            }
            // 士气：攻击方击杀防守方
            this.applyKillMorale(attacker.owner, defender);
            // 经济 Lv3：击杀返金
            this.applyKillRefund(attacker.owner, defender);

            // 远程攻击单位（射程>1的炮兵、轰炸机、战列舰、航母）不会进入敌军格子
            const isRangedUnit = (attacker.stats.range || 1) > 1;

            // 检查目标格子是否还有敌军
            const hasEnemyUnits = targetTile.units.length > 0 && targetTile.units[0].owner !== attacker.owner;

            // 重型坦克特性：如果击败目标后格子中还有其他敌方单位，返还1点行动力
            if (attacker.type === 'HEAVY_TANK' && !result.result.attackerDestroyed && hasEnemyUnits) {
                attacker.movementLeft = Math.min(attacker.movementLeft + 1, attacker.stats.movement);
            }

            if (!isRangedUnit && !result.result.attackerDestroyed && !hasEnemyUnits && targetTile.units.length < 3
                && this.map.isPassable(targetTile, attacker)) {
                // 非远程单位，且目标格子没有敌军，有空位，且可通过地形，移动到目标位置
                this.selectedTile.units.splice(this.selectedUnitIndex, 1);
                targetTile.units.unshift(attacker); // 添加到第一个位置
                // 只有非城市/非基地的地块才直接改变所有权；城市需通过占领进度系统
                if (!targetTile.isCity && !targetTile.isBase) {
                    targetTile.owner = attacker.owner;
                }
                this.selectedTile = targetTile;
                this.selectedUnitIndex = 0;
                this.ui.showMessage(`消灭敌人！单位前进到目标位置`, 'combat');
            } else if (!result.result.attackerDestroyed) {
                let reason = '';
                if (isRangedUnit) reason = `（${attacker.stats.name}保持在原位）`;
                else if (hasEnemyUnits) reason = '（目标格子还有敌军）';
                this.ui.showMessage(`消灭敌人！${reason}`, 'combat');
            } else {
                this.ui.showMessage(`造成 ${result.result.damage} 伤害！双方同归于尽`, 'combat');
            }
        } else {
            this.ui.showMessage(`造成 ${result.result.damage} 伤害！`, 'combat');
        }
        
        // 处理范围伤害（轰炸机）
        if (result.result.splashDamage && result.result.splashDamage.length > 0) {
            try { if (this.sound) this.sound.playSplashHit(); } catch (e) {}
            let splashMsg = '\n💥 范围伤害：';
            result.result.splashDamage.forEach(splash => {
                splashMsg += `\n- ${splash.unit.stats.name} 受到 ${splash.damage} 伤害`;
                if (splash.destroyed) {
                    splashMsg += ' (被摧毁)';
                    // 移除被摧毁的单位
                    const splashPlayer = this.players[splash.unit.owner];
                    splashPlayer.removeUnit(splash.unit);
                    const index = targetTile.units.indexOf(splash.unit);
                    if (index > -1) {
                        targetTile.units.splice(index, 1);
                    }
                    // 士气：溅射击杀
                    this.applySplashKillMorale(attacker.owner, splash.unit);
                }
            });
            this.ui.showMessage(splashMsg, 'combat');
        }

        // 处理榴弹炮6格溅射伤害（仅对每个邻格的顶层敌军造成伤害）
        if (result.result.howitzerSplash && targetTile) {
            try { if (this.sound) this.sound.playSplashHit(); } catch (e) {}
            let splashHits = 0;
            const surroundingTiles = this.map.getNeighbors(targetTile.q, targetTile.r);
            for (const neighbor of surroundingTiles) {
                if (!neighbor || !neighbor.units || neighbor.units.length === 0) continue;
                const topUnit = neighbor.units[0];
                if (topUnit.owner === attacker.owner) continue;
                if (topUnit.type === 'COMMANDO' && topUnit._isHidden) continue;
                const dmg = this.calculateHowitzerSplashDamage(attacker, topUnit, neighbor);
                topUnit.currentHealth -= dmg;
                splashHits++;
                if (topUnit.currentHealth <= 0) {
                    const splashPlayer = this.players[topUnit.owner];
                    splashPlayer.removeUnit(topUnit);
                    const idx = neighbor.units.indexOf(topUnit);
                    if (idx > -1) neighbor.units.splice(idx, 1);
                    if (neighbor.units.length === 0 && !neighbor.isCity && !neighbor.isBase) {
                        neighbor.owner = null;
                    }
                    this.applySplashKillMorale(attacker.owner, topUnit);
                }
            }
            if (splashHits > 0) {
                const splashMsg = `\n💥 榴弹溅射：命中周围${splashHits}个敌军`;
                this.ui.showMessage(splashMsg, 'combat');
            }
        }
        
        // 检查胜利条件
        const victoryCheck = this.checkVictory();
        if (victoryCheck.gameOver) {
            const winnerName = this.players[victoryCheck.winner].name;
            const loserName = this.players[victoryCheck.loser].name;
            this.showVictoryScreen(winnerName, loserName);
            return; // 停止后续操作
        }
        
        // 清除选择和范围
        this.selectedTile = null;
        this.movableTiles = [];
        this.attackableTiles = [];
        this.ui.update();
    }
    
    handleMove(targetTile) {
        if (!this.selectedTile || !this.selectedTile.units || this.selectedTile.units.length === 0) {
            return;
        }
        
        const unit = this.selectedTile.units[this.selectedUnitIndex];
        
        if (!this.map.isPassable(targetTile, unit)) {
            this.ui.showMessage('该单位无法进入此地形或格子已满', 'warning');
            return;
        }
        
        const distance = Utils.hexDistance(
            this.selectedTile.q, this.selectedTile.r,
            targetTile.q, targetTile.r
        );
        
        let movementCost = this.map.getTerrainMovementCost(targetTile, unit);
        
        // 陆军运输：从陆地进入水域消耗全部剩余行动力
        if (unit._canEnterWater && targetTile.terrain === CONFIG.TERRAIN.WATER && this.selectedTile.terrain !== CONFIG.TERRAIN.WATER) {
            movementCost = unit.movementLeft;
        }
        // 陆军运输：水域内移动也消耗全部剩余行动力
        if (unit._canEnterWater && targetTile.terrain === CONFIG.TERRAIN.WATER && this.selectedTile.terrain === CONFIG.TERRAIN.WATER) {
            movementCost = unit.movementLeft;
        }
        
        if (movementCost > unit.movementLeft) {
            this.ui.showMessage(`移动力不足（需要${movementCost}点，剩余${unit.movementLeft}点）`, 'warning');
            return;
        }
        
        // 执行移动
        this.selectedTile.units.splice(this.selectedUnitIndex, 1);
        targetTile.units.push(unit);
        unit.movementLeft -= movementCost;
        
        // 更新水上状态（空军飞行不算"在水上"，不用于豁免天气移速惩罚）
        unit._isOnWater = targetTile.terrain === CONFIG.TERRAIN.WATER && !['FIGHTER', 'BOMBER'].includes(unit.type);
        
        // 移动音效
        try { if (this.sound) this.sound._moveSound(unit.type); } catch (e) {}
        
        // 设置兵模朝向
        unit.facingRight = targetTile.q > this.selectedTile.q;
        
        // 普通地块可以直接占领
        if (!targetTile.isCity && !targetTile.isBase) {
            targetTile.owner = unit.owner;
        }
        
        // 移动后选择目标格子
        this.selectedTile = targetTile;
        this.selectedUnitIndex = targetTile.units.length - 1;
        
        this.movableTiles = this.getMovableTiles(targetTile, unit);
        this.attackableTiles = this.getAttackableTiles(targetTile, unit);
        
        this.ui.update();
    }
    
    recruitUnit(type, cityTile = null) {
        const player = this.getCurrentPlayer();
        let tile = cityTile || this.selectedTile;
        
        if (!tile) return false;
        
        // 港口招募海军：海军单位放置在港口相邻水域格
        const isNavalUnit = ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(type);
        if (isNavalUnit && tile.cityType === 'port') {
            const waterNeighbors = this.map.getNeighborTiles(tile.q, tile.r)
                .filter(n => n.terrain === CONFIG.TERRAIN.WATER && this.map.isPassable(n, { type: type, owner: player.id }));
            if (waterNeighbors.length === 0) {
                if (!cityTile) this.ui.showMessage('港口周围没有可用的水域格', 'warning');
                return false;
            }
            tile = waterNeighbors[0];
        }
        
        // 检查基地所有权
        if (cityTile && cityTile.isBase && cityTile.baseOwner !== player.id) {
            return false;
        }
        if (tile.isBase && tile.baseOwner !== player.id) {
            if (!cityTile) {
                this.ui.showMessage('这不是你的基地，无法招募', 'warning');
            }
            return false;
        }
        
        // 检查城市所有权
        if (tile.isCity && tile.owner !== player.id) {
            if (!cityTile) {
                this.ui.showMessage('城市被敌方占领，无法招募单位', 'warning');
            }
            return false;
        }
        
        // 检查城市/基地上是否有敌方单位
        if (tile.units && tile.units.length > 0 && tile.units[0].owner !== player.id) {
            if (!cityTile) {
                this.ui.showMessage('该位置有敌方单位，无法招募', 'warning');
            }
            return false;
        }
        
        // 检查世界事件招募封锁
        if (player._recruitBlockList && player._recruitBlockTurns > 0 && player._recruitBlockList.includes(type)) {
            if (!cityTile) {
                this.ui.showMessage(`受国际武器禁运限制，${player._recruitBlockTurns}回合内不可招募该单位`, 'warning');
            }
            return false;
        }
        
        if (player.recruitUnit(type, tile)) {
            try { if (this.sound) this.sound.playRecruit(type); } catch (e) {}
            if (!cityTile) { // 只有玩家操作时才显示消息
                this.ui.showMessage(`招募了 ${CONFIG.UNIT_TYPES[type].name}`, 'recruit');
            }
            this.ui.update();
            return true;
        } else {
            if (!cityTile) {
                this.ui.showMessage('金钱不足', 'error');
            }
            return false;
        }
    }
    
    getCurrentPlayer() {
        return this.players[this.currentPlayerIndex];
    }
    
    // --- 士气系统辅助方法 ---

    // 根据单位类型返回士气事件key
    getMoraleKillKey(unitType) {
        const map = {
            'INFANTRY': 'KILL_INFANTRY',
            'TANK': 'KILL_TANK',
            'HEAVY_TANK': 'KILL_HEAVY_TANK',
            'ARTILLERY': 'KILL_ARTILLERY',
            'LIGHT_ARTILLERY': 'KILL_LIGHT_ARTILLERY',
            'FIGHTER': 'KILL_FIGHTER',
            'BOMBER': 'KILL_BOMBER',
            'COMMANDO': 'KILL_COMMANDO',
            'HOWITZER': 'KILL_HOWITZER',
            'SUPPLY_TRUCK': 'KILL_SUPPLY_TRUCK',
            'GENERAL': 'KILL_GENERAL',
            'DESTROYER': 'KILL_DESTROYER',
            'CRUISER': 'KILL_CRUISER',
            'BATTLESHIP': 'KILL_BATTLESHIP',
            'CARRIER': 'KILL_CARRIER'
        };
        return map[unitType] || 'KILL_INFANTRY';
    }

    getMoraleLossKey(unitType) {
        const map = {
            'INFANTRY': 'LOSE_INFANTRY',
            'TANK': 'LOSE_TANK',
            'HEAVY_TANK': 'LOSE_HEAVY_TANK',
            'ARTILLERY': 'LOSE_ARTILLERY',
            'LIGHT_ARTILLERY': 'LOSE_LIGHT_ARTILLERY',
            'FIGHTER': 'LOSE_FIGHTER',
            'BOMBER': 'LOSE_BOMBER',
            'COMMANDO': 'LOSE_COMMANDO',
            'HOWITZER': 'LOSE_HOWITZER',
            'SUPPLY_TRUCK': 'LOSE_SUPPLY_TRUCK',
            'GENERAL': 'LOSE_GENERAL',
            'DESTROYER': 'LOSE_DESTROYER',
            'CRUISER': 'LOSE_CRUISER',
            'BATTLESHIP': 'LOSE_BATTLESHIP',
            'CARRIER': 'LOSE_CARRIER'
        };
        return map[unitType] || 'LOSE_INFANTRY';
    }

    // 击杀事件：killerPlayerID 的玩家击杀 victimUnitType 类型单位
    applyKillMorale(killerPlayerId, victimUnit) {
        const killer = this.players[killerPlayerId];
        const victim = this.players[victimUnit.owner];
        if (!killer || !victim) return;

        this._totalKills[killerPlayerId]++;
        this._totalLosses[victimUnit.owner]++;

        const killKey = this.getMoraleKillKey(victimUnit.isGeneral ? 'GENERAL' : victimUnit.type);
        const lossKey = this.getMoraleLossKey(victimUnit.isGeneral ? 'GENERAL' : victimUnit.type);
        let killVal = CONFIG.MORALE.EVENTS[killKey] || 8;
        const lossVal = CONFIG.MORALE.EVENTS[lossKey] || -6;

        // 演说 Lv1：击杀士气 +30%
        killVal = Math.round(killVal * (1 + killer.getSpeechMoraleKillBonus()));

        // 演说 Lv2：敌方负面士气变化 +30%
        const enemyAmp = killer.getSpeechEnemyMoraleAmp();
        const actualLossVal = enemyAmp > 0 ? Math.round(lossVal * (1 + enemyAmp)) : lossVal;

        killer.changeMorale(killVal);
        try { if (this.sound) this.sound.pulseCombatIntensity(0.08); } catch (e) {}
        killer.unitsKilledThisTurn++;
        killer.killedThisTurn = true;
        if (victimUnit.isGeneral) {
            killer.killedGeneralThisTurn = true;
        }

        victim.changeMorale(actualLossVal);
        if (victimUnit.isGeneral) {
            victim.lostGeneralThisTurn = true;
            // 触发复仇
            victim.triggerVengeance();
        }
    }

    // 经济 Lv3：击杀返金
    applyKillRefund(killerPlayerId, victimUnit) {
        const killer = this.players[killerPlayerId];
        if (!killer) return;
        const refundRate = killer.getKillRefundRate();
        if (refundRate <= 0) return;
        const refund = Math.round(CONFIG.UNIT_TYPES[victimUnit.type].cost * refundRate);
        killer.money += refund;
    }

    // 榴弹炮溅射伤害计算：针对每个溅射目标独立计算（40%×对目标伤害，而非40%×对中心伤害）
    calculateHowitzerSplashDamage(attacker, splashTarget, splashTile) {
        const hpPct = Math.max(0, attacker.currentHealth / attacker.stats.health);
        const attackerEfficiency = Math.sqrt(hpPct);
        const vetBonus = (attacker.getVeterancyMultiplier && attacker.getVeterancyMultiplier(true)) || 1;
        const moraleAtk = attacker.moraleAtkMod || 0;
        const talentAtk = attacker._talentAtkBonus || 0;
        const supplyAtkMod = attacker._supplyAtkMod || 0;
        const weatherAtkMod = attacker._weatherAtkMod || 0;
        let effectiveAtk = attacker.stats.attack * vetBonus * attackerEfficiency
            * (1 + moraleAtk) * (1 + talentAtk) * (1 + supplyAtkMod) * (1 + weatherAtkMod);

        const targetHpPct = Math.max(0, splashTarget.currentHealth / splashTarget.stats.health);
        const targetEfficiency = Math.sqrt(targetHpPct);
        const targetVetBonus = (splashTarget.getVeterancyMultiplier && splashTarget.getVeterancyMultiplier(false)) || 1;
        let terrainDef = 0;
        if (splashTile) {
            if (splashTile.isBase || splashTile.cityType === CONFIG.CITY_TYPES.BASE) terrainDef = 1.2;
            else if (splashTile.cityType === CONFIG.CITY_TYPES.METROPOLIS) terrainDef = 1.5;
            else if (splashTile.terrain === 'mountain') terrainDef = 0.8;
            else if (splashTile.terrain === 'forest') terrainDef = 0.3;
            else if (splashTile.isCity) terrainDef = 0.4;
        }
        const moraleDef = splashTarget.moraleDefMod || 0;
        const talentDef = splashTarget._talentDefBonus || 0;
        const supplyDefMod = splashTarget._supplyDefMod || 0;
        const weatherDefMod = splashTarget._weatherDefMod || 0;
        let effectiveDef = splashTarget.stats.defense * targetVetBonus * targetEfficiency
            * (1 + terrainDef) * (1 + moraleDef) * (1 + talentDef) * (1 + supplyDefMod) * (1 + weatherDefMod);

        const targetDamage = Math.max(1, Math.round(effectiveAtk - effectiveDef * 0.5));
        return Math.max(1, Math.round(targetDamage * 0.40));
    }

    // 溅射击杀（轰炸机范围伤害）— 击杀方+损失方都需处理
    applySplashKillMorale(killerPlayerId, splashUnit) {
        const killer = this.players[killerPlayerId];
        const victim = this.players[splashUnit.owner];
        if (!killer) return;
        this._totalKills[killerPlayerId]++;
        this._totalLosses[splashUnit.owner]++;
        const killKey = this.getMoraleKillKey(splashUnit.isGeneral ? 'GENERAL' : splashUnit.type);
        let killVal = CONFIG.MORALE.EVENTS[killKey] || 8;
        // 演说 Lv1：击杀士气 +30%
        killVal = Math.round(killVal * (1 + killer.getSpeechMoraleKillBonus()));
        killer.changeMorale(killVal);
        killer.unitsKilledThisTurn++;
        // 损失方士气惩罚
        if (victim) {
            const lossKey = this.getMoraleLossKey(splashUnit.isGeneral ? 'GENERAL' : splashUnit.type);
            let lossVal = CONFIG.MORALE.EVENTS[lossKey] || -6;
            const enemyAmp = killer.getSpeechEnemyMoraleAmp();
            if (enemyAmp > 0) lossVal = Math.round(lossVal * (1 + enemyAmp));
            victim.changeMorale(lossVal);
        }
    }

    // 占领城市/基地士气（区分敌城 vs 中立城）
    applyCaptureMorale(capturerId, loserId, isBase) {
        const capturer = this.players[capturerId];
        const loser = this.players[loserId];
        if (!capturer) return;

        let val;
        if (isBase) {
            val = CONFIG.MORALE.EVENTS.CAPTURE_BASE;
        } else if (loserId !== null && loserId !== undefined) {
            val = CONFIG.MORALE.EVENTS.CAPTURE_ENEMY_CITY;
        } else {
            val = CONFIG.MORALE.EVENTS.CAPTURE_NEUTRAL_CITY;
        }
        capturer.changeMorale(val);
        try { if (this.sound) this.sound.playMoraleUp(); } catch (e) {}
        capturer.capturedThisTurn = true;
        if (loser) {
            let lossVal = isBase ? CONFIG.MORALE.EVENTS.LOSE_BASE : CONFIG.MORALE.EVENTS.LOSE_CITY;
        // 演说 Lv2：敌方负面士气变化 +30%
            const enemyAmp = capturer.getSpeechEnemyMoraleAmp();
            if (enemyAmp > 0) lossVal = Math.round(lossVal * (1 + enemyAmp));
            loser.changeMorale(lossVal);
            try { if (this.sound) this.sound.playMoraleDown(); } catch (e) {}
            loser.lostCityThisTurn = true;
        }
    }

    endTurn() {
        // AI回合时禁止手动结束回合
        if (this.isAIThinking) return;
        
        // 清除选择和范围显示
        this.selectedTile = null;
        this.movableTiles = [];
        this.attackableTiles = [];
        
        // 当前玩家回合结束：处理士气衰减和被动事件
        const currentPlayer = this.getCurrentPlayer();
        const otherPlayer = this.players[1 - this.currentPlayerIndex];
        currentPlayer.processTurnEndMorale(otherPlayer, this.map);
        
        // 切换到下一个玩家
        this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
        try { if (this.sound) this.sound.playTurnStart(); } catch (e) {}
        
        // 如果回到第一个玩家，回合数+1
        if (this.currentPlayerIndex === 0) {
            this.turnNumber++;
            // 记录战争简史（双方都行动完一回合后）
            this.recordTurnHistory();
            // 随机天气切换
            this.updateWeather();
            // 国际声望：分发援助 + 触发随机事件
            this.checkAndProcessWorldEvents();
            // 递减事件效果计时器
            this._tickEventEffects();
        }
        
        // 处理新玩家的占领进度（在对方回合结束后计算）
        this.processCaptureProgress(this.currentPlayerIndex);

        // 处理特种兵隐匿状态切换（行动阶段开始时）
        this.processCommandoStealth(this.currentPlayerIndex);
        
        // 收集回合收入
        const player = this.getCurrentPlayer();

        // 还款（在收入结算前扣除）
        const loanRepay = player.repayLoan();

        let income = player.collectIncome(this.map);
        
        // 世界事件：本回合收入归零
        if (player._incomeBlocked) {
            player._incomeBlocked = false;
            player.money -= income.total;  // 扣除已入账的收入（collectIncome已加到money上）
            income = { ...income, total: 0, city: 0, terrain: 0, moraleBonus: 0, talentBonus: 0, cityTypeDetails: {}, terrainCount: 0, blockedByEvent: true };
        }
        // 世界事件：本回合收入倍率
        if (player._incomeMult) {
            const mult = player._incomeMult;
            player._incomeMult = 1;
            const extra = Math.round(income.total * (mult - 1));
            if (extra !== 0) {
                player.money += extra;
                income = { ...income, total: income.total + extra, incomeMultiplied: true, incomeMult: mult };
            }
        }
        try { if (this.sound) this.sound.playIncomeCollect(); } catch (e) {}
        
        // 处理补给状态（计算每个单位到最近己方城市的距离）
        const supplyResult = player.processSupply(this.map);
        if (supplyResult && supplyResult.killedUnits && supplyResult.killedUnits.length > 0) {
            for (const { unit, tile } of supplyResult.killedUnits) {
                this.applyKillMorale(1 - this.currentPlayerIndex, unit);
                if (tile) {
                    tile.units = tile.units.filter(u => u !== unit);
                    if (tile.units.length === 0 && !tile.isCity && !tile.isBase) {
                        tile.owner = null;
                    }
                }
                player.removeUnit(unit);
            }
        }
        
        // 处理战略设施效果
        const strategicEffects = this.processStrategicFacilities(player);
        
        // 处理补给车范围回复
        const truckHealMessages = this.processSupplyTruckHealing(player);
        if (truckHealMessages.length > 0) {
            strategicEffects.push(...truckHealMessages);
        }
        
        // 显示详细收入信息
        const myAid = this._pendingAidResults && this._pendingAidResults[this.currentPlayerIndex];
        const aidAmount = (myAid && myAid.amount) || 0;
        let incomeMsg = `${player.name} 的回合！\n`;
        if (income.blockedByEvent) {
            incomeMsg += `⚠️ 本回合收入被国际事件冻结\n`;
            if (aidAmount > 0) incomeMsg += `🌍 国际援助不受影响: +${aidAmount}金\n`;
        } else {
            incomeMsg += `总收入: ${income.total + aidAmount}金`;
            if (income.incomeMultiplied) {
                incomeMsg += ` (含事件倍率 ×${income.incomeMult.toFixed(2)})`;
            }
            if (aidAmount > 0) incomeMsg += ` (含国际援助 +${aidAmount})`;
            incomeMsg += `\n`;

        // 按城市类型细分收入
        if (income.cityTypeDetails) {
            const typeNameMap = {
                'base': '🏰 总部基地',
                'metropolis': '★ 大都市',
                'missile': '★ 导弹基地',
                'supply': '★ 补给中心',
                'industrial': '🏭 工业城',
                'airport': '✈️ 航空枢纽',
                'normal': '🏛️ 普通城镇'
            };
            for (const [typeKey, detail] of Object.entries(income.cityTypeDetails)) {
                const label = typeNameMap[typeKey] || typeKey;
                incomeMsg += `${label} x${detail.count}: ${detail.income}金\n`;
            }
        }

        if (income.terrainCount > 0) {
            incomeMsg += `地形 x${income.terrainCount}: ${income.terrain}金\n`;
        }
        
        // 士气收入修正
        if (income.moraleBonus !== 0) {
            incomeMsg += `士气影响: ${income.moraleBonus > 0 ? '+' : ''}${income.moraleBonus}金\n`;
        }
        // 天赋收入修正
            if (income.talentBonus && income.talentBonus !== 0) {
                incomeMsg += `经济天赋: +${income.talentBonus}金\n`;
            }
            // 事件收入Buff
            if (income.eventIncomeBuff && income.eventIncomeBuff !== 0) {
                incomeMsg += `国际事件加成: +${income.eventIncomeBuff}金\n`;
            }

        // 国际援助
            if (myAid && myAid.amount > 0) {
                if (myAid.diffBonus > 0) {
                    incomeMsg += `🌍 国际援助: +${myAid.amount}金 (基线${myAid.baseline} + 领先${myAid.diffBonus})\n`;
                } else {
                    incomeMsg += `🌍 国际援助: +${myAid.amount}金 (基线)\n`;
                }
            }
        } // end else (!blockedByEvent)

        // 贷款还款
        if (loanRepay) {
            incomeMsg += `战争债券还款: -${loanRepay.paid}金 (剩余${loanRepay.remainingTurns}回合)\n`;
        }

        // 去除末尾换行
        incomeMsg = incomeMsg.replace(/\n$/, '');
        
        // 拼接战略中心生效提示
        if (strategicEffects && strategicEffects.length > 0) {
            incomeMsg += '\n\n' + strategicEffects.join('\n');
            console.log(`[战略设施] ${player.name}: ${strategicEffects.join(', ')}`);
        }
        
        this.ui.showMessage(incomeMsg, strategicEffects.length > 0 ? 'success' : 'income');
        this.ui.update();

        // 如果当前玩家被世界事件封锁行动（裁军协议），自动跳过其回合
        if (player._worldEventBlocked) {
            player._worldEventBlocked = false;
            if (this.ui) this.ui.showMessage(`⚠️ ${player.name} 被裁军协议约束，本回合无法行动`, 'warning');
            // 自动结束回合
            setTimeout(() => {
                if (!this.gameOver && !this.isPaused) this.endTurn();
            }, this.spectatorMode ? 300 : 600);
            return;
        }
        
        // 检查是否轮到AI
        const currentAI = this.aiPlayers[this.currentPlayerIndex];
        if (currentAI) {
            // 下一个玩家是AI，执行AI回合
            this.executeAITurn();
        }
        // 如果下一个玩家是人类，什么都不做，等待玩家操作
    }
    
    // 随机天气系统：每回合有概率切换天气
    updateWeather() {
        this.weatherTurnsLeft--;
        if (this.weatherTurnsLeft > 0) return;
        
        // 加权随机选择天气（包括当前天气，允许延续晴天）
        const earlyGame = this.turnNumber <= 6;
        const types = CONFIG.WEATHER.TYPES;
        const candidates = Object.entries(types); // 不排除当前天气
        let weights = candidates.map(([key]) => {
            if (earlyGame && key !== 'clear') return 1;
            return types[key].weight;
        });
        if (earlyGame) {
            const clearIdx = candidates.findIndex(([key]) => key === 'clear');
            if (clearIdx >= 0) weights[clearIdx] = 60;
        }
        const totalWeight = weights.reduce((sum, w) => sum + w, 0);
        let roll = Math.random() * totalWeight;
        let selected = this.currentWeather;
        for (let i = 0; i < candidates.length; i++) {
            roll -= weights[i];
            if (roll <= 0) { selected = candidates[i][0]; break; }
        }
        
        const changed = selected !== this.currentWeather;
        this.currentWeather = selected;
        this.weatherTurnsLeft = Utils.randomInt(CONFIG.WEATHER.MIN_DURATION, CONFIG.WEATHER.MAX_DURATION);
        
        if (changed) {
            const info = types[selected];
            const msg = `天象转变: ${info.icon} ${info.name}`;
            console.log(`[天气] ${msg}`);
            // 记录战争简史事件
            this._warEvents.push({ turn: this.turnNumber, text: `${info.name}来临`, type: 'weather', side: 'neutral' });
            // 军事风格弹窗提示
            if (this.ui) {
                this.ui.showWeatherPopup(selected, this.weatherTurnsLeft);
            }
            // 天气音效切换
            try { if (this.sound) this.sound.setWeatherAmbience(selected); } catch (e) {}
            // 天气视觉特效
            if (this.weatherVFX) this.weatherVFX.setWeather(selected);
        }
        
        // 将天气效果应用到双方所有单位
        this.applyWeatherToAll();
    }
    
    applyWeatherToAll() {
        const info = CONFIG.WEATHER.TYPES[this.currentWeather];
        if (!info) return;
        for (const player of this.players) {
            if (!player.units) continue;
            for (const unit of player.units) {
                unit._weatherAtkMod = info.atkMod;
                unit._weatherDefMod = info.defMod;
                const isAir = ['FIGHTER', 'BOMBER'].includes(unit.type);
                const isNaval = ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type);
                const exemptMove = ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER'].includes(unit.type);
                unit._weatherMoveMod = isAir ? info.airMoveMod : (isNaval || unit._isOnWater || exemptMove) ? 0 : info.groundMoveMod;
                unit._weatherRangeCap = info.rangeCap;
                unit.movementLeft = unit.stats.movement + (unit._talentMoveBonus || 0) + (unit._weatherMoveMod || 0);
                if (unit.movementLeft < 0) unit.movementLeft = 0;
            }
        }
    }
    
    // 处理战略设施效果
    processStrategicFacilities(player) {
        let messages = [];
        if (!player || !player.units) return messages;

        const myCities = this.map.tiles.filter(t => t.isCity && t.owner === player.id);
        // 战略设施要求"未被敌军占领"（类似城市收入被敌军阻断的逻辑）
        const missileCities = myCities.filter(t => t.cityType === 'missile' && (!t.units || t.units.length === 0 || t.units[0].owner === player.id));
        const supplyCenters = myCities.filter(t => t.cityType === 'supply' && (!t.units || t.units.length === 0 || t.units[0].owner === player.id));
        const hasMissile = missileCities.length > 0;
        const hasSupply = supplyCenters.length > 0;

        // ==== 战略设施：导弹基地 ====
        if (hasMissile) {
            try { if (this.sound) { this.sound.playMissileStrike(); this.sound.pulseCombatIntensity(0.35); } } catch (e) {}
            let hits = 0;
            let totalDmg = 0;
            let kills = 0;

            // 获取导弹基地位置用于全图特效
            const missileCity = missileCities[0];
            let pulsePos = null;
            if (missileCity) {
                const p = Utils.axialToPixel(missileCity.q, missileCity.r, CONFIG.HEX_RADIUS);
                pulsePos = { x: p.x * this.cameraScale + this.cameraX, y: p.y * this.cameraScale + this.cameraY };
            }

            for (let other of this.players) {
                if (other.id === player.id) continue;
                const killedUnits = [];
                for (let unit of other.units) {
                    if (unit.type && unit.currentHealth > 0) {
                        // 隐匿特种兵免疫导弹基地伤害
                        if (unit.type === 'COMMANDO' && unit._isHidden) continue;
                        let dmg = CONFIG.STRATEGIC_CENTER.MISSILE_DAMAGE * missileCities.length;
                        let beforeHp = unit.currentHealth;
                        unit.currentHealth -= dmg;
                        let actualHpLost = beforeHp - unit.currentHealth;
                        totalDmg += actualHpLost;

                        // 浮动伤害数字
                        if (this.vfxManager && typeof FloatingTextEffect !== 'undefined') {
                            try {
                                const unitTile = this.map.getTileAt(unit);
                                if (unitTile) {
                                    const pos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                                    this.vfxManager.addEffect(new FloatingTextEffect(
                                        pos.x * this.cameraScale + this.cameraX, pos.y * this.cameraScale + this.cameraY - 8,
                                        `-${dmg}`, '#ef4444', 1500, 15
                                    ));
                                }
                            } catch (e) {}
                        }

                        // 标记被击杀的单位
                        if (unit.currentHealth <= 0) {
                            killedUnits.push(unit);
                            kills++;
                        }
                        hits++;
                    }
                }

                // 移除被导弹击杀的单位
                for (const dead of killedUnits) {
                    const deadTile = this.map.getTileAt(dead);
                    // 击杀/阵亡计入双方士气
                    this.applyKillMorale(player.id, dead);
                    if (deadTile) {
                        deadTile.units = deadTile.units.filter(u => u !== dead);
                        // 格子无单位且非城市/基地时重置所有权
                        if (deadTile.units.length === 0 && !deadTile.isCity && !deadTile.isBase) {
                            deadTile.owner = null;
                        }
                    }
                    other.removeUnit(dead);
                }
            }

            // 全图特效：扩散光圈 + 屏幕闪光 + 震动
            if (hits > 0 && this.vfxManager) {
                try {
                    if (pulsePos && typeof StrategicCenterPulseEffect !== 'undefined') {
                        this.vfxManager.addEffect(new StrategicCenterPulseEffect(
                            pulsePos.x, pulsePos.y, 'rgb(239, 68, 68)', 2200, 1200
                        ));
                    }
                    if (typeof ScreenFlashEffect !== 'undefined') {
                        this.vfxManager.addEffect(new ScreenFlashEffect('rgb(239, 68, 68)', 500));
                    }
                    this.vfxManager.triggerShake(16, 500);
                } catch (e) {}
            }

            if (hits > 0 && (player.id === this.currentPlayerIndex || this.spectatorMode)) {
                messages.push(kills > 0 ? `🚀导弹基地：对其余阵营造成伤害，击杀 ${kills} 单位` : '🚀导弹基地：对其余阵营造成伤害');
                console.log(`[战略设施-导弹] ${player.name} 对 ${hits} 个敌方单位造成导弹打击，总伤害 ${totalDmg}，击杀 ${kills}`);
            }
        }

        // ==== 战略设施：补给中心 ====
        if (hasSupply) {
            try { if (this.sound) this.sound.playSupplyHeal(); } catch (e) {}
            try { if (this.sound) this.sound.pulseCombatIntensity(0.05); } catch (e) {}
            let heals = 0;
            let totalHealed = 0;

            // 获取补给中心位置
            const supplyCity = supplyCenters[0];
            let pulsePos = null;
            if (supplyCity) {
                const p = Utils.axialToPixel(supplyCity.q, supplyCity.r, CONFIG.HEX_RADIUS);
                pulsePos = { x: p.x * this.cameraScale + this.cameraX, y: p.y * this.cameraScale + this.cameraY };
            }

            for (let unit of player.units) {
                if (unit.type) {
                    let maxHp = CONFIG.UNIT_TYPES[unit.type].health;
                    if (unit.currentHealth < maxHp) {
                        let heal = CONFIG.STRATEGIC_CENTER.SUPPLY_HEAL * supplyCenters.length;
                        let beforeHp = unit.currentHealth;
                        unit.currentHealth = Math.min(maxHp, unit.currentHealth + heal);
                        let actualHealed = unit.currentHealth - beforeHp;

                        // 浮动治疗数字
                        if (this.vfxManager && typeof FloatingTextEffect !== 'undefined') {
                            try {
                                const unitTile = this.map.getTileAt(unit);
                                if (unitTile) {
                                    const pos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                                    this.vfxManager.addEffect(new FloatingTextEffect(
                                        pos.x * this.cameraScale + this.cameraX, pos.y * this.cameraScale + this.cameraY - 8,
                                        `+${heal}`, '#22c55e', 1500, 15
                                    ));
                                }
                            } catch (e) {}
                        }
                        totalHealed += actualHealed;
                        heals++;
                    }
                }
            }

            // 全图特效：绿色扩散光圈 + 闪光 + 轻微震动
            if (heals > 0 && this.vfxManager) {
                try {
                    if (pulsePos && typeof StrategicCenterPulseEffect !== 'undefined') {
                        this.vfxManager.addEffect(new StrategicCenterPulseEffect(
                            pulsePos.x, pulsePos.y, 'rgb(34, 197, 94)', 1800, 900
                        ));
                    }
                    if (typeof ScreenFlashEffect !== 'undefined') {
                        this.vfxManager.addEffect(new ScreenFlashEffect('rgb(34, 197, 94)', 400));
                    }
                    this.vfxManager.triggerShake(6, 300);
                } catch (e) {}
            }

            if (heals > 0 && (player.id === this.currentPlayerIndex || this.spectatorMode)) {
                 messages.push('✚补给中心：我方单位集体维护');
                 console.log(`[战略设施-补给] ${player.name} 治疗了 ${heals} 个己方单位，总治疗 ${totalHealed}`);
            }
        }

        // ==== 战略设施：大都市（经济中心）— 纯收入，也有视觉提示 ====
        const hasMetropolis = myCities.some(t => t.cityType === 'metropolis');
        if (hasMetropolis && (player.id === this.currentPlayerIndex || this.spectatorMode)) {
            const metroCity = myCities.find(t => t.cityType === 'metropolis');
            if (metroCity && this.vfxManager && typeof StrategicCenterPulseEffect !== 'undefined') {
                try {
                    const p = Utils.axialToPixel(metroCity.q, metroCity.r, CONFIG.HEX_RADIUS);
                    this.vfxManager.addEffect(new StrategicCenterPulseEffect(
                        p.x * this.cameraScale + this.cameraX, p.y * this.cameraScale + this.cameraY,
                        'rgb(250, 204, 21)', 1600, 700
                    ));
                } catch (e) {}
            }
            console.log(`[战略设施-大都市] ${player.name} 获得大都市经济加成`);
        }
        
        return messages;
    }

    // 处理补给车范围回复（叠加：每辆补给车独立回复范围内所有友方单位）
    processSupplyTruckHealing(player) {
        let messages = [];
        if (!player || !player.units) return messages;

        const supplyTrucks = player.units.filter(u => u.type === 'SUPPLY_TRUCK' && u.currentHealth > 0);
        if (supplyTrucks.length === 0) return messages;

        let heals = 0;
        let totalHealed = 0;
        const healAmount = CONFIG.STRATEGIC_CENTER.SUPPLY_TRUCK_HEAL || 6;
        // 记录已治疗的单位，用于叠加（每辆补给车独立）
        const healedUnits = new Map();

        for (const truck of supplyTrucks) {
            const truckTile = this.map.getTileAt(truck);
            if (!truckTile) continue;

            // 获取补给车所在格 + 相邻6格
            const affectedTiles = [truckTile];
            const neighbors = this.map.getNeighbors(truckTile.q, truckTile.r);
            for (const neighbor of neighbors) {
                if (neighbor) affectedTiles.push(neighbor);
            }

            for (const tile of affectedTiles) {
                if (!tile.units) continue;
                for (const unit of tile.units) {
                    if (unit.owner !== player.id) continue;
                    if (unit.currentHealth <= 0) continue;
                    const maxHp = CONFIG.UNIT_TYPES[unit.type] ? CONFIG.UNIT_TYPES[unit.type].health : unit.stats.health;
                    if (unit.currentHealth >= maxHp) continue;

                    let beforeHp = unit.currentHealth;
                    unit.currentHealth = Math.min(maxHp, unit.currentHealth + healAmount);
                    let actualHealed = unit.currentHealth - beforeHp;
                    if (actualHealed > 0) {
                        totalHealed += actualHealed;
                        heals++;
                        // 浮动治疗数字
                        if (this.vfxManager && typeof FloatingTextEffect !== 'undefined') {
                            try {
                                const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
                                this.vfxManager.addEffect(new FloatingTextEffect(
                                    pos.x * this.cameraScale + this.cameraX, pos.y * this.cameraScale + this.cameraY - 8,
                                    `+${healAmount}`, '#22c55e', 1500, 15
                                ));
                            } catch (e) {}
                        }
                    }
                }
            }
        }

        if (heals > 0) {
            try { if (this.sound) this.sound.playSupplyHeal(); } catch (e) {}
            try { if (this.sound) this.sound.pulseCombatIntensity(0.03); } catch (e) {}
            if (player.id === this.currentPlayerIndex || this.spectatorMode) {
                messages.push(`✚补给车：${supplyTrucks.length}辆，治疗 ${heals} 次，总回复 ${totalHealed}HP`);
                console.log(`[补给车] ${player.name} ${supplyTrucks.length}辆补给车治疗了 ${heals} 次，总回复 ${totalHealed}HP`);
            }
        }

        return messages;
    }

    // ==================== 国际声望与随机事件系统 ====================

    // 每回合开始时：分发国际援助 + 触发随机事件
    checkAndProcessWorldEvents() {
        const cfg = CONFIG.RANDOM_EVENTS;
        const turn = this.turnNumber;

        // 1) 国际援助分发（每回合自动，与事件无关）
        const aidResults = this.processInternationalAid();
        this._pendingAidResults = aidResults;

        // 2) 国际声望自然衰减
        for (const p of this.players) {
            const abs = Math.abs(p.worldSupport);
            if (abs > CONFIG.INTERNATIONAL_SUPPORT.DECAY_THRESHOLD) {
                const decayDir = p.worldSupport > 0 ? -1 : 1;
                p.changeWorldSupport(decayDir * CONFIG.INTERNATIONAL_SUPPORT.DECAY_RATE);
            }
            // 声望影响战斗力
            p.applyWorldSupportToUnits();
        }

        // 3) 事件冷却递减（双边和单边独立）
        if (this.worldEventCooldownBilateral > 0) this.worldEventCooldownBilateral--;
        if (this.worldEventCooldownUnilateral > 0) this.worldEventCooldownUnilateral--;
        
        if (turn < cfg.START_TURN) return;

        // 4) 实力比（双边和单边事件共用）
        const powerRatios = this._calcPowerRatios();

        // 5) 双边事件检查
        let eventTriggered = false;
        if (this.worldEventCooldownBilateral <= 0 && Math.random() < (cfg.BILATERAL_CHANCE || cfg.CHANCE)) {
            const event = this.selectWorldEvent('bilateral');
            if (event) {
                console.log(`[世界事件] 🌐 双边事件触发: ${event.title} (类型: ${event.type || 'bilateral'})`);
                this._launchWorldEvent(event, 'bilateral', null, powerRatios);
                this.worldEventCooldownBilateral = cfg.BILATERAL_COOLDOWN || cfg.COOLDOWN_MIN;
                eventTriggered = true;
            }
        }

        // 6) 单边事件（制裁/援助）——概率与声望差距、实力失衡双挂钩
        // 实力越悬殊、声望差距越大，国际社会越有动力采取单边行动
        const supportGap = Math.abs(this.players[0].worldSupport - this.players[1].worldSupport);
        const powerImbalance = Math.abs(powerRatios[0] - powerRatios[1]);
        const unilateralChance = Math.min(
            (cfg.UNILATERAL_BASE_CHANCE || 0.12) + supportGap * (cfg.UNILATERAL_GAP_FACTOR || 0.005) + powerImbalance * (cfg.UNILATERAL_POWER_FACTOR || 0.18),
            (cfg.UNILATERAL_MAX_CHANCE || 0.75)
        );
        if (this.worldEventCooldownUnilateral <= 0 && Math.random() < unilateralChance) {
            const event = this.selectWorldEvent('unilateral');
            if (event) {
                const eventType = event.type || 'aid';
                let targetPlayer = null;
                // 制裁：优势方 + 声望低 → 得分最高
                // 得分 = 实力比 × (1 + 负面声望强度)
                if (eventType === 'sanction') {
                    const scores = this.players.map((p, i) => {
                        const supportPenalty = Math.max(0, -p.worldSupport) / 50;
                        return powerRatios[i] * (1 + supportPenalty);
                    });
                    targetPlayer = scores[0] >= scores[1] ? 0 : 1;
                // 援助：劣势方 + 声望高 → 得分最高
                // 得分 = 弱势程度 × (1 + 正面声望强度)
                } else if (eventType === 'aid') {
                    const scores = this.players.map((p, i) => {
                        const weakness = 1 / Math.max(powerRatios[i], 0.3);
                        const supportBonus = Math.max(0, p.worldSupport) / 50;
                        return weakness * (1 + supportBonus);
                    });
                    targetPlayer = scores[0] >= scores[1] ? 0 : 1;
                }
                console.log(`[世界事件] 🔔 单边事件触发: ${event.title} | 类型:${eventType} | 目标:${this.players[targetPlayer].name} | 概率:${(unilateralChance*100).toFixed(1)}%`);
                this._launchWorldEvent(event, eventType, targetPlayer, powerRatios);
                this.worldEventCooldownUnilateral = cfg.UNILATERAL_COOLDOWN || cfg.COOLDOWN_MIN;
                eventTriggered = true;
            }
        }
    }

    // 启动世界事件（共用逻辑）
    _launchWorldEvent(event, eventType, targetPlayer, powerRatios) {
        this.pendingWorldEvent = { event, choices: [null, null], targetPlayer, eventType };

        // AI玩家自动选择
        if (eventType === 'sanction' || eventType === 'aid') {
            if (this.aiPlayers[targetPlayer]) {
                this.pendingWorldEvent.choices[targetPlayer] = this.getAIWorldEventChoice(targetPlayer, event);
            }
        } else {
            for (let i = 0; i < 2; i++) {
                if (this.aiPlayers[i]) {
                    this.pendingWorldEvent.choices[i] = this.getAIWorldEventChoice(i, event);
                }
            }
        }

        // 双方都是AI：立即结算
        if (this.spectatorMode) {
            console.log(`[世界事件] ⚡ 观战模式，立即结算事件: ${event.title}`);
            this.resolveWorldEvent();
        }
    }

    // 从事件池中选择一个事件（基于实力对比的加权抽取）
    // filterType: 'bilateral' | 'unilateral' | null (全部)
    selectWorldEvent(filterType) {
        const pool = CONFIG.RANDOM_EVENTS.POOL;
        const candidates = [];

        // 计算双方实力比（用于制裁/援助类事件的权重调整）
        const powerRatios = this._calcPowerRatios();

        for (const event of pool) {
            // 类型过滤
            if (filterType === 'bilateral') {
                if (event.type === 'sanction' || event.type === 'aid') continue;
            } else if (filterType === 'unilateral') {
                if (event.type !== 'sanction' && event.type !== 'aid') continue;
            }
            let baseWeight = 1.0;

            // 条件事件：检查触发条件
            if (event.type === 'conditional') {
                let anyTriggered = false;
                for (const player of this.players) {
                    if (event.trigger.call(this, player, this)) {
                        anyTriggered = true;
                        break;
                    }
                }
                if (!anyTriggered) continue;
            }

            // 制裁/援助事件池权重：局势越符合"应该制裁/援助"的条件，越可能从池中抽到对应类型
            if (event.type === 'sanction') {
                const maxRatio = Math.max(powerRatios[0], powerRatios[1]);
                // 存在低声望方时制裁讨论更可能发生
                const minSupport = Math.min(this.players[0].worldSupport, this.players[1].worldSupport);
                const supportFactor = minSupport < -30 ? 1 + Math.abs(minSupport) / 120 : 0.5;
                baseWeight = Math.min(maxRatio * 2.5 * supportFactor, 5.0);
            } else if (event.type === 'aid') {
                const minRatio = Math.min(powerRatios[0], powerRatios[1]);
                // 存在高声望方时援助讨论更可能发生
                const maxSupport = Math.max(this.players[0].worldSupport, this.players[1].worldSupport);
                const supportFactor = maxSupport > 30 ? 1 + maxSupport / 120 : 0.5;
                baseWeight = Math.min((1 / Math.max(minRatio, 0.25)) * 0.8 * supportFactor, 5.0);
            }

            // 加权多次插入（模拟概率加权）
            const copies = Math.max(1, Math.round(baseWeight * 2));
            for (let i = 0; i < copies; i++) {
                candidates.push(event);
            }
        }

        if (candidates.length === 0) return null;
        return candidates[Math.floor(Math.random() * candidates.length)];
    }

    // 计算双方实力比（多维归一化），用于事件加权抽取
    _calcPowerRatios() {
        const scores = [];
        for (const p of this.players) {
            const military = p.units.reduce((s, u) => s + (u.stats?.cost || 150) * (u.currentHealth / (u.stats?.health || 10)), 0);
            const income = p.calculateEstimatedIncome ? p.calculateEstimatedIncome(this.map).total : 0;
            // 归一化到可比量级
            const sMil  = military / 60;
            const sEco  = income / 18;
            const sMor  = ((p.morale || 0) + 200) / 3.2;
            const sGold = (p.money || 0) / 50;
            const sSup  = ((p.worldSupport || 0) + 100) / 2.5;
            scores.push(sMil * 0.35 + sEco * 0.25 + sMor * 0.20 + sGold * 0.10 + sSup * 0.10);
        }
        const avg = (scores[0] + scores[1]) / 2 || 1;
        return scores.map(s => s / avg);
    }

    // AI选择事件选项（委托给AI系统）
    getAIWorldEventChoice(playerId, event) {
        // 如果AI系统有专门的事件选择方法，使用它
        if (this.aiPlayers[playerId] && typeof this.aiPlayers[playerId].makeWorldEventChoice === 'function') {
            return this.aiPlayers[playerId].makeWorldEventChoice(event, this.players[playerId], this.players[1 - playerId]);
        }
        // 后备：基础AI简单的随机权重选择
        const options = event.options;
        const personalityKey = this.assignedPersonalities ? this.assignedPersonalities[playerId] : 'ECONOMY_EMPIRE';
        const persona = CONFIG.AI_PERSONALITIES[personalityKey];
        const bias = persona ? (persona.worldEventBias || 0.4) : 0.4;

        let bestIdx = 0;
        let bestScore = -Infinity;
        for (let i = 0; i < options.length; i++) {
            const opt = options[i];
            let score = bias * (opt.effects.support || 0);
            score += (1 - bias) * (opt.effects.morale || 0);
            score += (opt.effects.goldMod || 0) * 0.01;
            score += (opt.effects.enemyMorale || 0) * 0.5;
            if (opt.effects.risk) {
                const expectedLoss = (opt.effects.risk.support || 0) * (opt.effects.risk.chance || 0);
                score -= Math.abs(expectedLoss) * bias * 0.8;
            }
            if (score > bestScore) { bestScore = score; bestIdx = i; }
        }
        return bestIdx;
    }

    // 结算世界事件
    resolveWorldEvent() {
        const pending = this.pendingWorldEvent;
        if (!pending) return;

        const { event, choices, targetPlayer, eventType } = pending;
        const effects = [];
        const isUnilateral = eventType === 'sanction' || eventType === 'aid';

        // 对每个玩家应用选择效果
        for (let i = 0; i < 2; i++) {
            // 单方事件：只处理目标玩家
            if (isUnilateral && i !== targetPlayer) continue;

            const choiceIdx = choices[i];
            if (choiceIdx == null) continue;
            const option = event.options[choiceIdx];
            if (!option) continue;
            const player = this.players[i];
            const eff = option.effects;

            // 声望变化
            if (eff.support) {
                player.changeWorldSupport(eff.support);
                effects.push(`${player.name}: ${eff.support > 0 ? '+' : ''}${eff.support} 国际声望 (${option.label})`);
            }
            // 士气变化
            if (eff.morale) {
                player.changeMorale(eff.morale);
            }
            // 敌方士气变化
            if (eff.enemyMorale) {
                this.players[1 - i].changeMorale(eff.enemyMorale);
            }
            // 金钱变化
            if (eff.goldMod) {
                player.money = Math.max(0, player.money + eff.goldMod);
                effects.push(`${player.name}: ${eff.goldMod > 0 ? '+' : ''}${eff.goldMod}金`);
            }
            // 行动封锁（裁军协议接受方本回合不得行动）
            if (eff.blockActions) {
                player._worldEventBlocked = true;
                effects.push(`${player.name}: 本回合禁止一切行动`);
            }
            // 本回合收入归零（裁军新逻辑：可行动但无收入）
            if (eff.incomeZero) {
                player._incomeBlocked = true;
                effects.push(`${player.name}: 本回合收入归零`);
            }
            // 本回合收入倍率
            if (eff.incomeMult) {
                player._incomeMult = (player._incomeMult || 1) * eff.incomeMult;
                effects.push(`${player.name}: 本回合收入 ×${eff.incomeMult.toFixed(2)}`);
            }
            // 免费单位
            if (eff.freeUnit) {
                const baseTile = this.map.tiles.find(t => t.isBase && t.owner === player.id);
                if (baseTile && (!baseTile.units || baseTile.units.length < 3)) {
                    const unit = new Unit(eff.freeUnit, player.id);
                    if (!baseTile.units) baseTile.units = [];
                    baseTile.units.push(unit);
                    player.units.push(unit);
                    player.applyTalentToUnit(unit);
                    effects.push(`${player.name}: 获得1个免费${eff.freeUnit}`);
                }
            }
            // 持续治疗加成（人道协议等）
            if (eff.healRate && eff.healTurns) {
                player._eventHealRate = (player._eventHealRate || 0) + eff.healRate;
                player._eventHealTurns = Math.max(player._eventHealTurns || 0, eff.healTurns);
                effects.push(`${player.name}: 伤员恢复率+${Math.round(eff.healRate * 100)}% (${eff.healTurns}回合)`);
            }
            // 敌方天赋折扣（科技合作）
            if (eff.enemyTalentDiscount) {
                const enemy = this.players[1 - i];
                enemy._eventTalentDiscount = (enemy._eventTalentDiscount || 0) + eff.enemyTalentDiscount;
                effects.push(`${enemy.name}: 下次天赋升级费用-${Math.round(eff.enemyTalentDiscount * 100)}%`);
            }
            // 全局治疗
            if (eff.healAll) {
                const cap = eff.healAll >= 99 ? Infinity : eff.healAll;
                for (const u of player.units) {
                    if (cap === Infinity) {
                        u.currentHealth = u.stats.health;
                    } else {
                        u.currentHealth = Math.min(u.stats.health, u.currentHealth + cap);
                    }
                }
                const label = eff.healAll >= 99 ? '完全恢复' : `恢复${eff.healAll}HP`;
                effects.push(`${player.name}: 所有单位${label}`);
            }
            // 敌方声望变化（制裁拒绝→敌获同情）
            if (eff.enemySupport) {
                this.players[1 - i].changeWorldSupport(eff.enemySupport);
                effects.push(`${this.players[1 - i].name}: +${eff.enemySupport} 声望 (国际同情)`);
            }
            // 赔款转移给敌方
            if (eff.enemyGold) {
                this.players[1 - i].money += eff.enemyGold;
                effects.push(`${this.players[1 - i].name}: +${eff.enemyGold}金 (赔款收入)`);
            }
            // 敌方获赠单位
            if (eff.enemyFreeUnit) {
                const enemy = this.players[1 - i];
                const baseTile = this.map.tiles.find(t => t.isBase && t.owner === enemy.id);
                if (baseTile && (!baseTile.units || baseTile.units.length < 3)) {
                    const unit = new Unit(eff.enemyFreeUnit, enemy.id);
                    if (!baseTile.units) baseTile.units = [];
                    baseTile.units.push(unit);
                    enemy.units.push(unit);
                    enemy.applyTalentToUnit(unit);
                    effects.push(`${enemy.name}: 获得1个免费${eff.enemyFreeUnit} (国际军援)`);
                }
            }
            // 地面单位移动减益
            if (eff.moveDebuff && eff.moveDebuffTurns) {
                for (const u of player.units) {
                    if (u.stats.type !== 'AIR') {
                        u._eventMoveDebuff = (u._eventMoveDebuff || 0) + eff.moveDebuff;
                        u._eventMoveDebuffTurns = eff.moveDebuffTurns;
                    }
                }
                effects.push(`${player.name}: 地面单位 -${eff.moveDebuff} 移动 (${eff.moveDebuffTurns}回合)`);
            }
            // 招募封锁
            if (eff.recruitBlock && eff.recruitBlockTurns) {
                player._recruitBlockList = eff.recruitBlock;
                player._recruitBlockTurns = eff.recruitBlockTurns;
                effects.push(`${player.name}: ${eff.recruitBlockTurns}回合不可招募 ${eff.recruitBlock.join('/')}`);
            }
            // 收入Buff
            if (eff.incomeBuff && eff.incomeBuffTurns) {
                player._incomeBuff = (player._incomeBuff || 0) + eff.incomeBuff;
                player._incomeBuffTurns = Math.max(player._incomeBuffTurns || 0, eff.incomeBuffTurns);
                effects.push(`${player.name}: 收入 +${Math.round(eff.incomeBuff * 100)}% (${eff.incomeBuffTurns}回合)`);
            }

            // 风险检查
            if (eff.risk && Math.random() < eff.risk.chance) {
                if (eff.risk.support) {
                    player.changeWorldSupport(eff.risk.support);
                    effects.push(`${player.name}: 事件恶化 ${eff.risk.support > 0 ? '+' : ''}${eff.risk.support} 声望`);
                }
                if (eff.risk.morale) {
                    player.changeMorale(eff.risk.morale);
                }
                if (eff.risk.unitLoss && player.units.length > 0) {
                    const nonGeneralUnits = player.units.filter(u => !u.isGeneral);
                    if (nonGeneralUnits.length > 0) {
                        const victim = nonGeneralUnits[Math.floor(Math.random() * nonGeneralUnits.length)];
                        const tile = this.map.getTileAt(victim);
                        if (tile) {
                            tile.units = tile.units.filter(u => u !== victim);
                        }
                        player.removeUnit(victim);
                        effects.push(`${player.name}: 损失1个${victim.type}单位`);
                    }
                }
            }
        }

        // 组合效果（仅双边事件）
        if (!isUnilateral && event.combos) {
            const key = `${event.options[choices[0]]?.key}_${event.options[choices[1]]?.key}`;
            const combo = event.combos[key];
            if (combo) {
                if (combo.support) {
                    for (let i = 0; i < 2; i++) {
                        this.players[i].changeWorldSupport(combo.support);
                    }
                }
                if (combo.desc) {
                    effects.push(`📋 ${combo.desc}`);
                }
                if (combo.unitCostMod) {
                    this._eventUnitCostMod = combo.unitCostMod;
                    this._eventCostModTurns = combo.costModTurns || 1;
                    // 同步到双方玩家，使 getUnitCost 可感知
                    for (const p of this.players) {
                        p._eventUnitCostMod = combo.unitCostMod;
                    }
                    effects.push(`⚠️ 全球通胀：招募费用 ${combo.unitCostMod > 0 ? '+' : ''}${Math.round(combo.unitCostMod * 100)}% (${combo.costModTurns}回合)`);
                }
                if (combo.morale) {
                    for (let i = 0; i < 2; i++) {
                        this.players[i].changeMorale(combo.morale);
                    }
                }
            }
        }

        // 拒绝方被单独惩罚（仅双边事件）
        if (!isUnilateral && event.rejectWhileOtherAccepts) {
            const refuseKeys = ['reject', 'refuse', 'deny', 'print', 'might', 'hoard'];
            const acceptKeys = ['accept', 'sign', 'stabilize', 'peace', 'admit', 'share'];
            for (let i = 0; i < 2; i++) {
                const myKey = event.options[choices[i]]?.key;
                const otherKey = event.options[choices[1 - i]]?.key;
                if (refuseKeys.includes(myKey) && acceptKeys.includes(otherKey)) {
                    const rejector = this.players[i];
                    // 声誉惩罚阶梯化：已有低声望 → 惩罚放大（国际社会"忍你很久了"）
                    const currentSupport = rejector.worldSupport;
                    let penaltyMultiplier = 1.0;
                    if (currentSupport < -60) penaltyMultiplier = 2.0;       // 声名狼藉
                    else if (currentSupport < -30) penaltyMultiplier = 1.6;  // 被批评
                    else if (currentSupport < 0) penaltyMultiplier = 1.3;    // 轻微负面
                    // 累计背叛加成：每多一次拒绝，惩罚+15%
                    rejector.betrayalCount = (rejector.betrayalCount || 0) + 1;
                    penaltyMultiplier += (rejector.betrayalCount - 1) * 0.15;
                    
                    const basePenalty = event.rejectWhileOtherAccepts;
                    const effectivePenalty = Math.round(basePenalty * penaltyMultiplier);
                    rejector.changeWorldSupport(effectivePenalty);
                    const betrayalNote = rejector.betrayalCount >= 3 ? ` (第${rejector.betrayalCount}次拒绝，国际社会忍无可忍)` : '';
                    effects.push(`${rejector.name}: 额外 ${effectivePenalty} 声望 (拒绝合作${betrayalNote})`);
                    // 检查是否有组合中的 rejectPenalty（也应用倍率）
                    const comboKey = `${otherKey}_${myKey}`;
                    const combo = event.combos ? event.combos[comboKey] : null;
                    if (combo && combo.rejectPenalty) {
                        const rp = combo.rejectPenalty;
                        if (rp.support) {
                            const rpSupport = Math.round(rp.support * penaltyMultiplier);
                            rejector.changeWorldSupport(rpSupport);
                        }
                        if (rp.morale) rejector.changeMorale(rp.morale);
                        if (rp.goldMod) {
                            rejector.money = Math.max(0, rejector.money + rp.goldMod);
                            effects.push(`${rejector.name}: ${rp.goldMod > 0 ? '+' : ''}${rp.goldMod}金 (违约惩罚)`);
                        }
                    }
                    // 接受方获道义制高点加成
                    if (event.acceptWhileOtherRejects) {
                        const ab = event.acceptWhileOtherRejects;
                        const acceptor = this.players[1 - i];
                        if (ab.support) acceptor.changeWorldSupport(ab.support);
                        if (ab.morale) acceptor.changeMorale(ab.morale);
                        effects.push(`${acceptor.name}: ${ab.desc || '道义制高点：获国际支持'}`);
                    }
                }
            }
        }

        // 记录战争简史
        if (isUnilateral) {
            const label = event.options[choices[targetPlayer]] ? event.options[choices[targetPlayer]].label : '?';
            this._addEvent(this.turnNumber, `🌍 ${event.title}: [${this.players[targetPlayer].name}]${label}`, 'neutral', 'world_event');
        } else {
            const label0 = event.options[choices[0]] ? event.options[choices[0]].label : '?';
            const label1 = event.options[choices[1]] ? event.options[choices[1]].label : '?';
            this._addEvent(this.turnNumber, `🌍 ${event.title}: [${this.players[0].name}]${label0} / [${this.players[1].name}]${label1}`, 'neutral', 'world_event');
        }

        // 显示结算通知
        if (this.ui) {
            const effectLines = effects.length > 0 ? '\n' + effects.join('\n') : '';
            let label0, label1;
            if (isUnilateral) {
                label0 = targetPlayer === 0 ? (event.options[choices[0]]?.label || '?') : '-';
                label1 = targetPlayer === 1 ? (event.options[choices[1]]?.label || '?') : '-';
            } else {
                label0 = event.options[choices[0]]?.label || '?';
                label1 = event.options[choices[1]]?.label || '?';
            }
            this.ui.showWorldEventResolution(event, label0, label1, effectLines);
        }

        this.pendingWorldEvent = null;
        this._eventModalShown = false;
    }

    // 人类玩家提交事件选择
    submitWorldEventChoice(playerId, choiceIdx) {
        if (!this.pendingWorldEvent) return false;
        this.pendingWorldEvent.choices[playerId] = choiceIdx;
        this._eventModalShown = false;

        const pending = this.pendingWorldEvent;
        const isUnilateral = pending.eventType === 'sanction' || pending.eventType === 'aid';

        // 单方事件：只有目标玩家的选择有效，非目标默认为已处理
        let allChosen;
        if (isUnilateral) {
            allChosen = pending.choices[pending.targetPlayer] !== null;
        } else {
            allChosen = pending.choices.every(c => c !== null);
        }

        if (allChosen) {
            this.resolveWorldEvent();
        }
        return true;
    }

    // 展示世界事件选择弹窗（给人类玩家）
    showWorldEventModal(humanPlayerId) {
        if (!this.pendingWorldEvent || !this.ui) return;
        const pending = this.pendingWorldEvent;
        const event = pending.event;

        this.ui.showWorldEventChoice(event, humanPlayerId, (choiceIdx) => {
            this.submitWorldEventChoice(humanPlayerId, choiceIdx);
        });
    }

    // 国际援助分发（反雪球核心）
    processInternationalAid() {
        const results = [];
        for (let i = 0; i < 2; i++) {
            const player = this.players[i];
            const enemy = this.players[1 - i];
            const result = player.receiveInternationalAid(enemy.worldSupport);
            results.push(result);
        }
        return results;
    }

    // 获取事件导致的招募费用倍率（用于UI和实际扣费）
    getEventUnitCostMod() {
        if (this._eventCostModTurns > 0 && this._eventUnitCostMod) {
            return this._eventUnitCostMod;
        }
        return 0;
    }

    // 每回合递减事件效果计时器
    _tickEventEffects() {
        if (this._eventCostModTurns > 0) {
            this._eventCostModTurns--;
            if (this._eventCostModTurns <= 0) {
                this._eventUnitCostMod = 0;
                for (const p of this.players) {
                    p._eventUnitCostMod = 0;
                }
            }
        }
        // 持续治疗效果计时器
        for (const p of this.players) {
            if (p._eventHealTurns > 0) {
                p._eventHealTurns--;
                if (p._eventHealTurns <= 0) {
                    p._eventHealRate = 0;
                }
            }
            // 招募封锁计时器
            if (p._recruitBlockTurns > 0) {
                p._recruitBlockTurns--;
                if (p._recruitBlockTurns <= 0) {
                    p._recruitBlockList = null;
                }
            }
            // 收入Buff计时器
            if (p._incomeBuffTurns > 0) {
                p._incomeBuffTurns--;
                if (p._incomeBuffTurns <= 0) {
                    p._incomeBuff = 0;
                }
            }
            // 移动减益计时器
            for (const u of p.units) {
                if (u._eventMoveDebuffTurns > 0) {
                    u._eventMoveDebuffTurns--;
                    if (u._eventMoveDebuffTurns <= 0) {
                        u._eventMoveDebuff = 0;
                    }
                }
            }
        }
    }

    // ==================== AI回合执行 ====================
    async executeAITurn() {
        if (this.isAIThinking || this.isPaused || this.gameOver) return;
        
        this.isAIThinking = true;
        
        // 等待一下让玩家看到提示
        await this.delay(this.autoPlaySpeed);
        
        // 检查游戏是否结束
        if (this.gameOver) {
            this.isAIThinking = false;
            return;
        }
        
        // 检查是否被世界事件封锁行动（如裁军协议）
        const player = this.getCurrentPlayer();
        if (player._worldEventBlocked) {
            console.log(`[世界事件] ${player.name} 本回合被禁止行动，跳过AI回合`);
            player._worldEventBlocked = false;
            this.isAIThinking = false;
            await this.delay(500);
            if (!this.isPaused && !this.gameOver) {
                this.endTurn();
            }
            return;
        }
        
        try {
            // 获取当前玩家的AI
            const currentAI = this.aiPlayers[this.currentPlayerIndex];
            await currentAI.executeTurn();
        } catch (error) {
            console.error('AI执行出错:', error);
        }
        
        this.isAIThinking = false;
        
        // 检查游戏是否结束
        if (this.gameOver) return;
        
        // AI回合结束，自动结束回合
        await this.delay(300);
        if (!this.isPaused && !this.gameOver) {
            this.endTurn();
        }
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    // 观战模式控制
    togglePause() {
        this.isPaused = !this.isPaused;
        console.log(this.isPaused ? '游戏已暂停' : '游戏继续');
        
        // 如果取消暂停且轮到AI，继续执行
        if (!this.isPaused && this.spectatorMode && !this.isAIThinking) {
            this.executeAITurn();
        }
    }
    
    setSpeed(speed) {
        // speed: 'very-slow' (2000ms), 'slow' (1000ms), 'normal' (500ms), 'fast' (100ms), 'instant' (10ms)
        const speeds = {
            'very-slow': 2000,
            'slow': 1000,
            'normal': 500,
            'fast': 100,
            'instant': 10
        };
        this.autoPlaySpeed = speeds[speed] || 2000;
        console.log(`AI速度设置为: ${speed} (${this.autoPlaySpeed}ms)`);
    }
    
    setAIDifficulty(playerId, difficulty) {
        if (this.aiPlayers[playerId]) {
            this.aiPlayers[playerId] = new AIPlayer(this, playerId, difficulty);
            console.log(`玩家${playerId}的AI难度设置为: ${difficulty}`);
        }
    }

    // 特种兵隐匿状态切换（行动阶段开始时）
    processCommandoStealth(playerId) {
        const player = this.players[playerId];
        if (!player || !player.units) return;
        for (const unit of player.units) {
            if (unit.type !== 'COMMANDO') continue;
            if (!unit.currentHealth || unit.currentHealth <= 0) continue;
            if (unit._flagOccupiedLastTurn) {
                // 本回合参与了占领 → 暴露
                unit._isHidden = false;
                unit._flagOccupiedLastTurn = false;
                unit._flagAttackedLastTurn = false;
            } else if (!unit._flagAttackedLastTurn) {
                // 上一回合未攻击且未占领 → 进入隐匿
                unit._isHidden = true;
                unit._flagAttackedLastTurn = false;
            } else {
                // 上一回合攻击了 → 保持暴露
                unit._isHidden = false;
                unit._flagAttackedLastTurn = false;
            }
        }
    }

    // 处理占领进度
    processCaptureProgress(playerId) {
        let gameEnded = false;
        
        const citiesToCapture = this.map.tiles.filter(t => 
            (t.isCity || t.isBase) && 
            t.units && t.units.length > 0
        );
        
        for (const tile of citiesToCapture) {
            if (gameEnded) break;
            
            // 检查是否有步兵或特种兵驻扎
            const capturers = tile.units.filter(u => (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === playerId);
            
            if (capturers.length === 0) {
                // 没有当前玩家的步兵/特种兵，不处理
                continue;
            }

            // 判断是否需要占领（基地用baseOwner，城市用owner）
            const currentOwner = tile.isBase ? tile.baseOwner : tile.owner;
            if (currentOwner === playerId) {
                // 已经是己方的，不需要占领
                continue;
            }

            // 如果有其他玩家正在占领，清零之前的进度（本回合不增加进度）
            if (tile.capturingPlayer !== null && tile.capturingPlayer !== playerId) {
                tile.captureProgress = 0;
                tile.capturingPlayer = playerId;
                continue; // 本回合只清零，不增加进度
            }

            // 设置正在占领的玩家
            if (tile.capturingPlayer === null) {
                tile.capturingPlayer = playerId;
            }

            // 战略中心（导弹/补给）占领耐久度高于普通城市
            if (tile.cityType === 'missile' || tile.cityType === 'supply') {
                tile.maxCaptureProgress = CONFIG.CAPTURE.STRATEGIC_CENTER_DURABILITY || 15;
            }

            // 增加占领进度（使用玩家占领速度倍率：步兵 Lv3 翻倍）
            const player = this.players[playerId];
            const captureMultiplier = player ? player.getCaptureSpeedMultiplier() : 1;
            const captureRate = CONFIG.CAPTURE.INFANTRY_CAPTURE_RATE * capturers.length * captureMultiplier;
            tile.captureProgress += captureRate;

            // 标记参与占领的特种兵（用于隐匿状态判定）
            for (const u of capturers) {
                if (u.type === 'COMMANDO') {
                    u._flagOccupiedLastTurn = true;
                    console.log(`[特种兵占领] 玩家${playerId} 的特种兵在 (${tile.q},${tile.r}) 产生占领进度 +${captureRate/capturers.length}，累计 ${tile.captureProgress.toFixed(0)}/${tile.maxCaptureProgress}`);
                }
            }
            
            // 检查是否占领完成
            if (tile.captureProgress >= tile.maxCaptureProgress) {
                tile.captureProgress = 0; // 重置进度
                const prevOwner = currentOwner; // 保存原所有者用于士气结算
                tile.owner = playerId;
                tile.capturingPlayer = null; // 占领完成，重置
                
                if (tile.isBase) {
                    // 占领基地，游戏结束！
                    try { if (this.sound) { this.sound.playBaseCapture(); this.sound.pulseCombatIntensity(0.3); } } catch (e) {}
                    console.log('=== 基地被占领！===');
                    console.log('占领玩家:', playerId, '原基地所有者:', tile.baseOwner);
                    
                    // 士气：占领方 +30，失去方 -40
                    this.applyCaptureMorale(playerId, prevOwner, true);
                    
                    // 直接判定胜利
                    const winnerId = playerId;
                    const loserId = tile.baseOwner;
                    const winnerName = this.players[winnerId].name;
                    const loserName = this.players[loserId].name;
                    
                    // 更新baseOwner
                    tile.baseOwner = playerId;
                    
                    // 设置游戏结束标志
                    gameEnded = true;
                    this.gameOver = true;
                    
                    this.ui.showMessage(`${winnerName} 占领了敌方基地！游戏结束！`, 'capture');
                    
                    setTimeout(() => {
                        this.showVictoryScreen(winnerName, loserName);
                    }, 500);
                    break; // 游戏结束，停止处理
                } else {
                    // 士气：占领方 +15，失去方 -20
                    try { if (this.sound) { this.sound.playCityCapture(); this.sound.pulseCombatIntensity(0.15); } } catch (e) {}
                    this.applyCaptureMorale(playerId, prevOwner, false);
                    this.ui.showMessage(`占领了一座城市！`, 'capture');
                }
            }
        }
        
        // 检查所有正在被占领的城市，如果没有步兵/特种兵了则清零进度
        const allCapturingTiles = this.map.tiles.filter(t => 
            t.capturingPlayer !== null && (t.isCity || t.isBase)
        );
        
        allCapturingTiles.forEach(tile => {
            // 检查是否还有占领玩家的步兵或特种兵
            const hasInfantry = tile.units && tile.units.some(u => 
                (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === tile.capturingPlayer
            );
            
            if (!hasInfantry) {
                // 步兵/特种兵离开，清零进度
                tile.captureProgress = 0;
                tile.capturingPlayer = null;
            }
        });
    }
    
    gameLoop(timestamp) {
        const deltaTime = Math.max(0, timestamp - (this.lastTimestamp || timestamp));
        this.lastTimestamp = timestamp;
        this.update(deltaTime);
        this.render();
        // 更新特效（在render之后也可，但用update保证状态推进）
        if (this.vfxManager) this.vfxManager.update(deltaTime);
        if (this.weatherVFX) this.weatherVFX.update(deltaTime);
        // 在下一帧继续
        requestAnimationFrame((t) => this.gameLoop(t));
    }
    
    update(deltaTime) {
        // 游戏逻辑更新 (deltaTime 单位 ms)

        // 待处理世界事件（需要人类玩家选择，且不在AI思考期间）
        if (this.pendingWorldEvent && !this._eventModalShown && !this.spectatorMode && !this.isAIThinking) {
            const humanPlayerId = this.aiPlayers[0] ? 1 : 0;
            const pending = this.pendingWorldEvent;
            const isUnilateral = pending.eventType === 'sanction' || pending.eventType === 'aid';

            // 单方事件：只检查人类是否是目标玩家
            if (isUnilateral && pending.targetPlayer !== humanPlayerId) {
                // 人类不是目标，不需要弹出，静默等待AI或直接结算
                // 单方事件中如果AI是目标且已自动选择，且人类不需选，则直接结算
                if (pending.choices[pending.targetPlayer] !== null) {
                    this.resolveWorldEvent();
                }
            } else if (pending.choices[humanPlayerId] == null) {
                this._eventModalShown = true;
                this.showWorldEventModal(humanPlayerId);
            }
            // 双边事件：人类需要选择
            else if (!isUnilateral && pending.choices[humanPlayerId] == null) {
                this._eventModalShown = true;
                this.showWorldEventModal(humanPlayerId);
            }
        }
        
        // 0) 将领光环计算：将领2格内友军获得 aura 加成
        try {
            // 重置所有单位光环状态
            for (const player of this.players) {
                for (const unit of player.units) unit.hasGeneralAura = false;
            }
            // 寻找所有将领并计算光环范围
            for (const player of this.players) {
                for (const unit of player.units) {
                    if (!unit.isGeneral) continue;
                    const genTile = this.map.getTileAt(unit);
                    if (!genTile) continue;
                    const auraTiles = this.map.getTilesInRange(genTile.q, genTile.r, CONFIG.GENERAL.AURA_RANGE);
                    for (const at of auraTiles) {
                        if (at.units) {
                            for (const ally of at.units) {
                                if (ally.owner === unit.owner && !ally.isGeneral) {
                                    ally.hasGeneralAura = true;
                                }
                            }
                        }
                    }
                }
            }
        } catch (e) {}
        
        // 1) 单位血量被动特效
        try {
            const nowMs = (typeof performance !== 'undefined') ? performance.now() : Date.now();
            for (const player of this.players) {
                for (const unit of player.units) {
                    try {
                        const hpPercent = unit.currentHealth / unit.stats.health;
                        const unitTile = this.map.getTileAt(unit);
                        if (!unitTile) continue;
                        const pos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                        const cx = pos.x * this.cameraScale + this.cameraX;
                        const cy = pos.y * this.cameraScale + this.cameraY;

                        // HP < 50%: 偶发金属火星
                        if (hpPercent < 0.5 && (!unit.nextSparkAt || nowMs >= unit.nextSparkAt)) {
                            if (this.vfxManager && typeof SparkParticle !== 'undefined') {
                                this.vfxManager.addEffect(new SparkParticle(cx, cy - 6));
                            }
                            unit.nextSparkAt = nowMs + 600 + Math.random() * 400;
                        }

                        // HP < 25%: 黑烟 + 火苗
                        if (hpPercent < 0.25) {
                            if (!unit.nextSmokeAt || nowMs >= unit.nextSmokeAt) {
                                if (this.vfxManager && typeof SmokeParticle !== 'undefined') {
                                    this.vfxManager.addEffect(new SmokeParticle(cx, cy - 10));
                                }
                                unit.nextSmokeAt = nowMs + 200;
                            }
                            // 火苗持续闪烁
                            if (!unit.nextFireAt || nowMs >= unit.nextFireAt) {
                                if (this.vfxManager && typeof FireFlicker !== 'undefined') {
                                    this.vfxManager.addEffect(new FireFlicker(cx + (Math.random() - 0.5) * 12, cy - 4));
                                }
                                unit.nextFireAt = nowMs + 300 + Math.random() * 200;
                            }
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}
    }
    
    // 初始化纸张纹理（优先加载图片，否则生成程序化羊皮纸）
    initPaperTexture() {
        this.parchmentTexture = new Image();
        this.parchmentTexture.onload = () => {
            console.log('羊皮纸纹理已加载');
            // 图片加载后立刻生成基于它的平铺图案
            this.texLoaded = true;
        };
        this.parchmentTexture.onerror = () => {
            console.log('羊皮纸图片未找到，生成程序化纸张纹理');
        this.parchmentTexture = null;
        this._paperPattern = null;
        this._noisePattern = null;
            this.texLoaded = false;
        };
        this.parchmentTexture.src = 'assets/parchment.png';
        this.texLoaded = false;
        // 始终预生成程序化纹理作为回退
        this.generateNoiseTexture();
    }

    // 生成程序化羊皮纸纹理（可见的纤维+暗斑+噪点）
    generateNoiseTexture() {
        const w = 512, h = 512;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const octx = c.getContext('2d');

        // 1. 羊皮纸基色
        octx.fillStyle = '#cebd9a';
        octx.fillRect(0, 0, w, h);

        // 2. 水平纤维纹理（模拟纸张植物纤维）
        for (let i = 0; i < 3000; i++) {
            octx.strokeStyle = `rgba(0,0,0,${Math.random() * 0.07})`;
            octx.lineWidth = Math.random() * 1.2;
            octx.beginPath();
            const y = Math.random() * h;
            octx.moveTo(0, y);
            octx.lineTo(w, y + (Math.random() - 0.5) * 40);
            octx.stroke();
        }

        // 3. 随机暗斑（茶渍/做旧感）
        for (let i = 0; i < 40; i++) {
            const cx = Math.random() * w;
            const cy = Math.random() * h;
            const r = Math.random() * 40 + 10;
            const grad = octx.createRadialGradient(cx, cy, 0, cx, cy, r);
            grad.addColorStop(0, `rgba(120,90,50,${Math.random() * 0.12})`);
            grad.addColorStop(1, 'rgba(120,90,50,0)');
            octx.fillStyle = grad;
            octx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }

        // 4. 细密噪点层（微颗粒感）
        const imageData = octx.createImageData(w, h);
        const data = imageData.data;
        for (let i = 0; i < data.length; i += 4) {
            const n = (Math.random() - 0.5) * 30;
            data[i] = Math.max(0, Math.min(255, data[i] + n));
            data[i+1] = Math.max(0, Math.min(255, data[i+1] + n));
            data[i+2] = Math.max(0, Math.min(255, data[i+2] + n));
            data[i+3] = 255;
        }
        octx.putImageData(imageData, 0, 0);

        // 5. 边缘做旧（四边加深模拟老旧纸张边缘）
        const edgeGrad = octx.createRadialGradient(w/2, h/2, w*0.35, w/2, h/2, w*0.75);
        edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
        edgeGrad.addColorStop(1, 'rgba(0,0,0,0.25)');
        octx.fillStyle = edgeGrad;
        octx.fillRect(0, 0, w, h);

        this.noiseCanvas = c;
        // 将噪声纹理以 pattern 形式缓存到 GameMap，供每格叠加使用
        try {
            const patCtx = document.createElement('canvas').getContext('2d');
            if (patCtx && patCtx.createPattern) {
                GameMap.noisePattern = this.ctx.createPattern(this.noiseCanvas, 'repeat');
                // 预渲染地形缓存（固定地形，不含动态边框/脉冲）
                try { this.map.renderTerrainCache(this.dpr, this.cameraX, this.cameraY, this.cameraScale); } catch (e) { console.warn('地形缓存生成失败', e); }
            }
        } catch (e) {}
    }

    // 边缘暗角 — 中心明亮，四角渐暗，增强战争地图沉浸感
    drawVignette(ctx) {
        ctx.save();
        const w = CONFIG.CANVAS_WIDTH;
        const h = CONFIG.CANVAS_HEIGHT;
        const cx = w / 2;
        const cy = h / 2;
        const maxR = Math.sqrt(cx * cx + cy * cy);
        const grad = ctx.createRadialGradient(cx, cy, maxR * 0.45, cx, cy, maxR * 1.05);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.6, 'rgba(0,0,0,0)');
        grad.addColorStop(0.85, 'rgba(0,0,0,0.12)');
        grad.addColorStop(1, 'rgba(0,0,0,0.35)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
    }

    // 绘制纸张纹理叠加层
    drawPaperTexture(ctx) {
        // 缓存 pattern 避免每帧 createPattern（昂贵操作）
        if (!this._paperPattern) {
            let src = null;
            if (this.parchmentTexture && this.parchmentTexture.complete && this.parchmentTexture.naturalWidth > 0) {
                src = this.parchmentTexture;
            } else if (this.noiseCanvas) {
                src = this.noiseCanvas;
            }
            if (src) {
                this._paperPattern = ctx.createPattern(src, 'repeat');
            }
        }
        if (!this._paperPattern) return;
        const pattern = this._paperPattern;

        // 第一步：羊皮纸颜色蒙版（暖化暗色背景）
        ctx.save();
        ctx.globalAlpha = 0.06;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
        ctx.restore();

        // 第二步：纹理叠加（multiply 做旧）
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
        ctx.restore();
    }

    render() {
        // 底色回到深色（VFX 对比度更好）
        this.ctx.fillStyle = '#1a1a1a';
        this.ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);

        // 屏幕震动
        let shakeX = 0, shakeY = 0;
        if (this.vfxManager && this.vfxManager.shakeAmount > 0.5) {
            const s = this.vfxManager.shakeAmount;
            shakeX = (Math.random() - 0.5) * s * 2;
            shakeY = (Math.random() - 0.5) * s * 2;
            this.ctx.save();
            this.ctx.translate(shakeX, shakeY);
        }

        // 拖拽平移：使用缓存相机位置 + canvas translate 避免逐格重绘
        let dragTx = 0, dragTy = 0;
        let drawCamX = this.cameraX;
        let drawCamY = this.cameraY;
        if (this._isDragging && this.map._terrainCache) {
            dragTx = this.cameraX - this.map._cacheCameraX;
            dragTy = this.cameraY - this.map._cacheCameraY;
            drawCamX = this.map._cacheCameraX;
            drawCamY = this.map._cacheCameraY;
            this.ctx.save();
            this.ctx.translate(dragTx, dragTy);
        }
        
        // 绘制地图（传递可攻击和可移动范围、威胁范围以及game对象）
        this.map.draw(
            this.ctx, 
            drawCamX, 
            drawCamY, 
            this.cameraScale,
            this.selectedTile, 
            this.attackableTiles || [], 
            this.movableTiles || [],
            this.threatRangeTiles || [],
            this
        );

        if (dragTx !== 0 || dragTy !== 0) {
            this.ctx.restore();
        }

        // 在所有地图与单位之上绘制短时特效
        if (this.vfxManager) {
            BaseEffect.renderScale = this.cameraScale;
            this.vfxManager.draw(this.ctx);
        }

        // 边缘暗角（vignette）— 模拟透过望远镜看地图
        this.drawVignette(this.ctx);

        // 纸张纹理叠加（做旧地图）
        this.drawPaperTexture(this.ctx);

        // 天气视觉特效（最顶层，确保粒子可见）
        if (this.weatherVFX) this.weatherVFX.render(this.ctx);

        // 恢复震动偏移
        if (shakeX !== 0 || shakeY !== 0) {
            this.ctx.restore();
        }

        // 编辑器坐标网格
        if (window.editor && window.editor._gridOverlay) {
            this._drawEditorGrid(this.ctx);
        }
    }

    _drawEditorGrid(ctx) {
        ctx.save();
        ctx.font = '9px "Courier New", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const scale = this.cameraScale;
        for (const tile of this.map.tiles) {
            const row = tile.r, col = tile.q + Math.floor(row / 2);
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            const px = pos.x * scale + this.cameraX + CONFIG.HEX_WIDTH * 0.5 * scale;
            const py = pos.y * scale + this.cameraY;
            ctx.fillStyle = tile.owner === 0 ? 'rgba(220,60,60,0.85)' : tile.owner === 1 ? 'rgba(60,60,220,0.85)' : 'rgba(160,160,160,0.85)';
            ctx.fillText(col + ',' + row, px, py);
        }
        ctx.restore();
    }
}

// ========== 天气视觉特效系统 ==========
class WeatherVFXManager {
    constructor(w, h) {
        this.width = w;
        this.height = h;
        this.current = 'clear';
        this.timer = 0;
        this._drops = [];
        this._flashAlpha = 0;
        this._fogOffset = 0;
        this._initRain();
    }

    _initRain() {
        const count = Math.min(250, Math.floor(this.width * this.height / 6000));
        this._drops = [];
        for (let i = 0; i < count; i++) {
            this._drops.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                len: 14 + Math.random() * 14,
                speed: 350 + Math.random() * 250,
                alpha: 0.20 + Math.random() * 0.25
            });
        }
    }

    setWeather(type) {
        this.current = type;
        this.timer = 0;
        this._flashAlpha = 0;
        this._fogOffset = 0;
    }

    update(deltaTime) {
        if (this.current === 'clear') return;
        const dt = deltaTime / 1000;
        this.timer += deltaTime;

        if (this.current === 'rain' || this.current === 'storm') {
            for (const d of this._drops) {
                d.y += d.speed * dt;
                d.x += -50 * dt;
                if (d.y > this.height) {
                    d.y = -10;
                    d.x = Math.random() * this.width;
                }
                if (d.x < -20) d.x = this.width + 20;
            }
        }
        if (this.current === 'storm') {
            if (this._flashAlpha > 0) {
                this._flashAlpha = Math.max(0, this._flashAlpha - dt * 3);
            } else if (Math.random() < dt * 0.25) {
                this._flashAlpha = 0.12 + Math.random() * 0.1;
            }
        }
        if (this.current === 'fog') {
            this._fogOffset += dt * 10;
        }
    }

    render(ctx) {
        if (this.current === 'clear') return;
        ctx.save();
        if (this.current === 'rain') this._renderRain(ctx);
        else if (this.current === 'storm') this._renderStorm(ctx);
        else if (this.current === 'fog') this._renderFog(ctx);
        ctx.restore();
    }

    _renderRain(ctx) {
        ctx.strokeStyle = 'rgba(180,210,255,0.45)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const d of this._drops) {
            ctx.globalAlpha = d.alpha;
            ctx.moveTo(d.x, d.y);
            ctx.lineTo(d.x - 2, d.y + d.len);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
        // 地面压暗
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(0, 0, this.width, this.height);
    }

    _renderStorm(ctx) {
        // 先画雨
        this._renderRain(ctx);
        // 闪电闪光
        if (this._flashAlpha > 0) {
            ctx.globalAlpha = this._flashAlpha;
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, this.width, this.height);
            ctx.globalAlpha = 1;
        }
        // 更重压暗
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(0, 0, this.width, this.height);
    }

    _renderFog(ctx) {
        // 基础雾层
        ctx.fillStyle = 'rgba(190,195,200,0.1)';
        ctx.fillRect(0, 0, this.width, this.height);
        // 流动雾
        ctx.globalAlpha = 0.04;
        ctx.fillStyle = '#ccc';
        for (let i = 0; i < 3; i++) {
            ctx.beginPath();
            for (let x = 0; x < this.width; x += 20) {
                const y = this.height * 0.3 + Math.sin((x + this._fogOffset + i * 100) * 0.01) * 20;
                ctx.lineTo(x, y);
            }
            ctx.lineTo(this.width, this.height);
            ctx.lineTo(0, this.height);
            ctx.closePath();
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }
}

// ══════════════════════════════════════════════════════════════
// 可视化战役编辑器（浏览器控制台使用）
// 打开 index.html 进入任意战役后，在控制台输入 editor.help()
// 点击地图即可获得坐标（需点选单位或城市），console 会输出 hex 坐标
// ══════════════════════════════════════════════════════════════
window.editor = {
    // ── 状态 ──
    _active: false,           // 编辑器是否激活
    _tool: 'pick',            // 'pick' | 'city' | 'unit' | 'terrain' | 'erase'
    _owner: 0,                // 当前所属 0=红 1=蓝 null=中立
    _cityType: 'normal',      // 当前城市类型
    _unitType: 'INFANTRY',    // 当前单位类型
    _veteran: 0,              // 老兵等级
    _terrainType: 'land',     // 当前地形
    _gridOverlay: false,      // 坐标网格
    _panel: null,             // DOM 面板
    _statusEl: null,          // 状态标签
    _hoverTile: null,         // 当前悬停 hex

    help() {
        console.log(
`═══ 战役可视化编辑器 ═══

  editor.mode()           — 启动/关闭编辑器面板（左边弹出工具栏）
  面板上直接点按钮选择：工具 → 类型 → 阵营 → 点击地图 hex 即可放置

  键盘快捷键（编辑器激活时）：
    P    指针模式（查看/选中 hex）
    C    城市模式  — 点击 hex 放置城市
    U    单位模式  — 点击 hex 放置单位
    T    地形模式  — 点击 hex 修改地形
    E    擦除模式  — 点击 hex 清空
    R    切换阵营（红/蓝/中立）
    1-7  选择城市类型: 1=普通 2=工业 3=机场 4=基地 5=导弹 6=补给 7=大都市
    Q/W  老兵等级 -1/+1
    G    坐标网格开关
    X    导出到控制台
    L    列表查看

  编辑器激活时，正常游戏操作被禁用。`);
    },

    // ── 启动编辑器面板 ──
    mode() {
        this._active = !this._active;
        if (this._active) {
            this._createPanel();
            this._panel.style.display = 'flex';
            this._updateStatus();
            console.log('✏ 编辑器已激活 — 点击地图 hex 进行放置');
        } else {
            if (this._panel) this._panel.style.display = 'none';
            console.log('编辑器已关闭');
        }
    },

    // ── 创建浮动面板 ──
    _createPanel() {
        if (this._panel) return;
        const p = document.createElement('div');
        p.id = 'editor-panel';
        Object.assign(p.style, {
            position:'fixed', left:'8px', top:'60px', zIndex:'9999',
            background:'rgba(16,18,22,0.94)', border:'1px solid #555',
            borderRadius:'6px', padding:'6px', display:'none',
            flexDirection:'column', gap:'4px', maxWidth:'200px',
            fontFamily:'monospace', fontSize:'11px', color:'#ccc',
            userSelect:'none'
        });
        p.innerHTML = this._panelHTML();
        document.body.appendChild(p);
        this._panel = p;
        this._statusEl = p.querySelector('#ed-status');

        // 事件绑定
        p.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-ed]');
            if (!btn) return;
            const cmd = btn.dataset.ed;
            this._handleCommand(cmd, btn.dataset.val);
        });
    },

    _panelHTML() {
        const btn = (label, cmd, val, active) =>
            `<button data-ed="${cmd}" data-val="${val||''}" style="
                padding:3px 6px;margin:1px;border:1px solid ${active?'#e6c15a':'#444'};
                border-radius:3px;background:${active?'rgba(230,193,90,0.2)':'rgba(255,255,255,0.06)'};
                color:${active?'#fff':'#aaa'};cursor:pointer;font:10px monospace;
            ">${label}</button>`;
        return `
            <div style="display:flex;align-items:center;gap:6px;padding:2px 4px;">
                <b style="color:#e6c15a">⚒ 编辑器</b>
                <button data-ed="close" style="margin-left:auto;background:none;border:none;color:#888;cursor:pointer;font-size:13px">✖</button>
            </div>
            <div style="padding:2px 4px;font-size:10px;color:#888" id="ed-status"></div>
            <div style="padding:2px 4px;font-size:10px;line-height:1.5;border-bottom:1px solid #333;margin-bottom:2px" id="ed-stats">
                <div style="color:#e55">🔴 苏军</div>
                <div style="color:#55e">🔵 德军</div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">🔧 工具</b>
                ${btn('🖱 P指针','tool','pick',true)}
                ${btn('🏙 城市','tool','city')}
                ${btn('⚔ 单位','tool','unit')}
                ${btn('⭐ 将领','tool','general')}
                ${btn('🌍 地形','tool','terrain')}
                ${btn('🗑 擦除','tool','erase')}
            </div>
            <div data-ed-section="city" style="display:none;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">🏙 城市类型</b>
                ${btn('普通','cityType','normal')}
                ${btn('工业','cityType','industrial')}
                ${btn('机场','cityType','airport')}
                ${btn('基地','cityType','base')}
                ${btn('导弹','cityType','missile')}
                ${btn('补给','cityType','supply')}
                ${btn('大都','cityType','metropolis')}
            </div>
            <div data-ed-section="unit" style="display:none;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">⚔ 单位类型</b>
                ${btn('步兵','unitType','INFANTRY')}
                ${btn('坦克','unitType','TANK')}
                ${btn('重坦','unitType','HEAVY_TANK')}
                ${btn('反坦炮','unitType','ARTILLERY')}
                ${btn('轻火炮','unitType','LIGHT_ARTILLERY')}
                ${btn('榴弹炮','unitType','HOWITZER')}
                ${btn('战斗机','unitType','FIGHTER')}
                ${btn('轰炸机','unitType','BOMBER')}
                ${btn('特种兵','unitType','COMMANDO')}
                ${btn('补给车','unitType','SUPPLY_TRUCK')}
            </div>
            <div data-ed-section="terrain" style="display:none;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">🌍 地形</b>
                ${btn('平原','terrainType','land')}
                ${btn('森林','terrainType','forest')}
                ${btn('山地','terrainType','mountain')}
                ${btn('水域','terrainType','water')}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">🎯 阵营</b>
                ${btn('🔴 红(苏)','owner','0')}
                ${btn('🔵 蓝(德)','owner','1')}
                ${btn('⚪ 中立','owner','null')}
            </div>
            <div data-ed-section="unit" style="display:none;flex-wrap:wrap;gap:2px">
                <b style="width:100%;font-size:10px;color:#999">⭐ 老兵</b>
                ${btn('0','veteran','0')}
                ${btn('1','veteran','1')}
                ${btn('2','veteran','2')}
                ${btn('3','veteran','3')}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:2px;border-top:1px solid #444;padding-top:4px">
                ${btn('📋 导出','export')}
                ${btn('💾 存场景','saveScenario')}
                ${btn('🔢 网格','grid')}
                ${btn('🔄 领土','recolor')}
            </div>`;
    },

    _updateStatus() {
        if (!this._statusEl) return;
        const o = this._owner === 0 ? '🔴苏' : this._owner === 1 ? '🔵德' : '⚪中';
        let info = '';
        if (this._tool === 'city') info = `🏙 ${o} ${this._cityType}`;
        else if (this._tool === 'unit') info = `⚔ ${o} ${this._unitType} Lv${this._veteran}`;
        else if (this._tool === 'terrain') info = `🌍 ${this._terrainType}`;
        else if (this._tool === 'general') info = '⭐ 将领 (点击单位切换)';
        else if (this._tool === 'erase') info = '🗑 擦除';
        else info = '🖱 指针 (仅查看)';
        this._statusEl.textContent = info;
        this._updateStats();
    },

    _updateStats() {
        const g = window.game;
        if (!g || !this._panel) return;
        const el = this._panel.querySelector('#ed-stats');
        if (!el) return;
        let html = '';
        for (let p = 0; p < 2; p++) {
            let val = 0, income = 0;
            g.players[p].units.forEach(u => { val += (CONFIG.UNIT_TYPES[u.type] || {}).cost || 0; });
            // 城市收入
            g.map.tiles.filter(t => t.isCity && t.owner === p).forEach(t => {
                income += (CONFIG.CITY_CONFIG[t.cityType] || {}).income || 0;
            });
            // 地形收入（所有己方控制的非城市地块）
            g.map.tiles.filter(t => t.owner === p && !t.isCity && !t.isBase).forEach(t => {
                income += t.income || 0;
            });
            const c = p === 0 ? '#e55' : '#55e', n = p === 0 ? '苏军' : '德军';
            html += `<div style="color:${c}">${p===0?'🔴':'🔵'} ${n}：⚔${val} 💰${income}/回合</div>`;
        }
        el.innerHTML = html;
    },

    _handleCommand(cmd, val) {
        const g = window.game;
        switch (cmd) {
            case 'close': this.mode(); break;
            case 'tool':
                this._tool = val;
                this._updateSections();
                this._updateStatus();
                console.log('工具:', val);
                break;
            case 'cityType': this._cityType = val; this._updateStatus(); break;
            case 'unitType': this._unitType = val; this._updateStatus(); break;
            case 'terrainType': this._terrainType = val; this._updateStatus(); break;
            case 'owner': this._owner = val === 'null' ? null : parseInt(val); this._updateStatus(); break;
            case 'veteran': this._veteran = parseInt(val); this._updateStatus(); break;
            case 'export': this.export(); break;
            case 'saveScenario': this.saveScenario('库尔斯克会战', '库尔斯克突出部·自定义战役'); break;
            case 'grid': this.grid(); break;
            case 'recolor': this.recolor(); break;
        }
    },

    _updateSections() {
        if (!this._panel) return;
        ['city','unit','terrain'].forEach(s => {
            const el = this._panel.querySelector(`[data-ed-section="${s}"]`);
            if (el) el.style.display = (this._tool === s) ? 'flex' : 'none';
        });
    },

    // ── 点击 hex 时调用（从 Game.handleClick 调用）──
    onHexClick(tile, col, row) {
        if (!this._active) return false; // 编辑器未激活，正常游戏
        const g = window.game;
        switch (this._tool) {
            case 'pick':
                console.log('▣ hex col:', col, 'row:', row,
                    tile.isCity ? '🏙 '+tile.cityType+' owner:'+tile.owner : '',
                    tile.units.length ? '⚔ '+tile.units.length+' units' : '',
                    'terrain:', tile.terrain);
                break;
            case 'city':
                this.setCity(col, row, this._cityType, this._owner);
                break;
            case 'unit':
                this.setUnit(col, row, this._unitType, this._owner, this._veteran);
                break;
            case 'general':
                if (tile.units.length > 0) this.toggleGeneral(tile);
                else console.log('该格没有单位');
                break;
            case 'terrain':
                tile.terrain = this._terrainType;
                console.log('✓ 地形:', this._terrainType, '→ col', col, 'row', row);
                g.map._terrainCache = null;
                g.map.assignScenarioTerritory();
                try { g.map.renderTerrainCache(g.dpr, g.cameraX, g.cameraY, g.cameraScale); } catch(e){}
                break;
            case 'erase':
                this.clear(col, row);
                break;
        }
        this._updateStats();
        return true; // 已处理，阻止正常游戏行为
    },

    // ── 键盘快捷键 ──
    onKey(e) {
        if (!this._active) return false;
        switch (e.key.toLowerCase()) {
            case 'p': this._tool = 'pick'; break;
            case 'c': this._tool = 'city'; break;
            case 'u': this._tool = 'unit'; break;
            case 't': this._tool = 'terrain'; break;
            case 'e': this._tool = 'erase'; break;
            case 'h': this._tool = 'general'; break;
            case 'r': this._owner = this._owner === 0 ? 1 : this._owner === 1 ? null : 0; break;
            case 'g': this.grid(); break;
            case 'x': this.export(); break;
            case 'l': this.list(); break;
            case 'q': if (this._veteran > 0) this._veteran--; break;
            case 'w': if (this._veteran < 3) this._veteran++; break;
            case '1': this._cityType = 'normal'; break;
            case '2': this._cityType = 'industrial'; break;
            case '3': this._cityType = 'airport'; break;
            case '4': this._cityType = 'base'; break;
            case '5': this._cityType = 'missile'; break;
            case '6': this._cityType = 'supply'; break;
            case '7': this._cityType = 'metropolis'; break;
            default: return false;
        }
        this._updateSections();
        this._updateStatus();
        console.log('✏', this._statusEl ? this._statusEl.textContent : '');
        return true;
    },

    // ── 原有功能（保留）──
    setCity(col, row, cityType, owner) {
        const g = window.game; if (!g) return;
        const r = row, q = col - Math.floor(r/2);
        let tile = g.map.getTile(q, r); if (!tile) return;
        tile.isCity = true; tile.cityType = cityType; tile.owner = owner; tile.baseOwner = owner;
        if (cityType === 'base') { tile.isBase = true; tile.baseOwner = owner; tile.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY; }
        else { tile.isBase = false; tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY; }
        console.log('✓ 城市:', cityType, 'owner=', owner, '→ col', col, 'row', row);
        g.map.assignScenarioTerritory();
    },
    setUnit(col, row, type, owner, veteran) {
        const g = window.game; if (!g) return;
        const r = row, q = col - Math.floor(r/2);
        const tile = g.map.getTile(q, r); if (!tile) return;
        if (tile.units.length >= 3) return console.warn('堆叠已满 (3)');
        const player = g.players[owner]; if (!player) return;
        const unit = new Unit(type, owner);
        if (veteran) { unit.level = veteran; unit.xp = (CONFIG.VETERANCY.XP_THRESHOLDS[veteran] || 0); }
        tile.units.push(unit); player.units.push(unit);
        try { player.applyTalentToUnit(unit); } catch(e){}
        try { player.applyWeatherToNewUnit(unit); } catch(e){}
        if (type === 'COMMANDO') unit._isHidden = true;
        console.log('✓ 单位:', type, 'owner=', owner, veteran?'vet='+veteran:'', '→ col',col,'row',row, '(堆叠:',tile.units.length,')');
    },
    toggleGeneral(tile) {
        const g = window.game; if (!g) return;
        const row = tile.r, col = tile.q + Math.floor(row/2);
        const unit = tile.units[tile.units.length - 1]; // 最上层单位
        if (!unit) return;
        const player = g.players[unit.owner];
        if (unit.isGeneral) {
            unit.isGeneral = false;
            unit.level = Math.min(3, unit.level);
            player.hasGeneral = false;
            console.log('⭐ 取消将领:', unit.type, '→ col', col, 'row', row);
        } else {
            unit.isGeneral = true;
            unit.level = 3;
            unit.stats.attack = Math.round((unit.stats.attack / (unit._origAttackMul || CONFIG.GENERAL.STAT_MULTIPLIER)) * CONFIG.GENERAL.STAT_MULTIPLIER);
            // Simple re-apply: just multiply current stats
            if (!unit._wasGeneralized) {
                unit.stats.attack = Math.round(unit.stats.attack * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.stats.defense = Math.round(unit.stats.defense * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.stats.health = Math.round(unit.stats.health * CONFIG.GENERAL.STAT_MULTIPLIER);
                unit.currentHealth = unit.stats.health;
                unit._wasGeneralized = true;
            }
            player.hasGeneral = true;
            console.log('⭐ 设为将领:', unit.type, '→ col', col, 'row', row);
        }
    },
    clear(col, row) {
        const g = window.game; if (!g) return;
        const r = row, q = col - Math.floor(r/2);
        const tile = g.map.getTile(q, r); if (!tile) return;
        for (const u of tile.units) { const idx = g.players[u.owner].units.indexOf(u); if (idx>=0) g.players[u.owner].units.splice(idx,1); }
        tile.units = []; tile.isCity = false; tile.isBase = false; tile.cityType = null; tile.baseOwner = null;
        console.log('✓ 已清空 col', col, 'row', row);
        g.map.assignScenarioTerritory();
    },
    recolor() { const g = window.game; if(g) { g.map.assignScenarioTerritory(); console.log('✓ 领土已更新'); } },
    grid() { this._gridOverlay = !this._gridOverlay; console.log('网格:', this._gridOverlay?'ON':'OFF'); },
    list() {
        const g = window.game; if (!g) return;
        const cities = g.map.tiles.filter(t=>t.isCity);
        console.group('城市 ('+cities.length+')');
        cities.forEach(c=>{const row=c.r,col=c.q+Math.floor(row/2);console.log('%c'+(c.owner===0?'苏':c.owner===1?'德':'中'),'color:'+(c.owner===0?'#c44':c.owner===1?'#44c':'#888'),c.cityType,'→ col',col,'row',row)});
        console.groupEnd();
        console.group('单位 ('+g.players[0].units.length+' 苏 + '+g.players[1].units.length+' 德)');
        [0,1].forEach(p=>{g.players[p].units.forEach(u=>{const tile=g.map.tiles.find(t=>t.units.includes(u));if(!tile)return;const row=tile.r,col=tile.q+Math.floor(row/2);console.log('%c'+(p===0?'苏':'德'),'color:'+(p===0?'#c44':'#44c'),u.typeKey||u.type,u.level?'Lv'+u.level:'','→ col',col,'row',row)})});
        console.groupEnd();
    },
    dist(c1,r1,c2,r2) { const q1=c1-Math.floor(r1/2),q2=c2-Math.floor(r2/2),d=Utils.hexDistance(q1,r1,q2,r2); console.log('距离:',d); return d; },
    export() {
        const g = window.game; if (!g) return;
        const lines=[], redU=[], blueU=[];
        g.map.tiles.filter(t=>t.isCity).forEach(c=>{const row=c.r,col=c.q+Math.floor(row/2),own=c.owner===null?'null':c.owner,extra=c.cityType==='base'?', baseOwner: '+own:'';lines.push("                { col: "+String(col).padStart(2)+", row: "+String(row).padStart(2)+", cityType: '"+c.cityType+"'"+extra+", owner: "+own+" },")});
        g.players[0].units.forEach(u=>{const tile=g.map.tiles.find(t=>t.units.includes(u));if(!tile)return;const row=tile.r,col=tile.q+Math.floor(row/2),vet=u.level?', veteran: '+u.level:'',gen=u.isGeneral?', general: true':'';redU.push("                    { type: '"+u.type+"', col: "+String(col).padStart(2)+", row: "+String(row).padStart(2)+vet+gen+" },")});
        g.players[1].units.forEach(u=>{const tile=g.map.tiles.find(t=>t.units.includes(u));if(!tile)return;const row=tile.r,col=tile.q+Math.floor(row/2),vet=u.level?', veteran: '+u.level:'',gen=u.isGeneral?', general: true':'';blueU.push("                    { type: '"+u.type+"', col: "+String(col).padStart(2)+", row: "+String(row).padStart(2)+vet+gen+" },")});
        console.log('// === fixedTiles ===\n'+lines.join('\n'));
        console.log('// === 红方 startingUnits ('+redU.length+' units) ===\n'+redU.join('\n'));
        console.log('// === 蓝方 startingUnits ('+blueU.length+' units) ===\n'+blueU.join('\n'));

        // 导出地形网格
        const terrainRows = [];
        for (let r=0; r<g.map.rows; r++) {
            let row='';
            for (let c=0; c<g.map.cols; c++) {
                const q=c-Math.floor(r/2);
                const t=g.map.getTile(q,r);
                const ch = t && t.terrain==='forest'?'F':t&&t.terrain==='mountain'?'M':t&&t.terrain==='water'?'W':'G';
                row+=ch;
            }
            terrainRows.push(row);
        }
        console.log('// === terrainGrid ===');
        console.log("terrainGrid: _grid("+g.map.rows+", "+g.map.cols+", (c, r) => {\n    const rows = "+JSON.stringify(terrainRows)+";\n    return rows[r][c] || 'G';\n}),");
    },

    // 保存完整场景定义（可直接替换 scenarios.js 中的场景块）
    saveScenario(name, desc) {
        const g = window.game; if (!g) return;
        this.export();
        console.log(
`\n// 完整场景定义（替换 SCENARIOS 中的条目）：
{
    id: 'custom',
    name: '${name || '自定义战役'}',
    subtitle: '',
    description: '${desc || '自定义战役场景'}',
    map: {
        cols: ${g.map.cols},
        rows: ${g.map.rows},
        // terrainGrid 见上方导出
        fixedTiles: [ /* 见上方 fixedTiles */ ],
    },
    players: {
        red: {
            name: '苏军',
            gold: ${g.players[0].money},
            morale: ${g.players[0].morale},
            sideLabel: '自定义',
            aiPersonality: 'SIEGE',
            talentLevels: ${JSON.stringify(g.players[0].talents || {artillery:2,infantry:2,armor:1})},
            startingUnits: [ /* 见上方红方 startingUnits */ ],
        },
        blue: {
            name: '德军',
            gold: ${g.players[1].money},
            morale: ${g.players[1].morale},
            sideLabel: '自定义',
            aiPersonality: 'ARMOR_RUSH',
            talentLevels: ${JSON.stringify(g.players[1].talents || {armor:3,aviation:1,economy:1})},
            startingUnits: [ /* 见上方蓝方 startingUnits */ ],
        },
    },
    victoryCondition: 'base_capture',
},
`);
    },
    loadScenario(id) { const cfg=SCENARIOS.find(s=>s.id===id); if(!cfg)return console.error('场景不存在:',id); window.game.doRestart({red:'advanced-ai',blue:'advanced-ai'},cfg); console.log('✓ 已加载:',cfg.name); },
    drawGrid(ctx) {
        const g = window.game; if (!g||!this._gridOverlay) return;
        ctx.save(); ctx.font='9px monospace'; ctx.textAlign='center'; ctx.textBaseline='middle';
        for (const tile of g.map.tiles) {
            const row=tile.r,col=tile.q+Math.floor(row/2),pos=Utils.axialToPixel(tile.q,tile.r,CONFIG.HEX_RADIUS);
            ctx.fillStyle=tile.owner===0?'rgba(220,60,60,0.85)':tile.owner===1?'rgba(60,60,220,0.85)':'rgba(160,160,160,0.85)';
            ctx.fillText(col+','+row,pos.x*g.cameraScale+g.cameraX+CONFIG.HEX_WIDTH*0.5*g.cameraScale,pos.y*g.cameraScale+g.cameraY);
        }
        ctx.restore();
    },
};
