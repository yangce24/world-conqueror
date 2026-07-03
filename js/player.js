// 玩家类
class Player {
    constructor(id, name, color) {
        this.id = id;
        this.name = name;
        this.color = color;
        this.money = CONFIG.STARTING_MONEY;
        this.units = [];
        this.generalCost = CONFIG.GENERAL.BASE_COST;
        this.hasGeneral = false;
        // 士气系统
        this.morale = 0;
        this.moraleHistory = [];          // 最近N回合的士气变化，用于动量检测
        this.vengeanceTurns = 0;          // 复仇剩余回合
        this.prevCityCount = 0;           // 上一回合城市数（检测领土得失）
        this.unitsKilledThisTurn = 0;     // 本回合计杀数（连杀检测）
        this.killedThisTurn = false;      // 本回合是否有击杀
        this.capturedThisTurn = false;    // 本回合是否有占领
        this.lostCityThisTurn = false;    // 本回合是否丢失城市
        this.killedGeneralThisTurn = false; // 本回合是否击杀敌方将领
        this.lostGeneralThisTurn = false;   // 本回合是否损失将领
        
        // 天赋系统
        this.talents = { armor: 0, artillery: 0, infantry: 0, aviation: 0, economy: 0, speech: 0, navy: 0 };

        // 贷款系统
        this.hasUsedLoan = false;
        this.activeLoan = null;  // { amount, totalRepay, perTurnRepay, remainingTurns, interest }

        // 国际声望系统（World Support / International Legitimacy）
        this.worldSupport = 0;          // -100 ~ +100
        this._recentRecruitCount = 0;   // 近2回合招募数（用于秘密扩军检测）
        this._recruitCountHistory = []; // [turnCount, turnCount] 最近2回合招募数
        this.betrayalCount = 0;         // 双边事件中拒绝合作的累计次数

        // 橡胶带机制：每回合根据实力对比动态调整士气倍率
        this._rubberGainMult = 1.0;
        this._rubberLossMult = 1.0;
    }

    // --- 天赋系统 ---

    upgradeTalent(talentId) {
        const talent = CONFIG.TALENTS[talentId];
        if (!talent) return { success: false, reason: '无效天赋' };
        const currentLevel = this.talents[talentId] || 0;
        if (currentLevel >= 3) return { success: false, reason: '已满级' };
        let cost = talent.costs[currentLevel];
        // 世界事件天赋折扣（科技合作等，一次性使用后清除）
        if (this._eventTalentDiscount && this._eventTalentDiscount > 0) {
            cost = Math.round(cost * (1 - this._eventTalentDiscount));
            this._eventTalentDiscount = 0;
        }
        if (this.money < cost) return { success: false, reason: '金钱不足' };
        this.money -= cost;
        this.talents[talentId]++;
        const newLevel = this.talents[talentId];
        // 刷新所有单位的属性（新天赋加成对已招募单位也生效）
        this.units.forEach(u => this.applyTalentToUnit(u));
        return { success: true, talentId, newLevel, cost };
    }

    getTalentCost(talentId) {
        const talent = CONFIG.TALENTS[talentId];
        if (!talent) return null;
        const lvl = this.talents[talentId] || 0;
        if (lvl >= 3) return null;
        let cost = talent.costs[lvl];
        if (this._eventTalentDiscount && this._eventTalentDiscount > 0) {
            cost = Math.round(cost * (1 - this._eventTalentDiscount));
        }
        return cost;
    }

    hasTalent(talentId, minLevel = 1) {
        return (this.talents[talentId] || 0) >= minLevel;
    }

    // 获取天赋带来的单位费用折扣
    getRecruitDiscount() {
        return this.hasTalent('economy', 1) ? CONFIG.TALENTS.economy.levels[0].recruitDiscount : 0;
    }

    // 获取天赋带来的城市收入加成
    getTalentIncomeBonus() {
        return this.hasTalent('economy', 2) ? CONFIG.TALENTS.economy.levels[1].incomeBonus : 0;
    }

    // 获取击杀返金比例
    getKillRefundRate() {
        return this.hasTalent('economy', 3) ? CONFIG.TALENTS.economy.levels[2].killRefund : 0;
    }

    // 获取占领速度倍率
    getCaptureSpeedMultiplier() {
        return this.hasTalent('infantry', 3) ? 2 : 1;
    }

    // 获取演说：击杀士气加成
    getSpeechMoraleKillBonus() {
        return this.hasTalent('speech', 1) ? CONFIG.TALENTS.speech.levels[0].moraleKillBonus : 0;
    }

    // 获取演说：敌方负面士气变化幅度加成
    getSpeechEnemyMoraleAmp() {
        return this.hasTalent('speech', 2) ? CONFIG.TALENTS.speech.levels[1].enemyMoraleAmp : 0;
    }

