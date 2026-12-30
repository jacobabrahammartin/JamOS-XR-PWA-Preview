// Real browser geometry and hit testing against the source's authored boot CSS.
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
    const source = process.argv[2];
    const main = fs.readFileSync(path.join(source, 'site/src/main.js'), 'utf8');
    const cssStart = main.indexOf('const css = `${XR_BROWSER_LAYOUT_CSS}');
    const cssEnd = main.indexOf('`;', cssStart);
    assert.ok(cssStart > 0 && cssEnd > cssStart);
    const bootCSS = main.slice(cssStart + 'const css = `'.length, cssEnd).replace('${XR_BROWSER_LAYOUT_CSS}', '');
    const moduleBytes = fs.readFileSync(path.join(__dirname, '../preview-overrides/xr-browser-layout.mjs'));
    const server = http.createServer((req,res) => {
        res.setHeader('Content-Type','text/javascript'); res.setHeader('Access-Control-Allow-Origin','*'); res.end(moduleBytes);
    });
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    let browser;
    try {
        browser = await chromium.launch({ executablePath: process.env.JAMOS_CHROMIUM || chromium.executablePath(), headless: true,
            args: ['--no-sandbox'] });
        const page = await browser.newPage();
        await page.setContent(`<style>${bootCSS}
            html,body {margin:0} .title {position:fixed;left:50%;transform:translateX(-50%);margin:0;text-align:center}
            #app {position:fixed;inset:0;width:100%;height:100%}
            #media-player-root,#playlist-ui-root,#main-hud,#a11y-btn,#ops-btn {position:fixed}
            #media-player-root,#playlist-ui-root {left:50%;transform:translateX(-50%);width:400px}
            #a11y-btn {left:16px} #ops-btn {right:16px} #main-hud {left:50%}
            .mp-mini-controls,.mp-full-controls {height:40px} .pl-handle {height:24px}
            .expanded {height:200px} * {transition:none!important;animation:none!important}
            </style><canvas id="app"></canvas>
            <h2 class="title">Jacob A. Martins XR Portfolio Experience</h2>
            <button id="a11y-btn">Accessibility</button><button id="ops-btn">Options</button>
            <div id="media-player-root" data-mp-state="mini"><div class="mp-mini-controls"><button>Play</button></div></div>
            <div id="playlist-ui-root"><div class="pl-handle">Playlist</div></div><div id="main-hud"><button>Grid</button></div>
            <div class="boot-login-ui visible"><div class="boot-bios-wrap complete"></div>
            <div class="boot-hello-wrap visible"><div class="hello-and-welcome-logo-fx-host">HELLO AND WELCOME TO</div></div>
            <div class="boot-jamos-wrap visible"><div class="jamos-logo-fx-host">JAMOS</div></div>
            <div class="boot-controls-wrap visible"><input class="boot-input"><button class="boot-btn">ENTER SYSTEM</button></div>
            <div class="boot-stage-wrap"><div class="boot-ripple-wrap"></div></div></div>`);
        await page.addScriptTag({ type:'module', content:`import * as layout from 'http://127.0.0.1:${server.address().port}/layout.mjs';
            window.layout = layout; const style=document.createElement('style');style.textContent=layout.XR_BROWSER_LAYOUT_CSS;document.head.append(style);` });
        await page.waitForFunction(() => window.layout);
        for (const size of [{width:1024,height:768},{width:720,height:600},{width:1440,height:850},{width:500,height:495},{width:800,height:400}]) {
            await page.setViewportSize(size);
            const result = await page.evaluate(size => {
                const get = selector => document.querySelector(selector);
                const nodes = {root:get('.boot-login-ui'),title:get('.title'),hello:get('.boot-hello-wrap'),helloContent:get('.hello-and-welcome-logo-fx-host'),
                    logo:get('.boot-jamos-wrap'),logoHost:get('.jamos-logo-fx-host'),controls:get('.boot-controls-wrap'),stage:get('.boot-stage-wrap')};
                layout.commitXRBrowserShell({ active:true,snapshot:size,reason:'browser-test' });
                const plan=layout.commitXRBrowserWelcome({ ...nodes,snapshot:size,visualViewport:window.visualViewport,artworkAspect:17.7 });
                const order=[nodes.title,nodes.hello,nodes.logo,nodes.controls,nodes.stage].map(node => {
                    const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom};
                });
                nodes.root.classList.add('bios-active');
                const biosValid=layout.validateXRBrowserWelcome(plan,nodes);
                nodes.root.classList.remove('bios-active');
                return {valid:layout.validateXRBrowserWelcome(plan,nodes),biosValid,order,scroll:plan.scroll,
                    overflowY:getComputedStyle(nodes.root).overflowY,scrollHeight:nodes.root.scrollHeight,clientHeight:nodes.root.clientHeight};
            },size);
            assert.equal(result.valid,'valid');
            assert.equal(result.biosValid,'valid','BIOS intentionally hides the welcome bands');
            assert.equal(result.scroll,false,'XR welcome must never require scrolling');
            assert.equal(result.overflowY,'hidden','XR welcome must clip, not scroll');
            assert.ok(result.scrollHeight <= result.clientHeight + 1,'XR welcome content must fit its viewport');
            result.order.slice(1).forEach((r,i) => assert.ok(r.top >= result.order[i].bottom - 1, JSON.stringify({size,result})));
            await page.locator('.boot-btn').click();
            assert.equal(await page.evaluate(() => document.activeElement.className),'boot-btn');
            await page.evaluate(() => document.querySelector('.boot-login-ui').scrollTop=0);
        }
        await page.evaluate(() => {
            document.querySelector('.boot-login-ui').remove();
            document.querySelector('.title').removeAttribute('data-jamos-welcome-header');
        });
        const shell=await page.evaluate(() => {
            const snapshot={width:innerWidth,height:innerHeight};
            layout.commitXRBrowserShell({active:true,snapshot,reason:'compact'});
            const before=document.querySelector('.title').getBoundingClientRect().top;
            document.getElementById('playlist-ui-root').classList.add('expanded');
            layout.commitXRBrowserShell({active:true,snapshot,reason:'expanded'});
            const after=document.querySelector('.title').getBoundingClientRect().top;
            document.body.classList.add('jamos-search-card-rail-active');
            document.querySelector('.title').style.top='9px';
            const searchTop=document.querySelector('.title').getBoundingClientRect().top;
            layout.commitXRBrowserShell({active:false});
            return {before,after,searchTop,active:document.documentElement.dataset.jamosXrLayout};
        });
        assert.equal(shell.before,shell.after,'playlist expansion must overlay stationary title');
        assert.equal(shell.searchTop,9,'search retains geometry ownership');
        assert.equal(shell.active,undefined,'immersive/non-XR surface releases scoped geometry');
        const player = await page.evaluate(async () => {
            document.body.classList.remove('jamos-search-card-rail-active');
            document.getElementById('playlist-ui-root').classList.remove('expanded');
            const media=document.getElementById('media-player-root');
            const full=document.createElement('div'); full.className='mp-full-controls'; full.style.height='120px';
            media.append(full);
            const snapshot={width:innerWidth,height:innerHeight};
            const commit=()=>layout.commitXRBrowserShell({active:true,snapshot,reason:'player-test'});
            const top=()=>document.querySelector('.title').getBoundingClientRect().top;
            commit(); const mini=top();
            media.dataset.mpState='expanded'; commit(); const expanded=top();
            media.dataset.mpState='mini'; commit(); const restored=top();
            for(let i=0;i<20;i++) commit();
            let requests=0;
            layout.installXRBrowserLayout({ active:()=>true,request:()=>{requests++;commit();} });
            commit();
            await new Promise(resolve=>setTimeout(resolve,250));
            const settled=requests;
            await new Promise(resolve=>setTimeout(resolve,250));
            const additional=requests-settled;
            layout.commitXRBrowserShell({active:false});
            return {mini,expanded,restored,final:top(),additional};
        });
        assert.equal(player.expanded-player.mini,80,'expanded player reserves its measured height');
        assert.equal(player.restored,player.mini,'compact player restores the original title anchor');
        assert.equal(player.additional,0,'unchanged geometry must not create an observer feedback loop');
        console.log('PASS: 5 rendered panels, actual control clicks, BIOS visibility, stationary playlist title, expanded player, finite observers, search ownership, surface release');
    } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
