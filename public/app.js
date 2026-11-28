import { daySlots, dayStart, monthGrid, withoutOwn, freeRun, durationOptions, durationLabel } from './slots.js';
import { bookingMessage, waLink } from './notify.js';
const $=s=>document.querySelector(s);
// Lock the page behind any open modal dialog (counter keeps a confirm over the glass window locked).
let lockDepth=0,lockY=0;
const lockScroll=()=>{if(lockDepth++)return;lockY=window.scrollY;const b=document.body.style;b.position='fixed';b.top=`-${lockY}px`;b.left='0';b.right='0';b.width='100%';};
const unlockScroll=()=>{if(!lockDepth||--lockDepth)return;const b=document.body.style;b.position='';b.top='';b.left='';b.right='';b.width='';window.scrollTo(0,lockY);};
const nativeShowModal=HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal=function(){if(!this.open){lockScroll();this.addEventListener('close',unlockScroll,{once:true});}nativeShowModal.call(this);};
// Dialog content scrolls inside .dlg-scroll so the glass rim stays on the dialog edge.
const wrapScroll=d=>{if(d.firstElementChild?.classList.contains('dlg-scroll'))return;const w=document.createElement('div');w.className='dlg-scroll';w.append(...d.childNodes);d.append(w);};
for(const id of ['#editor','#confirm-dialog']){const d=document.querySelector(id),show=d.showModal.bind(d);d.showModal=()=>{wrapScroll(d);show();};}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={grid:'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z',calendar:'M4 5h16v16H4z M8 3v4 M16 3v4 M4 11h16',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3a4 4 0 0 1 0 8',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',arrow:'M5 12h14 M13 6l6 6-6 6',plus:'M12 5v14 M5 12h14',chevron:'M9 5l7 7-7 7',check:'M5 12l4 4L19 6',close:'M6 6l12 12 M6 18L18 6',logout:'M9 5H4v14h5 M9 12h12 M17 8l4 4-4 4',edit:'M15 5l4 4 M4 20l4-1L20 7a2 2 0 0 0-4-4L4 15z',trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',spark:'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',shield:'M12 3l8 4v6c0 5-8 9-8 9S4 18 4 13V7z M8 12l3 3 5-5'};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.spark}"/></svg>`;
const dateKey=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
const today=()=>dateKey(Date.now());
const dateLabel=(d,opts={month:'long',day:'numeric'})=>new Intl.DateTimeFormat('en-IN',{...opts,timeZone:'Asia/Kolkata'}).format(new Date(typeof d==='string'?`${d}T12:00:00+05:30`:d));
const time=t=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(t));
const inputTime=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t));
const addDays=(d,n)=>dateKey(Date.parse(`${d}T12:00:00+05:30`)+n*86400000);
const initials=n=>String(n).split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase();
let state={user:null,csrf:null,demo:false,googleReady:false,capacity:1,interviews:[],admin:null,view:'overview',date:today(),availability:[],search:'',filter:'all',loaded:false};
let toastTimer,availabilityVersion=0;
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
async function api(path,method='GET',data){const r=await fetch(path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json','X-CSRF-Token':state.csrf||''},body:data===undefined?undefined:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw Error(result.error||'Request failed.');return result;}
const isAdmin=()=>state.user?.role==='admin';
const brand=()=>`<a class="brand" href="/" aria-label="Orbit home"><img src="/icon.svg" width="36" height="36" alt=""><span>orbit<span class="brand-dot">.</span></span></a>`;
const privacyLinks=()=>`<span class="privacy-links"><a href="#privacy" data-action="privacy">Privacy Policy</a><a href="mailto:thammisetti.chandu123@gmail.com?subject=Orbit%20account%20and%20data%20deletion%20request">Request data deletion</a></span>`;
async function showAccount(){
 const dialog=$('#confirm-dialog');let a;try{a=await api('/api/me/summary');}catch(e){return toast(e.message);}
 const since=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'long',year:'numeric'}).format(new Date(a.created));
 dialog.innerHTML=`<div class="dialog-heading"><h2 id="confirm-title">My account</h2><button type="button" class="icon-button" data-action="close-dialog" aria-label="Close my account">${icon('close')}</button></div><div class="account-body"><div class="account-name"><div><strong>${escape(a.name)}</strong><small>${escape(a.email)}</small></div><button type="button" class="secondary" data-action="edit-name">${icon('edit')}<span>Edit name</span></button></div><div class="account-badges"><span class="badge">${a.role==='admin'?'Administrator':'Candidate'}</span><span class="badge subtle">${escape(a.status)}</span><span class="badge subtle">Member since ${escape(since)}</span></div><div class="account-stats"><article><strong>${a.upcoming}</strong><span>Upcoming</span></article><article><strong>${a.completed}</strong><span>Completed</span></article><article><strong>${a.cancelled}</strong><span>Cancelled</span></article></div><h3>Download my data</h3><p class="muted">Your account details and your own interviews. Times are in IST.</p><div class="account-actions"><a class="secondary link-button" href="/api/me/export?format=csv" download>Download CSV</a><a class="secondary link-button" href="/api/me/export?format=json" download>Download JSON</a></div><h3>Security</h3><p class="muted">Sign out of every browser and phone where you are signed in, including this one.</p><button type="button" class="secondary danger" data-action="revoke-sessions">${icon('logout')}<span>Sign out on all devices</span></button></div>`;
 if(!dialog.open)dialog.showModal();
}
// ---- Glass window: one window, a stack of panels (cal, slots, form, details) shown on two alternating faces ----
// Panel i is rendered on face i%2 and the window rotates 180deg per step, so any forward/back path flips smoothly.
const glass={month:'',date:'',intervals:[],capacity:1,status:'idle',error:'',version:0,stack:[],index:0,slot:0,minutes:30,maxFree:1,edit:null,draft:{},host:'window'};
const isMobile=()=>matchMedia('(max-width:720px)').matches;
const glassClose=()=>`<button type="button" class="glass-icon-btn" data-action="glass-close" aria-label="Close">${icon('close')}</button>`;
const glassBackBtn=label=>`<button type="button" class="glass-change" data-action="glass-pop">${icon('arrow','flip-x')} ${label}</button>`;
const glassIntervals=()=>glass.edit?withoutOwn(glass.intervals,glass.edit.start,glass.edit.end):glass.intervals;
const glassFace=index=>$(`#glass-face-${index%2}`);
const glassRoot=()=>glass.host==='panel'?$('#slot-face-back'):$('#slot-window');
const glassWhen=()=>`${dateLabel(glass.slot,{weekday:'short',day:'numeric',month:'short'})} · ${time(glass.slot)} – ${time(glass.slot+glass.minutes*60000)}`;
function glassCal(){
 const [y,m]=glass.month.split('-').map(Number),now=today(),atFirstMonth=glass.month<=now.slice(0,7);
 const title=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,1)));
 const cells=monthGrid(y,m).flat().map(d=>{if(!d)return '<span></span>';const past=d<now;return `<button type="button" class="glass-day${d===now?' today':''}${d===glass.date?' selected':''}" ${past?'disabled':''} data-action="glass-date" data-day="${d}" aria-label="${escape(dateLabel(d,{weekday:'long',day:'numeric',month:'long'}))}">${Number(d.slice(8))}</button>`;}).join('');
 const head=glass.index>0?`<div class="glass-head">${glassBackBtn('Back')}${glassClose()}</div><h2 class="glass-title" id="glass-title-cal" tabindex="-1">Pick a new date</h2>`:`<div class="glass-head"><h2 id="glass-title-cal" tabindex="-1">Check slots</h2>${glassClose()}</div>`;
 return `${head}<div class="glass-month"><button type="button" class="glass-icon-btn" data-action="glass-month" data-delta="-1" ${atFirstMonth?'disabled':''} aria-label="Previous month">${icon('arrow','flip-x')}</button><strong aria-live="polite">${escape(title)}</strong><button type="button" class="glass-icon-btn" data-action="glass-month" data-delta="1" aria-label="Next month">${icon('arrow')}</button></div><div class="glass-weekdays" aria-hidden="true">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(w=>`<span>${w}</span>`).join('')}</div><div class="glass-days">${cells}</div><p class="glass-hint">Pick a date to see its slots · times in IST</p>`;
}
function glassSlots(){
 const label={available:'Available',booked:'Booked',past:'Past'};
 let body='';
 if(glass.status==='loading')body='<p class="glass-state">Checking availability…</p>';
 else if(glass.status==='error')body=`<div class="glass-state"><p>${escape(glass.error||'Could not load slots.')}</p><button type="button" class="glass-retry" data-action="glass-retry">Try again</button></div>`;
 else if(glass.status==='ready')body=`<div class="glass-slots">${daySlots(glass.date,glassIntervals(),glass.capacity,Date.now()).map(s=>s.state==='available'?`<button type="button" class="glass-slot available" data-action="glass-slot" data-start="${s.start}" aria-label="${time(s.start)} available, tap to book"><span>${time(s.start)}</span><small>Available</small></button>`:`<button type="button" class="glass-slot ${s.state}" disabled aria-label="${time(s.start)} ${s.state}"><span>${time(s.start)}</span><small>${label[s.state]}</small></button>`).join('')}</div>`;
 return `<div class="glass-head">${glassBackBtn('Change date')}${glassClose()}</div><h2 class="glass-title" id="glass-title-slots" tabindex="-1">${glass.date?escape(dateLabel(glass.date,{weekday:'long',day:'numeric',month:'long'})):''}</h2><div class="glass-legend"><span class="available"><i></i>Available</span><span class="booked"><i></i>Booked</span><span class="past"><i></i>Past</span></div>${body}`;
}
const glassChips=()=>durationOptions(glass.edit?glass.edit.minutes:0).map(n=>`<button type="button" class="glass-chip${n===glass.minutes?' on':''}" data-action="glass-duration" data-minutes="${n}" ${Math.ceil(n/30)>glass.maxFree?'disabled':''} aria-pressed="${n===glass.minutes}">${durationLabel(n)}</button>`).join('');
const glassWho=selected=>isAdmin()?`<label>Candidate<select name="user_id" required>${state.admin.users.filter(u=>u.status==='approved').map(u=>`<option value="${u.id}" ${selected===u.id?'selected':''}>${escape(u.name)}</option>`).join('')}</select></label>`:'';
const glassRounds='<datalist id="glass-rounds"><option value="HR screening"><option value="Technical round 1"><option value="Technical round 2"><option value="Managerial round"><option value="Culture & collaboration"></datalist>';
function glassForm(host='window'){
 const head=host==='panel'?`<div class="glass-head"><button type="button" class="glass-change" data-action="flip-back">${icon('arrow','flip-x')} Slots</button></div>`:`<div class="glass-head">${glassBackBtn('Slots')}${glassClose()}</div>`;
 return `${head}<h2 class="glass-title" id="glass-title-form" tabindex="-1">New interview</h2><p class="glass-when" id="glass-when">${escape(glassWhen())}</p><form id="glass-booking" class="glass-form" data-mode="new" data-start="${glass.slot}" data-minutes="${glass.minutes}"><div class="glass-fields">${glassWho(state.user.id)}<label>Company<input name="company" placeholder="e.g. Linear" maxlength="120" required autocomplete="off"></label><label>Interview round<input name="round" placeholder="e.g. Technical round 1" maxlength="80" required list="glass-rounds" autocomplete="off">${glassRounds}</label><div class="glass-duration"><span>Duration</span><div class="glass-chips">${glassChips()}</div></div><label>Notes<textarea name="notes" rows="2" maxlength="2000" placeholder="Optional"></textarea></label></div><p class="glass-error" id="glass-error" role="alert"></p><button type="submit" class="primary glass-submit">Add interview ${icon('arrow')}</button></form>`;
}
function glassDetails(){
 const e=glass.edit,d=glass.draft,rescheduled=glass.slot!==e.start;
 const statuses=[['scheduled','Scheduled'],['completed','Completed'],['cancelled','Cancelled']].map(([v,l])=>`<button type="button" class="glass-chip${d.status===v?' on':''}" data-action="glass-status" data-status="${v}" aria-pressed="${d.status===v}">${l}</button>`).join('');
 return `<div class="glass-head"><h2 id="glass-title-details" tabindex="-1">Interview details</h2>${glassClose()}</div><div class="glass-when-row"><p class="glass-when" id="glass-when">${escape(glassWhen())}</p><button type="button" class="glass-link" data-action="glass-change-time">${icon('calendar')} Change time</button></div><form id="glass-booking" class="glass-form" data-mode="edit" data-id="${e.id}" data-start="${glass.slot}" data-minutes="${glass.minutes}"><div class="glass-fields">${glassWho(d.user_id)}<label>Company<input name="company" maxlength="120" required autocomplete="off" value="${escape(d.company)}"></label><label>Interview round<input name="round" maxlength="80" required list="glass-rounds" autocomplete="off" value="${escape(d.round)}">${glassRounds}</label>${rescheduled?`<div class="glass-duration"><span>Duration</span><div class="glass-chips">${glassChips()}</div></div>`:''}<div class="glass-duration"><span>Status</span><div class="glass-chips" id="glass-statuses">${statuses}</div></div><label>Notes<textarea name="notes" rows="2" maxlength="2000" placeholder="Optional">${escape(d.notes)}</textarea></label></div><p class="glass-error" id="glass-error" role="alert"></p><div class="glass-actions"><button type="button" class="glass-remove" data-action="glass-remove">${icon('trash')} Remove</button><button type="submit" class="primary glass-submit">Save changes ${icon('arrow')}</button></div></form>`;
}
const glassPanels={cal:glassCal,slots:glassSlots,form:glassForm,details:glassDetails,done:()=>bookedHtml(glass.done)};
function glassCaptureDraft(){
 const f=$('#glass-booking');if(!f||f.dataset.mode!=='edit')return;
 const data=Object.fromEntries(new FormData(f));glass.draft={...glass.draft,company:data.company,round:data.round,notes:data.notes,user_id:data.user_id??glass.draft.user_id};
}
// Render the panel at `index` into its (currently hidden) face, then rotate to it.
function glassShow(index){
 const name=glass.stack[index],face=glassFace(index),other=glassFace(index+1);glass.index=index;
 face.innerHTML=glassPanels[name]();face.setAttribute('aria-labelledby',`glass-title-${name}`);
 face.removeAttribute('inert');face.removeAttribute('aria-hidden');other.setAttribute('inert','');other.setAttribute('aria-hidden','true');
 $('#glass-flip').style.setProperty('--step',String(index));
 setTimeout(()=>face.querySelector('h2')?.focus({preventScroll:true}),60);
}
const glassPush=name=>{glassCaptureDraft();glass.stack=[...glass.stack.slice(0,glass.index+1),name];glassShow(glass.index+1);};
const glassPop=()=>{glassCaptureDraft();glassShow(glass.index-1);};
function glassMount(){
 $('#slot-window').innerHTML='<div class="glass-scene"><div class="glass-flip" id="glass-flip"><section class="glass-face glass-front" id="glass-face-0"></section><section class="glass-face glass-back" id="glass-face-1" inert aria-hidden="true"></section></div></div>';
 $('#glass-flip').style.setProperty('--step','0');
 const name=glass.stack[0],face=glassFace(0);face.innerHTML=glassPanels[name]();face.setAttribute('aria-labelledby',`glass-title-${name}`);
 $('#slot-window').showModal();
}
function openGlass(day=''){
 const start=day&&day>=today()?day:'';
 Object.assign(glass,{host:'window',edit:null,draft:{},month:(start||today()).slice(0,7),date:'',status:'idle',error:'',stack:['cal'],index:0,version:glass.version+1});
 glassMount();if(start)glassPick(start);
}
function openGlassInterview(id){
 const old=state.interviews.find(x=>x.id===id);if(!old)return openEditor(id);
 const minutes=Math.round((old.end-old.start)/60000);
 Object.assign(glass,{host:'window',edit:{id:old.id,revision:old.revision,start:old.start,end:old.end,minutes},draft:{company:old.company,round:old.round,notes:old.notes||'',status:old.status,user_id:old.user_id},slot:old.start,minutes,maxFree:1,date:'',status:'idle',error:'',stack:['details'],index:0,version:glass.version+1});
 glassMount();
}
async function glassLoadDay(version){
 try{const start=dayStart(glass.date),result=await api(`/api/availability?start=${start}&end=${start+86400000}`);if(version!==glass.version)return;glass.intervals=result.intervals;glass.capacity=result.capacity;glass.status='ready';}
 catch(e){if(version!==glass.version)return;glass.status='error';glass.error=e.message;}
 if(glass.stack[glass.index]==='slots'){glassFace(glass.index).innerHTML=glassSlots();scrollFirstFree(glassFace(glass.index).querySelector('.glass-slots'),'.glass-slot.available');}
}
async function glassPick(day){const version=++glass.version;glass.date=day;glass.status='loading';glassPush('slots');await glassLoadDay(version);}
async function glassRetry(){const version=++glass.version;glass.status='loading';glassFace(glass.index).innerHTML=glassSlots();await glassLoadDay(version);}
function glassSelectSlot(start){
 const slots=daySlots(glass.date,glassIntervals(),glass.capacity,Date.now());
 glass.maxFree=Math.max(1,freeRun(slots,slots.findIndex(s=>s.start===start)));glass.slot=start;
 if(glass.edit){
  const fits=n=>Math.ceil(n/30)<=glass.maxFree,keep=glass.edit.minutes;
  glass.minutes=fits(keep)?keep:([...durationOptions(keep)].reverse().find(fits)||30);glassPush('details');
 }else{glass.minutes=30;glassPush('form');}
}
function glassChangeTime(){
 glassCaptureDraft();const base=glass.slot>Date.now()?glass.slot:Date.now();
 glass.month=dateKey(base).slice(0,7);glass.date=dateKey(glass.slot);glassPush('cal');
}
function glassSetMinutes(n){
 glass.minutes=n;const root=glassRoot(),f=root.querySelector('#glass-booking');f.dataset.minutes=String(n);
 root.querySelectorAll('#glass-booking .glass-chip[data-minutes]').forEach(c=>{const on=Number(c.dataset.minutes)===n;c.classList.toggle('on',on);c.setAttribute('aria-pressed',String(on));});
 root.querySelector('#glass-when').textContent=glassWhen();root.querySelector('#glass-error').textContent='';
}
function glassSetStatus(status){
 glass.draft.status=status;
 document.querySelectorAll('#glass-statuses .glass-chip').forEach(c=>{const on=c.dataset.status===status;c.classList.toggle('on',on);c.setAttribute('aria-pressed',String(on));});
}
async function glassRemove(){
 const e=glass.edit;
 if(!await ask({title:'Remove this interview?',message:'This removes the entry from Orbit. It does not cancel the interview with the company. Your admin can restore it if the slot is available.',label:'Remove entry'}))return;
 try{await api(`/api/interviews/${e.id}`,'DELETE',{revision:e.revision});$('#slot-window').close();await refresh();toast('Interview removed. Its slot is now available.');}
 catch(err){const el=$('#glass-error');if(el)el.textContent=err.message;else toast(err.message);}
}
document.addEventListener('click',e=>{if(e.target===$('#slot-window'))$('#slot-window').close();});
// Keep the window above the on-screen keyboard: pin it to the visible viewport while the keyboard is up.
function syncGlassViewport(){
 const vv=window.visualViewport,w=$('#slot-window');if(!vv||!w.open)return;
 const root=document.documentElement.style;root.setProperty('--vv-h',`${Math.round(vv.height)}px`);root.setProperty('--vv-top',`${Math.round(vv.offsetTop)}px`);
 w.classList.toggle('kbd',window.innerHeight-vv.height>120);
}
window.visualViewport?.addEventListener('resize',syncGlassViewport);window.visualViewport?.addEventListener('scroll',syncGlassViewport);
$('#slot-window').addEventListener('close',()=>$('#slot-window').classList.remove('kbd'));
document.addEventListener('focusin',e=>{if(e.target.closest?.('#slot-window .glass-fields'))setTimeout(()=>e.target.scrollIntoView({block:'nearest',behavior:'smooth'}),280);});
function showPrivacy(){
 const dialog=$('#confirm-dialog');
 dialog.innerHTML=`<div class="dialog-heading"><h2 id="confirm-title">Your data, explained</h2><button type="button" class="icon-button" data-action="close-privacy" aria-label="Close privacy policy">${icon('close')}</button></div><div class="privacy-policy"><p class="muted">Orbit Interviews · Privacy Policy · Updated 6 November 2026</p><h3>What Google shares</h3><p>We use your name, verified email address and a Google account identifier to create and recognise your account. Google may include a profile picture in its basic profile response; Orbit does not save that picture. We never receive your Google password and do not request access to Gmail messages, contacts or Drive files.</p><h3>What Orbit stores and why</h3><p>We store your account and approval status, interview details you enter, and settings needed to coordinate availability. Interview details include company, round, start and end times, status and optional notes. Login sessions keep you signed in, and an activity history records changes for administrative review and recovery.</p><h3>Who can see it</h3><p>You can see your own interviews. Workspace administrators can see and manage candidate accounts and interview entries. Other candidates see shared availability without your name, company or notes. Google handles sign-in under its own privacy policy.</p><h3>Storage and retention</h3><p>Orbit currently stores its records in the database on the computer running the app. Account and interview records do not have an automatic deletion date. Removing an interview moves it to recoverable storage; removing an account blocks access but retains account details and activity history. These actions are not permanent data erasure.</p><h3>Request account or data deletion</h3><p>Email the administrator from your registered email address to request permanent deletion and explain whether you want your account, interview records, or both removed. The administrator will review the request and clarify what can be removed from current records, activity history and any backups. Sending a request does not automatically delete data.</p><a class="primary" href="mailto:thammisetti.chandu123@gmail.com?subject=Orbit%20account%20and%20data%20deletion%20request">Email a deletion request</a><p class="contact-address">Administrator: thammisetti.chandu123@gmail.com</p><h3>Your choices</h3><p>You can stop using Orbit and remove its Google sign-in connection from your Google Account. Disconnecting Google does not automatically delete records already saved in Orbit. Contact the administrator for questions or corrections.</p><p><a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">Manage your Google connections</a> · <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a></p></div>`;
 dialog.showModal();
}
const orbitArt=()=>`<div class="orbit-art" aria-hidden="true"><div class="orbit-ring ring-one"></div><div class="orbit-ring ring-two"></div><div class="orbit-ring ring-three"></div><div class="orbit-core">${icon('spark')}</div><div class="satellite sat-one">${icon('calendar')}</div><div class="satellite sat-two">${icon('check')}</div><div class="orbit-dot"></div></div>`;
function login(){
 $('#app').innerHTML=`<div class="login-layout"><header>${brand()}<span class="mini-label">A little clarity. A big next step.</span></header><main id="main" class="login-main"><section class="login-story"><span class="eyebrow">Your next chapter starts here</span><h1>Big opportunities.<br>A clearer calendar.</h1><p>Keep every interview in orbit. One thoughtful space to organise your next move, together.</p><div class="login-art">${orbitArt()}<div class="floating-note">${icon('check')} Your next step, beautifully organised.</div></div><div class="login-points"><span>${icon('shield')} Private by design</span><span>${icon('clock')} Always in sync</span></div></section><section class="signin-panel"><span class="welcome-symbol">${icon('spark')}</span><h2>Welcome to Orbit</h2><p>Your interviews. Your momentum.<br>Let’s make room for what’s next.</p><a class="google-button ${state.googleReady?'':'unavailable'}" ${state.googleReady?'href="/auth/google"':'aria-disabled="true"'}><span class="google-g">G</span> Continue with Google ${icon('arrow')}</a>${!state.googleReady?'<p class="setup-note">Google sign-in is awaiting configuration.</p>':''}<div class="signin-privacy"><strong>Your Google account stays yours.</strong><p>We use your name and email to create your Orbit account. We never receive your Google password or request access to Gmail messages, contacts or Drive files.</p></div><div class="approval-note">${icon('shield')}<p>New here? Your admin will approve your account before you can add interviews.</p></div>${state.demo?`<div class="demo-box"><span class="badge">Local preview</span><p>Explore with sample accounts. No Google account or real candidate data is used.</p><button class="primary" data-action="demo" data-persona="candidate">Explore candidate view ${icon('arrow')}</button><div class="demo-links"><button data-action="demo" data-persona="admin">Admin view</button><button data-action="demo" data-persona="pending">Approval screen</button></div></div>`:''}${privacyLinks()}<small>Built for your next big opportunity.</small></section></main><footer>Less juggling. More possibility.<span>Orbit Interviews</span></footer></div>`;
 const err=new URLSearchParams(location.search).get('authError');if(err){toast(err);history.replaceState({},'','/');}
}
function pending(){ $('#app').innerHTML=`<div class="pending-page">${brand()}<main id="main"><div class="pending-illustration">${icon('clock')}</div><span class="badge">${state.user.status==='pending'?'One last step':'Account unavailable'}</span><h1>${state.user.status==='pending'?'You’re on the list.':'Let’s check with your admin.'}</h1><p>${state.user.status==='pending'?'Your sign-in is complete. Your admin will review your account before you can access the calendar.':'Your account is not currently approved. Please contact your admin for help.'}</p><div class="profile-chip"><span class="avatar">${initials(state.user.name)}</span><div><strong>${escape(state.user.name)}</strong><small>${escape(state.user.email)}</small></div></div><button class="primary" data-action="refresh">Check approval status ${icon('arrow')}</button><button class="text-button" data-action="logout">Sign out</button>${privacyLinks()}</main></div>`; }
function nav(){const entries=[['overview','grid','Overview'],['schedule','calendar',isAdmin()?'All interviews':'My interviews'],...(isAdmin()?[['people','users','Candidates'],['settings','shield','Admin controls']]:[])];return entries.map(([id,ic,label])=>`<button data-view="${id}" class="nav-item ${state.view===id?'active':''}">${icon(ic)}<span>${label}</span>${id==='people'&&state.admin?.users.some(u=>u.status==='pending')?'<i class="notification-dot"></i>':''}</button>`).join('');}
function shell(){
 $('#app').innerHTML=`<div class="app-shell"><aside class="sidebar">${brand()}<div class="workspace-label">${isAdmin()?'Admin workspace':'Your workspace'}</div><nav aria-label="Main navigation">${nav()}</nav><div class="sidebar-bottom"><div class="sidebar-note">${icon('spark')}<strong>Make your next move<br>a confident one.</strong><p>One interview at a time.</p></div><div class="profile"><button class="profile-open" data-action="account" aria-label="Open my account"><span class="avatar">${initials(state.user.name)}</span><div><strong>${escape(state.user.name)}</strong><small>${isAdmin()?'Administrator':'Candidate'}</small></div></button><button class="icon-button" data-action="logout" aria-label="Sign out">${icon('logout')}</button></div></div></aside><div class="workspace"><header class="topbar"><div class="mobile-brand">${brand()}</div><div class="breadcrumb">Workspace <span>/</span> ${isAdmin()?'Admin':'Candidate'}</div><div class="topbar-right"><span class="timezone">${icon('clock')} India Standard Time</span>${state.demo?'<button class="demo-switch" data-action="switch">Switch demo account</button>':''}<div class="profile-wrap"><button class="avatar mobile-profile" data-action="profile" aria-haspopup="menu" aria-expanded="false" aria-controls="profile-menu" aria-label="Open profile menu">${initials(state.user.name)}</button><div class="profile-menu" id="profile-menu" role="menu" popover="manual"><div class="profile-menu-head"><strong>${escape(state.user.name)}</strong><small>${escape(state.user.email)}</small><span class="profile-role">${isAdmin()?'Administrator':'Candidate'}</span></div><button class="profile-menu-item" role="menuitem" data-action="account">${icon('users')}<span>My account</span></button><button class="profile-menu-item" role="menuitem" data-action="logout">${icon('logout')}<span>Sign out</span></button></div></div></div></header>${state.demo?'<div class="demo-banner"><span></span> Local demo · Sample accounts and interviews</div>':''}<main id="main" class="main-content">${content()}</main><footer class="app-footer"><span>A little more organised. A little more ready.</span>${privacyLinks()}<span>All times in IST (UTC+5:30)</span></footer></div><nav class="bottom-nav" aria-label="Mobile navigation">${nav()}</nav></div>`;
 syncGlide(false);requestAnimationFrame(()=>syncGlide(false));
 if(['overview','schedule'].includes(state.view))loadAvailability();
}
function nextInterview(){return state.interviews.filter(x=>x.status==='scheduled'&&x.end>Date.now()).sort((a,b)=>a.start-b.start)[0];}
function content(){if(state.view==='people')return people();if(state.view==='settings')return settings();const next=nextInterview();const scheduled=state.interviews.filter(x=>x.status==='scheduled'&&x.end>Date.now());
 return `<div class="page-heading"><div><div class="eyebrow">${dateLabel(Date.now(),{weekday:'long',day:'numeric',month:'long'})}</div><h1>${state.view==='schedule'?(isAdmin()?'Every interview, in view.':'Your interview calendar.'):`${isAdmin()?'A clear view of what’s next.':`Hello, ${escape(state.user.name.split(' ')[0])}.`}`}</h1><p>${isAdmin()?'Keep your candidates moving, without the scheduling clashes.':'Your next chapter is taking shape. Let’s keep it organised.'}</p></div><div class="heading-actions"><button class="primary add-button" data-action="add">${icon('plus')} Add interview</button></div></div>${state.view==='overview'?`<section class="hero-panel"><div class="hero-copy"><span class="hero-kicker"><span class="live-dot"></span> ${next?'Your next opportunity':'Room for your next opportunity'}</span><h2>${next?escape(next.company):'Good things are ahead.'}</h2><p>${next?escape(next.round):'A clear calendar. A fresh start. Add your next interview when that call comes.'}</p>${next?`<div class="hero-meta"><span>${icon('calendar')} ${dateLabel(next.start)}</span><span>${icon('clock')} ${time(next.start)} – ${time(next.end)}</span></div><button class="hero-button" data-action="edit" data-id="${next.id}">View interview ${icon('arrow')}</button>`:`<button class="hero-button" data-action="add">Add your first interview ${icon('arrow')}</button>`}</div>${orbitArt()}</section><section class="stats" aria-label="Interview summary"><article><span class="stat-icon lavender">${icon('calendar')}</span><div><strong>${scheduled.length.toString().padStart(2,'0')}</strong><span>Upcoming interviews</span></div></article><article><span class="stat-icon peach">${icon('spark')}</span><div><strong>${new Set(scheduled.map(x=>x.company.toLowerCase())).size.toString().padStart(2,'0')}</strong><span>Companies in your orbit</span></div></article><article><span class="stat-icon mint">${icon(isAdmin()?'users':'check')}</span><div><strong>${(isAdmin()?state.admin?.users.filter(u=>u.status==='pending').length:state.interviews.filter(x=>x.status==='completed').length)||0}</strong><span>${isAdmin()?'Waiting for approval':'Interviews completed'}</span></div></article></section>`:''}<div class="calendar-layout"><section class="calendar-panel"><div class="section-heading"><div><h2>${isAdmin()?'Team schedule':'Your schedule'}</h2><p>A little space for every opportunity.</p></div><div class="date-picker">${dateButton({id:'calendar-date',target:'schedule',value:state.date,label:'Select schedule date'})}</div></div>${weekStrip()}<div class="schedule-toolbar"><span>${dateLabel(state.date,{weekday:'long',month:'short',day:'numeric'})}</span><span class="badge subtle">IST</span></div><div class="day-interviews">${dayInterviews()}</div><button class="add-inline" data-action="add">${icon('plus')} Add an interview to this day</button></section><aside class="availability-panel"><div class="flip-scene"><div class="flip-card" id="slot-flip"><section class="flip-face flip-front" id="slot-face-front"><div class="section-heading"><div><h2>Find your space</h2><p>${dateLabel(state.date,{day:'numeric',month:'short'})} · ${state.capacity} at a time</p></div>${icon('clock')}</div><div class="availability-legend"><span><i class="available"></i> Available</span><span><i class="booked"></i> Booked</span><span><i class="past"></i> Past</span></div><div id="slots" class="slots"><p class="muted">Checking availability…</p></div><div class="availability-note">${icon('shield')}<p>Other candidates’ details stay private. Slots show shared availability in 30-minute windows.</p></div></section><section class="flip-face flip-back" id="slot-face-back" inert aria-hidden="true"></section></div></div></aside></div>${state.view==='schedule'?historyPanel():''}${isAdmin()&&state.admin?.overCapacity?'<div class="warning">Existing interviews exceed your current capacity. Review overlapping entries; no interviews were automatically cancelled.</div>':''}`;
}
// ---- Find your space (laptop): the card flips to the same compact booking form as the mobile window ----
let flipSlotStart=0;
function flipOpen(start){
 const slots=daySlots(state.date,state.availability,state.capacity,Date.now()),i=slots.findIndex(s=>s.start===start);
 if(i<0||slots[i].state!=='available')return toast('That slot is no longer available.');
 Object.assign(glass,{host:'panel',edit:null,draft:{},slot:start,minutes:30,maxFree:Math.max(1,freeRun(slots,i))});flipSlotStart=start;
 const back=$('#slot-face-back'),front=$('#slot-face-front');
 back.innerHTML=glassForm('panel');back.setAttribute('aria-labelledby','glass-title-form');
 back.removeAttribute('inert');back.removeAttribute('aria-hidden');front.setAttribute('inert','');front.setAttribute('aria-hidden','true');
 $('#slot-flip').style.setProperty('--step','1');
 setTimeout(()=>back.querySelector('h2')?.focus({preventScroll:true}),60);
}
function flipBack(){
 const flip=$('#slot-flip');if(!flip||flip.style.getPropertyValue('--step')!=='1')return;
 const back=$('#slot-face-back'),front=$('#slot-face-front');
 front.removeAttribute('inert');front.removeAttribute('aria-hidden');back.setAttribute('inert','');back.setAttribute('aria-hidden','true');
 flip.style.setProperty('--step','0');
 setTimeout(()=>{if(flip.style.getPropertyValue('--step')==='0')back.innerHTML='';front.querySelector(`.slot[data-start="${flipSlotStart}"]`)?.focus({preventScroll:true});},650);
}
// ---- Booking success: animated tick + confetti burst, details, and a WhatsApp message to the admin ----
const WA_LOGO='<svg class="wa-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>';
function bookedHtml(d){
 const rows=[...(isAdmin()?[['Candidate',d.name]]:[]),['Company',d.company],['Round',d.round],['Date',dateLabel(d.start,{weekday:'short',day:'numeric',month:'short'})],['Time',`${time(d.start)} – ${time(d.end)} IST`],['Duration',durationLabel(d.minutes)]];
 const wa=isAdmin()?'':`<a class="wa-btn" href="${escape(waLink(state.adminWhatsapp,bookingMessage(d)))}" target="_blank" rel="noopener noreferrer">${WA_LOGO} Notify Chandu</a>`;
 return `<div class="booked-view" role="status"><div class="booked-burst" aria-hidden="true"></div><svg class="booked-tick" viewBox="0 0 52 52" aria-hidden="true"><circle class="tick-circle" cx="26" cy="26" r="24"/><path class="tick-check" d="M14 27l8 8 16-17"/></svg><h2 class="booked-title" id="glass-title-done" tabindex="-1">Slot booked!</h2><p class="booked-sub">You’re all set.</p><dl class="booked-details">${rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl><div class="booked-actions">${wa}<button type="button" class="primary booked-done" data-action="booked-done">Done</button></div></div>`;
}
// Confetti burst from the tick (skipped for reduced motion). Direction/colour are set with CSSOM custom properties (CSP-safe).
function celebrate(host){
 if(!host||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 const colors=['#4355dc','#6f8cff','#34c759','#ffcc00','#ff6b6b','#b18cff'];
 for(let i=0;i<32;i++){
  const p=document.createElement('i'),angle=Math.random()*Math.PI*2,dist=60+Math.random()*95;
  p.className='confetti';
  p.style.setProperty('--dx',`${Math.round(Math.cos(angle)*dist)}px`);p.style.setProperty('--dy',`${Math.round(Math.sin(angle)*dist)-26}px`);
  p.style.setProperty('--rot',`${Math.round(Math.random()*900-450)}deg`);p.style.setProperty('--c',colors[i%colors.length]);p.style.setProperty('--delay',`${Math.round(Math.random()*140)}ms`);
  p.addEventListener('animationend',()=>p.remove(),{once:true});host.append(p);
 }
}
function showBooked(d){
 let root;
 if(glass.host==='panel'){
  root=$('#slot-face-back');root.innerHTML=bookedHtml(d);root.setAttribute('aria-labelledby','glass-title-done');
  setTimeout(()=>root.querySelector('#glass-title-done')?.focus({preventScroll:true}),60);
 }else{glass.done=d;glassPush('done');root=glassFace(glass.index);}
 setTimeout(()=>celebrate(root.querySelector('.booked-burst')),glass.host==='panel'?80:380); // the window flips in first
}
// Refresh after a booking WITHOUT re-rendering the page (shell() made the whole page jump): patch only what changed.
async function refreshQuiet(){
 const data=await api('/api/bootstrap');Object.assign(state,data);
 if(!state.user||state.user.status!=='approved')return refresh();
 state.interviews=data.interviews||[];state.admin=data.admin||null;
 if(!$('.app-shell')||!['overview','schedule'].includes(state.view))return shell();
 const tmp=document.createElement('div');tmp.innerHTML=content();
 for(const sel of ['.page-heading','.hero-panel','.stats','#history-list']){const live=$(sel),fresh=tmp.querySelector(sel);if(live&&fresh)live.innerHTML=fresh.innerHTML;}
 const list=$('.day-interviews');if(list)list.innerHTML=dayInterviews();
 const week=$('.week-nav');if(week){week.outerHTML=weekStrip();syncGlide(false);}
 loadAvailability();
}
// Date/week taps update only the schedule list and slot grid (no full re-render, so nothing jumps or replays).
function updateSchedule(){
 const panel=$('.calendar-panel');if(!panel)return shell();
 flipBack(); // a new day invalidates the slot the form was opened for
 const list=panel.querySelector('.day-interviews');
 list.style.minHeight=`${Math.max(parseInt(list.style.minHeight||'0',10),list.offsetHeight)}px`; // never shrink mid-view: avoids page jumps
 const strip=$('.week-strip'),target=strip?.querySelector(`.day[data-date="${state.date}"]`);
 if(target){strip.querySelectorAll('.day').forEach(d=>{const on=d===target;d.classList.toggle('selected',on);d.setAttribute('aria-pressed',String(on));});syncGlide(true);}
 else{$('.week-nav').outerHTML=weekStrip();syncGlide(false);}
 panel.querySelector('.schedule-toolbar span').textContent=dateLabel(state.date,{weekday:'long',month:'short',day:'numeric'});
 list.innerHTML=dayInterviews();
 const dbtn=$('#calendar-date');if(dbtn){dbtn.dataset.value=state.date;dbtn.querySelector('span').textContent=dateText(state.date);dbtn.setAttribute('aria-label',`Select schedule date, ${dateText(state.date)}`);}
 const sub=$('.availability-panel .section-heading p');if(sub)sub.textContent=`${dateLabel(state.date,{day:'numeric',month:'short'})} · ${state.capacity} at a time`;
 const slots=$('#slots');if(slots)slots.classList.add('is-loading');
 loadAvailability().finally(()=>$('#slots')?.classList.remove('is-loading'));
}
// ---- Glass date picker: replaces the browser's native date popup (Windows/Android look) with the app's frosted calendar ----
const dateText=d=>dateLabel(d,{day:'numeric',month:'short',year:'numeric'});
const datePick={anchor:null,month:'',value:'',min:'',focus:''};
const dateButton=({id='',target,value,min='',label})=>`<button type="button" ${id?`id="${id}" `:''}class="date-btn" data-action="pick-date" data-target="${target}" data-value="${value}" data-min="${min}" aria-haspopup="dialog" aria-expanded="false" aria-label="${escape(label)}, ${escape(dateText(value))}"><span>${escape(dateText(value))}</span>${icon('calendar')}</button>`;
const dateIsOpen=()=>{const el=$('#date-popover');return !!el&&(typeof el.showPopover==='function'?el.matches(':popover-open'):el.classList.contains('open'));};
function dateEl(){
 let el=$('#date-popover');
 if(!el){el=document.createElement('div');el.id='date-popover';el.className='date-popover';el.setAttribute('popover','manual');el.setAttribute('role','dialog');el.setAttribute('aria-label','Choose a date');el.addEventListener('keydown',dateKeys);document.body.append(el);}
 return el;
}
function closeDatePicker(restore=true){
 const el=$('#date-popover');if(!el||!dateIsOpen())return;
 if(typeof el.hidePopover==='function')el.hidePopover();else el.classList.remove('open');
 const a=datePick.anchor;a?.setAttribute('aria-expanded','false');datePick.anchor=null;
 if(restore&&a?.isConnected)a.focus({preventScroll:true});
}
function placeDatePicker(){
 const el=$('#date-popover'),a=datePick.anchor;if(!el||!a)return;
 const r=a.getBoundingClientRect(),w=Math.min(300,innerWidth-24),h=el.offsetHeight||340;
 const left=Math.min(Math.max(12,r.width>w?r.left:r.right-w),innerWidth-w-12);
 let top=r.bottom+8;if(top+h>innerHeight-12)top=r.top-8-h>=12?r.top-8-h:Math.max(12,innerHeight-12-h);
 el.style.setProperty('--pop-left',`${Math.round(left)}px`);el.style.setProperty('--pop-top',`${Math.round(top)}px`);
}
function openDatePicker(anchor){
 if(dateIsOpen()&&datePick.anchor===anchor)return closeDatePicker();
 closeDatePicker(false);closeProfile();
 const el=dateEl(),host=anchor.closest('dialog')||document.body; // inside a modal dialog the picker must live in the dialog, or the page-wide inert state would block it
 if(el.parentElement!==host)host.append(el);
 const value=anchor.dataset.value||today(),min=anchor.dataset.min||'';
 Object.assign(datePick,{anchor,value,min,month:value.slice(0,7),focus:value});
 anchor.setAttribute('aria-expanded','true');renderDatePicker();
 if(typeof el.showPopover==='function')el.showPopover();else el.classList.add('open');
 placeDatePicker();(el.querySelector('.glass-day[tabindex="0"]')||el.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
}
function renderDatePicker(focusSel){
 const el=$('#date-popover'),{month,value,min}=datePick,[y,m]=month.split('-').map(Number),now=today(),ok=d=>!min||d>=min;
 const title=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,1)));
 const days=monthGrid(y,m).flat().filter(Boolean),rov=[datePick.focus,value,...days].find(d=>d&&d.slice(0,7)===month&&ok(d));
 const cells=monthGrid(y,m).flat().map(d=>{if(!d)return '<span></span>';return `<button type="button" class="glass-day${d===now?' today':''}${d===value?' selected':''}" ${ok(d)?'':'disabled'} tabindex="${d===rov?0:-1}" data-action="date-day" data-day="${d}" aria-pressed="${d===value}" aria-label="${escape(dateLabel(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))}">${Number(d.slice(8))}</button>`;}).join('');
 el.innerHTML=`<div class="glass-month"><button type="button" class="glass-icon-btn" data-action="date-month" data-delta="-1" ${min&&month<=min.slice(0,7)?'disabled':''} aria-label="Previous month">${icon('arrow','flip-x')}</button><strong aria-live="polite">${escape(title)}</strong><button type="button" class="glass-icon-btn" data-action="date-month" data-delta="1" aria-label="Next month">${icon('arrow')}</button></div><div class="glass-weekdays" aria-hidden="true">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(w=>`<span>${w}</span>`).join('')}</div><div class="glass-days">${cells}</div><div class="date-pop-foot"><button type="button" class="date-today" data-action="date-day" data-day="${now}" ${ok(now)?'':'disabled'}>Today</button></div>`;
 if(focusSel)(el.querySelector(focusSel)||el.querySelector('.glass-day[tabindex="0"]'))?.focus({preventScroll:true});
}
function shiftDateMonth(delta,keepDay){
 const [y,m]=datePick.month.split('-').map(Number),n=new Date(Date.UTC(y,m-1+delta,1)),nm=`${n.getUTCFullYear()}-${String(n.getUTCMonth()+1).padStart(2,'0')}`;
 if(datePick.min&&nm<datePick.min.slice(0,7))return;
 datePick.month=nm;
 if(keepDay){const last=new Date(Date.UTC(n.getUTCFullYear(),n.getUTCMonth()+1,0)).getUTCDate();datePick.focus=`${nm}-${String(Math.min(Number(datePick.focus.slice(8))||1,last)).padStart(2,'0')}`;}
 renderDatePicker(keepDay?`.glass-day[data-day="${datePick.focus}"]`:`[data-delta="${delta}"]:not(:disabled)`);
}
function pickDate(day){
 const a=datePick.anchor;if(!a||(datePick.min&&day<datePick.min))return;
 a.dataset.value=day;a.querySelector('span').textContent=dateText(day);a.setAttribute('aria-label',`${a.getAttribute('aria-label').split(',')[0]}, ${dateText(day)}`);
 if(a.dataset.target==='editor'){const input=a.closest('label')?.querySelector('input[name="date"]');if(input)input.value=day;}
 closeDatePicker();
 if(a.dataset.target==='schedule'){state.date=day;updateSchedule();}
}
function dateKeys(e){
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();return closeDatePicker();}
 if(e.key==='Tab'){ // keep Tab inside the picker
  const f=[...$('#date-popover').querySelectorAll('button:not(:disabled):not([tabindex="-1"])')],i=f.indexOf(document.activeElement);
  if(f.length&&(e.shiftKey?i<=0:i===f.length-1)){e.preventDefault();(e.shiftKey?f.at(-1):f[0]).focus();}
  return;
 }
 const day=e.target.closest?.('.glass-day'),step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
 if(day&&step){
  e.preventDefault();const d=addDays(day.dataset.day,step);if(datePick.min&&d<datePick.min)return;
  datePick.month=d.slice(0,7);datePick.focus=d;renderDatePicker(`.glass-day[data-day="${d}"]`);return;
 }
 if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();shiftDateMonth(e.key==='PageUp'?-1:1,true);}
}
document.addEventListener('click',e=>{if(dateIsOpen()&&!e.target.closest('#date-popover,[data-action="pick-date"]'))closeDatePicker(false);});
window.addEventListener('resize',()=>closeDatePicker(false));window.addEventListener('scroll',()=>closeDatePicker(false),{passive:true});
$('#editor').addEventListener('close',()=>closeDatePicker(false));
// The blue selected-day highlight is ONE element that glides to the chosen day (CSS transition on transform/size set via CSSOM, CSP-safe).
function syncGlide(animate){
 const strip=$('.week-strip'),glide=strip?.querySelector('.day-glide'),sel=strip?.querySelector('.day.selected');
 if(!glide||!sel)return;
 if(!animate)glide.classList.add('is-placing');
 const s=glide.style;s.setProperty('--gx',`${sel.offsetLeft}px`);s.setProperty('--gy',`${sel.offsetTop}px`);s.setProperty('--gw',`${sel.offsetWidth}px`);s.setProperty('--gh',`${sel.offsetHeight}px`);
 if(!animate){void glide.offsetWidth;glide.classList.remove('is-placing');}
}
window.addEventListener('resize',()=>syncGlide(false));
function weekStrip(){const weekStart=addDays(state.date,-((new Date(`${state.date}T12:00:00+05:30`).getUTCDay()+6)%7));return `<div class="week-nav"><button class="icon-button back" data-action="week" data-offset="-7" aria-label="Previous week">${icon('chevron')}</button><div class="week-strip"><span class="day-glide" aria-hidden="true"></span>${Array.from({length:7},(_,i)=>{const d=addDays(weekStart,i),count=state.interviews.filter(x=>dateKey(x.start)===d&&x.status==='scheduled').length;return `<button class="day ${d===state.date?'selected':''} ${d===today()?'today':''}" data-date="${d}" aria-pressed="${d===state.date}"><span>${dateLabel(d,{weekday:'short'})}</span><strong>${Number(d.slice(-2))}</strong><i class="${count?'has-event':''}"></i></button>`;}).join('')}</div><button class="icon-button" data-action="week" data-offset="7" aria-label="Next week">${icon('chevron')}</button></div>`;}
function interviewCard(i){return `<article class="interview-row"><div class="interview-time"><strong>${time(i.start)}</strong><small>${Math.round((i.end-i.start)/60000)} min</small></div><div class="interview-line"></div><button class="interview-card" data-action="edit" data-id="${i.id}"><span class="company-icon tone-${i.company.length%4}">${escape(i.company.charAt(0).toUpperCase())}</span><span class="interview-info"><strong>${escape(i.company)}</strong><span>${escape(i.round)}</span>${isAdmin()?`<small>${escape(i.name)}</small>`:''}</span><span class="status ${i.status}">${i.status}</span>${icon('chevron')}</button></article>`;}
function dayInterviews(){const list=state.interviews.filter(x=>dateKey(x.start)===state.date);return list.length?list.map(interviewCard).join(''):`<div class="empty-state"><span>${icon('calendar')}</span><h3>A little breathing room.</h3><p>No interviews on this day.<br>Add one when your next opportunity calls.</p></div>`;}
function historyPanel(){const list=state.interviews.filter(x=>`${x.company} ${x.round} ${x.name}`.toLowerCase().includes(state.search.toLowerCase())&&(state.filter==='all'||x.status===state.filter));return `<section class="history-panel"><div class="section-heading"><div><h2>All interviews</h2><p>Your complete interview journey.</p></div></div><div class="filters"><label><span class="sr-only">Search interviews</span><input id="search" type="search" placeholder="Search company, round or name" value="${escape(state.search)}"></label><label><span class="sr-only">Filter status</span><select id="status-filter">${['all','scheduled','completed','cancelled'].map(s=>`<option value="${s}" ${state.filter===s?'selected':''}>${s==='all'?'All statuses':s[0].toUpperCase()+s.slice(1)}</option>`).join('')}</select></label></div><div id="history-list">${list.length?list.map(i=>`<div class="history-date">${dateLabel(i.start,{day:'numeric',month:'short',year:'numeric'})}</div>${interviewCard(i)}`).join(''):'<p class="empty-copy">No matching interviews.</p>'}</div></section>`;}
function people(){return `<div class="page-heading"><div><div class="eyebrow">People, not just schedules</div><h1>Your candidates.</h1><p>Approve their next step. Keep everyone moving.</p></div><span class="badge">${state.admin.users.filter(u=>u.role!=='admin').length} candidates</span></div><section class="people-list">${state.admin.users.filter(u=>u.role!=='admin').map(u=>`<article class="person-card"><span class="avatar large">${initials(u.name)}</span><div class="person-details"><h3>${escape(u.name)}</h3><p>${escape(u.email)}</p><span class="status ${u.status}">${u.status}</span></div><div class="person-actions">${u.status==='pending'?`<button class="primary small" data-action="user-status" data-id="${u.id}" data-status="approved">${icon('check')} Approve</button><button class="secondary small" data-action="user-status" data-id="${u.id}" data-status="rejected">Reject</button>`:`<button class="secondary small" data-action="user-status" data-id="${u.id}" data-status="${u.status==='approved'?'blocked':'approved'}">${u.status==='approved'?'Block access':'Approve access'}</button>`}<button class="icon-button" data-action="user-edit" data-id="${u.id}" aria-label="Edit ${escape(u.name)}">${icon('edit')}</button>${u.status!=='removed'?`<button class="icon-button danger" data-action="user-remove" data-id="${u.id}" aria-label="Remove ${escape(u.name)}">${icon('trash')}</button>`:''}</div></article>`).join('')||'<div class="empty-state"><h3>Your team starts here.</h3><p>Candidates appear after their first Google sign-in.</p></div>'}</section>`;}
function settings(){return `<div class="page-heading"><div><div class="eyebrow">A well-run workspace</div><h1>You’re in control.</h1><p>Set the pace. Keep a clear record of every change.</p></div></div><section class="settings-card"><div class="stat-icon lavender">${icon('users')}</div><div><h2>Simultaneous interview limit</h2><p>The maximum number of interviews allowed at any moment, across all candidates.</p><form id="capacity-form"><label for="capacity">Interviews at a time</label><div class="capacity-input"><input id="capacity" name="capacity" type="number" min="1" max="100" required value="${state.capacity}"><button class="primary" type="submit">Save limit</button></div></form><small>Lowering this limit preserves existing entries. Any conflicts are flagged for your review.</small>${state.admin.overCapacity?'<div class="warning">Some existing interviews overlap above this limit. Review the team schedule to resolve them.</div>':''}</div></section><section class="history-panel"><h2>Recently removed</h2><p class="muted">Restore an entry if its time is still available.</p>${state.admin.trash.map(i=>`<div class="trash-row"><div><strong>${escape(i.company)}</strong><p>${escape(i.name)} · ${dateLabel(i.start)} · ${time(i.start)}</p></div><button class="secondary small" data-action="restore" data-id="${i.id}">Restore</button></div>`).join('')||'<p class="empty-copy">No removed interviews.</p>'}</section><section class="history-panel"><h2>Workspace activity</h2><p class="muted">The latest 150 changes, recorded automatically.</p><div class="audit-list">${state.admin.audit.map(a=>`<article><span class="audit-dot"></span><div><strong>${escape(a.actor_name||'Administrator')}</strong> ${escape(a.action)}<small>${dateLabel(a.created,{day:'numeric',month:'short'})} at ${time(a.created)}</small><details><summary>Change details</summary><pre>${escape(JSON.stringify(JSON.parse(a.detail),null,2))}</pre></details></div></article>`).join('')||'<p class="empty-copy">Changes will appear here.</p>'}</div></section>`;}

