// 游戏主类
class Game {
    constructor(playerConfig = null) {
        this.canvas = document.getElementById('game-canvas');
        this.ctx = this.canvas.getContext('2d');
        
        // 设置画布大小
        this.canvas.width = CONFIG.CANVAS_WIDTH;
        this.canvas.height = CONFIG.CANVAS_HEIGHT;
        
        // 玩家配置（默认双强力AI）
        this.playerConfig = playerConfig || {
            red: 'advanced-ai',   // 'player', 'ai', 'advanced-ai'
            blue: 'advanced-ai'
        };
        
        // 初始化游戏状态
        this.map = new GameMap(CONFIG.MAP_COLS, CONFIG.MAP_ROWS);
        
        // 根据配置设置玩家名称
        const redName = this.getPlayerName(0, this.playerConfig.red);
        const blueName = this.getPlayerName(1, this.playerConfig.blue);
        
        this.players = [
            new Player(0, redName, CONFIG.COLORS.PLAYER1),
            new Player(1, blueName, CONFIG.COLORS.PLAYER2)
        ];
        this.currentPlayerIndex = 0;
        this.turnNumber = 1;
        this.combatSystem = new CombatSystem();
        
        // AI系统 - 根据配置创建
        this.aiPlayers = [null, null];
        this.setupAI(0, this.playerConfig.red);
        this.setupAI(1, this.playerConfig.blue);
        
        this.isAIThinking = false;
        this.gameOver = false;      // 游戏结束标志
        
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
        
        // 视图偏移 - 从左上角开始，留出边距
        this.offsetX = 50;
        this.offsetY = 50;

        // 特效管理器（用于短促、冷峻的交火视觉）
        this.vfxManager = new VisualEffectManager();
        
        // 选中状态
        this.selectedTile = null;
        this.selectedUnitIndex = 0; // 选中的单位索引
        this.movableTiles = []; // 可移动的格子
        this.attackableTiles = []; // 可攻击的格子
        this.threatRangeTiles = []; // 敌方威胁范围（红色云图）
        
        // UI控制器
        this.ui = new UIController(this);
        
        // 添加初始单位
        this.addStartingUnits();
        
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
                this.aiPlayers[playerId] = new AdvancedAI(this, playerId, 'hard');
                console.log(`玩家${playerId}使用强力AI`);
                break;
        }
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
    
