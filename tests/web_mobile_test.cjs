'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9225;
const PROFILE = path.join(__dirname, '..', '.chrome-mobile-profile');
const sleep = ms => new Promise(r => setTimeout(r, ms));
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 1; this.pending = new Map();
    this.ready = new Promise((res, rej) => { this.ws.addEventListener('open', res); this.ws.addEventListener('error', rej); });
    this.ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
  }
  async send(method, params) { await this.ready; const id = this.id++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params: params || {} })); }); }
  close() { try { this.ws.close(); } catch (_) {} }
}
(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
  const chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--autoplay-policy=no-user-gesture-required','--remote-debugging-port='+PORT,'--user-data-dir='+PROFILE,'about:blank'], { stdio:'ignore', windowsHide:true });
  let target = null;
  for (let i=0;i<70;i++) { try { const list = await (await fetch('http://127.0.0.1:'+PORT+'/json/list')).json(); target = list.find(t=>t.type==='page'); if(target) break; } catch(_){} await sleep(100); }
  assert(target, 'mobile target');
  const cdp = new CDP(target.webSocketDebuggerUrl); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width:390, height:844, deviceScaleFactor:2, mobile:true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled:true, maxTouchPoints:5 });
  await cdp.send('Page.navigate', { url:'http://127.0.0.1:8765/' });
  const evalJS = async expression => { const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise:true, returnByValue:true, userGesture:true }); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const waitFor = async (expr, t=7000) => { const s=Date.now(); while(Date.now()-s<t){ try { if(await evalJS(expr)) return; } catch(_){} await sleep(60);} throw new Error('timeout '+expr); };
  await waitFor("document.documentElement.dataset.ready === '1'"); await waitFor("document.fonts.status === 'loaded' && document.fonts.check('16px Zpix')"); await sleep(260);
  const cover = await evalJS(`(() => { const r=e=>{const b=document.querySelector(e).getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width}}; const logo=r('.game-logo'), btn=r('#btn-continue'); return {iw:innerWidth,sw:document.documentElement.scrollWidth,logo,btn,top:r('.cover-topbar'),brand:document.querySelectorAll('.brand-chip').length,tagline:document.querySelectorAll('.cover-tagline').length,font:getComputedStyle(document.querySelector('.logo-main')).fontFamily,art:getComputedStyle(document.querySelector('.cover-art')).backgroundImage,btnFont:getComputedStyle(document.querySelector('#btn-continue')).fontFamily,coopFont:getComputedStyle(document.querySelector('#btn-open-coop')).fontFamily,images:document.querySelectorAll('#screen-cover img').length,chickenCanvas:document.querySelectorAll('#cover-chicken-canvas').length,chickenPointer:getComputedStyle(document.querySelector('#cover-chicken-canvas')).pointerEvents,centerGap:Math.abs(((logo.l+logo.r)/2)-((btn.l+btn.r)/2))}; })()`);
  assert.strictEqual(cover.sw <= cover.iw + 1, true, 'mobile cover has no horizontal overflow');
  assert(cover.logo.l >= 0 && cover.logo.r <= cover.iw + 1 && cover.logo.w > 250, 'logo fits mobile viewport');
  assert(cover.btn.l >= 0 && cover.btn.r <= cover.iw + 1 && cover.btn.w >= 300, 'primary CTA fits mobile viewport');
  assert(cover.brand === 0 && cover.tagline === 0, 'mobile cover also removes the brand chip and feature tagline');
  assert(/Zpix/i.test(cover.font) && /Zpix/i.test(cover.btnFont) && /Zpix/i.test(cover.coopFont), 'mobile cover uses the Zpix pixel font');
  assert(cover.art.includes('home_minecraft_meadow_bg.webp'), 'mobile cover uses the scenery-only Minecraft meadow background');
  assert(cover.images === 0 && cover.chickenCanvas === 1 && cover.chickenPointer === 'none', 'mobile cover keeps scenery only and layers the non-interactive chicken canvas');
  await waitFor("window.HeijingCoverChickens && window.HeijingCoverChickens.getState().width > 0");
  const mobileFlock = await evalJS("window.HeijingCoverChickens.getState()");
  assert(mobileFlock.chickens.length >= 4 && mobileFlock.width >= 160 && mobileFlock.width <= 200, 'mobile meadow shows the small pixel chickens at the crisp half-resolution pixel grid: ' + JSON.stringify({ width: mobileFlock.width, chickens: mobileFlock.chickens.length }));
  assert(mobileFlock.chickens.every(c => c.y >= mobileFlock.height * 0.80 && c.x >= 14 && c.x <= mobileFlock.width - 14), 'mobile chickens remain inside the visible grass lanes');
  assert(cover.centerGap <= 1.5, 'mobile cover logo and primary button stay centered');
  assert.strictEqual(await evalJS("document.querySelectorAll('.cover-lead, .cover-controls-note').length"), 0, 'mobile cover has no old description or bottom WASD line');
  const shot = await cdp.send('Page.captureScreenshot', { format:'png', captureBeyondViewport:false }); fs.writeFileSync(path.join(__dirname,'web_mobile_cover.png'), Buffer.from(shot.data,'base64'));
  await evalJS("document.querySelector('#screen-cover .open-settings-btn').click()"); await sleep(100);
  const settingsMobile = await evalJS(`(() => { const p=document.querySelector('.settings-panel').getBoundingClientRect(); return {open:!document.querySelector('#settings-modal').hidden,cols:getComputedStyle(document.querySelector('.keybind-grid')).gridTemplateColumns.split(' ').length,l:p.left,r:p.right,sw:document.documentElement.scrollWidth,iw:innerWidth}; })()`);
  assert.strictEqual(settingsMobile.open, true, 'mobile settings opens');
  assert.strictEqual(settingsMobile.cols, 1, 'mobile key bindings stack in one column');
  assert(settingsMobile.l >= 0 && settingsMobile.r <= settingsMobile.iw + 1, 'mobile settings panel fits viewport width');
  assert.strictEqual(settingsMobile.sw <= settingsMobile.iw + 1, true, 'mobile settings has no horizontal overflow');
  await evalJS("document.querySelector('#btn-settings-close').click()"); await sleep(70);
  await evalJS("document.querySelector('#btn-open-levels').click()"); await sleep(160);
  const levels = await evalJS(`(() => { const g=document.querySelector('.levels-grid'); return {cols:getComputedStyle(g).gridTemplateColumns.split(' ').length,sw:document.documentElement.scrollWidth,iw:innerWidth,first:document.querySelector('.level-card').getBoundingClientRect().width}; })()`);
  assert.strictEqual(levels.cols, 2, 'mobile level grid uses 2 columns');
  assert.strictEqual(levels.sw <= levels.iw + 1, true, 'mobile levels page has no horizontal overflow');
  assert(levels.first > 130 && levels.first < 190, 'mobile cards fit in two columns');
  await evalJS("document.querySelector('.level-card[data-level=\"1\"]').click()"); await waitFor("!document.querySelector('#single-tutorial-modal').hidden");
  const tutorialMobile = await evalJS(`(() => { const p=document.querySelector('#single-tutorial-modal .tutorial-panel').getBoundingClientRect(); return { l:p.left,r:p.right,iw:innerWidth,sw:document.documentElement.scrollWidth }; })()`);
  assert(tutorialMobile.l >= 0 && tutorialMobile.r <= tutorialMobile.iw + 1 && tutorialMobile.sw <= tutorialMobile.iw + 1, 'mobile tutorial fits viewport before starting');
  await evalJS("document.querySelector('#btn-single-tutorial-confirm').click()"); await waitFor("window.HeijingGame.runtime.getState().game !== null"); await sleep(180);
  const gameLayout = await evalJS(`(() => { const c=document.querySelector('#maze-canvas').getBoundingClientRect(); const t=document.querySelector('.touch-controls'); return {canvasW:c.width,canvasL:c.left,canvasR:c.right,touch:getComputedStyle(t).display,sw:document.documentElement.scrollWidth,iw:innerWidth}; })()`);
  assert.strictEqual(gameLayout.touch, 'grid', 'touch D-pad visible on mobile');
  assert(gameLayout.canvasL >= 0 && gameLayout.canvasR <= gameLayout.iw + 1, 'mobile maze canvas fits viewport');
  const mobileTip = await evalJS(`(() => { const t=document.querySelector('#first-level-tip'); const r=t.getBoundingClientRect(); return {show:t.classList.contains('show'),main:document.querySelector('#first-level-tip-main').textContent,sub:t.querySelector('span').textContent,l:r.left,r:r.right,iw:innerWidth}; })()`);
  assert.strictEqual(mobileTip.show, true, 'first-level 3-second tip appears on mobile');
  assert.strictEqual(mobileTip.main, 'WASD 迷宫内移动', 'mobile first-level tip main text');
  assert.strictEqual(mobileTip.sub, '其他按键设置在首页设置里更改', 'mobile first-level tip secondary text');
  assert(mobileTip.l >= 0 && mobileTip.r <= mobileTip.iw + 1, 'mobile first-level tip fits viewport');

  assert.strictEqual(gameLayout.sw <= gameLayout.iw + 1, true, 'mobile game has no horizontal overflow');
  const firstMove = await evalJS(`(() => { const p=window.HeijingGame.generateLevel(1).path; const dx=p[1].x-p[0].x, dy=p[1].y-p[0].y; return dx===1?'right':dx===-1?'left':dy===1?'down':'up'; })()`);
  await evalJS(`(() => { const b=document.querySelector('.touch-key[data-dir="${firstMove}"]'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:9,pointerType:'touch'})); setTimeout(()=>b.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,pointerId:9,pointerType:'touch'})), 28); })()`);
  await sleep(260);
  const afterTap = await evalJS("window.HeijingGame.runtime.getState().game");
  assert.strictEqual(afterTap.steps, 1, 'touch D-pad moves milk frog one step');
  await sleep(120);
  const shot2 = await cdp.send('Page.captureScreenshot', { format:'png', captureBeyondViewport:false }); fs.writeFileSync(path.join(__dirname,'web_mobile_game.png'), Buffer.from(shot2.data,'base64'));

  // Mobile level 10 mini-boss layout: mechanic tag, straw HUD chip and maze must fit without horizontal overflow.
  await evalJS(`(() => {
    const p = JSON.parse(localStorage.getItem('heijing_naiwa_maze_v1') || '{}');
    p.completed = p.completed || {};
    for (let i = 1; i <= 9; i++) p.completed[String(i)] = { stars: 3, time: 5000, steps: 20 };
    p.unlocked = 10;
    p.tutorialSeen = true;
    localStorage.setItem('heijing_naiwa_maze_v1', JSON.stringify(p));
  })()`);
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor("document.documentElement.dataset.ready === '1'");
  await sleep(180);
  await evalJS("window.HeijingGame.runtime.startLevel(10)");
  await waitFor("window.HeijingGame.runtime.getState().game !== null && window.HeijingGame.runtime.getState().level === 10");
  await sleep(180);
  const bossMobile = await evalJS(`(() => {
    const mech = document.querySelector('#maze-mechanic-tag'), mr = mech.getBoundingClientRect();
    const straw = document.querySelector('#hud-straw-chip'), sr = straw.getBoundingClientRect();
    const canvas = document.querySelector('#maze-canvas').getBoundingClientRect();
    const state = window.HeijingGame.runtime.getState();
    return {
      mechHidden: mech.hidden, mechText: mech.textContent, mechL: mr.left, mechR: mr.right,
      strawHidden: straw.hidden, strawL: sr.left, strawR: sr.right,
      canvasL: canvas.left, canvasR: canvas.right, sw: document.documentElement.scrollWidth, iw: innerWidth,
      cannons: state.game.cannonCount, chickens: state.game.chickens.length
    };
  })()`);
  assert.strictEqual(bossMobile.mechHidden, false, 'mobile level 10 shows mechanic tag');
  assert(bossMobile.mechText.includes('小Boss'), 'mobile level 10 tag mentions mini-boss');
  assert(bossMobile.mechL >= 0 && bossMobile.mechR <= bossMobile.iw + 1, 'mobile mechanic tag fits viewport');
  assert.strictEqual(bossMobile.strawHidden, false, 'mobile level 10 shows straw HUD chip');
  assert(bossMobile.strawL >= 0 && bossMobile.strawR <= bossMobile.iw + 1, 'mobile straw HUD chip fits viewport');
  assert(bossMobile.canvasL >= 0 && bossMobile.canvasR <= bossMobile.iw + 1, 'mobile boss maze canvas fits viewport');
  assert.strictEqual(bossMobile.sw <= bossMobile.iw + 1, true, 'mobile boss screen has no horizontal overflow');
  assert.strictEqual(bossMobile.cannons, 2, 'mobile boss has two double cannons');
  assert.strictEqual(bossMobile.chickens, 1, 'mobile boss uses one fair timed chicken');
  assert(bossMobile.mechText.includes('机关鸡') && bossMobile.mechText.includes('草垛机关'), 'mobile boss tag lists combined mechanics');

  console.log('PASS: mobile cover, level grid, touch controls, canvas fit and level 10 HUD layout validated');
  cdp.close(); chrome.kill();
})().catch(err => { console.error('MOBILE E2E FAILED:', err.stack || err); process.exit(1); });
