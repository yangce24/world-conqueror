// Visual effects system for concise battlefield "satellite" style effects
class BaseEffect {
    static renderScale = 1;

    constructor(x, y, duration) {
        this.x = x;
        this.y = y;
        this.life = 1.0; // 1.0 -> 0.0
        this.decay = 1.0 / Math.max(1, duration); // decay per ms assuming deltaTime measured in ms
        this.isDead = false;
        this._s = BaseEffect.renderScale;
    }

    update(deltaTime) {
        if (this.isDead) return;
        this.life -= this.decay * deltaTime;
        if (this.life <= 0) {
            this.life = 0;
            this.isDead = true;
        }
    }

    // 缓动：先快后慢
    easeOutQuad(t) { return t * (2 - t); }

    draw(ctx) { /* 子类实现 */ }
}

class VisualEffectManager {
    constructor() {
        this.effects = [];
        this.shakeAmount = 0;
        this.shakeDecay = 0;
        this.maxEffects = 80; // 上限防止特效堆积导致卡顿
    }

    addEffect(effect) {
        if (this.effects.length >= this.maxEffects) {
            // 移除最旧的已死亡或最老的特效
            this.effects.shift();
        }
        this.effects.push(effect);
    }

    // 触发屏幕震动，强度越大，衰减速度通常配大
    triggerShake(amount, durationMs = 300) {
        if (amount > this.shakeAmount) {
            this.shakeAmount = amount;
            this.shakeDecay = amount / (durationMs / 16); // 按每帧降低多少大概算
        }
    }

    update(deltaTime) {
        if (this.shakeAmount > 0) {
            this.shakeAmount -= this.shakeDecay * (deltaTime / 16);
            if (this.shakeAmount < 0) this.shakeAmount = 0;
        }

        // 更新所有特效
        for (const fx of this.effects) fx.update(deltaTime);
        // 原地移除死亡特效（避免 .filter() 每帧分配新数组）
        let w = 0;
        for (let i = 0; i < this.effects.length; i++) {
            if (!this.effects[i].isDead) {
                this.effects[w++] = this.effects[i];
            }
        }
        this.effects.length = w;
    }

    draw(ctx) {
        // 各特效自行管理阴影，不做全局 shadowBlur（避免无效 GPU 开销）
        for (const fx of this.effects) {
            try { fx.draw(ctx); } catch (e) {}
        }
    }

    triggerAttack(startPos, endPos, unitType) {
        // Muzzle flash
        this.addEffect(new MuzzleFlashEffect(startPos.x, startPos.y, unitType));

        // Tracer
        let tracerType = 'bullet';
        if (unitType === 'ARTILLERY') tracerType = 'shell_light';
        if (unitType === 'HOWITZER') tracerType = 'shell';
        if (unitType === 'TANK' || unitType === 'HEAVY_TANK') tracerType = 'cannon';

        const tracer = new TracerEffect(startPos, endPos, tracerType);
        this.addEffect(tracer);

        // 根据兵种返回建议的飞行时间与命中后结算延迟
        const travelTime = tracer.duration;
        // impactDelay：命中后到最终结算（移除/推进）的视觉缓冲
        const impactDelayMap = {
            'INFANTRY': 120,
            'TANK': 200,
            'HEAVY_TANK': 280,
            'ARTILLERY': 240,
            'HOWITZER': 600,
            'BOMBER': 360,
            'FIGHTER': 160
        };
        const impactDelay = impactDelayMap[unitType] || 160;

        return { travelTime, impactDelay };
    }
}

// --- Muzzle flash: 非常短促的冷色闪光 ---
class MuzzleFlashEffect extends BaseEffect {
    constructor(x, y, unitType) {
        super(x, y, unitType === 'HOWITZER' ? 160 : 110); // ms
        this.maxRadius = unitType === 'HOWITZER' ? 28 : 18;
    }

