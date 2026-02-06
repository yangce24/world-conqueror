// 单位类
class Unit {
    constructor(type, owner) {
        this.type = type;
        this.owner = owner;
        this.stats = { ...CONFIG.UNIT_TYPES[type] };
        this.currentHealth = this.stats.health;
        this.movementLeft = this.stats.movement;
        // 用于在视觉特效/动画期间锁定单位，防止AI重复下发命令
        this.vfxLockedUntil = 0;
    }
    
    // 重置回合
    resetTurn() {
        this.movementLeft = this.stats.movement;
        // 清理特效锁（回合开始后解除）
        this.vfxLockedUntil = 0;
    }
    
    // 移动
    move() {
        if (this.movementLeft > 0) {
            this.movementLeft--;
            return true;
        }
        return false;
    }
    
    // 攻击另一个单位（可传入防守方地形加成、攻击者tile、距离、目标tile用于范围伤害）
    attack(target, defenderTerrainBonus = 0, attackerTile = null, distance = 1, targetTile = null) {
        // 计算生命值百分比
        const attackerHealthPercent = this.currentHealth / this.stats.health;
        const defenderHealthPercent = target.currentHealth / target.stats.health;
        
        // 使用平方根曲线计算战斗效能（平滑损耗）
        const attackerEfficiency = Math.sqrt(attackerHealthPercent);
        const defenderEfficiency = Math.sqrt(defenderHealthPercent);
        
        // 方案B: 计算攻击者的地形攻击加成（基于攻击者所在地形）
        let attackerTerrainBonus = 0;
        if (attackerTile && CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain]) {
            const terrainBonuses = CONFIG.TERRAIN_ATTACK_BONUS[attackerTile.terrain];
            if (terrainBonuses[this.type]) {
                attackerTerrainBonus = terrainBonuses[this.type];
            }
        }
        
        // 实际攻击力和防御力（使用平方根效能系数 + 地形攻击加成）
        const effectiveAttack = this.stats.attack * attackerEfficiency * (1 + attackerTerrainBonus);
        const effectiveDefense = target.stats.defense * defenderEfficiency * (1 + defenderTerrainBonus);
        
