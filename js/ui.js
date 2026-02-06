// UI控制器
class UIController {
    constructor(game) {
        this.game = game;
        this.initializeElements();
        this.attachEventListeners();
    }
    
    initializeElements() {
        this.currentTurnEl = document.getElementById('current-turn');
        this.currentPlayerEl = document.getElementById('current-player');
        this.goldValueEl = document.getElementById('gold-value');
        this.tileDetailsEl = document.getElementById('tile-details');
        this.unitDetailsEl = document.getElementById('unit-details');
        this.recruitBtn = document.getElementById('recruit-btn');
        this.endTurnBtn = document.getElementById('end-turn-btn');
        this.panelToggle = document.getElementById('panel-toggle');
        this.tacticalPanel = document.getElementById('tactical-panel');
        
        // 添加面板折叠功能
        if (this.panelToggle) {
            this.panelToggle.addEventListener('click', () => {
                this.tacticalPanel.classList.toggle('collapsed');
            });
        }
    }
    
    attachEventListeners() {
        // 结束回合按钮（观战模式下不存在）
        if (this.endTurnBtn) {
            this.endTurnBtn.addEventListener('click', () => {
                this.game.endTurn();
            });
        }
        
        // 招募按钮可能在基准/无 DOM 场景中不存在，先检查
        if (this.recruitBtn) {
            this.recruitBtn.addEventListener('click', () => {
                this.showRecruitMenu();
            });
        }
    }
    
    update() {
        const player = this.game.getCurrentPlayer();
        
        // 更新顶部信息
        this.currentTurnEl.textContent = `回合 ${this.game.turnNumber}`;
        this.currentPlayerEl.textContent = this.game.isAIThinking ? 
            `${player.name} (思考中...)` : player.name;
        this.goldValueEl.textContent = player.money;
        
        // 更新经济收入显示
        this.updateIncomeDisplay();
        
        // 更新结束回合按钮状态（当AI回合或当前玩家是AI时禁用）
        if (this.endTurnBtn) {
            const isCurrentPlayerAI = this.game.aiPlayers && this.game.aiPlayers[this.game.currentPlayerIndex];
            const shouldDisable = this.game.isAIThinking || isCurrentPlayerAI;
            
            this.endTurnBtn.disabled = shouldDisable;
            if (shouldDisable) {
                this.endTurnBtn.style.opacity = '0.5';
                this.endTurnBtn.style.cursor = 'not-allowed';
            } else {
                this.endTurnBtn.style.opacity = '1';
                this.endTurnBtn.style.cursor = 'pointer';
            }
        }
        
        // 更新玩家徽章颜色
        const badge = document.querySelector('.player-badge');
        if (badge) {
            const color = player.id === 0 ? '#c0392b' : '#1f78d1';
            badge.style.borderColor = color;
            badge.style.boxShadow = `0 0 16px ${color}66, inset 0 2px 4px rgba(255,255,255,0.1)`;
        }
        
        // 更新选中地块信息
        if (this.game.selectedTile) {
            this.updateTileInfo(this.game.selectedTile);
        } else {
            this.tileDetailsEl.innerHTML = '<p class="empty-state">点击地图查看详情</p>';
            this.unitDetailsEl.innerHTML = '<p class="empty-state">未选择单位</p>';
        }
        
        // 更新按钮状态
        this.updateButtons();
    }
    
    // 计算并显示双方收入
    updateIncomeDisplay() {
        const p1Income = this.calculatePlayerIncome(0);
        const p2Income = this.calculatePlayerIncome(1);
        
        const p1El = document.getElementById('p1-income');
        const p2El = document.getElementById('p2-income');
        
        if (p1El) {
            p1El.textContent = `+${p1Income}/回合`;
            p1El.style.color = '#ef4444';
        }
        if (p2El) {
            p2El.textContent = `+${p2Income}/回合`;
            p2El.style.color = '#3b82f6';
        }
    }
    
