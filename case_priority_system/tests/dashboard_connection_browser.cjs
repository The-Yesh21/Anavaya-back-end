// Isolated browser fixtures: no live API, sign-in, case writes or speed-test downloads.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const guard = fs.readFileSync('src/lib/dashboard-connection-guard.js', 'utf8');

(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
  try {
    async function fixture({offline=false, slow=false, theme='light'}={}) {
      const page = await browser.newPage({viewport:{width:320,height:648}});
      const errors=[];
      page.on('pageerror', e=>errors.push(e.message));
      let navigations=0;
      await page.route('https://anavaya.test/**',route=>{
        navigations++;
        return route.fulfill({contentType:'text/html',body:`<!doctype html><html data-theme="${theme}"><head><script>
          window.testOnline=${!offline};
          Object.defineProperty(navigator,'onLine',{get:()=>window.testOnline, configurable:true});
          window.testConnection=new EventTarget();
          window.testConnection.effectiveType=${JSON.stringify(slow?'2g':'4g')};
          window.testConnection.downlink=${slow?0.4:10};
          Object.defineProperty(navigator,'connection',{value:window.testConnection, configurable:true});
          // Record the production deadline; scale it only inside this fixture.
          window.scheduledDelays=[];
          const schedule=window.setTimeout;
          window.setTimeout=function(fn,delay){window.scheduledDelays.push(delay);return schedule(fn,delay===8000?80:delay);};
          </script><script>${guard}</script></head><body><div id="root">Fixture dashboard</div></body></html>`});
      });
      await page.goto('https://anavaya.test/');
      const notice=page.locator('#anavaya-connection-notice');
      const phase=async value=>page.evaluate(value=>window.dispatchEvent(new CustomEvent('anavaya:dashboard-state',{detail:{phase:value}})),value);
      return {page,notice,phase,errors,navigations:()=>navigations};
    }
    const fast=await fixture();
    await fast.phase('ready');
    await fast.page.waitForTimeout(150);
    assert.equal(await fast.notice.isVisible(),false,'Fast load should not show a warning');
    assert((await fast.page.evaluate(()=>window.scheduledDelays)).includes(8000));
    await fast.page.close();

    const stalled=await fixture();
    await stalled.notice.waitFor({state:'visible'});
    assert.match(await stalled.notice.innerText(),/taking longer/);
    assert.match(await stalled.notice.innerText(),/server may still be starting/);
    await stalled.phase('ready');
    assert.equal(await stalled.notice.isVisible(),false,'Recovery hides the warning');
    await stalled.phase('loading');
    await stalled.notice.waitFor({state:'visible'});
    await stalled.phase('error');
    assert.equal(await stalled.notice.isVisible(),false,'Auth/server errors must not be called slow internet');
    await stalled.page.close();

    const weak=await fixture({slow:true,theme:'dark'});
    await weak.notice.waitFor({state:'visible'});
    assert.match(await weak.notice.innerText(),/internet connection may be too slow/);
    assert.equal(await weak.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'No phone overflow');
    await weak.phase('ready');
    assert.equal(await weak.notice.isVisible(),false,'A usable dashboard should not retain a speed warning');
    await weak.phase('loading');
    assert.equal(await weak.notice.isVisible(),true,'New pending load uses the current weak-link hint');
    await weak.page.evaluate(()=>{window.testConnection.effectiveType='4g';window.testConnection.downlink=10;window.testConnection.dispatchEvent(new Event('change'));});
    assert.equal(await weak.notice.isVisible(),false,'Connection changes update the notice');
    await weak.page.close();

    const offline=await fixture({offline:true});
    await offline.notice.waitFor({state:'visible'});
    assert.match(await offline.notice.innerText(),/offline/);
    await offline.page.getByRole('button',{name:'Reload page'}).click();
    await offline.page.waitForLoadState('load');
    assert(offline.navigations()>=2,'Retry performs an explicit reload');
    await offline.phase('ready');
    await offline.page.evaluate(()=>{window.testOnline=true;window.dispatchEvent(new Event('online'));});
    assert.equal(await offline.notice.isVisible(),false,'Reconnection clears the offline notice');
    await offline.page.evaluate(()=>{window.testOnline=false;window.dispatchEvent(new Event('offline'));});
    assert.equal(await offline.notice.isVisible(),true,'Offline is visible after the dashboard has loaded');
    await offline.page.close();

    const broken=await fixture();
    await broken.page.evaluate(()=>{const s=document.createElement('script');s.type='application/json';s.setAttribute('src','/dashboard-assets/missing.js');document.body.append(s);s.dispatchEvent(new Event('error'));});
    await broken.notice.waitFor({state:'visible'});
    assert.match(await broken.notice.innerText(),/files could not load/);
    await broken.phase('ready');
    assert.equal(await broken.notice.isVisible(),false);
    assert.deepEqual(broken.errors,[]);
    await broken.page.close();
    console.log('PASS: startup delay, ready/retry, weak-link hints, offline/reconnect, asset failures, error separation, mobile dark layout.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