    // 获取演说：士气下限
    getSpeechMoraleFloor() {
        return this.hasTalent('speech', 3) ? CONFIG.TALENTS.speech.levels[2].moraleFloor : CONFIG.MORALE.MIN;
    }

    // 获取演说：负面变化减半
    hasSpeechNegChangeHalved() {
        return this.hasTalent('speech', 3);
    }

    // 将天赋加成应用到单个单位
    applyTalentToUnit(unit) {
        if (!unit || !unit.type) return;
        const type = unit.type;

        // 装甲天赋 — 坦克/重坦
        if (['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK'].includes(type)) {
            const armorLvl = this.talents.armor || 0;
            if (armorLvl >= 1) unit._talentAtkBonus = CONFIG.TALENTS.armor.levels[0].atkBonus;
            else unit._talentAtkBonus = 0;
            if (armorLvl >= 2) unit._talentDefBonus = CONFIG.TALENTS.armor.levels[1].defBonus;
            else unit._talentDefBonus = 0;
            if (armorLvl >= 3) {
                unit._talentMoveBonus = CONFIG.TALENTS.armor.levels[2].moveBonus;
                unit._talentIgnoreTerrain = true;
            } else {
                unit._talentMoveBonus = 0;
                unit._talentIgnoreTerrain = false;
            }
        }

        // 火炮天赋 — 反坦克炮/轻火炮/榴弹炮
        if (['ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER'].includes(type)) {
            const artyLvl = this.talents.artillery || 0;
            if (artyLvl >= 1 && type !== 'HOWITZER') {
                // 榴弹炮无对装甲加伤效果，仅反坦克炮/轻火炮享受
                if (!unit.stats._origBonusVs) unit.stats._origBonusVs = { ...unit.stats.bonusVs };
                unit.stats.bonusVs = { 
                    TANK: CONFIG.TALENTS.artillery.levels[0].bonusVsOverride,
                    HEAVY_TANK: CONFIG.TALENTS.artillery.levels[0].bonusVsOverride
                };
            } else if (unit.stats._origBonusVs && type !== 'HOWITZER') {
                unit.stats.bonusVs = { ...unit.stats._origBonusVs };
            }
            if (artyLvl >= 2) unit._talentMoveBonus = CONFIG.TALENTS.artillery.levels[1].moveBonus;
            else unit._talentMoveBonus = unit._talentMoveBonus || 0;
            if (artyLvl >= 3) {
                if (!unit._originalRange) unit._originalRange = unit.stats.range;
                unit.stats.range = unit._originalRange + CONFIG.TALENTS.artillery.levels[2].rangeBonus;
                unit._talentRangeBonus = CONFIG.TALENTS.artillery.levels[2].rangeBonus;
            } else {
                unit._talentRangeBonus = 0;
                if (unit._originalRange) {
                    unit.stats.range = unit._originalRange;
                    unit._originalRange = null;
                }
            }
        }

        // 航空天赋
        if (['FIGHTER', 'BOMBER'].includes(type)) {
            const airLvl = this.talents.aviation || 0;
            if (airLvl >= 1 && type === 'FIGHTER') unit._talentAtkBonus = CONFIG.TALENTS.aviation.levels[0].atkBonus;
            if (airLvl >= 2 && type === 'BOMBER') unit._talentSplashRate = CONFIG.TALENTS.aviation.levels[1].splashRate;
            if (airLvl >= 3) {
                unit._talentMoveBonus = CONFIG.TALENTS.aviation.levels[2].moveBonus;
                unit._talentAviationGroundDr = CONFIG.TALENTS.aviation.levels[2].groundDamageReduction;
            } else {
                unit._talentMoveBonus = unit._talentMoveBonus || 0;
                unit._talentAviationGroundDr = 0;
            }
        }
        
        // 步兵天赋（特种兵也享受）
        if (type === 'INFANTRY' || type === 'COMMANDO') {
            const infLvl = this.talents.infantry || 0;
            if (infLvl >= 2) unit._talentForestBonus = CONFIG.TALENTS.infantry.levels[1].forestMountainAtk;
            else unit._talentForestBonus = 0;
        }
        
        // 海军天赋
        if (['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(type)) {
            const navyLvl = this.talents.navy || 0;
            if (navyLvl >= 1) unit._talentAtkBonus = CONFIG.TALENTS.navy.levels[0].atkBonus;
            else unit._talentAtkBonus = 0;
            if (navyLvl >= 2) unit._talentDefBonus = CONFIG.TALENTS.navy.levels[1].defBonus;
            else unit._talentDefBonus = 0;
        }
        
        // 海军天赋Lv1：解锁运输船能力（对所有陆军单位生效）
        if (!['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER', 'FIGHTER', 'BOMBER'].includes(type)) {
            const navyLvl = this.talents.navy || 0;
            unit._canEnterWater = navyLvl >= 1;
        }
    }

    // 获取特定类型单位的费用（含天赋折扣、步兵Lv3降价、事件费用修正）
    getUnitCost(type) {
        const baseCost = CONFIG.UNIT_TYPES[type].cost;
        let cost = baseCost;
        // 步兵Lv3: 步兵150→100，特种兵400→300
        if (type === 'INFANTRY' && this.hasTalent('infantry', 3)) {
            cost = 100;
        }
        if (type === 'COMMANDO' && this.hasTalent('infantry', 3)) {
            cost = 300;
        }
        // 经济Lv1: 所有单位 -10%
        if (this.hasTalent('economy', 1)) {
            const discount = CONFIG.TALENTS.economy.levels[0].recruitDiscount;
            cost = Math.round(cost * (1 - discount));
        }
        // 世界事件费用修正（金融峰会/军备竞赛等）
        if (this._eventUnitCostMod) {
            cost = Math.round(cost * (1 + this._eventUnitCostMod));
        }
        return cost;
    }

    // 提升将领
    promoteToGeneral(unit) {
        if (this.hasGeneral || this.money < this.generalCost) return false;
        if (unit.owner !== this.id) return false;
        // 士气崩溃时无法招募将领
        if (this.getMoraleTier().key === 'BROKEN') return false;
        
        this.money -= this.generalCost;
        this.hasGeneral = true;
        this.generalCost = Math.round(this.generalCost * CONFIG.GENERAL.COST_MULTIPLIER);
        try { if (window.soundManager) window.soundManager.playGeneralPromote(); } catch (e) {}
        
        unit.makeGeneral(); // 在unit.js中实现
        return true;
    }

    // 回合开始时的收入
    collectIncome(map) {
        // 从城市和基地获得收入（只有完全占领且没有敌方单位的城市）
        const cities = map.tiles.filter(t => 
            t.isCity && 
            t.owner === this.id && 
            // 排除有敌方单位的城市
            (!t.units || t.units.length === 0 || t.units[0].owner === this.id)
        );
        
        let baseIncome = 0;
        let cityIncome = 0;
        const cityTypeDetails = {}; // per-type breakdown
        
        cities.forEach(city => {
            let incomeValue = 120;
            const cType = city.cityType || 'normal';
            if (city.cityType && CONFIG.CITY_CONFIG[city.cityType]) {
                incomeValue = CONFIG.CITY_CONFIG[city.cityType].income;
            } else if (city.isBase) {
                incomeValue = CONFIG.INCOME.BASE;
            } else {
                incomeValue = CONFIG.INCOME.CITY;
            }
            
            if (city.isBase || city.cityType === CONFIG.CITY_TYPES.BASE) {
                baseIncome += incomeValue;
            } else {
                cityIncome += incomeValue;
            }
            
            // Track per-type breakdown
            const typeKey = city.isBase ? 'base' : (city.cityType || 'normal');
            if (!cityTypeDetails[typeKey]) {
                cityTypeDetails[typeKey] = { count: 0, income: 0 };
            }
            cityTypeDetails[typeKey].count++;
            cityTypeDetails[typeKey].income += incomeValue;
        });
        
        // 计算地形收入（所有己方控制的非城市地块）
        let terrainIncome = 0;
        const controlledTiles = map.tiles.filter(t => 
            t.owner === this.id && 
            !t.isCity && 
            !t.isBase
        );
        
        controlledTiles.forEach(tile => {
            // 使用地块的固定收入值
            if (tile.income) {
                terrainIncome += tile.income;
            }
        });
        
        // 士气城市收入修正
        const moraleMods = this.getMoraleModifiers();
        let rawIncome = baseIncome + cityIncome + terrainIncome;
        let moraleIncomeBonus = Math.round((baseIncome + cityIncome) * moraleMods.income);
        
        // 经济天赋 Lv2：城市收入 +10%
        const talentIncomeBonus = Math.round((baseIncome + cityIncome) * this.getTalentIncomeBonus());
        
        const income = rawIncome + moraleIncomeBonus + talentIncomeBonus;
        
        // 世界事件收入Buff
        let eventIncomeBuff = 0;
        if (this._incomeBuff && this._incomeBuffTurns > 0) {
            eventIncomeBuff = Math.round((rawIncome + moraleIncomeBonus + talentIncomeBonus) * this._incomeBuff);
        }
        
        let totalIncome = income + eventIncomeBuff;

        // 场景收入倍率
        if (this._scenarioIncomeMult && this._scenarioIncomeMult !== 1) {
            totalIncome = Math.round(totalIncome * this._scenarioIncomeMult);
        }

        // 海战模式经济系数
        if (window.game && window.game.gameMode === 'naval') {
            const navalMult = CONFIG.NAVAL_BALANCE && CONFIG.NAVAL_BALANCE.INCOME_MULTIPLIER || 2;
            totalIncome = Math.round(totalIncome * navalMult);
        }

        this.money += totalIncome;

        // 存储本回合收入（供战争简史使用）
        this._lastIncomeTotal = totalIncome;

        // 重置所有单位
        this.units.forEach(unit => unit.resetTurn());

        // 维修恢复：在己方城市和基地恢复HP
        this.repairUnits(map);

        // 应用士气修正到所有单位（新回合开始时刷新）
        this.applyMoraleToUnits();

        // 返回详细收入信息（含士气修正 + 天赋修正）
        return {
            total: totalIncome,
            bases: baseIncome,
            cities: cityIncome,
            terrain: terrainIncome,
            moraleBonus: moraleIncomeBonus,
            talentBonus: talentIncomeBonus,
            eventIncomeBuff: eventIncomeBuff,
            baseCount: cities.filter(c => c.isBase).length,
            cityCount: cities.filter(c => !c.isBase).length,
            terrainCount: controlledTiles.length,
            cityTypeDetails: cityTypeDetails,
            scenarioMult: this._scenarioIncomeMult || 1
        };
    }
    
    // 维修恢复单位生命值
    repairUnits(map) {
        // 获取己方所有城市和基地（且没有敌方单位）
        const ownTiles = map.tiles.filter(t => 
            t.owner === this.id && 
            (t.isCity || t.isBase) &&
            // 排除有敌方单位的城市
            (!t.units || t.units.length === 0 || t.units[0].owner === this.id)
        );
        
        ownTiles.forEach(tile => {
            if (!tile.units || tile.units.length === 0) return;
            
            // 确定恢复比例
            let repairRate = 0;
            if (tile.isBase) {
                repairRate = CONFIG.REPAIR.BASE_RATE; // 基地20%
            } else if (tile.isCity) {
                repairRate = CONFIG.REPAIR.CITY_RATE; // 城市10%
            }
            
            // 恢复该格子上所有己方单位
            tile.units.forEach(unit => {
                if (unit.owner === this.id && unit.currentHealth < unit.stats.health) {
                    let rate = repairRate;
                    // 世界事件治疗加成（人道协议等）
                    if (this._eventHealRate && this._eventHealTurns > 0) {
                        rate += this._eventHealRate;
                    }
                    const healAmount = Math.ceil(unit.stats.health * rate);
                    unit.currentHealth = Math.min(unit.stats.health, unit.currentHealth + healAmount);
                }
            });
        });
    }
    
    // 对新招募单位应用当前天气修正
    applyWeatherToNewUnit(unit) {
        if (!unit) return;
        const game = window.game;
        if (!game || !game.currentWeather) return;
        const info = CONFIG.WEATHER.TYPES[game.currentWeather];
        if (!info) return;
        unit._weatherAtkMod = info.atkMod;
        unit._weatherDefMod = info.defMod;
        const isAir = ['FIGHTER', 'BOMBER'].includes(unit.type);
        const isNavalOrWater = ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type) || unit._isOnWater;
        const exemptMove = ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER'].includes(unit.type);
        // 海军和水上陆军不受天气移速惩罚（空军优先用 airMoveMod，即使在水格上也不豁免）
        unit._weatherMoveMod = isAir ? info.airMoveMod : (isNavalOrWater || exemptMove) ? 0 : info.groundMoveMod;
        unit._weatherRangeCap = info.rangeCap;
        unit.movementLeft = unit.stats.movement + (unit._talentMoveBonus || 0) + (unit._weatherMoveMod || 0);
        if (unit.movementLeft < 0) unit.movementLeft = 0;
    }
    