    // 计算玩家收入
    calculatePlayerIncome(playerId) {
        let income = 0;
        
        for (const tile of this.game.map.tiles) {
            // 只计算该玩家拥有的地块
            if (tile.owner !== playerId) continue;
            
            // 基地收入（基地也是城市，但收入更高）
            if (tile.isBase && tile.baseOwner === playerId) {
                income += CONFIG.INCOME.BASE;
            }
            // 城市收入（非基地的城市）
            else if (tile.isCity) {
                income += CONFIG.INCOME.CITY;
            }
            // 普通地形收入
            else if (tile.income !== undefined && tile.income > 0) {
                income += tile.income;
            }
        }
        
        return income;
    }
    
    updateTileInfo(tile) {
        let info = `<div style="color: #e5e7eb;"><strong>地块坐标:</strong> (${tile.q}, ${tile.r})<br>`;
        info += `<strong>地形:</strong> ${this.getTerrainName(tile.terrain)}<br>`;
        
        // 显示经济收益
        let incomeInfo = '';
        if (tile.isBase) {
            incomeInfo = `<strong style="color: #10b981;">💰 收入:</strong> ${CONFIG.INCOME.BASE}金/回合<br>`;
        } else if (tile.isCity) {
            incomeInfo = `<strong style="color: #10b981;">💰 收入:</strong> ${CONFIG.INCOME.CITY}金/回合<br>`;
        } else if (tile.income !== undefined) {
            if (tile.income === 0) {
                incomeInfo = `<strong style="color: #6b7280;">💰 收入:</strong> 无<br>`;
            } else {
                incomeInfo = `<strong style="color: #10b981;">💰 收入:</strong> ${tile.income}金/回合<br>`;
            }
        }
        info += incomeInfo;
        
        if (tile.isCity) {
            if (tile.isBase) {
                info += `<strong style="color: #f59e0b;">⭐ 基地</strong><br>`;
            } else {
                info += `<strong style="color: #f59e0b;">城市</strong><br>`;
            }
            
            // 显示占领进度
            if (tile.maxCaptureProgress > 0) {
                const progress = tile.captureProgress || 0;
                const maxProgress = tile.maxCaptureProgress;
                const percentage = Math.floor((progress / maxProgress) * 100);
                
                info += `<div style="margin: 5px 0;">`;
                info += `<div style="font-size: 11px; margin-bottom: 2px; color: #9ca3af;">占领进度: ${progress}/${maxProgress}</div>`;
                info += `<div style="width: 100%; background: #374151; height: 8px; border-radius: 4px; overflow: hidden;">`;
                info += `<div style="width: ${percentage}%; background: linear-gradient(90deg, #10b981, #34d399); height: 100%;"></div>`;
                info += `</div></div>`;
            }
        }
        
        if (tile.owner !== null) {
            const owner = this.game.players[tile.owner];
            const color = owner.id === 0 ? '#c0392b' : '#1f78d1';
            info += `<strong>所有者:</strong> <span style="color: ${color};">${owner.name}</span><br>`;
        }
        
        info += `</div>`;
        this.tileDetailsEl.innerHTML = info;
        
        // 计算地形防御加成
        let terrainBonus = 0;
        let terrainName = '';
        if (tile.isBase) {
            terrainBonus = 1.2; // 基地+120%
            terrainName = '基地';
        } else if (tile.terrain === 'mountain') {
            terrainBonus = 0.8; // 山地+80%
            terrainName = '山地';        } else if (tile.terrain === CONFIG.TERRAIN.FOREST) {
            terrainBonus = 0.3; // 森林+30%
            terrainName = '森林';        } else if (tile.isCity) {
            terrainBonus = 0.4; // 城市+40%
            terrainName = '城市';
        }
        
        // 更新单位信息（显示所有单位）
        if (tile.units && tile.units.length > 0) {
            let unitInfo = `<div style="color: #e5e7eb;"><strong>格子上的单位 (${tile.units.length}/3):</strong><br>`;
            tile.units.forEach((unit, index) => {
                const isSelected = index === this.game.selectedUnitIndex;
                const bgColor = isSelected ? 'rgba(217, 119, 6, 0.2)' : 'rgba(37, 45, 61, 0.6)';
                const borderColor = isSelected ? '#d97706' : '#374151';
                const style = `background: ${bgColor}; padding: 8px; margin: 5px 0; border: 2px solid ${borderColor}; border-radius: 4px; cursor: pointer;`;
                unitInfo += `<div style="${style}" onclick="game.selectUnit(${index})">`;
                unitInfo += `<strong style="color: #f59e0b;">${index + 1}. ${unit.stats.name}</strong> ${isSelected ? '(已选中)' : ''}<br>`;
                const healthPercent = Math.round((unit.currentHealth / unit.stats.health) * 100);
                const effectiveDefense = unit.getEffectiveDefense();
                const defenseWithTerrain = Math.round(effectiveDefense * (1 + terrainBonus));
                
                // 计算攻击加成
                const effectiveAttack = unit.getEffectiveAttack();
                const terrain = tile.terrain;
                let attackBonus = 0;
                if (CONFIG.TERRAIN_ATTACK_BONUS[terrain] && CONFIG.TERRAIN_ATTACK_BONUS[terrain][unit.type]) {
                    attackBonus = CONFIG.TERRAIN_ATTACK_BONUS[terrain][unit.type];
                }
                const attackWithTerrain = Math.round(effectiveAttack * (1 + attackBonus));
                
                const hpColor = healthPercent > 60 ? '#10b981' : (healthPercent > 30 ? '#f59e0b' : '#ef4444');
                unitInfo += `<span style="color: ${hpColor};">生命:${Math.round(unit.currentHealth)}/${unit.stats.health} (${healthPercent}%)</span> `;
                unitInfo += `攻:${effectiveAttack}`;
                if (attackBonus > 0) {
                    unitInfo += `→<strong style="color:#ef4444;">${attackWithTerrain}</strong>`;
                }
                unitInfo += ` `;
                unitInfo += `防:${effectiveDefense}`;
                if (terrainBonus > 0) {
                    unitInfo += `→<strong style="color:#1f78d1;">${defenseWithTerrain}</strong>`;
                }
                unitInfo += `<br>`;
                unitInfo += `移动力:${unit.movementLeft}/${unit.stats.movement}`;
                if (index < tile.units.length - 1 && tile.units[index].owner === tile.units[index + 1].owner) {
                    unitInfo += ` <button onclick="game.swapUnits(${index}, ${index + 1})" style="font-size: 10px; padding: 2px 6px; background: #374151; color: #e5e7eb; border: 1px solid #4b5563; border-radius: 3px; cursor: pointer;">↓交换</button>`;
                }
                unitInfo += `</div>`;
            });
            // 如果选中的单位存在，显示详细信息
            if (this.game.selectedUnitIndex < tile.units.length) {
                unitInfo += '<hr style="margin: 10px 0; border-top: 1px solid #374151;">';
                unitInfo += tile.units[this.game.selectedUnitIndex].getInfo(terrainBonus, tile);
            }
            unitInfo += `</div>`;
            this.unitDetailsEl.innerHTML = unitInfo;
        } else {
            this.unitDetailsEl.innerHTML = '<p class="empty-state" style="color: #6b7280;">无单位</p>';
        }
    }
    
