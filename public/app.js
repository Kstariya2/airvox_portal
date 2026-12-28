const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let page='overview';let campaigns=JSON.parse(localStorage.getItem('airvox-drafts')||'[]');
const moneylessCount=()=>campaigns.reduce((n,c)=>n+c.recipients.length,0);
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('show');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>el.classList.remove('show'),2600)}
function switchPage(p){page=p;$('#pageTitle').textContent=({overview:'Overview',outreach:'Email outreach',campaigns:'Campaign history',settings:'Settings'})[p];$$('.nav').forEach(b=>b.classList.toggle('active',b.dataset.page===p));$('#sidebar').classList.remove('open');render()}
function save(){localStorage.setItem('airvox-drafts',JSON.stringify(campaigns))}
function date(s){return new Date(s).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'})}
function statusPill(s){return '<span class="pill">'+s+'</span>'}
function overview(){const sent=campaigns.filter(c=>c.status==='Sent').length;return `
<div class="welcome"><div><div class="kicker">BUSINESS AT A GLANCE</div><h2>Welcome to AIRVOX Portal</h2><p>Your workspace for business outreach and campaign planning.</p></div><button class="btn" data-go="outreach">＋ New campaign</button></div>
<div class="stats">
 <div class="stat"><div class="stat-head">CAMPAIGNS <span class="stat-icon">▤</span></div><strong>${campaigns.length}</strong><small>Saved in this browser</small></div>
 <div class="stat"><div class="stat-head">RECIPIENTS <span class="stat-icon">♧</span></div><strong>${moneylessCount()}</strong><small>Across saved drafts</small></div>
 <div class="stat"><div class="stat-head">SENT <span class="stat-icon">↗</span></div><strong>0</strong><small>Live sending not connected</small></div>
 <div class="stat"><div class="stat-head">DELIVERY STATUS <span class="stat-icon">◎</span></div><strong>Setup</strong><small>Backend connection required</small></div>
</div>
<div class="columns">
 <div class="panel"><div class="panel-head"><h3>Recent campaigns</h3><button class="btn secondary" data-go="campaigns">View all</button></div>
 ${campaigns.length?campaigns.slice(0,5).map(c=>'<div class="campaign-row"><div><b>'+esc(c.name)+'</b><small>'+esc(c.subject)+' · '+c.recipients.length+' recipients</small></div>'+statusPill(c.status)+'</div>').join(''):'<div class="empty">No campaigns saved yet. Create your first email campaign.</div>'}</div>
 <div class="panel"><div class="panel-head"><h3>Quick actions</h3><span class="muted">WORKSPACE</span></div>
 <div class="quick"><div class="quick-icon">✉</div><div><b>Create outreach</b><small>Draft a message for up to 100 contacts</small></div><button data-go="outreach">OPEN →</button></div>
 <div class="quick"><div class="quick-icon">▤</div><div><b>Campaign history</b><small>Review saved campaign drafts</small></div><button data-go="campaigns">OPEN →</button></div>
 <div class="notice blue">This website interface is online. Live sign-in, D1 records and SMTP delivery still need the API worker to be connected.</div></div>
</div>`}
function outreach(){return `
<div class="welcome"><div><div class="kicker">EMAIL WORKSPACE</div><h2>Create an email campaign</h2><p>Prepare an individual message for each approved contact.</p></div></div>
<div class="columns"><div class="panel">
 <div class="form-grid">
  <div class="field"><label>Campaign name</label><input id="cName" placeholder="e.g. Import / export introduction"></div>
  <div class="field"><label>Email subject</label><input id="cSubject" placeholder="A quick introduction from AIRVOX"></div>
  <div class="field full"><label>Recipient email addresses <span class="muted">· max 100</span></label><textarea id="cRecipients" placeholder="contact@company.com, operations@business.com"></textarea><small id="recipientCount">0 unique addresses</small></div>
  <div class="field full"><label>Message</label><textarea id="cMessage" placeholder="Write your business introduction here..."></textarea></div>
  <div class="field"><label>Button label (optional)</label><input id="cButton" placeholder="View our services"></div>
  <div class="field"><label>Button URL (HTTPS)</label><input id="cUrl" placeholder="https://airvoxlogistics.co.in"></div>
 </div>
 <label class="checkline"><input type="checkbox" id="permission"><span>I confirm these contacts have agreed to receive this business communication, or an appropriate existing business relationship permits it. I will not use scraped, purchased or unsolicited bulk email lists.</span></label>
 <div class="form-actions"><button class="btn" id="saveDraft">Save draft</button><button class="btn secondary" id="showPreview">Preview message</button></div>
 <div class="notice">Live sending is currently disabled while the API Worker is being connected. Saving a draft does not send any email.</div>
 </div>
 <div class="panel"><div class="panel-head"><h3>Message preview</h3><span class="muted">RECIPIENT VIEW</span></div><div class="preview" id="preview"><strong>AIRVOX LOGISTICS</strong><br><br>Your email preview will appear here.<br><br>Regards,<br>AIRVOX Logistics Team<br>airvoxlogistics.co.in</div></div>
</div>`}
function campaignsView(){return `
<div class="welcome"><div><div class="kicker">OUTREACH ACTIVITY</div><h2>Campaign history</h2><p>Saved drafts from this browser.</p></div><button class="btn" data-go="outreach">＋ New campaign</button></div>
<div class="panel"><div class="panel-head"><h3>All campaigns</h3><span class="muted">${campaigns.length} RECORDS</span></div>
${campaigns.length?campaigns.map((c,i)=>'<div class="campaign-row"><div><b>'+esc(c.name)+'</b><small>'+esc(c.subject)+' · '+c.recipients.length+' recipients · '+date(c.created)+'</small></div><button class="btn secondary" data-preview="'+i+'">Preview</button></div>').join(''):'<div class="empty">Your saved campaigns will appear here.</div>'}</div>`}
function settings(){return `
<div class="welcome"><div><div class="kicker">CONFIGURATION</div><h2>Portal settings</h2><p>Service connection status and account configuration.</p></div></div>
<div class="panel settings-card"><div class="panel-head"><h3>Service status</h3><span class="pill">API PENDING</span></div>
<div class="settings-line"><span>Website interface</span><b style="color:#29895f">Online</b></div>
<div class="settings-line"><span>Cloudflare Worker API</span><b>Not connected to this page yet</b></div>
<div class="settings-line"><span>D1 database</span><b>Provisioned</b></div>
<div class="settings-line"><span>Email Queue</span><b>Provisioned</b></div>
<div class="settings-line"><span>SMTP mailbox</span><b>Not configured</b></div>
<div class="notice blue">Never enter SMTP app passwords on this preview page. They should be saved through the authenticated Worker API and encrypted server-side.</div>
</div>`}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function render(){const el=$('#content');el.innerHTML=({overview,outreach,campaigns:campaignsView,settings})[page]();$$('[data-go]').forEach(b=>b.addEventListener('click',()=>switchPage(b.dataset.go)));if(page==='outreach'){const r=$('#cRecipients');r.addEventListener('input',()=>{$('#recipientCount').textContent=recipients().length+' unique addresses'});$('#showPreview').onclick=preview;$('#saveDraft').onclick=saveDraft}if(page==='campaigns')$$('[data-preview]').forEach(b=>b.onclick=()=>{const c=campaigns[+b.dataset.preview];toast('Draft: '+c.subject+' · no emails sent')})}
function recipients(){return [...new Set(($('#cRecipients')?.value||'').split(/[\s,;]+/).map(x=>x.trim().toLowerCase()).filter(Boolean))]}
function preview(){const msg=$('#cMessage').value;$('#preview').innerHTML='<strong>AIRVOX LOGISTICS</strong><br><br>'+esc(msg).replace(/\n/g,'<br>')+'<br><br>Regards,<br>AIRVOX Logistics Team<br>airvoxlogistics.co.in'+($('#cButton').value?'<br><br><b>'+esc($('#cButton').value)+'</b>':'')}
function saveDraft(){const name=$('#cName').value.trim(),subject=$('#cSubject').value.trim(),message=$('#cMessage').value.trim(),emails=recipients(),url=$('#cUrl').value.trim();if(!name||!subject||!message){toast('Please complete campaign name, subject and message.');return}if(!emails.length||emails.length>100){toast('Add between 1 and 100 recipient addresses.');return}if(emails.some(e=>!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e))){toast('One or more email addresses are invalid.');return}if(url&&!/^https:\/\//i.test(url)){toast('Button URL must use HTTPS.');return}if(!$('#permission').checked){toast('Confirm recipient permission before saving.');return}campaigns.unshift({name,subject,message,recipients:emails,created:new Date().toISOString(),status:'Draft'});save();toast('Campaign draft saved in this browser. No emails sent.');switchPage('campaigns')}
$$('.nav').forEach(b=>b.addEventListener('click',()=>switchPage(b.dataset.page)));
$('#mobileMenu').onclick=()=>$('#sidebar').classList.toggle('open');
$('#year').textContent=new Date().getFullYear();
render();