    // 招募单位
    recruitUnit(type, tile) {
        const cost = this.getUnitCost(type);
        if (tile.units && tile.units.length >= 3) return false;
        // 设施校验：检查该城市/地块是否允许招募此单位类型
        if (tile.isCity && !tile.isBase && tile.cityType && CONFIG.CITY_CONFIG && CONFIG.CITY_CONFIG[tile.cityType]) {
            const allowed = CONFIG.CITY_CONFIG[tile.cityType].options || ['INFANTRY'];
            if (!allowed.includes(type)) return false;
        }
        if (this.money >= cost) {
            const unit = new Unit(type, this.id);
            tile.units.push(unit);
            this.units.push(unit);
            this.money -= cost;
            // 新单位立即应用天赋加成
            this.applyTalentToUnit(unit);
            // 应用当前天气修正到新单位
            this.applyWeatherToNewUnit(unit);
            // 特种兵招募后立即进入隐匿状态
            if (type === 'COMMANDO') {
                unit._isHidden = true;
            }
            // 追踪招募（用于秘密扩军检测）
            this.trackRecruit();
            return true;
        }
        return false;
    }
    
    // 移除单位
    removeUnit(unit) {
        const index = this.units.indexOf(unit);
        if (index > -1) {
            this.units.splice(index, 1);
        }
    }

