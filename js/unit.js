// 单位类
class Unit {
    // 静态：兵模精灵图缓存
    static sprites = {};
    static spritesLoaded = false;

    static initSprites() {
        if (Unit.spritesLoaded) return;
        const spriteMap = {
            INFANTRY: 'infantry', TANK: 'tank', HEAVY_TANK: 'heavy_tank',
            ARTILLERY: 'artillery', LIGHT_ARTILLERY: 'light_artillery', HOWITZER: 'howitzer',
            FIGHTER: 'fighter', BOMBER: 'bomber', COMMANDO: 'commando',
            SUPPLY_TRUCK: 'supply_truck',
            DESTROYER: 'destroyer', CRUISER: 'cruiser',
            BATTLESHIP: 'battle ship', CARRIER: 'aircraft carrier'
        };
        const keys = Object.keys(spriteMap);
        let loaded = 0;
        keys.forEach(key => {
            const name = spriteMap[key];
            const img = new Image();
            img.onload = () => {
                loaded++;
                if (loaded >= keys.length) console.log('所有兵模精灵图已加载');
            };
            img.onerror = () => {
                console.warn(`兵模加载失败: assets/cropped_units/${name}.png，回退矢量图标`);
            };
            img.src = `assets/cropped_units/${name}.png`;
            Unit.sprites[key] = img;
        });
        // 将领徽章图片（红/蓝）
        Unit.crownImages = {};
        [0, 1].forEach(ownerId => {
            const colorName = ownerId === 0 ? 'red' : 'blue';
            const img = new Image();
            img.onerror = () => console.warn(`将领徽章加载失败: assets/crown/${colorName}.png`);
            img.src = `assets/crown/${colorName}.png`;
            Unit.crownImages[ownerId] = img;
        });
        // 老兵臂章图片（1/2/3级）
        Unit.chevronImages = {};
        ['one','two','three'].forEach((name, idx) => {
            const img = new Image();
            img.onerror = () => console.warn(`臂章加载失败: assets/chevrons/${name}.png`);
            img.src = `assets/chevrons/${name}.png`;
            Unit.chevronImages[idx + 1] = img; // level 1→one, 2→two, 3→three
        });
        // 单位数量角标徽章图片（2/3单位）
        Unit.badgeImages = {};
        [2, 3].forEach(count => {
            const img = new Image();
            img.onerror = () => console.warn(`角标徽章加载失败: assets/badge/${count === 2 ? 'two' : 'three'}.png`);
            img.src = `assets/badge/${count === 2 ? 'two' : 'three'}.png`;
            Unit.badgeImages[count] = img;
        });
        Unit.spritesLoaded = true;
    }

    constructor(type, owner) {
        this.type = type;
        this.owner = owner;
        this.stats = { ...CONFIG.UNIT_TYPES[type] };
        this.currentHealth = this.stats.health;
        this.movementLeft = this.stats.movement;
        // 用于在视觉特效/动画期间锁定单位，防止AI重复下发命令
        this.vfxLockedUntil = 0;

        // 老兵/将领系统
        this.xp = 0;
        this.level = 0;
        this.isGeneral = false;
        this.hasGeneralAura = false; // 由游戏循环控制
        this.facingRight = false;    // 兵模朝向（默认向左）
        
        // 士气修正（由Player.applyMoraleToUnits每回合设置）
        this.moraleAtkMod = 0;
        this.moraleDefMod = 0;

        // 补给修正（由Player.processSupply每回合设置）
        this._supplyAtkMod = 0;
        this._supplyDefMod = 0;

        // 天气修正（由Game.applyWeatherToAll每回合设置）
        this._weatherAtkMod = 0;
        this._weatherDefMod = 0;
        this._weatherMoveMod = 0;
        this._weatherRangeCap = 0;
        
        // 天赋修正（由Player.applyTalentToUnit设置）
        this._talentAtkBonus = 0;
        this._talentDefBonus = 0;
        this._talentMoveBonus = 0;
        this._talentRangeBonus = 0;
        this._talentIgnoreTerrain = false;
        this._talentSplashRate = null;
        this._talentAviationGroundDr = 0;
        this._displayHP = this.currentHealth; // 显示血量（损伤延迟动画用）
        this._hitFlashUntil = 0;              // 血条白闪结束时间
        this._lastDisplayTime = 0;            // 上次显示血量更新时间

        // 特种兵隐匿系统
        this._isHidden = false;               // 是否处于隐匿状态
        this._flagAttackedLastTurn = false;   // 上一行动阶段是否攻击过（用于隐匿状态判定）
        this._flagOccupiedLastTurn = false;   // 上一行动阶段是否参与了占领
        
        // 海军/运输系统
        this._canEnterWater = false;          // 海军天赋Lv1解锁运输船能力
        this._isOnWater = false;              // 当前是否在水域格上
    }

    addXp(amount) {
        if (this.isGeneral) return; // 将领不再升级
        this.xp += amount;
        
        let oldLevel = this.level;
        while (this.level < CONFIG.VETERANCY.MAX_LEVEL && this.xp >= CONFIG.VETERANCY.XP_THRESHOLDS[this.level + 1]) {
            this.level++;
        }
        
        if (this.level > oldLevel) {
            // 升级强效回血（基础值的 40%）
            this.currentHealth = Math.min(this.stats.health, this.currentHealth + Math.round(this.stats.health * 0.4));
            console.log(`${this.type} 升级到了 等级 ${this.level}!`);
        }
    }

    makeGeneral() {
        if (this.isGeneral) return;
        this.isGeneral = true;
        this.level = 3; // 直接满级外观
        
        // 大幅增加基础属性
        this.stats.attack = Math.round(this.stats.attack * CONFIG.GENERAL.STAT_MULTIPLIER);
        this.stats.defense = Math.round(this.stats.defense * CONFIG.GENERAL.STAT_MULTIPLIER);
        this.stats.health = Math.round(this.stats.health * CONFIG.GENERAL.STAT_MULTIPLIER);
        this.currentHealth = this.stats.health; // 晋升将领瞬间春哥满血
        console.log(`${this.type} 晋升为将领！属性全面提升。`);
    }