// Scroll a slot list so the first bookable slot (for today: the next one after now) is at the top. Plain offsets: safe inside the 3D-flipped glass window.
function scrollFirstFree(box,sel){const el=box?.querySelector(sel);if(!el)return;box.scrollTop=Math.max(0,el.offsetTop-(el.offsetParent===box?0:box.offsetTop));}
async function loadAvailability(){const version=++availabilityVersion,day=state.date;try{const start=Date.parse(`${day}T00:00:00+05:30`);const result=await api(`/api/availability?start=${start}&end=${start+86400000}`);if(version!==availabilityVersion||!$('#slots'))return;state.availability=result.intervals;state.capacity=result.capacity;$('#slots').innerHTML=daySlots(day,result.intervals,result.capacity,Date.now()).map(({start:t,state})=>{const label={available:'Available',booked:'Booked',past:'Past'}[state];return `<button class="slot ${state}" ${state==='available'?'':'disabled'} data-action="slot" data-start="${t}" aria-label="${time(t)} ${state==='available'?'available for 30 minutes':label.toLowerCase()}"><span>${time(t)}</span><small>${label}</small></button>`;}).join('');scrollFirstFree($('#slots'),'.slot:not(:disabled)');}catch(e){if($('#slots'))$('#slots').innerHTML=`<p class="error">${escape(e.message)}</p>`;}}
async function refresh(first=false){const data=await api('/api/bootstrap');Object.assign(state,data);if(!state.user)return login();if(state.user.status!=='approved')return pending();state.interviews=data.interviews||[];state.admin=data.admin||null;if(first){const next=nextInterview();if(next)state.date=dateKey(next.start);}state.loaded=true;shell();}
// Quick-duration buttons that would run past midnight are disabled (same-day interviews only; ending exactly at 12:00 am is fine).
function syncDurations(){const f=$('#interview-form');if(!f)return;const [h,m]=String(f.elements.start.value||'0:0').split(':').map(Number),from=h*60+m;f.querySelectorAll('[data-action="duration"]').forEach(b=>{b.disabled=from+Number(b.dataset.minutes)>1440;});}
function openEditor(id,start){const old=state.interviews.find(x=>x.id===id);const d=old?dateKey(old.start):start?dateKey(start):state.date;const st=old?inputTime(old.start):start?inputTime(start):'10:00';const en=old?inputTime(old.end):start?inputTime(start+1800000):'11:00';
 $('#editor').innerHTML=`<form id="interview-form" data-id="${old?.id||''}"><div class="dialog-heading"><div><span class="eyebrow">Make room for opportunity</span><h2 id="dialog-title">${old?'Interview details':'Add an interview'}</h2></div><button type="button" class="icon-button" data-action="close" aria-label="Close dialog">${icon('close')}</button></div><p class="form-intro">Record an interview already arranged with a company.</p><div class="form-body">${isAdmin()?`<label>Candidate<select name="user_id" required>${state.admin.users.filter(u=>u.status==='approved').map(u=>`<option value="${u.id}" ${(old?.user_id||state.user.id)===u.id?'selected':''}>${escape(u.name)}</option>`).join('')}</select></label>`:`<div class="form-profile"><span class="avatar">${initials(state.user.name)}</span><span>${escape(state.user.name)}</span></div>`}<label>Company name<input name="company" placeholder="e.g. Linear" maxlength="120" required value="${escape(old?.company||'')}"></label><label>Interview round<input name="round" placeholder="e.g. Technical round 1" maxlength="80" required value="${escape(old?.round||'')}" list="rounds"><datalist id="rounds"><option value="HR screening"><option value="Technical round 1"><option value="Technical round 2"><option value="Managerial round"><option value="Culture & collaboration"></datalist></label><label>Date<input type="hidden" name="date" value="${d}">${dateButton({target:'editor',value:d,min:old?'':today(),label:'Date'})}</label><div class="form-row"><label>Start time<input name="start" type="time" step="900" value="${st}" required></label><label>End time<input name="end" type="time" step="900" value="${en}" required></label></div><div class="duration-options"><span>Quick duration</span>${[30,45,60].map(n=>`<button type="button" data-action="duration" data-minutes="${n}">${n} min</button>`).join('')}</div><div class="time-hint">${icon('clock')} All times are in IST (UTC+5:30). Same-day interviews only.</div>${old?`<label>Status<select name="status">${['scheduled','completed','cancelled'].map(s=>`<option ${old.status===s?'selected':''} value="${s}">${s[0].toUpperCase()+s.slice(1)}</option>`).join('')}</select></label>`:''}<label>Notes <span class="optional">optional</span><textarea name="notes" rows="3" maxlength="2000" placeholder="Anything useful to remember…">${escape(old?.notes||'')}</textarea></label><p id="form-error" class="error" role="alert"></p><div class="form-notice">${icon('shield')} Availability is checked when you save. If a slot is full, contact your admin.</div></div><div class="dialog-footer">${old?`<button type="button" class="text-button danger" data-action="remove" data-id="${old.id}">${icon('trash')} Remove</button>`:'<button type="button" class="secondary" data-action="close">Cancel</button>'}<button class="primary" type="submit">${old?'Save changes':'Add interview'} ${icon('arrow')}</button></div></form>`;syncDurations();$('#editor').showModal();}