    // --- 士气系统 ---

    changeMorale(delta) {
        // 演说 Lv3：所有负面士气变化减半
        if (delta < 0 && this.hasSpeechNegChangeHalved()) {
            delta = Math.ceil(delta / 2);
        }
        // 橡胶带机制：优势方正士气打折、负士气放大；劣势方反之
        if (CONFIG.MORALE.RUBBER_BAND && CONFIG.MORALE.RUBBER_BAND.ENABLED) {
            if (delta > 0) {
                delta = Math.round(delta * this._rubberGainMult);
            } else if (delta < 0) {
                delta = Math.round(delta * this._rubberLossMult);
            }
        }
        const oldMorale = this.morale;
        this.morale = Math.max(CONFIG.MORALE.MIN, Math.min(CONFIG.MORALE.MAX, this.morale + delta));
        // 演说 Lv3：士气下限提升至 -30
        const floor = this.getSpeechMoraleFloor();
        if (this.morale < floor) this.morale = floor;
        this.moraleHistory.push(delta);
        if (this.moraleHistory.length > CONFIG.MORALE.MOMENTUM_WINDOW * 2) {
            this.moraleHistory.shift();
        }
    }

    getMoraleTier() {
        for (const key of Object.keys(CONFIG.MORALE.TIERS)) {
            const tier = CONFIG.MORALE.TIERS[key];
            if (this.morale >= tier.min && this.morale <= tier.max) {
                return { key, ...tier };
            }
        }
        return { key: 'NORMAL', ...CONFIG.MORALE.TIERS.NORMAL };
    }

