// ======================== 战争简史AI叙事引擎 ========================
// 使用智谱GLM-4-Flash API生成生动的战争叙事
// 若未配置API Key则自动降级为内置模板

class ChronicleAI {
    constructor() {
        this._cache = {};  // 缓存生成结果，避免重复请求
    }

    /** 是否有可用API */
    isAvailable() {
        return !!(CONFIG.ZHIPU_API_KEY && CONFIG.ZHIPU_API_KEY.trim());
    }

    /**
     * 生成本局战争叙事（异步）
     * @param {Object} warData — { winnerName, loserName, totalTurns, phases, tags, events, finalSnapshot, historyLength }
     * @returns {Promise<string>} 叙事文本
     */
    async generateWarNarrative(warData) {
        if (!this.isAvailable()) return null;

        const cacheKey = `${warData.winnerName}_${warData.totalTurns}_${warData.historyLength}`;
        if (this._cache[cacheKey]) return this._cache[cacheKey];

        const prompt = this._buildPrompt(warData);

        try {
            const response = await this._callAPI(prompt);
            const narrative = response || '';
            if (narrative) this._cache[cacheKey] = narrative;
            return narrative;
        } catch (e) {
            console.warn('[ChronicleAI] API调用失败，回退内置叙事:', e.message);
            return null;
        }
    }

    /**
     * 生成单条事件的AI描述（异步）
     * @param {string} eventText — 原始事件文本
     * @param {number} turn — 回合数
     * @param {string} side — 'red' | 'blue' | 'neutral'
     * @returns {Promise<string|null>}
     */
    async generateEventDescription(eventText, turn, side) {
        if (!this.isAvailable()) return null;

        const sideName = side === 'red' ? '红方' : side === 'blue' ? '蓝方' : '战场';
        const prompt = `你是一位战地记者，请用一句简短有力的话（20字以内）描述以下战争事件，要有画面感：

事件：${eventText}
时间：第${turn}回合
阵营：${sideName}

要求：中文，一句话，不超过20字，无需前缀`;

        try {
            const response = await this._callAPI(prompt, 60);
            return response || null;
        } catch (e) {
            return null;
        }
    }

    /**
     * 生成战后分析报告（异步）
     * @param {Object} warData
     * @returns {Promise<string|null>}
     */
    async generatePostWarAnalysis(warData) {
        if (!this.isAvailable()) return null;

        const prompt = `你是一位军事历史学家，请对以下战争进行简要分析（100-150字），包括：胜因、败因、关键转折点、战术点评。

${this._formatWarDataForPrompt(warData)}

要求：中文，100-150字，客观专业，条理清晰`;

        try {
            const response = await this._callAPI(prompt, 200);
            return response || null;
        } catch (e) {
            return null;
        }
    }

    // ==================== 内部实现 ====================

    /** 构建叙事生成Prompt */
    _buildPrompt(warData) {
        const summary = this._formatWarDataForPrompt(warData);
        return `你是一位战争史官，请为以下战局撰写一段气势恢宏、有画面感的中文战争叙事（150-250字）。
风格要点：
- 开篇概述战局结果（谁胜谁败，用时几回合），点出双方人格/战略风格特征
- 中段分阶段描述战局演变（攻防转换、关键事件），务必提及关键因果：如"发行债券→士气回升→发起反攻"、"连续击杀→士气高涨→扩大战果"、"天赋突破→战力质变"、"国际声援→经济输血→逆转战局"、"特种兵隐匿渗透→刺杀关键目标→打破僵局"等因果关系
- 注意国际支持度（-100到+100）的重要性：高支持可获国际援助金与战斗加成，低支持则孤立无援且战斗力削弱
- 注意特种兵（COMMANDO）：隐匿状态可暗杀高价值目标、免疫远程攻击，是打破僵局的关键力量
- 尾段以史官口吻点评收束（胜因、败因各用一两句话），呼应双方人格特点
- 语言要有文学性但不过分夸张，像《史记》《三国演义》的现代版

${summary}

要求：中文，150-250字，段落分明，纯文本无需Markdown`;
    }

