// 战役场景定义 —— 网格坐标 (col, row) → 轴向坐标 (q = col - floor(row/2), r = row)
//
// terrainGrid 图例: M=山(不可通行) F=森林 G=平原 W=水域 .=平原(简写)
// 基地固定为单格 base；城市类型 owner: 0=红 1=蓝 null=中立
// aiPersonality 参考 CONFIG.AI_PERSONALITIES 的 key

console.warn('*** [scenarios.js] 战役场景脚本已加载');

// 辅助：生成 terrainGrid（确保每行长度 = cols）
function _grid(rows, cols, fn) {
    const g = [];
    for (let r = 0; r < rows; r++) {
        let s = '';
        for (let c = 0; c < cols; c++) s += fn(c, r);
        g.push(s);
    }
    return g;
}

const SCENARIOS = [
    // ====================================================================
    // 场景一：库尔斯克会战
    // ====================================================================
    {
        id: 'kursk',
        name: '库尔斯克会战',
        subtitle: '堡垒行动 · 突出部 1943',
        description: '1943年夏，苏德两军在库尔斯克突出部展开人类史上最大规模会战。',
        map: {
            cols: 24,
            rows: 16,
            terrainGrid: (() => {
                const rows = ["MMMMMMMMMMMMMMMMMMMMMMMM","MGGGGGGGGGGGGGGGGGGGGGGM","GGFFFFFFFGGGGGGGGGGGGGGM","GGFFFFFFFGGGGGGGGGGGGGGG","GGFFFFFFFGGGGGGGGGGGGGGG","GGFFFFFFFGGGGGGGGGGGFFFG","GGGGGGGGGGGGGGGGGGGGFFFG","GGGGGGGGGGGGGGGGGGGGFFFG","GGGGGGGGGGGGGGGGGGGGFFFG","GGGGGGGGGGGGGGGGGGGGFFFG","GGFFFFFFFGGGGGGGGGGGFFFG","GGFFFFFFFGGGGGGGGGGGFFFG","GGFFFFFFFGGGGGGGGGGGGGGG","GGFFFFFFFGGGGGGGGGGGGGGM","MGFFFFFFFGGGGGGGGGGGGGGM","MMMMMMMMMMMMMMMMMMMMMMMM"];
                return _grid(16, 24, (c, r) => rows[r][c] || 'G');
            })(),
            fixedTiles: [
                { col: 14, row:  0, cityType: 'normal', owner: 0 },
                { col: 12, row:  1, cityType: 'normal', owner: 1 },
                { col:  3, row:  2, cityType: 'airport', owner: 1 },
                { col:  7, row:  2, cityType: 'industrial', owner: 1 },
                { col: 15, row:  2, cityType: 'industrial', owner: 0 },
                { col:  9, row:  3, cityType: 'normal', owner: 1 },
                { col:  5, row:  4, cityType: 'industrial', owner: 1 },
                { col: 12, row:  4, cityType: 'industrial', owner: 1 },
                { col: 18, row:  4, cityType: 'airport', owner: 0 },
                { col:  2, row:  5, cityType: 'normal', owner: 1 },
                { col:  9, row:  5, cityType: 'normal', owner: 0 },
                { col: 13, row:  5, cityType: 'normal', owner: 0 },
                { col:  7, row:  6, cityType: 'normal', owner: 1 },
                { col: 16, row:  6, cityType: 'airport', owner: 0 },
                { col:  4, row:  7, cityType: 'missile', owner: 1 },
                { col: 10, row:  7, cityType: 'industrial', owner: 0 },
                { col: 13, row:  7, cityType: 'supply', owner: 0 },
                { col: 18, row:  7, cityType: 'industrial', owner: 0 },
                { col:  0, row:  8, cityType: 'base', baseOwner: 1, owner: 1 },
                { col:  2, row:  8, cityType: 'airport', owner: 1 },
                { col: 21, row:  8, cityType: 'base', baseOwner: 0, owner: 0 },
                { col:  8, row:  9, cityType: 'airport', owner: 0 },
                { col: 15, row:  9, cityType: 'industrial', owner: 0 },
                { col:  4, row: 10, cityType: 'normal', owner: 1 },
                { col:  7, row: 10, cityType: 'airport', owner: 1 },
                { col: 11, row: 10, cityType: 'industrial', owner: 0 },
                { col: 18, row: 10, cityType: 'normal', owner: 0 },
                { col: 13, row: 11, cityType: 'normal', owner: 0 },
                { col:  2, row: 12, cityType: 'industrial', owner: 1 },
                { col:  9, row: 12, cityType: 'normal', owner: 1 },
                { col: 12, row: 12, cityType: 'industrial', owner: 1 },
                { col: 22, row: 12, cityType: 'normal', owner: 0 },
                { col:  4, row: 13, cityType: 'normal', owner: 1 },
                { col:  7, row: 14, cityType: 'industrial', owner: 1 },
                { col: 11, row: 14, cityType: 'airport', owner: 1 },
                { col: 15, row: 14, cityType: 'industrial', owner: 0 },
                { col: 18, row: 14, cityType: 'airport', owner: 0 },
                { col:  0, row:  1, cityType: 'normal', owner: 1 },
                { col:  0, row:  6, cityType: 'normal', owner: 1 },
                { col:  0, row: 10, cityType: 'normal', owner: 1 },
                { col: 10, row: 11, cityType: 'normal', owner: 1 },
                { col: 0, row: 14, cityType: 'normal', owner: 1 },
            ],
        },
        players: {
            red: {
                name: '苏军',
                gold: 0,
                incomeMultiplier: 1/2,
                morale: 45,
                sideLabel: '库尔斯克战役·苏军',
                aiPersonality: 'SIEGE',
                talentLevels: { artillery: 3, infantry: 3, armor: 1, speech: 3 },
                startingUnits: [
                    { type: 'HEAVY_TANK', col:  8, row:  9 },
                    { type: 'HEAVY_TANK', col:  8, row:  9 },
                    { type: 'HEAVY_TANK', col: 11, row: 10 },
                    { type: 'HEAVY_TANK', col: 11, row: 10 },
                    { type: 'HEAVY_TANK', col: 13, row: 11 },
                    { type: 'HEAVY_TANK', col: 13, row: 11 },
                    { type: 'HEAVY_TANK', col:  9, row:  5 },
                    { type: 'HEAVY_TANK', col:  9, row:  5 },
                    { type: 'HEAVY_TANK', col: 13, row:  5 },
                    { type: 'HEAVY_TANK', col: 13, row:  5 },
                    { type: 'INFANTRY', col:  9, row:  5 },
                    { type: 'INFANTRY', col:  8, row:  9 },
                    { type: 'INFANTRY', col: 11, row: 10 },
                    { type: 'INFANTRY', col: 13, row: 11 },
                    { type: 'INFANTRY', col: 13, row:  5 },
                    { type: 'TANK', col: 11, row:  5 },
                    { type: 'TANK', col:  9, row:  8 },
                    { type: 'TANK', col:  9, row:  6 },
                    { type: 'TANK', col:  9, row:  9 },
                    { type: 'TANK', col: 12, row: 10 },
                    { type: 'INFANTRY', col:  9, row:  6 },
                    { type: 'INFANTRY', col:  9, row:  6 },
                    { type: 'INFANTRY', col:  9, row:  8 },
                    { type: 'INFANTRY', col:  9, row:  8 },
                    { type: 'INFANTRY', col:  9, row:  9 },
                    { type: 'INFANTRY', col:  9, row:  9 },
                    { type: 'INFANTRY', col: 12, row: 10 },
                    { type: 'INFANTRY', col: 12, row: 10 },
                    { type: 'INFANTRY', col: 11, row:  5 },
                    { type: 'INFANTRY', col: 11, row:  5 },
                    { type: 'TANK', col: 15, row:  2 },
                    { type: 'TANK', col: 14, row:  0 },
                    { type: 'TANK', col: 15, row: 14 },
                    { type: 'INFANTRY', col: 14, row:  0 },
                    { type: 'INFANTRY', col: 14, row:  0 },
                    { type: 'INFANTRY', col: 15, row:  2 },
                    { type: 'INFANTRY', col: 15, row:  2 },
                    { type: 'INFANTRY', col: 15, row: 14 },
                    { type: 'INFANTRY', col: 15, row: 14 },
                    { type: 'INFANTRY', col:  9, row:  7 },
                    { type: 'INFANTRY', col:  9, row:  7 },
                    { type: 'INFANTRY', col:  9, row:  7 },
                    { type: 'INFANTRY', col: 10, row:  5 },
                    { type: 'INFANTRY', col: 10, row:  5 },
                    { type: 'INFANTRY', col: 10, row:  5 },
                    { type: 'INFANTRY', col: 12, row:  5 },
                    { type: 'INFANTRY', col: 12, row:  5 },
                    { type: 'INFANTRY', col: 12, row:  5 },
                    { type: 'INFANTRY', col: 10, row: 10 },
                    { type: 'INFANTRY', col: 10, row: 10 },
                    { type: 'INFANTRY', col: 10, row: 10 },
                    { type: 'INFANTRY', col: 12, row: 11 },
                    { type: 'INFANTRY', col: 12, row: 11 },
                    { type: 'INFANTRY', col: 12, row: 11 },
                    { type: 'INFANTRY', col: 14, row:  1 },
                    { type: 'INFANTRY', col: 14, row:  1 },
                    { type: 'INFANTRY', col: 14, row:  1 },
                    { type: 'INFANTRY', col: 13, row:  3 },
                    { type: 'INFANTRY', col: 13, row:  3 },
                    { type: 'INFANTRY', col: 13, row:  3 },
                    { type: 'INFANTRY', col: 14, row:  4 },
                    { type: 'INFANTRY', col: 14, row:  4 },
                    { type: 'INFANTRY', col: 14, row:  4 },
                    { type: 'INFANTRY', col: 14, row: 12 },
                    { type: 'INFANTRY', col: 14, row: 12 },
                    { type: 'INFANTRY', col: 14, row: 12 },
                    { type: 'INFANTRY', col: 14, row: 13 },
                    { type: 'INFANTRY', col: 14, row: 13 },
                    { type: 'INFANTRY', col: 14, row: 13 },
                    { type: 'ARTILLERY', col: 10, row:  6 },
                    { type: 'ARTILLERY', col: 10, row:  9 },
                    { type: 'ARTILLERY', col: 10, row:  7 },
                    { type: 'ARTILLERY', col: 12, row:  6 },
                    { type: 'ARTILLERY', col: 13, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 10, row:  6 },
                    { type: 'LIGHT_ARTILLERY', col: 10, row:  7 },
                    { type: 'LIGHT_ARTILLERY', col: 10, row:  8 },
                    { type: 'LIGHT_ARTILLERY', col: 10, row:  9 },
                    { type: 'LIGHT_ARTILLERY', col: 11, row:  9 },
                    { type: 'LIGHT_ARTILLERY', col: 13, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 15, row: 13 },
                    { type: 'LIGHT_ARTILLERY', col: 15, row:  1 },
                    { type: 'HOWITZER', col: 10, row:  8 },
                    { type: 'HOWITZER', col: 10, row:  7 },
                    { type: 'HOWITZER', col: 10, row:  9 },
                    { type: 'HOWITZER', col: 14, row: 10 },
                    { type: 'HOWITZER', col: 15, row: 13 },
                    { type: 'HOWITZER', col: 14, row:  3 },
                    { type: 'HOWITZER', col: 12, row:  6 },
                    { type: 'HOWITZER', col: 10, row:  6 },
                    { type: 'FIGHTER', col: 11, row:  6 },
                    { type: 'FIGHTER', col: 11, row:  9 },
                    { type: 'FIGHTER', col: 15, row: 13 },
                    { type: 'FIGHTER', col: 15, row:  1 },
                    { type: 'BOMBER', col: 11, row:  6 },
                    { type: 'BOMBER', col: 10, row:  8 },
                    { type: 'BOMBER', col: 11, row:  9 },
                    { type: 'INFANTRY', col: 13, row:  7 },
                    { type: 'INFANTRY', col: 13, row:  7 },
                    { type: 'INFANTRY', col: 13, row:  7 },
                    { type: 'INFANTRY', col: 18, row: 10 },
                    { type: 'INFANTRY', col: 18, row: 10 },
                    { type: 'INFANTRY', col: 18, row: 10 },
                    { type: 'FIGHTER', col: 16, row:  6 },
                    { type: 'FIGHTER', col: 18, row:  4 },
                    { type: 'FIGHTER', col: 18, row: 14 },
                    { type: 'HEAVY_TANK', col: 15, row:  9, general: true },
                    { type: 'TANK', col: 18, row:  7 },
                    { type: 'INFANTRY', col: 22, row: 12 },
                    { type: 'INFANTRY', col: 22, row: 12 },
                    { type: 'INFANTRY', col: 22, row: 12 },
                    { type: 'LIGHT_ARTILLERY', col: 21, row:  8 },
                    { type: 'HOWITZER', col: 21, row:  8 },
                    { type: 'TANK', col: 21, row:  8 },
                    { type: 'COMMANDO', col: 12, row:  8 },
                    { type: 'COMMANDO', col: 16, row:  4 },
                    { type: 'COMMANDO', col: 17, row: 12 },
                    { type: 'COMMANDO', col: 19, row: 11 },
                    { type: 'COMMANDO', col: 18, row:  2 },
                    { type: 'COMMANDO', col: 20, row:  3 },
                    { type: 'COMMANDO', col: 21, row: 14 },
                    { type: 'INFANTRY', col: 12, row:  8 },
                    { type: 'INFANTRY', col: 12, row:  8 },
                    { type: 'INFANTRY', col: 16, row:  4 },
                    { type: 'INFANTRY', col: 16, row:  4 },
                    { type: 'INFANTRY', col: 18, row:  2 },
                    { type: 'INFANTRY', col: 18, row:  2 },
                    { type: 'INFANTRY', col: 20, row:  3 },
                    { type: 'INFANTRY', col: 20, row:  3 },
                    { type: 'INFANTRY', col: 17, row: 12 },
                    { type: 'INFANTRY', col: 17, row: 12 },
                    { type: 'INFANTRY', col: 19, row: 11 },
                    { type: 'INFANTRY', col: 19, row: 11 },
                    { type: 'INFANTRY', col: 21, row: 14 },
                    { type: 'INFANTRY', col: 21, row: 14 },
                    { type: 'LIGHT_ARTILLERY', col: 13, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 15, row:  1 },
                    { type: 'LIGHT_ARTILLERY', col: 12, row:  6 },
                    { type: 'LIGHT_ARTILLERY', col: 11, row:  6 },
                    { type: 'LIGHT_ARTILLERY', col: 14, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 14, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 14, row: 15 },
                    { type: 'INFANTRY', col: 14, row:  3 },
                    { type: 'INFANTRY', col: 14, row:  3 },
                    { type: 'INFANTRY', col: 16, row:  6 },
                    { type: 'INFANTRY', col: 16, row:  6 },
                    { type: 'INFANTRY', col: 18, row:  4 },
                    { type: 'INFANTRY', col: 18, row:  4 },
                    { type: 'INFANTRY', col: 18, row:  7 },
                    { type: 'INFANTRY', col: 18, row:  7 },
                    { type: 'INFANTRY', col: 18, row: 14 },
                    { type: 'INFANTRY', col: 18, row: 14 },
                    { type: 'INFANTRY', col: 15, row:  0 },
                    { type: 'INFANTRY', col: 15, row:  0 },
                    { type: 'INFANTRY', col: 15, row:  0 },
                    { type: 'INFANTRY', col: 14, row:  2 },
                    { type: 'INFANTRY', col: 14, row:  2 },
                    { type: 'INFANTRY', col: 14, row:  2 },
                    { type: 'LIGHT_ARTILLERY', col: 12, row:  7 },
                    { type: 'INFANTRY', col: 12, row:  7 },
                    { type: 'INFANTRY', col: 12, row:  7 },
                ],
            },
            blue: {
                name: '德军',
                gold: 4500,
                incomeMultiplier: 1/2,
                morale: 38,
                sideLabel: '库尔斯克战役·德军',
                aiPersonality: 'ARMOR_RUSH',
                talentLevels: { armor: 3, aviation: 2, economy: 2, speech: 3 },
                startingUnits: [
                    { type: 'HEAVY_TANK', col: 12, row: 12 },
                    { type: 'TANK', col: 12, row: 12 },
                    { type: 'COMMANDO', col: 12, row: 12 },
                    { type: 'HEAVY_TANK', col: 10, row: 11 },
                    { type: 'HEAVY_TANK', col: 10, row: 11 },
                    { type: 'TANK', col: 10, row: 11 },
                    { type: 'HEAVY_TANK', col:  8, row: 11 },
                    { type: 'COMMANDO', col:  8, row: 11 },
                    { type: 'COMMANDO', col:  8, row: 11 },
                    { type: 'HEAVY_TANK', col: 12, row: 14 },
                    { type: 'HEAVY_TANK', col:  7, row: 10 },
                    { type: 'HEAVY_TANK', col: 11, row: 12, general: true },
                    { type: 'HEAVY_TANK', col:  7, row:  8 },
                    { type: 'HEAVY_TANK', col:  8, row:  6 },
                    { type: 'HEAVY_TANK', col:  8, row:  4 },
                    { type: 'TANK', col:  7, row: 11 },
                    { type: 'TANK', col:  7, row:  5 },
                    { type: 'INFANTRY', col:  9, row: 12 },
                    { type: 'INFANTRY', col:  9, row: 12 },
                    { type: 'INFANTRY', col:  9, row: 12 },
                    { type: 'INFANTRY', col: 11, row: 13 },
                    { type: 'INFANTRY', col: 11, row: 13 },
                    { type: 'INFANTRY', col: 11, row: 13 },
                    { type: 'INFANTRY', col: 11, row: 12 },
                    { type: 'INFANTRY', col: 12, row: 14 },
                    { type: 'INFANTRY', col:  7, row: 11 },
                    { type: 'INFANTRY', col:  7, row: 10 },
                    { type: 'INFANTRY', col:  7, row:  9 },
                    { type: 'INFANTRY', col:  7, row:  9 },
                    { type: 'INFANTRY', col:  7, row:  9 },
                    { type: 'INFANTRY', col:  7, row:  8 },
                    { type: 'INFANTRY', col:  7, row:  7 },
                    { type: 'INFANTRY', col:  7, row:  7 },
                    { type: 'INFANTRY', col:  7, row:  7 },
                    { type: 'INFANTRY', col:  8, row:  6 },
                    { type: 'INFANTRY', col:  8, row:  4 },
                    { type: 'INFANTRY', col:  8, row:  4 },
                    { type: 'TANK', col:  7, row:  5 },
                    { type: 'TANK', col: 10, row: 12 },
                    { type: 'HEAVY_TANK', col: 12, row:  4 },
                    { type: 'HEAVY_TANK', col: 12, row:  4 },
                    { type: 'HEAVY_TANK', col: 12, row:  4 },
                    { type: 'HEAVY_TANK', col: 10, row:  4 },
                    { type: 'HEAVY_TANK', col: 12, row:  2 },
                    { type: 'TANK', col:  9, row:  4 },
                    { type: 'TANK', col: 11, row:  3 },
                    { type: 'INFANTRY', col: 10, row:  3 },
                    { type: 'INFANTRY', col: 10, row:  3 },
                    { type: 'INFANTRY', col: 10, row:  3 },
                    { type: 'INFANTRY', col: 11, row:  3 },
                    { type: 'INFANTRY', col: 12, row:  2 },
                    { type: 'INFANTRY', col: 12, row:  1 },
                    { type: 'INFANTRY', col: 12, row:  1 },
                    { type: 'INFANTRY', col: 12, row:  1 },
                    { type: 'INFANTRY', col: 10, row:  4 },
                    { type: 'FIGHTER', col: 12, row: 14 },
                    { type: 'FIGHTER', col: 11, row: 12 },
                    { type: 'FIGHTER', col: 10, row: 12 },
                    { type: 'FIGHTER', col:  7, row: 11 },
                    { type: 'FIGHTER', col:  7, row:  8 },
                    { type: 'FIGHTER', col:  8, row:  6 },
                    { type: 'FIGHTER', col:  9, row:  4 },
                    { type: 'FIGHTER', col:  9, row:  4 },
                    { type: 'FIGHTER', col: 11, row:  3 },
                    { type: 'FIGHTER', col: 12, row:  2 },
                    { type: 'ARTILLERY', col:  7, row:  6 },
                    { type: 'ARTILLERY', col:  6, row:  9 },
                    { type: 'ARTILLERY', col:  8, row: 12 },
                    { type: 'ARTILLERY', col: 11, row: 14 },
                    { type: 'ARTILLERY', col:  9, row:  3 },
                    { type: 'ARTILLERY', col: 11, row:  1 },
                    { type: 'LIGHT_ARTILLERY', col:  6, row:  7 },
                    { type: 'LIGHT_ARTILLERY', col:  8, row: 12 },
                    { type: 'LIGHT_ARTILLERY', col: 10, row: 13 },
                    { type: 'LIGHT_ARTILLERY', col: 11, row:  2 },
                    { type: 'HOWITZER', col:  9, row:  2 },
                    { type: 'HOWITZER', col:  5, row:  7 },
                    { type: 'HOWITZER', col:  9, row: 13 },
                    { type: 'BOMBER', col: 11, row: 14 },
                    { type: 'BOMBER', col:  6, row: 10 },
                    { type: 'BOMBER', col:  6, row:  6 },
                    { type: 'BOMBER', col:  8, row:  3 },
                    { type: 'BOMBER', col: 10, row:  1 },
                    { type: 'FIGHTER', col:  2, row:  8 },
                    { type: 'BOMBER', col:  2, row:  8 },
                    { type: 'INFANTRY', col:  4, row: 10 },
                    { type: 'INFANTRY', col:  4, row: 10 },
                    { type: 'INFANTRY', col:  4, row: 10 },
                    { type: 'INFANTRY', col:  4, row: 13 },
                    { type: 'INFANTRY', col:  4, row: 13 },
                    { type: 'INFANTRY', col:  4, row: 13 },
                    { type: 'INFANTRY', col:  2, row:  5 },
                    { type: 'INFANTRY', col:  2, row:  5 },
                    { type: 'INFANTRY', col:  2, row:  5 },
                    { type: 'HEAVY_TANK', col:  5, row:  4 },
                    { type: 'HEAVY_TANK', col:  7, row: 14 },
                    { type: 'TANK', col:  7, row:  2 },
                    { type: 'TANK', col:  2, row: 12 },
                    { type: 'FIGHTER', col:  3, row:  2 },
                    { type: 'BOMBER', col:  3, row:  2 },
                    { type: 'HEAVY_TANK', col:  4, row:  7 },
                    { type: 'TANK', col:  4, row:  7 },
                    { type: 'BOMBER', col:  4, row:  7 },
                    { type: 'HEAVY_TANK', col:  6, row: 12 },
                    { type: 'HEAVY_TANK', col:  5, row:  8 },
                    { type: 'HEAVY_TANK', col:  6, row:  3 },
                    { type: 'HEAVY_TANK', col: 12, row:  0 },
                    { type: 'HEAVY_TANK', col: 11, row: 15 },
                    { type: 'HEAVY_TANK', col: 10, row: 12 },
                    { type: 'FIGHTER', col: 10, row: 13 },
                    { type: 'FIGHTER', col:  9, row: 13 },
                    { type: 'BOMBER', col: 10, row: 13 },
                    { type: 'BOMBER', col:  8, row: 12 },
                    { type: 'FIGHTER', col: 10, row:  4 },
                    { type: 'FIGHTER', col:  7, row:  2 },
                    { type: 'FIGHTER', col:  6, row:  6 },
                    { type: 'TANK', col: 11, row: 15 },
                    { type: 'TANK', col:  9, row: 13 },
                    { type: 'TANK', col: 11, row: 14 },
                    { type: 'TANK', col:  7, row: 14 },
                    { type: 'TANK', col:  6, row: 12 },
                    { type: 'TANK', col:  5, row:  8 },
                    { type: 'TANK', col:  7, row:  6 },
                    { type: 'HEAVY_TANK', col:  7, row: 14 },
                    { type: 'HEAVY_TANK', col: 11, row: 15 },
                    { type: 'HEAVY_TANK', col: 11, row: 11 },
                    { type: 'HEAVY_TANK', col: 11, row: 11 },
                    { type: 'TANK', col: 11, row: 11 },
                    { type: 'HEAVY_TANK', col:  6, row:  7 },
                    { type: 'TANK', col: 13, row: 12 },
                    { type: 'TANK', col: 13, row: 12 },
                    { type: 'COMMANDO', col: 13, row: 12 },
                    { type: 'TANK', col:  6, row: 12 },
                    { type: 'TANK', col:  7, row: 10 },
                    { type: 'TANK', col:  6, row: 10 },
                    { type: 'TANK', col:  6, row: 10 },
                    { type: 'TANK', col:  5, row:  8 },
                    { type: 'TANK', col:  7, row:  6 },
                    { type: 'TANK', col:  6, row:  9 },
                    { type: 'TANK', col:  6, row:  9 },
                    { type: 'HEAVY_TANK', col: 12, row: 13 },
                    { type: 'TANK', col: 12, row: 13 },
                    { type: 'TANK', col: 12, row: 13 },
                    { type: 'TANK', col: 6, row: 7 },
                    { type: 'TANK', col: 6, row: 6 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },

    // ====================================================================
    // 场景二：钢铁平原会战（保留）
    // ====================================================================
    {
        id: 'iron_plains',
        name: '钢铁平原会战',
        subtitle: '西境帝国 · 东境帝国',
        description: '两大帝国在中央平原陈兵对峙。茂密森林掩护两翼，高山屏障背后。谁能在钢铁洪流中率先击溃对方？',
        map: {
            cols: 22,
            rows: 14,
            terrainGrid: _grid(14, 22, (c, r) => {
                if (r <= 1 || r >= 12) return 'M';
                if (c === 0) return 'M';
                if (c === 1 && (r <= 3 || r >= 10)) return 'M';
                if (c === 21) return 'M';
                if (c === 20 && (r <= 3 || r >= 10)) return 'M';
                if ((c === 10 || c === 11) && r === 6) return 'W';
                if (c >= 3 && c <= 5 && r >= 2 && r <= 5) return 'F';
                if (c === 3 && r === 7) return 'F';
                if (c === 2 && r === 4) return 'F';
                if (c >= 16 && c <= 18 && r >= 8 && r <= 11) return 'F';
                if (c === 17 && r === 6) return 'F';
                if (c === 19 && r === 9) return 'F';
                if (c === 7 && r === 10) return 'F';
                if (c === 14 && r === 3) return 'F';
                if (c === 9 && r === 8) return 'F';
                if (c === 12 && r === 5) return 'F';
                if (c === 9 && r === 3) return 'M';
                if (c === 12 && r === 10) return 'M';
                return 'G';
            }),
            fixedTiles: [
                // ── 红方基地 ──
                { col: 3, row: 6, cityType: 'base', baseOwner: 0, owner: 0 },
                // ── 蓝方基地 ──
                { col: 18, row: 7, cityType: 'base', baseOwner: 1, owner: 1 },

                // ── 红方城市 (owner:0) ──
                { col: 2, row: 3, cityType: 'industrial', owner: 0 },
                { col: 5, row: 3, cityType: 'airport', owner: 0 },
                { col: 4, row: 8, cityType: 'normal', owner: 0 },
                { col: 7, row: 3, cityType: 'normal', owner: 0 },
                { col: 8, row: 6, cityType: 'normal', owner: 0 },
                { col: 5, row: 9, cityType: 'normal', owner: 0 },
                { col: 6, row: 11, cityType: 'normal', owner: 0 },
                { col: 1, row: 8, cityType: 'normal', owner: 0 },
                { col: 3, row: 10, cityType: 'normal', owner: 0 },

                // ── 蓝方城市 (owner:1) ──
                { col: 19, row: 10, cityType: 'industrial', owner: 1 },
                { col: 16, row: 4, cityType: 'airport', owner: 1 },
                { col: 17, row: 8, cityType: 'normal', owner: 1 },
                { col: 14, row: 3, cityType: 'normal', owner: 1 },
                { col: 13, row: 7, cityType: 'normal', owner: 1 },
                { col: 15, row: 10, cityType: 'normal', owner: 1 },
                { col: 20, row: 5, cityType: 'normal', owner: 1 },
                { col: 17, row: 12, cityType: 'normal', owner: 1 },
                { col: 18, row: 10, cityType: 'normal', owner: 1 },
                { col: 11, row: 6, cityType: 'normal', owner: 1 },

                // ── 中立城市 (owner:null) ──
                { col: 10, row: 4, cityType: 'metropolis', owner: null },
                { col: 9, row: 7, cityType: 'normal', owner: null },
                { col: 11, row: 10, cityType: 'normal', owner: null },
            ],
        },
        players: {
            red: {
                name: '西境帝国',
                gold: 3000,
                morale: 15,
                sideLabel: '西境联盟第一集团军',
                aiPersonality: 'ARMOR_RUSH',
                talentLevels: { armor: 2, infantry: 1, economy: 1 },
                startingUnits: [
                    { type: 'INFANTRY', col: 6, row: 5 },
                    { type: 'INFANTRY', col: 7, row: 5 },
                    { type: 'INFANTRY', col: 8, row: 5 },
                    { type: 'INFANTRY', col: 6, row: 8, veteran: 1 },
                    { type: 'TANK', col: 4, row: 5, veteran: 1 },
                    { type: 'TANK', col: 5, row: 6 },
                    { type: 'TANK', col: 6, row: 7 },
                    { type: 'HEAVY_TANK', col: 4, row: 7, veteran: 1 },
                    { type: 'ARTILLERY', col: 3, row: 5 },
                    { type: 'HOWITZER', col: 5, row: 8, veteran: 1 },
                    { type: 'LIGHT_ARTILLERY', col: 7, row: 4 },
                    { type: 'FIGHTER', col: 2, row: 5 },
                    { type: 'FIGHTER', col: 3, row: 4 },
                    { type: 'BOMBER', col: 2, row: 6 },
                    { type: 'COMMANDO', col: 2, row: 7 },
                    { type: 'COMMANDO', col: 8, row: 4 },
                    { type: 'SUPPLY_TRUCK', col: 4, row: 8 },
                ],
            },
            blue: {
                name: '东境帝国',
                gold: 2800,
                morale: 20,
                sideLabel: '东境帝国中央方面军',
                aiPersonality: 'ARTILLERY_FOCUS',
                talentLevels: { armor: 1, artillery: 2, speech: 1 },
                startingUnits: [
                    { type: 'INFANTRY', col: 15, row: 6 },
                    { type: 'INFANTRY', col: 14, row: 6 },
                    { type: 'INFANTRY', col: 13, row: 6 },
                    { type: 'INFANTRY', col: 15, row: 9, veteran: 1 },
                    { type: 'TANK', col: 17, row: 6, veteran: 1 },
                    { type: 'TANK', col: 16, row: 7 },
                    { type: 'TANK', col: 15, row: 8 },
                    { type: 'HEAVY_TANK', col: 17, row: 8, veteran: 1 },
                    { type: 'ARTILLERY', col: 18, row: 6 },
                    { type: 'HOWITZER', col: 16, row: 5, veteran: 1 },
                    { type: 'LIGHT_ARTILLERY', col: 14, row: 5 },
                    { type: 'FIGHTER', col: 19, row: 7 },
                    { type: 'FIGHTER', col: 18, row: 8 },
                    { type: 'BOMBER', col: 19, row: 6 },
                    { type: 'COMMANDO', col: 19, row: 9 },
                    { type: 'COMMANDO', col: 13, row: 5 },
                    { type: 'SUPPLY_TRUCK', col: 17, row: 5 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },

    // ====================================================================
    // 场景三：莱茵河会战（保留）
    // ====================================================================
    {
        id: 'rhine',
        name: '莱茵河会战',
        subtitle: '西线 · 1944',
        description: '盟军强渡莱茵河，德军依托河流防线死守。工业心脏鲁尔区就在对岸。',
        map: {
            cols: 25,
            rows: 15,
            fixedTiles: [
                { col: 4, row: 10, terrain: 'land', cityType: 'base', baseOwner: 0, owner: 0 },
                { col: 20, row: 4, terrain: 'land', cityType: 'base', baseOwner: 1, owner: 1 },
                ...[8,9,10,11,12].map(row => ({ col: 9, row, terrain: 'water' })),
                ...[7,8,9,10,11,12].map(row => ({ col: 11, row, terrain: 'water' })),
                ...[7,8,9,10,11].map(row => ({ col: 13, row, terrain: 'water' })),
                ...[8,9,10,11].map(row => ({ col: 15, row, terrain: 'water' })),
                { col: 7, row: 11, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 8, row: 9, terrain: 'land', cityType: 'industrial', owner: 0 },
                { col: 6, row: 7, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 17, row: 5, terrain: 'land', cityType: 'normal', owner: 1 },
                { col: 16, row: 7, terrain: 'land', cityType: 'industrial', owner: 1 },
                { col: 19, row: 6, terrain: 'land', cityType: 'airport', owner: 1 },
                { col: 12, row: 8, terrain: 'land', cityType: 'metropolis', owner: null },
                { col: 14, row: 8, terrain: 'land', cityType: 'normal', owner: null },
                { col: 10, row: 6, terrain: 'land', cityType: 'normal', owner: null },
                { col: 10, row: 9, terrain: 'mountain', cityType: 'normal', owner: null },
                { col: 16, row: 6, terrain: 'mountain', cityType: 'normal', owner: null },
                { col: 3, row: 8, terrain: 'land', cityType: 'airport', owner: 0 },
                { col: 2, row: 11, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 22, row: 3, terrain: 'land', cityType: 'normal', owner: 1 },
                { col: 21, row: 5, terrain: 'land', cityType: 'normal', owner: 1 },
            ],
        },
        players: {
            red: {
                name: '盟军',
                gold: 2500,
                morale: 20,
                sideLabel: '美国·英国·自由法国',
                aiPersonality: 'AIR_BLITZ',
                talentLevels: { armor: 1, infantry: 1 },
                startingUnits: [
                    { type: 'TANK', col: 4, row: 10, veteran: 1 },
                    { type: 'TANK', col: 5, row: 9 },
                    { type: 'INFANTRY', col: 4, row: 11 },
                    { type: 'INFANTRY', col: 5, row: 10 },
                    { type: 'INFANTRY', col: 6, row: 11 },
                    { type: 'ARTILLERY', col: 3, row: 9 },
                    { type: 'LIGHT_ARTILLERY', col: 5, row: 8 },
                    { type: 'FIGHTER', col: 3, row: 10 },
                    { type: 'BOMBER', col: 3, row: 11 },
                ],
            },
            blue: {
                name: '德军',
                gold: 2000,
                morale: 30,
                sideLabel: '德意志第三帝国',
                aiPersonality: 'SIEGE',
                talentLevels: { armor: 2, artillery: 1 },
                startingUnits: [
                    { type: 'HEAVY_TANK', col: 20, row: 4, veteran: 1 },
                    { type: 'TANK', col: 19, row: 5 },
                    { type: 'INFANTRY', col: 20, row: 3 },
                    { type: 'INFANTRY', col: 21, row: 4 },
                    { type: 'ARTILLERY', col: 19, row: 3 },
                    { type: 'HOWITZER', col: 20, row: 5 },
                    { type: 'COMMANDO', col: 18, row: 6 },
                    { type: 'FIGHTER', col: 21, row: 3 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },

    // ====================================================================
    // 场景四：太平洋跳岛（保留）
    // ====================================================================
    {
        id: 'pacific',
        name: '太平洋跳岛',
        subtitle: '太平洋 · 1943',
        description: '日军据守星罗棋布的岛屿，美军以航母战斗群逐岛推进。制海权决定一切。',
        map: {
            cols: 22,
            rows: 14,
            fixedTiles: [
                { col: 3, row: 10, terrain: 'land', cityType: 'base', baseOwner: 0, owner: 0 },
                { col: 18, row: 3, terrain: 'land', cityType: 'base', baseOwner: 1, owner: 1 },
                ...[0,1,2,3,4,5,6,7,8,9,10,11].flatMap(row =>
                    [5,6,7,8,9,10,11,12,13,14,15,16].map(col => ({ col, row, terrain: 'water' }))
                ),
                { col: 3, row: 9, terrain: 'land', cityType: 'airport', owner: 0 },
                { col: 4, row: 10, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 2, row: 11, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 5, row: 11, terrain: 'land', cityType: 'industrial', owner: 0 },
                { col: 17, row: 3, terrain: 'land', cityType: 'airport', owner: 1 },
                { col: 18, row: 4, terrain: 'land', cityType: 'normal', owner: 1 },
                { col: 16, row: 2, terrain: 'land', cityType: 'industrial', owner: 1 },
                { col: 9, row: 7, terrain: 'land', cityType: 'metropolis', owner: null },
                { col: 10, row: 8, terrain: 'mountain', cityType: 'normal', owner: null },
                { col: 12, row: 6, terrain: 'land', cityType: 'normal', owner: null },
                { col: 14, row: 7, terrain: 'land', cityType: 'normal', owner: null },
                { col: 11, row: 9, terrain: 'mountain', cityType: 'normal', owner: null },
                { col: 6, row: 8, terrain: 'land', cityType: 'normal', owner: 0 },
                { col: 15, row: 5, terrain: 'land', cityType: 'normal', owner: 1 },
            ],
        },
        players: {
            red: {
                name: '美军',
                gold: 2800,
                morale: 15,
                sideLabel: '美国海军陆战队',
                aiPersonality: 'AIR_BLITZ',
                talentLevels: { aviation: 1, economy: 1 },
                startingUnits: [
                    { type: 'FIGHTER', col: 3, row: 10, veteran: 1 },
                    { type: 'FIGHTER', col: 4, row: 9 },
                    { type: 'BOMBER', col: 3, row: 9 },
                    { type: 'TANK', col: 3, row: 10 },
                    { type: 'INFANTRY', col: 3, row: 11 },
                    { type: 'INFANTRY', col: 4, row: 10 },
                    { type: 'COMMANDO', col: 5, row: 10 },
                    { type: 'LIGHT_ARTILLERY', col: 4, row: 11 },
                ],
            },
            blue: {
                name: '日军',
                gold: 2000,
                morale: 40,
                sideLabel: '大日本帝国陸海軍',
                aiPersonality: 'INFANTRY_TIDE',
                talentLevels: { infantry: 1, speech: 1 },
                startingUnits: [
                    { type: 'INFANTRY', col: 18, row: 3, veteran: 1 },
                    { type: 'INFANTRY', col: 17, row: 4 },
                    { type: 'INFANTRY', col: 18, row: 5 },
                    { type: 'TANK', col: 19, row: 4 },
                    { type: 'ARTILLERY', col: 17, row: 3 },
                    { type: 'FIGHTER', col: 18, row: 2 },
                    { type: 'COMMANDO', col: 19, row: 5, veteran: 1 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },
    // ====================================================================
    // 场景五：淮海战役（30x20 紧凑版）
    // ====================================================================
    {
        id: 'huaihai',
        name: '淮海战役',
        subtitle: '徐蚌会战 · 1948.11',
        description: '华东野战军与中原野战军60万兵力南北夹击徐州剿总80万国军。运河蜿蜒分隔碾庄与徐州，淮河横贯南线有三处渡口。解放军从鲁南、豫东、苏北三面合围。',
        map: {
            cols: 30,
            rows: 20,
            terrainGrid: (() => {
                const R = 20, C = 30;
                const g = Array.from({length: R}, () => new Array(C).fill('G'));

                // 黄海(东北角)
                for (let r = 1; r <= 3; r++) for (let c = 27; c < C; c++) g[r][c] = 'W';

                // 山地(散落)
                [[0,3],[0,13],[0,23],[1,10],[2,5],[5,3],[9,3],[12,6],[16,4],[19,13]].forEach(([r,c])=>{
                    if (r<R && c<C) g[r][c] = 'M';
                });

                // 森林
                [[1,7],[3,19],[4,24],[6,12],[8,6],[10,24],[12,17],[14,5],[15,20],[17,25]].forEach(([r,c])=>{
                    if (r<R && c<C && g[r][c]==='G') g[r][c] = 'F';
                });

                // 京杭大运河(单格,西北→东南)
                const canal = [[1,20],[2,20],[3,19],[4,19],[5,18],[6,19],[7,17],[8,17],[9,17],[10,16],[11,18],[12,16],[13,15],[14,19],[15,19],[16,19]];
                canal.forEach(([r,c])=>{ if (r<R && c<C) g[r][c] = 'W'; });
                // 运河末端展宽
                if (g[16]) g[16][20] = 'W';

                // 淮河(row17): 四段水域夹三个渡口(8-9跨12, 14-15, 20-21)
                for (let c = 4; c <= 7; c++) g[17][c] = 'W';
                for (let c = 10; c <= 11; c++) g[17][c] = 'W';
                g[17][13] = 'W';
                for (let c = 16; c <= 19; c++) g[17][c] = 'W';
                for (let c = 22; c <= 24; c++) g[17][c] = 'W';
                // row18 南岸沼泽
                g[18][12] = 'W';
                for (let c = 14; c <= 15; c++) g[18][c] = 'W';
                for (let c = 19; c <= 21; c++) g[18][c] = 'W';

                return g.map(row => row.join(''));
            })(),
            fixedTiles: [
                // === 红方 ===
                { col: 22, row:  2, cityType: 'base', baseOwner: 0, owner: 0 },     // 临沂(红方基地)
                { col: 17, row:  1, cityType: 'normal', owner: 0 },                 // 枣庄
                { col: 20, row:  4, cityType: 'supply', owner: 0 },                  // 台儿庄·解放军补给站
                { col: 26, row:  3, cityType: 'normal', owner: 0 },                 // 郯城
                { col: 18, row:  4, cityType: 'industrial', owner: 0 },             // 鲁南兵工
                { col: 24, row:  5, cityType: 'airport', owner: 0 },                // 野战机场
                { col: 11, row:  3, cityType: 'normal', owner: 0 },                 // 商丘
                { col:  7, row:  5, cityType: 'industrial', owner: 0 },             // 豫东兵工
                { col:  9, row:  2, cityType: 'normal', owner: 0 },                 // 曹县
                { col: 19, row: 12, cityType: 'normal', owner: 0 },                 // 宿迁(苏北兵团)
                // === 蓝方 ===
                { col: 12, row:  9, cityType: 'base', baseOwner: 1, owner: 1 },     // 徐州·剿总(蓝方基地)
                { col: 22, row:  6, cityType: 'normal', owner: 1 },                 // 碾庄(第7兵团)
                { col: 11, row:  7, cityType: 'industrial', owner: 1 },             // 徐州西工业区
                { col: 20, row: 10, cityType: 'airport', owner: 1 },                // 大郭庄机场
                { col: 11, row: 14, cityType: 'normal', owner: 1 },                 // 双堆集(第12兵团)
                { col: 13, row: 19, cityType: 'metropolis', owner: 1 },             // 蚌埠·大都市
                { col:  8, row: 11, cityType: 'normal', owner: 1 },                 // 陈官庄
                { col: 16, row:  7, cityType: 'normal', owner: 1 },                 // 大许家
                { col:  6, row:  9, cityType: 'normal', owner: 1 },                 // 萧县
                { col: 16, row: 13, cityType: 'normal', owner: 1 },                 // 固镇
                { col:  9, row: 15, cityType: 'industrial', owner: 1 },             // 蒙城
                { col: 21, row: 17, cityType: 'normal', owner: 1 },                 // 五河
                { col: 17, row: 16, cityType: 'normal', owner: 1 },                 // 宿县
                { col: 23, row: 13, cityType: 'normal', owner: 1 },                 // 睢宁
                { col: 26, row:  2, cityType: 'normal', owner: 1 },                 // 连云港
                { col: 29, row:  5, cityType: 'industrial', owner: 1 },             // 海州(陇海路东端)
                { col: 18, row: 18, cityType: 'normal', owner: 1 },                 // 淮阴
                // === 中立 ===
                { col: 14, row: 13, cityType: 'normal', owner: null },              // 涡阳(拉锯)
                { col: 10, row: 14, cityType: 'normal', owner: null },              // 双堆集西
                { col:  8, row:  7, cityType: 'normal', owner: null },              // 砀山
                { col: 18, row:  9, cityType: 'normal', owner: null },              // 窑湾(运河渡口)
                { col: 21, row: 13, cityType: 'normal', owner: null },              // 灵璧
                { col:  5, row: 10, cityType: 'normal', owner: null },              // 永城
            ],
        },
        players: {
            red: {
                name: '解放军',
                gold: 2000,
                morale: 70,
                sideLabel: '华东野战军 · 中原野战军 · 苏北兵团',
                aiPersonality: 'GUERRILLA',
                talentLevels: { infantry: 3, speech: 3, artillery: 2, economy: 1 },
                incomeMultiplier: 1/3,
                startingUnits: [
                    // ===== 华野东集团(碾庄方向,运河东) =====
                    { type: 'INFANTRY', col: 23, row: 2 }, { type: 'INFANTRY', col: 23, row: 2 },
                    { type: 'INFANTRY', col: 21, row: 3 }, { type: 'TANK', col: 21, row: 3 },
                    { type: 'INFANTRY', col: 25, row: 3 },
                    { type: 'INFANTRY', col: 23, row: 3 }, { type: 'ARTILLERY', col: 23, row: 3 },
                    { type: 'INFANTRY', col: 20, row: 4 }, { type: 'INFANTRY', col: 20, row: 4 },
                    { type: 'INFANTRY', col: 22, row: 4 }, { type: 'HOWITZER', col: 22, row: 4 },
                    { type: 'INFANTRY', col: 19, row: 5 }, { type: 'INFANTRY', col: 19, row: 5 }, { type: 'INFANTRY', col: 19, row: 5 },
                    { type: 'COMMANDO', col: 24, row: 5 }, { type: 'TANK', col: 24, row: 5 }, { type: 'INFANTRY', col: 24, row: 5 },
                    { type: 'ARTILLERY', col: 18, row: 6 },
                    // ===== 华野西集团(徐州正北) =====
                    { type: 'INFANTRY', col: 8, row: 2 }, { type: 'INFANTRY', col: 8, row: 2 },
                    { type: 'INFANTRY', col: 11, row: 3 }, { type: 'TANK', col: 11, row: 3 },
                    { type: 'INFANTRY', col: 9, row: 4 }, { type: 'ARTILLERY', col: 9, row: 4 },
                    { type: 'INFANTRY', col: 6, row: 4 },
                    { type: 'INFANTRY', col: 7, row: 5 }, { type: 'COMMANDO', col: 7, row: 5 },
                    // ===== 华野南集团(运河西,切断徐碾) =====
                    { type: 'INFANTRY', col: 18, row: 7 }, { type: 'INFANTRY', col: 18, row: 7 },
                    { type: 'INFANTRY', col: 18, row: 8 }, { type: 'TANK', col: 18, row: 8 },
                    // ===== 苏北兵团(宿迁方向) =====
                    { type: 'INFANTRY', col: 19, row: 11, veteran: 1 }, { type: 'INFANTRY', col: 19, row: 11 },
                    { type: 'INFANTRY', col: 18, row: 12 }, { type: 'ARTILLERY', col: 18, row: 12 },
                    { type: 'INFANTRY', col: 20, row: 12, veteran: 1 }, { type: 'TANK', col: 20, row: 12 },
                    { type: 'INFANTRY', col: 17, row: 12 }, { type: 'COMMANDO', col: 17, row: 12 },
                    { type: 'INFANTRY', col: 19, row: 10 },
                    { type: 'INFANTRY', col: 19, row: 12 },
                    // ===== 中原野战军(西南,阻击黄维) =====
                    { type: 'INFANTRY', col: 5, row: 7 }, { type: 'INFANTRY', col: 5, row: 7 },
                    { type: 'INFANTRY', col: 8, row: 8 }, { type: 'TANK', col: 8, row: 8 },
                    { type: 'INFANTRY', col: 6, row: 9 },
                    { type: 'INFANTRY', col: 10, row: 9 }, { type: 'ARTILLERY', col: 10, row: 9 },
                    { type: 'INFANTRY', col: 7, row: 10 },
                    { type: 'INFANTRY', col: 9, row: 10 }, { type: 'COMMANDO', col: 9, row: 10 },
                    { type: 'INFANTRY', col: 11, row: 11 }, { type: 'HOWITZER', col: 11, row: 11 },
                    { type: 'INFANTRY', col: 4, row: 11 },
                    { type: 'INFANTRY', col: 12, row: 12 }, { type: 'TANK', col: 12, row: 12 },
                    { type: 'INFANTRY', col: 5, row: 12 },
                    { type: 'INFANTRY', col: 8, row: 13 }, { type: 'ARTILLERY', col: 8, row: 13 },
                    { type: 'INFANTRY', col: 10, row: 14 },
                    { type: 'INFANTRY', col: 9, row: 15 }, { type: 'INFANTRY', col: 9, row: 15 },
                    { type: 'INFANTRY', col: 8, row: 17 },
                    { type: 'INFANTRY', col: 9, row: 17 },
                    // ===== 空军 =====
                    { type: 'FIGHTER', col: 25, row: 4 },
                    { type: 'BOMBER', col: 26, row: 4 },
                ],
            },
            blue: {
                name: '国军',
                gold: 3500,
                morale: 25,
                sideLabel: '徐州剿总 · 第2/7/12/13/16兵团',
                aiPersonality: 'SIEGE',
                talentLevels: { armor: 3, aviation: 2, economy: 2, speech: 1 },
                incomeMultiplier: 1/3,
                startingUnits: [
                    // ===== 第2兵团(徐州核心·美械精锐) =====
                    { type: 'HEAVY_TANK', col: 12, row: 9, general: true, veteran: 2 },
                    { type: 'HEAVY_TANK', col: 12, row: 9 },
                    { type: 'TANK', col: 11, row: 9 }, { type: 'INFANTRY', col: 11, row: 9 },
                    { type: 'TANK', col: 12, row: 8 }, { type: 'INFANTRY', col: 12, row: 8 },
                    { type: 'INFANTRY', col: 13, row: 9 }, { type: 'ARTILLERY', col: 13, row: 9 },
                    { type: 'TANK', col: 9, row: 8 }, { type: 'INFANTRY', col: 9, row: 8 },
                    { type: 'INFANTRY', col: 12, row: 10 },
                    { type: 'TANK', col: 14, row: 10 }, { type: 'ARTILLERY', col: 14, row: 10 },
                    // ===== 第13兵团(徐州东翼) =====
                    { type: 'INFANTRY', col: 15, row: 8 }, { type: 'INFANTRY', col: 15, row: 8 },
                    { type: 'INFANTRY', col: 16, row: 9 }, { type: 'TANK', col: 16, row: 9 },
                    { type: 'INFANTRY', col: 16, row: 8 }, { type: 'ARTILLERY', col: 16, row: 8 },
                    // ===== 第7兵团(碾庄·运河以东·孤立) =====
                    { type: 'INFANTRY', col: 22, row: 6, veteran: 1 }, { type: 'INFANTRY', col: 22, row: 6 },
                    { type: 'ARTILLERY', col: 22, row: 6, veteran: 1 },
                    { type: 'INFANTRY', col: 21, row: 6, veteran: 1 }, { type: 'TANK', col: 21, row: 6 },
                    { type: 'INFANTRY', col: 23, row: 6 }, { type: 'ARTILLERY', col: 23, row: 6 },
                    { type: 'INFANTRY', col: 22, row: 5 },
                    { type: 'INFANTRY', col: 21, row: 7 }, { type: 'TANK', col: 21, row: 7, veteran: 1 },
                    { type: 'INFANTRY', col: 23, row: 7 },
                    // ===== 第12兵团(双堆集·南线机械化) =====
                    { type: 'HEAVY_TANK', col: 13, row: 14, veteran: 1 }, { type: 'TANK', col: 13, row: 14 },
                    { type: 'TANK', col: 12, row: 14 }, { type: 'INFANTRY', col: 12, row: 14, veteran: 1 },
                    { type: 'ARTILLERY', col: 12, row: 14 },
                    { type: 'INFANTRY', col: 13, row: 13 }, { type: 'INFANTRY', col: 13, row: 13 },
                    { type: 'INFANTRY', col: 14, row: 14 }, { type: 'ARTILLERY', col: 14, row: 14 },
                    // ===== 第16兵团(徐州西侧) =====
                    { type: 'INFANTRY', col: 9, row: 7 }, { type: 'INFANTRY', col: 9, row: 7 },
                    { type: 'TANK', col: 7, row: 8 }, { type: 'INFANTRY', col: 7, row: 8 },
                    { type: 'INFANTRY', col: 7, row: 9 }, { type: 'ARTILLERY', col: 7, row: 9 },
                    // ===== 南线·蚌埠守军(第6/8兵团) =====
                    { type: 'INFANTRY', col: 14, row: 19 }, { type: 'INFANTRY', col: 14, row: 19 },
                    { type: 'ARTILLERY', col: 14, row: 19 },
                    { type: 'INFANTRY', col: 15, row: 19 }, { type: 'TANK', col: 15, row: 19 },
                    { type: 'INFANTRY', col: 16, row: 19 }, { type: 'INFANTRY', col: 16, row: 19 },
                    // ===== 淮阴守军 =====
                    { type: 'INFANTRY', col: 18, row: 18 }, { type: 'INFANTRY', col: 18, row: 18 },
                    { type: 'ARTILLERY', col: 19, row: 19 },
                    { type: 'INFANTRY', col: 18, row: 19 },
                    // ===== 海州·连云港守备(第9绥靖区) =====
                    { type: 'TANK', col: 29, row: 5 }, { type: 'INFANTRY', col: 29, row: 5 },
                    { type: 'INFANTRY', col: 29, row: 6 }, { type: 'INFANTRY', col: 29, row: 6 },
                    { type: 'INFANTRY', col: 28, row: 6 },
                    // ===== 南线增援·灵璧方向 =====
                    { type: 'TANK', col: 23, row: 13 }, { type: 'INFANTRY', col: 23, row: 13 }, { type: 'INFANTRY', col: 23, row: 13 },
                    { type: 'LIGHT_ARTILLERY', col: 23, row: 14 },
                    { type: 'INFANTRY', col: 24, row: 14 },
                    // ===== 空军(大郭庄机场) =====
                    { type: 'FIGHTER', col: 20, row: 10 }, { type: 'BOMBER', col: 20, row: 10 },
                    { type: 'FIGHTER', col: 19, row: 9 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },

    // ====================================================================

    // ====================================================================

    // ====================================================================
    // 场景六：天王星行动（斯大林格勒战役）
    // ====================================================================
    {
        id: 'uranus',
        name: '天王星行动',
        subtitle: '斯大林格勒 · 1942.11.19',
        description: '1942年11月19日，苏军南北对进实施钳形合围。伏尔加河仅一箭之隔，崔可夫第62集团军残部坚守西岸废墟寸土不让。德军第6集团军深陷巷战泥潭，两翼罗马尼亚仆从军已闻炮声隆隆。',
        map: {
            cols: 26,
            rows: 18,
            terrainGrid: (() => {
                const R = 18, C = 26;
                const g = Array.from({length: R}, () => new Array(C).fill('G'));

                // === Don River: 1 cell wide NW→S, bridges at rows 4,8,12 ===
                const donMain = [
                    [0,4],[1,4],[2,5],[3,5],
                    [5,6],[6,7],[7,7],
                    [9,8],[10,9],[12,11],
                    [13,11],[14,11],[16,13],[17,13],
                ];
                const donWide = [
                    [2,6],[3,6],[5,7],[10,8],[10,10],[13,12],[14,12],[16,12],
                ];

                // === Volga River: 1 cell at col=17, bridges at rows 2,9,15 ===
                const volga = [
                    [0,17],[1,17],[3,17],[4,17],[5,17],
                    [6,17],[7,17],[8,17],
                    [10,17],[11,17],[12,17],[13,17],
                    [14,17],[16,17],[17,17],
                ];
                const volgaWide = [
                    [0,18],[1,18],[3,18],[7,18],[8,18],
                ];

                // === Stalingrad ruins: west bank cols 13-16 rows 4-13 ===
                const ruins = [
                    [4,14],[4,15],
                    [5,13],[5,14],[5,15],[5,16],
                    [6,12],[6,13],[6,14],[6,15],[6,16],
                    [7,12],[7,13],[7,14],[7,15],[7,16],
                    [8,12],[8,13],[8,14],[8,15],[8,16],
                    [9,12],[9,13],[9,14],[9,15],[9,16],
                    [10,12],[10,13],[10,14],[10,15],[10,16],
                    [11,12],[11,13],[11,14],[11,15],[11,16],
                    [12,13],[12,14],[12,15],[12,16],
                    [13,14],[13,15],[13,16],
                ];

                // === Forests ===
                const forests = [
                    [1,2],[2,1],[2,3],[3,2],[5,2],[6,3],[7,1],[8,3],
                    [1,6],[2,7],[3,8],[5,8],[6,5],[7,5],
                    [8,6],[9,6],[11,7],[12,8],
                    [14,9],[14,10],[16,11],
                    [3,11],[4,11],[4,13],[6,10],[8,11],[10,11],
                    [12,10],[13,9],
                    [0,19],[1,19],[2,19],[3,19],[4,19],
                    [5,19],[6,19],[7,19],[8,19],[10,19],[11,19],
                    [12,19],[13,19],[14,19],[15,19],[16,19],[17,19],
                    [0,1],[0,13],[0,22],[16,1],[17,1],[17,3],
                    [14,14],[16,16],[17,16],
                    [10,4],[11,1],[13,6],[16,7],[0,9],
                    [15,22],[12,22],[8,23],[6,22],[3,23],
                ];

                for (const [r,c] of [...donMain,...donWide]) { if (r>=0&&r<R&&c>=0&&c<C) g[r][c]='W'; }
                for (const [r,c] of volga) { if (r>=0&&r<R&&c>=0&&c<C) g[r][c]='W'; }
                for (const [r,c] of volgaWide) { if (r>=0&&r<R&&c>=0&&c<C) g[r][c]='W'; }
                for (const [r,c] of ruins) { if (r>=0&&r<R&&c>=0&&c<C&&g[r][c]==='G') g[r][c]='M'; }
                for (const [r,c] of forests) { if (r>=0&&r<R&&c>=0&&c<C&&g[r][c]==='G') g[r][c]='F'; }

                return g.map(row => row.join(''));
            })(),
            fixedTiles: [
                { col: 16, row:  9, cityType: 'base', baseOwner: 1, owner: 1 },
                { col: 15, row:  6, cityType: 'industrial', owner: 1 },
                { col: 15, row:  9, cityType: 'industrial', owner: 1 },
                { col: 16, row:  7, cityType: 'industrial', owner: 1 },
                { col: 16, row:  8, cityType: 'missile', owner: 1 },
                { col: 16, row: 10, cityType: 'metropolis', owner: 1 },
                { col: 14, row:  7, cityType: 'airport', owner: 1 },
                { col: 15, row: 16, cityType: 'airport', owner: 1 },
                { col: 13, row:  4, cityType: 'airport', owner: 1 },
                { col:  4, row:  7, cityType: 'airport', owner: 1 },
                { col:  7, row:  3, cityType: 'normal', owner: 1 },
                { col:  3, row:  1, cityType: 'normal', owner: 1 },
                { col:  8, row:  8, cityType: 'normal', owner: 1 },
                { col: 16, row: 13, cityType: 'normal', owner: 1 },
                
                { col:  2, row:  5, cityType: 'normal', owner: 1 },
                { col: 14, row:  5, cityType: 'normal', owner: 1 },
                { col:  6, row: 10, cityType: 'normal', owner: 1 },
                { col:  3, row: 13, cityType: 'normal', owner: 1 },                      // 科捷利尼科沃·第4装集预备队
                { col: 13, row: 14, cityType: 'industrial', owner: 1 },                      // 罗马尼亚第4集团军防线
                { col:  1, row: 15, cityType: 'normal', owner: 1 },                       // 顿河西岸补给站
                { col: 24, row:  9, cityType: 'base', baseOwner: 0, owner: 0 },
                { col:  9, row:  3, cityType: 'airport', owner: 0 },
                { col: 11, row:  4, cityType: 'normal', owner: 0 },
                { col: 18, row: 12, cityType: 'industrial', owner: 0 },
                { col: 20, row: 15, cityType: 'airport', owner: 0 },
                { col: 23, row: 11, cityType: 'industrial', owner: 0 },
                { col: 12, row:  1, cityType: 'normal', owner: 0 },
                { col: 20, row:  9, cityType: 'supply', owner: 0 },
                { col: 18, row:  2, cityType: 'normal', owner: 0 },
                { col: 22, row:  4, cityType: 'normal', owner: 0 },
                { col: 24, row:  3, cityType: 'airport', owner: 0 },
                { col: 14, row:  3, cityType: 'normal', owner: 0 },
                { col: 21, row:  2, cityType: 'normal', owner: 0 },
                { col: 24, row: 15, cityType: 'normal', owner: 0 },
                { col: 19, row:  7, cityType: 'normal', owner: 0 },
                { col: 12, row:  5, cityType: 'normal', owner: 1 },
                { col: 22, row: 16, cityType: 'normal', owner: 0 },
                { col:  9, row: 12, cityType: 'normal', owner: 1 },
                { col: 10, row:  9, cityType: 'industrial', owner: 1 },
                { col: 10, row:  6, cityType: 'industrial', owner: 1 },
                { col: 10, row: 15, cityType: 'airport', owner: 1 },
                { col:  6, row: 15, cityType: 'industrial', owner: 1 },
                { col:  1, row:  9, cityType: 'industrial', owner: 1 },
                { col: 11, row: 11, cityType: 'normal', owner: 1 },
                { col: 17, row: 15, cityType: 'normal', owner: 0 },
            ],
        },
        players: {
            red: {
                name: '苏军',
                gold: 3200,
                incomeMultiplier: 1/2,
                morale: 35,
                sideLabel: '西南方面军 · 顿河方面军 · 斯大林格勒方面军',
                aiPersonality: 'ARMOR_RUSH',
                talentLevels: { armor: 2, infantry: 2, artillery: 3, speech: 2 },
                startingUnits: [
{ type:'INFANTRY', col:14, row: 8, veteran:1 },
{ type:'INFANTRY', col:14, row: 8, veteran:1 },
{ type:'INFANTRY', col:14, row: 8, veteran:1 },
{ type:'INFANTRY', col:15, row: 8, veteran:1 },
{ type:'INFANTRY', col:15, row: 8, veteran:1 },
{ type:'INFANTRY', col:14, row: 9, veteran:1 },
{ type:'INFANTRY', col:14, row: 9, veteran:1 },
{ type:'INFANTRY', col:14, row: 9, veteran:1 },
{ type:'COMMANDO', col:15, row: 8 },
{ type:'COMMANDO', col:15, row: 9 },
{ type:'INFANTRY', col:19, row: 7 },
{ type:'INFANTRY', col:19, row: 7 },
{ type:'INFANTRY', col:19, row: 7 },
{ type:'INFANTRY', col:20, row: 7 },
{ type:'INFANTRY', col:20, row: 7 },
{ type:'HOWITZER', col:20, row: 7 },
{ type:'INFANTRY', col:19, row: 8 },
{ type:'INFANTRY', col:19, row: 8 },
{ type:'INFANTRY', col:19, row: 8 },
{ type:'INFANTRY', col:20, row: 8 },
{ type:'INFANTRY', col:20, row: 8 },
{ type:'LIGHT_ARTILLERY', col:20, row: 8 },
{ type:'COMMANDO', col:21, row: 8 },
{ type:'INFANTRY', col:19, row: 9 },
{ type:'INFANTRY', col:19, row: 9 },
{ type:'INFANTRY', col:19, row: 9 },
{ type:'INFANTRY', col:20, row: 9 },
{ type:'INFANTRY', col:20, row: 9 },
{ type:'HOWITZER', col:21, row: 9 },
{ type:'COMMANDO', col:21, row: 9 },
{ type:'INFANTRY', col:19, row:10 },
{ type:'INFANTRY', col:19, row:10 },
{ type:'INFANTRY', col:19, row:10 },
{ type:'INFANTRY', col:20, row:10 },
{ type:'INFANTRY', col:20, row:10 },
{ type:'HOWITZER', col:20, row:10 },
{ type:'INFANTRY', col:19, row:11 },
{ type:'INFANTRY', col:19, row:11 },
{ type:'ARTILLERY', col:21, row: 7 },
{ type:'ARTILLERY', col:21, row:10 },
{ type:'LIGHT_ARTILLERY', col:19, row:11 },
{ type:'SUPPLY_TRUCK', col:22, row: 9 },
{ type:'FIGHTER', col:22, row: 8 },
{ type:'FIGHTER', col:22, row:10 },
{ type:'HEAVY_TANK', col:10, row: 2 },
{ type:'HEAVY_TANK', col:10, row: 2 },
{ type:'HEAVY_TANK', col:10, row: 2 },
{ type:'HEAVY_TANK', col: 9, row: 3 },
{ type:'HEAVY_TANK', col: 9, row: 3 },
{ type:'TANK', col: 9, row: 2 },
{ type:'TANK', col: 9, row: 2 },
{ type:'TANK', col:11, row: 2 },
{ type:'TANK', col:11, row: 2 },
{ type:'TANK', col:11, row: 2 },
{ type:'TANK', col: 8, row: 4 },
{ type:'TANK', col: 8, row: 4 },
{ type:'TANK', col: 8, row: 4 },
{ type:'TANK', col: 5, row: 5 },
{ type:'INFANTRY', col:10, row: 1 },
{ type:'INFANTRY', col:10, row: 1 },
{ type:'INFANTRY', col: 9, row: 3 },
{ type:'INFANTRY', col: 9, row: 2 },
{ type:'INFANTRY', col: 8, row: 3 },
{ type:'INFANTRY', col: 8, row: 3 },
{ type:'INFANTRY', col:11, row: 3 },
{ type:'INFANTRY', col:11, row: 3 },
{ type:'INFANTRY', col: 7, row: 4 },
{ type:'INFANTRY', col: 7, row: 4 },
{ type:'HOWITZER', col: 9, row: 4 },
{ type:'HOWITZER', col: 9, row: 4 },
{ type:'HOWITZER', col: 8, row: 5 },
{ type:'LIGHT_ARTILLERY', col:10, row: 3 },
{ type:'LIGHT_ARTILLERY', col:11, row: 4 },
{ type:'TANK', col:11, row: 4 },
{ type:'ARTILLERY', col:12, row: 2 },
{ type:'ARTILLERY', col: 8, row: 5 },
{ type:'COMMANDO', col: 8, row: 2 },
{ type:'COMMANDO', col: 7, row: 3 },
{ type:'INFANTRY', col: 7, row: 3 },
{ type:'FIGHTER', col:12, row: 1 },
{ type:'FIGHTER', col:13, row: 2 },
{ type:'BOMBER', col:13, row: 1 },
{ type:'TANK', col:14, row: 4 },
{ type:'TANK', col:14, row: 4 },
{ type:'TANK', col:15, row: 4 },
{ type:'INFANTRY', col:13, row: 3 },
{ type:'INFANTRY', col:13, row: 3 },
{ type:'INFANTRY', col:13, row: 3 },
{ type:'INFANTRY', col:14, row: 3 },
{ type:'INFANTRY', col:14, row: 3 },
{ type:'HEAVY_TANK', col:14, row: 3 },
{ type:'INFANTRY', col:15, row: 3 },
{ type:'INFANTRY', col:15, row: 3 },
{ type:'ARTILLERY', col:15, row: 4 },
{ type:'ARTILLERY', col:14, row: 5 },
{ type:'HEAVY_TANK', col:19, row:12 },
{ type:'HEAVY_TANK', col:19, row:12 },
{ type:'HEAVY_TANK', col:20, row:12 },
{ type:'TANK', col:19, row:13 },
{ type:'TANK', col:19, row:13 },
{ type:'TANK', col:20, row:13 },
{ type:'TANK', col:20, row:13 },
{ type:'TANK', col:21, row:13 },
{ type:'TANK', col:21, row:13 },
{ type:'INFANTRY', col:19, row:14 },
{ type:'INFANTRY', col:19, row:14 },
{ type:'INFANTRY', col:19, row:14 },
{ type:'INFANTRY', col:20, row:14 },
{ type:'INFANTRY', col:20, row:14 },
{ type:'INFANTRY', col:21, row:14 },
{ type:'INFANTRY', col:21, row:14 },
{ type:'INFANTRY', col:18, row:13 },
{ type:'INFANTRY', col:18, row:13 },
{ type:'INFANTRY', col:18, row:13 },
{ type:'INFANTRY', col:18, row:12 },
{ type:'HOWITZER', col:20, row:14 },
{ type:'HOWITZER', col:19, row:15 },
{ type:'LIGHT_ARTILLERY', col:20, row:12 },
{ type:'LIGHT_ARTILLERY', col:21, row:14 },
{ type:'ARTILLERY', col:18, row:12 },
{ type:'ARTILLERY', col:20, row:15 },
{ type:'COMMANDO', col:21, row:13 },
{ type:'COMMANDO', col:22, row:14 },
{ type:'FIGHTER', col:20, row:15 },
{ type:'BOMBER', col:23, row: 3 },
{ type:'BOMBER', col:24, row: 4 },
{ type:'HEAVY_TANK', col:12, row: 2, veteran:2, general:true, veteran:2 },
{ type:'HEAVY_TANK', col:16, row:15 },
{ type:'TANK', col:16, row:15 },
{ type:'COMMANDO', col:16, row:15 },
{ type:'HOWITZER', col:18, row:14 },
{ type:'INFANTRY', col:18, row:14 },
{ type:'INFANTRY', col:18, row:14 },
{ type:'HOWITZER', col:18, row:15 },
{ type:'INFANTRY', col:18, row:15 },
{ type:'INFANTRY', col:18, row:15 },
{ type:'INFANTRY', col:18, row: 2 },
{ type:'INFANTRY', col:18, row: 2 },
{ type:'HEAVY_TANK', col:18, row: 2 },
{ type:'INFANTRY', col:17, row:15 },
{ type:'INFANTRY', col:17, row:15 },
{ type:'LIGHT_ARTILLERY', col:17, row:15 },
{ type:'HEAVY_TANK', col:16, row:16 },
{ type:'TANK', col:16, row:16 },
{ type:'COMMANDO', col:16, row:16 },
                ],
            },
            blue: {
                name: '轴心国',
                gold: 3800,
                incomeMultiplier: 1/2,
                morale: 40,
                sideLabel: '第6集团军 · 第4装甲集团军 · 罗马尼亚军团',
                aiPersonality: 'SIEGE',
                talentLevels: { armor: 2, aviation: 2, infantry: 2, economy: 2, speech: 1 },
                startingUnits: [
{ type:'HEAVY_TANK', col:15, row: 5, veteran:1 },
{ type:'HEAVY_TANK', col:15, row: 5, veteran:1 },
{ type:'TANK', col:16, row: 6 },
{ type:'TANK', col:16, row: 6 },
{ type:'TANK', col:16, row: 6 },
{ type:'TANK', col:12, row: 8 },
{ type:'TANK', col:12, row: 8 },
{ type:'TANK', col:12, row: 8 },
{ type:'TANK', col:14, row: 6 },
{ type:'TANK', col:14, row: 6 },
{ type:'INFANTRY', col:15, row: 6, veteran:1 },
{ type:'INFANTRY', col:15, row: 6, veteran:1 },
{ type:'INFANTRY', col:15, row: 6, veteran:1 },
{ type:'INFANTRY', col:16, row: 7, veteran:1 },
{ type:'INFANTRY', col:16, row: 7, veteran:1 },
{ type:'INFANTRY', col:16, row: 7, veteran:1 },
{ type:'INFANTRY', col:14, row: 6 },
{ type:'INFANTRY', col:13, row: 6 },
{ type:'INFANTRY', col:13, row: 6 },
{ type:'INFANTRY', col:13, row: 6 },
{ type:'INFANTRY', col:13, row: 5 },
{ type:'HEAVY_TANK', col:13, row: 5, veteran:1 },
{ type:'ARTILLERY', col:15, row: 7 },
{ type:'HEAVY_TANK', col:15, row: 7, veteran:1 },
{ type:'HEAVY_TANK', col:15, row: 7, veteran:1 },
{ type:'HEAVY_TANK', col:16, row: 8, veteran:1 },
{ type:'HEAVY_TANK', col:16, row: 8, veteran:1 },
{ type:'HEAVY_TANK', col:16, row: 8, veteran:1 },
{ type:'HEAVY_TANK', col:16, row: 9 },
{ type:'TANK', col:16, row: 9 },
{ type:'HOWITZER', col:16, row: 9 },
{ type:'TANK', col:13, row: 8 },
{ type:'TANK', col:13, row: 8 },
{ type:'SUPPLY_TRUCK', col:17, row: 9, veteran:2 },
{ type:'HEAVY_TANK', col:17, row: 9, veteran:2 },
{ type:'INFANTRY', col:15, row: 9, veteran:1 },
{ type:'INFANTRY', col:15, row: 9, veteran:1 },
{ type:'INFANTRY', col:13, row: 8 },
{ type:'INFANTRY', col:13, row: 7 },
{ type:'INFANTRY', col:13, row: 7 },
{ type:'INFANTRY', col:13, row: 9 },
{ type:'INFANTRY', col:13, row: 9 },
{ type:'INFANTRY', col:13, row: 9 },
{ type:'INFANTRY', col:14, row:10 },
{ type:'INFANTRY', col:14, row:10 },
{ type:'INFANTRY', col:14, row:10 },
{ type:'INFANTRY', col:15, row:10, veteran:1 },
{ type:'INFANTRY', col:15, row:10, veteran:1 },
{ type:'ARTILLERY', col:16, row:10 },
{ type:'TANK', col:17, row: 9, veteran:2 },
{ type:'COMMANDO', col:16, row:10 },
{ type:'SUPPLY_TRUCK', col:16, row:10 },
{ type:'HEAVY_TANK', col:15, row:11 },
{ type:'TANK', col:16, row:11 },
{ type:'TANK', col:16, row:11 },
{ type:'INFANTRY', col:16, row:11, veteran:1 },
{ type:'INFANTRY', col:15, row:11, veteran:1 },
{ type:'INFANTRY', col:15, row:11 },
{ type:'INFANTRY', col:15, row:10 },
{ type:'INFANTRY', col:14, row:11 },
{ type:'INFANTRY', col:13, row:10 },
{ type:'INFANTRY', col:13, row:10 },
{ type:'INFANTRY', col:13, row:11 },
{ type:'COMMANDO', col:13, row:10 },
{ type:'INFANTRY', col:14, row: 7 },
{ type:'INFANTRY', col:14, row: 7 },
{ type:'INFANTRY', col:13, row: 4 },
{ type:'ARTILLERY', col:13, row: 5 },
{ type:'HEAVY_TANK', col: 3, row:12, veteran:1 },
{ type:'HEAVY_TANK', col: 3, row:12, veteran:1 },
{ type:'HEAVY_TANK', col: 2, row:13, veteran:1 },
{ type:'TANK', col: 3, row:14 },
{ type:'TANK', col: 3, row:14 },
{ type:'TANK', col: 4, row:13 },
{ type:'TANK', col: 4, row:13 },
{ type:'INFANTRY', col: 3, row:13 },
{ type:'INFANTRY', col: 4, row:12 },
{ type:'INFANTRY', col: 2, row:14 },
{ type:'INFANTRY', col: 2, row:14 },
{ type:'INFANTRY', col: 4, row:14 },
{ type:'INFANTRY', col: 4, row:14 },
{ type:'INFANTRY', col: 2, row:15 },
{ type:'ARTILLERY', col: 3, row:15 },
{ type:'HOWITZER', col: 1, row:14 },
{ type:'FIGHTER', col:14, row: 7 },
{ type:'FIGHTER', col:13, row: 4 },
{ type:'FIGHTER', col:15, row: 5 },
{ type:'BOMBER', col:13, row: 7 },
{ type:'BOMBER', col:13, row: 4 },
{ type:'BOMBER', col: 4, row: 7 },
{ type:'INFANTRY', col: 6, row: 1 },
{ type:'LIGHT_ARTILLERY', col: 6, row: 1 },
{ type:'TANK', col: 6, row: 1 },
{ type:'INFANTRY', col: 5, row: 4 },
{ type:'INFANTRY', col: 5, row: 4 },
{ type:'INFANTRY', col: 5, row: 4 },
{ type:'INFANTRY', col: 6, row: 4 },
{ type:'INFANTRY', col: 6, row: 4 },
{ type:'INFANTRY', col: 8, row: 5 },
{ type:'INFANTRY', col: 6, row: 4 },
{ type:'ARTILLERY', col: 7, row: 4 },
{ type:'LIGHT_ARTILLERY', col: 5, row: 5 },
{ type:'INFANTRY', col: 3, row: 1 },
{ type:'INFANTRY', col: 3, row: 1 },
{ type:'INFANTRY', col: 2, row: 2 },
{ type:'INFANTRY', col: 2, row: 2 },
{ type:'INFANTRY', col: 4, row: 2 },
{ type:'INFANTRY', col: 3, row: 3 },
{ type:'INFANTRY', col:13, row:13 },
{ type:'INFANTRY', col:14, row:13 },
{ type:'INFANTRY', col:15, row:13 },
{ type:'INFANTRY', col:16, row:13 },
{ type:'LIGHT_ARTILLERY', col:13, row:14 },
{ type:'INFANTRY', col:14, row:14 },
{ type:'TANK', col:15, row:14 },
{ type:'INFANTRY', col:15, row:14 },
{ type:'INFANTRY', col:14, row:15 },
{ type:'INFANTRY', col:15, row:15 },
{ type:'LIGHT_ARTILLERY', col:14, row:13 },
{ type:'INFANTRY', col:14, row:16 },
{ type:'INFANTRY', col:16, row:14 },
{ type:'LIGHT_ARTILLERY', col:15, row:16 },
{ type:'INFANTRY', col: 9, row: 8 },
{ type:'INFANTRY', col: 9, row: 8 },
{ type:'INFANTRY', col: 7, row: 9 },
{ type:'INFANTRY', col: 7, row: 9 },
{ type:'INFANTRY', col: 7, row:10 },
{ type:'INFANTRY', col: 7, row:10 },
{ type:'TANK', col: 7, row: 8 },
{ type:'TANK', col: 8, row: 7 },
{ type:'ARTILLERY', col: 8, row: 8 },
{ type:'HEAVY_TANK', col: 1, row:15 },
{ type:'HEAVY_TANK', col: 1, row:15 },
{ type:'TANK', col: 2, row:16 },
{ type:'TANK', col: 2, row:16 },
{ type:'INFANTRY', col: 1, row:16 },
{ type:'INFANTRY', col: 1, row:16 },
{ type:'INFANTRY', col: 3, row:16 },
{ type:'INFANTRY', col: 3, row:16 },
{ type:'HOWITZER', col: 2, row:14 },
{ type:'ARTILLERY', col: 1, row:14 },
{ type:'INFANTRY', col: 4, row: 7 },
{ type:'INFANTRY', col: 4, row: 7 },
{ type:'INFANTRY', col: 2, row: 5 },
{ type:'INFANTRY', col: 2, row: 5 },
{ type:'SUPPLY_TRUCK', col:18, row:10, veteran:2 },
{ type:'HEAVY_TANK', col:18, row:10, general:true, veteran:3 },
{ type:'HEAVY_TANK', col:18, row:10, veteran:3 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },
    // ====================================================================
    // 场景七：阿登反击战 (Battle of the Bulge)
    // ====================================================================
    // ====================================================================
    // 场景七：阿登反击战 (Battle of the Bulge)
    // ====================================================================
    {
        id: 'ardennes',
        name: '阿登反击战',
        subtitle: '守望莱茵行动 · 突出部 1944',
        description: '1944年12月16日，德军在西线发动最后一次大规模进攻——"守望莱茵"行动。25万德军、1000辆坦克在浓雾掩护下穿越阿登密林，突袭兵力薄弱的美军防线。巴斯托涅被围，101空降师死守不退；巴顿第3集团军90度转向，3天行军100英里驰援。德军燃料耗尽，攻势在马斯河前止步——这是西线最惨烈的突出部血战。',
        map: {
            cols: 26,
            rows: 18,
            terrainGrid: (() => {
                const rows = [
                    "MMMMMFFFFFFFFFFFFFFFFFFMMM",
                    "MMMMMFFFGGFFFGGFFFFFFFFMMM",
                    "MMMMMFFFFFGGGGFFFFFFFFFMMM",
                    "FFWWWFMMFFGGGGGGGGFFFFFFGF",
                    "FFWWFFMMFFGGGGGGGGFFFFFFFF",
                    "FFWWWFFFFFFFFGGGGGFFFFFFFF",
                    "FFFWWFFFFFFFFGGGGGGFFFGFFF",
                    "FFFWWFFFFFFFFFGGGGGMMMFFFF",
                    "FFFWWFFFFFFFGGGGGGGMMMFFFF",
                    "FFGGGFFFFFFFGGGGGGGMMMFFGF",
                    "FFFWWFFFFFFFGGGGGGGMMMFFFF",
                    "FFWWWFFFFFFFFFGGGGGFFFFFFF",
                    "FFFWWFFFFFFFFGGGGGGGFFFGFF",
                    "FFFWWFFFFFFFFGGGGGGGFFFFFG",
                    "FFGGGFFFFFFFFGGGGGGGGFFFFF",
                    "FFFWWFFFFFFFFGGGGGGGGFMMMF",
                    "FFWWWFFFFFFFFGGGGGGGGFMMMF",
                    "FFWWWWFFFFFFFFFFFFFFFFMMMF",
                ];
                return _grid(18, 26, (c, r) => rows[r][c] || 'G');
            })(),
            fixedTiles: [
                // ===== 德军城市 (Red, owner:0) — 东侧起始区 =====
                { col: 24, row:  9, cityType: 'base',    baseOwner: 0, owner: 0 },
                { col: 22, row:  6, cityType: 'industrial', owner: 0 },
                { col: 23, row: 12, cityType: 'airport',    owner: 0 },
                { col: 25, row: 13, cityType: 'missile',    owner: 0 },
                { col: 24, row:  3, cityType: 'normal',     owner: 0 },
                { col: 24, row:  7, cityType: 'normal',     owner: 0 },
                { col: 24, row: 11, cityType: 'normal',     owner: 0 },
                { col: 23, row: 15, cityType: 'normal',     owner: 0 },
                { col: 19, row:  5, cityType: 'normal',     owner: 0 },
                { col: 18, row:  9, cityType: 'normal',     owner: 0 },

                // ===== 盟军城市 (Blue, owner:1) — 西侧防御区 =====
                { col:  0, row:  9, cityType: 'base',    baseOwner: 1, owner: 1 },
                { col:  5, row:  8, cityType: 'normal',     owner: 1 },
                { col:  5, row:  5, cityType: 'airport',    owner: 1 },
                { col: 13, row:  9, cityType: 'supply',     owner: 1 },
                { col: 16, row:  7, cityType: 'industrial', owner: 1 },
                { col: 17, row:  4, cityType: 'normal',     owner: 1 },
                { col: 17, row: 11, cityType: 'normal',     owner: 1 },
                { col: 20, row: 15, cityType: 'metropolis', owner: 1 },
                { col: 14, row:  2, cityType: 'normal',     owner: 1 },
                { col:  6, row: 10, cityType: 'normal',     owner: 1 },
                { col: 13, row:  5, cityType: 'normal',     owner: 1 },
            ],
        },
        players: {
            red: {
                name: '德军',
                gold: 5500,
                incomeMultiplier: 0.7,
                morale: 65,
                sideLabel: 'B集团军群 · 守望莱茵行动',
                aiPersonality: 'ARMOR_RUSH',
                talentLevels: { armor: 3, artillery: 2, infantry: 1, speech: 2, economy: 1 },
                startingUnits: [
                    // == Kampfgruppe Peiper — 6th SS Panzer (Northern Thrust) ==
                    { type: 'HEAVY_TANK', col: 20, row: 6, general: true, veteran: 2 },
                    { type: 'HEAVY_TANK', col: 19, row: 5, veteran: 2 },
                    { type: 'HEAVY_TANK', col: 19, row: 10, veteran: 2 },
                    { type: 'HEAVY_TANK', col: 18, row: 5, veteran: 2 },
                    { type: 'HEAVY_TANK', col: 20, row: 15, veteran: 2 },

                    // == Panzer Spearheads (Panther / Pz IV) ==
                    { type: 'TANK', col: 20, row: 8, veteran: 1 },
                    { type: 'TANK', col: 21, row: 3, veteran: 1 },
                    { type: 'TANK', col: 21, row: 8, veteran: 1 },
                    { type: 'TANK', col: 20, row: 10, veteran: 1 },
                    { type: 'TANK', col: 19, row: 4, veteran: 1 },
                    { type: 'TANK', col: 18, row: 10, veteran: 1 },

                    // == Forward Shock Units (night assault across Our River) ==
                    { type: 'TANK', col: 18, row: 9, veteran: 1 },
                    { type: 'TANK', col: 18, row: 9, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 5, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 5, veteran: 1 },
                    { type: 'INFANTRY', col: 18, row: 9, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 7, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 7 },
                    { type: 'INFANTRY', col: 20, row: 11, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 11, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 13, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 13, veteran: 1 },

                    // == Artillery Support ==
                    { type: 'ARTILLERY', col: 20, row: 5, veteran: 1 },
                    { type: 'ARTILLERY', col: 19, row: 6 },
                    { type: 'ARTILLERY', col: 19, row: 8 },
                    { type: 'ARTILLERY', col: 20, row: 9 },
                    { type: 'HOWITZER', col: 21, row: 5, veteran: 1 },

                    // == Assault Guns (StuG III) ==
                    { type: 'LIGHT_ARTILLERY', col: 19, row: 6, veteran: 1 },
                    { type: 'LIGHT_ARTILLERY', col: 20, row: 4 },
                    { type: 'LIGHT_ARTILLERY', col: 18, row: 11 },

                    // == Volksgrenadier / Panzergrenadier (Elite Infantry) ==
                    { type: 'INFANTRY', col: 20, row: 8, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 7, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 2, veteran: 1 },
                    { type: 'INFANTRY', col: 21, row: 3, veteran: 1 },
                    { type: 'INFANTRY', col: 21, row: 7, veteran: 1 },
                    { type: 'INFANTRY', col: 19, row: 9, veteran: 1 },
                    { type: 'INFANTRY', col: 22, row: 6, veteran: 1 },
                    { type: 'INFANTRY', col: 22, row: 8, veteran: 1 },
                    { type: 'INFANTRY', col: 22, row: 9, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 15, veteran: 1 },
                    { type: 'INFANTRY', col: 20, row: 15, veteran: 1 },

                    // == Regular Infantry Divisions ==
                    { type: 'INFANTRY', col: 21, row: 2 },
                    { type: 'INFANTRY', col: 21, row: 9 },
                    { type: 'INFANTRY', col: 20, row: 11 },
                    { type: 'INFANTRY', col: 22, row: 4 },
                    { type: 'INFANTRY', col: 21, row: 11 },
                    { type: 'INFANTRY', col: 21, row: 12 },
                    { type: 'INFANTRY', col: 20, row: 13 },

                    // == Base Garrison (Eifel rear guard) ==
                    { type: 'INFANTRY', col: 24, row: 9 },
                    { type: 'INFANTRY', col: 24, row: 9 },
                    { type: 'INFANTRY', col: 24, row: 10 },
                    { type: 'INFANTRY', col: 25, row: 11 },

                    // == Luftwaffe ==
                    { type: 'FIGHTER', col: 22, row: 12 },

                    // == Brandenburgers (Stealth Infiltration) ==
                    { type: 'COMMANDO', col: 20, row: 5 },
                    { type: 'COMMANDO', col: 17, row: 10 },

                    // == Fuel Supply Convoy ==
                    { type: 'SUPPLY_TRUCK', col: 20, row: 7 },
                ],
            },
            blue: {
                name: '盟军',
                gold: 1500,
                morale: 30,
                sideLabel: '第1/3集团军 · 巴斯托涅防线',
                aiPersonality: 'GUERRILLA',
                talentLevels: { infantry: 3, aviation: 2, economy: 1, artillery: 1 },
                startingUnits: [
                    // == Bastogne Garrison (101st Airborne) ==
                    { type: 'INFANTRY', col: 13, row: 9, general: true, veteran: 2 },
                    { type: 'INFANTRY', col: 13, row: 9, veteran: 2 },
                    { type: 'INFANTRY', col: 13, row: 9, veteran: 2 },
                    { type: 'INFANTRY', col: 12, row: 9, veteran: 2 },
                    { type: 'ARTILLERY', col: 13, row: 8 },
                    { type: 'LIGHT_ARTILLERY', col: 12, row: 10, veteran: 1 },

                    // == St. Vith Defense ==
                    { type: 'INFANTRY', col: 15, row: 6, veteran: 1 },
                    { type: 'INFANTRY', col: 15, row: 6, veteran: 1 },
                    { type: 'TANK', col: 15, row: 6 },
                    { type: 'ARTILLERY', col: 14, row: 7 },

                    // == Northern Flank (Elsenborn / Monschau / Malmedy) ==
                    { type: 'INFANTRY', col: 17, row: 4, veteran: 1 },
                    { type: 'INFANTRY', col: 16, row: 3 },
                    { type: 'INFANTRY', col: 15, row: 2 },
                    { type: 'INFANTRY', col: 14, row: 1 },
                    { type: 'INFANTRY', col: 18, row: 2 },
                    { type: 'INFANTRY', col: 17, row: 3 },
                    { type: 'LIGHT_ARTILLERY', col: 15, row: 8, veteran: 1 },

                    // == Central Thin Line (28th/106th Infantry) ==
                    { type: 'INFANTRY', col: 16, row: 7 },
                    { type: 'INFANTRY', col: 17, row: 8 },
                    { type: 'INFANTRY', col: 17, row: 10 },
                    { type: 'INFANTRY', col: 16, row: 9 },

                    // == Southern Sector ==
                    { type: 'INFANTRY', col: 17, row: 12, veteran: 1 },
                    { type: 'INFANTRY', col: 16, row: 13 },
                    { type: 'INFANTRY', col: 18, row: 14 },
                    { type: 'INFANTRY', col: 19, row: 13 },
                    { type: 'INFANTRY', col: 18, row: 15 },
                    { type: 'INFANTRY', col: 19, row: 11 },

                    // == Reserves West of Meuse ==
                    { type: 'TANK', col: 0, row: 8 },
                    { type: 'HEAVY_TANK', col: 0, row: 10 },
                    { type: 'ARTILLERY', col: 0, row: 7 },
                    { type: 'LIGHT_ARTILLERY', col: 3, row: 9, veteran: 1 },

                    // == Support ==
                    { type: 'COMMANDO', col: 16, row: 9 },
                    { type: 'SUPPLY_TRUCK', col: 0, row: 6 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    },

    // ====================================================================
    // 场景八：诺曼底登陆
    // ====================================================================
    {
        id: 'normandy',
        name: '诺曼底登陆',
        subtitle: '霸王行动 · D-Day 1944',
        description: '1944年6月6日，盟军发起史上最大规模两栖登陆。艾森豪威尔指挥盟军远征部队横渡英吉利海峡，在诺曼底五处滩头抢滩；隆美尔的大西洋壁垒严阵以待，博卡日灌木丛将成为装甲部队的噩梦。',
        gameMode: 'naval',
        map: {
            cols: 32,
            rows: 22,
            terrainGrid: (() => {
                const R = 22, C = 32;
                const g = Array.from({length: R}, () => new Array(C).fill('W'));

                // ── 英国南部 ──
                const uk = {
                    0: [0,1,2,3,4,5],
                    1: [0,1,2,3,4,5,6],
                    2: [0,1,2,3,4,5,6],
                    3: [0,1,2,3,4,5],
                    4: [0,1,2,3,4,5,6],
                    5: [0,1,2,3,4],
                    6: [0,1,2,3],
                    7: [0,1],
                };
                for (const [r, cols] of Object.entries(uk))
                    for (const c of cols) g[+r][c] = 'G';

                // ── 科唐坦半岛 ──
                const cotentin = {
                    8: [16,17], 9: [15,16,17,18],
                    10: [14,15,16,17,18], 11: [14,15,16,17,18],
                    12: [15,16,17,18], 13: [16,17], 14: [16,17],
                };
                for (const [r, cols] of Object.entries(cotentin))
                    for (const c of cols) g[+r][c] = 'G';

                // ── 诺曼底海岸线 ──
                const france = {
                    8: [27,28,29,30,31],
                    9: [23,24,25,26,27,28,29,30,31],
                    10: [21,22,23,24,25,26,27,28,29,30,31],
                    11: [21,22,23,24,25,26,27,28,29,30,31],
                    12: [19,20,21,22,23,24,25,26,27,28,29,30,31],
                    13: [18,19,20,21,22,23,24,25,26,27,28,29,30,31],
                };
                for (const [r, cols] of Object.entries(france))
                    for (const c of cols) g[+r][c] = 'G';
                for (let r = 14; r < R; r++)
                    for (let c = 18; c < C; c++) g[r][c] = 'G';

                // ── 天然港湾 ──
                g[10][20] = 'W';
                g[12][25] = 'W'; g[12][26] = 'W';
                g[13][27] = 'W'; g[13][28] = 'W'; g[14][28] = 'W';
                g[11][23] = 'W';

                // ── 科唐坦基部 ──
                [[14,17],[15,17],[16,16],[16,17]].forEach(([r,c]) => { if (r<R && c<C) g[r][c] = 'G'; });

                // ── 大西洋壁垒：海岸悬崖 / 混凝土炮台 (M=要塞) ──
                const bunkers = [
                    // 奥克角 (Pointe du Hoc) — 标志性悬崖炮台
                    [10,22],[10,23],[11,22],[12,22],
                    // 奥马哈西崖 (最险峻登陆段)
                    [10,24],[11,23],[11,24],[12,23],
                    // 奥马哈东崖
                    [11,25],[12,24],[12,25],
                    // 黄金/朱诺段零星岸炮
                    [11,27],[12,27],
                    // 科唐坦东岸炮台
                    [9,18],[10,18],[11,18],
                ];
                for (const [r, c] of bunkers) {
                    if (r < R && c < C && g[r][c] === 'G') g[r][c] = 'M';
                }

                // ── 博卡日灌木带 ──
                const bocage = [
                    [13,20],[13,21],[13,22],[13,23],[13,24],
                    [14,20],[14,21],[14,22],[14,23],[14,24],[14,25],
                    [15,20],[15,21],[15,23],[15,24],[16,20],[16,21],
                    [13,26],[13,27],[14,26],[14,27],[14,28],
                    [15,25],[15,26],[15,27],[15,28],
                    [16,25],[16,26],[16,27],
                    [16,22],[16,23],[16,24],
                    [17,21],[17,22],[17,23],[17,24],[17,25],
                    [18,21],[18,22],[18,23],[18,24],
                    [19,21],[19,22],[19,23],[19,24],
                    [20,21],[20,22],[20,23],
                    [17,26],[17,27],[17,28],
                    [18,25],[18,26],[18,27],[18,28],
                    [19,26],[19,27],[19,29],
                    [20,26],[20,27],[20,29],[20,30],
                    [21,25],[21,26],[21,28],[21,29],[21,30],
                ];
                for (const [r, c] of bocage)
                    if (r < R && c < C && g[r][c] === 'G') g[r][c] = 'F';

                const ukForest = [[3,1],[4,2],[2,4]];
                for (const [r, c] of ukForest)
                    if (g[r][c] === 'G') g[r][c] = 'F';

                return g.map(row => row.join(''));
            })(),
            fixedTiles: [
                // === 盟军 — 英国南部军港群 ===
                { col:  3, row:  1, cityType: 'base', baseOwner: 0, owner: 0 }, // SHAEF总指挥部
                { col:  5, row:  1, cityType: 'port', owner: 0 }, // 朴茨茅斯 (Portsmouth) 盟军主力登船港
                { col:  5, row:  4, cityType: 'port', owner: 0 }, // 多佛尔 (Dover) 海峡舰队锚地
                { col:  6, row:  1, cityType: 'port', owner: 0 }, // 福克斯通 (Folkestone) 海峡舰队锚地
                { col:  4, row:  5, cityType: 'port', owner: 0 }, // 南安普顿 (Southampton) 登陆舰队集结地
                { col:  3, row:  6, cityType: 'port', owner: 0 }, // 韦茅斯 (Weymouth) 坦克登陆舰码头
                { col:  3, row:  3, cityType: 'airport', owner: 0 }, // 皇家空军坦米尔基地
                { col:  1, row:  4, cityType: 'airport', owner: 0 }, // 皇家空军中瓦洛普基地
                { col:  4, row:  2, cityType: 'missile', owner: 0 }, // 盟军后勤补给中心
                
                // ================================================================
                // 德军 — 诺曼底防线（均匀分布 • 大量海岸城市 • 盟军舰队可直击）
                // ================================================================
                // 内陆港湾：(23,11) (25,12) (26,12) (27,13) (28,13) (28,14)
                // 以下城市均已避开内陆港湾，沿海城市位于直面海峡的陆块边缘
                { col: 16, row:  14, cityType: 'port', owner: 1 },
                { col: 18, row:  18, cityType: 'port', owner: 1 },
                // —— 科唐坦半岛·西北岸 (cols 14-18, rows 8-10) —— 直面舰队
                { col: 17, row:  8, cityType: 'missile', owner: 1 }, // 科唐坦北岸炮台 — 面海
                { col: 15, row:  9, cityType: 'port', owner: 1 },    // 瑟堡 (Cherbourg) — 深水军港
                { col: 18, row:  9, cityType: 'supply', owner: 1 },  // 巴尔夫勒防御圈 (Barfleur)

                // —— 科唐坦半岛内陆 (cols 16-18, rows 10-12) ——
                { col: 16, row: 10, cityType: 'supply', owner: 1 },  // 瑟堡外围阵地
                { col: 17, row: 11, cityType: 'normal', owner: 1 },  // 瓦洛涅 (Valognes)
                { col: 18, row: 11, cityType: 'port', owner: 1 },    // 圣瓦斯特 (Saint-Vaast) — 东岸港口·面海
                { col: 18, row: 12, cityType: 'supply', owner: 1 },  // 科唐坦南部防线

                // —— 犹他滩头·西侧 (cols 19-21, rows 10-13) —— 海岸直接暴露于舰队
                { col: 19, row: 12, cityType: 'port', owner: 1 },    // 格朗康 (Grandcamp) — 面海
                { col: 21, row: 10, cityType: 'missile', owner: 1 }, // 隆格炮台 (Longues-sur-Mer) — 面海
                { col: 20, row: 13, cityType: 'airport', owner: 1 },  // 滨海伊西尼 (Isigny)
                { col: 21, row: 11, cityType: 'port', owner: 1 },    // 卡朗唐 (Carentan) — 西侧临海

                // —— 奥克角·奥马哈北岸防线 (cols 22-27, rows 8-10) —— ★盟军舰队主要打击对象
                { col: 22, row: 10, cityType: 'normal', owner: 1 },  // 奥克角要塞 (Pointe du Hoc) — 面海悬崖
                { col: 23, row:  9, cityType: 'missile', owner: 1 }, // 奥马哈西岸炮 — 面海
                { col: 25, row:  9, cityType: 'normal', owner: 1 },  // 奥马哈东瞭望哨 — 面海
                { col: 27, row:  8, cityType: 'supply', owner: 1 },  // 黄金滩补给站 — 面海·row8北岸最窄处
                { col: 29, row:  8, cityType: 'normal', owner: 1 },  // 宝剑岸防前哨 — 面海
                { col: 31, row:  8, cityType: 'port', owner: 1 },    // 加来海峡要塞 — 三面环海

                // —— 东侧海峡沿岸 (cols 28-31, rows 10-13) ——
                { col: 28, row: 10, cityType: 'industrial', owner: 1 },  // 滨海贝桑 (Arromanches)
                { col: 26, row: 10, cityType: 'supply', owner: 1 },  // 第352师前指
                { col: 27, row: 11, cityType: 'missile', owner: 1 }, // 黄金朱诺岸炮
                { col: 30, row: 11, cityType: 'normal', owner: 1 },  // 迪耶普海岸 (Dieppe) — 面海
                { col: 30, row: 14, cityType: 'airport', owner: 1 },  // 勒阿弗尔筑垒 (Le Havre) — 面海

                // —— 博卡日内圈·二线防线 (rows 13-15) ——
                { col: 23, row: 13, cityType: 'normal', owner: 1 },  // 贝桑港 (Port-en-Bessin)
                { col: 20, row: 14, cityType: 'supply', owner: 1 },  // 科唐坦南补给站
                { col: 24, row: 15, cityType: 'industrial', owner: 1 },  // 巴约 (Bayeux) — 诺曼底古城

                // —— 纵深内陆 (rows 16-18) ——
                { col: 22, row: 16, cityType: 'metropolis', owner: 1 },  // 圣洛 (Saint-Lô) — 十字路口
                { col: 25, row: 17, cityType: 'normal', owner: 1 },  // 卡昂 (Caen) — 诺曼底首府
                { col: 28, row: 16, cityType: 'normal', owner: 1 },  // 法莱斯 (Falaise)
                { col: 20, row: 17, cityType: 'normal', owner: 1 },  // 库唐斯 (Coutances) — 西南内陆
                { col: 31, row: 17, cityType: 'metropolis', owner: 1 },

                // —— 深远后方·工业与基地 (rows 19-21) ——
                { col: 21, row: 19, cityType: 'airport', owner: 1 },   // 圣洛军用机场
                { col: 23, row: 19, cityType: 'industrial', owner: 1 },// 勒芒工业区
                { col: 25, row: 20, cityType: 'supply', owner: 1 },    // 巴黎后勤中心
                { col: 27, row: 20, cityType: 'industrial', owner: 1 },// 巴黎工业区
                { col: 29, row: 21, cityType: 'base', baseOwner: 1, owner: 1 }, // B集团军群总司令部
            ],
        },
        players: {
            red: {
                name: '盟军',
                gold: 0,
                incomeMultiplier: 1.0,
                morale: 82,
                sideLabel: '盟军远征部队最高司令部 · 艾森豪威尔',
                aiPersonality: 'AIR_BLITZ',
                talentLevels: { navy: 3, infantry: 3, aviation: 2, artillery: 1, armor: 1 },
                startingUnits: [
                    // ============================================================
                    // 皇家海军·联合舰队 — 英吉利海峡制海权 (cols 12-27, rows 5-8)
                    // ============================================================
                    // — 战列舰群 (远程舰炮火力支援, 各滩头各配1-2艘) —
                    { type:'BATTLESHIP', col:14, row:5, veteran:1 }, { type:'BATTLESHIP', col:18, row:5 },
                    { type:'BATTLESHIP', col:22, row:5, veteran:1 }, { type:'BATTLESHIP', col:26, row:5 },
                    // — 巡洋舰群 (中程机动炮火压制) —
                    { type:'CRUISER', col:14, row:6 }, { type:'CRUISER', col:16, row:6 },
                    { type:'CRUISER', col:18, row:7, veteran:1 }, { type:'CRUISER', col:20, row:6 },
                    { type:'CRUISER', col:22, row:7, veteran:1 }, { type:'CRUISER', col:24, row:6 },
                    { type:'CRUISER', col:26, row:7 },
                    // — 驱逐舰群 (近岸掩护·反潜·直接火力支援) —
                    { type:'DESTROYER', col:13, row:5 }, { type:'DESTROYER', col:15, row:6, veteran:1 },
                    { type:'DESTROYER', col:17, row:7 }, { type:'DESTROYER', col:19, row:5 },
                    { type:'DESTROYER', col:20, row:7, veteran:1 }, { type:'DESTROYER', col:21, row:6 },
                    { type:'DESTROYER', col:23, row:5 }, { type:'DESTROYER', col:25, row:7, veteran:1 },
                    { type:'DESTROYER', col:27, row:5 }, { type:'DESTROYER', col:14, row:8 },
                    { type:'DESTROYER', col:22, row:8 }, { type:'DESTROYER', col:25, row:8 },
                    // — 护航航母 (舰载机空中掩护·侦察) —
                    { type:'CARRIER', col:12, row:6 }, { type:'CARRIER', col:19, row:6 },
                    { type:'CARRIER', col:24, row:5 },

                    // ============================================================
                    // 盟军远征空军 — 英国南部机场群 (制空权+战略轰炸)
                    // ============================================================
                    { type:'FIGHTER', col:4, row:3, veteran:2 }, { type:'FIGHTER', col:5, row:3, veteran:1 },
                    { type:'FIGHTER', col:3, row:4, veteran:1 }, { type:'FIGHTER', col:5, row:5, veteran:1 },
                    { type:'FIGHTER', col:2, row:3, veteran:1 }, { type:'FIGHTER', col:6, row:3 },
                    { type:'FIGHTER', col:1, row:5, veteran:1 }, { type:'FIGHTER', col:6, row:5 },
                    { type:'BOMBER', col:4, row:4, veteran:2 }, { type:'BOMBER', col:5, row:4, veteran:1 },
                    { type:'BOMBER', col:3, row:5, veteran:1 }, { type:'BOMBER', col:4, row:6 },
                    { type:'BOMBER', col:5, row:6 }, { type:'BOMBER', col:2, row:5, veteran:1 },
                    { type:'BOMBER', col:6, row:4, veteran:1 }, { type:'BOMBER', col:3, row:7 },

                    // ============================================================
                    // 舰炮支援长程重炮 — 抵近岸边的浮动/牵引炮兵
                    // ============================================================
                    { type:'HOWITZER', col:18, row:8, veteran:1 }, { type:'HOWITZER', col:21, row:8, veteran:1 },
                    { type:'HOWITZER', col:25, row:8, veteran:1 }, { type:'HOWITZER', col:29, row:8, veteran:1 },

                    // ============================================================
                    // 犹他滩头·第7军·第4步兵师 (Utah Beach · cols 19-21)
                    // 三梯队: row7(重装备)→ row8(步炮主力)→ row9(抢滩兵锋)
                    // ============================================================
                    { type:'TANK', col:19, row:7, veteran:1 }, { type:'TANK', col:21, row:7 },
                    { type:'ARTILLERY', col:20, row:7, veteran:1 },
                    { type:'INFANTRY', col:19, row:8, veteran:2 }, { type:'INFANTRY', col:20, row:8, veteran:2 },
                    { type:'INFANTRY', col:21, row:8, veteran:2 }, { type:'INFANTRY', col:20, row:8, veteran:1 },
                    { type:'INFANTRY', col:19, row:9, veteran:1 }, { type:'INFANTRY', col:20, row:9, veteran:1 },
                    { type:'INFANTRY', col:21, row:9, veteran:1 }, { type:'COMMANDO', col:19, row:9, veteran:2 },
                    { type:'LIGHT_ARTILLERY', col:20, row:9, veteran:1 },
                    { type:'INFANTRY', col:18, row:7, veteran:1 },
                    { type:'INFANTRY', col:18, row:7, veteran:1 },
                    { type:'INFANTRY', col:21, row:8, veteran:1 },
                    { type:'INFANTRY', col:24, row:7, veteran:1 },
                    { type:'INFANTRY', col:22, row:8, veteran:1 },
                    { type:'INFANTRY', col:22, row:8, veteran:1 },
                    { type:'INFANTRY', col:19, row:6, veteran:1 },
                    { type:'INFANTRY', col:19, row:6, veteran:1 },
                    { type:'INFANTRY', col:21, row:7, veteran:1 },
                    { type:'INFANTRY', col:21, row:7, veteran:1 },
                    { type:'INFANTRY', col:24, row:6, veteran:1 },
                    { type:'INFANTRY', col:24, row:6, veteran:1 },
                    { type:'INFANTRY', col:27, row:5, veteran:1 },
                    { type:'INFANTRY', col:27, row:5, veteran:1 },
                    { type:'INFANTRY', col:18, row:5, veteran:1 },
                    { type:'INFANTRY', col:18, row:5, veteran:1 },
                    { type:'INFANTRY', col:22, row:7, veteran:1 },
                    { type:'INFANTRY', col:22, row:7, veteran:1 },
                    { type:'INFANTRY', col:24, row:5, veteran:1 },
                    { type:'INFANTRY', col:24, row:5, veteran:1 },
                    { type:'INFANTRY', col:22, row:5, veteran:1 },
                    { type:'INFANTRY', col:22, row:5, veteran:1 },
                    { type:'INFANTRY', col:16, row:6, veteran:1 },
                    { type:'INFANTRY', col:16, row:6, veteran:1 },
                    { type:'INFANTRY', col:26, row:5, veteran:1 },
                    { type:'INFANTRY', col:26, row:5, veteran:1 },
                    { type:'INFANTRY', col:21, row:6, veteran:1 },
                    { type:'INFANTRY', col:21, row:6, veteran:1 },
                    { type:'INFANTRY', col:17, row:7, veteran:1 },
                    { type:'INFANTRY', col:17, row:7, veteran:1 },
                    { type:'INFANTRY', col:23, row:8, veteran:1 },
                    { type:'INFANTRY', col:23, row:8, veteran:1 },
                    { type:'INFANTRY', col:18, row:8, veteran:1 },
                    { type:'INFANTRY', col:18, row:8, veteran:1 },
                    { type:'INFANTRY', col:19, row:8, veteran:1 },
                    { type:'INFANTRY', col:19, row:8, veteran:1 },
                    { type:'INFANTRY', col:19, row:7, veteran:1 },
                    { type:'INFANTRY', col:19, row:7, veteran:1 },
                    { type:'TANK', col:27, row:8, veteran:1 },
                    { type:'INFANTRY', col:27, row:8, veteran:1 },
                    { type:'INFANTRY', col:21, row:9, veteran:1 },
                    { type:'INFANTRY', col:21, row:9, veteran:1 },
                    { type:'INFANTRY', col:28, row:7, veteran:1 },
                    { type:'INFANTRY', col:28, row:7, veteran:1 },
                    { type:'HEAVY_TANK', col:19, row:9 },
                    { type:'HEAVY_TANK', col:23, row:8 },
                    { type:'INFANTRY', col:26, row:7, veteran:1 },
                    { type:'INFANTRY', col:20, row:7, veteran:1 },
                    { type:'INFANTRY', col:20, row:9, veteran:1 },
                    { type:'INFANTRY', col:20, row:8, veteran:1 },
                    { type:'TANK', col:23, row:9, veteran:1 },
                    { type:'INFANTRY', col:23, row:9, veteran:1 },
                    { type:'INFANTRY', col:23, row:9, veteran:1 },
                    { type:'INFANTRY', col:28, row:8, veteran:1 },
                    { type:'INFANTRY', col:30, row:8, veteran:1 },
                    { type:'HEAVY_TANK', col:18, row:9, veteran:1 },
                    { type:'INFANTRY', col:18, row:9, veteran:1 },
                    { type:'INFANTRY', col:18, row:9, veteran:1 },
                    { type:'INFANTRY', col:17, row:8, veteran:1 },
                    { type:'INFANTRY', col:17, row:8, veteran:1 },
                    { type:'INFANTRY', col:17, row:8, veteran:1 },
                    { type:'INFANTRY', col:29, row:7, veteran:1 },
                    { type:'INFANTRY', col:29, row:7, veteran:1 },
                    { type:'INFANTRY', col:30, row:7, veteran:1 },
                    { type:'INFANTRY', col:30, row:7, veteran:1 },
                    { type:'INFANTRY', col:27, row:9, veteran:1 },
                    { type:'INFANTRY', col:27, row:9, veteran:1 },
                    
                    


                    // ========== 奥克角火力禁区 (cols 22-23 悬崖绝壁, 不直接登陆) ==========

                    // ============================================================
                    // 奥马哈滩头·第5军·第1师 & 第29师 (Omaha · cols 24-26) ★血战滩头
                    // 德军第352师重兵设防, 盟军承受最惨烈伤亡
                    // ============================================================
                    { type:'TANK', col:24, row:7 }, { type:'TANK', col:26, row:7 },
                    { type:'HEAVY_TANK', col:25, row:7, general:true, veteran:2 }, // 第5军·布雷德利将军
                    { type:'ARTILLERY', col:25, row:7, veteran:1 }, { type:'LIGHT_ARTILLERY', col:24, row:7 },
                    // 中层 row 8 — 步兵与火炮
                    { type:'INFANTRY', col:24, row:8, veteran:2 }, { type:'INFANTRY', col:25, row:8, veteran:2 },
                    { type:'INFANTRY', col:26, row:8, veteran:2 }, { type:'INFANTRY', col:24, row:8, veteran:1 },
                    { type:'INFANTRY', col:26, row:8, veteran:1 }, { type:'ARTILLERY', col:25, row:8 },
                    { type:'LIGHT_ARTILLERY', col:24, row:8, veteran:1 }, { type:'LIGHT_ARTILLERY', col:26, row:8, veteran:1 },
                    // 前层 row 9 — 突击波
                    { type:'INFANTRY', col:24, row:9, veteran:2 }, { type:'INFANTRY', col:25, row:9, veteran:2 },
                    { type:'INFANTRY', col:25, row:9, veteran:1 }, { type:'INFANTRY', col:26, row:9, veteran:2 },
                    { type:'INFANTRY', col:24, row:9, veteran:1 }, { type:'INFANTRY', col:26, row:9, veteran:1 },
                    { type:'COMMANDO', col:25, row:9, veteran:2 }, { type:'COMMANDO', col:26, row:9, veteran:1 },
                    { type:'COMMANDO', col:24, row:9, veteran:1 }, // 工兵爆破组
                    // 游骑兵先遣 — 已攀上奥马哈西崖
                    { type:'COMMANDO', col:24, row:10, veteran:3 },
                    // DD坦克 — 已登岸奥马哈
                    { type:'TANK', col:27, row:9, veteran:1 }, { type:'HEAVY_TANK', col:27, row:8, veteran:1 },

                    // ========== 浅滩水道 (col 27) ==========

                    // ============================================================
                    // 黄金·朱诺·宝剑 (Gold/Juno/Sword · cols 28-30)
                    // 英第50师 / 加拿大第3师 / 英第3师 · 皇家海军陆战队
                    // ============================================================
                    { type:'TANK', col:28, row:7, veteran:1 }, { type:'TANK', col:30, row:7, veteran:1 },
                    { type:'HEAVY_TANK', col:29, row:7 },
                    { type:'INFANTRY', col:28, row:8, veteran:2 }, { type:'INFANTRY', col:29, row:8, veteran:2 },
                    { type:'INFANTRY', col:30, row:8, veteran:2 }, { type:'INFANTRY', col:28, row:8, veteran:1 },
                    { type:'INFANTRY', col:30, row:8, veteran:1 }, { type:'ARTILLERY', col:29, row:8, veteran:1 },
                    { type:'INFANTRY', col:28, row:9, veteran:2 }, { type:'INFANTRY', col:29, row:9, veteran:2 },
                    { type:'INFANTRY', col:30, row:9, veteran:2 },
                    { type:'COMMANDO', col:28, row:9, veteran:2 }, { type:'COMMANDO', col:30, row:9, veteran:1 },
                    { type:'COMMANDO', col:29, row:9, veteran:1 }, // 皇家海军陆战突击队
                    { type:'LIGHT_ARTILLERY', col:29, row:9, veteran:1 },

                    // ============================================================
                    // 空降部队·敌后纵深 (82/101师 & 英6师 · rows 12-14)
                    // ============================================================
                    { type:'INFANTRY', col:19, row:12, veteran:2 }, // 第101师506团·E连
                    { type:'INFANTRY', col:20, row:12, veteran:2 }, // 第82师505团
                    { type:'INFANTRY', col:21, row:13, veteran:2 }, // 第101师501团
                    { type:'INFANTRY', col:19, row:13, veteran:2 }, // 101师伞兵
                    { type:'INFANTRY', col:20, row:14, veteran:1 }, // 82师伞兵
                    { type:'INFANTRY', col:22, row:12, veteran:2 }, // 第101师502团
                    { type:'INFANTRY', col:23, row:13, veteran:2 }, // 第82师508团
                    { type:'INFANTRY', col:22, row:14, veteran:2 }, // 空降指挥所
                    { type:'INFANTRY', col:25, row:13, veteran:2, general:true }, // 马克斯韦尔·泰勒少将
                    { type:'INFANTRY', col:26, row:13, veteran:1 }, // 英第6师伞兵
                    { type:'INFANTRY', col:27, row:14, veteran:1 }, // 英第6师伞兵
                    { type:'INFANTRY', col:21, row:14, veteran:1 }, // 降落分散人员
                    { type:'COMMANDO', col:20, row:12, veteran:2 }, // 寻路者 (Pathfinders)
                    { type:'COMMANDO', col:23, row:12, veteran:2 }, // 寻路者
                    { type:'COMMANDO', col:26, row:14, veteran:2 }, // SAS特种空勤

                    // ============================================================
                    // 英国本土守备·后勤部队
                    // ============================================================
                    { type:'INFANTRY', col:3, row:2 }, { type:'INFANTRY', col:4, row:1 },
                    { type:'INFANTRY', col:2, row:4 }, { type:'INFANTRY', col:5, row:3 },
                    { type:'INFANTRY', col:1, row:5 }, { type:'INFANTRY', col:4, row:0 },
                    { type:'INFANTRY', col:2, row:2 }, { type:'INFANTRY', col:1, row:2 },
                    { type:'ARTILLERY', col:3, row:2, veteran:1 }, { type:'ARTILLERY', col:2, row:3 },
                    { type:'ARTILLERY', col:4, row:1 },
                    { type:'LIGHT_ARTILLERY', col:1, row:3 },
                    { type:'HOWITZER', col:3, row:0, veteran:1 },
                    { type:'SUPPLY_TRUCK', col:3, row:1 }, { type:'SUPPLY_TRUCK', col:4, row:2 },
                    { type:'SUPPLY_TRUCK', col:2, row:1 }, { type:'SUPPLY_TRUCK', col:1, row:5 },
                    { type:'SUPPLY_TRUCK', col:5, row:3 }, { type:'SUPPLY_TRUCK', col:4, row:4 },
                ],
            },
            blue: {
                name: '德军',
                gold: 0,
                incomeMultiplier: 1.0,
                morale: 55,
                sideLabel: 'B集团军群 · 西线总司令部 · 隆美尔',
                aiPersonality: 'SIEGE',
                talentLevels: { artillery: 3, armor: 2, infantry: 2, navy: 1, speech: 1, economy: 1 },
                startingUnits: [
                    // ================= 德国海军·海峡舰队 (Kriegsmarine) =================
                    { type:'CRUISER', col:31, row:7 },
                    { type:'DESTROYER', col:14, row:9 }, { type:'DESTROYER', col:16, row:7 },
                    { type:'DESTROYER', col:27, row:7 }, { type:'CRUISER', col:22, row:9 },
                    { type:'CRUISER', col:13, row:10 }, { type:'HEAVY_TANK', col:27, row:14 },
                    { type:'DESTROYER', col:15, row:14 }, 
                    // ================= 德国空军 (JG2"里希特霍芬"/JG26"施拉格特"联队) =================
                    { type:'FIGHTER', col:21, row:20, veteran:1 }, { type:'FIGHTER', col:22, row:19 },
                    { type:'FIGHTER', col:30, row:20, veteran:1 }, { type:'FIGHTER', col:29, row:19 },
                    { type:'BOMBER', col:21, row:21 }, { type:'BOMBER', col:30, row:21 },

                    // ============================================================
                    // 大西洋壁垒岸防 — 海滩前沿 (rows 10-11, 直接据守登陆滩头)
                    // ============================================================

                    // — 犹他滩头 · 第709守备师 (cols 19-21) —
                    { type:'INFANTRY', col:19, row:10, veteran:1 }, { type:'INFANTRY', col:20, row:10, veteran:1 },
                    { type:'INFANTRY', col:21, row:10, veteran:1 },
                    { type:'INFANTRY', col:19, row:11 }, { type:'INFANTRY', col:20, row:11 },
                    { type:'INFANTRY', col:21, row:11, veteran:1 },
                    { type:'ARTILLERY', col:21, row:11 }, { type:'LIGHT_ARTILLERY', col:20, row:10 },

                    // — 奥克角·悬崖要塞 (cols 22-23, M=钢筋混凝土炮台) —
                    { type:'INFANTRY', col:22, row:10, veteran:1 }, { type:'INFANTRY', col:22, row:11, veteran:1 },
                    { type:'ARTILLERY', col:23, row:10, veteran:2 }, // 精锐岸防炮兵连

                    // — 奥马哈滩头 · 第352步兵师·东线老兵 (cols 24-26) ★核心防线 —
                    { type:'INFANTRY', col:24, row:10, veteran:1 }, { type:'INFANTRY', col:25, row:10, veteran:1 },
                    { type:'INFANTRY', col:26, row:10, veteran:1 },
                    { type:'INFANTRY', col:24, row:11, veteran:1 }, { type:'INFANTRY', col:25, row:11, veteran:1 },
                    { type:'INFANTRY', col:26, row:11, veteran:1 },
                    { type:'INFANTRY', col:24, row:10 }, { type:'INFANTRY', col:25, row:10 },
                    { type:'INFANTRY', col:25, row:11 }, { type:'INFANTRY', col:26, row:10 },
                    { type:'ARTILLERY', col:24, row:11, veteran:1 }, { type:'ARTILLERY', col:26, row:11, veteran:1 },
                    { type:'ARTILLERY', col:25, row:12 },
                    { type:'LIGHT_ARTILLERY', col:25, row:10, veteran:1 },
                    { type:'LIGHT_ARTILLERY', col:25, row:11, veteran:1 },
                    { type:'LIGHT_ARTILLERY', col:26, row:11 },

                    // — 黄金/朱诺/宝剑 · 第716守备师+东方营 (cols 27-30) —
                    { type:'INFANTRY', col:27, row:10, veteran:1 }, { type:'INFANTRY', col:28, row:10 },
                    { type:'INFANTRY', col:29, row:10, veteran:1 }, { type:'INFANTRY', col:30, row:10 },
                    { type:'INFANTRY', col:27, row:11, veteran:1 }, { type:'INFANTRY', col:28, row:11 },
                    { type:'INFANTRY', col:29, row:11 }, { type:'INFANTRY', col:30, row:11, veteran:1 },
                    { type:'HOWITZER', col:30, row:11, veteran:1 }, { type:'HOWITZER', col:30, row:11, veteran:1 },
                    { type:'ARTILLERY', col:28, row:10 }, { type:'ARTILLERY', col:29, row:11 },
                    { type:'LIGHT_ARTILLERY', col:27, row:11 }, { type:'LIGHT_ARTILLERY', col:30, row:10 },
                    { type:'HOWITZER', col:27, row:11, veteran:1 },

                    // — 科唐坦东岸 (第709师右翼) —
                    { type:'INFANTRY', col:18, row:10, veteran:1 }, { type:'INFANTRY', col:18, row:11 },
                    { type:'HOWITZER', col:18, row:11 },

                    // ============================================================
                    // 大西洋壁垒重炮群 — 纵深远程海岸榴弹炮 (range 3, 弹幕覆盖登陆海域)
                    // ============================================================
                    { type:'HEAVY_TANK', col:21, row:12, veteran:1 }, 
                    { type:'HOWITZER', col:21, row:12, veteran:1 },  // 隆格炮台·150mm连
                    { type:'HOWITZER', col:23, row:13, veteran:1 },  // 奥克角·155mm要塞炮
                    { type:'HEAVY_TANK', col:24, row:13 }, 
                    { type:'HOWITZER', col:24, row:13 },             // 奥马哈后方·榴弹炮阵地
                    { type:'HOWITZER', col:26, row:13 }, 
                    { type:'HEAVY_TANK', col:28, row:12, veteran:1 },            // 黄金·海岸重炮连
                    { type:'HOWITZER', col:28, row:12, veteran:1 },  // 默维尔·155mm要塞炮
                    { type:'HEAVY_TANK', col:30, row:13 },
                    { type:'HOWITZER', col:30, row:13 },             // 宝剑·塞纳河炮群

                    // ================= 特种突击队 (勃兰登堡部队/战斗工兵) =================
                    { type:'COMMANDO', col:21, row:13, veteran:1 },
                    { type:'COMMANDO', col:28, row:13, veteran:1 },
                    { type:'COMMANDO', col:24, row:13 },

                    // ============================================================
                    // 二线预备阵地 — 博卡日前沿 (rows 12-14, 纵深支援)
                    // ============================================================
                    { type:'INFANTRY', col:20, row:12, veteran:1 },
                    { type:'INFANTRY', col:22, row:12 }, { type:'INFANTRY', col:23, row:12 },
                    { type:'INFANTRY', col:24, row:12, veteran:1 }, { type:'INFANTRY', col:25, row:12 },
                    { type:'INFANTRY', col:27, row:12 },
                    { type:'INFANTRY', col:28, row:12, veteran:1 }, { type:'INFANTRY', col:29, row:12 },
                    { type:'INFANTRY', col:30, row:13 },
                    { type:'ARTILLERY', col:22, row:12, veteran:1 }, { type:'ARTILLERY', col:23, row:13 },
                    { type:'ARTILLERY', col:24, row:12, veteran:1 }, { type:'ARTILLERY', col:27, row:13 },
                    { type:'ARTILLERY', col:29, row:12 }, { type:'ARTILLERY', col:30, row:12 },
                    { type:'LIGHT_ARTILLERY', col:20, row:12 }, { type:'LIGHT_ARTILLERY', col:30, row:12 },

                    // ============================================================
                    // 装甲预备队 — 第21装甲师/装甲教导师/SS第12青年师 (内陆, 海岸后方)
                    // 隆美尔部署在诺曼底纵深的机动装甲反击力量
                    // ============================================================
                    { type:'HEAVY_TANK', col:23, row:17, veteran:1 }, // 装甲教导·虎式重装连
                    { type:'HEAVY_TANK', col:25, row:17 },            // 第21师·四号坦克连
                    { type:'HEAVY_TANK', col:26, row:18 },            // SS第12·豹式坦克排
                    { type:'HEAVY_TANK', col:24, row:19 },            // 预备装甲营
                    { type:'HEAVY_TANK', col:28, row:18, veteran:1 }, // 装甲教导·虎II连
                    { type:'TANK', col:23, row:16 }, { type:'TANK', col:24, row:16 },
                    { type:'TANK', col:25, row:16 }, { type:'TANK', col:26, row:16 },
                    { type:'TANK', col:24, row:18 }, { type:'TANK', col:26, row:18 },
                    { type:'TANK', col:23, row:19 }, { type:'TANK', col:25, row:19 },
                    { type:'TANK', col:27, row:19 }, { type:'TANK', col:28, row:19 },
                    // 隆美尔亲率虎式重装甲营 (将领单位)
                    { type:'HEAVY_TANK', col:25, row:18, general:true, veteran:2 },

                    // ============================================================
                    // 内陆守备部队 — 城市驻防与纵深预备队
                    // ============================================================
                    { type:'INFANTRY', col:21, row:15 }, { type:'INFANTRY', col:22, row:15 },
                    { type:'INFANTRY', col:22, row:16, veteran:1 }, { type:'INFANTRY', col:23, row:16 },
                    { type:'INFANTRY', col:24, row:17 }, { type:'INFANTRY', col:25, row:17 },
                    { type:'INFANTRY', col:26, row:17 }, { type:'INFANTRY', col:27, row:16, veteran:1 },
                    { type:'INFANTRY', col:28, row:16 },{ type:'INFANTRY', col:29, row:17 },
                    { type:'INFANTRY', col:23, row:18 }, { type:'INFANTRY', col:22, row:19 },
                    { type:'INFANTRY', col:21, row:19 }, { type:'INFANTRY', col:27, row:19 },
                    { type:'INFANTRY', col:28, row:19 }, { type:'INFANTRY', col:25, row:21 },
                    { type:'INFANTRY', col:26, row:20, veteran:1 }, { type:'INFANTRY', col:28, row:20 },
                    { type:'INFANTRY', col:29, row:20 }, { type:'INFANTRY', col:27, row:21 },
                    { type:'ARTILLERY', col:22, row:19 }, { type:'ARTILLERY', col:26, row:19 },
                    { type:'ARTILLERY', col:24, row:20 }, { type:'ARTILLERY', col:28, row:21 },
                    { type:'ARTILLERY', col:23, row:20 }, { type:'HOWITZER', col:22, row:16, veteran:1 },
                    { type:'HOWITZER', col:28, row:16 }, { type:'HOWITZER', col:18, row:11 },
                    { type:'HOWITZER', col:21, row:11 }, { type:'HOWITZER', col:26, row:10 },
                    { type:'HOWITZER', col:28, row:10 },
                    { type:'HOWITZER', col:16, row:10 }, { type:'HOWITZER', col:21, row:12 },

                    // ============================================================
                    // 科唐坦半岛守军 (瑟堡要塞·第709师/第243步兵师)
                    // ============================================================
                    { type:'INFANTRY', col:15, row:9, veteran:1 }, { type:'INFANTRY', col:16, row:10, veteran:1 },
                    { type:'INFANTRY', col:17, row:11 }, { type:'INFANTRY', col:16, row:12 },
                    { type:'INFANTRY', col:17, row:13 },
                    { type:'ARTILLERY', col:16, row:11, veteran:1 },

                    // ===== 后勤 / 特种部队 =====
                    { type:'COMMANDO', col:24, row:15, veteran:1 },
                    { type:'HOWITZER', col:24, row:15, veteran:1 },
                    { type:'COMMANDO', col:21, row:17 },
                    { type:'SUPPLY_TRUCK', col:22, row:17 }, { type:'SUPPLY_TRUCK', col:24, row:19 },
                    { type:'SUPPLY_TRUCK', col:26, row:20 }, { type:'SUPPLY_TRUCK', col:25, row:21 },
                    { type:'SUPPLY_TRUCK', col:28, row:20 },
                ],
            },
        },
        victoryCondition: 'base_capture',
    }
];



console.warn(`*** [scenarios.js] SCENARIOS 定义完成，共 ${SCENARIOS.length} 个场景: ${SCENARIOS.map(s=>s.id).join(', ')}`);
