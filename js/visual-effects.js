// Visual effects system for concise battlefield "satellite" style effects
class BaseEffect {
    constructor(x, y, duration) {
        this.x = x;
        this.y = y;
        this.life = 1.0; // 1.0 -> 0.0
        this.decay = 1.0 / Math.max(1, duration); // decay per ms assuming deltaTime measured in ms
        this.isDead = false;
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
    }

    addEffect(effect) {
        this.effects.push(effect);
    }

    update(deltaTime) {
        // 更新并移除已结束的
        for (const fx of this.effects) fx.update(deltaTime);
        this.effects = this.effects.filter(fx => !fx.isDead);
    }

    draw(ctx) {
        ctx.save();
        ctx.shadowColor = 'rgba(180, 205, 255, 0.55)';
        ctx.shadowBlur = 14;
        for (const fx of this.effects) {
            try { fx.draw(ctx); } catch (e) {}
        }
        ctx.restore();
    }

    triggerAttack(startPos, endPos, unitType) {
        // Muzzle flash
        this.addEffect(new MuzzleFlashEffect(startPos.x, startPos.y));

        // Tracer
        let tracerType = 'bullet';
        if (unitType === 'ARTILLERY') tracerType = 'shell';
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
            'ARTILLERY': 420,
            'BOMBER': 360,
            'FIGHTER': 160
        };
        const impactDelay = impactDelayMap[unitType] || 160;

        return { travelTime, impactDelay };
    }
}

// --- Muzzle flash: 非常短促的冷色闪光 ---
class MuzzleFlashEffect extends BaseEffect {
    constructor(x, y) {
        super(x, y, 110); // ms
        this.maxRadius = 18;
    }

    draw(ctx) {
        const currentRadius = this.maxRadius * this.easeOutQuad(1 - this.life);
        const opacity = Math.max(0, this.life) * 1.1;

        ctx.save();
        ctx.translate(this.x, this.y);

        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, currentRadius);
        gradient.addColorStop(0, `rgba(255,255,255,${Math.min(1, opacity)})`);
        gradient.addColorStop(0.45, `rgba(180,240,255,${opacity * 0.95})`);
        gradient.addColorStop(0.8, `rgba(255,220,150,${opacity * 0.6})`);
        gradient.addColorStop(1, `rgba(180,200,240,0)`);
        ctx.fillStyle = gradient;

        ctx.beginPath();
        ctx.ellipse(0, 0, currentRadius, currentRadius * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255,255,240,${Math.min(1, opacity)})`;
        ctx.beginPath();
        ctx.arc(0, 0, currentRadius * 0.35, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}

// --- Tracer: 直线或简化抛物线弹道 ---
class TracerEffect extends BaseEffect {
    constructor(startPos, endPos, type) {
        // duration in ms
        const duration = type === 'shell' ? 550 : 220;
        super(startPos.x, startPos.y, duration);
        this.start = { x: startPos.x, y: startPos.y };
        this.end = { x: endPos.x, y: endPos.y };
        this.type = type;
        this.duration = duration;
    }

    draw(ctx) {
        const t = this.easeOutQuad(1 - this.life); // 0->1
        const currentX = this.start.x + (this.end.x - this.start.x) * t;
        const currentY = this.start.y + (this.end.y - this.start.y) * t;

        // tail position
        const tailLag = 0.18;
        const tailT = Math.max(0, t - tailLag);
        const tailX = this.start.x + (this.end.x - this.start.x) * tailT;
        const tailY = this.start.y + (this.end.y - this.start.y) * tailT;

        ctx.save();
        if (this.type === 'shell') {
            // 简化抛物线视觉
            ctx.beginPath();
            ctx.moveTo(this.start.x, this.start.y);
            const arcY = currentY - Math.sin(t * Math.PI) * 80; // 控制抛物弧度
            ctx.lineTo(currentX, arcY);
            ctx.strokeStyle = 'rgba(255,220,120,0.98)';
            ctx.lineWidth = 2.4;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(currentX, currentY);
            const gradient = ctx.createLinearGradient(tailX, tailY, currentX, currentY);
            gradient.addColorStop(0, 'rgba(255,240,200,0)');
            gradient.addColorStop(0.7, 'rgba(255,240,200,0.8)');
            gradient.addColorStop(0.6, 'rgba(255,240,180,0.95)');
            gradient.addColorStop(1, 'rgba(255,255,245,1)');
            ctx.strokeStyle = gradient;
            ctx.lineWidth = this.type === 'cannon' ? 4.0 : 2.2;
            ctx.lineCap = 'round';
            ctx.stroke();
        }

        // head
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        const headRadius = Math.max(1.8, ctx.lineWidth * 1.4);
        ctx.arc(currentX, this.type === 'shell' ? currentY - Math.sin(t * Math.PI) * 80 : currentY, headRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}

// --- Explosion: 尘土与短时火光 ---
class ExplosionEffect extends BaseEffect {
    constructor(x, y, unitType) {
        super(x, y, 380);
        this.maxRadius = (unitType === 'HEAVY_TANK' || unitType === 'ARTILLERY') ? 34 : 20;
        this.puffs = Array.from({ length: 7 }, () => ({
            dx: (Math.random() - 0.5) * this.maxRadius,
            dy: (Math.random() - 0.5) * this.maxRadius * 0.8,
            rRatio: 0.4 + Math.random() * 0.8,
            delay: Math.random() * 0.35
        }));
    }

    draw(ctx) {
        const progress = this.easeOutQuad(1 - this.life);
        ctx.save();
        ctx.translate(this.x, this.y);

        if (progress < 0.45) {
            const coreOpacity = 1 - (progress / 0.45);
            ctx.fillStyle = `rgba(255,240,180,${Math.min(1, coreOpacity)})`;
            ctx.beginPath();
            ctx.arc(0, 0, this.maxRadius * 0.6 * progress, 0, Math.PI * 2);
            ctx.fill();
        }

        for (const puff of this.puffs) {
            let puffProgress = (progress - puff.delay) / (1 - puff.delay);
            if (puffProgress < 0 || puffProgress > 1) continue;
            puffProgress = this.easeOutQuad(puffProgress);
            const currentR = this.maxRadius * puff.rRatio * puffProgress;
            const opacity = (1 - puffProgress) * 0.95;
            ctx.fillStyle = `rgba(170,140,120,${opacity})`;
            ctx.beginPath();
            ctx.arc(puff.dx * puffProgress, puff.dy * puffProgress - progress * 12, currentR, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = `rgba(80,50,20,${0.8 * this.life})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, this.maxRadius * progress, this.maxRadius * 0.65 * progress, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    }
}

// --- Smoke particle for damaged units ---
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
        ctx.save();
        // 更明显、更亮的烟雾：中心浅灰到外部透明
        const lifeFactor = Math.max(0, this.life);
        const alpha = Math.min(1, 0.9 * lifeFactor + 0.1);
        const r = this.size * (1 + (1 - this.life) * 5) + 6; // 放大半径并保持可见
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