    draw(ctx) {
        const s = this._s || 1;
        const currentRadius = this.maxRadius * s * this.easeOutQuad(1 - this.life);
        const opacity = Math.max(0, this.life) * 1.1;

        ctx.save();
        ctx.translate(this.x, this.y);

        // 三层堆叠圆替代径向渐变（避免每帧 createRadialGradient）
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.5, opacity * 0.5)})`;
        ctx.beginPath();
        ctx.arc(0, 0, currentRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(180,240,255,${Math.min(0.6, opacity * 0.6)})`;
        ctx.beginPath();
        ctx.arc(0, 0, currentRadius * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,255,240,${Math.min(1, opacity)})`;
        ctx.beginPath();
        ctx.arc(0, 0, currentRadius * 0.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}

// --- Tracer: 直线或简化抛物线弹道 ---
class TracerEffect extends BaseEffect {
    constructor(startPos, endPos, type) {
        // shell_light (反坦克炮): 较快、低弧；shell (榴弹炮): 慢、高弧
        const durMap = { shell: 700, shell_light: 400 };
        super(startPos.x, startPos.y, durMap[type] || 220);
        this.start = { x: startPos.x, y: startPos.y };
        this.end = { x: endPos.x, y: endPos.y };
        this.type = type;
        this.duration = durMap[type] || 220;
    }

    draw(ctx) {
        const s = this._s || 1;
        const t = this.easeOutQuad(1 - this.life);
        const currentX = this.start.x + (this.end.x - this.start.x) * t;
        const currentY = this.start.y + (this.end.y - this.start.y) * t;

        const tailLag = 0.18;
        const tailT = Math.max(0, t - tailLag);
        const tailX = this.start.x + (this.end.x - this.start.x) * tailT;
        const tailY = this.start.y + (this.end.y - this.start.y) * tailT;

        ctx.save();
        if (this.type === 'shell' || this.type === 'shell_light') {
            // 抛物线弹道：榴弹炮高弧(120px)，反坦克炮低平弧(50px)
            const arcHeight = (this.type === 'shell' ? 120 : 50) * s;
            const arcY = currentY - Math.sin(t * Math.PI) * arcHeight;
            // 弹道尾迹虚线
            ctx.beginPath();
            ctx.moveTo(this.start.x, this.start.y);
            ctx.lineTo(currentX, arcY);
            ctx.strokeStyle = this.type === 'shell' ? 'rgba(255,220,120,0.6)' : 'rgba(255,200,100,0.55)';
            ctx.lineWidth = (this.type === 'shell' ? 3.5 : 2.4) * s;
            ctx.setLineDash([6 * s, 5 * s]);
            ctx.stroke();
            // 弹道主线
            ctx.beginPath();
            ctx.moveTo(this.start.x, this.start.y);
            ctx.lineTo(currentX, arcY);
            ctx.strokeStyle = this.type === 'shell' ? 'rgba(255,240,180,0.95)' : 'rgba(255,230,160,0.9)';
            ctx.lineWidth = (this.type === 'shell' ? 2.5 : 1.8) * s;
            ctx.setLineDash([]);
            ctx.stroke();
            // 弹头
            ctx.fillStyle = '#fff';
            ctx.shadowColor = this.type === 'shell' ? 'rgba(255,200,50,0.9)' : 'rgba(255,180,40,0.7)';
            ctx.shadowBlur = (this.type === 'shell' ? 8 : 5) * s;
            ctx.beginPath();
            ctx.arc(currentX, arcY, (this.type === 'shell' ? 3.5 : 2.2) * s, 0, Math.PI * 2);
            ctx.fill();
        } else {
            // 弹道线（两段叠加替代线性渐变，避免每帧 createLinearGradient）
            const lw = (this.type === 'cannon' ? 3.5 : 2.0) * s;
            // 外光晕
            ctx.strokeStyle = 'rgba(255,200,100,0.25)';
            ctx.lineWidth = lw + 2 * s;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(currentX, currentY);
            ctx.stroke();
            // 主线
            ctx.strokeStyle = 'rgba(255,240,200,0.9)';
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(currentX, currentY);
            ctx.stroke();
            // 高亮头
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(currentX, currentY, Math.max(2 * s, lw * 0.7), 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}

// --- Explosion: 尘土火光（击杀增强：更大更亮，火焰色） ---
// howitzer: enormous blast with splash radius indicator
class ExplosionEffect extends BaseEffect {
    constructor(x, y, unitType, isKill = false) {
        super(x, y, isKill ? 520 : 420);
        let baseR;
        if (unitType === 'HOWITZER') baseR = 48;
        else if (unitType === 'HEAVY_TANK' || unitType === 'ARTILLERY') baseR = 34;
        else baseR = 20;
        this.maxRadius = isKill ? baseR * 1.3 : baseR;
        this.isKill = isKill;
        this.isHowitzer = unitType === 'HOWITZER';
        const count = isKill ? 12 : (this.isHowitzer ? 14 : 7);
        this.puffs = Array.from({ length: count }, () => {
            const colorBase = isKill || this.isHowitzer ? (Math.random() < 0.5
                ? [255, 160, 40] : [255, 80, 20]) : null;
            return {
                dx: (Math.random() - 0.5) * this.maxRadius,
                dy: (Math.random() - 0.5) * this.maxRadius * 0.8,
                rRatio: 0.4 + Math.random() * 0.8,
                delay: Math.random() * 0.35,
                colorBase
            };
        });
    }

    draw(ctx) {
        const s = this._s || 1;
        const progress = this.easeOutQuad(1 - this.life);
        ctx.save();
        ctx.translate(this.x, this.y);

        // 榴弹炮溅射范围指示环（6格邻格的视觉表现）
        if (this.isHowitzer && progress < 0.7) {
            const splashRingAlpha = (1 - progress / 0.7) * 0.4;
            ctx.strokeStyle = `rgba(255,140,30,${splashRingAlpha.toFixed(2)})`;
            ctx.lineWidth = 2.5 * s;
            ctx.setLineDash([8 * s, 5 * s]);
            ctx.beginPath();
            ctx.arc(0, 0, 74 * s, 0, Math.PI * 2); // 6格半径 (hexRadius * 2 ≈ 74)
            ctx.stroke();
            ctx.setLineDash([]);
            // 第二圈（衰减）
            ctx.strokeStyle = `rgba(255,200,80,${(splashRingAlpha * 0.5).toFixed(2)})`;
            ctx.lineWidth = 1.5 * s;
            ctx.beginPath();
            ctx.arc(0, 0, 74 * s * progress, 0, Math.PI * 2);
            ctx.stroke();
        }

        // 核心闪光
        if (progress < 0.45) {
            const coreOpacity = 1 - (progress / 0.45);
            // 榴弹炮击杀爆炸核心更亮更橙
            const coreColor = (this.isKill || this.isHowitzer)
                ? `rgba(255,220,100,${Math.min(1, coreOpacity * 1.3)})`
                : `rgba(255,240,180,${Math.min(1, coreOpacity)})`;
            ctx.fillStyle = coreColor;
            ctx.beginPath();
            ctx.arc(0, 0, this.maxRadius * s * 0.6 * progress, 0, Math.PI * 2);
            ctx.fill();
        }

        // 碎屑扩散
        for (const puff of this.puffs) {
            let puffProgress = (progress - puff.delay) / (1 - puff.delay);
            if (puffProgress < 0 || puffProgress > 1) continue;
            puffProgress = this.easeOutQuad(puffProgress);
            const currentR = this.maxRadius * s * puff.rRatio * puffProgress;
            const opacity = (1 - puffProgress) * 0.95;
            if ((this.isKill || this.isHowitzer) && puff.colorBase) {
                const [r, g, b] = puff.colorBase;
                ctx.fillStyle = `rgba(${r},${g},${b},${opacity.toFixed(2)})`;
            } else {
                ctx.fillStyle = `rgba(170,140,120,${opacity})`;
            }
            ctx.beginPath();
            ctx.arc(puff.dx * s * puffProgress, puff.dy * s * puffProgress - progress * 12 * s, currentR, 0, Math.PI * 2);
            ctx.fill();
        }

        // 冲击波环
        const ringColor = (this.isKill || this.isHowitzer)
            ? `rgba(255,120,30,${0.8 * this.life})`
            : `rgba(80,50,20,${0.8 * this.life})`;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = ((this.isKill || this.isHowitzer) ? 3.5 : 2.5) * s;
        ctx.beginPath();
        ctx.ellipse(0, 0, this.maxRadius * s * progress, this.maxRadius * s * 0.65 * progress, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    }
}

// --- 金属火星粒子（中度受损 HP<60%，高速弹射+重力下落） ---
class SparkParticle extends BaseEffect {
    constructor(x, y, count = 5) {
        super(x, y, 300);
        this.parts = Array.from({ length: count }, () => {
            const angle = (Math.random() - 0.5) * Math.PI * 0.6 - Math.PI * 0.5;
            const speed = 2.5 + Math.random() * 3.0;
            return {
                dx: 0,
                dy: 0,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                size: 1.0 + Math.random() * 1.5,
                life: 0.8 + Math.random() * 0.2
            };
        });
    }

    update(deltaTime) {
        super.update(deltaTime);
        const dt = deltaTime / 16.666;
        for (const p of this.parts) {
            p.dx += p.vx * dt * 0.8;
            p.dy += p.vy * dt * 0.8;
            p.vy += 0.12 * dt;
            p.size *= 0.965;
            if (p.life > 0) p.life -= deltaTime / 300;
        }
    }

    draw(ctx) {
        if (this.life <= 0) return;
        const s = this._s || 1;
        ctx.save();
        for (const p of this.parts) {
            if (p.life <= 0 || p.size * s < 0.3) continue;
            const px = this.x + p.dx * s;
            const py = this.y + p.dy * s;
            const alpha = Math.min(1, p.life * 3);
            ctx.globalAlpha = alpha;
            // 光晕
            ctx.fillStyle = 'rgba(255,200,80,0.3)';
            ctx.beginPath();
            ctx.arc(px, py, p.size * s * 1.8, 0, Math.PI * 2);
            ctx.fill();
            // 核心
            ctx.fillStyle = 'rgb(255,230,160)';
            ctx.beginPath();
            ctx.arc(px, py, p.size * s * 0.5, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

// --- 受损小火苗（重度受损，HP<30%） ---
class FireFlicker extends BaseEffect {
    constructor(x, y) {
        super(x, y, 500);
        this.ox = (Math.random() - 0.5) * 10;
        this.oy = (Math.random() - 0.5) * 8;
        this.size = 2 + Math.random() * 3;
    }

    update(deltaTime) {
        super.update(deltaTime);
        this.size *= (1 + (Math.random() - 0.5) * 0.1);
    }

    draw(ctx) {
        if (this.life <= 0) return;
        const s = this._s || 1;
        const alpha = Math.min(1, this.life * 2.5) * 0.8;
        const cx = this.x + this.ox * s;
        const cy = this.y + this.oy * s;
        const sz = this.size * s;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        // 三层堆叠圆替代径向渐变
        ctx.fillStyle = `rgba(255,200,50,${alpha * 0.25})`;
        ctx.beginPath();
        ctx.arc(cx, cy, sz, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,140,20,${alpha * 0.5})`;
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255,230,60,${alpha})`;
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// --- 命中点火花飞溅（攻击命中时触发） ---
class HitSparks extends BaseEffect {
    constructor(x, y) {
        super(x, y, 280);
        this.particles = Array.from({ length: 5 }, () => ({
            dx: (Math.random() - 0.5) * 3,
            dy: (Math.random() - 0.5) * 3,
            vy: -1 - Math.random() * 2,
            size: 1.5 + Math.random() * 2,
            color: Math.random() < 0.5 ? '#FFD080' : '#FF9020'
        }));
    }

    update(deltaTime) {
        super.update(deltaTime);
        const dt = deltaTime / 16.666;
        for (const p of this.particles) {
            p.dx += (Math.random() - 0.5) * 0.1 * dt;
            p.dy += p.vy * dt * 0.05;
            p.vy += 0.05 * dt;
            p.size *= 0.96;
        }
    }

    draw(ctx) {
        if (this.life <= 0) return;
        const s = this._s || 1;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const alpha = Math.min(1, this.life * 3);
        for (const p of this.particles) {
            if (p.size * s <= 0.3) continue;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 2 * s;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(this.x + p.dx * s, this.y + p.dy * s, p.size * s, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}
class SmokeParticle extends BaseEffect {
    constructor(x, y) {
        super(x, y, 1000); // 持续 1000 ms
        this.vx = (Math.random() - 0.5) * 0.2;
        this.vy = -0.2 - Math.random() * 0.3;
        this.size = 2 + Math.random() * 3;
        this.rotation = Math.random() * Math.PI * 2;
    }

    update(deltaTime) {
        super.update(deltaTime);
        // deltaTime 单位 ms，按比例移动
        const dt = deltaTime / 16.666; // 以 60FPS 为基准的缩放
        this.x += this.vx * dt * 1.5;
        this.y += this.vy * dt * 1.5;
        this.size += 0.02 * dt;
        this.rotation += 0.01 * dt;
    }

    draw(ctx) {
        const s = this._s || 1;
        ctx.save();
        // 更明显、更亮的烟雾：中心浅灰到外部透明
        const lifeFactor = Math.max(0, this.life);
        const alpha = Math.min(1, 0.9 * lifeFactor + 0.1);
        const r = (this.size * (1 + (1 - this.life) * 5) + 6) * s; // 放大半径并保持可见
        const g = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, r);
        g.addColorStop(0, `rgba(220,220,220,${alpha})`);
        g.addColorStop(0.35, `rgba(190,190,190,${alpha * 0.9})`);
        g.addColorStop(0.8, `rgba(120,120,120,${alpha * 0.6})`);
        g.addColorStop(1, `rgba(60,60,60,0)`);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 伤害/治疗浮动文字
class FloatingTextEffect {
    constructor(x, y, text, color, duration = 1000, size = 16) {
        this.x = x + (Math.random() * 10 - 5);
        this.y = y - 10 + (Math.random() * 5 - 2.5);
        this.text = text;
        this.color = color;
        this.life = 1.0;
        this.decay = 1000 / duration;
        this.size = size;
        this.isDead = false;
        this.startY = this.y;
        this.distance = 25;
        this._s = (typeof BaseEffect !== 'undefined') ? BaseEffect.renderScale : 1;
    }

    update(deltaTime) {
        if (this.isDead) return;
        this.life -= (this.decay * deltaTime) / 1000;
        this.y = this.startY - (1 - this.life) * this.distance * (this._s || 1);
        if (this.life <= 0) {
            this.life = 0;
            this.isDead = true;
        }
    }

    draw(ctx) {
        if (this.isDead) return;
        const vfs = this._s || 1;
        ctx.save();
        let alpha = this.life;
        if (this.life > 0.8) alpha = (1 - this.life) / 0.2;
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        let scale = 1;
        if (this.life > 0.8) scale = 1.5 - ((1 - this.life) / 0.2) * 0.5;
        ctx.translate(this.x, this.y);
        ctx.scale(scale, scale);
        ctx.font = `bold ${Math.round(this.size * vfs)}px 'Courier New', monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.lineWidth = 3 * vfs;
        ctx.strokeText(this.text, 0, 0);
        ctx.fillStyle = this.color;
        ctx.shadowColor = this.color;
        ctx.shadowBlur = 8 * vfs;
        ctx.fillText(this.text, 0, 0);
        ctx.restore();
    }
}

