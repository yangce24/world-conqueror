// 地图类
class GameMap {
    constructor(cols, rows) {
        this.cols = cols;
        this.rows = rows;
        this.tiles = [];
        this.generate();
    }
    
    // 生成地图
    generate() {
        // 第1步：初始化地形
        for (let r = 0; r < this.rows; r++) {
            for (let q = 0; q < this.cols; q++) {
                const tile = {
                    q: q - Math.floor(r / 2),
                    r: r,
                    terrain: this.generateTerrain(q, r),
                    owner: null,
                    units: [],
                    isCity: false,
                    isBase: false,
                    captureProgress: 0,  // 占领进度
                    maxCaptureProgress: 0,  // 最大占领进度（城市10，基地20）
                    capturingPlayer: null,  // 正在占领的玩家ID
                    income: 0  // 固定收入值（将在后面计算）
                };
                this.tiles.push(tile);
            }
        }
        
        // 第2步：执行地形平滑（2-3次）
        for (let i = 0; i < 2; i++) {
            this.smoothTerrain();
        }
        
        // 第2.5步：生成初始山脉
        this.generateMountainRanges();
        
        // 【低成本改进3】清理孤立地形碎片
        this.cleanIsolatedTerrain();
        
        // 【低成本改进5】扩展内陆水连续性
        this.expandWaterClusters();
        
        // 第3步：生成城市（带最小间距约束）
        this.generateCities();
        
        // 第4步：为玩家分配公平的起始基地
        this.assignStartingCities();
        
        // 第4.5步：在基地间生成战略山脉
        this.generateMountainBetweenBases();
        
        // 第5步：验证战略路径（如果失败则微调地图）
        this.validateStrategicPaths();
        
        // 最后步：为每个地块生成固定的收入值
        this.generateTileIncome();
    }
    
    // 为每个地块生成固定的收入值
    generateTileIncome() {
        this.tiles.forEach(tile => {
            // 城市和基地有固定配置，不需要在这里设置
            if (tile.isCity || tile.isBase) {
                return;
            }
            
            // 根据地形类型生成随机收入
            const terrainRange = CONFIG.INCOME.TERRAIN[tile.terrain];
            if (terrainRange) {
                const min = terrainRange[0];
                const max = terrainRange[1];
                tile.income = Math.floor(Math.random() * (max - min + 1)) + min;
            } else {
                tile.income = 0;
            }
        });
    }
    
