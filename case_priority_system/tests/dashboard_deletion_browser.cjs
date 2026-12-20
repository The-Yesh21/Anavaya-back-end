// Synthetic browser fixture. All API calls intercepted; no real cases are deleted.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const root=process.cwd();
const entry=path.join(root,'src/dashboard/__deletion_test.tsx');
const html=path.join(root,'src/dashboard/__deletion_test.html');
const base='http://127.0.0.1:8096';

(async()=>{
  fs.writeFileSync(entry,`import './dashboard.css';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {ToastViewport} from '@astryxdesign/core/Toast';
import {DashboardApp} from './DashboardApp';
import {themes,defaultThemeSlug} from '../astryx-themes';
const mode=new URLSearchParams(location.search).get('theme')==='dark'?'dark':'light';
document.documentElement.dataset.theme=mode;
createRoot(document.getElementById('root')!).render(<Theme theme={themes[defaultThemeSlug]} mode={mode}><DashboardApp themeMode={mode} onToggleTheme={()=>{}}/><ToastViewport/></Theme>);
`);
  fs.writeFileSync(html,'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"/></head><body style="margin:0"><div id="root"></div><script type="module" src="./__deletion_test.tsx"></script></body></html>');
  const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--config','vite.dashboard.config.ts','--host','127.0.0.1','--port','8096','--strictPort'],{cwd:root,windowsHide:true,stdio:'ignore'});
  let browser;
  try {
    for(let i=0;i<100;i++){
      try{if((await fetch(base)).ok)break;}catch{}
      if(i===99)throw new Error('Fixture server did not start');
      await new Promise(r=>setTimeout(r,200));
    }
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
    async function run(mode,kind='case'){
      const page=await browser.newPage({viewport:{width:320,height:740},reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('Fixture page error:',e.message);});
      page.on('console',m=>{if(m.type()==='error')console.error('Fixture console:',m.text());});
      let deleted=false,requests=0,releaseDelete,releaseRefresh;
      const waitDelete=new Promise(r=>releaseDelete=r);
      const waitRefresh=new Promise(r=>releaseRefresh=r);
      const doc={doc_id:'D1',filename:'fixture.pdf',doc_type:'Other',uploaded_at:'2026-12-20T00:00:00Z',priority:'Low',analysis:{plain_summary:'Synthetic document for a deletion UI fixture.'}};
      const case1={case_id:'ANV-2026-TEST1',title:'Synthetic deletion fixture',created_at:'2026-12-20T00:00:00Z',documents:[doc],document_count:1,aggregate_priority:'Low'};
      const case2={...case1,case_id:'ANV-2026-TEST2',title:'Remaining fixture case',documents:[],document_count:0};
      await page.route('**/api/**',async route=>{
        const req=route.request(),u=new URL(req.url());
        if(!u.pathname.startsWith('/api/'))return route.continue();
        if(req.method()==='DELETE'){
          requests++;await waitDelete;
          if(mode==='delete-failure')return route.fulfill({status:500,json:{detail:'Fixture deletion rejected'}});
          deleted=true;return route.fulfill({status:200,json:{ok:true}});
        }
        if(u.pathname==='/api/case-registry'){
          if(deleted){await waitRefresh;if(mode==='refresh-failure')return route.fulfill({status:503,json:{detail:'Fixture refresh unavailable'}});}
          return route.fulfill({json:deleted&&kind==='case'?[case2]:[{...case1,documents:deleted?[]:[doc],document_count:deleted?0:1},case2]});
        }
        if(u.pathname==='/api/cases')return route.fulfill({json:[]});
        if(u.pathname.endsWith('/case-analysis'))return route.fulfill({json:{has_analysis:false}});
        if(u.pathname.endsWith('/case-insights'))return route.fulfill({json:{}});
        if(u.pathname==='/api/cases/'+case1.case_id)return route.fulfill({json:{...case1,documents:deleted?[]:[doc]}});
        if(u.pathname==='/api/cases/'+case2.case_id)return route.fulfill({json:case2});
        if(u.pathname==='/api/tree')return route.fulfill({json:{name:'Fixture tree',children:[]}});
        if(u.pathname==='/api/delay-precedents')return route.fulfill({json:[]});
        return route.fulfill({json:{gpu_available:false,ollama_running:true,llm_enabled:true,rooms:[]}});
      });
      await page.goto(base+'/__deletion_test.html?theme=dark',{waitUntil:'domcontentloaded',timeout:60000});
      await page.locator('#docket-intro-enter').click();
      const deleteButton=page.getByRole('button',{name:'Delete Case',exact:true});
      await deleteButton.waitFor();
      if(kind==='case'){
        await deleteButton.click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Delete case',exact:true}).click();
      }else{
        await page.getByRole('button',{name:'Remove document',exact:true}).click();
        await page.getByRole('alertdialog').getByRole('button',{name:'Remove document',exact:true}).click();
      }
      const progress=page.getByRole('status',{name:'Deletion progress'});
      await progress.waitFor();
      assert.match(await progress.innerText(),kind==='case'?/Deleting case/:/Removing document/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.equal(await page.locator('[aria-busy="true"][inert]').count(),1);
      // A second click at the old action position cannot interact through the overlay.
      await page.mouse.click(160,650);
      await page.waitForTimeout(100);
      assert.equal(requests,1,'Only one DELETE may be sent');
      if(mode==='success'&&kind==='case')await page.screenshot({path:'scratch/deletion-progress-phone.png'});
      releaseDelete();
      if(mode==='delete-failure'){
        await progress.waitFor({state:'hidden'});
        await page.getByRole('region',{name:'Notifications'}).getByText('Fixture deletion rejected',{exact:true}).waitFor();
        assert.equal(await deleteButton.isEnabled(),true);
      }else{
        await page.getByRole('heading',{name:'Updating the case docket…'}).waitFor();
        releaseRefresh();
        await progress.waitFor({state:'hidden'});
        if(mode==='refresh-failure'){
          await page.getByRole('region',{name:'Notifications'}).getByText('Case deleted, but the docket could not refresh. Refresh the docket to load the remaining cases.',{exact:true}).waitFor();
          assert.equal(await page.getByRole('heading',{name:'Synthetic deletion fixture',exact:true}).count(),0);
        }else if(kind==='case'){
          await page.getByRole('region',{name:'Loading selected case'}).waitFor({state:'hidden'});
          await page.getByRole('heading',{name:'Remaining fixture case',exact:true}).waitFor();
        }else{
          await page.getByRole('region',{name:'Notifications'}).getByText('Document removed from case.',{exact:true}).waitFor();
        }
      }
      assert.equal(await page.locator('[aria-busy="true"][inert]').count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    await run('success');
    await run('delete-failure');
    await run('refresh-failure');
    await run('success','document');
    console.log('PASS: delayed case/document DELETE, duplicate-click blocking, refresh stage, deletion failure recovery, refresh failure after successful DELETE, phone dark layout.');
  }finally{
    if(browser)await browser.close();
    server.kill();
    for(const f of [entry,html])if(fs.existsSync(f))fs.unlinkSync(f);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