    /** 将战局数据格式化为Prompt可用的文本 */
    _formatWarDataForPrompt(warData) {
        let s = '';
        s += `【战局概要】\n`;
        s += `胜方：${warData.winnerName || '红方'}，败方：${warData.loserName || '蓝方'}\n`;
        s += `总回合数：${warData.totalTurns || 0}\n`;

        // 人格刻画（决定叙事风格的关键信息）
        if (warData.personalities) {
            s += `\n【双方人格/战略风格】\n`;
            for (const p of warData.personalities) {
                s += `- ${p.name}：${p.style} — ${p.desc}\n`;
            }
        }

        // 阶段
        if (warData.phases && warData.phases.length > 0) {
            s += `\n【战争阶段】\n`;
            for (const ph of warData.phases) {
                s += `- 第${ph.start}-${ph.end}回合：${ph.label}\n`;
            }
        }

        // 标签
        if (warData.tags && warData.tags.length > 0) {
            s += `\n【特征标签】${warData.tags.join('、')}\n`;
        }

        // 关键事件（去重取前25条，含新增的loan/loan-recover/commando/world_support类型）
        if (warData.events && warData.events.length > 0) {
            s += `\n【关键事件】（注意：贷款=发行战争债券，常关联士气回升；特种兵成军=隐匿渗透部队形成战斗力；国际支持=声望影响援助与战斗buff）\n`;
            const seen = new Set();
            let count = 0;
            for (const ev of warData.events) {
                if (count >= 25) break;
                const key = ev.text;
                if (seen.has(key)) continue;
                seen.add(key);
                const side = ev.side === 'red' ? `[${warData.winnerName || '红方'}]` : ev.side === 'blue' ? `[${warData.loserName || '蓝方'}]` : '';
                const typeTag = ev.type === 'loan' ? '[债券]' : ev.type === 'morale' ? '[士气]' : ev.type === 'talent' ? '[天赋]' : ev.type === 'capture' ? '[占领]' : ev.type === 'loss' ? '[失守]' : ev.type === 'general' ? '[将领]' : ev.type === 'commando' ? '[特种兵]' : ev.type === 'world_support' ? '[国际]' : ev.type === 'world_event' ? '[世界事件]' : '';
                s += `- 第${ev.turn}回合 ${typeTag}${side} ${ev.text}\n`;
                count++;
            }
        }

        // 终局数据
        if (warData.finalSnapshot) {
            const r = warData.finalSnapshot.red || {};
            const b = warData.finalSnapshot.blue || {};
            s += `\n【终局对比】\n`;
            s += `${warData.winnerName || '红方'}：军力${r.militaryPower || 0}，收入${r.income || 0}金，城市${r.cityCount || 0}座，击杀${r.totalKills || 0}，损失${r.totalLosses || 0}，士气${r.morale || 0}，国际支持${r.worldSupport || 0}，天赋${r.talentSum || 0}级\n`;
            s += `${warData.loserName || '蓝方'}：军力${b.militaryPower || 0}，收入${b.income || 0}金，城市${b.cityCount || 0}座，击杀${b.totalKills || 0}，损失${b.totalLosses || 0}，士气${b.morale || 0}，国际支持${b.worldSupport || 0}，天赋${b.talentSum || 0}级\n`;
            if (r.unitBreakdown) {
                const cmdR = r.unitBreakdown.COMMANDO || 0;
                s += `${warData.winnerName || '红方'}兵种：${Object.entries(r.unitBreakdown).filter(([,c]) => c > 0).map(([t, c]) => `${t}×${c}`).join('、')}${cmdR > 0 ? ` (含${cmdR}支特种兵)` : ''}\n`;
            }
            if (b.unitBreakdown) {
                const cmdB = b.unitBreakdown.COMMANDO || 0;
                s += `${warData.loserName || '蓝方'}兵种：${Object.entries(b.unitBreakdown).filter(([,c]) => c > 0).map(([t, c]) => `${t}×${c}`).join('、')}${cmdB > 0 ? ` (含${cmdB}支特种兵)` : ''}\n`;
            }
        }

        return s;
    }

    /** 调用智谱API */
    async _callAPI(prompt, maxTokens = 300) {
        const body = JSON.stringify({
            model: CONFIG.ZHIPU_MODEL || 'glm-4-flash',
            messages: [
                { role: 'system', content: '你是一位精通军事史的中文历史作家，擅长以简洁有力的文言白话撰写战争叙事。请直接返回叙事文本，不加任何前缀说明。' },
                { role: 'user', content: prompt }
            ],
            max_tokens: maxTokens,
            temperature: 0.8,
            top_p: 0.9
        });

        const resp = await fetch(CONFIG.ZHIPU_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${CONFIG.ZHIPU_API_KEY.trim()}`
            },
            body
        });

        if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            throw new Error(`API ${resp.status}: ${errText.slice(0, 200)}`);
        }

        const data = await resp.json();
        const content = data?.choices?.[0]?.message?.content || '';
        return content.trim();
    }
}

// 全局单例
window.chronicleAI = new ChronicleAI();
