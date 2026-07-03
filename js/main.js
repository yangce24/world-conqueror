// 游戏入口
let game;

window.addEventListener('DOMContentLoaded', () => {
    console.log('游戏加载中...');
    
    // 填充战役场景列表
    populateScenarioSelect();
    
    // 绑定玩家选择弹窗事件
    setupPlayerSelectModal();
    
    // 显示玩家选择弹窗（首次启动）
    const selectModal = document.getElementById('player-select-modal');
    selectModal.style.display = 'flex';
});

// 填充场景选择器
function populateScenarioSelect() {
    const select = document.getElementById('scenario-select');
    if (!select || typeof SCENARIOS === 'undefined') return;
    
    SCENARIOS.forEach(sc => {
        const opt = document.createElement('option');
        opt.value = sc.id;
        opt.textContent = `${sc.name} — ${sc.subtitle}`;
        select.appendChild(opt);
    });
    
    // 默认选中第一个战役场景（而非随机地图）
    if (SCENARIOS.length > 0) {
        select.value = SCENARIOS[0].id;
    }
    
    // 显示场景选择区域
    document.getElementById('scenario-section').style.display = 'block';
    
    // 切换场景时显示详情
    const infoDiv = document.getElementById('scenario-info');
    function showScenarioInfo() {
        const sc = SCENARIOS.find(s => s.id === select.value);
        if (sc) {
            infoDiv.innerHTML = `
                <div class="scenario-subtitle">${sc.name} · ${sc.subtitle}</div>
                <div class="scenario-desc">${sc.description}</div>
                <div class="scenario-labels">
                    <span class="label-red">● ${sc.players.red.name}: ${sc.players.red.sideLabel}</span>
                    <span class="label-blue">● ${sc.players.blue.name}: ${sc.players.blue.sideLabel}</span>
                </div>
            `;
            infoDiv.style.display = 'block';
        } else {
            infoDiv.style.display = 'none';
        }
    }
    select.addEventListener('change', showScenarioInfo);
    // 初始显示默认选中场景的信息
    showScenarioInfo();
}

// 设置玩家选择弹窗
function setupPlayerSelectModal() {
    const startBtn = document.getElementById('start-game-btn');
    
    startBtn.addEventListener('click', () => {
        // 获取玩家选择
        const redSelection = document.querySelector('input[name="red-player"]:checked').value;
        const blueSelection = document.querySelector('input[name="blue-player"]:checked').value;
        
        const playerConfig = {
            red: redSelection,
            blue: blueSelection
        };
        
        // 获取战役场景
        const scenarioId = document.getElementById('scenario-select').value;
        const scenarioConfig = scenarioId
            ? SCENARIOS.find(s => s.id === scenarioId) || null
            : null;

        // 获取游戏模式（场景可指定 gameMode，自动联动单选按钮）
        let gameMode = null;
        if (scenarioConfig && scenarioConfig.gameMode) {
            gameMode = scenarioConfig.gameMode;
            const modeRadio = document.querySelector(`input[name="game-mode"][value="${gameMode}"]`);
            if (modeRadio) modeRadio.checked = true;
        } else {
            const modeRadio = document.querySelector('input[name="game-mode"]:checked');
            gameMode = modeRadio ? modeRadio.value : null;
        }
        
        console.warn(`*** [main.js] 开始游戏 — 红方=${redSelection} 蓝方=${blueSelection} 模式=${gameMode || '标准大陆'} 场景=${scenarioId || '(随机地图)'}`);
        console.log('玩家选择:', playerConfig);
        if (scenarioConfig) {
            console.warn(`*** [main.js] 战役场景: ${scenarioConfig.name} (${scenarioConfig.map.cols}×${scenarioConfig.map.rows})`);
        }
        
        // 隐藏选择弹窗
        const selectModal = document.getElementById('player-select-modal');
        selectModal.style.display = 'none';
        
        if (game) {
            game.doRestart(playerConfig, scenarioConfig, gameMode);
        } else {
            game = new Game(playerConfig, scenarioConfig, gameMode);
            window.game = game;
            console.log('游戏已启动！');
        }
    });
    
    // 绑定重新开始按钮
    const restartBtn = document.getElementById('restart-btn');
    if (restartBtn) {
        restartBtn.addEventListener('click', () => {
            game.restartGame();
        });
    }
    
    // 观战模式控制
    const pauseBtn = document.getElementById('pause-btn');
    const speedSelect = document.getElementById('speed-select');
    
    if (pauseBtn) {
        pauseBtn.addEventListener('click', () => {
            if (!game) return;
            game.togglePause();
            const icon = document.getElementById('pause-icon');
            if (game.isPaused) {
                icon.textContent = '▶️';
                pauseBtn.classList.add('paused');
            } else {
                icon.textContent = '⏸️';
                pauseBtn.classList.remove('paused');
            }
        });
    }
    
    if (speedSelect) {
        speedSelect.addEventListener('change', (e) => {
            if (!game) return;
            game.setSpeed(e.target.value);
        });
    }
    
    // 【方案A-3】快捷键支持
    window.addEventListener('keydown', (e) => {
        if (!game) return;
        
        // Space键：暂停/继续（观战模式）
        if (e.code === 'Space') {
            e.preventDefault();
            if (game.spectatorMode && pauseBtn) {
                pauseBtn.click();
            }
        }
        
        // 数字键1-5：调整速度
        if (e.key >= '1' && e.key <= '5' && speedSelect) {
            const speeds = ['very-slow', 'slow', 'normal', 'fast', 'instant'];
            speedSelect.value = speeds[parseInt(e.key) - 1];
            game.setSpeed(speedSelect.value);
        }
    });
}
