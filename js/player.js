// 玩家类
class Player {
    constructor(id, name, color) {
        this.id = id;
        this.name = name;
        this.color = color;
        this.money = CONFIG.STARTING_MONEY;
        this.units = [];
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
        
        cities.forEach(city => {
            if (city.isBase) {
                baseIncome += CONFIG.INCOME.BASE;
            } else {
                cityIncome += CONFIG.INCOME.CITY;
            }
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
        
        const income = baseIncome + cityIncome + terrainIncome;
        
        this.money += income;
        
        // 重置所有单位
        this.units.forEach(unit => unit.resetTurn());
        
        // 维修恢复：在己方城市和基地恢复HP
        this.repairUnits(map);
        
        // 返回详细收入信息
        return {
            total: income,
            bases: baseIncome,
            cities: cityIncome,
            terrain: terrainIncome,
            baseCount: cities.filter(c => c.isBase).length,
            cityCount: cities.filter(c => !c.isBase).length,
            terrainCount: controlledTiles.length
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
                    const healAmount = Math.ceil(unit.stats.health * repairRate);
                    unit.currentHealth = Math.min(unit.stats.health, unit.currentHealth + healAmount);
                }
            });
        });
    }
    
    // 招募单位
    recruitUnit(type, tile) {
        const unitType = CONFIG.UNIT_TYPES[type];
        // 检查格子是否已满
        if (tile.units.length >= 3) {
            return false;
        }
        if (this.money >= unitType.cost) {
            const unit = new Unit(type, this.id);
            tile.units.push(unit);
            this.units.push(unit);
            this.money -= unitType.cost;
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
}