    getTerrainName(terrain) {
        switch (terrain) {
            case CONFIG.TERRAIN.LAND: return '陆地';
            case CONFIG.TERRAIN.WATER: return '水域';
            case CONFIG.TERRAIN.MOUNTAIN: return '山地';
            case CONFIG.TERRAIN.CITY: return '城市';
            default: return '未知';
        }
    }
    
    updateButtons() {
        const tile = this.game.selectedTile;
        const player = this.game.getCurrentPlayer();
        
        // 当前玩家是AI时禁用所有操作按钮
        const isCurrentPlayerAI = this.game.aiPlayers && this.game.aiPlayers[this.game.currentPlayerIndex];
        
        // 招募按钮（格子未满且是己方城市，且当前玩家不是AI）
        this.recruitBtn.disabled = isCurrentPlayerAI || !(tile && tile.isCity && tile.owner === player.id && tile.units.length < 3);
    }
    
    showRecruitMenu() {
        const tile = this.game.selectedTile;
        if (!tile || !tile.isCity || tile.unit) return;
        
        const player = this.game.getCurrentPlayer();
        let menu = '<div style="color: #e5e7eb;"><h4 style="color: #f59e0b; margin-bottom: 10px;">招募单位</h4>';
        
        for (const [key, unitType] of Object.entries(CONFIG.UNIT_TYPES)) {
            const canAfford = player.money >= unitType.cost;
            const shortage = Math.max(0, unitType.cost - player.money);
            const opacity = canAfford ? '1' : '0.5';
            const cursor = canAfford ? 'pointer' : 'not-allowed';
            const bgColor = canAfford ? 'rgba(37, 45, 61, 0.6)' : 'rgba(37, 45, 61, 0.3)';
            const borderColor = canAfford ? '#d97706' : '#374151';
            
            // 【方案A-4】资源不足差额提示
            let costDisplay = '';
            if (canAfford) {
                costDisplay = `<span style="color: #fbbf24;">${unitType.cost}金</span>`;
            } else {
                costDisplay = `<span style="color: #ef4444;">${unitType.cost}金</span> <span style="color: #ef4444; font-size: 11px;">(缺少${shortage}金)</span>`;
            }
            
            // 特殊能力标识
            let specialAbility = '';
            if (unitType.range && unitType.range > 1) {
                specialAbility += `<span style="color: #ef4444;">📍射程${unitType.range}</span> `;
            }
            if (unitType.areaAttack) {
                specialAbility += `<span style="color: #f59e0b;">💥范围伤害</span> `;
            }
            
            menu += `
                <div class="recruit-option" data-unit-type="${key}" data-can-afford="${canAfford}"
                     style="opacity: ${opacity}; cursor: ${cursor}; padding: 10px; background: ${bgColor}; border: 1px solid ${borderColor}; margin: 8px 0; border-radius: 4px; transition: all 0.2s;">
                    <strong style="color: #f59e0b;">${unitType.name}</strong> - ${costDisplay}<br>
                    <span style="color: #9ca3af; font-size: 12px;">生命:${unitType.health} 攻:${unitType.attack} 防:${unitType.defense} 移:${unitType.movement}</span>
                    ${specialAbility ? '<br>' + specialAbility : ''}
                </div>
            `;
        }
        
        menu += '</div>';
        this.unitDetailsEl.innerHTML = menu;
        
        // 添加事件委托
        const options = this.unitDetailsEl.querySelectorAll('.recruit-option');
        options.forEach(option => {
            option.addEventListener('click', () => {
                const unitType = option.dataset.unitType;
                const canAfford = option.dataset.canAfford === 'true';
                if (canAfford) {
                    this.game.recruitUnit(unitType);
                }
            });
        });
    }
    