    // 显示胜利界面
    showVictoryScreen(winnerName, loserName) {
        const modal = document.getElementById('victory-modal');
        const title = document.getElementById('victory-title');
        const message = document.getElementById('victory-message');
        
        title.textContent = `${winnerName} 胜利！`;
        message.textContent = `成功攻占了 ${loserName} 的基地，赢得了战争！`;
        modal.style.display = 'flex';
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
    doRestart(playerConfig) {
        console.log('开始新游戏...', playerConfig);
        
        // 更新玩家配置
        this.playerConfig = playerConfig;
        
        // 重新初始化游戏
        this.currentPlayerIndex = 0;
        this.turnNumber = 1;
        this.selectedTile = null;
        this.selectedUnitIndex = 0;
        this.movableTiles = [];
        this.attackableTiles = [];
        this.threatRangeTiles = [];
        this.gameOver = false;      // 重置游戏结束标志
        this.isAIThinking = false;  // 重置AI思考状态
        this.isPaused = false;      // 重置暂停状态
        
        // 重新生成地图（使用GameMap类名）
        this.map = new GameMap(CONFIG.MAP_COLS, CONFIG.MAP_ROWS);
        
        // 根据配置设置玩家名称
        const redName = this.getPlayerName(0, this.playerConfig.red);
        const blueName = this.getPlayerName(1, this.playerConfig.blue);
        
        // 重新创建玩家
        this.players = [
            new Player(0, redName, CONFIG.COLORS.PLAYER1),
            new Player(1, blueName, CONFIG.COLORS.PLAYER2)
        ];
        
        // 重新设置AI
        this.aiPlayers = [null, null];
        this.setupAI(0, this.playerConfig.red);
        this.setupAI(1, this.playerConfig.blue);
        
        // 更新观战模式
        const redIsAI = this.playerConfig.red !== 'player';
        const blueIsAI = this.playerConfig.blue !== 'player';
        this.spectatorMode = redIsAI && blueIsAI;
        
        // 更新观战UI
        this.updateSpectatorUI();
        
        // 添加初始单位
        this.addStartingUnits();
        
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
        
        // 初始化tooltip
        this.tooltip = document.getElementById('hex-tooltip');
    }
    
    handleClick(e) {
        // AI回合禁止操作
        if (this.isAIThinking) return;
        
        // 当前玩家是AI时禁止操作
        if (this.aiPlayers[this.currentPlayerIndex]) return;
        
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left - this.offsetX;
        const y = e.clientY - rect.top - this.offsetY;
        
        const coords = Utils.pixelToAxial(x, y, CONFIG.HEX_RADIUS);
        const tile = this.map.getTile(coords.q, coords.r);
        
        if (!tile) return;
        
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
        const range = unit.stats.range || 1;
        return distance <= range;
    }
    
    // 获取单位的攻击范围内的所有格子
    getAttackRangeTiles(tile, unit) {
        const range = unit.stats.range || 1;
        const tiles = [];
        
        for (const t of this.map.tiles) {
            const distance = Utils.hexDistance(tile.q, tile.r, t.q, t.r);
            if (distance > 0 && distance <= range) {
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
        // 检查是否有足够的移动力攻击（火炮和轰炸机需要2点，其他单位需要1点）
        const attackCost = (unit.type === 'ARTILLERY' || unit.type === 'BOMBER') ? 2 : 1;
        if (unit.movementLeft < attackCost) {
            return []; // 移动力不足，无法攻击
        }
        
        const allInRange = this.getAttackRangeTiles(tile, unit);
        const currentPlayer = this.getCurrentPlayer();
        
        // 只返回有敌方单位的格子
        return allInRange.filter(t => 
            t.units && 
            t.units.length > 0 && 
            t.units[0].owner !== currentPlayer.id
        );
    }
    
    handleMouseMove(e) {
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left - this.offsetX;
        const y = e.clientY - rect.top - this.offsetY;
        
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
    
    showTooltip(x, y, tile) {
        const currentPlayer = this.getCurrentPlayer();
        const isOwned = tile.owner === currentPlayer.id;
        
        let content = `<div class="tooltip-row">`;
        content += `<span class="tooltip-label">${tile.isBase ? '🏰 基地' : '🏛️ 城市'}</span>`;
        content += `</div>`;
        
        if (isOwned) {
            content += `<div class="tooltip-row">`;
            content += `<span class="tooltip-label">💰 收入</span>`;
            content += `<span class="tooltip-value">+${tile.isBase ? CONFIG.CITIES.BASE_INCOME : CONFIG.CITIES.CITY_INCOME}</span>`;
            content += `</div>`;
            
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
            } else {
                this.movableTiles = [];
                this.attackableTiles = [];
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
        
        // 触发特效（视觉层）
        try {
            if (this.vfxManager) {
                const fromPos = Utils.axialToPixel(this.selectedTile.q, this.selectedTile.r, CONFIG.HEX_RADIUS);
                const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                const startPos = { x: fromPos.x + this.offsetX, y: fromPos.y + this.offsetY };
                const endPos = { x: toPos.x + this.offsetX, y: toPos.y + this.offsetY };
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
                const startPos = { x: fromPos.x + this.offsetX, y: fromPos.y + this.offsetY };
                const endPos = { x: toPos.x + this.offsetX, y: toPos.y + this.offsetY };
                const vfxInfo = this.vfxManager.triggerAttack(startPos, endPos, attacker.type) || {};
                travelTime = vfxInfo.travelTime || 0;
                impactDelay = vfxInfo.impactDelay || impactDelay;
            }
        } catch (e) {}

        // 等待弹道到达
        await new Promise(resolve => setTimeout(resolve, travelTime));

        // 触发命中爆炸
        try {
            if (this.vfxManager) {
                const pos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                this.vfxManager.addEffect(new ExplosionEffect(pos.x + this.offsetX, pos.y + this.offsetY, attacker.type));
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

        // 先更新UI显示（剩余生命），稍后再做移除/推进以同步视觉
        this.ui.update();

        await new Promise(resolve => setTimeout(resolve, impactDelay));

        // 处理战斗结果
        if (result.result.attackerDestroyed) {
            // 攻击者被消灭
            const attackerPlayer = this.players[attacker.owner];
            attackerPlayer.removeUnit(attacker);
            this.selectedTile.units.splice(this.selectedUnitIndex, 1);
        } else {
            // 攻击者存活，消耗移动力（火炮和轰炸机消耗2点，其他单位1点）
            const movementCost = (attacker.type === 'ARTILLERY' || attacker.type === 'BOMBER') ? 2 : 1;
            attacker.movementLeft = Math.max(0, attacker.movementLeft - movementCost);
        }

        if (result.result.targetDestroyed) {
            const defenderPlayer = this.players[defender.owner];
            defenderPlayer.removeUnit(defender);
            // 确保移除的是被击毁的目标单位（原代码直接 shift 可能移除错误的单位）
            const defIndex = targetTile.units.findIndex(u => u === defender || u.id === defender.id);
            if (defIndex > -1) {
                targetTile.units.splice(defIndex, 1);
            }

            // 远程攻击单位（火炮、轰炸机）不会进入敌军格子
            const isRangedUnit = attacker.type === 'ARTILLERY' || attacker.type === 'BOMBER';

            // 检查目标格子是否还有敌军
            const hasEnemyUnits = targetTile.units.length > 0 && targetTile.units[0].owner !== attacker.owner;

            // 重型坦克特性：如果击败目标后格子中还有其他敌方单位，返还1点行动力
            if (attacker.type === 'HEAVY_TANK' && !result.result.attackerDestroyed && hasEnemyUnits) {
                attacker.movementLeft = Math.min(attacker.movementLeft + 1, attacker.stats.movement);
            }

            if (!isRangedUnit && !result.result.attackerDestroyed && !hasEnemyUnits && targetTile.units.length < 3) {
                // 非远程单位，且目标格子没有敌军，且有空位，移动到目标位置
                this.selectedTile.units.splice(this.selectedUnitIndex, 1);
                targetTile.units.unshift(attacker); // 添加到第一个位置
                targetTile.owner = attacker.owner;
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
                }
            });
            this.ui.showMessage(splashMsg, 'combat');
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
        
        // 检查是否可以移动（传入单位信息）
        if (!this.map.isPassable(targetTile, unit)) {
            this.ui.showMessage('该单位无法进入此地形或格子已满', 'warning');
            return;
        }
        
        const distance = Utils.hexDistance(
            this.selectedTile.q, this.selectedTile.r,
            targetTile.q, targetTile.r
        );
        
        // 计算地形移动代价（只允许移动到相邻格子，distance应该为1）
        const movementCost = this.map.getTerrainMovementCost(targetTile, unit);
        
        if (movementCost > unit.movementLeft) {
            this.ui.showMessage(`移动力不足（需要${movementCost}点，剩余${unit.movementLeft}点）`, 'warning');
            return;
        }
        
        // 执行移动
        this.selectedTile.units.splice(this.selectedUnitIndex, 1);
        targetTile.units.push(unit);
        unit.movementLeft -= movementCost;
        
        // 普通地块可以直接占领
        if (!targetTile.isCity && !targetTile.isBase) {
            targetTile.owner = unit.owner;
        }
        
        // 移动后选择目标格子，重新计算范围
        this.selectedTile = targetTile;
        this.selectedUnitIndex = targetTile.units.length - 1;
        
        // 重新计算可移动和可攻击范围
        this.movableTiles = this.getMovableTiles(targetTile, unit);
        this.attackableTiles = this.getAttackableTiles(targetTile, unit);
        
        this.ui.update();
    }
    
    recruitUnit(type, cityTile = null) {
        const player = this.getCurrentPlayer();
        const tile = cityTile || this.selectedTile;
        
        if (!tile) return false;
        
        // 检查基地所有权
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
        
        if (player.recruitUnit(type, tile)) {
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
    
    endTurn() {
        // AI回合时禁止手动结束回合
        if (this.isAIThinking) return;
        
        // 清除选择和范围显示
        this.selectedTile = null;
        this.movableTiles = [];
        this.attackableTiles = [];
        
        // 切换到下一个玩家
        this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
        
        // 如果回到第一个玩家，回合数+1
        if (this.currentPlayerIndex === 0) {
            this.turnNumber++;
        }
        
        // 处理新玩家的占领进度（在对方回合结束后计算）
        this.processCaptureProgress(this.currentPlayerIndex);
        
        // 收集回合收入
        const player = this.getCurrentPlayer();
        const income = player.collectIncome(this.map);
        
        // 显示详细收入信息
        let incomeMsg = `${player.name} 的回合！\n`;
        incomeMsg += `总收入: ${income.total}金\n`;
        if (income.baseCount > 0) {
            incomeMsg += `基地 x${income.baseCount}: ${income.bases}金\n`;
        }
        if (income.cityCount > 0) {
            incomeMsg += `城市 x${income.cityCount}: ${income.cities}金\n`;
        }
        if (income.terrainCount > 0) {
            incomeMsg += `地形 x${income.terrainCount}: ${income.terrain}金`;
        }
        
        this.ui.showMessage(incomeMsg, 'income');
        this.ui.update();
        
        // 检查是否轮到AI
        const currentAI = this.aiPlayers[this.currentPlayerIndex];
        if (currentAI) {
            // 下一个玩家是AI，执行AI回合
            this.executeAITurn();
        }
        // 如果下一个玩家是人类，什么都不做，等待玩家操作
    }
    
    // 执行AI回合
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
    
    // 处理占领进度
    processCaptureProgress(playerId) {
        let gameEnded = false;
        
        const citiesToCapture = this.map.tiles.filter(t => 
            (t.isCity || t.isBase) && 
            t.units && t.units.length > 0
        );
        
        for (const tile of citiesToCapture) {
            if (gameEnded) break;
            
            // 检查是否有步兵驻扎
            const infantry = tile.units.filter(u => u.type === 'INFANTRY' && u.owner === playerId);
            
            if (infantry.length === 0) {
                // 没有当前玩家的步兵，不处理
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
            
            // 增加占领进度
            const captureRate = CONFIG.CAPTURE.INFANTRY_CAPTURE_RATE * infantry.length;
            tile.captureProgress += captureRate;
            
            // 检查是否占领完成
            if (tile.captureProgress >= tile.maxCaptureProgress) {
                tile.captureProgress = 0; // 重置进度
                tile.owner = playerId;
                tile.capturingPlayer = null; // 占领完成，重置
                
                if (tile.isBase) {
                    // 占领基地，游戏结束！
                    console.log('=== 基地被占领！===');
                    console.log('占领玩家:', playerId, '原基地所有者:', tile.baseOwner);
                    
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
                    this.ui.showMessage(`占领了一座城市！`, 'capture');
                }
            }
        }
        
        // 检查所有正在被占领的城市，如果没有步兵了则清零进度
        const allCapturingTiles = this.map.tiles.filter(t => 
            t.capturingPlayer !== null && (t.isCity || t.isBase)
        );
        
        allCapturingTiles.forEach(tile => {
            // 检查是否还有占领玩家的步兵
            const hasInfantry = tile.units && tile.units.some(u => 
                u.type === 'INFANTRY' && u.owner === tile.capturingPlayer
            );
            
            if (!hasInfantry) {
                // 步兵离开，清零进度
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
        // 在下一帧继续
        requestAnimationFrame((t) => this.gameLoop(t));
    }
    
    update(deltaTime) {
        // 游戏逻辑更新 (deltaTime 单位 ms)
        // 1) 为血量低的单位生成烟雾特效（战场即时感）
        try {
            for (const player of this.players) {
                for (const unit of player.units) {
                    try {
                        const hpPercent = unit.currentHealth / unit.stats.health;
                        if (hpPercent < 0.3) {
                            try {
                                const nowMs = (typeof performance !== 'undefined') ? performance.now() : Date.now();
                                if (!unit.nextSmokeAt || nowMs >= unit.nextSmokeAt) {
                                    const unitTile = this.map.getUnitTile(unit);
                                    if (!unitTile) continue;
                                    const pos = Utils.axialToPixel(unitTile.q, unitTile.r, CONFIG.HEX_RADIUS);
                                    if (this.vfxManager && typeof SmokeParticle !== 'undefined') {
                                        this.vfxManager.addEffect(new SmokeParticle(pos.x + this.offsetX, pos.y + this.offsetY - 8));
                                    }
                                    unit.nextSmokeAt = nowMs + 300; // 每300ms产生一次烟雾
                                }
                            } catch (e) {}
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}
    }
    
    render() {
        // 清空画布 - 使用深色主题背景
        this.ctx.fillStyle = '#1a2332';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        
        // 绘制地图（传递可攻击和可移动范围、威胁范围以及game对象）
        this.map.draw(
            this.ctx, 
            this.offsetX, 
            this.offsetY, 
            this.selectedTile, 
            this.attackableTiles || [], 
            this.movableTiles || [],
            this.threatRangeTiles || [],
            this
        );

        // 在所有地图与单位之上绘制短时特效
        if (this.vfxManager) this.vfxManager.draw(this.ctx);
    }
}