        // 计算伤害（使用0.5乘数使公式更透明）
        const damage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));
        
        // 判断是否为远程攻击（火炮射程>1且攻击距离>1）
        const isRangedAttack = (this.stats.range || 1) > 1 && distance > 1;
        
        // 先应用攻击伤害
        target.currentHealth -= damage;
        const targetDestroyed = target.currentHealth <= 0;

        // 标记受击红闪短时效果（100-200ms）
        try {
            const nowMs = performance.now();
            target.recentlyDamagedUntil = nowMs + 200;
            this.recentlyDamagedUntil = nowMs + 150;
        } catch (e) {}
        
        // 反击（在应用伤害后计算）
        let counterDamage = 0;
        
        // 火炮击败目标时不受反击，远程攻击时目标无法反击
        const isArtillery = this.type === 'ARTILLERY';
        const shouldCounter = !isRangedAttack && !(isArtillery && targetDestroyed);
        
        if (shouldCounter) {
            const defenderHealthPercentBeforeDamage = defenderHealthPercent;
            const defenderEfficiencyBeforeDamage = Math.sqrt(defenderHealthPercentBeforeDamage);
            const effectiveCounterAttack = target.stats.attack * defenderEfficiencyBeforeDamage;
            const attackerDefense = this.stats.defense * attackerEfficiency;
            
            // 优化反击公式：提升反击威胁，使用0.6和0.4系数
            // 火炮和轰炸机作为反击者时，反击能力较弱（0.3和0.2）
            let counterMultiplier = 0.6;
            let defenseMultiplier = 0.4;
            if (target.type === 'ARTILLERY' || target.type === 'BOMBER') {
                counterMultiplier = 0.3; // 火炮/轰炸机反击系数降低
                defenseMultiplier = 0.2; // 防御系数也降低
            }
            counterDamage = Math.max(1, Math.round(effectiveCounterAttack * counterMultiplier - attackerDefense * defenseMultiplier));
            
            // 应用反击伤害
            this.currentHealth -= counterDamage;
        }
        
        const result = {
            damage: damage,
            counterDamage: counterDamage,
            targetDestroyed: targetDestroyed,
            attackerDestroyed: this.currentHealth <= 0,
            splashDamage: [] // 溅射伤害记录
        };
        
        // 轰炸机的范围伤害：对目标格子的其他单位造成35%溅射伤害 (P1优化：从50%下调)
        if (this.stats.areaAttack && targetTile && targetTile.units) {
            targetTile.units.forEach((unit, index) => {
                if (unit !== target && unit.owner !== this.owner) {
                    const splashDmg = Math.max(1, Math.round(damage * 0.40)); // 平衡调整：0.35 → 0.40
                    unit.currentHealth -= splashDmg;
                    result.splashDamage.push({
                        unit: unit,
                        damage: splashDmg,
                        destroyed: unit.currentHealth <= 0
                    });
                }
            });
        }
        
        return result;
    }

    // 在 draw 之后绘制静态裂纹装饰（根据生命百分比）
    drawDamageScratches(ctx, x, y, radius) {
        const hpPercent = this.currentHealth / this.stats.health;
        if (hpPercent >= 0.7) return;

        ctx.save();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';

        const scratchCount = hpPercent < 0.4 ? 3 : 1;
        for (let i = 0; i < scratchCount; i++) {
            const seed = (this.id || 0) + i * 13;
            const rx = x + (Math.sin(seed) * radius * 0.35);
            const ry = y + (Math.cos(seed) * radius * 0.25);
            ctx.beginPath();
            ctx.moveTo(rx - 4, ry - 2 + i);
            ctx.lineTo(rx + 4, ry + 2 + i);
            ctx.stroke();
        }

        ctx.restore();
    }
    
    // 是否存活
    isAlive() {
        return this.currentHealth > 0;
    }
    
    // 预测战斗结果（不实际执行，用于UI显示）
    predictCombat(target, defenderTerrainBonus = 0, distance = 1) {
        // 计算生命值百分比
        const attackerHealthPercent = this.currentHealth / this.stats.health;
        const defenderHealthPercent = target.currentHealth / target.stats.health;
        
        // 使用平方根曲线计算战斗效能
        const attackerEfficiency = Math.sqrt(attackerHealthPercent);
        const defenderEfficiency = Math.sqrt(defenderHealthPercent);
        
        // 实际攻击力和防御力
        const effectiveAttack = this.stats.attack * attackerEfficiency;
        const effectiveDefense = target.stats.defense * defenderEfficiency * (1 + defenderTerrainBonus);
        
        // 预测伤害
        const predictedDamage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));
        
        // 计算战后HP
        const targetHPAfter = Math.max(0, target.currentHealth - predictedDamage);
        const targetWillBeDestroyed = targetHPAfter <= 0;
        
        // 判断是否为远程攻击
        const isRangedAttack = (this.stats.range || 1) > 1 && distance > 1;
        
        // 预测反击（火炮击败目标时不受反击，远程攻击时无反击）
        const isArtillery = this.type === 'ARTILLERY';
        let predictedCounterDamage = 0;
        if (!isRangedAttack && !(isArtillery && targetWillBeDestroyed)) {
            const effectiveCounterAttack = target.stats.attack * defenderEfficiency;
            const attackerDefense = this.stats.defense * attackerEfficiency;
            
            // 火炮和轰炸机作为反击者时，反击系数较低
            let counterMultiplier = 0.6;
            let defenseMultiplier = 0.4;
            if (target.type === 'ARTILLERY' || target.type === 'BOMBER') {
                counterMultiplier = 0.3;
                defenseMultiplier = 0.2;
            }
            predictedCounterDamage = Math.max(1, Math.round(effectiveCounterAttack * counterMultiplier - attackerDefense * defenseMultiplier));
        }
        const attackerHPAfter = Math.max(0, this.currentHealth - predictedCounterDamage);
        
        return {
            damage: predictedDamage,
            counterDamage: predictedCounterDamage,
            attackerHPAfter: attackerHPAfter,
            targetHPAfter: targetHPAfter,
            targetDestroyed: targetHPAfter <= 0,
            attackerDestroyed: attackerHPAfter <= 0,
            attackerHealthPercent: Math.round((attackerHPAfter / this.stats.health) * 100),
            targetHealthPercent: Math.round((targetHPAfter / target.stats.health) * 100)
        };
    }
    
    // 获取当前实际攻击力（考虑生命值影响）
    getEffectiveAttack() {
        const healthPercent = this.currentHealth / this.stats.health;
        return Math.round(this.stats.attack * healthPercent);
    }
    
    // 获取当前实际防御力（考虑生命值影响，不含地形加成）
    getEffectiveDefense() {
        const healthPercent = this.currentHealth / this.stats.health;
        return Math.round(this.stats.defense * healthPercent);
    }
    
    // 绘制单位
    draw(ctx, x, y, isFirst = false) {
        // 使用更具质感的托盘 + 军工风图标绘制
        ctx.save();

        // 受击红闪：若在短时受击窗口内，增加红色阴影并轻微抖动位置
        const nowMs = (typeof performance !== 'undefined') ? performance.now() : Date.now();
        const isTakingDamage = nowMs < (this.recentlyDamagedUntil || 0);
        if (isTakingDamage) {
            ctx.shadowColor = '#FF4040';
            ctx.shadowBlur = 14;
            // 轻微抖动
            x += (Math.random() - 0.5) * 2;
            y += (Math.random() - 0.5) * 2;
        }

        const ownerColors = [
            CONFIG.COLORS.PLAYER1,
            CONFIG.COLORS.PLAYER2,
            CONFIG.COLORS.PLAYER3
        ];
        const ownerColor = ownerColors[this.owner] || CONFIG.COLORS.NEUTRAL;
        const radius = isFirst ? 14 : 12;

        // --- 1. 绘制落地深阴影（增强悬浮感） ---
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.beginPath();
        ctx.ellipse(x, y + radius * 0.5, radius * 0.9, radius * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        // 重置阴影以免影响后续绘制
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // --- 2. 绘制棋子底座（立体托盘效果） ---
        const baseHeight = 4;
        ctx.fillStyle = this.darkenColor(ownerColor, 40);
        ctx.beginPath();
        ctx.arc(x, y + baseHeight, radius, 0, Math.PI * 2);
        ctx.fill();

        // 底座顶面渐变
        const baseGradient = ctx.createRadialGradient(x, y - radius, 0, x, y, radius);
        baseGradient.addColorStop(0, this.lightenColor(ownerColor, 20));
        baseGradient.addColorStop(0.8, ownerColor);
        baseGradient.addColorStop(1, this.darkenColor(ownerColor, 20));
        ctx.fillStyle = baseGradient;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        // --- 3. 装饰边框与高光 ---
        ctx.strokeStyle = isFirst ? '#FFD700' : 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = isFirst ? 4 : 1.5;
        ctx.stroke();

        // 内圈装饰线
        ctx.beginPath();
        ctx.arc(x, y, radius * 0.85, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.15)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // --- 4. 绘制单位图标（硬核军工风格） ---
        ctx.save();
        ctx.translate(x, y);
        const iconScale = isFirst ? 1.1 : 0.9;

        // 图标投影
        ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 1;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // 通过缩放绘制具体图标（使用类内方法）
        ctx.scale(iconScale, iconScale);
        this.drawDetailedIcon(ctx, this.type);

        ctx.restore();

        // 6. 绘制生命值条（保留原有断格样式）
        const barWidth = radius * 2.0;
        const barHeight = 4;
        const barY = y + radius + 6;
        const healthPercent = this.currentHealth / this.stats.health;
        const maxHP = this.stats.health;
        const currentHP = this.currentHealth;

        const segmentCount = Math.ceil(maxHP / 2);
        const segmentWidth = (barWidth - (segmentCount - 1)) / segmentCount;
        const segmentGap = 1;

        for (let i = 0; i < segmentCount; i++) {
            const segmentX = x - barWidth / 2 + i * (segmentWidth + segmentGap);
            const segmentHP = Math.min(2, maxHP - i * 2);
            const segmentCurrentHP = Math.max(0, Math.min(segmentHP, currentHP - i * 2));
            const segmentPercent = segmentCurrentHP / segmentHP;

            ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.fillRect(segmentX, barY, segmentWidth, barHeight);

            if (segmentPercent > 0) {
                let segmentColor = '#4caf50';
                if (healthPercent < 0.3) {
                    segmentColor = '#f44336';
                } else if (healthPercent < 0.6) {
                    segmentColor = '#ff9800';
                }

                ctx.fillStyle = segmentColor;
                ctx.fillRect(segmentX, barY, segmentWidth * segmentPercent, barHeight);
            }

            ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(segmentX, barY, segmentWidth, barHeight);
        }

        ctx.restore(); // 恢复Canvas状态

        // 在主图层绘制静态损伤裂纹（放在最后以覆盖部分边缘）
        try { this.drawDamageScratches(ctx, x, y, radius); } catch (e) {}

        // 如果处于受击短时窗口，绘制更明显的红色高光环（后置绘制，避免被后续绘制覆盖）
        try {
            const nowMs2 = (typeof performance !== 'undefined') ? performance.now() : Date.now();
            const isTakingDamage2 = nowMs2 < (this.recentlyDamagedUntil || 0);
            if (isTakingDamage2) {
                ctx.save();
                ctx.beginPath();
                ctx.lineWidth = 4;
                ctx.strokeStyle = 'rgba(255,80,80,0.95)';
                ctx.shadowColor = 'rgba(255,80,80,0.9)';
                ctx.shadowBlur = 20;
                ctx.globalCompositeOperation = 'lighter';
                ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }
        } catch (e) {}
    }
    
    // 颜色加亮
    lightenColor(color, percent) {
        const num = parseInt(color.replace('#', ''), 16);
        const amt = Math.round(2.55 * percent);
        const R = Math.min(255, (num >> 16) + amt);
        const G = Math.min(255, (num >> 8 & 0x00FF) + amt);
        const B = Math.min(255, (num & 0x0000FF) + amt);
        return '#' + (0x1000000 + (R * 0x10000) + (G * 0x100) + B).toString(16).slice(1);
    }
    
    // 颜色加深
    darkenColor(color, percent) {
        const num = parseInt(color.replace('#', ''), 16);
        const amt = Math.round(2.55 * percent);
        const R = Math.max(0, (num >> 16) - amt);
        const G = Math.max(0, (num >> 8 & 0x00FF) - amt);
        const B = Math.max(0, (num & 0x0000FF) - amt);
        return '#' + (0x1000000 + (R * 0x10000) + (G * 0x100) + B).toString(16).slice(1);
    }
    
    // 获取单位信息
    getInfo(terrainBonus = 0, tile = null) {
        const effectiveAttack = this.getEffectiveAttack();
        const effectiveDefense = this.getEffectiveDefense();
        const defenseWithTerrain = Math.round(effectiveDefense * (1 + terrainBonus));
        const healthPercent = Math.round((this.currentHealth / this.stats.health) * 100);
        
        // 计算攻击加成
        let attackDisplay = `${effectiveAttack} <span style="color:#888;font-size:11px;">(基础:${this.stats.attack})</span>`;
        if (tile && tile.terrain) {
            const terrain = tile.terrain;
            if (CONFIG.TERRAIN_ATTACK_BONUS[terrain] && CONFIG.TERRAIN_ATTACK_BONUS[terrain][this.type]) {
                const attackBonus = CONFIG.TERRAIN_ATTACK_BONUS[terrain][this.type];
                const attackWithTerrain = Math.round(effectiveAttack * (1 + attackBonus));
                const terrainName = terrain === 'forest' ? '森林' : '平原';
                attackDisplay = `${effectiveAttack} → <strong style="color:#ef4444;">${attackWithTerrain}</strong> <span style="color:#10b981;font-size:11px;">(${terrainName}+${Math.round(attackBonus*100)}%)</span>`;
            }
        }
        
        let defenseDisplay = `${effectiveDefense}`;
        if (terrainBonus > 0) {
            defenseDisplay += ` → <strong style="color:#2196F3;">${defenseWithTerrain}</strong>`;
        }
        defenseDisplay += ` <span style="color:#888;font-size:11px;">(基础:${this.stats.defense})</span>`;
        
        // 特殊能力
        let specialAbilities = '';
        if (this.stats.range && this.stats.range > 1) {
            specialAbilities += `<br><span style="color:#ef4444;">📍 射程: ${this.stats.range}格</span>`;
        }
        if (this.stats.areaAttack) {
            specialAbilities += `<br><span style="color:#f59e0b;">💥 范围攻击: 对目标格所有敌人造成35%溅射伤害</span>`;
        }
        
        return `
            <div style="background: rgba(26, 35, 50, 0.6); padding: 10px; border-radius: 4px; border: 1px solid #374151;">
                <div style="margin-bottom: 8px;">攻击力: ${attackDisplay}</div>
                <div style="margin-bottom: 8px;">防御力: ${defenseDisplay}</div>
                <div>生命值: <strong style="color: ${healthPercent > 60 ? '#10b981' : (healthPercent > 30 ? '#f59e0b' : '#ef4444')};">${Math.round(this.currentHealth)}/${this.stats.health}</strong> (${healthPercent}%)</div>
                ${specialAbilities}
            </div>
        `;
    }

    // 提取图标绘制逻辑，增加细节
    drawDetailedIcon(ctx, type) {
        switch (type) {
            case 'INFANTRY': // 步兵 - 原始简易人形（以 0,0 为中心）
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(0, -4, 3, 0, Math.PI * 2);
                ctx.fill();
                // 身体
                ctx.beginPath();
                ctx.moveTo(0, -1);
                ctx.lineTo(0, 5);
                ctx.stroke();
                // 手臂
                ctx.beginPath();
                ctx.moveTo(-4, 1);
                ctx.lineTo(4, 1);
                ctx.stroke();
                // 腿
                ctx.beginPath();
                ctx.moveTo(0, 5);
                ctx.lineTo(-3, 9);
                ctx.moveTo(0, 5);
                ctx.lineTo(3, 9);
                ctx.stroke();
                break;

            case 'TANK': // 坦克 - 原始样式
                // 适度放大坦克图标以提高可读性
                ctx.save();
                ctx.scale(1.15, 1.15);
                ctx.fillStyle = '#FFF';
                ctx.fillRect(-6, 2, 12, 4);
                ctx.fillRect(-4, -2, 8, 4);
                ctx.fillRect(4, -1, 5, 2);
                ctx.restore();
                break;

            
           
            case 'HEAVY_TANK': // 重型坦克 - 更高大威猛的样式
                ctx.fillStyle = '#FFF';

                // 扩大底盘尺寸以体现重量感，但保持相对中心对齐
                const bigChassisW = 18;
                const bigChassisH = 6;
                const bigChassisY = 1;
                ctx.fillRect(-bigChassisW / 2, bigChassisY, bigChassisW, bigChassisH);

                // 更明显的履带细节（深色）
                ctx.fillStyle = 'rgba(0,0,0,0.16)';
                const treadCountBig = 5;
                const treadStepBig = (bigChassisW - 4) / treadCountBig;
                for (let i = 0; i < treadCountBig; i++) {
                    const tx = -bigChassisW / 2 + 2 + i * treadStepBig;
                    ctx.fillRect(tx + 0.5, bigChassisY + bigChassisH - 2, treadStepBig - 1, 2.5);
                }
                ctx.fillStyle = '#FFF';

                // 更高更宽的炮塔
                const bigTurretW = 12;
                const bigTurretH = 5;
                const bigTurretY = bigChassisY - bigTurretH + 0; // 上移微调
                ctx.fillRect(-bigTurretW / 2, bigTurretY, bigTurretW, bigTurretH);

                // 更粗更长的炮管
                const bigBarrelLen = 11;
                const bigBarrelThick = 3.5;
                const bigBarrelX = bigTurretW / 2;
                const bigBarrelY = bigTurretY + Math.max(1, Math.floor((bigTurretH - bigBarrelThick) / 2));
                ctx.fillRect(bigBarrelX, bigBarrelY, bigBarrelLen, bigBarrelThick);

                // 炮口制退器（末端加重）
                ctx.fillStyle = 'rgba(0,0,0,0.12)';
                ctx.fillRect(bigBarrelX + bigBarrelLen - 1, bigBarrelY - 0.5, 4, bigBarrelThick + 1);
                ctx.fillStyle = '#FFF';

                // 装甲小方块作为细节
                ctx.fillRect(-bigChassisW / 2, bigChassisY - 2, 1.5, 3);
                ctx.fillRect(bigChassisW / 2 - 1.5, bigChassisY - 2, 1.5, 3);
                break;
            case 'ARTILLERY': // 火炮 - 原始样式
                ctx.strokeStyle = '#FFF';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(-3, 4, 2, 0, Math.PI * 2);
                ctx.arc(3, 4, 2, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(0, 3);
                ctx.lineTo(5, -5);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(-5, 3);
                ctx.lineTo(5, 3);
                ctx.stroke();
                break;

            case 'FIGHTER': // 战斗机 - 原始样式
                // 放大战斗机图标以提高可读性
                ctx.save();
                ctx.scale(1.25, 1.25);
                ctx.fillStyle = '#FFF';
                ctx.beginPath();
                ctx.moveTo(0, -6);
                ctx.lineTo(-2, 4);
                ctx.lineTo(2, 4);
                ctx.closePath();
                ctx.fill();
                ctx.fillRect(-7, 0, 14, 2);
                ctx.beginPath();
                ctx.moveTo(-3, 4);
                ctx.lineTo(0, 6);
                ctx.lineTo(3, 4);
                ctx.fill();
                ctx.restore();
                break;

            case 'BOMBER': // 轰炸机 - 原始样式
                // 放大轰炸机图标以提高可读性
                ctx.save();
                ctx.scale(1.5, 1.5);
                ctx.fillStyle = '#FFF';
                ctx.beginPath();
                ctx.moveTo(0, -7);
                ctx.lineTo(-3, 4);
                ctx.lineTo(3, 4);
                ctx.closePath();
                ctx.fill();
                ctx.fillRect(-9, -1, 18, 3);
                ctx.beginPath();
                ctx.arc(0, 6, 2, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#FFF';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(-1.5, 7);
                ctx.lineTo(1.5, 7);
                ctx.stroke();
                ctx.restore();
                break;
           
        }
    }
}

