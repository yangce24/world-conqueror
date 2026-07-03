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
        this.tileDetailsEl = document.getElementById('tile-details');
        this.unitDetailsEl = document.getElementById('unit-details');
        this.recruitBtn = document.getElementById('recruit-btn');
        this.promoteBtn = document.getElementById('promote-btn');
        this.endTurnBtn = document.getElementById('end-turn-btn');
        this.panelToggle = document.getElementById('panel-toggle');
        this.tacticalPanel = document.getElementById('tactical-panel');
        
        // 士气UI元素
        this.moraleBar = document.getElementById('morale-bar');
        this.moraleRedValue = document.getElementById('morale-red-value');
        this.moraleBlueValue = document.getElementById('morale-blue-value');
        this.moraleRedTier = document.getElementById('morale-red-tier');
        this.moraleBlueTier = document.getElementById('morale-blue-tier');
        this.moraleFillRed = document.getElementById('morale-fill-red');
        this.moraleFillBlue = document.getElementById('morale-fill-blue');
        
        // 经济对比UI元素
        this.econRedGold = document.getElementById('econ-red-gold');
        this.econBlueGold = document.getElementById('econ-blue-gold');
        this.econRedIncome = document.getElementById('econ-red-income');
        this.econBlueIncome = document.getElementById('econ-blue-income');
        this.econFillRed = document.getElementById('econ-fill-red');
        this.econFillBlue = document.getElementById('econ-fill-blue');
        
        // 天赋两侧标签
        this.talentFlankRed = document.getElementById('talent-flank-red');
        this.talentFlankBlue = document.getElementById('talent-flank-blue');
        
        // 天赋UI元素
        this.talentBtn = document.getElementById('talent-btn');
        this.talentModal = document.getElementById('talent-modal');
        this.talentGrid = document.getElementById('talent-grid');
        this.talentClose = document.getElementById('talent-close');

        // 贷款UI元素
        this.loanBtn = document.getElementById('loan-btn');
        this.loanModal = document.getElementById('loan-modal');
        this.loanClose = document.getElementById('loan-close');
        this.loanSlider = document.getElementById('loan-slider');
        this.loanSliderVal = document.getElementById('loan-slider-val');
        this.loanTierLabel = document.getElementById('loan-tier-label');
        this.loanTierRate = document.getElementById('loan-tier-rate');
        this.loanDetailRate = document.getElementById('loan-detail-rate');
        this.loanDetailTotal = document.getElementById('loan-detail-total');
        this.loanDetailPerTurn = document.getElementById('loan-detail-per-turn');
        this.loanCancelBtn = document.getElementById('loan-cancel');
        this.loanConfirmBtn = document.getElementById('loan-confirm');
        this.loanWarning = document.getElementById('loan-warning');

        // 国际声望UI元素
        this.wsRedValue = document.getElementById('ws-red-value');
        this.wsBlueValue = document.getElementById('ws-blue-value');

        // 世界事件UI元素
        this.weModal = document.getElementById('world-event-modal');
        this.weTitle = document.getElementById('we-title');
        this.weCategory = document.getElementById('we-category');
        this.weDescription = document.getElementById('we-description');
        this.weChoices = document.getElementById('we-choices');
        this.weResultModal = document.getElementById('world-event-result');
        this.werTitle = document.getElementById('wer-title');
        this.werChoices = document.getElementById('wer-choices');
        this.werEffects = document.getElementById('wer-effects');
        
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
                try { if (window.soundManager) window.soundManager.playClick(); } catch (e) {}
                this.game.endTurn();
            });
        }
        
        // 招募按钮可能在基准/无 DOM 场景中不存在，先检查
        if (this.recruitBtn) {
            this.recruitBtn.addEventListener('click', () => {
                try { if (window.soundManager) window.soundManager.playClick(); } catch (e) {}
                this.showRecruitMenu();
            });
        }
        if (this.promoteBtn) {
            this.promoteBtn.addEventListener('click', () => {
                const target = this.game.selectedTile;
                if (!target || !target.units || target.units.length === 0) return;
                const unit = target.units[this.game.selectedUnitIndex];
                const player = this.game.players[this.game.currentPlayerIndex];
                if (player.promoteToGeneral(unit)) {
                    this.update();
                    this.game.ui.showMessage(`${unit.stats.name} 晋升为将领！`, 'success');
                    this.game.ui.update(); // redraw
                } else {
                    this.game.ui.showMessage(`资金不足（需要 $${player.generalCost}）或已有将领`, 'warning');
                }
            });
        }
        
        // 天赋按钮
        if (this.talentBtn) {
            this.talentBtn.addEventListener('click', () => {
                try { if (window.soundManager) window.soundManager.playClick(); } catch (e) {}
                this.toggleTalentPanel();
            });
        }
        if (this.talentClose) {
            this.talentClose.addEventListener('click', () => { this.talentModal.style.display = 'none'; });
        }
        if (this.talentModal) {
            this.talentModal.addEventListener('click', (e) => {
                if (e.target === this.talentModal) this.talentModal.style.display = 'none';
            });
        }

        // 贷款按钮
        if (this.loanBtn) {
            this.loanBtn.addEventListener('click', () => {
                try { if (window.soundManager) window.soundManager.playClick(); } catch (e) {}
                this.showLoanModal();
            });
        }
        // 贷款弹窗关闭
        if (this.loanClose) {
            this.loanClose.addEventListener('click', () => { this.hideLoanModal(); });
        }
        if (this.loanModal) {
            this.loanModal.addEventListener('click', (e) => {
                if (e.target === this.loanModal) this.hideLoanModal();
            });
        }
        if (this.loanCancelBtn) {
            this.loanCancelBtn.addEventListener('click', () => { this.hideLoanModal(); });
        }
        if (this.loanConfirmBtn) {
            this.loanConfirmBtn.addEventListener('click', () => { this.confirmLoan(); });
        }
        if (this.loanSlider) {
            this.loanSlider.addEventListener('input', () => { this.updateLoanSlider(); });
        }

        // 音频滑块
        this.initAudioControls();
    }

    initAudioControls() {
        const musicSlider = document.getElementById('music-volume');
        const sfxSlider = document.getElementById('sfx-volume');
        const ambSlider = document.getElementById('amb-volume');

        if (musicSlider) {
            // 从 localStorage 恢复
            const savedMusic = localStorage.getItem('wc_music_vol');
            if (savedMusic !== null) {
                musicSlider.value = savedMusic;
                document.getElementById('music-vol-val').textContent = savedMusic + '%';
            }
            musicSlider.addEventListener('input', () => {
                const v = parseInt(musicSlider.value) / 100;
                document.getElementById('music-vol-val').textContent = musicSlider.value + '%';
                if (window.soundManager) window.soundManager.setMusicVolume(v);
                localStorage.setItem('wc_music_vol', musicSlider.value);
            });
            // 初始应用
            if (window.soundManager) window.soundManager.setMusicVolume(parseInt(musicSlider.value) / 100);
        }

        if (sfxSlider) {
            const savedSfx = localStorage.getItem('wc_sfx_vol');
            if (savedSfx !== null) {
                sfxSlider.value = savedSfx;
                document.getElementById('sfx-vol-val').textContent = savedSfx + '%';
            }
            sfxSlider.addEventListener('input', () => {
                const v = parseInt(sfxSlider.value) / 100;
                document.getElementById('sfx-vol-val').textContent = sfxSlider.value + '%';
                if (window.soundManager) window.soundManager.setVolume(v);
                localStorage.setItem('wc_sfx_vol', sfxSlider.value);
            });
            if (window.soundManager) {
                window.soundManager.setVolume(parseInt(sfxSlider.value) / 100);
                window.soundManager._sfxVolume = parseInt(sfxSlider.value) / 100;
            }
        }

        if (ambSlider) {
            const savedAmb = localStorage.getItem('wc_amb_vol');
            if (savedAmb !== null) {
                ambSlider.value = savedAmb;
                document.getElementById('amb-vol-val').textContent = savedAmb + '%';
            }
            ambSlider.addEventListener('input', () => {
                const v = parseInt(ambSlider.value) / 100;
                document.getElementById('amb-vol-val').textContent = ambSlider.value + '%';
                if (window.soundManager) window.soundManager.setAmbienceVolume(v);
                localStorage.setItem('wc_amb_vol', ambSlider.value);
            });
            if (window.soundManager) {
                window.soundManager.setAmbienceVolume(parseInt(ambSlider.value) / 100);
            }
        }
    }
    
    update() {
        const player = this.game.getCurrentPlayer();

        // === TOP BAR ===
        this.currentTurnEl.textContent = `回合 ${this.game.turnNumber}`;
        this.currentPlayerEl.textContent = this.game.isAIThinking ?
            `${player.name} (思考中...)` : player.name;
        
        // 更新士气UI
        this.updateMoraleBar();
        
        // 更新经济对比UI
        this.updateEconomyBar();
        
        // 更新天赋总结UI
        this.updateTalentSummary();

        // 更新天气指示器
        this.updateWeatherBar();

        // 更新国际声望
        this.updateWorldSupportBar();

        // === SIDE PANEL INCOME ===
        this.updateIncomeDisplay();

        // 更新贷款按钮状态
        this.updateLoanButton();
        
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
            const color = player.id === 0 ? '#B33A3A' : '#3A63B3';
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
    
    // 更新经济对比条（含柱状图）
    updateEconomyBar() {
        const red = this.game.players[0];
        const blue = this.game.players[1];
        if (!red || !blue) return;
        
        const redIncome = this.calculatePlayerIncome(0);
        const blueIncome = this.calculatePlayerIncome(1);
        
        if (this.econRedGold) this.econRedGold.textContent = red.money;
        if (this.econBlueGold) this.econBlueGold.textContent = blue.money;
        if (this.econRedIncome) this.econRedIncome.textContent = '+' + redIncome;
        if (this.econBlueIncome) this.econBlueIncome.textContent = '+' + blueIncome;
        
        // 收入越高一侧越亮
        if (redIncome > blueIncome) {
            if (this.econRedIncome) this.econRedIncome.style.color = '#4ade80';
            if (this.econBlueIncome) this.econBlueIncome.style.color = '#9ca3af';
        } else if (blueIncome > redIncome) {
            if (this.econRedIncome) this.econRedIncome.style.color = '#9ca3af';
            if (this.econBlueIncome) this.econBlueIncome.style.color = '#4ade80';
        } else {
            if (this.econRedIncome) this.econRedIncome.style.color = '#9ca3af';
            if (this.econBlueIncome) this.econBlueIncome.style.color = '#9ca3af';
        }
        
        // 经济对比柱状图（类似士气条）
        if (this.econFillRed && this.econFillBlue) {
            const totalIncome = redIncome + blueIncome;
            if (totalIncome > 0) {
                const redPct = Math.max(0, Math.min(50, (redIncome / totalIncome) * 50));
                const bluePct = Math.max(0, Math.min(50, (blueIncome / totalIncome) * 50));
                this.econFillRed.style.width = redPct + '%';
                this.econFillBlue.style.width = bluePct + '%';
            } else {
                this.econFillRed.style.width = '0%';
                this.econFillBlue.style.width = '0%';
            }
        }
    }
    
    // 更新天赋两侧标签（垂直排列，悬停显示效果）
    updateTalentSummary() {
        const red = this.game.players[0];
        const blue = this.game.players[1];
        if (!red || !blue) return;
        
        const iconMap = { armor: '🛡️', artillery: '🎯', infantry: '🪖', aviation: '✈️', economy: '💰', speech: '🎤', navy: '⚓' };
        const talentOrder = ['armor', 'artillery', 'infantry', 'aviation', 'economy', 'speech', 'navy'];
        
        const getEffectTip = (talentId, level, playerTalentLevel) => {
            const cfg = CONFIG.TALENTS[talentId];
            if (level === 0) return '未解锁';
            // 显示当前等级的效果
            const lvlData = cfg.levels[level - 1];
            return lvlData.effect;
        };
        
        const buildDots = (player) => {
            return talentOrder.map(t => {
                const lvl = player.talents[t] || 0;
                const color = lvl >= 3 ? '#4ade80' : lvl >= 2 ? '#e6c15a' : lvl >= 1 ? '#9ca3af' : '#4a5560';
                const weight = lvl >= 3 ? '800' : lvl >= 2 ? '700' : lvl >= 1 ? '500' : '400';
                const opacity = lvl > 0 ? '1' : '0.35';
                const tip = getEffectTip(t, lvl, lvl);
                return `<span class="tl-dot" data-tip="${tip}" style="color:${color};font-weight:${weight};opacity:${opacity}">${iconMap[t]}${lvl}</span>`;
            }).join('');
        };
        
        const redHtml = buildDots(red);
        const blueHtml = buildDots(blue);
        
        if (this.talentFlankRed) this.talentFlankRed.innerHTML = redHtml;
        if (this.talentFlankBlue) this.talentFlankBlue.innerHTML = blueHtml;
    }
    
    // 更新士气对比条
    updateMoraleBar() {
        if (!this.moraleBar) return;
        
        const redPlayer = this.game.players[0];
        const bluePlayer = this.game.players[1];
        if (!redPlayer || !bluePlayer) return;
        
        const redTier = redPlayer.getMoraleTier();
        const blueTier = bluePlayer.getMoraleTier();
        const redValue = redPlayer.morale;
        const blueValue = bluePlayer.morale;
        
        // 更新数值
        if (this.moraleRedValue) {
            this.moraleRedValue.textContent = (redValue >= 0 ? '+' : '') + redValue;
            this.moraleRedValue.style.color = redTier.color;
        }
        if (this.moraleBlueValue) {
            this.moraleBlueValue.textContent = (blueValue >= 0 ? '+' : '') + blueValue;
            this.moraleBlueValue.style.color = blueTier.color;
        }
        if (this.moraleRedTier) {
            this.moraleRedTier.textContent = redTier.name;
            this.moraleRedTier.style.color = redTier.color;
        }
        if (this.moraleBlueTier) {
            this.moraleBlueTier.textContent = blueTier.name;
            this.moraleBlueTier.style.color = blueTier.color;
        }
        
        // 更新对比条宽度（红方右延伸，蓝方左延伸，各占50%的比例）
        if (this.moraleFillRed && this.moraleFillBlue) {
            const moraleMin = CONFIG.MORALE.MIN;
            const moraleRange = CONFIG.MORALE.MAX - CONFIG.MORALE.MIN;
            const redPct = Math.max(0, Math.min(50, (redValue - moraleMin) / moraleRange * 50));
            const bluePct = Math.max(0, Math.min(50, (blueValue - moraleMin) / moraleRange * 50));
            
            this.moraleFillRed.style.width = redPct + '%';
            this.moraleFillBlue.style.width = bluePct + '%';
        }
        
        // 特殊效果：有一方激昂或崩溃时
        this.moraleBar.classList.toggle('inspired', redValue >= CONFIG.MORALE.TIERS.INSPIRED.min || blueValue >= CONFIG.MORALE.TIERS.INSPIRED.min);
        this.moraleBar.classList.toggle('broken', redValue <= CONFIG.MORALE.TIERS.BROKEN.max || blueValue <= CONFIG.MORALE.TIERS.BROKEN.max);
    }
    
    // 更新天气指示器
    updateWeatherBar() {
        try {
            const widget = document.getElementById('weather-widget');
            const iconEl = document.getElementById('weather-icon');
            const nameEl = document.getElementById('weather-name');
            const durEl = document.getElementById('weather-duration');
            if (!widget || !this.game) return;
            
            const weather = this.game.currentWeather || 'clear';
            const cfg = CONFIG.WEATHER.TYPES[weather];
            if (!cfg) return;
            
            if (iconEl) iconEl.textContent = cfg.icon;
            if (nameEl) nameEl.textContent = cfg.name;
            if (durEl) {
                const left = this.game.weatherTurnsLeft || 0;
                durEl.textContent = left > 0 ? `剩余${left}回合` : '';
            }
            
            // 根据天气设置不同样式类
            widget.className = 'weather-widget weather-' + weather;
        } catch (e) {}
    }

    // 更新国际声望条
    updateWorldSupportBar() {
        if (!this.game || !this.game.players) return;
        const red = this.game.players[0];
        const blue = this.game.players[1];
        if (this.wsRedValue) this.wsRedValue.textContent = (red.worldSupport || 0).toString();
        if (this.wsBlueValue) this.wsBlueValue.textContent = (blue.worldSupport || 0).toString();
    }
    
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
    
    // 计算玩家收入（与 collectIncome + 国际援助 保持一致）
    calculatePlayerIncome(playerId) {
        const player = this.game.players[playerId];
        if (!player || !this.game.map) return 0;

        let cityIncome = 0;
        let terrainIncome = 0;

        for (const tile of this.game.map.tiles) {
            if (tile.owner !== playerId) continue;

            if ((tile.isCity || tile.isBase)) {
                // 排除有敌方单位的城市（与 collectIncome 一致）
                if (tile.units && tile.units.length > 0 && tile.units[0].owner !== playerId) continue;
                if (tile.cityType && CONFIG.CITY_CONFIG[tile.cityType]) {
                    cityIncome += CONFIG.CITY_CONFIG[tile.cityType].income;
                } else if (tile.isBase) {
                    cityIncome += CONFIG.INCOME.BASE;
                } else {
                    cityIncome += CONFIG.INCOME.CITY;
                }
            } else if (tile.income !== undefined && tile.income > 0) {
                terrainIncome += tile.income;
            }
        }

        // 士气修正 + 天赋修正仅应用于城市/基地收入（与 collectIncome 一致）
        const mods = player.getMoraleModifiers();
        const baseIncome = terrainIncome + cityIncome
            + Math.round(cityIncome * mods.income)
            + Math.round(cityIncome * player.getTalentIncomeBonus());

        // 国际援助估算（与 receiveInternationalAid 公式一致）
        const enemy = this.game.players[1 - playerId];
        const enemySupport = enemy ? enemy.worldSupport : 0;
        const cfg = CONFIG.INTERNATIONAL_SUPPORT;
        const baseline = Math.round(Math.max(0, player.worldSupport) * cfg.AID_BASE_RATE);
        const diff = Math.max(0, player.worldSupport - enemySupport);
        const diffBonus = Math.round(diff * cfg.AID_COEFFICIENT);
        const aid = Math.min(baseline + diffBonus, cfg.MAX_AID_PER_TURN);

        let result = baseIncome + aid;
        // 场景收入倍率
        if (player._scenarioIncomeMult && player._scenarioIncomeMult !== 1) {
            result = Math.round(result * player._scenarioIncomeMult);
        }
        // 海战模式经济系数
        if (this.game && this.game.gameMode === 'naval') {
            const navalMult = CONFIG.NAVAL_BALANCE && CONFIG.NAVAL_BALANCE.INCOME_MULTIPLIER || 2;
            result = Math.round(result * navalMult);
        }
        return result;
    }
    
    updateTileInfo(tile) {
        let info = `<div style="color: #e5e7eb;"><strong>地块坐标:</strong> (${tile.q}, ${tile.r})<br>`;
        info += `<strong>地形:</strong> ${this.getTerrainName(tile.terrain)}<br>`;
        
        // 显示经济收益
        let incomeInfo = '';
        if (tile.isBase || tile.isCity) {
            let cityIncome = CONFIG.INCOME.CITY;
            if (tile.cityType && CONFIG.CITY_CONFIG[tile.cityType]) {
                cityIncome = CONFIG.CITY_CONFIG[tile.cityType].income;
            } else if (tile.isBase) {
                cityIncome = CONFIG.INCOME.BASE;
            }
            incomeInfo = `<strong style="color: #10b981;">💰 收入:</strong> ${cityIncome}金/回合<br>`;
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
            const color = owner.id === 0 ? '#B33A3A' : '#3A63B3';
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
                unitInfo += `<strong style="color: #f59e0b;">${index + 1}. ${unit.stats.name}</strong>`;
                // 老兵/将领军衔标识
                if (unit.isGeneral) {
                    unitInfo += ` <span style="color:#D4A844;font-size:12px;">★将</span>`;
                } else if (unit.level > 0) {
                    const rankColors = ['', '#8B7335', '#9EA4AD', '#C9A84C'];
                    unitInfo += ` <span style="color:${rankColors[unit.level]};font-size:11px;">${'˄'.repeat(unit.level)}</span>`;
                }
                unitInfo += ` ${isSelected ? '(已选中)' : ''}<br>`;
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
                    unitInfo += `→<strong style="color:#3A63B3;">${defenseWithTerrain}</strong>`;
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

        if (this.promoteBtn) {
            let canPromote = false;
            let promoteText = "晋升将领";
            if (!isCurrentPlayerAI && tile && tile.units && tile.units.length > 0) {
                const unit = tile.units[this.game.selectedUnitIndex];
                if (unit && unit.owner === player.id && !unit.isGeneral) {
                    if (player.hasGeneral) {
                        promoteText = "已有将领";
                    } else if (player.money < player.generalCost) {
                        promoteText = `资金不足 $${player.generalCost}`;
                    } else {
                        canPromote = true;
                        promoteText = `晋升将领 $${player.generalCost}`;
                    }
                    this.promoteBtn.style.display = 'flex';
                } else {
                    this.promoteBtn.style.display = 'none';
                }
            } else {
                this.promoteBtn.style.display = 'none';
            }
            this.promoteBtn.disabled = !canPromote;
            this.promoteBtn.querySelector('.btn-text').innerText = promoteText;
        }
    }
    
    showRecruitMenu() {
        const tile = this.game.selectedTile;
        if (!tile || !tile.isCity || tile.unit) return;
        
        const player = this.game.getCurrentPlayer();
        let menu = '<div style="color: #e5e7eb;"><h4 style="color: #f59e0b; margin-bottom: 10px;">招募单位</h4>';
        
        // 获取当前地块允许招募的单位类型
        let allowedUnits = ['INFANTRY', 'ARTILLERY']; // 默认普通城市
        if (tile.cityType && CONFIG.CITY_CONFIG[tile.cityType]) {
            allowedUnits = CONFIG.CITY_CONFIG[tile.cityType].options;
        } else if (tile.isBase) {
            allowedUnits = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'FIGHTER', 'BOMBER'];
        }
        
        for (const [key, unitType] of Object.entries(CONFIG.UNIT_TYPES)) {
            if (!allowedUnits.includes(key)) continue;
            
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
            if (key === 'COMMANDO') {
                specialAbility += `<span style="color: #22c55e;">🥷隐匿打击</span> <span style="color: #9ca3af; font-size: 10px;">(隐身双倍伤害·80%减伤·占城)</span> `;
            }
            if (key === 'LIGHT_ARTILLERY') {
                specialAbility += `<span style="color: #a78bfa;">🏃打完就跑</span> `;
            }
            if (key === 'HEAVY_TANK') {
                specialAbility += `<span style="color: #f97316;">⚡击杀连动</span> `;
            }
            if (key === 'ARTILLERY') {
                specialAbility += `<span style="color: #f97316;">🎯破甲+60%</span> `;
            }
            if (key === 'HOWITZER') {
                specialAbility += `<span style="color: #f59e0b;">💥6格溅射</span> <span style="color: #ef4444;">📍射程2-3</span> `;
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
        
        // 自动隐藏（观战模式下更快，但战略设施消息保持更久）
        if (this.messageTimeout) {
            clearTimeout(this.messageTimeout);
        }
        let autoHideDelay;
        if (type === 'success') {
            autoHideDelay = this.game.spectatorMode ? 3000 : 2500;
        } else {
            autoHideDelay = this.game.spectatorMode ? 800 : 2000;
        }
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
    
    // 天气切换提示弹窗（军事风格，自动消失）
    showWeatherPopup(weatherKey, turnsLeft) {
        const cfg = CONFIG.WEATHER.TYPES[weatherKey];
        if (!cfg) return;
        
        const existing = document.getElementById('weather-popup');
        if (existing) existing.remove();
        
        const popup = document.createElement('div');
        popup.id = 'weather-popup';
        popup.className = 'weather-popup weather-popup-' + weatherKey;
        popup.innerHTML = `
            <div class="weather-popup-header">⚡ 天气变化</div>
            <div class="weather-popup-icon">${cfg.icon}</div>
            <div class="weather-popup-name">${cfg.name}</div>
            <div class="weather-popup-effects">
                ${cfg.atkMod !== 0 ? `<div>攻击 ${cfg.atkMod > 0 ? '+' : ''}${Math.round(cfg.atkMod * 100)}%</div>` : ''}
                ${cfg.defMod !== 0 ? `<div>防御 ${cfg.defMod > 0 ? '+' : ''}${Math.round(cfg.defMod * 100)}%</div>` : ''}
                ${cfg.groundMoveMod !== 0 ? `<div>地面移动 ${cfg.groundMoveMod > 0 ? '+' : ''}${cfg.groundMoveMod}</div>` : ''}
                ${cfg.airMoveMod <= -99 ? '<div class="weather-popup-critical">空军禁飞</div>' : ''}
                ${cfg.airMoveMod < 0 && cfg.airMoveMod > -99 ? `<div>空军移动 ${cfg.airMoveMod}</div>` : ''}
                ${cfg.rangeCap === 1 ? '<div class="weather-popup-critical">射程限制为1</div>' : ''}
                ${cfg.rangeCap > 1 ? `<div>射程上限 ${cfg.rangeCap}</div>` : ''}
            </div>
            <div class="weather-popup-duration">持续 ${turnsLeft} 回合</div>
        `;
        
        document.body.appendChild(popup);
        
        // 入场动画（从顶部滑入）
        requestAnimationFrame(() => {
            popup.classList.add('weather-popup-show');
        });
        
        // 自动消失
        setTimeout(() => {
            popup.classList.remove('weather-popup-show');
            setTimeout(() => popup.remove(), 500);
        }, 2500);
    }

    // ===== 世界事件选择弹窗 =====

    // 显示世界事件选择（给人类玩家）
    showWorldEventChoice(event, playerId, callback) {
        if (!this.weModal) return;
        const player = this.game.players[playerId];

        // 设置标题
        if (this.weTitle) this.weTitle.textContent = event.title;
        if (this.weCategory) {
            const catMap = { political: '政治', economic: '经济', military: '军事', diplomatic: '外交' };
            this.weCategory.textContent = (catMap[event.category] || event.category).toUpperCase();
        }
        if (this.weDescription) this.weDescription.textContent = event.desc;

        // 构建选项
        if (this.weChoices) {
            this.weChoices.innerHTML = '';
            event.options.forEach((opt, idx) => {
                const btn = document.createElement('button');
                btn.className = 'we-choice-btn';
                btn.innerHTML = `
                    <div class="we-choice-text">
                        <div class="we-choice-label">${opt.label}</div>
                        <div class="we-choice-desc">${opt.desc}</div>
                    </div>`;
                btn.addEventListener('click', () => {
                    this.weModal.style.display = 'none';
                    if (callback) callback(idx);
                });
                this.weChoices.appendChild(btn);
            });
        }

        this.weModal.style.display = 'flex';
    }

    // 显示世界事件结算
    showWorldEventResolution(event, label0, label1, effectsText) {
        if (!this.weResultModal) return;
        console.log(`[世界事件] 📋 显示结算弹窗: ${event.title} | ${label0} | ${label1}${effectsText ? ' | 效果数:' + effectsText.split('\n').length : ''}`);
        if (this.werTitle) this.werTitle.textContent = event.title + ' — 结果';
        if (this.werChoices) {
            this.werChoices.textContent = `🔴 ${this.game.players[0].name}: ${label0}  |  🔵 ${this.game.players[1].name}: ${label1}`;
        }
        if (this.werEffects) this.werEffects.textContent = effectsText || '双方均做出选择。';

        this.weResultModal.style.display = 'block';
        // 点击关闭（所有模式下均需手动关闭，便于阅读）
        this.weResultModal.onclick = () => {
            this.weResultModal.style.display = 'none';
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
    
    // --- 天赋面板 ---
    
    toggleTalentPanel() {
        if (!this.talentModal) return;
        if (this.talentModal.style.display === 'none') {
            this.renderTalentPanel();
            this.talentModal.style.display = 'flex';
        } else {
            this.talentModal.style.display = 'none';
        }
    }
    
    renderTalentPanel() {
        if (!this.talentGrid) return;
        const player = this.game.getCurrentPlayer();
        const talentIds = ['armor', 'artillery', 'infantry', 'aviation', 'economy', 'speech', 'navy'];
        if (this.game.gameMode === 'naval') {
            console.log(`[海战UI] 天赋面板渲染 — navyLv=${player.talents.navy || 0}, talentIds=${talentIds.join(',')}`);
        }
        
        this.talentGrid.innerHTML = talentIds.map(id => {
            const cfg = CONFIG.TALENTS[id];
            const level = player.talents[id];
            const maxed = level >= 3;
            const nextCost = maxed ? null : cfg.costs[level];
            const canAfford = nextCost !== null && player.money >= nextCost;
            
            // 下一级效果描述
            let nextEffect = '';
            if (!maxed) {
                nextEffect = cfg.levels[level].effect;
            } else {
                nextEffect = '✓ 已满级';
            }
            
            // 等级指示
            const levelDots = [0,1,2].map(i => 
                i < level ? '●' : '○'
            ).join('');
            
            return `
                <div class="talent-card${maxed ? ' maxed' : ''}">
                    <div class="talent-card-header">
                        <div class="talent-card-name">
                            <span>${cfg.icon}</span> ${cfg.name}
                        </div>
                        <div class="talent-card-level">${levelDots} Lv${level}</div>
                    </div>
                    <div class="talent-card-effect">${nextEffect}</div>
                    ${!maxed ? `
                    <button class="talent-card-btn" 
                        onclick="window.game.ui.upgradeTalent('${id}')"
                        ${!canAfford ? 'disabled' : ''}
                        title="${!canAfford ? '金钱不足' : '点击升级'}">
                        💰 $${nextCost} 升级
                    </button>` : `
                    <button class="talent-card-btn" disabled>已满级</button>`}
                </div>
            `;
        }).join('');
    }
    
    upgradeTalent(talentId) {
        const player = this.game.getCurrentPlayer();
        const result = player.upgradeTalent(talentId);
        if (result.success) {
            try { if (window.soundManager) window.soundManager.playTalentUpgrade(); } catch (e) {}
            this.renderTalentPanel();
            this.update();
            // 刷新所有单位的属性
            player.units.forEach(u => player.applyTalentToUnit(u));
            this.game.ui.showMessage(
                `${CONFIG.TALENTS[talentId].icon} ${CONFIG.TALENTS[talentId].name} 升级到 Lv${result.newLevel}！（花费 $${result.cost}）`,
                'success'
            );
        }
    }

    // ========== 贷款系统 UI ==========

    // 更新贷款按钮状态（每帧调用）
    updateLoanButton() {
        if (!this.loanBtn) return;

        const player = this.game.getCurrentPlayer();
        const isCurrentAI = this.game.aiPlayers && this.game.aiPlayers[this.game.currentPlayerIndex];

        // AI 回合隐藏贷款按钮
        if (isCurrentAI || this.game.isAIThinking) {
            this.loanBtn.style.display = 'none';
            return;
        }

        // 玩家已借款
        if (player.hasUsedLoan || player.activeLoan) {
            if (player.activeLoan) {
                this.loanBtn.querySelector('.btn-text').textContent =
                    `债券 -${player.activeLoan.perTurnRepay}x${player.activeLoan.remainingTurns}`;
            } else {
                this.loanBtn.querySelector('.btn-text').textContent = '债券 (已用)';
            }
            this.loanBtn.classList.add('disabled');
            this.loanBtn.style.pointerEvents = 'none';
        } else {
            this.loanBtn.querySelector('.btn-text').textContent = '战争债券';
            this.loanBtn.classList.remove('disabled');
            this.loanBtn.style.pointerEvents = 'auto';
        }
        this.loanBtn.style.display = '';
    }

    // 显示贷款弹窗
    showLoanModal() {
        if (!this.loanModal) return;
        const player = this.game.getCurrentPlayer();
        if (!player || player.hasUsedLoan || player.activeLoan) return;

        // 计算双方收入
        const myIncome = this.calculatePlayerIncome(this.game.currentPlayerIndex);
        const enemyIncome = this.calculatePlayerIncome(1 - this.game.currentPlayerIndex);
        const tier = player.getLoanTier(myIncome, enemyIncome);
        const effRate = player.getEffectiveLoanRate(tier);

        // 设置滑块范围
        if (this.loanSlider) {
            this.loanSlider.min = CONFIG.LOAN.STEP;
            this.loanSlider.max = tier.maxLoan;
            this.loanSlider.step = CONFIG.LOAN.STEP;
            this.loanSlider.value = CONFIG.LOAN.STEP;
        }

        // 更新等级信息
        if (this.loanTierLabel) this.loanTierLabel.textContent = tier.name;
        if (this.loanTierRate) this.loanTierRate.textContent = `利率 ${(effRate * 100).toFixed(0)}%`;
        if (this.loanDetailRate) this.loanDetailRate.textContent = `${(effRate * 100).toFixed(0)}%`;

        // 更新金额和还款预览
        this.updateLoanSlider();

        // 士气提示：借款后士气变为60，还款期内每回合衰减12
        if (this.loanWarning) {
            if (player.morale > 60) {
                this.loanWarning.textContent = '⚠ 借款后士气变为60（当前士气更高，会降低）';
                this.loanWarning.style.color = '#fbbf24';
                this.loanWarning.style.display = '';
            } else if (player.morale > 40) {
                this.loanWarning.textContent = '⚠ 借款后士气变为60（小幅提升）';
                this.loanWarning.style.color = '#fbbf24';
                this.loanWarning.style.display = '';
            } else if (player.morale < -39) {
                this.loanWarning.textContent = '✓ 借款后士气提升至60（大幅逆转）+ 之后5回合每回合-12';
                this.loanWarning.style.color = '#4ade80';
                this.loanWarning.style.display = '';
            } else if (player.morale <= 0) {
                this.loanWarning.textContent = '✓ 借款后士气提升至60 + 之后5回合每回合-12';
                this.loanWarning.style.color = '#4ade80';
                this.loanWarning.style.display = '';
            } else {
                this.loanWarning.textContent = '借款后士气设为60，之后5回合每回合-12衰减';
                this.loanWarning.style.color = '#fbbf24';
                this.loanWarning.style.display = '';
            }
        }

        this.loanModal.style.display = 'flex';
    }

    // 隐藏贷款弹窗
    hideLoanModal() {
        if (this.loanModal) this.loanModal.style.display = 'none';
        if (this.loanWarning) this.loanWarning.style.color = '#ef4444';
    }

    // 滑块变动时更新还款预览
    updateLoanSlider() {
        if (!this.loanSlider) return;
        const amount = parseInt(this.loanSlider.value);
        const player = this.game.getCurrentPlayer();
        if (!player) return;

        const myIncome = this.calculatePlayerIncome(this.game.currentPlayerIndex);
        const enemyIncome = this.calculatePlayerIncome(1 - this.game.currentPlayerIndex);
        const tier = player.getLoanTier(myIncome, enemyIncome);
        const effRate = player.getEffectiveLoanRate(tier);

        const totalRepay = Math.round(amount * (1 + effRate));
        const perTurn = Math.ceil(totalRepay / CONFIG.LOAN.REPAY_PERIOD);

        if (this.loanSliderVal) this.loanSliderVal.textContent = amount;
        if (this.loanDetailRate) this.loanDetailRate.textContent = `${(effRate * 100).toFixed(0)}%`;
        if (this.loanDetailTotal) this.loanDetailTotal.textContent = totalRepay;
        if (this.loanDetailPerTurn) this.loanDetailPerTurn.textContent = perTurn;
    }

    // 确认借款
    confirmLoan() {
        const player = this.game.getCurrentPlayer();
        if (!player) return;

        if (player.hasUsedLoan || player.activeLoan) {
            this.game.ui.showMessage('无法借款：本局已借过款或有未还清债务', 'warning');
            this.hideLoanModal();
            return;
        }

        const amount = this.loanSlider ? parseInt(this.loanSlider.value) : CONFIG.LOAN.STEP;
        const myIncome = this.calculatePlayerIncome(this.game.currentPlayerIndex);
        const enemyIncome = this.calculatePlayerIncome(1 - this.game.currentPlayerIndex);

        const err = player.takeLoan(amount, myIncome, enemyIncome);
        if (err) {
            this.game.ui.showMessage(err, 'warning');
            return;
        }

        this.game.ui.showMessage(
            `💰 战争债券发行成功！\n借款 ${amount} 金，每回合还款 ${player.activeLoan.perTurnRepay} 金 × ${CONFIG.LOAN.REPAY_PERIOD} 回合`,
            'danger'
        );
        this.hideLoanModal();
        this.update();
    }
}
