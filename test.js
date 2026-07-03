
const fs = require('fs');
let code = 'global.document = {getElementById:()=>( {getContext:()=>({}), style:{}, addEventListener:()=>{} }), querySelector:()=>({style:{}}), querySelectorAll:()=>[] }; global.window = {addEventListener:()=>({}), requestAnimationFrame:()=>{} }; global.Image = class {}; global.HTMLCanvasElement = class {}; global.performance = {now:()=>Date.now()}; ';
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
].forEach(f => { code += '\n// ' + f + '\n' + fs.readFileSync(f, 'utf8') + '\n'; });
code += 'try { const game=new Game(); global.game = game; game.endTurn(); console.log("Turn Ended. Wait for AI."); setTimeout(()=>{console.log("Checking AI status...")}, 1000); } catch(e) { console.error("ERROR", e); }';
eval(code);

