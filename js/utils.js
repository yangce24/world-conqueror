// 工具函数
const Utils = {
    // 将轴坐标转换为像素坐标
    axialToPixel(q, r, radius) {
        const x = radius * (Math.sqrt(3) * q + Math.sqrt(3) / 2 * r);
        const y = radius * (3 / 2 * r);
        return { x, y };
    },
    
    // 将像素坐标转换为轴坐标
    pixelToAxial(x, y, radius) {
        const q = (Math.sqrt(3) / 3 * x - 1 / 3 * y) / radius;
        const r = (2 / 3 * y) / radius;
        return this.cubeRound(q, -q - r, r);
    },
    
    // 立方坐标四舍五入
    cubeRound(x, y, z) {
        let rx = Math.round(x);
        let ry = Math.round(y);
        let rz = Math.round(z);
        
        const xDiff = Math.abs(rx - x);
        const yDiff = Math.abs(ry - y);
        const zDiff = Math.abs(rz - z);
        
        if (xDiff > yDiff && xDiff > zDiff) {
            rx = -ry - rz;
        } else if (yDiff > zDiff) {
            ry = -rx - rz;
        } else {
            rz = -rx - ry;
        }
        
        return { q: rx, r: rz };
    },
    
    // 计算两个六边形之间的距离
    hexDistance(q1, r1, q2, r2) {
        return (Math.abs(q1 - q2) + Math.abs(q1 + r1 - q2 - r2) + Math.abs(r1 - r2)) / 2;
    },
    
    // 偏移坐标转轴坐标
    offsetToAxial(col, row) {
        const q = col - Math.floor(row / 2);
        const r = row;
        return { q, r };
    },
    
    // 获取相邻的六边形
    getNeighbors(q, r) {
        const directions = [
            [+1, 0], [+1, -1], [0, -1],
            [-1, 0], [-1, +1], [0, +1]
        ];
        return directions.map(dir => ({
            q: q + dir[0],
            r: r + dir[1]
        }));
    },
    
    // 随机整数
    randomInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },
    
    // 随机选择数组元素
    randomChoice(array) {
        return array[Math.floor(Math.random() * array.length)];
    }
};
