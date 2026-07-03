// ========== 强力AI系统 V3.0 - 分层决策架构 ==========
// 核心设计理念（基于工业级AI架构文档）：
// 1. 战略层 - DEFEND/EXPAND/ATTACK_CITY/PRESSURE 状态机
// 2. 战术层 - Beam Search + 前向模拟
// 3. 微观层 - 精确战斗解算、连击链、溅射优化
// 4. 支持模块 - 影响力图、状态快照、统一评估函数

// ========== 0. 游戏状态快照系统（支持前向模拟）==========
// 可调 AI 参数（v1.1 推荐）
const AI_MOVE_COMBAT_CONFIG = {
    PATH_PROGRESS_WEIGHT: 120,
    REACH_TARGET_BONUS: 600,
    UNREACHABLE_PENALTY: -600,
    TERRAIN_MOVE_PENALTY: 45,

    TILE_POSITION_VALUE: {
        mountain: 20,
        forest: 14,
        city: 16,
        base: 30
    },

    FRAGILE_THREAT_WEIGHT: {
        ARTILLERY: 15,    // 从 25 降低，减少后退倾向
        BOMBER: 6,        // 从 12 降低
        LIGHT_ARTILLERY: 15
    },

    FRAGILE_COVER_BONUS: 70,

    // 远程单位专用调参：威胁封顶、火力支援奖励、靠前加成
    FRAGILE_MAX_THREAT: {
        ARTILLERY: 80,    // 从 60 提高
        BOMBER: 100,      // 从 80 提高
        LIGHT_ARTILLERY: 80
    },

    FRAGILE_FIRE_SUPPORT_BONUS: {
        ARTILLERY: 80,    // 从 60 提高
        BOMBER: 150,      // 从 120 提高
        LIGHT_ARTILLERY: 80
    },

    // 每向前一格的靠前加成（会乘以 (6 - distToEnemyBase)）
    FRAGILE_PROXIMITY_BONUS: 35,    // 从 25 提高，强化向前推进意愿

    // 后退惩罚：任何比当前位置更远离敌基的格子受到此惩罚
    ANTI_RETREAT_PENALTY: -300,

    RETREAT: {
        REACH_SAFE_CITY: 900,
        SAFE_TILE: 650,
        DISTANCE_PENALTY: -15,
        MOUNTAIN_BONUS: 30,
        FOREST_BONUS: 15,
        HIGH_THREAT_PENALTY: -60
    },

    STUCK: {
        HISTORY: 8,
        THRESHOLD: 2,
        HYSTERESIS: 1  // 进退滞回：退缩后至少隔1回合才能再次推进
    },

    COMBAT: {
        KILL_BONUS_MULTIPLIER: 0.35,
        RANGED_ATTACK_BONUS: 70,
        VALUE_EXCHANGE_WEIGHT: 1.8,
        SPLASH_WEIGHT: 1.1,
        ABORT_ATTACK_THRESHOLD: -60
    }
};

// 远程单位在战斗预测中额外获得的远程输出奖励（鼓励安全远程消耗）
AI_MOVE_COMBAT_CONFIG.COMBAT.FRAGILE_RANGED_BONUS = {
    ARTILLERY: 60,
    LIGHT_ARTILLERY: 40,
    HOWITZER: 80,
    BOMBER: 40
};
// 招募权重参数（用于把钱优先投向前线/受威胁的城市）
const RECRUITMENT_WEIGHT = {
    FRONTLINE_DIST: [
        { max: 2, bonus: 1.2 },
        { max: 4, bonus: 0.8 },
        { max: 6, bonus: 0.4 },
        { max: Infinity, bonus: -0.3 }
    ],
    THREAT_DIVISOR: 300,
    MAX_THREAT_BONUS: 1.5,
    CAPTURE_BONUS: 2.0,
    BASE_BONUS: 0.3,
    MIN_WEIGHT: 0.05,    // 降低最低权重，让更多城市（包括劣势方）都能招募
    FRONTLINE_THRESHOLD: 0.8,  // 从 1.2 降低，重坦可在更多城市招募
    EMERGENCY_THRESHOLD: 1.8
};
// 城市周边各兵种威胁权重（>=1 表示比默认更危险）
AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS = {
    INFANTRY: 2.0,
    COMMANDO: 2.0,
    TANK: 1.2,
    HEAVY_TANK: 1.6,
    ARTILLERY: 1.5,
    HOWITZER: 1.8,
    BOMBER: 1.3,
    FIGHTER: 1.1,
    LIGHT_ARTILLERY: 1.3,
    SUPPLY_TRUCK: 1.0,
    DESTROYER: 1.4,
    CRUISER: 1.5,
    BATTLESHIP: 2.0,
    CARRIER: 1.6
};

// 普通城镇早期经济加成（随回合衰减）—— 独立函数，供所有子类调用
function getNormalCityEarlyGameBoostFn(turn) {
    const t = turn || 1;
    if (t <= 8) return 120;
    if (t <= 16) return Math.max(60, Math.round(120 - (t - 8) * 7.5));
    return 60;
}

class GameStateSnapshot {
    constructor(game) {
        this.game = game;
    }
    
    // 创建当前状态的快照
    capture() {
        const snapshot = {
            // 玩家状态
            players: this.game.players.map(p => ({
                money: p.money,
                units: p.units.map(u => this.captureUnit(u))
            })),
            // 地图状态
            tiles: this.game.map.tiles.map(t => this.captureTile(t)),
            // 当前回合
            currentPlayer: this.game.currentPlayer,
            turn: this.game.turn
        };
        return snapshot;
    }
    
    // 捕获单位状态
    captureUnit(unit) {
        return {
            id: unit.id,
            type: unit.type,
            owner: unit.owner,
            currentHealth: unit.currentHealth,
            movementLeft: unit.movementLeft,
            stats: { ...unit.stats },
            // 天气修正（AI combat prediction 需要这些）
            _weatherAtkMod: unit._weatherAtkMod || 0,
            _weatherDefMod: unit._weatherDefMod || 0,
            _weatherMoveMod: unit._weatherMoveMod || 0,
            _weatherRangeCap: unit._weatherRangeCap || 0,
            // 补给修正
            _supplyAtkMod: unit._supplyAtkMod || 0,
            _supplyDefMod: unit._supplyDefMod || 0,
            // 士气修正
            moraleAtkMod: unit.moraleAtkMod || 0,
            moraleDefMod: unit.moraleDefMod || 0,
            // 天赋修正
            _talentAtkBonus: unit._talentAtkBonus || 0,
            _talentDefBonus: unit._talentDefBonus || 0,
            _talentMoveBonus: unit._talentMoveBonus || 0,
            _talentAviationGroundDr: unit._talentAviationGroundDr || 0,
            _talentSplashRate: unit._talentSplashRate,
            _talentForestBonus: unit._talentForestBonus || 0,
            _talentIgnoreTerrain: unit._talentIgnoreTerrain || false,
            _talentRangeBonus: unit._talentRangeBonus || 0
        };
    }
    
    // 捕获地块状态
    captureTile(tile) {
        return {
            q: tile.q,
            r: tile.r,
            owner: tile.owner,
            terrain: tile.terrain,
            isCity: tile.isCity,
            isBase: tile.isBase,
            baseOwner: tile.baseOwner,
            captureProgress: tile.captureProgress || 0,
            capturingPlayer: tile.capturingPlayer,
            unitIds: tile.units ? tile.units.map(u => u.id) : []
        };
    }
    
    // 从快照恢复状态（用于回滚）
    restore(snapshot) {
        // 恢复玩家金钱
        snapshot.players.forEach((ps, i) => {
            this.game.players[i].money = ps.money;
        });
        
        // 恢复单位状态
        snapshot.players.forEach((ps, playerIdx) => {
            ps.units.forEach(us => {
                const unit = this.game.players[playerIdx].units.find(u => u.id === us.id);
                if (unit) {
                    unit.currentHealth = us.currentHealth;
                    unit.movementLeft = us.movementLeft;
                }
            });
        });
        
        // 恢复地块状态
        snapshot.tiles.forEach(ts => {
            const tile = this.game.map.getTile(ts.q, ts.r);
            if (tile) {
                tile.owner = ts.owner;
                tile.captureProgress = ts.captureProgress;
                tile.capturingPlayer = ts.capturingPlayer;
            }
        });
    }
    
    // 创建轻量级模拟状态（用于搜索）
    createSimulationState(snapshot = null) {
        // 如果没有提供快照，先捕获当前状态
        if (!snapshot) {
            snapshot = this.capture();
        }
        
        // 将快照转换为更高效的Map结构
        const simState = {
            players: snapshot.players.map(p => ({
                money: p.money,
                gold: p.money, // 别名兼容
                units: p.units.map(u => ({ ...u })) // 保持数组格式便于遍历
            })),
            tiles: snapshot.tiles.map(t => ({
                ...t,
                units: t.unitIds.map(id => {
                    // 找到对应的单位数据
                    for (const p of snapshot.players) {
                        const unit = p.units.find(u => u.id === id);
                        if (unit) return { ...unit };
                    }
                    return null;
                }).filter(u => u != null)
            })),
            currentPlayer: snapshot.currentPlayer
        };
        
        return simState;
    }
    
    // 在模拟状态上应用动作（注意：直接修改传入的状态）
    applyActionToSim(simState, action) {
        switch (action.type) {
            case 'MOVE':
                this.simMove(simState, action);
                break;
            case 'ATTACK':
                this.simAttack(simState, action);
                break;
            case 'RECRUIT':
                this.simRecruit(simState, action);
                break;
            case 'CAPTURE':
                this.simCapture(simState, action);
                break;
        }
    }
    
    // 克隆模拟状态（深拷贝）
    cloneSimState(simState) {
        return {
            players: simState.players.map(p => ({
                money: p.money,
                gold: p.money,
                units: p.units.map(u => ({ ...u }))
            })),
            tiles: simState.tiles.map(t => ({
                ...t,
                units: t.units ? t.units.map(u => ({ ...u })) : []
            })),
            currentPlayer: simState.currentPlayer
        };
    }
    
    // 模拟移动
    simMove(simState, action) {
        const unit = action.unit;
        if (!unit) return;
        
        const player = simState.players[unit.owner];
        const simUnit = player.units.find(u => u.id === unit.id);
        if (!simUnit) return;
        
        // 更新单位移动力
        simUnit.movementLeft = Math.max(0, simUnit.movementLeft - 1);
        simUnit.hasActed = true;
        
        // 从原位置移除
        const fromTile = simState.tiles.find(t => 
            t.q === action.fromTile.q && t.r === action.fromTile.r
        );
        if (fromTile && fromTile.units) {
            fromTile.units = fromTile.units.filter(u => u.id !== unit.id);
        }
        
        // 添加到新位置
        const toTile = simState.tiles.find(t => 
            t.q === action.toTile.q && t.r === action.toTile.r
        );
        if (toTile) {
            if (!toTile.units) toTile.units = [];
            // 栈上限：最多3单位/格，防止模拟生成现实中不可行的堆叠计划
            if (toTile.units.length >= 3) return;
            toTile.units.push(simUnit);
        }
    }
    
    // 模拟攻击
    simAttack(simState, action) {
        const { unit, targetUnit, combatResult } = action;
        if (!unit || !targetUnit) return;
        
        const attackerPlayer = simState.players[unit.owner];
        const defenderPlayer = simState.players[targetUnit.owner];
        
        const attacker = attackerPlayer.units.find(u => u.id === unit.id);
        const defender = defenderPlayer.units.find(u => u.id === targetUnit.id);
        
        if (!attacker || !defender) return;
        
        // 应用伤害
        defender.currentHealth = Math.max(0, defender.currentHealth - (combatResult?.damage || 0));
        attacker.currentHealth = Math.max(0, attacker.currentHealth - (combatResult?.counterDamage || 0));
        
        // 扣除移动力
        const attackCost = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'HOWITZER', 'BATTLESHIP'].includes(unit.type) ? 2 : 1;
        attacker.movementLeft = Math.max(0, attacker.movementLeft - attackCost);
        attacker.hasActed = true;
        
        // 处理死亡
        if (defender.currentHealth <= 0) {
            defenderPlayer.units = defenderPlayer.units.filter(u => u.id !== targetUnit.id);
            // 从地块移除
            for (const tile of simState.tiles) {
                if (tile.units) {
                    tile.units = tile.units.filter(u => u.id !== targetUnit.id);
                }
            }
        }
        
        if (attacker.currentHealth <= 0) {
            attackerPlayer.units = attackerPlayer.units.filter(u => u.id !== unit.id);
            for (const tile of simState.tiles) {
                if (tile.units) {
                    tile.units = tile.units.filter(u => u.id !== unit.id);
                }
            }
        }
    }
    
    // 模拟占领
    simCapture(simState, action) {
        const { unit, toTile } = action;
        if (!unit || unit.type !== 'INFANTRY') return;
        
        // 先模拟移动
        this.simMove(simState, action);
        
        // 更新地块所有权
        const tile = simState.tiles.find(t => t.q === toTile.q && t.r === toTile.r);
        if (tile && (tile.isCity || tile.isBase)) {
            tile.owner = unit.owner;
        }
    }
    
    // 模拟招募
    simRecruit(simState, action) {
        const { unitType, tile, cost } = action;
        // 确保获取正确的playerId（数字索引）
        let playerId = action.playerId;
        if (playerId === undefined || playerId === null) {
            playerId = typeof this.game.currentPlayerIndex === 'number' 
                ? this.game.currentPlayerIndex 
                : this.game.currentPlayer?.id ?? 0;
        }
        const player = simState.players[playerId];
        
        if (!player || player.money < cost) return;
        
        // 扣除金钱
        player.money -= cost;
        player.gold = player.money;
        
        // 创建新单位
        const newUnit = {
            id: `sim_${Date.now()}_${Math.random()}`,
            type: unitType,
            owner: playerId,
            currentHealth: 100, // 简化
            movementLeft: 0,    // 新招募的单位本回合不能行动
            hasActed: true,
            stats: { cost: cost }
        };
        
        player.units.push(newUnit);
        
        // 添加到地块
        const recruitTile = simState.tiles.find(t => t.q === tile.q && t.r === tile.r);
        if (recruitTile) {
            if (!recruitTile.units) recruitTile.units = [];
            recruitTile.units.push(newUnit);
        }
    }
}

// ========== 0.1 战略层状态机 ==========
class StrategicLayer {
    constructor(game, playerId) {
        this.game = game;
        this.playerId = playerId;
        
        // 战略模式
        this.modes = {
            DEFEND: 'DEFEND',           // 防守基地
            EXPAND: 'EXPAND',           // 扩张占领
            ATTACK_CITY: 'ATTACK_CITY', // 进攻城市
            PRESSURE: 'PRESSURE'        // 持续压制
        };
        
        // 当前战略
        this.currentMode = this.modes.PRESSURE;
        
        // 权重配置（可调参）
        this.weights = {
            w_econ: 1.0,      // 经济权重
            w_terrain: 0.8,   // 地形权重
            w_force: 1.5,     // 军力权重
            w_threat: 2.0     // 基地威胁权重
        };
    }
    
    // 评估并决定战略模式
    evaluate(influenceMap) {
        const player = this.game.players[this.playerId];
        const enemy = this.game.players[1 - this.playerId];
        
        // 1. 评估基地安全
        const baseThreat = this.evaluateBaseThreat(influenceMap);
        
        // 2. 评估扩张机会
        const expansionValue = this.evaluateExpansionOpportunity(influenceMap);
        
        // 3. 评估进攻机会
        let attackValue = this.evaluateAttackOpportunity(influenceMap);
        
        // 4. 计算军力对比
        const forceRatio = this.calculateForceRatio(player, enemy);
        
        // 5. 【新增】计算经济优势
        const economyInfo = this.evaluateEconomy(player, enemy);
        
        // 6. 【新增】判断游戏阶段
        const gamePhase = this.evaluateGamePhase();
        
        // 决策逻辑
        console.log(`战略评估: 阶段=${gamePhase}, 基地威胁=${baseThreat.toFixed(1)}, 扩张价值=${expansionValue.toFixed(1)}, 进攻价值=${attackValue.toFixed(1)}, 军力比=${forceRatio.toFixed(2)}, 经济比=${economyInfo.incomeRatio.toFixed(2)}`);
        
        // 找到目标（改进：传入影响图，让目标选择考虑局部敌我兵力比）
        const target = this.findStrategicTarget(baseThreat, expansionValue, attackValue, influenceMap);
        
        // ========== 【重要修改】前期优先扩张，即使经济落后也不要过早防御 ==========
        if (gamePhase === 'early') {
            const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
            
            // 前期：只有基地即将被攻陷（敌军步兵在基地上）才进入紧急防御
            const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
            const baseUnderDirectAttack = myBase && myBase.units && 
                myBase.units.some(u => u.owner !== this.playerId && u.type === 'INFANTRY');
            
            if (baseUnderDirectAttack) {
                this.currentMode = this.modes.DEFEND;
                return this.createStrategicPlan('DEFEND', { baseThreat, expansionValue, attackValue, forceRatio, economyInfo, gamePhase }, target, '基地正在被占领！紧急防御');
            }
            
            // 前期有中立城市就必须扩张，无论经济是否落后
            // 因为先手方经济暂时领先是正常的，落后方必须抢占城市才能追赶
            if (neutralCities.length > 0) {
                this.currentMode = this.modes.EXPAND;
                const behindEconomy = economyInfo.incomeRatio < 0.9;
                const reason = behindEconomy 
                    ? `前期扩张(必须抢占${neutralCities.length}个中立城市追赶经济！)`
                    : `前期扩张(${neutralCities.length}个中立城市)`;
                return this.createStrategicPlan('EXPAND', { 
                    expansionValue, baseThreat, attackValue, forceRatio, economyInfo, gamePhase,
                    prioritizeCapture: true 
                }, target, reason);
            }
        }
        
        // 优先级判断 - 只有中后期才考虑防御模式
        // 【绝地反击】仅当基地已失守或仅剩≤2城且大劣时才放弃防守孤注一掷
        // 否则优先防御，不应"换家"
        const myCityCount = this.game.map.tiles.filter(t => t.owner === this.playerId).length;
        const baseLost = !this.game.map.tiles.some(t => t.isBase && t.baseOwner === this.playerId && t.owner === this.playerId);
        if ((baseLost || myCityCount <= 2) && economyInfo.incomeRatio < 0.5 && forceRatio < 0.6 && gamePhase === 'late') {
            this.currentMode = this.modes.ATTACK_CITY;
            return this.createStrategicPlan('ATTACK_CITY', { attackValue, forceRatio, baseThreat, expansionValue, economyInfo, gamePhase, aggressive: true }, target, '绝地反击模式：退无可退，全力一搏！');
        }

        // === 防御判断：拆分为"全面龟缩"和"定点守城"两个层级 ===
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        const baseBeingCaptured = myBase && myBase.capturingPlayer === 1 - this.playerId;
        const baseUnderSiege = myBase && myBase.units && myBase.units.some(u => u.owner !== this.playerId && u.type === 'INFANTRY');

        // 是否有非基地的己方城市正在被占领
        const anyCityBeingCaptured = this.game.map.tiles.some(t =>
            t.isCity && !t.isBase && t.owner === this.playerId &&
            t.capturingPlayer !== undefined && t.capturingPlayer !== null &&
            t.capturingPlayer !== this.playerId
        );

        // 城市数量显著劣势
        const enemyCityCount = this.game.map.tiles.filter(t => t.isCity && !t.isBase && t.owner === 1 - this.playerId).length;
        const myCityTotal = this.game.map.tiles.filter(t => t.isCity && t.owner === this.playerId).length;
        const cityCountDisadvantage = (enemyCityCount > myCityTotal * 1.5 && myCityTotal <= 4);

        // 全面 DEFEND（仅基地级危机）：禁止一切进攻/推进/扩张，全军回防基地
        const baseEmergency = baseUnderSiege || (baseBeingCaptured && baseThreat > 20) || baseThreat > 70;

        // 城市级防守（非基地城被占/城市劣势）：生成高优先守城任务，但不锁死进攻
        const cityDefenseNeeded = anyCityBeingCaptured || cityCountDisadvantage ||
            (baseThreat > 50 && !baseEmergency); // 中等威胁，定向防守不龟缩

        // 全面龟缩模式：仅限基地级危机 + 军力不碾压
        if (baseEmergency && forceRatio < 1.8) {
            this.currentMode = this.modes.DEFEND;
            const reason = baseUnderSiege ? '基地被敌军步兵侵入！紧急防御'
                : baseBeingCaptured ? '基地正在被占领！紧急回防'
                : '基地受到严重威胁(>70)，全军回防';
            return this.createStrategicPlan('DEFEND', { baseThreat, expansionValue, attackValue, forceRatio, economyInfo, gamePhase }, target, reason);
        }

        // 城市级防守：不进入 DEFEND 模式（进攻/扩张/推进继续），
        // generateEmergencyDefenseTasks 和 generateCityDefenseTasks 会生成高优先守城任务，
        // 通过优先级竞争自然调配部分兵力守城，其余部队照常作战
        if (cityDefenseNeeded && forceRatio < 2.0) {
            // 不设置 this.currentMode = DEFEND，让后续正常流程决定主模式
            // 但通过 attackValue *= 0.7 略微降低进攻权重，优先解决城内敌军
            attackValue *= 0.7;
        }
        
        // ========== 中期：平衡扩张和进攻 ==========
        if (gamePhase === 'mid') {
            // 还有中立城市时，优先占领
            const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
            if (neutralCities.length > 0 && expansionValue > 30 && baseThreat < 50) {
                this.currentMode = this.modes.EXPAND;
                return this.createStrategicPlan('EXPAND', { 
                    expansionValue, baseThreat, attackValue, forceRatio, economyInfo, gamePhase 
                }, target, `中期扩张(还有${neutralCities.length}个中立城市)`);
            }
        }
        
        // 【新增】经济优势时更主动进攻 — 但有城先夺城
        if (economyInfo.incomeRatio > 1.3 || economyInfo.myMoney > 800) {
            const enemyCitiesRemain = this.game.map.tiles.filter(t => 
                t.isCity && !t.isBase && t.owner === 1 - this.playerId
            ).length;
            // 敌方还有3+城市时，不应直接攻基地，改为施压夺城
            if (enemyCitiesRemain >= 3 && forceRatio < 2.5) {
                this.currentMode = this.modes.PRESSURE;
                return this.createStrategicPlan('PRESSURE', { 
                    forceRatio, baseThreat, expansionValue, attackValue,
                    aggressive: true, economyAdvantage: true, economyInfo, gamePhase 
                }, target, `经济优势但敌方还有${enemyCitiesRemain}城，先施压夺城`);
            }
            this.currentMode = this.modes.ATTACK_CITY;
            return this.createStrategicPlan('ATTACK_CITY', { 
                attackValue, forceRatio, baseThreat, expansionValue, 
                aggressive: true, economyAdvantage: true, economyInfo, gamePhase 
            }, target, `经济优势(收入${economyInfo.incomeRatio.toFixed(1)}x, 金钱${economyInfo.myMoney})，积极进攻！`);
        }
        
        // 【优势进攻】军力优势时更主动进攻 — 有城先夺城
        if (forceRatio > 1.2) {
            const enemyCitiesRemain = this.game.map.tiles.filter(t => 
                t.isCity && !t.isBase && t.owner === 1 - this.playerId
            ).length;
            // 明显优势时（1.5倍以上），全力进攻——但先确保城市扫清
            if (forceRatio > 1.5) {
                if (enemyCitiesRemain >= 3) {
                    this.currentMode = this.modes.PRESSURE;
                    return this.createStrategicPlan('PRESSURE', { attackValue, forceRatio, baseThreat, expansionValue, aggressive: true, economyInfo, gamePhase }, target, `军力大优势(${forceRatio.toFixed(1)}x)但敌有${enemyCitiesRemain}城，先夺城`);
                }
                this.currentMode = this.modes.ATTACK_CITY;
                return this.createStrategicPlan('ATTACK_CITY', { attackValue, forceRatio, baseThreat, expansionValue, aggressive: true, economyInfo, gamePhase }, target, `军力大优势(${forceRatio.toFixed(1)}x)，全力进攻！`);
            }
            // 中等优势时（1.2-1.5倍），优先进攻
            if (attackValue > 40 || forceRatio > 1.3) {
                if (enemyCitiesRemain >= 2) {
                    this.currentMode = this.modes.PRESSURE;
                    return this.createStrategicPlan('PRESSURE', { attackValue, forceRatio, baseThreat, expansionValue, economyInfo, gamePhase }, target, `军力优势(${forceRatio.toFixed(1)}x)但敌有${enemyCitiesRemain}城，先夺城`);
                }
                this.currentMode = this.modes.ATTACK_CITY;
                return this.createStrategicPlan('ATTACK_CITY', { attackValue, forceRatio, baseThreat, expansionValue, economyInfo, gamePhase }, target, `军力优势(${forceRatio.toFixed(1)}x)，积极进攻`);
            }
        }
        
        if (expansionValue > 50 && baseThreat < 40) {
            this.currentMode = this.modes.EXPAND;
            return this.createStrategicPlan('EXPAND', { expansionValue, baseThreat, attackValue, forceRatio, gamePhase }, target, '扩张机会良好');
        }
        
        // 即使没有明显优势，有进攻机会也要把握
        if (attackValue > 70) {
            this.currentMode = this.modes.ATTACK_CITY;
            return this.createStrategicPlan('ATTACK_CITY', { attackValue, forceRatio, baseThreat, expansionValue, gamePhase }, target, '进攻机会良好');
        }
        
        this.currentMode = this.modes.PRESSURE;
        return this.createStrategicPlan('PRESSURE', { forceRatio, baseThreat, expansionValue, attackValue, gamePhase }, target, '持续向敌方施压');
    }
    
    // 【新增】评估游戏阶段
    evaluateGamePhase() {
        // 战役模式：双方领土已分配，直接进入中期作战状态
        if (this.game.scenarioConfig) {
            return 'mid';
        }
        const turnNumber = this.game.turnNumber || 1;
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null).length;
        const totalCities = this.game.map.tiles.filter(t => t.isCity).length;
        
        // 前期：回合数少 或 还有很多中立城市
        if (turnNumber <= 5 && neutralCities >= totalCities * 0.20) {
            return 'early';
        }
        
        // 后期：回合数多 且 中立城市很少
        if (turnNumber > 15 || neutralCities <= 1) {
            return 'late';
        }
        
        // 中期
        return 'mid';
    }
    
    // 找到战略目标
    findStrategicTarget(baseThreat, expansionValue, attackValue, influenceMap = null) {
        // 获取城市战略价值辅助函数
        const getCityStrategicVal = (city) => {
            if (city.isBase) return 250;
            let val = 100;
            if (city.cityType === 'metropolis') val += 180;
            else if (city.cityType === 'missile') val += 160;
            else if (city.cityType === 'supply') val += 160;
            else if (city.cityType === 'industrial') val += 60;
            else if (city.cityType === 'airport') val += 60;
            else if (city.cityType === 'normal' || !city.cityType) val += getNormalCityEarlyGameBoostFn(this.game.turn); // 普通城镇早期经济价值高
            return val;
        };

        // 优先找中立城市（战略中心优先）
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        if (neutralCities.length > 0) {
            const myUnits = this.game.players[this.playerId].units;
            let bestCity = null;
            let bestScore = -Infinity;
            
            for (const city of neutralCities) {
                let minDist = Infinity;
                for (const unit of myUnits) {
                    const tile = this.getUnitTile(unit);
                    if (!tile) continue;
                    const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                    minDist = Math.min(minDist, dist);
                }
                const score = getCityStrategicVal(city) * 10 - minDist * 5;
                if (score > bestScore) {
                    bestScore = score;
                    bestCity = city;
                }
            }
            if (bestCity) return bestCity;
        }
        
        // 然后找敌方城市
        const enemyCities = this.game.map.tiles.filter(t => t.isCity && t.owner === 1 - this.playerId);
        if (enemyCities.length > 0) {
            const myUnits = this.game.players[this.playerId].units;

            const scored = enemyCities.map(city => {
                const threat = influenceMap ? influenceMap.getThreat(city) : { my: 0, enemy: 0 };
                const ratio = (threat.my + 1) / (threat.enemy + 1);

                let minDist = Infinity;
                const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                if (myBase) {
                    minDist = Utils.hexDistance(city.q, city.r, myBase.q, myBase.r);
                } else {
                    for (const unit of myUnits) {
                        const tile = this.getUnitTile(unit);
                        if (!tile) continue;
                        minDist = Math.min(minDist, Utils.hexDistance(tile.q, tile.r, city.q, city.r));
                    }
                }
                if (!isFinite(minDist)) minDist = 20;

                const strategicVal = getCityStrategicVal(city);

                const score = ratio * 1000 - minDist * 6 + strategicVal;
                return { city, score, ratio, minDist, threat };
            });

            scored.sort((a, b) => b.score - a.score);
            return scored[0].city;
        }
        
        // 最后找敌方基地
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
        return enemyBase || null;
    }
    
    // 评估基地威胁
    evaluateBaseThreat(influenceMap) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return 100;
        
        let threat = 0;
        const enemies = this.game.players[1 - this.playerId].units;
        
        enemies.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            
            const dist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
            const threatRange = enemy.stats.movement + (enemy.stats.range || 1);
            
            // 三层衰减：近身威胁高，远处衰减快
            let unitThreat = 0;
            if (dist <= threatRange) {
                // 一步可达：高威胁
                unitThreat = 40 + enemy.stats.attack * 1.0;
            } else if (dist <= threatRange + 1) {
                // 两回合可达：中威胁，按距离衰减
                unitThreat = (threatRange + 2 - dist) * 12;
            } else if (dist <= threatRange + 2) {
                // 三回合可达：低威胁，快速衰减
                unitThreat = Math.max(0, (threatRange + 4 - dist) * 3);
            }
            // 超过threatRange+2的完全忽略（缩小感知范围，避免远敌触发防守）
            
            const unitThreatWeight = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
            unitThreat *= unitThreatWeight;
            
            // 步兵接近基地极危险（能占领），但仅限3格内
            if (enemy.type === 'INFANTRY' && dist <= 3) unitThreat *= 2.0;
            
            // 忽略微小威胁（<5贡献）以避免大量远方敌军累积触发
            if (unitThreat >= 5) threat += unitThreat;
        });
        
        if (myBase.capturingPlayer === 1 - this.playerId) {
            threat += myBase.captureProgress * 10;
        }
        
        // 附近受严重威胁的己方城市也会拉高基地威胁（仅计入真正危险的城市）
        const allNearbyCities = this.game.map.tiles.filter(t =>
            t.isCity && t.owner === this.playerId
        );
        let cityContributionTotal = 0;
        for (const city of allNearbyCities) {
            const distToBase = Utils.hexDistance(city.q, city.r, myBase.q, myBase.r);
            if (distToBase > 4) continue; // 仅基地周边4格内的城市计入，更远的不算基地威胁
            if (distToBase === 0) continue; // 跳过基地自身（已在上方单独计算）
            
            const cityThreat = this.getCityThreatLevel(city);
            const isCaptured = city.capturingPlayer !== undefined && city.capturingPlayer !== null && city.capturingPlayer !== this.playerId;
            
            // 仅当城市真正面临威胁时才计入（威胁>15 或 正在被占）
            if (cityThreat < 15 && !isCaptured) continue;
            
            const decay = Math.max(0.1, 1 - distToBase * 0.22);
            // 被占领的城市计入大幅贡献；仅受威胁的城市计入较小贡献
            let contrib = isCaptured ? cityThreat * 1.0 * decay : cityThreat * 0.25 * decay;
            
            // 类型调整
            if (city.cityType === 'missile' || city.cityType === 'supply') contrib *= 1.0;
            else if (city.cityType === 'metropolis') contrib *= 0.7;
            else contrib *= 0.5;
            
            cityContributionTotal += contrib;
        }
        // 限制城市总贡献不超过 40，避免前线多城叠加导致威胁虚高
        threat += Math.min(40, cityContributionTotal);
        
        return Math.min(100, threat);
    }
    
    getCityThreatLevel(city) {
        const enemies = this.game.players[1 - this.playerId].units;
        let threat = 0;
        enemies.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
            if (dist <= 6) {
                threat += Math.max(0, (7 - dist) * 5);
            }
        });
        return Math.min(80, threat); // 提升上限 50→80
    }
    
    // 评估扩张机会
    evaluateExpansionOpportunity(influenceMap) {
        let value = 0;
        
        // 中立城市价值
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        neutralCities.forEach(city => {
            const threat = influenceMap.getThreat(city);
            const isSafe = threat.my >= threat.enemy;
            
            // 安全的中立城市价值高（提升以鼓励稳健扩张）
            if (isSafe) {
                value += 40;
            } else if (threat.my > threat.enemy * 0.5) {
                value += 10;
            }
        });
        
        // 有足够步兵才能扩张
        const infantryCount = this.game.players[this.playerId].units.filter(u => u.type === 'INFANTRY').length;
        if (infantryCount < 2) {
            value *= 0.5;
        }
        
        return Math.min(100, value);
    }
    
    // 评估进攻机会
    evaluateAttackOpportunity(influenceMap) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
        if (!enemyBase) return 0;
        
        // 检查敌方剩余城市数：城多时不急于攻基地
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && !t.isBase && t.owner === 1 - this.playerId
        ).length;
        
        // 城多时大幅降低 attackValue，让战略层优先选择 EXPAND/PRESSURE
        if (enemyCities >= 4) return 0;       // 4座以上城：绝不进攻基地
        if (enemyCities >= 2) return 10;       // 2-3座城：微乎其微
        
        let value = 0;
        
        // 检查敌方基地防守强度
        const threat = influenceMap.getThreat(enemyBase);
        if (threat.my > threat.enemy * 1.2) {
            value += 40; // 我方有优势
        }
        
        // 检查我方重装力量
        const myUnits = this.game.players[this.playerId].units;
        const heavyCount = myUnits.filter(u => u.type === 'HEAVY_TANK' || u.type === 'TANK').length;
        const rangedCount = myUnits.filter(u => u.type === 'ARTILLERY' || u.type === 'BOMBER' || u.type === 'HOWITZER' || u.type === 'LIGHT_ARTILLERY').length;
        
        value += heavyCount * 10;
        value += rangedCount * 8;
        
        // 检查距离
        let minDist = Infinity;
        myUnits.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (tile) {
                const dist = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
                minDist = Math.min(minDist, dist);
            }
        });
        
        if (minDist <= 4) value += 30;
        else if (minDist <= 6) value += 15;
        
        // 是否有步兵可以占领
        const hasInfantryNear = myUnits.some(u => {
            if (u.type !== 'INFANTRY') return false;
            const tile = this.getUnitTile(u);
            if (!tile) return false;
            return Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r) <= 5;
        });
        
        if (hasInfantryNear) value += 20;
        
        return Math.min(100, value);
    }
    
    // 计算军力比
    calculateForceRatio(player, enemy) {
        let myPower = 0, enemyPower = 0;
        
        player.units.forEach(unit => {
            const efficiency = Math.sqrt(unit.currentHealth / unit.stats.health);
            myPower += unit.stats.cost * efficiency;
        });
        
        enemy.units.forEach(unit => {
            const efficiency = Math.sqrt(unit.currentHealth / unit.stats.health);
            enemyPower += unit.stats.cost * efficiency;
        });
        
        return myPower / Math.max(1, enemyPower);
    }
    
    // 【新增】评估经济状况
    evaluateEconomy(player, enemy) {
        let myIncome = 0, enemyIncome = 0;
        
        this.game.map.tiles.forEach(tile => {
            let income = 0;
            if (tile.isCity || tile.isBase) {
                if (tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
                    income = CONFIG.CITY_CONFIG[tile.cityType].income;
                } else if (tile.isBase) {
                    income = CONFIG.INCOME.BASE;
                } else {
                    income = CONFIG.INCOME.CITY;
                }
            } else {
                income = tile.income || 0;
            }
            
            if (tile.owner === this.playerId || (tile.isBase && tile.baseOwner === this.playerId)) {
                myIncome += income;
            } else if (tile.owner === 1 - this.playerId || (tile.isBase && tile.baseOwner === 1 - this.playerId)) {
                enemyIncome += income;
            }
        });
        
        return {
            myIncome,
            enemyIncome,
            incomeRatio: myIncome / Math.max(1, enemyIncome),
            myMoney: player.money,
            enemyMoney: enemy.money
        };
    }
    
    // 创建战略计划
    createStrategicPlan(mode, context, target, reason) {
        const plan = {
            mode,
            context,
            target,              // 战略目标位置
            reason,              // 决策原因
            productionPriority: this.getProductionPriority(mode),
            targetPriority: this.getTargetPriority(mode),
            riskTolerance: this.getRiskTolerance(mode),
            // 额外信息供UI显示
            baseThreat: context.baseThreat || 0,
            expansionOpportunity: context.expansionValue || 0,
            attackOpportunity: context.attackValue || 0
        };
        
        console.log(`战略决策: ${mode} - ${reason}`);
        if (target) {
            console.log(`  目标: (${target.q}, ${target.r}) ${target.isBase ? '基地' : target.isCity ? '城市' : '位置'}`);
        }
        return plan;
    }
    
    // 获取生产优先级 - 更加多样化的兵种配置
    getProductionPriority(mode) {
        let pri;
        switch (mode) {
            case 'DEFEND':
                pri = {
                    TANK: 0.20,
                    ARTILLERY: 0.18,
                    LIGHT_ARTILLERY: 0.12,
                    FIGHTER: 0.10,
                    INFANTRY: 0.15,
                    HEAVY_TANK: 0.22,
                    BOMBER: 0.18,
                    SUPPLY_TRUCK: 0.22
                };
                break;
            case 'EXPAND':
                pri = {
                    INFANTRY: 0.30,
                    TANK: 0.20,
                    FIGHTER: 0.15,
                    BOMBER: 0.12,
                    ARTILLERY: 0.10,
                    LIGHT_ARTILLERY: 0.08,
                    HEAVY_TANK: 0.10,
                    SUPPLY_TRUCK: 0.12
                };
                break;
            case 'ATTACK_CITY':
                pri = {
                    INFANTRY: 0.25,
                    HEAVY_TANK: 0.20,
                    BOMBER: 0.18,
                    TANK: 0.15,
                    ARTILLERY: 0.12,
                    FIGHTER: 0.10,
                    LIGHT_ARTILLERY: 0.08,
                    SUPPLY_TRUCK: 0.25
                };
                break;
            case 'PRESSURE':
            default:
                pri = {
                    INFANTRY: 0.25,
                    TANK: 0.18,
                    HEAVY_TANK: 0.18,
                    BOMBER: 0.15,
                    ARTILLERY: 0.12,
                    FIGHTER: 0.12,
                    LIGHT_ARTILLERY: 0.08,
                    SUPPLY_TRUCK: 0.24
                };
                break;
        }

        // 海战模式：注入海军单位权重（海军至上，权重全面超越陆军）
        if (this.game && this.game.gameMode === 'naval') {
            pri.DESTROYER = 0.35;     // 最高权重——快速机动、性价比高，海军核心
            pri.CRUISER = 0.30;       // 均衡型主力舰，对标/超越重坦
            pri.BATTLESHIP = 0.25;    // 火力核心，远程轰击
            pri.CARRIER = 0.22;       // 远程支援，超长射程
        }

        return pri;
    }
    
    // 获取目标优先级
    getTargetPriority(mode) {
        switch (mode) {
            case 'DEFEND':
                return { defendBase: 1.0, eliminateThreats: 0.8, holdPosition: 0.6 };
            case 'EXPAND':
                return { captureNeutral: 1.0, captureEnemy: 0.6, defend: 0.4 };
            case 'ATTACK_CITY':
                return { captureEnemy: 1.0, attackBase: 0.6, eliminateDefenders: 0.9, capture: 0.8 };  // 先夺城后攻基地
            case 'PRESSURE':
            default:
                return { captureEnemy: 0.9, damage: 0.8, position: 0.7, economy: 0.6 };  // 施压以夺城为核心
        }
    }
    
    // 获取风险容忍度
    getRiskTolerance(mode) {
        switch (mode) {
            case 'DEFEND': return 0.3;  // 保守
            case 'EXPAND': return 0.5;   // 中等
            case 'ATTACK_CITY': return 0.7; // 激进
            case 'PRESSURE': return 0.5;
            default: return 0.5;
        }
    }
    
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
}

// ========== 0.2 统一评估函数 ==========
class UnifiedEvaluator {
    constructor(game) {
        this.game = game;
        
        // 评估权重（文档建议值）
        this.weights = {
            alpha: 1.0,   // Material 物资价值
            beta: 0.8,    // HP_Remaining 剩余生命
            gamma: 0.6,   // Position_Value 位置价值
            delta: 1.2,   // Objective_Value 目标价值
            epsilon: 1.8  // Risk 风险惩罚（默认）
        };
        
        // 单位价值表
        this.unitValues = {
            INFANTRY: 30,
            TANK: 60,
            HEAVY_TANK: 90,
            ARTILLERY: 50,
            LIGHT_ARTILLERY: 55,
            FIGHTER: 80,
            BOMBER: 120
        };

        // 每类单位针对反击惩罚的缩放（可微调）
        this.unitEpsilon = {
            INFANTRY: 1.5,
            TANK: 1.8,
            HEAVY_TANK: 2.2,
            ARTILLERY: 2.5,
            LIGHT_ARTILLERY: 2.0,
            FIGHTER: 1.9,
            BOMBER: 2.0
        };

        // 城市/远程相关额外奖励（提升以强化城市防守意识）
        this.cityDefenderAttackBonus = 65;   // 对城市守军的普通打击奖励 (↑40→65)
        this.cityDefenderKillBonus = 55;     // 击杀城市守军额外奖励 (↑35→55)
        this.remoteAttackBonus = 20;         // 远程攻击通用奖励
        // 对城市守军 + 远程 + 击杀三者的叠加上限
        this.cityExtraCap = this.cityDefenderAttackBonus + this.cityDefenderKillBonus; // 65+55=120
    }
    
    // 评估游戏状态（相对于playerId）
    evaluate(state, playerId) {
        const myScore = this.evaluatePlayer(state, playerId);
        const enemyScore = this.evaluatePlayer(state, 1 - playerId);
        return myScore - enemyScore;
    }
    
    // 评估单个玩家的状态
    evaluatePlayer(state, playerId) {
        let material = 0;
        let hpRemaining = 0;
        let positionValue = 0;
        let objectiveValue = 0;
        
        const player = state.players[playerId];
        if (!player) return 0;
        
        // 遍历单位（数组格式）
        const units = player.units || [];
        for (const unit of units) {
            if (!unit || unit.currentHealth <= 0) continue;
            
            const value = this.unitValues[unit.type] || 50;
            const hpRatio = unit.currentHealth / (unit.stats?.health || 100);
            
            // 老兵/将领价值乘数：每级 +20%，将领额外 ×1.5
            let vetMult = 1 + (unit.level || 0) * 0.2;
            if (unit.isGeneral) vetMult += 0.5;
            
            // Material（计入老兵/将领加成）
            material += value * vetMult;
            
            // HP Remaining
            hpRemaining += value * hpRatio * vetMult;
            
            // Position Value（需要找到单位位置）
            const tiles = state.tiles || [];
            for (const tile of tiles) {
                if (tile.units && tile.units.some(u => u.id === unit.id)) {
                    positionValue += this.getTilePositionValue(tile, unit.type);
                    break;
                }
            }
        }
        
        // Objective Value（领土控制——按城市类型加权收入）
        const tiles = state.tiles || [];
        for (const tile of tiles) {
            if (tile.owner === playerId) {
                if (tile.isBase) objectiveValue += 150;
                else if (tile.isCity) {
                    let cityVal = 80;
                    if (tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
                        cityVal = Math.round(CONFIG.CITY_CONFIG[tile.cityType].income / 5);
                    }
                    objectiveValue += cityVal;
                }
                else objectiveValue += 5;
            }
        }
        
        // 金钱也是资产
        material += player.money * 0.3;
        
        return this.weights.alpha * material +
               this.weights.beta * hpRemaining +
               this.weights.gamma * positionValue +
               this.weights.delta * objectiveValue;
    }
    
    // 获取单位价值
    getUnitValue(unitType) {
        return this.unitValues[unitType] || 50;
    }
    
    // 评估地块位置价值
    getTilePositionValue(tile, unitType) {
        let value = 0;
        
        // 防御地形加成
        if (tile.isBase) value += 30;
        else if (tile.terrain === 'mountain') value += 20;
        else if (tile.isCity) value += 25;
        else if (tile.terrain === 'forest') value += 10;
        
        // 特定单位的地形偏好
        if (unitType === 'INFANTRY' && (tile.terrain === 'forest' || tile.terrain === 'mountain')) {
            value += 10;
        }
        if ((unitType === 'TANK' || unitType === 'HEAVY_TANK') && tile.terrain === 'land') {
            value += 5; // 平原利于坦克
        }
        
        return value;
    }
    
    // 评估动作的预期收益
    evaluateAction(simState, action, playerId, combatCalc) {
        let score = 0;
        
        if (action.type === 'ATTACK') {
            const attackerUnits = simState.players[playerId]?.units || [];
            const defenderUnits = simState.players[1 - playerId]?.units || [];
            const attacker = attackerUnits.find(u => u.id === action.attackerId);
            const defender = defenderUnits.find(u => u.id === action.defenderId);
            
            if (attacker && defender) {
                const attackerValue = this.unitValues[attacker.type] || 50;
                const defenderValue = this.unitValues[defender.type] || 50;
                
                // 造成的伤害价值
                const damageValue = (action.damage / defender.stats.health) * defenderValue;
                score += damageValue;
                
                // 击杀奖励（改为更高的质变奖励，1.0）
                if (action.defenderDies) {
                    score += defenderValue * 1.0;
                }
                
                // 反击损失惩罚（按单位类型分配权重）
                const counterLossValue = (action.counterDamage / attacker.stats.health) * attackerValue;
                // 对残血目标降低反击惩罚（快死的人不值得过分惧怕）
                const eps = this.unitEpsilon[attacker.type] || this.weights.epsilon;
                const defenderHpRatio = (defender.currentHealth || 0) / (defender.stats?.health || 100);
                const effectiveEps = defenderHpRatio < 0.3 ? eps * 0.6 : eps;
                score -= counterLossValue * effectiveEps;
                
                // 自己死亡大惩罚
                if (action.attackerDies) {
                    score -= attackerValue * 1.5;
                }
                
                // 远程与城市守军等统一由全局配置驱动，避免多处硬编码
                let extraBonus = 0;
                if (action.isRanged) {
                    extraBonus += AI_MOVE_COMBAT_CONFIG.COMBAT.RANGED_ATTACK_BONUS;
                }
                const defenderTile = this._findUnitTileInState(simState, defender.id);
                if (defenderTile && defenderTile.isCity) {
                    extraBonus += this.cityDefenderAttackBonus;
                    if (action.defenderDies) extraBonus += this.cityDefenderKillBonus;
                }
                extraBonus = Math.min(extraBonus, this.cityExtraCap);
                score += extraBonus;
            }
        } else if (action.type === 'MOVE') {
            // 移动到好地形加分
            const tiles = simState.tiles || [];
            const toTile = tiles.find(t => t.q === action.toQ && t.r === action.toR);
            if (toTile) {
                score += this.getTilePositionValue(toTile, action.unitType) * 0.5;
                
                // 占领价值：步兵占领城市的即时奖励提高到 +70（鼓励占领）
                if (action.unitType === 'INFANTRY' && toTile.owner !== playerId) {
                        if (toTile.isCity) score += 40;
                    else score += 10;
                }
            }
        } else if (action.type === 'CAPTURE') {
            // 占领/占领进度奖励（对基地分段奖励，鼓励坚持完成占领）
            const tiles = simState.tiles || [];
            let toTile = null;
            if (action.toTile) {
                toTile = tiles.find(t => t.q === action.toTile.q && t.r === action.toTile.r);
            } else if (action.toQ !== undefined && action.toR !== undefined) {
                toTile = tiles.find(t => t.q === action.toQ && t.r === action.toR);
            }
            if (toTile && toTile.isBase) {
                const baseDur = CONFIG.CAPTURE.BASE_DURABILITY || 20;
                const inc = CONFIG.CAPTURE.INFANTRY_CAPTURE_RATE || 5;
                const chunks = (inc * 4) / baseDur; // 每 25% 为一档
                score += 25 * chunks;
            }
        } else if (action.type === 'RECRUIT') {
            // 招募本身不直接评分，依赖后续状态评估
            score += this.unitValues[action.unitType] * 0.5;
        }
        
        return score;
    }

    // 辅助：在给定模拟状态中查找单位所在地块
    _findUnitTileInState(simState, unitId) {
        const tiles = simState.tiles || [];
        for (const tile of tiles) {
            if (tile.units && tile.units.some(u => u.id === unitId)) return tile;
        }
        return null;
    }
    
    // 评估动作序列的预期收益
    evaluateActionSequence(simState, actions, playerId, combatCalc) {
        let totalScore = 0;
        let currentState = simState;
        const snapshot = new GameStateSnapshot(this.game);
        
        for (const action of actions) {
            totalScore += this.evaluateAction(currentState, action, playerId, combatCalc);
            currentState = snapshot.applyActionToSim(currentState, action);
        }
        
        // 加上终态评估
        totalScore += this.evaluate(currentState, playerId) * 0.3;
        
        return totalScore;
    }
}

// ========== 1. 精确战斗计算器 ==========
class CombatCalculator {
    constructor(game) {
        this.game = game;
    }
    
    // 完整战斗预测（复现游戏公式）
    predictCombat(attacker, defender, attackerTile, defenderTile) {
        // 计算效能（平方根曲线）
        const attackerEfficiency = Math.sqrt(attacker.currentHealth / attacker.stats.health);
        const defenderEfficiency = Math.sqrt(defender.currentHealth / defender.stats.health);
        
        // 老兵/将领加成
        const attackerVetMult = attacker.getVeterancyMultiplier ? attacker.getVeterancyMultiplier(true) : 1;
        const defenderVetMult = defender.getVeterancyMultiplier ? defender.getVeterancyMultiplier(false) : 1;
        
        // 计算攻击者地形攻击加成
        let attackBonus = 0;
        if (attackerTile && CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain]) {
            const bonuses = CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain];
            if (bonuses[attacker.type]) {
                attackBonus = bonuses[attacker.type];
            }
        }
        // 步兵/特种兵 Lv2：森林/山地额外攻击加成
        if ((attacker.type === 'INFANTRY' || attacker.type === 'COMMANDO') && attackerTile && (attackerTile.terrain === 'forest' || attackerTile.terrain === 'mountain')) {
            if ((attacker._talentForestBonus || 0) > 0) {
                attackBonus += attacker._talentForestBonus;
            }
        }

        // 计算防御者地形防御加成
        let defenseBonus = 0;
        if (defenderTile.isBase) defenseBonus = 1.2;
        else if (defenderTile.terrain === 'mountain') defenseBonus = 0.8;
        else if (defenderTile.terrain === 'forest') defenseBonus = 0.3;
        else if (defenderTile.isCity) defenseBonus = 0.4;

        // 步兵/特种兵 Lv1：在己方领土上防御 +30%
        if ((defender.type === 'INFANTRY' || defender.type === 'COMMANDO') && defenderTile.owner === defender.owner) {
            const game = this.gameRef || (typeof this._gameRef !== 'undefined' ? this._gameRef : null);
            if (game) {
                const defPlayer = game.players[defender.owner];
                if (defPlayer && defPlayer.hasTalent && defPlayer.hasTalent('infantry', 1)) {
                    defenseBonus += CONFIG.TALENTS.infantry.levels[0].territoryDefBonus;
                }
            }
        }
        
        // 计算实际攻击力和防御力（加入老兵/将领系数 + 士气修正 + 天赋修正）
        const talentAtkBonus = (attacker._talentAtkBonus || 0);
        const talentDefBonus = (defender._talentDefBonus || 0);
        const moraleAtk = (attacker.moraleAtkMod || 0);
        const moraleDef = (defender.moraleDefMod || 0);
        const supplyAtkMod = (attacker._supplyAtkMod || 0);
        const supplyDefMod = (defender._supplyDefMod || 0);
        const weatherAtkMod = (attacker._weatherAtkMod || 0);
        const weatherDefMod = (defender._weatherDefMod || 0);
        let effectiveAttack = attacker.stats.attack * attackerVetMult * attackerEfficiency * (1 + attackBonus) * (1 + moraleAtk) * (1 + talentAtkBonus) * (1 + supplyAtkMod) * (1 + weatherAtkMod);
        // 兵种克制加成
        if (attacker.stats.bonusVs && attacker.stats.bonusVs[defender.type]) {
            effectiveAttack *= (1 + attacker.stats.bonusVs[defender.type]);
        }
        // 特种兵隐匿状态：攻击伤害翻倍（+100%）
        if (attacker.type === 'COMMANDO' && attacker._isHidden) {
            effectiveAttack *= 2;
        }
        const effectiveDefense = defender.stats.defense * defenderVetMult * defenderEfficiency * (1 + defenseBonus) * (1 + moraleDef) * (1 + talentDefBonus) * (1 + supplyDefMod) * (1 + weatherDefMod);
        
        // 计算伤害
        let damage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));

        // 航空天赋Lv3：空军受到地面部队伤害 -50%
        const isGroundUnit = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'HOWITZER', 'SUPPLY_TRUCK'].includes(attacker.type);
        const isAirUnit = ['FIGHTER', 'BOMBER'].includes(defender.type);
        if (isGroundUnit && isAirUnit && (defender._talentAviationGroundDr || 0) > 0) {
            damage = Math.max(1, Math.round(damage * (1 - defender._talentAviationGroundDr)));
        }

        // 特种兵隐匿状态：受到所有伤害降低80%
        if (defender.type === 'COMMANDO' && defender._isHidden) {
            damage = Math.max(1, Math.round(damage * 0.2));
        }
        
        // 计算距离和是否远程（天气可能限制射程）
        const distance = Utils.hexDistance(attackerTile.q, attackerTile.r, defenderTile.q, defenderTile.r);
        const baseRange = attacker.stats.range || 1;
        const range = attacker._weatherRangeCap > 0 ? Math.min(baseRange, attacker._weatherRangeCap) : baseRange;
        const minRange = attacker.stats.minRange || 1;
        // 最小射程检查：榴弹炮无法攻击距离小于 minRange 的目标
        if (distance < minRange) {
            return { damage: 0, counterDamage: 0, canKill: false, attackerDestroyed: false, targetDestroyed: false, blockedByMinRange: true };
        }
        const isRangedAttack = range > 1 && distance > 1;

        // 隐匿特种兵免疫远程攻击
        const defenderIsHiddenCommando = defender.type === 'COMMANDO' && defender._isHidden;
        if (defenderIsHiddenCommando && isRangedAttack) {
            return { damage: 0, counterDamage: 0, canKill: false, attackerDestroyed: false, targetDestroyed: false, blockedByStealth: true };
        }
        
        // 判断是否能击杀
        const canKill = damage >= defender.currentHealth;
        
        // 计算反击伤害（防御方攻击时也受老兵加成 + 天赋加成）
        // 榴弹炮无法反击（最小射程2，无法攻击邻格单位）
        let counterDamage = 0;
        const isArtillery = attacker.type === 'ARTILLERY';
        const defenderIsHowitzer = defender.type === 'HOWITZER';
        const defenderIsCarrier = defender.type === 'CARRIER';
        const attackerIsHiddenCommando = attacker.type === 'COMMANDO' && attacker._isHidden;
        const shouldCounter = !isRangedAttack && !(isArtillery && canKill) && !defenderIsHiddenCommando && !attackerIsHiddenCommando && !defenderIsHowitzer && !defenderIsCarrier;
        
        if (shouldCounter) {
            const defenderAttackVetMult = defender.getVeterancyMultiplier ? defender.getVeterancyMultiplier(true) : 1;
            const defenderTalentAtk = (defender._talentAtkBonus || 0);
            const defenderMoraleAtk = (defender.moraleAtkMod || 0);
            const effectiveCounterAttack = defender.stats.attack * defenderAttackVetMult * defenderEfficiency * (1 + defenderMoraleAtk) * (1 + defenderTalentAtk) * (1 + (defender._supplyAtkMod || 0)) * (1 + (defender._weatherAtkMod || 0));
            const attackerDefenseVetMult = attacker.getVeterancyMultiplier ? attacker.getVeterancyMultiplier(false) : 1;
            const attackerTalentDef = (attacker._talentDefBonus || 0);
            const attackerMoraleDef = (attacker.moraleDefMod || 0);
            const attackerDefense = attacker.stats.defense * attackerDefenseVetMult * attackerEfficiency * (1 + attackerMoraleDef) * (1 + attackerTalentDef) * (1 + (attacker._supplyDefMod || 0)) * (1 + (attacker._weatherDefMod || 0));
            
            let counterMultiplier = 0.6;
            let defenseMultiplier = 0.4;
            if (defender.type === 'ARTILLERY' || defender.type === 'BOMBER' || defender.type === 'LIGHT_ARTILLERY' || defender.type === 'HOWITZER' || defender.type === 'CARRIER') {
                counterMultiplier = 0.3;
                defenseMultiplier = 0.2;
            }
            counterDamage = Math.max(1, Math.round(effectiveCounterAttack * counterMultiplier - attackerDefense * defenseMultiplier));

            // 航空天赋Lv3：空军受到地面部队反击伤害 -50%
            const isAttackerAir = ['FIGHTER', 'BOMBER'].includes(attacker.type);
            const isDefenderGround = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'SUPPLY_TRUCK'].includes(defender.type);
            if (isAttackerAir && isDefenderGround && (attacker._talentAviationGroundDr || 0) > 0) {
                counterDamage = Math.max(1, Math.round(counterDamage * (1 - attacker._talentAviationGroundDr)));
            }
        }
        
        // 计算战后状态
        const defenderHPAfter = Math.max(0, defender.currentHealth - damage);
        const attackerHPAfter = Math.max(0, attacker.currentHealth - counterDamage);
        
        // 计算价值交换（单位价值 = 费用 × 血量比例）
        const defenderValueLost = (damage / defender.stats.health) * defender.stats.cost;
        const attackerValueLost = (counterDamage / attacker.stats.health) * attacker.stats.cost;
        const valueExchange = defenderValueLost - attackerValueLost;
        
        // 计算溅射伤害（轰炸机同格溅射 + 榴弹炮邻格溅射）
        let splashDamage = 0;
        let splashTargets = 0;
        if (attacker.stats.areaAttack && defenderTile.units) {
            const splashRate = (attacker._talentSplashRate !== null && attacker._talentSplashRate !== undefined)
                ? attacker._talentSplashRate
                : 0.40;
            defenderTile.units.forEach(unit => {
                if (unit !== defender && unit.owner !== attacker.owner) {
                    splashDamage += Math.max(1, Math.round(damage * splashRate));
                    splashTargets++;
                }
            });
        }
        // 榴弹炮6格邻格溅射预测（仅对邻格顶层敌军造成伤害）
        if (attacker.stats.howitzerSplash && this.game && this.game.map) {
            const neighbors = this.game.map.getNeighbors(defenderTile.q, defenderTile.r);
            for (const neighbor of neighbors) {
                if (!neighbor || !neighbor.units || neighbor.units.length === 0) continue;
                const topUnit = neighbor.units[0];
                if (topUnit.owner !== attacker.owner) {
                    if (topUnit.type === 'COMMANDO' && topUnit._isHidden) continue;
                    const perTargetDmg = this.game.calculateHowitzerSplashDamage
                        ? this.game.calculateHowitzerSplashDamage(attacker, topUnit, neighbor)
                        : Math.max(1, Math.round(damage * 0.40));
                    splashDamage += perTargetDmg;
                    splashTargets++;
                }
            }
        }
        
        return {
            damage,
            counterDamage,
            canKill,
            willDie: attackerHPAfter <= 0,
            defenderHPAfter,
            attackerHPAfter,
            valueExchange,
            isRangedAttack,
            splashDamage,
            splashTargets,
            // 综合评分：使用配置权重（v1.1）
            score: valueExchange
                + (canKill ? defender.stats.cost * AI_MOVE_COMBAT_CONFIG.COMBAT.KILL_BONUS_MULTIPLIER : 0)
                + splashDamage * AI_MOVE_COMBAT_CONFIG.COMBAT.SPLASH_WEIGHT
                + (isRangedAttack ? (AI_MOVE_COMBAT_CONFIG.COMBAT.RANGED_ATTACK_BONUS + (AI_MOVE_COMBAT_CONFIG.COMBAT.FRAGILE_RANGED_BONUS[attacker.type] || 0)) : 0)
        };
    }
    
    // 计算单位的威胁范围（移动+攻击）
    getThreatRange(unit, unitTile) {
        const movement = unit.movementLeft;
        const baseRange = unit.stats.range || 1;
        const attackRange = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        return movement + attackRange;
    }
    
    // 计算单位能否攻击到目标（考虑移动和最小射程）
    canReachAndAttack(unit, unitTile, targetTile) {
        const distance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        const baseRange = unit.stats.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats.minRange || 1;
        // 榴弹炮在雾天完全无法攻击（射程上限1 < 最小射程2）
        if (minRange > range) return false;
        const movement = unit.movementLeft;
        
        // 直接在攻击范围内
        if (distance >= minRange && distance <= range) {
            const requiredMovement = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'HOWITZER', 'BATTLESHIP'].includes(unit.type) ? 2 : 1;
            return movement >= requiredMovement;
        }
        
        // 需要移动后攻击
        const requiredMovement = distance - range;
        const attackCost = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'HOWITZER', 'BATTLESHIP'].includes(unit.type) ? 2 : 1;
        return movement >= requiredMovement + attackCost;
    }
    
    // 找到攻击目标的最佳位置
    findBestAttackPosition(unit, unitTile, targetTile, influenceMap = null) {
        const baseRange = unit.stats.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats.minRange || 1;
        // 榴弹炮在雾天完全无法攻击
        if (minRange > range) return null;
        const movement = unit.movementLeft;
        const attackCost = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'HOWITZER', 'BATTLESHIP'].includes(unit.type) ? 2 : 1;
        
        let bestPosition = null;
        let bestScore = -Infinity;
        
        // 如果已经在范围内，检查当前位置
        const currentDist = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        if (currentDist >= minRange && currentDist <= range && movement >= attackCost) {
            bestPosition = unitTile;
            bestScore = this.evaluateAttackPosition(unitTile, unit.type, influenceMap);
        }
        
        // 搜索所有可能的攻击位置
        for (const tile of this.game.map.tiles) {
            const distToTarget = Utils.hexDistance(tile.q, tile.r, targetTile.q, targetTile.r);
            if (distToTarget < minRange || distToTarget > range) continue;
            
            const distFromUnit = Utils.hexDistance(unitTile.q, unitTile.r, tile.q, tile.r);
            const moveCost = this.calculateMoveCost(unit, unitTile, tile);
            
            if (moveCost + attackCost > movement) continue;
            if (!this.game.map.isPassable(tile, unit)) continue;
            
            const score = this.evaluateAttackPosition(tile, unit.type, influenceMap) - moveCost * 2;
            if (score > bestScore) {
                bestScore = score;
                bestPosition = tile;
            }
        }
        
        return bestPosition;
    }
    
    // 评估攻击位置的优劣
    evaluateAttackPosition(tile, unitType, influenceMap = null) {
        let score = 0;
        
        // 地形攻击加成
        if (CONFIG.TERRAIN_ATTACK_BONUS[tile.terrain]) {
            const bonus = CONFIG.TERRAIN_ATTACK_BONUS[tile.terrain][unitType];
            if (bonus) score += bonus * 20;
        }
        
        // 地形防御加成（攻击后需要承受反击）
        if (tile.isBase) score += 24;
        else if (tile.terrain === 'mountain') score += 16;
        else if (tile.terrain === 'forest') score += 6;
        else if (tile.isCity) score += 8;
        
        // 【ZOC走位保护】脆弱单位远离敌方火力覆盖区，肉盾单位上前掩护
        if (influenceMap != null) {
            const threat = influenceMap.getThreat(tile);
            
            if (['ARTILLERY', 'BOMBER'].includes(unitType)) {
                // 如果该地块敌方火力威胁大，大幅惩罚！强制要求站在肉盾后面打人
                if (threat.enemy > threat.my) {
                    score -= (threat.enemy - threat.my) * 3; // 致命惩罚
                } else if (threat.enemy > 0) {
                    score -= threat.enemy * 1.5;
                }
            } else if (['INFANTRY', 'TANK', 'HEAVY_TANK'].includes(unitType)) {
                // 鼓励近战/肉盾单位移动到有敌方火力的点，充当前排
                if (threat.enemy > 0) {
                    score += threat.enemy * 0.5; // 前排奖励
                }
            }
        }

        return score;
    }
    
    // 计算移动代价（简化版A*）
    calculateMoveCost(unit, from, to) {
        const distance = Utils.hexDistance(from.q, from.r, to.q, to.r);
        // 简化：按直线距离计算，山地和森林额外代价
        let baseCost = distance;
        if (to.terrain === 'mountain' && (unit.type === 'TANK' || unit.type === 'HEAVY_TANK' || unit.type === 'ARTILLERY' || unit.type === 'HOWITZER' || unit.type === 'SUPPLY_TRUCK')) {
            baseCost += 1;
        }
        if (to.terrain === 'forest' && (unit.type === 'TANK' || unit.type === 'HEAVY_TANK' || unit.type === 'SUPPLY_TRUCK')) {
            baseCost += 1;
        }
        return baseCost;
    }
}

// ========== 2. 静态评估器 - 局势评分（增强版） ==========
class PositionEvaluator {
    constructor(game) {
        this.game = game;
        this.combatCalc = new CombatCalculator(game);
    }
    
    // 综合评估函数
    evaluate(playerId) {
        const player = this.game.players[playerId];
        const opponent = this.game.players[1 - playerId];
        
        let score = 0;
        
        // 1. 军事力量 (35%)
        score += this.evaluateMilitaryPower(player, opponent) * 0.35;
        
        // 2. 经济实力 (25%)
        score += this.evaluateEconomy(player, opponent) * 0.25;
        
        // 3. 战略控制 (20%)
        score += this.evaluateStrategicControl(playerId) * 0.20;
        
        // 4. 战术态势 (15%)
        score += this.evaluateTacticalPosition(player, opponent) * 0.15;
        
        // 5. 胜利接近度 (5%)
        score += this.evaluateVictoryProximity(playerId) * 0.05;
        
        return score;
    }
    
    // 军事力量评估（考虑单位有效战斗力）
    evaluateMilitaryPower(player, opponent) {
        let myPower = 0;
        let enemyPower = 0;
        
        player.units.forEach(unit => {
            myPower += this.getUnitCombatValue(unit);
        });
        
        opponent.units.forEach(unit => {
            enemyPower += this.getUnitCombatValue(unit);
        });
        
        if (myPower + enemyPower === 0) return 0;
        return ((myPower - enemyPower) / (myPower + enemyPower)) * 100;
    }
    
    // 计算单位有效战斗价值
    getUnitCombatValue(unit) {
        const healthRatio = unit.currentHealth / unit.stats.health;
        const efficiency = Math.sqrt(healthRatio);
        
        // 老兵/将领加成
        let vetMult = 1 + (unit.level || 0) * CONFIG.VETERANCY.ATTACK_BONUS;
        if (unit.isGeneral) vetMult += 0.8; // 将领额外强化
        
        // 基础战斗力
        const basePower = (unit.stats.attack * efficiency + unit.stats.defense * efficiency * 0.5) * vetMult;
        
        // 特殊能力加成
        let specialBonus = 1.0;
        if (unit.stats.range > 1) specialBonus += 0.3; // 远程优势
        if (unit.stats.areaAttack) specialBonus += 0.4; // 范围攻击
        if (unit.stats.killRefund) specialBonus += 0.2; // 连击能力
        if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') specialBonus += 0.5; // 占领能力
        // 隐匿特种兵：高爆发偷袭价值
        if (unit.type === 'COMMANDO' && unit._isHidden) specialBonus += 0.6; // 双倍伤害+无反击+80%减伤
        if (unit.isGeneral) specialBonus += 0.4; // 将领光环+回血价值
        
        // 费用效率加权
        const costWeight = Math.sqrt(unit.stats.cost / 100);
        
        return basePower * specialBonus * costWeight;
    }
    
    // 经济实力评估
    evaluateEconomy(player, opponent) {
        const myIncome = this.calculateIncome(player.id);
        const enemyIncome = this.calculateIncome(opponent.id);
        const myMoney = player.money;
        const enemyMoney = opponent.money;
        
        // 收入是长期优势，现金是即时能力
        const myEconomy = myIncome * 5 + myMoney / 50;
        const enemyEconomy = enemyIncome * 5 + enemyMoney / 50;
        
        if (myEconomy + enemyEconomy === 0) return 0;
        return ((myEconomy - enemyEconomy) / (myEconomy + enemyEconomy)) * 100;
    }
    
    calculateIncome(playerId) {
        let income = 0;
        this.game.map.tiles.forEach(tile => {
            if (tile.owner === playerId) {
                // 敌军占领的城市/基地不提供收入（与player.js的collectIncome保持一致）
                if (tile.units && tile.units.length > 0 && tile.units[0].owner !== playerId) return;
                if ((tile.isCity || tile.isBase) && tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
                    income += CONFIG.CITY_CONFIG[tile.cityType].income;
                } else if (tile.isBase) income += CONFIG.INCOME.BASE;
                else if (tile.isCity) income += CONFIG.INCOME.CITY;
                else income += tile.income || 0;
            }
        });
        // 场景收入倍率
        const player = this.game.players[playerId];
        if (player && player._scenarioIncomeMult && player._scenarioIncomeMult !== 1) {
            income = Math.round(income * player._scenarioIncomeMult);
        }
        return income;
    }
    
    // 战略控制评估
    evaluateStrategicControl(playerId) {
        let score = 0;
        let myCities = 0, enemyCities = 0;
        
        this.game.map.tiles.forEach(tile => {
            if (tile.owner === playerId) {
                if (tile.isBase) score += 500;
                else if (tile.isCity) { score += 100; myCities++; }
            } else if (tile.owner === 1 - playerId) {
                if (tile.isBase) score -= 500;
                else if (tile.isCity) { score -= 100; enemyCities++; }
            }
        });
        
        // 城市数量优势额外加分
        score += (myCities - enemyCities) * 30;
        
        return Math.max(-100, Math.min(100, score / 10));
    }
    
    // 战术态势评估
    evaluateTacticalPosition(player, opponent) {
        let score = 0;
        
        player.units.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (!tile) return;
            
            // 地形优势
            score += this.getTerrainValue(tile, unit) * 2;
            
            // 支援态势
            const nearbyAllies = this.countNearbyAllies(tile, player.id);
            score += nearbyAllies * 3;
            
            // 威胁能力
            const threats = this.countThreatenedEnemies(unit, tile);
            score += threats * 4;
            
            // 受威胁程度（负分）
            const danger = this.countThreateningEnemies(unit, tile);
            score -= danger * 2;
        });
        
        opponent.units.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (!tile) return;
            
            score -= this.getTerrainValue(tile, unit) * 2;
            const nearbyAllies = this.countNearbyAllies(tile, opponent.id);
            score -= nearbyAllies * 3;
        });
        
        return Math.max(-100, Math.min(100, score));
    }
    
    // 胜利接近度评估
    evaluateVictoryProximity(playerId) {
        let score = 0;
        
        // 检查敌方基地的占领进度
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - playerId);
        if (enemyBase) {
            // 我方单位距离敌方基地的距离
            const myUnits = this.game.players[playerId].units;
            let minDist = Infinity;
            let hasInfantryNearby = false;
            
            myUnits.forEach(unit => {
                const tile = this.getUnitTile(unit);
                if (!tile) return;
                const dist = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
                minDist = Math.min(minDist, dist);
                if ((unit.type === 'INFANTRY' || unit.type === 'COMMANDO') && dist <= 3) hasInfantryNearby = true;
            });
            
            // 距离越近分数越高
            if (minDist < Infinity) {
                score += Math.max(0, 50 - minDist * 5);
            }
            if (hasInfantryNearby) score += 30;
            
            // 占领进度
            if (enemyBase.capturingPlayer === playerId) {
                score += (enemyBase.captureProgress / enemyBase.maxCaptureProgress) * 100;
            }
        }
        
        // 检查己方基地的威胁
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === playerId);
        if (myBase) {
            const enemyUnits = this.game.players[1 - playerId].units;
            enemyUnits.forEach(unit => {
                const tile = this.getUnitTile(unit);
                if (!tile) return;
                const dist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                if (dist <= 3) score -= 20;
                if ((unit.type === 'INFANTRY' || unit.type === 'COMMANDO') && dist <= 2) score -= 30;
            });
        }
        
        return Math.max(-100, Math.min(100, score));
    }
    
    // 获取地形价值
    getTerrainValue(tile, unit) {
        let value = 0;
        
        // 防御加成
        if (tile.isBase) value += 12;
        else if (tile.terrain === 'mountain') value += 8;
        else if (tile.terrain === 'forest') value += 3;
        else if (tile.isCity) value += 4;
        
        // 攻击加成
        if (CONFIG.TERRAIN_ATTACK_BONUS[tile.terrain]) {
            const bonus = CONFIG.TERRAIN_ATTACK_BONUS[tile.terrain][unit.type];
            if (bonus) value += bonus * 10;
        }
        
        return value;
    }
    
    // 辅助方法
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    countNearbyAllies(tile, playerId) {
        let count = 0;
        this.game.players[playerId].units.forEach(ally => {
            const allyTile = this.getUnitTile(ally);
            if (!allyTile || allyTile === tile) return;
            const dist = Utils.hexDistance(tile.q, tile.r, allyTile.q, allyTile.r);
            if (dist <= 2) count++;
        });
        return count;
    }
    
    countThreatenedEnemies(unit, fromTile) {
        let count = 0;
        const range = unit.stats.range || 1;
        const movement = unit.movementLeft;
        
        this.game.players[1 - unit.owner].units.forEach(enemy => {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) return;
            const dist = Utils.hexDistance(fromTile.q, fromTile.r, enemyTile.q, enemyTile.r);
            if (dist <= range + movement) count++;
        });
        return count;
    }
    
    countThreateningEnemies(unit, tile) {
        let count = 0;
        this.game.players[1 - unit.owner].units.forEach(enemy => {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) return;
            const range = enemy.stats.range || 1;
            const movement = enemy.movementLeft;
            const dist = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
            if (dist <= range + movement) count++;
        });
        return count;
    }
}


// ========== 3. 增强影响地图系统 ==========
class InfluenceMap {
    constructor(game) {
        this.game = game;
        this.map = new Map();
        this.threatMap = new Map(); // 威胁地图
        this.controlMap = new Map(); // 控制地图
    }
    
    // 生成完整的影响地图
    generate(playerId) {
        this.map.clear();
        this.threatMap.clear();
        this.controlMap.clear();
        
        // 初始化
        this.game.map.tiles.forEach(tile => {
            const key = this.getTileKey(tile);
            this.map.set(key, 0);
            this.threatMap.set(key, { my: 0, enemy: 0 });
            this.controlMap.set(key, 0);
        });
        
        const player = this.game.players[playerId];
        const opponent = this.game.players[1 - playerId];
        
        // 计算单位影响力
        player.units.forEach(unit => this.spreadUnitInfluence(unit, 1.0, playerId));
        opponent.units.forEach(unit => this.spreadUnitInfluence(unit, -1.0, playerId));
        
        // 计算战略点影响力
        this.game.map.tiles.forEach(tile => {
            if (tile.isBase) {
                const baseValue = tile.owner === playerId ? 50 : (tile.owner === 1 - playerId ? -50 : 10);
                this.spreadStrategicInfluence(tile, baseValue);
            } else if (tile.isCity) {
                // 提升城市的战略吸引力：己方 +20，敌方 -35，中立 +25
                const cityValue = tile.owner === playerId ? 20 : (tile.owner === 1 - playerId ? -35 : 25);
                this.spreadStrategicInfluence(tile, cityValue);
            }
        });
        
        // 生成威胁地图
        this.generateThreatMap(playerId);
    }
    
    // 扩散单位影响力（考虑实际移动能力）
    spreadUnitInfluence(unit, sign, playerId) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 基于单位实际战斗力计算影响力
        const efficiency = Math.sqrt(unit.currentHealth / unit.stats.health);
        const basePower = (unit.stats.attack + unit.stats.defense * 0.5) * efficiency;
        const range = unit.stats.movement + (unit.stats.range || 1);
        
        // 考虑地形的影响力扩散
        const visited = new Set();
        const queue = [{ tile: unitTile, distance: 0, cost: 0 }];
        visited.add(this.getTileKey(unitTile));
        
        while (queue.length > 0) {
            const { tile, distance, cost } = queue.shift();
            
            if (cost > range) continue;
            
            // 影响力随距离衰减
            const decay = Math.pow(0.65, distance);
            const influence = basePower * decay * sign;
            this.addInfluence(tile, influence);
            
            // 更新控制地图
            const controlKey = this.getTileKey(tile);
            const currentControl = this.controlMap.get(controlKey) || 0;
            this.controlMap.set(controlKey, currentControl + influence);
            
            // 扩散到邻居
            const neighbors = this.game.map.getNeighborTiles(tile.q, tile.r);
            for (const neighbor of neighbors) {
                const key = this.getTileKey(neighbor);
                if (visited.has(key)) continue;
                visited.add(key);
                
                // 计算移动代价
                let moveCost = 1;
                if (neighbor.terrain === 'water' && !['FIGHTER', 'BOMBER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type) && !unit._canEnterWater) {
                    continue; // 无法通过
                }
                if (neighbor.terrain === 'mountain' && ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'SUPPLY_TRUCK'].includes(unit.type)) {
                    moveCost = 2;
                }
                if (neighbor.terrain === 'forest' && ['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unit.type)) {
                    moveCost = 2;
                }
                
                queue.push({ tile: neighbor, distance: distance + 1, cost: cost + moveCost });
            }
        }
    }
    
    // 扩散战略点影响力
    spreadStrategicInfluence(centerTile, baseValue) {
        const maxRange = 4;
        
        this.game.map.tiles.forEach(tile => {
            const dist = Utils.hexDistance(centerTile.q, centerTile.r, tile.q, tile.r);
            if (dist <= maxRange) {
                const decay = Math.pow(0.7, dist);
                this.addInfluence(tile, baseValue * decay);
            }
        });
    }
    
    // 生成威胁地图
    generateThreatMap(playerId) {
        const player = this.game.players[playerId];
        const opponent = this.game.players[1 - playerId];
        
        // 计算己方威胁
        player.units.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (!tile) return;
            
            const threatRange = unit.movementLeft + (unit.stats.range || 1);
            const threatPower = unit.stats.attack * Math.sqrt(unit.currentHealth / unit.stats.health);
            
            this.game.map.tiles.forEach(t => {
                const dist = Utils.hexDistance(tile.q, tile.r, t.q, t.r);
                if (dist <= threatRange) {
                    const key = this.getTileKey(t);
                    const current = this.threatMap.get(key) || { my: 0, enemy: 0 };
                    const decay = Math.pow(0.8, dist);
                    current.my += threatPower * decay;
                    this.threatMap.set(key, current);
                }
            });
        });
        
        // 计算敌方威胁
        opponent.units.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (!tile) return;
            
            const threatRange = unit.stats.movement + (unit.stats.range || 1);
            const threatPower = unit.stats.attack * Math.sqrt(unit.currentHealth / unit.stats.health);
            
            this.game.map.tiles.forEach(t => {
                const dist = Utils.hexDistance(tile.q, tile.r, t.q, t.r);
                if (dist <= threatRange) {
                    const key = this.getTileKey(t);
                    const current = this.threatMap.get(key) || { my: 0, enemy: 0 };
                    const decay = Math.pow(0.8, dist);
                    current.enemy += threatPower * decay;
                    this.threatMap.set(key, current);
                }
            });
        });
    }
    
    // 获取格子的威胁信息
    getThreat(tile) {
        return this.threatMap.get(this.getTileKey(tile)) || { my: 0, enemy: 0 };
    }
    
    // 判断格子是否安全（己方威胁 > 敌方威胁）
    isSafe(tile) {
        const threat = this.getThreat(tile);
        return threat.my >= threat.enemy;
    }
    
    // 获取格子的争夺程度（双方威胁接近）
    getContestLevel(tile) {
        const threat = this.getThreat(tile);
        if (threat.my + threat.enemy === 0) return 0;
        return Math.min(threat.my, threat.enemy) / Math.max(threat.my, threat.enemy);
    }
    
    getInfluence(tile) {
        return this.map.get(this.getTileKey(tile)) || 0;
    }
    
    addInfluence(tile, value) {
        const key = this.getTileKey(tile);
        this.map.set(key, (this.map.get(key) || 0) + value);
    }
    
    getTileKey(tile) {
        return `${tile.q},${tile.r}`;
    }
    
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    // 获取最薄弱区域
    getWeakestAreas(count = 5) {
        const areas = Array.from(this.map.entries())
            .map(([key, value]) => {
                const [q, r] = key.split(',').map(Number);
                const tile = this.game.map.getTile(q, r);
                return { tile, influence: value };
            })
            .filter(a => a.tile && a.tile.terrain !== 'water')
            .sort((a, b) => a.influence - b.influence);
        
        return areas.slice(0, count).map(a => a.tile);
    }
    
    // 获取最有价值的进攻目标区域
    getBestAttackTargets(playerId, count = 5) {
        const targets = [];
        
        this.game.map.tiles.forEach(tile => {
            if (tile.terrain === 'water' && this.game.gameMode !== 'naval') return;
            
            const threat = this.getThreat(tile);
            const influence = this.getInfluence(tile);
            
            // 计算进攻价值
            let value = 0;
            
            // 敌方控制的战略点
            if (tile.owner === 1 - playerId) {
                if (tile.isBase) value += 1000;
                else if (tile.isCity) value += 300;
                else value += 20;
            } else if (tile.owner === null && tile.isCity) {
                value += 200; // 中立城市
            }
            
            // 我方威胁优势
            if (threat.my > threat.enemy) {
                value *= (1 + (threat.my - threat.enemy) / 50);
            }
            
            // 敌方单位存在
            if (tile.units && tile.units.length > 0 && tile.units[0].owner === 1 - playerId) {
                const enemyValue = tile.units.reduce((sum, u) => sum + u.stats.cost, 0);
                value += enemyValue * 0.5;
            }
            
            if (value > 0) {
                targets.push({ tile, value });
            }
        });
        
        targets.sort((a, b) => b.value - a.value);
        return targets.slice(0, count);
    }
}


// ========== 4. 战术协调器 - 最优攻击序列 ==========
class TacticalCoordinator {
    constructor(game, playerId) {
        this.game = game;
        this.playerId = playerId;
        this.combatCalc = new CombatCalculator(game);
    }

    // 允许 TacticalCoordinator 通过注入的 ai 访问记忆
    getRememberedTask(unit) {
        if (this.ai && typeof this.ai.getRememberedTask === 'function') {
            return this.ai.getRememberedTask(unit);
        }
        return null;
    }
    
    // 生成最优攻击计划
    generateAttackPlan(influenceMap) {
        const nowMs = performance.now();
        const myUnits = this.game.players[this.playerId].units.filter(u => u.movementLeft > 0 && (!u.vfxLockedUntil || u.vfxLockedUntil <= nowMs));
        const enemyUnits = this.game.players[1 - this.playerId].units;
        
        if (enemyUnits.length === 0) return [];
        
        // 评估所有可能的攻击
        const allAttacks = [];
        
        for (const attacker of myUnits) {
            const attackerTile = this.getUnitTile(attacker);
            if (!attackerTile) continue;
            
            // 榴弹炮：按目标格邻格敌军密度排序，优先评估集群中心
            let defendersToCheck = enemyUnits;
            if (attacker.type === 'HOWITZER') {
                const scored = enemyUnits.map(def => {
                    const dt = this.getUnitTile(def);
                    if (!dt) return { def, score: -1 };
                    let neighborEnemies = 0;
                    try {
                        const neighbors = this.game.map.getNeighbors(dt.q, dt.r);
                        for (const n of neighbors) {
                            if (n && n.units) neighborEnemies += n.units.filter(u => u.owner !== this.playerId).length;
                        }
                    } catch (e) {}
                    return { def, score: neighborEnemies };
                });
                scored.sort((a, b) => b.score - a.score);
                defendersToCheck = scored.map(s => s.def);
            }
            
            for (const defender of defendersToCheck) {
                const defenderTile = this.getUnitTile(defender);
                if (!defenderTile) continue;
                
                // 检查是否能攻击到
                if (!this.combatCalc.canReachAndAttack(attacker, attackerTile, defenderTile)) {
                    continue;
                }
                
                // 找到最佳攻击位置
                const bestPos = this.combatCalc.findBestAttackPosition(attacker, attackerTile, defenderTile, influenceMap);
                if (!bestPos) continue;
                
                // 预测战斗结果
                const prediction = this.combatCalc.predictCombat(attacker, defender, bestPos, defenderTile);
                
                // 计算攻击优先级分数
                const priority = this.calculateAttackPriority(attacker, defender, prediction, defenderTile, influenceMap, bestPos);
                
                allAttacks.push({
                    attacker,
                    attackerTile,
                    defender,
                    defenderTile,
                    attackPosition: bestPos,
                    prediction,
                    priority
                });
            }
        }
        
        // 按优先级排序
        allAttacks.sort((a, b) => b.priority - a.priority);
        
        // 生成不冲突的攻击序列
        return this.resolveAttackConflicts(allAttacks);
    }
    
    // 计算攻击优先级
    calculateAttackPriority(attacker, defender, prediction, defenderTile, influenceMap, attackerTile) {
        let priority = 0;
        
        // 1. 能击杀的优先（+500）
        if (prediction.canKill) {
            priority += 500;
            // 击杀高价值目标更优先
            priority += defender.stats.cost / 10;
            
            // 【重型坦克连击加成】如果有击杀返还行动力特性，极高优先去收割
            if (attacker.stats.killRefund) {
                priority += 1200; // 确保必定优先利用重型坦克的连击能力
            }
        }
        
        // 2. 会死亡的降低优先级
        if (prediction.willDie) {
            priority -= 300;
            // 但如果能换掉更贵的单位，仍可接受
            if (prediction.canKill && defender.stats.cost > attacker.stats.cost * 1.2) {
                priority += 200;
            }
        }
        
        // 3. 价值交换为正的优先（使用配置权重）
        priority += prediction.valueExchange * AI_MOVE_COMBAT_CONFIG.COMBAT.VALUE_EXCHANGE_WEIGHT;

        // 4. 远程攻击优先（使用配置）
        if (prediction.isRangedAttack) {
            priority += AI_MOVE_COMBAT_CONFIG.COMBAT.RANGED_ATTACK_BONUS;
        }
        
        // 5. 目标在战略位置
        if (defenderTile.isBase) priority += 200;
        else if (defenderTile.isCity) priority += 100;
        
        // 6. 目标血量低（容易击杀）
        const defenderHPPercent = defender.currentHealth / defender.stats.health;
        if (defenderHPPercent < 0.15) priority += 350;
        else if (defenderHPPercent < 0.25) priority += 200;
        else if (defenderHPPercent < 0.5) priority += 40;
        
        // 7. 攻击者是远程单位，优先使用（先手优势）
        if (attacker.type === 'ARTILLERY') priority += 50;
        if (attacker.type === 'BOMBER') priority += 60;
        if (attacker.type === 'HOWITZER') priority += 70;
        
        // 8. 集火加成（如果目标已经被其他单位选为目标）
        // 这会在resolveAttackConflicts中处理
        
        // 9. 溅射伤害加成（榴弹炮加大权重，优先攻击集群中心）
        if (prediction.splashTargets > 0) {
            const splashWeight = attacker.type === 'HOWITZER' ? 3.0 : 0.5;
            priority += prediction.splashDamage * splashWeight;
        }
        
        // 10. 榴弹炮集群中心加成：周围敌军越多，越优先攻击
        if (attacker.type === 'HOWITZER' && defenderTile) {
            try {
                const map = this.game.map;
                const neighbors = map.getNeighbors(defenderTile.q, defenderTile.r);
                let neighborEnemyCount = 0;
                for (const n of neighbors) {
                    if (n && n.units) {
                        neighborEnemyCount += n.units.filter(u => u.owner !== this.playerId).length;
                    }
                }
                if (neighborEnemyCount >= 1) {
                    priority += neighborEnemyCount * 200; // 每个邻格敌军+200，强力吸引炮火
                }
            } catch (e) {}
        }
        
        // 10. 补给线惩罚：攻击位置远离己方城市时减分
        if (attackerTile && CONFIG.SUPPLY) {
            const map = this.game.map;
            const ownCities = map.tiles.filter(t => (t.isCity || t.isBase) && t.owner === this.playerId);
            if (ownCities.length === 0) {
                priority -= 120;
            } else {
                let minDist = Infinity;
                for (const city of ownCities) {
                    const dist = Utils.hexDistance(attackerTile.q, attackerTile.r, city.q, city.r);
                    if (dist < minDist) minDist = dist;
                }
                if (minDist > CONFIG.SUPPLY.LOW_RANGE) priority -= 100;
                else if (minDist > CONFIG.SUPPLY.FULL_RANGE) priority -= 35;
            }
        }
        
        return priority;
    }
    
    // 解决攻击冲突，生成最终攻击序列
    resolveAttackConflicts(allAttacks) {
        const plan = [];
        const usedAttackers = new Set();
        const targetDamage = new Map(); // 追踪每个目标受到的累计伤害
        
        // 第一轮：选择高优先级、能击杀的攻击
        for (const attack of allAttacks) {
            if (usedAttackers.has(attack.attacker)) continue;
            
            // 检查目标是否已经被预期击杀
            const targetKey = `${attack.defenderTile.q},${attack.defenderTile.r}`;
            const accumulatedDamage = targetDamage.get(targetKey) || 0;
            const remainingHP = attack.defender.currentHealth - accumulatedDamage;
            
            if (remainingHP <= 0) continue; // 目标已经会被击杀
            
            // 更新预期伤害
            if (attack.prediction.damage > 0) {
                targetDamage.set(targetKey, accumulatedDamage + attack.prediction.damage);
            }
            
            // 重新评估是否能击杀（考虑之前的伤害）
            const canKillNow = attack.prediction.damage >= remainingHP;
            
            // 只有有利的攻击才加入计划
            if (attack.prediction.score > 0 || canKillNow) {
                plan.push({
                    ...attack,
                    canKillNow,
                    expectedRemainingHP: Math.max(0, remainingHP - attack.prediction.damage)
                });
                usedAttackers.add(attack.attacker);
            }
        }
        
        // 按攻击顺序优化（远程先攻击）
        plan.sort((a, b) => {
            // 远程单位优先
            const aRange = a.attacker.stats.range || 1;
            const bRange = b.attacker.stats.range || 1;
            if (aRange > 1 && bRange <= 1) return -1;
            if (bRange > 1 && aRange <= 1) return 1;
            
            // 然后按优先级
            return b.priority - a.priority;
        });
        
        return plan;
    }
    
    // 执行集火攻击（多个单位攻击同一目标）
    planFocusFire(targetTile, availableUnits, influenceMap) {
        if (!targetTile.units || targetTile.units.length === 0) return [];
        
        const defender = targetTile.units[0];
        const attacks = [];
        let remainingHP = defender.currentHealth;
        
        // 按攻击效率排序可用单位
        const rankedUnits = availableUnits
            .map(unit => {
                const unitTile = this.getUnitTile(unit);
                if (!unitTile) return null;
                if (!this.combatCalc.canReachAndAttack(unit, unitTile, targetTile)) return null;
                
                const bestPos = this.combatCalc.findBestAttackPosition(unit, unitTile, targetTile, influenceMap, influenceMap);
                if (!bestPos) return null;
                
                const prediction = this.combatCalc.predictCombat(unit, defender, bestPos, targetTile);
                
                return {
                    unit,
                    unitTile,
                    attackPosition: bestPos,
                    prediction,
                    efficiency: prediction.damage / (prediction.counterDamage + 1) // 伤害效率
                };
            })
            .filter(x => x !== null)
            .sort((a, b) => {
                // 远程优先
                const aRange = a.unit.stats.range || 1;
                const bRange = b.unit.stats.range || 1;
                if (aRange > 1 && bRange <= 1) return -1;
                if (bRange > 1 && aRange <= 1) return 1;
                // 然后按效率
                return b.efficiency - a.efficiency;
            });
        
        // 选择足够击杀目标的单位
        for (const ranked of rankedUnits) {
            if (remainingHP <= 0) break;
            
            // 跳过会自杀的攻击（除非能换掉高价值目标）
            if (ranked.prediction.willDie && !ranked.prediction.canKill) {
                if (defender.stats.cost < ranked.unit.stats.cost) continue;
            }
            
            attacks.push(ranked);
            remainingHP -= ranked.prediction.damage;
        }
        
        return attacks;
    }
    
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    // 【新增】轰炸机溅射最大化算法 - 寻找单位堆叠点
    findBestBomberTarget(bomber, bomberTile) {
        const enemies = this.game.players[1 - this.playerId].units;
        let bestTarget = null;
        let bestScore = -Infinity;
        
        // 计算每个敌方单位所在格子的"密度值"
        const densityMap = new Map();
        
        enemies.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            
            const key = `${tile.q},${tile.r}`;
            if (!densityMap.has(key)) {
                densityMap.set(key, {
                    tile,
                    units: [],
                    totalValue: 0,
                    totalDamage: 0
                });
            }
            
            const data = densityMap.get(key);
            data.units.push(enemy);
            data.totalValue += enemy.stats.cost;
        });
        
        // 评估每个堆叠点
        for (const [key, data] of densityMap) {
            // 检查轰炸机是否能到达
            const dist = Utils.hexDistance(bomberTile.q, bomberTile.r, data.tile.q, data.tile.r);
            const baseRange = bomber.stats.range || 2;
            const range = bomber._weatherRangeCap > 0 ? Math.min(baseRange, bomber._weatherRangeCap) : baseRange;
            const movement = bomber.movementLeft;
            
            if (dist > movement + range) continue;
            if (dist <= range && movement < 2) continue; // 轰炸机攻击需要2移动力
            
            // 计算预期伤害
            const mainTarget = data.units[0];
            const prediction = this.combatCalc.predictCombat(bomber, mainTarget, bomberTile, data.tile);
            
            // 溅射伤害计算: 100% + 40% * (额外单位数)
            const splashMultiplier = 1 + 0.4 * (data.units.length - 1);
            const totalDamage = prediction.damage * splashMultiplier;
            
            // 综合评分: 总伤害 + 单位价值 + 击杀奖励
            let score = totalDamage * 5;
            score += data.totalValue * 0.3;
            
            // 如果能击杀主目标，额外加分
            if (prediction.canKill) score += mainTarget.stats.cost;
            
            // 多目标加成
            score += (data.units.length - 1) * 100;
            
            if (score > bestScore) {
                bestScore = score;
                bestTarget = {
                    tile: data.tile,
                    units: data.units,
                    prediction,
                    splashMultiplier,
                    expectedTotalDamage: totalDamage,
                    score
                };
            }
        }
        
        return bestTarget;
    }
    
    // 【新增】火炮安全距离计算 - 动态风筝策略
    findSafeArtilleryPosition(artillery, artilleryTile, targetTile) {
        const range = artillery.stats.range || 2;
        const minRange = artillery.stats.minRange || 1;
        const movement = artillery.movementLeft;
        const enemies = this.game.players[1 - this.playerId].units;
        
        // 计算所有敌方地面单位的威胁范围
        const threatPositions = [];
        enemies.forEach(enemy => {
            if (enemy.type === 'FIGHTER' || enemy.type === 'BOMBER') return; // 忽略空军
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) return;
            
            const enemyRange = enemy.stats.range || 1;
            const enemyMovement = enemy.stats.movement; // 使用满移动力
            threatPositions.push({
                tile: enemyTile,
                threatRange: enemyMovement + enemyRange
            });
        });
        
        let bestPosition = null;
        let bestScore = -Infinity;
        
        // 遍历所有可移动位置
        for (const tile of this.game.map.tiles) {
            if (!this.game.map.isPassable(tile, artillery)) continue;
            
            const distFromCurrent = Utils.hexDistance(artilleryTile.q, artilleryTile.r, tile.q, tile.r);
            if (distFromCurrent > movement) continue;
            
            const distToTarget = Utils.hexDistance(tile.q, tile.r, targetTile.q, targetTile.r);
            if (distToTarget < minRange || distToTarget > range) continue; // 必须在有效射程内
            
            // 计算安全分数
            let safetyScore = 0;
            let minThreatDistance = Infinity;
            
            for (const threat of threatPositions) {
                const distToThreat = Utils.hexDistance(tile.q, tile.r, threat.tile.q, threat.tile.r);
                minThreatDistance = Math.min(minThreatDistance, distToThreat);
                
                // 如果在敌人威胁范围内，大幅减分
                if (distToThreat <= threat.threatRange) {
                    safetyScore -= 100 * (threat.threatRange - distToThreat + 1);
                } else {
                    // 距离敌人越远越安全
                    safetyScore += (distToThreat - threat.threatRange) * 10;
                }
            }
            
            // 理想距离是恰好3格（超出大多数地面单位1回合攻击范围）
            const idealDistance = 3;
            if (minThreatDistance >= idealDistance) {
                safetyScore += 50;
            }
            
            // 地形加成
            if (tile.terrain === 'mountain') safetyScore += 30;
            else if (tile.terrain === 'forest') safetyScore += 15;
            else if (tile.isCity) safetyScore += 20;
            
            // 靠近友军更安全
            const myUnits = this.game.players[this.playerId].units;
            let allySupport = 0;
            myUnits.forEach(ally => {
                if (ally === artillery) return;
                const allyTile = this.getUnitTile(ally);
                if (!allyTile) return;
                const distToAlly = Utils.hexDistance(tile.q, tile.r, allyTile.q, allyTile.r);
                if (distToAlly <= 2) allySupport += 20;
            });
            safetyScore += allySupport;
            
            if (safetyScore > bestScore) {
                bestScore = safetyScore;
                bestPosition = tile;
            }
        }
        
        return bestPosition;
    }
}

// ========== 5. Beam Search 决策引擎 ==========
/**
 * BeamSearchEngine - 战术层决策搜索引擎
 * 替代贪心算法，实现多步前瞻搜索
 * 
 * 核心思想：
 * 1. 每轮从所有可行动单位生成候选动作
 * 2. 使用 UnifiedEvaluator 评分
 * 3. 保留 top-K 动作序列继续搜索
 * 4. 输出最优动作序列供执行
 */
class BeamSearchEngine {
    constructor(game, playerId) {
        this.game = game;
        this.playerId = playerId;
        this.stateSnapshot = new GameStateSnapshot(game);
        this.evaluator = new UnifiedEvaluator(game, playerId);
        this.combatCalc = new CombatCalculator(game);
        
        // Beam Search 参数
        this.config = {
            beamWidth: 8,           // 每组保留候选数
            globalTopM: 30,         // 全局保留最优序列数
            maxDepth: 3,            // 最大搜索深度（回合数）
            pruneThreshold: 0.7,    // 剪枝阈值（得分低于最高分的70%则剪枝）
            timeLimit: 2000,        // 搜索时间限制(ms)
            priorityThreshold: 0.3  // 动作优先级阈值（低于最高分30%的不考虑）
        };
        
        // 搜索统计
        this.stats = {
            nodesExplored: 0,
            maxDepthReached: 0,
            prunedBranches: 0,
            searchTime: 0
        };
    }
    
    /**
     * 执行 Beam Search，返回最优动作序列
     * @param {Object} strategicContext - 战略层提供的上下文
     * @returns {Array} 最优动作序列
     */
    search(strategicContext) {
        const startTime = Date.now();
        this.stats = { nodesExplored: 0, maxDepthReached: 0, prunedBranches: 0, searchTime: 0 };
        
        // 创建初始状态
        const initialState = this.stateSnapshot.createSimulationState();
        const initialScore = this.evaluator.evaluate(initialState, this.playerId);
        
        // 初始化 beam：每个元素是 { state, actions, score, unitsActed }
        let beam = [{
            state: initialState,
            actions: [],
            score: initialScore,
            unitsActed: new Set()
        }];
        
        // 迭代搜索
        for (let depth = 0; depth < this.config.maxDepth; depth++) {
            // 检查时间限制
            if (Date.now() - startTime > this.config.timeLimit) {
                console.log(`[BeamSearch] 时间限制达到，搜索深度: ${depth}`);
                break;
            }
            
            const nextBeam = [];
            
            // 对 beam 中每个状态展开
            for (const node of beam) {
                // 生成候选动作
                const candidates = this.generateCandidateActions(node, strategicContext);
                
                if (candidates.length === 0) {
                    // 没有更多动作，保留当前节点
                    nextBeam.push(node);
                    continue;
                }
                
                // 评估每个候选动作
                for (const action of candidates) {
                    this.stats.nodesExplored++;
                    
                    // 创建新状态
                    const newState = this.stateSnapshot.cloneSimState(node.state);
                    this.stateSnapshot.applyActionToSim(newState, action);
                    
                    // 评估新状态
                    const newScore = this.evaluator.evaluate(newState, this.playerId);
                    
                    // 创建新的搜索节点
                    const newUnitsActed = new Set(node.unitsActed);
                    if (action.unit) {
                        newUnitsActed.add(action.unit.id);
                    }
                    
                    nextBeam.push({
                        state: newState,
                        actions: [...node.actions, action],
                        score: newScore,
                        unitsActed: newUnitsActed
                    });
                }
            }
            
            if (nextBeam.length === 0) break;
            
            // 按分数排序，保留 top globalTopM
            nextBeam.sort((a, b) => b.score - a.score);
            
            // 剪枝：移除分数过低的
            const maxScore = nextBeam[0].score;
            const pruneLimit = maxScore * this.config.pruneThreshold;
            
            beam = nextBeam.filter(node => node.score >= pruneLimit)
                           .slice(0, this.config.globalTopM);
            
            this.stats.prunedBranches += nextBeam.length - beam.length;
            this.stats.maxDepthReached = depth + 1;
        }
        
        this.stats.searchTime = Date.now() - startTime;
        
        console.log(`[BeamSearch] 搜索完成: 
            节点: ${this.stats.nodesExplored}, 
            深度: ${this.stats.maxDepthReached}, 
            剪枝: ${this.stats.prunedBranches}, 
            耗时: ${this.stats.searchTime}ms`);
        
        // 返回最优序列
        if (beam.length > 0) {
            const best = beam[0];
            console.log(`[BeamSearch] 最优序列: ${best.actions.length}个动作, 分数: ${best.score.toFixed(1)}`);
            return best.actions;
        }
        
        return [];
    }
    
    /**
     * 生成候选动作
     * @param {Object} node - 当前搜索节点
     * @param {Object} strategicContext - 战略上下文
     * @returns {Array} 候选动作列表
     */
    generateCandidateActions(node, strategicContext) {
        const candidates = [];
        const state = node.state;
        const myUnits = state.players[this.playerId].units;
        
        // 获取未行动的单位
        const availableUnits = myUnits.filter(unit => 
            !node.unitsActed.has(unit.id) && 
            !unit.hasActed &&
            unit.currentHealth > 0
        );
        
        // 按优先级分组生成动作
        const actionGroups = {
            attack: [],      // 攻击动作
            capture: [],     // 占领动作
            move: [],        // 移动动作
            recruit: []      // 招募动作
        };
        
        // 为每个可行动单位生成动作
        for (const unit of availableUnits) {
            const unitTile = this.findUnitTile(state, unit);
            if (!unitTile) continue;
            
            // 1. 生成攻击动作
            const attackActions = this.generateAttackActions(state, unit, unitTile, strategicContext);
            actionGroups.attack.push(...attackActions);
            
            // 2. 生成占领动作（步兵/特种兵）
            if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                const captureActions = this.generateCaptureActions(state, unit, unitTile);
                actionGroups.capture.push(...captureActions);
            }
            
            // 3. 生成移动动作
            const moveActions = this.generateMoveActions(state, unit, unitTile, strategicContext);
            actionGroups.move.push(...moveActions);
        }
        
        // 4. 生成招募动作
        const recruitActions = this.generateRecruitActions(state, strategicContext);
        actionGroups.recruit.push(...recruitActions);
        
        // 合并并按优先级筛选
        const allActions = [
            ...actionGroups.attack,
            ...actionGroups.capture,
            ...actionGroups.recruit,
            ...actionGroups.move
        ];
        
        // 按评分排序
        allActions.sort((a, b) => b.score - a.score);
        
        // 应用优先级阈值剪枝
        if (allActions.length > 0) {
            const maxActionScore = allActions[0].score;
            const threshold = maxActionScore * (1 - this.config.priorityThreshold);
            
            return allActions.filter(a => a.score >= threshold)
                            .slice(0, this.config.beamWidth * 4);
        }
        
        return allActions;
    }
    
    /**
     * 生成攻击动作
     */
    generateAttackActions(state, unit, unitTile, strategicContext) {
        const actions = [];
        const enemyUnits = state.players[1 - this.playerId].units.filter(e => e.currentHealth > 0);
        const baseRange = unit.stats?.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats?.minRange || 1;
        // 榴弹炮在雾天完全无法攻击
        if (minRange > range) return [];
        const movement = unit.movementLeft || unit.stats?.movement || 2;
        
        // 获取可到达的位置
        const reachableTiles = this.getReachableTiles(state, unit, unitTile, movement);
        
        for (const moveTile of reachableTiles) {
            for (const enemy of enemyUnits) {
                const enemyTile = this.findUnitTile(state, enemy);
                if (!enemyTile) continue;
                
                const dist = Utils.hexDistance(moveTile.q, moveTile.r, enemyTile.q, enemyTile.r);
                if (dist < minRange || dist > range) continue;
                
                // 预测战斗结果
                const combatResult = this.combatCalc.predictCombat(unit, enemy, moveTile, enemyTile);
                if (!combatResult) continue;
                
                // 计算动作评分
                let score = 0;
                
                // 基础分：造成伤害 - 受到伤害
                score += (combatResult.damage || 0) * this.evaluator.getUnitValue(enemy.type);
                score -= (combatResult.counterDamage || 0) * this.evaluator.getUnitValue(unit.type);
                
                // 击杀加成
                if (combatResult.canKill) {
                    score += this.evaluator.getUnitValue(enemy.type) * 0.5;
                }
                
                // 战略优先级加成
                if (strategicContext.mode === 'DEFEND' && this.isNearBase(enemyTile, this.playerId)) {
                    score += 200; // 防守时优先攻击靠近基地的敌人
                }
                
                // 高价值目标加成
                if (['HEAVY_TANK', 'BOMBER', 'HOWITZER'].includes(enemy.type)) {
                    score += 50;
                }
                
                // 残血目标加成
                if (enemy.currentHealth < enemy.stats.health * 0.3) {
                    score += 100;
                }

                // 榴弹炮溅射集群加成
                if (unit.type === 'HOWITZER' && combatResult.splashTargets > 0) {
                    score += combatResult.splashDamage * 3.0; // 溅射伤害高权重
                    // 额外：邻格敌军数量大加成
                    try {
                        let neighborEnemyCount = 0;
                        const stateMap = this.game ? this.game.map : null;
                        if (stateMap) {
                            const neighbors = stateMap.getNeighbors(enemyTile.q, enemyTile.r);
                            for (const n of neighbors) {
                                if (n && n.units) neighborEnemyCount += n.units.filter(u => u.owner !== this.playerId).length;
                            }
                        }
                        score += neighborEnemyCount * 200;
                    } catch (e) {}
                }
                
                // 远程攻击安全加成（火炮/轰炸机在安全距离攻击应获更高评分）
                if ((unit.stats.range || 1) > 1 && dist > 1) {
                    score += 70; // 与 TacticalCoordinator 一致
                }
                
                // 补给线惩罚：攻击位置远离己方城市时减分
                score += this.getSupplyPenalty(moveTile);
                
                // 禁止非步兵/非特种兵单位堆叠在敌方基地上（留出位置给占领单位）
                if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO' && moveTile.isBase && moveTile.baseOwner !== this.playerId) {
                    const nonCapturerOnBase = moveTile.units.filter(u => u.owner === this.playerId && u.type !== 'INFANTRY' && u.type !== 'COMMANDO').length;
                    if (nonCapturerOnBase >= 1) {
                        score -= 800;
                    }
                }
                
                actions.push({
                    type: 'ATTACK',
                    unit: unit,
                    fromTile: unitTile,
                    toTile: moveTile,
                    targetUnit: enemy,
                    targetTile: enemyTile,
                    combatResult: combatResult,
                    score: score
                });
            }
        }
        
        return actions;
    }
    
    /**
     * 生成占领动作
     */
    generateCaptureActions(state, unit, unitTile) {
        const actions = [];
        const movement = unit.movementLeft || unit.stats?.movement || 2;
        
        // 找可占领的城市/基地
        const capturableTiles = state.tiles.filter(tile => {
            if (!tile.isCity && !tile.isBase) return false;
            if (tile.owner === this.playerId) return false;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, tile.q, tile.r);
            return dist <= movement;
        });
        
        // 统计敌方城市数以决策基地进攻是否明智
        const enemyCityCount = state.tiles.filter(t => 
            t.isCity && !t.isBase && t.owner === (1 - this.playerId)
        ).length;
        
        for (const tile of capturableTiles) {
            // 检查是否有敌军驻守
            const defenders = tile.units ? tile.units.filter(u => u.owner !== this.playerId) : [];
            
            let score = 0;
            
            // 基地占领（胜利条件）—— 如果敌方还有很多城市，不应过早进攻基地
            if (tile.isBase && tile.baseOwner !== this.playerId) {
                // 敌方城市越多，基地进攻价值越低（先扫清外围）
                const baseScore = Math.max(2000, 10000 - enemyCityCount * 2500);
                score = baseScore;
            } else if (tile.isCity) {
                score = 1200; // 城市基础收益（从 500 大幅提升）
                
                // 战略中心优先：按类型加权（导弹/补给对全局战力影响大）
                const earlyBoost = getNormalCityEarlyGameBoostFn(this.game.turn);
                if (tile.cityType === 'metropolis') score += 700;  // 大都市 800金/回合
                else if (tile.cityType === 'missile') score += 650; // 导弹基地（每回合伤害所有敌军）
                else if (tile.cityType === 'supply') score += 650;  // 补给中心（每回合治疗所有友军）
                else if (tile.cityType === 'industrial') score += 350; // 可招募坦克
                else if (tile.cityType === 'airport') score += 350;    // 可招募飞机
                else score += earlyBoost * 5; // 普通城镇早期经济价值高
                
                // 未被占领的中立城市
                if (tile.owner === null) {
                    score += 200;
                } else {
                    // 敌方城市额外加分（抢占经济来源）
                    score += 400;
                }
                
                // 空城重赏（无守军 = 轻松占领 + 经济打击）
                if (defenders.length === 0 && tile.owner !== null) {
                    score += 600;
                }
            }
            
            // 有敌军则需要战斗（步兵占领城市时降低惩罚，鼓励为夺城而战）
            if (defenders.length > 0) {
                score -= defenders.length * 150;
            }
            
            actions.push({
                type: 'CAPTURE',
                unit: unit,
                fromTile: unitTile,
                toTile: tile,
                hasDefenders: defenders.length > 0,
                score: score
            });
        }
        
        return actions;
    }
    
    /**
     * 生成移动动作
     */
    generateMoveActions(state, unit, unitTile, strategicContext) {
        const actions = [];
        const movement = unit.movementLeft || unit.stats?.movement || 2;
        const reachableTiles = this.getReachableTiles(state, unit, unitTile, movement);
        
        // 只生成战术意义的移动
        for (const tile of reachableTiles) {
            if (tile === unitTile) continue;
            if (tile.q === unitTile.q && tile.r === unitTile.r) continue;
            
            // 基础分：鼓励移动而不是原地不动（提高避免被剪枝）
            let score = 30;
            
            // 根据战略模式评估移动价值
            switch (strategicContext.mode) {
                case 'DEFEND':
                    // 防守时向基地靠拢，同时关注附近威胁
                    const myBase = state.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                    if (myBase) {
                        const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, myBase.q, myBase.r);
                        const newDist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                        score += (oldDist - newDist) * 30;  // 靠近基地加分
                        
                        // 但也不要过度退后：如果有敌军在基地附近，靠近威胁也加分（鼓励拦截）
                        try {
                            const enemies = this.game.players[1 - this.playerId].units;
                            for (const enemy of enemies) {
                                const eTile = this.getUnitTile(enemy);
                                if (!eTile) continue;
                                const eDistToBase = Utils.hexDistance(eTile.q, eTile.r, myBase.q, myBase.r);
                                if (eDistToBase <= 6) {
                                    // 敌军距基地 ≤6 格 → 靠近敌军也加分（鼓励主动截击）
                                    const oldDistToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, eTile.q, eTile.r);
                                    const newDistToEnemy = Utils.hexDistance(tile.q, tile.r, eTile.q, eTile.r);
                                    score += (oldDistToEnemy - newDistToEnemy) * 15;
                                }
                            }
                        } catch (e) {}
                    }
                    break;
                    
                case 'ATTACK_CITY':
                case 'EXPAND':
                    // 进攻/扩张时向目标靠拢
                    if (strategicContext.target) {
                        const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, 
                                                         strategicContext.target.q, strategicContext.target.r);
                        const newDist = Utils.hexDistance(tile.q, tile.r, 
                                                         strategicContext.target.q, strategicContext.target.r);
                        score += (oldDist - newDist) * 40;
                    } else {
                        // 没有目标时向敌方方向移动
                        const enemyBase = state.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                        if (enemyBase) {
                            const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, enemyBase.q, enemyBase.r);
                            const newDist = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
                            score += (oldDist - newDist) * 30;
                        }
                    }
                    break;
                    
                case 'PRESSURE':
                default:
                    // 施压时向敌方基地方向移动
                    const enemyBase = state.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                    if (enemyBase) {
                        const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, enemyBase.q, enemyBase.r);
                        const newDist = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
                        score += (oldDist - newDist) * 35;
                    }
                    break;
            }
            
            // 步兵/特种兵靠近可占领目标加分
            if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                // 靠近中立/敌方城市加分
                const capturableCities = state.tiles.filter(t => 
                    (t.isCity || t.isBase) && t.owner !== this.playerId
                );
                for (const city of capturableCities) {
                    const newDist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                    const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
                    if (newDist < oldDist) {
                        score += (oldDist - newDist) * 25;
                        if (city.isBase && city.baseOwner !== this.playerId) {
                            score += 50; // 敌方基地额外加分
                        }
                    }
                }
            }

            // 隐匿特种兵：绕后暗杀逻辑
            if (unit.type === 'COMMANDO' && unit._isHidden) {
                // 寻找敌方脆弱单位（火炮、轻火炮、轰炸机、战斗机）作为绕后目标
                const enemyUnits = this.game.players[1 - this.playerId].units.filter(u => 
                    ['ARTILLERY', 'LIGHT_ARTILLERY', 'BOMBER', 'FIGHTER'].includes(u.type)
                );
                for (const enemy of enemyUnits) {
                    const enemyTile = this.getUnitTile(enemy);
                    if (!enemyTile) continue;
                    const newDist = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
                    const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, enemyTile.q, enemyTile.r);
                    if (newDist < oldDist) {
                        // 靠近脆皮目标加分（鼓励绕后）
                        score += (oldDist - newDist) * 35;
                        // 到达攻击范围（1格）大幅加分
                        if (newDist <= 1) score += 80;
                    }
                }
                // 森林/山地提供隐匿掩护，偏好穿越
                if (tile.terrain === 'forest') score += 18;
                if (tile.terrain === 'mountain') score += 12;
                // 隐匿状态下80%减伤，不完全避免敌人密集区（可控风险换取渗透深度）
                if (tile.units && tile.units.some(u => u.owner !== this.playerId)) {
                    score -= 25; // 降低惩罚，不再完全避开
                }
                // 威胁密度感知放宽（隐匿状态减伤80%，可承受更多火力）
                let nearbyEnemies = 0;
                const allEnemies = this.game.players[1 - this.playerId].units;
                for (const e of allEnemies) {
                    const eTile = this.getUnitTile(e);
                    if (eTile) {
                        const d = Utils.hexDistance(tile.q, tile.r, eTile.q, eTile.r);
                        if (d <= 3) nearbyEnemies++;
                    }
                }
                if (nearbyEnemies >= 5) score -= 30; // 阈值从3提高到5，容忍更多敌人
            }
            
            // 地形加成
            if (tile.terrain === 'mountain') score += 20;
            else if (tile.terrain === 'forest') score += 10;
            else if (tile.isCity && tile.owner === this.playerId) score += 15;
            
            // 补给线惩罚：避免远离己方城市
            let supplyPenalty = this.getSupplyPenalty(tile);
            // 隐匿特种兵减半补给惩罚（深入敌后渗透设计）
            if (unit.type === 'COMMANDO' && unit._isHidden) {
                supplyPenalty = Math.round(supplyPenalty * 0.5);
            }
            score += supplyPenalty;
            
            // 禁止非步兵/特种兵单位堆叠在敌方基地上（留出位置给占领单位）
            if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO' && tile.isBase && tile.baseOwner !== this.playerId) {
                const nonCapturerOnBase = tile.units.filter(u => u.owner === this.playerId && u.type !== 'INFANTRY' && u.type !== 'COMMANDO').length;
                if (nonCapturerOnBase >= 1) {
                    score -= 800;
                }
            }
            
            // 火炮/远程单位保持距离
            if (unit.type === 'ARTILLERY') {
                const nearestEnemy = this.findNearestEnemy(state, tile);
                if (nearestEnemy) {
                    const dist = Utils.hexDistance(tile.q, tile.r, nearestEnemy.tile.q, nearestEnemy.tile.r);
                    if (dist >= 2 && dist <= 3) {
                        score += 40; // 理想距离
                    } else if (dist < 2) {
                        score -= 50; // 太近了
                    }
                }
            }
            
            // 生成移动动作（即使分数较低也生成，让beam search决定）
            actions.push({
                type: 'MOVE',
                unit: unit,
                fromTile: unitTile,
                toTile: tile,
                score: score
            });
        }
        
        // 只保留最优的几个移动选项
        actions.sort((a, b) => b.score - a.score);
        return actions.slice(0, 5); // 增加到5个选项
    }
    
    // 计算地块补给惩罚分（鼓励AI不要深入敌后）
    getSupplyPenalty(tile) {
        const map = this.game.map;
        if (!map || !tile || !CONFIG.SUPPLY) return 0;
        const ownCities = map.tiles.filter(t => (t.isCity || t.isBase) && t.owner === this.playerId);
        if (ownCities.length === 0) return -120;
        let minDist = Infinity;
        for (const city of ownCities) {
            const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
            if (dist < minDist) minDist = dist;
        }
        if (minDist <= CONFIG.SUPPLY.FULL_RANGE) return 0;
        if (minDist <= CONFIG.SUPPLY.LOW_RANGE) return -35;
        return -100;
    }
    
    /**
     * 生成招募动作
     */
    generateRecruitActions(state, strategicContext) {
        const actions = [];
        const player = state.players[this.playerId];
        const gold = player.gold;
        // 检测我方基地是否被占领或有敌军在基地内（紧急招募触发）
        let urgentDefense = false;
        try {
            const myBase = state.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
            if (myBase) {
                const enemiesInBase = (myBase.units || []).filter(u => u.owner !== this.playerId);
                if (enemiesInBase.length > 0) urgentDefense = true;
            }
        } catch (e) { urgentDefense = false; }
        
        // 找可招募的城市/基地
        const recruitTiles = state.tiles.filter(tile => {
            if (!tile.isCity && !tile.isBase) return false;
            if (tile.units && tile.units.length >= 3) return false;
            // 基地用baseOwner判断，城市用owner判断
            if (tile.isBase) return tile.baseOwner === this.playerId;
            return tile.owner === this.playerId;
        });
        
        // 动态兵种克制：统计敌方兵种构成
        const enemyUnits = state.players[1 - this.playerId].units || [];
        const enemyCounts = {};
        enemyUnits.forEach(u => { enemyCounts[u.type] = (enemyCounts[u.type] || 0) + 1; });
        const totalEnemy = Math.max(1, enemyUnits.length);
        const enemyInfantryRatio = (enemyCounts.INFANTRY || 0) / totalEnemy;
        const enemyArmorRatio = ((enemyCounts.TANK || 0) + (enemyCounts.HEAVY_TANK || 0)) / totalEnemy;
        const enemyArtilleryRatio = ((enemyCounts.ARTILLERY || 0) + (enemyCounts.LIGHT_ARTILLERY || 0) + (enemyCounts.HOWITZER || 0)) / totalEnemy;
        const enemyAirRatio = ((enemyCounts.FIGHTER || 0) + (enemyCounts.BOMBER || 0)) / totalEnemy;
        
        // 预计算所有敌方单位的位置，用于前线距离计算
        const enemyUnitTiles = enemyUnits.map(u => this.findUnitTile(state, u)).filter(t => t != null);

        // 单位成本表（从配置动态获取，避免写死导致模拟错误）
        const unitCosts = {
            INFANTRY: CONFIG.UNIT_TYPES.INFANTRY.cost,
            COMMANDO: CONFIG.UNIT_TYPES.COMMANDO.cost,
            TANK: CONFIG.UNIT_TYPES.TANK.cost,
            HEAVY_TANK: CONFIG.UNIT_TYPES.HEAVY_TANK.cost,
            ARTILLERY: CONFIG.UNIT_TYPES.ARTILLERY.cost,
            LIGHT_ARTILLERY: CONFIG.UNIT_TYPES.LIGHT_ARTILLERY.cost,
            HOWITZER: CONFIG.UNIT_TYPES.HOWITZER.cost,
            FIGHTER: CONFIG.UNIT_TYPES.FIGHTER.cost,
            BOMBER: CONFIG.UNIT_TYPES.BOMBER.cost,
            SUPPLY_TRUCK: CONFIG.UNIT_TYPES.SUPPLY_TRUCK.cost
        };
        if (this.game && this.game.gameMode === 'naval') {
            Object.assign(unitCosts, {
                DESTROYER: CONFIG.UNIT_TYPES.DESTROYER.cost,
                CRUISER: CONFIG.UNIT_TYPES.CRUISER.cost,
                BATTLESHIP: CONFIG.UNIT_TYPES.BATTLESHIP.cost,
                CARRIER: CONFIG.UNIT_TYPES.CARRIER.cost
            });
        }
        
        // 根据战略模式确定招募优先级
        const priorities = strategicContext.productionPriority || {
            INFANTRY: 1.0,
            COMMANDO: 0.4,
            TANK: 0.8,
            HEAVY_TANK: 1.0,
            ARTILLERY: 0.6,
            LIGHT_ARTILLERY: 0.5,
            HOWITZER: 0.5,
            FIGHTER: 0.4,
            BOMBER: 0.6,
            SUPPLY_TRUCK: 0.5
        };
        
        for (const tile of recruitTiles) {
            for (const [unitType, cost] of Object.entries(unitCosts)) {
                if (gold < cost) continue;
                
                // 城市类型限制检查
                let allowedUnits = ['INFANTRY', 'ARTILLERY', 'HOWITZER'];
                if (tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
                    allowedUnits = CONFIG.CITY_CONFIG[tile.cityType].options;
                } else if (tile.isBase) {
                    allowedUnits = ['INFANTRY', 'COMMANDO', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'FIGHTER', 'BOMBER', 'SUPPLY_TRUCK'];
                    if (this.game && this.game.gameMode === 'naval') {
                        allowedUnits.push('DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER');
                    }
                }
                if (!allowedUnits.includes(unitType)) continue;

                // 反坦克炮招募上限检查
                if (unitType === 'ARTILLERY') {
                    try {
                        const artilleryLimit = (CONFIG.AI && CONFIG.AI.ARTILLERY_RECRUIT_LIMIT) || 6;
                        const currentArtillery = (player.units || []).filter(u => u.type === 'ARTILLERY').length;
                        if (currentArtillery >= artilleryLimit) continue;
                    } catch (e) {}
                }
                // 轻型火炮招募上限检查
                if (unitType === 'LIGHT_ARTILLERY') {
                    try {
                        const lightArtLimit = (CONFIG.AI && CONFIG.AI.LIGHT_ARTILLERY_RECRUIT_LIMIT) || 4;
                        const currentLightArt = (player.units || []).filter(u => u.type === 'LIGHT_ARTILLERY').length;
                        if (currentLightArt >= lightArtLimit) continue;
                    } catch (e) {}
                }

                // 放宽空军招募限制：战斗机和轰炸机不再受“最近敌军距离”的硬性阻止
                // 允许AI在前线城市/基地也生成轰炸机/战斗机的招募动作（后续由权重/上限约束）
                if (['FIGHTER', 'BOMBER'].includes(unitType)) {
                    // 不再根据最近敌军距离跳过招募
                }

                let score = 0;

                // 基础分：优先级权重（缩放）
                score += (priorities[unitType] || 0.5) * 70;

                // 【兵种动态克制】
                // 1. 如果敌方步兵成群 (比例>40%)，轰炸机通过大范围溅射有奇效
                if (unitType === 'BOMBER' && enemyInfantryRatio > 0.4) score += 60;
                
                // 2. 如果敌方重装甲/坦克偏多 (比例>40%)，火炮免反击消耗的作用变大
                if (unitType === 'ARTILLERY' && enemyArmorRatio > 0.4) {
                    score += 50; 
                    // 但如果敌方同时有大量空军，火炮太危险，抵消加分
                    if (enemyAirRatio > 0.3) score -= 40;
                }
                
                // 3. 如果敌方空军很多，需要压迫和反制，可以出高移速战斗机防守或加速推装甲
                if (unitType === 'FIGHTER' && enemyAirRatio > 0.3) score += 40;
                if (unitType === 'HEAVY_TANK' && enemyAirRatio > 0.3) score += 30; // 靠血量抗炸

                // 【前线距离与闲置经济管理】
                // 计算当前城市到最近敌人的距离（前线距离计算）
                let distToFront = 10;
                for (const et of enemyUnitTiles) {
                    const d = Utils.hexDistance(tile.q, tile.r, et.q, et.r);
                    if (d < distToFront) distToFront = d;
                }

                // 距离前线较远（大于4格）时的经济管理
                if (distToFront > 4) {
                    if (['INFANTRY', 'ARTILLERY'].includes(unitType)) {
                        const isDefending = strategicContext.mode === 'DEFEND';
                        if (strategicContext.mode !== 'EXPAND') {
                            score -= isDefending ? 20 : 80;
                        }
                    } else if (['BOMBER', 'FIGHTER'].includes(unitType)) {
                        if (gold >= 800) score += 90;
                    } else if (['HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unitType)) {
                        if (gold >= 800) score += 40;
                    }
                } else if (distToFront <= 3) {
                    if (['INFANTRY', 'TANK', 'ARTILLERY', 'SUPPLY_TRUCK'].includes(unitType)) {
                        score += 60;
                    }
                    if (['BOMBER'].includes(unitType)) {
                        score -= 30;
                    }
                }

                // 若基地被占或有敌军在基地内，优先在基地周围1格城市/基地招募步兵与防守单位
                if (urgentDefense) {
                    try {
                        const myBase = state.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                        if (myBase) {
                            const distToBase = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                            if (distToBase <= 4) {
                                score += 500;
                                if (unitType === 'INFANTRY') score += 200;
                                if (unitType === 'ARTILLERY') score += 120;
                                if (unitType === 'SUPPLY_TRUCK') score += 150; // 补给车在基地防御时价值极高
                            }
                        }
                    } catch (e) {}
                }

                // 连续经济评价：贵兵在刚好买得起时惩罚较小
                const econBonus = Math.max(0, Math.min(2, (gold - cost) / cost));
                score += econBonus * 30; // 范围 0..60

                // 战略需求（调整）
                if (strategicContext.mode === 'DEFEND') {
                    if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unitType)) score += 40;
                    if (unitType === 'ARTILLERY') score += 60; // 防守时火炮增加权重
                    if (unitType === 'HOWITZER') score += 80; // 远程溅射防守极强
                } else if (strategicContext.mode === 'ATTACK_CITY') {
                    if (unitType === 'INFANTRY') score += 40;
                    if (unitType === 'TANK') score += 20;
                    if (unitType === 'HOWITZER') score += 50; // 攻城时远程压制敌军守军
                } else if (strategicContext.mode === 'PRESSURE') {
                    if (unitType === 'TANK') score += 30;
                    if (unitType === 'BOMBER') score += 50;
                    if (unitType === 'HOWITZER') score += 40; // 压制敌军阵线
                } else if (strategicContext.mode === 'EXPAND') {
                    // 开局扩展阶段，极其需要且唯一要求造步兵抢中立城市
                    if (unitType === 'INFANTRY') {
                        score += 150; 
                    } else if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unitType)) {
                        score -= 50; // 打压造死贵占不了城的坦克
                    }
                }
                
                // 天气影响招募策略
                const weather = this.game.currentWeather;
                if (weather === 'storm') {
                    if (['FIGHTER', 'BOMBER'].includes(unitType)) score -= 300;
                    if (unitType === 'INFANTRY') score += 40;
                    if (unitType === 'COMMANDO') score += 80; // 风暴免疫移动惩罚，高机动优势
                    if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unitType)) score += 20;
                } else if (weather === 'rain') {
                    if (['FIGHTER', 'BOMBER'].includes(unitType)) score -= 40;
                    if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unitType)) score -= 20;
                    if (unitType === 'COMMANDO') score += 50; // 降雨免疫移动惩罚
                } else if (weather === 'fog') {
                    if (['ARTILLERY', 'LIGHT_ARTILLERY', 'BOMBER'].includes(unitType)) score -= 50;
                    if (unitType === 'HOWITZER') score -= 200; // 浓雾射程上限1 < 最小射程2，完全无法攻击
                    if (unitType === 'INFANTRY') score += 60;
                    if (unitType === 'COMMANDO') score += 40; // 浓雾掩护隐匿行动
                }

                actions.push({
                    type: 'RECRUIT',
                    unitType: unitType,
                    tile: tile,
                    cost: cost,
                    playerId: this.playerId,
                    score: score
                });
            }
        }
        
        // 按评分排序
        actions.sort((a, b) => b.score - a.score);
        return actions.slice(0, 5);
    }
    
    // ========== 辅助方法 ==========
    
    /**
     * 获取可到达的格子
     */
    getReachableTiles(state, unit, startTile, movement) {
        const reachable = [startTile];
        const visited = new Set([`${startTile.q},${startTile.r}`]);
        const queue = [{ tile: startTile, remaining: movement }];
        
        while (queue.length > 0) {
            const { tile, remaining } = queue.shift();
            if (remaining <= 0) continue;
            
            const neighbors = this.getNeighbors(state, tile);
            for (const neighbor of neighbors) {
                const key = `${neighbor.q},${neighbor.r}`;
                if (visited.has(key)) continue;
                
                // 检查是否可通行
                const moveCost = this.getMoveCost(neighbor, unit);
                if (moveCost > remaining) continue;
                
                // 检查是否被占用（敌方 → 不可通过；我方满员 → 不可堆叠）
                if (neighbor.units && neighbor.units.length > 0) {
                    const hasEnemy = neighbor.units.some(u => u.owner !== this.playerId);
                    if (hasEnemy) continue;
                    // 我方已达栈上限3 → 无权再进入
                    if (neighbor.units.length >= 3) continue;
                }
                
                visited.add(key);
                reachable.push(neighbor);
                queue.push({ tile: neighbor, remaining: remaining - moveCost });
            }
        }
        
        return reachable;
    }
    
    /**
     * 获取相邻格子
     */
    getNeighbors(state, tile) {
        const directions = [
            { dq: 1, dr: 0 }, { dq: -1, dr: 0 },
            { dq: 0, dr: 1 }, { dq: 0, dr: -1 },
            { dq: 1, dr: -1 }, { dq: -1, dr: 1 }
        ];
        
        return directions.map(d => {
            const q = tile.q + d.dq;
            const r = tile.r + d.dr;
            return state.tiles.find(t => t.q === q && t.r === r);
        }).filter(t => t != null);
    }
    
    /**
     * 获取移动成本
     */
    getMoveCost(tile, unit) {
        if (tile.terrain === 'water' && !['FIGHTER', 'BOMBER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type) && !unit._canEnterWater) {
            return Infinity;
        }
        if (tile.terrain === 'mountain') return 2;
        if (tile.terrain === 'forest') return 1.5;
        return 1;
    }
    
    /**
     * 在模拟状态中查找单位所在格子
     */
    findUnitTile(state, unit) {
        return state.tiles.find(tile => 
            tile.units && tile.units.some(u => u.id === unit.id)
        );
    }
    
    /**
     * 查找最近的敌人
     */
    findNearestEnemy(state, fromTile) {
        const enemyUnits = state.players[1 - this.playerId].units.filter(u => u.currentHealth > 0);
        let nearest = null;
        let minDist = Infinity;
        
        for (const enemy of enemyUnits) {
            const tile = this.findUnitTile(state, enemy);
            if (!tile) continue;
            
            const dist = Utils.hexDistance(fromTile.q, fromTile.r, tile.q, tile.r);
            if (dist < minDist) {
                minDist = dist;
                nearest = { unit: enemy, tile: tile, distance: dist };
            }
        }
        
        return nearest;
    }
    
    /**
     * 检查位置是否靠近指定玩家的基地
     */
    isNearBase(tile, playerId) {
        const base = this.game.map.tiles.find(t => t.isBase && t.baseOwner === playerId);
        if (!base) return false;
        
        const dist = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
        return dist <= 4;
    }
}

// ========== 6. 智能任务系统 ==========
class TaskSystem {
    constructor(game, playerId) {
        this.game = game;
        this.playerId = playerId;
        this.tasks = [];
        this.combatCalc = new CombatCalculator(game);
        this.lockedUnitsForBase = new Set(); // 基地紧急防御锁定
    }
    
        // 城市战略价值防御加成（提升普通/工业/机场权重，防止AI轻视城市防务）
    getCityDefenseBonus(city) {
        if (!city || !city.isCity) return 0;
        if (city.isBase) return 800;
        if (city.cityType === 'metropolis') return 550;
        if (city.cityType === 'missile') return 500;
        if (city.cityType === 'supply') return 500;
        if (city.cityType === 'industrial') return 280; // 提升：控制产能+收入，失守影响大
        if (city.cityType === 'airport') return 280;     // 提升：控制空军招募+收入
        if (city.cityType === 'port') return 280;        // 港口：海军招募+收入
        return 250; // 普通城镇：收入+士气+补给链，失守雪球效应严重
    }

    // 允许 TaskSystem 访问 AdvancedAI 的记忆方法（若注入了 ai）
    getRememberedTask(unit) {
        if (this.ai && typeof this.ai.getRememberedTask === 'function') {
            return this.ai.getRememberedTask(unit);
        }
        return null;
    }
    
    // 生成任务列表
    generateTasks(influenceMap, evaluator, mode = '') {
        this.tasks = [];
        const isDefend = (mode === 'DEFEND');
        this.strategicMode = mode; // 存储当前战略模式供子任务使用
        
        // 0. 紧急防守任务（最高优先级）
        this.generateEmergencyDefenseTasks(influenceMap);

        // 1. 残血单位撤退任务（保存战力）
        this.generateRetreatTasks(influenceMap);
        
        // 2. 己方城市防守任务
        this.generateCityDefenseTasks(influenceMap);
        
        // 3. 基地进攻任务 — DEFEND模式下严格禁止，专注消灭家门口威胁
        if (!isDefend) {
            this.generateBaseAttackTasks(influenceMap);
        }
        
        // 4. 高价值消灭任务 — DEFEND模式下提升敌方威胁单位优先级
        this.generateEliminationTasks(influenceMap, isDefend);
        
        // 5. 城市占领任务
        this.generateCaptureTasks(influenceMap);
        
        // 6. 战术推进任务 — DEFEND模式下禁用，不应推进而应回防
        if (!isDefend) {
            this.generateAdvanceTasks(influenceMap);
        }
        
        // 7. 经济扩张任务 — DEFEND模式下禁用
        if (!isDefend) {
            this.generateExpansionTasks(influenceMap);
        }
        
        // 8. 步兵占领保护任务
        this.generateProtectionTasks(influenceMap);
        
        // 合并相同目标的任务，避免兵力浪费
        this.tasks = this.consolidateTasks(this.tasks);
        
        // 按优先级排序
        this.tasks.sort((a, b) => b.priority - a.priority);
        
        return this.tasks;
    }
    
    // 合并相同目标的任务
    consolidateTasks(tasks) {
        const tasksByTarget = new Map();
        const consolidatedTasks = [];
        
        for (const task of tasks) {
            const targetKey = `${task.target.q},${task.target.r}`;
            
            // 某些任务类型不合并（如撤退、保护）
            if (['RETREAT', 'PROTECT_CAPTURE'].includes(task.type)) {
                consolidatedTasks.push(task);
                continue;
            }
            
            if (!tasksByTarget.has(targetKey)) {
                tasksByTarget.set(targetKey, []);
            }
            tasksByTarget.get(targetKey).push(task);
        }
        
        // 处理每个目标的任务组
        for (const [targetKey, targetTasks] of tasksByTarget) {
            if (targetTasks.length === 1) {
                consolidatedTasks.push(targetTasks[0]);
            } else {
                // 多个任务指向同一目标，选择最高优先级的，合并单位需求
                targetTasks.sort((a, b) => b.priority - a.priority);
                const primary = { ...targetTasks[0] };
                
                // 合并单位类型需求
                const allUnitTypes = new Set();
                let maxRequired = primary.requiredUnits || 1;
                
                for (const t of targetTasks) {
                    if (t.unitTypes) {
                        t.unitTypes.forEach(type => allUnitTypes.add(type));
                    }
                    maxRequired = Math.max(maxRequired, t.requiredUnits || 1);
                }
                
                // 但不要超过合理上限
                primary.requiredUnits = Math.min(maxRequired, 4);
                primary.unitTypes = allUnitTypes.has('ANY') ? ['ANY'] : [...allUnitTypes];
                primary.mergedFrom = targetTasks.length;
                
                consolidatedTasks.push(primary);
            }
        }
        
        return consolidatedTasks;
    }
    
    // 【增强】己方城市防守任务 - 保护受威胁的城市
    generateCityDefenseTasks(influenceMap) {
        const myCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === this.playerId
        );
        const enemies = this.game.players[1 - this.playerId].units;
        
        myCities.forEach(city => {
            try {
                const threat = influenceMap.getThreat(city);
            
            // 【新增】检查城市是否正在被占领
            const isBeingCaptured = city.capturingPlayer !== undefined && 
                city.capturingPlayer !== null && 
                city.capturingPlayer !== this.playerId;
            
            // 检查附近敌军并按类型记录（使用配置权重）
            let nearbyEnemies = [];
            
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                const threatRange = enemy.stats.movement + 1;
                
                if (dist <= threatRange) {
                    const w = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                    nearbyEnemies.push({ enemy, tile: enemyTile, dist, weight: w });
                }
            }
            
            const isUnderAttack = city.units && city.units.some(u => u.owner !== this.playerId);
            const hasDefender = city.units && city.units.some(u => u.owner === this.playerId);
            
            // ====== 最高优先：城市正在被占领 ======
            if (isBeingCaptured) {
                // 找到正在占领的敌方步兵
                const capturingInfantry = city.units ? city.units.find(u => 
                    u.type === 'INFANTRY' && u.owner !== this.playerId
                ) : null;

                // 平滑城市被占优先级，避免碾压全局任务
                const baseCityDefend = 1650; // ↑1500→1650
                const progressFactor = 12; // ↑10→12
                const maxProgressBonus = 360; // ↑300→360
                const progressBonus = Math.min((city.captureProgress || 0) * progressFactor, maxProgressBonus);

                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: baseCityDefend + progressBonus + this.getCityDefenseBonus(city),
                    target: city,
                    enemyUnit: capturingInfantry,
                    requiredUnits: 3,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER', 'ARTILLERY'],
                    reason: `紧急！城市正在被占领(进度${city.captureProgress || 0})`
                });
            }
            
            // ====== 紧急：附近出现敌军（按权重评估优先级） ======
            if (nearbyEnemies.length > 0) {
                const closest = nearbyEnemies.sort((a, b) => a.dist - b.dist || b.weight - a.weight)[0];
                const baseBlockCapture = 1250; // ↑1100→1250
                const rawUrgency = Math.max(0, (5 - closest.dist));
                const urgency = Math.min(rawUrgency * 80 * closest.weight, 500); // ↑450→500

                // 离我方基地越近优先级越高
                const distToMyBase = this.getDistanceToMyBase(city);
                const proximityBonus = Math.max(0, 8 - distToMyBase) * 50; // ↑40→50

                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: baseBlockCapture + urgency + proximityBonus + this.getCityDefenseBonus(city),
                    target: city,
                    enemyUnit: closest.enemy,
                    enemyTile: closest.tile,
                    requiredUnits: 2,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER'],
                    reason: `附近敌军威胁(距离${closest.dist}, 类型=${closest.enemy.type})`
                });

                // 【新增】对临近城市的敌军（尤其是步兵/突击队）主动出击剿灭
                // 距离≤2格或敌军为步兵/突击队时，生成消灭任务而非仅守城
                const closeEnemiesForElimination = nearbyEnemies.filter(n =>
                    n.dist <= 2 || n.enemy.type === 'INFANTRY' || n.enemy.type === 'COMMANDO'
                );
                for (const nearEnemy of closeEnemiesForElimination.slice(0, 3)) {
                    const elimUrgency = Math.max(0, (4 - nearEnemy.dist)) * 90;
                    const infBonus = (nearEnemy.enemy.type === 'INFANTRY' || nearEnemy.enemy.type === 'COMMANDO') ? 200 : 0;
                    const elimPriority = 1750 + elimUrgency + infBonus + this.getCityDefenseBonus(city) * 0.4;
                    this.tasks.push({
                        type: 'ELIMINATE_ENEMY',
                        priority: elimPriority,
                        target: nearEnemy.tile,
                        enemyUnit: nearEnemy.enemy,
                        requiredUnits: nearEnemy.dist <= 1 ? 2 : 1,
                        unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER', 'ARTILLERY', 'LIGHT_ARTILLERY'],
                        reason: `主动剿灭！敌军${nearEnemy.enemy.type}距城市${nearEnemy.dist}格`
                    });
                }
            }
            
            // 城市正在被攻击 - 紧急支援 + 主动剿灭敌军
            if (isUnderAttack && !isBeingCaptured) {
                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: 2000 + this.getCityDefenseBonus(city), // ↑1850→2000
                    target: city,
                    requiredUnits: 3,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'FIGHTER', 'BOMBER']
                });
                // 【新增】对城市格上的每个敌军生成消灭任务，激励前线单位进攻
                const enemiesOnCity = city.units ? city.units.filter(u => u.owner !== this.playerId) : [];
                for (const enemyOnCity of enemiesOnCity.slice(0, 3)) {
                    const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemyOnCity.type] || 1;
                    // 步兵/突击队在城格上威胁最大（正在占领），最高优先剿灭
                    const isInfantry = enemyOnCity.type === 'INFANTRY' || enemyOnCity.type === 'COMMANDO';
                    const elimPriority = 2500 + Math.round(100 * wt) + (isInfantry ? 300 : 0) + this.getCityDefenseBonus(city) * 0.3;
                    this.tasks.push({
                        type: 'ELIMINATE_ENEMY',
                        priority: elimPriority,
                        target: city,
                        enemyUnit: enemyOnCity,
                        requiredUnits: 2,
                        unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'FIGHTER', 'BOMBER', 'LIGHT_ARTILLERY'],
                        reason: `剿灭城格敌军${enemyOnCity.type}，守护城市`
                    });
                }
            }
            // 城市受到较大威胁
            else if (threat.enemy > 20) { // 降低阈值 30→20，更早预警
                const threatLevel = threat.enemy / Math.max(threat.my, 1);
                
                // 城市威胁大但无防守 - 派遣防守
                if (!hasDefender && threatLevel > 1.3) { // 降低阈值 1.5→1.3
                    this.tasks.push({
                        type: 'GARRISON_CITY',
                        priority: 1600 + threatLevel * 220, // ↑1500→1600, ↑200→220
                        target: city,
                        requiredUnits: 1,
                        unitTypes: ['TANK', 'INFANTRY', 'ARTILLERY']
                    });
                }
                // 城市有一定威胁 - 增援
                else if (threatLevel > 1.0) { // 降低阈值 1.2→1.0
                    this.tasks.push({
                        type: 'REINFORCE_CITY',
                        priority: 1100 + threatLevel * 140, // ↑1000→1100, ↑120→140
                        target: city,
                        requiredUnits: 1,
                        unitTypes: ['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK']
                    });
                }
            }
            // 附近有非步兵作战单位（加防御性检查以避免 ReferenceError）
            else if (Array.isArray(nearbyEnemies) && nearbyEnemies.some(n => n.enemy && n.enemy.type !== 'INFANTRY') && !hasDefender) {
                this.tasks.push({
                    type: 'GARRISON_CITY',
                    priority: 1000, // ↑900→1000
                    target: city,
                    requiredUnits: 1,
                    unitTypes: ['TANK', 'INFANTRY']
                });
            }

            // ====== 强制驻防：若城市周边我方兵力不足且存在敌方威胁，则补兵 ======
            try {
                const friendlyRadius = 4;
                let nearbyFriendlyCount = 0;
                let nearbyEnemyCount = 0;
                this.game.map.tiles.forEach(t => {
                    const d = Utils.hexDistance(t.q, t.r, city.q, city.r);
                    if (d <= friendlyRadius && t.units) {
                        t.units.forEach(u => {
                            if (u.owner === this.playerId) nearbyFriendlyCount++;
                            else nearbyEnemyCount++;
                        });
                    }
                });

                const friendlyThreshold = 2; // 期望附近至少有2个友军
                const threatPresent = (nearbyEnemyCount > 0) || (threat && threat.enemy > 15); // ↓阈值 20→15

                if (nearbyFriendlyCount < friendlyThreshold && threatPresent) {
                    // 避免重复推送同一目标的驻防任务
                    const exists = this.tasks.some(t => t.target && t.target.q === city.q && t.target.r === city.r && ['GARRISON_CITY','DEFEND_CITY','REINFORCE_CITY'].includes(t.type));
                    if (!exists) {
                        const deficit = Math.max(1, friendlyThreshold - nearbyFriendlyCount);
                        const priority = 1100 + (20 - nearbyFriendlyCount) * 50 + (threat ? Math.min(350, Math.floor(threat.enemy)) : 0); // ↑1000→1100, ↑40→50, ↑300→350
                        this.tasks.push({
                            type: 'GARRISON_CITY',
                            priority: priority,
                            target: city,
                            requiredUnits: deficit,
                            unitTypes: ['TANK', 'INFANTRY'],
                            reason: `缺兵即补：附近友军${nearbyFriendlyCount}, 敌军${nearbyEnemyCount}`
                        });
                    }
                }
            } catch (e) {
                // 忽略错误，保证不阻塞任务生成
            }
            
            // ====== 【核心修复】进攻/施压模式下：防敌军步兵/突击队渗透偷城 ======
            // 扩大探测范围 + 提升优先级，确保守城优先于攻城
            if (!hasDefender && this.strategicMode &&
                (this.strategicMode === 'PRESSURE' || this.strategicMode === 'ATTACK_CITY')) {
                let infiltrationThreat = false;
                let closestInfiltrator = null;
                let closestInfiltratorDist = Infinity;
                
                for (const enemy of enemies) {
                    if (enemy.type !== 'INFANTRY' && enemy.type !== 'COMMANDO') continue;
                    const enemyTile = this.getUnitTile(enemy);
                    if (!enemyTile) continue;
                    const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                    // 探测范围：移速*2 + 2（约8-10格），更早发现渗透威胁（含隐匿突击队，因其仍可占领）
                    const detectRange = (enemy.stats.movement || 3) * 2 + 2;
                    if (dist <= detectRange && dist < closestInfiltratorDist) {
                        infiltrationThreat = true;
                        closestInfiltratorDist = dist;
                        closestInfiltrator = enemy;
                    }
                }
                
                if (infiltrationThreat && closestInfiltrator) {
                    // 距离威胁等级：步兵越近越紧急
                    const distUrgency = Math.max(0, 10 - closestInfiltratorDist) * 160;
                    // 城市价值加成
                    const cityValue = this.getCityDefenseBonus(city);
                    // 距己方基地近的城市丢失后威胁更大
                    const distToBase = this.getDistanceToMyBase(city);
                    const baseProximity = Math.max(0, 6 - distToBase) * 45;
                    // 防守优先加成（由战略层 cityDefenseNeeded 触发）
                    const defenseBoost = (this.ai && this.ai._cityDefenseBoost) ? this.ai._cityDefenseBoost : 0;
                    
                    let taskPriority = 1900 + distUrgency + Math.floor(cityValue * 0.55) + baseProximity + defenseBoost;
                    let taskType = closestInfiltratorDist <= 3 ? 'DEFEND_CITY' : 'GARRISON_CITY';
                    
                    this.tasks.push({
                        type: taskType,
                        priority: taskPriority,
                        target: city,
                        enemyUnit: closestInfiltrator,
                        requiredUnits: closestInfiltratorDist <= 4 ? 2 : 1,
                        unitTypes: ['TANK', 'INFANTRY', 'HEAVY_TANK'],
                        reason: `防渗透：敌军${closestInfiltrator.type}距${closestInfiltratorDist}格逼近`
                    });
                }
            }
            // ====== 【强制驻防】所有城市至少需要2个步兵驻守（即使在进攻/施压/激进推进模式下也强制） ======
            try {
                const infantryOnCity = city.units
                    ? city.units.filter(u => u.type === 'INFANTRY' && u.owner === this.playerId).length
                    : 0;
                if (infantryOnCity < 2) {
                    const deficit = 2 - infantryOnCity;
                    const garrisonUrgency = infantryOnCity === 0 ? 1950 : 1800;
                    const distToBase = this.getDistanceToMyBase(city);
                    const basePriorityBonus = Math.max(0, 4 - distToBase) * 40;
                    const priority = garrisonUrgency + deficit * 30 + basePriorityBonus + this.getCityDefenseBonus(city) * 0.3;
                    const exists = this.tasks.some(t =>
                        t.target && t.target.q === city.q && t.target.r === city.r &&
                        (t.type === 'GARRISON_CITY' || t.type === 'GARRISON_BASE') &&
                        t.unitTypes && t.unitTypes.length === 1 && t.unitTypes[0] === 'INFANTRY'
                    );
                    if (!exists) {
                        this.tasks.push({
                            type: 'GARRISON_CITY',
                            priority: priority,
                            target: city,
                            requiredUnits: deficit,
                            unitTypes: ['INFANTRY'],
                            reason: `强制步兵驻防(${infantryOnCity}/2，进攻也不能丢城)`
                        });
                    }
                }
            } catch (e) {}
            } catch (err) {
                console.error('generateCityDefenseTasks error for city', city && `${city.q},${city.r}`, err);
            }
        });
    }
    
    // 残血单位撤退任务 - HP < 30%时撤退到城市维修
    generateRetreatTasks(influenceMap) {
        const myUnits = this.game.players[this.playerId].units;
        const cities = this.game.map.tiles.filter(t => 
            (t.isCity || t.isBase) && t.owner === this.playerId
        );
        
        if (cities.length === 0) return;
        
        myUnits.forEach(unit => {
            // 如果单位被锁定用于基地防守，则禁止撤退
            try {
                if (this.lockedUnitsForBase && this.lockedUnitsForBase.has(this.getUnitId(unit))) return;
            } catch (e) {}
            const hpPercent = unit.currentHealth / unit.stats.health;
            
            // HP低于30%且不是廉价步兵
            if (hpPercent < 0.3 && unit.stats.cost > 200) {
                const unitTile = this.getUnitTile(unit);
                if (!unitTile) return;
                
                // 如果已经在城市/基地，不需要撤退
                if (unitTile.isCity || unitTile.isBase) return;
                
                // 找最近的友方城市
                let nearestCity = null;
                let minDist = Infinity;
                
                cities.forEach(city => {
                    const dist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
                    // 确保城市没有满员且没有敌人
                    if (dist < minDist && (!city.units || city.units.length < 3)) {
                        const hasEnemy = city.units && city.units.some(u => u.owner !== this.playerId);
                        if (!hasEnemy) {
                            minDist = dist;
                            nearestCity = city;
                        }
                    }
                });
                
                if (nearestCity) {
                    // 检查撤退路线是否危险
                    const threat = influenceMap.getThreat(unitTile);
                    const urgency = threat.enemy > threat.my ? 200 : 0;
                    
                    this.tasks.push({
                        type: 'RETREAT',
                        priority: 1100 + urgency + (1 - hpPercent) * 100, // 血越低越紧急
                        target: nearestCity,
                        unit: unit,
                        requiredUnits: 1,
                        unitTypes: [unit.type],
                        reason: `HP${Math.round(hpPercent * 100)}%撤退维修`
                    });
                }
            }
            
            // HP 30-50% 且处于高危区域，也考虑撤退
            else if (hpPercent < 0.5 && unit.stats.cost > 300) {
                const unitTile = this.getUnitTile(unit);
                if (!unitTile) return;
                
                const threat = influenceMap.getThreat(unitTile);
                // 敌方威胁远大于己方
                if (threat.enemy > threat.my * 2) {
                    const nearestCity = cities.reduce((nearest, city) => {
                        const dist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
                        if (!nearest || dist < nearest.dist) {
                            return { city, dist };
                        }
                        return nearest;
                    }, null);
                    
                    if (nearestCity) {
                        this.tasks.push({
                            type: 'RETREAT',
                            priority: 800,
                            target: nearestCity.city,
                            unit: unit,
                            requiredUnits: 1,
                            unitTypes: [unit.type],
                            reason: '高危区域撤退'
                        });
                    }
                }
            }
        });
    }
    
    // 紧急防守任务（基地 + 所有受威胁/被占领的己方城市）
    generateEmergencyDefenseTasks(influenceMap) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        const enemyUnits = this.game.players[1 - this.playerId].units;

        // ========== 城市紧急防御（非基地）—— 回防被占领/被攻击的城市 ==========
        const threatenedCities = this.game.map.tiles.filter(t =>
            t.isCity && !t.isBase &&
            t.owner === this.playerId &&
            (
                (t.capturingPlayer !== undefined && t.capturingPlayer !== null && t.capturingPlayer !== this.playerId) ||
                (t.units && t.units.some(u => u.owner !== this.playerId))
            )
        );

        for (const city of threatenedCities) {
            const isBeingCaptured = city.capturingPlayer !== undefined && city.capturingPlayer !== null && city.capturingPlayer !== this.playerId;
            const enemyOnCity = city.units ? city.units.filter(u => u.owner !== this.playerId) : [];
            const capturingInfantry = isBeingCaptured ? enemyOnCity.find(u => u.type === 'INFANTRY') : null;

            // 城市被占领：最高紧急度，回防该城市
            if (isBeingCaptured) {
                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: 2400 + (city.captureProgress || 0) * 15 + this.getCityDefenseBonus(city),
                    target: city,
                    enemyUnit: capturingInfantry || enemyOnCity[0] || null,
                    requiredUnits: 3,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER', 'ARTILLERY', 'INFANTRY'],
                    reason: `紧急回防！城市${city.q},${city.r}正在被占领(进度${city.captureProgress || 0})`
                });
            }

            // 生成针对城市上敌军的清除任务（更高优先级驱逐）
            for (const enemy of enemyOnCity) {
                const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                this.tasks.push({
                    type: 'EMERGENCY_DEFEND',
                    priority: 2200 + Math.round(100 * wt) + this.getCityDefenseBonus(city) * 0.5,
                    target: city,
                    enemyUnit: enemy,
                    requiredUnits: 2,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'FIGHTER'],
                    reason: `清除占据我方城市${city.q},${city.r}的敌军${enemy.type}`
                });
            }
        }

        // ========== 进攻模式下：未设防城市遭步兵/突击队渗透预警 ==========
        if (this.strategicMode && (this.strategicMode === 'PRESSURE' || this.strategicMode === 'ATTACK_CITY')) {
            const undefendedCities = this.game.map.tiles.filter(t =>
                t.isCity && !t.isBase &&
                t.owner === this.playerId &&
                // 未被占领、没有敌军在上面、没有己方守军
                (!t.capturingPlayer || t.capturingPlayer === this.playerId) &&
                (!t.units || !t.units.some(u => u.owner !== this.playerId)) &&
                (!t.units || !t.units.some(u => u.owner === this.playerId))
            );
            
            for (const city of undefendedCities) {
                let bestInfiltrator = null;
                let bestInfiltratorDist = Infinity;
                
                for (const enemy of enemyUnits) {
                    if (enemy.type !== 'INFANTRY' && enemy.type !== 'COMMANDO') continue;
                    const enemyTile = this.getUnitTile(enemy);
                    if (!enemyTile) continue;
                    const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                    // 扩大探测范围：步兵在3回合行军范围内的威胁（移速*2+3，约9-11格，含隐匿突击队）
                    const detectRange = (enemy.stats.movement || 3) * 2 + 3;
                    if (dist <= detectRange && dist < bestInfiltratorDist) {
                        bestInfiltratorDist = dist;
                        bestInfiltrator = enemy;
                    }
                }
                
                if (bestInfiltrator) {
                    const distUrgency = Math.max(0, 10 - bestInfiltratorDist) * 150;
                    const cityValue = this.getCityDefenseBonus(city);
                    const distToBase = this.getDistanceToMyBase(city);
                    const baseProximity = Math.max(0, 10 - distToBase) * 50;
                    // 防守优先加成（由战略层 cityDefenseNeeded 触发）
                    const defenseBoost = (this.ai && this.ai._cityDefenseBoost) ? this.ai._cityDefenseBoost : 0;
                    
                    this.tasks.push({
                        type: 'EMERGENCY_DEFEND',
                        priority: 2100 + distUrgency + Math.floor(cityValue * 0.5) + baseProximity + defenseBoost,
                        target: city,
                        enemyUnit: bestInfiltrator,
                        requiredUnits: bestInfiltratorDist <= 4 ? 3 : 2,
                        unitTypes: ['TANK', 'HEAVY_TANK', 'INFANTRY', 'ARTILLERY'],
                        reason: `预警！敌军${bestInfiltrator.type}距${bestInfiltratorDist}格逼近城市${city.q},${city.r}`
                    });
                }
            }
        }

        // ========== 基地紧急防御 ==========
        if (!myBase) return;
        
        // 检查基地周围的敌方威胁
        let baseThreats = [];
        enemyUnits.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            
            const dist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
            const threatRange = enemy.stats.movement + (enemy.stats.range || 1);

            // 仅检测真正能威胁基地的敌军：2回合内可达或已在攻击范围内
            const detectRadius = Math.min(threatRange + 1, 6);
            if (dist > detectRadius && !(enemy.type === 'BOMBER' && dist <= threatRange + 3)) return;

            if (dist <= detectRadius) {
                const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                baseThreats.push({
                    unit: enemy,
                    tile,
                    distance: dist,
                    weight: wt,
                    threatLevel: Math.round(50 * wt + (Math.max(0, threatRange - dist)) * 20)
                });
            }
        });
        
        // 按威胁程度排序
        baseThreats.sort((a, b) => b.threatLevel - a.threatLevel);
        
        // 生成防守任务
        if (baseThreats.length > 0) {
            // 最高优先级：消灭接近基地的高权重威胁（例如步兵）
            const highThreats = baseThreats.filter(t => t.weight && t.weight > 1.4);
            if (highThreats.length > 0) {
                this.tasks.push({
                    type: 'EMERGENCY_DEFEND',
                    priority: 2000 + highThreats[0].threatLevel,
                    target: highThreats[0].tile,
                    enemyUnit: highThreats[0].unit,
                    requiredUnits: Math.min(3, highThreats.length + 1),
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER', 'ARTILLERY', 'SUPPLY_TRUCK']
                });
            }

            // 其他威胁（按权重排序）
            baseThreats.sort((a, b) => b.threatLevel - a.threatLevel).slice(0, 2).forEach(threat => {
                this.tasks.push({
                    type: 'DEFEND_BASE',
                    priority: 1500 + threat.threatLevel,
                    target: threat.tile,
                    enemyUnit: threat.unit,
                    requiredUnits: 2,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'SUPPLY_TRUCK']
                });
            });
        }
        
        // 基地需要2个步兵驻守：计数当前步兵，缺编即触发驻防
        const baseInfantryCount = myBase.units
            ? myBase.units.filter(u => u.type === 'INFANTRY' && u.owner === this.playerId).length
            : 0;
        // 附加条件：即使 baseThreats 为空，但若有敌军在固定半径内（例如6格）也应触发驻守
        let nearbyEnemyClose = false;
        try {
            for (const enemy of enemyUnits) {
                const tile = this.getUnitTile(enemy);
                if (!tile) continue;
                const d = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                if (d <= 6) { nearbyEnemyClose = true; break; }
            }
        } catch (e) {
            nearbyEnemyClose = false;
        }

        if (baseInfantryCount < 2 && (baseThreats.length > 0 || nearbyEnemyClose)) {
            const deficit = 2 - baseInfantryCount;
            this.tasks.push({
                type: 'GARRISON_BASE',
                priority: 1800 + deficit * 50,
                target: myBase,
                requiredUnits: deficit,
                unitTypes: ['INFANTRY'],
                reason: `基地步兵驻防(${baseInfantryCount}/2步兵)`
            });
        }

            // 为基地附近的真实威胁目标调用炮兵/轰炸机进行消灭
            // 不再使用 forceHold 锁定——单位应在消除紧迫威胁后恢复自由行动
            try {
                if (baseThreats.length > 0) {
                    const myUnits = this.game.players[this.playerId].units || [];
                    baseThreats.filter(t => t.distance <= 4).slice(0, 2).forEach(threat => {
                        const targetTile = threat.tile;
                        const candidates = myUnits.filter(u => ['ARTILLERY','BOMBER'].includes(u.type) && u.movementLeft > 0);
                        let assigned = 0;
                        for (const u of candidates) {
                            const uTile = this.getUnitTile(u);
                            if (!uTile) continue;
                            if (this.combatCalc.canReachAndAttack(u, uTile, targetTile)) {
                                this.tasks.push({
                                    type: 'ELIMINATE_ENEMY',
                                    priority: 1800 + threat.threatLevel + (u.type === 'BOMBER' ? 120 : 60),
                                    target: targetTile,
                                    enemyUnit: threat.unit,
                                    requiredUnits: 1,
                                    unitTypes: ['ARTILLERY','BOMBER'],
                                    forceHold: false   // 不再锁定：消灭威胁后单位回归正常行动
                                });
                                assigned++;
                            }
                            if (assigned >= 2) break;
                        }
                    });
                }
            } catch (e) {}
            
            // 每回合重新评估，旧的锁定全部清除，由本回合任务决定
            this.lockedUnitsForBase.clear();

            // 若基地被占领或基地内存在敌军，强制附近火炮/轰炸机攻击基地内敌军并锁定直到清除
            try {
                const enemiesInBase = (myBase.units || []).filter(u => u.owner !== this.playerId);
                if (enemiesInBase.length > 0) {
                    const myUnits = this.game.players[this.playerId].units || [];
                    enemiesInBase.forEach((enemyUnit, idx) => {
                        const enemyTile = this.getUnitTile(enemyUnit) || myBase;
                        this.tasks.push({
                            type: 'ELIMINATE_ENEMY',
                            priority: 3000 + (idx * 50),
                            target: enemyTile,
                            enemyUnit: enemyUnit,
                            requiredUnits: 1,
                            unitTypes: ['ARTILLERY','BOMBER'],
                            forceHold: true
                        });

                        const candidates = myUnits.filter(u => ['ARTILLERY','BOMBER'].includes(u.type) && u.movementLeft > 0);
                        let assigned = 0;
                        for (const u of candidates) {
                            const uTile = this.getUnitTile(u);
                            if (!uTile) continue;
                            const d = Utils.hexDistance(uTile.q, uTile.r, enemyTile.q, enemyTile.r);
                            if (d <= 3 && this.combatCalc.canReachAndAttack(u, uTile, enemyTile)) {
                                try { this.lockedUnitsForBase.add(this.getUnitId(u)); } catch (e) {}
                                assigned++;
                            }
                            if (assigned >= 2) break;
                        }
                    });
                }
            } catch (e) {}
    }
    
    // 基地进攻任务
    generateBaseAttackTasks(influenceMap) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
        if (!enemyBase) return;
        
        const myUnits = this.game.players[this.playerId].units;
        const enemyUnits = this.game.players[1 - this.playerId].units;
        const threat = influenceMap.getThreat(enemyBase);
        
        // 【新增】评估敌方实力
        const enemy = this.game.players[1 - this.playerId];
        const player = this.game.players[this.playerId];
        const economyInfo = this.strategicLayer.evaluateEconomy(player, enemy);
        const forceRatio = this.strategicLayer.calculateForceRatio(player, enemy);
        
        // 【新增】判断敌方是否强大（经济或兵力）
        const enemyIsStrong = economyInfo.enemyMoney > 500 || 
                             economyInfo.incomeRatio < 0.9 ||
                             enemyUnits.length >= myUnits.length;
        
        // 【新增】检查敌方还有多少城市
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === 1 - this.playerId
        ).length;
        
        // 计算对敌方基地的威胁优势
        const canAttackBase = threat.my > threat.enemy * 0.8;
        
        // 检查是否有步兵可以占领
        let closestInfantry = null;
        let closestDist = Infinity;
        
        myUnits.filter(u => u.type === 'INFANTRY').forEach(infantry => {
            const tile = this.getUnitTile(infantry);
            if (!tile) return;
            const dist = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
            if (dist < closestDist) {
                closestDist = dist;
                closestInfantry = infantry;
            }
        });
        
        // 【改进】根据敌方实力调整基地攻击优先级
        // 占领（步兵）默认优先级高于清除守军（坦克/火炮），确保步兵先到达基地附近
        let basePriority = 1500;
        let capturePriority = 1650;
        
        // 敌方城市数 → 严格禁止仓促进攻基地，必须逐城推进
        if (enemyCities >= 6) {
            return; // 6+城：绝对禁止攻基地，必须先蚕食外围
        } else if (enemyCities >= 4) {
            if (forceRatio < 4.0) return; // 4-5城：需要4倍兵力碾压才考虑
            basePriority -= 2000;
            capturePriority -= 2000;
        } else if (enemyCities >= 2) {
            const penaltyPerCity = 900;
            const totalPenalty = enemyCities * penaltyPerCity;
            basePriority -= totalPenalty;
            capturePriority -= totalPenalty;
            if (forceRatio < 2.2) basePriority -= 600;
            console.log(`  敌方还有${enemyCities}座城市未攻陷，基地进攻优先级降低${totalPenalty}，先扫清外围`);
        } else if (enemyCities === 1) {
            basePriority -= 500;
            capturePriority -= 500;
        }
        
        // 降低后优先级低于阈值则完全放弃基地任务
        if (basePriority < 200 && capturePriority < 200) return;
        
        // 如果我方有巨大优势，提高基地攻击优先级
        if (forceRatio > 2.0 && economyInfo.incomeRatio > 1.5) {
            basePriority += 300;
            capturePriority += 300;
            console.log(`  我方巨大优势，直接攻击基地结束战斗！`);
        }
        
        // 步兵很近时提高优先级
        if (closestDist <= 3) {
            basePriority += 200;
            capturePriority += 200;
        }
        
        // 如果有占领优势，进攻基地
        if (canAttackBase || closestDist <= 4) {
            // 清除基地守军
            if (enemyBase.units && enemyBase.units.length > 0) {
                this.tasks.push({
                    type: 'ATTACK_BASE',
                    priority: basePriority,
                    target: enemyBase,
                    requiredUnits: 3,
                    unitTypes: ['HEAVY_TANK', 'TANK', 'BOMBER', 'ARTILLERY', 'SUPPLY_TRUCK']
                });
            }
            
            // 派步兵/特种兵占领
            this.tasks.push({
                type: 'CAPTURE_BASE',
                priority: capturePriority + (canAttackBase ? 300 : 0),
                target: enemyBase,
                requiredUnits: 2,
                unitTypes: ['INFANTRY', 'COMMANDO']
            });
        }
    }
    
    // 消灭敌军任务 — isDefend=true 时大幅提升基地附近敌军的优先级
    generateEliminationTasks(influenceMap, isDefend = false) {
        const enemies = this.game.players[1 - this.playerId].units;
        const myUnits = this.game.players[this.playerId].units;
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        
        // 【新增】评估敌方实力，决定是否优先消灭敌军
        const enemy = this.game.players[1 - this.playerId];
        const player = this.game.players[this.playerId];
        const economyInfo = this.strategicLayer.evaluateEconomy(player, enemy);
        
        // 敌方强大时，消灭敌军优先级提高
        const enemyIsStrong = economyInfo.enemyMoney > 500 || 
                             economyInfo.incomeRatio < 0.9 ||
                             enemies.length >= myUnits.length;
        const eliminationBonus = enemyIsStrong ? 200 : 0;
        
        enemies.forEach(enemy => {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) return;
            
            // 评估消灭这个敌人的价值
            let value = enemy.stats.cost;
            
            // 高价值目标加成 - 提高优先级
            if (enemy.type === 'BOMBER') value *= 2.0;
            if (enemy.type === 'HEAVY_TANK') value *= 1.5;
            if (enemy.type === 'ARTILLERY') value *= 1.8;  // 火炮威胁大，优先消灭
            if (enemy.type === 'HOWITZER') value *= 2.1;  // 榴弹炮远程溅射威胁极大
            if (enemy.type === 'SUPPLY_TRUCK') value *= 1.3;  // 补给车是支援核心
            if (enemy.type === 'FIGHTER') value *= 1.3;
            
            // 低血量加成（容易击杀）- 提高奖励
            const hpPercent = enemy.currentHealth / enemy.stats.health;
            if (hpPercent < 0.3) value *= 2.5;
            else if (hpPercent < 0.5) value *= 1.8;
            else if (hpPercent < 0.7) value *= 1.3;
            
            // 位置价值
            if (enemyTile.isCity) value *= 1.5;
            if (enemyTile.isBase) value *= 2.0;  // 在基地附近的敌人最重要
            // 如果敌军实际进入或占领我方城市/基地，极大提升优先级（紧急消灭）
            if (enemyTile.isBase && enemyTile.baseOwner === this.playerId) {
                // 入侵我方基地：最高优先级，放大价值
                value *= 4.0;
            } else if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                // 入侵我方城市：显著提升
                value *= 2.5;
            }
            const threat = influenceMap.getThreat(enemyTile);
            if (threat.my > threat.enemy) value *= 1.3; // 我方优势区域
            
            // 【新增】正在占领我方城市的敌军优先级调整：降低倍数并限制作用范围
                if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                    const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                    const distToBase = myBase ? Utils.hexDistance(enemyTile.q, enemyTile.r, myBase.q, myBase.r) : Infinity;
                    const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                    if (distToBase <= 3) {
                        value *= wt; // 使用权重提升靠近本位的威胁
                    }
                }
            
            // 找到能攻击这个敌人的单位
            let canBeAttacked = false;
            let attackerCount = 0;
            for (const myUnit of myUnits) {
                const myTile = this.getUnitTile(myUnit);
                if (!myTile || myUnit.movementLeft === 0) continue;
                if (this.combatCalc.canReachAndAttack(myUnit, myTile, enemyTile)) {
                    canBeAttacked = true;
                    attackerCount++;
                }
            }
            
            if (canBeAttacked) {
                // 有多个攻击者时优先级更高（可以集火）
                const focusBonus = Math.min(attackerCount - 1, 3) * 50;
                // 对于正在我方城市/基地的敌军，进一步提高优先级和所需部队数
                let extraPriority = 0;
                let required = Math.ceil(enemy.currentHealth / 10);
                if (enemyTile.isBase && enemyTile.baseOwner === this.playerId) {
                    // 对于在我方基地的敌军，强制更高优先级和更多所需部队
                    extraPriority += 1000;
                    required = Math.max(required, Math.ceil(enemy.currentHealth / 6));
                } else if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                    extraPriority += 500;
                    required = Math.max(required, Math.ceil(enemy.currentHealth / 8));
                }

                // 如果敌方为步兵并且位于我方城市/基地，进一步提高优先级（防止占领）
                if (enemy.type === 'INFANTRY' && ( (enemyTile.isBase && enemyTile.baseOwner === this.playerId) || (enemyTile.isCity && enemyTile.owner === this.playerId) )) {
                    if (enemyTile.isBase) {
                        extraPriority += 1500; // 基地内步兵更危险
                        required = Math.max(required, Math.ceil(enemy.currentHealth / 5));
                    } else {
                        extraPriority += 800; // 城市内步兵
                        required = Math.max(required, Math.ceil(enemy.currentHealth / 6));
                    }
                    // 增强描述
                    // note: reason 已在任务创建时设置为占领/入侵描述，这里无需额外字段
                }

                // 【新增】如果敌军位于我方领土内部（两格半径内多数为我方所有），提高优先级；同时统计两格内友军作为包围判定
                try {
                    // 获取距离<=2的地图格子（包含环内所有格子但排除自身）
                    const allTiles = Array.isArray(this.game.map.tiles) ? this.game.map.tiles : [];
                    const tilesInRadius2 = allTiles.filter(t => {
                        const d = Utils.hexDistance(t.q, t.r, enemyTile.q, enemyTile.r);
                        return d <= 2 && !(t.q === enemyTile.q && t.r === enemyTile.r);
                    });

                    const ownedNeighbors = tilesInRadius2.filter(n => n.owner === this.playerId).length;
                    const ratio = ownedNeighbors / Math.max(1, tilesInRadius2.length);
                    if (ratio >= (CONFIG.AI && CONFIG.AI.ELIMINATION_TERRITORY_NEIGHBOR_RATIO || 0.66)) {
                        const territoryBonus = (CONFIG.AI && CONFIG.AI.ELIMINATION_TERRITORY_PRIORITY_BONUS) || 400;
                        extraPriority += territoryBonus;
                    }

                    // 统计两格半径内的我方单位数作为包围判定
                    const friendlyNearby = myUnits.reduce((acc, u) => {
                        const t = this.getUnitTile(u);
                        if (!t) return acc;
                        const d = Utils.hexDistance(t.q, t.r, enemyTile.q, enemyTile.r);
                        return acc + (d <= 2 ? 1 : 0);
                    }, 0);
                    const surroundThresh = (CONFIG.AI && CONFIG.AI.ELIMINATION_SURROUND_FRIEND_UNITS) || 3;
                    if (friendlyNearby >= surroundThresh) {
                        const surroundBonus = (CONFIG.AI && CONFIG.AI.ELIMINATION_SURROUND_PRIORITY_BONUS) || 300;
                        extraPriority += surroundBonus;
                        // 当被包围时，所需部队可以适当降低（更易集火），但保守处理不降低超过50%
                        required = Math.max(1, Math.ceil(required * 0.75));
                    }
                } catch (e) {
                    // 防护：不应因检测异常阻断任务生成
                }

                this.tasks.push({
                    type: 'ELIMINATE_ENEMY',
                    priority: 900 + value / 3 + focusBonus + eliminationBonus + extraPriority,
                    target: enemyTile,
                    enemyUnit: enemy,
                    requiredUnits: required,
                    unitTypes: ['ANY'],
                    reason: (enemyTile.isBase || enemyTile.isCity) ? `消灭入侵我方${enemyTile.isBase ? '基地' : '城市'}的敌军` : undefined
                });
            }
        });

        // 【DEFEND模式专属】为所有敌军额外生成一份按离基地距离加权的消除任务
        // 确保即使某些敌军积分稍低，只要靠近我方基地就会被优先清除
        if (isDefend && myBase) {
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                const distToBase = Utils.hexDistance(enemyTile.q, enemyTile.r, myBase.q, myBase.r);
                if (distToBase <= 8) {
                    const proximityUrgency = Math.max(0, 800 - distToBase * 100); // 越近越紧急
                    const alreadyHasTask = this.tasks.some(t => t.type === 'ELIMINATE_ENEMY' && t.target === enemyTile);
                    if (!alreadyHasTask) {
                        const hpPercent = enemy.currentHealth / enemy.stats.health;
                        const required = Math.max(2, Math.ceil(enemy.currentHealth / (hpPercent < 0.5 ? 5 : 8)));
                        this.tasks.push({
                            type: 'ELIMINATE_ENEMY',
                            priority: 950 + proximityUrgency,
                            target: enemyTile,
                            enemyUnit: enemy,
                            requiredUnits: required,
                            unitTypes: ['ANY'],
                            reason: `【防御优先】清除距基地${distToBase}格的${enemy.type}威胁`
                        });
                    }
                }
            }
        }
    }
    
    // 占领城市任务
    generateCaptureTasks(influenceMap) {
        // 【新增】获取已有占领目标的步兵数量
        const infantryTargets = new Map();  // 统计每个城市已有多少步兵在前往
        const myInfantry = this.game.players[this.playerId].units.filter(u => u.type === 'INFANTRY');
        
        for (const inf of myInfantry) {
            const rememberedTask = this.getRememberedTask(inf);
            if (rememberedTask && rememberedTask.taskType === 'CAPTURE_CITY') {
                const key = `${rememberedTask.targetQ},${rememberedTask.targetR}`;
                infantryTargets.set(key, (infantryTargets.get(key) || 0) + 1);
            }
        }
        
        // 中立城市 - 优先级低于敌方城市
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        
        neutralCities.forEach(city => {
            const cityKey = `${city.q},${city.r}`;
            
            const threat = influenceMap.getThreat(city);
            const isSafe = threat.my >= threat.enemy;
            
            // 【修改】安全城市可分配2个步兵加速占领，其他城市1个
            const maxInfantry = isSafe ? 2 : 1;
            const assignedInfantry = infantryTargets.get(cityKey) || 0;
            if (assignedInfantry >= maxInfantry) {
                return;  // 跳过这个城市的任务生成
            }
            
            const distToMyBase = this.getDistanceToMyBase(city);
            
            // 【修改】安全城市可要求2个步兵
                // 离我方基地越近，优先级越高
                const proximityBonusNeutral = Math.max(0, 8 - distToMyBase) * 35;
                const strategicBonus = (city.cityType === 'missile' || city.cityType === 'supply') ? 300
                    : (city.cityType === 'metropolis') ? 250 : (city.cityType === 'industrial' || city.cityType === 'airport') ? 100 : getNormalCityEarlyGameBoostFn(this.game.turn);
                this.tasks.push({
                    type: 'CAPTURE_NEUTRAL',
                    priority: 800 + strategicBonus + (isSafe ? 200 : 0) - distToMyBase * 8 + proximityBonusNeutral,
                    target: city,
                    requiredUnits: isSafe ? 2 : 2,
                    unitTypes: ['INFANTRY'],
                    isSafe: isSafe  // 记录是否安全
                });
        });
        
        // 敌方城市 - 攻占敌方城市比中立城市更重要！
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && !t.isBase && t.owner === 1 - this.playerId
        );
        
        enemyCities.forEach(city => {
            // 如果城市最近易主（之前属于我方但被夺走），提高优先级以便快速回夺
            const cityKey = `${city.q},${city.r}`;
            let changedTurn, prevOwner, isRecentChange, wasMyCity;
            try {
                const ai = this.ai || null;
                if (ai && ai.cityOwnerChangedTime) {
                    changedTurn = ai.cityOwnerChangedTime.get(cityKey);
                    prevOwner = ai.cityOwnerPreviousOwner.get(cityKey);
                    const window = (ai.config && ai.config.recentOwnerChangeWindow) || 3;
                    isRecentChange = typeof changedTurn !== 'undefined' && ((ai.game.turnNumber || ai.game.turn || 0) - changedTurn) <= window;
                    wasMyCity = prevOwner === ai.playerId;
                } else {
                    changedTurn = undefined;
                    prevOwner = undefined;
                    isRecentChange = false;
                    wasMyCity = false;
                }
            } catch (e) {
                changedTurn = undefined; prevOwner = undefined; isRecentChange = false; wasMyCity = false;
            }
            const threat = influenceMap.getThreat(city);
            const hasAdvantage = threat.my > threat.enemy * 1.1;
            const distToMyBase = this.getDistanceToMyBase(city);
            const distToEnemyBase = this.getDistanceToEnemyBase(city);
            const isNearby = distToMyBase < 8;
            const isStrategic = distToEnemyBase < 5; // 靠近敌方基地的城市更重要
            const isEmpty = !city.units || city.units.length === 0;

            // 战略中心奖励（导弹/补给/大都市影响全局战力）
            let strategicTypeBonus = 0;
            if (city.cityType === 'missile' || city.cityType === 'supply') strategicTypeBonus = 400;
            else if (city.cityType === 'metropolis') strategicTypeBonus = 350;
            else if (city.cityType === 'industrial' || city.cityType === 'airport') strategicTypeBonus = 150;
            else strategicTypeBonus = Math.round(getNormalCityEarlyGameBoostFn(this.game.turn) * 1.5); // 普通城镇早期收入剪刀差更大

            // 先清除守军 - 最高优先级（夺城战优先级大幅提升）
            if (!isEmpty) {
                let bonus = 0;
                if (isRecentChange && wasMyCity) bonus += 800; // 强烈优先回夺
                this.tasks.push({
                    type: 'ATTACK_CITY',
                    priority: 1800 + (hasAdvantage ? 700 : 0) + (isNearby ? 500 : 0) + (isStrategic ? 500 : 0) + strategicTypeBonus + bonus,
                    target: city,
                    requiredUnits: 3,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'BOMBER', 'FIGHTER'],
                    reason: isRecentChange && wasMyCity ? '易主城市：优先清除守军并回夺' : `清除${city.cityType || '城市'}守军后占领`
                });
            }
            
            // 【增强】占领敌方空城 - 最高优先级之一！
            // 每占领一个敌方城市，敌人就少一份收入，我们多一份收入
                if (isEmpty) {
                // 检查附近是否有己方步兵可以到达
                const myInfantry = this.game.players[this.playerId].units.filter(u => u.type === 'INFANTRY');
                let closestInfantryDist = Infinity;
                for (const inf of myInfantry) {
                    const infTile = this.getUnitTile(inf);
                    if (infTile) {
                        const dist = Utils.hexDistance(city.q, city.r, infTile.q, infTile.r);
                        if (dist < closestInfantryDist) closestInfantryDist = dist;
                    }
                }
                
                // 有步兵可以到达时，大幅提高优先级
                    const reachBonus = closestInfantryDist <= 3 ? 800 : (closestInfantryDist <= 5 ? 500 : (closestInfantryDist <= 7 ? 200 : 0));

                const proximityBonusEnemy = Math.max(0, 10 - distToMyBase) * 40; // 更强的靠近加成
                let captureBonus = 0;
                if (isRecentChange && wasMyCity) captureBonus += 600; // 优先占回空城
                this.tasks.push({
                    type: 'CAPTURE_ENEMY_CITY',
                    priority: 2000 + (hasAdvantage ? 600 : 0) + (isNearby ? 400 : 0) + (isStrategic ? 400 : 0) + strategicTypeBonus + reachBonus + proximityBonusEnemy + captureBonus,
                    target: city,
                    requiredUnits: 2,
                    unitTypes: ['INFANTRY'],
                    reason: isRecentChange && wasMyCity ? `易主空城：优先回夺` : `占领敌方空城(经济打击)`
                });
            } else {
                // 有守军时也分配步兵占领任务（但优先级低于战斗清除任务）
                const proximityBonusEnemy2 = Math.max(0, 10 - distToMyBase) * 30;
                let recaptureBonus = 0;
                if (isRecentChange && wasMyCity) recaptureBonus += 600;
                this.tasks.push({
                    type: 'CAPTURE_ENEMY_CITY',
                    priority: 1300 + (hasAdvantage ? 700 : 0) + (isNearby ? 500 : 0) + (isStrategic ? 500 : 0) + strategicTypeBonus + proximityBonusEnemy2 + recaptureBonus,
                    target: city,
                    requiredUnits: 2,
                    unitTypes: ['INFANTRY']
                });
            }
        });
    }
    
    // 战术推进任务
    generateAdvanceTasks(influenceMap) {
        // 获取敌方基地位置
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
        if (!enemyBase) return;
        
        // 在争夺区域建立前进阵地
        const contestedAreas = this.game.map.tiles.filter(tile => {
            if (tile.terrain === 'water' && this.game.gameMode !== 'naval') return false;
            const contest = influenceMap.getContestLevel(tile);
            return contest > 0.3 && contest < 0.8;
        });
        
        // 选择靠近敌方基地的争夺区域
        contestedAreas.sort((a, b) => {
            const distA = Utils.hexDistance(a.q, a.r, enemyBase.q, enemyBase.r);
            const distB = Utils.hexDistance(b.q, b.r, enemyBase.q, enemyBase.r);
            return distA - distB;
        });
        
        const advanceTarget = contestedAreas[0];
        if (advanceTarget) {
            this.tasks.push({
                type: 'ADVANCE',
                priority: 400,
                target: advanceTarget,
                requiredUnits: 2,
                unitTypes: ['TANK', 'HEAVY_TANK', 'INFANTRY', 'SUPPLY_TRUCK']
            });
        }
    }
    
    // 经济扩张任务
    generateExpansionTasks(influenceMap) {
        // 占领未占领的地块（靠近己方区域）
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return;
        
        const uncontrolled = this.game.map.tiles.filter(t => 
            t.owner === null && 
            !t.isCity && 
            t.terrain !== 'water' &&
            t.income > 5
        );
        
        // 按距离和收入排序
        uncontrolled.sort((a, b) => {
            const distA = Utils.hexDistance(a.q, a.r, myBase.q, myBase.r);
            const distB = Utils.hexDistance(b.q, b.r, myBase.q, myBase.r);
            const valueA = a.income / (distA + 1);
            const valueB = b.income / (distB + 1);
            return valueB - valueA;
        });
        
        // 只生成少量扩张任务
        uncontrolled.slice(0, 3).forEach(tile => {
            const threat = influenceMap.getThreat(tile);
            if (threat.enemy > threat.my * 1.5) return; // 太危险
            
            this.tasks.push({
                type: 'EXPAND',
                priority: 200 + tile.income * 5,
                target: tile,
                requiredUnits: 1,
                unitTypes: ['INFANTRY', 'TANK']
            });
        });
    }
    
    // 【增强】步兵占领保护任务 - 派部队保护正在占领的步兵，特别是有敌军时
    generateProtectionTasks(influenceMap) {
        const enemies = this.game.players[1 - this.playerId].units;
        
        // 检查所有正在占领的位置（敌方城市、中立城市、敌方基地）
        const capturingTiles = this.game.map.tiles.filter(tile => {
            // 检查是否有己方步兵在上面
            const hasMyInfantry = tile.units && tile.units.some(u => 
                u.type === 'INFANTRY' && u.owner === this.playerId
            );
            if (!hasMyInfantry) return false;
            
            // 必须是需要占领的位置
            if (tile.isBase) {
                return tile.baseOwner !== this.playerId;  // 敌方基地
            }
            if (tile.isCity) {
                return tile.owner !== this.playerId;  // 敌方或中立城市
            }
            return false;
        });
        
        capturingTiles.forEach(captureTile => {
            const progressRatio = captureTile.captureProgress ? 
                captureTile.captureProgress / (captureTile.maxCaptureProgress || 10) : 0;
            
            // 计算附近敌军威胁
            let nearbyEnemyThreat = 0;
            let nearestEnemyDist = Infinity;
            
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                
                const dist = Utils.hexDistance(captureTile.q, captureTile.r, enemyTile.q, enemyTile.r);
                const threatRange = enemy.stats.movement + (enemy.stats.range || 1);
                
                if (dist <= threatRange + 1) {
                    // 敌人可以在下回合攻击到
                    nearbyEnemyThreat += enemy.stats.attack;
                    if (dist < nearestEnemyDist) {
                        nearestEnemyDist = dist;
                    }
                }
            }
            
            // 基础优先级
            let basePriority = captureTile.isBase ? 1300 : 800;
            
            // 有敌军威胁时大幅提高优先级
            if (nearbyEnemyThreat > 0) {
                basePriority += 400 + nearbyEnemyThreat * 5;
                // 敌人越近越紧急
                if (nearestEnemyDist <= 2) basePriority += 300;
                else if (nearestEnemyDist <= 3) basePriority += 150;
            }
            
            // 占领进度越高越重要
            basePriority += progressRatio * 500;
            
            // 计算需要的保护单位数量
            let requiredProtectors = 1;
            if (nearbyEnemyThreat > 50) requiredProtectors = 2;
            if (nearbyEnemyThreat > 100) requiredProtectors = 3;
            
            // 找到周围的保护位置
            const protectPositions = this.game.map.getNeighborTiles(captureTile.q, captureTile.r)
                .filter(t => t.terrain !== 'water' && this.game.map.isPassable(t, { type: 'TANK' }));
            
            // 检查已有多少友军在保护
            let existingProtectors = 0;
            protectPositions.forEach(pos => {
                if (pos.units) {
                    existingProtectors += pos.units.filter(u => 
                        u.owner === this.playerId && u.type !== 'INFANTRY'
                    ).length;
                }
            });
            
            // 如果保护不足，生成保护任务（使用封顶机制，避免数值无限叠加）
            const neededProtectors = Math.max(0, requiredProtectors - existingProtectors);

            if (neededProtectors > 0 || nearbyEnemyThreat > 0) {
                // 基础值与分项（封顶）
                const baseProtect = 700; // 基础保护优先级
                const threatBonus = Math.min(nearbyEnemyThreat * 4, 300); // 限制最大 +300
                const progressBonus = Math.min(progressRatio * 300, 300); // 占领进度最多 +300
                const distanceBonus = nearestEnemyDist <= 2 ? 200 : nearestEnemyDist <= 3 ? 100 : 0;

                let totalPriority = baseProtect + threatBonus + progressBonus + distanceBonus;
                const MAX_PROTECT_PRI = 1400;
                totalPriority = Math.min(totalPriority, MAX_PROTECT_PRI);

                // 为每个空闲的保护位置生成任务
                protectPositions.forEach(pos => {
                    const hasFriendly = pos.units && pos.units.some(u => 
                        u.owner === this.playerId && u.type !== 'INFANTRY'
                    );
                    if (hasFriendly) return;

                    this.tasks.push({
                        type: 'PROTECT_CAPTURE',
                        priority: totalPriority,
                        target: pos,
                        protectedTile: captureTile,
                        requiredUnits: 1,
                        unitTypes: ['HEAVY_TANK', 'TANK', 'ARTILLERY', 'FIGHTER', 'SUPPLY_TRUCK'],
                        reason: nearbyEnemyThreat > 0 ? 
                            `紧急保护(敌军威胁${nearbyEnemyThreat})` : 
                            `保护占领进度${Math.round(progressRatio * 100)}%`
                    });
                });

                // 如果有敌军威胁，还要生成消灭敌人的任务（优先级基于保护优先级）
                if (nearbyEnemyThreat > 0) {
                    for (const enemy of enemies) {
                        const enemyTile = this.getUnitTile(enemy);
                        if (!enemyTile) continue;

                        const dist = Utils.hexDistance(captureTile.q, captureTile.r, enemyTile.q, enemyTile.r);
                        if (dist <= 4) {
                            this.tasks.push({
                                type: 'ELIMINATE_ENEMY',
                                priority: totalPriority + 100,  // 比保护更高优先级
                                target: enemyTile,
                                enemyUnit: enemy,
                                requiredUnits: 2,
                                unitTypes: ['HEAVY_TANK', 'TANK', 'BOMBER', 'ARTILLERY', 'FIGHTER'],
                                reason: '消灭威胁占领的敌军'
                            });
                        }

                    }
                }
            }
        });
    }
    
    getDistanceToMyBase(tile) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return 100;
        return Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
    }
    
    getDistanceToEnemyBase(tile) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
        if (!enemyBase) return 100;
        return Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
    }
    
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
}


// ========== 6. 智能招募系统 ==========
class RecruitmentAdvisor {
    constructor(game, playerId) {
        this.game = game;
        this.playerId = playerId;
    }
    
    // 分析战局并决定招募策略
    analyzeAndRecommend(influenceMap, tasks) {
        const player = this.game.players[this.playerId];
        const enemy = this.game.players[1 - this.playerId];
        
        // 统计双方兵力
        const myForces = this.countForces(player);
        const enemyForces = this.countForces(enemy);
        
        // 分析战局态势
        const situation = this.analyzeSituation(myForces, enemyForces, tasks, influenceMap);
        
        // 【新增】计算前线位置（用于生产选址优化）
        const frontlineCenter = this.calculateFrontlineCenter(influenceMap);
        
        // 获取可招募的城市和基地
        const recruitableCities = this.game.map.tiles.filter(t => {
            if (t.units && t.units.length >= 3) return false;
            // 确保没有敌军
            if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
            // 基地用baseOwner判断，城市用owner判断
            if (t.isBase) return t.baseOwner === this.playerId;
            if (t.isCity) return t.owner === this.playerId;
            return false;
        });
        
        // 【新增】按到前线距离排序城市
        recruitableCities.sort((a, b) => {
            const distA = frontlineCenter ? Utils.hexDistance(a.q, a.r, frontlineCenter.q, frontlineCenter.r) : 0;
            const distB = frontlineCenter ? Utils.hexDistance(b.q, b.r, frontlineCenter.q, frontlineCenter.r) : 0;
            return distA - distB; // 距离前线近的优先
        });
        
        // 为每个城市生成招募建议
        const recommendations = [];
        
        for (const city of recruitableCities) {
            const recommendation = this.getRecruitmentForCity(city, player, situation, myForces, enemyForces, frontlineCenter);
            if (recommendation) {
                // 【新增】根据到前线距离调整优先级
                const distToFront = frontlineCenter ? Utils.hexDistance(city.q, city.r, frontlineCenter.q, frontlineCenter.r) : 5;
                const locationBonus = Math.max(0, 20 - distToFront * 2); // 距离前线近加分
                
                recommendations.push({
                    city,
                    unitType: recommendation.type,
                    priority: recommendation.priority + locationBonus,
                    reason: recommendation.reason,
                    distanceToFront: distToFront
                });
            }
        }
        
        // 按优先级排序
        recommendations.sort((a, b) => b.priority - a.priority);
        
        return {
            situation,
            myForces,
            enemyForces,
            recommendations,
            frontlineCenter
        };
    }
    
    // 【新增】计算前线中心位置
    calculateFrontlineCenter(influenceMap) {
        const contestedTiles = [];
        
        this.game.map.tiles.forEach(tile => {
            if (tile.terrain === 'water' && this.game.gameMode !== 'naval') return;
            const contest = influenceMap.getContestLevel(tile);
            if (contest > 0.3) {
                contestedTiles.push(tile);
            }
        });
        
        if (contestedTiles.length === 0) {
            // 没有争夺区域，使用敌方基地方向
            const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === 1 - this.playerId);
            const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
            if (enemyBase && myBase) {
                return {
                    q: Math.round((enemyBase.q + myBase.q) / 2),
                    r: Math.round((enemyBase.r + myBase.r) / 2)
                };
            }
            return null;
        }
        
        // 计算争夺区域的中心
        let sumQ = 0, sumR = 0;
        contestedTiles.forEach(t => {
            sumQ += t.q;
            sumR += t.r;
        });
        
        return {
            q: Math.round(sumQ / contestedTiles.length),
            r: Math.round(sumR / contestedTiles.length)
        };
    }
    
    // 统计兵力
    countForces(player) {
        const forces = {
            total: player.units.length,
            infantry: 0,
            tank: 0,
            heavyTank: 0,
            artillery: 0,
            fighter: 0,
            bomber: 0,
            totalValue: 0,
            totalAttack: 0,
            totalDefense: 0,
            avgHealth: 0
        };
        
        let totalHealth = 0;
        
        player.units.forEach(unit => {
            const efficiency = unit.currentHealth / unit.stats.health;
            
            switch (unit.type) {
                case 'INFANTRY': forces.infantry++; break;
                case 'TANK': forces.tank++; break;
                case 'HEAVY_TANK': forces.heavyTank++; break;
                case 'ARTILLERY': forces.artillery++; break;
                case 'LIGHT_ARTILLERY': forces.artillery++; break;
                case 'FIGHTER': forces.fighter++; break;
                case 'BOMBER': forces.bomber++; break;
            }
            
            forces.totalValue += unit.stats.cost * efficiency;
            forces.totalAttack += unit.stats.attack * efficiency;
            forces.totalDefense += unit.stats.defense * efficiency;
            totalHealth += efficiency;
        });
        
        forces.avgHealth = forces.total > 0 ? totalHealth / forces.total : 0;
        
        return forces;
    }
    
    // 分析战局态势
    analyzeSituation(myForces, enemyForces, tasks, influenceMap) {
        const player = this.game.players[this.playerId];
        
        // 经济状况
        let myIncome = 0;
        this.game.map.tiles.forEach(tile => {
            if (tile.owner === this.playerId) {
                // 敌军占领的城市/基地不提供收入
                if (tile.units && tile.units.length > 0 && tile.units[0].owner !== this.playerId) return;
                if ((tile.isCity || tile.isBase) && tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
                    myIncome += CONFIG.CITY_CONFIG[tile.cityType].income;
                } else if (tile.isBase) myIncome += CONFIG.INCOME.BASE;
                else if (tile.isCity) myIncome += CONFIG.INCOME.CITY;
                else myIncome += tile.income || 0;
            }
        });
        
        // 计算战力比
        const powerRatio = myForces.totalValue / Math.max(1, enemyForces.totalValue);
        
        // 判断态势
        let stance = 'balanced';
        if (powerRatio > 1.4) stance = 'dominant';
        else if (powerRatio > 1.15) stance = 'advantage';
        else if (powerRatio < 0.6) stance = 'critical';
        else if (powerRatio < 0.85) stance = 'disadvantage';
        
        // 分析任务需求
        const hasEmergency = tasks.some(t => t.type === 'EMERGENCY_DEFEND');
        const needCapture = tasks.filter(t => t.type.includes('CAPTURE')).length;
        const needAttack = tasks.filter(t => t.type.includes('ATTACK') || t.type === 'ELIMINATE_ENEMY').length;
        
        // 兵种需求分析
        const needInfantry = myForces.infantry < 2 || (needCapture > 2 && myForces.infantry < needCapture);
        const needAntiArmor = enemyForces.tank + enemyForces.heavyTank > myForces.tank + myForces.heavyTank;
        const needAntiAir = (enemyForces.fighter + enemyForces.bomber > 0) && (myForces.fighter === 0);
        const needRanged = enemyForces.artillery > 0 && myForces.bomber === 0;
        
        return {
            stance,
            powerRatio,
            income: myIncome,
            money: player.money,
            hasEmergency,
            needCapture,
            needAttack,
            needInfantry,
            needAntiArmor,
            needAntiAir,
            needRanged
        };
    }
    
    // 为特定城市生成招募建议
    getRecruitmentForCity(city, player, situation, myForces, enemyForces, frontlineCenter) {
        const money = player.money;
        // 统一经济层级
        const ECONOMY = {
            POOR: money < 300,
            OK: money >= 300 && money < 600,
            RICH: money >= 600 && money < 1000,
            VERY_RICH: money >= 1000
        };

        // 计算城市到前线距离
        const distToFront = frontlineCenter ? Utils.hexDistance(city.q, city.r, frontlineCenter.q, frontlineCenter.r) : 5;
        const isNearFront = distToFront <= 4;
        const isRear = distToFront >= 8;

        // 三档优先级常量
        const HIGH = 90, MID = 70, LOW = 50;

        // 如果该城市最近易主且之前属于我方，优先在此城补充可占领的步兵/部队
        let recentChangeBoost = 0;
        try {
            const ai = this.ai;
            if (ai && ai.cityOwnerChangedTime) {
                const key = `${city.q},${city.r}`;
                const changedTurn = ai.cityOwnerChangedTime.get(key);
                const prevOwner = ai.cityOwnerPreviousOwner.get(key);
                const isRecent = typeof changedTurn !== 'undefined' && ((ai.game.turnNumber || ai.game.turn || 0) - changedTurn) <= (ai.config.recentOwnerChangeWindow || 3);
                if (isRecent && prevOwner === ai.playerId) {
                    recentChangeBoost = 40; // 提升优先级
                }
            }
        } catch (e) {}

        // 紧急情况：优先招募防御单位（紧急不再推荐 ARTILLERY）
        if (situation.hasEmergency) {
            if (ECONOMY.RICH && city.isBase) return { type: 'HEAVY_TANK', priority: HIGH, reason: '紧急防御' };
            if (ECONOMY.OK || ECONOMY.RICH) return { type: 'TANK', priority: HIGH, reason: '紧急防御' };
            return { type: 'INFANTRY', priority: MID, reason: '紧急：补充步兵' };
        }

        // 基础需求：至少2个步兵
        if (situation.needInfantry && (ECONOMY.OK || ECONOMY.RICH || ECONOMY.VERY_RICH)) {
            return { type: 'INFANTRY', priority: HIGH + 20 + recentChangeBoost, reason: '保证占领能力' };
        }
        
        // 根据态势决定（简化并使用 ECONOMY）
        if (situation.stance === 'critical' || situation.stance === 'disadvantage') {
            // 劣势：优先性价比单位和防御单位
            if (ECONOMY.RICH || ECONOMY.OK) {
                return { type: 'TANK', priority: MID, reason: '性价比作战单位' };
            }
            if (ECONOMY.OK) return { type: 'INFANTRY', priority: LOW, reason: '经济型选择' };
        } else if (situation.stance === 'dominant' || situation.stance === 'advantage') {
            // 优势：可以招募高端单位
            if (city.isBase && ECONOMY.VERY_RICH && myForces.bomber < 2) {
                return { type: 'BOMBER', priority: HIGH, reason: '空中优势' };
            }
            if (ECONOMY.RICH) return { type: 'HEAVY_TANK', priority: MID, reason: '重装突击' };
            return { type: 'TANK', priority: MID, reason: '平衡兵种' };
        } else {
            // 均势：针对性招募
            if (situation.needAntiArmor) {
                if (ECONOMY.RICH && city.isBase) return { type: 'HEAVY_TANK', priority: MID, reason: '对抗敌方装甲' };
                if (ECONOMY.OK) return { type: 'ARTILLERY', priority: LOW, reason: '反装甲火力' };
            }

            if (situation.needRanged && ECONOMY.VERY_RICH && city.isBase) return { type: 'BOMBER', priority: MID, reason: '克制敌方火炮' };

            if (ECONOMY.RICH && myForces.tank + myForces.heavyTank < 4) return { type: 'TANK', priority: MID, reason: '主力作战' };
            if (ECONOMY.OK && myForces.artillery < 3) return { type: 'ARTILLERY', priority: LOW, reason: '火力支援' };
            if (ECONOMY.OK) return { type: 'INFANTRY', priority: LOW, reason: '经济型选择' };
        }
        
        // 【新增】根据位置调整招募策略
        // 前线城市：优先快速响应单位
        if (isNearFront) {
            if (money >= 600 && myForces.tank < 3) {
                return { type: 'TANK', priority: 72, reason: '前线快速响应' };
            }
            if (money >= 150) {
                return { type: 'INFANTRY', priority: 55 + recentChangeBoost, reason: '前线补充' };
            }
        }
        
        // 后方基地：可以招募高端单位（有时间到达前线）
        if (isRear && city.isBase) {
            if (money >= 1200 && myForces.bomber < 2) {
                return { type: 'BOMBER', priority: 75, reason: '后方战略单位' };
            }
            if (money >= 900 && myForces.heavyTank < 2) {
                return { type: 'HEAVY_TANK', priority: 70, reason: '后方重装' };
            }
        }
        
        // 存钱（如果金钱不足以招募有价值的单位）
        // 【改进】劣势方不再死守500金门槛，有钱就花
        const saveThreshold = situation.stance === 'critical' ? 100 : (situation.stance === 'disadvantage' ? 200 : 500);
        if (money < saveThreshold) {
            return null; // 不招募，存钱
        }
        
        // 劣势方兜底：哪怕钱不多也出步兵
        if (situation.stance === 'critical' || situation.stance === 'disadvantage') {
            return { type: 'INFANTRY', priority: 55 + recentChangeBoost, reason: '劣势方紧急补充' };
        }
        
        return null;
    }
}

// ========== 7. 强力AI玩家（整合所有系统）==========
class AdvancedAI {
    constructor(game, playerId, difficulty = 'hard', personality = 'ECONOMY_EMPIRE') {
        this.game = game;
        this.playerId = playerId;
        this.difficulty = difficulty;

        // 人格系统：决定天赋升级路径和招募偏好
        this.personality = personality;
        let persona = CONFIG.AI_PERSONALITIES[personality];
        if (persona) {
            console.log(`  [人格] ${persona.name}: ${persona.desc}`);
        }
        
        // 海战模式：覆盖人格的天赋优先级和招募偏好（海军至上）
        if (game && game.gameMode === 'naval' && persona) {
            persona = { ...persona }; // 浅拷贝避免修改原始配置
            persona.talentPriority = ['navy', ...persona.talentPriority.filter(t => t !== 'navy')];
            if (persona.recruitBias) {
                persona.recruitBias = { ...persona.recruitBias };
                persona.recruitBias.DESTROYER = Math.max(persona.recruitBias.DESTROYER || 1.0, 2.5);
                persona.recruitBias.CRUISER = Math.max(persona.recruitBias.CRUISER || 0.8, 2.0);
                persona.recruitBias.BATTLESHIP = Math.max(persona.recruitBias.BATTLESHIP || 1.0, 2.5);
                persona.recruitBias.CARRIER = Math.max(persona.recruitBias.CARRIER || 0.8, 2.0);
            }
            console.log(`  [海战-人格] ${persona.name} 天赋优先级重排: ${persona.talentPriority.join('→')}, 海军招募偏好大幅提升`);
        }
        this._persona = persona; // 缓存人格（含海战覆盖）
        
        // ========== V3.0 新架构：三层决策系统 ==========
        // 战略层：决定整体策略
        this.strategicLayer = new StrategicLayer(game, playerId);
        
        // 战术层：生成和执行行动计划
        this.beamSearch = new BeamSearchEngine(game, playerId);
        this.tacticalCoordinator = new TacticalCoordinator(game, playerId);
        
        // 评估系统
        this.unifiedEvaluator = new UnifiedEvaluator(game, playerId);
        this.combatCalc = new CombatCalculator(game);
        this.evaluator = new PositionEvaluator(game);
        
        // 地图分析
        this.influenceMap = new InfluenceMap(game);
        
        // 任务系统（用于复杂任务）
        this.taskSystem = new TaskSystem(game, playerId);
        // 将战略层注入任务系统，任务系统需要访问战略评估方法
        this.taskSystem.strategicLayer = this.strategicLayer;
        // 注入当前 AdvancedAI 引用，便于子模块访问记忆/工具方法
        this.taskSystem.ai = this;
        this.tacticalCoordinator.ai = this;
        if (this.beamSearch) this.beamSearch.ai = this;
        this.recruitmentAdvisor = new RecruitmentAdvisor(game, playerId);
        if (this.recruitmentAdvisor) this.recruitmentAdvisor.ai = this;
        
        // 执行参数
        this.actionDelay = difficulty === 'hard' ? 150 : 300;
        
        // 配置选项
        this.config = {
            useBeamSearch: true,        // 启用 Beam Search
            useStrategicLayer: true,    // 启用战略层
            fallbackToTaskSystem: true, // Beam Search 无结果时回退到任务系统
            debugMode: false            // 调试模式
        };
        
        // ========== 单位任务记忆系统 ==========
        // 记住每个单位的当前目标，跨回合持久化
        this.unitTaskMemory = new Map();  // key: unitId, value: { targetQ, targetR, taskType, assignedTurn }
        
        // 回合内目标分配追踪（每回合重置）
        this.turnTargetAssignments = new Map();  // key: "q,r", value: { count, unitIds: Set }

        // 本回合单位访问记录，防止回合内来回原地转圈
        // key: unitId -> Set of "q,r" visited this turn (初始包含起始格)
        this.unitVisitedThisTurn = new Map();

        // 记录城市归属变化（用于识别易主城市）
        this.previousCityOwners = new Map(); // key: "q,r" -> owner
        this.cityOwnerChangedTime = new Map(); // key: "q,r" -> turnNumber when changed
        this.cityOwnerPreviousOwner = new Map(); // key: "q,r" -> previous owner id
        // 可调窗口：若城市在最近N回合内易主，视为“易主城市”
        this.config.recentOwnerChangeWindow = 3;

        // 攒钱计数器：打破"攒几回合→一次花光"循环
        this._consecutiveNoSpendTurns = 0;

        // 贷款相关
        this._loanPlan = null;       // { target, shoppingList, borrowedAmount, perTurnRepay, turnTaken }
        this._loanAggressionTurns = 0; // 贷款后进攻窗口剩余回合数（0=未激活）
        this._prevPowerRatio = 1;    // 上回合实力比（用于检测局势恶化）
        this._prevIncomeGap = 0;     // 上回合收入差（敌-我）
        this._worseningTurns = 0;    // 连续恶化回合数
        
        // 城市防守优先加成（进攻模式下 cityDefenseNeeded 时临时提升守城任务优先度）
        this._cityDefenseBoost = 0;

        console.log(`[AdvancedAI V3.0] 初始化完成 - 玩家${playerId}, 难度${difficulty}`);
    }
    
    getPersona() {
        return this._persona || CONFIG.AI_PERSONALITIES[this.personality];
    }
    
    /**
     * 获取单位的唯一ID（用于记忆系统）
     */
    getUnitId(unit) {
        // 使用单位的引用或创建时的索引作为ID
        if (!unit._aiId) {
            unit._aiId = `${unit.type}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        }
        return unit._aiId;
    }
    
    /**
     * 记住单位的目标
     */
    rememberUnitTask(unit, targetTile, taskType) {
        const unitId = this.getUnitId(unit);
        this.unitTaskMemory.set(unitId, {
            targetQ: targetTile.q,
            targetR: targetTile.r,
            taskType: taskType,
            assignedTurn: this.game.turnNumber
        });
    }
    
    /**
     * 获取单位记忆的目标
     */
    getRememberedTask(unit) {
        const unitId = this.getUnitId(unit);
        const memory = this.unitTaskMemory.get(unitId);
        if (!memory) return null;
        // CAPTURE_CITY 任务记忆保持5回合（步兵走得慢，需要更长记忆防乱跑）
        // 其他任务保持2回合
        const maxTurnsToKeep = memory.taskType === 'CAPTURE_CITY' ? 5 : 2;
        if (typeof memory.assignedTurn === 'number' && (this.game.turnNumber - memory.assignedTurn) >= maxTurnsToKeep) {
            this.unitTaskMemory.delete(unitId);
            return null;
        }

        // 检查目标是否仍然有效
        const targetTile = this.game.map.getTile(memory.targetQ, memory.targetR);
        if (!targetTile) {
            this.unitTaskMemory.delete(unitId);
            return null;
        }
        
        // 对于城市占领任务，检查城市是否已被占领
        if (memory.taskType === 'CAPTURE_CITY') {
            // 如果目标城市已经被我方占领，移除记忆
            if (targetTile.isCity && targetTile.owner === this.playerId) {
                this.unitTaskMemory.delete(unitId);
                return null;
            }
            if (targetTile.isBase && targetTile.baseOwner === this.playerId) {
                this.unitTaskMemory.delete(unitId);
                return null;
            }
            // 中立城市被敌方先占领了 → 不删除记忆，继续前往争夺（避免步兵折返浪费）
            // （原逻辑在此处删除记忆导致步兵反复换目标）
        }
        
        return { ...memory, targetTile };
    }
    
    /**
     * 清除单位的任务记忆
     */
    clearUnitTask(unit) {
        const unitId = this.getUnitId(unit);
        this.unitTaskMemory.delete(unitId);
    }
    
    /**
     * 清理已死亡单位的记忆
     */
    cleanupDeadUnitMemory() {
        const aliveUnits = new Set(this.game.players[this.playerId].units.map(u => this.getUnitId(u)));
        for (const unitId of this.unitTaskMemory.keys()) {
            if (!aliveUnits.has(unitId)) {
                this.unitTaskMemory.delete(unitId);
            }
        }
    }
    
    /**
     * 检查目标是否已被分配给足够的单位（回合内）
     */
    isTargetFullyAssigned(targetTile, maxUnits = 1) {
        const key = `${targetTile.q},${targetTile.r}`;
        const assignment = this.turnTargetAssignments.get(key);
        if (!assignment) return false;
        return assignment.count >= maxUnits;
    }
    
    /**
     * 记录目标分配（回合内）
     */
    recordTargetAssignment(unit, targetTile) {
        const key = `${targetTile.q},${targetTile.r}`;
        const unitId = this.getUnitId(unit);
        let assignment = this.turnTargetAssignments.get(key);
        if (!assignment) {
            assignment = { count: 0, unitIds: new Set() };
        }
        if (!assignment.unitIds.has(unitId)) {
            assignment.count++;
            assignment.unitIds.add(unitId);
        }
        this.turnTargetAssignments.set(key, assignment);
    }
    
    // ========== AI回合执行（重构后） ==========

    // 尝试购买将领
    tryPromoteGeneral() {
        const player = this.game.players[this.playerId];
        if (player.hasGeneral || player.money < player.generalCost) return;
        
        // 只有中后期（钱多、单位多）且优先重型坦克或坦克
        // AI 攒钱晋升的逻辑比较宽松：如果能晋升，筛选最前线的最贵兵种
        const candidates = player.units.filter(u => u.type !== 'INFANTRY');
        if (candidates.length === 0) return;
        
        // 找到战斗力最高、或等级最高的，强烈倾向于重甲单位
        candidates.sort((a, b) => {
            const scoreA = a.stats.cost + (a.level * 200) + (a.type === 'HEAVY_TANK' ? 500 : (a.type === 'ARTILLERY' ? 300 : 0));
            const scoreB = b.stats.cost + (b.level * 200) + (b.type === 'HEAVY_TANK' ? 500 : (b.type === 'ARTILLERY' ? 300 : 0));
            return scoreB - scoreA;
        });
        
        const bestUnit = candidates[0];
        // 把预算限制放宽一些，鼓励晋升精锐单位
        if (bestUnit.stats.cost >= 200 || player.money > player.generalCost * 1.2 || bestUnit.level > 0) {
            console.log(`[AI 将领] ${player.name} 决定晋升 ${bestUnit.type} 为将领，花费 ${player.generalCost}`);
            if (player.promoteToGeneral(bestUnit)) {
                this.game.ui.showMessage(`敌方 ${bestUnit.stats.name} 晋升为将领！`, 'danger');
            }
        }
    }

    // 更新城市归属变化记录
    updateCityOwnerChanges() {
        const tiles = this.game.map.tiles;
        const turn = this.game.turnNumber || this.game.turn || 0;
        for (const tile of tiles) {
            if (!tile.isCity) continue;
            const key = `${tile.q},${tile.r}`;
            const prev = this.previousCityOwners.get(key);
            const curr = tile.owner;
            if (prev !== undefined && prev !== curr) {
                // 记录变化时间与之前的归属
                this.cityOwnerChangedTime.set(key, turn);
                this.cityOwnerPreviousOwner.set(key, prev);
            }
            this.previousCityOwners.set(key, curr);
        }
        // 清理过期记录（可选）：移除过期的 changedTime 键
        const window = this.config.recentOwnerChangeWindow || 3;
        for (const [k, t] of Array.from(this.cityOwnerChangedTime.entries())) {
            if (turn - t > window) {
                this.cityOwnerChangedTime.delete(k);
                this.cityOwnerPreviousOwner.delete(k);
            }
        }
    }
    // 贷款评估与执行（智能版：战斗评估 + 目标选取 + 兵力规划）
    // ========================= 智能贷款时机 =========================
    // 触发条件分5级，越紧急借越多。贷款=士气恢复工具+翻盘手段+机会投资
    tryTakeLoan(strategicContext) {
        const player = this.game.players[this.playerId];
        if (!player || player.hasUsedLoan || player.activeLoan) return;

        // ---- 预处理：收入、实力、局势数据 ----
        let myIncome = 0, enemyIncome = 0;
        this.game.map.tiles.forEach(tile => {
            let inc = 0;
            if (tile.isCity || tile.isBase) {
                if (tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) inc = CONFIG.CITY_CONFIG[tile.cityType].income;
                else if (tile.isBase) inc = CONFIG.INCOME.BASE;
                else inc = CONFIG.INCOME.CITY;
            } else inc = tile.income || 0;
            if (tile.units && tile.units.length > 0) {
                if (tile.owner === this.playerId && tile.units[0].owner !== this.playerId) return;
                if (tile.owner === 1 - this.playerId && tile.units[0].owner !== 1 - this.playerId) return;
            }
            if (tile.owner === this.playerId) myIncome += inc;
            else if (tile.owner === 1 - this.playerId) enemyIncome += inc;
        });

        const myForces = this.recruitmentAdvisor.countForces(player);
        const enemyForces = this.recruitmentAdvisor.countForces(this.game.players[1 - this.playerId]);
        const situation = this.recruitmentAdvisor.analyzeSituation(myForces, enemyForces, [], this.influenceMap);
        const incomeGap = enemyIncome - myIncome;
        const powerRatio = myForces.totalValue / Math.max(1, enemyForces.totalValue);
        const morale = player.morale;

        // ---- 检测局势恶化趋势 ----
        if (powerRatio < this._prevPowerRatio || incomeGap > this._prevIncomeGap) {
            this._worseningTurns++;
        } else if (powerRatio > this._prevPowerRatio * 1.05 && incomeGap < this._prevIncomeGap * 0.9) {
            this._worseningTurns = Math.max(0, this._worseningTurns - 1);
        }

        // ---- 触发条件分级判定 ----
        let triggerPriority = 0; // 0=不触发, 1=紧急, 2=高优, 3=机会, 4=预防

        // --- P1 紧急：士气崩溃（-60以下进入崩溃区间）---
        if (morale <= -60) {
            triggerPriority = 1;
        }

        // --- P1 紧急：基地已失守 ---
        if (triggerPriority === 0) {
            const homeBaseLost = this.game.map.tiles.some(t =>
                t.isBase && t.baseOwner === this.playerId && t.owner !== this.playerId);
            if (homeBaseLost) triggerPriority = 1;
        }

        // --- P1 紧急：实力碾压（我军不到敌军35%）---
        if (triggerPriority === 0 && powerRatio < 0.35) {
            triggerPriority = 1;
        }

        // --- P2 高优：士气低迷（≤-30，动摇区间，借款直接拉到60提振）---
        if (triggerPriority === 0 && morale <= -30) {
            triggerPriority = 2;
        }

        // --- P2 高优：士气低沉+经济劣势 ---
        if (triggerPriority === 0 && morale <= 0 && incomeGap >= 500) {
            triggerPriority = 2;
        }

        // --- P2 高优：连续恶化2回合以上 ---
        if (triggerPriority === 0 && this._worseningTurns >= 2) {
            triggerPriority = 2;
        }

        // --- P2 高优：基地受威胁（敌军逼近家门口）---
        if (triggerPriority === 0) {
            const ownBaseTile = this.game.map.tiles.find(t =>
                t.isBase && t.baseOwner === this.playerId && t.owner === this.playerId);
            if (ownBaseTile) {
                const enemiesNearBase = this.game.players[1 - this.playerId].units.some(eu => {
                    const et = this.getUnitTile(eu);
                    return et && Utils.hexDistance(ownBaseTile.q, ownBaseTile.r, et.q, et.r) <= 3;
                });
                if (enemiesNearBase) triggerPriority = 2;
            }
        }

        // --- P2 高优：士气正在快速下滑（本回合降幅≥15）---
        if (triggerPriority === 0) {
            const moraleHistory = player.moraleHistory || [];
            const lastDrop = moraleHistory.length >= 1 ? moraleHistory[moraleHistory.length - 1] : 0;
            if (lastDrop <= -15 && morale <= 10) triggerPriority = 2;
        }

        // --- P3 机会：复仇窗口（将军阵亡，士气大跌+复仇buff）---
        if (triggerPriority === 0) {
            if (player.vengeanceTurns > 0 && morale <= 0) triggerPriority = 3;
        }

        // --- P3 机会：敌军财政空虚+我方有好目标 ---
        if (triggerPriority === 0) {
            const enemy = this.game.players[1 - this.playerId];
            if (enemy.money < 800 && player.money < 1200) {
                const target = this.findBestOffensiveTarget();
                if (target) triggerPriority = 3;
            }
        }

        // --- P3 机会：天赋科技显著落后 ---
        if (triggerPriority === 0) {
            const myTalentSum = Object.values(player.talents || {}).reduce((s, v) => s + (v || 0), 0);
            const enemyTalentSum = Object.values((this.game.players[1 - this.playerId]).talents || {}).reduce((s, v) => s + (v || 0), 0);
            if (enemyTalentSum - myTalentSum >= 4) triggerPriority = 3;
        }

        // --- P4 预防：士气正向但持续下滑（预防性借款，在跌入负值前拉回）---
        if (triggerPriority === 0 && morale > 0 && morale <= 40) {
            const moraleHistory = player.moraleHistory || [];
            const recent = moraleHistory.slice(-3);
            const decliners = recent.filter(d => d < -5).length;
            if (decliners >= 2 && incomeGap > 0) triggerPriority = 4;
        }

        // --- P4 预防：中期均势微劣（主动投资打破僵局）---
        if (triggerPriority === 0 && this.game.turnNumber >= 8 && this.game.turnNumber <= 16) {
            if (powerRatio >= 0.65 && powerRatio <= 0.85 && incomeGap >= 400) {
                triggerPriority = 4;
            }
        }

        if (triggerPriority === 0) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        // ---- 确定借款等级和比例 ----
        const tier = player.getLoanTier(myIncome, enemyIncome);
        const effRate = player.getEffectiveLoanRate(tier);

        // 紧急程度→借款比例
        const ratioByPriority = { 1: 1.0, 2: 0.85, 3: 0.65, 4: 0.45 };
        let loanRatio = ratioByPriority[triggerPriority] || 0.7;

        // 士气极低时额外加码借满（翻盘需要最大化投入）
        if (morale <= -30) loanRatio = Math.max(loanRatio, 0.9);

        // 前6回合不借款：扩张阶段资源应投入中立城市争夺
        if (this.game.turnNumber <= 6) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        // ---- 找进攻目标 ----
        const offensiveTarget = this.findBestOffensiveTarget();
        if (!offensiveTarget) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        // ---- 评估守军 ----
        const enemyUnits = this.game.players[1 - this.playerId].units;
        const defendersNear = [];
        for (const eu of enemyUnits) {
            const et = this.getUnitTile(eu);
            if (!et) continue;
            const d = Utils.hexDistance(offensiveTarget.q, offensiveTarget.r, et.q, et.r);
            if (d <= 2) defendersNear.push({ unit: eu, tile: et, dist: d });
        }
        const defenderPower = defendersNear.reduce((s, d) => s + d.unit.stats.attack * (d.unit.currentHealth / d.unit.stats.health) * (d.dist <= 1 ? 1 : 0.5), 0);

        // ---- 计算前线兵力 ----
        const myUnits = player.units;
        let myFrontlinePower = 0;
        for (const mu of myUnits) {
            const mt = this.getUnitTile(mu);
            if (!mt) continue;
            const d = Utils.hexDistance(offensiveTarget.q, offensiveTarget.r, mt.q, mt.r);
            if (d <= 4) myFrontlinePower += mu.stats.attack * (mu.currentHealth / mu.stats.health) * (1 - d * 0.2);
        }

        const powerGap = Math.max(0, defenderPower * 1.3 - myFrontlinePower);
        const targetSpend = Math.round(tier.maxLoan * loanRatio);

        // 士气恢复型借款：即使无进攻缺口也借（借钱→士气60→阻止溃败）
        const isMoraleRecovery = morale <= -30 && powerGap < defenderPower * 0.2;
        if (isMoraleRecovery) {
            // 最小借款额度（够买2-3个步兵做防御姿态提升士气即可）
            const minLoan = Math.min(targetSpend, CONFIG.LOAN.STEP * 2);
            if (minLoan >= CONFIG.LOAN.STEP) {
                const err = player.takeLoan(minLoan, myIncome, enemyIncome);
                if (err) return;
                this._loanPlan = { target: offensiveTarget, shoppingList: [{ type: 'INFANTRY', cost: 150, power: 6, count: Math.floor(minLoan / 150), reason: '士气恢复' }], borrowedAmount: minLoan, perTurnRepay: Math.ceil(minLoan * (1 + effRate) / CONFIG.LOAN.REPAY_PERIOD), turnTaken: this.game.turnNumber };
                this._loanAggressionTurns = 2;
                console.log(`[AI 士气救援] ${player.name} 借款 ${minLoan} 金 → 士气${morale}→${CONFIG.LOAN.MORALE_BOOST}，止损恢复`);
                this.game._addEvent(this.game.turnNumber, `${player.name} 发行战争债券(${minLoan}金)，士气从${morale}回升至${CONFIG.LOAN.MORALE_BOOST}`, this.playerId === 0 ? 'red' : 'blue', 'loan');
                this._prevPowerRatio = powerRatio;
                this._prevIncomeGap = incomeGap;
                return;
            }
        }

        if (powerGap <= 0 && !isMoraleRecovery) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        // ---- 制定采购清单 ----
        const defenderTypes = {};
        for (const d of defendersNear) {
            defenderTypes[d.unit.type] = (defenderTypes[d.unit.type] || 0) + 1;
        }
        const hasArmor = (defenderTypes.TANK || 0) + (defenderTypes.HEAVY_TANK || 0) > 0;
        const hasAir = (defenderTypes.FIGHTER || 0) + (defenderTypes.BOMBER || 0) > 0;
        const hasInfantry = (defenderTypes.INFANTRY || 0) > 1;

        // 人格倾向
        const personalityBiasVal = { ARMOR_RUSH: 1.2, AIR_BLITZ: 0.8, INFANTRY_TIDE: 0.6, ARTILLERY_FOCUS: 0.5, ECONOMY_EMPIRE: 0.9, COMMANDO_OPS: 0.7, DIPLOMAT: 0.4, GUERRILLA: 0.6, ELITE: 0.3, SIEGE: 0.5 };
        const bias = personalityBiasVal[this.game.assignedPersonalities?.[this.playerId]] || 0.7;

        const shoppingList = [];
        let neededGold = 0;
        const remaining = () => targetSpend - neededGold;

        // 步兵
        if (offensiveTarget.isCity || offensiveTarget.isBase || hasInfantry) {
            const count = Math.max(2, Math.min(6, Math.floor(remaining() / 150)));
            shoppingList.push({ type: 'INFANTRY', cost: 150, power: 6, count, reason: '占领军团' });
            neededGold += 150 * count;
        } else {
            shoppingList.push({ type: 'INFANTRY', cost: 150, power: 6, count: 2, reason: '占领单位' });
            neededGold += 300;
        }

        // 主战坦克
        {
            const count = Math.max(2, Math.min(8, Math.floor(remaining() / 600)));
            shoppingList.push({ type: 'TANK', cost: 600, power: 12, count, reason: '主力推进' });
            neededGold += 600 * count;
        }

        // 重型坦克
        if (bias > 0.3 && remaining() >= 900) {
            const count = Math.max(1, Math.min(5, Math.floor(remaining() / 900)));
            shoppingList.push({ type: 'HEAVY_TANK', cost: 900, power: 15, count, reason: '重装突破' });
            neededGold += 900 * count;
        }

        // 火炮
        if (hasArmor || bias > 0.4) {
            const count = Math.max(1, Math.min(5, Math.floor(remaining() / 500)));
            shoppingList.push({ type: 'ARTILLERY', cost: 500, power: 13, count, reason: '火力覆盖' });
            neededGold += 500 * count;
        }

        // 轻型火炮
        if (remaining() >= 600 && bias > 0.25) {
            const count = Math.min(3, Math.floor(remaining() / 600));
            if (count > 0) {
                shoppingList.push({ type: 'LIGHT_ARTILLERY', cost: 600, power: 11, count, reason: '机动火力' });
                neededGold += 600 * count;
            }
        }

        // 榴弹炮
        if (bias > 0.3 && remaining() >= 800) {
            const count = Math.min(2, Math.floor(remaining() / 800));
            if (count > 0) {
                shoppingList.push({ type: 'HOWITZER', cost: 800, power: 15, count, reason: '远程重炮' });
                neededGold += 800 * count;
            }
        }

        // 轰炸机
        if (bias > 0.2 && remaining() >= 1200) {
            const bomberCount = Math.min(3, Math.floor(remaining() / 1200));
            shoppingList.push({ type: 'BOMBER', cost: 1200, power: 18, count: bomberCount, reason: '空中压制' });
            neededGold += 1200 * bomberCount;
        }

        // 战斗机
        if (bias > 0.15 && remaining() >= 800 && !hasAir) {
            const fighterCount = Math.min(3, Math.floor(remaining() / 800));
            if (fighterCount > 0) {
                shoppingList.push({ type: 'FIGHTER', cost: 800, power: 16, count: fighterCount, reason: '制空权' });
                neededGold += 800 * fighterCount;
            }
        }

        // ---- 借款金额 ----
        let loanAmount = Math.min(targetSpend, Math.ceil(neededGold / CONFIG.LOAN.STEP) * CONFIG.LOAN.STEP);
        loanAmount = Math.min(loanAmount, tier.maxLoan);
        if (loanAmount < CONFIG.LOAN.STEP) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        // 还款压力检查（放宽到85%收入）
        const totalRepay = Math.round(loanAmount * (1 + effRate));
        const perTurn = Math.ceil(totalRepay / CONFIG.LOAN.REPAY_PERIOD);
        if (perTurn > myIncome * 0.85) {
            const maxLoan = Math.floor((myIncome * 0.85 * CONFIG.LOAN.REPAY_PERIOD) / (1 + effRate) / CONFIG.LOAN.STEP) * CONFIG.LOAN.STEP;
            if (maxLoan < CONFIG.LOAN.STEP) {
                this._prevPowerRatio = powerRatio;
                this._prevIncomeGap = incomeGap;
                return;
            }
            loanAmount = Math.min(loanAmount, maxLoan);
        }

        // ---- 执行借款 ----
        const err = player.takeLoan(loanAmount, myIncome, enemyIncome);
        if (err) {
            this._prevPowerRatio = powerRatio;
            this._prevIncomeGap = incomeGap;
            return;
        }

        this._loanPlan = {
            target: offensiveTarget,
            shoppingList,
            borrowedAmount: loanAmount,
            perTurnRepay: perTurn,
            turnTaken: this.game.turnNumber
        };
        // 贷款后进攻窗口：紧急4回合，高优3回合，机会2回合，预防1回合
        const aggressionByPriority = { 1: 4, 2: 3, 3: 2, 4: 1 };
        this._loanAggressionTurns = aggressionByPriority[triggerPriority] || 3;

        const targetType = offensiveTarget.isBase ? '敌方基地' : offensiveTarget.isCity ? '城市' : '据点';
        const priorityLabels = { 1: '紧急', 2: '高优', 3: '机会', 4: '预防' };
        console.log(`[AI 智能贷款] ${player.name} (${tier.name}, 优先级:${priorityLabels[triggerPriority]}) 借款 ${loanAmount} 金 → 目标: ${targetType}(${offensiveTarget.q},${offensiveTarget.r}), 守军战力:${defenderPower.toFixed(0)} 缺口:${powerGap.toFixed(0)}, 采购:${shoppingList.map(i=>i.type+'x'+i.count).join(',')}, 每回合还 ${perTurn} 金`);

        const unitsSummary = shoppingList.filter(i => i.count > 0).map(i => `${i.count}${CONFIG.UNIT_TYPES[i.type]?.name || i.type}`).join('、');
        this.game.ui.showMessage(
            `💰 ${player.name} 发行战争债券！(${priorityLabels[triggerPriority]})\n借款 ${loanAmount} 金 (利率${(effRate*100).toFixed(0)}%)，计划采购 ${unitsSummary}\n每回合还款 ${perTurn} 金 × ${CONFIG.LOAN.REPAY_PERIOD} 回合，目标：${targetType}(${offensiveTarget.q},${offensiveTarget.r})`,
            triggerPriority <= 2 ? 'danger' : 'warning'
        );

        // 记录贷款事件到战争简史
        const moraleBefore = morale;
        this.game._addEvent(this.game.turnNumber,
            `${player.name} 发行战争债券(${loanAmount}金)，士气${moraleBefore > 0 ? `${moraleBefore}→${CONFIG.LOAN.MORALE_BOOST}` : `从${moraleBefore}回升至${CONFIG.LOAN.MORALE_BOOST}`}`,
            this.playerId === 0 ? 'red' : 'blue', 'loan');
        this._prevPowerRatio = powerRatio;
        this._prevIncomeGap = incomeGap;
    }

    // 智能找进攻目标：敌方前线城市，按价值×距离评分
    findBestOffensiveTarget() {
        const myUnits = this.game.players[this.playerId].units;
        if (myUnits.length === 0) return null;

        // 计算我方前线重心
        let totalWeight = 0, weightedQ = 0, weightedR = 0;
        for (const u of myUnits) {
            const t = this.getUnitTile(u);
            if (!t) continue;
            const w = u.stats.attack * (u.currentHealth / u.stats.health);
            weightedQ += t.q * w;
            weightedR += t.r * w;
            totalWeight += w;
        }
        if (totalWeight === 0) return null;
        const centerQ = weightedQ / totalWeight;
        const centerR = weightedR / totalWeight;

        // 扫描敌方城市，评分 = 价值 / 距离
        // 先计算敌方剩余城市数，用于降低基地优先级
        const tiles = this.game.map.tiles;
        const enemyCityCount = tiles.filter(t => 
            t.isCity && !t.isBase && t.owner === 1 - this.playerId
        ).length;
        
        let bestTarget = null;
        let bestScore = -Infinity;
        for (const tile of tiles) {
            if (!tile.isCity && !tile.isBase) continue;
            if (tile.isBase ? tile.baseOwner !== (1 - this.playerId) : tile.owner !== (1 - this.playerId)) continue;

            const dist = Math.sqrt((tile.q - centerQ) ** 2 + (tile.r - centerR) ** 2);
            if (dist > 15) continue; // 太远不考虑

            let value = 0;
            if (tile.isBase) value = 1000;
            else if (tile.cityType === 'metropolis') value = 800;
            else if (tile.cityType && CONFIG.CITY_CONFIG[tile.cityType]) value = CONFIG.CITY_CONFIG[tile.cityType].income;
            else value = 300;

            // 敌方城市多时，基地进攻价值应大打折扣，优先清城市
            if (tile.isBase && enemyCityCount > 0) {
                value = value / (enemyCityCount * 1.5 + 1); // 3城→5.5，值降到182
            }

            const score = value / Math.max(1, dist);
            if (score > bestScore) {
                bestScore = score;
                bestTarget = tile;
            }
        }
        return bestTarget;
    }

    async executeTurn() {
        const playerName = this.game.players[this.playerId].name;
        const gameMode = this.game.gameMode || 'standard';
        console.log(`\n========== ${playerName} AI回合开始 (V3.0 | ${gameMode}) ==========`);

        // ========== 海战模式：回合最开始就强制升级海军天赋 ==========
        if (this.game.gameMode === 'naval') {
            const player = this.game.players[this.playerId];
            const navyLvl = player.talents.navy || 0;
            const navyCost = player.getTalentCost('navy');
            console.log(`  [海战-入口] navyLv=${navyLvl}, money=$${player.money}, navyCost=$${navyCost}`);
            if (navyLvl < 1 && navyCost && player.money >= navyCost) {
                const result = player.upgradeTalent('navy');
                if (result.success) {
                    console.log(`  [海战-入口] ★★★ 强制解锁海军Lv1（运输+海军攻+15%）★★★ 花费$${result.cost} 剩余$${player.money}`);
                } else {
                    console.warn(`  [海战-入口] 海军升级失败: ${result.reason}`);
                }
            } else if (navyLvl < 1) {
                console.log(`  [海战-入口] 资金不足($${player.money}/$${navyCost})，等待下回合`);
            }
            // 海军Lv2+：也在此处检查（提升防御/免疫补给）
            if (navyLvl >= 1 && navyLvl < 3 && navyCost && player.money >= navyCost * 1.5) {
                const result = player.upgradeTalent('navy');
                if (result.success) {
                    console.log(`  [海战-入口] ★ 升级海军Lv${result.newLevel} ★ 花费$${result.cost}`);
                }
            }
        }

        // 0. 清理和准备
        this.cleanupDeadUnitMemory();  // 清理已死亡单位的记忆
        this.turnTargetAssignments.clear();  // 重置回合内目标分配追踪

        // 初始化/清空本回合访问记录，防止单位本回合内来回出现在同一格
        this.unitVisitedThisTurn.clear();
        try {
            const myUnits = this.game.players[this.playerId].units || [];
            for (const u of myUnits) {
                const tile = this.getUnitTile(u);
                const id = this.getUnitId(u);
                const s = new Set();
                if (tile) s.add(`${tile.q},${tile.r}`); // 记录起始格
                this.unitVisitedThisTurn.set(id, s);
            }
        } catch (e) {
            // 不要让初始化阻塞回合执行
        }

        // 尝试晋升将领
        this.tryPromoteGeneral();
        
        // 更新城市归属变化记录（用于识别最近易主的城市）
        try {
            this.updateCityOwnerChanges();
        } catch (e) {
            console.warn('updateCityOwnerChanges failed', e);
        }
        
        // 0.5 【新增】调整单位顺序，保护脆弱单位
        this.reorderUnitsForProtection();
        
        // 1. 生成影响地图
        this.influenceMap.generate(this.playerId);
        console.log('✓ 影响地图已生成');
        
        // 2. 战略层决策
        let strategicContext;
        if (this.config.useStrategicLayer) {
            strategicContext = this.strategicLayer.evaluate(this.influenceMap);
            console.log(`✓ 战略模式: ${strategicContext.mode} (原因: ${strategicContext.reason})`);
            console.log(`  基地威胁: ${strategicContext.baseThreat.toFixed(0)}%, 扩张机会: ${strategicContext.expansionOpportunity.toFixed(0)}%, 进攻机会: ${strategicContext.attackOpportunity.toFixed(0)}%`);
        } else {
            strategicContext = {
                mode: 'PRESSURE',
                target: null,
                productionPriority: this.strategicLayer.getProductionPriority('PRESSURE'),
                riskTolerance: 0.5
            };
        }
        
        // 2.5 尝试晋升将领 (AI 机制)
        this.tryPromoteGeneral();
        
        // 2.6 进攻模式下的城市防守优先加成
        // 当 AI 处于 PRESSURE/ATTACK_CITY 进攻模式时，若己方城市受到威胁，提升守城任务优先度
        // 防止前线进攻后方丢城
        this._cityDefenseBoost = 0;
        if (strategicContext.mode === 'PRESSURE' || strategicContext.mode === 'ATTACK_CITY') {
            const myCities = this.game.map.tiles.filter(t =>
                t.isCity && !t.isBase && t.owner === this.playerId
            );
            const enemyUnits = this.game.players[1 - this.playerId].units;
            let anyCityThreatened = false;
            for (const city of myCities) {
                const isBeingCaptured = city.capturingPlayer !== undefined && city.capturingPlayer !== null
                    && city.capturingPlayer !== this.playerId;
                const hasEnemyOnIt = city.units && city.units.some(u => u.owner !== this.playerId);
                const hasDefender = city.units && city.units.some(u => u.owner === this.playerId);
                if (isBeingCaptured || hasEnemyOnIt) {
                    anyCityThreatened = true;
                    break;
                }
                        if (!hasDefender) {
                            for (const enemy of enemyUnits) {
                                if (enemy.type !== 'INFANTRY' && enemy.type !== 'COMMANDO') continue;
                                const enemyTile = this.game.map.tiles.find(t => t.units && t.units.includes(enemy));
                                if (!enemyTile) continue;
                                const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                        if (dist <= (enemy.stats.movement || 3) * 2 + 2) {
                            anyCityThreatened = true;
                            break;
                        }
                    }
                }
                if (anyCityThreatened) break;
            }
            if (anyCityThreatened) {
                this._cityDefenseBoost = 600;
                console.log('🛡️ 进攻模式城市防守加成：守城任务优先度 +600');
            }
        }
        
        // 3. 局势评估
        const positionScore = this.unifiedEvaluator.evaluate(
            this.beamSearch.stateSnapshot.createSimulationState(), 
            this.playerId
        );
        console.log(`✓ 综合评分: ${positionScore.toFixed(1)} (${this.getScoreDescription(positionScore)})`);
        
        // 3.5 贷款评估（劣势方借款翻盘）
        this.tryTakeLoan(strategicContext);

        // 贷款后强制进攻模式：覆盖战略计划为目标导向的全力进攻（持续多回合）
        if (this._loanAggressionTurns > 0) {
            let attackTarget = this._loanPlan ? this._loanPlan.target : this.findBestOffensiveTarget();
            // 目标不存在时：优先选最近的敌方城市，而非直奔基地
            if (!attackTarget) {
                const enemyCities = this.game.map.tiles.filter(t =>
                    t.isCity && !t.isBase && t.owner === 1 - this.playerId
                );
                if (enemyCities.length > 0) {
                    attackTarget = enemyCities[0]; // 找最近的
                } else {
                    attackTarget = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                }
            }
            const target = attackTarget;
            console.log(`⚡ 贷款后绝地反攻模式 剩余${this._loanAggressionTurns}回合 → 目标: (${target.q},${target.r})`);
            strategicContext = {
                mode: 'ATTACK_CITY',
                context: { forceRatio: 2.0, economyInfo: {}, gamePhase: 'late', aggressive: true },
                target,
                reason: `贷款绝地反击！剩余进攻窗口${this._loanAggressionTurns}回合`,
                productionPriority: { INFANTRY: 0.30, TANK: 0.25, HEAVY_TANK: 0.25, ARTILLERY: 0.20, BOMBER: 0.30, FIGHTER: 0.10, LIGHT_ARTILLERY: 0.10, SUPPLY_TRUCK: 0.04 },
                targetPriority: { CAPTURE: 1.0, ENEMY_BASE: 1.2, HIGH_VALUE: 0.8 },
                riskTolerance: 1.0
            };
        }

        // 4. 使用 Beam Search 或任务系统
        if (this.config.useBeamSearch) {
            const actionPlan = this.beamSearch.search(strategicContext);
            
            if (actionPlan.length > 0) {
                console.log(`✓ Beam Search 生成 ${actionPlan.length} 个最优动作`);
                await this.executeActionPlan(actionPlan, strategicContext);
            } else if (this.config.fallbackToTaskSystem) {
                console.log('✓ Beam Search 无结果，回退到任务系统');
                await this.executeWithTaskSystem(strategicContext);
            }
        } else {
            await this.executeWithTaskSystem(strategicContext);
        }
        
        // 5. 处理未行动单位
        await this.handleRemainingUnits(strategicContext);
        
        // 6. 评估并升级天赋（先花钱升级永久收益，剩余再暴兵）
        this.evaluateTalentUpgrade(strategicContext);
        
        // 7. 招募单位（使用战略层建议的优先级 + 剩余资金）
        await this.executeRecruitmentV3(strategicContext);
        
        // 8. 回合结束时再次调整单位顺序（保护脆弱单位）
        this.reorderUnitsForProtection();
        
        // 贷款进攻窗口递减（每回合-1）
        if (this._loanAggressionTurns > 0) {
            this._loanAggressionTurns--;
            if (this._loanAggressionTurns <= 0) {
                console.log(`  [贷款系统] 绝地反攻窗口关闭`);
            }
        }
        
        // 保存所有单位当前位置，用于跨回合震荡检测
        for (const u of this.game.players[this.playerId].units) {
            const tile = this.getUnitTile(u);
            if (tile) u.__lastTurnPos = `${tile.q},${tile.r}`;
        }
        
        console.log(`========== ${playerName} AI回合结束 ==========\n`);
    }
    
    // ========== 执行 Beam Search 生成的行动计划 ==========
    async executeActionPlan(actionPlan, strategicContext) {
        console.log('\n--- 执行最优行动计划 ---');
        
        // 【修复】攻击动作按射程排序：远程优先开火
        actionPlan.sort((a, b) => {
            if (a.type === 'ATTACK' && b.type === 'ATTACK') {
                const aRange = a.unit?.stats?.range || 1;
                const bRange = b.unit?.stats?.range || 1;
                return bRange - aRange;
            }
            // ATTACK > CAPTURE > RECRUIT > MOVE
            const order = { 'ATTACK': 0, 'CAPTURE': 1, 'RECRUIT': 2, 'MOVE': 3 };
            return (order[a.type] ?? 0) - (order[b.type] ?? 0);
        });
        
        for (const action of actionPlan) {
            try {
                switch (action.type) {
                    case 'ATTACK':
                        await this.executeAttackAction(action);
                        break;
                    case 'MOVE':
                        await this.executeMoveAction(action);
                        break;
                    case 'CAPTURE':
                        await this.executeCaptureAction(action);
                        break;
                    case 'RECRUIT':
                        await this.executeRecruitAction(action);
                        break;
                }
                await this.delay(this.actionDelay);
            } catch (error) {
                console.warn(`动作执行失败: ${action.type}`, error);
            }
        }
    }
    
    /**
     * 执行攻击动作
     */
    async executeAttackAction(action) {
        const unit = action.unit;
        if (!unit || unit.movementLeft === 0) return;
        
        const currentTile = this.getUnitTile(unit);
        if (!currentTile) return;
        
        // 先移动到攻击位置
        if (action.toTile && action.toTile !== currentTile) {
            console.log(`  ${unit.type} 移动到攻击位置 (${action.toTile.q},${action.toTile.r})`);
            await this.moveUnitTo(unit, action.toTile);
            await this.delay(this.actionDelay / 2);
        }
        
        // 执行攻击
        const attackFrom = this.getUnitTile(unit);
        if (attackFrom && unit.movementLeft >= this.getAttackMovementCost(unit) && action.targetTile) {
            const targetTile = this.game.map.tiles.find(t => 
                t.q === action.targetTile.q && t.r === action.targetTile.r
            );
            if (targetTile && targetTile.units && targetTile.units.length > 0) {
                console.log(`  ${unit.type} 攻击 (${targetTile.q},${targetTile.r})`);
                await this.performAttack(unit, targetTile);
            }
        }
    }
    
    /**
     * 执行移动动作
     */
    async executeMoveAction(action) {
        const unit = action.unit;
        if (!unit || unit.movementLeft === 0) return;
        
        const currentTile = this.getUnitTile(unit);
        if (!currentTile) return;
        
        const targetTile = this.game.map.tiles.find(t => 
            t.q === action.toTile.q && t.r === action.toTile.r
        );
        
        if (targetTile && targetTile !== currentTile) {
            console.log(`  ${unit.type} 移动到 (${targetTile.q},${targetTile.r})`);
            await this.moveUnitTo(unit, targetTile);
        }
    }
    
    /**
     * 执行占领动作
     */
    async executeCaptureAction(action) {
        const unit = action.unit;
        if (!unit || unit.movementLeft === 0) return;
        if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO') return;
        
        const targetTile = this.game.map.tiles.find(t => 
            t.q === action.toTile.q && t.r === action.toTile.r
        );
        
        if (targetTile) {
            console.log(`  步兵移动占领 (${targetTile.q},${targetTile.r})`);
            await this.moveToCapture(unit, targetTile);
        }
    }
    
    /**
     * 执行招募动作
     */
    async executeRecruitAction(action) {
        if (!action || !action.unitType) return;
        const player = this.game.players[this.playerId];
        if (player.money < action.cost) return;
        
        const recruitTile = this.game.map.tiles.find(t => 
            t.q === action.tile.q && t.r === action.tile.r
        );
        
        if (recruitTile && (!recruitTile.units || recruitTile.units.length < 3)) {
            console.log(`  招募 ${action.unitType} 于 (${recruitTile.q},${recruitTile.r})`);
            this.game.recruitUnit(action.unitType, recruitTile);
        }
    }
    
    // ========== 使用任务系统执行（回退模式） ==========
    async executeWithTaskSystem(strategicContext) {
        // 生成任务（传入当前模式，DEFEND模式下禁止进攻敌方基地/推进/扩张）
        const tasks = this.taskSystem.generateTasks(this.influenceMap, this.evaluator, strategicContext.mode);
        console.log(`✓ 生成 ${tasks.length} 个任务`);
        this.logTopTasks(tasks, 5);
        
        // 生成攻击计划
        const attackPlan = this.tacticalCoordinator.generateAttackPlan(this.influenceMap);
        console.log(`✓ 攻击计划: ${attackPlan.length} 次攻击`);
        
        // 执行攻击
        await this.executeAttackPlan(attackPlan);
        
        // 执行任务
        await this.executeTasks(tasks);
    }
    
    // ========== 处理未行动单位 - 更激进 ==========
    async handleRemainingUnits(strategicContext) {
        const myUnits = this.game.players[this.playerId].units;
        const nowMs = performance.now();
        const remainingUnits = myUnits.filter(u => u.movementLeft > 0 && (!u.vfxLockedUntil || u.vfxLockedUntil <= nowMs));
        
        if (remainingUnits.length === 0) return;
        
        // 【修复】远程单位先行动（火炮/轰炸机/轻型火炮优先开火）
        const rangedOrder = { 'BOMBER': 0, 'ARTILLERY': 1, 'LIGHT_ARTILLERY': 2 };
        remainingUnits.sort((a, b) => {
            const aR = rangedOrder[a.type] ?? 10;
            const bR = rangedOrder[b.type] ?? 10;
            if (aR !== bR) return aR - bR;
            // 范围大的单位优先
            const aRange = a.stats?.range || 1;
            const bRange = b.stats?.range || 1;
            return bRange - aRange;
        });
        
        console.log(`\n--- 处理 ${remainingUnits.length} 个未行动单位（远程优先） ---`);
        
        for (const unit of remainingUnits) {
            if (unit.movementLeft === 0) continue;
            
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) continue;
            
            // 【重要】检查步兵/特种兵是否正在占领城市/基地，如果是则不要离开
            if ((unit.type === 'INFANTRY' || unit.type === 'COMMANDO') && this.isCapturingCity(unit, unitTile)) {
                console.log(`  步兵 at (${unitTile.q},${unitTile.r}) 正在占领，保持位置`);
                continue;  // 跳过这个单位，不要移动
            }
            
            console.log(`  处理单位: ${unit.type} at (${unitTile.q},${unitTile.r}), 移动力:${unit.movementLeft}`);
            
            // ========== 【新增】检查是否有记忆的目标 ==========
            const rememberedTask = this.getRememberedTask(unit);
            if (rememberedTask && (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') && rememberedTask.taskType === 'CAPTURE_CITY') {
                const targetTile = rememberedTask.targetTile;
                const distToTarget = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
                
                // 如果目标仍然有效且在合理距离内，继续执行
                if (distToTarget > 0 && distToTarget <= 15) {
                    console.log(`    [记忆] 继续前往目标城市 (${targetTile.q},${targetTile.r})，距离${distToTarget}`);
                    // 记录分配，防止其他单位重复
                    this.recordTargetAssignment(unit, targetTile);
                    await this.moveUnitTo(unit, targetTile);
                    await this.delay(this.actionDelay / 2);
                    continue;
                } else if (distToTarget === 0) {
                    // 已到达目标，清除记忆
                    this.clearUnitTask(unit);
                }
            }
            
            // 首先尝试攻击附近敌人（不管什么模式）
            if (this.canAttack(unit)) {
                const target = this.findBestNearbyTarget(unit);
                if (target) {
                    console.log(`    发现可攻击目标，执行攻击`);
                    await this.performAttack(unit, target);
                    await this.delay(this.actionDelay / 2);
                    // 只有攻击后没有移动力或者是脆皮单位时才跳过
                    if (unit.movementLeft === 0 || ['ARTILLERY', 'LIGHT_ARTILLERY'].includes(unit.type)) {
                        continue;
                    }
                }
            }
            
            // 根据战略模式决定默认行为
            switch (strategicContext.mode) {
                case 'DEFEND':
                    // 防守模式：主动寻找威胁 — 兵力占优时消灭而非拦截
                    const threatEnemy = this.findMostThreateningEnemy(unitTile, 5);
                    if (threatEnemy) {
                        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                        const distUnitToThreat = threatEnemy.distToUnit;
                        const distBaseToThreat = threatEnemy.distToBase;
                        
                        // 评估对威胁的局部兵力对比
                        const localForceRatio = this.evaluateLocalForceRatio(threatEnemy);
                        const canWinDirect = this.canUnitWinFight(unit, threatEnemy.enemy);
                        
                        // 基地严重受威胁时（敌军距基地≤6格或基地已被占领中），降低接战门槛
                        const baseSeverelyThreatened = distBaseToThreat <= 6 
                            || (myBase && myBase.capturingPlayer === 1 - this.playerId);
                        // 危急时兵力比>0.7就出击（宁可伤亡也要守）；平时需>1.5
                        const crisisThreshold = baseSeverelyThreatened ? 0.7 : 1.5;
                        const shouldEliminate = localForceRatio > crisisThreshold 
                            || (canWinDirect && localForceRatio > (baseSeverelyThreatened ? 0.5 : 1.0));
                        
                        if (distBaseToThreat <= 6 || baseSeverelyThreatened) {
                            // 威胁逼近基地（≤6格）→ 无条件拦截，狭路相逢勇者胜
                            console.log(`    [防守] ${unit.type} 紧急拦截：敌军距基地${distBaseToThreat}格，兵力比${localForceRatio.toFixed(2)}x`);
                            await this.advanceTowardEnemy(unit, unitTile);
                        } else if (shouldEliminate) {
                            console.log(`    [防守] ${unit.type} 主动剿灭：兵力比${localForceRatio.toFixed(2)}x，敌军距基地${distBaseToThreat}格`);
                            await this.advanceTowardEnemy(unit, unitTile);
                        } else {
                            console.log(`    [防守] ${unit.type} 前置截击：兵力比${localForceRatio.toFixed(2)}x，敌军距基地${distBaseToThreat}格`);
                            await this.moveToInterceptThreat(unit, unitTile, threatEnemy);
                        }
                    } else {
                        // 无逼近敌军：若基地严重受威胁(被占领中)而单位远离，立即回防
                        const myBase2 = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                        if (myBase2 && myBase2.capturingPlayer === 1 - this.playerId) {
                            // 基地正在被占领！所有单位立刻回防
                            const distToBase = Utils.hexDistance(unitTile.q, unitTile.r, myBase2.q, myBase2.r);
                            if (distToBase > 0) {
                                console.log(`    [防守] ${unit.type} 紧急回防：基地正在被占领！`);
                                await this.moveTowardBase(unit, unitTile, 0);
                            }
                        } else if (myBase2) {
                            // 正常防御：在基地周边建立防御圈
                            const distToBase = Utils.hexDistance(unitTile.q, unitTile.r, myBase2.q, myBase2.r);
                            if (distToBase > 5) {
                                await this.moveTowardBase(unit, unitTile, 4);
                            }
                        }
                    }
                    break;
                    
                case 'EXPAND':
                    // ====== 【防御优先】扩张前检查是否有己方城市受到威胁 ======
                    const expandThreatenedCity = this.findMyThreatenedCity(unitTile);
                    if (expandThreatenedCity) {
                        const expandDistToCity = Utils.hexDistance(unitTile.q, unitTile.r, expandThreatenedCity.q, expandThreatenedCity.r);
                        const expandMaxDefendDist = (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') ? 6 : 8;
                        if (expandDistToCity <= expandMaxDefendDist) {
                            console.log(`    [防守优先] ${unit.type} 回防受威胁城市(${expandThreatenedCity.q},${expandThreatenedCity.r})，距离${expandDistToCity}，原因:${expandThreatenedCity._threatReason || '城市受威胁'}`);
                            this.recordTargetAssignment(unit, expandThreatenedCity);
                            await this.moveUnitTo(unit, expandThreatenedCity);
                            break;
                        }
                    }
                    
                    // 扩张模式：步兵/特种兵分散去不同中立城市
                    if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                        const safeCity = this.findSafeNeutralCity(unitTile);
                        if (safeCity) {
                            const distToCity = Utils.hexDistance(unitTile.q, unitTile.r, safeCity.q, safeCity.r);
                            // 一旦选定中立城市就坚持前往，不因距离远就折返（防止震荡）
                            console.log(`    [扩张] 步兵前往中立城市 (${safeCity.q},${safeCity.r}), 距离${distToCity}`);
                            this.rememberUnitTask(unit, safeCity, 'CAPTURE_CITY');
                            this.recordTargetAssignment(unit, safeCity);
                            await this.moveUnitTo(unit, safeCity);
                        } else if (strategicContext.target) {
                            // 没有其他城市可选时，去战略目标
                            console.log(`    [扩张] 步兵前往战略目标 (${strategicContext.target.q},${strategicContext.target.r})`);
                            await this.moveUnitTo(unit, strategicContext.target);
                        } else {
                            await this.advanceTowardEnemy(unit, unitTile);
                        }
                    } else {
                        // 非步兵单位：向战略目标或敌方推进
                        if (strategicContext.target) {
                            await this.moveUnitTo(unit, strategicContext.target);
                        } else {
                            await this.advanceTowardEnemy(unit, unitTile);
                        }
                    }
                    break;
                    
                case 'ATTACK_CITY':
                case 'PRESSURE':
                default:
                    // 进攻/施压模式 — 优先攻城（夺敌方城市），其次推进
                    const isAggressive = strategicContext.context && strategicContext.context.aggressive;
                    const forceRatio = strategicContext.context ? strategicContext.context.forceRatio : 1;
                    const gamePhase = strategicContext.context ? strategicContext.context.gamePhase : 'mid';
                    
                    // ====== 【防御优先】进攻前检查是否有己方城市受到威胁 ======
                    // 防止一味进攻导致后方丢城
                    const myThreatenedCity = this.findMyThreatenedCity(unitTile);
                    if (myThreatenedCity) {
                        const distToCity = Utils.hexDistance(unitTile.q, unitTile.r, myThreatenedCity.q, myThreatenedCity.r);
                        const maxDefendDist = (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') ? 8 : 10;
                        if (distToCity <= maxDefendDist) {
                            console.log(`    [防守优先] ${unit.type} 回防受威胁城市(${myThreatenedCity.q},${myThreatenedCity.r})，距离${distToCity}，原因:${myThreatenedCity._threatReason || '城市受威胁'}`);
                            this.recordTargetAssignment(unit, myThreatenedCity);
                            await this.moveUnitTo(unit, myThreatenedCity);
                            break;
                        }
                    }
                    
                    // 【核心改动】步兵/特种兵优先寻找敌方空城或关键城市占领
                    if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                        // 扩大搜索范围：优先找敌方空城，距离放宽到8格
                        const enemyEmptyCity = this.findNearestEnemyCity(unitTile, true); // true = 只找空城
                        if (enemyEmptyCity) {
                            const distToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, enemyEmptyCity.q, enemyEmptyCity.r);
                            if (distToEnemy <= 8) {
                                console.log(`    [夺城] 步兵占领敌方空城(${enemyEmptyCity.q},${enemyEmptyCity.r})，距离${distToEnemy}，类型:${enemyEmptyCity.cityType || '普通'}`);
                                this.rememberUnitTask(unit, enemyEmptyCity, 'CAPTURE_CITY');
                                this.recordTargetAssignment(unit, enemyEmptyCity);
                                await this.moveUnitTo(unit, enemyEmptyCity);
                                break;
                            }
                        }
                        
                        // 其次检查是否有敌方城市（哪怕有守军也先靠过去），放宽到7格
                        const enemyCity = this.findNearestEnemyCity(unitTile, false); // false = 所有敌方城市
                        if (enemyCity) {
                            const distToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, enemyCity.q, enemyCity.r);
                            if (distToEnemy <= 7) {
                                console.log(`    [夺城] 步兵靠近敌方城市(${enemyCity.q},${enemyCity.r})，距离${distToEnemy}`);
                                this.rememberUnitTask(unit, enemyCity, 'CAPTURE_CITY');
                                this.recordTargetAssignment(unit, enemyCity);
                                await this.moveUnitTo(unit, enemyCity);
                                break;
                            }
                        }
                        
                        // 再检查中立城市
                        const safeCity = this.findSafeNeutralCity(unitTile);
                        if (safeCity) {
                            const distToCity = Utils.hexDistance(unitTile.q, unitTile.r, safeCity.q, safeCity.r);
                            if (distToCity <= 4) {
                                console.log(`    [夺城] 步兵顺路占领中立城市(${safeCity.q},${safeCity.r})`);
                                this.rememberUnitTask(unit, safeCity, 'CAPTURE_CITY');
                                this.recordTargetAssignment(unit, safeCity);
                                await this.moveUnitTo(unit, safeCity);
                                break;
                            }
                        }
                        
                        // 没有可占领目标时，向敌方方向推进
                        if (forceRatio > 1.1) {
                            await this.aggressiveAdvance(unit, unitTile);
                        } else {
                            await this.advanceTowardEnemy(unit, unitTile);
                        }
                        break;
                    }
                    
                    // 非步兵单位：优势时激进推进，否则向敌方推进
                    if (forceRatio > 1.1) {
                        console.log(`    军力优势(${forceRatio.toFixed(1)}x)，激进推进`);
                        await this.aggressiveAdvance(unit, unitTile);
                    } else {
                        await this.advanceTowardEnemy(unit, unitTile);
                    }
                    break;
            }
            
        }

        // ====== 3. 如果仍有剩余单位，强制推向前线（避免消极守图） ======
        // 【修复】检查敌方基地是否可让步兵进入（格子未满且有步兵在途中）
        const afterRemainingUnits = this.game.players[this.playerId].units.filter(u => 
            u.movementLeft > 0 && (!u.vfxLockedUntil || u.vfxLockedUntil <= performance.now())
        );

        // 先检查步兵是否已在向敌方基地移动（用于基地空间管理）
        const enemyPlayer = this.game.players[1 - this.playerId];
        const eBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === enemyPlayer.id);
        let baseHasInfantry = false;
        let baseIsFull = false;
        if (eBase && eBase.units) {
            baseHasInfantry = eBase.units.some(u => (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === this.playerId);
            baseIsFull = eBase.units.length >= 3;
        }

        // ====== 基地清场：非步兵堵在基地格上，主动让位给附近的步兵 ======
        if (eBase && eBase.units && !baseHasInfantry) {
            const infantryNearby = afterRemainingUnits.filter(u =>
                u.type === 'INFANTRY' && u.movementLeft > 0 &&
                Utils.hexDistance(this.getUnitTile(u)?.q ?? 99, this.getUnitTile(u)?.r ?? 99, eBase.q, eBase.r) <= 3
            );
            if (infantryNearby.length > 0) {
                // 有步兵在3格内 → 基地格上的非步兵/非特种兵全部让路
                const blockers = eBase.units.filter(u => u.owner === this.playerId && u.type !== 'INFANTRY' && u.type !== 'COMMANDO');
                for (const blocker of blockers) {
                    const blockerTile = this.getUnitTile(blocker);
                    if (!blockerTile) continue;
                    const neighbors = this.game.map.getNeighborTiles(eBase.q, eBase.r)
                        .filter(t => t.terrain !== 'water' && this.game.map.isPassable(t, blocker) && (!t.units || t.units.length < 3));
                    if (neighbors.length > 0) {
                        const target = neighbors.reduce((a, b) => {
                            const da = Utils.hexDistance(blockerTile.q, blockerTile.r, a.q, a.r);
                            const db = Utils.hexDistance(blockerTile.q, blockerTile.r, b.q, b.r);
                            return da < db ? a : b;
                        });
                        console.log(`    [基地清场] ${blocker.type} 让出基地格，步兵(${infantryNearby.length}个)即将到达`);
                        await this.moveUnitTo(blocker, target);
                    }
                }
                // 刷新 baseIsFull（可能已腾出空位）
                baseIsFull = eBase.units.length >= 3;
                baseHasInfantry = eBase.units.some(u => (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === this.playerId);
            }
        }

        for (const idleUnit of afterRemainingUnits) {
             const utile = this.getUnitTile(idleUnit);
             if(!utile) continue;

             // 再次检查是不是防守
             if (this.isCapturingCity(idleUnit, utile)) continue;

             if (eBase) {
                  // 关键修复：敌方基地已满员且无己方占领导位 → 非步兵/非特种兵让路
                  if (baseIsFull && !baseHasInfantry && idleUnit.type !== 'INFANTRY' && idleUnit.type !== 'COMMANDO') {
                     // 移动到基地邻格等待，不堵在基地格内
                     const neighbors = this.game.map.getNeighborTiles(eBase.q, eBase.r)
                         .filter(t => t.terrain !== 'water' && this.game.map.isPassable(t, idleUnit));
                     if (neighbors.length > 0) {
                         const target = neighbors.reduce((a, b) => {
                             const da = Utils.hexDistance(utile.q, utile.r, a.q, a.r);
                             const db = Utils.hexDistance(utile.q, utile.r, b.q, b.r);
                             return da < db ? a : b;
                         });
                         console.log(`    [基地空间管理] ${idleUnit.type} 让位，移动到基地邻格`);
                         await this.moveUnitTo(idleUnit, target);
                     }
                     continue;
                 }

                  // 基地未满但无占领导位在附近 → 非步兵/非特种兵靠边
                  if (!baseIsFull && !baseHasInfantry && idleUnit.type !== 'INFANTRY' && idleUnit.type !== 'COMMANDO') {
                     const distToBase = Utils.hexDistance(utile.q, utile.r, eBase.q, eBase.r);
                     if (distToBase <= 1) {
                         // 已经在邻格，暂停推进避免占满基地
                          const hasMyInfantryNearby = afterRemainingUnits.some(u =>
                              (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u !== idleUnit && u.movementLeft > 0 &&
                             Utils.hexDistance(this.getUnitTile(u)?.q || 999, this.getUnitTile(u)?.r || 999,
                                 eBase.q, eBase.r) <= 2
                         );
                         if (hasMyInfantryNearby) {
                             console.log(`    [基地空间管理] ${idleUnit.type} 等待步兵先进入基地`);
                             continue;
                         }
                     }
                 }
             }

               console.log(`    [强制推进] ${idleUnit.type} 闲置，向敌方推进以增加作战密度`);
               if (eBase) {
                   // 防守模式下：强制推进改为主动防守
                   if (strategicContext.mode === 'DEFEND') {
                        const idleThreat = this.findMostThreateningEnemy(utile, 5);
                       const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                       const baseBeingCaptured = myBase && myBase.capturingPlayer === 1 - this.playerId;
                       if (idleThreat) {
                           const idleForceRatio = this.evaluateLocalForceRatio(idleThreat);
                           const crisisActive = idleThreat.distToBase <= 6 || baseBeingCaptured;
                           const idleShouldFight = idleForceRatio > (crisisActive ? 0.7 : 1.5) || idleThreat.distToBase <= 6;
                           if (idleShouldFight) {
                               await this.advanceTowardEnemy(idleUnit, utile);
                           } else {
                               await this.moveToInterceptThreat(idleUnit, utile, idleThreat);
                           }
                       } else if (baseBeingCaptured) {
                           await this.moveTowardBase(idleUnit, utile, 0);
                       } else {
                           await this.moveTowardBase(idleUnit, utile, 4);
                       }
                   } else {
                       // 非防守模式：优先向最近敌方城市推进，而非直奔基地
                       const enemyCitiesRemain = this.game.map.tiles.filter(t =>
                           t.isCity && !t.isBase && t.owner === 1 - this.playerId
                       );
                       let targetTile = eBase;
                       if (enemyCitiesRemain.length >= 3) {
                           // 敌方有3+城市时，导向最近城市而非基地
                           let closestCity = null, closestDist = Infinity;
                           for (const ct of enemyCitiesRemain) {
                               const d = Utils.hexDistance(utile.q, utile.r, ct.q, ct.r);
                               if (d < closestDist) { closestDist = d; closestCity = ct; }
                           }
                           if (closestCity) targetTile = closestCity;
                       }
                        if (['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'CARRIER'].includes(idleUnit.type)) {
                            await this.moveUnitToOnce(idleUnit, targetTile, true);
                        } else {
                            await this.moveUnitTo(idleUnit, targetTile, true);
                        }
                  }
              }
             await this.delay(this.actionDelay / 2);
        }

        console.log('--- 未行动单位处理完成 ---');
    }
    
    /**
     * 找到最近的敌人
     */
    findNearestEnemy(unit, unitTile) {
        const enemies = this.game.players[1 - this.playerId].units;
        let nearest = null;
        let minDist = Infinity;
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, enemyTile.q, enemyTile.r);
            if (dist < minDist) {
                minDist = dist;
                nearest = { enemy, tile: enemyTile, distance: dist };
            }
        }
        return nearest;
    }
    
    /**
     * 找对基地威胁最大的敌人 — 按对基地的威胁权重排序，而非离单位距离
     * 防守模式用此函数评估拦截优先级
     */
    findMostThreateningEnemy(unitTile, maxDist = 5) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return null;
        
        const enemies = this.game.players[1 - this.playerId].units;
        const threats = [];
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            const distToBase = Utils.hexDistance(enemyTile.q, enemyTile.r, myBase.q, myBase.r);
            if (distToBase > maxDist) continue;
            
            const distToUnit = Utils.hexDistance(unitTile.q, unitTile.r, enemyTile.q, enemyTile.r);
            const threatRange = enemy.stats.movement + (enemy.stats.range || 1);
            
            // 威胁评分：越靠近基地 + 越高攻击力 + 在威胁范围内 = 越危险
            let threatScore = (maxDist + 1 - distToBase) * 15;  // 近基地加分
            threatScore += enemy.stats.attack * 0.5;             // 高攻加分
            if (distToBase <= threatRange) threatScore += 40;    // 已在威胁范围，紧急
            if (enemy.type === 'INFANTRY' && distToBase <= 2) threatScore += 60; // 步兵近基地极危险
            const typeWeight = (AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS && 
                               AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type]) || 1;
            threatScore *= typeWeight;
            
            threats.push({ enemy, tile: enemyTile, distToBase, distToUnit, threatScore, threatRange });
        }
        
        threats.sort((a, b) => b.threatScore - a.threatScore);
        return threats.length > 0 ? threats[0] : null;
    }
    
    /**
     * 【防御优先】查找需要防守的己方城市（非基地）
     * 进攻/施压模式下，在推进前检查是否有己方城市受到威胁
     * 返回最近的需要防守的城市tile，若无则返回null
     */
    findMyThreatenedCity(unitTile) {
        const myCities = this.game.map.tiles.filter(t =>
            t.isCity && !t.isBase && t.owner === this.playerId
        );
        const enemyUnits = this.game.players[1 - this.playerId].units;
        
        // 第1优先：城市正在被占领（最高紧急度）
        for (const city of myCities) {
            if (city.capturingPlayer !== undefined && city.capturingPlayer !== null
                && city.capturingPlayer !== this.playerId) {
                city._threatReason = `城市正在被占领(进度${city.captureProgress || 0})`;
                return city;
            }
        }
        
        // 第2优先：敌军已踏入己方城市
        for (const city of myCities) {
            if (city.units && city.units.some(u => u.owner !== this.playerId)) {
                city._threatReason = '敌军踏入我方城市';
                return city;
            }
        }
        
        // 第3优先：无防务城市有敌军步兵/突击队逼近
        let bestTarget = null;
        let bestPriority = 0;
        for (const city of myCities) {
            const hasDefender = city.units && city.units.some(u => u.owner === this.playerId);
            if (hasDefender) continue;
            const distToUnit = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
            for (const enemy of enemyUnits) {
                if (enemy.type !== 'INFANTRY' && enemy.type !== 'COMMANDO') continue;
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                const distToCity = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                const detectRange = (enemy.stats.movement || 3) * 2 + 2;
                if (distToCity <= detectRange) {
                    const priority = (detectRange - distToCity) * 100 - distToUnit * 20;
                    if (priority > bestPriority) {
                        bestPriority = priority;
                        bestTarget = city;
                        city._threatReason = `敌军${enemy.type}距${distToCity}格逼近无防务城市`;
                    }
                }
            }
        }
        if (bestTarget) return bestTarget;
        
        // 第4优先：有防务但兵力劣势的城市
        for (const city of myCities) {
            const distToUnit = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
            let enemyNearbyPower = 0;
            let friendlyNearbyPower = 0;
            for (const enemy of enemyUnits) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                if (dist <= 4) enemyNearbyPower += enemy.stats.attack + enemy.stats.defense;
            }
            const myUnits = this.game.players[this.playerId].units;
            for (const u of myUnits) {
                const uTile = this.getUnitTile(u);
                if (!uTile) continue;
                const dist = Utils.hexDistance(city.q, city.r, uTile.q, uTile.r);
                if (dist <= 3) friendlyNearbyPower += u.stats.attack + u.stats.defense;
            }
            if (enemyNearbyPower > friendlyNearbyPower * 1.3 && enemyNearbyPower > 0) {
                const priority = enemyNearbyPower - friendlyNearbyPower - distToUnit * 15;
                if (priority > bestPriority) {
                    bestPriority = priority;
                    bestTarget = city;
                    city._threatReason = `城市兵力劣势(敌${enemyNearbyPower.toFixed(0)} vs 我${friendlyNearbyPower.toFixed(0)})`;
                }
            }
        }
        return bestTarget;
    }
    
    /**
     * 评估对威胁的局部兵力对比 — 我方在威胁附近的可战单位 vs 威胁
     * 返回 ratio（我/敌），比值越高越应主动出击
     */
    evaluateLocalForceRatio(threatInfo) {
        if (!threatInfo || !threatInfo.tile) return 0.5;
        
        const myUnits = this.game.players[this.playerId].units;
        const enemyTile = threatInfo.tile;
        const enemyPower = threatInfo.enemy.stats.attack + threatInfo.enemy.stats.defense * 0.7;
        
        let myPower = 0;
        const searchRadius = 6;
        for (const u of myUnits) {
            if (u.movementLeft <= 0) continue;
            const tile = this.getUnitTile(u);
            if (!tile) continue;
            const dist = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
            if (dist <= searchRadius) {
                // 在范围内的我方单位都算战力
                myPower += u.stats.attack + u.stats.defense * 0.7;
            }
        }
        
        return enemyPower > 0 ? myPower / enemyPower : 99;
    }
    
    /**
     * 快速判断本兵种能否打败敌方单位（兵种克制 + 战斗预测）
     */
    canUnitWinFight(unit, enemy) {
        if (!unit || !enemy) return false;
        try {
            const unitTile = this.getUnitTile(unit);
            const enemyTile = this.getUnitTile(enemy);
            if (!unitTile || !enemyTile) return false;
            
            const prediction = this.combatCalc.predictCombat(unit, enemy, unitTile, enemyTile);
            if (prediction) {
                // 我方不会死，敌方可能死，或者造成可观伤害而自己几乎不受损
                if (!prediction.willDie && prediction.expectedDamage >= enemy.health * 0.4) return true;
                if (prediction.willDie && prediction.expectedDamage >= enemy.health * 0.7) return true; // 即使会死也能重创
            }
        } catch (e) {}
        
        // 回退：简单兵种克制判定
        const typeAdvantage = {
            'TANK': ['INFANTRY', 'ARTILLERY'],
            'HEAVY_TANK': ['INFANTRY', 'ARTILLERY', 'TANK'],
            'ARTILLERY': ['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'],
            'INFANTRY': ['ARTILLERY'],
            'FIGHTER': ['BOMBER', 'INFANTRY'],
            'BOMBER': ['INFANTRY', 'ARTILLERY', 'TANK'],
            'DESTROYER': ['INFANTRY', 'ARTILLERY', 'TANK', 'BOMBER', 'SUPPLY_TRUCK'],
            'CRUISER': ['INFANTRY', 'ARTILLERY', 'TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'],
            'BATTLESHIP': ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'BOMBER', 'SUPPLY_TRUCK'],
            'CARRIER': ['INFANTRY', 'ARTILLERY', 'BOMBER', 'FIGHTER']
        };
        const goodTargets = typeAdvantage[unit.type] || [];
        return goodTargets.includes(enemy.type);
    }
    
    /**
     * 向基地移动（防守模式用）
     * @param {number} perimeter 防御圈半径，单位驻扎在此距离内不移动
     */
    async moveTowardBase(unit, unitTile, perimeter = 2) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return;
        
        const dist = Utils.hexDistance(unitTile.q, unitTile.r, myBase.q, myBase.r);
        if (dist <= perimeter) return; // 已在防御圈内，不移动
        
        await this.moveUnitTo(unit, myBase);
    }
    
    /**
     * 移动到拦截威胁的位置 — 在基地和威胁敌方单位之间选一个有利的防御位置
     * 用于防守模式下的主动出击：不追到敌人家门口，但在半路截击
     */
    async moveToInterceptThreat(unit, unitTile, threatInfo) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase || !threatInfo || !threatInfo.tile) {
            await this.moveTowardBase(unit, unitTile, 3);
            return;
        }
        
        const enemyTile = threatInfo.tile;
        const distToBase = threatInfo.distToBase;
        const enemy = threatInfo.enemy;
        
        // 如果已经在攻击范围或有攻击能力，先尝试攻击
        if (this.canAttack(unit)) {
            const attackTarget = this.findBestNearbyTarget(unit);
            if (attackTarget && attackTarget === enemy) {
                await this.performAttack(unit, enemy);
                if (unit.movementLeft === 0) return;
            }
        }
        
        // 如果敌军已经很近（≤3格），直接用 advanceTowardEnemy 贴身
        if (distToBase <= 3) {
            await this.advanceTowardEnemy(unit, unitTile);
            return;
        }
        
        // 如果本兵种克制敌方且兵力占优 → 主动进攻消灭而非被动截击
        const canWin = this.canUnitWinFight(unit, enemy);
        if (canWin && !['ARTILLERY', 'BOMBER'].includes(unit.type)) {
            console.log(`    [拦截→追剿] ${unit.type} 克制${enemy.type}，转为主动追击`);
            await this.advanceTowardEnemy(unit, unitTile);
            return;
        }
        
        // 策略：移动到基地和敌军之间的位置
        // 非脆弱单位可推进更远（到威胁前方3-4格截击）
        // 脆弱单位在基地周边3-5格建立防线
        const isFragile = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'CARRIER'].includes(unit.type);
        const interceptDist = isFragile ? Math.max(3, distToBase - 3) : Math.max(2, distToBase - 4);
        
        // 找到基地和敌军连线上的一个拦截位置
        // 简化：直接在 base→enemy 方向上距离基地 interceptDist 的位置
        const dq = enemyTile.q - myBase.q;
        const dr = enemyTile.r - myBase.r;
        const totalDist = Utils.hexDistance(myBase.q, myBase.r, enemyTile.q, enemyTile.r);
        
        if (totalDist <= 1) return; // 已经贴脸
        
        // 查范围内最佳防御格（离基地 interceptDist 格，且 passable）
        let bestInterceptTile = null;
        let bestScore = -Infinity;
        const candidates = this.game.map.tiles.filter(t => {
            if (t.terrain === 'water' && !unit._canEnterWater && !['FIGHTER', 'BOMBER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type)) return false;
            if (!this.game.map.isPassable(t, unit)) return false;
            const d = Utils.hexDistance(t.q, t.r, myBase.q, myBase.r);
            return d >= interceptDist - 1 && d <= interceptDist + 1;
        });
        
        for (const t of candidates) {
            let score = 0;
            const dToEnemy = Utils.hexDistance(t.q, t.r, enemyTile.q, enemyTile.r);
            const dToBase = Utils.hexDistance(t.q, t.r, myBase.q, myBase.r);
            // 越接近敌军推进线越好（基地到敌军的连线上）
            const idealDist = (dToBase + dToEnemy);
            // 理想位置 = 离敌军足够近可反击，又能掩护基地
            if (dToEnemy <= (unit.stats.range || 1) + 1) score += 50; // 可在射程内打击
            if (t.terrain === 'mountain') score += 15;
            if (t.terrain === 'forest') score += 10;
            if (t.isCity && t.owner === this.playerId) score += 25;
            const threat = this.getTileThreat(t);
            score -= threat * 0.5;
            if (score > bestScore) {
                bestScore = score;
                bestInterceptTile = t;
            }
        }
        
        if (bestInterceptTile && bestInterceptTile !== unitTile) {
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, bestInterceptTile.q, bestInterceptTile.r);
            if (dist <= 0) return;
            console.log(`    [拦截] ${unit.type} 移动到拦截位置(${bestInterceptTile.q},${bestInterceptTile.r}), 距敌${Utils.hexDistance(bestInterceptTile.q, bestInterceptTile.r, enemyTile.q, enemyTile.r)}格`);
            await this.moveUnitTo(unit, bestInterceptTile);
        } else {
            // 没有合适的拦截格，退守基地防御圈
            await this.moveTowardBase(unit, unitTile, 3);
        }
    }
    
    /**
     * 向敌方推进 - 考虑单位类型和安全
     */
    async advanceTowardEnemy(unit, unitTile) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!enemyBase) return;
        
        // 防守模式下：推进目标改为最近的敌方威胁，而非敌方基地
        const isDefendMode = this.game.aiPlayers[this.playerId]?.currentMode === 'DEFEND';
        const forwardTarget = isDefendMode 
            ? (this.findMostThreateningEnemy(unitTile, 5)?.tile || enemyBase)
            : enemyBase;
        
        // 优先攻击附近敌人
        if (this.canAttack(unit)) {
            const target = this.findBestNearbyTarget(unit);
            if (target) {
                await this.performAttack(unit, target);
                // 如果攻击后还有移动力，并且不是火炮/轰炸机，尝试继续推进
                if (unit.movementLeft > 0 && !['ARTILLERY', 'BOMBER'].includes(unit.type)) {
                    await this.moveUnitTo(unit, forwardTarget);
                }
                return;
            }
        }
        
        // 脆弱单位特殊处理（火炮、轰炸机）- 更激进的推进策略
        const isFragile = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'CARRIER'].includes(unit.type);

        // 隐匿特种兵：80%减伤+双倍伤害，主动猎杀脆弱单位
        if (unit.type === 'COMMANDO' && unit._isHidden) {
            // 优先在范围内寻找脆弱目标（火炮/轰炸机/轻炮/残血）
            const nearbyEnemies = this.game.players[1 - this.playerId].units.filter(e => {
                const et = this.getUnitTile(e);
                if (!et) return false;
                const d = Utils.hexDistance(unitTile.q, unitTile.r, et.q, et.r);
                return d <= (unit.stats.range || 1) + unit.movementLeft;
            });
            // 脆弱单位优先：火炮系、轰炸机、残血坦克
            const fragileTargets = nearbyEnemies.filter(e =>
                ['ARTILLERY', 'LIGHT_ARTILLERY', 'BOMBER', 'HOWITZER'].includes(e.type) ||
                (e.type === 'TANK' && e.currentHealth <= 12) ||
                (e.type === 'HEAVY_TANK' && e.currentHealth <= 8) ||
                (e.type === 'FIGHTER' && e.currentHealth <= 10)
            );
            if (fragileTargets.length > 0) {
                // 向最近脆弱目标移动（不跳过攻击，进入正常攻击流程）
                fragileTargets.sort((a, b) => {
                    const at = this.getUnitTile(a), bt = this.getUnitTile(b);
                    return Utils.hexDistance(unitTile.q, unitTile.r, at.q, at.r) -
                           Utils.hexDistance(unitTile.q, unitTile.r, bt.q, bt.r);
                });
                const target = fragileTargets[0];
                const targetTile = this.getUnitTile(target);
                console.log(`    [隐匿猎杀] 特种兵追踪脆弱目标 ${target.stats.name}(${target.currentHealth}HP)`);
                await this.moveUnitTo(unit, targetTile);
                return;
            }
            // 无脆皮目标时向敌方腹地渗透
            console.log(`    [隐匿渗透] 特种兵向敌方腹地推进`);
            await this.moveUnitTo(unit, forwardTarget);
            return;
        }
        
        if (isFragile) {
            const threat = this.getTileThreat(unitTile);
            
            // 贷款反攻窗口：禁止撤退，全力向前
            const noRetreat = this._loanAggressionTurns > 0;
            
            // 进退滞回：上回合退缩过，本次提高推进门槛避免弹回
            const retreatHysteresis = (AI_MOVE_COMBAT_CONFIG.STUCK && AI_MOVE_COMBAT_CONFIG.STUCK.HYSTERESIS) || 1;
            const lastRetreatTurn = unit.__lastRetreatTurn || -999;
            const recentlyRetreated = (this.game.turnNumber - lastRetreatTurn) <= retreatHysteresis;
            const hysteresisMult = recentlyRetreated ? 1.6 : 1.0; // 刚退缩过则推进需要的威胁阈值提高60%
            
            // 大幅提高撤退阈值，避免脆皮单位稍遇威胁就后缩
            const retreatThreshold = (unit.type === 'BOMBER' ? 250 : 200);
            if (!noRetreat && threat > retreatThreshold) {
                console.log(`    ${unit.type} 当前位置极度危险(${threat}),撤退`);
                unit.__lastRetreatTurn = this.game.turnNumber;
                await this.retreatToSafety(unit, unitTile);
                return;
            }
            
            // 轰炸机更激进推进（带滞回）
            if (unit.type === 'BOMBER') {
                const bomberAdvThreshold = recentlyRetreated ? 100 : 200;
                if (threat < bomberAdvThreshold) {
                    await this.moveUnitTo(unit, forwardTarget);
                } else {
                    await this.moveUnitToOnce(unit, forwardTarget);
                }
                return;
            }

            // 查找友军前线
            const nearestFriend = this.findNearestFriendlyFrontline(unitTile);
            const myDistToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, forwardTarget.q, forwardTarget.r);

            if (nearestFriend) {
                const friendDistToEnemy = Utils.hexDistance(nearestFriend.q, nearestFriend.r, forwardTarget.q, forwardTarget.r);

                if (myDistToEnemy > friendDistToEnemy + 3) {
                    await this.moveUnitTo(unit, nearestFriend);
                    return;
                }

                const distToFriend = Utils.hexDistance(unitTile.q, unitTile.r, nearestFriend.q, nearestFriend.r);
                if (distToFriend <= 3 && threat < (recentlyRetreated ? 70 : 120)) {
                    await this.moveUnitTo(unit, forwardTarget);
                    return;
                }
            }

            // 没有友军但威胁不高，也要推进（带滞回）
            const lowThreat = recentlyRetreated ? 70 : 120;
            const midThreat = recentlyRetreated ? 120 : 200;
            if (threat < lowThreat) {
                await this.moveUnitTo(unit, forwardTarget);
            } else if (threat < midThreat) {
                await this.moveUnitToOnce(unit, forwardTarget);
            }
            return;
        }
        
        // 非脆弱单位直接向敌方推进
        await this.moveUnitTo(unit, forwardTarget);
    }
    
    /**
     * 激进推进 - 优势时更主动进攻，忽略一些安全考虑
     */
    async aggressiveAdvance(unit, unitTile) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!enemyBase) return;

        // 诊断：记录敌方基地坐标与当前单位位置
        const myOwnBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (myOwnBase) {
            const distToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, enemyBase.q, enemyBase.r);
            const distToOwn = Utils.hexDistance(unitTile.q, unitTile.r, myOwnBase.q, myOwnBase.r);
            console.log(`    [激进诊断] ${unit.type}@(${unitTile.q},${unitTile.r}) 向敌基(${enemyBase.q},${enemyBase.r})推进, 距敌${distToEnemy} vs 距己${distToOwn}`);
        }
        
        // 优先攻击附近敌人
        if (this.canAttack(unit)) {
            const target = this.findBestNearbyTarget(unit);
            if (target) {
                await this.performAttack(unit, target);
                // 攻击后如果还有移动力，继续推进
                if (unit.movementLeft > 0) {
                    await this.moveUnitTo(unit, enemyBase);
                }
                return;
            }
        }
        
        // 脆弱单位在优势时也更大胆
        const isFragile = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'CARRIER'].includes(unit.type);

        // 隐匿特种兵：80%减伤，优势时主动猎杀，无目标时冲击基地
        if (unit.type === 'COMMANDO' && unit._isHidden) {
            const nearbyEnemies = this.game.players[1 - this.playerId].units.filter(e => {
                const et = this.getUnitTile(e);
                if (!et) return false;
                const d = Utils.hexDistance(unitTile.q, unitTile.r, et.q, et.r);
                return d <= (unit.stats.range || 1) + unit.movementLeft;
            });
            const fragileTargets = nearbyEnemies.filter(e =>
                ['ARTILLERY', 'LIGHT_ARTILLERY', 'BOMBER', 'HOWITZER'].includes(e.type) ||
                (e.type === 'TANK' && e.currentHealth <= 12) ||
                (e.type === 'HEAVY_TANK' && e.currentHealth <= 8) ||
                (e.type === 'FIGHTER' && e.currentHealth <= 10)
            );
            if (fragileTargets.length > 0) {
                fragileTargets.sort((a, b) => {
                    const at = this.getUnitTile(a), bt = this.getUnitTile(b);
                    return Utils.hexDistance(unitTile.q, unitTile.r, at.q, at.r) -
                           Utils.hexDistance(unitTile.q, unitTile.r, bt.q, bt.r);
                });
                const targetTile = this.getUnitTile(fragileTargets[0]);
                console.log(`    [隐匿猎杀] 特种兵优势下追踪脆弱目标`);
                await this.moveUnitTo(unit, targetTile);
                return;
            }
            console.log(`    [隐匿突袭] 特种兵优势下直冲敌方基地`);
            await this.moveUnitTo(unit, enemyBase);
            return;
        }
        
        if (isFragile) {
            const threat = this.getTileThreat(unitTile);
            const noRetreat = this._loanAggressionTurns > 0;
            
            // 进退滞回：与advanceTowardEnemy保持一致
            const retreatHysteresis = (AI_MOVE_COMBAT_CONFIG.STUCK && AI_MOVE_COMBAT_CONFIG.STUCK.HYSTERESIS) || 1;
            const lastRetreatTurn = unit.__lastRetreatTurn || -999;
            const recentlyRetreated = (this.game.turnNumber - lastRetreatTurn) <= retreatHysteresis;
            
            // 激进模式仍有保护：撤退阈值150（接近advanceTowardEnemy的200，避免模式切换震荡）
            const retreatThreshold = recentlyRetreated ? 200 : 150;
            if (!noRetreat && threat > retreatThreshold) {
                console.log(`    ${unit.type} 极度危险，撤退`);
                unit.__lastRetreatTurn = this.game.turnNumber;
                await this.retreatToSafety(unit, unitTile);
                return;
            }
            
            // 威胁较高但有优势，谨慎推进；贷款反攻期间全力推进
            const cautiousThreshold = recentlyRetreated ? 120 : 80;
            if (!noRetreat && threat > cautiousThreshold) {
                console.log(`    ${unit.type} 优势下谨慎推进`);
                await this.moveUnitToOnce(unit, enemyBase);
                return;
            }
            
            // 贷款反攻：无视威胁全力推进
            if (noRetreat) {
                await this.moveUnitTo(unit, enemyBase);
                return;
            }
        }
        
        // 所有单位全力向敌方基地推进
        await this.moveUnitTo(unit, enemyBase);
    }
    
    /**
     * 找最近的友军前线单位
     */
    findNearestFriendlyFrontline(unitTile) {
        const myUnits = this.game.players[this.playerId].units;
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!enemyBase) return null;
        
        let nearest = null;
        let minDist = Infinity;
        
        for (const u of myUnits) {
            // 只考虑前线单位（坦克、重坦、步兵）
            if (!['TANK', 'HEAVY_TANK', 'INFANTRY'].includes(u.type)) continue;
            
            const uTile = this.getUnitTile(u);
            if (!uTile) continue;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, uTile.q, uTile.r);
            if (dist < minDist) {
                minDist = dist;
                nearest = uTile;
            }
        }
        return nearest;
    }
    
    /**
     * 安全地向友军移动
     */
    async moveTowardFriendlySafely(unit, unitTile, friendTile) {
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        this.game.movableTiles = this.game.getMovableTiles(unitTile, unit);
        
        if (this.game.movableTiles.length === 0) {
            this.game.selectedTile = null;
            return;
        }
        
        let bestTile = null;
        let bestScore = -Infinity;
        
        for (const tile of this.game.movableTiles) {
            let score = 0;
            // 禁止回合内重复访问同一格（跳过这些候选格）
            try {
                const visited = this.unitVisitedThisTurn.get(this.getUnitId(unit));
                if (visited && visited.has(`${tile.q},${tile.r}`)) {
                    continue; // 已访问过，跳过以避免原地转圈
                }
            } catch (e) {}
            
            // 靠近友军
            const distToFriend = Utils.hexDistance(tile.q, tile.r, friendTile.q, friendTile.r);
            score -= distToFriend * 20;
            
            // 但保持1-2格安全距离最佳
            if (distToFriend >= 1 && distToFriend <= 2) score += 30;
            
            // 威胁惩罚
            const threat = this.getTileThreat(tile);
            score -= threat * 2;
            
            // 防御地形加分
            if (tile.terrain === 'mountain') score += 15;
            if (tile.terrain === 'forest') score += 10;
            if (tile.isCity && tile.owner === this.playerId) score += 12;
            
            if (score > bestScore) {
                bestScore = score;
                bestTile = tile;
            }
        }
        
        if (bestTile) {

        this.game.handleMove(bestTile);
        }
        
        this.game.selectedTile = null;
        this.game.movableTiles = [];
    }
    
    /**
     * 找到安全的中立城市（离我方近、离敌方远）
     * @param unitTile 单位当前位置
     * @param excludeTargets 要排除的目标（已被其他单位分配的城市坐标集合）
     */
    findSafeNeutralCity(unitTile, excludeTargets = null) {
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        if (neutralCities.length === 0) return null;
        
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!myBase || !enemyBase) return null;
        
        // 获取敌人单位位置
        const enemies = this.game.players[1 - this.playerId].units;
        
        let bestCity = null;
        let bestScore = -Infinity;
        let skippedCount = 0;  // 调试用
        
        for (const city of neutralCities) {
            // 【修改】根据城市安全性决定最多分配几个步兵
            const threat = this.influenceMap.getThreat(city);
            const isSafe = threat.my >= threat.enemy;
            const maxAssign = isSafe ? 2 : 1;  // 安全城市可分2个步兵加速占领
            
            // 检查是否已被分配（回合内追踪）
            if (this.isTargetFullyAssigned(city, maxAssign)) {
                skippedCount++;
                continue;  // 跳过已分配的城市
            }
            
            // 【新增】检查是否有其他步兵的记忆指向这个城市
            const cityKey = `${city.q},${city.r}`;
            let otherInfantryCount = 0;
            const myInfantry = this.game.players[this.playerId].units.filter(u => u.type === 'INFANTRY');
            for (const inf of myInfantry) {
                const infTile = this.getUnitTile(inf);
                if (!infTile || (infTile.q === unitTile.q && infTile.r === unitTile.r)) continue;  // 跳过自己
                const memory = this.getRememberedTask(inf);
                if (memory && memory.targetQ === city.q && memory.targetR === city.r) {
                    otherInfantryCount++;
                }
            }
            // 【修改】安全城市允许2个步兵，其他城市1个
            if (otherInfantryCount >= maxAssign) {
                skippedCount++;
                continue;  // 跳过已有足够步兵的城市
            }
            
            // 检查显式排除列表
            if (excludeTargets && excludeTargets.has(cityKey)) {
                continue;
            }
            
            const distToMe = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
            const distToMyBase = Utils.hexDistance(myBase.q, myBase.r, city.q, city.r);
            const distToEnemyBase = Utils.hexDistance(enemyBase.q, enemyBase.r, city.q, city.r);
            
            // 计算到最近敌人的距离
            let minEnemyDist = Infinity;
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (enemyTile) {
                    const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                    if (dist < minEnemyDist) minEnemyDist = dist;
                }
            }
            
            // 安全评分：离敌人远、离自己近
            let score = 0;
            
            // 离我方越近越好
            score -= distToMe * 10;
            
            // 离敌人越远越好（安全性）
            score += minEnemyDist * 15;
            
            // 在我方控制区（比敌方基地更近我方基地）
            if (distToMyBase < distToEnemyBase) {
                score += 50;  // 安全后方城市大加分
            }
            
            // 距离不要太远（步兵速度慢）
            if (distToMe > 6) {
                score -= (distToMe - 6) * 20;
            }
            
            // 敌人距离太近 → 轻度扣分（前期敌人少，3格内有1-2个敌人还算安全）
            if (minEnemyDist <= 3) {
                if (minEnemyDist <= 1) score -= 200;
                else if (minEnemyDist <= 2) score -= 80;
                else score -= 30;
            }

            // 战略中心奖励
            const earlyBoost = getNormalCityEarlyGameBoostFn(this.game.turn);
            if (city.cityType === 'missile') score += 60;
            else if (city.cityType === 'supply') score += 60;
            else if (city.cityType === 'metropolis') score += 50;
            else if (city.cityType === 'industrial') score += 30;
            else if (city.cityType === 'airport') score += 30;
            else score += Math.round(earlyBoost * 0.4); // 普通城镇早期经济优先
            
            if (score > bestScore) {
                bestScore = score;
                bestCity = city;
            }
        }
        
        // 调试输出
        if (skippedCount > 0) {
            console.log(`    [findSafeNeutralCity] 跳过${skippedCount}个已分配城市，共${neutralCities.length}个中立城市`);
        }
        
        // 放宽阈值：前期中立方城市即使评分稍低也应考虑，避免步兵无目标折返
        const minScoreThreshold = this.game.turnNumber <= 8 ? -80 : -50;
        if (bestScore > minScoreThreshold) {
            if (bestCity) {
                console.log(`    [findSafeNeutralCity] 找到城市 (${bestCity.q},${bestCity.r}), 评分${bestScore.toFixed(0)}`);
            }
            return bestCity;
        }
        return null;
    }
    
    /**
     * 【新增】找到最近的中立城市（不考虑安全性，用于其他单位前期移动方向）
     */
    findNearestNeutralCity(unitTile) {
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        if (neutralCities.length === 0) return null;
        
        let nearestCity = null;
        let minDist = Infinity;
        
        for (const city of neutralCities) {
            // 【修改】根据安全性检查分配数
            const threat = this.influenceMap.getThreat(city);
            const isSafe = threat.my >= threat.enemy;
            const maxAssign = isSafe ? 2 : 1;
            if (this.isTargetFullyAssigned(city, maxAssign)) continue;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
            if (dist < minDist) {
                minDist = dist;
                nearestCity = city;
            }
        }
        
        return nearestCity;
    }
    
    // 找到最近的敌方城市（emptyOnly=true只找空城，false找所有敌方城市）
    findNearestEnemyCity(unitTile, emptyOnly = true) {
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && !t.isBase && t.owner === (1 - this.playerId)
        );
        if (enemyCities.length === 0) return null;
        
        // 优先战略中心类型（导弹 > 补给 > 大都市 > 工业/机场）
        const strategicTypes = ['missile', 'supply', 'metropolis', 'industrial', 'airport'];
        const earlyBoost = getNormalCityEarlyGameBoostFn(this.game.turn);
        const scoreCity = (city) => {
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
            const isEmpty = !city.units || city.units.length === 0;
            const typeIdx = strategicTypes.indexOf(city.cityType);
            const typeBonus = typeIdx >= 0 ? (10 - typeIdx * 2) : Math.round(earlyBoost / 20); // 普通城镇早期加成
            const emptyBonus = isEmpty ? 10 : 0;
            return dist - typeBonus - emptyBonus; // 越小越好（距离近+类型好+空城）
        };
        
        let bestCity = null;
        let bestScore = Infinity;
        
        for (const city of enemyCities) {
            // 如果只要空城但此城有守军，跳过
            if (emptyOnly && city.units && city.units.length > 0) continue;
            
            // 检查分配数（最多2个步兵）
            if (this.isTargetFullyAssigned(city, 2)) continue;
            
            const score = scoreCity(city);
            if (score < bestScore) {
                bestScore = score;
                bestCity = city;
            }
        }
        
        return bestCity;
    }
    
    /**
     * 检查前方是否有友军
     */
    hasFriendlyAhead(unitTile, targetTile) {
        const myUnits = this.game.players[this.playerId].units;
        const distToTarget = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        
        for (const u of myUnits) {
            const uTile = this.getUnitTile(u);
            if (!uTile) continue;
            
            const friendDist = Utils.hexDistance(uTile.q, uTile.r, targetTile.q, targetTile.r);
            // 友军比自己更靠近目标
            if (friendDist < distToTarget - 1) {
                // 且是可以保护的单位类型
                if (['TANK', 'HEAVY_TANK', 'INFANTRY'].includes(u.type)) {
                    return true;
                }
            }
        }
        return false;
    }
    
    /**
     * 退到安全位置
     */
    async retreatToSafety(unit, unitTile) {
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        this.game.movableTiles = this.game.getMovableTiles(unitTile, unit);
        
        if (this.game.movableTiles.length === 0) {
            this.game.selectedTile = null;
            return;
        }
        
        // 找最安全的位置
        let safestTile = null;
        let minThreat = Infinity;
        
        for (const tile of this.game.movableTiles) {
            let score = this.getTileThreat(tile);
            
            // 有友军保护减少威胁值
            if (this.hasFriendlyNearby(tile, unit)) {
                score -= 50;
            }
            
            // 城市/防御地形加分
            if (tile.isCity && tile.owner === this.playerId) score -= 30;
            if (tile.terrain === 'mountain') score -= 20;
            if (tile.terrain === 'forest') score -= 15;
            
            if (score < minThreat) {
                minThreat = score;
                safestTile = tile;
            }
        }
        
        if (safestTile && minThreat < this.getTileThreat(unitTile)) {
            console.log(`    ${unit.type} 退到安全位置 (${safestTile.q},${safestTile.r})`);
            this.game.handleMove(safestTile);
        }
        
        this.game.selectedTile = null;
        this.game.movableTiles = [];
    }
    
    // ========== 预招募：腾空前线城市上的己方单位 ==========
    async vacateFrontlineCitiesForRecruitment(recruitCities, enemies, strategicContext) {
        const nowMs = performance.now();
        // 收集所有前线可招募城市上驻留的己方单位（有移动力且未锁定）
        const unitsToMove = [];
        for (const city of recruitCities) {
            if (!city.units || city.units.length === 0) continue;
            for (const u of city.units) {
                if (u.owner === this.playerId && u.movementLeft > 0 && (!u.vfxLockedUntil || u.vfxLockedUntil <= nowMs)) {
                    // 不在占领中
                        if ((u.type === 'INFANTRY' || u.type === 'COMMANDO') && this.isCapturingCity(u, city)) continue;
                    unitsToMove.push({ unit: u, city });
                }
            }
        }
        if (unitsToMove.length === 0) return;
        
        console.log(`  [预招募腾空] 从${unitsToMove.length}个前线城市移出单位，腾出招募空间`);
        
        // 按距敌远近排序：离敌最近的城市上的单位优先移出（这些城市最需要招募位）
        const cityDistCache = new Map();
        for (const { city } of unitsToMove) {
            let minD = Infinity;
            for (const enemy of enemies) {
                const et = this.getUnitTile(enemy);
                if (!et) continue;
                minD = Math.min(minD, Utils.hexDistance(city.q, city.r, et.q, et.r));
            }
            cityDistCache.set(city, minD);
        }
        unitsToMove.sort((a, b) => {
            const da = cityDistCache.get(a.city) || 99;
            const db = cityDistCache.get(b.city) || 99;
            return da - db;  // 离敌近的优先
        });
        
        for (const { unit, city } of unitsToMove) {
            if (unit.movementLeft === 0) continue;
            if (city.units && city.units.length < 3) continue; // 已经不满，不需要再移
            
            const unitTile = city; // unit 就在 city 格子上
            
            // 优先：找附近可攻击的敌军
            if (this.canAttack(unit)) {
                const target = this.findBestNearbyTarget(unit);
                if (target) {
                    console.log(`    [腾空] ${unit.type}@(${city.q},${city.r}) 攻击敌军后移出`);
                    await this.performAttack(unit, target);
                    await this.delay(this.actionDelay / 2);
                    if (unit.movementLeft === 0) continue;
                }
            }
            
            // 其次：向敌军方向推进
            const nearestEnemy = this.findNearestEnemy(unit, unitTile);
            if (nearestEnemy && unit.movementLeft > 0) {
                console.log(`    [腾空] ${unit.type}@(${city.q},${city.r}) 向敌军推进`);
                await this.advanceTowardEnemy(unit, unitTile);
                await this.delay(this.actionDelay / 2);
                if (unit.movementLeft === 0) continue;
            }
            
            // 最后：向敌人基地方向移动
            if (unit.movementLeft > 0) {
                const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                if (enemyBase) {
                    console.log(`    [腾空] ${unit.type}@(${city.q},${city.r}) 向敌军基地移动`);
                    await this.moveUnitTo(unit, enemyBase);
                    await this.delay(this.actionDelay / 2);
                }
            }
        }
    }
    
    // ========== V3.0 招募系统 ==========
    async executeRecruitmentV3(strategicContext) {
        console.log('\n--- 招募单位 (V3.0) ---');
        
        const player = this.game.players[this.playerId];
        let priorities = strategicContext.productionPriority;

        if (this.game && this.game.gameMode === 'naval') {
            console.log(`  [海战模式] 招募优先级: DESTROYER=${priorities.DESTROYER || 0}, CRUISER=${priorities.CRUISER || 0}, BATTLESHIP=${priorities.BATTLESHIP || 0}, CARRIER=${priorities.CARRIER || 0}`);
            console.log(`  [海战模式] 海军单位数=${player.units.filter(u=>['DESTROYER','CRUISER','BATTLESHIP','CARRIER'].includes(u.type)).length}, 金钱=$${player.money}`);
        }

        // ========== 贷款兵力采购：借款后优先按清单招兵 ==========
        if (this._loanPlan && this._loanPlan.shoppingList) {
            console.log(`  [贷款兵力采购] 借款 ${this._loanPlan.borrowedAmount} 金，迭代前线招募中...`);
            const enemies = this.game.players[1 - this.playerId].units;
            
            // 贷款兵力迭代前线招募：招募 → 移出城市 → 继续在同城招募，最大化前线部署
            // 同一座前线城市在一个回合内可产出3+个单位，全部立刻投入战斗
            const allUnitTypes = ['HEAVY_TANK', 'BOMBER', 'COMMANDO', 'TANK', 'ARTILLERY', 'FIGHTER', 'LIGHT_ARTILLERY', 'SUPPLY_TRUCK', 'INFANTRY'];
            if (this.game && this.game.gameMode === 'naval') {
                allUnitTypes.push('DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER');
            }
            let frontlineIterations = 0;
            let frontlineKeepGoing = true;
            let purchasedCount = 0;
            
            while (frontlineKeepGoing && frontlineIterations < 12) {
                frontlineKeepGoing = false;
                frontlineIterations++;
                
                // 重新收集前线城市（有空间且离敌≤8格）
                let frontCities = this.game.map.tiles.filter(t => {
                    if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
                    if (t.isBase) return t.baseOwner === this.playerId && (!t.units || t.units.length < 3);
                    if (t.isCity) return t.owner === this.playerId && (!t.units || t.units.length < 3);
                    return false;
                });
                
                // 过滤：只保留距敌≤8格的前线城市
                frontCities = frontCities.filter(c => {
                    let minD = Infinity;
                    for (const enemy of enemies) {
                        const et = this.getUnitTile(enemy);
                        if (!et) continue;
                        minD = Math.min(minD, Utils.hexDistance(c.q, c.r, et.q, et.r));
                    }
                    return minD <= 8;
                });
                
                if (frontCities.length === 0 || player.money < 150) break;
                
                // 按离敌距离排序：越近越优先招募
                frontCities.sort((a, b) => {
                    let da = Infinity, db = Infinity;
                    for (const enemy of enemies) {
                        const et = this.getUnitTile(enemy);
                        if (!et) continue;
                        da = Math.min(da, Utils.hexDistance(a.q, a.r, et.q, et.r));
                        db = Math.min(db, Utils.hexDistance(b.q, b.r, et.q, et.r));
                    }
                    return da - db;
                });
                
                let recruitedThisRound = false;
                for (const city of frontCities) {
                    if (player.money < 150) break;
                    if (city.units && city.units.length >= 3) continue;
                    
                    // 按优先级尝试招募（重型→空中→地面）
                    for (const ut of allUnitTypes) {
                        const unitCost = CONFIG.UNIT_TYPES[ut] ? CONFIG.UNIT_TYPES[ut].cost : 9999;
                        if (player.money < unitCost) continue;
                        let allowed = ['INFANTRY', 'ARTILLERY'];
                        if (city.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[city.cityType]) {
                            allowed = CONFIG.CITY_CONFIG[city.cityType].options;
                        } else if (city.isBase) {
                            allowed = ['INFANTRY', 'COMMANDO', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'FIGHTER', 'BOMBER', 'SUPPLY_TRUCK'];
                            if (this.game && this.game.gameMode === 'naval') {
                                allowed.push('DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER');
                            }
                        }
                        if (!allowed.includes(ut)) continue;
                        if (this.game.recruitUnit(ut, city)) {
                            console.log(`  → [贷款前线] ${ut} 于 (${city.q},${city.r}) [迭代第${frontlineIterations}轮]`);
                            recruitedThisRound = true;
                            frontlineKeepGoing = true;
                            purchasedCount++;
                            break;  // 每城每轮只招1个，防止堵死
                        }
                    }
                }
                
                // 每轮招募后立即派遣新单位出击，腾出城市空间供下一轮
                if (recruitedThisRound && player.money >= 150) {
                    try {
                        await this.handleRemainingUnits(strategicContext);
                    } catch (e) {
                        console.warn('贷款前线派遣出错', e);
                    }
                    
                    // 强制清空：若有单位仍未离开前线城市，强行推向敌军方向
                    for (const city of frontCities) {
                        if (!city.units) continue;
                        const stuckUnits = city.units.filter(
                            u => u.owner === this.playerId && u.movementLeft > 0 &&
                            (!u.vfxLockedUntil || u.vfxLockedUntil <= performance.now())
                        );
                        if (stuckUnits.length === 0) continue;
                        
                        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                        for (const su of stuckUnits) {
                            const neighbors = this.game.map.getNeighborTiles(city.q, city.r);
                            let bestNbr = null, bestDist = Infinity;
                            for (const n of neighbors) {
                                if (!this.game.map.isPassable(n, su)) continue;
                                if (n.units && n.units.length >= 3) continue;
                                if (n.units && n.units.some(u => u.owner !== this.playerId)) continue;
                                const d = enemyBase ? Utils.hexDistance(n.q, n.r, enemyBase.q, enemyBase.r) : 0;
                                if (d < bestDist) { bestDist = d; bestNbr = n; }
                            }
                            if (bestNbr) {
                                await this.moveUnitToOnce(su, bestNbr);
                                await this.delay(this.actionDelay / 3);
                            }
                        }
                    }
                }
                
                // 防止无限循环：如果本轮没招到任何单位，退出
                if (!recruitedThisRound) break;
            }
            
            // 贷款后处理所有新招募单位：下达进攻/占领任务
            if (purchasedCount > 0) {
                this.game.ui.showMessage(
                    `⚔️ ${player.name} 用战争债券紧急征募 ${purchasedCount} 个单位，向目标发起反攻！`,
                    'danger'
                );
                console.log(`  [贷款反攻] 处理${purchasedCount}个新招募单位，下达进攻/占领任务`);
                try {
                    await this.handleRemainingUnits(strategicContext);
                    // 第二次处理：确保第一次处理后还有剩余Movement的单位也被使用
                    await this.handleRemainingUnits(strategicContext);
                } catch (e) {
                    console.warn('处理新招募单位时出错', e);
                }
            }
            
            this._loanPlan = null;
        }

        // 【改进】检测敌军堆叠情况
        const enemyStackInfo = this.analyzeEnemyStacking();
        if (enemyStackInfo.hasHeavyStacking) {
            console.log(`  检测到敌军重度堆叠: ${enemyStackInfo.maxStackCount}单位/格，需要AOE单位`);
        }

        // 检测友军聚集情况（补给车价值评估）
        try {
            const myUnits = this.game.players[this.playerId].units;
            const friendlyStackStats = new Map();
            for (const u of myUnits) {
                const t = this.getUnitTile(u);
                if (!t) continue;
                const key = `${t.q},${t.r}`;
                friendlyStackStats.set(key, (friendlyStackStats.get(key) || 0) + 1);
            }
            let stackedTiles = 0, maxStack = 0;
            for (const count of friendlyStackStats.values()) {
                if (count > maxStack) maxStack = count;
                if (count >= 2) stackedTiles++;
            }
            if (maxStack >= 3 || stackedTiles >= 2) {
                console.log(`  检测到友军聚集: ${stackedTiles}个堆叠格, 最大${maxStack}单位/格 → 补给车价值提升`);
            }
        } catch (e) {}
        
        // 找可招募的城市/基地（排除被敌军占领的）
        let recruitCities = this.game.map.tiles.filter(t => {
            // 有敌军在格子上，无法招募
            if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
            // 基地用baseOwner判断，城市用owner判断
            if (t.isBase) {
                return t.baseOwner === this.playerId && (!t.units || t.units.length < 3);
            }
            if (t.isCity) {
                return t.owner === this.playerId && (!t.units || t.units.length < 3);
            }
            return false;
        });
        
        if (recruitCities.length === 0) {
            console.log('  无可用招募位置');
            return;
        }
        
        // 【修复】前线优先：贷款/进攻窗口逐波推进，先近后远
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (enemyBase) {
            let farThreshold = 20;
            if (this._loanAggressionTurns > 0) {
                // 贷款反攻：第一波只在前线核心区（≤4格）招募，后续迭代再扩展
                farThreshold = 4;
                console.log(`  [贷款反攻] 第一波仅在前线${farThreshold}格核心区招募`);
            }
            const frontCities = recruitCities.filter(city => {
                return Utils.hexDistance(city.q, city.r, enemyBase.q, enemyBase.r) <= farThreshold;
            });
            if (frontCities.length > 0) {
                recruitCities = frontCities;
            } else if (farThreshold < 20 && this._loanAggressionTurns > 0) {
                // 贷款反攻下连最近的核心城市都满员 → 扩大到8格，不回退全图
                const midCities = recruitCities.filter(city => {
                    return Utils.hexDistance(city.q, city.r, enemyBase.q, enemyBase.r) <= 8;
                });
                if (midCities.length > 0) {
                    recruitCities = midCities;
                    console.log(`  [贷款反攻] 核心区满员，扩大到${8}格（${midCities.length}城）`);
                } else {
                    // 所有≤8格的城市都满了，回到全图
                    recruitCities = this.game.map.tiles.filter(t => {
                        if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
                        if (t.isBase) return t.baseOwner === this.playerId && (!t.units || t.units.length < 3);
                        if (t.isCity) return t.owner === this.playerId && (!t.units || t.units.length < 3);
                        return false;
                    });
                    console.log(`  [贷款反攻] 前线${8}格全满，回退全图${recruitCities.length}城`);
                }
            }
            if (recruitCities.length === 0) return;
        }
        
        // 【改进】按威胁程度和前线距离排序，受威胁城市优先招募
        const enemies = this.game.players[1 - this.playerId].units;
        
        // 计算每个城市的威胁程度
        const cityThreatScores = new Map();
        for (const city of recruitCities) {
            let threatScore = 0;
            
            // 检查附近敌军
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                    if (dist <= enemy.stats.movement + 2) {
                        const w = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                        threatScore += 35 * w / Math.max(1, dist);
                    }
            }
            
            // 【增强】正在被占领的城市最高威胁
            if (city.capturingPlayer !== undefined && city.capturingPlayer !== this.playerId) {
                threatScore += 200;  // 减少捕捉惩罚，避免将所有城市视为末日
            }
            
            // 【新增】城市内有敌方单位（正在战斗）
            if (city.units && city.units.some(u => u.owner !== this.playerId)) {
                threatScore += 150;
            }
            
            // 【新增】城市无守军且附近有敌人
            const hasDefender = city.units && city.units.some(u => u.owner === this.playerId);
            if (!hasDefender && threatScore > 0) {
                threatScore += 100;  // 无守军城市额外加分
            }
            
            cityThreatScores.set(city, threatScore);
        }
        
        recruitCities.sort((a, b) => {
            // 基地排在最后（只用于招募空军）
            if (a.isBase && !b.isBase) return 1;
            if (!a.isBase && b.isBase) return -1;
            
            // 离战略目标最近的城市优先（部队出来就能投入战斗）
            const strategicTarget = strategicContext.target;
            if (strategicTarget) {
                const taTarget = Utils.hexDistance(a.q, a.r, strategicTarget.q, strategicTarget.r);
                const tbTarget = Utils.hexDistance(b.q, b.r, strategicTarget.q, strategicTarget.r);
                if (Math.abs(taTarget - tbTarget) > 1) return taTarget - tbTarget;
            }
            
            // 受威胁的城市优先
            const threatA = cityThreatScores.get(a) || 0;
            const threatB = cityThreatScores.get(b) || 0;
            if (threatA > 20 || threatB > 20) {
                return threatB - threatA;  // 威胁高的优先
            }
            
            // 其他情况按到敌方基地距离排序（近的优先，更靠近前线）
            if (enemyBase) {
                const distA = Utils.hexDistance(a.q, a.r, enemyBase.q, enemyBase.r);
                const distB = Utils.hexDistance(b.q, b.r, enemyBase.q, enemyBase.r);
                return distA - distB;
            }
            return 0;
        });
        
        // 计算前线中心（用于权重计算）
        const frontlineCenter = this.recruitmentAdvisor ? this.recruitmentAdvisor.calculateFrontlineCenter(this.influenceMap) : null;

        // 智能预算：根据人格预留天赋升级资金
        const persona = this.getPersona();
        let talentReserve = 0;
        if (persona) {
            const cheapestUpgrade = Math.min(
                ...Object.keys(CONFIG.TALENTS)
                    .map(tid => player.getTalentCost(tid))
                    .filter(c => c !== null)
            );
            if (cheapestUpgrade < Infinity) {
                // 预留比例 = saveRatio (0.5-0.7) + 0.3 基数，确保中后期收入充裕时也持续预留
                let reserveFactor = 0.35 + persona.saveRatio * 0.55;
                // 世界支持度修正：重声望人格低支持时多储蓄以投资演说/外交恢复
                const worldSup = player.worldSupport || 0;
                const worldBias = persona.worldEventBias || 0.4;
                if (worldBias >= 0.5 && worldSup < -20) {
                    reserveFactor *= 1.2; // 急迫需要天赋升级恢复声望
                } else if (worldBias < 0.35 && worldSup < -40) {
                    reserveFactor *= 0.7; // 好战人格不在乎声望，更少储蓄
                }
                talentReserve = Math.round(cheapestUpgrade * reserveFactor);
                console.log(`  预留天赋资金: $${talentReserve} (人格:${persona.name}, 最便宜升级:$${cheapestUpgrade})`);
            }
        }

        // 还贷期间紧缩开支：不留天赋金，削减昂贵兵种权重
        if (player.activeLoan && player.activeLoan.remainingTurns < CONFIG.LOAN.REPAY_PERIOD) {
            talentReserve = 0;
            priorities = Object.assign({}, priorities);
            if (priorities.BOMBER) priorities.BOMBER *= 0.4;
            if (priorities.HEAVY_TANK) priorities.HEAVY_TANK *= 0.5;
            if (priorities.FIGHTER) priorities.FIGHTER *= 0.6;
            console.log(`  [还贷中] 紧缩预算，不留天赋金，削减昂贵兵种权重`);
        }
        
        // 贷款进攻窗口：不留天赋金全力暴兵，但保持重型单位权重（它们是反击核心力量）
        if (this._loanAggressionTurns > 0) {
            talentReserve = 0;
            console.log(`  [贷款反攻] 不留天赋金全力暴兵(剩余${this._loanAggressionTurns}回合)，所有兵种权重正常`);
        }

        // 海战模式：预留海军天赋升级金（运输能力是核心）
        if (this.game && this.game.gameMode === 'naval') {
            const navyLvl = player.talents.navy || 0;
            if (navyLvl < 1) {
                const navyCost = player.getTalentCost('navy');
                if (navyCost) {
                    talentReserve = Math.max(talentReserve, Math.round(navyCost * 0.8));
                    console.log(`  [海战模式] ${persona.name} 海军Lv0→1 预留$${talentReserve}抢先解锁运输`);
                }
            } else if (navyLvl < 3) {
                // Lv1→2 / Lv2→3：适度预留
                const navyCost = player.getTalentCost('navy');
                if (navyCost) {
                    talentReserve = Math.max(talentReserve, Math.round(navyCost * 0.45));
                }
            }
        }

        // 海战模式：若无海军单位，强制购买至少1艘驱逐舰开辟制海权
        if (this.game && this.game.gameMode === 'naval') {
            // 【沿海目标检测】无可攻击的敌方/中立沿海城市时，跳过海军招募节省资源
            const enemyId = this.playerId === 0 ? 1 : 0;
            const hasCoastalTargets = (() => {
                const allTiles = this.game.map.tiles;
                for (const tile of allTiles) {
                    if (!tile.isCity) continue;
                    if (tile.owner !== enemyId && tile.owner !== null && tile.owner !== -1) continue;
                    // 检查2格内是否有水域
                    const nearby = this.game.map.getTilesInRange(tile.q, tile.r, 2);
                    if (nearby.some(t => t.terrain === 'water')) return true;
                }
                return false;
            })();
            if (!hasCoastalTargets) {
                console.log('  [海战模式] 无可攻击的敌方/中立沿海城市，跳过本回合海军招募');
            }
            if (hasCoastalTargets) {
            const myNaval = player.units.filter(u =>
                ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(u.type)
            );
            if (myNaval.length === 0) {
                const destroyerCost = player.getUnitCost('DESTROYER');
                if (player.money >= destroyerCost && player.money >= talentReserve + destroyerCost) {
                    const ports = recruitCities.filter(c => c.cityType === 'port' && (!c.units || c.units.length < 3));
                    if (ports.length > 0) {
                        console.log(`  [海战模式] 无海军！强制购置驱逐舰开辟制海权 ($${destroyerCost})`);
                        const port = ports[0];
                        const recruited = this.game.recruitUnit('DESTROYER', port);
                        if (recruited) {
                            player.money -= destroyerCost;
                            await this.delay(this.actionDelay);
                        }
                    } else {
                        console.log(`  [海战模式] 无可用港口招募驱逐舰（港口${recruitCities.filter(c=>c.cityType==='port').length}个，有空位${ports.length}个）`);
                    }
                }
            }

            // 每回合海军专属招募通道：预留 ~40% 资金买船，确保海军发展不被陆军挤占
            const navalBudget = Math.floor(player.money * 0.40);
            const navalTypes = ['BATTLESHIP', 'CARRIER', 'CRUISER', 'DESTROYER']; // 贵的优先
            const navalPorts = recruitCities.filter(c =>
                (c.cityType === 'port' || c.isBase) &&
                (!c.units || c.units.length < 3)
            );
            if (navalPorts.length > 0 && navalBudget >= player.getUnitCost('DESTROYER')) {
                let navalSpent = 0;
                for (const ntype of navalTypes) {
                    if (navalSpent >= navalBudget) break;
                    const ncost = player.getUnitCost(ntype);
                    if (player.money < ncost) continue;
                    // 找有空位的港口/基地
                    const availPort = navalPorts.find(c => !c.units || c.units.length < 3);
                    if (!availPort) break;
                    // 检查设施是否允许招募该海军类型
                    const allowed = availPort.cityType && CONFIG.CITY_CONFIG[availPort.cityType]
                        ? CONFIG.CITY_CONFIG[availPort.cityType].options
                        : (availPort.isBase ? CONFIG.CITY_CONFIG['base'].options : []);
                    if (!allowed.includes(ntype)) continue;
                    console.log(`  [海战] 海军通道招募 ${ntype}@(${availPort.q},${availPort.r}) $${ncost}`);
                    const recruited = this.game.recruitUnit(ntype, availPort);
                    if (recruited) {
                        navalSpent += ncost;
                        await this.delay(50);
                    }
                }
                if (navalSpent > 0) console.log(`  [海战] 海军通道花费 $${navalSpent} / 预算 $${navalBudget}`);
            }
            } // end hasCoastalTargets guard
        }

        // 【预招募腾空】将前线城市上的己方单位移出，腾出招募槽位
        // 这样新招募的单位可以立即部署在最前线，而不是被堵在后方
        await this.vacateFrontlineCitiesForRecruitment(recruitCities, enemies, strategicContext);

        // ====== 【紧急驻防招募】敌军步兵/突击队距城市≤3格 → 强制招募步兵原地驻守 ======
        // 在当前城市直接招募至少2个步兵，并禁止其本回合移动或攻击
        {
            const myCities = recruitCities.filter(t => t.owner === this.playerId && (!t.units || t.units.length < 3));
            for (const city of myCities) {
                if (player.money < player.getUnitCost('INFANTRY')) break;

                // 检查是否有敌方步兵/突击队在3格内
                let enemyInfantryNearby = false;
                for (const enemy of enemies) {
                    if (enemy.type !== 'INFANTRY' && enemy.type !== 'COMMANDO') continue;
                    const enemyTile = this.getUnitTile(enemy);
                    if (!enemyTile) continue;
                    const dist = Utils.hexDistance(city.q, city.r, enemyTile.q, enemyTile.r);
                    if (dist <= 3) { enemyInfantryNearby = true; break; }
                }
                if (!enemyInfantryNearby) continue;

                // 统计城中己方步兵数量（含突击队，因突击队也可占领）
                const infantryOnCity = city.units
                    ? city.units.filter(u => (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === this.playerId).length
                    : 0;
                const deficit = Math.min(2, 2 - infantryOnCity);
                if (deficit <= 0) continue;

                console.log(`  [紧急驻防] 城市(${city.q},${city.r})有敌步/特≤3格，城中${infantryOnCity}/2步兵，缺${deficit}，强制招募`);

                for (let i = 0; i < deficit; i++) {
                    if (player.money < player.getUnitCost('INFANTRY')) break;
                    if (city.units && city.units.length >= 3) break;

                    const preCount = city.units ? city.units.length : 0;
                    const recruited = this.game.recruitUnit('INFANTRY', city);
                    if (recruited && city.units && city.units.length > preCount) {
                        // 找到刚招募的步兵并禁止其本回合行动
                        const newUnit = city.units[city.units.length - 1];
                        if (newUnit && newUnit.type === 'INFANTRY' && newUnit.owner === this.playerId) {
                            newUnit.movementLeft = 0;
                            console.log(`    ✓ 步兵@(${city.q},${city.r})原地驻守(move=0)，本回合不移动不攻击`);
                        }
                    }
                    await this.delay(this.actionDelay);
                }
            }
        }

        // ====== 【独立驻防守城填充】仅对受敌军威胁的城市补充至2步兵 ======
        {
            const INF_COST = player.getUnitCost('INFANTRY');
            const allMyCities = this.game.map.tiles.filter(t =>
                (t.isCity || t.isBase) && t.owner === this.playerId
            );
            // 先计算每个城市的威胁程度
            const enemies = this.game.players[1 - this.playerId].units;
            const cityThreatMap = new Map();
            for (const city of allMyCities) {
                let minDist = Infinity;
                for (const enemy of enemies) {
                    const et = this.getUnitTile(enemy);
                    if (!et) continue;
                    const d = Utils.hexDistance(city.q, city.r, et.q, et.r);
                    if (d < minDist) minDist = d;
                }
                cityThreatMap.set(city, minDist);
            }
            // 按威胁距离排序：最近威胁的城市优先
            const threatenedFirst = [...allMyCities].sort((a, b) => (cityThreatMap.get(a) || 99) - (cityThreatMap.get(b) || 99));
            for (const city of threatenedFirst) {
                const minDist = cityThreatMap.get(city) || 99;
                // 仅对受威胁城市驻防：基地威胁距≤4，普通城市威胁距≤3
                const threatThreshold = city.isBase ? 4 : 3;
                if (minDist > threatThreshold) continue;
                if (player.money < INF_COST) break;
                // 腾空满员但无步兵的城市：移出一个非步兵单位
                if (city.units && city.units.length >= 3) {
                    const infHere = city.units.filter(u => u.owner === this.playerId && (u.type === 'INFANTRY' || u.type === 'COMMANDO')).length;
                    if (infHere >= 2) continue; // 已有足量驻守
                    const toMove = city.units.find(u => u.owner === this.playerId && u.movementLeft > 0 && u.type !== 'INFANTRY' && u.type !== 'COMMANDO');
                    if (toMove) {
                        const neighbors = this.game.map.getNeighborTiles(city.q, city.r)
                            .filter(n => this.game.map.isPassable(n, toMove) && (!n.units || n.units.length < 3) && !n.units?.some(u2 => u2.owner !== this.playerId));
                        if (neighbors.length > 0) {
                            await this.moveUnitToOnce(toMove, neighbors[0]);
                            await this.delay(this.actionDelay / 3);
                        }
                    }
                    if (city.units && city.units.length >= 3) continue; // 腾空失败，跳过
                }
                const infantryOnCity = city.units
                    ? city.units.filter(u => (u.type === 'INFANTRY' || u.type === 'COMMANDO') && u.owner === this.playerId).length
                    : 0;
                const deficit = 2 - infantryOnCity;
                if (deficit <= 0) continue;
                for (let i = 0; i < deficit; i++) {
                    if (player.money < INF_COST) break;
                    if (city.units && city.units.length >= 3) break;
                    const preCount = city.units ? city.units.length : 0;
                    const recruited = this.game.recruitUnit('INFANTRY', city);
                    if (recruited && city.units && city.units.length > preCount) {
                        const newUnit = city.units[city.units.length - 1];
                        if (newUnit && newUnit.type === 'INFANTRY' && newUnit.owner === this.playerId) {
                            newUnit.movementLeft = 0;
                            console.log(`  [驻防守城] 步兵@(${city.q},${city.r}) 驻守(move=0)，缺${deficit}`);
                        }
                    }
                    await this.delay(this.actionDelay / 2);
                }
            }
        }

        // 执行招募（按成本升序：便宜的先买，避免贵的买完break跳过便宜的）
        const executeRecruitPass = async (plan) => {
            plan.sort((a, b) => a.cost - b.cost);
            let recruitedAny = false;
            let recruitedThisPass = 0;
            // 每轮最多招3个单位就返回，留给外层迭代做派遣→再招（逐波推进）
            const maxPerPass = 3;
            for (const rec of plan) {
                if (player.money < rec.cost) break;
                if (rec.city.units && rec.city.units.length >= 3) continue;
                console.log(`→ 招募 ${CONFIG.UNIT_TYPES[rec.unitType].name} 于 (${rec.city.q},${rec.city.r}) [${rec.reason}]`);
                const recruited = this.game.recruitUnit(rec.unitType, rec.city);
                if (!recruited) {
                    const city = rec.city;
                    const cu = city.units ? city.units.length : 0;
                    const ownerMatch = city.isBase ? (city.baseOwner === this.playerId) : (city.owner === this.playerId);
                    const allowed = city.cityType && CONFIG.CITY_CONFIG[city.cityType] ? CONFIG.CITY_CONFIG[city.cityType].options.join(',') : '?';
                    console.warn(`  招募失败: ${rec.unitType}@(${city.q},${city.r}) 城类型=${city.cityType||'?'} 已驻${cu}/3 归属=${ownerMatch} 允许=${allowed} 金钱=$${player.money}/${rec.cost}`, rec.reason);
                    break;
                }
                // 驻守单位：锁定原地，禁止移动（防被handleRemainingUnits调走）
                if (rec.garrison && rec.city.units && rec.city.units.length > 0) {
                    const newest = rec.city.units[rec.city.units.length - 1];
                    if (newest && newest.owner === this.playerId && (newest.type === 'INFANTRY' || newest.type === 'COMMANDO')) {
                        newest.movementLeft = 0;
                    }
                }
                recruitedAny = true;
                recruitedThisPass++;
                await this.delay(this.actionDelay);
                if (recruitedThisPass >= maxPerPass) break; // 贷款期分批，给派遣留机会
            }
            return recruitedAny;
        };

        // 跳过批量招募计划，全程使用迭代招募（招→派→招逐波推进）
        // calculateRecruitPlan 一次性生成大量单位会有"瞬移"观感，迭代更自然
        console.log('  [招募] 使用逐波招募（每轮≤3单位，招募后立即派遣）');
        
        // 迭代招募：前线部队移走后城市腾出空间 → 继续招募 → 再移动 → 循环
        // 解决"前线城满员后只能去后方招兵"的问题
        let iterationCount = 0;
        // ====== 逐波推进招募：前线招募 → 调度 → 再在前线招募 ======
        // 贷款反攻模式下使用渐进距离带：先近后远，逐波扩展
        const isLoanWave = this._loanAggressionTurns > 0;
        // 距离带：[起始距离, 扩展距离, ...]，每波用一个新的距离带
        const distanceBands = isLoanWave ? [4, 6, 8, 12, 20] : [20];
        let bandIndex = 0;
        
        while (player.money > 150 && iterationCount < 8) {
            iterationCount++;
            // 重新收集有空间的可用城市
            let iterCities = this.game.map.tiles.filter(t => {
                if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
                if (t.isBase) return t.baseOwner === this.playerId && (!t.units || t.units.length < 3);
                if (t.isCity) return t.owner === this.playerId && (!t.units || t.units.length < 3);
                return false;
            });
            if (iterCities.length === 0) break;
            
            // 逐波扩展距离带：每波使用当前band的距离上限
            if (enemyBase) {
                const currentBandMax = bandIndex < distanceBands.length ? distanceBands[bandIndex] : 20;
                let bandFiltered = iterCities.filter(c => Utils.hexDistance(c.q, c.r, enemyBase.q, enemyBase.r) <= currentBandMax);
                if (bandFiltered.length > 0) {
                    iterCities = bandFiltered;
                }
                // 如果当前距离带无可用城市且band未用尽 → 跳过本带直接到下一个
                if (iterCities.length === 0 && bandIndex + 1 < distanceBands.length) {
                    bandIndex++;
                    const nextBand = distanceBands[bandIndex] || 20;
                    let nextFiltered = this.game.map.tiles.filter(t => {
                        if (t.units && t.units.length > 0 && t.units[0].owner !== this.playerId) return false;
                        if (t.isBase) return t.baseOwner === this.playerId && (!t.units || t.units.length < 3);
                        if (t.isCity) return t.owner === this.playerId && (!t.units || t.units.length < 3);
                        return false;
                    }).filter(c => Utils.hexDistance(c.q, c.r, enemyBase.q, enemyBase.r) <= nextBand);
                    if (nextFiltered.length > 0) {
                        iterCities = nextFiltered;
                        if (isLoanWave) console.log(`  [逐波#${iterationCount}] 前线${distanceBands[bandIndex-1]}格满员，扩展到${nextBand}格(${iterCities.length}城)`);
                    }
                    bandIndex++;
                }
            }
            if (iterCities.length === 0) break;
            
            // 重新计算威胁分并排序
            const iterThreatScores = new Map();
            for (const city of iterCities) {
                let ts = 0;
                for (const enemy of enemies) {
                    const et = this.getUnitTile(enemy);
                    if (!et) continue;
                    const d = Utils.hexDistance(city.q, city.r, et.q, et.r);
                    if (d <= 4) ts += 35 / Math.max(1, d);
                }
                iterThreatScores.set(city, ts);
            }
            iterCities.sort((a, b) => {
                if (a.isBase && !b.isBase) return 1;
                if (!a.isBase && b.isBase) return -1;
                const ta = iterThreatScores.get(a) || 0;
                const tb = iterThreatScores.get(b) || 0;
                if (ta > 20 || tb > 20) return tb - ta;
                if (enemyBase) {
                    return Utils.hexDistance(a.q, a.r, enemyBase.q, enemyBase.r) - Utils.hexDistance(b.q, b.r, enemyBase.q, enemyBase.r);
                }
                return 0;
            });
            
            const iterPlan = this.calculateRecruitPlan(player, priorities, iterCities, strategicContext, enemyStackInfo, iterThreatScores, frontlineCenter, talentReserve);
            if (iterPlan.length === 0) {
                // 当前距离带无招募产出，尝试下一带
                if (bandIndex + 1 < distanceBands.length) {
                    bandIndex++;
                    continue;
                }
                break;
            }
            
            const recruitedAny = await executeRecruitPass(iterPlan);
            if (!recruitedAny) {
                if (bandIndex + 1 < distanceBands.length) {
                    bandIndex++;
                    continue;
                }
                break;
            }
            
            // 移动新招募单位以腾出空间 → 下一波前线城市又有空位
            try {
                console.log(`  → [逐波#${iterationCount}] 调度新单位释放前线城市空间`);
                await this.handleRemainingUnits(strategicContext);
            } catch (e) {
                console.warn('逐波招募处理单位出错', e);
            }
            
            // 每成功一波后推进到下一距离带（前线推进后更多城市变"前沿"）
            if (bandIndex + 1 < distanceBands.length) {
                bandIndex++;
                if (isLoanWave) console.log(`  [逐波] 进入下一距离带 ≤${distanceBands[bandIndex]}格`);
            }
        }
        
        if (iterationCount > 0) {
            console.log(`  [迭代招募] 完成${iterationCount}轮招募→移动→再招募循环`);
        }
    }
    
    /**
     * 【新增】分析敌军堆叠情况
     */
    analyzeEnemyStacking() {
        const enemies = this.game.players[1 - this.playerId].units;
        const stackCounts = new Map();  // key: "q,r", value: count
        
        for (const enemy of enemies) {
            const tile = this.getUnitTile(enemy);
            if (!tile) continue;
            const key = `${tile.q},${tile.r}`;
            stackCounts.set(key, (stackCounts.get(key) || 0) + 1);
        }
        
        let maxStackCount = 0;
        let totalStackedTiles = 0;  // 有2个以上单位的格子数
        let totalStackedUnits = 0;  // 堆叠格子中的总单位数
        
        for (const [key, count] of stackCounts) {
            if (count > maxStackCount) maxStackCount = count;
            if (count >= 2) {
                totalStackedTiles++;
                totalStackedUnits += count;
            }
        }
        
        return {
            maxStackCount,
            totalStackedTiles,
            totalStackedUnits,
            hasHeavyStacking: maxStackCount >= 3 || totalStackedTiles >= 2,
            hasMediumStacking: maxStackCount >= 2 || totalStackedTiles >= 1
        };
    }
    
    /**
     * 计算招募计划 - 根据当前兵种组成平衡招募
     * 【改进】后期金钱充裕时大量招募
     */
    calculateRecruitPlan(player, priorities, cities, strategicContext, enemyStackInfo = null, cityThreatScores = null, frontlineCenter = null, talentReserve = 0) {
        const plan = [];
        let remainingGold = player.money - talentReserve; // 扣除预留天赋升级金
        
        // 单位成本（使用玩家天赋调整后的费用）
        const getUnitCost = (type) => player.getUnitCost(type);
        
        // 统计当前兵种数量
        const currentUnits = {};
        const myUnits = this.game.players[this.playerId].units;
        const allUnitTypes = Object.keys(CONFIG.UNIT_TYPES);
        for (const type of allUnitTypes) {
            currentUnits[type] = myUnits.filter(u => u.type === type).length;
        }
        // ===== 【驻守不计入上限】驻守步兵不计入上限：扣除已有驻守数 + 按缺口上浮上限 =====
        let garrisonInfantryCount = 0;
        let garrisonInfantryDeficit = 0;
        try {
            const myCities = this.game.map.tiles.filter(t =>
                (t.isCity || t.isBase) && t.owner === this.playerId
            );
            for (const city of myCities) {
                const infantryOnCity = city.units
                    ? city.units.filter(u => u.type === 'INFANTRY' && u.owner === this.playerId).length
                    : 0;
                garrisonInfantryCount += Math.min(infantryOnCity, 2);
                if (infantryOnCity < 2) garrisonInfantryDeficit += (2 - infantryOnCity);
            }
        } catch (e) {}
        // 已有驻守从计数中扣除（不计入上限） + 缺口上浮上限
        // 注：不再从计数中扣除驻守步兵，直接用总步兵数硬顶15（驻守招募由独立通道处理，不计入此上限）
        const totalUnits = myUnits.length;
        const turnNumber = this.game.turnNumber || this.game.turn || 0;
        const isMidLateGame = turnNumber >= 6;
        
        // 找到基地（用于招募空军）
        const myBase = cities.find(c => c.isBase);
        // 找到前线城市（非基地），如果为空则使用所有城市
        let frontlineCities = cities.filter(c => !c.isBase);
        if (frontlineCities.length === 0) frontlineCities = cities;

        // ========== 计算每个城市的招募权重（先算权重，再按权重招募） ==========
        const cityWeights = new Map();
        for (const city of cities) {
            const threat = cityThreatScores && cityThreatScores.has(city) ? cityThreatScores.get(city) : 0;
            const w = this.getRecruitmentWeight(city, strategicContext, frontlineCenter, threat, strategicContext.target);
            cityWeights.set(city, w);
        }

        // 按权重降序排列（所有权重有效的城市，不排除低权重城市）
        const weightedCities = [...cities]
            .sort((a, b) => (cityWeights.get(b) || 0) - (cityWeights.get(a) || 0));
        // 首选：非满员的高权重城市；回退：任何非满员城市
        const recruitCandidateCities = weightedCities.filter(c => !c.units || c.units.length < 3);
        if (recruitCandidateCities.length === 0) {
            // 所有城市都满员 → 尝试找将军或输出诊断
            console.log(`  [招募] 所有${cities.length}个城市已满员(3单位/城)，无法招募`);
        }
        
        // 统一经济分层
        const ECONOMY = {
            POOR: remainingGold < 300,
            OK: remainingGold >= 300 && remainingGold < 600,
            RICH: remainingGold >= 600 && remainingGold < 1000,
            VERY_RICH: remainingGold >= 1000
        };
        const hasEconomyAdvantage = strategicContext.context && strategicContext.context.economyAdvantage;
        
        // 根据经济情况调整最大单位数（更宽松的上限）
        // 【改进】劣势方/防守方放宽上限，避免摆烂
        const isLosingForCap = strategicContext.mode === 'DEFEND' || (strategicContext.context && strategicContext.context.economyDisadvantage);
        const isLoanAggression = this._loanAggressionTurns > 0;  // 贷款反攻窗口
        const getMaxCount = (unitType) => {
            let base;
            switch (unitType) {
                case 'INFANTRY': base = 15; break;
                case 'TANK': base = 12; break;
                case 'HEAVY_TANK': base = 8; break;
                case 'FIGHTER': base = 6; break;
                case 'BOMBER': base = 6; break;
                case 'ARTILLERY': base = 12; break;
                case 'LIGHT_ARTILLERY': base = 8; break;
                case 'HOWITZER': base = 6; break;
                case 'COMMANDO': base = isMidLateGame ? 14 : 8; break;
                case 'SUPPLY_TRUCK': base = 8; break; // 补给车后期可多招
                default: base = 6;
            }
            if (isLosingForCap) base += 3;       // 劣势方大幅放宽
            else if (ECONOMY.VERY_RICH) base += 4;
            else if (ECONOMY.RICH) base += 2;
            else if (ECONOMY.OK) base += 1;
            if (isLoanAggression) base += 6;     // 贷款反攻窗口：大幅放宽上限，全力暴兵
            return base;
        };
        
        // ========== 【改进】针对敌军堆叠：优先重坦和坦克，而非轰炸机 ==========
        // 辅助：找能招募指定类型且非满员的城市（设施校验）
        const canRecruitAt = (cityList, unitType) => cityList.find(c => {
            if (c.units && c.units.length >= 3) return false;
            // 世界事件禁运
            if (player._recruitBlockList && player._recruitBlockTurns > 0 && player._recruitBlockList.includes(unitType)) return false;
            if (c.isBase) return true;
            return c.cityType && CONFIG.CITY_CONFIG[c.cityType] && CONFIG.CITY_CONFIG[c.cityType].options.includes(unitType);
        });
        const findNonFullCity = (cityList) => cityList.find(c => !c.units || c.units.length < 3);
        
        if (enemyStackInfo && enemyStackInfo.hasHeavyStacking) {
            // 重度堆叠：优先重坦克扛线，同时补充AOE单位（榴弹炮/轰炸机同级），再补坦克
            const htCity = canRecruitAt(frontlineCities, 'HEAVY_TANK') || canRecruitAt(cities, 'HEAVY_TANK');
            if (remainingGold >= getUnitCost('HEAVY_TANK') && currentUnits.HEAVY_TANK < getMaxCount('HEAVY_TANK') && htCity) {
                plan.push({
                    unitType: 'HEAVY_TANK',
                    city: htCity,
                    cost: getUnitCost('HEAVY_TANK'),
                    reason: `对抗敌军堆叠(${enemyStackInfo.maxStackCount}单位/格)`
                });
                remainingGold -= getUnitCost('HEAVY_TANK');
            }
            // AOE清场：榴弹炮(6格溅射)与轰炸机(同格溅射)同级，视可招募城市而定
            let aoeRecruited = false;
            const howCityForStack = canRecruitAt(frontlineCities, 'HOWITZER') || canRecruitAt(cities, 'HOWITZER');
            const bomberBaseForStack = myBase && (!myBase.units || myBase.units.length < 3);
            // 榴弹炮优先（6格溅射 > 同格溅射，且不限于基地招募）
            if (!aoeRecruited && remainingGold >= getUnitCost('HOWITZER') && currentUnits.HOWITZER < getMaxCount('HOWITZER') && howCityForStack) {
                plan.push({
                    unitType: 'HOWITZER',
                    city: howCityForStack,
                    cost: getUnitCost('HOWITZER'),
                    reason: `榴弹6格溅射清场堆叠敌军`
                });
                remainingGold -= getUnitCost('HOWITZER');
                aoeRecruited = true;
            }
            // 轰炸机作为备选AOE（如果榴弹炮不可用或金够再来一架）
            if (remainingGold >= getUnitCost('BOMBER') && currentUnits.BOMBER < getMaxCount('BOMBER') && bomberBaseForStack) {
                plan.push({
                    unitType: 'BOMBER',
                    city: myBase,
                    cost: getUnitCost('BOMBER'),
                    reason: `AOE打击堆叠敌军`
                });
                remainingGold -= getUnitCost('BOMBER');
            }
            // 然后补充常规坦克作为辅助（找能招坦克的城：工业或基地）
            const tankCity = canRecruitAt(frontlineCities, 'TANK') || canRecruitAt(cities, 'TANK');
            if (remainingGold >= getUnitCost('TANK') && currentUnits.TANK < getMaxCount('TANK') && tankCity) {
                plan.push({
                    unitType: 'TANK',
                    city: tankCity,
                    cost: getUnitCost('TANK'),
                    reason: `对抗敌军堆叠`
                });
                remainingGold -= getUnitCost('TANK');
            }
        } else if (enemyStackInfo && enemyStackInfo.hasMediumStacking) {
            // 中度堆叠：优先招募重坦或坦克，有余钱补榴弹炮AOE
            const htCity2 = canRecruitAt(frontlineCities, 'HEAVY_TANK') || canRecruitAt(cities, 'HEAVY_TANK');
            if (remainingGold >= getUnitCost('HEAVY_TANK') && currentUnits.HEAVY_TANK < getMaxCount('HEAVY_TANK') && htCity2) {
                plan.push({
                    unitType: 'HEAVY_TANK',
                    city: htCity2,
                    cost: getUnitCost('HEAVY_TANK'),
                    reason: `应对敌军堆叠`
                });
                remainingGold -= getUnitCost('HEAVY_TANK');
            }
            const howCityMed = canRecruitAt(frontlineCities, 'HOWITZER') || canRecruitAt(cities, 'HOWITZER');
            if (remainingGold >= getUnitCost('HOWITZER') && currentUnits.HOWITZER < getMaxCount('HOWITZER') && howCityMed) {
                plan.push({
                    unitType: 'HOWITZER',
                    city: howCityMed,
                    cost: getUnitCost('HOWITZER'),
                    reason: `榴弹溅射清除中度堆叠`
                });
                remainingGold -= getUnitCost('HOWITZER');
            }
        }
        
        // ========== 【改进】防守模式不要一味招募火炮 ==========
        const isDefending = strategicContext.mode === 'DEFEND';
        
        // 计算每种兵种的缺口（目标比例 - 当前比例）
        const gaps = {};

        // 态势分析：用于智能调节招募
        const enemyUnits = this.game.players[1 - this.playerId].units;
        const enemyCounts = {};
        for (const t of Object.keys(CONFIG.UNIT_TYPES)) {
            enemyCounts[t] = enemyUnits.filter(u => u.type === t).length;
        }
        const hasAirport = cities.some(c => c.cityType === 'airport' || c.isBase);
        const hasIndustrial = cities.some(c => c.cityType === 'industrial' || c.isBase);
        const isLosing = strategicContext.mode === 'DEFEND' || (strategicContext.context && strategicContext.context.economyDisadvantage);
        const isWinning = (strategicContext.context && strategicContext.context.economyAdvantage) || strategicContext.mode === 'PRESSURE';

        for (const [type, priority] of Object.entries(priorities)) {
            let targetRatio = priority;

            // ===== 局势智能调节（优先于人格偏好） =====

            // 步兵永远有保底需求
            if (type === 'INFANTRY') targetRatio *= 1.3;
            if (type === 'BOMBER') targetRatio *= 1.2;
            if (type === 'TANK') targetRatio *= 1.1;
            if (type === 'HEAVY_TANK') targetRatio *= 1.3;

            // 海战模式：海军权重全面超越陆军，压制陆地兵种需求
            if (this.game && this.game.gameMode === 'naval') {
                if (type === 'DESTROYER') targetRatio *= 2.0;
                if (type === 'CRUISER') targetRatio *= 2.0;
                if (type === 'BATTLESHIP') targetRatio *= 2.2;
                if (type === 'CARRIER') targetRatio *= 2.0;
                // 陆地兵种在群岛地图上用途有限，大幅压制
                if (type === 'INFANTRY') targetRatio *= 0.4;
                if (type === 'TANK') targetRatio *= 0.35;
                if (type === 'HEAVY_TANK') targetRatio *= 0.35;
                if (type === 'SUPPLY_TRUCK') targetRatio *= 0.3;
                if (type === 'ARTILLERY') targetRatio *= 0.5;
                if (type === 'LIGHT_ARTILLERY') targetRatio *= 0.5;
                if (type === 'HOWITZER') targetRatio *= 0.55;
            }

            // 劣势方：强制提升步兵/火炮比重，确保有防守兵力
            if (isLosing) {
                if (type === 'INFANTRY') targetRatio *= 1.5;
                if (type === 'ARTILLERY') targetRatio *= 1.3;
                if (type === 'LIGHT_ARTILLERY') targetRatio *= 1.1;
                if (type === 'HOWITZER') targetRatio *= 1.2;
                if (type === 'HEAVY_TANK') targetRatio *= 1.2;
                if (type === 'SUPPLY_TRUCK') targetRatio *= 1.0;
                if (type === 'DESTROYER') targetRatio *= (this.game && this.game.gameMode === 'naval') ? 2.0 : 1.3;
                if (type === 'CRUISER') targetRatio *= (this.game && this.game.gameMode === 'naval') ? 1.8 : 1.0;
            }

            // 优势方：可以投资昂贵单位
            if (isWinning) {
                if (type === 'BOMBER') targetRatio *= 1.2;
                if (type === 'HEAVY_TANK') targetRatio *= 1.1;
                if (type === 'HOWITZER') targetRatio *= 1.15;
                if (type === 'SUPPLY_TRUCK') targetRatio *= 1.5;
                if (type === 'BATTLESHIP') targetRatio *= (this.game && this.game.gameMode === 'naval') ? 2.5 : 1.5;
                if (type === 'CARRIER') targetRatio *= (this.game && this.game.gameMode === 'naval') ? 2.2 : 1.4;
                if ((this.game && this.game.gameMode === 'naval') && type === 'DESTROYER') targetRatio *= 1.5;
                if ((this.game && this.game.gameMode === 'naval') && type === 'CRUISER') targetRatio *= 1.5;
            }

            // 防守时调整
            if (isDefending) {
                if (type === 'ARTILLERY') targetRatio *= 1.2;
                if (type === 'HOWITZER') targetRatio *= 1.3;
                if (type === 'INFANTRY') targetRatio *= 1.15;
                if (type === 'TANK') targetRatio *= 1.0;
                if (type === 'HEAVY_TANK') targetRatio *= 1.1;
                if (type === 'SUPPLY_TRUCK') targetRatio *= 1.0; // 防守被动，补给车续航不如进攻时必要
            }

            // ===== 反制招募：根据敌方兵种调整 =====
            // 敌方多坦克 → 我方需要反坦克炮 / 重坦 / 榴弹炮
            if (enemyCounts.TANK + enemyCounts.HEAVY_TANK >= 3) {
                if (type === 'ARTILLERY') targetRatio *= 1.4;     // 反坦克炮克制坦克
                if (type === 'HOWITZER') targetRatio *= 1.25;    // 榴弹炮溅射对装甲集群有效
                if (type === 'HEAVY_TANK') targetRatio *= 1.2;    // 重坦对位
            }
            // 敌方多空军 → 我方需要战斗机拦截
            if (enemyCounts.FIGHTER + enemyCounts.BOMBER >= 2) {
                if (type === 'FIGHTER') targetRatio *= 1.8;
                if (type === 'ARTILLERY') targetRatio *= 0.7;     // 火炮怕空军，少招
                if (type === 'HOWITZER') targetRatio *= 0.6;      // 榴弹炮也极怕空军，更脆
            }
            // 敌方多火炮 → 我方需要步兵/坦克冲锋
            if (enemyCounts.ARTILLERY + enemyCounts.LIGHT_ARTILLERY + enemyCounts.HOWITZER >= 3) {
                if (type === 'TANK') targetRatio *= 1.5;
                if (type === 'HEAVY_TANK') targetRatio *= 1.3;
                if (type === 'INFANTRY') targetRatio *= 1.3;
                if (type === 'FIGHTER') targetRatio *= 1.4;
            }
            // 敌军人海（大量步兵）→ 需要坦克碾压 + 轰炸机AOE + 榴弹炮溅射
            if (enemyCounts.INFANTRY >= 5) {
                if (type === 'TANK') targetRatio *= 1.5;
                if (type === 'BOMBER') targetRatio *= 1.5;
                if (type === 'HOWITZER') targetRatio *= 1.4;      // 6格溅射对人海极有效
                if (type === 'HEAVY_TANK') targetRatio *= 1.2;
            }
            // 敌方轰炸机多 → 急需战斗机 + 分散站位
            if (enemyCounts.BOMBER >= 2) {
                if (type === 'FIGHTER') targetRatio *= 2.0;
                if (type === 'ARTILLERY') targetRatio *= 0.5;     // 极怕轰炸机
                if (type === 'LIGHT_ARTILLERY') targetRatio *= 0.5;
                if (type === 'HOWITZER') targetRatio *= 0.5;      // 榴弹炮同样脆弱
            }

            // ===== 可用城市类型限制 =====
            // 没有机场/基地时，空军招募受限（只能从基地招）
            if (!hasAirport && (type === 'FIGHTER' || type === 'BOMBER')) {
                targetRatio *= 0.3;  // 大幅降低偏重，只有基地能招
            }
            // 没有工业/基地时，坦克招募受限
            if (!hasIndustrial && (type === 'TANK' || type === 'HEAVY_TANK')) {
                targetRatio *= 0.4;
            }

            // ===== 天赋加成（有天赋才提升） =====
            if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(type)) {
                const armorLvl = player.talents.armor || 0;
                if (armorLvl >= 1) targetRatio *= (1 + armorLvl * 0.15);
            }
            if (['ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER'].includes(type)) {
                const artyLvl = player.talents.artillery || 0;
                if (artyLvl >= 1) targetRatio *= (1 + artyLvl * 0.12);
            }
            if (['FIGHTER', 'BOMBER'].includes(type)) {
                const airLvl = player.talents.aviation || 0;
                if (airLvl >= 1) targetRatio *= (1 + airLvl * 0.15);
            }
            if (type === 'INFANTRY' || type === 'COMMANDO') {
                const infLvl = player.talents.infantry || 0;
                if (infLvl >= 1) targetRatio *= (1 + infLvl * 0.10);
            }

            // ===== 人格偏好（局势调节后叠加，但设上限） =====
            const persona2 = this.getPersona();
            if (persona2 && persona2.recruitBias && persona2.recruitBias[type]) {
                const rawBias = persona2.recruitBias[type];
                // 局势不利时，抑制人格偏好（不能固执于不合适的兵种）
                let appliedBias = rawBias;
                if (isLosing && rawBias > 1.5 && type !== 'INFANTRY') {
                    appliedBias = 1 + (rawBias - 1) * 0.4; // 劣势时削弱非步兵的人格偏好
                }
                // 没有对应招募设施时削弱偏好
                if (!hasAirport && (type === 'FIGHTER' || type === 'BOMBER') && rawBias > 1.0) {
                    appliedBias = Math.min(rawBias, 1.2);
                }
                if (!hasIndustrial && (type === 'TANK' || type === 'HEAVY_TANK') && rawBias > 1.0) {
                    appliedBias = Math.min(rawBias, 1.2);
                }
                targetRatio *= appliedBias;
            }

            // ===== 【强制驻防加成】计算城市步兵驻防缺口，按需招募 =====
            if (type === 'INFANTRY') {
                let garrisonDeficit = 0;
                try {
                    const myCities = this.game.map.tiles.filter(t =>
                        (t.isCity || t.isBase) && t.owner === this.playerId
                    );
                    for (const city of myCities) {
                        const infantryOnCity = city.units
                            ? city.units.filter(u => u.type === 'INFANTRY' && u.owner === this.playerId).length
                            : 0;
                        if (infantryOnCity < 2) {
                            garrisonDeficit += (2 - infantryOnCity);
                        }
                    }
                } catch (e) {}
                if (garrisonDeficit > 0) {
                    const garrisonBoost = Math.min(3.0, 1.0 + garrisonDeficit * 0.4);
                    targetRatio *= garrisonBoost;
                }
            }

            const currentRatio = totalUnits > 0 ? currentUnits[type] / totalUnits : 0;
            gaps[type] = targetRatio - currentRatio;
        }

        // ===== 特种兵缺口修正 =====
        // 中后期金钱充裕时提升特种兵权重（隐匿暗杀+突袭占城）
        const enemyFragileCount = enemyCounts.ARTILLERY + enemyCounts.LIGHT_ARTILLERY + enemyCounts.BOMBER + enemyCounts.FIGHTER;
        // 确保 gaps 中存在 COMMANDO 条目
        if (gaps.COMMANDO === undefined) {
            const commandoRatio = currentUnits.COMMANDO ? currentUnits.COMMANDO / Math.max(1, totalUnits) : 0;
            gaps.COMMANDO = 0.08 - commandoRatio; // 默认 8% 目标比例
        }
        // 确保 gaps 中存在 SUPPLY_TRUCK 条目
        if (gaps.SUPPLY_TRUCK === undefined) {
            const truckRatio = currentUnits.SUPPLY_TRUCK ? currentUnits.SUPPLY_TRUCK / Math.max(1, totalUnits) : 0;
            gaps.SUPPLY_TRUCK = 0.20 - truckRatio; // 默认 20% 目标比例
        }
        // 中后期金钱充裕 → 大量取代步兵生态位
        if (isMidLateGame && (ECONOMY.RICH || ECONOMY.VERY_RICH)) {
            // 步兵天赋等级越高，特种兵越强（共享天赋树）
            const infLvl = player.talents.infantry || 0;
            const commandoBoost = 0.12 + infLvl * 0.06; // Lv0: +12%, Lv1: +18%, Lv2: +24%, Lv3: +30%
            gaps.COMMANDO += commandoBoost;
            if (gaps.INFANTRY !== undefined && gaps.INFANTRY > 0) {
                gaps.INFANTRY = Math.max(0, gaps.INFANTRY - 0.15 - infLvl * 0.05); // 天赋越高越不需要步兵
            }
        }
        // 中期交战期（4-8回合）：特种兵能力显著优于步兵
        if (turnNumber >= 4 && turnNumber <= 10 && !isLosing) {
            gaps.COMMANDO += 0.08;
        }
        // 贷款反攻窗口：特种兵是突袭主力，大幅提升权重
        if (isLoanAggression) {
            gaps.COMMANDO += 0.20; // 贷款暴兵期间特种兵权重猛增
            if (gaps.INFANTRY !== undefined && gaps.INFANTRY > 0) {
                gaps.INFANTRY = Math.max(0, gaps.INFANTRY - 0.15); // 进一步压制步兵
            }
        }
        // 人格权重：指挥官对特种兵的偏好程度
        const personaCfg = this.getPersona();
        const commandoWt = personaCfg ? (personaCfg.commandoWeight || 1.0) : 1.0;
        if (commandoWt !== 1.0 && gaps.COMMANDO !== undefined) {
            gaps.COMMANDO *= commandoWt;
        }
        // 敌方坦克多 → 特种兵隐匿16攻可重创坦克（20血），值得出
        if (enemyCounts.TANK + enemyCounts.HEAVY_TANK >= 3 && isMidLateGame) {
            gaps.COMMANDO += 0.06;
        }
        // 劣势不降权：隐匿暗杀高价值单位是翻盘关键
        // 贷款反攻窗口：特种兵是突袭主力，大幅提升权重
        if (isLoanAggression) {
            gaps.COMMANDO += 0.20; // 贷款暴兵期间特种兵权重猛增
            if (gaps.INFANTRY !== undefined && gaps.INFANTRY > 0) {
                gaps.INFANTRY = Math.max(0, gaps.INFANTRY - 0.15); // 进一步压制步兵
            }
        }

        // ===== 友军聚集/堆叠检测：提升补给车优先级 =====
        // 补给车的范围回血在友军聚集时价值极高
        if (gaps.SUPPLY_TRUCK !== undefined) {
            const friendlyStackStats = new Map();
            for (const u of myUnits) {
                const t = this.getUnitTile(u);
                if (!t) continue;
                const key = `${t.q},${t.r}`;
                friendlyStackStats.set(key, (friendlyStackStats.get(key) || 0) + 1);
            }
            let stackedTiles = 0;
            let maxFriendlyStack = 0;
            for (const count of friendlyStackStats.values()) {
                if (count > maxFriendlyStack) maxFriendlyStack = count;
                if (count >= 2) stackedTiles++;
            }
            // 友军聚集越多，补给车价值越高
            if (maxFriendlyStack >= 3 || stackedTiles >= 2) {
                const stackBoost = 0.15 + stackedTiles * 0.05 + (maxFriendlyStack >= 3 ? 0.10 : 0);
                gaps.SUPPLY_TRUCK += Math.min(stackBoost, 0.35);
                console.log(`  [补给车] 检测到友军聚集(${stackedTiles}个堆叠格, 最大${maxFriendlyStack}单位/格)，补给车缺口 +${Math.min(stackBoost, 0.35).toFixed(2)} → ${gaps.SUPPLY_TRUCK.toFixed(3)}`);
            }
        }

        // 按缺口大小排序，优先补充缺口最大的兵种
        let sortedTypes = Object.keys(gaps).sort((a, b) => gaps[b] - gaps[a]);
        
        // 防守时火炮不能排在前面（除非真的缺）
        if (isDefending && currentUnits.ARTILLERY >= 2) {
            sortedTypes = sortedTypes.filter(t => t !== 'ARTILLERY');
            sortedTypes.push('ARTILLERY');
        }
        
        // 检查是否急需步兵（占领需求）
        const needsInfantry = this.checkInfantryNeed(strategicContext);
        if (needsInfantry && remainingGold >= getUnitCost('INFANTRY')) {
            // 步兵优先在前线城市招募（找非满员城——所有城都能招步兵）
            const infCity = findNonFullCity(frontlineCities) || findNonFullCity(cities);
            if (infCity) {
                plan.push({
                    unitType: 'INFANTRY',
                    city: infCity,
                    cost: getUnitCost('INFANTRY'),
                    reason: '占领需求'
                });
                remainingGold -= getUnitCost('INFANTRY');
            }
        }
        
        // 按缺口招募其他单位，确保多样性
        // recruitedTypes 仅用于内部统计，不预填plan中已有的类型（预填会造成round1全阻塞）
        const recruitedTypes = new Set();
        
        // 【改进】多轮招募 - 只要还有钱和城市空位就继续招募
        let recruitRound = 0;
        let consecutiveEmpty = 0;
        const maxRounds = ECONOMY.VERY_RICH ? 20 : (ECONOMY.RICH ? 14 : (ECONOMY.OK ? 8 : 5));
        // 金币 dump 模式：钱太多时放宽限制；劣势方降低门槛
        const GOLD_DUMP_THRESHOLD = 400;
        const isGoldDump = remainingGold >= GOLD_DUMP_THRESHOLD || (isLosing && remainingGold >= 200);

        // 每城每轮允许招募的上限（放宽原先限制）
        const MAX_PER_CITY_PER_ROUND = isGoldDump ? 8 : (ECONOMY.VERY_RICH ? 6 : 3);

        // 【改进】劣势方/急需：最低可用金额降低，让AI有钱就花
        const MIN_SPEND = isGoldDump ? 50 : (isLosing ? 50 : 50);

        while (remainingGold >= MIN_SPEND && recruitRound < maxRounds) {
            recruitRound++;
            let recruitedThisRound = false;
            // 本轮每个城市已招募计数
            const recruitedCountThisRound = new Map();
            
            // 优先按权重城市招募陆军
            for (const city of recruitCandidateCities) {
                if (city.units && city.units.length >= 3) continue;
                const cityKey = `${city.q},${city.r}`;
                
                // 计算该城市当前已计划/已有的单位数，用于判定是否还能招募
                const alreadyPlannedForCity = plan.filter(p => p.city === city).length;
                const alreadyThisRound = recruitedCountThisRound.get(cityKey) || 0;
                if ((city.units ? city.units.length : 0) + alreadyPlannedForCity + alreadyThisRound >= MAX_PER_CITY_PER_ROUND) continue;
                
                if (remainingGold < (isGoldDump ? 10 : 50)) break;
                
                // 根据城市权重决定允许招募的单位类型（权重越高允许越高级单位）
                const weight = cityWeights.get(city) || 0;
                // 计算到前线的距离以及最近敌军距离，用于判定是否允许在前线招募空军
                const distToFront = frontlineCenter ? Utils.hexDistance(city.q, city.r, frontlineCenter.q, frontlineCenter.r) : 5;
                const isFrontlineCity = distToFront <= 4;
                let nearestEnemyDist = Infinity;
                try {
                    const enemies = this.game.players[1 - this.playerId].units;
                    for (const e of enemies) {
                        const etile = this.getUnitTile(e);
                        if (!etile) continue;
                        nearestEnemyDist = Math.min(nearestEnemyDist, Utils.hexDistance(etile.q, etile.r, city.q, city.r));
                    }
                } catch (e) {
                    nearestEnemyDist = Infinity;
                }

                // 城市类型限制检查
                let cityAllowedUnits = ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'SUPPLY_TRUCK'];
                if (city.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[city.cityType]) {
                    cityAllowedUnits = CONFIG.CITY_CONFIG[city.cityType].options;
                } else if (city.isBase) {
                    cityAllowedUnits = ['INFANTRY', 'COMMANDO', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'FIGHTER', 'BOMBER', 'SUPPLY_TRUCK'];
                    if (this.game && this.game.gameMode === 'naval') {
                        cityAllowedUnits.push('DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER');
                    }
                }

                const allowedTypes = sortedTypes.filter(t => {
                    if (!cityAllowedUnits.includes(t)) return false;

                    // 战斗机：允许在基地或前线城市招募
                    if (t === 'FIGHTER') return city.isBase || isFrontlineCity;

                    // 轰炸机：允许在基地，或在前线
                    if (t === 'BOMBER') {
                        // 允许在基地或前线城市招募轰炸机，不再依赖最近敌军距离
                        return weight >= RECRUITMENT_WEIGHT.MIN_WEIGHT;
                    }

                    if (t === 'HEAVY_TANK') return weight >= RECRUITMENT_WEIGHT.FRONTLINE_THRESHOLD;

                    if (t === 'SUPPLY_TRUCK') {
                        // 补给车优先前线招募，但后方也允许（可移动到前线）
                        return true;
                    }

                    if (t === 'ARTILLERY') return true;

                    // 其他类型默认允许
                    return true;
                });

                for (const unitType of allowedTypes) {
                    
                    const cost = getUnitCost(unitType);
                    if (remainingGold < cost) continue;
                    
                    // 限制每个城市招募反坦克炮数量
                    if (unitType === 'ARTILLERY') {
                        const plannedArtForCity = plan.filter(p => p.city === city && p.unitType === 'ARTILLERY').length;
                        const cityArtLimit = city.isBase ? 2 : 1;
                        if (plannedArtForCity >= cityArtLimit) continue;

                        const plannedArtTotal = plan.filter(p => p.unitType === 'ARTILLERY').length;
                        const maxArtGlobal = getMaxCount('ARTILLERY');
                        if (currentUnits.ARTILLERY + plannedArtTotal >= maxArtGlobal) continue;
                    }

                    // 限制轻型火炮数量
                    if (unitType === 'LIGHT_ARTILLERY') {
                        const plannedLightForCity = plan.filter(p => p.city === city && p.unitType === 'LIGHT_ARTILLERY').length;
                        const cityLightLimit = city.isBase ? 2 : 1;
                        if (plannedLightForCity >= cityLightLimit) continue;

                        const plannedLightTotal = plan.filter(p => p.unitType === 'LIGHT_ARTILLERY').length;
                        const maxLightGlobal = getMaxCount('LIGHT_ARTILLERY');
                        if (currentUnits.LIGHT_ARTILLERY + plannedLightTotal >= maxLightGlobal) continue;
                    }

                    // 限制榴弹炮数量（昂贵重炮，严格限制）
                    if (unitType === 'HOWITZER') {
                        const plannedHowForCity = plan.filter(p => p.city === city && p.unitType === 'HOWITZER').length;
                        const cityHowLimit = 1;
                        if (plannedHowForCity >= cityHowLimit) continue;

                        const plannedHowTotal = plan.filter(p => p.unitType === 'HOWITZER').length;
                        const maxHowGlobal = getMaxCount('HOWITZER');
                        if (currentUnits.HOWITZER + plannedHowTotal >= maxHowGlobal) continue;
                    }

                    // 检查城市是否还有空位
                    const cityUnits = city.units ? city.units.length : 0;
                    const plannedForCity = plan.filter(p => p.city === city).length;
                    if (cityUnits + plannedForCity >= 3) continue;
                    
                    // 检查单位数量上限
                    const plannedCount = plan.filter(p => p.unitType === unitType).length;
                    const maxCount = getMaxCount(unitType);
                    if (currentUnits[unitType] + plannedCount > maxCount) continue;
                    
                    plan.push({
                        unitType: unitType,
                        city: city,
                        cost: cost,
                        reason: recruitRound === 1 ? `前线补充${unitType}` : `增援${unitType}(轮${recruitRound})`
                    });
                    remainingGold -= cost;
                    recruitedTypes.add(unitType);
                    recruitedThisRound = true;
                    // 增加本轮该城市计数
                    recruitedCountThisRound.set(cityKey, (recruitedCountThisRound.get(cityKey) || 0) + 1);
                    // 如果已达本轮上限，则跳出本城市的类型循环
                    if (recruitedCountThisRound.get(cityKey) >= MAX_PER_CITY_PER_ROUND) break;
                }
            }
            
            // 前线空军招募：优先在离敌人最近的机场招募，其次用基地
            const airUnitTypes = [];
            if (currentUnits.FIGHTER + plan.filter(p => p.unitType === 'FIGHTER').length < getMaxCount('FIGHTER') && remainingGold >= getUnitCost('FIGHTER')) {
                const enemyHasAir = this.game.players[1 - this.playerId].units.some(u => ['BOMBER', 'FIGHTER'].includes(u.type));
                airUnitTypes.push({ type: 'FIGHTER', cost: getUnitCost('FIGHTER'), reason: enemyHasAir ? '制空权' : '空中支援' });
            }
            if (currentUnits.BOMBER + plan.filter(p => p.unitType === 'BOMBER').length < getMaxCount('BOMBER') && remainingGold >= getUnitCost('BOMBER')) {
                airUnitTypes.push({ type: 'BOMBER', cost: getUnitCost('BOMBER'), reason: 'AOE打击' });
            }
            
            for (const airInfo of airUnitTypes) {
                if (remainingGold < airInfo.cost) break;
                // 找离敌军最近且有空间的前线机场或基地
                let bestAirCity = null;
                let bestAirDist = Infinity;
                for (const city of cities) {
                    const cu = city.units ? city.units.length : 0;
                    const plannedHere = plan.filter(p => p.city === city).length;
                    if (cu + plannedHere >= 3) continue;
                    const allowed = city.cityType && CONFIG.CITY_CONFIG[city.cityType] ? CONFIG.CITY_CONFIG[city.cityType].options : [];
                    if (!city.isBase && !allowed.includes(airInfo.type)) continue;
                    if (!city.isBase && city.cityType !== 'airport') continue;
                    // 计算该城到最近敌军的距离（越近越好）
                    let minEnemyDist = Infinity;
                    try {
                        const enemies = this.game.players[1 - this.playerId].units;
                        for (const e of enemies) {
                            const et = this.getUnitTile(e);
                            if (!et) continue;
                            minEnemyDist = Math.min(minEnemyDist, Utils.hexDistance(city.q, city.r, et.q, et.r));
                        }
                    } catch (e) {}
                    // 机场优于同等距离的基地（+0.5偏置）
                    const adjustedDist = minEnemyDist + (city.isBase ? 0.5 : 0);
                    if (adjustedDist < bestAirDist) {
                        bestAirDist = adjustedDist;
                        bestAirCity = city;
                    }
                }
                if (bestAirCity) {
                    plan.push({ unitType: airInfo.type, city: bestAirCity, cost: airInfo.cost, reason: airInfo.reason });
                    remainingGold -= airInfo.cost;
                    recruitedThisRound = true;
                }
            }
            
            // 连续2轮空则停止
            consecutiveEmpty = recruitedThisRound ? 0 : consecutiveEmpty + 1;
            if (consecutiveEmpty >= 2) break;
        }
        
        // 【新增】如果还剩很多钱，尝试在基地招募重型单位
        if (remainingGold >= 500 && myBase) {
            const baseUnits = myBase.units ? myBase.units.length : 0;
            const plannedForBase = plan.filter(p => p.city === myBase).length;
            
            if (baseUnits + plannedForBase < 3) {
                const plannedHeavy = plan.filter(p => p.unitType === 'HEAVY_TANK').length;
                if (currentUnits.HEAVY_TANK + plannedHeavy < getMaxCount('HEAVY_TANK') && remainingGold >= getUnitCost('HEAVY_TANK')) {
                    plan.push({
                        unitType: 'HEAVY_TANK',
                        city: myBase,
                        cost: getUnitCost('HEAVY_TANK'),
                        reason: '消耗剩余资金'
                    });
                    remainingGold -= getUnitCost('HEAVY_TANK');
                }
            }
        }

        // 【新增】富余资金强制消耗：有钱没处花时，无视上限招募步兵
        if (remainingGold >= 600 && (plan.length === 0 || remainingGold >= 1200)) {
            const INF_COST = getUnitCost('INFANTRY');
            const ART_COST = getUnitCost('ARTILLERY');
            for (const city of cities) {
                if (remainingGold < INF_COST) break;
                const cu = city.units ? city.units.length : 0;
                const plannedHere = plan.filter(p => p.city === city).length;
                const totalHere = cu + plannedHere;
                if (totalHere >= 3) continue; // 含已计划的单位
                // 尝试招募火炮
                if (remainingGold >= ART_COST && city.cityType && CONFIG.CITY_CONFIG[city.cityType] && CONFIG.CITY_CONFIG[city.cityType].options.includes('ARTILLERY')) {
                    const plannedArt = plan.filter(p => p.unitType === 'ARTILLERY').length;
                    const artInCity = plan.filter(p => p.city === city && p.unitType === 'ARTILLERY').length;
                    if (currentUnits.ARTILLERY + plannedArt < getMaxCount('ARTILLERY') && artInCity < 1 && totalHere + 1 <= 3) {
                        plan.push({ unitType: 'ARTILLERY', city, cost: ART_COST, reason: '富余资金强征火炮' });
                        remainingGold -= ART_COST;
                        continue;
                    }
                }
                // 最低兜底：步兵
                const plannedInf = plan.filter(p => p.unitType === 'INFANTRY').length;
                if (currentUnits.INFANTRY + plannedInf < getMaxCount('INFANTRY') && remainingGold >= INF_COST) {
                    plan.push({ unitType: 'INFANTRY', city, cost: INF_COST, reason: '富余资金强征步兵' });
                    remainingGold -= INF_COST;
                }
            }
        }
        
        // 【新增】劣势方兜底：如果计划为空且有钱，强制在前线/基地招募步兵
        if (plan.length === 0 && remainingGold >= getUnitCost('INFANTRY')) {
            const isLosing2 = strategicContext.mode === 'DEFEND' || (strategicContext.context && strategicContext.context.economyDisadvantage);
            if (isLosing2 || remainingGold >= 300) {
                // 优先在有空位的城市招募
                for (const city of cities) {
                    const cityUnits = city.units ? city.units.length : 0;
                    if (cityUnits >= 3) continue;
                    // 即使超过上限也允许招募（劣势方破例）
                    if (currentUnits.INFANTRY >= getMaxCount('INFANTRY') && !isLosing2) continue;
                    plan.push({
                        unitType: 'INFANTRY',
                        city: city,
                        cost: getUnitCost('INFANTRY'),
                        reason: isLosing2 ? '劣势方紧急动员' : '消耗剩余资金'
                    });
                    remainingGold -= getUnitCost('INFANTRY');
                    break;
                }
            }
        }

        if (plan.length === 0 && remainingGold >= 100) {
            this._consecutiveNoSpendTurns++;
            const fullCities = cities.filter(c => c.units && c.units.length >= 3).length;
            const nonFullCities = cities.filter(c => !c.units || c.units.length < 3);
            // 诊断：列出非满员城市及其可招兵种
            const cityDetails = nonFullCities.map(c => {
                const allowed = c.cityType && CONFIG.CITY_CONFIG[c.cityType] ? CONFIG.CITY_CONFIG[c.cityType].options.join(',') : (c.isBase ? '全兵种' : '?');
                return `(${c.q},${c.r})${c.isBase?'基地':c.cityType||'?'}[${c.units?c.units.length:0}/3]可招:${allowed}`;
            }).join('; ');
            // 诊断：列出各兵种数量 vs 上限
            const capDetails = Object.keys(CONFIG.UNIT_TYPES).map(t => {
                const cnt = currentUnits[t] || 0;
                const max = getMaxCount(t);
                return `${t}:${cnt}/${max}`;
            }).join(' ');
            console.log(`  招募计划: 0个单位 | 剩余$${remainingGold} | 非满城市: ${cityDetails || '无'} | 兵种上限: ${capDetails}`);
        } else {
            if (plan.length > 0) this._consecutiveNoSpendTurns = 0;
            console.log(`  招募计划: ${plan.length}个单位, 剩余金钱: $${remainingGold}`);
        }
        
        return plan;
    }
    
    // 评估并升级天赋（人格驱动 + 智能决策）
    evaluateTalentUpgrade(strategicContext) {
        const player = this.game.players[this.playerId];
        if (!player) return;

        // ====== 【士气急救】士气低迷时最高优先级升级演说天赋（有钱直接升，无视一切预算约束） ======
        // 必须在所有return之前执行，包括贷款反攻、劣势、敌军压境等场景
        const moraleLv = player.morale || 0;
        const speechLvl = player.talents.speech || 0;
        const speechCost = player.getTalentCost('speech');
        if (moraleLv <= -30 && speechLvl < 3 && speechCost !== null && player.money >= speechCost) {
            const result = player.upgradeTalent('speech');
            if (result.success) {
                console.log(`  [士气急救] 士气${moraleLv}，强制升级演说Lv${speechLvl}→Lv${result.newLevel}，花费$${result.cost}，剩余$${player.money}`);
                return; // 士气急救本回合只升演说
            }
        }

        if (this.game && this.game.gameMode === 'naval') {
            console.log(`  [海战模式] talentUpgrade 检测到 naval mode, navyLv=${player.talents.navy || 0}, money=$${player.money}`);
        }

        // 贷款进攻窗口期间：绝不升级天赋，全力暴兵进攻
        if (this._loanAggressionTurns > 0) {
            console.log(`  [天赋] 贷款反攻窗口(剩余${this._loanAggressionTurns}回合)，暂停天赋升级全力暴兵`);
            return;
        }

        const persona = this.getPersona();
        if (!persona) return;

        const turn = this.game.turnNumber || 1;

        // ========== 1. 战略阶段检查：扩张/防守/均势时优先暴兵 ==========
        const mode = strategicContext.mode || '';
        const forceRatio = strategicContext.context ? (strategicContext.context.forceRatio || 1.0) : 1.0;

        // 打破"攒几回合→一次花光"循环：连续2+回合未花钱且钱>1500，强制解锁
        const isHoarding = this._consecutiveNoSpendTurns >= 2 && player.money >= 1500;
        if (isHoarding) {
            console.log(`  [天赋] 连续${this._consecutiveNoSpendTurns}回合未花钱(余额$${player.money})，强制解锁天赋评估`);
        }
        
        // 防守模式：除非财富充裕（有翻盘资本），否则优先暴兵防守
        // 例外：士气崩溃时演说天赋是救命稻草，允许升级
        const moraleCrash = (player.morale || 0) <= -60 && (player.talents.speech || 0) < 3;
        if (mode === 'DEFEND' && !isHoarding && !moraleCrash) {
            // 检查是否有足够余钱投资永久性天赋（至少能买最便宜的 + 留足防守预算）
            const cheapestCost = Math.min(...Object.values(CONFIG.TALENTS).map(t => t.costs[0] || 9999));
            if (player.money < cheapestCost * 2.5) {
                console.log(`  [天赋] 防守模式(余额$${player.money})，暂停天赋升级全力暴兵`);
                return;
            }
            console.log(`  [天赋] 防守模式但余额充裕($${player.money})，允许天赋评估`);
        }
        if (moraleCrash && mode === 'DEFEND') {
            console.log(`  [天赋] 防守模式但士气崩溃(${player.morale})，允许演说天赋急救`);
        }
        // 扩张模式：只允许升级经济天赋（有钱才能持续暴兵），其他天赋先靠边
        if (mode === 'EXPAND') {
            const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null).length;
            if (neutralCities > 0) {
                console.log(`  [天赋] 扩张模式(${neutralCities}中立城)，只允许经济/演说天赋`);
            }
        }
        // 均势（0.8-1.2军力比）：投资天赋需更谨慎
        const isStalemate = forceRatio >= 0.8 && forceRatio < 1.2;
        // 劣势：绝不升级天赋（除非长期攒钱）
        if (forceRatio < 0.8 && !isHoarding) {
            console.log(`  [天赋] 军力劣势(${forceRatio.toFixed(2)})，暂停天赋全力暴兵`);
            return;
        }
        
        // ========== 2. 紧急状态检查 ==========
        const enemyPlayer = this.game.players[1 - this.playerId];
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        const enemyAtMyBase = myBase && myBase.units && myBase.units.some(u => u.owner !== this.playerId);
        const myCityCount = this.game.map.tiles.filter(t =>
            (t.isCity || t.isBase) && t.owner === this.playerId
        ).length;
        const enemyCityCount = this.game.map.tiles.filter(t =>
            (t.isCity || t.isBase) && t.owner === (1 - this.playerId)
        ).length;

        // 敌军已攻入我方基地 → 紧急状态，不升级天赋
        if (enemyAtMyBase) {
            console.log(`  [天赋] 敌军在我方基地！暂停天赋升级，全力防守`);
            return;
        }
        // 我方城市数落后超2倍 → 危机，优先暴兵
        if (myCityCount > 0 && enemyCityCount > myCityCount * 2) {
            console.log(`  [天赋] 城市数严重落后(${myCityCount}vs${enemyCityCount})，优先暴兵`);
            return;
        }

        // ========== 2. 基础资格审查 ==========
        const myUnits = this.game.players[this.playerId].units;
        const reserveGold = player.getUnitCost('INFANTRY') * 2;
        const availableGold = player.money - reserveGold;
        if (availableGold < 200) return; // 需要至少 $500($300 保底 + $200 可支配)

        // 统计各兵种数量
        const unitCounts = {};
        for (const t of Object.keys(CONFIG.UNIT_TYPES)) {
            unitCounts[t] = myUnits.filter(u => u.type === t).length;
        }
        const totalUnits = myUnits.length || 1;

        // ========== 3. 智能判断：是否有单位能受益于该天赋 ==========
        const talentBenefitCheck = (talentId) => {
            const appliesTo = CONFIG.TALENTS[talentId].appliesTo;
            // 全局天赋（经济/演说）总是有收益
            if (!appliesTo) return true;
            // 海战模式：海军天赋总是有收益（Lv1解锁运输能力对所有陆军生效）
            if (this.game && this.game.gameMode === 'naval' && talentId === 'navy') return true;
            // 必须有至少1个对应类型的单位，且该单位还能行动
            const matching = myUnits.filter(u => appliesTo.includes(u.type));
            if (matching.length === 0) return false; // 没对应单位，纯浪费
            // 如果单位数太少而天赋费用高，放弃
            const cost = player.getTalentCost(talentId);
            if (cost === null) return false;
            if (matching.length === 1 && cost > 1200) return false; // 只有1个单位且天赋很贵
            return true;
        };

        // ========== 4. 基于人格的天赋优先级列表 ==========
        let talentPriority = [...persona.talentPriority];

        // 世界支持度影响演说优先级（高支持→稳固软实力，低支持且重声望→急需挽回）
        const worldSup = player.worldSupport || 0;
        const worldBias = persona.worldEventBias || 0.4;
        if (worldBias >= 0.5 && worldSup < -30 && talentPriority.includes('speech')) {
            // 重声望人格在声望崩盘时，演说优先级大幅提前
            talentPriority = ['speech', ...talentPriority.filter(t => t !== 'speech')];
            console.log(`  [人格-世界] ${persona.name} 世界支持度${worldSup}，紧急提升演说优先级`);
        } else if (worldBias < 0.35 && talentPriority.includes('speech') && talentPriority[0] !== 'speech') {
            // 好战人格：世界支持度不重要，演说退到末位
            const idx = talentPriority.indexOf('speech');
            if (idx >= 0 && idx < talentPriority.length - 1) {
                talentPriority.splice(idx, 1);
                talentPriority.push('speech');
            }
        } else if (worldSup >= 50 && !talentPriority.includes('speech')) {
            // 高支持度本身是战略资产，无论人格都应维护
            talentPriority.push('speech');
        }

        // 士气崩溃急救：任何人格在士气崩溃(≤-60)时，演说天赋提到最高优先级
        // 演说Lv3提供士气地板-60 + 负面减半，是崩溃局面下唯一救命稻草
        if (moraleLv <= -60 && speechLvl < 3 && talentPriority.includes('speech') && talentPriority[0] !== 'speech') {
            talentPriority = ['speech', ...talentPriority.filter(t => t !== 'speech')];
            console.log(`  [士气急救] ${persona.name} 士气${moraleLv}崩溃，演说Lv${speechLvl}→紧急提升至最高优先级`);
        }
        // 士气动摇(-120以下)：即使会覆盖人格偏好也要强行升演说
        if (moraleLv <= -120 && speechLvl < 3) {
            if (!talentPriority.includes('speech')) talentPriority.unshift('speech');
            if (talentPriority[0] !== 'speech') {
                talentPriority = ['speech', ...talentPriority.filter(t => t !== 'speech')];
            }
            console.log(`  [士气急救] ${persona.name} 士气${moraleLv}严重崩溃，强制演说天赋最高优先级`);
        }

        // 根据当前单位构成微调（有人格偏好作为基础）
        if (unitCounts.TANK + unitCounts.HEAVY_TANK >= 3) {
            talentPriority = ['armor', ...talentPriority.filter(t => t !== 'armor')];
        }
        if (unitCounts.ARTILLERY + unitCounts.LIGHT_ARTILLERY >= 3) {
            talentPriority = ['artillery', ...talentPriority.filter(t => t !== 'artillery')];
        }
        if (unitCounts.FIGHTER + unitCounts.BOMBER >= 2) {
            talentPriority = ['aviation', ...talentPriority.filter(t => t !== 'aviation')];
        }
        if (unitCounts.INFANTRY >= 5) {
            talentPriority = ['infantry', ...talentPriority.filter(t => t !== 'infantry')];
            if (talentPriority.includes('speech')) {
                talentPriority = ['speech', ...talentPriority.filter(t => t !== 'speech')];
            }
        }

        // ========== 海战模式：海军天赋优先级大幅提升 ==========
        if (this.game && this.game.gameMode === 'naval') {
            const navyLvl = player.talents.navy || 0;
            if (navyLvl < 1) {
                talentPriority = ['navy', ...talentPriority.filter(t => t !== 'navy')];
                console.log(`  [海战模式] ${this.getPersona().name} 海军Lv${navyLvl}，海军天赋提升至最高优先级`);
            } else if (navyLvl < 2 && talentPriority[0] !== 'navy') {
                const idx = talentPriority.indexOf('navy');
                if (idx > 1) {
                    talentPriority.splice(idx, 1);
                    talentPriority.splice(1, 0, 'navy');
                    console.log(`  [海战模式] ${this.getPersona().name} 海军Lv${navyLvl}，海军天赋提升至第二优先级`);
                }
            }
        }

        // ========== 5. 构建候选天赋列表（过滤不可用的） ==========
        const candidates = [];
        for (const tid of talentPriority) {
            const cost = player.getTalentCost(tid);
            if (cost === null) continue; // 满级
            if (!talentBenefitCheck(tid)) {
                console.log(`  [天赋] 跳过 ${CONFIG.TALENTS[tid].name}：无受益单位或过贵`);
                continue;
            }
            // 扩张模式有中立城市：只允许经济/演说（除非长期攒钱，海战模式允许海军）
            const allowExpandNaval = (this.game && this.game.gameMode === 'naval' && tid === 'navy');
            if (!isHoarding && mode === 'EXPAND' && tid !== 'economy' && tid !== 'speech' && !allowExpandNaval) {
                const neutralCitiesLeft = this.game.map.tiles.filter(t => t.isCity && t.owner === null).length;
                if (neutralCitiesLeft > 0) {
                    console.log(`  [天赋] 跳过 ${CONFIG.TALENTS[tid].name}：扩张期(${neutralCitiesLeft}中立城)，优先暴兵`);
                    continue;
                }
            }
            // 均势：非经济/演说天赋需要大安全边界（除非长期攒钱，海战海军不卡）
            const allowStalemateNaval = (this.game && this.game.gameMode === 'naval' && tid === 'navy');
            if (!isHoarding && isStalemate && tid !== 'economy' && tid !== 'speech' && !allowStalemateNaval && cost > player.money * 0.3) {
                console.log(`  [天赋] 跳过 ${CONFIG.TALENTS[tid].name}：均势期花费$${cost}占${Math.round(cost/player.money*100)}%，优先暴兵`);
                continue;
            }
            const currentLvl = player.talents[tid] || 0;

            // 阶段门槛（各人格有earlyUpgrades标记）
            const isEarly = turn < 5;
            const isMid = turn >= 5 && turn < 12;
            if (isEarly && currentLvl >= 1) continue;
            if (isMid && currentLvl >= 2) continue;

            // 计算升级价值分数
            const valueScore = (currentLvl + 1) / cost * 10000;
            candidates.push({ id: tid, cost, lvl: currentLvl, valueScore });
        }

        if (candidates.length === 0) {
            return; // 无可用候选
        }

        candidates.sort((a, b) => b.valueScore - a.valueScore);

        // ========== 6. 智能决策：升级天赋 vs 存钱暴兵 ==========
        // 计算单位平均费用（作为对比基准）
        const avgUnitCost = totalUnits > 0
            ? myUnits.reduce((s, u) => s + u.stats.cost, 0) / totalUnits
            : 300;

        const bestCandidate = candidates[0];
        const upgradeCost = bestCandidate.cost;

        // 计算升级后可招募的单位数（机会成本）
        const potentialUnits = Math.floor(upgradeCost / avgUnitCost);

        // 如果花同样的钱能招6个以上单位且全军<5，权衡一下
        // 全局天赋（经济/演说）不受此限制——永久性收益远超一次性暴兵
        const isGlobalTalent = bestCandidate.id === 'economy' || bestCandidate.id === 'speech';
        if (!isGlobalTalent && potentialUnits >= 6 && totalUnits < 5) {
            console.log(`  [天赋] 跳过 ${CONFIG.TALENTS[bestCandidate.id].name}：$${upgradeCost} 可招${potentialUnits}个单位(当前${totalUnits}个)`);
            return;
        }

        // 如果升级花费超过当前金钱的 85% (非早期人格) → 放宽原 75% 门槛
        if (upgradeCost > player.money * 0.85 && !persona.earlyUpgrades) {
            console.log(`  [天赋] 暂缓 ${CONFIG.TALENTS[bestCandidate.id].name}：花费$${upgradeCost} 占${Math.round(upgradeCost/player.money*100)}%`);
            return;
        }

        // 基于人格的储备金比例（降低保底以鼓励早期投资）
        const effectiveReserve = persona.earlyUpgrades
            ? Math.round(reserveGold * 0.35)
            : Math.round(reserveGold * 0.65);

        if (player.money >= upgradeCost + effectiveReserve) {
            const result = player.upgradeTalent(bestCandidate.id);
            if (result.success) {
                console.log(`  [天赋] ${CONFIG.TALENTS[bestCandidate.id].name} → Lv${result.newLevel}（人格:${persona.name} 花费$${result.cost} 剩余$${player.money}）`);
                return;
            }
        }

        // ========== 7. 兜底：如果最便宜的也买不起就算了 ==========
        const cheapest = candidates[candidates.length - 1];
        if (cheapest !== bestCandidate && player.money >= cheapest.cost + reserveGold) {
            const result = player.upgradeTalent(cheapest.id);
            if (result.success) {
                console.log(`  [天赋] 兜底${CONFIG.TALENTS[cheapest.id].name} Lv${result.newLevel} (${persona.name})`);
            }
        }
    }
    
    /**
     * 检查是否需要步兵
     */
    checkInfantryNeed(strategicContext) {
        const myUnits = this.game.players[this.playerId].units;
        const infantryCount = myUnits.filter(u => u.type === 'INFANTRY').length;
        
        // 计算可占领的目标数量（敌方城市权重更高）
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === 1 - this.playerId &&
            (!t.units || t.units.length === 0)
        ).length;
        
        const neutralCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === null
        ).length;
        
        const capturableTargets = enemyCities * 2 + neutralCities; // 敌方城市权重加倍
        
        // 攻城或扩张模式需要更多步兵
        if (['ATTACK_CITY', 'EXPAND'].includes(strategicContext.mode)) {
            return infantryCount < Math.min(4, capturableTargets + 1); // 提高攻城/扩张时的最低步兵需求
        }

        // 其他模式至少保持3个步兵（方便占领和防守）
        return infantryCount < 3;
    }
    
    getScoreDescription(score) {
        if (score > 30) return '优势';
        if (score > 10) return '略优';
        if (score > -10) return '均势';
        if (score > -30) return '略劣';
        return '劣势';
    }

    // 计算城市的招募权重（用于先算城市权重再分配招募）
    getRecruitmentWeight(city, strategicContext, frontlineCenter = null, threatScore = 0, strategicTarget = null) {
        // 基础权重
        let weight = RECRUITMENT_WEIGHT.BASE_BONUS;

        // 距离前线的距离加成/惩罚
        const dist = frontlineCenter ? Utils.hexDistance(city.q, city.r, frontlineCenter.q, frontlineCenter.r) : 5;
        for (const band of RECRUITMENT_WEIGHT.FRONTLINE_DIST) {
            if (dist <= band.max) {
                weight += band.bonus;
                break;
            }
        }

        // 指向性加分：优先在离战略目标最近的城市招募（部队出来就能打）
        if (strategicTarget) {
            const targetDist = Utils.hexDistance(city.q, city.r, strategicTarget.q, strategicTarget.r);
            if (targetDist <= 3) weight += 2.0;      // 紧贴目标，最高优先
            else if (targetDist <= 5) weight += 1.2;  // 近距离
            else if (targetDist <= 8) weight += 0.5;  // 中距离
        }
        
        // 指向性加分：优先在离敌方城市最近的城市招募（夺城任务就近出兵）
        try {
            const enemyCities = this.game.map.tiles.filter(t => 
                (t.isCity || t.isBase) && t.owner !== this.playerId && t.owner !== null
            );
            if (enemyCities.length > 0) {
                let bestEnemyCityDist = Infinity;
                for (const ec of enemyCities) {
                    bestEnemyCityDist = Math.min(bestEnemyCityDist, Utils.hexDistance(city.q, city.r, ec.q, ec.r));
                }
                if (bestEnemyCityDist <= 3) weight += 1.5;
                else if (bestEnemyCityDist <= 5) weight += 0.8;
                else if (bestEnemyCityDist <= 8) weight += 0.3;
            }
        } catch (e) {}

        // 威胁加成（按比例缩放并限制上限）
        const threatBonus = Math.min(RECRUITMENT_WEIGHT.MAX_THREAT_BONUS, threatScore / RECRUITMENT_WEIGHT.THREAT_DIVISOR);
        weight += threatBonus;

        // 如果城市正在被占领，给出更高优先级
        if (city.capturingPlayer !== undefined && city.capturingPlayer !== this.playerId) {
            weight += RECRUITMENT_WEIGHT.CAPTURE_BONUS;
        }

        // 基地是唯一能招募全兵种的城，不应降低权重
        // 原逻辑：if (city.isBase) weight -= 0.2;  —— 移除，基地始终高优

        // 防御模式下基地受威胁时，大幅提升基地附近城市的招募权重（就地募兵防守）
        if (strategicContext.mode === 'DEFEND') {
            const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
            if (myBase) {
                const distToBase = Utils.hexDistance(city.q, city.r, myBase.q, myBase.r);
                if (distToBase <= 2) weight += 2.5;
                else if (distToBase <= 4) weight += 1.8;
                else if (distToBase <= 6) weight += 1.0;
            }
        }

        // 考虑城市周边的我方兵力密度，若周边已有较多我方部队则降低该城市的招募权重
        try {
            const nearbyRadius = 4;
            let nearbyFriendly = 0;
            this.game.map.tiles.forEach(t => {
                const d = Utils.hexDistance(t.q, t.r, city.q, city.r);
                if (d <= nearbyRadius && t.units) {
                    t.units.forEach(u => { if (u.owner === this.playerId) nearbyFriendly++; });
                }
            });

            // 每个附近友军降低权重0.25，上限和城市内守军减免
            let friendlyPenalty = nearbyFriendly * 0.25;
            if (city.units && city.units.some(u => u.owner === this.playerId)) {
                friendlyPenalty *= 0.6; // 城市内已有守军则减轻惩罚
            }
            weight -= Math.min(1.5, friendlyPenalty);
        } catch (e) {
            // 忽略错误，确保不阻塞招募流程
        }

        // 最终权重下限
        return Math.max(0, weight);
    }
    
    logTopTasks(tasks, count) {
        console.log('主要任务:');
        tasks.slice(0, count).forEach((task, i) => {
            console.log(`  ${i + 1}. [${task.type}] 优先级:${task.priority.toFixed(0)} 目标:(${task.target.q},${task.target.r})`);
        });
    }
    
    // 执行攻击计划（支持多轮重生成计划，当单位仍有剩余移动力时继续执行）
    async executeAttackPlan(attackPlan) {
        console.log('\n--- 执行攻击 ---');

        // 先处理轰炸机的溅射优化攻击
        await this.executeBomberAttacks();

        const MAX_PASSES = 5; // 上限保护，防止无限循环
        let passes = 0;

        // 初始计划优先使用传入的（若无则生成）
        let plan = attackPlan && attackPlan.length ? attackPlan : this.tacticalCoordinator.generateAttackPlan(this.influenceMap);

        // 多轮执行：每轮执行当前计划，若有单位仍有移动力则重新生成新计划（最多 MAX_PASSES 轮）
        while (plan && plan.length > 0 && passes < MAX_PASSES) {
            let executedAny = false;

            for (const attack of plan) {
                // 检查攻击者是否还能行动
                if (!attack.attacker || attack.attacker.movementLeft === 0) continue;

                // 轰炸机已在上面单独处理
                if (attack.attacker.type === 'BOMBER') continue;

                // 检查目标是否还存在
                if (!attack.defenderTile.units || attack.defenderTile.units.length === 0) continue;

                const attacker = attack.attacker;
                const attackerTile = this.getUnitTile(attacker);
                if (!attackerTile) continue;

                // 火炮使用安全位置攻击
                if (attacker.type === 'ARTILLERY') {
                    await this.executeArtilleryAttack(attacker, attack.defenderTile);
                    executedAny = true;
                    continue;
                }

                // 如果需要移动到攻击位置
                if (attack.attackPosition !== attackerTile) {
                    console.log(`  ${attacker.type} 移动到攻击位置 (${attack.attackPosition.q},${attack.attackPosition.r})`);
                    await this.moveUnitTo(attacker, attack.attackPosition);
                    await this.delay(this.actionDelay);
                }

                // 执行攻击
                const currentTile = this.getUnitTile(attacker);
                if (currentTile && attacker.movementLeft >= this.getAttackMovementCost(attacker)) {
                    console.log(`  ${attacker.type} 攻击 ${attack.defender.type} (预测伤害:${attack.prediction.damage}, 可击杀:${attack.prediction.canKill})`);
                    await this.performAttack(attacker, attack.defenderTile);
                    await this.delay(this.actionDelay);
                    executedAny = true;

                    // 如果是重型坦克且击杀了目标，检查是否有新目标（连击）
                    if (attacker.stats.killRefund && attacker.movementLeft > 0) {
                        const newTarget = this.findBestNearbyTarget(attacker);
                        if (newTarget) {
                            console.log(`  重型坦克连击! 攻击新目标 (${newTarget.q},${newTarget.r})`);
                            await this.performAttack(attacker, newTarget);
                            await this.delay(this.actionDelay);
                        }
                    }
                }
            }

            passes++;
            if (!executedAny) break; // 本轮没有实际动作则退出

            // 重新生成基于当前剩余移动力的攻击计划
            plan = this.tacticalCoordinator.generateAttackPlan(this.influenceMap);
        }
    }
    
    // 【新增】轰炸机溅射最大化攻击 - 【改进】即使单个目标也攻击
    async executeBomberAttacks() {
        const bombers = this.game.players[this.playerId].units.filter(u => 
            u.type === 'BOMBER' && u.movementLeft >= 2
        );
        
        for (const bomber of bombers) {
            const bomberTile = this.getUnitTile(bomber);
            if (!bomberTile) continue;
            
            // 使用TacticalCoordinator的轰炸机密度攻击算法
            const bestTarget = this.tacticalCoordinator.findBestBomberTarget(bomber, bomberTile);
            
            if (bestTarget && bestTarget.score > 0) {
                console.log(`  轰炸机发现高价值目标 (${bestTarget.tile.q},${bestTarget.tile.r}): ${bestTarget.units.length}个单位堆叠, 预期总伤害:${bestTarget.expectedTotalDamage.toFixed(0)}`);
                
                // 移动到攻击范围内（如果需要）
                const dist = Utils.hexDistance(bomberTile.q, bomberTile.r, bestTarget.tile.q, bestTarget.tile.r);
                const baseRange = bomber.stats.range || 2;
                const range = bomber._weatherRangeCap > 0 ? Math.min(baseRange, bomber._weatherRangeCap) : baseRange;
                
                if (dist > range) {
                    await this.moveToAttackRange(bomber, bestTarget.tile);
                }
                
                // 执行攻击
                const currentTile = this.getUnitTile(bomber);
                if (currentTile && bomber.movementLeft >= 2) {
                    const newDist = Utils.hexDistance(currentTile.q, currentTile.r, bestTarget.tile.q, bestTarget.tile.r);
                    if (newDist <= range) {
                        await this.performAttack(bomber, bestTarget.tile);
                        await this.delay(this.actionDelay);
                    }
                }
            } else {
                // 【新增】没有堆叠目标时，也尝试攻击最近的单个敌人
                const singleTarget = this.findBestBomberSingleTarget(bomber, bomberTile);
                if (singleTarget) {
                    console.log(`  轰炸机攻击单个目标 (${singleTarget.q},${singleTarget.r})`);
                    
                    const dist = Utils.hexDistance(bomberTile.q, bomberTile.r, singleTarget.q, singleTarget.r);
                    const baseRange = bomber.stats.range || 2;
                    const range = bomber._weatherRangeCap > 0 ? Math.min(baseRange, bomber._weatherRangeCap) : baseRange;
                    
                    if (dist > range) {
                        await this.moveToAttackRange(bomber, singleTarget);
                    }
                    
                    const currentTile = this.getUnitTile(bomber);
                    if (currentTile && bomber.movementLeft >= 2) {
                        const newDist = Utils.hexDistance(currentTile.q, currentTile.r, singleTarget.q, singleTarget.r);
                        if (newDist <= range) {
                            await this.performAttack(bomber, singleTarget);
                            await this.delay(this.actionDelay);
                        }
                    }
                }
            }
        }
    }
    
    // 【新增】轰炸机寻找最佳单个目标
    findBestBomberSingleTarget(bomber, bomberTile) {
        const enemies = this.game.players[1 - this.playerId].units;
        const baseRange = bomber.stats.range || 2;
        const range = bomber._weatherRangeCap > 0 ? Math.min(baseRange, bomber._weatherRangeCap) : baseRange;
        const movement = bomber.movementLeft;
        
        let bestTarget = null;
        let bestScore = 0;
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const dist = Utils.hexDistance(bomberTile.q, bomberTile.r, enemyTile.q, enemyTile.r);
            
            // 检查是否能够到达
            if (dist > movement + range) continue;
            if (dist <= range && movement < 2) continue; // 轰炸机攻击需要2移动力
            
            // 计算评分
            const prediction = this.combatCalc.predictCombat(bomber, enemy, bomberTile, enemyTile);
            // 若可击杀则立即返回该目标（优先击杀）
            if (prediction.canKill) return enemyTile;

            let score = prediction.damage * 5 + enemy.stats.cost * 0.3;
            if (prediction.canKill) score += enemy.stats.cost;
            
            // 优先攻击正在占领我方城市或靠近我方城市的敌人（按权重）
            if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                const w = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                score += Math.round(500 * w);
            }
            
            // 优先攻击高价值目标
            if (['HEAVY_TANK', 'FIGHTER'].includes(enemy.type)) score += 100;
            
            if (score > bestScore) {
                bestScore = score;
                bestTarget = enemyTile;
            }
        }
        
        return bestScore > 100 ? bestTarget : null; // 只有当评分足够高时才攻击
    }
    
    // 【新增】火炮安全距离攻击（风筝策略）——但若已在射程内，应立即攻击
    async executeArtilleryAttack(artillery, targetTile) {
        const artilleryTile = this.getUnitTile(artillery);
        if (!artilleryTile) return;

        const baseRange = artillery.stats.range || 2;
        const range = artillery._weatherRangeCap > 0 ? Math.min(baseRange, artillery._weatherRangeCap) : baseRange;
        const minRange = artillery.stats.minRange || 1;

        // 优先检查当前是否已在攻击范围内：如果在射程内且有目标，直接攻击（绕过风筝移动）
        const currentTile = this.getUnitTile(artillery);
        if (currentTile) {
            const distNow = Utils.hexDistance(currentTile.q, currentTile.r, targetTile.q, targetTile.r);
            if (distNow >= minRange && distNow <= range && targetTile.units && targetTile.units.length > 0) {
                if (artillery.movementLeft >= 2) {
                    console.log(`  火炮直接远程攻击 (在射程内) (${targetTile.q},${targetTile.r})`);
                    await this.performAttack(artillery, targetTile);
                    await this.delay(this.actionDelay);
                }
                return;
            }
        }

        // 否则，尝试使用TacticalCoordinator找到安全攻击位置（风筝位置）
        const safePosition = this.tacticalCoordinator.findSafeArtilleryPosition(artillery, artilleryTile, targetTile);

        // 如果找到了安全位置并且当前不在该位置，则移动过去
        if (safePosition && (safePosition.q !== artilleryTile.q || safePosition.r !== artilleryTile.r)) {
            console.log(`  火炮移动到安全位置 (${safePosition.q},${safePosition.r}) 保持距离`);
            await this.moveUnitTo(artillery, safePosition);
            await this.delay(this.actionDelay);
        } else {
            // 如果没有安全位置或安全位置就是当前格子，但仍不在射程内，则尝试移动进入射程
            const afterTile = this.getUnitTile(artillery);
            const distAfter = afterTile ? Utils.hexDistance(afterTile.q, afterTile.r, targetTile.q, targetTile.r) : Infinity;
            if (distAfter > range) {
                await this.moveToAttackRange(artillery, targetTile);
                await this.delay(this.actionDelay);
            }
        }

        // 最后再次检查是否在攻击范围内并执行攻击
        const finalTile = this.getUnitTile(artillery);
        if (!finalTile || artillery.movementLeft < 2) return;
        const finalDist = Utils.hexDistance(finalTile.q, finalTile.r, targetTile.q, targetTile.r);
        if (finalDist >= minRange && finalDist <= range && targetTile.units && targetTile.units.length > 0) {
            console.log(`  火炮远程攻击 (${targetTile.q},${targetTile.r})`);
            await this.performAttack(artillery, targetTile);
            await this.delay(this.actionDelay);
        }
    }
    
    // 找到最佳的近距离目标（用于重型坦克连击）
    findBestNearbyTarget(unit) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return null;
        
        const baseRange = unit.stats.range || 1;
        const range = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats.minRange || 1;
        if (minRange > range) return null; // 雾天榴弹炮无法攻击任何目标
        const enemies = this.game.players[1 - this.playerId].units;
        
        let bestTarget = null;
        let bestScore = -Infinity;
        
        const isArtillery = unit.type === 'ARTILLERY' || unit.type === 'BOMBER' || unit.type === 'HOWITZER' || unit.type === 'LIGHT_ARTILLERY' || unit.type === 'CARRIER' || unit.type === 'BATTLESHIP';
        const isBomber = unit.type === 'BOMBER';
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, enemyTile.q, enemyTile.r);
            if (dist < minRange || dist > range) continue;
            
            const prediction = this.combatCalc.predictCombat(unit, enemy, unitTile, enemyTile);
            // 若可击杀则立即返回该目标（优先击杀），避免放过残血单位
            if (prediction.canKill) return enemyTile;
            
            // 火炮/轰炸机策略：只要目标在射程内就优先攻击（避免因风险过度保守）
            if (!isArtillery) {
                // 更激进的攻击策略：只有确定会死且不能击杀且损失低于阈值才放弃
                if (prediction.willDie && !prediction.canKill && prediction.valueExchange < AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD) continue;
            }
            
            let score = prediction.valueExchange;
            if (prediction.canKill) score += 800;  // 击杀加分提高
            if (prediction.isRangedAttack) score += 100; // 远程攻击加分
            // 火炮优先远程（最大射程）目标
            if (isArtillery && !isBomber) {
                const rangeBonus = (dist === range) ? 600 : 0; // 优先攻击最远处的目标（例如2格）
                score += rangeBonus;
                // 进一步倾向小型火炮进行主动攻击
                score += 200;
            }
            
            // 攻击高价值单位加分（反映单位造价）
            score += enemy.stats.cost * 0.1;
            
            // === 智能目标选择 ===
            
            // 【1】最优先：正在占领我方城市的敌军
            const isCapturing = enemyTile.capturingPlayer !== undefined && enemyTile.capturingPlayer !== null && enemyTile.capturingPlayer !== this.playerId;
            if (isCapturing && (enemyTile.isCity || enemyTile.isBase)) {
                const captureUrgency = 1200 + (enemyTile.captureProgress || 0) * 10; // 进度越高越紧急
                score += captureUrgency;
            }
            
            // 【2】逼近/占据我方城市的敌军（按城市类型加权防御）
            if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                let cityBonus = Math.round(1000 * wt);
                // 高价值城市额外加成（导弹/补给/大都市失守影响更大）
                if (enemyTile.cityType === 'missile' || enemyTile.cityType === 'supply') cityBonus += 400;
                else if (enemyTile.cityType === 'metropolis') cityBonus += 350;
                else if (enemyTile.cityType === 'industrial' || enemyTile.cityType === 'airport') cityBonus += 200;
                score += cityBonus;
            }
            
            // 【3】火炮专属：优先攻击装甲（反坦克炮 bonusVs TANK/HEAVY_TANK +60%）
            if (unit.type === 'ARTILLERY') {
                if (enemy.type === 'HEAVY_TANK') score += 500;
                else if (enemy.type === 'TANK') score += 350;
            }
            
            // 【4】轰炸机专属：优先攻击敌军堆叠格（面积攻击命中多个目标）
            if (isBomber) {
                const stackCount = enemyTile.units ? enemyTile.units.filter(u => u.owner !== this.playerId).length : 1;
                if (stackCount >= 2) score += stackCount * 400; // 2体+800, 3体+1200
                // 轰炸机次要目标：高威胁单位（重坦、火炮）
                if (enemy.type === 'ARTILLERY' || enemy.type === 'HEAVY_TANK') score += 250;
            }

            // 【5】隐匿特种兵专属：暗杀脆弱高价值单位
            if (unit.type === 'COMMANDO' && unit._isHidden) {
                // 隐匿攻击浪费在步兵上不划算（步兵廉价且16伤害溢杀）
                if (enemy.type === 'INFANTRY') {
                    const isOnlyTarget = enemies.filter(e => {
                        const et = this.getUnitTile(e);
                        return et && Utils.hexDistance(unitTile.q, unitTile.r, et.q, et.r) <= range;
                    }).length <= 1;
                    if (!isOnlyTarget) score -= 500; // 有其他可选目标时不浪费在步兵上
                    else score -= 100; // 唯一目标，小惩罚
                }
                // 优先击杀脆弱单位（火炮、轻火炮、轰炸机）—— 一击必杀
                if (['ARTILLERY', 'LIGHT_ARTILLERY', 'BOMBER', 'FIGHTER'].includes(enemy.type)) {
                    // 估算是否可一击击杀（16隐匿伤害 vs 脆皮血量）
                    const estimatedDmg = prediction.damage || (unit.stats.attack * 2);
                    if (estimatedDmg >= enemy.currentHealth * 0.8) {
                        score += 900; // 几乎必杀，极高优先
                    } else {
                        score += 500; // 重创
                    }
                    // 孤立目标额外加分（远离敌方支援，安全撤退）
                    let nearestEnemyAllyDist = 5;
                    const otherEnemies = this.game.players[1 - this.playerId].units.filter(e => e !== enemy);
                    for (const ally of otherEnemies) {
                        const allyTile = this.getUnitTile(ally);
                        if (allyTile) {
                            const d = Utils.hexDistance(enemyTile.q, enemyTile.r, allyTile.q, allyTile.r);
                            if (d < nearestEnemyAllyDist) nearestEnemyAllyDist = d;
                        }
                    }
                    if (nearestEnemyAllyDist >= 3) score += 350; // 孤立无援，安全刺杀
                    if (nearestEnemyAllyDist >= 4) score += 250;
                }
                // 坦克/重坦：隐匿16攻可打残但难秒杀，中等优先
                if (enemy.type === 'TANK') {
                    if (enemy.currentHealth <= 12) score += 300; // 残血坦克可击杀
                    else score += 100; // 满血坦克不优先
                }
                if (enemy.type === 'HEAVY_TANK') {
                    if (enemy.currentHealth <= 8) score += 200; // 残血重坦
                    else score -= 200; // 满血重坦太硬，隐匿浪费
                }
            }
            
            if (score > bestScore) {
                bestScore = score;
                bestTarget = enemyTile;
            }
        }
        
        return bestTarget;
    }
    
    // 执行任务
    async executeTasks(tasks) {
        console.log('\n--- 执行任务 ---');
        
        const assignedUnits = new Set();
        // 追踪每个目标位置已分配的单位数量，避免兵力浪费
        const targetAssignments = new Map();  // key: "q,r", value: { count, types: Set }
        
        for (const task of tasks) {
            const targetKey = `${task.target.q},${task.target.r}`;
            const currentAssignment = targetAssignments.get(targetKey) || { count: 0, types: new Set() };
            
            // 检查这个目标是否已经分配了足够的单位
            const maxUnitsPerTarget = this.getMaxUnitsForTarget(task);
            if (currentAssignment.count >= maxUnitsPerTarget) {
                console.log(`  [跳过] ${task.type} 目标(${task.target.q},${task.target.r}) 已有${currentAssignment.count}单位`);
                continue;
            }
            
            // 计算这个任务还需要多少单位
            const remainingSlots = maxUnitsPerTarget - currentAssignment.count;
            const unitsNeeded = Math.min(task.requiredUnits || 1, remainingSlots);
            
            // 查找合适的单位
            const suitableUnits = this.findSuitableUnits(task, assignedUnits, currentAssignment);
            if (suitableUnits.length === 0) continue;
            
            // 只分配需要的数量
            const unitsToAssign = suitableUnits.slice(0, unitsNeeded);
            
            console.log(`→ 任务 [${task.type}] 目标:(${task.target.q},${task.target.r}) 分配${unitsToAssign.length}/${unitsNeeded}单位 (已有${currentAssignment.count})`);
            
            for (const unit of unitsToAssign) {
                if (unit.movementLeft === 0) continue;
                
                await this.executeUnitForTask(unit, task);
                assignedUnits.add(unit);
                
                // 更新目标分配记录
                currentAssignment.count++;
                currentAssignment.types.add(unit.type);
                targetAssignments.set(targetKey, currentAssignment);
                
                // 【新增】同步到回合内目标分配追踪，防止handleRemainingUnits重复分配
                this.recordTargetAssignment(unit, task.target);

                // 若该任务要求强制驻守（例如基地防守的炮兵/轰炸机），锁定该单位直到威胁清除
                try {
                    if (task.forceHold) {
                        const uid = this.getUnitId(unit);
                        this.taskSystem.lockedUnitsForBase.add(uid);
                    }
                } catch (e) {}
                
                // 【新增】对于占领任务，给步兵设置记忆
                if ((task.type === 'CAPTURE_NEUTRAL' || task.type === 'CAPTURE_ENEMY_CITY' || task.type === 'CAPTURE_BASE') 
                    && (unit.type === 'INFANTRY' || unit.type === 'COMMANDO')) {
                    this.rememberUnitTask(unit, task.target, 'CAPTURE_CITY');
                }
                
                await this.delay(this.actionDelay / 2);
            }
        }
    }
    
    // 根据任务类型决定目标最多需要多少单位
    getMaxUnitsForTarget(task) {
        switch (task.type) {
            case 'EMERGENCY_DEFEND':
            case 'DEFEND_BASE':
                return 4;  // 紧急防守可以多派
            case 'ATTACK_BASE':
                return 4;  // 攻击基地需要较多单位
            case 'ATTACK_CITY':
            case 'DEFEND_CITY':
                return 3;  // 攻城/守城
            case 'ELIMINATE_ENEMY':
                // 根据敌人血量决定
                if (task.enemyUnit) {
                    const hp = task.enemyUnit.currentHealth;
                    if (hp <= 30) return 1;
                    if (hp <= 60) return 2;
                    return 3;
                }
                return 2;
            case 'CAPTURE_NEUTRAL':
            case 'CAPTURE_ENEMY_CITY':
                return 2;  // 占领需要至少2个步兵（加速占领+冗余保护）
            case 'CAPTURE_BASE':
                return 2;  // 占领基地可以多派步兵
            case 'GARRISON_BASE':
            case 'GARRISON_CITY':
            case 'REINFORCE_CITY':
                return 2;  // 驻防
            case 'ADVANCE':
                return 2;  // 推进
            case 'RETREAT':
            case 'PROTECT_CAPTURE':
                return 1;  // 特定单位任务
            default:
                return 2;
        }
    }
    
    // 查找合适的单位执行任务
    findSuitableUnits(task, assignedUnits, currentAssignment = null) {
        const nowMs = performance.now();
        const allUnits = this.game.players[this.playerId].units
            .filter(u => u.movementLeft > 0 && !assignedUnits.has(u) && (!u.vfxLockedUntil || u.vfxLockedUntil <= nowMs));
        
        let candidates = allUnits;
        
        // 【重要】排除正在占领城市的步兵（除非任务就是在当前位置占领）
        candidates = candidates.filter(u => {
            if (u.type !== 'INFANTRY') return true;
            const unitTile = this.getUnitTile(u);
            if (!unitTile) return true;
            
            // 如果步兵正在占领，只允许它继续当前占领任务
            if (this.isCapturingCity(u, unitTile)) {
                // 如果任务目标就是当前位置，可以参与
                if (task.target && task.target.q === unitTile.q && task.target.r === unitTile.r) {
                    return true;
                }
                // 否则不参与其他任务
                return false;
            }
            return true;
        });
        
        // 【新增】对于占领任务，排除已有其他目标记忆的步兵
        if (task.type === 'CAPTURE_NEUTRAL' || task.type === 'CAPTURE_ENEMY_CITY' || task.type === 'CAPTURE_BASE') {
            // 【修改】根据任务的安全性确定最大分配数
            const maxAssign = (task.isSafe && task.type === 'CAPTURE_NEUTRAL') ? 2 : 1;
            
            // 先检查这个目标是否已经被分配了足够步兵
            if (this.isTargetFullyAssigned(task.target, maxAssign)) {
                console.log(`  [${task.type}] 目标(${task.target.q},${task.target.r})已有${maxAssign}个步兵，跳过`);
                return [];  // 返回空数组，不分配任何单位
            }
            
            candidates = candidates.filter(u => {
                if (u.type !== 'INFANTRY') return true;
                
                // 检查是否有记忆的目标
                const rememberedTask = this.getRememberedTask(u);
                if (!rememberedTask) return true;  // 没有记忆，可以参与
                
                // 如果记忆的目标就是当前任务目标，可以参与
                if (rememberedTask.targetQ === task.target.q && rememberedTask.targetR === task.target.r) {
                    return true;
                }
                
                // 有其他目标记忆，不参与这个任务
                return false;
            });
        }
        
        // 按类型筛选
        if (task.unitTypes && !task.unitTypes.includes('ANY')) {
            const filtered = candidates.filter(u => task.unitTypes.includes(u.type));
            if (filtered.length > 0) {
                candidates = filtered;
            }
        }

        // 对于进攻类任务，优先选择非步兵单位，避免把步兵用于正面进攻
        try {
            const attackTypes = ['ATTACK_CITY','ATTACK_BASE','ELIMINATE_ENEMY','ADVANCE','ATTACK'];
            if (attackTypes.includes(task.type)) {
                const nonInfantry = candidates.filter(u => u.type !== 'INFANTRY');
                if (nonInfantry.length > 0) {
                    candidates = nonInfantry;
                }
            }
        } catch (e) {
            // ignore
        }

        // 【新增】防止防守任务过度分配火炮：若目标周围已有 >=2 我方火炮，则在该任务上排除火炮
        try {
            const defendTypes = ['DEFEND_CITY','DEFEND_BASE','GARRISON_CITY','REINFORCE_CITY','EMERGENCY_DEFEND'];
            if (defendTypes.includes(task.type) && task.target) {
                // 统计目标周围 radius=3 的我方火炮数量
                let artyCount = 0;
                this.game.map.tiles.forEach(t => {
                    const d = Utils.hexDistance(t.q, t.r, task.target.q, task.target.r);
                    if (d <= 3 && t.units) {
                        t.units.forEach(u => {
                            if (u.owner === this.playerId && u.type === 'ARTILLERY') artyCount++;
                        });
                    }
                });
                if (artyCount >= 2) {
                    candidates = candidates.filter(u => u.type !== 'ARTILLERY');
                }
            }
        } catch (e) {
            // 忽略任何错误，保持原有候选
        }
        
        // 如果目标已有相同类型的单位，优先选择不同类型（兵种多样化）
        if (currentAssignment && currentAssignment.types.size > 0) {
            const diversified = candidates.filter(u => !currentAssignment.types.has(u.type));
            if (diversified.length > 0) {
                // 优先选择不同类型，但也保留其他候选
                candidates = [...diversified, ...candidates.filter(u => currentAssignment.types.has(u.type))];
            }
        }
        
        // 按距离和效率排序
        candidates.sort((a, b) => {
            const distA = this.getDistance(a, task.target);
            const distB = this.getDistance(b, task.target);
            
            // 距离差不多时（3格以内），考虑单位类型适合度
            if (Math.abs(distA - distB) <= 3) {
                const scoreA = this.getUnitTaskScore(a, task);
                const scoreB = this.getUnitTaskScore(b, task);
                if (scoreA !== scoreB) return scoreB - scoreA;
            }
            
            return distA - distB;
        });
        
        return candidates.slice(0, task.requiredUnits || 1);
    }
    
    // 评估单位执行某任务的适合度
    getUnitTaskScore(unit, task) {
        let score = 0;
        const isHiddenCommando = unit.type === 'COMMANDO' && unit._isHidden;
        
        switch (task.type) {
            case 'ELIMINATE_ENEMY':
            case 'ATTACK_CITY':
            case 'ATTACK_BASE':
                // 攻击任务：高攻击力单位优先
                score = unit.stats.attack;
                if (['HEAVY_TANK', 'BOMBER'].includes(unit.type)) score += 20;
                if (unit.type === 'INFANTRY') score -= 40;
                // 隐匿特种兵：优秀的暗杀者，优先分配攻击任务
                if (isHiddenCommando) score += 60;
                // 暴露特种兵：脆弱，降权
                if (unit.type === 'COMMANDO' && !unit._isHidden) score -= 40;
                break;
                
            case 'DEFEND_BASE':
            case 'DEFEND_CITY':
            case 'GARRISON_BASE':
            case 'GARRISON_CITY':
                // 防守任务：高防御/血量单位优先
                score = unit.stats.defense + unit.stats.health / 10;
                if (['HEAVY_TANK', 'INFANTRY', 'TANK'].includes(unit.type)) score += 15;
                if (['DEFEND_BASE', 'DEFEND_CITY', 'EMERGENCY_DEFEND'].includes(task.type) && ['TANK', 'INFANTRY'].includes(unit.type)) {
                    score += 150;
                }
                // 特种兵不擅长防守（暴露后脆弱）
                if (unit.type === 'COMMANDO') score -= 30;
                break;
                
            case 'CAPTURE_NEUTRAL':
            case 'CAPTURE_ENEMY_CITY':
            case 'CAPTURE_BASE':
                // 占领任务：步兵/特种兵优先
                if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                    score = isHiddenCommando ? 220 : 180; // 隐匿突袭占城额外加分
                }
                break;
                
            case 'ADVANCE':
                // 推进任务：移动力高的优先
                score = unit.stats.movement * 10;
                if (unit.type === 'INFANTRY') score -= 10;
                // 隐匿特种兵高机动绕后
                if (isHiddenCommando) score += 25;
                if (unit.type === 'COMMANDO' && !unit._isHidden) score -= 15;
                break;
                
            default:
                score = 0;
        }
        
        // 血量惩罚
        const hpPercent = unit.currentHealth / unit.stats.health;
        if (hpPercent < 0.5) score *= hpPercent;
        
        return score;
    }
    
    // 为任务执行单位动作
    async executeUnitForTask(unit, task) {
        switch (task.type) {
            case 'EMERGENCY_DEFEND':
            case 'DEFEND_BASE':
                // 攻击威胁单位
                if (task.enemyUnit) {
                    const enemyTile = this.getUnitTile(task.enemyUnit);
                    if (enemyTile) {
                        await this.attackOrApproach(unit, enemyTile);
                    }
                }
                break;
                
            case 'GARRISON_BASE':
                // 移动到基地
                await this.moveUnitTo(unit, task.target);
                break;
                
            case 'CAPTURE_NEUTRAL':
            case 'CAPTURE_ENEMY_CITY':
            case 'CAPTURE_BASE':
            case 'EXPAND':
                // 移动到目标占领
                // 【新增】记住目标，下回合继续
                if (unit.type === 'INFANTRY' || unit.type === 'COMMANDO') {
                    this.rememberUnitTask(unit, task.target, 'CAPTURE_CITY');
                }
                await this.moveToCapture(unit, task.target);
                break;
                
            case 'ATTACK_CITY':
            case 'ATTACK_BASE':
                // 攻击城市/基地的守军
                if (task.target.units && task.target.units.length > 0) {
                    await this.attackOrApproach(unit, task.target);
                } else {
                    await this.moveToCapture(unit, task.target);
                }
                break;
                
            case 'ELIMINATE_ENEMY':
                // 消灭敌人
                await this.attackOrApproach(unit, task.target);
                break;
                
            case 'ADVANCE':
                // 向前推进，占据有利地形
                await this.advanceToPosition(unit, task.target);
                break;
                
            // 【新增】撤退任务
            case 'RETREAT':
                console.log(`  ${unit.type} 撤退维修 (HP:${Math.round(unit.currentHealth/unit.stats.health*100)}%)`);
                await this.executeRetreat(unit, task.target);
                break;
                
            // 【新增】保护占领任务
            case 'PROTECT_CAPTURE':
                console.log(`  ${unit.type} 保护占领中的步兵`);
                await this.executeProtection(unit, task.target, task.protectedTile);
                break;
            
            // 【增强】城市防守任务 - 优先攻击正在占领的敌军
            case 'DEFEND_CITY':
                // 优先攻击任务指定的敌人（正在占领城市的步兵）
                if (task.enemyUnit) {
                    const enemyTile = this.getUnitTile(task.enemyUnit);
                    if (enemyTile) {
                        console.log(`  ${unit.type} 攻击正在占领城市的敌军！`);
                        await this.attackOrApproach(unit, enemyTile);
                        break;
                    }
                }
                // 攻击任务指定的敌人位置
                if (task.enemyTile && task.enemyTile.units && task.enemyTile.units.length > 0) {
                    console.log(`  ${unit.type} 攻击威胁城市的敌军`);
                    await this.attackOrApproach(unit, task.enemyTile);
                    break;
                }
                // 攻击城市中的敌人
                if (task.target.units && task.target.units.some(u => u.owner !== this.playerId)) {
                    console.log(`  ${unit.type} 攻击城市内敌军`);
                    await this.attackOrApproach(unit, task.target);
                } else {
                    // 前往城市驻守
                    await this.moveUnitTo(unit, task.target);
                }
                break;
                
            case 'GARRISON_CITY':
            case 'REINFORCE_CITY':
                // 前往城市驻守
                await this.moveUnitTo(unit, task.target);
                break;
        }
    }
    
    // 【新增】执行撤退 - 在撤退路上优先地形
    async executeRetreat(unit, targetCity) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 如果已在城市/基地，停止移动
        if (unitTile.isCity || unitTile.isBase) return;
        
        let maxMoves = 10;
        while (unit.movementLeft > 0 && maxMoves > 0) {
            const currentTile = this.getUnitTile(unit);
            if (!currentTile) break;
            if (currentTile === targetCity) break;
            if (currentTile.isCity || currentTile.isBase) break; // 到达任何城市都停下
            
            // 获取可移动位置
            this.game.selectedTile = currentTile;
            this.game.selectedUnitIndex = currentTile.units.indexOf(unit);
            const movableTiles = this.game.getMovableTiles(currentTile, unit);
            
            if (movableTiles.length === 0) {
                this.game.selectedTile = null;
                break;
            }
            
            // 选择最佳撤退位置：优先城市，其次靠近城市且有防御加成
            let bestMove = null;
            let bestScore = -Infinity;
            
            for (const tile of movableTiles) {
                let score = 0;
                
                // 直接到达城市/基地是最优（使用配置）
                if (tile === targetCity) score += AI_MOVE_COMBAT_CONFIG.RETREAT.REACH_SAFE_CITY;
                else if (tile.isCity || tile.isBase) score += AI_MOVE_COMBAT_CONFIG.RETREAT.SAFE_TILE;

                // 距离目标越近越好
                const dist = Utils.hexDistance(tile.q, tile.r, targetCity.q, targetCity.r);
                score += dist * AI_MOVE_COMBAT_CONFIG.RETREAT.DISTANCE_PENALTY;

                // 地形防御加成（使用配置）
                if (tile.terrain === 'mountain') score += AI_MOVE_COMBAT_CONFIG.RETREAT.MOUNTAIN_BONUS;
                else if (tile.terrain === 'forest') score += AI_MOVE_COMBAT_CONFIG.RETREAT.FOREST_BONUS;

                // 避开危险区域（强化）
                const threat = this.influenceMap.getThreat(tile);
                if (threat.enemy > threat.my) score += AI_MOVE_COMBAT_CONFIG.RETREAT.HIGH_THREAT_PENALTY;
                
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = tile;
                }
            }
            
            if (bestMove) {
                this.game.handleMove(bestMove);
            }
            
            this.game.selectedTile = null;
            this.game.movableTiles = [];
            this.game.ui.update();
            
            maxMoves--;
            await this.delay(50);
        }
    }
    
    // 【新增】执行保护 - 移动到保护位置并攻击附近敌人
    async executeProtection(unit, targetPos, protectedTile) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 先移动到保护位置
        if (unitTile !== targetPos) {
            await this.moveUnitTo(unit, targetPos);
        }
        
        // 如果还有移动力，攻击威胁被保护单位的敌人
        if (unit.movementLeft > 0 && this.canAttack(unit)) {
            const currentTile = this.getUnitTile(unit);
            if (!currentTile) return;
            
            const range = unit.stats.range || 1;
            const minRange = unit.stats.minRange || 1;
            const enemies = this.game.players[1 - this.playerId].units;
            
            // 找到威胁被保护位置的敌人
            let bestTarget = null;
            let bestScore = -Infinity;
            
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                
                const distToMe = Utils.hexDistance(currentTile.q, currentTile.r, enemyTile.q, enemyTile.r);
                if (distToMe < minRange || distToMe > range) continue;
                
                const distToProtected = Utils.hexDistance(protectedTile.q, protectedTile.r, enemyTile.q, enemyTile.r);
                
                // 优先攻击靠近被保护位置的敌人
                const prediction = this.combatCalc.predictCombat(unit, enemy, currentTile, enemyTile);
                let score = prediction.valueExchange - distToProtected * 10; // 计算得分
                if (prediction.canKill) score += 200;
                const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                score += Math.round(100 * wt); // 优先消灭靠近被保护位置的高威胁单位

                // 火炮密度惩罚：如果被保护的地块周围已有较多我方火炮，降低该选择分数，避免继续堆炮
                try {
                    let nearbyArty = 0;
                    this.game.map.tiles.forEach(t => {
                        const d = Utils.hexDistance(t.q, t.r, protectedTile.q, protectedTile.r);
                        if (d <= 3 && t.units) {
                            t.units.forEach(u => {
                                if (u.owner === this.playerId && u.type === 'ARTILLERY') nearbyArty++;
                            });
                        }
                    });
                    if (nearbyArty > 0) {
                        score -= nearbyArty * 80;
                    }
                } catch (e) {}
                
                if (score > bestScore) {
                    bestScore = score;
                    bestTarget = enemyTile;
                }
            }
            
            if (bestTarget && bestScore > -50) {
                await this.performAttack(unit, bestTarget);
            }
        }
    }
    
    // 攻击或接近目标
    async attackOrApproach(unit, targetTile) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 检查是否在攻击范围内
        const distance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        const range = unit.stats.range || 1;
        const minRange = unit.stats.minRange || 1;
        
        if (distance >= minRange && distance <= range && this.canAttack(unit)) {
            // 在范围内，直接攻击
            if (targetTile.units && targetTile.units.length > 0) {
                await this.performAttack(unit, targetTile);
            }
        } else {
            // 移动靠近
            await this.moveToAttackRange(unit, targetTile);
            
            // 移动后尝试攻击
            const newTile = this.getUnitTile(unit);
            if (newTile && this.canAttack(unit)) {
                const newDist = Utils.hexDistance(newTile.q, newTile.r, targetTile.q, targetTile.r);
                if (newDist >= minRange && newDist <= range && targetTile.units && targetTile.units.length > 0) {
                    await this.performAttack(unit, targetTile);
                }
            }
        }
    }
    
    canAttack(unit) {
        return unit.movementLeft >= this.getAttackMovementCost(unit);
    }
    
    // 移动到攻击范围内
    async moveToAttackRange(unit, targetTile) {
        const range = unit.stats.range || 1;
        const minRange = unit.stats.minRange || 1;
        const attackCost = this.getAttackMovementCost(unit);
        
        let maxMoves = 10;
        while (unit.movementLeft > attackCost && maxMoves > 0) {
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) break;
            
            const distance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
            // 在有效射程内：距离 >= 最小射程 且 <= 最大射程
            if (distance >= minRange && distance <= range) break;
            
            // 找到最近的攻击位置
            const attackPosition = this.combatCalc.findBestAttackPosition(unit, unitTile, targetTile);
            if (!attackPosition || attackPosition === unitTile) {
                // 直接向目标移动
                const moved = await this.moveUnitToOnce(unit, targetTile);
                if (!moved) break;
            } else {
                const moved = await this.moveUnitToOnce(unit, attackPosition);
                if (!moved) break;
            }
            
            maxMoves--;
            await this.delay(50);
        }
    }
    
    // 移动到占领位置
    async moveToCapture(unit, target) {
        let maxMoves = 10;
        
        while (unit.movementLeft > 0 && maxMoves > 0) {
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) break;
            if (unitTile === target) break; // 已到达
            
            // 敌方基地：非步兵/非特种兵最多1个进入（步兵和特种兵可无限进入占领）
            if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO' && target.isBase && target.baseOwner !== this.playerId) {
                const dist = Utils.hexDistance(unitTile.q, unitTile.r, target.q, target.r);
                if (dist <= 1 && target.units) {
                    const myNonCapturerOnBase = target.units.filter(
                        u => u.owner === this.playerId && u.type !== 'INFANTRY' && u.type !== 'COMMANDO'
                    ).length;
                    if (myNonCapturerOnBase >= 1) {
                        console.log(`  [基地占位] ${unit.type} 停在基地邻格(已有${myNonCapturerOnBase}非占领导位)，为步兵/特种兵让路`);
                        break;
                    }
                }
            }
            
            const moved = await this.moveUnitToOnce(unit, target);
            if (!moved) break;
            
            maxMoves--;
            await this.delay(50);
        }
    }
    
    // 推进到有利位置
    async advanceToPosition(unit, target) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 找到移动范围内最好的防御位置
        const movableTiles = this.game.getMovableTiles(unitTile, unit);
        
        // 按防御价值和距离目标评分
        let bestTile = null;
        let bestScore = -Infinity;
        
        for (const tile of movableTiles) {
            let score = 0;
            
            // 地形防御加成
            if (tile.terrain === 'mountain') score += 20;
            else if (tile.terrain === 'forest') score += 10;
            else if (tile.isCity) score += 15;
            
            // 距离目标越近越好
            const distToTarget = Utils.hexDistance(tile.q, tile.r, target.q, target.r);
            score -= distToTarget * 2;
            
            // 安全性
            if (this.influenceMap.isSafe(tile)) score += 10;
            
            if (score > bestScore) {
                bestScore = score;
                bestTile = tile;
            }
        }
        
        if (bestTile) {
            await this.moveUnitToOnce(unit, bestTile);
        }
    }
    
    // 移动单位到目标（完整路径）
    async moveUnitTo(unit, target, forceForward = false) {
        let maxMoves = unit.movementLeft + 2;  // 基于当前移动力设定上限
        
        while (unit.movementLeft > 0 && maxMoves > 0) {
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) break;
            if (unitTile === target) break;
            
            // 检查是否已经到达目标（考虑目标满员情况）
            const distToTarget = Utils.hexDistance(unitTile.q, unitTile.r, target.q, target.r);
            if (distToTarget === 0) break;
            
            // 敌方基地：非步兵/非特种兵最多1个进入基地格（步兵和特种兵可无限进入，用于占领）
            if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO' && target.isBase && target.baseOwner !== this.playerId) {
                if (distToTarget <= 1 && target.units) {
                    const myNonCapturerOnBase = target.units.filter(
                        u => u.owner === this.playerId && u.type !== 'INFANTRY' && u.type !== 'COMMANDO'
                    ).length;
                    if (myNonCapturerOnBase >= 1) {
                        console.log(`  [基地占位] ${unit.type} 停在基地邻格(已有${myNonCapturerOnBase}非占领导位)，为步兵/特种兵让路`);
                        break;
                    }
                }
            }
            
            const moveBefore = unit.movementLeft;
            const prevTile = this.getUnitTile(unit);
            const moved = await this.moveUnitToOnce(unit, target, forceForward);
            
            if (!moved) break;
            
            // 设置兵模朝向
            if (prevTile) {
                const newTile = this.getUnitTile(unit);
                if (newTile) unit.facingRight = newTile.q > prevTile.q;
            }
            
            // 如果移动力没有变化，说明出了问题，防止死循环
            if (unit.movementLeft >= moveBefore) {
                console.warn(`移动异常: ${unit.type} 移动后移动力未减少`);
                break;
            }
            
            maxMoves--;
            await this.delay(80);  // 稍微增加延迟让UI更新
        }
    }
    
    // 单步移动 - 考虑地形代价和脆弱单位安全
    async moveUnitToOnce(unit, targetTile, forceForward = false) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile || unitTile === targetTile) return false;
        
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        this.game.movableTiles = this.game.getMovableTiles(unitTile, unit);
        
        if (this.game.movableTiles.length === 0) {
            this.game.selectedTile = null;
            return false;
        }
        
        // 脆弱单位需要特殊处理
        const isFragile = ['ARTILLERY', 'BOMBER', 'LIGHT_ARTILLERY', 'CARRIER'].includes(unit.type);
        const isFlying = ['FIGHTER', 'BOMBER'].includes(unit.type);
        
        // 简单的反卡死历史记录（跨回合保留）
        if (!unit.__moveHistory) unit.__moveHistory = [];
        if (!unit.__stuckCounter) unit.__stuckCounter = 0;

        // 计算当前从当前位置到目标的最短可达路径长度（BFS）
        let currentPathLen = Infinity;
        try {
            const currentPath = this.game.map.findPathBFS(unitTile, targetTile, [], unit);
            if (currentPath) currentPathLen = currentPath.cost !== undefined ? currentPath.cost : currentPath.length;
        } catch (e) {
            currentPathLen = Infinity;
        }

        // 找到最优的可移动格子
        let bestTile = null;
        let bestScore = -Infinity;
        
        for (const tile of this.game.movableTiles) {
            let score = 0;
            
            // 禁止回合内重复访问同一格（防止来回震荡）
            try {
                const visited = this.unitVisitedThisTurn.get(this.getUnitId(unit));
                if (visited && visited.has(`${tile.q},${tile.r}`)) continue;
            } catch (e) {}
            
            // 计算路径减少得分
            let pathPenalty = 0;
            let candidatePathLen = Infinity;
            try {
                const candidatePath = this.game.map.findPathBFS(tile, targetTile, [], unit);
                if (candidatePath) candidatePathLen = candidatePath.cost !== undefined ? candidatePath.cost : candidatePath.length;
            } catch (e) {
                candidatePathLen = Infinity;
            }

            // pathProgress >0 表示该移动能缩短到目标的最短路径
            const bfsFailed = (currentPathLen === Infinity || candidatePathLen === Infinity);
            const pathProgress = bfsFailed ? 0 : (currentPathLen - candidatePathLen);

            // 优先考虑能减少最短可行路径长度的移动（使用配置权重）
            score += pathProgress * AI_MOVE_COMBAT_CONFIG.PATH_PROGRESS_WEIGHT;

            // 【关键修复】当 BFS 完全无法找到到目标的路径时（前线被密集阻断），
            // 用 hex 距离兜底，保证单位至少向目标方向（而非相反方向/随机方向）移动
            if (bfsFailed && !isFragile) {
                const curHexDist = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
                const candHexDist = Utils.hexDistance(tile.q, tile.r, targetTile.q, targetTile.r);
                const hexProgress = curHexDist - candHexDist;
                score += hexProgress * (AI_MOVE_COMBAT_CONFIG.PATH_PROGRESS_WEIGHT * 1.5);
            }

            // 如果候选位置不可达（candidatePathLen==Infinity）且当前可达，则追加惩罚
            if (candidatePathLen === Infinity && currentPathLen !== Infinity) {
                pathPenalty = 3; // 明显不可达方向
            } else if (candidatePathLen === Infinity && currentPathLen === Infinity) {
                // 如果当前也不可达（整体被阻断），降低该惩罚，让其他评分发挥作用
                pathPenalty = 0;
            } else {
                pathPenalty = 0;
            }

            // 如果单位不是飞行单位且路径可能被水阻挡，使用更严格的阻塞估算
            if (!isFlying && candidatePathLen === Infinity) {
                // 给不可达到目标方向强硬否决级别惩罚（但放松：hex距离兜底已在上面加入）
                score += Math.max(AI_MOVE_COMBAT_CONFIG.UNREACHABLE_PENALTY, -200);
            }
            
            // 如果直接到达目标，最高优先级
            if (tile === targetTile) {
                score += AI_MOVE_COMBAT_CONFIG.REACH_TARGET_BONUS;
            }
            
            // 地形移动代价惩罚（优化路径）
            const terrainCost = this.getTerrainMoveCost(tile, unit);
            score -= (terrainCost - 1) * AI_MOVE_COMBAT_CONFIG.TERRAIN_MOVE_PENALTY;  // 难走的地形扣分
            
            // 地形防御/位置加成（使用配置）
            if (tile.terrain === 'mountain') score += AI_MOVE_COMBAT_CONFIG.TILE_POSITION_VALUE.mountain;
            else if (tile.terrain === 'forest') score += AI_MOVE_COMBAT_CONFIG.TILE_POSITION_VALUE.forest;
            else if (tile.isCity && tile.owner === this.playerId) score += AI_MOVE_COMBAT_CONFIG.TILE_POSITION_VALUE.city;
            
            // 脆弱单位安全检查（威胁封顶、火力支援奖励、靠前加成）
            if (isFragile) {
                if (!forceForward) {
                    // 原始威胁，但应用封顶以防止过度退缩
                    const threatRaw = this.getTileThreat(tile);
                    const maxThr = (AI_MOVE_COMBAT_CONFIG.FRAGILE_MAX_THREAT && AI_MOVE_COMBAT_CONFIG.FRAGILE_MAX_THREAT[unit.type]) || Infinity;
                    const threat = Math.min(threatRaw, maxThr);
                    if (threat > 0) {
                        const w = AI_MOVE_COMBAT_CONFIG.FRAGILE_THREAT_WEIGHT[unit.type] || 30;
                        score -= threat * w;
                    }
                }

                // 友军覆盖奖励
                const hasFriendlyProtection = this.hasFriendlyNearby(tile, unit);
                if (hasFriendlyProtection) score += AI_MOVE_COMBAT_CONFIG.FRAGILE_COVER_BONUS || 0;

                // 火力支援奖励：如果该格能让远程单位安全地进行远程打击，给予额外奖励
                try {
                    if (unit.stats && unit.stats.range > 1) {
                        const enemies = this.game.players[1 - this.playerId].units || [];
                        for (const enemy of enemies) {
                            const enemyTile = this.getUnitTile(enemy);
                            if (!enemyTile) continue;
                            const distToEnemy = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
                            // 仅考虑在射程内的目标
                            if (distToEnemy <= (unit.stats.range || 1)) {
                                const prediction = this.combatCalc.predictCombat(unit, enemy, tile, enemyTile);
                                // 安全并且是远程攻击且不会被秒杀
                                if (prediction && prediction.isRangedAttack && !prediction.willDie) {
                                    const fireBonus = (AI_MOVE_COMBAT_CONFIG.FRAGILE_FIRE_SUPPORT_BONUS && AI_MOVE_COMBAT_CONFIG.FRAGILE_FIRE_SUPPORT_BONUS[unit.type]) || 0;
                                    score += fireBonus;
                                    break;
                                }
                            }
                        }
                    }
                } catch (e) {
                    // 保守退回：不要阻塞评分流程
                }

                // 靠前加成：鼓励稍微靠近前线（通过距离敌方基地衡量）
                const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
                if (enemyBase) {
                    const distToEnemyBase = Utils.hexDistance(tile.q, tile.r, enemyBase.q, enemyBase.r);
                    const prox = Math.max(0, 6 - distToEnemyBase);
                    if (prox > 0) {
                        score += prox * (AI_MOVE_COMBAT_CONFIG.FRAGILE_PROXIMITY_BONUS || 0);
                    }
                    // 后退惩罚：比当前位置更远离敌基的格子受惩罚
                    const currentDist = Utils.hexDistance(unitTile.q, unitTile.r, enemyBase.q, enemyBase.r);
                    if (distToEnemyBase > currentDist + 0.5) {
                        score += (AI_MOVE_COMBAT_CONFIG.ANTI_RETREAT_PENALTY || -300);
                    }
                }
            }

            // 跨回合后退惩罚：不鼓励相对上回合位置倒退
            if (unit.__lastTurnPos && targetTile) {
                const lastTurnParts = unit.__lastTurnPos.split(',');
                const lastTurnQ = parseInt(lastTurnParts[0]);
                const lastTurnR = parseInt(lastTurnParts[1]);
                if (!isNaN(lastTurnQ) && !isNaN(lastTurnR)) {
                    const currentDistToTarget = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
                    const candidateDistToTarget = Utils.hexDistance(tile.q, tile.r, targetTile.q, targetTile.r);
                    const lastTurnDistToTarget = Utils.hexDistance(lastTurnQ, lastTurnR, targetTile.q, targetTile.r);
                    // 候选格比上回合位置更远离目标，且上回合已经不比当前更远
                    if (candidateDistToTarget > lastTurnDistToTarget && lastTurnDistToTarget <= currentDistToTarget) {
                        score += (AI_MOVE_COMBAT_CONFIG.ANTI_RETREAT_PENALTY || -300) * 0.5;
                    }
                }
            }
            
            if (score > bestScore) {
                bestScore = score;
                bestTile = tile;
            } else if (score === bestScore && bestTile) {
                // 确定性平局裁决：防止跨回合在两个等分格之间来回震荡
                // 使用格坐标的稳定哈希，确保同一对格子跨回合结果一致
                const currentKey = bestTile.q * 10000 + bestTile.r;
                const candidateKey = tile.q * 10000 + tile.r;
                if (candidateKey < currentKey) {
                    bestTile = tile;
                }
            }
        }
        
        if (!bestTile) {
            this.game.selectedTile = null;
            return false;
        }

        // 强制推进时跳过卡死检测：卡死逃逸可能选择后方安全格，不符合"强制向前"语义
        let isEscapeMove = false;
        if (!forceForward) {
        // 反卡死：如果单位连续多回合位置未变化或在小范围内震荡，则选择最安全的格子
        // 更新移动历史（仅记录格坐标）
        const posKey = `${unitTile.q},${unitTile.r}`;
        unit.__moveHistory.push(posKey);
        if (unit.__moveHistory.length > AI_MOVE_COMBAT_CONFIG.STUCK.HISTORY) unit.__moveHistory.shift();

        // 检查是否在过去多次没有实质性前进（历史中多次相同或来回震荡）
        const history = unit.__moveHistory;
        const last = history[history.length-1];
        const prev = history[history.length-2] || null;
        let isOscillating = false;
        if (last && prev && last === prev) {
            // 原地不动
            unit.__stuckCounter = (unit.__stuckCounter || 0) + 1;
        } else if (last && prev && last !== prev) {
            // 检测A→B→A震荡：当前位置在历史中重复出现过（回到之前去过的格子）
            let repeatCount = 0;
            for (let i = 0; i < history.length - 1; i++) {
                if (history[i] === last) repeatCount++;
            }
            // A→B→A 即时检测：两格之前就是同一位置
            const isImmediateOscillation = history.length >= 3 && history[history.length - 3] === last;
            if (isImmediateOscillation) {
                // 立即触发：当前格=两格前，说明刚经历 A→B→A 震荡
                unit.__stuckCounter = (unit.__stuckCounter || 0) + 3;
                isOscillating = true;
                console.log(`    [反震荡] 单位在(${last})检测到A→B→A折返，触发脱困`);
            } else if (repeatCount >= 1) {
                // 多次回到同一位置 = 震荡折返
                unit.__stuckCounter = (unit.__stuckCounter || 0) + 2;
                isOscillating = true;
                console.log(`    [反震荡] 单位在(${last})附近来回折返，触发脱困`);
            } else {
                unit.__stuckCounter = 0;
            }
        } else {
            unit.__stuckCounter = 0;
        }

        if (unit.__stuckCounter >= AI_MOVE_COMBAT_CONFIG.STUCK.THRESHOLD) {
            // 脱困策略：综合威胁与可达性选择逃生格，同时避免倒退
            let safest = bestTile;
            let bestEscapeScore = -Infinity;
            for (const t of this.game.movableTiles) {
                const threat = this.getTileThreat(t);
                const blockage = this.estimatePathBlockage(t, targetTile, unit);
                const pr = this.game.map.findPathBFS(t, targetTile, [], unit);
                const pathCost = pr ? (pr.cost !== undefined ? pr.cost : pr.length) : Infinity;
                
                const escapeScore = - threat * 50 - blockage * 200
                    + (pathCost < Infinity ? 200 : 0)
                    - pathCost * 50; // 偏向路径代价更小的方向（避免倒退脱困）
                if (escapeScore > bestEscapeScore) {
                    bestEscapeScore = escapeScore;
                    safest = t;
                }
            }
            bestTile = safest;
            isEscapeMove = true; // 标记为脱困难移动，允许绕过后退检测
            unit.__stuckCounter = 0; // 重置计数
        }
        } // if (!forceForward)

        // 防止无谓后退：如果最优移动会增加到达目标的路径代价，原地待命
        // 放在所有 override 之后，确保任何来源的 bestTile 都经过此检查
        // 脱困难移动（震荡检测触发）跳过此检查，避免卡死在震荡循环中
        if (!isEscapeMove) {
            const finalPathResult = this.game.map.findPathBFS(bestTile, targetTile, [], unit);
            const finalPathCost = finalPathResult ? (finalPathResult.cost !== undefined ? finalPathResult.cost : finalPathResult.length) : Infinity;
            if (finalPathCost > currentPathLen && currentPathLen < Infinity) {
                // 该移动实际在倒退，保留移动力等下一回合
                this.game.selectedTile = null;
                return false;
            }
        }

        // 诊断：检测是否在向远离目标的方向移动
        const curHexDist2 = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        const newHexDist2 = Utils.hexDistance(bestTile.q, bestTile.r, targetTile.q, targetTile.r);
        if (newHexDist2 > curHexDist2 && currentPathLen !== Infinity) {
            console.warn(`    [方向警告] ${unit.type} 向远离目标(${targetTile.q},${targetTile.r})方向移动: (${unitTile.q},${unitTile.r})→(${bestTile.q},${bestTile.r}), hex距离${curHexDist2}→${newHexDist2}, bfs代价当前=${currentPathLen}`);
        }

        this.game.handleMove(bestTile);
        this.game.selectedTile = null;
        this.game.movableTiles = [];
        this.game.ui.update();

        // 记录本回合访问格子，防止回合内再次回到此格
        try {
            const vid = this.getUnitId(unit);
            let vset = this.unitVisitedThisTurn.get(vid);
            if (!vset) vset = new Set();
            vset.add(`${bestTile.q},${bestTile.r}`);
            this.unitVisitedThisTurn.set(vid, vset);
        } catch (e) {}

        return true;
    }
    
    // 获取地形移动代价
    getTerrainMoveCost(tile, unit) {
        if (tile.terrain === 'water' && !['FIGHTER', 'BOMBER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type) && !unit._canEnterWater) {
            return Infinity;
        }
        if (tile.terrain === 'mountain') {
            if (['TANK', 'HEAVY_TANK', 'ARTILLERY', 'SUPPLY_TRUCK'].includes(unit.type)) return 2;
        }
        if (tile.terrain === 'forest') {
            if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(unit.type)) return 2;
        }
        return 1;
    }
    
    // 估算从起点到目标路径上的阻挡程度（水域等）
    estimatePathBlockage(fromTile, toTile, unit) {
        // 使用地图的 BFS 查找可通行路径来判断是否存在绕行路线。
        // 如果找不到任何不经过水域的路径，则视为严重阻挡，否则根据路径长度给予较小惩罚。
        try {
            const result = this.game.map.findPathBFS(fromTile, toTile, [], unit);
            if (!result) {
                // 无可行路径（被水阻隔或被占位），高惩罚
                return 5;
            }

            // 有路径：用移动代价评估绕行距离
            const pathCost = result.cost !== undefined ? result.cost : result.length;
            if (pathCost > 8) return 2;
            if (pathCost > 5) return 1;
            return 0;
        } catch (e) {
            // 如果地图方法不可用，退回到无惩罚的保守策略
            console.warn('estimatePathBlockage: map.findPathBFS failed', e);
            return 0;
        }
    }
    
    // 检查格子的敌人威胁
    getTileThreat(tile) {
        const enemies = this.game.players[1 - this.playerId].units;
        let threat = 0;
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const dist = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
            const enemyRange = enemy.stats.movement + (enemy.stats.range || 1);
            
            if (dist <= enemyRange) {
                // 在敌人攻击范围内
                // 根据敌人当前生命比例缩放威胁：残血单位威胁显著降低
                const hpRatio = (enemy.currentHealth || 0) / (enemy.stats?.health || 100);
                threat += enemy.stats.attack * hpRatio * (1 - dist / (enemyRange + 1));
            }
        }
        return threat;
    }
    
    // 检查附近是否有友军保护
    hasFriendlyNearby(tile, excludeUnit) {
        const neighbors = this.game.map.getNeighborTiles(tile.q, tile.r);
        
        for (const neighbor of neighbors) {
            if (neighbor.units) {
                for (const u of neighbor.units) {
                    if (u.owner === this.playerId && u !== excludeUnit) {
                        // 有可以保护的友军（坏克、重坏克、步兵）
                        if (['TANK', 'HEAVY_TANK', 'INFANTRY'].includes(u.type)) {
                            return true;
                        }
                    }
                }
            }
        }
        
        // 检查当前格子是否已有友军
        if (tile.units) {
            for (const u of tile.units) {
                if (u.owner === this.playerId && u !== excludeUnit) {
                    if (['TANK', 'HEAVY_TANK', 'INFANTRY'].includes(u.type)) {
                        return true;
                    }
                }
            }
        }
        
        return false;
    }
    
    // 检查步兵是否正在占领城市/基地
    isCapturingCity(unit, unitTile) {
        if (unit.type !== 'INFANTRY' && unit.type !== 'COMMANDO') return false;
        if (!unitTile) return false;
        
        // 检查是否在城市或基地上
        if (!unitTile.isCity && !unitTile.isBase) return false;
        
        // 检查城市/基地是否属于敌方或中立
        if (unitTile.isBase) {
            // 基地用baseOwner判断
            if (unitTile.baseOwner === this.playerId) return false;  // 自己的基地
        } else {
            // 城市用owner判断
            if (unitTile.owner === this.playerId) return false;  // 自己的城市
        }
        
        // 检查是否有占领进度
        if (unitTile.captureProgress > 0 && unitTile.capturingPlayer === this.playerId) {
            return true;  // 正在占领中
        }
        
        // 即使没有进度，只要步兵在敌方/中立城市上，也算是准备占领
        return true;
    }
    
    // 执行攻击
    async performAttack(unit, targetTile) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return;
        
        // 检查移动力是否足够攻击（火炮/轰炸机/轻型火炮需要2点，其余1点）
        const attackCost = this.getAttackMovementCost(unit);
        if (unit.movementLeft < attackCost) {
            return;
        }
        
        // 检查射程（考虑天气射程上限和最小射程）
        const attackDistance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        const baseRange = unit.stats.range || 1;
        const effectiveRange = unit._weatherRangeCap > 0 ? Math.min(baseRange, unit._weatherRangeCap) : baseRange;
        const minRange = unit.stats.minRange || 1;
        if (attackDistance > effectiveRange) {
            console.warn(`performAttack 射程不足: ${unit.type} range=${effectiveRange}(cap=${unit._weatherRangeCap}) dist=${attackDistance}`);
            return;
        }
        if (attackDistance < minRange) {
            console.warn(`performAttack 距离过近: ${unit.type} minRange=${minRange} dist=${attackDistance}`);
            return;
        }
        
        // 设置选中状态以便渲染时正确显示当前攻击单位（观战时可视）
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        if (this.game.selectedUnitIndex < 0) this.game.selectedUnitIndex = 0;
        
        // 设置兵模朝向
        unit.facingRight = targetTile.q > unitTile.q;
        
        const defender = targetTile.units ? targetTile.units[0] : null;
        if (!defender) return;

        // 防止误伤友军：检查目标单位是否为己方
        if (defender.owner === this.playerId) {
            console.warn(`performAttack 跳过友军: ${unit.type} -> ${defender.type}`);
            return;
        }
        
        // 检查是否应该攻击
        const prediction = this.combatCalc.predictCombat(unit, defender, unitTile, targetTile);
        
        // 隐匿特种兵免疫远程攻击，跳过
        if (prediction.blockedByStealth) {
            console.log(`    放弃攻击: 目标为隐匿特种兵，免疫远程攻击`);
            return;
        }

        // 如果会死且不能击杀且价值交换低于阈值，放弃攻击（使用配置阈值）
        if (prediction.willDie && !prediction.canKill && prediction.valueExchange < AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD) {
            console.log(`    放弃攻击: 会被反杀且损失大 (阈值 ${AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD})`);
            return;
        }

        // 触发视觉特效（如果管理器存在），并延迟结算直到弹道到达
        let travelTime = 0;
        let impactDelay = 160;
        try {
            if (this.game && this.game.vfxManager) {
                const fromPos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const startPos = { x: fromPos.x * this.game.cameraScale + this.game.cameraX, y: fromPos.y * this.game.cameraScale + this.game.cameraY };
                const endPos = { x: toPos.x * this.game.cameraScale + this.game.cameraX, y: toPos.y * this.game.cameraScale + this.game.cameraY };
                const vfxInfo = this.game.vfxManager.triggerAttack(startPos, endPos, unit.type) || {};
                travelTime = vfxInfo.travelTime || 0;
                impactDelay = vfxInfo.impactDelay || impactDelay;
                // 将单位在视觉与结算期间锁定，避免被AI再次分配
                try {
                    const nowMs = performance.now();
                    unit.vfxLockedUntil = nowMs + (travelTime + impactDelay) * 1000;
                    // 同时锁定被攻击单位，防止其在视觉/结算期间被选中或移动
                    try {
                        if (defender) defender.vfxLockedUntil = nowMs + (travelTime + impactDelay) * 1000;
                    } catch (e) {}
                } catch (e) {}
            }
        } catch (e) {}

        // 等待弹道到达再结算（让视觉先播放）
        await new Promise(resolve => setTimeout(resolve, travelTime));

        // 在弹道到达时触发爆炸特效（榴弹炮：中心+6格溅射同时触发）
        try {
            if (this.game && this.game.vfxManager) {
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const endPos = { x: toPos.x * this.game.cameraScale + this.game.cameraX, y: toPos.y * this.game.cameraScale + this.game.cameraY };
                // 中心爆炸
                this.game.vfxManager.addEffect(new ExplosionEffect(endPos.x, endPos.y, unit.type));
                if (typeof HitSparks !== 'undefined') {
                    this.game.vfxManager.addEffect(new HitSparks(endPos.x, endPos.y));
                }
                // 榴弹炮重炮屏幕震动
                if (unit.type === 'HOWITZER') {
                    this.game.vfxManager.triggerShake(12, 400);
                }
                // 榴弹炮：同时触发6格溅射爆炸VFX（与中心同步，不等延迟）
                if (unit.type === 'HOWITZER' && this.game.map) {
                    const surrounding = this.game.map.getNeighbors(targetTile.q, targetTile.r);
                    for (const nb of surrounding) {
                        if (!nb || !nb.units || !nb.units.some(u => u.owner !== unit.owner)) continue;
                        const nbPos = Utils.axialToPixel(nb.q, nb.r, CONFIG.HEX_RADIUS);
                        this.game.vfxManager.addEffect(new ExplosionEffect(nbPos.x * this.game.cameraScale + this.game.cameraX, nbPos.y * this.game.cameraScale + this.game.cameraY, unit.type));
                        this.game.vfxManager.addEffect(new HitSparks(nbPos.x * this.game.cameraScale + this.game.cameraX, nbPos.y * this.game.cameraScale + this.game.cameraY));
                    }
                }
            }
        } catch (e) {}

        // 执行战斗结算
        const result = this.game.combatSystem.executeCombat(unit, defender, unitTile, targetTile, attackDistance);

        if (!result.success) return;

        // 触发屏幕震动和浮动伤害数字
        try {
            if (this.game && this.game.vfxManager) {
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const endPos = { x: toPos.x * this.game.cameraScale + this.game.cameraX, y: toPos.y * this.game.cameraScale + this.game.cameraY };
                
                let shakeIntensity = 5;
                if (unit.type === 'HEAVY_TANK' || unit.type === 'ARTILLERY' || unit.type === 'BOMBER') {
                    shakeIntensity = 10;
                }
                const actualDamage = result.result.damage;
                if (actualDamage >= 30) shakeIntensity += 5;
                
                this.game.vfxManager.triggerShake(shakeIntensity, 15);
                
                this.game.vfxManager.addEffect(new FloatingTextEffect(
                    endPos.x, endPos.y - 20,
                    "-" + actualDamage, "#ff3333"
                ));
                
                if (result.result.counterDamage > 0) {
                    const unitPos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                    this.game.vfxManager.addEffect(new FloatingTextEffect(
                        unitPos.x * this.game.cameraScale + this.game.cameraX, unitPos.y * this.game.cameraScale + this.game.cameraY - 20,
                        "-" + result.result.counterDamage, "#cccccc"
                    ));
                }
            }
        } catch(e) {}

        // 先更新UI显示剩余血量和预测（不立即移除单位或移动），给玩家视觉时间
        this.game.ui.update();

        // 击杀增强爆炸（与命中爆炸重叠触发，无延迟）
        if (result.result.targetDestroyed) {
            try {
                if (this.game && this.game.vfxManager) {
                    const ePos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                    this.game.vfxManager.addEffect(new ExplosionEffect(ePos.x * this.game.cameraScale + this.game.cameraX, ePos.y * this.game.cameraScale + this.game.cameraY, defender.type, true));
                }
            } catch (e) {}
        }

        // 榴弹炮：溅射伤害立即结算（VFX已在弹道到达时同时触发，不再延迟）
        // 溅射结算必须在 impactDelay 等待之前，确保与中心爆炸同步视觉
        // 仅对每个邻格的顶层敌军造成溅射伤害
        if (result.result.howitzerSplash && targetTile) {
            const surroundingTiles = this.game.map.getNeighbors(targetTile.q, targetTile.r);
            for (const neighbor of surroundingTiles) {
                if (!neighbor || !neighbor.units || neighbor.units.length === 0) continue;
                const topUnit = neighbor.units[0];
                if (topUnit.owner === unit.owner) continue;
                if (topUnit.type === 'COMMANDO' && topUnit._isHidden) continue;
                const dmg = this.game.calculateHowitzerSplashDamage(unit, topUnit, neighbor);
                topUnit.currentHealth -= dmg;
                if (topUnit.currentHealth <= 0) {
                    topUnit.currentHealth = 0;
                    const splashPlayer = this.game.players[topUnit.owner];
                    if (splashPlayer) splashPlayer.removeUnit(topUnit);
                    const idx = neighbor.units.indexOf(topUnit);
                    if (idx > -1) neighbor.units.splice(idx, 1);
                    if (neighbor.units.length === 0 && !neighbor.isCity && !neighbor.isBase) {
                        neighbor.owner = null;
                    }
                    this.game.applySplashKillMorale(unit.owner, topUnit);
                }
            }
        }

        // 根据兵种建议的视觉缓冲延迟再最终结算（榴弹炮VFX已提前同步，缩短延迟）
        const howitzerImpactDelay = unit.type === 'HOWITZER' ? 100 : impactDelay;
        await new Promise(resolve => setTimeout(resolve, howitzerImpactDelay));

        // 处理战斗结果
        if (result.result.attackerDestroyed) {
            this.game.players[unit.owner].removeUnit(unit);
            unitTile.units = unitTile.units.filter(u => u !== unit);
            // 士气：防守方反击击杀
            this.game.applyKillMorale(defender.owner, unit);
            // 经济 Lv3：击杀返金
            this.game.applyKillRefund(defender.owner, unit);
        } else {
            const movementCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER' || unit.type === 'LIGHT_ARTILLERY' || unit.type === 'HOWITZER' || unit.type === 'BATTLESHIP') ? 2 : 1;
            unit.movementLeft = Math.max(0, unit.movementLeft - movementCost);
            // 轻型火炮打完可跑
            if (unit.stats.shootAndScoot) {
                unit.movementLeft = Math.min(unit.stats.movement, unit.movementLeft + 1);
            }
        }

        if (result.result.targetDestroyed) {
            this.game.players[defender.owner].removeUnit(defender);
            targetTile.units = targetTile.units.filter(u => u !== defender);
            // 士气：攻击方击杀
            this.game.applyKillMorale(unit.owner, defender);
            // 经济 Lv3：击杀返金
            this.game.applyKillRefund(unit.owner, defender);
            
            // 检查目标格子是否还有剩余敌军
            const hasRemainingEnemies = targetTile.units.length > 0 && targetTile.units.some(u => u.owner !== unit.owner);
            
            // 重型坦克击杀返还：仅在目标格子仍有敌军时返还（与 game.js handleCombatResult 一致）
            if (unit.stats.killRefund && unit.movementLeft < unit.stats.movement && hasRemainingEnemies) {
                unit.movementLeft = Math.min(unit.stats.movement, unit.movementLeft + 1);
            }
            
            // 近战单位移动占领（远程单位基于基础射程判断，不移动到目标格子；海军不可入陆地）
            const isRanged = (unit.stats.range || 1) > 1;
            if (!isRanged && !result.result.attackerDestroyed && !hasRemainingEnemies && targetTile.units.length < 3
                && this.game.map.isPassable(targetTile, unit)) {
                unitTile.units = unitTile.units.filter(u => u !== unit);
                targetTile.units.unshift(unit);
                // 只有非城市/非基地的地块才直接改变所有权；城市需通过占领进度系统
                if (!targetTile.isCity && !targetTile.isBase) {
                    targetTile.owner = unit.owner;
                }
            }
        }
        
        // 处理范围伤害清理 (轰炸机溅射导致的击毁)
        if (result.result.splashDamage && result.result.splashDamage.length > 0) {
            result.result.splashDamage.forEach(splash => {
                if (splash.destroyed) {
                    const splashPlayer = this.game.players[splash.unit.owner];
                    if (splashPlayer) splashPlayer.removeUnit(splash.unit);
                    targetTile.units = targetTile.units.filter(u => u.id !== splash.unit.id && u !== splash.unit);
                    // 士气：溅射击杀
                    this.game.applySplashKillMorale(unit.owner, splash.unit);
                }
            });
        }

        // 榴弹炮溅射伤害已在 impactDelay 之前结算完毕，此处无需重复处理
        
        this.game.ui.update();

        // 清理视觉锁（包括被攻击单位）
        try { unit.vfxLockedUntil = 0; } catch (e) {}
        try { if (defender) defender.vfxLockedUntil = 0; } catch (e) {}
        
        // 清除选中状态
        this.game.selectedTile = null;
        this.game.selectedUnitIndex = 0;
        this.game.movableTiles = [];
        this.game.attackableTiles = [];
    }
    
    // 获取单位攻击所需的移动力（火炮/轰炸机/轻型火炮=2，其余=1）
    getAttackMovementCost(unit) {
        return (unit.type === 'ARTILLERY' || unit.type === 'BOMBER' || unit.type === 'LIGHT_ARTILLERY' || unit.type === 'HOWITZER' || unit.type === 'BATTLESHIP') ? 2 : 1;
    }
    
    // 执行招募
    async executeRecruitment(tasks) {
        console.log('\n--- 招募单位 ---');
        
        const advice = this.recruitmentAdvisor.analyzeAndRecommend(this.influenceMap, tasks);
        console.log(`战局态势: ${advice.situation.stance} (战力比: ${advice.situation.powerRatio.toFixed(2)})`);
        console.log(`兵力: 我方${advice.myForces.total}单位 vs 敌方${advice.enemyForces.total}单位`);
        
        const player = this.game.players[this.playerId];
        
        for (const rec of advice.recommendations) {
            if (!rec.unitType) continue;
            
            const cost = player.getUnitCost(rec.unitType);
            if (player.money < cost) continue;
            
            // 检查城市是否还能招募
            if (rec.city.units && rec.city.units.length >= 3) continue;
            
            console.log(`→ 招募 ${CONFIG.UNIT_TYPES[rec.unitType].name} 于 (${rec.city.q},${rec.city.r}) [${rec.reason}]`);
            const recruited = this.game.recruitUnit(rec.unitType, rec.city);
            if (!recruited) {
                console.warn(`  招募失败（紧急防守），停止本轮招募`);
                break;
            }
            await this.delay(this.actionDelay);
        }
    }
    
    // 【新增】调整单位顺序，保护脆弱单位（火炮、轰炸机放后面）
    reorderUnitsForProtection() {
        const myUnits = this.game.players[this.playerId].units;
        
        // 找到所有有我方单位的格子
        const tilesWithMyUnits = this.game.map.tiles.filter(t => 
            t.units && t.units.some(u => u.owner === this.playerId)
        );
        
        // 单位防御优先级（数字越大越在前面挡住攻击）
        // 水上：海军最高优先（保护运输的陆军）；陆上：重甲在前
        const defenseOrder = {
            'BATTLESHIP': 9,    // 海战核心，最高防御+射程
            'CARRIER': 8,       // 航母高血量，无反制需掩护
            'CRUISER': 7,       // 巡洋舰均衡
            'DESTROYER': 6,     // 驱逐舰快速
            'SUPPLY_TRUCK': 5,  // 补给车高血量肉盾
            'HEAVY_TANK': 4,    // 重坦
            'TANK': 3,          // 坦克
            'INFANTRY': 2,      // 步兵
            'COMMANDO': 1,      // 特种兵（隐匿时已有减伤）
            'FIGHTER': 0,       // 战斗机
            'LIGHT_ARTILLERY': -1, // 轻炮
            'HOWITZER': -2,     // 榴弹炮
            'ARTILLERY': -3,    // 火炮
            'BOMBER': -4        // 轰炸机
        };
        
        let reorderedCount = 0;
        
        for (const tile of tilesWithMyUnits) {
            // 只有多个我方单位时才需要重排
            const myUnitsOnTile = tile.units.filter(u => u.owner === this.playerId);
            if (myUnitsOnTile.length < 2) continue;
            
            // 重新排序：防御高的在前，【新增】同类型单位按血量排序
            const sortedUnits = [...tile.units].sort((a, b) => {
                // 敌方单位保持原位置
                if (a.owner !== this.playerId && b.owner !== this.playerId) return 0;
                if (a.owner !== this.playerId) return 1;
                if (b.owner !== this.playerId) return -1;
                
                // 我方单位按防御优先级排序
                const orderA = defenseOrder[a.type] || 2;
                const orderB = defenseOrder[b.type] || 2;
                
                if (orderA !== orderB) {
                    return orderB - orderA;  // 防御优先级高的在前
                }
                
                // 【新增】同类型单位：血量高的在前面挡伤害
                const hpPercentA = a.currentHealth / a.stats.health;
                const hpPercentB = b.currentHealth / b.stats.health;
                return hpPercentB - hpPercentA;  // 血量高的在前
            });
            
            // 检查是否有变化
            const hasChanged = tile.units.some((u, i) => u !== sortedUnits[i]);
            if (!hasChanged) continue;
            
            // 应用新顺序
            tile.units = sortedUnits;
            reorderedCount++;
        }
        
        if (reorderedCount > 0) {
            console.log(`✓ 调整了 ${reorderedCount} 个格子的单位顺序（保护脆弱/低血单位）`);
        }
    }
    
    // 辅助方法
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    getDistance(unit, target) {
        const tile = this.getUnitTile(unit);
        if (!tile) return Infinity;
        return Utils.hexDistance(tile.q, tile.r, target.q, target.r);
    }
    
    // 国际事件决策（人格驱动）
    // 返回选项索引
    // ==================== 智能事件决策 ====================
    // 基于局势分析 + 敌方预测 + 人格修正的综合决策
    makeWorldEventChoice(event, player, enemy) {
        const persona = this.getPersona();
        const baseBias = persona ? (persona.worldEventBias || 0.4) : 0.4;
        const options = event.options;
        if (!options || options.length === 0) return 0;

        // === 1) 局势评估 ===
        const myIncome = this._estimatePlayerIncome(player);
        const enemyIncome = this._estimatePlayerIncome(enemy);
        const myPower = this._estimatePlayerPower(player);
        const enemyPower = this._estimatePlayerPower(enemy);
        const powerRatio = enemyPower > 0 ? myPower / enemyPower : 2;
        const morale = player.morale || 0;
        const support = player.worldSupport || 0;
        const turn = this.game.turnNumber;

        // 绝望指数 — 越高越需要短期救命稻草
        const powerUrgency = 1 - Math.min(Math.max(powerRatio, 0), 2) / 2;
        const moraleUrgency = 1 - (Math.max(Math.min(morale, 150), -150) + 150) / 300;
        const supportSaturation = support < -50 ? 0.3 : (support > 50 ? 0.7 : 0.5); // 极低时再跌也无所谓
        const turnUrgency = Math.min((turn - 3) / 18, 1);  // 前期不急，后期短视
        const loanPressure = player.activeLoan ? 0.8 : 0;
        const urgency = Math.max(0, Math.min(1,
            powerUrgency * 0.35 + moraleUrgency * 0.25 + turnUrgency * 0.15 + loanPressure * 0.15 +
            (1 - supportSaturation) * 0.10
        ));

        // === 2) 预测敌方选择（双边事件专用） ===
        const isUnilateral = event.type === 'sanction' || event.type === 'aid';
        let predictedEnemyIdx = null;
        if (!isUnilateral && event.options) {
            predictedEnemyIdx = this._predictEnemyEventChoice(event, enemy, player);
        }

        // === 3) 评估每个选项 ===
        let bestScore = -Infinity;
        let bestIdx = 0;

        for (let i = 0; i < options.length; i++) {
            const opt = options[i];
            const eff = opt.effects;
            let score = 0;

            // — 基础打分 —
            // 支持度：弱者视为生命线（高urgency→高权重），强者可有可无
            score += (eff.support || 0) * (1.5 + powerUrgency * 1.5);
            // 士气：强者维持优势（低urgency→高权重），弱者已麻木
            score += (eff.morale || 0) * (1.3 - powerUrgency * 0.5);
            score += (eff.goldMod || 0) * 0.025 * (1 + urgency * 2); // 短期金钱 (1000金=25分)
            score += (eff.enemyMorale || 0) * 0.6;            // 削弱敌方士气
            // 敌方声望/金钱变化（制裁转移类效果）
            score -= (eff.enemySupport || 0) * 1.2;           // 敌获同情=己方劣势
            score -= (eff.enemyGold || 0) * 0.018;            // 赔款转移=损失
            score -= eff.enemyFreeUnit ? 28 : 0;              // 敌方获赠单位

            // — 风险 —
            if (eff.risk) {
                const riskChance = eff.risk.chance || 0;
                score -= Math.abs(eff.risk.support || 0) * riskChance * 2;
                score -= Math.abs(eff.risk.morale || 0) * riskChance * (1 + moraleUrgency);
                if (eff.risk.unitLoss) score -= eff.risk.unitLoss * riskChance * 25;
            }

            // — 行动封锁 (保留向后兼容) —
            if (eff.blockActions) {
                const hasTargets = this._hasValuableActions(player);
                score -= hasTargets ? 40 : 5;
            }

            // — 收入归零：价值=放弃的本回合收入 (强者天然更痛)
            if (eff.incomeZero) {
                score -= myIncome * 0.008;
            }
            // — 收入倍率 —
            if (eff.incomeMult) {
                score += myIncome * (eff.incomeMult - 1) * 0.008;
            }

            // — 持续治疗效果：价值=伤兵缺口×加成率×回合 —
            if (eff.healRate && eff.healTurns) {
                const missingHP = player.units.reduce((s, u) => s + Math.max(0, u.stats.health - u.currentHealth), 0);
                score += missingHP * eff.healRate * eff.healTurns * 0.03;
            }

            // — 全局治疗 (healAll≥99=全满) —
            if (eff.healAll) {
                const missingHP = player.units.reduce((s, u) => s + Math.max(0, u.stats.health - u.currentHealth), 0);
                const cap = eff.healAll >= 99 ? missingHP : Math.min(missingHP, eff.healAll * player.units.length);
                score += cap * 0.10; // 1HP ≈ 0.10分
            }

            // — 免费单位 —
            if (eff.freeUnit) {
                const unitCost = (CONFIG.UNIT_TYPES[eff.freeUnit]?.cost || 600);
                score += unitCost * 0.035; // 免费单位价值略高于等值金币
            }

            // — 敌方天赋折扣（对己方不利）—
            if (eff.enemyTalentDiscount) {
                score -= 12 * (1 - urgency);
            }

            // — 移动减益 —
            if (eff.moveDebuff && eff.moveDebuffTurns) {
                const groundUnits = player.units.filter(u => u.stats.type !== 'AIR').length;
                score -= groundUnits * eff.moveDebuff * eff.moveDebuffTurns * 4;
            }
            // — 招募封锁 —
            if (eff.recruitBlock && eff.recruitBlockTurns) {
                score -= eff.recruitBlock.length * eff.recruitBlockTurns * 4;
            }
            // — 收入Buff —
            if (eff.incomeBuff && eff.incomeBuffTurns) {
                score += myIncome * eff.incomeBuff * eff.incomeBuffTurns * 0.018;
            }

            // — 双方博弈：预测敌选 → 组合效果 —
            if (!isUnilateral && predictedEnemyIdx !== null) {
                const enemyKey = options[predictedEnemyIdx]?.key;
                const comboKey = `${opt.key}_${enemyKey}`;
                const combo = event.combos ? event.combos[comboKey] : null;
                if (combo) {
                    score += (combo.support || 0) * 1.5;
                    score += (combo.morale || 0) * (1 + moraleUrgency);
                    if (combo.unitCostMod && combo.unitCostMod > 0) score -= 35;
                    if (combo.unitCostMod && combo.unitCostMod < 0) score += 30;
                    // 拒绝方惩罚（不对称博弈核心）
                    if (combo.rejectPenalty) {
                        const rp = combo.rejectPenalty;
                        const refuseKeys = ['reject', 'refuse', 'deny', 'print', 'might', 'hoard'];
                        if (refuseKeys.includes(opt.key)) {
                            let pMult = 1.0;
                            if (support < -60) pMult = 2.0;
                            else if (support < -30) pMult = 1.6;
                            else if (support < 0) pMult = 1.3;
                            pMult += Math.max(0, (player.betrayalCount || 0)) * 0.15;
                            score -= Math.abs(rp.support || 0) * 2.5 * pMult;
                            score -= Math.abs(rp.morale || 0) * (1 + moraleUrgency);
                            score -= Math.abs(rp.goldMod || 0) * 0.025;
                        }
                    }
                }
                // 拒绝方单独惩罚 + 接受方道义回报
                if (event.rejectWhileOtherAccepts) {
                    const refuseKeys = ['reject', 'refuse', 'deny', 'print', 'might', 'hoard'];
                    const acceptKeys = ['accept', 'sign', 'stabilize', 'peace', 'admit', 'share'];
                    if (refuseKeys.includes(opt.key) && acceptKeys.includes(enemyKey)) {
                        // 声誉惩罚阶梯化：低声望时拒绝代价更大
                        let penaltyMult = 1.0;
                        if (support < -60) penaltyMult = 2.0;
                        else if (support < -30) penaltyMult = 1.6;
                        else if (support < 0) penaltyMult = 1.3;
                        penaltyMult += Math.max(0, (player.betrayalCount || 0)) * 0.15;
                        score -= Math.abs(event.rejectWhileOtherAccepts) * 2.5 * penaltyMult;
                    }
                    // 自己接受、敌方拒绝 → 获道义制高点
                    if (acceptKeys.includes(opt.key) && refuseKeys.includes(enemyKey) && event.acceptWhileOtherRejects) {
                        const ab = event.acceptWhileOtherRejects;
                        score += (ab.support || 0) * 2.5;
                        score += (ab.morale || 0) * (1 + moraleUrgency);
                    }
                }
            }

            // — 人格修正（乘性调整）—
            const personalityMod = this._calcPersonalityMod(opt.key, event.id, baseBias);
            score *= personalityMod;

            // — 局势专项 —
            // 裁军：贷款反攻窗口绝不接受（收入归零=致命）
            if (event.id === 'disarmament' && this._loanAggressionTurns > 0 && opt.key === 'accept') score = -999;
            if (event.id === 'financial_summit' && player.talents.economy >= 2 && opt.key === 'stabilize') score *= 1.3;
            // 制裁事件：己方是优势方时硬扛有吸引力（但有代价）
            if (event.type === 'sanction' && powerRatio > 1.5 && ['defy', 'refuse'].includes(opt.key)) score *= 1.25;
            // 制裁事件：己方被碾压时，拒绝制裁雪上加霜
            if (event.type === 'sanction' && powerRatio < 0.5 && ['defy', 'refuse'].includes(opt.key)) score *= 0.6;
            // 援助事件：己方是劣势方时接受更有吸引力
            if (event.type === 'aid' && powerRatio < 0.6 && opt.key === 'accept') score *= 1.4;
            // 援助事件：拒绝援助（自尊）在优势时更有吸引力
            if (event.type === 'aid' && powerRatio > 1.5 && opt.key === 'refuse') score *= 1.2;

            if (score > bestScore) { bestScore = score; bestIdx = i; }
        }

        return bestIdx;
    }

    // 估算玩家收入
    _estimatePlayerIncome(player) {
        if (player.calculateEstimatedIncome) {
            const est = player.calculateEstimatedIncome(this.game.map);
            return est.total || 0;
        }
        return 0;
    }

    // 估算玩家综合实力（多维归一化，与 _calcStrength 公式对齐）
    _estimatePlayerPower(player) {
        const military = player.units.reduce((s, u) => s + (u.stats?.cost || 150) * (u.currentHealth / (u.stats?.health || 10)), 0);
        const income = this._estimatePlayerIncome(player);
        const sMil  = military / 60;
        const sEco  = income / 18;
        const sMor  = ((player.morale || 0) + 200) / 3.2;
        const sGold = (player.money || 0) / 50;
        const sSup  = ((player.worldSupport || 0) + 100) / 2.5;
        return sMil * 0.35 + sEco * 0.25 + sMor * 0.20 + sGold * 0.10 + sSup * 0.10;
    }

    // 是否有值得行动的目标（用于评估blockActions代价）
    _hasValuableActions(player) {
        return player.units.some(u => {
            const tile = this.game.map.getTileAt(u);
            if (!tile) return false;
            const enemies = this.game.map.getTilesInRange(tile.q, tile.r, u.stats.range || 1)
                .filter(t => t.units && t.units.some(eu => eu.owner !== player.id));
            return enemies.length > 0;
        });
    }

    // 预测敌方事件选择
    _predictEnemyEventChoice(event, enemy, myPlayer) {
        const enemyPersona = this.game.assignedPersonalities
            ? CONFIG.AI_PERSONALITIES[this.game.assignedPersonalities[enemy.id]]
            : null;
        const enemyBias = enemyPersona ? (enemyPersona.worldEventBias || 0.4) : 0.4;
        const enemyIncome = this._estimatePlayerIncome(enemy);
        const myIncome = this._estimatePlayerIncome(myPlayer);
        let adjBias = enemyBias;
        if (myIncome > 0 && enemyIncome / myIncome < 0.4) adjBias += 0.2;
        if (enemy.activeLoan) adjBias -= 0.15;
        adjBias = Math.max(0, Math.min(1, adjBias));

        // 敌方实力紧急度（用于驱动自然选择倾向）
        const enemyPower = this._estimatePlayerPower(enemy);
        const myPower = this._estimatePlayerPower(myPlayer);
        const enemyRatio = myPower > 0 ? enemyPower / myPower : 2;
        const enemyPowerUrgency = 1 - Math.min(Math.max(enemyRatio, 0), 2) / 2;

        const options = event.options;
        let best = 0, bestV = -Infinity;
        for (let i = 0; i < options.length; i++) {
            const eff = options[i].effects;
            // 自然权重：弱者看重声望，强者看重士气
            const natSupW = 1.5 + enemyPowerUrgency * 1.5;
            const natMorW = 1.3 - enemyPowerUrgency * 0.5;
            let v = (eff.support || 0) * natSupW +
                    (eff.morale || 0) * natMorW +
                    (eff.goldMod || 0) * 0.025 +
                    (eff.enemyMorale || 0) * 0.5;
            if (eff.risk) v -= Math.abs(eff.risk.support || 0) * (eff.risk.chance || 0) * 2;
            if (eff.blockActions) v -= 15;
            if (eff.incomeZero) v -= enemyIncome * 0.008;
            if (eff.incomeMult) v += enemyIncome * (eff.incomeMult - 1) * 0.008;
            // 敌方获赠单位/金钱对己方不利
            v -= (eff.enemySupport || 0) * 1.0;
            v -= (eff.enemyGold || 0) * 0.018;
            v -= eff.enemyFreeUnit ? 20 : 0;
            if (eff.recruitBlock && eff.recruitBlockTurns) v -= eff.recruitBlock.length * eff.recruitBlockTurns * 3;
            if (eff.incomeBuff && eff.incomeBuffTurns) v += enemyIncome * eff.incomeBuff * eff.incomeBuffTurns * 0.018;
            if (eff.healAll) {
                const missingHP = enemy.units.reduce((s, u) => s + Math.max(0, u.stats.health - u.currentHealth), 0);
                const cap = eff.healAll >= 99 ? missingHP : Math.min(missingHP, eff.healAll * enemy.units.length);
                v += cap * 0.10;
            }
            if (eff.freeUnit) {
                const unitCost = (CONFIG.UNIT_TYPES[eff.freeUnit]?.cost || 600);
                v += unitCost * 0.035;
            }
            // 人格偏好（叠加在自然权重之上）
            if (enemyBias > 0.65 && ['accept', 'sign', 'stabilize', 'share', 'peace', 'comply', 'pay'].includes(options[i].key)) v += 10;
            if (enemyBias < 0.35 && ['reject', 'might', 'refuse', 'print', 'defy', 'hoard'].includes(options[i].key)) v += 10;
            if (v > bestV) { bestV = v; best = i; }
        }
        return best;
    }

    // 人格修正系数（乘性，避免加性碾压）
    _calcPersonalityMod(optKey, eventId, bias) {
        const isAggressive = ['reject', 'refuse', 'deny', 'print', 'might', 'hoard', 'defy'].includes(optKey);
        const isCooperative = ['accept', 'sign', 'stabilize', 'share', 'peace', 'admit', 'comply', 'ceasefire'].includes(optKey);
        if (bias > 0.65 && isCooperative) return 1.25;   // 外交型偏好合作
        if (bias > 0.65 && isAggressive) return 0.75;     // 外交型厌恶激进
        if (bias < 0.35 && isAggressive) return 1.25;     // 激进型偏好激进
        if (bias < 0.35 && isCooperative) return 0.75;    // 激进型厌恶合作
        return 1.0;
    }
    
    delay(ms) {
        // 如果已经负债，更倾向获取短期利益
        if (player.activeLoan) {
            adjustedBias -= 0.15;
        }
        adjustedBias = Math.max(0, Math.min(1, adjustedBias));

        // 计算每个选项的得分
        let scores = [];
        for (let i = 0; i < options.length; i++) {
            const opt = options[i];
            let score = 0;

            // 声望影响（权重=adjustedBias）
            score += adjustedBias * (opt.effects.support || 0) * 2;

            // 士气影响（权重=1-adjustedBias）
            score += (1 - adjustedBias) * (opt.effects.morale || 0) * 1.5;

            // 金钱影响
            score += (opt.effects.goldMod || 0) * 0.02;

            // 敌方士气变化
            score += (opt.effects.enemyMorale || 0) * (1 - adjustedBias) * 0.8;

            // 风险惩罚（AI规避高风险）
            if (opt.effects.risk) {
                const expectedLoss = (opt.effects.risk.support || 0) * (opt.effects.risk.chance || 0);
                score -= Math.abs(expectedLoss) * adjustedBias * 1.2;
                const expectedMorale = (opt.effects.risk.morale || 0) * (opt.effects.risk.chance || 0);
                score -= Math.abs(expectedMorale) * 0.3;
                // 单位损失非常严重
                if (opt.effects.risk.unitLoss) {
                    score -= (opt.effects.risk.unitLoss * opt.effects.risk.chance) * 30;
                }
            }

            // 人格特别偏好（5种人格各自的事件响应风格）
            if (this.personality === 'ECONOMY_EMPIRE') {
                // 经济帝国：高度重视国际合法性与经济稳定
                // 合作：签协议、稳定货币、接纳、开放、禁运、赔款
                if (['sign', 'accept', 'stabilize', 'share', 'comply', 'pay', 'peace'].includes(opt.key)) score += 16;
                if (['refuse', 'deny', 'reject', 'might', 'print', 'defy', 'hoard'].includes(opt.key)) score -= 13;
            } else if (this.personality === 'ARMOR_RUSH') {
                // 装甲闪电战：军事优先，短期利益至上，无所谓声望
                if (['reject', 'might', 'refuse', 'defy', 'deny', 'print'].includes(opt.key)) score += 13;
                // 但极其厌恶损失单位或削弱军事能力的行为
                if (['accept', 'comply', 'pay'].includes(opt.key)) score -= 10;
            } else if (this.personality === 'INFANTRY_TIDE') {
                // 人海战术：偏好宣传/人道主义路线，利用国际支持维持士气
                if (['peace', 'justice', 'accept', 'sign', 'share'].includes(opt.key)) score += 10;
                // 特种兵为核心精锐，避免裁军/禁运削弱突击力量
                if (['comply', 'pay'].includes(opt.key)) score -= 8;
                // 人海需要士气，拒绝严重打击士气的选择
                if (opt.effects && (opt.effects.morale || 0) < -20) score -= 10;
            } else if (this.personality === 'AIR_BLITZ') {
                // 空袭主导：进攻性空权至上，厌恶地面部队限制但不惧声望损失
                if (['reject', 'might', 'defy', 'refuse', 'deny'].includes(opt.key)) score += 13;
                // 禁运地面单位无所谓（反正主打空军），但禁运航空装备是死穴
                if (opt.key === 'accept' && opt.effects && opt.effects.recruitBlock) {
                    const blocks = opt.effects.recruitBlock || [];
                    if (blocks.includes('BOMBER') || blocks.includes('FIGHTER')) score -= 20;
                }
                // 轰炸机/战机是核心，禁止招募是致命的
            } else if (this.personality === 'ARTILLERY_FOCUS') {
                // 火力覆盖：务实主义，偏好稳定与远程压制
                // 稳定环境对炮兵阵地有利
                if (['stabilize', 'comply', 'ceasefire', 'peace'].includes(opt.key)) score += 12;
                // 火炮需要工业基础，避免经济崩溃
                if (['print', 'defy'].includes(opt.key)) score -= 12;
                // 禁运火炮设施 → 严重威胁
                if (opt.key === 'accept' && opt.effects && opt.effects.recruitBlock) {
                    const blocks = opt.effects.recruitBlock || [];
                    if (blocks.includes('ARTILLERY') || blocks.includes('LIGHT_ARTILLERY')) score -= 20;
                }
            } else if (this.personality === 'COMMANDO_OPS') {
                // 特种作战：暗影中的匕首，极端务实且无视声望
                if (['reject', 'defy', 'deny', 'might', 'hoard'].includes(opt.key)) score += 15;
                if (['comply', 'pay', 'accept', 'sign', 'peace'].includes(opt.key)) score -= 14;
                // 裁军/禁运步兵装备会削弱特种兵招募，绝对不行
                if (opt.key === 'accept' && opt.effects && opt.effects.recruitBlock) {
                    const blocks = opt.effects.recruitBlock || [];
                    if (blocks.includes('TANK') || blocks.includes('HEAVY_TANK') || blocks.includes('ARTILLERY') || blocks.includes('LIGHT_ARTILLERY')) score -= 25;
                }
                // 损害士气的选择 — 特种兵依赖高昂士气
                if (opt.effects && (opt.effects.morale || 0) < -10) score -= 12;
            } else if (this.personality === 'DIPLOMAT') {
                // 外交制胜：国际声望即生命线，绝对合作主义者
                if (['accept', 'sign', 'stabilize', 'share', 'comply', 'peace', 'pay', 'justice'].includes(opt.key)) score += 20;
                if (['reject', 'defy', 'deny', 'might', 'print', 'hoard', 'refuse'].includes(opt.key)) score -= 20;
                // 声望惩罚严重的选项 → 外交家无法承受
                if (opt.effects && (opt.effects.support || 0) < -15) score -= 30;
            } else if (this.personality === 'GUERRILLA') {
                // 游击战术：不规则战斗，偏好混乱与短期收益
                if (['reject', 'defy', 'refuse', 'deny', 'hoard', 'print'].includes(opt.key)) score += 13;
                // 讨厌赔款/禁运（缺乏正规工业基地，禁运轻炮/特种兵是致命的）
                if (['comply', 'pay'].includes(opt.key)) score -= 12;
                // 轻炮禁运 → 游击战核心武器被禁
                if (opt.key === 'accept' && opt.effects && opt.effects.recruitBlock) {
                    const blocks = opt.effects.recruitBlock || [];
                    if (blocks.includes('LIGHT_ARTILLERY') || blocks.includes('ARTILLERY')) score -= 25;
                }
                // 援助资金→游击队急需外部资源
                if (opt.effects && (opt.effects.goldMod || 0) >= 800) score += 10;
            } else if (this.personality === 'ELITE') {
                // 精兵路线：保存精锐力量，避免无谓消耗
                if (['stabilize', 'sign', 'peace', 'accept'].includes(opt.key)) score += 12;
                if (['print', 'might', 'defy'].includes(opt.key)) score -= 10;
                // 绝对避免损失单位 — 每一个精锐都极其宝贵
                if (opt.effects && opt.effects.risk && opt.effects.risk.unitLoss) score -= 50;
                // 裁军 → 精兵不能裁
                if (event.id === 'disarmament' && opt.key === 'accept') score -= 30;
            } else if (this.personality === 'SIEGE') {
                // 围城攻坚：合法的围城战，遵守交战规则
                if (['stabilize', 'peace', 'sign', 'comply'].includes(opt.key)) score += 12;
                if (['print', 'defy', 'might'].includes(opt.key)) score -= 12;
                // 火炮禁运 → 围城战失去核心打击力
                if (opt.key === 'accept' && opt.effects && opt.effects.recruitBlock) {
                    const blocks = opt.effects.recruitBlock || [];
                    if (blocks.includes('ARTILLERY') || blocks.includes('LIGHT_ARTILLERY')) score -= 30;
                }
                // 赔款 → 围城战需要大量炮兵预算
                if (['pay'].includes(opt.key)) score -= 15;
            }

            // 针对裁军事件：如果正处贷款反攻窗口，绝不接受裁军
            if (event.id === 'disarmament' && this._loanAggressionTurns > 0 && opt.key === 'accept') {
                score -= 100;
            }

            // 针对金融峰会：如果经济天赋高，偏向稳定
            if (event.id === 'financial_summit' && (player.talents.economy || 0) >= 2) {
                if (opt.key === 'stabilize') score += 12;
            }

            scores.push({ index: i, score });
        }

        // 选择最高分
        scores.sort((a, b) => b.score - a.score);
        return scores[0].index;
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
