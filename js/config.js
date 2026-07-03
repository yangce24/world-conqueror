// 游戏配置常量
const CONFIG = {
    // 老兵与将领配置
    VETERANCY: {
        MAX_LEVEL: 3,
        XP_THRESHOLDS: [0, 30, 70, 120], // 升到1,2,3级所需经验
        ATTACK_BONUS: 0.2, // 每级+20% (以前是10%)
        DEFENSE_BONUS: 0.2 // 每级+20% (以前是10%)
    },
    GENERAL: {
        BASE_COST: 1200,     // 首次招募花费
        COST_MULTIPLIER: 1.35,// 阵亡后下次涨价系数
        STAT_MULTIPLIER: 1.5, // 将领基础面板增幅(生命/攻/防)
        REGEN_RATE: 0.18,     // 回合末回血比例(18%最大生命值)
        AURA_RANGE: 2,        // 将领光环作用格数
        AURA_BONUS: 0.15      // 光环内友方单位获得的攻防比例提升
    },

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
        // 地形：旧纸质感低饱和暖调
        LAND: '#D8C39A',
        LAND_DARK: '#B89E72',
        FOREST: '#6F8A4F',
        FOREST_DARK: '#4F6636',
        MOUNTAIN: '#8D8575',
        MOUNTAIN_DARK: '#666057',
        WATER: '#4E7390',
        WATER_SHALLOW: '#6F97B5',
        WATER_DARK: '#34546F',

        // 阵营色：更纯更辨识的红/蓝
        PLAYER1: '#B33A3A',
        PLAYER2: '#3A63B3',
        PLAYER3: '#3E7B4A',
        PLAYER1_DARK: '#6E2020',
        PLAYER2_DARK: '#1F345F',
        PLAYER3_DARK: '#214A2A',
        PLAYER1_GLOW: 'rgba(179,58,58,0.45)',
        PLAYER2_GLOW: 'rgba(58,99,179,0.45)',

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
        BORDER_BRIGHTEN_TERRITORY: 0.30,
        // 主权城市边框亮化系数（应略高于领土）
        BORDER_BRIGHTEN_CITY: 0.32,
        // 城市脉冲周期（毫秒）
        CITY_PULSE_PERIOD: 800,
        // 城市主边框与光环宽度（像素）
        CITY_BORDER_WIDTH: 2.5,
        CITY_GLOW_WIDTH: 5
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
            'INFANTRY': 0.3,    // 步兵在森林+30%攻击（渗透优势）
            'COMMANDO': 0.3     // 特种兵在森林+30%攻击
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
            name: '反坦克炮',
            cost: 500,
            attack: 13,       // 基础攻击略降，对装甲有破甲加成
            defense: 3,       // 比原火炮略高耐久
            movement: 2,
            health: 9,
            range: 2,
            bonusVs: { TANK: 0.6, HEAVY_TANK: 0.6, SUPPLY_TRUCK: 0.6 },  // 对坦克/重坦/补给车 +60% 伤害
            passableTerrain: ['land', 'mountain', 'city', 'forest']
        },
        LIGHT_ARTILLERY: {
            name: '轻型火炮',
            cost: 600,
            attack: 11,       // 较低基础攻击
            defense: 2,       // 脆弱
            movement: 3,      // 机动性强
            health: 8,
            range: 2,         // 射程2格
            shootAndScoot: true,  // 攻击后可再移动1格
            passableTerrain: ['land', 'mountain', 'city', 'forest']
        },
        HOWITZER: {
            name: '榴弹炮',
            cost: 800,
            attack: 15,       // 最强火炮，等同重坦攻击力
            defense: 2,       // 脆皮
            movement: 2,      // 重型牵引
            health: 8,        // 炮组成员少
            range: 3,         // 最大射程3格（最小射程2格）
            minRange: 2,      // 无法攻击邻格（距离1）
            howitzerSplash: true, // 攻击后对目标格周围6个邻格的敌军造成40%溅射伤害
            passableTerrain: ['land', 'mountain', 'city', 'forest']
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
        },
        COMMANDO: {
            name: '特种兵',
            cost: 400,
            attack: 8,        // 隐匿状态伤害翻倍后16，接近战斗机
            defense: 4,       // 隐匿状态80%减伤等效极高抗性
            movement: 4,      // 高机动渗透单位
            health: 9,
            passableTerrain: ['land', 'mountain', 'city', 'forest']
        },
        SUPPLY_TRUCK: {
            name: '补给车',
            cost: 750,
            attack: 4,        // 全单位最低攻击，纯支援单位
            defense: 13,      // 全单位最高防御（最"肉"单位）
            movement: 3,      // 与坦克一致，中型装甲车辆
            health: 25,       // 全单位最高血量
            passableTerrain: ['land', 'mountain', 'city', 'forest']
        },
        DESTROYER: {
            name: '驱逐舰',
            cost: 1000,
            attack: 18,
            defense: 12,
            movement: 2,
            health: 22,
            passableTerrain: ['water']
        },
        CRUISER: {
            name: '巡洋舰',
            cost: 1400,
            attack: 22,
            defense: 15,
            movement: 2,
            health: 28,
            passableTerrain: ['water']
        },
        BATTLESHIP: {
            name: '战列舰',
            cost: 2000,
            attack: 28,
            defense: 18,
            movement: 2,
            health: 36,
            range: 2,
            passableTerrain: ['water']
        },
        CARRIER: {
            name: '航空母舰',
            cost: 1700,
            attack: 20,
            defense: 13,
            movement: 2,
            health: 30,
            range: 3,
            passableTerrain: ['water']
        }
    },
    
    // 游戏设置
    STARTING_MONEY: 1000,
    
    // 经济收入
    CITY_TYPES: {
        NORMAL: 'normal',
        INDUSTRIAL: 'industrial',
        AIRPORT: 'airport',
        BASE: 'base',
        MISSILE: 'missile',
        SUPPLY: 'supply',
        METROPOLIS: 'metropolis',
        PORT: 'port'
    },
    
    CITY_CONFIG: {
        'normal': { income: 200, name: '普通城市', options: ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'SUPPLY_TRUCK'] },
        'industrial': { income: 90, name: '工业城市', options: ['INFANTRY', 'ARTILLERY', 'LIGHT_ARTILLERY', 'TANK', 'HEAVY_TANK', 'HOWITZER', 'SUPPLY_TRUCK'] },
        'airport': { income: 90, name: '机场', options: ['INFANTRY', 'ARTILLERY', 'LIGHT_ARTILLERY', 'FIGHTER', 'BOMBER', 'SUPPLY_TRUCK'] },
        'base': { income: 260, name: '基地', options: ['INFANTRY', 'COMMANDO', 'TANK', 'HEAVY_TANK', 'ARTILLERY', 'LIGHT_ARTILLERY', 'FIGHTER', 'BOMBER', 'HOWITZER', 'SUPPLY_TRUCK'] },
        'missile': { income: 50, name: '导弹基地', options: ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'SUPPLY_TRUCK'] },
            'supply': { income: 50, name: '补给站', options: ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'SUPPLY_TRUCK'] },
            'metropolis': { income: 500, name: '大都市', options: ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'SUPPLY_TRUCK'] },
        'port': { income: 150, name: '港口', options: ['INFANTRY', 'COMMANDO', 'ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER', 'DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER'] }
    },

    INCOME: {
        BASE: 260,      // 基地收入（与CITY_CONFIG.base保持一致）
        CITY: 200,      // 城市收入（与CITY_CONFIG.normal保持一致）
        // 地形随机收入范围（地图初始化时为每个地块生成固定值）
        TERRAIN: {
            land: [28, 56],     // 平原
            forest: [20, 40],   // 森林
            mountain: [14, 30], // 山地
            water: [0, 0]       // 水域：无收入
        }
    },

    // 士气系统
    MORALE: {
        MIN: -200,
        MAX: 200,
        DECAY_RATE: 3,          // 每回合向0方向自然恢复（基础值）
        DECAY_SCALE: 60,        // 正士气衰减阈值（降低：优势维持更需持续胜利）
        DECAY_SCALE_NEG: 40,    // 负士气衰减更快（劣势方更难靠消极恢复维持）
        TIERS: {
            INSPIRED:  { min: 150, max: 200, atk: 0.30, def: 0.20, income: 0.10, name: '激昂',  color: '#4ade80' },
            MOTIVATED: { min: 60,  max: 149, atk: 0.15, def: 0.10, income: 0,    name: '振奋',  color: '#a3e635' },
            NORMAL:    { min: -59, max: 59,  atk: 0,    def: 0,    income: 0,    name: '正常',  color: '#9ca3af' },
            SHAKEN:    { min: -149,max: -60, atk: -0.20,def: -0.15,income: 0,   name: '动摇',  color: '#f97316' },
            BROKEN:    { min: -200,max: -150,atk: -0.35,def: -0.30,income: -0.15,name: '崩溃',  color: '#ef4444' }
        },
        EVENTS: {
            // 击杀敌方单位 — 削至原值50%，夺城才是士气主轴
            KILL_INFANTRY: 1,
            KILL_TANK: 2,
            KILL_HEAVY_TANK: 3,
            KILL_ARTILLERY: 2,
            KILL_LIGHT_ARTILLERY: 2,
            KILL_FIGHTER: 3,
            KILL_BOMBER: 3,
            KILL_COMMANDO: 2,
            KILL_HOWITZER: 3,
            KILL_SUPPLY_TRUCK: 3,
            KILL_GENERAL: 6,
            KILL_DESTROYER: 4,
            KILL_CRUISER: 5,
            KILL_BATTLESHIP: 6,
            KILL_CARRIER: 5,
            // 损失己方单位 — 损失 > 击杀（使交换双方净亏），但绝对值已大幅压低
            LOSE_INFANTRY: -2,
            LOSE_TANK: -3,
            LOSE_HEAVY_TANK: -4,
            LOSE_ARTILLERY: -3,
            LOSE_LIGHT_ARTILLERY: -3,
            LOSE_FIGHTER: -4,
            LOSE_BOMBER: -4,
            LOSE_COMMANDO: -3,
            LOSE_HOWITZER: -4,
            LOSE_SUPPLY_TRUCK: -4,
            LOSE_GENERAL: -8,
            LOSE_DESTROYER: -5,
            LOSE_CRUISER: -6,
            LOSE_BATTLESHIP: -7,
            LOSE_CARRIER: -6,
            // 领土 — 士气核心驱动力（夺敌城 >> 占中立城）
            CAPTURE_NEUTRAL_CITY: 8,
            CAPTURE_ENEMY_CITY: 25,
            CAPTURE_BASE: 50,
            LOSE_CITY: -25,
            LOSE_BASE: -55,
            RECAPTURE_CITY: 15,
            // 被动/持续
            GENERAL_ALIVE_TURN: 1,
            TERRITORY_ADVANTAGE: 3,
            PASSIVE_TURN: -2,
            ENEMY_GENERAL_ALIVE: -3,
            KILL_STREAK_3: 4,
            SURVIVE_CRITICAL: 2,
            // 战略劣势 — 实力悬殊时的被动士气流失（大幅上调：劣势方持续流血的战略惩罚）
            STRATEGIC_DISADVANTAGE_MAJOR: -10,  // 综合实力 < 敌方30%（原 -4）
            STRATEGIC_DISADVANTAGE_MINOR: -5    // 综合实力 < 敌方50%（原 -2）
        },
        VENGEANCE_DURATION: 3,
        VENGEANCE_ATTACK_BONUS: 0.25,
        MOMENTUM_WINDOW: 2,
        MOMENTUM_THRESHOLD: 50,       // 动量触发阈值（提高：更难单靠一回合爆发触发）
        MOMENTUM_BONUS: 10,
        // 橡胶带机制：优势方士气增长慢衰减快，劣势方反之
        RUBBER_BAND: {
            ENABLED: true,
            ADV_RATIO: 1.2,          // 综合实力 > 敌方 × 此值 = 优势方
            DIS_RATIO: 0.8,          // 综合实力 < 敌方 × 此值 = 劣势方
            ADV_GAIN_MULT: 0.7,      // 优势方正士气倍率（增长慢）
            ADV_LOSS_MULT: 1.3,      // 优势方负士气倍率（衰减快）
            DIS_GAIN_MULT: 1.3,      // 劣势方正士气倍率（增长快）
            DIS_LOSS_MULT: 0.7       // 劣势方负士气倍率（衰减慢）
        }
    },

    // 主帅天赋系统
    TALENTS: {
        armor: {
            name: '装甲',
            icon: '🛡️',
            levels: [
                { effect: '坦克/重坦/补给车攻击 +15%', atkBonus: 0.15 },
                { effect: '坦克/重坦/补给车防御 +20%', defBonus: 0.20 },
                { effect: '坦克/重坦/补给车移动+1，无视地形（水域除外）', moveBonus: 1, ignoreTerrain: true }
            ],
            costs: [800, 1500, 2500],
            appliesTo: ['TANK', 'HEAVY_TANK', 'SUPPLY_TRUCK']
        },
        artillery: {
            name: '火炮',
            icon: '🎯',
            levels: [
                { effect: '反坦克炮对装甲伤害 60%→100%', bonusVsOverride: 1.0 },
                { effect: '火炮/轻火炮移动 +1', moveBonus: 1 },
                { effect: '火炮/轻火炮射程 +1', rangeBonus: 1 }
            ],
            costs: [800, 1500, 2500],
            appliesTo: ['ARTILLERY', 'LIGHT_ARTILLERY', 'HOWITZER']
        },
        infantry: {
            name: '步兵',
            icon: '🪖',
            levels: [
                { effect: '步兵在己方领土防御 +30%', territoryDefBonus: 0.30 },
                { effect: '森林/山地攻击额外 +25%', forestMountainAtk: 0.25 },
                { effect: '步兵费用 150→100，占领速度 ×2', costReduction: 50, captureSpeedX2: true }
            ],
            costs: [700, 1200, 2000],
            appliesTo: ['INFANTRY', 'COMMANDO']
        },
        aviation: {
            name: '航空',
            icon: '✈️',
            levels: [
                { effect: '战斗机攻击 +20%', atkBonus: 0.20 },
                { effect: '轰炸机溅射伤害 35%→55%', splashRate: 0.55 },
                { effect: '空军受地面伤害 -50%，移动 +1', moveBonus: 1, groundDamageReduction: 0.5 }
            ],
            costs: [800, 1500, 2500],
            appliesTo: ['FIGHTER', 'BOMBER']
        },
        economy: {
            name: '经济',
            icon: '💰',
            levels: [
                { effect: '所有单位招募费用 -10%', recruitDiscount: 0.10 },
                { effect: '所有城市收入 +10%', incomeBonus: 0.10 },
                { effect: '击杀敌方单位立即获得其费用 20% 金币', killRefund: 0.20 }
            ],
            costs: [1000, 1600, 2400],
            appliesTo: null // global
        },
        speech: {
            name: '演说',
            icon: '🎤',
            levels: [
                { effect: '击杀获得士气 +30%', moraleKillBonus: 0.30 },
                { effect: '敌方士气负面变化 +30%', enemyMoraleAmp: 0.30 },
                { effect: '士气永不低于 -60，负面士气变化减半', moraleFloor: -60, negMoraleChangeHalved: true }
            ],
            costs: [700, 1400, 2400],
            appliesTo: null // global
        },
        navy: {
            name: '海军',
            icon: '⚓',
            levels: [
                { effect: '解锁运输船能力，海军攻击 +15%', unlockTransport: true, atkBonus: 0.15 },
                { effect: '海军防御 +20%', defBonus: 0.20 },
                { effect: '海军免疫补给线负面效果', navSupplyImmune: true }
            ],
            costs: [800, 1500, 2500],
            appliesTo: ['DESTROYER', 'CRUISER', 'BATTLESHIP', 'CARRIER']
        }
    },

    // 兼容旧代码：CITIES 映射
    CITIES: {
        BASE_INCOME: 260,
        CITY_INCOME: 200,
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
        STRATEGIC_CENTER_DURABILITY: 15, // 战略中心（导弹/补给）耐久度
        INFANTRY_CAPTURE_RATE: 5    // 步兵占领速度
    },
    // 战略设施效果（固定数值）
    STRATEGIC_CENTER: {
        MISSILE_DAMAGE: 2,      // 导弹基地：每回合对每个敌方单位造成固定伤害
        SUPPLY_HEAL: 4,          // 补给中心：每回合对每个己方单位回复固定血量
        SUPPLY_TRUCK_HEAL: 6    // 补给车：每回合对范围内每个己方单位回复固定血量
    },
    // 补给系统：远离己方城市时作战能力衰减
    SUPPLY: {
        FULL_RANGE: 3,          // 补给充足的最大距离（格）
        LOW_RANGE: 5,           // 补给紧张的最大距离（超过即断绝）
        TIERS: {
            SUPPLIED:  { atkMod: 0,     defMod: 0,     hpDecay: 0 },
            STRETCHED: { atkMod: -0.15, defMod: -0.10, hpDecay: 0 },
            CUT_OFF:   { atkMod: -0.30, defMod: -0.25, hpDecay: 2 }
        }
    }
    ,
    // 随机天气系统：每回合有概率切换，全局影响双方
    WEATHER: {
        MIN_DURATION: 1,           // 最短持续回合
        MAX_DURATION: 3,           // 最长持续回合
        TYPES: {
            clear: { atkMod: 0,     defMod: 0,    groundMoveMod: 0,  airMoveMod: 0,   rangeCap: 0,  weight: 60, name: '晴空', icon: '☀️' },
            rain:  { atkMod: -0.10, defMod: 0,    groundMoveMod: -1, airMoveMod: 0,   rangeCap: 0,  weight: 18, name: '降雨', icon: '🌧️' },
            storm: { atkMod: -0.20, defMod: 0.10, groundMoveMod: -1, airMoveMod: -99, rangeCap: 0,  weight: 9,  name: '雷暴', icon: '⛈️' },
            fog:   { atkMod: -0.15, defMod: 0.05, groundMoveMod: 0,  airMoveMod: -1,  rangeCap: 1,  weight: 9,  name: '浓雾', icon: '🌫️' }
        }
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
        ARTILLERY_RECRUIT_LIMIT: 6,
        LIGHT_ARTILLERY_RECRUIT_LIMIT: 4
    },
    // AdvancedAI 人格系统 — 双方走不同的天赋/招募路径
    AI_PERSONALITIES: {
        ARMOR_RUSH: {
            name: '装甲闪电战',
            desc: '优先装甲天赋，大量坦克/重坦冲锋；特种兵配合装甲集群渗透突袭',
            talentPriority: ['armor', 'economy', 'artillery', 'speech', 'aviation', 'infantry', 'navy'],
            recruitBias: { TANK: 1.5, HEAVY_TANK: 1.5, INFANTRY: 0.7, ARTILLERY: 0.8, FIGHTER: 0.7, COMMANDO: 1.0, HOWITZER: 1.2, SUPPLY_TRUCK: 0.9, DESTROYER: 0.7, CRUISER: 0.5, BATTLESHIP: 0.6, CARRIER: 0.5 },
            saveRatio: 0.6,       // 花60%的钱，40%留着升级天赋
            earlyUpgrades: true,   // 早期就积极升级
            // 世界态度：激进好战，几乎不在意国际声望（0=完全不在乎，1=极度重视）
            worldEventBias: 0.25,
            // 特种兵使用权重（1.0=默认，>1.0加倍重视）
            commandoWeight: 1.2
        },
        AIR_BLITZ: {
            name: '空袭主导',
            desc: '优先航空天赋，轰炸机+战斗机压制；特种兵作为敌后侦察和机场渗透',
            talentPriority: ['aviation', 'economy', 'speech', 'armor', 'artillery', 'infantry', 'navy'],
            recruitBias: { FIGHTER: 1.8, BOMBER: 1.8, INFANTRY: 0.8, TANK: 0.7, HEAVY_TANK: 0.6, COMMANDO: 0.85, HOWITZER: 0.9, SUPPLY_TRUCK: 0.7, DESTROYER: 0.8, CRUISER: 0.7, BATTLESHIP: 0.7, CARRIER: 1.6 },
            saveRatio: 0.55,
            earlyUpgrades: false,  // 中期再发力
            worldEventBias: 0.30, // 略激进，偏好战术优势
            commandoWeight: 0.8
        },
        INFANTRY_TIDE: {
            name: '人海战术',
            desc: '优先步兵+演说天赋，特种兵为核心精锐突击力量，人海掩护隐匿渗透',
            talentPriority: ['infantry', 'speech', 'economy', 'armor', 'artillery', 'aviation', 'navy'],
            recruitBias: { INFANTRY: 1.8, COMMANDO: 2.0, ARTILLERY: 1.1, TANK: 0.8, HEAVY_TANK: 0.6, BOMBER: 0.5, HOWITZER: 1.0, SUPPLY_TRUCK: 0.6, DESTROYER: 0.5, CRUISER: 0.4, BATTLESHIP: 0.4, CARRIER: 0.4 },
            saveRatio: 0.7,
            earlyUpgrades: true,
            worldEventBias: 0.55, // 中等，偏好宣传/人道主义姿态赢取支持
            commandoWeight: 1.8
        },
        ARTILLERY_FOCUS: {
            name: '火力覆盖',
            desc: '优先火炮天赋，远程炮火压制；特种兵作为炮火引导员，标记高价值目标',
            talentPriority: ['artillery', 'economy', 'armor', 'speech', 'infantry', 'aviation', 'navy'],
            recruitBias: { ARTILLERY: 2.0, LIGHT_ARTILLERY: 1.8, INFANTRY: 0.9, COMMANDO: 1.1, BOMBER: 0.5, FIGHTER: 0.6, HOWITZER: 1.6, SUPPLY_TRUCK: 0.85, DESTROYER: 0.7, CRUISER: 0.6, BATTLESHIP: 1.0, CARRIER: 0.6 },
            saveRatio: 0.55,
            earlyUpgrades: false,
            worldEventBias: 0.40, // 中等偏低，务实主义，不主动惹事
            commandoWeight: 1.0
        },
        ECONOMY_EMPIRE: {
            name: '经济帝国',
            desc: '经济优先，后期全面碾压；特种兵用于国际行动中维持威慑，同时维护声望',
            talentPriority: ['economy', 'armor', 'infantry', 'artillery', 'speech', 'aviation', 'navy'],
            recruitBias: { INFANTRY: 1.2, TANK: 1.0, HEAVY_TANK: 1.0, ARTILLERY: 1.0, FIGHTER: 1.0, BOMBER: 1.0, COMMANDO: 1.15, HOWITZER: 1.0, SUPPLY_TRUCK: 1.0, DESTROYER: 0.9, CRUISER: 0.9, BATTLESHIP: 0.9, CARRIER: 0.9 },
            saveRatio: 0.5,
            earlyUpgrades: true,   // 早期投资经济，后期暴兵
            worldEventBias: 0.80, // 高度重视国际合法性，偏好合作路线
            commandoWeight: 1.1
        },
        COMMANDO_OPS: {
            name: '特种作战',
            desc: '特种兵为核心，隐匿渗透暗杀斩首奇袭占城；全兵种最隐蔽但单点破坏力最强',
            talentPriority: ['infantry', 'speech', 'economy', 'artillery', 'armor', 'aviation', 'navy'],
            recruitBias: { COMMANDO: 2.5, INFANTRY: 0.7, LIGHT_ARTILLERY: 1.0, ARTILLERY: 0.6, TANK: 0.4, HEAVY_TANK: 0.3, FIGHTER: 0.5, BOMBER: 0.4, HOWITZER: 0.5, SUPPLY_TRUCK: 0.4, DESTROYER: 0.4, CRUISER: 0.3, BATTLESHIP: 0.3, CARRIER: 0.3 },
            saveRatio: 0.45,       // 激进招募，少量储蓄
            earlyUpgrades: true,   // 步兵天赋对特种兵增益最大，尽早升满
            worldEventBias: 0.20,  // 秘密行动不关心国际声望
            commandoWeight: 2.5
        },
        DIPLOMAT: {
            name: '外交制胜',
            desc: '以国际支持度为核心资源，外交斡旋换取声望与黄金；避免正面冲突，软实力压制',
            talentPriority: ['economy', 'speech', 'infantry', 'armor', 'artillery', 'aviation', 'navy'],
            recruitBias: { INFANTRY: 1.0, TANK: 0.8, HEAVY_TANK: 0.6, ARTILLERY: 0.9, FIGHTER: 0.7, BOMBER: 0.5, COMMANDO: 0.6, HOWITZER: 0.7, SUPPLY_TRUCK: 0.7, DESTROYER: 0.6, CRUISER: 0.5, BATTLESHIP: 0.4, CARRIER: 0.5 },
            saveRatio: 0.75,       // 高额储蓄应对世界事件消耗
            earlyUpgrades: true,   // 早期投资经济+演说
            worldEventBias: 0.95,  // 极度重视国际合法性，近乎绝对合作
            commandoWeight: 0.6    // 外交官不搞暗杀那一套
        },
        GUERRILLA: {
            name: '游击战术',
            desc: '依托复杂地形展开非对称作战，轻炮+特种兵+步兵混编；穷则战术穿插，达则火力覆盖',
            talentPriority: ['infantry', 'artillery', 'speech', 'economy', 'armor', 'aviation', 'navy'],
            recruitBias: { COMMANDO: 1.8, INFANTRY: 1.5, LIGHT_ARTILLERY: 1.8, ARTILLERY: 0.7, TANK: 0.5, HEAVY_TANK: 0.3, BOMBER: 0.4, FIGHTER: 0.5, HOWITZER: 1.2, SUPPLY_TRUCK: 0.5, DESTROYER: 0.5, CRUISER: 0.4, BATTLESHIP: 0.4, CARRIER: 0.3 },
            saveRatio: 0.50,       // 廉价单位为主，自由花钱
            earlyUpgrades: true,   // 步兵+炮兵天赋对混编单位增益大
            worldEventBias: 0.35,  // 游击战不受国际法约束
            commandoWeight: 2.0
        },
        ELITE: {
            name: '精兵路线',
            desc: '质量胜于数量，优先天赋与将军；少量但高度强化的精锐单位，以少胜多',
            talentPriority: ['armor', 'aviation', 'artillery', 'economy', 'infantry', 'speech', 'navy'],
            recruitBias: { HEAVY_TANK: 1.3, FIGHTER: 1.3, BOMBER: 1.3, ARTILLERY: 1.1, TANK: 1.0, INFANTRY: 0.8, COMMANDO: 1.2, HOWITZER: 1.2, SUPPLY_TRUCK: 1.0, DESTROYER: 1.0, CRUISER: 0.9, BATTLESHIP: 1.2, CARRIER: 1.0 },
            saveRatio: 0.80,       // 极高储蓄，升级天赋优先于爆兵
            earlyUpgrades: true,   // 核心特质：天赋先行
            worldEventBias: 0.50,  // 务实主义，不主动惹事也不示弱
            commandoWeight: 1.3
        },
        SIEGE: {
            name: '围城攻坚',
            desc: '炮兵群为核心，步步为营推进；重炮压制后步兵占领，稳扎稳打不冒进',
            talentPriority: ['artillery', 'infantry', 'armor', 'economy', 'speech', 'aviation', 'navy'],
            recruitBias: { ARTILLERY: 2.2, LIGHT_ARTILLERY: 1.5, INFANTRY: 1.5, TANK: 0.7, HEAVY_TANK: 0.5, FIGHTER: 0.4, BOMBER: 0.4, COMMANDO: 0.9, HOWITZER: 2.0, SUPPLY_TRUCK: 0.7, DESTROYER: 0.6, CRUISER: 0.5, BATTLESHIP: 0.8, CARRIER: 0.5 },
            saveRatio: 0.60,       // 炮兵贵，适度储蓄
            earlyUpgrades: false,  // 先凑足炮兵群再升级天赋
            worldEventBias: 0.45,  // 务实守法，攻城合法合规
            commandoWeight: 0.9
        }
    },
    // 战争债券贷款系统
    LOAN: {
        MAX_PER_GAME: 1,          // 每方每局最多借款次数
        REPAY_PERIOD: 5,          // 还款周期（回合）
        STEP: 1000,               // 金额步进
        // 借款后士气改为60，之后5回合每回合衰减12（同步还款期）
        MORALE_BOOST: 60,         // 借款后士气设置值
        MORALE_DECAY_PER_TURN: 12,// 还款期内每回合士气衰减
        // 基于收入差距的等级（敌收入 - 我收入，升序排列）
        TIERS: [
            { gapMax: 0,       maxLoan: 8000,  interest: 0.22, name: '优势方' },
            { gapMax: 1000,    maxLoan: 18000, interest: 0.15, name: '微弱劣势' },
            { gapMax: 2500,    maxLoan: 25000, interest: 0.12, name: '轻度劣势' },
            { gapMax: 5000,    maxLoan: 40000, interest: 0.09, name: '中度劣势' },
            { gapMax: 8000,    maxLoan: 55000, interest: 0.06, name: '重度劣势' },
            { gapMax: Infinity, maxLoan: 80000, interest: 0.03, name: '崩溃劣势' }
        ],
        // 经济天赋利率减免（累加，不能使利率低于0）
        TALENT_INTEREST_DISCOUNT: [0, 0.05, 0.10, 0]  // index=天赋等级，Lv3特殊判断免息
    },

    // 海战模式地图生成平衡
    NAVAL_BALANCE: {
        MAIN_ISLAND_RADIUS: [5, 7],       // 主岛半径范围（NW红方 / SE蓝方）
        MAIN_ISLAND_CITIES: [3, 5],       // 主岛城市数范围（含基地1个）
        MID_ISLAND_RADIUS: [2, 4],        // 中型岛半径范围
        MID_ISLAND_COUNT: [5, 8],         // 中型岛数量范围（Poisson-disc分布）
        MID_ISLAND_CITIES: [1, 3],        // 中型岛城市数范围
        MID_PORT_CHANCE: 0.5,             // 中型岛出现港口概率
        SMALL_ISLAND_RADIUS: [1, 2],      // 小型岛/环礁半径范围
        SMALL_ISLAND_COUNT: [4, 8],       // 小型岛数量范围
        ISLAND_GAP: 2,                    // 岛屿间最小水域间隔（格）
        FOREST_RATE: 0.12,                // 岛屿上森林占比
        INCOME_MULTIPLIER: 1              // 经济系数：设为1避免放大随机开局经济差
    },
    // 海战模式地图大小
    NAVAL_MAP_COLS: 36,
    NAVAL_MAP_ROWS: 24,
    // 地图生成经济平衡 —— 缩小双方自然扩张区的收入差距
    BALANCE: {
        THRESHOLD: 400,             // 双方半场收入潜力差值阈值（超过此值触发调整）
        MIN_INDUSTRIAL: 2,          // 每方最少保留工业城市数（保证能造坦克）
        MIN_AIRPORT: 2,             // 每方最少保留机场数（保证能造飞机）
        MIN_NORMAL: 3,              // 每方最少保留普通城市数（强势方降级时也需保留）
        CITY_UPGRADE: true,         // 弱势方：工业城市/机场 → 普通城市 (+110金)
        CITY_DOWNGRADE: true,       // 强势方：普通城市 → 工业/机场 (-110金)
        TERRAIN_NORMALIZE: true     // 弱势方：地形收入不足时提升至上限
    },

    // 后手补偿控制 —— 红方先手，蓝方后手，可调补偿强度
    COMPENSATION: {
        EXTRA_CITIES: 0,              // 蓝方额外城市数（0=关闭，原为 1-3 个随机）
        RANGE_MIN: 2,                 // 补偿城市距基地最小距离
        RANGE_MAX: 4,                 // 补偿城市距基地最大距离
        TERRAIN_OPTIMIZE: true        // 是否优化蓝方基地周围地形
    },

    // 区域结构 —— 基地安全区 / 中央争夺区 收入分层
    ZONE: {
        ENABLED: true,
        SAFE_RADIUS: 4,              // 距基地 ≤ 此值为安全区
        CONTESTED_MARGIN: 4,         // |d0-d1| ≤ 此值为中央争夺区
        CONTESTED_INCOME_MIN: 0.20,  // 争夺区收入占全图下限
        CONTESTED_INCOME_MAX: 0.45,  // 争夺区收入占全图上限
        MIN_CITY_DISTANCE: 2         // 新建城市与已有城市最小间距
    },

    // ==================== 国际声望系统 ====================
    // 国际合法性（World Support）：范围 -100 ~ +100，双方独立
    // 世界偏好克制/防御/人道，厌恶侵略/空袭/扩军
    // 最大价值：给逆风方一个"非军事翻盘轴"
    INTERNATIONAL_SUPPORT: {
        MIN: -100,
        MAX: 100,
        // 援助 = 基线 + 差值奖励
        //   基线 = max(0, 我方声望) × BASE_RATE    (正声望稳定收益)
        //   差值 = max(0, 我方声望 - 敌方声望) × COEFFICIENT  (领先对方时的额外收益)
        AID_COEFFICIENT: 8,            // 差值系数（声望领先1点=8金/回合）
        AID_BASE_RATE: 2,              // 基线系数（正声望1点=2金/回合，负声望=0）
        MAX_AID_PER_TURN: 2500,        // 每回合援助上限
        // 支持度自然回归（向0靠拢，模拟国际舆论时效性）
        DECAY_RATE: 1,                 // 每回合衰减点数
        DECAY_THRESHOLD: 50,           // |支持度| > 此值才衰减
        // 影响战力的声望阈值（极低/极高时影响单位士气）
        SUPPORT_COMBAT_EFFECT: true,   // 声望极端时是否影响战斗力
        SUPPORT_ATK_THRESHOLD: 60,     // 声望 ≥ 60 → 进攻 +5%
        SUPPORT_ATK_BONUS: 0.05,
        SUPPORT_DEF_THRESHOLD: 60,
        SUPPORT_DEF_BONUS: 0.05,
        ISOLATED_ATK_THRESHOLD: -60,   // 声望 ≤ -60 → 进攻 -8%
        ISOLATED_ATK_PENALTY: -0.08,
        ISOLATED_DEF_THRESHOLD: -60,
        ISOLATED_DEF_PENALTY: -0.08
    },

    // ==================== 随机国际事件系统 ====================
    RANDOM_EVENTS: {
        CHANCE: 0.25,                  // 每回合触发概率（保留兼容）
        COOLDOWN_MIN: 3,               // 事件间隔最少回合数（保留兼容）
        START_TURN: 3,                 // 首次触发回合（给玩家建立基础局势的时间）
        // 双边事件：高频，制造支持度差距
        BILATERAL_CHANCE: 0.35,        // 双边事件每回合触发概率
        BILATERAL_COOLDOWN: 2,         // 双边事件冷却回合
        // 单边事件：概率 = 基础 + 声望差距系数 + 实力失衡系数
        // 制裁 → 优势方 & 声望低的一方；援助 → 劣势方 & 声望高的一方
        UNILATERAL_BASE_CHANCE: 0.12,  // 单边事件基础概率（双方势均力敌时也有12%触发率）
        UNILATERAL_GAP_FACTOR: 0.005,  // 支持度差距系数（差距100→+50%概率）
        UNILATERAL_POWER_FACTOR: 0.18, // 综合实力失衡系数（实力比差值1.0→+18%概率）
        UNILATERAL_MAX_CHANCE: 0.75,   // 单边事件概率上限
        UNILATERAL_COOLDOWN: 2,        // 单边事件冷却回合

        // 事件池
        // 援助公式：援助 = 基线(max(0,声望)×2) + 差值(max(0,我方-敌方)×8)
        // 士气档位：激昂150-200 / 振奋60-149 / 正常-59~59 / 动摇-149~-60 / 崩溃-200~-150
        // 士气变化设计目标：一次"坏"选项净差50+可跨越半个档位，让抉择有分量
        POOL: [
            // === 双边博弈事件 ===
            {
                id: 'disarmament',
                title: '国际裁军会议',
                category: 'political',
                desc: '国际社会施压裁军。接受=本回合收入归零换取道义制高点，\n拒绝=全民战意激昂——但一人背叛时另一人将获极大回报。',
                options: [
                    { key: 'accept', label: '接受裁军', desc: '本回合收入归零，声望+12，士气+10 (和平红利)', effects: { support: 12, morale: 10, incomeZero: true } },
                    { key: 'reject', label: '拒绝裁军', desc: '声望-14，士气+28 (全民抵抗外压)', effects: { support: -14, morale: 28 } }
                ],
                combos: {
                    'both_accept':  { support: 8, morale: 10, desc: '双方共建和平，国际赞誉，全民鼓舞' },
                    'both_reject':  { support: -10, morale: -12, desc: '军备竞赛失控——双方招募费+20%持续3回合', unitCostMod: 0.20, costModTurns: 3 },
                    'accept_reject': { desc: '世界严厉谴责拒绝方！接受方获巨量国际支持', rejectPenalty: { support: -28, morale: -18, goldMod: -600 } },
                    'reject_accept': { desc: '世界严厉谴责拒绝方！接受方获巨量国际支持', rejectPenalty: { support: -28, morale: -18, goldMod: -600 } }
                },
                // 接受方获道义制高点加成
                acceptWhileOtherRejects: { support: 18, morale: 15, desc: '道义制高点：全世界的支持涌向正义一方' },
                rejectWhileOtherAccepts: -28
            },
            {
                id: 'financial_summit',
                title: '国际金融峰会',
                category: 'economic',
                desc: '全球经济动荡。稳定需缴准备金+紧缩痛苦，\n超发可立刻获巨款+短期繁荣——但小心清算。',
                options: [
                    { key: 'stabilize', label: '稳定货币', desc: '-350金准备金，士气-10 (紧缩痛苦)', effects: { support: 12, morale: -10, goldMod: -350 } },
                    { key: 'print', label: '超发货币', desc: '+1000金立刻到账，士气+18 (虚假繁荣)，35%概率被清算→-25声望', effects: { support: -16, morale: 18, goldMod: 1000, risk: { chance: 0.35, support: -25 } } }
                ],
                combos: {
                    'both_stabilize': { support: 6, morale: 6, desc: '全球金融市场趋于稳定，民心安定' },
                    'both_print':     { support: -12, morale: -15, desc: '全球通胀！双方招募费+25%持续3回合', unitCostMod: 0.25, costModTurns: 3 },
                    'stabilize_print': { desc: '超发方破坏经济稳定' },
                    'print_stabilize': { desc: '超发方破坏经济稳定' }
                }
            },
            {
                id: 'humanitarian',
                title: '人道主义救援倡议',
                category: 'diplomatic',
                desc: '红十字会要求开放人道走廊。签署需巨捐+军人反感，\n拒绝可全力投入军备+全民同仇敌忾。',
                options: [
                    { key: 'sign', label: '签署协议', desc: '-400金捐款，治愈+10%×3回合，士气-18 (军人怒)', effects: { support: 15, morale: -18, goldMod: -400, healRate: 0.10, healTurns: 3 } },
                    { key: 'refuse', label: '拒绝签署', desc: '+600金军费，士气+28 (全民同仇敌忾)', effects: { support: -15, morale: 28, goldMod: 600 } }
                ],
                combos: {
                    'both_sign':   { support: 8, morale: 10, desc: '人道典范，国民自豪' },
                    'both_refuse': { support: -8, morale: -12, desc: '人道灾难，国际孤立致全民压抑' },
                    'sign_refuse': { desc: '拒绝方被国际社会严厉谴责' },
                    'refuse_sign': { desc: '拒绝方被国际社会严厉谴责' }
                }
            },
            {
                id: 'propaganda',
                title: '国际宣传攻势',
                category: 'political',
                desc: '世界舆论战场白热化。和平路线获国际好感，\n武力展示点燃全民族战意——代价是被孤立。',
                options: [
                    { key: 'peace',  label: '宣扬和平', desc: '声望+12，士气-10 (鸽派压力)', effects: { support: 12, morale: -10 } },
                    { key: 'justice',label: '强调正义', desc: '稳健路线：声望+8，士气+3，-150金宣传费', effects: { support: 8, morale: 3, goldMod: -150 } },
                    { key: 'might',  label: '展示武力', desc: '士气+45 + 敌方士气-20，声望-15', effects: { support: -15, morale: 45, enemyMorale: -20 } }
                ],
                combos: {
                    'both_peace':   { support: 4, desc: '和平氛围浓厚' },
                    'both_might':   { support: -10, morale: -15, desc: '战争恐慌席卷双方，民心惶惶' },
                    'both_justice': { support: 3, desc: '双方合法主张获部分认可' }
                }
            },

            // === 条件触发事件 ===
            {
                id: 'war_crime_investigation',
                title: '战争罪调查',
                category: 'political',
                type: 'conditional',
                desc: '国际法院调查军事行动。承认需赔偿+举国蒙羞，\n否认是豪赌——坐实则军民士气崩溃。',
                trigger: function(player, game) {
                    return player.unitsKilledThisTurn >= 2;
                },
                options: [
                    { key: 'admit', label: '承认过失', desc: '声望+12，士气-35 (国耻)，-400金赔偿', effects: { support: 12, morale: -35, goldMod: -400 } },
                    { key: 'deny',  label: '否认指控', desc: '士气+18 (团结对外)，50%坐实→-30声望 + 士气-28', effects: { support: -5, morale: 18, risk: { chance: 0.5, support: -30, morale: -28 } } }
                ]
            },
            {
                id: 'refugee_crisis',
                title: '难民危机',
                category: 'diplomatic',
                type: 'conditional',
                desc: '战区平民涌入边境。接纳耗费资源+引发排外，\n拒绝可集中军费+鼓动民族主义。',
                trigger: function(player, game) {
                    const prev = game.warHistory.length > 1 ? game.warHistory[game.warHistory.length - 1] : null;
                    if (!prev) return false;
                    const sideData = player.id === 0 ? prev.red : prev.blue;
                    const prevPrev = game.warHistory.length > 2 ? game.warHistory[game.warHistory.length - 2] : null;
                    const sidePrev = prevPrev ? (player.id === 0 ? prevPrev.red : prevPrev.blue) : null;
                    const lostCity = sidePrev && sideData && sideData.cityCount < sidePrev.cityCount;
                    return !!lostCity;
                },
                options: [
                    { key: 'accept', label: '接纳难民', desc: '声望+15，-350金，士气-15 (排外情绪)', effects: { support: 15, morale: -15, goldMod: -350 } },
                    { key: 'refuse', label: '拒绝接纳', desc: '声望-12，+400金，士气+22 (本土优先)', effects: { support: -12, morale: 22, goldMod: 400 } }
                ]
            },
            {
                id: 'secret_expansion',
                title: '秘密扩军曝光',
                category: 'military',
                type: 'conditional',
                desc: '情报机构曝光你大规模征兵。承认虽痛但可控，\n否认是豪赌——被实锤后果翻倍。',
                trigger: function(player, game) {
                    return (player._recentRecruitCount || 0) >= 3;
                },
                options: [
                    { key: 'admit', label: '承认扩军', desc: '声望-18，士气-12 (被迫示弱)', effects: { support: -18, morale: -12 } },
                    { key: 'deny',  label: '否认掩盖', desc: '士气+10 (强硬姿态)，40%被实锤→-30声望+损失1单位', effects: { support: -5, morale: 10, risk: { chance: 0.4, support: -30, unitLoss: 1 } } }
                ]
            },
            {
                id: 'tech_cooperation',
                title: '科技合作倡议',
                category: 'economic',
                type: 'conditional',
                targetBias: null,
                desc: '国际机构邀请技术共享。合作让对手受益但获声望，\n封锁可保优势但引发科技冷战。',
                trigger: function(player, game) { return game.turnNumber >= 8; },
                options: [
                    { key: 'share', label: '开放合作', desc: '声望+15，士气+10 (科技自豪)，对手天赋-20%费', effects: { support: 15, morale: 10, enemyTalentDiscount: 0.20 } },
                    { key: 'hoard', label: '技术封锁', desc: '声望+5，士气-8 (孤立主义)，+350金专利费', effects: { support: 5, morale: -8, goldMod: 350 } }
                ],
                combos: {
                    'both_hoard': { support: -8, morale: -10, desc: '科技冷战，双方士气受挫' },
                    'both_share': { support: 8, morale: 15, desc: '科技合作典范，全民振奋' },
                    'share_hoard': { desc: '封锁方拒绝合作' },
                    'hoard_share': { desc: '封锁方拒绝合作' }
                }
            },

            // === 制裁类事件（单方，优势方触发概率更高，效果极强）===
            {
                id: 'oil_embargo',
                title: '石油禁运',
                category: 'economic',
                type: 'sanction',
                targetBias: 'winner',
                desc: '你的军事扩张引发全球能源制裁。\n各国联合切断石油供应链……',
                options: [
                    { key: 'comply', label: '接受禁运', desc: '声望+15，-2000金，所有地面单位-1移动持续2回合', effects: { support: 15, goldMod: -2000, moveDebuff: 1, moveDebuffTurns: 2 } },
                    { key: 'defy', label: '强行突破', desc: '声望-30，士气+20 (民族主义)，敌获同情+20声望', effects: { support: -30, morale: 20, enemySupport: 20 } }
                ]
            },
            {
                id: 'war_reparations',
                title: '战争赔款决议',
                category: 'political',
                type: 'sanction',
                targetBias: 'winner',
                desc: '国际法院裁定你需支付巨额赔偿。缴款=财富转移，拒绝=外交灾难。',
                options: [
                    { key: 'pay', label: '缴纳赔款', desc: '声望+25，-2000金赔偿金 (1000转移给敌方)', effects: { support: 25, goldMod: -2000, enemyGold: 1000 } },
                    { key: 'refuse', label: '拒绝支付', desc: '声望-35，士气+25 (民族主义反弹)，敌士-15', effects: { support: -35, morale: 25, enemyMorale: -15 } }
                ]
            },
            {
                id: 'arms_embargo',
                title: '国际武器禁运',
                category: 'military',
                type: 'sanction',
                targetBias: 'winner',
                desc: '你的军事优势引发武器禁运决议。\n接受=3回合不可招募重装单位，拒绝=声望崩塌+敌方获坦克。',
                options: [
                    { key: 'accept', label: '接受禁运', desc: '声望+16，3回合内不可招募坦克/重坦/轰炸机', effects: { support: 16, recruitBlock: ['TANK','HEAVY_TANK','BOMBER'], recruitBlockTurns: 3 } },
                    { key: 'defy', label: '拒绝禁运', desc: '声望-32，士气+16，敌方免费获1辆坦克', effects: { support: -32, morale: 16, enemyFreeUnit: 'TANK' } }
                ]
            },
            {
                id: 'war_reparations',
                title: '战争赔款决议',
                category: 'political',
                type: 'sanction',
                targetBias: 'winner',
                desc: '国际法院裁定你需对被破坏地区支付巨额赔偿。\n缴款=巨额财产转移给弱势方，拒绝=外交灾难。',
                options: [
                    { key: 'pay', label: '缴纳赔款', desc: '声望+18，-1500金赔偿金 (转移给敌方)', effects: { support: 18, goldMod: -1500, enemyGold: 800 } },
                    { key: 'refuse', label: '拒绝支付', desc: '声望-30，士气+22 (民族主义反弹)，-10敌方士气', effects: { support: -30, morale: 22, enemyMorale: -10 } }
                ]
            },
            {
                id: 'arms_embargo',
                title: '国际武器禁运',
                category: 'military',
                type: 'sanction',
                targetBias: 'winner',
                desc: '你的军事优势引发武器禁运决议。\n接受=2回合不可招募重装单位，拒绝=声望崩塌+敌方获军援。',
                options: [
                    { key: 'accept', label: '接受禁运', desc: '声望+14，2回合内不可招募坦克/重坦/轰炸机/火炮', effects: { support: 14, recruitBlock: ['TANK','HEAVY_TANK','BOMBER','ARTILLERY','LIGHT_ARTILLERY'], recruitBlockTurns: 2 } },
                    { key: 'defy', label: '拒绝禁运', desc: '声望-28，士+14，敌方免费获1辆坦克', effects: { support: -28, morale: 14, enemyFreeUnit: 'TANK' } }
                ]
            },

            // === 援助类事件（单方，劣势方触发概率更高，效果极强）===
            {
                id: 'reconstruction_aid',
                title: '国际重建援助',
                category: 'economic',
                type: 'aid',
                targetBias: 'loser',
                desc: '国际社会对你遭受的损失表示同情，提供大规模重建资金。',
                options: [
                    { key: 'accept', label: '接受援助', desc: '声望+8，+3000金重建资金，士气-8 (依赖他国)', effects: { support: 8, goldMod: 3000, morale: -8 } },
                    { key: 'refuse', label: '拒绝援助', desc: '声望+3，士气+18 (自力更生)，收入+10%×2回合', effects: { support: 3, morale: 18, incomeBuff: 0.10, incomeBuffTurns: 2 } }
                ]
            },
            {
                id: 'military_aid',
                title: '盟国军事援助',
                category: 'military',
                type: 'aid',
                targetBias: 'loser',
                desc: '同情你的国家愿意提供重装备。接受获1重坦+1200金。',
                options: [
                    { key: 'accept', label: '接受军援', desc: '声望-2，+1200金 + 免费重型坦克', effects: { support: -2, goldMod: 1200, freeUnit: 'HEAVY_TANK' } },
                    { key: 'refuse', label: '婉拒军援', desc: '声望+5，士气+12 (独立自主)', effects: { support: 5, morale: 12 } }
                ]
            },
            {
                id: 'medical_aid',
                title: '国际医疗支援',
                category: 'diplomatic',
                type: 'aid',
                targetBias: 'loser',
                desc: '国际红十字会派遣医疗队。接受全额治愈伤兵。',
                options: [
                    { key: 'accept', label: '接受医疗队', desc: '声望+5，士气+5，所有伤兵完全治愈', effects: { support: 5, morale: 5, healAll: 99 } },
                    { key: 'refuse', label: '婉拒医疗队', desc: '声望+5，士气+10 (军队自强)', effects: { support: 5, morale: 10 } }
                ]
            }
        ]
    },

    // ========== 智谱AI API（战争简史智能叙事） ==========
    // 填写你的GLM-4-Flash API Key即可开启AI叙事；留空则使用内置模板
    ZHIPU_API_KEY: '',                                                         // e.g. 'xxxxxxxx.yyyyyyyyyyyyy'
    ZHIPU_API_URL: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    ZHIPU_MODEL: 'glm-4-flash'
};