    showMessage(message, type = 'info') {
        const modal = document.getElementById('message-modal');
        const content = modal.querySelector('.message-content');
        const icon = document.getElementById('message-icon');
        const text = document.getElementById('message-text');
        
        // 清除旧的类型样式
        content.className = 'message-content';
        
        // 添加新的类型样式
        content.classList.add(type);
        
        // 设置消息文本
        text.textContent = message;
        
        // 显示弹窗
        modal.style.display = 'flex';
        
        // 自动隐藏（观战模式下更快）
        if (this.messageTimeout) {
            clearTimeout(this.messageTimeout);
        }
        const autoHideDelay = this.game.spectatorMode ? 800 : 2000;
        this.messageTimeout = setTimeout(() => {
            modal.style.display = 'none';
        }, autoHideDelay);
        
        // 点击弹窗也可关闭
        modal.onclick = () => {
            modal.style.display = 'none';
            if (this.messageTimeout) {
                clearTimeout(this.messageTimeout);
            }
        };
    }
    
    // 显示战斗预测弹窗
    showBattlePrediction(prediction) {
        return new Promise((resolve) => {
            const modal = document.getElementById('battle-prediction-modal');
            
            // 填充数据
            document.getElementById('pred-damage').textContent = prediction.damage;
            document.getElementById('pred-attacker-hp').textContent = 
                `${prediction.attackerHPAfter} (${prediction.attackerHealthPercent}%)`;
            document.getElementById('pred-attacker-bar').style.width = 
                `${prediction.attackerHealthPercent}%`;
            
            if (prediction.targetDestroyed) {
                document.getElementById('pred-counter').textContent = '被击毁';
                document.getElementById('pred-target-hp').textContent = '0 (0%)';
                document.getElementById('pred-target-bar').style.width = '0%';
            } else {
                document.getElementById('pred-counter').textContent = prediction.counterDamage;
                document.getElementById('pred-target-hp').textContent = 
                    `${prediction.targetHPAfter} (${prediction.targetHealthPercent}%)`;
                document.getElementById('pred-target-bar').style.width = 
                    `${prediction.targetHealthPercent}%`;
            }
            
            // 风险评估
            const warning = document.getElementById('battle-warning');
            warning.className = 'battle-warning';
            if (prediction.attackerDestroyed) {
                warning.textContent = '⚠️ 警告：你的单位将被消灭！';
                warning.classList.add('danger');
            } else if (prediction.attackerHealthPercent < 30) {
                warning.textContent = '⚠️ 警告：你的单位将严重受损！';
                warning.classList.add('danger');
            } else if (prediction.attackerHealthPercent < 60) {
                warning.textContent = '⚡ 注意：你的单位将受到中等伤害';
                warning.classList.add('caution');
            } else {
                warning.textContent = '✓ 预计战斗对你有利';
                warning.classList.add('favorable');
            }
            
            // 显示弹窗
            modal.style.display = 'flex';
            
            // 绑定按钮事件
            const confirmBtn = document.getElementById('battle-confirm');
            const cancelBtn = document.getElementById('battle-cancel');
            
            const handleConfirm = () => {
                modal.style.display = 'none';
                confirmBtn.removeEventListener('click', handleConfirm);
                cancelBtn.removeEventListener('click', handleCancel);
                resolve(true);
            };
            
            const handleCancel = () => {
                modal.style.display = 'none';
                confirmBtn.removeEventListener('click', handleConfirm);
                cancelBtn.removeEventListener('click', handleCancel);
                resolve(false);
            };
            
            confirmBtn.addEventListener('click', handleConfirm);
            cancelBtn.addEventListener('click', handleCancel);
        });
    }
    
