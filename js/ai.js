// AI玩家系统
class AIPlayer {
    constructor(game, playerId, difficulty = 'normal') {
        this.game = game;
        this.playerId = playerId;
        this.difficulty = difficulty;
        
        // AI性格参数（根据难度调整）
        this.params = this.getDifficultyParams(difficulty);
        
        // 战略状态
        this.strategy = null;
        this.strategicTarget = null;
    }
    
    // 获取难度参数
    getDifficultyParams(difficulty) {
        const params = {
            easy: {
                aggression: 0.3,        // 进攻倾向
                riskTolerance: 0.2,     // 风险承受度
                defenseBias: 0.6,       // 防守偏好
                mistakeChance: 0.3,     // 犯错概率
                planningDepth: 1,       // 规划深度
                visionCheat: false      // 是否全图视野
            },
            normal: {
                aggression: 0.6,
                riskTolerance: 0.5,
                defenseBias: 0.4,
                mistakeChance: 0.15,
                planningDepth: 2,
                visionCheat: false
            },
            hard: {
                aggression: 0.8,
                riskTolerance: 0.7,
                defenseBias: 0.3,
                mistakeChance: 0.05,
                planningDepth: 3,
                visionCheat: true       // 困难AI可以看到全图
            }
        };
        return params[difficulty] || params.normal;
    }
    
    // AI回合执行
    async executeTurn() {
        console.log(`AI ${this.game.players[this.playerId].name} 开始思考...`);
        
        // 1. 战略决策
        this.decideStrategy();
        
        // 2. 获取所有可操作单位
        const myUnits = this.game.players[this.playerId].units.filter(u => 
            u.movementLeft > 0 || u.canAttack
        );
        
        // 3. 按优先级排序单位
        const sortedUnits = this.prioritizeUnits(myUnits);
        
        // 4. 依次执行单位动作
        for (const unit of sortedUnits) {
            await this.executeUnitAction(unit);
            await this.delay(300); // 动画延迟，让玩家看清AI操作
        }
        
        // 5. 招募新单位
        await this.recruitUnits();
        
        console.log(`AI ${this.game.players[this.playerId].name} 回合结束`);
    }
    
    // 战略层决策
    decideStrategy() {
        const myBases = this.game.map.tiles.filter(t => 
            t.isBase && t.owner === this.playerId
        );
        const enemyUnits = this.game.players.filter(p => p.id !== this.playerId)
            .flatMap(p => p.units);
        
        // 基地受威胁？
        const baseUnderThreat = myBases.some(base => {
            return enemyUnits.some(enemy => {
                const distance = Utils.hexDistance(
                    base.q, base.r,
                    this.getUnitTile(enemy).q, this.getUnitTile(enemy).r
                );
                return distance <= 4;
            });
        });
        
        if (baseUnderThreat) {
            this.strategy = 'DEFEND';
            this.strategicTarget = myBases[0];
            return;
        }
        
        // 查找中立城市（无人控制）
        const neutralCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === null
        );
        
        // 【新增逻辑】优先寻找全图的战略中心
          const strategicFacilities = this.game.map.tiles.filter(t => t.isCity && ['metropolis', 'missile', 'supply'].includes(t.cityType) && t.owner !== this.playerId);
          if (strategicFacilities.length > 0 && Math.random() < 0.9) {
               this.strategy = 'ATTACK_CITY';
               this.strategicTarget = this.findNearestCity(strategicFacilities);
               return;
          }

          // 优先争夺中立城市
          if (neutralCities.length > 0 && Math.random() < 0.8) {
            this.strategy = 'EXPAND';
            this.strategicTarget = this.findNearestCity(neutralCities);
            return;
        }
        
