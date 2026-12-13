import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proxyWorkspaceApi } from '../../src/server/api-proxy.ts';
process.env.ANAVAYA_BACKEND_URL = 'https://overreach-headrest-gosling.ngrok-free.dev';

test('forwards browser API requests and preserves two session cookies', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (request, init) => {
      assert.equal(request.url, 'https://overreach-headrest-gosling.ngrok-free.dev/api/auth/session?test=1');
      assert.equal(init.headers.get('ngrok-skip-browser-warning'), '1');
      assert.equal(init.headers.get('authorization'), 'Bearer fixture');
      assert.equal(init.headers.get('origin'), 'https://app-lyart-one-58.vercel.app');
      assert.equal(init.headers.get('host'), null);
      assert.equal(init.redirect, 'manual');
      const headers = new Headers();
      headers.append('set-cookie', 'anavaya_access=fixture; Path=/api; HttpOnly; Secure');
      headers.append('set-cookie', 'anavaya_access=fixture; Path=/ws; HttpOnly; Secure');
      return new Response(null, { status: 204, headers });
    };
    const response = await proxyWorkspaceApi(new Request('https://app-lyart-one-58.vercel.app/api/auth/session?test=1', {
      method: 'POST', headers: {authorization:'Bearer fixture', origin:'https://app-lyart-one-58.vercel.app'}
    }));
    assert.equal(response.status,204);
    assert.equal(response.headers.getSetCookie().length,2);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
  } finally { globalThis.fetch = original; }
});

test('uses configured cloud origin and rejects host wake-up HTML', async () => {
  const original = globalThis.fetch;
  const configured = process.env.ANAVAYA_BACKEND_URL;
  try {
    process.env.ANAVAYA_BACKEND_URL = 'https://fixture.onrender.com';
    globalThis.fetch = async request => {
      assert.equal(request.url, 'https://fixture.onrender.com/api/case-registry');
      return new Response('<html>Waking up</html>', {headers:{'content-type':'text/html'}});
    };
    const response = await proxyWorkspaceApi(new Request('https://example.org/api/case-registry'));
    assert.equal(response.status,503);
    assert.equal(response.headers.get('retry-after'),'60');
    assert.match((await response.json()).detail,/waking up/);
    delete process.env.ANAVAYA_BACKEND_URL;
    assert.equal((await proxyWorkspaceApi(new Request('https://example.org/api/cases'))).status,502);
  } finally {
    globalThis.fetch = original;
    process.env.ANAVAYA_BACKEND_URL = configured;
  }
});

test('streams uploads, preserves authorization failures and download bytes', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (request,init) => {
      assert.equal(await request.text(),'document bytes');
      assert.equal(init.headers.get('cookie'),'anavaya_access=fixture');
      return new Response(new Uint8Array([0,255,16]),{status:200,headers:{'content-type':'application/pdf'}});
    };
    const response = await proxyWorkspaceApi(new Request('https://example.org/api/upload',{
      method:'POST',body:'document bytes',headers:{cookie:'anavaya_access=fixture'}
    }));
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[0,255,16]);
    globalThis.fetch = async()=>Response.json({detail:'Sign in again.'},{status:401});
    assert.equal((await proxyWorkspaceApi(new Request('https://example.org/api/case-registry'))).status,401);
    globalThis.fetch = async()=>{throw new Error('private upstream details');};
    const failed = await proxyWorkspaceApi(new Request('https://example.org/api/case-registry'));
    assert.equal(failed.status,502);
    assert(!JSON.stringify(await failed.json()).includes('private upstream details'));
  } finally { globalThis.fetch = original; }
});