    // 格式化战斗预测信息（保留用于兼容）
    formatBattlePrediction(prediction) {
        let message = '⚔️ 战斗预测\n\n';
        
        // 攻击方信息
        message += `你的单位将造成: ${prediction.damage} 伤害\n`;
        message += `攻击后你的HP: ${prediction.attackerHPAfter} (${prediction.attackerHealthPercent}%)\n\n`;
        
        // 防守方信息
        if (prediction.targetDestroyed) {
            message += `敌方单位将被击毁！ ✓\n`;
        } else {
            message += `敌方单位将反击: ${prediction.counterDamage} 伤害\n`;
            message += `敌方剩余HP: ${prediction.targetHPAfter} (${prediction.targetHealthPercent}%)\n`;
        }
        
        // 风险评估
        if (prediction.attackerDestroyed) {
            message += `\n⚠️ 警告：你的单位将被消灭！\n`;
        } else if (prediction.attackerHealthPercent < 30) {
            message += `\n⚠️ 警告：你的单位将严重受损！\n`;
        } else if (prediction.attackerHealthPercent < 60) {
            message += `\n⚡ 注意：你的单位将受到中等伤害\n`;
        } else {
            message += `\n✓ 预计战斗对你有利\n`;
        }
        
        message += `\n确认发起攻击？`;
        return message;
    }
}
