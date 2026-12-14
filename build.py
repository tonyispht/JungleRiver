import os, subprocess
os.chdir(os.path.dirname(os.path.abspath(__file__)))
js=subprocess.run(['npx','esbuild','src/main.js','--bundle','--minify','--format=iife','--alias:three/addons=three/examples/jsm'],capture_output=True,text=True)
if js.returncode: raise SystemExit(js.stderr)
html='''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Green River Drift</title>
<meta name="claude:search" content="A relaxing first-person canoe float down an endless tropical jungle river. Steer gently with arrow keys, A and D, or by holding either side of the screen. Lush rainforest, reflective water, mist, butterflies and ambient sound in 3D.">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:#0b1710;font:14px Georgia,serif;color:#e8f1e4;user-select:none;-webkit-user-select:none}
canvas{display:block;width:100%;height:100%;touch-action:none}
.fade{transition:opacity 1.6s}.gone{opacity:0;pointer-events:none}
#loading{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b1710;font-size:18px}
#hint{position:fixed;left:16px;right:16px;top:14%;text-align:center;text-shadow:0 1px 8px #000;pointer-events:none}
#hint b{display:block;font:italic 400 30px Georgia,serif;margin-bottom:6px}
#bar{position:fixed;right:10px;top:10px;display:flex;gap:6px}
#bar button{font:12px Georgia,serif;color:#e8f1e4;background:rgba(5,20,12,.35);border:1px solid rgba(220,240,215,.25);border-radius:20px;padding:6px 11px;opacity:.65;cursor:pointer}
#bar button:hover,#bar button:focus-visible{opacity:1}
</style></head><body>
<canvas id="view" aria-label="First person view from a canoe on a jungle river"></canvas>
<div id="bar" class="fade"><button id="full">Fullscreen</button><button id="sound">Sound: on</button><button id="quality">Quality: auto</button></div>
<div id="hint" class="fade"><b>Green River Drift</b>Sit back and float. Hold left or right side, or use A / D, to lean the canoe.<br>Tap once for sound and fullscreen (F toggles).</div>
<div id="loading" class="fade">Growing the jungle…</div>
<script>
window.onerror=function(m){var l=document.getElementById('loading');l.className='';l.textContent='This device could not start the 3D view: '+m};
</script>
<script>requestAnimationFrame(function(){setTimeout(function(){
'''+js.stdout.replace('</script','<\\/script')+'''
},30)})</script></body></html>'''
open('index.html','w').write(html)
print(len(html))