    // 重置回合
    resetTurn() {
        this.movementLeft = this.stats.movement + (this._talentMoveBonus || 0) + (this._weatherMoveMod || 0) - (this._eventMoveDebuff || 0);
        if (this.movementLeft < 0) this.movementLeft = 0;
        // 清理特效锁（回合开始后解除）
        this.vfxLockedUntil = 0;
        
        // 将领每回合自动回血
        if (this.isGeneral) {
            this.currentHealth = Math.min(this.stats.health, this.currentHealth + Math.round(this.stats.health * CONFIG.GENERAL.REGEN_RATE));
        }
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
        // 计算生命值百分比，确保不会出现负数导致 NaN 效应
        const attackerHealthPercent = Math.max(0, this.currentHealth / this.stats.health);
        const defenderHealthPercent = Math.max(0, target.currentHealth / target.stats.health);
        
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
        // 步兵/特种兵 Lv2：森林/山地额外攻击加成
        if ((this.type === 'INFANTRY' || this.type === 'COMMANDO') && attackerTile && (attackerTile.terrain === 'forest' || attackerTile.terrain === 'mountain')) {
            if (this._talentForestBonus > 0) {
                attackerTerrainBonus += this._talentForestBonus;
            }
        }
        
        // 实际攻击力和防御力（使用平方根效能系数 + 地形攻击加成 + 老兵/将领加成 + 士气修正 + 天赋修正）
        const attackerVetBonus = this.getVeterancyMultiplier(true);
        const defenderVetBonus = target.getVeterancyMultiplier(false);
        const talentAtkBonus = (this._talentAtkBonus || 0);
        const suppliedAtkMod = (this._supplyAtkMod || 0);
        const weatherAtkMod = (this._weatherAtkMod || 0);
        let effectiveAttack = (this.stats.attack * attackerVetBonus) * attackerEfficiency * (1 + attackerTerrainBonus) * (1 + this.moraleAtkMod) * (1 + talentAtkBonus) * (1 + suppliedAtkMod) * (1 + weatherAtkMod);
        
        // 兵种克制加成（如反坦克炮对装甲单位）
        if (this.stats.bonusVs && this.stats.bonusVs[target.type]) {
            effectiveAttack *= (1 + this.stats.bonusVs[target.type]);
        }

        // 特种兵隐匿状态：攻击伤害翻倍（+100%）
        const wasHidden = this.type === 'COMMANDO' && this._isHidden;
        if (wasHidden) {
            effectiveAttack *= 2;
        }
        
        const effectiveDefense = (target.stats.defense * defenderVetBonus) * defenderEfficiency * (1 + defenderTerrainBonus) * (1 + target.moraleDefMod) * (1 + (target._talentDefBonus || 0)) * (1 + (target._supplyDefMod || 0)) * (1 + (target._weatherDefMod || 0));
        
        // 计算伤害（使用0.5乘数使公式更透明）
        let damage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));

        // 航空天赋Lv3：空军受到地面部队伤害 -50%
        const isGroundUnit = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'HOWITZER', 'SUPPLY_TRUCK'].includes(this.type);
        const isAirUnit = ['FIGHTER', 'BOMBER'].includes(target.type);
        if (isGroundUnit && isAirUnit && (target._talentAviationGroundDr || 0) > 0) {
            damage = Math.max(1, Math.round(damage * (1 - target._talentAviationGroundDr)));
        }

        // 特种兵隐匿状态：受到所有伤害降低80%
        if (target.type === 'COMMANDO' && target._isHidden) {
            damage = Math.max(1, Math.round(damage * 0.2));
        }
        
        // 判断是否为远程攻击（火炮射程>1且攻击距离>1，天气可能限制射程）
        const effectiveRange = this._weatherRangeCap > 0 ? Math.min(this.stats.range || 1, this._weatherRangeCap) : (this.stats.range || 1);
        const isRangedAttack = effectiveRange > 1 && distance > 1;
        
        // 先应用攻击伤害
        target.currentHealth -= damage;
        try { if (window.soundManager) window.soundManager.playAttack(this.type, damage, attackerTile ? attackerTile.q : null); } catch (e) {}
        const targetDestroyed = target.currentHealth <= 0;

        // 特种兵攻击后立即进入暴露状态，并标记本回合已攻击
        if (this.type === 'COMMANDO') {
            if (wasHidden) {
                this._isHidden = false;
            }
            this._flagAttackedLastTurn = true;
        }

        // 标记受击红闪短时效果
        try {
            const nowMs = performance.now();
            target.recentlyDamagedUntil = nowMs + 300;
            target._hitFlashUntil = nowMs + 200;
            this.recentlyDamagedUntil = nowMs + 150;
        } catch (e) {}
        
        // 反击（在应用伤害后计算）
        let counterDamage = 0;
        
        // 火炮击败目标时不受反击，远程攻击时目标无法反击，隐匿特种兵攻击不受反击，隐匿状态的特种兵无法反击
        // 榴弹炮永远无法反击（最小射程2，无法攻击邻格单位）
        // 航空母舰无法反击
        const isArtillery = this.type === 'ARTILLERY';
        const defenderIsHowitzer = target.type === 'HOWITZER';
        const defenderIsCarrier = target.type === 'CARRIER';
        const defenderIsHiddenCommando = target.type === 'COMMANDO' && target._isHidden;
        const shouldCounter = !isRangedAttack && !(isArtillery && targetDestroyed) && !defenderIsHiddenCommando && !wasHidden && !defenderIsHowitzer && !defenderIsCarrier;
        
        if (shouldCounter) {
            const defenderHealthPercentBeforeDamage = defenderHealthPercent;
            const defenderEfficiencyBeforeDamage = Math.sqrt(defenderHealthPercentBeforeDamage);
            
            const counterAttackVetBonus = target.getVeterancyMultiplier(true); // 防守方反击，算作攻击加成
            const attackerDefenseVetBonus = this.getVeterancyMultiplier(false); // 攻击方面对反击，算作防御加成
            
            const effectiveCounterAttack = target.stats.attack * counterAttackVetBonus * defenderEfficiencyBeforeDamage * (1 + target.moraleAtkMod) * (1 + (target._talentAtkBonus || 0)) * (1 + (target._supplyAtkMod || 0)) * (1 + (target._weatherAtkMod || 0));
            const attackerDefense = this.stats.defense * attackerDefenseVetBonus * attackerEfficiency * (1 + this.moraleDefMod) * (1 + (this._talentDefBonus || 0)) * (1 + (this._supplyDefMod || 0)) * (1 + (this._weatherDefMod || 0));
            
            // 优化反击公式：提升反击威胁，使用0.6和0.4系数
            // 火炮和轰炸机作为反击者时，反击能力较弱（0.3和0.2）
            let counterMultiplier = 0.6;
            let defenseMultiplier = 0.4;
            if (target.type === 'ARTILLERY' || target.type === 'BOMBER') {
                counterMultiplier = 0.3; // 火炮/轰炸机反击系数降低
                defenseMultiplier = 0.2; // 防御系数也降低
            }
            counterDamage = Math.max(1, Math.round(effectiveCounterAttack * counterMultiplier - attackerDefense * defenseMultiplier));

            // 航空天赋Lv3：空军受到地面部队反击伤害 -50%
            const isAttackerAir = ['FIGHTER', 'BOMBER'].includes(this.type);
            const isDefenderGround = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'SUPPLY_TRUCK'].includes(target.type);
            if (isAttackerAir && isDefenderGround && (this._talentAviationGroundDr || 0) > 0) {
                counterDamage = Math.max(1, Math.round(counterDamage * (1 - this._talentAviationGroundDr)));
            }

            // 应用反击伤害
            this.currentHealth -= counterDamage;
        }
        
        const result = {
            damage: damage,
            counterDamage: counterDamage,
            targetDestroyed: targetDestroyed,
            attackerDestroyed: this.currentHealth <= 0,
            splashDamage: [], // 溅射伤害记录
            howitzerSplash: this.stats.howitzerSplash === true,  // 榴弹炮6格溅射标记
            damageForSplash: damage  // 用于游戏层计算溅射伤害的基础伤害值
        };
        
        // 轰炸机的范围伤害：使用天赋溅射率或默认值
        if (this.stats.areaAttack && targetTile && targetTile.units) {
            const splashRate = (this._talentSplashRate !== null && this._talentSplashRate !== undefined) 
                ? this._talentSplashRate 
                : 0.40;
            targetTile.units.forEach((unit, index) => {
                if (unit !== target && unit.owner !== this.owner) {
                    // 隐匿特种兵免疫溅射伤害
                    if (unit.type === 'COMMANDO' && unit._isHidden) return;
                    const splashDmg = Math.max(1, Math.round(damage * splashRate));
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
        // 最小射程检查：榴弹炮等无法攻击过近目标
        const minRangeCheck = this.stats.minRange || 1;
        if (distance < minRangeCheck) {
            return {
                damage: 0, counterDamage: 0,
                attackerHPAfter: this.currentHealth, targetHPAfter: target.currentHealth,
                targetDestroyed: false, attackerDestroyed: false,
                attackerHealthPercent: Math.round((this.currentHealth / this.stats.health) * 100),
                targetHealthPercent: Math.round((target.currentHealth / target.stats.health) * 100),
                blockedByMinRange: true
            };
        }
        // 隐匿特种兵免疫远程攻击
        const baseRange = this.stats.range || 1;
        const attackRange = this._weatherRangeCap > 0 ? Math.min(baseRange, this._weatherRangeCap) : baseRange;
        const isRangedAttack = attackRange > 1 && distance > 1;
        if (target.type === 'COMMANDO' && target._isHidden && isRangedAttack) {
            return {
                damage: 0, counterDamage: 0,
                attackerHPAfter: this.currentHealth, targetHPAfter: target.currentHealth,
                targetDestroyed: false, attackerDestroyed: false,
                attackerHealthPercent: Math.round((this.currentHealth / this.stats.health) * 100),
                targetHealthPercent: Math.round((target.currentHealth / target.stats.health) * 100),
                blockedByStealth: true
            };
        }

        // 计算生命值百分比
        const attackerHealthPercent = this.currentHealth / this.stats.health;
        const defenderHealthPercent = target.currentHealth / target.stats.health;
        
        // 使用平方根曲线计算战斗效能
        const attackerEfficiency = Math.sqrt(attackerHealthPercent);
        const defenderEfficiency = Math.sqrt(defenderHealthPercent);
        
        // 实际攻击力和防御力
        let effectiveAttack = this.stats.attack * attackerEfficiency;

        // 特种兵隐匿状态：攻击伤害翻倍（+100%）
        if (this.type === 'COMMANDO' && this._isHidden) {
            effectiveAttack *= 2;
        }

        const effectiveDefense = target.stats.defense * defenderEfficiency * (1 + defenderTerrainBonus);
        
        // 预测伤害
        let predictedDamage = Math.max(1, Math.round(effectiveAttack - effectiveDefense * 0.5));

        // 特种兵隐匿状态：受到所有伤害降低80%
        if (target.type === 'COMMANDO' && target._isHidden) {
            predictedDamage = Math.max(1, Math.round(predictedDamage * 0.2));
        }

        // 航空天赋Lv3：空军受到地面部队伤害 -50%
        const isGroundUnit = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'HOWITZER', 'SUPPLY_TRUCK'].includes(this.type);
        const isAirUnit = ['FIGHTER', 'BOMBER'].includes(target.type);
        if (isGroundUnit && isAirUnit && (target._talentAviationGroundDr || 0) > 0) {
            predictedDamage = Math.max(1, Math.round(predictedDamage * (1 - target._talentAviationGroundDr)));
        }
        
        // 计算战后HP
        const targetHPAfter = Math.max(0, target.currentHealth - predictedDamage);
        const targetWillBeDestroyed = targetHPAfter <= 0;
        
        // 预测反击（火炮击败目标时不受反击，远程攻击时无反击，隐匿特种兵攻击不受反击，隐匿特种兵无法反击，榴弹炮无法对邻格反击）
        const isArtillery = this.type === 'ARTILLERY';
        const defenderIsHiddenCommando = target.type === 'COMMANDO' && target._isHidden;
        const attackerIsHiddenCommando = this.type === 'COMMANDO' && this._isHidden;
        const defenderIsHowitzer = target.type === 'HOWITZER';
        const defenderIsCarrier = target.type === 'CARRIER';
        let predictedCounterDamage = 0;
        if (!isRangedAttack && !(isArtillery && targetWillBeDestroyed) && !defenderIsHiddenCommando && !attackerIsHiddenCommando && !defenderIsHowitzer && !defenderIsCarrier) {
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

            // 航空天赋Lv3：空军受到地面部队反击伤害 -50%
            const isAttackerAir = ['FIGHTER', 'BOMBER'].includes(this.type);
            const isDefenderGround = ['INFANTRY', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'COMMANDO', 'SUPPLY_TRUCK'].includes(target.type);
            if (isAttackerAir && isDefenderGround && (this._talentAviationGroundDr || 0) > 0) {
                predictedCounterDamage = Math.max(1, Math.round(predictedCounterDamage * (1 - this._talentAviationGroundDr)));
            }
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
    
    // 获取老兵与将领光环的基础提升乘数
    getVeterancyMultiplier(isAttack) {
        let multi = 1.0;
        if (this.level > 0) {
            multi += this.level * (isAttack ? CONFIG.VETERANCY.ATTACK_BONUS : CONFIG.VETERANCY.DEFENSE_BONUS);
        }
        if (this.hasGeneralAura && !this.isGeneral) {
            multi += CONFIG.GENERAL.AURA_BONUS; // +15%
        }
        return multi;
    }

    // 获取当前实际攻击力（考虑生命值影响，老兵加成，光环加成）
    getEffectiveAttack() {
        const healthPercent = this.currentHealth / this.stats.health;
        const vetBonus = this.getVeterancyMultiplier(true);
        return Math.round((this.stats.attack * vetBonus) * healthPercent);
    }
    
    // 获取当前实际防御力（考虑生命值影响，不含地形加成）
    getEffectiveDefense() {
        const healthPercent = this.currentHealth / this.stats.health;
        const vetBonus = this.getVeterancyMultiplier(false);
        return Math.round((this.stats.defense * vetBonus) * healthPercent);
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
            x += (Math.random() - 0.5) * 2;
            y += (Math.random() - 0.5) * 2;
        }

        // HP < 25%：轻微持续性抖动（濒死感）
        if ((this.currentHealth / this.stats.health) < 0.25 && !isTakingDamage) {
            x += (Math.random() - 0.5) * 1.2;
            y += (Math.random() - 0.5) * 1.2;
        }

        const ownerColors = [
            CONFIG.COLORS.PLAYER1,
            CONFIG.COLORS.PLAYER2,
            CONFIG.COLORS.PLAYER3
        ];
        const ownerColor = ownerColors[this.owner] || CONFIG.COLORS.NEUTRAL;
        const s = (typeof Unit !== 'undefined' && Unit.renderScale) ? Unit.renderScale : 1;
        const radius = (isFirst ? 14 : 12) * s;

        // --- 1. 绘制落地阴影（增强对比，在复杂地形上突出棋子） ---
        ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.ellipse(x, y + radius * 0.35, radius * 1.1, radius * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        // --- 1.5 将领光环 ---
        if (this.isGeneral) {
            ctx.save();
            ctx.shadowColor = '#FFD700';
            ctx.shadowBlur = 16;
            ctx.strokeStyle = `rgba(240, 200, 40, ${0.6 + Math.sin(nowMs/300) * 0.35})`;
            ctx.lineWidth = 4;
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i + (nowMs/3000);
                const px = x + radius * 1.8 * Math.cos(angle);
                const py = y + radius * 0.9 * Math.sin(angle) + radius * 0.5;
                if(i===0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
        } else if (this.hasGeneralAura) {
            ctx.save();
            ctx.fillStyle = `rgba(200, 160, 0, 0.1)`;
            ctx.beginPath();
            ctx.ellipse(x, y + radius * 0.5, radius * 1.3, radius * 0.65, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = `rgba(200, 160, 0, 0.35)`;
            ctx.setLineDash([6, 6]);
            ctx.stroke();
            ctx.restore();
        }

        // --- 2. 3D 圆柱体底座（阵营色渐变，增强对比） ---
        const baseH = 5;
        const topR = radius;
        const botR = radius * 0.92;
        const topY = y;
        const botY = y + baseH;
        // 阵营色衍生（暗部更深、亮部更亮以增强立体感）
        const pedDark  = this.darkenColor(ownerColor, 55);
        const pedMid   = ownerColor;
        const pedLight = this.lightenColor(ownerColor, 22);
        const pedRim   = this.lightenColor(ownerColor, 48);

        // 2a. 底面暗金属椭圆（加深，形成清晰底衬）
        ctx.fillStyle = this.darkenColor(ownerColor, 80);
        ctx.beginPath();
        ctx.ellipse(x, botY, botR, botR * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2b. 圆柱侧面
        ctx.fillStyle = pedDark;
        ctx.beginPath();
        ctx.moveTo(x - botR, botY);
        ctx.lineTo(x + botR, botY);
        ctx.lineTo(x + topR, topY);
        ctx.lineTo(x - topR, topY);
        ctx.closePath();
        ctx.fill();

        // 2c. 顶面渐变（左上高光 → 右下暗）
        const topGrad = ctx.createLinearGradient(x - topR, y - topR * 0.6, x + topR, y + topR * 0.6);
        topGrad.addColorStop(0,   pedLight);
        topGrad.addColorStop(0.4, pedMid);
        topGrad.addColorStop(1,   pedDark);
        ctx.fillStyle = topGrad;
        ctx.beginPath();
        ctx.ellipse(x, topY, topR, topR * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2d. 外圈阵营亮边（加粗加亮，形成清晰轮廓）
        ctx.strokeStyle = pedRim;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.ellipse(x, topY, topR, topR * 0.7, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 2e. 内圈暗金属线（加深以衬托亮边）
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.ellipse(x, topY, topR * 0.65, topR * 0.45, 0, 0, Math.PI * 2);
        ctx.stroke();
        // 金属亮线
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.ellipse(x, topY, topR * 0.68, topR * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();

        // --- 2g. 陆军运输舰：水上时渲染军用运输船底座 ---
        const isLandUnit = !['FIGHTER', 'BOMBER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(this.type);
        if (this._isOnWater && isLandUnit) {
            ctx.save();
            const bw = radius * 1.7;        // 船半宽
            const bh = radius * 0.78;       // 船体深度
            const deckCY = topY + radius * 0.35;   // 甲板椭圆中心Y
            const deckHalfW = bw * 0.72;    // 甲板半宽
            const deckHalfH = bh * 0.28;    // 甲板半高
            const keelY = deckCY + bh * 0.75;       // 船底Y

            // ===== 1. 尾流扩散波纹 =====
            for (let i = 3; i >= 0; i--) {
                ctx.fillStyle = `rgba(180,220,245,${0.04 + i * 0.05})`;
                ctx.beginPath();
                ctx.ellipse(x, keelY + 2 + i * 2.5, bw * (1.28 + i * 0.14), bh * (0.55 + i * 0.08), 0, 0, Math.PI * 2);
                ctx.fill();
            }

            // ===== 2. 船头两侧白浪 =====
            const bowWave = (side) => {
                const sx = side < 0 ? -1 : 1;
                ctx.fillStyle = 'rgba(255,255,255,0.42)';
                ctx.beginPath();
                ctx.moveTo(x + sx * bw * 0.72, keelY + 1);
                ctx.quadraticCurveTo(x + sx * bw * 0.92, keelY - 3, x + sx * bw * 0.62, keelY - 4);
                ctx.quadraticCurveTo(x + sx * bw * 0.48, keelY - 1, x + sx * bw * 0.54, keelY + 1);
                ctx.closePath();
                ctx.fill();
            };
            bowWave(-1);
            bowWave(1);

            // ===== 3. 船体（军舰灰渐变，底部加深） =====
            const hullLeft = x - bw * 0.88;
            const hullRight = x + bw * 0.88;
            const hullGrad = ctx.createLinearGradient(x, deckCY + deckHalfH, x, keelY);
            hullGrad.addColorStop(0, '#6e8092');
            hullGrad.addColorStop(0.25, '#586979');
            hullGrad.addColorStop(0.55, '#3e5265');
            hullGrad.addColorStop(0.8, '#283545');
            hullGrad.addColorStop(1, '#1a2432');
            ctx.fillStyle = hullGrad;
            ctx.beginPath();
            ctx.moveTo(hullLeft, deckCY + deckHalfH);
            ctx.quadraticCurveTo(hullLeft - bw * 0.04, deckCY + bh * 0.25, hullLeft + bw * 0.08, keelY);
            ctx.lineTo(hullRight - bw * 0.08, keelY);
            ctx.quadraticCurveTo(hullRight + bw * 0.04, deckCY + bh * 0.25, hullRight, deckCY + deckHalfH);
            ctx.closePath();
            ctx.fill();

            // 水线红漆带（防锈）
            ctx.strokeStyle = 'rgba(180,35,35,0.5)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(hullLeft + bw * 0.12, deckCY + bh * 0.6);
            ctx.lineTo(hullRight - bw * 0.12, deckCY + bh * 0.6);
            ctx.stroke();

            // 舷窗（暖光）
            const portholeR = radius * 0.07;
            ctx.fillStyle = 'rgba(255,255,200,0.6)';
            ctx.strokeStyle = 'rgba(0,0,0,0.25)';
            ctx.lineWidth = 0.5;
            for (let i = 0; i < 7; i++) {
                const px = hullLeft + bw * 0.35 + (bw * 1.06 / 6) * i;
                ctx.beginPath();
                ctx.arc(px, deckCY + bh * 0.32, portholeR, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }

            // ===== 4. 甲板椭圆（阵营色） =====
            ctx.fillStyle = this.lightenColor(ownerColor, 6);
            ctx.beginPath();
            ctx.ellipse(x, deckCY, deckHalfW, deckHalfH, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = pedRim;
            ctx.lineWidth = 2.2;
            ctx.stroke();

            // 甲板纹理（纵纹，模拟木板/防滑条）
            ctx.strokeStyle = 'rgba(255,255,255,0.10)';
            ctx.lineWidth = 0.5;
            for (let lx = x - deckHalfW * 0.62; lx <= x + deckHalfW * 0.62; lx += deckHalfW * 0.16) {
                ctx.beginPath();
                ctx.moveTo(lx, deckCY - deckHalfH * 0.65);
                ctx.lineTo(lx, deckCY + deckHalfH * 0.6);
                ctx.stroke();
            }

            // ===== 5. 货舱围板（甲板中央偏后） =====
            const cargoW = deckHalfW * 0.44;
            const cargoH = deckHalfH * 0.58;
            const cargoY = deckCY - deckHalfH * 0.05;
            ctx.fillStyle = 'rgba(0,0,0,0.12)';
            ctx.fillRect(x - cargoW, cargoY, cargoW * 2, cargoH);
            ctx.strokeStyle = 'rgba(255,255,255,0.22)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x - cargoW, cargoY, cargoW * 2, cargoH);
            // 围板竖撑
            ctx.strokeStyle = 'rgba(210,210,210,0.3)';
            ctx.lineWidth = 0.6;
            for (let rx = x - cargoW; rx <= x + cargoW; rx += cargoW * 0.45) {
                ctx.beginPath();
                ctx.moveTo(rx, cargoY);
                ctx.lineTo(rx, cargoY + cargoH);
                ctx.stroke();
            }

            // ===== 6. 舰桥（中央偏船尾，带舷窗） =====
            const bridgeW = radius * 0.3;
            const bridgeH = radius * 0.58;
            const bridgeX = x - deckHalfW * 0.18;
            const bridgeY = deckCY - bridgeH * 0.55;
            const bridgeGrad = ctx.createLinearGradient(bridgeX, bridgeY, bridgeX, bridgeY + bridgeH);
            bridgeGrad.addColorStop(0, '#5e7287');
            bridgeGrad.addColorStop(0.5, '#4d6075');
            bridgeGrad.addColorStop(1, '#384a5e');
            ctx.fillStyle = bridgeGrad;
            ctx.fillRect(bridgeX - bridgeW, bridgeY, bridgeW * 2, bridgeH);
            ctx.strokeStyle = 'rgba(255,255,255,0.28)';
            ctx.lineWidth = 1.3;
            ctx.strokeRect(bridgeX - bridgeW, bridgeY, bridgeW * 2, bridgeH);
            // 驾驶舱舷窗
            ctx.fillStyle = '#b8e4f0';
            ctx.fillRect(bridgeX - bridgeW * 0.62, bridgeY + bridgeH * 0.18, bridgeW * 1.24, bridgeH * 0.28);
            ctx.strokeStyle = 'rgba(255,255,255,0.35)';
            ctx.lineWidth = 0.6;
            ctx.strokeRect(bridgeX - bridgeW * 0.62, bridgeY + bridgeH * 0.18, bridgeW * 1.24, bridgeH * 0.28);

            // ===== 7. 烟囱（阵营色，带斜纹 + 顶环 + 轻烟） =====
            const stackW = radius * 0.12;
            const stackH = radius * 0.6;
            const stackX = bridgeX + bridgeW * 1.25;
            const stackY = deckCY - stackH * 0.72;
            // 烟囱体
            ctx.fillStyle = this.lightenColor(ownerColor, 4);
            ctx.beginPath();
            ctx.moveTo(stackX - stackW, stackY + stackH);
            ctx.lineTo(stackX + stackW, stackY + stackH);
            ctx.lineTo(stackX + stackW * 0.6, stackY);
            ctx.lineTo(stackX - stackW * 0.6, stackY);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.15)';
            ctx.lineWidth = 0.9;
            ctx.stroke();
            // 斜向标志带
            ctx.strokeStyle = 'rgba(0,0,0,0.3)';
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(stackX - stackW * 0.6, stackY + stackH * 0.72);
            ctx.lineTo(stackX + stackW * 0.6, stackY + stackH * 0.35);
            ctx.moveTo(stackX - stackW * 0.6, stackY + stackH * 0.38);
            ctx.lineTo(stackX + stackW * 0.6, stackY);
            ctx.stroke();
            // 烟囱顶
            ctx.fillStyle = '#222';
            ctx.fillRect(stackX - stackW * 0.7, stackY - 1, stackW * 1.4, 3);
            // 轻烟
            ctx.fillStyle = 'rgba(190,190,190,0.28)';
            ctx.beginPath();
            ctx.ellipse(stackX + stackW * 0.2, stackY - 4, stackW * 0.8, stackH * 0.13, -0.1, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(210,210,210,0.2)';
            ctx.beginPath();
            ctx.ellipse(stackX + stackW * 0.35, stackY - 9, stackW * 0.6, stackH * 0.18, -0.16, 0, Math.PI * 2);
            ctx.fill();

            // ===== 8. 桅杆 + 阵营三角旗 =====
            const mastW = radius * 0.035;
            const mastH = radius * 0.7;
            const mastX = bridgeX - bridgeW * 1.0;
            ctx.fillStyle = '#8b99a8';
            ctx.fillRect(mastX - mastW, deckCY - mastH, mastW * 2, mastH);
            ctx.strokeStyle = 'rgba(0,0,0,0.2)';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(mastX - mastW, deckCY - mastH, mastW * 2, mastH);
            // 三角旗
            ctx.fillStyle = ownerColor;
            ctx.beginPath();
            ctx.moveTo(mastX + mastW * 0.8, deckCY - mastH);
            ctx.lineTo(mastX + mastW + radius * 0.3, deckCY - mastH + radius * 0.13);
            ctx.lineTo(mastX + mastW * 0.8, deckCY - mastH + radius * 0.22);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = pedRim;
            ctx.lineWidth = 0.5;
            ctx.stroke();

            ctx.restore();
        }

        // --- 2f. 特种兵隐匿状态：阵营色脉冲虚线圈 ---
        if (this.type === 'COMMANDO' && this._isHidden) {
            const pulse = 0.55 + 0.45 * Math.sin((nowMs || Date.now()) / 400);
            const isRed = this.owner === 0;
            const r = isRed ? 220 : 0;
            const g = isRed ? 50 : 200;
            const b = isRed ? 50 : 255;
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${pulse.toFixed(2)})`;
            ctx.lineWidth = 2.5;
            ctx.setLineDash([4, 3]);
            ctx.lineDashOffset = -(nowMs || Date.now()) / 80;
            ctx.beginPath();
            ctx.ellipse(x, topY, topR + 3, (topR + 3) * 0.7, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            // 内环静态（阵营色）
            const ir = isRed ? 220 : 0;
            const ig = isRed ? 80 : 180;
            const ib = isRed ? 80 : 240;
            ctx.strokeStyle = `rgba(${ir}, ${ig}, ${ib}, 0.35)`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(x, topY, topR + 1.5, (topR + 1.5) * 0.7, 0, 0, Math.PI * 2);
            ctx.stroke();
        }

        // --- 3. 兵模精灵图（脚底落在底座中心） ---
        const spriteKey = this.type.toUpperCase();
        const sprite = Unit.sprites[spriteKey];
        // 按兵种区分大小：轻型=0.75, 中型=1.0, 重型=1.25
        const sizeMap = { INFANTRY: 0.75, FIGHTER: 1.0, LIGHT_ARTILLERY: 1.0, TANK: 1.0, BOMBER: 1.25, HEAVY_TANK: 1.25, ARTILLERY: 1.2, COMMANDO: 0.75, HOWITZER: 1.2, SUPPLY_TRUCK: 1.3, DESTROYER: 1.8, CRUISER: 2.1, BATTLESHIP: 2.4, CARRIER: 2.4 };
        const unitBaseH = topR * 3.4;
        const spriteH = unitBaseH * (sizeMap[this.type] || 1.0);

        // 特种兵隐匿状态：高透幽灵效果
        if (this.type === 'COMMANDO' && this._isHidden) {
            ctx.save();
            ctx.globalAlpha = 0.32;
        }
        if (sprite && sprite.complete && sprite.naturalWidth > 0) {
            const aspect = sprite.naturalWidth / sprite.naturalHeight;
            const spriteW = Math.round(spriteH * aspect);
            const sx = Math.round(x - spriteW / 2);
            const sy = Math.round(topY - spriteH * 0.88);

            // 确保兵模高清缩放
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            // 3a. 兵模脚下软阴影
            ctx.save();
            ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
            ctx.beginPath();
            ctx.ellipse(x, topY - 1, topR * 0.65, topR * 0.25, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // 3b. 强背光轮廓（增强与地图的分离感）
            ctx.save();
            if (this.facingRight) {
                ctx.translate(x, 0);
                ctx.scale(-1, 1);
                ctx.translate(-x, 0);
            }
            ctx.shadowColor = 'rgba(241, 231, 200, 0.65)';
            ctx.shadowBlur = 7;
            ctx.drawImage(sprite, sx, sy, spriteW, spriteH);
            ctx.restore();

            // 3c. 兵模本体内发光
            ctx.save();
            if (this.facingRight) {
                ctx.translate(x, 0);
                ctx.scale(-1, 1);
                ctx.translate(-x, 0);
            }
            ctx.globalAlpha = 0.40;
            ctx.globalCompositeOperation = 'lighter';
            ctx.drawImage(sprite, sx, sy, spriteW, spriteH);
            ctx.restore();

            // 3d. 兵模本体
            ctx.save();
            if (this.facingRight) {
                ctx.translate(x, 0);
                ctx.scale(-1, 1);
                ctx.translate(-x, 0);
            }
            ctx.shadowColor = 'rgba(0, 0, 0, 0.12)';
            ctx.shadowBlur = 1;
            ctx.shadowOffsetY = 1;
            ctx.drawImage(sprite, sx, sy, spriteW, spriteH);
            ctx.restore();
        } else {
            // 回退：矢量图标
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(isFirst ? 1.1 : 0.9, isFirst ? 1.1 : 0.9);
            ctx.fillStyle = '#A0A090';
            ctx.strokeStyle = '#A0A090';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            this.drawDetailedIcon(ctx, this.type);
            ctx.restore();

            // 回退阵营色环
            ctx.strokeStyle = ownerColor;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.ellipse(x, topY, topR + 1, (topR + 1) * 0.7, 0, 0, Math.PI * 2);
            ctx.stroke();
        }

        // 恢复隐匿透明度
        if (this.type === 'COMMANDO' && this._isHidden) {
            ctx.restore();
        }

        // --- 4. 阵营旗帜（底座右上方） ---
        const flagX = x + topR * 0.85;
        const flagBaseY = topY + 1;
        const flagPoleH = 16;
        const flagTopY = flagBaseY - flagPoleH;
        const flagW = 7;
        const flagH = 5;

        ctx.strokeStyle = '#222';
        ctx.lineWidth = 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(flagX, flagBaseY);
        ctx.lineTo(flagX, flagTopY);
        ctx.stroke();
        ctx.fillStyle = '#444';
        ctx.beginPath();
        ctx.arc(flagX, flagTopY, 1.3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = ownerColor;
        ctx.beginPath();
        ctx.moveTo(flagX + 1, flagTopY + 1);
        ctx.lineTo(flagX + 1 + flagW, flagTopY + 1 + flagH * 0.3);
        ctx.lineTo(flagX + 1 + flagW, flagTopY + 1 + flagH * 0.3 + flagH);
        ctx.lineTo(flagX + 1, flagTopY + 1 + flagH);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(flagX + 1, flagTopY + 1, flagW, flagH * 0.35);

        // 6. 绘制军工厂硬核风格实心血条
        // 显示血量时间驱动平滑过渡（恒定速率，不受帧率影响）
        const nowHP = performance.now();
        if (!this._lastDisplayTime) this._lastDisplayTime = nowHP;
        const dt = Math.min(nowHP - this._lastDisplayTime, 120); // 上限120ms防跳帧
        this._lastDisplayTime = nowHP;

        const diff = this.currentHealth - this._displayHP;
        const speed = 30; // 每秒移动 30 HP（稳定匀速）
        const step = speed * (dt / 1000);

        if (diff < 0) {
            this._displayHP = Math.max(this._displayHP + diff, this._displayHP - step);
        } else if (diff > 0) {
            this._displayHP = Math.min(this._displayHP + diff, this._displayHP + step);
        }
        if (Math.abs(this.currentHealth - this._displayHP) < 0.02) {
            this._displayHP = this.currentHealth;
        }
        const hpPercent = this._displayHP / this.stats.health;
        const maxHP = this.stats.health;
        const currentHP = this._displayHP;
        
        ctx.save();
        const barWidth = radius * 1.8;
        const barHeight = 4.5;
        const barYOff = y + radius + 3; // 贴近底座下方
        
        // 厚重的金属暗槽
        ctx.fillStyle = 'rgba(20, 20, 20, 0.8)';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
        ctx.lineWidth = 1;
        ctx.fillRect(x - barWidth / 2, barYOff, barWidth, barHeight);
        ctx.strokeRect(x - barWidth / 2, barYOff, barWidth, barHeight);

        // 分隔指示刻度（背景内）
        const segmentCount = Math.ceil(maxHP / 2); // 每格代表 2 滴血
        const segWidth = barWidth / segmentCount;
        
        ctx.beginPath();
        for (let i = 1; i < segmentCount; i++) {
            ctx.moveTo(x - barWidth / 2 + i * segWidth, barYOff);
            ctx.lineTo(x - barWidth / 2 + i * segWidth, barYOff + barHeight);
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.stroke();

        // 填色逻辑（军工绿 -> 警示黄 -> 危险红）
        if (currentHP > 0) {
            let segColor = '#609040'; // 经典军绿
            if (hpPercent <= 0.3) {
                segColor = '#A03030'; // 暗沉红
            } else if (hpPercent <= 0.6) {
                segColor = '#B09030'; // 火药黄
            }
            
            const currentWidth = barWidth * hpPercent;
            ctx.fillStyle = segColor;
            ctx.fillRect(x - barWidth / 2, barYOff, currentWidth, barHeight);
            
            // 血条上部高光
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.fillRect(x - barWidth / 2, barYOff, currentWidth, barHeight / 2.5);

            // 受击瞬间血条白闪
            if (this._hitFlashUntil && performance.now() < this._hitFlashUntil) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
                ctx.fillRect(x - barWidth / 2, barYOff, currentWidth, barHeight);
            }
        }

        // 低血量呼吸闪烁
        if (hpPercent <= 0.25) {
            const blinkAlpha = 0.20 + 0.20 * Math.sin(performance.now() / 350);
            ctx.fillStyle = `rgba(255, 30, 30, ${blinkAlpha})`;
            ctx.fillRect(x - barWidth / 2, barYOff, barWidth * hpPercent, barHeight);
        }

        // 军工感铆钉/边框加固
        ctx.fillStyle = '#444';
        ctx.fillRect(x - barWidth / 2 - 1, barYOff, 2, barHeight);
        ctx.fillRect(x + barWidth / 2 - 1, barYOff, 2, barHeight);
        ctx.restore();

        // 绘制将领徽章或老兵臂章
        if (this.isGeneral) {
            // ── 将领徽章：assets/crown/ 图片，放大 + 下移 ──
            const crownImg = Unit.crownImages && Unit.crownImages[this.owner];
            const badgeW = Math.round(topR * 2.8);
            const badgeX = x;
            const badgeY = topY - spriteH * 0.08;
            if (crownImg && crownImg.complete && crownImg.naturalWidth > 0) {
                const aspect = crownImg.naturalWidth / crownImg.naturalHeight;
                const iw = badgeW;
                const ih = Math.round(badgeW / aspect);
                const cx = Math.round(badgeX - iw / 2);
                const cy = Math.round(badgeY - ih);
                ctx.save();
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.shadowColor = 'rgba(212, 168, 68, 0.55)';
                ctx.shadowBlur = 6;
                ctx.drawImage(crownImg, cx, cy, iw, ih);
                ctx.restore();
            } else {
                // 回退：金色五芒星
                const starR = badgeW * 0.22;
                ctx.fillStyle = '#E8C547';
                ctx.strokeStyle = '#8B7335';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                for (let j = 0; j < 5; j++) {
                    const oa = (18 + j * 72) * Math.PI / 180;
                    const ia = (54 + j * 72) * Math.PI / 180;
                    const ox = badgeX + Math.cos(oa) * starR;
                    const oy = badgeY - Math.sin(oa) * starR - starR * 0.8;
                    const ix = badgeX + Math.cos(ia) * (starR * 0.4);
                    const iy = badgeY - Math.sin(ia) * (starR * 0.4) - starR * 0.8;
                    if (j === 0) ctx.moveTo(ox, oy); else ctx.lineTo(ox, oy);
                    ctx.lineTo(ix, iy);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }

        } else if (this.level > 0) {
            // ── 老兵臂章：assets/chevrons/ 图片，底座前端 ──
            const chevImg = Unit.chevronImages && Unit.chevronImages[this.level];
            const chevH = Math.round(topR * 3.8);
            const chevX = x;
            const chevY = y + topR * 0.30;
            if (chevImg && chevImg.complete && chevImg.naturalWidth > 0) {
                const aspect = chevImg.naturalWidth / chevImg.naturalHeight;
                const iw = Math.round(chevH * aspect);
                const ih = chevH;
                const cx = Math.round(chevX - iw / 2);
                const cy = Math.round(chevY - ih / 2);
                ctx.save();
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.shadowColor = 'rgba(255,255,255,0.85)';
                ctx.shadowBlur = 6;
                ctx.drawImage(chevImg, cx, cy, iw, ih);
                ctx.restore();
            } else {
                // 回退：V 形臂章
                const chevW = 6.5;
                const ch = 4.5;
                const totalH = this.level * ch * 2 + (this.level - 1) * 2;
                let cTopY = y + topR * 0.30 - totalH / 2;
                const colors = this.level >= 3 ? ['#FFD700','#FFD700','#FFD700']
                    : this.level >= 2 ? ['#D8DEE8','#D8DEE8'] : ['#D4A843'];
                ctx.save();
                ctx.shadowColor = 'rgba(255,255,255,0.6)';
                ctx.shadowBlur = 5;
                for (let c = 0; c < this.level; c++) {
                    const cy1 = cTopY + c * (ch * 2 + 2);
                    const cy2 = cy1 + ch;
                    ctx.fillStyle = colors[c];
                    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                    ctx.lineWidth = 0.7;
                    ctx.beginPath();
                    ctx.moveTo(chevX, cy1);
                    ctx.lineTo(chevX + chevW, (cy1 + cy2) / 2);
                    ctx.lineTo(chevX, cy2);
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                }
                ctx.restore();
            }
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

    // 仅绘制底座（用于堆叠单位的下层，无兵模/旗帜/血条）
    drawPedestalOnly(ctx, x, y, layerIndex) {
        const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
        const ownerColor = ownerColors[this.owner] || CONFIG.COLORS.NEUTRAL;
        const zm = (typeof Unit !== 'undefined' && Unit.renderScale) ? Unit.renderScale : 1;
        const scale = 1.0 - layerIndex * 0.08;
        const alpha = 1.0 - layerIndex * 0.18;
        const r = 12 * scale * zm;
        const ox = layerIndex * 1.5;
        const oy = layerIndex * 4;
        const cx = x + ox;
        const cy = y + oy;
        const baseH = 4 * scale;

        ctx.save();
        ctx.globalAlpha = alpha;

        // 投影
        ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 0.35, r * 0.9, r * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();

        // 底面
        ctx.fillStyle = this.darkenColor(ownerColor, 55);
        ctx.beginPath();
        ctx.ellipse(cx, cy + baseH, r * 0.9, r * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();

        // 侧面
        ctx.fillStyle = this.darkenColor(ownerColor, 40);
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.9, cy + baseH);
        ctx.lineTo(cx + r * 0.9, cy + baseH);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx - r, cy);
        ctx.closePath();
        ctx.fill();

        // 顶面
        const g = ctx.createLinearGradient(cx - r, cy - r * 0.6, cx + r, cy + r * 0.6);
        g.addColorStop(0, this.lightenColor(ownerColor, 12));
        g.addColorStop(0.4, ownerColor);
        g.addColorStop(1, this.darkenColor(ownerColor, 35));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();

        // 阵营环
        ctx.strokeStyle = this.lightenColor(ownerColor, 30);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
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
        if (this.isGeneral) {
            specialAbilities += '<br><span style="color:#D4A844;">★ 将领：全属性+50% · 统率光环2格+15% · 每回合回复18%</span>';
        } else if (this.level > 0) {
            const rankNames = ['', 'Ⅰ级老兵', 'Ⅱ级精锐', 'Ⅲ级王牌'];
            const rankColors = ['', '#8B7335', '#9EA4AD', '#C9A84C'];
            specialAbilities += `<br><span style="color:${rankColors[this.level]};">◆ ${rankNames[this.level]}：攻/防 +${this.level * 20}%</span>`;
        }
        if (this.hasGeneralAura) {
            specialAbilities += '<br><span style="color:#C9A84C;">⊙ 统率光环加成 +15%</span>';
        }
        if (this.stats.range && this.stats.range > 1) {
            if (this.stats.minRange && this.stats.minRange > 1) {
                specialAbilities += `<br><span style="color:#ef4444;">📍 射程: ${this.stats.minRange}-${this.stats.range}格（无法攻击邻格）</span>`;
            } else {
                specialAbilities += `<br><span style="color:#ef4444;">📍 射程: ${this.stats.range}格</span>`;
            }
        }
        if (this.stats.areaAttack) {
            specialAbilities += `<br><span style="color:#f59e0b;">💥 范围攻击: 对目标格所有敌人造成40%溅射伤害</span>`;
        }
        if (this.stats.howitzerSplash) {
            specialAbilities += `<br><span style="color:#f59e0b;">💥 榴弹溅射: 对目标格周围6个邻格敌军造成40%溅射伤害</span>`;
            specialAbilities += `<br><span style="color:#ef4444;">⚠ 无法攻击距离为1的单位 · 无法反击</span>`;
        }
        // 特种兵隐匿状态显示
        if (this.type === 'COMMANDO') {
            if (this._isHidden) {
                specialAbilities += `<br><span style="color:#22c55e;">🥷 隐匿状态: 无法被远程攻击 · 伤害+100% · 减伤80% · 无法反击</span>`;
            } else {
                specialAbilities += `<br><span style="color:#9ca3af;">🥷 暴露状态: 未攻击时下回合自动进入隐匿</span>`;
            }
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
            case 'INFANTRY': // 步兵 — 亮军绿
                const ic = '#A4B878';
                ctx.fillStyle = ic;
                ctx.strokeStyle = ic;
                
                // 钢盔（半圆形）
                ctx.beginPath();
                ctx.arc(0, -4, 3, Math.PI, 0);
                ctx.fill();
                // 钢盔帽檐
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(-4, -4);
                ctx.lineTo(4, -4);
                ctx.stroke();

                // 躯干（带装备背包厚度）
                ctx.fillRect(-2, -3, 4, 6);
                ctx.fillStyle = 'rgba(255,255,255,0.7)';
                ctx.fillRect(-3, -2, 1, 4); // 背后行军囊
                ctx.fillStyle = ic;

                // 斜挎步枪 / 冲锋枪
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(-4, 3);
                ctx.lineTo(5, -5);
                ctx.stroke();
                
                // 跨立双腿
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(-1, 3);
                ctx.lineTo(-3, 8);
                ctx.moveTo(1, 3);
                ctx.lineTo(3, 8);
                ctx.stroke();
                break;

            case 'TANK': // 坦克 — 亮装甲金
                ctx.save();
                ctx.scale(1.25, 1.25);
                ctx.fillStyle = '#B8A060';
                ctx.strokeStyle = '#B8A060';
                
                // 底盘及倾斜前装甲
                ctx.beginPath();
                ctx.moveTo(-7, 4);
                ctx.lineTo(7, 4);
                ctx.lineTo(9, 6);
                ctx.lineTo(-9, 6);
                ctx.closePath();
                ctx.fill();
                
                // 车体上层
                ctx.fillRect(-6, 0, 12, 4);
                
                // 流线型炮塔
                ctx.beginPath();
                ctx.moveTo(-4, 0);
                ctx.lineTo(-2, -3);
                ctx.lineTo(2, -3);
                ctx.lineTo(4, 0);
                ctx.closePath();
                ctx.fill();

                // 中等口径主炮
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.moveTo(2, -1);
                ctx.lineTo(10, -1);
                ctx.stroke();
                
                // 履带与负重轮细节
                ctx.fillStyle = 'rgba(0,0,0,0.4)';
                for(let i = -7; i <= 7; i += 3) {
                    ctx.fillRect(i, 4.5, 2, 1.5);
                }
                ctx.restore();
                break;

            case 'HEAVY_TANK': // 重型坦克 — 亮重装甲色
                ctx.save();
                ctx.scale(1.15, 1.15);
                const htc = '#A89650';
                // ============ 重型底盘与装甲 ============
                ctx.fillStyle = htc;
                ctx.strokeStyle = htc;
                // 厚重的首上与首下倾斜装甲
                ctx.beginPath();
                ctx.moveTo(-11, 3);
                ctx.lineTo(8, 3);    // 增加首上倾角部位
                ctx.lineTo(11, 6);   // 尖锐且厚重的前装甲端部
                ctx.lineTo(9, 8);
                ctx.lineTo(-12, 8);  // 坚固的尾盘
                ctx.closePath();
                ctx.fill();

                // 车体上层发动机舱与乘员舱结构 (加厚加高)
                ctx.fillRect(-10, -1, 16, 4);
                
                // 车体后部排气栅格散热口细节
                ctx.fillStyle = 'rgba(0,0,0,0.5)';
                ctx.fillRect(-9, -1, 1.5, 4);
                ctx.fillRect(-6.5, -1, 1.5, 4);

                // ============ 巨大的重装甲炮塔 ============
                ctx.fillStyle = htc;
                // 具有倾角避弹外形的硕大炮塔 (如虎王或IS-2风格)
                ctx.beginPath();
                ctx.moveTo(-7, -1);
                ctx.lineTo(-5, -6);
                ctx.lineTo(4, -6);   // 宽阔的炮塔顶
                ctx.lineTo(7, -1);   // 极其浑厚的重装甲正面
                ctx.closePath();
                ctx.fill();

                // 炮塔侧面增加备用履带/装甲挂板细节，增强立体感
                ctx.fillStyle = 'rgba(0,0,0,0.2)';
                ctx.beginPath();
                ctx.moveTo(-4, -2);
                ctx.lineTo(-3, -4);
                ctx.lineTo(3, -4);
                ctx.lineTo(4, -2);
                ctx.closePath();
                ctx.fill();

                // 炮塔顶部的车长塔/观察塔
                ctx.fillStyle = htc;
                ctx.fillRect(-4, -7.5, 3, 1.5);

                // ============ 长身管主炮与火控 ============
                // 极具威慑力的长身管大口径重炮
                ctx.strokeStyle = htc;
                ctx.lineWidth = 3.5;
                ctx.lineCap = 'butt';
                ctx.beginPath();
                ctx.moveTo(6, -3);
                ctx.lineTo(16.5, -3); // 向前延伸很长
                ctx.stroke();

                // 厚重的猪鼻式火炮防盾 (保护炮根)
                ctx.beginPath();
                ctx.arc(6, -3, 2.5, -Math.PI/2, Math.PI/2);
                ctx.fill();

                // 标志性的炮口制退器 (彰显破坏力)
                ctx.fillRect(14.5, -4.5, 2, 3);

                // ============ 重型负重轮与宽履带 ============
                // 底层深色履带承载带
                ctx.fillStyle = 'rgba(0,0,0,0.3)';
                ctx.fillRect(-11, 5.5, 21, 2.5);
                
                // 沉重的大直径交错式负重轮群
                ctx.fillStyle = htc;
                ctx.lineWidth = 1;
                ctx.strokeStyle = 'rgba(0,0,0,0.6)';
                for (let i = -9; i <= 8; i += 3.5) {
                    ctx.beginPath();
                    ctx.arc(i, 6.5, 1.5, 0, Math.PI*2);
                    ctx.fill();
                    ctx.stroke();
                }

                ctx.restore();
                break;
            case 'ARTILLERY': // 反坦克炮 — 亮炮钢红
                const ac = '#B87860';
                ctx.fillStyle = ac;
                ctx.strokeStyle = ac;
                
                // 1. 梯形重型正面防盾 (厚重感)
                ctx.beginPath();
                ctx.moveTo(-5, 1);
                ctx.lineTo(-3, -5);
                ctx.lineTo(3, -5);
                ctx.lineTo(5, 1);
                ctx.fill();

                // 防盾上的观察缝/射击孔镂空细节
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                ctx.fillRect(-2.5, -3, 1.5, 1.5);
                ctx.fillRect(1, -3, 1.5, 1.5);
                ctx.fillStyle = ac;

                // 2. 粗大且长的高初速火炮身管 (向右上倾斜伸出)
                ctx.lineWidth = 3.5;
                ctx.lineCap = 'butt';
                ctx.beginPath();
                ctx.moveTo(0, -1);
                ctx.lineTo(8, -7);
                ctx.stroke();

                // 3. 标志性重型炮口制退器 (多段式，体现强大的后座力和威力)
                ctx.save();
                ctx.translate(8, -7);
                // 旋转到与炮管平行
                ctx.rotate(-0.64); 
                // 制退器挡板
                ctx.fillRect(-1.5, -2.5, 3, 5);
                ctx.fillRect(2, -2, 2, 4);
                ctx.restore();

                // 4. 制退筒/炮身液压缓冲器 (防盾后方)
                ctx.fillRect(-2, -1, 4, 3);

                // 5. 沉重的下盘/牵引炮架
                ctx.fillRect(-4, 0, 8, 4);

                // 6. 巨大的实体承重轮胎
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(-3, 3, 3, 0, Math.PI * 2);
                ctx.arc(3, 3, 3, 0, Math.PI * 2);
                ctx.stroke();
                
                // 轮毂及轮胎螺栓感
                ctx.fillStyle = ac;
                ctx.beginPath();
                ctx.arc(-3, 3, 1, 0, Math.PI * 2);
                ctx.arc(3, 3, 1, 0, Math.PI * 2);
                ctx.fill();

                // 7. 长而稳固的驻锄/尾撑 (向左下方伸出，体现发射时的稳固)
                ctx.lineWidth = 2.5;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(-3, 2);
                ctx.lineTo(-9, 6);
                ctx.stroke();
                
                // 驻锄末端深深扎入地面的铲盘
                ctx.fillRect(-10, 5, 2, 3);
                break;

            case 'LIGHT_ARTILLERY': // 轻型火炮 — 亮沙土色
                ctx.fillStyle = '#C4A878';
                ctx.strokeStyle = '#C4A878';
                
                // 炮管及缓冲机 (高仰角)
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(7, -6);
                ctx.stroke();
                ctx.fillRect(-2, 0, 4, 3); // 炮膛与复进机

                // 垂直护盾
                ctx.beginPath();
                ctx.moveTo(-2, -3);
                ctx.lineTo(-1, 3);
                ctx.lineTo(1, 3);
                ctx.lineTo(2, -3);
                ctx.fill();

                // 辐条特征车轮
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(-2, 4, 3, 0, Math.PI * 2);
                ctx.stroke();
                
                // 炮架与驻锄
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(0, 3);
                ctx.lineTo(-6, 7);
                ctx.stroke();
                ctx.fillRect(-7, 6, 2, 2);
                break;

            case 'HOWITZER': // 榴弹炮 — 深炮钢色，重型牵引式
                ctx.save();
                const hc = '#8B7355';
                ctx.fillStyle = hc;
                ctx.strokeStyle = hc;
                
                // 粗大口径炮管 (高仰角重型榴弹炮管)
                ctx.lineWidth = 4;
                ctx.lineCap = 'butt';
                ctx.beginPath();
                ctx.moveTo(0, -2);
                ctx.lineTo(10, -8);
                ctx.stroke();
                
                // 炮口制退器（大型双室结构）
                ctx.save();
                ctx.translate(10, -8);
                ctx.rotate(-0.54);
                ctx.fillRect(-2, -3.5, 4, 7);
                ctx.fillRect(3, -2.5, 2, 5);
                ctx.restore();

                // 梯形正面重型防盾
                ctx.beginPath();
                ctx.moveTo(-6, 1);
                ctx.lineTo(-4, -5);
                ctx.lineTo(4, -5);
                ctx.lineTo(6, 1);
                ctx.fill();
                
                // 防盾观察缝
                ctx.fillStyle = 'rgba(0,0,0,0.5)';
                ctx.fillRect(-2, -3, 1.5, 1.5);
                ctx.fillRect(0.5, -3, 1.5, 1.5);
                ctx.fillStyle = hc;
                
                // 重型火炮复进/缓冲机构
                ctx.fillRect(-3, -1, 6, 4);
                
                // 沉重炮架
                ctx.fillRect(-5, 0, 10, 5);
                
                // 巨型实体承重轮胎（4个重型轮胎）
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(-4, 4, 2.5, 0, Math.PI * 2);
                ctx.arc(-1, 4, 2.5, 0, Math.PI * 2);
                ctx.arc(2, 4, 2.5, 0, Math.PI * 2);
                ctx.arc(5, 4, 2.5, 0, Math.PI * 2);
                ctx.stroke();
                // 轮毂
                ctx.fillStyle = hc;
                [-4, -1, 2, 5].forEach(cx => {
                    ctx.beginPath();
                    ctx.arc(cx, 4, 1, 0, Math.PI * 2);
                    ctx.fill();
                });
                
                // 大型驻锄/尾撑 (向后伸出支撑)
                ctx.lineWidth = 2.5;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(-4, 3);
                ctx.lineTo(-10, 7);
                ctx.stroke();
                ctx.fillStyle = hc;
                ctx.fillRect(-11, 5.5, 3, 3);
                ctx.restore();
                break;

            case 'FIGHTER': // 战斗机 — 亮空灰蓝
                ctx.fillStyle = '#7CA4B8';
                ctx.strokeStyle = '#7CA4B8';
                // 流线型机身
                ctx.beginPath();
                ctx.moveTo(0, -9); // 尖鼻
                ctx.lineTo(-2, -2);
                ctx.lineTo(-2, 5);
                ctx.lineTo(0, 7);  // 尾喷口
                ctx.lineTo(2, 5);
                ctx.lineTo(2, -2);
                ctx.closePath();
                ctx.fill();
                
                // 后掠主翼
                ctx.beginPath();
                ctx.moveTo(-2, -1);
                ctx.lineTo(-9, 3);
                ctx.lineTo(-9, 5);
                ctx.lineTo(-2, 2);
                ctx.moveTo(2, -1);
                ctx.lineTo(9, 3);
                ctx.lineTo(9, 5);
                ctx.lineTo(2, 2);
                ctx.fill();
                
                // 尾翼
                ctx.beginPath();
                ctx.moveTo(-1, 4);
                ctx.lineTo(-4, 6);
                ctx.lineTo(-4, 7);
                ctx.lineTo(-1, 6);
                ctx.moveTo(1, 4);
                ctx.lineTo(4, 6);
                ctx.lineTo(4, 7);
                ctx.lineTo(1, 6);
                ctx.fill();

                // 驾驶舱反光（蓝色玻璃质感）
                ctx.fillStyle = 'rgba(0, 191, 255, 0.8)';
                ctx.beginPath();
                ctx.ellipse(0, -1, 1, 2.5, 0, 0, Math.PI * 2);
                ctx.fill();
                break;

            case 'BOMBER': // 轰炸机 — 亮深航蓝
                ctx.fillStyle = '#6C94A8';
                ctx.strokeStyle = '#6C94A8';
                // 宽大的机身
                ctx.beginPath();
                ctx.moveTo(0, -8);
                ctx.lineTo(-3, -4);
                ctx.lineTo(-3, 3);
                ctx.lineTo(-1, 8);
                ctx.lineTo(1, 8);
                ctx.lineTo(3, 3);
                ctx.lineTo(3, -4);
                ctx.closePath();
                ctx.fill();
                
                // 宽阔平直主翼
                ctx.beginPath();
                ctx.moveTo(-2, -3);
                ctx.lineTo(-14, -1);
                ctx.lineTo(-14, 2);
                ctx.lineTo(-2, 2);
                ctx.moveTo(2, -3);
                ctx.lineTo(14, -1);
                ctx.lineTo(14, 2);
                ctx.lineTo(2, 2);
                ctx.fill();

                // 悬吊的四个引擎
                ctx.fillRect(-6, -3, 2, 4);
                ctx.fillRect(-11, -2, 1.5, 3);
                ctx.fillRect(4, -3, 2, 4);
                ctx.fillRect(9.5, -2, 1.5, 3);

                // 大面积水平尾翼
                ctx.beginPath();
                ctx.moveTo(-1, 5);
                ctx.lineTo(-6, 6);
                ctx.lineTo(-6, 8);
                ctx.lineTo(-1, 7);
                ctx.moveTo(1, 5);
                ctx.lineTo(6, 6);
                ctx.lineTo(6, 8);
                ctx.lineTo(1, 7);
                ctx.fill();

                // 机头领航瞄准窗与驾驶舱
                ctx.fillStyle = 'rgba(0, 191, 255, 0.7)';
                ctx.fillRect(-1.5, -6, 3, 2);
                ctx.beginPath();
                ctx.arc(0, -8, 1, 0, Math.PI*2);
                ctx.fill();
                break;

            case 'COMMANDO': // 特种兵 — 暗夜迷彩绿
                // 隐匿状态：高透幽灵效果（肉眼难以捕捉）
                const commandoAlpha = this._isHidden ? 0.32 : 1;
                ctx.globalAlpha = commandoAlpha;
                ctx.fillStyle = '#5B8C5A';
                ctx.strokeStyle = '#3D6B3C';

                // 战术头盔（带夜视仪轮廓）
                ctx.beginPath();
                ctx.arc(0, -4, 3.5, Math.PI, 0);
                ctx.fill();
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(-4, -4);
                ctx.lineTo(4, -4);
                ctx.stroke();
                // 夜视仪凸起
                ctx.fillStyle = '#1A1A1A';
                ctx.beginPath();
                ctx.arc(0, -3.5, 1.5, 0, Math.PI * 2);
                ctx.fill();
                // 夜视仪镜头反光
                ctx.fillStyle = '#33FF33';
                ctx.globalAlpha = commandoAlpha * 0.6;
                ctx.beginPath();
                ctx.arc(0.3, -3.8, 0.6, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = commandoAlpha;

                // 战术背心躯干
                ctx.fillStyle = '#5B8C5A';
                ctx.fillRect(-2.5, -3, 5, 6.5);
                // 弹匣袋
                ctx.fillStyle = '#3D6B3C';
                ctx.fillRect(-2, -1, 1.5, 3);
                ctx.fillRect(0.5, -1, 1.5, 3);

                // 斜挎消音冲锋枪
                ctx.strokeStyle = '#3D6B3C';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(-4, 3.5);
                ctx.lineTo(5.5, -5);
                ctx.stroke();
                // 消音器
                ctx.strokeStyle = '#1A1A1A';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.moveTo(5.5, -5);
                ctx.lineTo(7.5, -6.5);
                ctx.stroke();

                // 战术匍匐/跨立腿姿
                ctx.strokeStyle = '#3D6B3C';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                ctx.moveTo(-1.5, 3.5);
                ctx.lineTo(-3.5, 8);
                ctx.moveTo(1.5, 3.5);
                ctx.lineTo(3.5, 8);
                ctx.stroke();

                ctx.globalAlpha = 1;
                break;

            case 'SUPPLY_TRUCK': // 补给车 — 装甲运输车
                ctx.fillStyle = '#6B7B5A';
                ctx.strokeStyle = '#45523A';
                ctx.lineWidth = 2;
                // 装甲车体
                ctx.beginPath();
                ctx.roundRect(-7.5, -2, 15, 9, 2);
                ctx.fill();
                ctx.stroke();
                // 驾驶舱
                ctx.fillStyle = '#7B8E6A';
                ctx.beginPath();
                ctx.roundRect(-5, -3.5, 7, 3.5, 1.5);
                ctx.fill();
                // 货仓/补给箱
                ctx.fillStyle = '#5A6B4A';
                ctx.beginPath();
                ctx.roundRect(3, -2.5, 5, 7.5, 1);
                ctx.fill();
                // 十字标识（红十字在装甲绿底上）
                ctx.fillStyle = '#D44B4B';
                ctx.beginPath();
                ctx.roundRect(3.5, 0.2, 4, 1.8, 0.5);
                ctx.fill();
                ctx.beginPath();
                ctx.roundRect(4.3, -1, 2.4, 4.2, 0.5);
                ctx.fill();
                // 车轮（厚实装甲轮胎）
                ctx.fillStyle = '#3A3A3A';
                ctx.beginPath();
                ctx.arc(-5, 9.5, 3, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(5, 9.5, 3, 0, Math.PI * 2);
                ctx.fill();
                // 轮毂
                ctx.fillStyle = '#666';
                ctx.beginPath();
                ctx.arc(-5, 9.5, 1.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.arc(5, 9.5, 1.2, 0, Math.PI * 2);
                ctx.fill();
                // 引擎盖散热格栅
                ctx.strokeStyle = '#333';
                ctx.lineWidth = 0.8;
                ctx.beginPath();
                ctx.moveTo(-3, -1.5);
                ctx.lineTo(1, -1.5);
                ctx.moveTo(-3, -0.5);
                ctx.lineTo(1, -0.5);
                ctx.stroke();
                break;
            
        }
    }
}

