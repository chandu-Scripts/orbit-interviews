import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

test('HTTP authentication, CSRF, concurrent booking, privacy, revocation and logout',async t=>{
  const origin='http://localhost:4317';const app=await createApp({demo:true,filename:':memory:',origin});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  async function request(path,{method='GET',body,cookie,csrf,source=origin}={}){const r=await fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:source,'Content-Type':'application/json','X-CSRF-Token':csrf||''})},body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});return {status:r.status,headers:r.headers,data:await r.json()};}
  async function login(persona){const r=await request('/api/demo-login',{method:'POST',body:{persona}});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];const me=await request('/api/me',{cookie});return {cookie,csrf:me.data.csrf,user:me.data.user};}
  assert.equal((await request('/api/interviews')).status,401);
  const pending=await login('pending');assert.equal((await request('/api/interviews',pending)).status,403);
  const admin=await login('admin'),a=await login('candidate'),b=await login('other');
  assert.equal((await request('/api/admin',a)).status,403);
  assert.equal((await request('/api/admin/capacity',{...admin,method:'PUT',body:{capacity:2},csrf:'bad'})).status,403);
  assert.equal((await request('/api/admin/capacity',{...admin,method:'PUT',body:{capacity:2},source:'https://evil.example'})).status,403);
  const start=Math.ceil((Date.now()+7*86400000)/900000)*900000;
  const input={company:'Concurrent test',round:'Technical',start,end:start+3600000};
  const simultaneous=await Promise.all([request('/api/interviews',{...a,method:'POST',body:input}),request('/api/interviews',{...b,method:'POST',body:input})]);
  assert.deepEqual(simultaneous.map(x=>x.status).sort(),[201,409]);
  const av=await request(`/api/availability?start=${start}&end=${start+86400000}`,a);assert.deepEqual(Object.keys(av.data.intervals[0]).sort(),['end','start']);
  const list=await request('/api/interviews',a);assert.ok(list.data.interviews.every(x=>x.user_id===a.user.id));
  const approve=await request(`/api/admin/users/${pending.user.id}`,{...admin,method:'PUT',body:{status:'approved'}});assert.equal(approve.status,200);
  assert.equal((await request('/api/interviews',pending)).status,200);
  await request(`/api/admin/users/${b.user.id}`,{...admin,method:'PUT',body:{status:'blocked'}});assert.equal((await request('/api/interviews',b)).status,401);
  const logout=await request('/api/logout',{...a,method:'POST',body:{}});assert.equal(logout.status,200);assert.equal((await request('/api/interviews',a)).status,401);
  const page=await fetch(base);assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(await page.text(),/Orbit/);
});
test('normal server has no demo login and exposes no secrets or database',async t=>{
  const app=await createApp({demo:false,filename:':memory:'});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const demo=await fetch(base+'/api/demo-login',{method:'POST',headers:{Origin:'http://localhost:4317','Content-Type':'application/json'},body:'{"persona":"admin"}'});assert.equal(demo.status,404);
  for(const path of ['/.env','/data/orbit.sqlite','/server.mjs'])assert.equal((await fetch(base+path)).status,404);
  const me=await (await fetch(base+'/api/me')).json();assert.equal(me.demo,false);assert.equal(me.user,null);
});
