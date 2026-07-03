// 音效管理器 — 战争 / 军用 / 克制风格 — 纯 Web Audio API 合成
class SoundManager {
    constructor() {
        this.enabled = true;
        this.volume = 0.75;
        this.ctx = null;
        this._initDone = false;

        // 预创建的噪声缓冲（用于爆炸、受击等）
        this.noiseBuf = null;

        // 信号链：master → lowpass → compressor → destination
        this.master = null;
        this.filter = null;
        this.compressor = null;

        // 混音总线（分层音量 + ducking）
        this.ambienceBus = null;
        this.musicBus = null; 
    }

    // 延迟初始化信号链（浏览器自动播放策略要求首次用户交互）
    _init() {
        if (this._initDone) return;
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;

        this.filter = this.ctx.createBiquadFilter();
        this.filter.type = 'lowpass';
        this.filter.frequency.value = 6000;

        // 压缩器：防止多音效叠加时削波，同时保持动态
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -24;
        this.compressor.knee.value = 8;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.10;

        this.master.connect(this.filter);
        this.filter.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

        // 混音总线：环境音 / 音乐 / 音效 → master
        this.ambienceBus = this.ctx.createGain();
        this.ambienceBus.gain.value = 0.35;
        this.ambienceBus.connect(this.master);

        this.musicBus = this.ctx.createGain();
        this.musicBus.gain.value = 0.4;
        this.musicBus.connect(this.master);

        // 预生成 1 秒噪声缓冲
        this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        this._initDone = true;
    }

    _ensureCtx() {
        if (!this._initDone) this._init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return this.ctx;
    }

    // ==================== 基础工具 ====================

    // 将伤害值映射为强度系数，范围 [0.1, 1.0]，斜率更大
    _intensity(damage) {
        if (damage === undefined || damage === null) return 0.7;
        return Math.min(1.0, Math.max(0.1, 0.1 + (damage / 14) * 0.9));
    }