// 战略中心激活脉冲特效：多圈扩散光环 + 核心爆闪
class StrategicCenterPulseEffect {
    constructor(x, y, color, duration = 2000, maxRadius = 1000) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.life = 1.0;
        this.decay = 1000 / duration;
        this.isDead = false;
        this.maxRadius = maxRadius;
        this.alpha = 0.65;
        this._s = (typeof BaseEffect !== 'undefined') ? BaseEffect.renderScale : 1;
        // 多个扩散环，错开出发时间
        this.rings = [
            { delay: 0.0, speed: 1.0, width: 10 },
            { delay: 0.06, speed: 0.85, width: 5 },
            { delay: 0.12, speed: 0.7, width: 3 },
        ];
    }

    update(deltaTime) {
        if (this.isDead) return;
        this.life -= (this.decay * deltaTime) / 1000;
        if (this.life <= 0) {
            this.life = 0;
            this.isDead = true;
        }
    }

    draw(ctx) {
        if (this.isDead || this.life <= 0) return;

        const s = this._s || 1;
        const progress = 1 - this.life;
        const baseAlpha = this.alpha * this.life;

        ctx.save();

        // 多圈扩散环
        for (const ring of this.rings) {
            const ringProgress = Math.max(0, (progress - ring.delay) / (1 - ring.delay));
            if (ringProgress <= 0 || ringProgress >= 1) continue;

            const currentRadius = this.maxRadius * ringProgress * ring.speed * s;
            const ringAlpha = baseAlpha * (1 - ringProgress) * (1 - ringProgress);
            const lineWidth = ring.width * (1 - ringProgress * 0.7) * s;

            ctx.strokeStyle = this.color.replace(')', ', ' + Math.min(1, ringAlpha) + ')').replace('rgb', 'rgba');
            ctx.lineWidth = Math.max(0.5, lineWidth);
            ctx.setLineDash([12 * s, 8 * s]);
            ctx.beginPath();
            ctx.arc(this.x, this.y, currentRadius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // 核心辉光（渐变实心圆）
        const coreRadius = this.maxRadius * progress * 0.35 * s;
        if (coreRadius > 5) {
            const coreGrad = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, coreRadius);
            coreGrad.addColorStop(0, 'rgba(255,255,255,' + Math.min(1, baseAlpha * 1.8) + ')');
            coreGrad.addColorStop(0.3, this.color.replace(')', ', ' + Math.min(1, baseAlpha * 1.2) + ')').replace('rgb', 'rgba'));
            coreGrad.addColorStop(1, this.color.replace(')', ', 0)').replace('rgb', 'rgba'));
            ctx.fillStyle = coreGrad;
            ctx.beginPath();
            ctx.arc(this.x, this.y, coreRadius, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}

// 全屏染色闪光：瞬间覆盖整个画布的彩色滤镜
class ScreenFlashEffect {
    constructor(color, duration = 600) {
        this.color = color;
        this.life = 1.0;
        this.decay = 1000 / duration;
        this.isDead = false;
    }

    update(deltaTime) {
        if (this.isDead) return;
        this.life -= (this.decay * deltaTime) / 1000;
        if (this.life <= 0) {
            this.life = 0;
            this.isDead = true;
        }
    }

    draw(ctx) {
        if (this.isDead || this.life <= 0) return;

        const alpha = this.life * this.life * 0.25; // 平方衰减，峰值不刺眼

        // 外层渐变：边缘浓，中心淡（避免遮盖核心区域）
        const w = CONFIG.CANVAS_WIDTH;
        const h = CONFIG.CANVAS_HEIGHT;
        const centerX = w / 2;
        const centerY = h / 2;
        const maxDist = Math.sqrt(centerX * centerX + centerY * centerY);

        const flashGrad = ctx.createRadialGradient(centerX, centerY, maxDist * 0.6, centerX, centerY, maxDist);
        flashGrad.addColorStop(0, this.color.replace(')', ', 0.03)').replace('rgb', 'rgba'));
        flashGrad.addColorStop(0.6, this.color.replace(')', ', ' + (alpha * 0.6) + ')').replace('rgb', 'rgba'));
        flashGrad.addColorStop(1, this.color.replace(')', ', ' + alpha + ')').replace('rgb', 'rgba'));

        ctx.fillStyle = flashGrad;
        ctx.fillRect(0, 0, w, h);
    }
}
