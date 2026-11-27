import http from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { createStore, AppError, fail } from './lib/store.mjs';
import { createSupabaseAuth } from './lib/supabase-auth.mjs';
import { interviewsCsv, exportJson } from './lib/export.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const hash=s=>createHash('sha256').update(s).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const cookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=')).filter(x=>x.length===2));

export async function createApp(options={}) {
  const demo=options.demo??process.argv.includes('--demo');
  const origin=options.origin||process.env.APP_ORIGIN||'http://localhost:4317';
  const production=process.env.NODE_ENV==='production';
  fail(demo && production,'Demo mode is forbidden in production.');
  fail(production && !origin.startsWith('https://'),'Production requires an HTTPS APP_ORIGIN.');
  const dir=process.env.DATA_DIR||resolve(root,'data');
  const databaseUrl=demo?'':(process.env.DATABASE_URL||'');
  fail(production && !options.filename && !databaseUrl,'Production requires DATABASE_URL (a PostgreSQL connection string).');
  if(!options.filename && !databaseUrl) mkdirSync(dir,{recursive:true});
  const store=await createStore(options.filename||databaseUrl||resolve(dir,demo?'demo-pg':'orbit-pg'));
  const oauthStates=new Map(), rates=new Map();
  const adminEmails=(process.env.ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  const waDigits=String(('adminWhatsapp' in options?options.adminWhatsapp:process.env.ADMIN_WHATSAPP)||'').replace(/\D/g,'');
  const adminWhatsapp=(n=>n.length>=10&&n.length<=15?n:null)(waDigits.length===10?'91'+waDigits:waDigits);
  const authProvider=options.authProvider||process.env.AUTH_PROVIDER||'google';
  fail(!['google','supabase'].includes(authProvider),'Unknown AUTH_PROVIDER.');
  const supabase=authProvider==='supabase'?createSupabaseAuth({url:options.supabaseUrl||process.env.SUPABASE_URL,key:options.supabaseKey||process.env.SUPABASE_PUBLISHABLE_KEY,request:options.authFetch}):null;
  const configured=Boolean(adminEmails.length&&(supabase||(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET)));
  const secure=new URL(origin).protocol==='https:'?'; Secure':'';
  function cookie(name,value,maxAge) {return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;}
  async function session(res,u) {
    const t=token(); await store.run('DELETE FROM sessions WHERE expires<?',Date.now());
    await store.run('INSERT INTO sessions VALUES(?,?,?,?)',hash(t),u.id,token(),Date.now()+86400000);
    res.setHeader('Set-Cookie',cookie('orbit_session',t,86400));
  }
  const demoUsers={};
  if(demo) {
    for(const [key,name,email] of [['admin','Alex Morgan','admin@orbit.example'],['candidate','Riya Sharma','riya@orbit.example'],['other','Arjun Patel','arjun@orbit.example'],['pending','Meera Kapoor','meera@orbit.example']]) {
      const u=await store.login({sub:`demo-${key}`,email,name},key==='admin'?[email]:[]);
      if(key!=='pending' && u.status==='pending')await store.run("UPDATE users SET status='approved' WHERE id=?",u.id);
      demoUsers[key]=u.id;
    }
    if(!(await store.one('SELECT id FROM interviews LIMIT 1'))) {
      const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
      for(const [company,round,time,uid] of [['Linear','Product & technical','10:00',demoUsers.candidate],['Razorpay','Technical round 2','14:00',demoUsers.candidate],['Notion','Culture & collaboration','11:30',demoUsers.other]]) {
        const start=Date.parse(`${day}T${time}:00+05:30`);
        await store.save(await store.user(demoUsers.admin),{company,round,start,end:start+3600000,user_id:uid,status:'scheduled',notes:'Demo interview. Replace with your own schedule.'});
      }
    }
  }
  async function body(req) {let text='';for await(const chunk of req){text+=chunk;fail(text.length>16384,'Request is too large.',413);}try{return JSON.parse(text||'{}');}catch{throw new AppError('Invalid JSON.');}}
  const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
  const redirect=(res,url)=>{res.writeHead(302,{Location:url});res.end();};
  const assets={'/':['public/index.html','text/html'],'/app.js':['public/app.js','text/javascript'],'/slots.js':['public/slots.js','text/javascript'],'/notify.js':['public/notify.js','text/javascript'],'/styles.css':['public/styles.css','text/css'],'/icon.svg':['public/icon.svg','image/svg+xml'],'/manifest.webmanifest':['public/manifest.webmanifest','application/manifest+json']};
  const files=new Map(); // read once per process; the ETag lets browsers revalidate cheaply after a deploy
  const file=path=>{let f=files.get(path);if(!f){const body=readFileSync(resolve(root,assets[path][0]));f={body,etag:`"${createHash('sha256').update(body).digest('base64url')}"`};files.set(path,f);}return f;};
  const me=async(actor,sess)=>({user:actor,csrf:sess?.csrf,demo,googleReady:configured,capacity:actor?.status==='approved'?await store.capacity():null,adminWhatsapp:actor?.status==='approved'?adminWhatsapp:null});
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Cache-Control','no-store');
    if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
    try {
      const url=new URL(req.url,origin), path=url.pathname, method=req.method;
      const c=cookies(req), key=hash(c.orbit_session||'');
      const asset=['GET','HEAD'].includes(method)?assets[path]:undefined;
      if(asset) {
        const f=file(path);res.setHeader('Cache-Control','no-cache');res.setHeader('ETag',f.etag);
        if((req.headers['if-none-match']||'').split(',').some(x=>x.trim().replace(/^W\//,'')===f.etag)){res.writeHead(304);return res.end();}
        res.writeHead(200,{'Content-Type':`${asset[1]}; charset=utf-8`,'Content-Length':f.body.length});return res.end(method==='HEAD'?undefined:f.body);
      }
      const {sess,user:actor}=await store.sessionUser(key,Date.now());
      if(path.startsWith('/api')||path.startsWith('/auth')) {
        const ip=req.socket.remoteAddress, now=Date.now();
        if(rates.size>10000)for(const [k,v] of rates)if(now-v.at>60000)rates.delete(k);
        let rate=rates.get(ip);if(!rate||now-rate.at>60000){rate={at:now,count:0};rates.set(ip,rate);}fail(++rate.count>300,'Too many requests. Try again in a minute.',429);
      }
      if(!['GET','HEAD'].includes(method)) {
        fail(req.headers.origin!==origin,'Request origin rejected.',403);
        if(path!=='/api/demo-login') fail(!sess||req.headers['x-csrf-token']!==sess.csrf,'Session expired. Refresh and sign in again.',403);
        fail(!(req.headers['content-type']||'').startsWith('application/json'),'JSON request required.',415);
      }
      if(path==='/api/me'&&method==='GET')return json(res,200,await me(actor,sess));
      if(path==='/api/bootstrap'&&method==='GET') {
        const info=await me(actor,sess);if(actor?.status!=='approved')return json(res,200,info);
        const [interviews,adminData]=await Promise.all([store.list(actor),actor.role==='admin'?store.adminData(actor):undefined]);
        return json(res,200,{...info,interviews,...(adminData?{admin:adminData}:{})});
      }
      if(path==='/api/demo-login'&&method==='POST') {
        fail(!demo||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress),'Not found.',404);
        const input=await body(req),id=demoUsers[input.persona];fail(!id,'Unknown demo account.');
        if(sess)await store.run('DELETE FROM sessions WHERE token=?',key);
        await session(res,await store.user(id));return json(res,200,{ok:true});
      }
      if(path==='/api/logout'&&method==='POST'){await store.run('DELETE FROM sessions WHERE token=?',key);res.setHeader('Set-Cookie',cookie('orbit_session','',0));return json(res,200,{ok:true});}
      if(path==='/auth/google'&&method==='GET') {
        fail(!configured,'Google sign-in needs server configuration.',503);
        const state=token(),bind=token(),verifier=token();
        for(const [s,v] of oauthStates)if(v.expires<Date.now())oauthStates.delete(s);
        fail(oauthStates.size>1000,'Please try signing in shortly.',429);
        oauthStates.set(state,{bind:hash(bind),verifier,expires:Date.now()+600000});
        res.setHeader('Set-Cookie',cookie('orbit_oauth',bind,600));
        if(supabase)return redirect(res,supabase.authorize(`${origin}/auth/supabase/callback?state=${state}`,verifier));
        const params=new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID,redirect_uri:`${origin}/auth/google/callback`,response_type:'code',scope:'openid email profile',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
        return redirect(res,`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
      }
      if(path==='/auth/google/callback'&&method==='GET') {
        fail(Boolean(supabase),'Please restart sign-in.',400);
        const state=url.searchParams.get('state'),record=oauthStates.get(state);oauthStates.delete(state);
        fail(!record||record.expires<Date.now()||record.bind!==hash(c.orbit_oauth||''),'Sign-in expired. Please try again.');
        fail(!url.searchParams.get('code'),'Google sign-in was cancelled.');
        const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:url.searchParams.get('code'),client_id:process.env.GOOGLE_CLIENT_ID,client_secret:process.env.GOOGLE_CLIENT_SECRET,redirect_uri:`${origin}/auth/google/callback`,grant_type:'authorization_code',code_verifier:record.verifier}),signal:AbortSignal.timeout(15000)});
        fail(!response.ok,'Google sign-in could not be completed.',502);const data=await response.json();fail(!data.access_token,'Google sign-in could not be completed.',502);
        const profileRes=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${data.access_token}`},signal:AbortSignal.timeout(15000)});
        fail(!profileRes.ok,'Google profile could not be verified.',502);const profile=await profileRes.json();fail(profile.email_verified!==true||!profile.sub||!profile.email,'A verified Google email is required.',403);
        const u=await store.login(profile,adminEmails);fail(['blocked','rejected','removed'].includes(u.status),'Your account is unavailable. Please contact the admin.',403);
        if(sess)await store.run('DELETE FROM sessions WHERE token=?',key);await session(res,u);return redirect(res,'/');
      }
      if(path==='/auth/supabase/callback'&&method==='GET') {
        fail(!supabase,'Supabase sign-in is not enabled.',404);
        const state=url.searchParams.get('state'),record=oauthStates.get(state);oauthStates.delete(state);
        fail(!record||record.expires<Date.now()||record.bind!==hash(c.orbit_oauth||''),'Sign-in expired. Please try again.');
        fail(!url.searchParams.get('code')||url.searchParams.has('error'),'Google sign-in was cancelled.');
        const profile=await supabase.exchange(url.searchParams.get('code'),record.verifier);
        const u=await store.login(profile,adminEmails);
        fail(['blocked','rejected','removed'].includes(u.status),'Your account is unavailable. Please contact the admin.',403);
        if(sess)await store.run('DELETE FROM sessions WHERE token=?',key);
        await session(res,u);
        res.appendHeader('Set-Cookie',cookie('orbit_oauth','',0));
        return redirect(res,'/');
      }
      if(path.startsWith('/api/')) {
        fail(!actor,'Please sign in.',401);store.approved(actor);
        if(path==='/api/interviews'&&method==='GET')return json(res,200,{interviews:await store.list(actor),capacity:await store.capacity()});
        if(path==='/api/availability'&&method==='GET')return json(res,200,{intervals:await store.availability(actor,Number(url.searchParams.get('start')),Number(url.searchParams.get('end'))),capacity:await store.capacity()});
        if(path==='/api/interviews'&&method==='POST')return json(res,201,await store.save(actor,await body(req)));
        const match=path.match(/^\/api\/interviews\/([\w-]+)(\/restore)?$/);
        if(match){if(method==='PUT'&&!match[2])return json(res,200,await store.save(actor,await body(req),match[1]));if(method==='DELETE'&&!match[2]){const input=await body(req);await store.remove(actor,match[1],input.revision);return json(res,200,{ok:true});}if(method==='POST'&&match[2]){await store.restore(actor,match[1]);return json(res,200,{ok:true});}}
        if(path==='/api/me/profile'&&method==='PUT')return json(res,200,{user:await store.updateProfile(actor,(await body(req)).name)});
        if(path==='/api/me/summary'&&method==='GET')return json(res,200,await store.accountSummary(actor));
        if(path==='/api/me/export'&&method==='GET'){
          const data=await store.exportData(actor),csv=url.searchParams.get('format')!=='json',stamp=new Date().toISOString().slice(0,10);
          res.writeHead(200,{'Content-Type':csv?'text/csv; charset=utf-8':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="orbit-my-data-${stamp}.${csv?'csv':'json'}"`});
          return res.end(csv?interviewsCsv(data.interviews):exportJson(data));
        }
        if(path==='/api/me/sessions/revoke'&&method==='POST'){await store.revokeAllSessions(actor);res.setHeader('Set-Cookie',cookie('orbit_session','',0));return json(res,200,{ok:true});}
        if(path==='/api/admin'&&method==='GET')return json(res,200,await store.adminData(actor));
        if(path==='/api/admin/capacity'&&method==='PUT')return json(res,200,await store.changeCapacity(actor,(await body(req)).capacity));
        const um=path.match(/^\/api\/admin\/users\/([\w-]+)$/);if(um&&method==='PUT')return json(res,200,await store.changeUser(actor,um[1],await body(req)));
        throw new AppError('Not found.',404);
      }
      throw new AppError('Not found.',404);
    }catch(e){const status=e.status||500;if(status===500)console.error('Request failed:',e.name);if(req.url.startsWith('/auth/'))return redirect(res,`/?authError=${encodeURIComponent(e.status?e.message:'Sign-in is temporarily unavailable. Please try again.')}`);json(res,status,{error:e.status?e.message:'Something went wrong. Please try again.'});}
  });
  return {server,store,demoUsers};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const app=await createApp();const demo=process.argv.includes('--demo');
  const host=demo?'127.0.0.1':(process.env.HOST||'127.0.0.1');
  app.server.listen(Number(process.env.PORT||4317),host,()=>console.log(`Orbit ${demo?'LOCAL DEMO':'server'}: ${process.env.APP_ORIGIN||'http://localhost:4317'}`));
}
