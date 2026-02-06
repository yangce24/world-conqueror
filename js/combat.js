// 战斗系统
class CombatSystem {
    constructor() {
        this.combatLog = [];
    }
    
    // 执行战斗
    executeCombat(attacker, defender, attackerTile, defenderTile, distance = null) {

        // 检查移动力（火炮和轰炸机需要2点，其他单位需要1点）
        const requiredMovement = (attacker.type === 'ARTILLERY' || attacker.type === 'BOMBER') ? 2 : 1;
        if (attacker.movementLeft < requiredMovement) {
            return { success: false, message: `移动力不足，需要${requiredMovement}点移动力才能攻击` };
        }
        
        // 计算实际距离
        if (distance === null) {
            distance = Utils.hexDistance(
                attackerTile.q, attackerTile.r,
                defenderTile.q, defenderTile.r
            );
        }
        
        // 检查射程
        const attackRange = attacker.stats.range || 1;
        if (distance > attackRange) {
            return { success: false, message: '目标超出攻击射程' };
        }
        
        // 计算防守方的地形防御加成
        let defenderTerrainBonus = 0;
        if (defenderTile.isBase) {
            defenderTerrainBonus = 1.2; // 基地+120%
        } else if (defenderTile.terrain === 'mountain') {
            defenderTerrainBonus = 0.8; // 山地+80%
        } else if (defenderTile.terrain === 'forest') {
            defenderTerrainBonus = 0.3; // 方案B: 森林+30%防御
        } else if (defenderTile.isCity) {
            defenderTerrainBonus = 0.4; // 城市+40%
        }
        
        // 执行攻击（传入地形加成、攻击者tile、距离和目标tile用于范围伤害）
        const result = attacker.attack(defender, defenderTerrainBonus, attackerTile, distance, defenderTile);
        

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
