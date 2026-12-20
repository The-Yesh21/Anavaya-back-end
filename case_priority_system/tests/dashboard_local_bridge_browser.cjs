// Isolated browser fixtures. All API/model requests use synthetic records and tokens.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const fs = require('node:fs');
const {spawn, spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8096';
const local = 'https://pc.example.test';
const entry = 'src/dashboard/__local_bridge_test.tsx';
const html = 'src/dashboard/__local_bridge_test.html';

(async () => {
  fs.writeFileSync(entry, `import './dashboard.css';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {themes,defaultThemeSlug} from '../astryx-themes';
import {GpuLinkForm} from './components/GpuLinkForm';
import {getAuthClient} from '../lib/auth';
import * as api from './api';
import * as connection from './localConnection';
getAuthClient().auth.getSession = async () => ({data:{session:{access_token:'fixture-token'}},error:null}) as any;
(window as any).bridge = {...api,...connection};
createRoot(document.getElementById('root')!).render(<Theme theme={themes[defaultThemeSlug]} mode="dark"><GpuLinkForm systemStatus={{gpuAvailable:false,ollamaRunning:false,llmEnabled:false,modelName:'fixture',offlineMode:false}} onStatusUpdated={()=>{}}/></Theme>);
`);
  fs.writeFileSync(html, '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="./__local_bridge_test.tsx"></script>');
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js','--config','vite.dashboard.config.ts','--host','127.0.0.1','--port','8096','--strictPort'], {windowsHide:true,stdio:'ignore'});
  let browser;
  try {
    const templateNonce='12345678-1234-1234-1234-123456789abc';
    const generated=spawnSync('python',['-c', `import os,json
os.environ['ANAVAYA_ORIGIN']='${local}'
os.environ['ANAVAYA_ADDITIONAL_ORIGINS']='${base}'
from fastapi.testclient import TestClient
from case_priority_system.app import app
response=TestClient(app).get('/local-session',params={'parent_origin':'${base}','next':'/court/fixture-room','nonce':'${templateNonce}'})
assert response.status_code==200
print(json.dumps({'html':response.text,'headers':dict(response.headers)}))`],{encoding:'utf8',windowsHide:true});
    assert.equal(generated.status,0,generated.stderr);
    const sessionPage=JSON.parse(generated.stdout.trim().split('\n').at(-1));
    for (let i=0;i<100;i++) {
      try { if ((await fetch(base)).ok) break; } catch {}
      if (i === 99) throw new Error('Vite fixture did not start');
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
    const context = await browser.newContext({viewport:{width:360,height:820}});
    const requests=[];
    let compatible=true;
    await context.route('**/*', async route => {
      const request=route.request(); const url=new URL(request.url());
      if(url.origin===local && url.pathname==='/local-session') {
        const body=sessionPage.html.replaceAll(templateNonce,url.searchParams.get('nonce'));
        const headers={...sessionPage.headers}; delete headers['content-length'];
        return route.fulfill({status:200,headers,body});
      }
      if(url.origin===local && url.pathname==='/court/fixture-room') return route.fulfill({status:200,contentType:'text/html',body:'Courtroom fixture loaded'});
      if (!url.pathname.startsWith('/api/')) return route.continue();
      requests.push({url:url.href, method:request.method(),headers:request.headers(),body:request.postDataJSON()});
      const headers={'access-control-allow-origin':base,'access-control-allow-headers':'authorization,content-type,ngrok-skip-browser-warning','access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
      if(request.method()==='OPTIONS') return route.fulfill({status:204,headers});
      if(url.origin===local && url.pathname==='/api/auth/session') return route.fulfill({status:204,headers:{'set-cookie':'anavaya_access=fixture-token; Path=/ws; Secure; HttpOnly; SameSite=Strict'}});
      let body;
      if(url.origin===base && url.pathname.endsWith('/dossier')) return route.fulfill({status:200,contentType:'text/markdown',body:'# Synthetic cloud case\n- **Case priority (whole-case verdict):** High\nCloud-only evidence.'});
      if(url.pathname==='/api/local/capabilities') body={service:compatible?'anavaya-local':'wrong-service',version:1,gpu:{daemon_running:true,llm_enabled:true,model:'fixture'}};
      else if(url.pathname==='/api/local/case-chat') body={reply:'Grounded local answer'};
      else if(url.pathname==='/api/local/court/rooms') body={room_id:'fixture-room'};
      else if(url.pathname==='/api/court/rooms') body={rooms:[]};
      else if(url.pathname==='/api/gpu-status') body={daemon_running:false};
      else throw new Error(`Unexpected API call: ${url}`);
      return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(body)});
    });
    const page=await context.newPage();
    await page.goto(base+'/__local_bridge_test.html');
    await page.waitForFunction(()=>window.bridge);
    const invalid=await page.evaluate(()=>['http://example.test','https://u:p@example.test','https://example.test/path','https://example.test/?query=1','https://example.test/#token'].map(value=>{try{window.bridge.localServerOrigin(value);return false;}catch{return true;}}));
    assert(invalid.every(Boolean),'Reject unsafe or ambiguous host URLs');
    await page.getByLabel('Local Anavaya server (ngrok)').fill(local);
    compatible=false;
    await page.getByRole('button',{name:'Connect Local Server'}).click();
    await page.getByText('This address is not a compatible local Anavaya server.').waitFor();
    assert.equal(await page.evaluate(()=>window.bridge.getLocalServer()),'');
    compatible=true;
    await page.getByRole('button',{name:'Connect Local Server'}).click();
    await page.getByText('Local server connected. Case AI and courtroom processing run on your PC.').waitFor();
    assert.equal(await page.evaluate(()=>window.bridge.getLocalServer()),local);
    const reply=await page.evaluate(()=>window.bridge.sendCaseChatMessage('ANV-2099-9999','Summarize',[]));
    assert.equal(reply,'Grounded local answer');
    await page.evaluate(()=>window.bridge.createCourtroomSession({case_id:'ANV-2099-9999',case_title:'',created_by:'Fixture'}));
    const chat=requests.find(item=>item.url.endsWith('/api/local/case-chat'));
    assert.equal(new URL(chat.url).origin,local);
    assert.equal(chat.headers.authorization,'Bearer fixture-token');
    assert.equal(chat.body.recorded_priority,'High');
    assert.match(chat.body.dossier,/Cloud-only evidence/);
    const room=requests.find(item=>item.url.endsWith('/api/local/court/rooms'));
    assert.match(room.body.dossier,/Cloud-only evidence/);
    const popupReady=context.waitForEvent('page');
    await page.evaluate(()=>window.bridge.openLocalCourtroom('fixture-room'));
    const popup=await popupReady;
    await popup.getByText('Courtroom fixture loaded').waitFor();
    assert.equal(await popup.evaluate(()=>window.opener),null,'Local page clears its opener after the handshake');
    const exchange=requests.find(item=>item.url===local+'/api/auth/session');
    assert.equal(exchange.headers.authorization,'Bearer fixture-token');
    assert(!requests.some(item=>item.url.endsWith('/api/gpu-config')),'Connection never mutates global GPU settings');
    assert(!requests.some(item=>item.url.includes('fixture-token')),'No tokens in URLs');
    assert.equal(await page.evaluate(()=>Object.values(localStorage).some(value=>value.includes('fixture-token'))),false);
    await page.screenshot({path:'scratch/local-bridge-phone.png',fullPage:true});
    await page.getByRole('button',{name:'Disconnect',exact:true}).click();
    await page.waitForFunction(()=>!window.bridge.getLocalServer());
    console.log('PASS: verified host connection, invalid host/service rejection, cloud dossier -> PC chat/room, exact-origin popup session handoff, bearer transport, no token persistence, phone layout, disconnect.');
  } finally {
    if(browser) await browser.close();
    server.kill();
    for(const file of [entry,html]) if(fs.existsSync(file)) fs.unlinkSync(file);
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
