// 战斗系统
class CombatSystem {
    constructor() {
        this.combatLog = [];
        this.gameRef = null; // 由 Game 设置引用
    }
    
    // 执行战斗
    executeCombat(attacker, defender, attackerTile, defenderTile, distance = null) {

        // 检查移动力（火炮、榴弹炮、轰炸机、战列舰需要2点，其他单位需要1点）
        const requiredMovement = (attacker.type === 'ARTILLERY' || attacker.type === 'BOMBER' || attacker.type === 'LIGHT_ARTILLERY' || attacker.type === 'HOWITZER' || attacker.type === 'BATTLESHIP') ? 2 : 1;
        // 水域中陆军攻击消耗全部剩余行动力
        if (attacker._isOnWater && !['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'].includes(attacker.type)) {
            attacker.movementLeft = 0;
        } else if (attacker.movementLeft < requiredMovement) {
            return { success: false, message: `移动力不足，需要${requiredMovement}点移动力才能攻击` };
        }
        
        // 计算实际距离
        if (distance === null) {
            distance = Utils.hexDistance(
                attackerTile.q, attackerTile.r,
                defenderTile.q, defenderTile.r
            );
        }
        
        // 检查射程（考虑天气射程上限）
        const baseRange = attacker.stats.range || 1;
        const attackRange = attacker._weatherRangeCap > 0 ? Math.min(baseRange, attacker._weatherRangeCap) : baseRange;
        if (distance > attackRange) {
            return { success: false, message: '目标超出攻击射程' };
        }

        // 检查最小射程（榴弹炮无法攻击邻格单位）
        const minRange = attacker.stats.minRange || 1;
        if (distance < minRange) {
            return { success: false, message: '目标过近，榴弹炮无法攻击距离为1的单位' };
        }

        // 特种兵隐匿状态：免疫远程攻击（射程≥2且距离>1的攻击）
        const attackerEffectiveRange = baseRange;
        if (defender.type === 'COMMANDO' && defender._isHidden && attackerEffectiveRange > 1 && distance > 1) {
            return { success: false, message: '特种兵处于隐匿状态，免疫远程攻击' };
        }
        
        // 计算防守方的地形防御加成
        let defenderTerrainBonus = 0;
        if (defenderTile.cityType === CONFIG.CITY_TYPES.METROPOLIS) {
            defenderTerrainBonus = 1.5; // 大都市+150%
        } else if (defenderTile.isBase || defenderTile.cityType === CONFIG.CITY_TYPES.BASE) {
            defenderTerrainBonus = 1.2; // 基地+120%
        } else if (defenderTile.terrain === 'mountain') {
            defenderTerrainBonus = 0.8; // 山地+80%
        } else if (defenderTile.terrain === 'forest') {
            defenderTerrainBonus = 0.3; // 方案B: 森林+30%防御
        } else if (defenderTile.isCity) {
            defenderTerrainBonus = 0.4; // 城市+40%
        }
        
        // 步兵/特种兵 Lv1：在己方领土（城市/基地/领土）上防御 +30%
        if ((defender.type === 'INFANTRY' || defender.type === 'COMMANDO') && defenderTile.owner === defender.owner) {
            try {
                const game = this.gameRef;
                if (game) {
                    const defPlayer = game.players[defender.owner];
                    if (defPlayer && defPlayer.hasTalent && defPlayer.hasTalent('infantry', 1)) {
                        defenderTerrainBonus += CONFIG.TALENTS.infantry.levels[0].territoryDefBonus;
                    }
                }
            } catch (e) {}
        }
        
        // 执行攻击（传入地形加成、攻击者tile、距离和目标tile用于范围伤害）
        const result = attacker.attack(defender, defenderTerrainBonus, attackerTile, distance, defenderTile);

        // --- 老兵经验值系统 ---
        if (attacker.addXp) {
            let attackerXp = 10;
            if (result.targetDestroyed) attackerXp += 20;
            attacker.addXp(attackerXp);
        }
        if (defender.addXp && result.counterDamage > 0 && !result.targetDestroyed) {
            let defenderXp = 5;
            if (result.attackerDestroyed) defenderXp += 20;
            defender.addXp(defenderXp);
        }
        
        // 记录战斗日志
        const log = {
            attacker: attacker.stats.name,
            defender: defender.stats.name,
            damage: result.damage,
            counterDamage: result.counterDamage,
            targetDestroyed: result.targetDestroyed,
            attackerDestroyed: result.attackerDestroyed
        };
        
        this.combatLog.push(log);
        
        return {
            success: true,
            result: result,
            log: log
        };
    }
    
    // 获取战斗日志
    getLastLog() {
        if (this.combatLog.length === 0) return null;
        return this.combatLog[this.combatLog.length - 1];
    }
    
    // 清除日志
    clearLog() {
        this.combatLog = [];
    }
}
