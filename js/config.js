// 游戏配置常量
const CONFIG = {
    // 画布设置
    CANVAS_WIDTH: 1400,
    CANVAS_HEIGHT: 800,
    
    // 六边形地图设置
    HEX_RADIUS: 37,
    HEX_WIDTH: 64, // √3 * radius
    HEX_HEIGHT: 74, // 2 * radius
    
    // 地图大小
    MAP_COLS: 20,
    MAP_ROWS: 12,
    
    // 颜色 - 战棋质感（纸张/电子墨水 + 战场指挥风格）
    COLORS: {
        // 地形：更低饱和度，纸张/印刷质感
        LAND: '#565E4C',
        LAND_DARK: '#3D4236',
        FOREST: '#3B4D33',
        FOREST_DARK: '#2E3F2A',
        MOUNTAIN: '#5C4E43',
        MOUNTAIN_DARK: '#474039',
        WATER: '#2B3E4D',
        WATER_SHALLOW: '#3D5569',
        WATER_DARK: '#1F3447',

        // 阵营色：提升对比度的红/蓝（玩家一为红，玩家二为蓝）
        PLAYER1: '#c0392b',
        PLAYER2: '#1f78d1',
        PLAYER3: '#6B7A4D',
        PLAYER1_DARK: '#8c2b2b',
        PLAYER2_DARK: '#155a8f',
        PLAYER3_DARK: '#53603E',
        PLAYER1_GLOW: 'rgba(192,57,43,0.35)',
        PLAYER2_GLOW: 'rgba(31,120,209,0.35)',

        // 城市 / 基地
        CITY_NEUTRAL: '#A8A082',
        CITY_CAPITAL: '#E6C15A',
        BASE_FIXED: '#454545',
        CITY_OWNED: '#DAD6CF',

        // 战略/战区叠加（半透明优先）
        FRONTLINE: 'rgba(255,255,255,0.15)',
        SUPPLY_LINE: '#E6C15A',
        FOG_OF_WAR: 'rgba(18,22,26,0.7)',

        // UI / 辅助色
        GRID: 'rgba(255,255,255,0.05)',
        TEXT_COMMAND: '#F2EFE9',
        SELECTED: '#E6C15A',
        HIGHLIGHT: '#E0B94F',
        DANGER: '#FF4444',

        // 兼容旧键（保留用于旧代码）
        NEUTRAL: '#6b7280',
        MOVE_HIGHLIGHT: '#3b82f6',
        ATTACK_HIGHLIGHT: '#ef4444'
    },

    // 视觉参数（便于调参）
    VISUALS: {
        // 领土边框亮化系数（比值越大越亮，0 = 不变）
        BORDER_BRIGHTEN_TERRITORY: 0.24,
        // 主权城市边框亮化系数（应略高于领土）
        BORDER_BRIGHTEN_CITY: 0.26,
        // 城市脉冲周期（毫秒）
        CITY_PULSE_PERIOD: 500,
        // 城市主边框与光环宽度（像素）
        CITY_BORDER_WIDTH: 6.0,
        CITY_GLOW_WIDTH: 14
    },
    
    // 地形类型
    TERRAIN: {
        LAND: 'land',
        WATER: 'water',
        MOUNTAIN: 'mountain',
        CITY: 'city',
        FOREST: 'forest'  // 森林地形
    },
    
    // 方案B: 地形攻击加成（特定单位在特定地形获得攻击加成）
    TERRAIN_ATTACK_BONUS: {
        'forest': {
            'INFANTRY': 0.3    // 步兵在森林+30%攻击（渗透优势）
        },
        'land': {
            'TANK': 0.2,        // 坦克在平原+20%攻击（机动优势）
            'HEAVY_TANK': 0.2   // 重型坦克在平原+20%攻击
        }
    },
    
    // 单位类型
    UNIT_TYPES: {
        INFANTRY: {
            name: '步兵',
            cost: 150,
            attack: 6,        // 从5提升到6
            defense: 4,       // P0优化: 从3提升到4，增强生存能力
            movement: 3,
            health: 11,       // 平衡调整: 从12降低到11
            passableTerrain: ['land', 'mountain', 'city', 'forest']  // 方案B: 添加森林
        },
        TANK: {
            name: '坦克',
            cost: 600,
            attack: 12,       // 从10提升到12
            defense: 9,       // 从8提升到9
            movement: 3,
            health: 16,       // 从15提升到16
            passableTerrain: ['land', 'mountain', 'city', 'forest']  // 方案B: 添加森林
        },
        HEAVY_TANK: {
            name: '重型坦克',
            cost: 900,
            attack: 15,       // 更强的攻击力
            defense: 11,      // 更强的防御力
            movement: 2,      // 移动力较低
            health: 20,       // 更高的生命值
            killRefund: true, // 击败目标返还1点行动力
            passableTerrain: ['land', 'mountain', 'city', 'forest']
        },
        ARTILLERY: {
            name: '火炮',
            cost: 500,
            attack: 14,       // 从12提升到14
            defense: 2,
            movement: 2,      // 从1提升到2
            health: 9,        // 平衡调整: 从8提升到9，提升容错率
            range: 2,         // 射程2格
            passableTerrain: ['land', 'mountain', 'city', 'forest']  // 方案B: 添加森林
        },
        FIGHTER: {
            name: '战斗机',
            cost: 800,
            attack: 16,       // 从15提升到16
            defense: 6,       // 从5提升到6
            movement: 5,
            health: 12,
            passableTerrain: ['land', 'water', 'mountain', 'city', 'forest']  // 方案B: 添加森林
        },
        BOMBER: {
            name: '轰炸机',
            cost: 1200,
            attack: 18,       // 高政击力
            defense: 4,       // 脆弱防御
            movement: 4,
            health: 14,
            range: 2,         // 射程2格
            areaAttack: true, // 范围攻击标识
            passableTerrain: ['land', 'water', 'mountain', 'city', 'forest']  // 方案B: 添加森林
        }
    },
    
    // 游戏设置
    STARTING_MONEY: 1000,
    
    // 经济收入
    INCOME: {
        BASE: 200,      // 基地收入
        CITY: 80,       // 普通城市收入
        // 地形随机收入范围（地图初始化时为每个地块生成固定值）
        TERRAIN: {
            land: [8, 15],      // 平原：8-15金
            forest: [5, 12],    // 森林：5-12金
            mountain: [3, 10],  // 山地：3-10金
            water: [0, 0]       // 水域：无收入
        }
    },

    // 兼容旧代码：CITIES 映射（若部分代码仍使用旧常量名）
    CITIES: {
        BASE_INCOME: 200,
        CITY_INCOME: 80,
        BASE_INDUSTRY: 0
    },
    
    // 维修恢复
    REPAIR: {
        BASE_RATE: 0.15,   // P1优化: 基地恢复15%生命值上限 (从20%下调)
        CITY_RATE: 0.1    // 城市恢复10%生命值上限
    },
    
    // 占领系统
    CAPTURE: {
        CITY_DURABILITY: 10,        // 城市耐久度
        BASE_DURABILITY: 20,        // 基地耐久度
        INFANTRY_CAPTURE_RATE: 5    // 步兵占领速度
    }
    ,
    // AI 可调参数
    AI: {
        // 认定为“我方领土内”的邻居占比阈值（6邻居中达到该比值即视为我方领土）
        ELIMINATION_TERRITORY_NEIGHBOR_RATIO: 0.66,
        // 我方包围敌军判定：相邻友军数 >= 此值
        ELIMINATION_SURROUND_FRIEND_UNITS: 4,
        // 在我方领土内消灭优先级加成
        ELIMINATION_TERRITORY_PRIORITY_BONUS: 400,
        // 被我方包围时的优先级加成
        ELIMINATION_SURROUND_PRIORITY_BONUS: 300
        ,
        // 火炮招募上限（强力AI使用此值防止过度招募）
        ARTILLERY_RECRUIT_LIMIT: 8
    }
};