    getMoraleModifiers() {
        const tier = this.getMoraleTier();
        let atk = tier.atk;
        let def = tier.def;
        let income = tier.income;
        if (this.vengeanceTurns > 0) {
            atk += CONFIG.MORALE.VENGEANCE_ATTACK_BONUS;
        }
        return { atk, def, income, tier };
    }

    applyMoraleToUnits() {
        const mods = this.getMoraleModifiers();
        this.units.forEach(unit => {
            unit.moraleAtkMod = mods.atk;
            unit.moraleDefMod = mods.def;
        });
        // 崩溃时清除将领光环（演说 Lv3 免疫崩溃，此逻辑对 Lv3 无影响）
        const isBroken = mods.tier.key === 'BROKEN';
        if (isBroken) {
            this.units.forEach(unit => {
                unit.hasGeneralAura = false;
            });
        }
    }

    // 回合结束：自然衰减 + 被动事件 + 动量检测
    processTurnEndMorale(otherPlayer, map) {
        const prevMorale = this.morale;

        // 0. 橡胶带机制：根据实力对比设定本回合士气倍率
        const myCities = this.countOwnedCities(map);
        const enemyCities = otherPlayer ? otherPlayer.countOwnedCities(map) : 0;
        const myPower = this.units.length * 100 + myCities * 300 + this.money * 0.3;
        const enemyPower = otherPlayer ? otherPlayer.units.length * 100 + enemyCities * 300 + otherPlayer.money * 0.3 : 0;

        if (CONFIG.MORALE.RUBBER_BAND && CONFIG.MORALE.RUBBER_BAND.ENABLED && otherPlayer && enemyPower > 0) {
            const rb = CONFIG.MORALE.RUBBER_BAND;
            const ratio = myPower / enemyPower;
            if (ratio >= rb.ADV_RATIO) {
                this._rubberGainMult = rb.ADV_GAIN_MULT;
                this._rubberLossMult = rb.ADV_LOSS_MULT;
            } else if (ratio <= rb.DIS_RATIO) {
                this._rubberGainMult = rb.DIS_GAIN_MULT;
                this._rubberLossMult = rb.DIS_LOSS_MULT;
            } else {
                this._rubberGainMult = 1.0;
                this._rubberLossMult = 1.0;
            }
        }

        // 1. 自然衰减（向0方向，幅度随士气绝对值增大，负士气衰减更快）
        const scale = this.morale < 0 ? CONFIG.MORALE.DECAY_SCALE_NEG : CONFIG.MORALE.DECAY_SCALE;
        let decayAmount = CONFIG.MORALE.DECAY_RATE + Math.floor(Math.abs(this.morale) / scale);
        if (this.morale > 0) {
            this.changeMorale(-Math.min(decayAmount, this.morale));
        } else if (this.morale < 0) {
            this.changeMorale(Math.min(decayAmount, -this.morale));
        }

        // 2. 将领存活激励
        if (this.hasGeneral) {
            this.changeMorale(CONFIG.MORALE.EVENTS.GENERAL_ALIVE_TURN);
        }

        // 3. 领土优势 / 战略劣势
        if (myCities > enemyCities) {
            this.changeMorale(CONFIG.MORALE.EVENTS.TERRITORY_ADVANTAGE);
        }
        
        // 3b. 战略劣势被动流失（综合实力悬殊时，无法靠击杀维持士气）
        if (otherPlayer) {
            if (enemyPower > 0) {
                const powerRatio = myPower / enemyPower;
                if (powerRatio < 0.3) {
                    this.changeMorale(CONFIG.MORALE.EVENTS.STRATEGIC_DISADVANTAGE_MAJOR);
                } else if (powerRatio < 0.5) {
                    this.changeMorale(CONFIG.MORALE.EVENTS.STRATEGIC_DISADVANTAGE_MINOR);
                }
            }
        }
        
        // 3c. 敌方将领威慑（己方无将领时）
        if (otherPlayer && otherPlayer.hasGeneral && !this.hasGeneral) {
            this.changeMorale(CONFIG.MORALE.EVENTS.ENEMY_GENERAL_ALIVE);
        }

        // 4. 被动回合惩罚
        if (!this.killedThisTurn && !this.capturedThisTurn) {
            this.changeMorale(CONFIG.MORALE.EVENTS.PASSIVE_TURN);
        }

        // 5. 连杀加成
        if (this.unitsKilledThisTurn >= 3) {
            this.changeMorale(CONFIG.MORALE.EVENTS.KILL_STREAK_3);
        }

        // 6. 动量检测
        const recentHistory = this.moraleHistory.slice(-CONFIG.MORALE.MOMENTUM_WINDOW);
        if (recentHistory.length >= CONFIG.MORALE.MOMENTUM_WINDOW) {
            const netChange = recentHistory.reduce((a, b) => a + b, 0);
            if (netChange >= CONFIG.MORALE.MOMENTUM_THRESHOLD) {
                this.changeMorale(CONFIG.MORALE.MOMENTUM_BONUS);
            } else if (netChange <= -CONFIG.MORALE.MOMENTUM_THRESHOLD) {
                this.changeMorale(-CONFIG.MORALE.MOMENTUM_BONUS);
            }
        }

        // 7. 复仇倒计时
        if (this.vengeanceTurns > 0) {
            this.vengeanceTurns--;
        }

        // 8. 重置本回合统计
        this.unitsKilledThisTurn = 0;
        this.killedThisTurn = false;
        this.capturedThisTurn = false;
        this.lostCityThisTurn = false;
        this.killedGeneralThisTurn = false;
        this.lostGeneralThisTurn = false;
    }

