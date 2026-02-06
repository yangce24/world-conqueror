// bench.js - headless benchmark measuring整回合（one full turn）速度
(async function(){
    function log(msg){
        const el = document.getElementById('bench-output');
        if(el) el.textContent = msg;
        console.log('[BENCH]', msg);
    }

    // 等待 DOM 就绪
    await new Promise(r => window.addEventListener('DOMContentLoaded', r));

    const startBtn = document.getElementById('start-bench');
    startBtn.addEventListener('click', async () => {
        startBtn.disabled = true;
        await runBenchmark();
        startBtn.disabled = false;
    });

    async function runBenchmark(){
        log('初始化游戏实例...');

        // 创建游戏：双方强力 AI（观战模式）
        const game = new Game({ red: 'advanced-ai', blue: 'advanced-ai' });

        // 禁用渲染与 update 以获得纯逻辑速度
        game.render = function(){};
        game.update = function(){};

        // 取消自动延迟
        game.autoPlaySpeed = 0;

        // 设置 AI 内部动作延迟为 0
        for(let i=0;i<game.aiPlayers.length;i++){
            if(game.aiPlayers[i] && typeof game.aiPlayers[i].actionDelay !== 'undefined'){
                game.aiPlayers[i].actionDelay = 0;
            }
        }

        // 等待初始化稳定
        await new Promise(r => setTimeout(r, 200));

        const warmupTurns = 10;
        const measureTurns = 200; // 可修改

        log(`预热 ${warmupTurns} 回合...`);
        await advanceTurns(game, warmupTurns);

        log(`开始计时 ${measureTurns} 回合...`);
        const t0 = performance.now();
        await advanceTurns(game, measureTurns);
        const t1 = performance.now();

        const elapsedSec = (t1 - t0)/1000;
        const turnsPerSec = measureTurns / elapsedSec;
        log(`完成 ${measureTurns} 回合，耗时 ${elapsedSec.toFixed(2)}s，速度 ${turnsPerSec.toFixed(2)} 回合/s`);
        console.log('Benchmark result:', { measureTurns, elapsedSec, turnsPerSec });
    }

    // advance N 回合（整回合：两方完成后 turnNumber 增加 1 表示完整回合）
    async function advanceTurns(game, n){
        for(let i=0;i<n;i++){
            const startTurn = game.turnNumber;
            // 目标：等待直到 game.turnNumber 增加至少 1
            // 如果当前回合不是 AI 或游戏结束，则调用 endTurn
            while(game.turnNumber === startTurn && !game.gameOver){
                if(game.isAIThinking){
                    // 等待 AI 完成
                    await new Promise(r => setTimeout(r, 0));
                } else {
                    // 若轮到 AI，则触发执行；否则人工回合直接结束
                    const currentAI = game.aiPlayers[game.currentPlayerIndex];
                    if(currentAI){
                        // 直接调用 executeAITurn 并等待其完成
                        await game.executeAITurn();
                    } else {
                        game.endTurn();
                    }
                }
            }
        }
    }

})();
