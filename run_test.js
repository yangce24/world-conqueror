const fs = require('fs');
let code = 'global.document = {getElementById:()=>({getContext:()=>({}), style:{}, querySelector:()=>({style:{}, classList:{add:()=>{}, remove:()=>{}}}), querySelectorAll:()=>[], classList:{add:()=>{}, remove:()=>{}}, addEventListener:()=>{} }), querySelector:()=>({style:{}, classList:{add:()=>{}, remove:()=>{}}}), querySelectorAll:()=>[] }; global.window = {addEventListener:()=>({}), requestAnimationFrame:()=>{} }; global.requestAnimationFrame = ()=>{}; global.Image = class {}; global.HTMLCanvasElement = class {}; global.performance = {now:()=>Date.now()}; ';
[
    'js/config.js',
    'js/utils.js',
    'js/sound.js',
    'js/unit.js',
    'js/map.js',
    'js/player.js',
    'js/combat.js',
    'js/visual-effects.js',
    'js/chronicle-ai.js',
    'js/ui.js',
    'js/game.js',
    'js/ai.js',
    'js/ai-advanced.js'
].forEach(f => { code += fs.readFileSync(f, 'utf8') + '\n'; });
code += '\n; (async () => { try { const game=new Game(\"canvas\"); game.players[1] = new Player(1, \"AI\", \"#0000ff\"); game.players[1].isAI = true; game.currentPlayerIndex = 1; game.aiPlayers[1] = new AdvancedAI(game, 1); await game.executeAITurn(); console.log(\"Turn ended\"); await new Promise(r=>setTimeout(r, 2000)); console.log(\"Finished wait\"); } catch(e) { console.error(\"Error:\", e); } })();\n';
fs.writeFileSync('test_run3.js', code);