    // 统计己方城市数（含基地）
    countOwnedCities(map) {
        if (!map) return 0;
        return map.tiles.filter(t => {
            if (t.isBase) return t.baseOwner === this.id;
            if (t.isCity) return t.owner === this.id;
            return false;
        }).length;
    }
    
    // 估算每回合收入（用于 UI 显示，与 collectIncome 保持一致）
    calculateEstimatedIncome(map) {
        if (!map) return 0;
        let cityIncome = 0;
        let terrainIncome = 0;
        for (const tile of map.tiles) {
            if ((tile.isCity || tile.isBase) && tile.owner === this.id) {
                // 排除有敌方单位的城市（与 collectIncome 一致）
                if (tile.units && tile.units.length > 0 && tile.units[0].owner !== this.id) continue;
                if (tile.cityType && CONFIG.CITY_CONFIG[tile.cityType]) {
                    cityIncome += CONFIG.CITY_CONFIG[tile.cityType].income;
                } else if (tile.isBase) {
                    cityIncome += CONFIG.INCOME.BASE;
                } else {
                    cityIncome += CONFIG.INCOME.CITY;
                }
            }
            if (!tile.isCity && !tile.isBase && tile.owner === this.id && tile.income) {
                terrainIncome += tile.income;
            }
        }
        // 士气修正 + 天赋修正仅应用于城市/基地收入（与 collectIncome 一致）
        const mods = this.getMoraleModifiers();
        let income = terrainIncome + cityIncome
            + Math.round(cityIncome * mods.income)
            + Math.round(cityIncome * this.getTalentIncomeBonus());
        // 世界事件收入Buff
        if (this._incomeBuff && this._incomeBuffTurns > 0) {
            income += Math.round(income * this._incomeBuff);
        }
        // 场景收入倍率
        if (this._scenarioIncomeMult && this._scenarioIncomeMult !== 1) {
            income = Math.round(income * this._scenarioIncomeMult);
        }
        // 海战模式经济系数
        if (window.game && window.game.gameMode === 'naval') {
            const navalMult = CONFIG.NAVAL_BALANCE && CONFIG.NAVAL_BALANCE.INCOME_MULTIPLIER || 2;
            income = Math.round(income * navalMult);
        }
        return income;
    }