    // 地形平滑算法（cellular automata）
    smoothTerrain() {
        const changes = [];
        
        for (const tile of this.tiles) {
            const neighbors = this.getNeighborTiles(tile.q, tile.r);
            const waterCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER).length;
            const mountainCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.MOUNTAIN).length;
            const landCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.LAND).length;
            
            let newTerrain = tile.terrain;
            
            if (tile.terrain === CONFIG.TERRAIN.LAND) {
                // 平原被水域包围，有概率变水域
                if (waterCount >= 3 && Math.random() < 0.5) {
                    newTerrain = CONFIG.TERRAIN.WATER;
                }
                // 平原被山地包围，有概率变山地
                else if (mountainCount >= 3 && Math.random() < 0.4) {
                    newTerrain = CONFIG.TERRAIN.MOUNTAIN;
                }
            } else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
                // 山地被平原包围，有概率变平原
                if (landCount >= 4 && Math.random() < 0.3) {
                    newTerrain = CONFIG.TERRAIN.LAND;
                }
            } else if (tile.terrain === CONFIG.TERRAIN.WATER) {
                // 水域被平原包围，有概率变平原
                if (landCount >= 4 && Math.random() < 0.2) {
                    newTerrain = CONFIG.TERRAIN.LAND;
                }
            }
            
            if (newTerrain !== tile.terrain) {
                changes.push({ tile, newTerrain });
            }
        }
        
        // 应用所有变化
        for (const change of changes) {
            change.tile.terrain = change.newTerrain;
        }
    }
    
    // 生成地形
    generateTerrain(q, r) {
        const rand = Math.random();
        const axialQ = q - Math.floor(r / 2);
        
        // 【低成本改进1】基地保护圈：预留基地位置强制平原
        const baseProtection = this.protectBaseArea(axialQ, r);
        if (baseProtection) return baseProtection;
        
        // 随机选择1-2个边作为主要海域（方向性海岸）
        const mainSeaSides = this.mainSeaSides || this.chooseMainSeaSides();
        
        // 计算到边缘的距离
        const distToLeft = q;
        const distToRight = this.cols - q - 1;
        const distToTop = r;
        const distToBottom = this.rows - r - 1;
        const edgeDistance = Math.min(distToLeft, distToRight, distToTop, distToBottom);
        
        // 判断是否在主要海域边
        let isMainSeaEdge = false;
        if (mainSeaSides.includes('left') && distToLeft < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('right') && distToRight < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('top') && distToTop < 2) isMainSeaEdge = true;
        if (mainSeaSides.includes('bottom') && distToBottom < 2) isMainSeaEdge = true;
        
        // 【低成本改进4】边缘水域精简：只生成1格厚边界水
        if (edgeDistance === 0 && isMainSeaEdge && rand < 0.8) {
            return CONFIG.TERRAIN.WATER;
        }
        
        // 【低成本改进2】邻居影响生成：检查已生成的邻居
        const neighborInfluence = this.getNeighborTerrainInfluence(axialQ, r, rand);
        if (neighborInfluence) return neighborInfluence;
        
        // 内陆地形（降低碎片概率，提升平原比例）
        if (rand < 0.07) {
            return CONFIG.TERRAIN.WATER;   // 7%（从8%微降，保证种子）
        } else if (rand < 0.24) {
            return CONFIG.TERRAIN.MOUNTAIN; // 17%（增加山地比例）
        } else if (rand < 0.40) {
            return CONFIG.TERRAIN.FOREST;  // 16%（减少森林比例）
        } else {
            return CONFIG.TERRAIN.LAND;    // 60%（从50%提升）
        }
    }
    
    // 【低成本改进3】清理孤立地形碎片
    cleanIsolatedTerrain() {
        let changesCount = 0;
        
        this.tiles.forEach(tile => {
            // 只处理山地和水域（战术障碍）
            if (tile.terrain !== CONFIG.TERRAIN.MOUNTAIN && tile.terrain !== CONFIG.TERRAIN.WATER) {
                return;
            }
            
            const neighbors = this.getNeighbors(tile.q, tile.r);
            const sameTypeCount = neighbors.filter(n => n.terrain === tile.terrain).length;
            
            // 完全孤立：转为平原
            if (sameTypeCount === 0) {
                tile.terrain = CONFIG.TERRAIN.LAND;
                changesCount++;
            }
            // 单连接山地：50%转为森林（软化屏障）
            else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN && sameTypeCount === 1) {
                if (Math.random() < 0.5) {
                    tile.terrain = CONFIG.TERRAIN.FOREST;
                    changesCount++;
                }
            }
        });
        
        console.log(`地形清理：移除${changesCount}个孤立地块`);
    }
    
    // 【低成本改进5】扩展内陆水连续性（确保至少3格连续）
    expandWaterClusters() {
        const waterTiles = this.tiles.filter(t => 
            t.terrain === CONFIG.TERRAIN.WATER && 
            !this.isEdgeTile(t)
        );
        
        let expandCount = 0;
        
        waterTiles.forEach(tile => {
            const neighbors = this.getNeighbors(tile.q, tile.r);
            const waterNeighbors = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER);
            
            // 如果是孤立或单连接水域，扩展1-2格
            if (waterNeighbors.length <= 1) {
                const landNeighbors = neighbors.filter(n => 
                    n.terrain === CONFIG.TERRAIN.LAND || 
                    n.terrain === CONFIG.TERRAIN.FOREST
                );
                
                const expandNum = Math.min(2, landNeighbors.length);
                for (let i = 0; i < expandNum; i++) {
                    landNeighbors[i].terrain = CONFIG.TERRAIN.WATER;
                    expandCount++;
                }
            }
        });
        
        console.log(`水域扩展：连续化${expandCount}个地块`);
    }
    
    // 获取所有邻居（用于后处理）
    getNeighbors(q, r) {
        const directions = [
            [+1, 0], [+1, -1], [0, -1],
            [-1, 0], [-1, +1], [0, +1]
        ];
        
        const neighbors = [];
        for (const [dq, dr] of directions) {
            const tile = this.tiles.find(t => t.q === q + dq && t.r === r + dr);
            if (tile) neighbors.push(tile);
        }
        
        return neighbors;
    }
    
    // 判断是否为边缘地块
    isEdgeTile(tile) {
        const q = tile.q;
        const r = tile.r;
        const distToLeft = q + Math.floor(r / 2);
        const distToRight = this.cols - distToLeft - 1;
        const distToTop = r;
        const distToBottom = this.rows - r - 1;
        const edgeDistance = Math.min(distToLeft, distToRight, distToTop, distToBottom);
        
        return edgeDistance <= 1;
    }
    
    // 【低成本改进1】基地保护：基地周边2格内强制平原
    protectBaseArea(q, r) {
        // 预设基地位置（左上和右下角）
        const base1Q = -Math.floor(this.cols * 0.2);
        const base1R = Math.floor(this.rows * 0.2);
        const base2Q = Math.floor(this.cols * 0.3);
        const base2R = Math.floor(this.rows * 0.8);
        
        // 计算与预设基地的距离
        const distToBase1 = Utils.hexDistance(q, r, base1Q, base1R);
        const distToBase2 = Utils.hexDistance(q, r, base2Q, base2R);
        
        // 基地2格内强制平原
        if (distToBase1 <= 2 || distToBase2 <= 2) {
            return CONFIG.TERRAIN.LAND;
        }
        
        return null; // 继续正常生成
    }
    
    // 【低成本改进2】邻居影响：地形聚类生成
    getNeighborTerrainInfluence(q, r, rand) {
        const neighbors = this.getExistingNeighbors(q, r);
        if (neighbors.length === 0) return null;
        
        // 统计邻居地形
        const mountainCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.MOUNTAIN).length;
        const forestCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.FOREST).length;
        const waterCount = neighbors.filter(n => n.terrain === CONFIG.TERRAIN.WATER).length;
        
        // 聚类加成：山挨山、林挨林、水挨水
        if (mountainCount >= 2 && rand < 0.45) return CONFIG.TERRAIN.MOUNTAIN;
        if (forestCount >= 2 && rand < 0.40) return CONFIG.TERRAIN.FOREST;
        if (waterCount >= 2 && rand < 0.40) return CONFIG.TERRAIN.WATER;
        
        // 单邻居聚类（放宽水域条件）
        if (waterCount >= 1 && rand < 0.25) return CONFIG.TERRAIN.WATER;  // 水域更容易扩展
        
        // 林靠山：森林倾向于在山地周围
        if (mountainCount >= 1 && rand < 0.35) return CONFIG.TERRAIN.FOREST;
        
        return null; // 继续正常生成
    }
    
    // 获取已生成的邻居（用于生成时的影响判断）
    getExistingNeighbors(q, r) {
        const directions = [
            [+1, 0], [+1, -1], [0, -1],
            [-1, 0], [-1, +1], [0, +1]
        ];
        
        const neighbors = [];
        for (const [dq, dr] of directions) {
            const tile = this.tiles.find(t => t.q === q + dq && t.r === r + dr);
            if (tile) neighbors.push(tile);
        }
        
        return neighbors;
    }
    
    // 选择主要海域方向
    chooseMainSeaSides() {
        const sides = ['left', 'right', 'top', 'bottom'];
        const numSides = Math.random() < 0.5 ? 1 : 2;
        const chosen = [];
        
        for (let i = 0; i < numSides; i++) {
            const index = Math.floor(Math.random() * sides.length);
            chosen.push(sides[index]);
            sides.splice(index, 1);
        }
        
        this.mainSeaSides = chosen;
        return chosen;
    }
    
    // 生成城市（带最小间距约束）
    generateCities() {
        const minDistance = 3; // 城市最小间距（从3降为2，允许更多城市）
        const landTiles = this.tiles.filter(t => t.terrain === CONFIG.TERRAIN.LAND);
        
        // 为每个地块计算战略价值评分
        const tilesWithScore = landTiles.map(tile => ({
            tile,
            score: this.calculateStrategicScore(tile)
        }));
        
        // 按战略价值排序（高分优先）
        tilesWithScore.sort((a, b) => b.score - a.score);
        
        const cities = [];
        
        for (const { tile, score } of tilesWithScore) {
            // 检查与现有城市的距离
            let tooClose = false;
            for (const city of cities) {
                const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (dist < minDistance) {
                    tooClose = true;
                    break;
                }
            }
            
            // 战略位置更容易生成城市（高分地块概率更高）
            const baseChance = 0.12; // 提高基础生成概率
            const scoreBonus = score * 0.04; // 增强战略分数对生成概率的加成
            const finalChance = Math.min(baseChance + scoreBonus, 0.35); // 提高上限
            
            if (!tooClose && Math.random() < finalChance) {
                tile.isCity = true;
                tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                cities.push(tile);
            }
        }
    }
    
    // 计算地块的战略价值（用于城市放置）
    calculateStrategicScore(tile) {
        let score = 0;
        
        // 1. 靠近山脉加分（山口、山脚位置）
        const neighbors = this.getNeighborTiles(tile.q, tile.r);
        let mountainNeighbors = 0;
        let waterNeighbors = 0;
        
        for (const neighbor of neighbors) {
            if (neighbor.terrain === CONFIG.TERRAIN.MOUNTAIN) mountainNeighbors++;
            if (neighbor.terrain === CONFIG.TERRAIN.WATER) waterNeighbors++;
        }
        
        // 靠近1-2座山（山口位置）得分最高
        if (mountainNeighbors === 1) score += 2;
        else if (mountainNeighbors === 2) score += 3;
        else if (mountainNeighbors === 3) score += 1.5;
        
        // 2. 靠近海岸加分（港口位置）
        if (waterNeighbors === 1) score += 1.5;
        else if (waterNeighbors === 2) score += 2;
        else if (waterNeighbors === 3) score += 1;
        
        // 3. 远离地图边缘加分（避免边角废地）
        const centerDistance = Math.sqrt(
            Math.pow(tile.q - this.cols / 2, 2) + 
            Math.pow(tile.r - this.rows / 2, 2)
        );
        const maxDistance = Math.sqrt(
            Math.pow(this.cols / 2, 2) + 
            Math.pow(this.rows / 2, 2)
        );
        const centerScore = 1 - (centerDistance / maxDistance);
        score += centerScore * 2;
        
        return score;
    }
    
    // 生成山脉系统
    generateMountainRanges() {
        const numRanges = 3 + Math.floor(Math.random() * 3); // 3-5条山脉
        
        for (let i = 0; i < numRanges; i++) {
            this.generateSingleMountainRange();
        }
    }
    
    // 生成单条山脉
    generateSingleMountainRange() {
        // 在内陆选择山脉起点（避开边缘）
        const centerTiles = this.tiles.filter(t => {
            const distToEdge = Math.min(
                Math.abs(t.q),
                Math.abs(t.r),
                Math.abs(this.cols - t.q - 1),
                Math.abs(this.rows - t.r - 1)
            );
            return distToEdge >= 3 && t.terrain === CONFIG.TERRAIN.LAND;
        });
        
        if (centerTiles.length === 0) return;
        
        const startTile = centerTiles[Math.floor(Math.random() * centerTiles.length)];
        startTile.terrain = CONFIG.TERRAIN.MOUNTAIN;
        
        // 选择一个随机方向（6个邻居方向之一）
        const directions = [
            { dq: 1, dr: 0 },   // 右
            { dq: 1, dr: -1 },  // 右上
            { dq: 0, dr: -1 },  // 左上
            { dq: -1, dr: 0 },  // 左
            { dq: -1, dr: 1 },  // 左下
            { dq: 0, dr: 1 }    // 右下
        ];
        
        let currentDir = directions[Math.floor(Math.random() * directions.length)];
        let currentQ = startTile.q;
        let currentR = startTile.r;
        
        const length = 5 + Math.floor(Math.random() * 5); // 5-9格长度
        
        for (let step = 0; step < length; step++) {
            // 20%概率改变方向
            if (Math.random() < 0.2) {
                currentDir = directions[Math.floor(Math.random() * directions.length)];
            }
            
            currentQ += currentDir.dq;
            currentR += currentDir.dr;
            
            const tile = this.getTile(currentQ, currentR);
            if (tile && tile.terrain === CONFIG.TERRAIN.LAND) {
                tile.terrain = CONFIG.TERRAIN.MOUNTAIN;
            }
        }
    }
    
    // 在两个基地之间生成战略山脉
    generateMountainBetweenBases() {
        const bases = this.tiles.filter(t => t.isCity && t.isBase);
        if (bases.length < 2) return;
        
        const base1 = bases[0];
        const base2 = bases[1];
        
        // 找到基地间的中线
        const midQ = (base1.q + base2.q) / 2;
        const midR = (base1.r + base2.r) / 2;
        
        // 计算垂直于基地连线的方向
        const dq = base2.q - base1.q;
        const dr = base2.r - base1.r;
        
        // 垂直方向（旋转90度）
        const perpQ = -dr;
        const perpR = dq;
        const perpLength = Math.sqrt(perpQ * perpQ + perpR * perpR);
        
        if (perpLength === 0) return; // 基地重叠，跳过
        
        // 归一化
        const normPerpQ = perpQ / perpLength;
        const normPerpR = perpR / perpLength;
        
        // 山脉长度为基地距离的50%-70%
        const baseDistance = Utils.hexDistance(base1.q, base1.r, base2.q, base2.r);
        const rangeLength = Math.floor(baseDistance * (0.5 + Math.random() * 0.2));
        
        // 从中点开始，沿垂直方向延伸
        let currentQ = Math.round(midQ);
        let currentR = Math.round(midR);
        
        // 随机选择延伸方向（正向或负向）
        const direction = Math.random() < 0.5 ? 1 : -1;
        
        for (let i = 0; i < rangeLength; i++) {
            const tile = this.getTile(currentQ, currentR);
            if (tile && tile.terrain !== 'water' && !tile.isCity) {
                tile.terrain = 'mountain';
            }
            
            // 沿垂直方向前进，带随机偏移
            currentQ += Math.round(direction * normPerpQ + (Math.random() - 0.5) * 0.6);
            currentR += Math.round(direction * normPerpR + (Math.random() - 0.5) * 0.6);
        }
    }
    
    // 分配起始城市（左下角和右上角，提高地图利用率）
    assignStartingCities() {
        const cities = this.tiles.filter(t => t.isCity);
        
        if (cities.length < 2) {
            console.warn('城市数量不足，无法分配基地');
            return;
        }
        
        // 选取两座“步兵路径”距离（绕开水域）最远的城市作为双方基地
        // 优先使用 BFS 路径长度（步兵无法穿越水域），若路径不可达则回退到六边格距离
        let bestPair = null;
        let bestDist = -1;
        for (let i = 0; i < cities.length; i++) {
            for (let j = i + 1; j < cities.length; j++) {
                const c1 = cities[i];
                const c2 = cities[j];
                let d = -1;
                try {
                    // 使用 findPathBFS 计算连通路径（findPathBFS 已会避免水域）
                    const path = this.findPathBFS(c1, c2, []);
                    if (path && path.length > 0) {
                        // 使用路径步数作为距离指标（格数）
                        d = path.length - 1; // path 包含起点，所以减1
                    } else {
                        // 不可达时回退到轴向六边格距离，作为次优度量
                        d = Utils.hexDistance(c1.q, c1.r, c2.q, c2.r) / 2; // 降权，优先连通性
                    }
                } catch (e) {
                    d = Utils.hexDistance(c1.q, c1.r, c2.q, c2.r);
                }

                if (d > bestDist) {
                    bestDist = d;
                    bestPair = [c1, c2];
                }
            }
        }

        if (!bestPair) {
            console.warn('未找到合适的两座城市用于生成基地');
            return;
        }

        // 计算像素 x 坐标判断左右
        const pA = Utils.axialToPixel(bestPair[0].q, bestPair[0].r, CONFIG.HEX_RADIUS);
        const pB = Utils.axialToPixel(bestPair[1].q, bestPair[1].r, CONFIG.HEX_RADIUS);

        let leftCity = bestPair[0];
        let rightCity = bestPair[1];
        if (pB.x < pA.x) {
            leftCity = bestPair[1];
            rightCity = bestPair[0];
        }

        const base1 = leftCity;  // 红方（靠左）
        const base2 = rightCity; // 蓝方（靠右）

        console.log(`选择的最远城市距离: ${bestDist} 格`);
        console.log(`玩家1基地(左): (${base1.q},${base1.r})`);
        console.log(`玩家2基地(右): (${base2.q},${base2.r})`);
        
        if (base1 && base2) {
            // 玩家1在左下角，玩家2在右上角（不随机交换，保持固定布局）
            
            // 玩家1的基地（左下角）
            base1.owner = 0;
            base1.isBase = true;
            base1.baseOwner = 0;
            base1.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;
            base1.captureProgress = 0; // 已占领，进度为0
            
            // 玩家2的基地
            base2.owner = 1;
            base2.isBase = true;
            base2.baseOwner = 1;
            base2.maxCaptureProgress = CONFIG.CAPTURE.BASE_DURABILITY;
            base2.captureProgress = 0; // 已占领，进度为0
            
            // 创建基地周围的安全区
            this.createBaseSafeZone(base1);
            this.createBaseSafeZone(base2);
            
            // 【后手补偿】为蓝色方(玩家2)生成补偿城市
            this.generateSecondPlayerCompensation(base2, cities);
        }
    }
    
    // 【后手补偿机制】为后手玩家(蓝色方)生成额外中立城市和地形优势
    generateSecondPlayerCompensation(base2, existingCities) {
        console.log('【后手补偿】为蓝色方生成补偿...');
        
        // 补偿1：在蓝色方基地3-5格范围内生成1-2个额外中立城市
        const compensationCities = this.generateCompensationCities(base2, existingCities);
        console.log(`【后手补偿】生成了${compensationCities}个补偿城市`);
        
        // 补偿2：优化蓝色方基地周围地形（更多平原便于快速扩张）
        this.optimizeSecondPlayerTerrain(base2);
    }
    
    // 在后手方基地附近生成补偿城市
    generateCompensationCities(base, existingCities) {
        const minDistance = 3; // 城市最小间距
        const compensationRange = { min: 3, max: 5 }; // 补偿城市距离基地3-5格
        let generatedCount = 0;
        const targetCount = 1 + (Math.random() < 0.5 ? 1 : 0); // 生成1-2个
        
        // 找到基地附近3-5格的平原地块
        const candidates = this.tiles.filter(tile => {
            if (tile.terrain !== CONFIG.TERRAIN.LAND) return false;
            if (tile.isCity || tile.isBase) return false;
            
            const distToBase = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            if (distToBase < compensationRange.min || distToBase > compensationRange.max) return false;
            
            // 检查与现有城市的距离
            for (const city of existingCities) {
                const distToCity = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (distToCity < minDistance) return false;
            }
            
            return true;
        });
        
        // 按到基地的距离排序（优先近的）
        candidates.sort((a, b) => {
            const distA = Utils.hexDistance(a.q, a.r, base.q, base.r);
            const distB = Utils.hexDistance(b.q, b.r, base.q, base.r);
            return distA - distB;
        });
        
        // 生成补偿城市
        for (const tile of candidates) {
            if (generatedCount >= targetCount) break;
            
            // 再次检查与已生成补偿城市的距离
            let tooClose = false;
            for (const city of existingCities) {
                const dist = Utils.hexDistance(tile.q, tile.r, city.q, city.r);
                if (dist < minDistance) {
                    tooClose = true;
                    break;
                }
            }
            
            if (!tooClose) {
                tile.isCity = true;
                tile.maxCaptureProgress = CONFIG.CAPTURE.CITY_DURABILITY;
                existingCities.push(tile);
                generatedCount++;
                console.log(`【后手补偿】在(${tile.q},${tile.r})生成补偿城市，距基地${Utils.hexDistance(tile.q, tile.r, base.q, base.r)}格`);
            }
        }
        
        return generatedCount;
    }
    
    // 优化后手方基地周围地形
    optimizeSecondPlayerTerrain(base) {
        const optimizeRadius = 3; // 优化范围3格
        let optimizedCount = 0;
        
        for (const tile of this.tiles) {
            const dist = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            
            if (dist > 0 && dist <= optimizeRadius) {
                // 将森林转为平原（便于快速移动）
                if (tile.terrain === CONFIG.TERRAIN.FOREST && !tile.isCity) {
                    // 50%概率转为平原
                    if (Math.random() < 0.5) {
                        tile.terrain = CONFIG.TERRAIN.LAND;
                        optimizedCount++;
                    }
                }
                // 将山地转为平原（便于快速移动）
                if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN && !tile.isCity) {
                    // 30%概率转为平原
                    if (Math.random() < 0.3) {
                        tile.terrain = CONFIG.TERRAIN.LAND;
                        optimizedCount++;
                    }
                }
            }
        }
        
        console.log(`【后手补偿】优化了${optimizedCount}个地形为平原`);
    }
    
    // 创建基地周围安全区（2格范围内）
    createBaseSafeZone(base) {
        const radius = 2;
        
        for (const tile of this.tiles) {
            const dist = Utils.hexDistance(tile.q, tile.r, base.q, base.r);
            
            if (dist <= radius && dist > 0) { // 不包括基地本身
                // 规则1：禁止水域（防止基地被海封死）
                if (tile.terrain === CONFIG.TERRAIN.WATER) {
                    tile.terrain = Math.random() < 0.8 ? CONFIG.TERRAIN.LAND : CONFIG.TERRAIN.MOUNTAIN;
                }
                
                // 规则2：限制山地数量（最多1个）
                const nearbyMountains = this.tiles.filter(t => {
                    const d = Utils.hexDistance(t.q, t.r, base.q, base.r);
                    return d <= radius && d > 0 && t.terrain === CONFIG.TERRAIN.MOUNTAIN;
                });
                
                if (nearbyMountains.length > 1 && tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
                    tile.terrain = CONFIG.TERRAIN.LAND;
                }
            }
        }
    }
    
    // 根据坐标获取地块
    getTile(q, r) {
        return this.tiles.find(t => t.q === q && t.r === r);
    }
    
    // 获取相邻地块
    getNeighborTiles(q, r) {
        const neighbors = Utils.getNeighbors(q, r);
        return neighbors
            .map(n => this.getTile(n.q, n.r))
            .filter(t => t !== undefined);
    }
    
    // 战略路径检测：检测两个位置间的独立路径数量
    countIndependentPaths(start, end, maxPaths = 3) {
        // 使用BFS寻找多条路径
        const paths = [];
        
        for (let attempt = 0; attempt < maxPaths; attempt++) {
            const path = this.findPathBFS(start, end, paths);
            if (!path) break;
            paths.push(path);
        }
        
        return paths.length;
    }
    
    // BFS寻找路径（避开已使用的路径）
    findPathBFS(start, end, usedPaths) {
        const queue = [{ tile: start, path: [start] }];
        const visited = new Set();
        visited.add(`${start.q},${start.r}`);
        
        // 标记已使用路径的核心格子（避免重复使用）
        const blockedTiles = new Set();
        for (const usedPath of usedPaths) {
            // 阻挡路径中间的格子（不包括起点和终点）
            for (let i = 1; i < usedPath.length - 1; i++) {
                const tile = usedPath[i];
                blockedTiles.add(`${tile.q},${tile.r}`);
            }
        }
        
        while (queue.length > 0) {
            const { tile, path } = queue.shift();
            
            if (tile.q === end.q && tile.r === end.r) {
                return path;
            }
            
            const neighbors = this.getNeighborTiles(tile.q, tile.r);
            for (const neighbor of neighbors) {
                const key = `${neighbor.q},${neighbor.r}`;
                
                // 跳过已访问、阻挡、水域格子
                if (visited.has(key) || blockedTiles.has(key) || neighbor.terrain === CONFIG.TERRAIN.WATER) {
                    continue;
                }
                
                visited.add(key);
                queue.push({ tile: neighbor, path: [...path, neighbor] });
            }
        }
        
        return null; // 未找到路径
    }
    
    // 验证战略路径（确保基地间有至少2条独立路径）
    validateStrategicPaths() {
        const bases = this.tiles.filter(t => t.isCity && t.isBase);
        if (bases.length < 2) return; // 需要至少2个基地
        
        const base1 = bases[0];
        const base2 = bases[1];
        
        const pathCount = this.countIndependentPaths(base1, base2, 3);
        console.log(`独立路径数量: ${pathCount}`);
        
        // 如果路径数量少于2，尝试修复
        if (pathCount < 2) {
            console.log('路径不足，尝试移除阻塞地形...');
            this.improveConnectivity(base1, base2);
            
            // 再次验证
            const newPathCount = this.countIndependentPaths(base1, base2, 3);
            console.log(`修复后路径数量: ${newPathCount}`);
        }
    }
    
    // 改善连通性（移除基地间的水域障碍）
    improveConnectivity(base1, base2) {
        // 在中间区域移除一些水域，创建陆地桥
        for (let q = 0; q < this.cols; q++) {
            for (let r = 0; r < this.rows; r++) {
                const axial = Utils.offsetToAxial(q, r);
                const dist1 = Utils.hexDistance(axial.q, axial.r, base1.q, base1.r);
                const dist2 = Utils.hexDistance(axial.q, axial.r, base2.q, base2.r);
                
                // 如果在基地间的路径上且是水域
                if (dist1 + dist2 <= Utils.hexDistance(base1.q, base1.r, base2.q, base2.r) + 3) {
                    const tile = this.getTile(axial.q, axial.r);
                    if (tile && tile.terrain === CONFIG.TERRAIN.WATER) {
                        // 50%概率转为平原
                        if (Math.random() < 0.5) {
                            tile.terrain = CONFIG.TERRAIN.LAND;
                        }
                    }
                }
            }
        }
    }
    
    // 检查地块是否可通行（需要传入单位）
    isPassable(tile, unit) {
        if (!tile) return false;
        
        // 检查格子是否已满（最多3个单位）
        if (tile.units && tile.units.length >= 3) {
            return false;
        }
        
        // 检查格子是否有其他玩家的单位
        if (tile.units && tile.units.length > 0 && unit) {
            // 如果格子有单位，检查是否为同一玩家
            if (tile.units[0].owner !== unit.owner) {
                return false; // 不同玩家，不能进入
            }
        }
        
        // 如果没有传入单位，使用旧的逻辑（水域不可通行）
        if (!unit) {
            return tile.terrain !== CONFIG.TERRAIN.WATER;
        }
        
        // 检查单位的可通行地形列表
        const unitType = CONFIG.UNIT_TYPES[unit.type];
        if (!unitType || !unitType.passableTerrain) {
            return tile.terrain !== CONFIG.TERRAIN.WATER;
        }
        
        return unitType.passableTerrain.includes(tile.terrain);
    }
    
    // 获取地形移动代价
    getTerrainMovementCost(tile, unit) {
        if (!tile || !unit) return 1;
        
        const unitType = unit.type;
        const terrain = tile.terrain;
        
        // 基础移动代价
        let cost = 1;
        
        // P0优化: 山地地形移动代价差异化
        if (terrain === CONFIG.TERRAIN.MOUNTAIN) {
            if (unitType === 'TANK' || unitType === 'HEAVY_TANK' || unitType === 'ARTILLERY') {
                cost = 2; // 坦克、重型坦克和火炮在山地消耗2移动点
            } else if (unitType === 'INFANTRY') {
                cost = 1; // P0优化: 步兵在山地保持1点消耗，赋予山地机动优势
            }
        }
        
        // 方案B: 森林地形移动代价（步兵有优势）
        if (terrain === CONFIG.TERRAIN.FOREST) {
            if (unitType === 'INFANTRY') {
                cost = 1; // 步兵在森林正常移动
            } else if (unitType === 'TANK' || unitType === 'HEAVY_TANK') {
                cost = 2; // 坦克和重型坦克在森林移动受阻
            }
        }
        
        // 平原和城市默认为1
        return cost;
    }
    
    // 绘制地图
    draw(ctx, offsetX, offsetY, selectedTile, attackRangeTiles = [], movableTiles = [], threatRangeTiles = [], game = null) {
        // 先绘制军事网格线（战术地图感）
        this.drawMilitaryGrid(ctx, offsetX, offsetY);
        
        this.tiles.forEach(tile => {
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            const x = pos.x + offsetX;
            const y = pos.y + offsetY;
            
            // 检查是否在攻击范围内
            const isInAttackRange = attackRangeTiles.some(t => t.q === tile.q && t.r === tile.r);
            // 检查是否在移动范围内
            const isMovable = movableTiles.some(t => t.q === tile.q && t.r === tile.r);
            // 检查是否在威胁范围内（红色云图）
            const isInThreatRange = threatRangeTiles.some(t => t.q === tile.q && t.r === tile.r);
            
            // 绘制六边形
            this.drawHexagon(ctx, x, y, tile, tile === selectedTile);
            
            // 如果在移动范围内，绘制蓝色发光边框（不填充！）
            if (isMovable) {
                ctx.save();
                // 外发光
                ctx.shadowBlur = 12;
                ctx.shadowColor = CONFIG.COLORS.MOVE_HIGHLIGHT;
                ctx.strokeStyle = CONFIG.COLORS.MOVE_HIGHLIGHT;
                ctx.lineWidth = 2.5;
                ctx.globalAlpha = 0.85;
                this.drawHexagonOutline(ctx, x, y);
                // 内边框
                ctx.shadowBlur = 0;
                ctx.strokeStyle = 'rgba(59, 130, 246, 0.4)';
                ctx.lineWidth = 1.5;
                this.drawHexagonOutline(ctx, x, y, -3);
                ctx.restore();
            }
            
            // 如果在攻击范围内，绘制红色脉冲边框（不填充！）
            if (isInAttackRange) {
                ctx.save();
                // 脉冲效果（使用时间变化）
                const pulse = Math.sin(Date.now() / 400) * 0.3 + 0.7;
                ctx.shadowBlur = 16;
                ctx.shadowColor = CONFIG.COLORS.ATTACK_HIGHLIGHT;
                ctx.strokeStyle = CONFIG.COLORS.ATTACK_HIGHLIGHT;
                ctx.lineWidth = 3;
                ctx.globalAlpha = pulse;
                this.drawHexagonOutline(ctx, x, y);
                // 内边框
                ctx.shadowBlur = 0;
                ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
                ctx.lineWidth = 1.5;
                ctx.globalAlpha = 0.8;
                this.drawHexagonOutline(ctx, x, y, -3);
                ctx.restore();
            }
            
            // 如果在威胁范围内，绘制红色半透明云图
            if (isInThreatRange) {
                ctx.save();
                
                // 计算重叠程度（多个敌方单位的威胁重叠）
                let overlapCount = 0;
                threatRangeTiles.forEach(t => {
                    if (t.q === tile.q && t.r === tile.r) overlapCount++;
                });
                
                // 重叠越多，颜色越深
                const baseAlpha = 0.15;
                const overlayAlpha = Math.min(0.4, baseAlpha + overlapCount * 0.05);
                
                // 绘制半透明红色填充
                ctx.fillStyle = `rgba(239, 68, 68, ${overlayAlpha})`;
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = Math.PI / 3 * i;
                    const hx = x + CONFIG.HEX_RADIUS * Math.cos(angle);
                    const hy = y + CONFIG.HEX_RADIUS * Math.sin(angle);
                    if (i === 0) ctx.moveTo(hx, hy);
                    else ctx.lineTo(hx, hy);
                }
                ctx.closePath();
                ctx.fill();
                
                // 添加红色警告边框
                ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([3, 3]);
                ctx.stroke();
                ctx.setLineDash([]);
                
                ctx.restore();
            }
            
            // 绘制城市（徽章样式 - 优化为六边形徽章）
            if (tile.isCity) {
                const citySize = tile.isBase ? 14 : 11;
                const hexRadius = citySize; // 在if作用域顶部定义，供后续代码使用
                const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
                
                ctx.save();
                
                // 阴影效果
                ctx.shadowBlur = 8;
                ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
                ctx.shadowOffsetY = 2;
                
                // 绘制六边形徽章
                ctx.beginPath();
                for (let i = 0; i < 6; i++) {
                    const angle = Math.PI / 3 * i - Math.PI / 6;
                    const hx = x + hexRadius * Math.cos(angle);
                    const hy = y + hexRadius * Math.sin(angle);
                    if (i === 0) ctx.moveTo(hx, hy);
                    else ctx.lineTo(hx, hy);
                }
                ctx.closePath();
                
                // 金属渐变填充
                const gradient = ctx.createRadialGradient(x, y - 3, 0, x, y, hexRadius);
                gradient.addColorStop(0, tile.isBase ? '#ffd700' : '#f5c842');
                gradient.addColorStop(0.7, tile.isBase ? '#ffa500' : '#daa520');
                gradient.addColorStop(1, tile.isBase ? '#ff8c00' : '#b8860b');
                ctx.fillStyle = gradient;
                ctx.fill();
                
                // 边框：如果有所有者，使用玩家颜色；否则使用金属色
                ctx.shadowBlur = 0;
                if (tile.owner !== null) {
                    ctx.strokeStyle = ownerColors[tile.owner];
                    ctx.lineWidth = tile.isBase ? 3.5 : 3; // 加粗突出归属
                } else {
                    ctx.strokeStyle = tile.isBase ? '#8b4513' : '#8b7355';
                    ctx.lineWidth = tile.isBase ? 2.5 : 2;
                }
                ctx.stroke();
                
                // 内部图标
                ctx.fillStyle = tile.isBase ? '#ffffff' : 'rgba(255, 255, 255, 0.9)';
                ctx.font = `bold ${tile.isBase ? 12 : 10}px Arial`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.shadowBlur = 2;
                ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
                ctx.fillText(tile.isBase ? '★' : '●', x, y);
                
                ctx.restore();
                
                // 如果城市有所有者，用颜色圆圈+旗帜清晰标识
                if (tile.owner !== null) {
                    const ownerColors = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3];
                    const flagSize = 7; // 增大标识尺寸
                    const flagX = x + hexRadius - 2;
                    const flagY = y - hexRadius + 2;
                    
                    ctx.save();
                    
                    // 外圈白色描边提升对比度
                    ctx.fillStyle = '#ffffff';
                    ctx.shadowBlur = 4;
                    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
                    ctx.beginPath();
                    ctx.arc(flagX, flagY, flagSize + 1, 0, Math.PI * 2);
                    ctx.fill();
                    
                    // 玩家颜色圆圈
                    ctx.fillStyle = ownerColors[tile.owner];
                    ctx.shadowBlur = 2;
                    ctx.beginPath();
                    ctx.arc(flagX, flagY, flagSize, 0, Math.PI * 2);
                    ctx.fill();
                    
                    // 内部小旗帜图标
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = '#ffffff';
                    ctx.font = 'bold 8px Arial';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText('⚑', flagX, flagY);
                    
                    ctx.restore();
                }
                
                // 显示占领进度条（在格子上方）
                if (tile.maxCaptureProgress > 0 && tile.captureProgress > 0 && tile.captureProgress < tile.maxCaptureProgress) {
                    ctx.save();
                    
                    const progress = tile.captureProgress;
                    const maxProgress = tile.maxCaptureProgress;
                    const barWidth = 40;  // 从30放大到40
                    const barHeight = 5;  // 从4放大到5
                    const barX = x - barWidth / 2;
                    const barY = y - hexRadius - 12; // 移到格子上方
                    
                    // 背景
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
                    ctx.fillRect(barX, barY, barWidth, barHeight);
                    
                    // 进度
                    ctx.fillStyle = '#4caf50';
                    const progressWidth = (progress / maxProgress) * barWidth;
                    ctx.fillRect(barX, barY, progressWidth, barHeight);
                    
                    // 边框
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
                    ctx.lineWidth = 1;
                    ctx.strokeRect(barX, barY, barWidth, barHeight);
                    
                    ctx.restore();
                }
            }
            
            // 绘制单位（最多3个，横向排列）
            if (tile.units && tile.units.length > 0) {
                const unitCount = tile.units.length;
                const spacing = 20; // 单位之间的间距
                const startX = x - (spacing * (unitCount - 1)) / 2;
                
                tile.units.forEach((unit, index) => {
                    const unitX = startX + index * spacing;
                    const isFirst = index === 0;
                    
                    // 绘制单位
                    unit.draw(ctx, unitX, y, isFirst);
                    
                    // 如果是敌方单位且在攻击范围内，显示威胁提示
                    if (game && isInAttackRange && isFirst) {
                        const selectedUnit = selectedTile?.units?.[game.selectedUnitIndex];
                        if (selectedUnit && unit.owner !== selectedUnit.owner) {
                            this.drawThreatIndicator(ctx, unitX, y, selectedUnit, unit, game);
                        }
                    }
                });
                
                // 【方案A-1修正】堆叠计数角标（在格子左上角，只绘制一次）
                if (unitCount > 1) {
                    const badgeRadius = 8;
                    const badgeX = x - CONFIG.HEX_RADIUS * 0.7;
                    const badgeY = y - CONFIG.HEX_RADIUS * 0.7;
                    
                    ctx.save();
                    // 背景圆形
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
                    ctx.beginPath();
                    ctx.arc(badgeX, badgeY, badgeRadius, 0, Math.PI * 2);
                    ctx.fill();
                    
                    // 边框
                    ctx.strokeStyle = '#fbbf24';
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                    
                    // 数字
                    ctx.fillStyle = '#ffffff';
                    ctx.font = 'bold 11px Arial';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(`×${unitCount}`, badgeX, badgeY);
                    ctx.restore();
                }
            }
        });
        
        // 第二遍：绘制攻击箭头（在所有单位之上）
        if (selectedTile && selectedTile.units && selectedTile.units.length > 0 && game) {
            const selectedUnit = selectedTile.units[game.selectedUnitIndex];
            if (selectedUnit) {
                const fromPos = Utils.axialToPixel(selectedTile.q, selectedTile.r, CONFIG.HEX_RADIUS);
                const fromX = fromPos.x + offsetX;
                const fromY = fromPos.y + offsetY;
                
                attackRangeTiles.forEach(targetTile => {
                    if (targetTile.units && targetTile.units.length > 0) {
                        const toPos = Utils.axialToPixel(targetTile.q, targetTile.r, CONFIG.HEX_RADIUS);
                        const toX = toPos.x + offsetX;
                        const toY = toPos.y + offsetY;
                        
                        this.drawAttackArrow(ctx, fromX, fromY, toX, toY);
                    }
                });
            }
        }
    }
    
    // 绘制六边形
    // 绘制军事坐标网格
    drawMilitaryGrid(ctx, offsetX, offsetY) {
        ctx.save();

        // 使用极细实线和非常低的透明度，营造老旧战术纸质感
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.lineWidth = 0.5;
        ctx.setLineDash([]);

        // 绘制六边形网格线（并在顶点绘制小十字准星）
        const zoomLevel = (typeof CONFIG.ZOOM !== 'undefined') ? CONFIG.ZOOM : 1;
        this.tiles.forEach(tile => {
            const pos = Utils.axialToPixel(tile.q, tile.r, CONFIG.HEX_RADIUS);
            const x = pos.x + offsetX;
            const y = pos.y + offsetY;

            // 绘制六边形细线边框（更精密）
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i;
                const hx = x + CONFIG.HEX_RADIUS * Math.cos(angle);
                const hy = y + CONFIG.HEX_RADIUS * Math.sin(angle);
                if (i === 0) ctx.moveTo(hx, hy);
                else ctx.lineTo(hx, hy);
            }
            ctx.closePath();
            ctx.stroke();

            // 在顶点处绘制十字准星以增强精密感
            this.drawCornerCross(ctx, x, y, CONFIG.HEX_RADIUS);

            // 缩放允许时绘制坐标编号（军用样式，如0214）
            if (zoomLevel > 0.8) {
                try {
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
                    ctx.font = '8px monospace';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    const coordStr = `${String(tile.q + 10).slice(-2)}${String(tile.r + 10).slice(-2)}`;
                    ctx.fillText(coordStr, x, y + CONFIG.HEX_RADIUS * 0.78);
                } catch (e) {
                    // 防御性处理：若ctx/font不可用，则跳过
                }
            }
        });

        ctx.restore();
    }
    
    drawHexagon(ctx, x, y, tile, isSelected) {
        ctx.save(); // 保护整个六边形绘制过程
        
        const radius = CONFIG.HEX_RADIUS;
        
        // 创建六边形路径
        const createHexPath = () => {
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                const angle = Math.PI / 3 * i;
                const hx = x + radius * Math.cos(angle);
                const hy = y + radius * Math.sin(angle);
                if (i === 0) {
                    ctx.moveTo(hx, hy);
                } else {
                    ctx.lineTo(hx, hy);
                }
            }
            ctx.closePath();
        };
        
        // 1. 绘制地形基础颜色（低饱和纸张质感）
        createHexPath();
        let baseColor = CONFIG.COLORS.LAND;
        let darkColor = CONFIG.COLORS.LAND_DARK;
        
        switch (tile.terrain) {
            case CONFIG.TERRAIN.WATER:
                baseColor = CONFIG.COLORS.WATER;
                darkColor = CONFIG.COLORS.WATER_DARK;
                break;
            case CONFIG.TERRAIN.MOUNTAIN:
                baseColor = CONFIG.COLORS.MOUNTAIN;
                darkColor = CONFIG.COLORS.MOUNTAIN_DARK;
                break;
            case CONFIG.TERRAIN.FOREST:
                baseColor = CONFIG.COLORS.FOREST;
                darkColor = CONFIG.COLORS.FOREST_DARK;
                break;
        }
        
        ctx.fillStyle = baseColor;
        ctx.fill();
        // 城市/基地边框将后置绘制到更下方的特定流程，避免覆盖纹理
        
        // 2. 添加地形纹理（世界征服者风格）
        ctx.save();
        createHexPath();
        ctx.clip();
        
        if (tile.terrain === CONFIG.TERRAIN.WATER) {
            // 海洋波浪纹理
            ctx.strokeStyle = darkColor;
            ctx.lineWidth = 1;
            ctx.globalAlpha = 0.25;
            for (let i = 0; i < 2; i++) {
                ctx.beginPath();
                ctx.moveTo(x - radius, y + i * 8 - 4);
                ctx.quadraticCurveTo(x - radius/2, y + i * 8 - 6, x, y + i * 8 - 4);
                ctx.quadraticCurveTo(x + radius/2, y + i * 8 - 2, x + radius, y + i * 8 - 4);
                ctx.stroke();
            }
            ctx.globalAlpha = 1.0;
        } else if (tile.terrain === CONFIG.TERRAIN.MOUNTAIN) {
            // 山地纹理（多个小山峰）
            ctx.fillStyle = darkColor;
            ctx.globalAlpha = 0.35;
            const peaks = [{x: -8, h: 10}, {x: 0, h: 12}, {x: 8, h: 9}];
            peaks.forEach(peak => {
                ctx.beginPath();
                ctx.moveTo(x + peak.x - 6, y + 6);
                ctx.lineTo(x + peak.x, y - peak.h + 6);
                ctx.lineTo(x + peak.x + 6, y + 6);
                ctx.closePath();
                ctx.fill();
            });
            ctx.globalAlpha = 1.0;
        } else if (tile.terrain === CONFIG.TERRAIN.FOREST) {
            // 森林纹理（树木符号）
            ctx.fillStyle = darkColor;
            ctx.globalAlpha = 0.4;
            // 绘制3-4棵简化树
            const trees = [{x: -10, y: -5}, {x: 5, y: -3}, {x: -2, y: 6}, {x: 8, y: 8}];
            trees.forEach(tree => {
                // 树冠（三角形）
                ctx.beginPath();
                ctx.moveTo(x + tree.x - 3, y + tree.y);
                ctx.lineTo(x + tree.x, y + tree.y - 5);
                ctx.lineTo(x + tree.x + 3, y + tree.y);
                ctx.closePath();
                ctx.fill();
                // 树干（小矩形）
                ctx.fillRect(x + tree.x - 0.5, y + tree.y, 1, 2);
            });
            ctx.globalAlpha = 1.0;
        } else {
            // 平原纹理（细微的点状图案）
            ctx.fillStyle = darkColor;
            ctx.globalAlpha = 0.15;
            for (let i = 0; i < 6; i++) {
                const angle = (Math.PI * 2 / 6) * i + tile.q * 0.5;
                const px = x + Math.cos(angle) * radius * 0.5;
                const py = y + Math.sin(angle) * radius * 0.5;
                ctx.fillRect(px, py, 1.5, 1.5);
            }
            ctx.globalAlpha = 1.0;
        }
        
        ctx.restore();
        
        // 3. 玩家领土标识（增强渐变覆盖层）
        if (tile.owner !== null) {
            const ownerColors = [
                CONFIG.COLORS.PLAYER1,
                CONFIG.COLORS.PLAYER2,
                CONFIG.COLORS.PLAYER3
            ];
            const ownerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            
            // 增强径向渐变，使领土更明显
            const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
            gradient.addColorStop(0, ownerColor + '18'); // 中心透明度提升
            gradient.addColorStop(0.7, ownerColor + '35'); // 中间区域增强
            gradient.addColorStop(1, ownerColor + '45'); // 边缘更加明显
            
            createHexPath();
            ctx.fillStyle = gradient;
            ctx.fill();
        }
        
        // 4. 简约边框设计
        createHexPath();
        // 选中态：绘制战术角标 + 扫描线动画（模仿电子终端）
        if (isSelected) {
            ctx.strokeStyle = CONFIG.COLORS.SELECTED;
            ctx.lineWidth = 1.8;
            // 角标（L型）
            for (let i = 0; i < 6; i++) {
                if (i % 2 === 0) continue;
                const a = Math.PI / 3 * i;
                const px = x + radius * Math.cos(a);
                const py = y + radius * Math.sin(a);
                ctx.beginPath();
                ctx.arc(px, py, 5, a - 0.5, a + 0.5);
                ctx.stroke();
            }

            // 扫描线（在六边形内绘制水平细线，随时间滚动）
            try {
                ctx.save();
                createHexPath();
                ctx.clip();
                ctx.globalAlpha = 0.08;
                ctx.strokeStyle = CONFIG.COLORS.SELECTED;
                ctx.lineWidth = 1;
                const spacing = 4;
                const offset = (Date.now() / 30) % spacing;
                for (let sy = y - radius; sy <= y + radius; sy += spacing) {
                    ctx.beginPath();
                    ctx.moveTo(x - radius, sy + offset);
                    ctx.lineTo(x + radius, sy + offset);
                    ctx.stroke();
                }
                ctx.restore();
            } catch (e) {}
        }

        // 玩家领土边框或中立细边框
        if (tile.owner !== null) {
            const ownerColors = [
                CONFIG.COLORS.PLAYER1,
                CONFIG.COLORS.PLAYER2,
                CONFIG.COLORS.PLAYER3
            ];
            // 使用亮化后的颜色（受 CONFIG 控制）以提升可视性
            const rawOwnerColor = ownerColors[tile.owner] || CONFIG.COLORS.NEUTRAL;
            const territoryBrighten = (CONFIG.VISUALS && CONFIG.VISUALS.BORDER_BRIGHTEN_TERRITORY) || 0.12;
            ctx.strokeStyle = this.brightenColor ? this.brightenColor(rawOwnerColor, territoryBrighten) : rawOwnerColor;
            ctx.lineWidth = 2.2;
            ctx.stroke();
        } else {
            ctx.strokeStyle = CONFIG.COLORS.GRID;
            ctx.lineWidth = 0.5;
            ctx.globalAlpha = 0.5;
            ctx.stroke();
            ctx.globalAlpha = 1.0;
        }

        // 城市/基地特殊标识（改为 NATO 风格图标：方框内叉）
        if (tile.isCity) {
            ctx.save();
            const size = tile.isBase ? 14 : 11;
            const half = size / 2;
            const ownerColor = tile.owner !== null ? ( [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3][tile.owner] || CONFIG.COLORS.NEUTRAL ) : 'rgba(255,255,255,0.6)';

            // 主权城市：边框更亮、更粗，并带呼吸脉冲
            if (tile.owner !== null) {
                try {
                    const rawOwnerColor = [CONFIG.COLORS.PLAYER1, CONFIG.COLORS.PLAYER2, CONFIG.COLORS.PLAYER3][tile.owner] || CONFIG.COLORS.NEUTRAL;
                    const cityBorderColor = this.brightenColor ? this.brightenColor(rawOwnerColor, 0.5) : rawOwnerColor;
                    // 脉冲强度（受 CONFIG 控制的周期）
                    const period = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_PULSE_PERIOD) || 500;
                    const pulse = 0.7 + 0.45 * (Math.sin(Date.now() / period) * 0.5 + 0.5);

                    // 外层光环（宽度受 CONFIG 控制）
                    ctx.save();
                    ctx.globalCompositeOperation = 'lighter';
                    ctx.strokeStyle = cityBorderColor;
                    ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_GLOW_WIDTH) || 14;
                    ctx.globalAlpha = Math.min(0.22 * pulse, 0.5);
                    createHexPath();
                    ctx.stroke();
                    ctx.restore();

                    // 主线（显著加粗，宽度可由 CONFIG 控制）
                    ctx.save();
                    ctx.strokeStyle = cityBorderColor;
                    ctx.lineWidth = (CONFIG.VISUALS && CONFIG.VISUALS.CITY_BORDER_WIDTH) || 6.0;
                    ctx.globalAlpha = Math.min(0.7 * pulse, 1.0);
                    createHexPath();
                    ctx.stroke();
                    ctx.restore();

                    // 内层高光细线
                    ctx.save();
                    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
                    ctx.lineWidth = 1.6;
                    ctx.globalAlpha = 0.9 * Math.min(pulse, 1.0);
                    createHexPath();
                    ctx.stroke();
                    ctx.restore();
                } catch (e) {}
            }

            // 保留内置标识（方框内叉）以维持识别性
            ctx.lineWidth = 1.2;
            const territoryBrighten2 = (CONFIG.VISUALS && CONFIG.VISUALS.BORDER_BRIGHTEN_TERRITORY) || 0.12;
            ctx.strokeStyle = this.brightenColor ? this.brightenColor(ownerColor, territoryBrighten2) : ownerColor;
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.beginPath();
            ctx.rect(x - half, y - half, size, size);
            ctx.fill();
            ctx.stroke();

            // X 标志（白色）
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x - half + 3, y - half + 3);
            ctx.lineTo(x + half - 3, y + half - 3);
            ctx.moveTo(x + half - 3, y - half + 3);
            ctx.lineTo(x - half + 3, y + half - 3);
            ctx.stroke();

            // 若是争夺中，绘制斜纹填充
            if (tile.isContested) {
                this.drawStripePattern(ctx, x, y, radius, ownerColor);
            }

            ctx.restore();
        }
        
        ctx.restore(); // 恢复Canvas状态
    }

    // 辅助：在六边形顶点处绘制小十字，用于网格精密感
    drawCornerCross(ctx, x, y, r) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 0.8;
        for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 3 * i;
            const hx = x + r * Math.cos(angle);
            const hy = y + r * Math.sin(angle);
            const s = 2;
            ctx.beginPath();
            ctx.moveTo(hx - s, hy);
            ctx.lineTo(hx + s, hy);
            ctx.moveTo(hx, hy - s);
            ctx.lineTo(hx, hy + s);
            ctx.stroke();
        }
        ctx.restore();
    }

    // 辅助：绘制占领条纹（对争夺地块使用）
    drawStripePattern(ctx, x, y, r, color) {
        ctx.save();
        // 裁剪到六边形
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const a = Math.PI / 3 * i;
            const hx = x + r * Math.cos(a);
            const hy = y + r * Math.sin(a);
            if (i === 0) ctx.moveTo(hx, hy); else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.clip();

        // 绘制斜纹
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.18;
        const spacing = 6;
        for (let dx = -r; dx <= r; dx += spacing) {
            ctx.beginPath();
            ctx.moveTo(x - r + dx, y - r);
            ctx.lineTo(x + r + dx, y + r);
            ctx.stroke();
        }

        ctx.restore();
    }

    // 辅助：将颜色变亮（支持 #rrggbb 与 rgba(...)）
    brightenColor(col, amount = 0.2) {
        try {
            // hex 形式
            if (col[0] === '#') {
                const hex = col.replace('#', '');
                const r = parseInt(hex.substring(0,2),16);
                const g = parseInt(hex.substring(2,4),16);
                const b = parseInt(hex.substring(4,6),16);
                const nr = Math.min(255, Math.round(r + (255 - r) * amount));
                const ng = Math.min(255, Math.round(g + (255 - g) * amount));
                const nb = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${nr}, ${ng}, ${nb}, 1)`;
            }

            // rgba(r,g,b,a) 形式
            if (col.startsWith('rgba')) {
                const parts = col.replace(/rgba\(|\)|\s/g,'').split(',');
                let r = parseInt(parts[0],10);
                let g = parseInt(parts[1],10);
                let b = parseInt(parts[2],10);
                const a = parts[3] ? parseFloat(parts[3]) : 1;
                r = Math.min(255, Math.round(r + (255 - r) * amount));
                g = Math.min(255, Math.round(g + (255 - g) * amount));
                b = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${r}, ${g}, ${b}, ${a})`;
            }

            // rgb(...) 形式或其他，尝试简单替换为 rgba
            if (col.startsWith('rgb')) {
                const parts = col.replace(/rgb\(|\)|\s/g,'').split(',');
                let r = parseInt(parts[0],10);
                let g = parseInt(parts[1],10);
                let b = parseInt(parts[2],10);
                r = Math.min(255, Math.round(r + (255 - r) * amount));
                g = Math.min(255, Math.round(g + (255 - g) * amount));
                b = Math.min(255, Math.round(b + (255 - b) * amount));
                return `rgba(${r}, ${g}, ${b}, 1)`;
            }
        } catch (e) {
            return col; // 失败则返回原色
        }
        return col;
    }
    
    // 绘制六边形轮廓（用于攻击范围高亮）
    drawHexagonOutline(ctx, x, y, offset = 0) {
        const radius = CONFIG.HEX_RADIUS + offset;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const angle = Math.PI / 3 * i;
            const hx = x + radius * Math.cos(angle);
            const hy = y + radius * Math.sin(angle);
            if (i === 0) {
                ctx.moveTo(hx, hy);
            } else {
                ctx.lineTo(hx, hy);
            }
        }
        ctx.closePath();
        ctx.stroke();
    }
    
    // 绘制攻击箭头（从选中单位到目标）
    drawAttackArrow(ctx, fromX, fromY, toX, toY) {
        ctx.save();
        
        // 计算方向和距离
        const dx = toX - fromX;
        const dy = toY - fromY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx);
        
        // 缩短箭头，不要覆盖单位
        const offset = 25;
        const startX = fromX + Math.cos(angle) * offset;
        const startY = fromY + Math.sin(angle) * offset;
        const endX = toX - Math.cos(angle) * offset;
        const endY = toY - Math.sin(angle) * offset;
        
        // 绘制虚线
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);
        
        // 绘制箭头头部
        const arrowSize = 8;
        ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
        ctx.beginPath();
        ctx.moveTo(endX, endY);
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle - Math.PI / 6),
            endY - arrowSize * Math.sin(angle - Math.PI / 6)
        );
        ctx.lineTo(
            endX - arrowSize * Math.cos(angle + Math.PI / 6),
            endY - arrowSize * Math.sin(angle + Math.PI / 6)
        );
        ctx.closePath();
        ctx.fill();
        
        ctx.restore();
    }
    
    // 绘制威胁指示器（在敌方单位上方）
    drawThreatIndicator(ctx, x, y, attacker, defender, game) {
        ctx.save();
        
        // 预测战斗结果
        const distance = Utils.hexDistance(
            game.selectedTile.q, game.selectedTile.r,
            this.getTileAt(defender).q, this.getTileAt(defender).r
        );
        
        // 计算地形加成
        const defenderTile = this.tiles.find(t => 
            t.units && t.units.some(u => u === defender)
        );
        let terrainBonus = 0;
        if (defenderTile) {
            if (defenderTile.isBase) terrainBonus = 1.2;
            else if (defenderTile.terrain === 'mountain') terrainBonus = 0.8;
            else if (defenderTile.terrain === 'forest') terrainBonus = 0.3;
            else if (defenderTile.isCity) terrainBonus = 0.4;
        }
        
        const prediction = attacker.predictCombat(defender, terrainBonus, distance);
        
        // 【方案A-2】Ghost Damage：在敌人HP条上绘制预扣伤害阴影
        const radius = 14;
        const barWidth = radius * 1.6;
        const barHeight = 3;
        const barY = y + radius + 5;
        const currentHP = defender.currentHealth;
        const maxHP = defender.stats.health;
        const damageToTake = prediction.damage;
        const hpAfterDamage = Math.max(0, currentHP - damageToTake);
        
        // 绘制预扣损失的HP（暗红色半透明）
        const currentPercent = currentHP / maxHP;
        const afterPercent = hpAfterDamage / maxHP;
        const lossPercent = currentPercent - afterPercent;
        
        if (lossPercent > 0) {
            const lossWidth = barWidth * lossPercent;
            const lossX = x - barWidth / 2 + barWidth * afterPercent;
            
            // 半透明红色覆盖层（Ghost Damage）
            ctx.fillStyle = 'rgba(239, 68, 68, 0.6)';
            ctx.fillRect(lossX, barY, lossWidth, barHeight);
            
            // 虚线边框标识预扣区域
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
            ctx.lineWidth = 1;
            ctx.setLineDash([2, 2]);
            ctx.strokeRect(lossX, barY, lossWidth, barHeight);
            ctx.setLineDash([]);
        }
        
        // 根据战斗结果显示图标
        const iconY = y - 24;
        ctx.font = '14px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // 背景圆
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.beginPath();
        ctx.arc(x, iconY, 10, 0, Math.PI * 2);
        ctx.fill();
        
        // 图标
        if (prediction.targetDestroyed) {
            // 可一击击杀
            ctx.fillStyle = '#10b981';
            ctx.fillText('💀', x, iconY);
        } else if (prediction.attackerDestroyed) {
            // 反击会被击杀
            ctx.fillStyle = '#ef4444';
            ctx.fillText('⚠️', x, iconY);
        } else if (prediction.counterDamage > 0) {
            // 会反击
            ctx.fillStyle = '#f59e0b';
            ctx.fillText('⚔️', x, iconY);
        }
        
        ctx.restore();
    }
    
    // 辅助方法：根据单位找到其所在tile
    getTileAt(unit) {
        return this.tiles.find(t => t.units && t.units.includes(unit));
    }
}
