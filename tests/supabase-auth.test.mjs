import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from '../server.mjs';
import { createSupabaseAuth } from '../lib/supabase-auth.mjs';

const config={url:'https://project.supabase.co',key:'sb_publishable_test'};
const googleUser={id:'supabase-user',email_confirmed_at:'2026-01-01',
  user_metadata:{role:'admin',status:'approved'},
  identities:[{provider:'google',provider_id:'google-stable-id',identity_data:{email:'candidate@example.com',email_verified:true,name:'Candidate'}}]};

test('Supabase PKCE validates through user endpoint and ignores user-editable roles',async()=>{
  const calls=[];
  const auth=createSupabaseAuth({...config,request:async(url,opts)=>{
    calls.push({url,opts});
    return Response.json(url.includes('/token?')?{access_token:'private-token'}:googleUser);
  }});
  const url=new URL(auth.authorize('http://localhost:4317/auth/supabase/callback?state=abc','verifier'));
  assert.equal(url.searchParams.get('code_challenge'),createHash('sha256').update('verifier').digest('base64url'));
  assert.equal(url.searchParams.get('provider'),'google');
  const profile=await auth.exchange('code','verifier');
  assert.deepEqual(profile,{sub:'google-stable-id',email:'candidate@example.com',name:'Candidate'});
  assert.equal(calls[1].opts.headers.Authorization,'Bearer private-token');
  assert.deepEqual(JSON.parse(calls[0].opts.body),{auth_code:'code',code_verifier:'verifier'});
});

test('Supabase rejects unverified identities, upstream failures and secret keys',async()=>{
  assert.throws(()=>createSupabaseAuth({...config,key:'sb_secret_forbidden'}),/publishable/);
  assert.throws(()=>createSupabaseAuth({...config,url:'http://project.supabase.co'}),/HTTPS/);
  for(const user of [{...googleUser,identities:[]},{...googleUser,email_confirmed_at:null},{...googleUser,is_anonymous:true}]) {
    const auth=createSupabaseAuth({...config,request:async url=>Response.json(url.includes('/token?')?{access_token:'token'}:user)});
    await assert.rejects(auth.exchange('code','verifier'),/verified Google identity/);
  }
  const auth=createSupabaseAuth({...config,request:async()=>new Response('private upstream details',{status:500})});
  await assert.rejects(auth.exchange('code','verifier'),/could not be verified/);
});

test('Supabase callback binds browser, prevents replay, preserves existing ownership and protects APIs',async t=>{
  const oldEmails=process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS='admin@example.com';
  let calls=0;
  const app=await createApp({demo:false,filename:':memory:',authProvider:'supabase',supabaseUrl:config.url,supabaseKey:config.key,
    authFetch:async url=>{calls++;return Response.json(url.includes('/token?')?{access_token:'private-token'}:googleUser);}});
  if(oldEmails===undefined)delete process.env.ADMIN_EMAILS;else process.env.ADMIN_EMAILS=oldEmails;
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>app.server.close(r));await app.store.close();});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  const existing=await app.store.login({sub:'google-stable-id',email:'candidate@example.com',name:'Candidate'});
  async function begin(){
    const r=await fetch(base+'/auth/google',{redirect:'manual'});
    assert.equal(r.status,302);
    const target=new URL(r.headers.get('location'));
    assert.equal(target.origin,config.url);
    const callback=new URL(target.searchParams.get('redirect_to'));
    return {path:callback.pathname+callback.search+'&code=example-code',cookie:r.headers.get('set-cookie').split(';')[0]};
  }
  const bad=await begin();
  const rejected=await fetch(base+bad.path,{redirect:'manual'});
  assert.match(rejected.headers.get('location'),/authError/);assert.equal(calls,0);
  const good=await begin();
  const signed=await fetch(base+good.path,{headers:{Cookie:good.cookie},redirect:'manual'});
  assert.equal(signed.headers.get('location'),'/');
  const cookie=signed.headers.getSetCookie().find(x=>x.startsWith('orbit_session=')).split(';')[0];
  const me=await (await fetch(base+'/api/me',{headers:{Cookie:cookie}})).json();
  assert.equal(me.user.id,existing.id);assert.equal(me.user.role,'candidate');assert.equal(me.user.status,'pending');
  assert.equal((await fetch(base+'/api/interviews',{headers:{Cookie:cookie}})).status,403);
  const admin=await app.store.login({sub:'admin-google',email:'admin@example.com'},['admin@example.com']);
  await app.store.changeUser(admin,existing.id,{status:'approved'});
  assert.equal((await fetch(base+'/api/interviews',{headers:{Cookie:cookie}})).status,200);
  assert.equal((await fetch(base+'/api/admin',{headers:{Cookie:cookie}})).status,403);
  const replay=await fetch(base+good.path,{headers:{Cookie:good.cookie},redirect:'manual'});
  assert.match(replay.headers.get('location'),/authError/);assert.equal(calls,2);
  await app.store.changeUser(admin,existing.id,{status:'blocked'});
  assert.equal((await fetch(base+'/api/interviews',{headers:{Cookie:cookie}})).status,401);
});