async function mutate(task,message){await task();$('#editor').close();await refresh();toast(message);}
function ask({title,message,label='Continue',value}) {
 const dialog=$('#confirm-dialog');
 dialog.innerHTML=`<form method="dialog" id="confirm-form"><div class="dialog-heading"><h2 id="confirm-title">${escape(title)}</h2></div><p class="form-intro">${escape(message)}</p>${value!==undefined?`<div class="form-body"><label>Display name<input name="answer" value="${escape(value)}" maxlength="100" required></label></div>`:''}<div class="dialog-footer"><button type="button" class="secondary" id="confirm-cancel">Cancel</button><button type="submit" class="primary">${escape(label)}</button></div></form>`;
 return new Promise(resolve=>{let answer=null;dialog.querySelector('#confirm-form').addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();answer=value===undefined?true:dialog.querySelector('input').value;dialog.close();});dialog.querySelector('#confirm-cancel').onclick=()=>dialog.close();dialog.addEventListener('close',()=>resolve(answer),{once:true});dialog.showModal();});
}
// Close the shared dialog and wait for its 'close' event, so a stale event cannot resolve the next ask().
const closeDialog=()=>new Promise(resolve=>{const d=$('#confirm-dialog');if(!d.open)return resolve();d.addEventListener('close',resolve,{once:true});d.close();});
const profileIsOpen=()=>{const m=$('#profile-menu');return !!m&&(typeof m.showPopover==='function'?m.matches(':popover-open'):m.classList.contains('open'));};
function setProfileMenu(open){
 const m=$('#profile-menu'),btn=$('.mobile-profile');if(!m)return;
 if(typeof m.showPopover==='function'){
  if(open){const r=btn.getBoundingClientRect();m.style.setProperty('--menu-top',`${Math.round(r.bottom+10)}px`);m.style.setProperty('--menu-right',`${Math.max(12,Math.round(innerWidth-r.right))}px`);if(!m.matches(':popover-open'))m.showPopover();}
  else if(m.matches(':popover-open'))m.hidePopover();
 }else m.classList.toggle('open',open);
 btn?.setAttribute('aria-expanded',String(open));
}
const closeProfile=()=>{if(profileIsOpen())setProfileMenu(false);};
window.addEventListener('scroll',closeProfile,{passive:true});window.addEventListener('resize',closeProfile);
document.addEventListener('click',event=>{if(!event.target.closest('.profile-wrap'))closeProfile();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){if(dateIsOpen()){event.preventDefault();closeDatePicker();return;}closeProfile();if(!document.querySelector('dialog[open]'))flipBack();}});
document.addEventListener('click',async event=>{const b=event.target.closest('button,[data-view],[data-date],[data-action]');if(!b)return;try{
 if(b.dataset.view){state.view=b.dataset.view;shell();window.scrollTo({top:0,behavior:'smooth'});return;}
 if(b.dataset.date){state.date=b.dataset.date;updateSchedule();return;}
 const action=b.dataset.action;if(!action)return;if(action==='privacy'){event.preventDefault();return showPrivacy();}if(action==='close-privacy'||action==='close-dialog')return $('#confirm-dialog').close();
 if(action==='add')return openGlass(b.classList.contains('add-inline')?state.date:'');if(action==='edit')return isMobile()?openGlassInterview(b.dataset.id):openEditor(b.dataset.id);if(action==='slot')return flipOpen(Number(b.dataset.start));if(action==='flip-back'){flipBack();return;}if(action==='close')return $('#editor').close();
 if(action==='duration'){const f=$('#interview-form');const [h,m]=f.elements.start.value.split(':').map(Number);const minutes=h*60+m+Number(b.dataset.minutes);if(minutes>1440)return toast('Choose an end time on the same day.');f.elements.end.value=`${String(Math.floor(minutes%1440/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;return;}
 if(action==='week'){state.date=addDays(state.date,Number(b.dataset.offset));updateSchedule();return;}
 if(action==='demo'){b.disabled=true;await api('/api/demo-login','POST',{persona:b.dataset.persona});state.view='overview';return await refresh(true);}
 if(action==='glass-month'){const delta=Number(b.dataset.delta),[y,mo]=glass.month.split('-').map(Number),n=new Date(Date.UTC(y,mo-1+delta,1));glass.month=`${n.getUTCFullYear()}-${String(n.getUTCMonth()+1).padStart(2,'0')}`;glassFace(glass.index).innerHTML=glassCal();glassFace(glass.index).querySelector(`[data-delta="${delta}"]:not(:disabled)`)?.focus();return;}
 if(action==='glass-date')return await glassPick(b.dataset.day);
 if(action==='glass-retry')return await glassRetry();
 if(action==='glass-pop'){glassPop();return;}
 if(action==='glass-close')return $('#slot-window').close();
 if(action==='glass-slot'){glassSelectSlot(Number(b.dataset.start));return;}
 if(action==='glass-duration'){glassSetMinutes(Number(b.dataset.minutes));return;}
 if(action==='glass-status'){glassSetStatus(b.dataset.status);return;}
 if(action==='glass-change-time'){glassChangeTime();return;}
 if(action==='glass-remove')return await glassRemove();
 if(action==='pick-date')return openDatePicker(b);
 if(action==='date-day')return pickDate(b.dataset.day);
 if(action==='date-month'){shiftDateMonth(Number(b.dataset.delta));return;}
 if(action==='booked-done'){if(glass.host==='panel')flipBack();else $('#slot-window').close();return;}
 if(action==='account'){closeProfile();return await showAccount();}
 if(action==='edit-name'){const current=$('.account-name strong').textContent;await closeDialog();try{const name=await ask({title:'Edit your name',message:'This is the name admins and the team see next to your interviews.',label:'Save name',value:current});if(name!==null&&name.trim()!==current){await api('/api/me/profile','PUT',{name});await refresh();toast('Name updated.');}}catch(e){toast(e.message);}return await showAccount();}
 if(action==='revoke-sessions'){await closeDialog();if(!await ask({title:'Sign out on all devices?',message:'You will be signed out here and on every other browser or phone. You can sign in again any time.',label:'Sign out everywhere'}))return await showAccount();await api('/api/me/sessions/revoke','POST',{});state.view='overview';return await refresh();}
 if(action==='profile'){setProfileMenu(!profileIsOpen());return;}
 if(action==='logout'||action==='switch'){await api('/api/logout','POST',{});state.view='overview';return await refresh();}
 if(action==='refresh'){await refresh();return toast(state.user.status==='approved'?'You’re approved. Welcome to Orbit!':'Your account is still waiting for approval.');}
 if(action==='remove'){const i=state.interviews.find(x=>x.id===b.dataset.id);if(!await ask({title:'Remove this interview?',message:'This removes the entry from Orbit. It does not cancel the interview with the company. Your admin can restore it if the slot is available.',label:'Remove entry'}))return;return await mutate(()=>api(`/api/interviews/${i.id}`,'DELETE',{revision:i.revision}),'Interview removed. Its slot is now available.');}
 if(action==='restore')return await mutate(()=>api(`/api/interviews/${b.dataset.id}/restore`,'POST',{}),'Interview restored.');
 if(action==='user-status'){return await mutate(()=>api(`/api/admin/users/${b.dataset.id}`,'PUT',{status:b.dataset.status}),'Candidate access updated.');}
 if(action==='user-edit'){const u=state.admin.users.find(x=>x.id===b.dataset.id);const name=await ask({title:'Edit candidate',message:'Update the name shown on their interview entries.',label:'Save name',value:u.name});if(name===null)return;return await mutate(()=>api(`/api/admin/users/${u.id}`,'PUT',{name}),'Candidate updated.');}
 if(action==='user-remove'){if(!await ask({title:'Remove this candidate?',message:'Their access will be revoked and interview entries moved to Recently removed. The activity history will remain available.',label:'Remove candidate'}))return;return await mutate(()=>api(`/api/admin/users/${b.dataset.id}`,'PUT',{status:'removed'}),'Candidate removed and slots released.');}
 }catch(e){if($('#editor').open&&$('#form-error'))$('#form-error').textContent=e.message;else toast(e.message);b.disabled=false;}
});
document.addEventListener('change',event=>{if(event.target.id==='status-filter'){state.filter=event.target.value;shell();}});
document.addEventListener('input',event=>{if(event.target.name==='start'&&event.target.form?.id==='interview-form')syncDurations();if(event.target.id==='search'){state.search=event.target.value;const container=document.createElement('div');container.innerHTML=historyPanel();$('#history-list').innerHTML=container.querySelector('#history-list').innerHTML;}});
document.addEventListener('submit',async event=>{if(!['interview-form','capacity-form','glass-booking'].includes(event.target.id))return;event.preventDefault();const f=event.target,b=f.querySelector('button[type="submit"]');b.disabled=true;try{
 if(f.id==='interview-form'){const data=Object.fromEntries(new FormData(f));const old=state.interviews.find(x=>x.id===f.dataset.id);const start=Date.parse(`${data.date}T${data.start}:00+05:30`);let end=Date.parse(`${data.date}T${data.end}:00+05:30`);if(end<=start&&data.end==='00:00')end+=86400000;if(end<=start)throw Error('End time must be later than start time.');await mutate(()=>api(`/api/interviews${old?`/${old.id}`:''}`,old?'PUT':'POST',{...data,start,end,revision:old?.revision}),'Interview saved. You’re all set.');}
 if(f.id==='glass-booking'){const data=Object.fromEntries(new FormData(f)),start=Number(f.dataset.start),end=start+Number(f.dataset.minutes)*60000,body={company:data.company,round:data.round,notes:data.notes||'',user_id:data.user_id,start,end};
  if(f.dataset.mode==='edit'){await api(`/api/interviews/${f.dataset.id}`,'PUT',{...body,status:glass.draft.status,revision:glass.edit.revision});$('#slot-window').close();await refresh();toast('Interview saved. You’re all set.');}
  else{await api('/api/interviews','POST',{...body,status:'scheduled'});showBooked({name:isAdmin()?(state.admin?.users.find(u=>u.id===body.user_id)?.name||state.user.name):state.user.name,company:body.company,round:body.round,notes:body.notes,start,end,minutes:Number(f.dataset.minutes)});refreshQuiet().catch(e=>toast(e.message));}}
 if(f.id==='capacity-form')await mutate(()=>api('/api/admin/capacity','PUT',{capacity:Number(f.elements.capacity.value)}),'Interview limit updated.');
 }catch(e){if(f.id==='interview-form')$('#form-error').textContent=e.message;else if(f.id==='glass-booking'){const el=f.querySelector('#glass-error');el.textContent=e.message;if(glass.host==='panel')el.scrollIntoView({block:'nearest',behavior:'smooth'});}else toast(e.message);}finally{b.disabled=false;}});
$('#editor').addEventListener('click',e=>{if(e.target===$('#editor'))$('#editor').close();});
// Free hosting sleeps when idle: tell the user why the first load is slow.
const wakeTimer=setTimeout(()=>{const p=document.querySelector('#main.loading p');if(p)p.textContent='Waking the server up… the first visit can take up to a minute.';},6000);
refresh(true).finally(()=>clearTimeout(wakeTimer)).catch(e=>{$('#app').innerHTML=`<main id="main" class="loading"><h1>Let’s reconnect.</h1><p>${escape(e.message)}</p><button class="primary" data-action="refresh">Try again</button></main>`;});
