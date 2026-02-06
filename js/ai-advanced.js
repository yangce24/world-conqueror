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
        ARTILLERY: 25,
        BOMBER: 12
    },

    FRAGILE_COVER_BONUS: 70,

    // 远程单位专用调参：威胁封顶、火力支援奖励、靠前加成
    FRAGILE_MAX_THREAT: {
        ARTILLERY: 60,
        BOMBER: 80
    },

    FRAGILE_FIRE_SUPPORT_BONUS: {
        ARTILLERY: 60,
        BOMBER: 120
    },

    // 每向前一格的靠前加成（会乘以 (6 - distToEnemyBase)）
    FRAGILE_PROXIMITY_BONUS: 25,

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
        THRESHOLD: 2
    },

    COMBAT: {
        KILL_BONUS_MULTIPLIER: 0.35,
        RANGED_ATTACK_BONUS: 70,
        VALUE_EXCHANGE_WEIGHT: 2.5,
        SPLASH_WEIGHT: 1.1,
        ABORT_ATTACK_THRESHOLD: -60
    }
};

// 远程单位在战斗预测中额外获得的远程输出奖励（鼓励安全远程消耗）
AI_MOVE_COMBAT_CONFIG.COMBAT.FRAGILE_RANGED_BONUS = {
    ARTILLERY: 20,
    BOMBER: 80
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
    MIN_WEIGHT: 0.3,
    FRONTLINE_THRESHOLD: 1.2,
    EMERGENCY_THRESHOLD: 1.8
};
// 城市周边各兵种威胁权重（>=1 表示比默认更危险）
AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS = {
    INFANTRY: 2.0,
    TANK: 1.2,
    HEAVY_TANK: 1.6,
    ARTILLERY: 1.5,
    BOMBER: 1.3,
    FIGHTER: 1.1
};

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
            stats: { ...unit.stats }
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
        const attackCost = ['ARTILLERY', 'BOMBER'].includes(unit.type) ? 2 : 1;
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
        const attackValue = this.evaluateAttackOpportunity(influenceMap);
        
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
        if (baseThreat > 70 && gamePhase !== 'early') {
            this.currentMode = this.modes.DEFEND;
            return this.createStrategicPlan('DEFEND', { baseThreat, expansionValue, attackValue, forceRatio, economyInfo, gamePhase }, target, '基地受到严重威胁');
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
        
        // 【新增】经济优势时更主动进攻
        if (economyInfo.incomeRatio > 1.3 || economyInfo.myMoney > 800) {
            // 经济优势明显，应该更积极招募和进攻
            
                this.currentMode = this.modes.ATTACK_CITY;
                return this.createStrategicPlan('ATTACK_CITY', { 
                    attackValue, forceRatio, baseThreat, expansionValue, 
                    aggressive: true, economyAdvantage: true, economyInfo, gamePhase 
                }, target, `经济优势(收入${economyInfo.incomeRatio.toFixed(1)}x, 金钱${economyInfo.myMoney})，积极进攻！`);
            
        }
        
        // 【优势进攻】军力优势时更主动进攻
        if (forceRatio > 1.2) {
            // 明显优势时（1.5倍以上），全力进攻
            if (forceRatio > 1.5) {
                this.currentMode = this.modes.ATTACK_CITY;
                return this.createStrategicPlan('ATTACK_CITY', { attackValue, forceRatio, baseThreat, expansionValue, aggressive: true, economyInfo, gamePhase }, target, `军力大优势(${forceRatio.toFixed(1)}x)，全力进攻！`);
            }
            // 中等优势时（1.2-1.5倍），优先进攻
            if (attackValue > 40 || forceRatio > 1.3) {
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
        // 优先找中立城市
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        if (neutralCities.length > 0) {
            // 找离我方单位最近的中立城市
            const myUnits = this.game.players[this.playerId].units;
            let bestCity = null;
            let minDist = Infinity;
            
            for (const city of neutralCities) {
                for (const unit of myUnits) {
                    const tile = this.getUnitTile(unit);
                    if (!tile) continue;
                    const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                    if (dist < minDist) {
                        minDist = dist;
                        bestCity = city;
                    }
                }
            }
            if (bestCity) return bestCity;
        }
        
        // 然后找敌方城市：按局部敌我兵力比（threat.my / (threat.enemy+1)）以及距离/战略价值排序
        const enemyCities = this.game.map.tiles.filter(t => t.isCity && t.owner === 1 - this.playerId);
        if (enemyCities.length > 0) {
            // 预计算我方单位位置用于距离评分
            const myUnits = this.game.players[this.playerId].units;

            const scored = enemyCities.map(city => {
                const threat = influenceMap ? influenceMap.getThreat(city) : { my: 0, enemy: 0 };
                const ratio = (threat.my + 1) / (threat.enemy + 1); // 更高表示我方局部优势

                // 距离度量：优先使用“距我方基地”的距离以评估战略可达性
                let minDist = Infinity;
                const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                if (myBase) {
                    minDist = Utils.hexDistance(city.q, city.r, myBase.q, myBase.r);
                } else {
                    // 回退：使用最近我方单位的距离
                    for (const unit of myUnits) {
                        const tile = this.getUnitTile(unit);
                        if (!tile) continue;
                        minDist = Math.min(minDist, Utils.hexDistance(tile.q, tile.r, city.q, city.r));
                    }
                }
                if (!isFinite(minDist)) minDist = 20;

                // 战略价值加分：基地 > 城市
                const strategicVal = city.isBase ? 200 : (city.isCity ? 100 : 0);

                // 组合评分：权重可后续参数化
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
        if (!myBase) return 0;
        
        let threat = 0;
        const enemies = this.game.players[1 - this.playerId].units;
        
        enemies.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            
            const dist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
            const threatRange = enemy.stats.movement + (enemy.stats.range || 1);
            
            if (dist <= threatRange + 2) {
                // 距离越近威胁越高
                let unitThreat = (threatRange + 3 - dist) * 15;
                
                // 按兵种权重调整威胁（步兵仍然最高，但其它作战单位也会被考虑）
                const unitThreatWeight = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                unitThreat *= unitThreatWeight;
                
                // 高攻击力单位威胁高
                unitThreat += enemy.stats.attack * 0.5;
                
                threat += unitThreat;
            }
        });
        
        // 检查占领进度
        if (myBase.capturingPlayer === 1 - this.playerId) {
            threat += myBase.captureProgress * 10;
        }
        
        return Math.min(100, threat);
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
        
        let value = 0;
        
        // 检查敌方基地防守强度
        const threat = influenceMap.getThreat(enemyBase);
        if (threat.my > threat.enemy * 1.2) {
            value += 40; // 我方有优势
        }
        
        // 检查我方重装力量
        const myUnits = this.game.players[this.playerId].units;
        const heavyCount = myUnits.filter(u => u.type === 'HEAVY_TANK' || u.type === 'TANK').length;
        const rangedCount = myUnits.filter(u => u.type === 'ARTILLERY' || u.type === 'BOMBER').length;
        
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
            if (tile.isBase) income = CONFIG.INCOME.BASE;
            else if (tile.isCity) income = CONFIG.INCOME.CITY;
            else income = tile.income || 0;
            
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
        switch (mode) {
            case 'DEFEND':
                return {
                    TANK: 0.20,
                    ARTILLERY: 0.18,
                    FIGHTER: 0.10,
                    INFANTRY: 0.15,
                    HEAVY_TANK: 0.22,
                    BOMBER: 0.18
                };
            case 'EXPAND':
                return {
                    INFANTRY: 0.30,
                    TANK: 0.20,
                    FIGHTER: 0.15,
                    BOMBER: 0.12,
                    ARTILLERY: 0.10,
                    HEAVY_TANK: 0.10
                };
            case 'ATTACK_CITY':
                return {
                    TANK: 0.15,
                    INFANTRY: 0.20,  // 需要步兵占领
                    BOMBER: 0.20,
                    HEAVY_TANK: 0.22,
                    FIGHTER: 0.11,
                    ARTILLERY: 0.12
                };
            case 'PRESSURE':
            default:
                return {
                    TANK: 0.18,
                    FIGHTER: 0.15,
                    BOMBER: 0.22,
                    INFANTRY: 0.12,
                    HEAVY_TANK: 0.22,
                    ARTILLERY: 0.15
                };
        }
    }
    
    // 获取目标优先级
    getTargetPriority(mode) {
        switch (mode) {
            case 'DEFEND':
                return { defendBase: 1.0, eliminateThreats: 0.8, holdPosition: 0.6 };
            case 'EXPAND':
                return { captureNeutral: 1.0, captureEnemy: 0.6, defend: 0.4 };
            case 'ATTACK_CITY':
                return { attackBase: 1.0, eliminateDefenders: 0.9, capture: 0.7 };
            case 'PRESSURE':
            default:
                return { damage: 0.8, position: 0.7, economy: 0.6 };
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
            FIGHTER: 80,
            BOMBER: 120
        };

        // 每类单位针对反击惩罚的缩放（可微调）
        this.unitEpsilon = {
            INFANTRY: 1.5,
            TANK: 1.8,
            HEAVY_TANK: 2.2,
            ARTILLERY: 2.5,
            FIGHTER: 1.9,
            BOMBER: 2.0
        };

        // 城市/远程相关额外奖励（统一管理，防止多处叠加）
        this.cityDefenderAttackBonus = 25;   // 对城市守军的普通打击奖励
        this.cityDefenderKillBonus = 20;     // 击杀城市守军额外奖励
        this.remoteAttackBonus = 20;         // 远程攻击通用奖励
        // 对城市守军 + 远程 + 击杀三者的叠加上限（禁止三重叠加）
        this.cityExtraCap = this.cityDefenderAttackBonus + this.cityDefenderKillBonus; // 25+20=45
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
            
            // Material
            material += value;
            
            // HP Remaining
            hpRemaining += value * hpRatio;
            
            // Position Value（需要找到单位位置）
            const tiles = state.tiles || [];
            for (const tile of tiles) {
                if (tile.units && tile.units.some(u => u.id === unit.id)) {
                    positionValue += this.getTilePositionValue(tile, unit.type);
                    break;
                }
            }
        }
        
        // Objective Value（领土控制）
        const tiles = state.tiles || [];
        for (const tile of tiles) {
            if (tile.owner === playerId) {
                if (tile.isBase) objectiveValue += 150;
                else if (tile.isCity) objectiveValue += 80;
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
        
        // 计算攻击者地形攻击加成
        let attackBonus = 0;
        if (attackerTile && CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain]) {
            const bonuses = CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain];
            if (bonuses[attacker.type]) {
                attackBonus = bonuses[attacker.type];
            }
        }
        
        // 计算防御者地形防御加成
        let defenseBonus = 0;
        if (defenderTile.isBase) defenseBonus = 1.2;
        else if (defenderTile.terrain === 'mountain') defenseBonus = 0.8;
        else if (defenderTile.terrain === 'forest') defenseBonus = 0.3;
        else if (defenderTile.isCity) defenseBonus = 0.4;
        
        // 计算实际攻击力和防御力
        const effectiveAttack = attacker.stats.attack * attackerEfficiency * (1 + attackBonus);
        const effectiveDefense = defender.stats.defense * defenderEfficiency * (1 + defenseBonus);
        
        // 计算伤害
        const damage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));
        
        // 计算距离和是否远程
        const distance = Utils.hexDistance(attackerTile.q, attackerTile.r, defenderTile.q, defenderTile.r);
        const range = attacker.stats.range || 1;
        const isRangedAttack = range > 1 && distance > 1;
        
        // 判断是否能击杀
        const canKill = damage >= defender.currentHealth;
        
        // 计算反击伤害
        let counterDamage = 0;
        const isArtillery = attacker.type === 'ARTILLERY';
        const shouldCounter = !isRangedAttack && !(isArtillery && canKill);
        
        if (shouldCounter) {
            const effectiveCounterAttack = defender.stats.attack * defenderEfficiency;
            const attackerDefense = attacker.stats.defense * attackerEfficiency;
            
            let counterMultiplier = 0.6;
            let defenseMultiplier = 0.4;
            if (defender.type === 'ARTILLERY' || defender.type === 'BOMBER') {
                counterMultiplier = 0.3;
                defenseMultiplier = 0.2;
            }
            counterDamage = Math.max(1, Math.round(effectiveCounterAttack * counterMultiplier - attackerDefense * defenseMultiplier));
        }
        
        // 计算战后状态
        const defenderHPAfter = Math.max(0, defender.currentHealth - damage);
        const attackerHPAfter = Math.max(0, attacker.currentHealth - counterDamage);
        
        // 计算价值交换（单位价值 = 费用 × 血量比例）
        const defenderValueLost = (damage / defender.stats.health) * defender.stats.cost;
        const attackerValueLost = (counterDamage / attacker.stats.health) * attacker.stats.cost;
        const valueExchange = defenderValueLost - attackerValueLost;
        
        // 计算溅射伤害（轰炸机）
        let splashDamage = 0;
        let splashTargets = 0;
        if (attacker.stats.areaAttack && defenderTile.units) {
            defenderTile.units.forEach(unit => {
                if (unit !== defender && unit.owner !== attacker.owner) {
                    splashDamage += Math.max(1, Math.round(damage * 0.40));
                    splashTargets++;
                }
            });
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
        const attackRange = unit.stats.range || 1;
        return movement + attackRange;
    }
    
    // 计算单位能否攻击到目标（考虑移动）
    canReachAndAttack(unit, unitTile, targetTile) {
        const distance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        const range = unit.stats.range || 1;
        const movement = unit.movementLeft;
        
        // 直接在攻击范围内
        if (distance <= range) {
            const requiredMovement = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
            return movement >= requiredMovement;
        }
        
        // 需要移动后攻击
        const requiredMovement = distance - range;
        const attackCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
        return movement >= requiredMovement + attackCost;
    }
    
    // 找到攻击目标的最佳位置
    findBestAttackPosition(unit, unitTile, targetTile) {
        const range = unit.stats.range || 1;
        const movement = unit.movementLeft;
        const attackCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
        
        let bestPosition = null;
        let bestScore = -Infinity;
        
        // 如果已经在范围内，检查当前位置
        const currentDist = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
        if (currentDist <= range && movement >= attackCost) {
            bestPosition = unitTile;
            bestScore = this.evaluateAttackPosition(unitTile, unit.type);
        }
        
        // 搜索所有可能的攻击位置
        for (const tile of this.game.map.tiles) {
            const distToTarget = Utils.hexDistance(tile.q, tile.r, targetTile.q, targetTile.r);
            if (distToTarget > range || distToTarget === 0) continue;
            
            const distFromUnit = Utils.hexDistance(unitTile.q, unitTile.r, tile.q, tile.r);
            const moveCost = this.calculateMoveCost(unit, unitTile, tile);
            
            if (moveCost + attackCost > movement) continue;
            if (!this.game.map.isPassable(tile, unit)) continue;
            
            const score = this.evaluateAttackPosition(tile, unit.type) - moveCost * 2;
            if (score > bestScore) {
                bestScore = score;
                bestPosition = tile;
            }
        }
        
        return bestPosition;
    }
    
    // 评估攻击位置的优劣
    evaluateAttackPosition(tile, unitType) {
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
        
        return score;
    }
    
    // 计算移动代价（简化版A*）
    calculateMoveCost(unit, from, to) {
        const distance = Utils.hexDistance(from.q, from.r, to.q, to.r);
        // 简化：按直线距离计算，山地和森林额外代价
        let baseCost = distance;
        if (to.terrain === 'mountain' && (unit.type === 'TANK' || unit.type === 'HEAVY_TANK' || unit.type === 'ARTILLERY')) {
            baseCost += 1;
        }
        if (to.terrain === 'forest' && (unit.type === 'TANK' || unit.type === 'HEAVY_TANK')) {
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
        
        // 基础战斗力
        const basePower = unit.stats.attack * efficiency + unit.stats.defense * efficiency * 0.5;
        
        // 特殊能力加成
        let specialBonus = 1.0;
        if (unit.stats.range > 1) specialBonus += 0.3; // 远程优势
        if (unit.stats.areaAttack) specialBonus += 0.4; // 范围攻击
        if (unit.stats.killRefund) specialBonus += 0.2; // 连击能力
        if (unit.type === 'INFANTRY') specialBonus += 0.5; // 占领能力
        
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
                if (tile.isBase) income += CONFIG.INCOME.BASE;
                else if (tile.isCity) income += CONFIG.INCOME.CITY;
                else income += tile.income || 0;
            }
        });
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
                if (unit.type === 'INFANTRY' && dist <= 3) hasInfantryNearby = true;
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
                if (unit.type === 'INFANTRY' && dist <= 2) score -= 30;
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
                if (neighbor.terrain === 'water' && !['FIGHTER', 'BOMBER'].includes(unit.type)) {
                    continue; // 无法通过
                }
                if (neighbor.terrain === 'mountain' && ['TANK', 'HEAVY_TANK', 'ARTILLERY'].includes(unit.type)) {
                    moveCost = 2;
                }
                if (neighbor.terrain === 'forest' && ['TANK', 'HEAVY_TANK'].includes(unit.type)) {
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
            if (tile.terrain === 'water') return;
            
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
            
            for (const defender of enemyUnits) {
                const defenderTile = this.getUnitTile(defender);
                if (!defenderTile) continue;
                
                // 检查是否能攻击到
                if (!this.combatCalc.canReachAndAttack(attacker, attackerTile, defenderTile)) {
                    continue;
                }
                
                // 找到最佳攻击位置
                const bestPos = this.combatCalc.findBestAttackPosition(attacker, attackerTile, defenderTile);
                if (!bestPos) continue;
                
                // 预测战斗结果
                const prediction = this.combatCalc.predictCombat(attacker, defender, bestPos, defenderTile);
                
                // 计算攻击优先级分数
                const priority = this.calculateAttackPriority(attacker, defender, prediction, defenderTile, influenceMap);
                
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
    calculateAttackPriority(attacker, defender, prediction, defenderTile, influenceMap) {
        let priority = 0;
        
        // 1. 能击杀的优先（+500）
        if (prediction.canKill) {
            priority += 500;
            // 击杀高价值目标更优先
            priority += defender.stats.cost / 10;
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
        
        // 8. 集火加成（如果目标已经被其他单位选为目标）
        // 这会在resolveAttackConflicts中处理
        
        // 9. 溅射伤害加成
        if (prediction.splashTargets > 0) {
            priority += prediction.splashDamage * 0.5;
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
                
                const bestPos = this.combatCalc.findBestAttackPosition(unit, unitTile, targetTile);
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
            const range = bomber.stats.range || 2;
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
            if (distToTarget > range) continue; // 必须能攻击目标
            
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
            
            // 2. 生成占领动作（仅步兵）
            if (unit.type === 'INFANTRY') {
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
        const range = unit.stats?.range || 1;
        const movement = unit.stats?.movement || 2;
        
        // 获取可到达的位置
        const reachableTiles = this.getReachableTiles(state, unit, unitTile, movement);
        
        for (const moveTile of reachableTiles) {
            for (const enemy of enemyUnits) {
                const enemyTile = this.findUnitTile(state, enemy);
                if (!enemyTile) continue;
                
                const dist = Utils.hexDistance(moveTile.q, moveTile.r, enemyTile.q, enemyTile.r);
                if (dist > range) continue;
                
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
                if (['HEAVY_TANK', 'BOMBER'].includes(enemy.type)) {
                    score += 50;
                }
                
                // 残血目标加成
                if (enemy.currentHealth < enemy.stats.health * 0.3) {
                    score += 100;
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
        const movement = unit.stats?.movement || 2;
        
        // 找可占领的城市/基地
        const capturableTiles = state.tiles.filter(tile => {
            if (!tile.isCity && !tile.isBase) return false;
            if (tile.owner === this.playerId) return false;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, tile.q, tile.r);
            return dist <= movement;
        });
        
        for (const tile of capturableTiles) {
            // 检查是否有敌军驻守
            const defenders = tile.units ? tile.units.filter(u => u.owner !== this.playerId) : [];
            
            let score = 0;
            
            // 基地占领（胜利条件）
            if (tile.isBase && tile.baseOwner !== this.playerId) {
                score = 10000; // 最高优先级
            } else if (tile.isCity) {
                score = 500; // 城市收益
                
                // 未被占领的中立城市更有价值
                if (tile.owner === null) {
                    score += 100;
                }
            }
            
            // 有敌军则需要战斗
            if (defenders.length > 0) {
                // 步兵对战斗单位占领风险高
                score -= defenders.length * 200;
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
        const movement = unit.stats?.movement || 2;
        const reachableTiles = this.getReachableTiles(state, unit, unitTile, movement);
        
        // 只生成战术意义的移动
        for (const tile of reachableTiles) {
            if (tile === unitTile) continue;
            if (tile.q === unitTile.q && tile.r === unitTile.r) continue;
            
            // 基础分：鼓励移动而不是原地不动
            let score = 10;
            
            // 根据战略模式评估移动价值
            switch (strategicContext.mode) {
                case 'DEFEND':
                    // 防守时向基地靠拢
                    const myBase = state.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                    if (myBase) {
                        const oldDist = Utils.hexDistance(unitTile.q, unitTile.r, myBase.q, myBase.r);
                        const newDist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                        score += (oldDist - newDist) * 30;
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
            
            // 步兵靠近可占领目标加分
            if (unit.type === 'INFANTRY') {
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
            
            // 地形加成
            if (tile.terrain === 'mountain') score += 20;
            else if (tile.terrain === 'forest') score += 10;
            else if (tile.isCity && tile.owner === this.playerId) score += 15;
            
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
        
        // 单位成本表
        const unitCosts = {
            INFANTRY: 100,
            TANK: 300,
            HEAVY_TANK: 500,
            ARTILLERY: 250,
            FIGHTER: 400,
            BOMBER: 600
        };
        
        // 根据战略模式确定招募优先级
        const priorities = strategicContext.productionPriority || {
            INFANTRY: 1.0,
            TANK: 0.8,
            HEAVY_TANK: 1.0,
            ARTILLERY: 0.6,
            FIGHTER: 0.4,
            BOMBER: 0.6
        };
        
        for (const tile of recruitTiles) {
            for (const [unitType, cost] of Object.entries(unitCosts)) {
                if (gold < cost) continue;

                // 火炮招募上限检查（使用 state 中当前部队计数，避免超招）
                if (unitType === 'ARTILLERY') {
                    try {
                        const artilleryLimit = (CONFIG.AI && CONFIG.AI.ARTILLERY_RECRUIT_LIMIT) || 8;
                        const currentArtillery = (player.units || []).filter(u => u.type === 'ARTILLERY').length;
                        if (currentArtillery >= artilleryLimit) continue; // 达到上限，不再生成火炮招募动作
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

                // 若基地被占或有敌军在基地内，优先在基地周围1格城市/基地招募步兵与防守单位
                if (urgentDefense) {
                    try {
                        const myBase = state.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
                        if (myBase) {
                            const distToBase = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
                            if (distToBase <= 4) {
                                // 大幅提高该位置的招募评分，鼓励在基地周边招募
                                score += 500;
                                // 优先招募步兵用于清城
                                if (unitType === 'INFANTRY') score += 200;
                                // 轻微提高火炮权重用于防守
                                if (unitType === 'ARTILLERY') score += 120;
                            }
                        }
                    } catch (e) {}
                }

                // 连续经济评价：贵兵在刚好买得起时惩罚较小
                const econBonus = Math.max(0, Math.min(2, (gold - cost) / cost));
                score += econBonus * 30; // 范围 0..60

                // 战略需求（调整）
                if (strategicContext.mode === 'DEFEND') {
                    if (['TANK', 'HEAVY_TANK'].includes(unitType)) score += 40;
                    if (unitType === 'ARTILLERY') score += 60; // 防守时火炮增加权重
                } else if (strategicContext.mode === 'ATTACK_CITY') {
                    if (unitType === 'INFANTRY') score += 40;
                    if (unitType === 'TANK') score += 20;
                } else if (strategicContext.mode === 'PRESSURE') {
                    if (unitType === 'TANK') score += 30;
                    if (unitType === 'BOMBER') score += 50;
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
                
                // 检查是否被占用
                if (neighbor.units && neighbor.units.length > 0) {
                    const hasEnemy = neighbor.units.some(u => u.owner !== this.playerId);
                    if (hasEnemy) continue;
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
        if (tile.terrain === 'water' && !['FIGHTER', 'BOMBER'].includes(unit.type)) {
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
    }

    // 允许 TaskSystem 访问 AdvancedAI 的记忆方法（若注入了 ai）
    getRememberedTask(unit) {
        if (this.ai && typeof this.ai.getRememberedTask === 'function') {
            return this.ai.getRememberedTask(unit);
        }
        return null;
    }
    
    // 生成任务列表
    generateTasks(influenceMap, evaluator) {
        this.tasks = [];
        
        // 0. 紧急防守任务（最高优先级） - 先生成防守任务以便锁定驻守单位，避免随后被撤退任务捕获
        this.generateEmergencyDefenseTasks(influenceMap);

        // 1. 残血单位撤退任务（保存战力）
        this.generateRetreatTasks(influenceMap);
        
        // 2. 己方城市防守任务（新增）
        this.generateCityDefenseTasks(influenceMap);
        
        // 3. 基地进攻任务（游戏目标）
        this.generateBaseAttackTasks(influenceMap);
        
        // 4. 高价值消灭任务
        this.generateEliminationTasks(influenceMap);
        
        // 5. 城市占领任务（敌方城市优先于中立）
        this.generateCaptureTasks(influenceMap);
        
        // 6. 战术推进任务
        this.generateAdvanceTasks(influenceMap);
        
        // 7. 经济扩张任务
        this.generateExpansionTasks(influenceMap);
        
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
                const baseCityDefend = 1500;
                const progressFactor = 10; // 原来是 20
                const maxProgressBonus = 300;
                const progressBonus = Math.min((city.captureProgress || 0) * progressFactor, maxProgressBonus);

                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: baseCityDefend + progressBonus,  // 平滑增长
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
                const baseBlockCapture = 1100; // 略微降低基础值
                const rawUrgency = Math.max(0, (5 - closest.dist));
                const urgency = Math.min(rawUrgency * 80 * closest.weight, 450);

                // 离我方基地越近优先级越高
                const distToMyBase = this.getDistanceToMyBase(city);
                const proximityBonus = Math.max(0, 8 - distToMyBase) * 40; // 每靠近一格+40，最多8格有效

                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: baseBlockCapture + urgency + proximityBonus,
                    target: city,
                    enemyUnit: closest.enemy,
                    enemyTile: closest.tile,
                    requiredUnits: 2,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER'],
                    reason: `附近敌军威胁(距离${closest.dist}, 类型=${closest.enemy.type})`
                });
            }
            
            // 城市正在被攻击 - 紧急支援
            if (isUnderAttack && !isBeingCaptured) {
                this.tasks.push({
                    type: 'DEFEND_CITY',
                    priority: 1750,  // 高优先级
                    target: city,
                    requiredUnits: 3,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'FIGHTER', 'BOMBER']
                });
            }
            // 城市受到较大威胁
            else if (threat.enemy > 30) {
                const threatLevel = threat.enemy / Math.max(threat.my, 1);
                
                // 城市威胁大但无防守 - 派遣防守
                if (!hasDefender && threatLevel > 1.5) {
                    this.tasks.push({
                        type: 'GARRISON_CITY',
                        priority: 1500 + threatLevel * 200,
                        target: city,
                        requiredUnits: 1,
                        unitTypes: ['TANK', 'INFANTRY', 'ARTILLERY']
                    });
                }
                // 城市有一定威胁 - 增援
                else if (threatLevel > 1.2) {
                    this.tasks.push({
                        type: 'REINFORCE_CITY',
                        priority: 1000 + threatLevel * 120,
                        target: city,
                        requiredUnits: 1,
                        unitTypes: ['TANK', 'HEAVY_TANK']
                    });
                }
            }
            // 附近有非步兵作战单位（加防御性检查以避免 ReferenceError）
            else if (Array.isArray(nearbyEnemies) && nearbyEnemies.some(n => n.enemy && n.enemy.type !== 'INFANTRY') && !hasDefender) {
                this.tasks.push({
                    type: 'GARRISON_CITY',
                    priority: 900,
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
                const threatPresent = (nearbyEnemyCount > 0) || (threat && threat.enemy > 20);

                if (nearbyFriendlyCount < friendlyThreshold && threatPresent) {
                    // 避免重复推送同一目标的驻防任务
                    const exists = this.tasks.some(t => t.target && t.target.q === city.q && t.target.r === city.r && ['GARRISON_CITY','DEFEND_CITY','REINFORCE_CITY'].includes(t.type));
                    if (!exists) {
                        const deficit = Math.max(1, friendlyThreshold - nearbyFriendlyCount);
                        const priority = 1000 + (20 - nearbyFriendlyCount) * 40 + (threat ? Math.min(300, Math.floor(threat.enemy)) : 0);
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
    
    // 紧急防守任务
    generateEmergencyDefenseTasks(influenceMap) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return;
        
        // 检查基地周围的敌方威胁
        const enemyUnits = this.game.players[1 - this.playerId].units;
        let baseThreats = [];
        
        enemyUnits.forEach(enemy => {
            const tile = this.getUnitTile(enemy);
            if (!tile) return;
            
            const dist = Utils.hexDistance(tile.q, tile.r, myBase.q, myBase.r);
            const threatRange = enemy.stats.movement + (enemy.stats.range || 1);

            // 放宽检测半径：在原有 threatRange 基础上增加缓冲，以便更早触发驻守
            const detectRadius = Math.max(threatRange + 4, 5); // 至少 5 格的检测范围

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
                    unitTypes: ['TANK', 'HEAVY_TANK', 'FIGHTER', 'BOMBER', 'ARTILLERY']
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
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY']
                });
            });
        }
        
        // 基地需要步兵驻守：如果没有守军并且附近有敌军，则触发驻防
        const baseHasInfantry = myBase.units && myBase.units.some(u => u.type === 'INFANTRY' && u.owner === this.playerId);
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

        if (!baseHasInfantry && (baseThreats.length > 0 || nearbyEnemyClose)) {
            this.tasks.push({
                type: 'GARRISON_BASE',
                priority: 1800,
                target: myBase,
                requiredUnits: 1,
                unitTypes: ['INFANTRY']
            });
        }

        // 为基地附近的高威胁目标强制调用炮兵/轰炸机进行消灭并标记为需要驻守（直到威胁清除）
        try {
            if (baseThreats.length > 0) {
                const myUnits = this.game.players[this.playerId].units || [];
                baseThreats.slice(0, 2).forEach(threat => {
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
                                forceHold: true
                            });
                            try { this.lockedUnitsForBase.add(this.getUnitId(u)); } catch (e) {}
                            assigned++;
                        }
                        if (assigned >= 2) break;
                    }
                });
            } else {
                this.lockedUnitsForBase.clear();
            }
        } catch (e) {}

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
        let basePriority = 1600;
        let capturePriority = 1400;
        
        // 根据敌方剩余城市数量调整基地攻击优先级：城市越多，直接攻基地的价值越低
        if (enemyCities > 0) {
            const penaltyPerCity = 500; // 每个敌方城市降低的优先级
            const maxPenalty = 1500;     // 最大惩罚上限，避免完全不攻
            const totalPenalty = Math.min(maxPenalty, enemyCities * penaltyPerCity);
            basePriority -= totalPenalty;
            capturePriority -= totalPenalty;
            if (enemyIsStrong) {
                console.log(`  敌方强度/城市多 (单位:${enemyUnits.length}, 金钱:${economyInfo.enemyMoney}, 城市:${enemyCities})，降低直接攻基地优先级 ${totalPenalty}`);
            } else {
                console.log(`  敌方城市数量(${enemyCities})使直接攻基地优先级降低 ${totalPenalty}`);
            }
        }
        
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
                    unitTypes: ['HEAVY_TANK', 'TANK', 'BOMBER', 'ARTILLERY']
                });
            }
            
            // 派步兵占领
            this.tasks.push({
                type: 'CAPTURE_BASE',
                priority: capturePriority + (canAttackBase ? 300 : 0),
                target: enemyBase,
                requiredUnits: 2,
                unitTypes: ['INFANTRY']
            });
        }
    }
    
    // 消灭敌军任务 - 更激进的攻击策略
    generateEliminationTasks(influenceMap) {
        const enemies = this.game.players[1 - this.playerId].units;
        const myUnits = this.game.players[this.playerId].units;
        
        // 【新增】评估敌方实力，决定是否优先消灭敌军
        const enemy = this.game.players[1 - this.playerId];
        const player = this.game.players[this.playerId];
        const economyInfo = this.strategicLayer.evaluateEconomy(player, enemy);
        const forceRatio = this.strategicLayer.calculateForceRatio(player, enemy);
        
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
                const proximityBonusNeutral = Math.max(0, 8 - distToMyBase) * 30;
                this.tasks.push({
                    type: 'CAPTURE_NEUTRAL',
                    priority: 700 + (isSafe ? 150 : 0) - distToMyBase * 10 + proximityBonusNeutral,
                    target: city,
                    requiredUnits: isSafe ? 2 : 2,  // 安全城市2个，其他1个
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
            
            // 先清除守军 - 最高优先级
            if (!isEmpty) {
                let bonus = 0;
                if (isRecentChange && wasMyCity) bonus += 600; // 强烈优先回夺
                this.tasks.push({
                    type: 'ATTACK_CITY',
                    priority: 1350 + (hasAdvantage ? 600 : 0) + (isNearby ? 400 : 0) + (isStrategic ? 400 : 0) + bonus,
                    target: city,
                    requiredUnits: 2,
                    unitTypes: ['TANK', 'HEAVY_TANK', 'ARTILLERY', 'BOMBER', 'FIGHTER'],
                    reason: isRecentChange && wasMyCity ? '易主城市：优先清除守军并回夺' : undefined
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
                    const reachBonus = closestInfantryDist <= 3 ? 500 : (closestInfantryDist <= 5 ? 300 : 0);

                const proximityBonusEnemy = Math.max(0, 10 - distToMyBase) * 35; // 更强的靠近加成（最多10格有效）
                let captureBonus = 0;
                if (isRecentChange && wasMyCity) captureBonus += 500; // 优先占回空城
                this.tasks.push({
                    type: 'CAPTURE_ENEMY_CITY',
                    priority: 1600 + (hasAdvantage ? 600 : 0) + (isNearby ? 400 : 0) + (isStrategic ? 400 : 0) + reachBonus + proximityBonusEnemy + captureBonus,
                    target: city,
                    requiredUnits: 2,
                    unitTypes: ['INFANTRY'],
                    reason: isRecentChange && wasMyCity ? `易主空城：优先回夺` : `占领敌方空城(经济打击)`
                });
            } else {
                // 有守军时优先级较低
                const proximityBonusEnemy2 = Math.max(0, 10 - distToMyBase) * 25;
                let recaptureBonus = 0;
                if (isRecentChange && wasMyCity) recaptureBonus += 500;
                this.tasks.push({
                    type: 'CAPTURE_ENEMY_CITY',
                    priority: 1000 + (hasAdvantage ? 600 : 0) + (isNearby ? 400 : 0) + (isStrategic ? 400 : 0) + proximityBonusEnemy2 + recaptureBonus,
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
            if (tile.terrain === 'water') return false;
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
                unitTypes: ['TANK', 'HEAVY_TANK', 'INFANTRY']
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
                        unitTypes: ['HEAVY_TANK', 'TANK', 'ARTILLERY', 'FIGHTER'],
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
            if (tile.terrain === 'water') return;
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
                if (tile.isBase) myIncome += CONFIG.INCOME.BASE;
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
        if (money < 500) {
            return null; // 不招募，存钱
        }
        
        return null;
    }
}

// ========== 7. 强力AI玩家（整合所有系统）==========
class AdvancedAI {
    constructor(game, playerId, difficulty = 'hard') {
        this.game = game;
        this.playerId = playerId;
        this.difficulty = difficulty;
        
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

        // 被锁定用于基地防守的单位集合（在基地周边威胁消除前不能撤退）
        this.lockedUnitsForBase = new Set(); // 存储 unitId

        // 记录城市归属变化（用于识别易主城市）
        this.previousCityOwners = new Map(); // key: "q,r" -> owner
        this.cityOwnerChangedTime = new Map(); // key: "q,r" -> turnNumber when changed
        this.cityOwnerPreviousOwner = new Map(); // key: "q,r" -> previous owner id
        // 可调窗口：若城市在最近N回合内易主，视为“易主城市”
        this.config.recentOwnerChangeWindow = 3;
        
        console.log(`[AdvancedAI V3.0] 初始化完成 - 玩家${playerId}, 难度${difficulty}`);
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
        // 检查记忆是否过期（最多保留两回合）
        const maxTurnsToKeep = 2;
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
            // 如果目标城市被敌方占领（我方曾占有但被夺走），也移除记忆
            if (targetTile.isCity && targetTile.owner !== null && targetTile.owner !== this.playerId) {
                this.unitTaskMemory.delete(unitId);
                return null;
            }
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
    async executeTurn() {
        const playerName = this.game.players[this.playerId].name;
        console.log(`\n========== ${playerName} AI回合开始 (V3.0) ==========`);
        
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
        
        // 3. 局势评估
        const positionScore = this.unifiedEvaluator.evaluate(
            this.beamSearch.stateSnapshot.createSimulationState(), 
            this.playerId
        );
        console.log(`✓ 综合评分: ${positionScore.toFixed(1)} (${this.getScoreDescription(positionScore)})`);
        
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
        
        // 6. 招募单位（使用战略层建议的优先级）
        await this.executeRecruitmentV3(strategicContext);
        
        // 7. 回合结束时再次调整单位顺序（保护脆弱单位）
        this.reorderUnitsForProtection();
        
        console.log(`========== ${playerName} AI回合结束 ==========\n`);
    }
    
    // ========== 执行 Beam Search 生成的行动计划 ==========
    async executeActionPlan(actionPlan, strategicContext) {
        console.log('\n--- 执行最优行动计划 ---');
        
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
        if (attackFrom && unit.movementLeft > 0 && action.targetTile) {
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
        if (unit.type !== 'INFANTRY') return;
        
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
        // 生成任务
        const tasks = this.taskSystem.generateTasks(this.influenceMap, this.evaluator);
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
        
        console.log(`\n--- 处理 ${remainingUnits.length} 个未行动单位 ---`);
        
        for (const unit of remainingUnits) {
            if (unit.movementLeft === 0) continue;
            
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) continue;
            
            // 【重要】检查步兵是否正在占领城市/基地，如果是则不要离开
            if (unit.type === 'INFANTRY' && this.isCapturingCity(unit, unitTile)) {
                console.log(`  步兵 at (${unitTile.q},${unitTile.r}) 正在占领，保持位置`);
                continue;  // 跳过这个单位，不要移动
            }
            
            console.log(`  处理单位: ${unit.type} at (${unitTile.q},${unitTile.r}), 移动力:${unit.movementLeft}`);
            
            // ========== 【新增】检查是否有记忆的目标 ==========
            const rememberedTask = this.getRememberedTask(unit);
            if (rememberedTask && unit.type === 'INFANTRY' && rememberedTask.taskType === 'CAPTURE_CITY') {
                const targetTile = rememberedTask.targetTile;
                const distToTarget = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
                
                // 如果目标仍然有效且在合理距离内，继续执行
                if (distToTarget > 0 && distToTarget <= 8) {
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
                    continue;  // 攻击后继续下一个单位
                }
            }
            
            // 根据战略模式决定默认行为
            switch (strategicContext.mode) {
                case 'DEFEND':
                    // 防守模式：但如果敌人很近就主动出击
                    const nearestEnemy = this.findNearestEnemy(unit, unitTile);
                    if (nearestEnemy && nearestEnemy.distance <= 3) {
                        await this.advanceTowardEnemy(unit, unitTile);
                    } else {
                        await this.moveTowardBase(unit, unitTile);
                    }
                    break;
                    
                case 'EXPAND':
                    // 扩张模式：【修改】步兵应分散去不同城市，而不是全去同一个目标
                    if (unit.type === 'INFANTRY') {
                        // 步兵优先找自己专属的安全中立城市
                        const safeCity = this.findSafeNeutralCity(unitTile);
                        if (safeCity) {
                            console.log(`    [扩张] 步兵前往中立城市 (${safeCity.q},${safeCity.r})`);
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
                    // 进攻/施压模式
                    // 检查是否是激进进攻模式（军力大优势时）
                    const isAggressive = strategicContext.context && strategicContext.context.aggressive;
                    const forceRatio = strategicContext.context ? strategicContext.context.forceRatio : 1;
                    const gamePhase = strategicContext.context ? strategicContext.context.gamePhase : 'mid';
                    
                    // 【改进】前期所有单位都优先支持占领，而不是直奔敌方
                    if (gamePhase === 'early') {
                        // 前期步兵必须去占领城市
                        if (unit.type === 'INFANTRY') {
                            const safeCity = this.findSafeNeutralCity(unitTile);
                            if (safeCity) {
                                console.log(`    [前期] 步兵前往中立城市 (${safeCity.q},${safeCity.r})`);
                                this.rememberUnitTask(unit, safeCity, 'CAPTURE_CITY');
                                this.recordTargetAssignment(unit, safeCity);
                                await this.moveUnitTo(unit, safeCity);
                                break;
                            }
                        } else {
                            // 前期其他单位：护送步兵或占领附近城市方向移动
                            const nearestNeutral = this.findNearestNeutralCity(unitTile);
                            if (nearestNeutral) {
                                const distToNeutral = Utils.hexDistance(unitTile.q, unitTile.r, nearestNeutral.q, nearestNeutral.r);
                                if (distToNeutral <= 6) {
                                    console.log(`    [前期] ${unit.type}向中立城市方向移动`);
                                    await this.moveUnitTo(unit, nearestNeutral);
                                    break;
                                }
                            }
                            // 没有近的中立城市，才向敌方推进
                            await this.advanceTowardEnemy(unit, unitTile);
                            break;
                        }
                    }
                    
                    // 步兵优先检查是否有安全的中立城市可以占领（除非是激进模式）
                    if (unit.type === 'INFANTRY' && !isAggressive) {
                        const safeCity = this.findSafeNeutralCity(unitTile);
                        if (safeCity) {
                            const distToCity = Utils.hexDistance(unitTile.q, unitTile.r, safeCity.q, safeCity.r);
                            if (distToCity <= 5) {  // 距离不远时优先占领（放宽到5格）
                                console.log(`    步兵顺路占领安全城市 (${safeCity.q},${safeCity.r})`);
                                // 记住目标，下回合继续
                                this.rememberUnitTask(unit, safeCity, 'CAPTURE_CITY');
                                this.recordTargetAssignment(unit, safeCity);
                                await this.moveUnitTo(unit, safeCity);
                                break;
                            }
                        }
                    }
                    
                    // 优势时更激进地推进
                    if (forceRatio > 1.3) {
                        console.log(`    军力优势(${forceRatio.toFixed(1)}x)，激进推进`);
                        await this.aggressiveAdvance(unit, unitTile);
                    } else {
                        await this.advanceTowardEnemy(unit, unitTile);
                    }
                    break;
            }
            
            await this.delay(this.actionDelay / 2);
        }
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
     * 向基地移动
     */
    async moveTowardBase(unit, unitTile) {
        const myBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner === this.playerId);
        if (!myBase) return;
        
        const dist = Utils.hexDistance(unitTile.q, unitTile.r, myBase.q, myBase.r);
        if (dist <= 2) return; // 已经靠近基地
        
        await this.moveUnitTo(unit, myBase);
    }
    
    /**
     * 向敌方推进 - 考虑单位类型和安全
     */
    async advanceTowardEnemy(unit, unitTile) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!enemyBase) return;
        
        // 优先攻击附近敌人
        if (this.canAttack(unit)) {
            const target = this.findBestNearbyTarget(unit);
            if (target) {
                await this.performAttack(unit, target);
                return;
            }
        }
        
        // 脆弱单位特殊处理（火炮、轰炸机）
        const isFragile = ['ARTILLERY', 'BOMBER'].includes(unit.type);
        
        if (isFragile) {
            const threat = this.getTileThreat(unitTile);
            
            // 【修改】轰炸机更激进：只有威胁超过80才撤退（之前60）
            const retreatThreshold = unit.type === 'BOMBER' ? 80 : 60;
            if (threat > retreatThreshold) {
                console.log(`    ${unit.type} 当前位置危险(${threat}),撤退`);
                await this.retreatToSafety(unit, unitTile);
                return;
            }
            
            // 【修改】轰炸机特殊处理：更主动地向前推进
            if (unit.type === 'BOMBER') {
                // 轰炸机优先向敌方推进，寻找攻击机会
                if (threat < 50) {
                    console.log(`    轰炸机主动推进（威胁${threat}）`);
                    await this.moveUnitTo(unit, enemyBase);
                } else {
                    console.log(`    轰炸机谨慎推进（威胁${threat}）`);
                    await this.moveUnitToOnce(unit, enemyBase);
                }
                return;
            }
            
            // 查找友军前线
            const nearestFriend = this.findNearestFriendlyFrontline(unitTile);
            const myDistToEnemy = Utils.hexDistance(unitTile.q, unitTile.r, enemyBase.q, enemyBase.r);
            
            if (nearestFriend) {
                const friendDistToEnemy = Utils.hexDistance(nearestFriend.q, nearestFriend.r, enemyBase.q, enemyBase.r);
                
                // 如果落后友军太多（2格以上），就跟上
                if (myDistToEnemy > friendDistToEnemy + 2) {
                    console.log(`    ${unit.type} 跟随友军前进`);
                    await this.moveUnitTo(unit, nearestFriend);  // 使用完整移动
                    return;
                }
                
                // 如果在友军附近且威胁不高，也可以继续推进
                const distToFriend = Utils.hexDistance(unitTile.q, unitTile.r, nearestFriend.q, nearestFriend.r);
                if (distToFriend <= 3 && threat < 30) {
                    console.log(`    ${unit.type} 在友军附近，安全推进`);
                    await this.moveUnitTo(unit, enemyBase);
                    return;
                }
            }
            
            // 没有友军但威胁不高时，也可以推进
            if (threat < 20) {
                console.log(`    ${unit.type} 低威胁区域(${threat})，推进`);
                await this.moveUnitTo(unit, enemyBase);
            } else {
                console.log(`    ${unit.type} 中等威胁(${threat})，谨慎移动`);
                // 中等威胁时也移动，但只移动一步
                await this.moveUnitToOnce(unit, enemyBase);
            }
            return;
        }
        
        // 非脆弱单位直接向敌方推进
        await this.moveUnitTo(unit, enemyBase);
    }
    
    /**
     * 激进推进 - 优势时更主动进攻，忽略一些安全考虑
     */
    async aggressiveAdvance(unit, unitTile) {
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
        if (!enemyBase) return;
        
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
        const isFragile = ['ARTILLERY', 'BOMBER'].includes(unit.type);
        
        if (isFragile) {
            const threat = this.getTileThreat(unitTile);
            
            // 只有非常危险时才撤退（阈值从60提高到80）
            if (threat > 80) {
                console.log(`    ${unit.type} 极度危险，撤退`);
                await this.retreatToSafety(unit, unitTile);
                return;
            }
            
            // 威胁较高但有优势，谨慎推进
            if (threat > 40) {
                console.log(`    ${unit.type} 优势下谨慎推进`);
                await this.moveUnitToOnce(unit, enemyBase);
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
            
            // 敌人距离太近就不安全
            if (minEnemyDist <= 3) {
                score -= 100;  // 不安全
            }
            
            if (score > bestScore) {
                bestScore = score;
                bestCity = city;
            }
        }
        
        // 调试输出
        if (skippedCount > 0) {
            console.log(`    [findSafeNeutralCity] 跳过${skippedCount}个已分配城市，共${neutralCities.length}个中立城市`);
        }
        
        // 只有足够安全才返回
        if (bestScore > -50) {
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
    
    // ========== V3.0 招募系统 ==========
    async executeRecruitmentV3(strategicContext) {
        console.log('\n--- 招募单位 (V3.0) ---');
        
        const player = this.game.players[this.playerId];
        const priorities = strategicContext.productionPriority;
        
        console.log(`战略模式: ${strategicContext.mode}, 生产优先级:`, 
            Object.entries(priorities).map(([k, v]) => `${k}:${v.toFixed(1)}`).join(', '));
        
        // 【改进】检测敌军堆叠情况
        const enemyStackInfo = this.analyzeEnemyStacking();
        if (enemyStackInfo.hasHeavyStacking) {
            console.log(`  检测到敌军重度堆叠: ${enemyStackInfo.maxStackCount}单位/格，需要AOE单位`);
        }
        
        // 找可招募的城市/基地
        let recruitCities = this.game.map.tiles.filter(t => {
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
        
        // 【改进】按威胁程度和前线距离排序，受威胁城市优先招募
        const enemyBase = this.game.map.tiles.find(t => t.isBase && t.baseOwner !== this.playerId);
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
        // 计算需要招募的单位（传入城市威胁分和前线中心以便按权重分配）
        const recruitPlan = this.calculateRecruitPlan(player, priorities, recruitCities, strategicContext, enemyStackInfo, cityThreatScores, frontlineCenter);
        
        // 执行招募（每次招募后立即处理新单位以便当回合使用）
        for (const rec of recruitPlan) {
            if (player.money < rec.cost) break;

            // 再次检查城市容量
            if (rec.city.units && rec.city.units.length >= 3) continue;

            console.log(`→ 招募 ${CONFIG.UNIT_TYPES[rec.unitType].name} 于 (${rec.city.q},${rec.city.r}) [${rec.reason}]`);
            this.game.recruitUnit(rec.unitType, rec.city);
            await this.delay(this.actionDelay);

            // 立即处理新招募单位，使其能在本回合参与行动（例如占领/攻击/移动）
            try {
                console.log('  → 立即处理新招募单位（本回合）');
                await this.handleRemainingUnits(strategicContext);
            } catch (e) {
                console.warn('处理新招募单位时出错', e);
            }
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
    calculateRecruitPlan(player, priorities, cities, strategicContext, enemyStackInfo = null, cityThreatScores = null, frontlineCenter = null) {
        const plan = [];
        let remainingGold = player.money;
        
        // 单位成本
        const unitCosts = {
            INFANTRY: 100,
            TANK: 300,
            HEAVY_TANK: 500,
            ARTILLERY: 250,
            FIGHTER: 400,
            BOMBER: 600
        };
        
        // 统计当前兵种数量
        const currentUnits = {};
        const myUnits = this.game.players[this.playerId].units;
        for (const type of Object.keys(unitCosts)) {
            currentUnits[type] = myUnits.filter(u => u.type === type).length;
        }
        const totalUnits = myUnits.length;
        
        // 找到基地（用于招募空军）
        const myBase = cities.find(c => c.isBase);
        // 找到前线城市（非基地）
        const frontlineCities = cities.filter(c => !c.isBase);

        // ========== 计算每个城市的招募权重（先算权重，再按权重招募） ==========
        const cityWeights = new Map();
        for (const city of cities) {
            const threat = cityThreatScores && cityThreatScores.has(city) ? cityThreatScores.get(city) : 0;
            const w = this.getRecruitmentWeight(city, strategicContext, frontlineCenter, threat);
            cityWeights.set(city, w);
        }

        // 只保留权重大于最小阈值的城市，按权重降序
        const weightedCities = cities.filter(c => (cityWeights.get(c) || 0) >= RECRUITMENT_WEIGHT.MIN_WEIGHT)
                                     .sort((a, b) => (cityWeights.get(b) || 0) - (cityWeights.get(a) || 0));
        // 如果没有城市通过权重筛选，回退到原先的前线城市列表
        const recruitCandidateCities = weightedCities.length > 0 ? weightedCities : frontlineCities;
        
        // 统一经济分层
        const ECONOMY = {
            POOR: remainingGold < 300,
            OK: remainingGold >= 300 && remainingGold < 600,
            RICH: remainingGold >= 600 && remainingGold < 1000,
            VERY_RICH: remainingGold >= 1000
        };
        const hasEconomyAdvantage = strategicContext.context && strategicContext.context.economyAdvantage;
        
        // 根据经济情况调整最大单位数
        const getMaxCount = (unitType) => {
            // 【修改】调整各单位上限
            let base;
            switch (unitType) {
                case 'INFANTRY': base = 8; break;
                case 'TANK': base = 4; break;
                case 'HEAVY_TANK': base = 3; break;
                case 'FIGHTER': base = 2; break;
                case 'BOMBER': base = 2; break;
                case 'ARTILLERY': base = 3; break;
                default: base = 3;
            }
            if (ECONOMY.VERY_RICH) base += 1;
            else if (ECONOMY.RICH) base += 1;
            return base;
        };
        
        // ========== 【改进】针对敌军堆叠：优先重坦和坦克，而非轰炸机 ==========
        if (enemyStackInfo && enemyStackInfo.hasHeavyStacking) {
            // 重度堆叠：优先重坦克扛线，同时优先补充轰炸机以进行AOE清除，再补坦克
            if (remainingGold >= unitCosts.HEAVY_TANK && currentUnits.HEAVY_TANK < getMaxCount('HEAVY_TANK') && frontlineCities.length > 0) {
                plan.push({
                    unitType: 'HEAVY_TANK',
                    city: frontlineCities[0],
                    cost: unitCosts.HEAVY_TANK,
                    reason: `对抗敌军堆叠(${enemyStackInfo.maxStackCount}单位/格)`
                });
                remainingGold -= unitCosts.HEAVY_TANK;
            }
            // 优先招募轰炸机用于AOE打击（如果有基地可招募）
            if (remainingGold >= unitCosts.BOMBER && currentUnits.BOMBER < getMaxCount('BOMBER') && myBase) {
                plan.push({
                    unitType: 'BOMBER',
                    city: myBase,
                    cost: unitCosts.BOMBER,
                    reason: `AOE打击堆叠敌军`
                });
                remainingGold -= unitCosts.BOMBER;
            }
            // 然后补充常规坦克作为辅助
            if (remainingGold >= unitCosts.TANK && currentUnits.TANK < getMaxCount('TANK') && frontlineCities.length > 0) {
                const city = frontlineCities.length > 1 ? frontlineCities[1] : frontlineCities[0];
                plan.push({
                    unitType: 'TANK',
                    city: city,
                    cost: unitCosts.TANK,
                    reason: `对抗敌军堆叠`
                });
                remainingGold -= unitCosts.TANK;
            }
        } else if (enemyStackInfo && enemyStackInfo.hasMediumStacking) {
            // 中度堆叠：优先招募重坦或坦克
            if (remainingGold >= unitCosts.HEAVY_TANK && currentUnits.HEAVY_TANK < getMaxCount('HEAVY_TANK') && frontlineCities.length > 0) {
                plan.push({
                    unitType: 'HEAVY_TANK',
                    city: frontlineCities[0],
                    cost: unitCosts.HEAVY_TANK,
                    reason: `应对敌军堆叠`
                });
                remainingGold -= unitCosts.HEAVY_TANK;
            }
        }
        
        // ========== 【改进】防守模式不要一味招募火炮 ==========
        const isDefending = strategicContext.mode === 'DEFEND';
        
        // 计算每种兵种的缺口（目标比例 - 当前比例）
        const gaps = {};
        for (const [type, priority] of Object.entries(priorities)) {
            let targetRatio = priority;
            // 提高步兵目标比重，确保系统更倾向补充步兵
            if (type === 'INFANTRY') targetRatio *= 1.3;
            // 【修改】调整兵种优先级
            if (type === 'BOMBER') targetRatio *= 1.2;   // 调整：提高轰炸机倍数
            if (type === 'TANK') targetRatio *= 1.1;
            if (type === 'HEAVY_TANK') targetRatio *= 1.3;
            if (type === 'FIGHTER') targetRatio *= 1.0;
            // 防守时进一步调整
            if (isDefending) {
                if (type === 'ARTILLERY') targetRatio *= 1.2;
                if (type === 'INFANTRY') targetRatio *= 1.15;
                if (type === 'TANK') targetRatio *= 1.0;
                if (type === 'HEAVY_TANK') targetRatio *= 1.1;
            }
            const currentRatio = totalUnits > 0 ? currentUnits[type] / totalUnits : 0;
            gaps[type] = targetRatio - currentRatio;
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
        if (needsInfantry && remainingGold >= unitCosts.INFANTRY && frontlineCities.length > 0) {
            // 步兵优先在前线城市招募
            plan.push({
                unitType: 'INFANTRY',
                city: frontlineCities[0],
                cost: unitCosts.INFANTRY,
                reason: '占领需求'
            });
            remainingGold -= unitCosts.INFANTRY;
        }
        
        // 按缺口招募其他单位，确保多样性
        const recruitedTypes = new Set(plan.map(p => p.unitType));
        
        // 【改进】多轮招募 - 只要还有钱和城市空位就继续招募
        let recruitRound = 0;
        const maxRounds = ECONOMY.VERY_RICH ? 4 : (ECONOMY.RICH ? 3 : 2);
        // 每城每轮允许招募的上限（放宽原先限制）
        const MAX_PER_CITY_PER_ROUND = 2;

        while (remainingGold >= 100 && recruitRound < maxRounds) {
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
                
                if (remainingGold < 100) break;
                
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

                const allowedTypes = sortedTypes.filter(t => {
                    // 战斗机：允许在基地或前线城市招募
                    if (t === 'FIGHTER') return city.isBase || isFrontlineCity;

                    // 轰炸机：允许在基地，或在前线但保持安全距离（例如至少6格）并且满足紧急阈值
                    if (t === 'BOMBER') {
                        // 允许在基地或前线城市招募轰炸机，不再依赖最近敌军距离
                        return weight >= RECRUITMENT_WEIGHT.MIN_WEIGHT;
                    }

                    if (t === 'HEAVY_TANK') return weight >= RECRUITMENT_WEIGHT.FRONTLINE_THRESHOLD;

                    

                    // 其他类型默认允许
                    return true;
                });

                for (const unitType of allowedTypes) {
                    
                    const cost = unitCosts[unitType];
                    if (remainingGold < cost) continue;
                    
                    // 限制每个城市招募火炮数量，允许基地略多
                    if (unitType === 'ARTILLERY') {
                        const plannedArtForCity = plan.filter(p => p.city === city && p.unitType === 'ARTILLERY').length;
                        const cityArtLimit = city.isBase ? 2 : 1;
                        if (plannedArtForCity >= cityArtLimit) continue;

                        // 全局火炮上限也生效
                        const plannedArtTotal = plan.filter(p => p.unitType === 'ARTILLERY').length;
                        const maxArtGlobal = getMaxCount('ARTILLERY');
                        if (currentUnits.ARTILLERY + plannedArtTotal >= maxArtGlobal) continue;
                    }

                    // 检查城市是否还有空位
                    const cityUnits = city.units ? city.units.length : 0;
                    const plannedForCity = plan.filter(p => p.city === city).length;
                    if (cityUnits + plannedForCity >= 3) continue;
                    
                    // 检查单位数量上限
                    const plannedCount = plan.filter(p => p.unitType === unitType).length;
                    const maxCount = getMaxCount(unitType);
                    if (currentUnits[unitType] + plannedCount >= maxCount) continue;
                    
                    // 第一轮严格多样性，后面轮次放宽
                    if (recruitRound === 1) {
                        if (recruitedTypes.has(unitType) && gaps[unitType] < 0.10) continue;
                    }
                    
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
            
            // 基地招募空军 - 优先战斗机，轰炸机计划允许多至 getMaxCount('BOMBER')
            if (myBase && remainingGold >= unitCosts.FIGHTER) {
                const baseUnits = myBase.units ? myBase.units.length : 0;
                const plannedForBase = plan.filter(p => p.city === myBase).length;
                
                if (baseUnits + plannedForBase < 3) {
                    const plannedBombers = plan.filter(p => p.unitType === 'BOMBER').length;
                    const plannedFighters = plan.filter(p => p.unitType === 'FIGHTER').length;
                    
                    // 【修改】战斗机优先级提高：只要敌人有任何空军或需要制空就招募
                    const enemyHasAir = this.game.players[1 - this.playerId].units.some(u => ['BOMBER', 'FIGHTER'].includes(u.type));
                    const needsFighter = currentUnits.FIGHTER + plannedFighters < getMaxCount('FIGHTER');
                    const needsBomber = currentUnits.BOMBER + plannedBombers < getMaxCount('BOMBER');
                    
                    // 优先招募战斗机（无论敌人是否有空军）
                    if (needsFighter && remainingGold >= unitCosts.FIGHTER) {
                        plan.push({
                            unitType: 'FIGHTER',
                            city: myBase,
                            cost: unitCosts.FIGHTER,
                            reason: enemyHasAir ? '制空权' : '空中支援'
                        });
                        remainingGold -= unitCosts.FIGHTER;
                        recruitedThisRound = true;
                    } 
                    // 轰炸机只有在没有的情况下才招募1个
                    else if (needsBomber && remainingGold >= unitCosts.BOMBER) {
                        plan.push({
                            unitType: 'BOMBER',
                            city: myBase,
                            cost: unitCosts.BOMBER,
                            reason: 'AOE打击'
                        });
                        remainingGold -= unitCosts.BOMBER;
                        recruitedThisRound = true;
                    }
                    // 【新增】如果战斗机和轰炸机都不需要，在基地招募重坦
                    else if (remainingGold >= unitCosts.HEAVY_TANK && currentUnits.HEAVY_TANK + plan.filter(p => p.unitType === 'HEAVY_TANK').length < getMaxCount('HEAVY_TANK')) {
                        plan.push({
                            unitType: 'HEAVY_TANK',
                            city: myBase,
                            cost: unitCosts.HEAVY_TANK,
                            reason: '基地防御'
                        });
                        remainingGold -= unitCosts.HEAVY_TANK;
                        recruitedThisRound = true;
                    }
                }
            }
            
            // 如果这轮没有招募任何单位，停止循环
            if (!recruitedThisRound) break;
        }
        
        // 【新增】如果还剩很多钱，尝试在基地招募重型单位
        if (remainingGold >= 500 && myBase) {
            const baseUnits = myBase.units ? myBase.units.length : 0;
            const plannedForBase = plan.filter(p => p.city === myBase).length;
            
            if (baseUnits + plannedForBase < 3) {
                const plannedHeavy = plan.filter(p => p.unitType === 'HEAVY_TANK').length;
                if (currentUnits.HEAVY_TANK + plannedHeavy < getMaxCount('HEAVY_TANK') && remainingGold >= unitCosts.HEAVY_TANK) {
                    plan.push({
                        unitType: 'HEAVY_TANK',
                        city: myBase,
                        cost: unitCosts.HEAVY_TANK,
                        reason: '消耗剩余资金'
                    });
                    remainingGold -= unitCosts.HEAVY_TANK;
                }
            }
        }
        
        console.log(`  招募计划: ${plan.length}个单位, 剩余金钱: ${remainingGold}`);
        
        return plan;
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
    getRecruitmentWeight(city, strategicContext, frontlineCenter = null, threatScore = 0) {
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

        // 威胁加成（按比例缩放并限制上限）
        const threatBonus = Math.min(RECRUITMENT_WEIGHT.MAX_THREAT_BONUS, threatScore / RECRUITMENT_WEIGHT.THREAT_DIVISOR);
        weight += threatBonus;

        // 如果城市正在被占领，给出更高优先级
        if (city.capturingPlayer !== undefined && city.capturingPlayer !== this.playerId) {
            weight += RECRUITMENT_WEIGHT.CAPTURE_BONUS;
        }

        // 基地略微降低立即招募优先（基地方便生产高成本单位，但通常不宜占据前线名额）
        if (city.isBase) weight -= 0.2;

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
                if (currentTile && attacker.movementLeft > 0) {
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
                const range = bomber.stats.range || 2;
                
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
                    const range = bomber.stats.range || 2;
                    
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
        const range = bomber.stats.range || 2;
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

        const range = artillery.stats.range || 2;

        // 优先检查当前是否已在攻击范围内：如果在射程内且有目标，直接攻击（绕过风筝移动）
        const currentTile = this.getUnitTile(artillery);
        if (currentTile) {
            const distNow = Utils.hexDistance(currentTile.q, currentTile.r, targetTile.q, targetTile.r);
            if (distNow <= range && targetTile.units && targetTile.units.length > 0) {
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
        if (finalDist <= range && targetTile.units && targetTile.units.length > 0) {
            console.log(`  火炮远程攻击 (${targetTile.q},${targetTile.r})`);
            await this.performAttack(artillery, targetTile);
            await this.delay(this.actionDelay);
        }
    }
    
    // 找到最佳的近距离目标（用于重型坦克连击）
    findBestNearbyTarget(unit) {
        const unitTile = this.getUnitTile(unit);
        if (!unitTile) return null;
        
        const range = unit.stats.range || 1;
        const enemies = this.game.players[1 - this.playerId].units;
        
        let bestTarget = null;
        let bestScore = -Infinity;
        
        const isArtillery = unit.type === 'ARTILLERY' || unit.type === 'BOMBER';
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const dist = Utils.hexDistance(unitTile.q, unitTile.r, enemyTile.q, enemyTile.r);
            if (dist > range) continue;
            
            const prediction = this.combatCalc.predictCombat(unit, enemy, unitTile, enemyTile);
            // 若可击杀则立即返回该目标（优先击杀），避免放过残血单位
            if (prediction.canKill) return enemyTile;
            
            // 火炮/轰炸机策略：只要目标在射程内就优先攻击（避免因风险过度保守）
            if (!isArtillery) {
                // 更激进的攻击策略：只有确定会死且不能击杀且损失低于阈值才放弃（使用配置）
                if (prediction.willDie && !prediction.canKill && prediction.valueExchange < AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD) continue;
            }
            
            let score = prediction.valueExchange;
            if (prediction.canKill) score += 800;  // 击杀加分提高
            if (prediction.isRangedAttack) score += 100; // 远程攻击加分
            // 火炮优先远程（最大射程）目标
            if (isArtillery) {
                const rangeBonus = (dist === range) ? 600 : 0; // 优先攻击最远处的目标（例如2格）
                score += rangeBonus;
                // 进一步倾向轰炸机/火炮进行主动攻击：轻微增加基础分
                score += 200;
            }
            // 攻击高价值单位加分
            score += enemy.stats.cost * 0.1;
            
            // 【重点】优先攻击正在占领/接近我方城市的敌军（按权重）
            if (enemyTile.isCity && enemyTile.owner === this.playerId) {
                const wt = AI_MOVE_COMBAT_CONFIG.CITY_THREAT_WEIGHTS[enemy.type] || 1;
                const add = Math.round(1000 * wt);
                score += add;
                console.log(`    发现敌军正在接近/占领我方城市 (${enemyTile.q},${enemyTile.r}) 类型=${enemy.type} 加分=${add}`);
            }
            // 【重点】优先攻击正在占领中的敌军
            if (enemyTile.capturingPlayer !== undefined && enemyTile.capturingPlayer !== this.playerId) {
                score += 800;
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
                        this.lockedUnitsForBase.add(uid);
                    }
                } catch (e) {}
                
                // 【新增】对于占领任务，给步兵设置记忆
                if ((task.type === 'CAPTURE_NEUTRAL' || task.type === 'CAPTURE_ENEMY_CITY' || task.type === 'CAPTURE_BASE') 
                    && unit.type === 'INFANTRY') {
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
                return 1;  // 占领只需要1个步兵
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
        
        switch (task.type) {
            case 'ELIMINATE_ENEMY':
            case 'ATTACK_CITY':
            case 'ATTACK_BASE':
                // 攻击任务：高攻击力单位优先；步兵不适合正面进攻，给予惩罚
                score = unit.stats.attack;
                if (['HEAVY_TANK', 'BOMBER'].includes(unit.type)) score += 20;
                if (unit.type === 'INFANTRY') score -= 40; // 降低步兵在攻击任务的优先度
                break;
                
            case 'DEFEND_BASE':
            case 'DEFEND_CITY':
            case 'GARRISON_BASE':
            case 'GARRISON_CITY':
                // 防守任务：高防御/血量单位优先
                score = unit.stats.defense + unit.stats.health / 10;
                // 优先重坦/步兵顶线
                if (['HEAVY_TANK', 'INFANTRY', 'TANK'].includes(unit.type)) score += 15;
                // 明确防守任务时，进一步优先坦克/步兵（鼓励顶线）
                if (['DEFEND_BASE', 'DEFEND_CITY', 'EMERGENCY_DEFEND'].includes(task.type) && ['TANK', 'INFANTRY'].includes(unit.type)) {
                    score += 150;
                }
                break;
                
            case 'CAPTURE_NEUTRAL':
            case 'CAPTURE_ENEMY_CITY':
            case 'CAPTURE_BASE':
                // 占领任务：步兵唯一
                if (unit.type === 'INFANTRY') score = 180; // 增强化步兵在占领任务中的权重
                break;
                
            case 'ADVANCE':
                // 推进任务：移动力高的优先；步兵适度降低优先级
                score = unit.stats.movement * 10;
                if (unit.type === 'INFANTRY') score -= 10;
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
                if (unit.type === 'INFANTRY') {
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
            const enemies = this.game.players[1 - this.playerId].units;
            
            // 找到威胁被保护位置的敌人
            let bestTarget = null;
            let bestScore = -Infinity;
            
            for (const enemy of enemies) {
                const enemyTile = this.getUnitTile(enemy);
                if (!enemyTile) continue;
                
                const distToMe = Utils.hexDistance(currentTile.q, currentTile.r, enemyTile.q, enemyTile.r);
                if (distToMe > range) continue;
                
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
        
        if (distance <= range && this.canAttack(unit)) {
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
                if (newDist <= range && targetTile.units && targetTile.units.length > 0) {
                    await this.performAttack(unit, targetTile);
                }
            }
        }
    }
    
    canAttack(unit) {
        const cost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
        return unit.movementLeft >= cost;
    }
    
    // 移动到攻击范围内
    async moveToAttackRange(unit, targetTile) {
        const range = unit.stats.range || 1;
        const attackCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
        
        let maxMoves = 10;
        while (unit.movementLeft > attackCost && maxMoves > 0) {
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) break;
            
            const distance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);
            if (distance <= range) break; // 已在攻击范围
            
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
    async moveUnitTo(unit, target) {
        let maxMoves = unit.stats.movement + 2;  // 基于单位移动力设定上限
        
        while (unit.movementLeft > 0 && maxMoves > 0) {
            const unitTile = this.getUnitTile(unit);
            if (!unitTile) break;
            if (unitTile === target) break;
            
            // 检查是否已经到达目标（考虑目标满员情况）
            const distToTarget = Utils.hexDistance(unitTile.q, unitTile.r, target.q, target.r);
            if (distToTarget === 0) break;
            
            const moveBefore = unit.movementLeft;
            const moved = await this.moveUnitToOnce(unit, target);
            
            if (!moved) break;
            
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
    async moveUnitToOnce(unit, targetTile) {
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
        const isFragile = ['ARTILLERY', 'BOMBER'].includes(unit.type);
        const isFlying = ['FIGHTER', 'BOMBER'].includes(unit.type);
        
        // 简单的反卡死历史记录（跨回合保留）
        if (!unit.__moveHistory) unit.__moveHistory = [];
        if (!unit.__stuckCounter) unit.__stuckCounter = 0;

        // 计算当前从当前位置到目标的最短可达路径长度（BFS）
        let currentPathLen = Infinity;
        try {
            const currentPath = this.game.map.findPathBFS(unitTile, targetTile, []);
            if (currentPath) currentPathLen = currentPath.length;
        } catch (e) {
            currentPathLen = Infinity;
        }

        // 找到最优的可移动格子
        let bestTile = null;
        let bestScore = -Infinity;
        
        for (const tile of this.game.movableTiles) {
            let score = 0;
            
            // 计算考虑路径可达性的“路径长度减少”得分（优先减少最短路径长度）
            let pathPenalty = 0;
            let candidatePathLen = Infinity;
            try {
                const candidatePath = this.game.map.findPathBFS(tile, targetTile, []);
                if (candidatePath) candidatePathLen = candidatePath.length;
            } catch (e) {
                candidatePathLen = Infinity;
            }

            // pathProgress >0 表示该移动能缩短到目标的最短路径
            const pathProgress = (currentPathLen === Infinity || candidatePathLen === Infinity) ? 0 : (currentPathLen - candidatePathLen);

            // 优先考虑能减少最短可行路径长度的移动（使用配置权重）
            score += pathProgress * AI_MOVE_COMBAT_CONFIG.PATH_PROGRESS_WEIGHT;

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
                // 给不可达到目标方向强硬否决级别惩罚
                score += AI_MOVE_COMBAT_CONFIG.UNREACHABLE_PENALTY;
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
                // 原始威胁，但应用封顶以防止过度退缩
                const threatRaw = this.getTileThreat(tile);
                const maxThr = (AI_MOVE_COMBAT_CONFIG.FRAGILE_MAX_THREAT && AI_MOVE_COMBAT_CONFIG.FRAGILE_MAX_THREAT[unit.type]) || Infinity;
                const threat = Math.min(threatRaw, maxThr);
                if (threat > 0) {
                    const w = AI_MOVE_COMBAT_CONFIG.FRAGILE_THREAT_WEIGHT[unit.type] || 30;
                    score -= threat * w;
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
                }
            }
            
            if (score > bestScore) {
                bestScore = score;
                bestTile = tile;
            }
        }
        
        if (!bestTile) {
            this.game.selectedTile = null;
            return false;
        }

        // 反卡死：如果单位连续多回合位置未变化或在小范围内震荡，则选择最安全的格子
        // 更新移动历史（仅记录格坐标）
        const posKey = `${unitTile.q},${unitTile.r}`;
        unit.__moveHistory.push(posKey);
        if (unit.__moveHistory.length > AI_MOVE_COMBAT_CONFIG.STUCK.HISTORY) unit.__moveHistory.shift();

        // 检查是否在过去多次没有实质性前进（历史中多次相同或来回）
        const history = unit.__moveHistory;
        const last = history[history.length-1];
        const prev = history[history.length-2] || null;
        if (last && prev && last === prev) {
            unit.__stuckCounter = (unit.__stuckCounter || 0) + 1;
        } else {
            unit.__stuckCounter = 0;
        }

        if (unit.__stuckCounter >= AI_MOVE_COMBAT_CONFIG.STUCK.THRESHOLD) {
            // 脱困策略：综合威胁与可达性选择逃生格
            let safest = bestTile;
            let bestEscapeScore = -Infinity;
            for (const t of this.game.movableTiles) {
                const threat = this.getTileThreat(t);
                const blockage = this.estimatePathBlockage(t, targetTile, unit);
                const isReachable = (() => {
                    try {
                        const p = this.game.map.findPathBFS(t, targetTile, []);
                        return !!p;
                    } catch (e) { return false; }
                })();

                const escapeScore = - threat * 50 - blockage * 200 + (isReachable ? 200 : 0);
                if (escapeScore > bestEscapeScore) {
                    bestEscapeScore = escapeScore;
                    safest = t;
                }
            }
            bestTile = safest;
            unit.__stuckCounter = 0; // 重置计数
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
        if (tile.terrain === 'water' && !['FIGHTER', 'BOMBER'].includes(unit.type)) {
            return Infinity;
        }
        if (tile.terrain === 'mountain') {
            if (['TANK', 'HEAVY_TANK', 'ARTILLERY'].includes(unit.type)) return 2;
        }
        if (tile.terrain === 'forest') {
            if (['TANK', 'HEAVY_TANK'].includes(unit.type)) return 2;
        }
        return 1;
    }
    
    // 估算从起点到目标路径上的阻挡程度（水域等）
    estimatePathBlockage(fromTile, toTile, unit) {
        // 使用地图的 BFS 查找可通行路径来判断是否存在绕行路线。
        // 如果找不到任何不经过水域的路径，则视为严重阻挡，否则根据路径长度给予较小惩罚。
        try {
            const path = this.game.map.findPathBFS(fromTile, toTile, []);
            if (!path) {
                // 无可行路径（被水阻隔或被占位），高惩罚
                return 5;
            }

            // 有路径，路径越长说明绕行越多，增加小量惩罚
            const pathLen = path.length;
            if (pathLen > 6) return 2;
            if (pathLen > 4) return 1;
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
        if (unit.type !== 'INFANTRY') return false;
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
        
        const defender = targetTile.units ? targetTile.units[0] : null;
        if (!defender) return;
        
        // 检查是否应该攻击
        const prediction = this.combatCalc.predictCombat(unit, defender, unitTile, targetTile);
        
        // 如果会死且不能击杀且价值交换低于阈值，放弃攻击（使用配置阈值）
        if (prediction.willDie && !prediction.canKill && prediction.valueExchange < AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD) {
            console.log(`    放弃攻击: 会被反杀且损失大 (阈值 ${AI_MOVE_COMBAT_CONFIG.COMBAT.ABORT_ATTACK_THRESHOLD})`);
            return;
        }
        
        const attackDistance = Utils.hexDistance(unitTile.q, unitTile.r, targetTile.q, targetTile.r);

        // 触发视觉特效（如果管理器存在），并延迟结算直到弹道到达
        let travelTime = 0;
        let impactDelay = 160;
        try {
            if (this.game && this.game.vfxManager) {
                const fromPos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const startPos = { x: fromPos.x + this.game.offsetX, y: fromPos.y + this.game.offsetY };
                const endPos = { x: toPos.x + this.game.offsetX, y: toPos.y + this.game.offsetY };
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

        // 在弹道到达时触发爆炸特效
        try {
            if (this.game && this.game.vfxManager) {
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const endPos = { x: toPos.x + this.game.offsetX, y: toPos.y + this.game.offsetY };
                this.game.vfxManager.addEffect(new ExplosionEffect(endPos.x, endPos.y, unit.type));
            }
        } catch (e) {}

        // 执行战斗结算
        const result = this.game.combatSystem.executeCombat(unit, defender, unitTile, targetTile, attackDistance);

        if (!result.success) return;

        // 先更新UI显示剩余血量和预测（不立即移除单位或移动），给玩家视觉时间
        this.game.ui.update();

        // 根据兵种建议的视觉缓冲延迟再最终结算
        await new Promise(resolve => setTimeout(resolve, impactDelay));

        // 处理战斗结果
        if (result.result.attackerDestroyed) {
            this.game.players[unit.owner].removeUnit(unit);
            unitTile.units = unitTile.units.filter(u => u !== unit);
        } else {
            const movementCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
            unit.movementLeft = Math.max(0, unit.movementLeft - movementCost);
        }

        if (result.result.targetDestroyed) {
            this.game.players[defender.owner].removeUnit(defender);
            targetTile.units = targetTile.units.filter(u => u !== defender);
            
            // 重型坦克击杀返还
            if (unit.stats.killRefund && unit.movementLeft < unit.stats.movement) {
                unit.movementLeft = Math.min(unit.stats.movement, unit.movementLeft + 1);
            }
            
            // 近战单位移动占领（非远程且有空位）
            const range = unit.stats.range || 1;
            const isRanged = range > 1 && attackDistance > 1;
            if (!isRanged && !result.result.attackerDestroyed && targetTile.units.length < 3) {
                const hasEnemy = targetTile.units.some(u => u.owner !== unit.owner);
                if (!hasEnemy) {
                    unitTile.units = unitTile.units.filter(u => u !== unit);
                    targetTile.units.unshift(unit);
                    targetTile.owner = unit.owner;
                }
            }
        }
        
        this.game.ui.update();

        // 清理视觉锁（包括被攻击单位）
        try { unit.vfxLockedUntil = 0; } catch (e) {}
        try { if (defender) defender.vfxLockedUntil = 0; } catch (e) {}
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
            
            const cost = CONFIG.UNIT_TYPES[rec.unitType].cost;
            if (player.money < cost) continue;
            
            // 检查城市是否还能招募
            if (rec.city.units && rec.city.units.length >= 3) continue;
            
            console.log(`→ 招募 ${CONFIG.UNIT_TYPES[rec.unitType].name} 于 (${rec.city.q},${rec.city.r}) [${rec.reason}]`);
            this.game.recruitUnit(rec.unitType, rec.city);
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
        
        // 单位防御优先级（数字越大越应该在前面挡住攻击）
        const defenseOrder = {
            'HEAVY_TANK': 6,  // 重坦克最前
            'TANK': 5,        // 坦克次之
            'INFANTRY': 4,    // 步兵第三
            'FIGHTER': 3,     // 战斗机
            'ARTILLERY': 1,   // 火炮靠后
            'BOMBER': 0       // 轰炸机最后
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
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