    // ADSR 包络：attack → decay → sustain → release（长 release 防削断爆音）
    _env(g, t, a = 0.008, d = 0.15, s = 0.18, r = 0.22) {
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + a);
        g.gain.exponentialRampToValueAtTime(s, t + a + d);
        g.gain.exponentialRampToValueAtTime(0.0001, t + a + d + r);
    }

    // 简速包络（attack + release），长 release 防削断爆音
    _envQuick(g, t, attack = 0.006, release = 0.15) {
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
    }

    _osc(type, freq, t) {
        const o = this._ensureCtx().createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        return o;
    }

    _noiseSource(t) {
        const n = this._ensureCtx().createBufferSource();
        n.buffer = this.noiseBuf;
        return n;
    }

    _gain(v = 1) {
        const g = this._ensureCtx().createGain();
        // 预设为近零，包络从同一值起音，无跳变爆音
        g.gain.value = 0.0001;
        return g;
    }

    _filter(type, freq, Q = 1) {
        const f = this._ensureCtx().createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = Q;
        return f;
    }

    _play(nodes, t, dur = 0.3) {
        const stopTime = t + dur + 0.15;
        nodes.forEach(n => { if (n.start) n.start(t); });
        nodes.forEach(n => { if (n.stop) n.stop(stopTime); });
    }

    // 随机频率微调，防止重复感
    _r(freq, range = 0.15) {
        return freq * (1 - range + Math.random() * range * 2);
    }

    // ADSR 包络，末尾追加线性收尾到 0 彻底消除爆音
    _env(g, t, a = 0.008, d = 0.15, s = 0.18, r = 0.22) {
        const end = t + a + d + r;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + a);
        g.gain.exponentialRampToValueAtTime(s, t + a + d);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        g.gain.linearRampToValueAtTime(0, end + 0.02);
    }

    // 简速包络，末尾追加线性收尾到 0 彻底消除爆音
    _envQuick(g, t, attack = 0.006, release = 0.15) {
        const end = t + attack + release;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(1, t + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        g.gain.linearRampToValueAtTime(0, end + 0.02);
    }

    // 战鼓 / 低频冲击（替代卡通话旋律）— 用于占领、士气等
    _thud(freq, dur = 0.22, vol = 0.5, out = null) {
        const dest = out || this.master;
        const t = this._ensureCtx().currentTime;
        const o = this._osc('sine', freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 0.3, t + dur);
        const g = this._gain(vol);
        this._env(g, t, 0.012, dur * 0.4, 0.1, dur * 0.6);
        o.connect(g).connect(dest);
        const n = this._noiseSource(t);
        const nf = this._filter('lowpass', freq * 0.8);
        const ng = this._gain(vol * 0.4);
        this._env(ng, t, 0.012, dur * 0.3, 0.06, dur * 0.5);
        n.connect(nf).connect(ng).connect(dest);
        this._play([o, n], t, dur + 0.05);
    }

    // 软性金属轻触（用于 UI 点击）
    _clank(freq, dur = 0.06, vol = 0.35, out = null) {
        const dest = out || this.master;
        const t = this._ensureCtx().currentTime;
        const o = this._osc('triangle', freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
        const g = this._gain(vol);
        this._envQuick(g, t, 0.006, dur + 0.02);
        o.connect(g).connect(dest);
        this._play([o], t, dur + 0.03);
    }

    // 低频嗡鸣（用于士气变化、战略设施）
    _drone(freq, dur = 0.3, vol = 0.4, out = null) {
        const dest = out || this.master;
        const t = this._ensureCtx().currentTime;
        const o = this._osc('triangle', freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 0.4, t + dur * 0.7);
        const g = this._gain(vol);
        this._env(g, t, 0.015, dur * 0.5, 0.12, dur * 0.4);
        o.connect(g).connect(dest);
        this._play([o], t, dur + 0.05);
    }

    // 无线电 / 静电短脉冲（用于收入等轻量事件）
    _staticPulse(freq, dur = 0.1, vol = 0.25, out = null) {
        const dest = out || this.master;
        const t = this._ensureCtx().currentTime;
        const n = this._noiseSource(t);
        const f = this._filter('bandpass', this._r(freq, 0.3), 2.5);
        const g = this._gain(vol);
        this._envQuick(g, t, 0.008, dur + 0.02);
        n.connect(f).connect(g).connect(dest);
        this._play([n], t, dur + 0.03);
    }

    // 枪声：噪声 → 带通滤波器 → 极短包络
    _gunshot(freq, dur = 0.04, vol = 0.85, tOffset = 0, out = null) {
        const dest = out || this.master;
        const t = this._ensureCtx().currentTime + tOffset;
        const n = this._noiseSource(t);
        const f = this._filter('bandpass', this._r(freq, 0.12), 1.5);
        const g = this._gain(vol);
        this._envQuick(g, t, 0.0015, dur);
        n.connect(f).connect(g).connect(dest);
        this._play([n], t, dur + 0.005);
        const o = this._osc('sine', this._r(freq * 0.15, 0.2), t);
        const og = this._gain(vol * 0.4);
        this._envQuick(og, t, 0.0015, dur * 0.6);
        o.connect(og).connect(dest);
        this._play([o], t, dur * 0.5);
    }

    // 将 hex 列号映射为立体声 pan [-0.8, 0.8]
    _panFromQ(q) {
        return (q / CONFIG.MAP_COLS) * 1.6 - 0.8;
    }

    // 创建带空间的 panner，调用 soundFn 时路由到 panner
    _playPanned(q, soundFn) {
        const ctx = this._ensureCtx();
        const panner = ctx.createStereoPanner();
        panner.pan.value = this._panFromQ(q);
        panner.connect(this.master);
        soundFn.call(this, panner);
    }

    // ==================== 战斗音效（intensity: 0.3-1.0 与伤害挂钩） ====================

    playInfantryAttack(intensity = 0.7, out = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const base = 0.7 + 0.6 * intensity;
        for (let i = 0; i < 3; i++) {
            this._gunshot(1800, 0.035, base, i * 0.06, out);
        }
    }

    playTankAttack(intensity = 0.7, out = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const dest = out || this.master;
        const t = this.ctx.currentTime;
        const s = 0.5 + 0.5 * intensity;

        const o = this._osc('sine', this._r(100, 0.1), t);
        o.frequency.exponentialRampToValueAtTime(this._r(30, 0.2), t + 0.25);

        const n = this._noiseSource(t);
        const nf = this._filter('lowpass', 600);
        const ng = this._gain();
        this._env(ng, t, 0.003, 0.12, 0.12, 0.24);
        n.connect(nf).connect(ng).connect(dest);

        const og = this._gain();
        this._env(og, t, 0.003, 0.2, 0.18, 0.26);
        o.connect(og).connect(dest);

        // 干信号直达 destination 增强炮击低频冲击感
        const dryOut = this._ensureCtx().createGain();
        dryOut.gain.value = 0.40;
        dryOut.connect(this.ctx.destination);
        og.connect(dryOut);
        this._play([o, n], t, 0.44);
    }

    playArtilleryAttack(intensity = 0.7, out = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const dest = out || this.master;
        const t = this.ctx.currentTime;
        const s = 0.5 + 0.5 * intensity;

        const o1 = this._osc('sawtooth', this._r(180, 0.1), t);
        o1.frequency.exponentialRampToValueAtTime(this._r(50, 0.2), t + 0.18);
        const g1 = this._gain(1.0 * s);
        this._envQuick(g1, t, 0.003, 0.2);
        o1.connect(g1).connect(dest);
        this._play([o1], t, 0.22);

        setTimeout(() => this.playTankAttack(intensity, out), 280);
    }

    playFighterAttack(intensity = 0.7, out = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const base = 0.55 + 0.45 * intensity;
        for (let i = 0; i < 6; i++) {
            this._gunshot(2800, 0.022, base, i * 0.03, out);
        }
    }

    playBomberAttack(intensity = 0.7, out = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const dest = out || this.master;
        const t = this.ctx.currentTime;
        const s = 0.5 + 0.5 * intensity;

        // 坠落低压轰鸣（噪声低频渐强）
        const n0 = this._noiseSource(t);
        const nf0 = this._filter('lowpass', 250);
        const ng0 = this._gain(0.01);
        ng0.gain.setValueAtTime(0.01, t);
        ng0.gain.linearRampToValueAtTime(0.7 * s, t + 0.35);
        ng0.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        n0.connect(nf0).connect(ng0).connect(dest);
        this._play([n0], t, 0.55);

        // 落地大爆炸（三层叠加）
        setTimeout(() => {
            if (!this.enabled) return;
            this._ensureCtx();
            const bt = this.ctx.currentTime;

            const bo1 = this._osc('sine', this._r(50, 0.15), bt);
            bo1.frequency.exponentialRampToValueAtTime(this._r(12, 0.3), bt + 0.5);
            const bog1 = this._gain(1.1 * s);
            this._env(bog1, bt, 0.003, 0.3, 0.15, 0.4);
            bo1.connect(bog1).connect(dest);

            const bn1 = this._noiseSource(bt);
            const bnf1 = this._filter('lowpass', 350);
            const bng1 = this._gain(1.0 * s);
            this._env(bng1, bt, 0.003, 0.2, 0.1, 0.35);
            bn1.connect(bnf1).connect(bng1).connect(dest);

            const bn2 = this._noiseSource(bt);
            const bnf2 = this._filter('bandpass', 1200, 1);
            const bng2 = this._gain(0.8 * s);
            this._env(bng2, bt, 0.005, 0.12, 0.08, 0.2);
            bn2.connect(bnf2).connect(bng2).connect(dest);

            this._play([bo1, bn1, bn2], bt, 0.75);

            // 二次爆炸
            setTimeout(() => {
                if (!this.enabled) return;
                this._ensureCtx();
                const bt2 = this.ctx.currentTime;
                const bo2 = this._osc('sine', this._r(70, 0.1), bt2);
                bo2.frequency.exponentialRampToValueAtTime(this._r(20, 0.2), bt2 + 0.25);
                const bog2 = this._gain(0.7 * s);
                this._env(bog2, bt2, 0.005, 0.15, 0.1, 0.2);
                bo2.connect(bog2).connect(dest);
                const bn3 = this._noiseSource(bt2);
                const bnf3 = this._filter('lowpass', 500);
                const bng3 = this._gain(0.6 * s);
                this._env(bng3, bt2, 0.003, 0.1, 0.08, 0.18);
                bn3.connect(bnf3).connect(bng3).connect(dest);
                this._play([bo2, bn3], bt2, 0.3);
            }, 200 + Math.random() * 150);
        }, 400);
    }

    playAttack(unitType, damage = null, q = null) {
        const s = this._intensity(damage);
        const fn = (out) => {
            switch (unitType) {
                case 'INFANTRY': this.playInfantryAttack(s, out); break;
                case 'TANK': case 'HEAVY_TANK': this.playTankAttack(s, out); break;
                case 'ARTILLERY': case 'LIGHT_ARTILLERY': case 'HOWITZER': this.playArtilleryAttack(s, out); break;
                case 'FIGHTER': this.playFighterAttack(s, out); break;
                case 'BOMBER': this.playBomberAttack(s, out); break;
                default: this.playInfantryAttack(s, out);
            }
        };
        if (q !== null && q !== undefined) {
            this._playPanned(q, fn);
        } else {
            fn(null);
        }
    }

    // ==================== 范围伤害 / 反击 ====================

    playSplashHit() {
        if (!this.enabled) return;
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const o = this._osc('sine', this._r(140, 0.1), t);
        o.frequency.exponentialRampToValueAtTime(this._r(60, 0.2), t + 0.22);
        const g = this._gain(0.9);
        this._env(g, t, 0.008, 0.12, 0.12, 0.18);
        o.connect(g).connect(this.master);
        this._play([o], t, 0.28);
    }

    playCounterAttack() {
        if (!this.enabled) return;
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const o = this._osc('triangle', this._r(350, 0.1), t);
        const g = this._gain(0.7);
        this._envQuick(g, t, 0.002, 0.05);
        o.connect(g).connect(this.master);
        this._play([o], t, 0.06);
    }

    // ==================== 招募 / 晋升（非战斗音效，军事工业风格） ====================

    // 按单位类型返回重量级: 0=轻步兵 1=中 2=重坦克
    _recruitWeight(type) {
        const map = {
            'INFANTRY': 0,
            'FIGHTER': 0.4,
            'LIGHT_ARTILLERY': 0.7,
            'BOMBER': 0.9,
            'ARTILLERY': 1.1,
            'HOWITZER': 1.3,
            'TANK': 1.4,
            'HEAVY_TANK': 2
        };
        return map[type] !== undefined ? map[type] : 1;
    }

    // 第1层：低频冲击 — 三角波主体 (自带谐波) + 固定中频泛音
    // 干信号旁路压缩器直通 destination，保证低频不被压扁
    _recruitBoom(t, weight, unitType) {
        const isFighter = unitType === 'FIGHTER';
        const startFreq = isFighter ? 80 : 130 - weight * 40;
        const endFreq = isFighter ? 320 : Math.max(10, 40 - weight * 15);

        // 干信号直达 destination
        const dryOut = this._ensureCtx().createGain();
        dryOut.gain.value = 0.55 + weight * 0.25;
        dryOut.connect(this.ctx.destination);

        // 三角波主体 (有 3x/5x 谐波，小音箱也能感知)
        const osc = this._osc('triangle', this._r(startFreq, 0.06), t);
        osc.frequency.exponentialRampToValueAtTime(endFreq, t + 0.22);
        const g = this._gain();
        this._env(g, t, 0.006, 0.10, 0.06, 0.28);
        osc.connect(g).connect(dryOut);

        // 固定中频泛音 (300Hz→200Hz)，确保所有设备都能感知"重量下沉"
        const osc2 = this._osc('sine', this._r(300, 0.06), t);
        osc2.frequency.exponentialRampToValueAtTime(200, t + 0.22);
        const g2 = this._gain();
        this._env(g2, t, 0.006, 0.08, 0.06, 0.26);
        const vol2 = this._ensureCtx().createGain();
        vol2.gain.value = 0.22;
        osc2.connect(g2).connect(vol2).connect(dryOut);

        this._play([osc, osc2], t, 0.44);
    }

    // 第2层：机械金属感 (noise + bandpass) — 工业 / 战争味，干信号直通
    _recruitMetal(t, weight) {
        const dryOut = this._ensureCtx().createGain();
        dryOut.gain.value = 0.10 + weight * 0.14;
        dryOut.connect(this.ctx.destination);

        const freq = 1200 + weight * 800;
        const q = Math.max(1.2, 4.5 - weight * 1.2);
        const n = this._noiseSource(t);
        const f = this._filter('bandpass', this._r(freq, 0.15), q);
        const g = this._gain();
        this._envQuick(g, t, 0.005, 0.18);
        n.connect(f).connect(g).connect(dryOut);
        this._play([n], t, 0.26);
    }

    // 第3层：高频确认音 (triangle short decay) — 极低调 UI 反馈
    _recruitConfirm(t, weight) {
        const dest = this.master;
        const freq = 800 + weight * 600;
        const vol = 0.08 - weight * 0.02;

        const osc = this._osc('triangle', this._r(freq, 0.05), t);
        const g = this._gain();
        this._envQuick(g, t, 0.004, 0.12);
        const volNode = this._ensureCtx().createGain();
        volNode.gain.value = vol;
        osc.connect(g).connect(volNode).connect(dest);
        this._play([osc], t, 0.16);
    }

    playRecruit(unitType = null) {
        if (!this.enabled) return;
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const weight = this._recruitWeight(unitType);

        // 三层叠加：低频冲击 (直通) → 机械金属 → 高频确认
        this._recruitBoom(t, weight, unitType);
        this._recruitMetal(t + 0.03, weight);
        this._recruitConfirm(t + 0.06, weight);

        // 火炮额外"装配爆裂"噪声增强工业感
        if (unitType === 'ARTILLERY' || unitType === 'LIGHT_ARTILLERY' || unitType === 'HOWITZER') {
            const n = this._noiseSource(t + 0.08);
            const nf = this._filter('bandpass', this._r(700, 0.25), 1.5);
            const ng = this._gain();
            this._envQuick(ng, t + 0.08, 0.003, 0.10);
            const vn = this._ensureCtx().createGain();
            vn.gain.value = 0.25;
            n.connect(nf).connect(ng).connect(vn).connect(this.master);
            this._play([n], t + 0.08, 0.14);
        }
    }

    playGeneralPromote() {
        if (!this.enabled) return;
        // 晋升号角 — 上行嗡鸣，庄重尊严感
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const dest = this.master;
        // 三角波上行（100→180Hz），渐强渐弱
        const o = this._osc('triangle', 100, t);
        o.frequency.exponentialRampToValueAtTime(180, t + 0.6);
        const g = this._gain(0.55);
        this._env(g, t, 0.04, 0.35, 0.25, 0.3);
        o.connect(g).connect(dest);
        this._play([o], t, 0.7);
    }

    playTalentUpgrade() {
        if (!this.enabled) return;
        // 天赋升级 — 柔和低频嗡鸣渐进
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const dest = this.master;
        // 三角波轻微上行（80→130Hz）
        const o = this._osc('triangle', 80, t);
        o.frequency.exponentialRampToValueAtTime(130, t + 0.4);
        const g = this._gain(0.45);
        this._env(g, t, 0.03, 0.2, 0.2, 0.22);
        o.connect(g).connect(dest);
        // 极轻微的机械噪声辅助
        const n = this._noiseSource(t + 0.04);
        const nf = this._filter('bandpass', 350, 1);
        const ng = this._gain(0.08);
        this._env(ng, t + 0.04, 0.02, 0.12, 0.1, 0.12);
        n.connect(nf).connect(ng).connect(dest);
        this._play([o], t, 0.5);
        this._play([n], t + 0.04, 0.35);
    }

    // ==================== 占领 ====================

    playCityCapture() {
        if (!this.enabled) return;
        // 深沉重击 + 无线电确认脉冲
        this._thud(70, 0.3, 0.6);
        this._staticPulse(600, 0.12, 0.22);
    }

    playBaseCapture() {
        if (!this.enabled) return;
        // 更厚重的基地占领冲击
        this._thud(50, 0.4, 0.7);
        setTimeout(() => {
            if (!this.enabled) return;
            this._thud(60, 0.3, 0.55);
        }, 250);
    }

    playCaptureProgress() {
        if (!this.enabled) return;
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const o = this._osc('sine', this._r(200, 0.1), t);
        const g = this._gain(0.06);
        this._envQuick(g, t, 0.006, 0.1);
        o.connect(g).connect(this.master);
        this._play([o], t, 0.12);
    }

    // ==================== 回合 / 经济 ====================

    playTurnStart() {
        if (!this.enabled) return;
        // 机械式回合切换 — 低频嗡鸣渐弱
        this._drone(80, 0.25, 0.3);
    }

    playTurnEnd() {
        if (!this.enabled) return;
        // 回合结束 — 低沉下降嗡鸣
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const o = this._osc('triangle', this._r(90, 0.1), t);
        o.frequency.exponentialRampToValueAtTime(this._r(50, 0.2), t + 0.2);
        const g = this._gain(0.25);
        this._envQuick(g, t, 0.005, 0.22);
        o.connect(g).connect(this.master);
        this._play([o], t, 0.25);
    }

    playIncomeCollect() {
        if (!this.enabled) return;
        // 无线电静电脉冲 — 资金入账确认感
        this._staticPulse(1200, 0.08, 0.22);
    }

    // ==================== 战略设施 ====================

    playMissileStrike() {
        if (!this.enabled) return;
        this._ensureCtx();

        // 直接大爆炸（无卡通呼啸），比轰炸机更猛烈
        const t = this.ctx.currentTime;

        // 层1：超低频冲击
        const o1 = this._osc('sine', this._r(40, 0.15), t);
        o1.frequency.exponentialRampToValueAtTime(this._r(8, 0.3), t + 0.6);
        const og1 = this._gain(2.5);
        this._env(og1, t, 0.003, 0.35, 0.12, 0.45);
        o1.connect(og1).connect(this.master);

        // 层2：中低频爆炸噪声
        const n1 = this._noiseSource(t);
        const nf1 = this._filter('lowpass', 300);
        const ng1 = this._gain(2.2);
        this._env(ng1, t, 0.003, 0.25, 0.08, 0.4);
        n1.connect(nf1).connect(ng1).connect(this.master);

        // 层3：高频碎片
        const n2 = this._noiseSource(t);
        const nf2 = this._filter('bandpass', 1500, 1);
        const ng2 = this._gain(1.8);
        this._env(ng2, t, 0.005, 0.15, 0.06, 0.25);
        n2.connect(nf2).connect(ng2).connect(this.master);

        this._play([o1, n1, n2], t, 0.85);

        // 连环爆炸（二次）
        setTimeout(() => {
            if (!this.enabled) return;
            this._ensureCtx();
            const t2 = this.ctx.currentTime;
            const o2 = this._osc('sine', this._r(60, 0.1), t2);
            o2.frequency.exponentialRampToValueAtTime(this._r(15, 0.2), t2 + 0.3);
            const og2 = this._gain(1.8);
            this._env(og2, t2, 0.005, 0.2, 0.1, 0.25);
            o2.connect(og2).connect(this.master);
            const n3 = this._noiseSource(t2);
            const nf3 = this._filter('lowpass', 450);
            const ng3 = this._gain(1.5);
            this._env(ng3, t2, 0.003, 0.12, 0.08, 0.22);
            n3.connect(nf3).connect(ng3).connect(this.master);
            this._play([o2, n3], t2, 0.48);
        }, 250);

        // 三连爆炸
        setTimeout(() => {
            if (!this.enabled) return;
            this._ensureCtx();
            const t3 = this.ctx.currentTime;
            const o3 = this._osc('sine', this._r(50, 0.1), t3);
            o3.frequency.exponentialRampToValueAtTime(this._r(12, 0.2), t3 + 0.25);
            const og3 = this._gain(1.2);
            this._env(og3, t3, 0.005, 0.15, 0.08, 0.18);
            o3.connect(og3).connect(this.master);
            const n4 = this._noiseSource(t3);
            const nf4 = this._filter('lowpass', 400);
            const ng4 = this._gain(1.1);
            this._env(ng4, t3, 0.003, 0.1, 0.06, 0.16);
            n4.connect(nf4).connect(ng4).connect(this.master);
            this._play([o3, n4], t3, 0.28);
        }, 450);
    }

    playSupplyHeal() {
        if (!this.enabled) return;
        // 微妙恢复感 — 极轻柔的上升嗡鸣
        this._drone(200, 0.2, 0.18);
    }

    // ==================== 士气 ====================

    playMoraleUp() {
        if (!this.enabled) return;
        // 军鼓式短击 — 低频冲击上行
        this._thud(110, 0.18, 0.4);
    }

    playMoraleDown() {
        if (!this.enabled) return;
        // 低沉下行嗡鸣
        this._drone(80, 0.35, 0.35);
    }

    playVengeance() {
        if (!this.enabled) return;
        this._ensureCtx();
        const t = this.ctx.currentTime;
        const o = this._osc('triangle', this._r(100, 0.05), t);
        o.frequency.linearRampToValueAtTime(this._r(250, 0.05), t + 0.45);
        const g = this._gain(0.25);
        this._env(g, t, 0.04, 0.25, 0.18, 0.25);
        o.connect(g).connect(this.master);
        this._play([o], t, 0.5);
    }

    // ==================== 胜负 ====================

    playVictory() {
        if (!this.enabled) return;
        // 低沉号角 — 多层次的嗡鸣上行
        this._drone(80, 0.5, 0.5);
        setTimeout(() => {
            if (!this.enabled) return;
            this._drone(120, 0.4, 0.45);
        }, 250);
    }

    playDefeat() {
        if (!this.enabled) return;
        // 深重下行嗡鸣
        this._drone(100, 0.6, 0.45);
        setTimeout(() => {
            if (!this.enabled) return;
            this._drone(60, 0.5, 0.4);
        }, 300);
    }

    // ==================== UI ====================

    playClick() {
        if (!this.enabled) return;
        // 短促机械点击
        this._clank(300, 0.04, 0.18);
    }

    // ==================== 移动音效（步进触发、低音量） ====================

    _getMoveInterval(type, speed = 1) {
        const base = {
            INFANTRY: 180,
            LIGHT_ARTILLERY: 260,
            ARTILLERY: 300,
            HOWITZER: 360,
            TANK: 320,
            HEAVY_TANK: 420,
            FIGHTER: 120,
            BOMBER: 200
        };
        return (base[type] || 250) / speed;
    }

    _moveSound(type) {
        // 节流：同类型单位移动间隔不得短于步进节奏，防止高速观战时音效堆积
        const now = performance.now();
        const interval = this._getMoveInterval(type);
        this._moveLastTime = this._moveLastTime || {};
        if (this._moveLastTime[type] && now - this._moveLastTime[type] < interval) return;
        this._moveLastTime[type] = now;

        switch (type) {
            case 'INFANTRY': return this._moveInfantry();
            case 'LIGHT_ARTILLERY':
            case 'ARTILLERY':
            case 'HOWITZER': return this._moveArtillery();
            case 'TANK': return this._moveTank();
            case 'HEAVY_TANK': return this._moveHeavyTank();
            case 'FIGHTER': case 'BOMBER': return this._moveAircraft(type);
        }
    }

    // 步兵脚步：摩擦沙沙声，宽频噪声叠加，无瞬态冲击
    _moveInfantry() {
        const t = this.ctx.currentTime;
        // 两层不同频段的噪声叠加，模拟沙粒摩擦
        [1500, 2500].forEach(freq => {
            const n = this._noiseSource(t);
            const f = this._filter('bandpass', this._r(freq, 0.25), 0.5);
            const g = this._gain(0.06);
            // 渐入渐出，无瞬态"咔"感
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.06, t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
            n.connect(f).connect(g).connect(this.master);
            this._play([n], t, 0.1);
        });
    }

    // 火炮/反坦克炮：轮子滚动
    _moveArtillery() {
        const t = this.ctx.currentTime;
        const osc = this._osc('triangle', this._r(120, 0.15), t);
        const gain = this._gain();
        this._env(gain, t, 0.015, 0.08, 0.18, 0.14);
        osc.connect(gain).connect(this.master);
        const n = this._noiseSource(t);
        const nf = this._filter('bandpass', 400, 0.6);
        const ng = this._gain();
        this._envQuick(ng, t, 0.008, 0.12);
        n.connect(nf).connect(ng).connect(this.master);
        this._play([osc, n], t, 0.28);
    }

    // 坦克履带：深度低频轰鸣 — 干信号旁路压缩器确保大音量
    _moveTank() {
        const t = this.ctx.currentTime;
        // 干信号直达 destination，旁路压缩器，保证深沉低频不被压扁
        const dryOut = this._ensureCtx().createGain();
        dryOut.gain.value = 0.80;
        dryOut.connect(this.ctx.destination);
        // 次低频引擎轰鸣（还原深沉音色）
        const osc = this._osc('sine', this._r(80, 0.1), t);
        osc.frequency.exponentialRampToValueAtTime(this._r(55, 0.15), t + 0.25);
        const gain = this._gain();
        this._env(gain, t, 0.015, 0.14, 0.16, 0.18);
        osc.connect(gain).connect(dryOut);
        // 低频噪声（砂石履带感）→ 普通链路，通过压缩器做安全混音
        const n = this._noiseSource(t);
        const nf = this._filter('lowpass', 300);
        const ng = this._gain();
        this._env(ng, t, 0.015, 0.10, 0.10, 0.16);
        n.connect(nf).connect(ng).connect(this.master);
        this._play([osc, n], t, 0.36);
    }

    // 重坦克：更深低频轰鸣 — 干信号旁路压缩器确保大音量
    _moveHeavyTank() {
        const t = this.ctx.currentTime;
        // 干信号直达 destination，旁路压缩器
        const dryOut = this._ensureCtx().createGain();
        dryOut.gain.value = 0.90;
        dryOut.connect(this.ctx.destination);
        // 深层次低频引擎
        const osc = this._osc('sine', this._r(55, 0.08), t);
        osc.frequency.exponentialRampToValueAtTime(this._r(35, 0.15), t + 0.30);
        const gain = this._gain();
        this._env(gain, t, 0.02, 0.16, 0.18, 0.20);
        osc.connect(gain).connect(dryOut);
        // 低频碎石噪声 → 普通链路
        const n = this._noiseSource(t);
        const nf = this._filter('lowpass', 250);
        const ng = this._gain();
        this._env(ng, t, 0.02, 0.12, 0.12, 0.18);
        n.connect(nf).connect(ng).connect(this.master);
        this._play([osc, n], t, 0.44);
    }

    // 飞机：中频嗡鸣 + 柔风噪声
    _moveAircraft(type) {
        const t = this.ctx.currentTime;
        const freq = type === 'FIGHTER' ? this._r(200, 0.15) : this._r(100, 0.1);
        const osc = this._osc('triangle', freq, t);
        const lpf = this._filter('lowpass', 900);
        const gain = this._gain();
        this._envQuick(gain, t, 0.018, 0.18);
        osc.connect(lpf).connect(gain).connect(this.master);
        // 柔风噪声：增强飞行纹理感
        const n = this._noiseSource(t);
        const nf = this._filter('bandpass', 1000, 0.35);
        const ng = this._gain();
        this._envQuick(ng, t, 0.014, 0.16);
        n.connect(nf).connect(ng).connect(this.master);
        this._play([osc, n], t, 0.25);
    }

    // 启动移动音效（步进触发）
    playMove(unitType, speed = 1) {
        if (!this.enabled) return;
        this._ensureCtx();
        const key = String(unitType);
        this._moveTimers = this._moveTimers || {};
        if (this._moveTimers[key]) return;

        const interval = this._getMoveInterval(unitType, speed);
        this._moveTimers[key] = setInterval(() => {
            if (!this.enabled) return;
            this._moveSound(unitType);
        }, interval);
    }

    // 停止移动音效
    stopMove(unitType) {
        const key = String(unitType);
        if (this._moveTimers?.[key]) {
            clearInterval(this._moveTimers[key]);
            delete this._moveTimers[key];
        }
    }

    _stopAllMoves() {
        if (this._moveTimers) {
            Object.keys(this._moveTimers).forEach(k => {
                clearInterval(this._moveTimers[k]);
            });
            this._moveTimers = {};
        }
    }

    // ==================== 背景音乐系统 ====================

    // 已加载的 Audio 元素 { name: HTMLAudioElement }
    _musicElements = {}
    // 当前播放中的元素
    _musicElement = null
    // 当前播放的音轨名
    _musicCurrent = null

    // 加载音频文件（使用 Audio 元素，兼容 file:// 和 http://）
    async loadMusic(name, url) {
        try {
            this._ensureCtx();
            const audio = new Audio(url);
            audio.preload = 'auto';
            await new Promise((resolve, reject) => {
                audio.addEventListener('canplaythrough', resolve, { once: true });
                audio.addEventListener('error', () => reject(new Error('LoadError')), { once: true });
                // file:// 下 may not trigger canplaythrough quickly
                setTimeout(resolve, 3000);
            });
            this._musicElements[name] = audio;
            return true;
        } catch (e) {
            console.warn(`[音乐] 加载失败: ${name} (${url}) — ${e.message}`);
            return false;
        }
    }

    // 播放音轨（循环）
    playMusic(name, loop = true) {
        if (!this._musicElements[name]) {
            console.warn(`[音乐] 未加载: ${name}`);
            return false;
        }
        this.stopMusic(0);
        const audio = this._musicElements[name];
        audio.loop = loop;
        audio.volume = this._musicVolume != null ? this._musicVolume : 0.7;
        audio.currentTime = 0;
        audio.play().catch(() => {});
        this._musicElement = audio;
        this._musicCurrent = name;
        return true;
    }

    // 停止当前音乐（淡出）
    stopMusic(fadeOut = 0.5) {
        if (!this._musicElement) return;
        const audio = this._musicElement;
        const startVol = audio.volume;
        const steps = 15;
        const stepTime = (fadeOut * 1000) / steps;
        let i = 0;
        const fade = setInterval(() => {
            i++;
            audio.volume = Math.max(0, startVol * (1 - i / steps));
            if (i >= steps || audio.volume <= 0.001) {
                clearInterval(fade);
                audio.pause();
                audio.currentTime = 0;
                audio.volume = startVol;
            }
        }, stepTime);
        this._musicElement = null;
        this._musicCurrent = null;
    }

    // 交叉淡入淡出切换音轨
    crossfadeMusic(name, duration = 1.5) {
        if (!this._musicElements[name]) return false;
        const prevVol = this._musicVolume != null ? this._musicVolume : 0.7;
        // 先淡出新音轨渐入
        const audio = this._musicElements[name];
        audio.loop = true;
        audio.volume = 0.001;
        audio.currentTime = 0;
        audio.play().catch(() => {});
        // 淡出旧音轨
        if (this._musicElement) this.stopMusic(duration * 0.6);
        // 淡入新音轨
        const steps = 20;
        const stepTime = (duration * 1000) / steps;
        let i = 0;
        const fadeIn = setInterval(() => {
            i++;
            audio.volume = Math.min(prevVol, prevVol * (i / steps));
            if (i >= steps) clearInterval(fadeIn);
        }, stepTime);
        this._musicElement = audio;
        this._musicCurrent = name;
        return true;
    }

    setMusicVolume(v) {
        this._musicVolume = Math.max(0, Math.min(1, v));
        if (this._musicElement) this._musicElement.volume = this._musicVolume;
    }

    pauseMusic() {
        if (this._musicElement) {
            this._musicElement.pause();
        }
    }

    resumeMusic() {
        if (this._musicElement) {
            this._musicElement.play().catch(() => {});
        }
    }

    // ==================== 控制 ====================

    setVolume(v) {
        this.volume = Math.max(0, Math.min(1, v));
        if (this.master) this.master.gain.value = this.volume;
    }

    toggle() {
        this.enabled = !this.enabled;
        if (!this.enabled) {
            if (this._ambienceActive) this.stopAmbience();
            this._stopAllMoves();
            this.pauseMusic();
        }
        if (this.enabled) {
            if (this._ambienceInit && !this._ambienceActive) this.startAmbience();
            this.resumeMusic();
        }
        return this.enabled;
    }

    // ==================== 动态战争氛围系统 ====================

    initAmbience() {
        if (this._ambienceInit) return;
        this._ambienceInit = true;
        this._ambienceActive = false;
        this._ambienceIntensity = 0.1;
        this._ambienceGain = null;
        this._boomTimer = null;
        this._windNodes = null;
    }

    startAmbience() {
        if (!this._ambienceInit) this.initAmbience();
        if (this._ambienceActive || !this.enabled) return;
        this._ambienceActive = true;
        this._ensureCtx();

        this.ambienceGain = this.ctx.createGain();
        this.ambienceGain.gain.value = 0.4;
        this.ambienceGain.connect(this.ambienceBus);

        this._startWind();
        this._startDistantWar();
    }

    stopAmbience() {
        this._ambienceActive = false;
        if (this._boomTimer) { clearTimeout(this._boomTimer); this._boomTimer = null; }
        if (this._windNodes) {
            try {
                this._windNodes.noise.stop();
                this._windNodes.lfo.stop();
            } catch (e) {}
            this._windNodes = null;
        }
    }

    // 动态混音：战斗时压低环境音和音乐，结束后恢复
    duck(type) {
        const ctx = this._ensureCtx();
        if (!ctx || !this.ambienceBus || !this.musicBus) return;
        const now = ctx.currentTime;
        if (type === 'combat') {
            this.ambienceBus.gain.linearRampToValueAtTime(0.08, now + 0.15);
            this.musicBus.gain.linearRampToValueAtTime(0.15, now + 0.15);
        } else {
            this.ambienceBus.gain.linearRampToValueAtTime(0.35, now + 0.6);
            this.musicBus.gain.linearRampToValueAtTime(0.4, now + 0.6);
        }
    }

    // 风声层：低通噪声 + 慢 LFO 呼吸感
    _startWind() {
        const ctx = this._ensureCtx();
        const t = ctx.currentTime;

        const noise = this._noiseSource(t);
        const filter = this._filter('lowpass', 500);
        const gain = ctx.createGain();
        gain.gain.value = 0.25;

        // 极慢 LFO 产生"呼吸感"
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = 0.04;
        lfoGain.gain.value = 0.04;

        lfo.connect(lfoGain).connect(gain.gain);
        noise.connect(filter).connect(gain).connect(this.ambienceGain);

        noise.start(t);
        lfo.start();

        this._windNodes = { noise, lfo };
    }

    // 远炮系统：低频 muffled 爆炸，随机间隔
    _startDistantWar() {
        this._scheduleNextBoom();
    }

    _scheduleNextBoom() {
        if (!this._ambienceActive) return;
        // 强度越高，间隔越短（2s ~ 7s）
        const minDelay = 2000 - this._ambienceIntensity * 1500;
        const maxDelay = 7000 - this._ambienceIntensity * 4000;
        const delay = minDelay + Math.random() * (maxDelay - minDelay);

        this._boomTimer = setTimeout(() => {
            if (!this._ambienceActive) return;
            this._distantBoom();
            this._scheduleNextBoom();
        }, delay);
    }

    _distantBoom() {
        if (!this._ambienceActive) return;
        const ctx = this._ensureCtx();
        const t = ctx.currentTime;

        // 低频冲击（80-120Hz，远炮模糊感）
        const osc = this._osc('sine', 60 + Math.random() * 40, t);
        osc.frequency.exponentialRampToValueAtTime(20, t + 0.6);

        // 噪声（空气冲击，低通很重）
        const noise = this._noiseSource(t);
        const filter = this._filter('lowpass', 350);
        const gain = ctx.createGain();
        // 强度影响远炮音量
        gain.gain.value = 0.25 + this._ambienceIntensity * 0.35;

        this._env(gain, t, 0.06, 0.5, 0.15, 0.7);

        // 立体声随机方位
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.random() * 1.6 - 0.8;

        noise.connect(filter).connect(gain);
        osc.connect(gain);
        gain.connect(panner).connect(this.ambienceGain);

        noise.start(t);
        osc.start(t);
        noise.stop(t + 1.35);
        osc.stop(t + 1.35);

        // 偶尔触发双重回响（40% 概率）
        if (Math.random() < 0.4) {
            setTimeout(() => {
                if (!this._ambienceActive) return;
                const t2 = this._ensureCtx().currentTime;
                const o2 = this._osc('sine', 40 + Math.random() * 30, t2);
                o2.frequency.exponentialRampToValueAtTime(15, t2 + 0.4);
                const g2 = this._ensureCtx().createGain();
                g2.gain.value = 0.12 + this._ambienceIntensity * 0.15;
                this._env(g2, t2, 0.04, 0.3, 0.1, 0.4);
                const p2 = this._ensureCtx().createStereoPanner();
                p2.pan.value = Math.random() * 1.6 - 0.8;
                o2.connect(g2).connect(p2).connect(this.ambienceGain);
                o2.start(t2);
                o2.stop(t2 + 0.8);
            }, 300 + Math.random() * 400);
        }
    }

    // 动态强度控制：0 = 安静, 1 = 激烈
    setWarIntensity(level) {
        this._ambienceIntensity = Math.max(0, Math.min(1, level));
        const base = 0.25 + this._ambienceIntensity * 0.35;
        const scale = this._ambienceVolume != null ? this._ambienceVolume : 1.0;
        if (this.ambienceGain) {
            this.ambienceGain.gain.value = base * scale;
        }
    }

    // 由 UI 滑块调用
    setAmbienceVolume(v) {
        this._ambienceVolume = Math.max(0, Math.min(1, v));
        this.setWarIntensity(this._ambienceIntensity);
    }

    // 根据战斗事件自动推高强度（短期脉冲）
    pulseCombatIntensity(amount = 0.15) {
        const boosted = Math.min(1, this._ambienceIntensity + amount);
        this.setWarIntensity(boosted);
        // 2 秒后缓慢衰减
        clearTimeout(this._intensityDecayTimer);
        this._intensityDecayTimer = setTimeout(() => this._decayIntensity(), 2000);
    }

    _decayIntensity() {
        const decay = () => {
            if (this._ambienceIntensity <= 0.1) return;
            this.setWarIntensity(this._ambienceIntensity - 0.05);
            this._intensityDecayTimer = setTimeout(decay, 1500);
        };
        decay();
    }
    
    // 天气环境音效切换
    setWeatherAmbience(weatherKey) {
        if (!this.enabled) return;
        // 先清除之前的天气音效
        this.stopWeatherAmbience();
        if (weatherKey === 'clear') return;
        
        const ctx = this._ensureCtx();
        if (!ctx) return;
        const t = ctx.currentTime;
        this._weatherNodes = {};
        
        if (weatherKey === 'rain') {
            // 雨声：白噪声 + 低通 + 极低频脉冲
            const noise = this._noiseSource(t);
            const filter = this._filter('lowpass', 2000);
            const gain = ctx.createGain();
            gain.gain.value = 0.12;
            const lfoGain = ctx.createGain();
            lfo.type = 'sine';
            lfo.frequency.value = 0.15;
            lfoGain.gain.value = 0.3;
            lfo.connect(lfoGain).connect(gain.gain);
            
            noise.connect(filter).connect(gain).connect(this.ambienceBus);
            noise.loop = true;
            noise.start(t);
            lfo.start();
            this._weatherNodes = { noise, lfo, filter, gain };
            
        } else if (weatherKey === 'storm') {
            const noise = this._noiseSource(t);
            const filter = this._filter('lowpass', 1500);
            const gain = ctx.createGain();
            gain.gain.value = 0.08;
            noise.connect(filter).connect(gain).connect(this.ambienceBus);
            noise.loop = true;
            noise.start(t);
            this._weatherNodes = { noise, filter, gain };
            this._scheduleThunder();
            
        } else if (weatherKey === 'fog') {
            const osc1 = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const gain = ctx.createGain();
            osc1.type = 'sine';
            osc2.type = 'sine';
            osc1.frequency.value = 40;
            osc2.frequency.value = 55;
            gain.gain.value = 0.06;
            osc1.connect(gain);
            osc2.connect(gain).connect(this.ambienceBus);
            osc1.start(t);
            osc2.start(t);
            this._weatherNodes = { osc1, osc2, gain };
        }
    }
    
    _scheduleThunder() {
        if (!this._weatherNodes || !this._weatherNodes.noise) return;
        const delay = 1500 + Math.random() * 8000;
        this._thunderTimer = setTimeout(() => {
            if (!this._weatherNodes || !this._weatherNodes.noise) return;
            const ctx = this._ensureCtx();
            if (!ctx) return;
            const t = ctx.currentTime;
            
            // 随机化参数
            const vol = 0.30 + Math.random() * 0.20;
            const filterFreq = 180 + Math.random() * 350;
            const attack = 0.01 + Math.random() * 0.04;
            const hold = 0.04 + Math.random() * 0.08;
            const decay = 0.30 + Math.random() * 0.60;
            const release = 0.5 + Math.random() * 1.0;
            
            // 低频爆破声模拟雷声
            const noise = this._noiseSource(t);
            const filter = this._filter('lowpass', filterFreq);
            const gain = ctx.createGain();
            gain.gain.value = vol;
            this._env(gain, t, attack, hold, decay, release);
            noise.connect(filter).connect(gain).connect(this.ambienceBus);
            noise.start(t);
            
            // ~30%追加连续闷雷
            if (Math.random() < 0.3) {
                const t2 = t + 0.2 + Math.random() * 0.8;
                const vol2 = vol * 0.4 + Math.random() * 0.15;
                const noise2 = this._noiseSource(t2);
                const filter2 = this._filter('lowpass', filterFreq * 0.7 + Math.random() * 100);
                const gain2 = ctx.createGain();
                gain2.gain.value = vol2;
                this._env(gain2, t2, 0.02, 0.03, decay * 0.7, release * 0.5);
                noise2.connect(filter2).connect(gain2).connect(this.ambienceBus);
                noise2.start(t2);
            }
            
            this._scheduleThunder();
        }, delay);
    }
    
    stopWeatherAmbience() {
        if (this._thunderTimer) { clearTimeout(this._thunderTimer); this._thunderTimer = null; }
        if (this._weatherNodes) {
            try {
                for (const node of Object.values(this._weatherNodes)) {
                    if (node && typeof node.stop === 'function') { try { node.stop(); } catch (e) {} }
                    if (node && node.disconnect) { try { node.disconnect(); } catch (e) {} }
                }
            } catch (e) {}
            this._weatherNodes = null;
        }
    }
}

// 全局单例
if (typeof window !== 'undefined') {
    window.soundManager = new SoundManager();
}
