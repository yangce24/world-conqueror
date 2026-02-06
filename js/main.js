// 游戏入口
let game;

window.addEventListener('DOMContentLoaded', () => {
    console.log('游戏加载中...');
    
    // 绑定玩家选择弹窗事件
    setupPlayerSelectModal();
    
    // 显示玩家选择弹窗（首次启动）
    const selectModal = document.getElementById('player-select-modal');
    selectModal.style.display = 'flex';
});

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
        
        console.log('玩家选择:', playerConfig);
        
        // 隐藏选择弹窗
        const selectModal = document.getElementById('player-select-modal');
        selectModal.style.display = 'none';
        
        // 如果游戏已存在，重启；否则创建新游戏
        if (game) {
            game.doRestart(playerConfig);
        } else {
            game = new Game(playerConfig);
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