    // 将军阵亡时触发复仇
    triggerVengeance() {
        this.vengeanceTurns = CONFIG.MORALE.VENGEANCE_DURATION;
        try { if (window.soundManager) window.soundManager.playVengeance(); } catch (e) {}
    }

    // 检查是否可以招募将军（崩溃时禁止）
    canRecruitGeneral() {
        if (!this.hasGeneral && this.getMoraleTier().key === 'BROKEN') return false;
        return true;
    }

    // 补给系统：计算单位到最近己方城市的六边形距离，设置攻防修正
    // 返回 { killedUnits: [{ unit, tile }] } 供调用方处理斩杀/士气
    processSupply(map) {
        const killedUnits = [];
        if (!this.units || !map) return { killedUnits };
        const ownCities = map.tiles.filter(t => (t.isCity || t.isBase) && t.owner === this.id);
        const navyImmune = this.hasTalent('navy', 3);
        for (const unit of this.units) {
            // 海军天赋Lv3：海军免疫补给线负面效果
            if (navyImmune && ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(unit.type)) {
                unit._supplyAtkMod = 0;
                unit._supplyDefMod = 0;
                continue;
            }
            const unitTile = map.getTileAt(unit);
            if (!unitTile) continue;
            let minDist = Infinity;
            for (const city of ownCities) {
                const dist = Utils.hexDistance(unitTile.q, unitTile.r, city.q, city.r);
                if (dist < minDist) minDist = dist;
            }
            let tier;
            if (ownCities.length === 0 || minDist > CONFIG.SUPPLY.LOW_RANGE) {
                tier = CONFIG.SUPPLY.TIERS.CUT_OFF;
            } else if (minDist <= CONFIG.SUPPLY.FULL_RANGE) {
                tier = CONFIG.SUPPLY.TIERS.SUPPLIED;
            } else {
                tier = CONFIG.SUPPLY.TIERS.STRETCHED;
            }
            unit._supplyAtkMod = tier.atkMod;
            unit._supplyDefMod = tier.defMod;
            if (tier.hpDecay > 0) {
                unit.currentHealth -= tier.hpDecay;
                if (unit.currentHealth <= 0) {
                    unit.currentHealth = 0;
                    killedUnits.push({ unit, tile: unitTile });
                }
            }
        }
        return { killedUnits };
    }

    // --- 战争债券贷款系统 ---

    // 计算贷款等级（基于我方收入 vs 敌方收入）
    getLoanTier(myIncome, enemyIncome) {
        const gap = enemyIncome - myIncome;
        for (const tier of CONFIG.LOAN.TIERS) {
            if (gap <= tier.gapMax) return tier;
        }
        return CONFIG.LOAN.TIERS[CONFIG.LOAN.TIERS.length - 1];
    }

    // 获取天赋利率折扣
    getLoanInterestDiscount() {
        const econLv = this.talents.economy || 0;
        if (econLv >= 3) return 1;  // Lv3: 完全免息
        return CONFIG.LOAN.TALENT_INTEREST_DISCOUNT[econLv] || 0;
    }

    // 实际利率（原始利率 - 天赋折扣，不低于0）
    getEffectiveLoanRate(tier) {
        const discount = this.getLoanInterestDiscount();
        if (discount >= 1) return 0;
        return Math.max(0, tier.interest - discount);
    }

    // 获取当前可贷金额上限
    getLoanCap(myIncome, enemyIncome) {
        if (this.hasUsedLoan || this.activeLoan) return 0;
        const tier = this.getLoanTier(myIncome, enemyIncome);
        return tier.maxLoan;
    }

