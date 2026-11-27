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
  const av=await request(`/api/availability?start=${start}&end=${start+86400000}`,a);assert.deepEqual(Object.keys(av.data.intervals[0]).sort(),['end','mine','start']);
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
test('profile endpoints: auth, CSRF, rename, summary, safe CSV/JSON export, revoke all sessions',async t=>{
  const origin='http://localhost:4317';const app=await createApp({demo:true,filename:':memory:',origin});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  async function raw(path,{method='GET',body,cookie,csrf,source=origin}={}){return fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:source,'Content-Type':'application/json','X-CSRF-Token':csrf||''})},body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});}
  async function login(persona){const r=await raw('/api/demo-login',{method:'POST',body:{persona}});const cookie=r.headers.get('set-cookie').split(';')[0];const me=await (await raw('/api/me',{cookie})).json();return {cookie,csrf:me.csrf,user:me.user};}
  for(const p of ['/api/me/summary','/api/me/export'])assert.equal((await raw(p)).status,401);
  const pending=await login('pending');assert.equal((await raw('/api/me/summary',pending)).status,403);
  const a=await login('candidate');
  assert.equal((await raw('/api/me/profile',{...a,method:'PUT',body:{name:'Hacked'},csrf:'bad'})).status,403);
  assert.equal((await raw('/api/me/profile',{...a,method:'PUT',body:{name:'Hacked'},source:'https://evil.example'})).status,403);
  assert.equal((await raw('/api/me/profile',{...a,method:'PUT',body:{name:''}})).status,400);
  const renamed=await raw('/api/me/profile',{...a,method:'PUT',body:{name:'  Riya S  '}});assert.equal(renamed.status,200);assert.equal((await renamed.json()).user.name,'Riya S');
  assert.equal((await (await raw('/api/me',a)).json()).user.name,'Riya S');
  const start=Math.ceil((Date.now()+9*86400000)/1800000)*1800000;
  assert.equal((await raw('/api/interviews',{...a,method:'POST',body:{company:'=EVIL()',round:'R1',start,end:start+3600000}})).status,201);
  const sum=await (await raw('/api/me/summary',a)).json();assert.equal(sum.email,'riya@orbit.example');assert.ok(sum.upcoming>=1);
  const csv=await raw('/api/me/export?format=csv',a);assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);assert.match(csv.headers.get('content-disposition'),/attachment; filename="orbit-my-data-.*\.csv"/);
  const text=await csv.text();assert.ok(text.includes("'=EVIL()"));assert.ok(!text.includes('orbit.example'));
  const json=await raw('/api/me/export?format=json',a);assert.match(json.headers.get('content-type'),/application\/json/);const doc=await json.json();assert.equal(doc.account.email,'riya@orbit.example');assert.ok(doc.interviews.every(i=>/\+05:30$/.test(i.start)));
  const other=await login('other');assert.equal((await raw('/api/me/profile',{...other,method:'PUT',body:{name:'Arjun P'}})).status,200);
  assert.equal((await raw('/api/me/sessions/revoke',{...a,method:'POST',body:{},csrf:'bad'})).status,403);
  const revoke=await raw('/api/me/sessions/revoke',{...a,method:'POST',body:{}});assert.equal(revoke.status,200);
  assert.equal((await raw('/api/interviews',a)).status,401);assert.equal((await raw('/api/interviews',other)).status,200);
});
test('slots helper module is served as JavaScript and no unlisted files are exposed',async t=>{
  const app=await createApp({demo:false,filename:':memory:'});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const slots=await fetch(base+'/slots.js');assert.equal(slots.status,200);assert.match(slots.headers.get('content-type'),/javascript/);assert.match(await slots.text(),/export function monthGrid/);
  for(const path of ['/slots.test.mjs','/public/slots.js','/tests/slots.test.mjs'])assert.equal((await fetch(base+path)).status,404);
});
test('assets: ETag/304 revalidation without a session, security headers kept, API stays no-store',async t=>{
  const app=await createApp({demo:true,filename:':memory:'});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const first=await fetch(base+'/icon.svg',{headers:{Cookie:'orbit_session=garbage'}});assert.equal(first.status,200);
  const etag=first.headers.get('etag');assert.match(etag,/^"[\w-]+"$/);assert.equal(first.headers.get('cache-control'),'no-cache');assert.match(await first.text(),/<svg/);
  const calls=[];const su=app.store.sessionUser;app.store.sessionUser=(...a)=>{calls.push(a[0]);return su(...a);};
  const hit=await fetch(base+'/icon.svg',{headers:{'If-None-Match':etag}});assert.equal(hit.status,304);assert.equal(await hit.text(),'');
  assert.match(hit.headers.get('content-security-policy'),/default-src 'self'/);assert.equal(hit.headers.get('x-frame-options'),'DENY');assert.equal(hit.headers.get('etag'),etag);
  assert.equal((await fetch(base+'/icon.svg',{headers:{'If-None-Match':'"other"'}})).status,200);
  const head=await fetch(base+'/styles.css',{method:'HEAD'});assert.equal(head.status,200);assert.ok(head.headers.get('etag'));
  assert.deepEqual(calls,[]);await fetch(base+"/api/me");assert.equal(calls.length,1);app.store.sessionUser=su;
  assert.equal((await fetch(base+'/api/me')).headers.get('cache-control'),'no-store');
});
test('/api/bootstrap: me shape plus own interviews, admin payload only for admins',async t=>{
  const origin='http://localhost:4317';const app=await createApp({demo:true,filename:':memory:',origin});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const get=async(path,cookie)=>(await fetch(base+path,{headers:cookie?{Cookie:cookie}:{}})).json();
  async function login(persona){const r=await fetch(base+'/api/demo-login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({persona})});return r.headers.get('set-cookie').split(';')[0];}
  const out=await get('/api/bootstrap');assert.deepEqual(out,await get('/api/me'));assert.equal(out.user,null);assert.ok(!('interviews' in out));
  const cand=await login('candidate'),cb=await get('/api/bootstrap',cand),me=await get('/api/me',cand);
  assert.deepEqual({...cb,interviews:undefined},{...me,interviews:undefined});assert.equal(cb.user.id,me.user.id);assert.equal(cb.capacity,me.capacity);
  assert.deepEqual(cb.interviews,(await get('/api/interviews',cand)).interviews);
  assert.ok(cb.interviews.length>0&&cb.interviews.every(i=>i.user_id===cb.user.id));assert.ok(!('admin' in cb));
  const ad=await login('admin'),ab=await get('/api/bootstrap',ad);
  assert.deepEqual(ab.admin,await get('/api/admin',ad));assert.deepEqual(ab.interviews,(await get('/api/interviews',ad)).interviews);assert.ok(ab.interviews.length>cb.interviews.length);
  const pb=await get('/api/bootstrap',await login('pending'));assert.equal(pb.user.status,'pending');assert.equal(pb.capacity,null);assert.ok(!('interviews' in pb)&&!('admin' in pb));
});
test('adminWhatsapp is normalised and only given to approved users; /notify.js is served',async t=>{
  const origin='http://localhost:4317';
  async function boot(adminWhatsapp){
    const app=await createApp({demo:true,filename:':memory:',origin,adminWhatsapp});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
    const base=`http://127.0.0.1:${app.server.address().port}`;
    t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
    const get=async(path,cookie)=>(await fetch(base+path,{headers:cookie?{Cookie:cookie}:{}})).json();
    const login=async persona=>{const r=await fetch(base+'/api/demo-login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({persona})});return r.headers.get('set-cookie').split(';')[0];};
    return {base,get,login};
  }
  for(const [input,expected] of [['9876543210','919876543210'],['+91 98765 43210','919876543210'],['919876543210','919876543210'],['abc',null],['123',null],['',null],[undefined,null]]){
    const {get,login}=await boot(input);
    const cand=await login('candidate'),pending=await login('pending');
    assert.equal((await get('/api/me',cand)).adminWhatsapp,expected,`me ${input}`);
    assert.equal((await get('/api/bootstrap',cand)).adminWhatsapp,expected,`bootstrap ${input}`);
    assert.equal((await get('/api/me')).adminWhatsapp,null);
    assert.equal((await get('/api/me',pending)).adminWhatsapp,null);
    assert.equal((await get('/api/bootstrap',pending)).adminWhatsapp,null);
  }
  const {base}=await boot('9876543210');
  const r=await fetch(base+'/notify.js');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/text\/javascript/);assert.ok(r.headers.get('etag'));assert.match(await r.text(),/bookingMessage/);
});