        // 查找敌方城市
        const enemyCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner !== this.playerId && t.owner !== null
        );
        
        if (enemyCities.length > 0 && Math.random() < this.params.aggression) {
            this.strategy = 'ATTACK_CITY';
            // 选择最近的敌方城市
            this.strategicTarget = this.findNearestCity(enemyCities);
            return;
        }
        
        // 默认：压制
        this.strategy = 'PRESSURE';
        this.strategicTarget = null;
    }
    
    // 单位优先级排序
    prioritizeUnits(units) {
        return units.sort((a, b) => {
            // 优先级：远程单位 > 高血单位 > 近战单位
            const scoreA = this.getUnitPriority(a);
            const scoreB = this.getUnitPriority(b);
            return scoreB - scoreA;
        });
    }
    
    getUnitPriority(unit) {
        let score = 0;
        
        // 远程单位优先（保护它们）
        if (unit.stats.range && unit.stats.range > 1) score += 100;
        
        // 生命值高的优先
        score += (unit.currentHealth / unit.stats.health) * 50;
        
        // 火力强的优先
        score += unit.stats.attack * 2;
        
        return score;
    }
    
    // 执行单位动作
    async executeUnitAction(unit) {
        const tile = this.getUnitTile(unit);
        if (!tile) return;
        
        // 评估所有可能的动作
        const actions = this.generateActions(unit, tile);
        
        // 选择最佳动作
        let bestAction = this.selectBestAction(actions);
        
        // 犯错机制（让AI更像人）
        if (Math.random() < this.params.mistakeChance && actions.length > 1) {
            bestAction = actions[1]; // 选择次优动作
        }
        
        // 执行动作
        if (bestAction) {
            await this.executeAction(bestAction);
        }
    }
    
    // 生成所有可能动作
    generateActions(unit, currentTile) {
        const actions = [];
        
        // 1. 攻击动作
        const attackTargets = this.findAttackTargets(unit, currentTile);
        for (const target of attackTargets) {
            actions.push({
                type: 'ATTACK',
                unit: unit,
                target: target,
                score: this.scoreAttackAction(unit, target)
            });
        }
        
        // 2. 移动动作
        const moveTiles = this.findMovableTiles(unit, currentTile);
        for (const tile of moveTiles) {
            actions.push({
                type: 'MOVE',
                unit: unit,
                tile: tile,
                score: this.scoreMoveAction(unit, currentTile, tile)
            });
        }
        
        // 3. 待机动作
        actions.push({
            type: 'WAIT',
            unit: unit,
            score: this.scoreWaitAction(unit, currentTile)
        });
        
        return actions;
    }
    
    // 攻击动作评分
    scoreAttackAction(attacker, targetTile) {
        let score = 0;
        const defender = targetTile.units[0];
        
        // 预测战斗结果
        const attackerTile = this.getUnitTile(attacker);
        const distance = Utils.hexDistance(
            attackerTile.q, attackerTile.r,
            targetTile.q, targetTile.r
        );
        const prediction = this.game.predictBattle(attacker, defender, targetTile, distance);
        
        // 能击杀？大加分
        if (prediction.targetDestroyed) {
            score += 200;
            // 击杀高价值目标额外加分
            score += CONFIG.UNIT_TYPES[defender.type].cost / 10;
        }
        
        // 目标是城市/基地单位？
        if (targetTile.isCity) {
            score += 80;
        }
        if (targetTile.isBase) {
            score += 150;
        }
        
        // 伤害效率
        score += prediction.damage * 1.5;
        
        // 自身损失评估
        const healthLossPercent = 100 - prediction.attackerHealthPercent;
        score -= healthLossPercent * 1.8;
        
        // 会被击毁？严重惩罚
        if (prediction.attackerDestroyed) {
            score -= 600;
        }
        
        // 攻击后会暴露在危险中？
        if (!prediction.targetDestroyed) {
            const moveToTarget = prediction.attackerCanAdvance && prediction.targetDestroyed;
            const checkTile = moveToTarget ? targetTile : attackerTile;
            if (this.isPositionDangerous(checkTile)) {
                score -= 100;
            }
        }
        
        // 风险承受度调整
        score *= (1 + this.params.riskTolerance * 0.5);
        
        return score;
    }
    
    // 移动动作评分
    scoreMoveAction(unit, fromTile, toTile) {
        let score = 0;
        
        // 接近战略目标
        if (this.strategicTarget) {
            const currentDist = Utils.hexDistance(
                fromTile.q, fromTile.r,
                this.strategicTarget.q, this.strategicTarget.r
            );
            const newDist = Utils.hexDistance(
                toTile.q, toTile.r,
                this.strategicTarget.q, this.strategicTarget.r
            );
            if (newDist < currentDist) {
                score += 60;
            } else {
                score -= 30;
            }
        }
        
        // 地形加成
        if (toTile.terrain === 'forest' || toTile.terrain === 'mountain') {
            score += 25;
        }
        
        // 危险区域惩罚
        if (this.isPositionDangerous(toTile)) {
            score -= 100;
        }
        
        // 孤立惩罚（离友军太远）
        if (!this.hasNearbyAllies(toTile)) {
            score -= 40;
        }
        
        // 接近敌人（进攻性）
        const nearbyEnemies = this.countNearbyEnemies(toTile);
        score += nearbyEnemies * 20 * this.params.aggression;
        
        return score;
    }
    
    // 待机动作评分
    scoreWaitAction(unit, tile) {
        let score = 20; // 基础分
        
        // 在防御地形？
        if (tile.terrain === 'forest' || tile.terrain === 'mountain') {
            score += 30;
        }
        
        // 在守护重要目标？
        if (tile.isCity || tile.isBase) {
            score += 40;
        }
        
        // 防守倾向调整
        score *= (1 + this.params.defenseBias);
        
        // 低血单位更倾向待机
        const healthPercent = (unit.currentHealth / unit.stats.health) * 100;
        if (healthPercent < 40) {
            score += 50;
        }
        
        return score;
    }
    
    // 选择最佳动作
    selectBestAction(actions) {
        if (actions.length === 0) return null;
        
        // 过滤掉明显愚蠢的动作（硬规则）
        const validActions = actions.filter(action => {
            if (action.type === 'ATTACK' && action.score < -300) return false;
            if (action.type === 'MOVE' && action.score < -150) return false;
            return true;
        });
        
        if (validActions.length === 0) return actions[0];
        
        // 选择得分最高的
        return validActions.reduce((best, current) => 
            current.score > best.score ? current : best
        );
    }
    
    // 执行动作
    async executeAction(action) {
        console.log(`AI执行动作: ${action.type}, 评分: ${action.score.toFixed(1)}`);
        
        switch (action.type) {
            case 'ATTACK':
                await this.performAttack(action.unit, action.target);
                break;
            case 'MOVE':
                await this.performMove(action.unit, action.tile);
                break;
            case 'WAIT':
                // 待机，不做任何操作
                break;
        }
    }
    
    // 执行攻击
    async performAttack(unit, targetTile) {
        const unitTile = this.getUnitTile(unit);
        
        // 选中单位
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        
        // 计算攻击范围
        this.game.attackableTiles = this.game.getAttackableTiles(unitTile, unit);
        
        // 执行攻击
        await this.game.handleAttack(targetTile);
        
        // 清除选择
        this.game.selectedTile = null;
        this.game.attackableTiles = [];
        this.game.ui.update();
    }
    
    // 执行移动
    async performMove(unit, targetTile) {
        const unitTile = this.getUnitTile(unit);
        
        // 寻路到目标
        const path = this.findPath(unitTile, targetTile, unit);
        if (!path || path.length === 0) return;
        
        // 选中单位
        this.game.selectedTile = unitTile;
        this.game.selectedUnitIndex = unitTile.units.indexOf(unit);
        
        // 计算移动范围
        this.game.movableTiles = this.game.getMovableTiles(unitTile, unit);
        
        // 找到移动范围内最远的格子
        let moveTarget = path[path.length - 1];
        if (!this.game.movableTiles.includes(moveTarget)) {
            // 找到路径上最远的可达格子
            for (let i = path.length - 1; i >= 0; i--) {
                if (this.game.movableTiles.includes(path[i])) {
                    moveTarget = path[i];
                    break;
                }
            }
        }
        
        // 执行移动
        if (this.game.movableTiles.includes(moveTarget)) {
            this.game.handleMove(moveTarget);
        }
        
        // 清除选择
        this.game.selectedTile = null;
        this.game.movableTiles = [];
        this.game.ui.update();
    }
    
    // 招募单位
    async recruitUnits() {
        const player = this.game.players[this.playerId];
        const myCities = this.game.map.tiles.filter(t => 
            t.isCity && t.owner === this.playerId &&
            (!t.units || t.units.length < 3)
        );
        
        for (const city of myCities) {
            // 根据经济状况和战略选择招募
            const unitType = this.decideRecruitment(player.money, city);
            
            if (unitType && player.money >= CONFIG.UNIT_TYPES[unitType].cost) {
                console.log(`AI在城市招募: ${CONFIG.UNIT_TYPES[unitType].name}`);
                this.game.recruitUnit(unitType, city);
                await this.delay(200);
            }
        }
    }
    
    // 决定招募什么单位
    decideRecruitment(money, city) {
        const myCities = this.game.map.tiles.filter(t => t.isCity && t.owner === this.playerId);
        const neutralCities = this.game.map.tiles.filter(t => t.isCity && t.owner === null);
        
        // 【关键修复】如果前期存在中立城市尚未被占领，不应该把钱挥霍在基地造重武器上
        // 因为只有步兵可以占领城市。强制优先造步兵。
        if (neutralCities.length > 0 && this.strategy === 'EXPAND') {
            if (money >= 150) return 'INFANTRY';
        }

        // 基地优先招募强力单位
        if (city.isBase && neutralCities.length <= 1) {
            if (money >= 1200 && Math.random() < 0.3) return 'BOMBER';
            if (money >= 900) return 'HEAVY_TANK';
            if (money >= 600) return 'TANK';
            if (money >= 350 && Math.random() < 0.4) return 'COMMANDO';
        }
        
        // 根据战略选择
        if (this.strategy === 'DEFEND') {
            // 防守时优先火炮和步兵
            if (money >= 500 && Math.random() < 0.6) return 'ARTILLERY';
            if (money >= 350 && Math.random() < 0.3) return 'COMMANDO';
            if (money >= 150) return 'INFANTRY';
        } else if (this.strategy === 'ATTACK_CITY' || this.strategy === 'EXPAND') {
            // 进攻时优先坦克
            if (money >= 900 && Math.random() < 0.3) return 'HEAVY_TANK';
            if (money >= 600 && Math.random() < 0.5) return 'TANK';
            if (money >= 350 && Math.random() < 0.4) return 'COMMANDO';
            if (money >= 150) return 'INFANTRY';
        } else {
            // 平衡招募
            if (money >= 1200 && Math.random() < 0.2) return 'BOMBER';
            if (money >= 800 && Math.random() < 0.3) return 'FIGHTER';
            if (money >= 600 && Math.random() < 0.4) return 'TANK';
            if (money >= 500 && Math.random() < 0.3) return 'ARTILLERY';
            if (money >= 350 && Math.random() < 0.3) return 'COMMANDO';
            if (money >= 150) return 'INFANTRY';
        }
        
        return null;
    }
    
    // === 辅助方法 ===
    
    getUnitTile(unit) {
        return this.game.map.tiles.find(t => t.units && t.units.includes(unit));
    }
    
    findAttackTargets(unit, fromTile) {
        const attackRange = unit.range || 1;
        const targets = [];
        
        for (const tile of this.game.map.tiles) {
            if (!tile.units || tile.units.length === 0) continue;
            if (tile.units[0].owner === this.playerId) continue;
            
            const distance = Utils.hexDistance(fromTile.q, fromTile.r, tile.q, tile.r);
            if (distance <= attackRange) {
                targets.push(tile);
            }
        }
        
        return targets;
    }
    
    findMovableTiles(unit, fromTile) {
        // 简化版移动范围计算
        const tiles = [];
        const movement = unit.movementLeft;
        
        for (const tile of this.game.map.tiles) {
            const distance = Utils.hexDistance(fromTile.q, fromTile.r, tile.q, tile.r);
            if (distance <= movement && distance > 0) {
                if (this.game.map.isPassable(tile, unit)) {
                    tiles.push(tile);
                }
            }
        }
        
        return tiles;
    }
    
    isPositionDangerous(tile) {
        // 检查是否在敌方攻击范围内
        const enemies = this.game.players.filter(p => p.id !== this.playerId)
            .flatMap(p => p.units);
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const distance = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
            const attackRange = enemy.range || 1;
            
            if (distance <= attackRange) {
                return true;
            }
        }
        
        return false;
    }
    
    hasNearbyAllies(tile) {
        const myUnits = this.game.players[this.playerId].units;
        
        for (const ally of myUnits) {
            const allyTile = this.getUnitTile(ally);
            if (!allyTile) continue;
            
            const distance = Utils.hexDistance(tile.q, tile.r, allyTile.q, allyTile.r);
            if (distance <= 2) {
                return true;
            }
        }
        
        return false;
    }
    
    countNearbyEnemies(tile) {
        let count = 0;
        const enemies = this.game.players.filter(p => p.id !== this.playerId)
            .flatMap(p => p.units);
        
        for (const enemy of enemies) {
            const enemyTile = this.getUnitTile(enemy);
            if (!enemyTile) continue;
            
            const distance = Utils.hexDistance(tile.q, tile.r, enemyTile.q, enemyTile.r);
            if (distance <= 3) {
                count++;
            }
        }
        
        return count;
    }
    
    findNearestCity(cities) {
        const myUnits = this.game.players[this.playerId].units;
        if (myUnits.length === 0) return cities[0];
        
        const avgPos = this.getAveragePosition(myUnits);
        
        return cities.reduce((nearest, city) => {
            const dist = Utils.hexDistance(avgPos.q, avgPos.r, city.q, city.r);
            const nearestDist = Utils.hexDistance(avgPos.q, avgPos.r, nearest.q, nearest.r);
            return dist < nearestDist ? city : nearest;
        });
    }
    
    getAveragePosition(units) {
        let sumQ = 0, sumR = 0;
        units.forEach(unit => {
            const tile = this.getUnitTile(unit);
            if (tile) {
                sumQ += tile.q;
                sumR += tile.r;
            }
        });
        return {
            q: Math.round(sumQ / units.length),
            r: Math.round(sumR / units.length)
        };
    }
    
    findPath(fromTile, toTile, unit) {
        // 简化版A*寻路
        const openSet = [fromTile];
        const cameFrom = new Map();
        const gScore = new Map();
        gScore.set(fromTile, 0);
        
        while (openSet.length > 0) {
            const current = openSet.shift();
            
            if (current === toTile) {
                // 重建路径
                const path = [current];
                let temp = current;
                while (cameFrom.has(temp)) {
                    temp = cameFrom.get(temp);
                    path.unshift(temp);
                }
                return path;
            }
            
            const neighbors = this.game.map.getNeighbors(current.q, current.r);
            for (const neighbor of neighbors) {
                if (!this.game.map.isPassable(neighbor, unit)) continue;
                
                const tentativeG = gScore.get(current) + 1;
                
                if (!gScore.has(neighbor) || tentativeG < gScore.get(neighbor)) {
                    cameFrom.set(neighbor, current);
                    gScore.set(neighbor, tentativeG);
                    if (!openSet.includes(neighbor)) {
                        openSet.push(neighbor);
                    }
                }
            }
        }
        
        return null;
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