    // 执行借款；返回 null 表示成功，否则返回错误信息
    takeLoan(amount, myIncome, enemyIncome) {
        if (this.hasUsedLoan) return '本局已借过款';
        if (this.activeLoan) return '尚有未还清的债务';
        if (amount <= 0) return '金额无效';
        if (amount % CONFIG.LOAN.STEP !== 0) return `金额必须是${CONFIG.LOAN.STEP}的倍数`;

        const tier = this.getLoanTier(myIncome, enemyIncome);
        if (amount > tier.maxLoan) return `当前最多可借${tier.maxLoan}`;

        const rate = this.getEffectiveLoanRate(tier);
        const totalRepay = Math.round(amount * (1 + rate));
        const perTurnRepay = Math.ceil(totalRepay / CONFIG.LOAN.REPAY_PERIOD);

        this.hasUsedLoan = true;
        this.activeLoan = {
            amount,
            totalRepay,
            perTurnRepay,
            remainingTurns: CONFIG.LOAN.REPAY_PERIOD,
            interest: rate
        };

        this.money += amount;

        // 借款后士气提升至60（发行债券鼓舞民心），之后还款期内每回合自然衰减
        const oldMorale = this.morale;
        this.morale = Math.max(CONFIG.MORALE.MIN, Math.min(CONFIG.MORALE.MAX, CONFIG.LOAN.MORALE_BOOST));
        this.moraleHistory.push(this.morale - oldMorale);

        return null;  // 成功
    }

    // 每回合还款（在收入结算前调用）；返回还款详情
    repayLoan() {
        if (!this.activeLoan) return null;

        const loan = this.activeLoan;
        loan.remainingTurns--;
        const isLastTurn = loan.remainingTurns <= 0;

        // 还款期内士气每回合衰减（发债的民心效应消退，共5次-12=60）
        this.changeMorale(-CONFIG.LOAN.MORALE_DECAY_PER_TURN);

        // 最后一期：偿还剩余全部本金（精确补齐）
        let deduction;
        if (isLastTurn) {
            const alreadyPaid = loan.perTurnRepay * (CONFIG.LOAN.REPAY_PERIOD - 1);
            deduction = loan.totalRepay - alreadyPaid;
        } else {
            deduction = loan.perTurnRepay;
        }

        const actualPaid = Math.min(deduction, this.money);
        this.money = Math.max(0, this.money - deduction);

        const result = { paid: deduction, remainingTurns: loan.remainingTurns, isLastTurn };

        if (isLastTurn) {
            this.activeLoan = null;
        }

        return result;
    }

    // ==================== 国际声望系统 ====================

    // 修改国际声望（钳制在 -100 ~ +100）
    changeWorldSupport(delta) {
        if (!delta) return this.worldSupport;
        this.worldSupport = Math.max(CONFIG.INTERNATIONAL_SUPPORT.MIN,
            Math.min(CONFIG.INTERNATIONAL_SUPPORT.MAX, this.worldSupport + delta));
        return this.worldSupport;
    }

    // 计算并接收国际援助（反雪球核心机制）
    // 援助 = 基线 + 差值奖励
    //   基线 = max(0, 我方声望) × BASE_RATE    (正声望＝稳定收益)
    //   差值 = max(0, 我方声望 - 敌方声望) × COEFFICIENT  (领先时额外奖励)
    receiveInternationalAid(enemySupport) {
        const cfg = CONFIG.INTERNATIONAL_SUPPORT;
        const baseline = Math.round(Math.max(0, this.worldSupport) * cfg.AID_BASE_RATE);
        const diff = Math.max(0, this.worldSupport - enemySupport);
        const diffBonus = Math.round(diff * cfg.AID_COEFFICIENT);
        const total = Math.min(baseline + diffBonus, cfg.MAX_AID_PER_TURN);
        this.money += total;
        return { amount: total, baseline: baseline, diff: diff, diffBonus: diffBonus };
    }

    // 国际声望对单位战斗力的影响（极端声望时的加成/惩罚）
    applyWorldSupportToUnits() {
        const cfg = CONFIG.INTERNATIONAL_SUPPORT;
        if (!cfg.SUPPORT_COMBAT_EFFECT) return;
        let atkMod = 0, defMod = 0;
        if (this.worldSupport >= cfg.SUPPORT_ATK_THRESHOLD) {
            atkMod += cfg.SUPPORT_ATK_BONUS;
            defMod += cfg.SUPPORT_DEF_BONUS;
        } else if (this.worldSupport <= -cfg.ISOLATED_ATK_THRESHOLD) {
            atkMod += cfg.ISOLATED_ATK_PENALTY;
            defMod += cfg.ISOLATED_DEF_PENALTY;
        }
        for (const unit of this.units) {
            unit._worldSupportAtkMod = atkMod;
            unit._worldSupportDefMod = defMod;
        }
    }

    // 记录招募（用于秘密扩军检测）
    trackRecruit() {
        this._recentRecruitCount++;
        this._recruitCountHistory.push(this._recentRecruitCount);
        if (this._recruitCountHistory.length > 2) {
            this._recruitCountHistory.shift();
            // _recentRecruitCount 保持为最近2回合招募总数
            this._recentRecruitCount = this._recruitCountHistory.reduce((a, b) => a + b, 0);
        }
    }
}
