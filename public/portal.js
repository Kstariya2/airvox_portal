const $ = function (selector, root) { return (root || document).querySelector(selector); };
const $$ = function (selector, root) { return Array.from((root || document).querySelectorAll(selector)); };
let currentPage = 'overview';
let currentUser = null;
let initialStatus = null;
let pageCache = {};
let latestCredential = null;
let automaticProfileSize = 0;
let attachmentBudgetBytes = 17 * 1024 * 1024;
let emailTemplatesCache = [];
let savedMessagesCache = [];
let selectedSavedMessageId = '';
let messageSelectionRange = null;
let returnToOutreachAfterTemplateSave = false;
let lastSelectedEmailTemplateId = '';

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
  });
}
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  window.clearTimeout(window.__airvoxToast);
  window.__airvoxToast = window.setTimeout(function () { el.classList.remove('show'); }, 3200);
}
async function api(path, options) {
  const opts = Object.assign({ credentials: 'same-origin' }, options || {});
  opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
  const response = await fetch('/api' + path, opts);
  let data = {};
  try { data = await response.json(); } catch (_) { data = {}; }
  if (!response.ok) throw new Error(data.error || ('Request failed (' + response.status + ')'));
  return data;
}
function setAuthMessage(message) {
  const node = $('#authMessage');
  if (node) { node.textContent = message; node.classList.remove('hidden'); }
}
function renderAuth() {
  const setup = !initialStatus || !initialStatus.initialized;
  $('#appRoot').classList.add('hidden');
  $('#authRoot').classList.remove('hidden');
  $('#authRoot').innerHTML =
    '<div class="auth-layout">' +
      '<aside class="auth-showcase">' +
        '<div class="showcase-brand"><span class="showcase-logo"><img src="https://airvoxlogistics.co.in/assets/logo_hq.png" alt="Airvox Logistics"></span><span><b>AIRVOX LOGISTICS</b><small>GLOBAL FREIGHT NETWORK</small></span></div>' +
        '<div class="showcase-copy"><span class="showcase-tag">PRIVATE OPERATIONS PLATFORM</span><h2>Move the world.<br>Manage every connection.</h2><p>One secure workspace for business outreach and the connections that keep global trade moving.</p></div>' +
        '<div class="showcase-route"><span>DEL</span><i></i><span>GLOBAL NETWORK</span><i></i><span>CONNECTED</span></div>' +
        '<div class="showcase-bottom"><span>01 / SECURE ACCESS</span><span>MOVE BETTER. CONNECT FURTHER.</span></div>' +
      '</aside>' +
      '<section class="auth-card">' +
        '<div class="auth-brand"><span class="auth-brand-logo"><img src="https://airvoxlogistics.co.in/assets/logo_hq.png" alt="AIRVOX logo"></span><span><b>AIRVOX</b><small>BUSINESS PORTAL</small></span></div>' +
        '<div class="auth-kicker">' + (setup ? 'FIRST-TIME CONFIGURATION' : 'SECURE WORKSPACE') + '</div>' +
        '<h1>' + (setup ? 'Create your admin account' : 'Welcome back') + '</h1>' +
        '<p>' + (setup ? 'Set up the private administrator account for your AIRVOX workspace. Your one-time setup token is separate from your portal password.' : 'Sign in to manage business outreach and configure your mail sender.') + '</p>' +
        '<form class="auth-form" id="authForm">' +
          (setup ? '<label>One-time setup token<input name="setupToken" required autocomplete="off" placeholder="Paste the setup token"></label>' : '') +
          '<label>' + (setup ? 'Admin email' : 'Admin email or staff username') + '<input name="' + (setup ? 'email' : 'identifier') + '" type="' + (setup ? 'email' : 'text') + '" required autocomplete="username" maxlength="254" placeholder="' + (setup ? 'admin@airvoxlogistics.co.in' : 'Enter email or username') + '"></label>' +
          '<label>' + (setup ? 'Create portal password' : 'Portal password') + '<input name="password" type="password" required minlength="' + (setup ? '12' : '1') + '" maxlength="128" autocomplete="' + (setup ? 'new-password' : 'current-password') + '" placeholder="' + (setup ? 'Use at least 12 characters' : 'Enter your password') + '"></label>' +
          '<button class="auth-submit" type="submit">' + (setup ? 'Create secure workspace' : 'Sign in to AIRVOX') + ' <span>↗</span></button>' +
        '</form>' +
        '<div id="authMessage" class="auth-error hidden"></div>' +
        '<div class="auth-help">' + (setup ? 'Keep the setup token private. It can only be used once. Never enter your normal Google account password here.' : 'Your session uses a secure, HTTP-only browser cookie. Sign out when you finish using a shared device.') + '</div>' +
        '<div class="auth-back">AIRVOX LOGISTICS · PRIVATE BUSINESS PORTAL</div>' +
        '<div class="auth-card-foot"><span>© ' + new Date().getFullYear() + ' AIRVOX LOGISTICS</span><span>PRIVATE · SECURE · CONNECTED</span></div>' +
      '</section>' +
    '</div>';
  $('#authForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    button.textContent = setup ? 'Creating account...' : 'Signing in...';
    try {
      if (setup) {
        await api('/setup', { method: 'POST', body: JSON.stringify({ setupToken: form.get('setupToken'), email: form.get('email'), password: form.get('password') }) });
      } else {
        await api('/login', { method: 'POST', body: JSON.stringify({ identifier: form.get('identifier'), password: form.get('password') }) });
      }
      await boot();
    } catch (error) {
      setAuthMessage(error.message);
      button.disabled = false;
      button.innerHTML = (setup ? 'Create secure workspace' : 'Sign in to AIRVOX') + ' <span>↗</span>';
    }
  });
}
function shell() {
  const isAdmin = currentUser.role === 'admin';
  const displayName = currentUser.displayName || currentUser.username || currentUser.email || 'User';
  const roleLabel = isAdmin ? 'Administrator' : 'Staff member';
  const adminNavigation = isAdmin
    ? '<button class="nav-btn" data-page="team"><span>♙</span> Team management</button><div class="side-label" style="margin-top:24px">CONFIGURATION</div><button class="nav-btn" data-page="templates"><span>▧</span> Email templates</button><button class="nav-btn" data-page="settings"><span>⚙</span> Email settings</button>'
    : '';
  $('#authRoot').classList.add('hidden');
  $('#appRoot').classList.remove('hidden');
  $('#appRoot').innerHTML =
    '<aside class="sidebar" id="sidebar">' +
      '<a class="portal-brand" href="/portal.html"><span class="brand-logo-frame"><img src="https://airvoxlogistics.co.in/assets/logo_hq.png" alt=""></span><span><b>AIRVOX</b><small>LOGISTICS / PORTAL</small></span></a>' +
      '<div class="side-label">WORKSPACE</div>' +
      '<button class="nav-btn active" data-page="overview"><span>▦</span> Overview</button>' +
      '<button class="nav-btn" data-page="outreach"><span>✉</span> Email outreach</button>' +
      '<button class="nav-btn" data-page="campaigns"><span>▤</span> Campaign history</button>' +
      '<button class="nav-btn ai-nav" data-page="airvox-ai"><span>✦</span> Airvox AI <small>BETA</small></button>' +
      adminNavigation +
      '<div class="sidebar-bottom"><div class="user-badge">' + escapeHtml(displayName.charAt(0).toUpperCase()) + '</div><div class="user-info"><b>' + escapeHtml(displayName) + '</b><small>' + roleLabel + '</small></div><button class="logout" id="logoutBtn" title="Sign out">↗</button></div>' +
    '</aside>' +
    '<main class="main">' +
      '<header class="topbar"><div class="topbar-left"><button class="mobile-nav" id="mobileNav" aria-label="Open navigation">☰</button><div><div class="kicker">AIRVOX LOGISTICS / OPERATIONS</div><h1 id="pageTitle">Overview</h1></div></div><div class="topbar-right"><span class="online">PRIVATE WORKSPACE</span><a class="btn btn-light btn-small" href="/portal.html">Portal home ↗</a></div></header>' +
      '<section class="content" id="pageContent"></section>' +
      '<footer class="app-footer">© ' + new Date().getFullYear() + ' AIRVOX LOGISTICS · SECURE BUSINESS WORKSPACE</footer>' +
    '</main>';
  $('#appRoot').addEventListener('click', function (event) {
    const nav = event.target.closest('[data-page]');
    if (nav) { navigate(nav.dataset.page); return; }
    const action = event.target.closest('[data-action]');
    if (action) handleAction(action.dataset.action, action.dataset.id || '', action.dataset.status || '', action.dataset.value || '');
  });
  $('#mobileNav').addEventListener('click', function () { $('#sidebar').classList.toggle('open'); });
  $('#logoutBtn').addEventListener('click', logout);
}
async function boot() {
  try {
    initialStatus = await api('/status');
    if (!initialStatus.authenticated) { renderAuth(); return; }
    currentUser = initialStatus.user;
    shell();
    if (currentUser.mustChangePassword) { await showPasswordChange(); return; }
    await navigate(currentPage);
  } catch (error) {
    $('#authRoot').innerHTML = '<div class="auth-card"><h1>Portal unavailable</h1><p>' + escapeHtml(error.message) + '</p><a href="/portal.html" style="color:#267ca1">Reload portal</a></div>';
    $('#authRoot').classList.remove('hidden');
  }
}
async function navigate(page) {
  if (currentUser && currentUser.mustChangePassword) { await showPasswordChange(); return; }
  if (currentUser && currentUser.role !== 'admin' && (page === 'settings' || page === 'team' || page === 'templates')) {
    toast('This page is available to administrators only.');
    page = 'overview';
  }
  currentPage = page;
  const names = { overview: 'Overview', outreach: 'Email outreach', campaigns: 'Campaign history', 'airvox-ai': 'Airvox AI', team: 'Team management', templates: 'Email templates', settings: 'Email settings' };
  $('#pageTitle').textContent = names[page] || 'Overview';
  $$('.nav-btn').forEach(function (btn) { btn.classList.toggle('active', btn.dataset.page === page); });
  $('#sidebar').classList.remove('open');
  $('#pageContent').innerHTML = '<div class="panel empty">Loading workspace data...</div>';
  try {
    if (page === 'overview') await showOverview();
    else if (page === 'outreach') await showOutreach();
    else if (page === 'campaigns') await showCampaigns();
    else if (page === 'airvox-ai') showAirvoxAI();
    else if (page === 'team') await showTeamManagement();
    else if (page === 'templates') await showEmailTemplates();
    else if (page === 'settings') await showSettings();
  } catch (error) {
    $('#pageContent').innerHTML = '<div class="panel"><b>Could not load this page</b><p class="muted">' + escapeHtml(error.message) + '</p><button class="btn btn-light" data-page="' + page + '">Try again</button></div>';
  }
}
function pill(status) {
  return '<span class="status ' + escapeHtml(String(status).toLowerCase()) + '">' + escapeHtml(status) + '</span>';
}
async function showPasswordChange() {
  $('#pageTitle').textContent = 'Set a new password';
  $$('.nav-btn').forEach(function (button) { button.disabled = true; });
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">FIRST SIGN-IN SECURITY</div><h2>Choose your own password</h2><p>Your temporary staff password must be replaced before you can use the workspace.</p></div></div>' +
    '<div class="panel" style="max-width:560px"><form id="firstPasswordForm"><div class="field"><label>New password<input name="newPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="At least 12 characters"></label></div><div class="field"><label>Confirm new password<input name="confirmPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password" placeholder="Enter it again"></label></div><div class="mail-note">Use a unique password and do not share it with anyone. The temporary password stops working after this change.</div><div class="form-actions"><button class="btn btn-primary" type="submit">Save new password</button></div></form></div>';
  $('#firstPasswordForm').addEventListener('submit', async function (event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const newPassword = String(values.get('newPassword') || '');
    const confirmPassword = String(values.get('confirmPassword') || '');
    if (newPassword.length < 12) { toast('Use a password with at least 12 characters.'); return; }
    if (newPassword !== confirmPassword) { toast('The passwords do not match.'); return; }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api('/change-password', { method: 'POST', body: JSON.stringify({ newPassword: newPassword, confirmPassword: confirmPassword }) });
      currentUser.mustChangePassword = false;
      toast('Password updated. Welcome to AIRVOX.');
      $$('.nav-btn').forEach(function (item) { item.disabled = false; });
      await navigate('overview');
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  });
}
async function showOverview() {
  const data = await api('/overview');
  const stats = data.stats || {};
  const campaigns = await api('/campaigns');
  const recentCampaigns = campaigns.campaigns || [];
  const adminQuickActions = currentUser.role === 'admin'
    ? '<div class="quick-row"><span class="quick-icon">⚙</span><div><b>Configure mail sender</b><small>Connect Gmail or Zoho Mail</small></div><button data-page="settings">OPEN →</button></div><div class="quick-row"><span class="quick-icon">♙</span><div><b>Manage staff accounts</b><small>Create, disable or reset employee access</small></div><button data-page="team">OPEN →</button></div>'
    : '';
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">BUSINESS AT A GLANCE</div><h2>Good to see you, ' + escapeHtml(currentUser.displayName || currentUser.username || (currentUser.email || 'admin').split('@')[0]) + '.</h2><p>Here is what is happening across your AIRVOX workspace.</p></div><button class="btn btn-primary" data-page="outreach">＋ Create campaign</button></div>' +
    '<div class="stats">' +
      '<div class="stat"><div class="stat-top">CAMPAIGNS <span class="stat-icon">▤</span></div><strong>' + Number(stats.campaigns || 0) + '</strong><small>Stored in Cloudflare D1</small></div>' +
      '<div class="stat"><div class="stat-top">RECIPIENTS <span class="stat-icon">♧</span></div><strong>' + Number(stats.recipients || 0) + '</strong><small>Across all campaigns</small></div>' +
      '<div class="stat"><div class="stat-top">SENT <span class="stat-icon">↗</span></div><strong>' + Number(stats.sent || 0) + '</strong><small>Reported by the mail queue</small></div>' +
    '</div>' +
    '<div class="columns"><div class="panel"><div class="panel-head"><h3>Recent campaigns</h3><button class="btn btn-light btn-small" data-page="campaigns">View all</button></div>' +
      (recentCampaigns.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>CAMPAIGN</th><th>RECIPIENTS</th><th>STATUS</th></tr></thead><tbody>' + recentCampaigns.slice(0,6).map(function (c) { return '<tr><td><b>' + escapeHtml(c.name) + '</b><br><span class="muted">' + escapeHtml(c.subject) + '</span></td><td>' + Number(c.total_recipients || 0) + '</td><td>' + pill(c.status) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">No campaigns yet. Create a campaign for contacts who have permission to receive your email.</div>') +
    '</div><div class="panel"><div class="panel-head"><h3>Quick actions</h3><span class="muted">WORKSPACE</span></div>' +
      adminQuickActions +
      '<div class="quick-row"><span class="quick-icon">▤</span><div><b>Campaign history</b><small>Delivery and recipient records</small></div><button data-page="campaigns">OPEN →</button></div>' +
      '<div class="quick-row"><span class="quick-icon">✦</span><div><b>Airvox AI <small class="beta-inline">BETA</small></b><small>Preview the upcoming AI workspace</small></div><button data-page="airvox-ai">PREVIEW →</button></div>' +
    '</div></div>';
}

let selectedAttachments = [];
let draftDB = null;
const draftKey = () => 'airvox-compose:' + (currentUser ? currentUser.id : 'guest');
function openDraftDB() {
 if(draftDB)return draftDB;
 draftDB=new Promise((resolve,reject)=>{
  const req=indexedDB.open('airvox-compose-drafts',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('files',{keyPath:'userId'});
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 return draftDB;
}
async function persistFiles() {
 if(!currentUser||!window.indexedDB)return;
 const db=await openDraftDB();
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite');
  tx.objectStore('files').put({userId:currentUser.id,files:selectedAttachments});
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
 });
}
async function restoreFiles() {
 if(!currentUser||!window.indexedDB)return [];
 const db=await openDraftDB();
 return await new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readonly'),req=tx.objectStore('files').get(currentUser.id);
  req.onsuccess=()=>resolve(req.result?.files||[]);req.onerror=()=>reject(req.error);
 });
}
async function eraseFiles() {
 if(!currentUser||!window.indexedDB)return;
 try{const db=await openDraftDB();await new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite');tx.objectStore('files').delete(currentUser.id);
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
 });}catch(_){}
}
function sizeLabel(bytes){return bytes<1024?bytes+' B':bytes<1048576?(bytes/1024).toFixed(0)+' KB':(bytes/1048576).toFixed(1)+' MB';}
function renderAttachments(){
 const host=$('#attachmentList');if(!host)return;
 host.innerHTML=selectedAttachments.map((f,i)=>'<div class="attachment-chip"><span>📎</span><b>'+escapeHtml(f.name)+'</b><small>'+sizeLabel(f.size)+'</small><button type="button" data-remove-file="'+i+'">×</button></div>').join('');
 const total=selectedAttachments.reduce((s,f)=>s+f.size,0),available=attachmentBudgetBytes;
 $('#attachmentHint').textContent=selectedAttachments.length+' / 4 optional files · '+sizeLabel(total)+' / '+sizeLabel(available)+' available';
}
function addAttachments(files){
 const allowedExtensions=['pdf','png','jpg','jpeg','doc','docx','xls','xlsx','csv','txt'];
 for(const f of files){
  const ext=String(f.name||'').toLowerCase().split('.').pop();
  const sum=selectedAttachments.reduce((s,x)=>s+x.size,0),available=attachmentBudgetBytes;
  if(!allowedExtensions.includes(ext)){toast('Unsupported file type. Use PDF, images, Word, Excel, CSV or TXT.');continue;}
  if(f.size>10*1024*1024){toast(f.name+' is over 10 MB.');continue;}
  if(selectedAttachments.length>=4||sum+f.size>available){toast('The company profile is linked separately. Optional attachment limit: '+sizeLabel(available)+'.');break;}
  selectedAttachments.push(f);
 }
 renderAttachments();
}

function saveDraft(form){
 if(!form||!currentUser)return;
 const keys=['name','recipients','subject','message','savedMessageId','ctaLabel','ctaUrl','attachmentUrl','emailTemplateId'],data={};
 keys.forEach(k=>data[k]=form.elements[k].value);
 data.trackOpens=form.elements.trackOpens.checked;data.consentConfirmed=form.elements.consentConfirmed.checked;
 try{localStorage.setItem(draftKey(),JSON.stringify(data));$('#draftStatus').textContent='Saved on this device';$('#draftStatus').classList.add('saved');}catch(_){toast('Browser storage is full.');}
}
async function restoreDraft(form){
 try{
  const data=JSON.parse(localStorage.getItem(draftKey())||'null');
  if(data){['name','recipients','subject','message','savedMessageId','ctaLabel','ctaUrl','attachmentUrl','emailTemplateId'].forEach(k=>{if(typeof data[k]==='string'&&form.elements[k])form.elements[k].value=data[k];});form.elements.trackOpens.checked=!!data.trackOpens;form.elements.consentConfirmed.checked=!!data.consentConfirmed;}
 }catch(_){}
 if(form.elements.savedMessageId&&savedMessagesCache.some(m=>m.id===form.elements.savedMessageId.value)){
  selectedSavedMessageId=form.elements.savedMessageId.value;
 }else{selectedSavedMessageId='';if(form.elements.savedMessageId)form.elements.savedMessageId.value='';}
 setMessageEditorContent(form.elements.message.value||'');
 if($('#savedMessageSelect'))$('#savedMessageSelect').value=selectedSavedMessageId;
 if($('#deleteSavedMessage'))$('#deleteSavedMessage').disabled=!selectedSavedMessageId;
 if($('#saveMessageButton'))$('#saveMessageButton').textContent=selectedSavedMessageId?'Update saved message':'Save message';
 try{selectedAttachments=await restoreFiles();}catch(_){selectedAttachments=[];toast('Could not restore saved attachments.');}
 if(form.elements.emailTemplateId&&!emailTemplatesCache.some(t=>t.id===form.elements.emailTemplateId.value)){const fallback=emailTemplatesCache.find(t=>Number(t.is_default)===1)||emailTemplatesCache[0];if(fallback)form.elements.emailTemplateId.value=fallback.id;}
 renderAttachments();updateRecipients();updatePreview();
 if(localStorage.getItem(draftKey())||selectedAttachments.length){$('#draftStatus').textContent='Draft restored from this device';$('#draftStatus').classList.add('saved');}
}
async function clearDraft(){
 try{localStorage.removeItem(draftKey());}catch(_){}
 selectedAttachments=[];renderAttachments();await eraseFiles();
}
function showAirvoxAI(){
 $('#pageContent').innerHTML=
 '<div class="ai-hero"><div class="ai-orbit">✦</div><div><div class="kicker">AIRVOX INTELLIGENCE / EXPERIMENTAL</div><h2>Airvox AI</h2><p>An intelligent operations layer for customer research and sharper logistics workflows.</p><div class="ai-badges"><span>BETA</span><span>DEVELOPMENT MODE</span></div></div></div>'+
 '<div class="ai-panel"><div class="ai-panel-head"><div class="kicker">EARLY ACCESS PREVIEW</div><span class="ai-status">● Not connected yet</span></div><h3>The next layer is being built.</h3><p>Design preview only. No AI model, lead-search automation or external data connection is active here yet.</p><div class="ai-cards"><article><small>01 / RESEARCH</small><b>Company intelligence</b><p>Build concise, verified company briefs.</p></article><article><small>02 / OUTREACH</small><b>Outreach copilot</b><p>Draft relevant messages from checked context.</p></article><article><small>03 / OPERATIONS</small><b>Logistics assistant</b><p>Organise freight requirements and service notes.</p></article></div><div class="ai-roadmap"><span>INTERFACE · IN PROGRESS</span><span>KNOWLEDGE LAYER · PLANNED</span><span>AI WORKFLOWS · PLANNED</span></div></div>';
}

function sanitizeComposerHtml(value){
 let html=String(value||'').slice(0,50000);
 html=html.replace(/<!--([\s\S]*?)-->/g,'');
 html=html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|video|audio|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,'');
 html=html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|video|audio|svg|math)\b[^>]*\/?>/gi,'');
 html=html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
 html=html.replace(/\s+contenteditable\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
 const allowed=['p','br','strong','b','em','i','u','s','strike','ul','ol','li','blockquote','h2','h3','h4','a','span','div','font','hr'];
 html=html.replace(/<\s*(\/?)\s*([a-z][a-z0-9:-]*)\b([^>]*)>/gi,(whole,closing,rawTag,attrs)=>{
  const tag=String(rawTag).toLowerCase();
  if(!allowed.includes(tag))return '';
  if(tag==='br'||tag==='hr')return '<'+tag+'>';
  if(String(closing)==='/')return '</'+tag+'>';
  let safeAttrs='';
  if(tag==='a'){
   const m=String(attrs).match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i),href=String(m?.[1]??m?.[2]??m?.[3]??'').trim().replace(/[\u0000-\u0020]+/g,'');
   if(/^(https?:\/\/|mailto:|tel:)/i.test(href))safeAttrs+=' href="'+escapeHtml(href)+'"';
  }
  if(tag==='font'){
   const c=String(attrs).match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i),color=String(c?.[1]??c?.[2]??c?.[3]??'').trim();
   if(/^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(color))safeAttrs+=' color="'+escapeHtml(color)+'"';
   const z=String(attrs).match(/\bsize\s*=\s*(?:"([1-7])"|'([1-7])'|([1-7])(?:\s|$))/i),size=String(z?.[1]??z?.[2]??z?.[3]??'');
   if(size)safeAttrs+=' size="'+size+'"';
  }
  const sm=String(attrs).match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i),rawStyle=String(sm?.[1]??sm?.[2]??''),styles=[];
  rawStyle.split(';').forEach(part=>{
   const pieces=part.split(':');if(pieces.length<2)return;
   const prop=pieces.shift().trim().toLowerCase(),v=pieces.join(':').trim().toLowerCase();
   if(['color','background-color'].includes(prop)&&(/^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(v)||/^(rgb|rgba)\([0-9,.%\s]+\)$/i.test(v)))styles.push(prop+':'+v);
   else if(prop==='font-size'&&/^\d{1,3}(?:\.\d{1,2})?(?:px|pt|em|rem|%)$/.test(v))styles.push(prop+':'+v);
   else if(prop==='font-weight'&&/^(normal|bold|[1-9]00)$/.test(v))styles.push(prop+':'+v);
   else if(prop==='font-style'&&/^(normal|italic|oblique)$/.test(v))styles.push(prop+':'+v);
   else if(prop==='text-decoration'&&/^(none|underline|line-through)$/.test(v))styles.push(prop+':'+v);
   else if(prop==='text-align'&&/^(left|center|right|justify)$/.test(v))styles.push(prop+':'+v);
   else if(prop==='line-height'&&/^(?:[0-9](?:\.[0-9]{1,2})?|[0-9]{1,3}(?:px|%))$/.test(v))styles.push(prop+':'+v);
  });
  if(styles.length)safeAttrs+=' style="'+escapeHtml(styles.join(';'))+'"';
  return '<'+tag+safeAttrs+'>';
 });
 return html.trim();
}
function previewMessageHtml(value){
 const raw=String(value||'').trim().slice(0,50000);
 if(!raw)return '';
 const hasMarkup=/<\/?[a-z][a-z0-9:-]*(?:\s[^>]*)?>/i.test(raw);
 const html=hasMarkup?raw:escapeHtml(raw.replaceAll(String.fromCharCode(13),'')).split(String.fromCharCode(10)).join('<br>');
 return sanitizeComposerHtml(html);
}
function setMessageEditorContent(value){
 const editor=$('#messageEditor'),form=$('#campaignForm');
 if(!editor||!form)return;
 editor.innerHTML=previewMessageHtml(value);
 messageSelectionRange=null;
 form.elements.message.value=editor.innerHTML;
 updatePreview();
}
function rememberMessageSelection(editor){
 const selection=window.getSelection();
 if(selection&&selection.rangeCount&&editor&&editor.contains(selection.anchorNode)&&editor.contains(selection.focusNode)){
  messageSelectionRange=selection.getRangeAt(0).cloneRange();
 }
}
function restoreMessageSelection(editor){
 editor.focus();
 if(!messageSelectionRange)return;
 try{
  if(!editor.contains(messageSelectionRange.startContainer)||!editor.contains(messageSelectionRange.endContainer))return;
  const selection=window.getSelection();selection.removeAllRanges();selection.addRange(messageSelectionRange);
 }catch(_){}
}
function syncMessageEditor(){
 const editor=$('#messageEditor'),form=$('#campaignForm');
 if(!editor||!form)return;
 form.elements.message.value=editor.innerHTML;
 rememberMessageSelection(editor);
 updatePreview();
}
async function reloadSavedMessages(form,selectedId){
 const data=await api('/saved-messages');
 savedMessagesCache=data.messages||[];
 const select=$('#savedMessageSelect');
 if(select){
  select.innerHTML='<option value="">Saved messages…</option>'+savedMessagesCache.map(m=>'<option value="'+escapeHtml(m.id)+'">'+escapeHtml(m.name)+'</option>').join('')+'<option value="__new_message__">＋ New message</option>';
  select.value=selectedId||'';
 }
 selectedSavedMessageId=selectedId||'';
 if(form&&form.elements.savedMessageId)form.elements.savedMessageId.value=selectedSavedMessageId;
 const remove=$('#deleteSavedMessage');
 if(remove)remove.disabled=!selectedSavedMessageId;
 const save=$('#saveMessageButton');
 if(save)save.textContent=selectedSavedMessageId?'Update saved message':'Save message';
}
async function saveCurrentMessage(form){
 const editor=$('#messageEditor');
 if(!editor||!editor.innerText.trim()){toast('Write a message before saving it.');editor?.focus();return;}
 const current=savedMessagesCache.find(m=>m.id===selectedSavedMessageId);
 const name=current?current.name:window.prompt('Name this saved message:','My custom message');
 if(!name||!String(name).trim())return;
 const payload={name:String(name).trim(),contentHtml:editor.innerHTML};
 const path=current?'/saved-messages/'+encodeURIComponent(current.id):'/saved-messages';
 try{
  const result=await api(path,{method:current?'PUT':'POST',body:JSON.stringify(payload)});
  await reloadSavedMessages(form,result.message.id);
  if(result.message.content_html)setMessageEditorContent(result.message.content_html);
  form.elements.message.value=editor.innerHTML;
  saveDraft(form);
  toast(current?'Saved message updated.':'Message saved to your library.');
 }catch(error){toast(error.message);}
}

async function showOutreach(){
 const [brandData,senderData]=await Promise.all([api('/brand-assets'),api('/sender-profiles')]);
 const profile=brandData.profile||null,senderProfiles=senderData.profiles||[];
 const templateData=await api('/email-templates');
 emailTemplatesCache=templateData.templates||[];
 const messageData=await api('/saved-messages');
 savedMessagesCache=messageData.messages||[];
 selectedSavedMessageId='';
 automaticProfileSize=0;
 attachmentBudgetBytes=Number(brandData.attachmentBudgetBytes||17*1024*1024);
 $('#pageContent').innerHTML=
 '<div class="welcome compose-welcome"><div><div class="kicker">EMAIL WORKSPACE / COMPOSE</div><h2>Write once. Send individually.</h2><p>Gmail-style composition with private delivery, saved drafts and real file attachments.</p></div><div class="draft-indicator"><i></i><span id="draftStatus">Draft ready</span></div></div>'+
 '<div class="compose-layout"><section class="compose-card"><form id="campaignForm">'+
 '<div class="compose-head"><span>✉ &nbsp; New message</span><small>ONE-TO-ONE DELIVERY</small></div>'+
 '<div class="compose-fields"><div class="compose-row"><label>Campaign</label><input name="name" required maxlength="100" placeholder="e.g. Export freight introduction"></div>'+
 '<div class="compose-row"><label>Send from</label><select name="senderProfileId" required>'+senderProfiles.map(p=>'<option value="'+escapeHtml(p.id)+'" '+(Number(p.is_default)===1?'selected':'')+'>'+escapeHtml((p.provider==='zoho'?'Zoho':'Gmail')+' · '+p.sender_address+(Number(p.is_default)===1?' · default':''))+'</option>').join('')+'</select><small>Choose the saved mailbox for this campaign. The selection stays attached to the campaign.</small></div>'+
 '<div class="compose-row"><label>To</label><input name="recipients" required placeholder="Add email addresses, separated by commas"><small id="recipientCount">0 / 100</small></div>'+
 '<div class="compose-row"><label>Subject</label><input name="subject" required maxlength="180" placeholder="A logistics enquiry from Airvox Logistics"></div></div>'+
 '<div class="compose-toolbar compose-message-toolbar"><span>MESSAGE</span><select id="messageTemplate"><option value="">Quick text…</option><option value="intro">Freight introduction</option><option value="followup">Business follow-up</option><option value="quote">Quote follow-up</option></select><select name="savedMessageId" id="savedMessageSelect"><option value="">Saved messages…</option>'+savedMessagesCache.map(m=>'<option value="'+escapeHtml(m.id)+'">'+escapeHtml(m.name)+'</option>').join('')+'<option value="__new_message__">＋ New message</option></select><button class="btn btn-light btn-small" id="saveMessageButton" type="button">Save message</button><button class="btn btn-light btn-small" id="deleteSavedMessage" type="button" disabled>Delete</button><span>DESIGN</span><select name="emailTemplateId" id="emailDesignTemplate">'+emailTemplatesCache.map(t=>'<option value="'+escapeHtml(t.id)+'" '+(Number(t.is_default)===1?'selected':'')+'>'+escapeHtml(t.name)+(Number(t.is_default)===1?' · default':'')+'</option>').join('')+(currentUser&&currentUser.role==='admin'?'<option value="__create_new_template__">＋ Create new template…</option>':'')+'</select></div>'+
 '<div class="message-format-toolbar" id="messageFormatToolbar"><span>FORMAT</span><button type="button" data-message-command="bold" title="Bold"><b>B</b></button><button type="button" data-message-command="italic" title="Italic"><i>I</i></button><button type="button" data-message-command="underline" title="Underline"><u>U</u></button><button type="button" data-message-command="strikeThrough" title="Strikethrough">S</button><i class="format-divider"></i><button type="button" data-message-command="insertUnorderedList" title="Bullet list">• List</button><button type="button" data-message-command="insertOrderedList" title="Numbered list">1. List</button><select id="messageBlockStyle" aria-label="Text style"><option value="P">Paragraph</option><option value="H2">Heading</option><option value="H3">Subheading</option><option value="BLOCKQUOTE">Quote</option></select><select id="messageFontSize" aria-label="Font size"><option value="2">Small</option><option value="3" selected>Normal</option><option value="4">Large</option><option value="5">Extra large</option></select><input id="messageTextColor" type="color" value="#f26722" title="Text colour" aria-label="Text colour"><i class="format-divider"></i><button type="button" data-message-command="createLink" title="Insert link">Link</button><button type="button" data-message-command="justifyLeft" title="Align left">Left</button><button type="button" data-message-command="justifyCenter" title="Align centre">Centre</button><button type="button" data-message-command="justifyRight" title="Align right">Right</button><button type="button" data-message-command="insertHorizontalRule" title="Insert divider">―</button><button type="button" data-message-command="removeFormat" title="Clear formatting">Clear</button><button type="button" data-message-command="undo" title="Undo">↶</button><button type="button" data-message-command="redo" title="Redo">↷</button></div>'+
 '<div class="field compose-body"><div class="message-editor-shell"><div id="messageEditor" class="message-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Custom email message" data-placeholder="Write your email message here..."></div><textarea name="message" id="messageHtmlInput" hidden></textarea></div><div class="message-editor-note">Formatting is preserved in the preview and delivered email. Use Save message to keep a reusable copy in your library.</div></div>'+
 '<details class="compose-more"><summary>More options <small>CTA · document link · open tracking</small></summary><div class="compose-more-grid"><div class="field"><label>CTA label<input name="ctaLabel" maxlength="80" placeholder="View our services"></label></div><div class="field"><label>CTA URL<input name="ctaUrl" placeholder="https://airvoxlogistics.co.in"></label></div><div class="field full"><label>Document / catalogue link<input name="attachmentUrl" placeholder="https://..."></label></div><label class="consent full"><input type="checkbox" name="trackOpens"><span>Enable optional open tracking. Image loads can be inaccurate.</span></label></div></details>'+
 '<div class="compose-attach"><div class="inline-note">✈ &nbsp; <b>Airvox Logistics company profile:</b> '+(profile?'profile link included · '+sizeLabel(automaticProfileSize):'not uploaded yet · an administrator must add it in Email Settings before campaigns can send')+'</div><label class="attach-picker" for="attachmentPicker">📎 &nbsp; Attach files</label><input id="attachmentPicker" type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv,.txt" multiple hidden><span id="attachmentHint">0 / 4 optional files</span><div id="attachmentList" class="attachment-list"></div><small>PDF, images, Word, Excel, CSV or TXT · max 10 MB each · optional attachment allowance is provider-aware; company profile is linked</small></div>'+
 '<div class="compose-consent"><label class="consent"><input type="checkbox" name="consentConfirmed" required><span>I confirm each recipient has agreed to receive this communication or a valid existing business relationship permits it. No scraped, purchased or unsolicited bulk lists.</span></label></div>'+
 '<div class="compose-actions"><button class="btn btn-primary compose-send" type="submit">Send individual emails ↗</button><button class="btn btn-light" type="reset">Clear draft</button><small>🔒 Private recipient delivery · unsubscribe enabled</small></div></form></section>'+
 '<aside class="compose-preview"><div class="preview-title"><div><div class="kicker">LIVE PREVIEW</div><h3>Recipient view</h3></div><span>● LIVE</span></div><iframe id="messagePreview" class="email-preview-frame" sandbox="" title="Recipient email preview"></iframe><div class="preview-tip">✦ Choose a saved design or build a new one in Email Templates.</div><div class="preview-tip">◷ Draft text and attachments are saved in this browser, including after refresh.</div></aside></div>';
 const form=$('#campaignForm');
 await restoreDraft(form);
 form.addEventListener('input',()=>saveDraft(form));
 form.addEventListener('change',e=>{
  if(e.target.id==='attachmentPicker'){
   addAttachments(Array.from(e.target.files||[]));e.target.value='';
   persistFiles().then(()=>saveDraft(form)).catch(()=>toast('Could not save attachments in this browser.'));
   updatePreview();return;
  }
  saveDraft(form);updatePreview();
 });
 form.elements.recipients.addEventListener('input',updateRecipients);
 form.elements.subject.addEventListener('input',updatePreview);
 const editor=$('#messageEditor');
 editor.addEventListener('input',syncMessageEditor);
 editor.addEventListener('keyup',()=>rememberMessageSelection(editor));
 editor.addEventListener('mouseup',()=>rememberMessageSelection(editor));
 editor.addEventListener('blur',()=>rememberMessageSelection(editor));
 editor.addEventListener('paste',event=>{
  event.preventDefault();
  const text=event.clipboardData?event.clipboardData.getData('text/plain'):'';
  document.execCommand('insertText',false,text);
  syncMessageEditor();saveDraft(form);
 });
 const formatToolbar=$('#messageFormatToolbar');
 formatToolbar.addEventListener('mousedown',event=>{rememberMessageSelection(editor);if(event.target.closest('button'))event.preventDefault();});
 formatToolbar.addEventListener('click',event=>{
  const button=event.target.closest('[data-message-command]');if(!button)return;
  const command=button.dataset.messageCommand;restoreMessageSelection(editor);
  if(command==='createLink'){
   const url=window.prompt('Enter a secure link (https:// or mailto:):','https://');
   if(!url)return;
   if(!/^(https:\/\/|mailto:)/i.test(url.trim())){toast('Use an https:// or mailto: link.');return;}
   document.execCommand(command,false,url.trim());
  }else document.execCommand(command,false,null);
  syncMessageEditor();saveDraft(form);
 });
 $('#messageBlockStyle').addEventListener('change',event=>{restoreMessageSelection(editor);document.execCommand('formatBlock',false,event.target.value);syncMessageEditor();saveDraft(form);});
 $('#messageFontSize').addEventListener('change',event=>{restoreMessageSelection(editor);document.execCommand('fontSize',false,event.target.value);syncMessageEditor();saveDraft(form);});
 $('#messageTextColor').addEventListener('change',event=>{restoreMessageSelection(editor);document.execCommand('foreColor',false,event.target.value);syncMessageEditor();saveDraft(form);});
 $('#savedMessageSelect').addEventListener('change',function(){
  const value=this.value,previous=selectedSavedMessageId;
  if(value==='__new_message__'){
   if(editor.innerText.trim()&&!window.confirm('Start a new blank message? The current message text will be replaced in this composer.')){this.value=previous;return;}
   selectedSavedMessageId='';this.value='';form.elements.savedMessageId.value='';
   setMessageEditorContent('');saveDraft(form);
   $('#deleteSavedMessage').disabled=true;$('#saveMessageButton').textContent='Save message';
   return;
  }
  if(!value){selectedSavedMessageId='';form.elements.savedMessageId.value='';saveDraft(form);$('#deleteSavedMessage').disabled=true;$('#saveMessageButton').textContent='Save message';return;}
  const saved=savedMessagesCache.find(m=>m.id===value);if(!saved){this.value=previous;return;}
  if(editor.innerText.trim()&&value!==previous&&!window.confirm('Replace the current message with this saved message?')){this.value=previous;return;}
  selectedSavedMessageId=value;form.elements.savedMessageId.value=value;
  setMessageEditorContent(saved.content_html);saveDraft(form);
  $('#deleteSavedMessage').disabled=false;$('#saveMessageButton').textContent='Update saved message';
 });
 $('#saveMessageButton').addEventListener('click',()=>saveCurrentMessage(form));
 $('#deleteSavedMessage').addEventListener('click',async()=>{
  if(!selectedSavedMessageId)return;
  const saved=savedMessagesCache.find(m=>m.id===selectedSavedMessageId);
  if(!window.confirm('Delete the saved message "'+(saved?saved.name:'')+'"?'))return;
  try{await api('/saved-messages/'+encodeURIComponent(selectedSavedMessageId),{method:'DELETE',body:'{}'});await reloadSavedMessages(form,'');toast('Saved message deleted.');}catch(error){toast(error.message);}
 });
 lastSelectedEmailTemplateId=form.elements.emailTemplateId.value;
 form.elements.emailTemplateId.addEventListener('change',async function(){
  if(this.value==='__create_new_template__'){
   this.value=lastSelectedEmailTemplateId||((emailTemplatesCache.find(t=>Number(t.is_default)===1)||emailTemplatesCache[0]||{}).id||'');
   saveDraft(form);
   returnToOutreachAfterTemplateSave=true;
   await navigate('templates');
   openEmailTemplateEditor({id:'',name:'My custom design',html:emailTemplateStarter(),is_default:0},false);
   return;
  }
  lastSelectedEmailTemplateId=this.value;
  saveDraft(form);updatePreview();
 });
 $('#attachmentList').addEventListener('click',e=>{
  const b=e.target.closest('[data-remove-file]');if(!b)return;
  selectedAttachments.splice(Number(b.dataset.removeFile),1);renderAttachments();
  persistFiles().then(()=>saveDraft(form)).catch(()=>toast('Could not update saved attachments.'));
  updatePreview();
 });
 $('#messageTemplate').addEventListener('change',e=>{
  const templates={
   intro:'Hello,\n\nI’m reaching out from Airvox Logistics to introduce our freight services: air freight, ocean freight (FCL/LCL), road transportation, customs clearance and door-to-door solutions.\n\nWould you be open to a short conversation about your current shipping requirements?\n\nRegards,\nAirvox Logistics Team',
   followup:'Hello,\n\nI wanted to follow up on my earlier note about Airvox Logistics. Please let me know if you have upcoming freight requirements or would like a brief overview of our services.\n\nRegards,\nAirvox Logistics Team',
   quote:'Hello,\n\nThank you for considering Airvox Logistics. Please share the origin, destination, cargo details and preferred timeline so our operations team can review the requirement.\n\nRegards,\nAirvox Logistics Team'
  };
  if(!templates[e.target.value])return;
  if(editor.innerText.trim()&&!window.confirm('Replace the current message with this quick text?')){e.target.value='';return;}
  setMessageEditorContent(templates[e.target.value]);selectedSavedMessageId='';form.elements.savedMessageId.value='';$('#savedMessageSelect').value='';$('#deleteSavedMessage').disabled=true;$('#saveMessageButton').textContent='Save message';e.target.value='';saveDraft(form);
 });
 form.addEventListener('submit',submitCampaign);
 form.addEventListener('reset',()=>window.setTimeout(()=>{clearDraft();editor.innerHTML='';selectedSavedMessageId='';if($('#savedMessageSelect'))$('#savedMessageSelect').value='';if($('#deleteSavedMessage'))$('#deleteSavedMessage').disabled=true;if($('#saveMessageButton'))$('#saveMessageButton').textContent='Save message';syncMessageEditor();updateRecipients();updatePreview();},0));
 updateRecipients();updatePreview();
}
function splitRecipients(value) {
  return Array.from(new Set(String(value || '').split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean)));
}
function updateRecipients() {
  const form = $('#campaignForm');
  if (!form) return;
  const list = splitRecipients(form.elements.recipients.value);
  $('#recipientCount').textContent = list.length + ' / 100 recipients' + (list.length > 100 ? ' · limit exceeded' : '');
}
function updatePreview(){
 const form=$('#campaignForm');if(!form)return;
 const subject=form.elements.subject.value.trim(),message=form.elements.message.value.trim(),frame=$('#messagePreview');
 if(!frame)return;
 const selected=emailTemplatesCache.find(t=>t.id===form.elements.emailTemplateId.value)||emailTemplatesCache.find(t=>Number(t.is_default)===1)||emailTemplatesCache[0];
 if(!selected){frame.srcdoc='<p style="font-family:Arial;padding:24px">No email design is available.</p>';return;}
 frame.srcdoc=emailTemplatePreviewHtml(selected.html,subject,message);
}

async function submitCampaign(event){
 event.preventDefault();const form=event.currentTarget,emails=splitRecipients(form.elements.recipients.value);
 if(!emails.length||emails.length>100){toast('Enter between 1 and 100 unique addresses.');return;}
 if(!$('#messageEditor')?.innerText.trim()){toast('Write a message before sending.');$('#messageEditor')?.focus();return;}
 if(!form.elements.consentConfirmed.checked){toast('Confirm recipient permission before sending.');return;}
 const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Queueing emails…';
 try{
  const data=new FormData();
  data.set('name',form.elements.name.value.trim());data.set('subject',form.elements.subject.value.trim());data.set('message',form.elements.message.value.trim());
  data.set('recipients',JSON.stringify(emails));data.set('senderProfileId',form.elements.senderProfileId.value);data.set('ctaLabel',form.elements.ctaLabel.value.trim());data.set('ctaUrl',form.elements.ctaUrl.value.trim());
  data.set('attachmentUrl',form.elements.attachmentUrl.value.trim());data.set('templateId',form.elements.emailTemplateId.value);data.set('consentConfirmed',form.elements.consentConfirmed.checked?'true':'false');data.set('trackOpens',form.elements.trackOpens.checked?'true':'false');
  selectedAttachments.forEach(file=>data.append('attachments',file,file.name));
  const response=await fetch('/api/campaigns',{method:'POST',credentials:'same-origin',body:data});
  let result={};try{result=await response.json();}catch(_){}
  if(!response.ok)throw new Error(result.error||('Request failed ('+response.status+')'));
  toast('Campaign queued for '+result.total+' individual emails.');
  await clearDraft();form.reset();await navigate('campaigns');
 }catch(error){toast(error.message);}
 finally{button.disabled=false;button.textContent='Send individual emails ↗';}
}
async function showCampaigns() {
  const data = await api('/campaigns');
  const campaigns = data.campaigns || [];
  const isAdmin = currentUser && currentUser.role === 'admin';
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">OUTREACH ACTIVITY</div><h2>Campaign history</h2><p>Delivery and optional open-detection status for each campaign.</p></div><button class="btn btn-primary" data-page="outreach">＋ New campaign</button></div>' +
    (isAdmin ? '<div class="mail-note">Admin cleanup: completed or failed campaigns can be permanently deleted with their stored recipient and attachment records. Opt-out records are kept separately.</div>' : '') +
    '<div class="panel"><div class="panel-head"><h3>All campaigns</h3><span class="muted">' + campaigns.length + ' RECORDS</span></div>' +
    (campaigns.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>CAMPAIGN</th><th>RECIPIENTS</th><th>SENT</th><th>OPENED</th><th>FAILED</th><th>STATUS</th><th>CREATED</th><th>ACTIONS</th></tr></thead><tbody>' +
      campaigns.map(function (c) {
        const canDelete = isAdmin && ['completed', 'failed'].includes(String(c.status));
        return '<tr><td><b>' + escapeHtml(c.name) + '</b><br><span class="muted">' + escapeHtml(c.subject) + '</span></td><td>' + Number(c.total_recipients || 0) + '</td><td>' + Number(c.sent_count || 0) + '</td><td>' + (c.track_opens ? Number(c.opened_count || 0) + ' / ' + Number(c.total_recipients || 0) : 'Off') + '</td><td>' + Number(c.failed_count || 0) + '</td><td>' + pill(c.status) + '</td><td>' + escapeHtml(new Date(c.created_at).toLocaleDateString()) + '</td><td><div class="campaign-row-actions"><button class="btn btn-light btn-small" data-action="campaign-detail" data-id="' + escapeHtml(c.id) + '">Recipients</button>' + (canDelete ? '<button class="btn btn-danger btn-small" data-action="campaign-delete" data-id="' + escapeHtml(c.id) + '">Delete</button>' : '') + '</div></td></tr>';
      }).join('') +
    '</tbody></table></div>' : '<div class="empty">No campaigns yet. Start by writing a relevant message for approved recipients.</div>') + '</div>';
}
async function showCampaignDetail(campaignId) {
  const data = await api('/campaigns/' + encodeURIComponent(campaignId));
  const campaign = data.campaign || {};
  const recipients = data.recipients || [];
  const attachments = data.attachments || [];
  const opened = recipients.filter(function (r) { return !!r.first_opened_at; }).length;
  const canDelete = currentUser && currentUser.role === 'admin' && ['completed', 'failed'].includes(String(campaign.status));
  const pendingCount = recipients.filter(function (r) { return r.status === 'pending'; }).length;
  const canResume = currentUser && currentUser.role === 'admin' && campaign.status === 'sending' && pendingCount > 0;
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">RECIPIENT DELIVERY</div><h2>' + escapeHtml(campaign.name || 'Campaign details') + '</h2><p>' + escapeHtml(campaign.subject || '') + '</p></div><div class="campaign-header-actions"><button class="btn btn-light" data-page="campaigns">← All campaigns</button>' + (canResume ? '<button class="btn btn-primary btn-small" data-action="campaign-resume" data-id="' + escapeHtml(campaign.id) + '">Resume ' + pendingCount + ' pending</button>' : '') + (canDelete ? '<button class="btn btn-danger btn-small" data-action="campaign-delete" data-id="' + escapeHtml(campaign.id) + '">Delete campaign</button>' : '') + '</div></div>' +
    '<div class="stats">' +
      '<div class="stat"><div class="stat-top">RECIPIENTS</div><strong>' + recipients.length + '</strong><small>Individual messages</small></div>' +
      '<div class="stat"><div class="stat-top">SENT</div><strong>' + Number(campaign.sent_count || 0) + '</strong><small>Accepted by the SMTP server</small></div>' +
      '<div class="stat"><div class="stat-top">OPEN DETECTED</div><strong>' + (campaign.track_opens ? opened : 'Off') + '</strong><small>' + (campaign.track_opens ? 'Image-load signals only' : 'Tracking disabled') + '</small></div>' +
    '</div>' +
    (attachments.length ? '<div class="panel"><div class="panel-head"><h3>Files sent</h3><span class="muted">' + attachments.length + ' ATTACHMENTS</span></div><div class="sent-attachment-list">' + attachments.map(function (file) { return '<div>📎 <b>' + escapeHtml(file.filename) + '</b><small>' + sizeLabel(Number(file.size_bytes || 0)) + '</small></div>'; }).join('') + '</div></div>' : '') +
    '<div class="panel"><div class="panel-head"><h3>Recipient status</h3><span class="muted">' + recipients.length + ' CONTACTS</span></div>' +
    (recipients.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>EMAIL</th><th>DELIVERY</th><th>OPEN DETECTION</th><th>FIRST DETECTED</th></tr></thead><tbody>' +
      recipients.map(function (r) { const openedAt = r.first_opened_at ? new Date(r.first_opened_at).toLocaleString() : 'Not detected'; const openState = campaign.track_opens ? (r.first_opened_at ? '<span class="status completed">OPEN DETECTED</span>' : '<span class="status new">NOT DETECTED</span>') : '<span class="muted">Off</span>'; return '<tr><td><b>' + escapeHtml(r.email) + '</b></td><td>' + pill(r.status) + '</td><td>' + openState + '</td><td>' + escapeHtml(openedAt) + '</td></tr>'; }).join('') +
    '</tbody></table></div>' : '<div class="empty">No recipients are recorded for this campaign.</div>') +
    '<div class="mail-note">“Open detected” means the email image was loaded. It is not proof that the recipient read the message. Mail privacy proxies can create automatic or missed detections.</div></div>';
}
async function showTeamManagement() {
  const data = await api('/team');
  const members = data.members || [];
  const credential = latestCredential;
  latestCredential = null;
  const credentialPanel = credential
    ? '<div class="panel credential-panel"><div class="panel-head"><h3>Temporary sign-in details</h3><span class="status queued">SHOW ONCE</span></div><p class="muted credential-note">Copy these credentials and share them privately with the employee. The temporary password will not be shown again after leaving this page.</p><div class="form-grid"><div class="field"><label>Staff username<input readonly value="' + escapeHtml(credential.username) + '"></label></div><div class="field"><label>Temporary password<input id="temporaryPasswordValue" readonly value="' + escapeHtml(credential.temporaryPassword) + '"></label></div></div><div class="form-actions"><button class="btn btn-primary" data-action="copy-temp-password" data-value="' + escapeHtml(credential.temporaryPassword) + '">Copy temporary password</button></div></div>'
    : '';
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">ACCESS CONTROL</div><h2>Manage your team</h2><p>Create individual staff logins and control access to the AIRVOX workspace.</p></div><span class="status completed">' + members.filter(function (m) { return Number(m.is_active) === 1; }).length + ' ACTIVE</span></div>' +
    credentialPanel +
    '<div class="panel"><div class="panel-head"><h3>Create a staff account</h3><span class="muted">STAFF ROLE ONLY</span></div><form id="staffCreateForm"><div class="form-grid"><div class="field"><label>Employee name<input name="displayName" required maxlength="80" placeholder="e.g. Rahul Sharma"></label></div><div class="field"><label>Staff username<input name="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autocomplete="off" placeholder="e.g. rahul"></label></div></div><div class="mail-note">A secure temporary password will be generated automatically. The employee must create a new password the first time they sign in. Usernames are not email inboxes.</div><div class="form-actions"><button class="btn btn-primary" type="submit">＋ Create staff account</button></div></form></div>' +
    '<div class="panel"><div class="panel-head"><h3>Staff accounts</h3><span class="muted">' + members.length + ' TOTAL</span></div>' +
    (members.length ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>EMPLOYEE</th><th>USERNAME</th><th>STATUS</th><th>CREATED</th><th>ACTIONS</th></tr></thead><tbody>' +
      members.map(function (m) {
        const active = Number(m.is_active) === 1;
        return '<tr><td><b>' + escapeHtml(m.display_name || 'Staff member') + '</b></td><td>' + escapeHtml(m.username || '') + '</td><td>' + (active ? '<span class="status completed">ACTIVE</span>' : '<span class="status failed">DISABLED</span>') + '</td><td>' + escapeHtml(m.created_at ? new Date(m.created_at).toLocaleDateString() : '—') + '</td><td><div class="team-actions"><button class="btn btn-light btn-small" data-action="team-reset" data-id="' + escapeHtml(m.id) + '">Reset password</button><button class="btn btn-light btn-small" data-action="team-toggle" data-id="' + escapeHtml(m.id) + '" data-status="' + (active ? 'active' : 'inactive') + '">' + (active ? 'Disable' : 'Activate') + '</button></div></td></tr>';
      }).join('') +
    '</tbody></table></div>' : '<div class="empty">No staff accounts yet. Create the first employee login above.</div>') + '</div>';
  $('#staffCreateForm').addEventListener('submit', createStaffAccount);
}
async function createStaffAccount(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const payload = { displayName: String(values.get('displayName') || '').trim(), username: String(values.get('username') || '').trim().toLowerCase() };
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Creating account...';
  try {
    const result = await api('/team', { method: 'POST', body: JSON.stringify(payload) });
    latestCredential = { username: result.member.username, temporaryPassword: result.temporaryPassword };
    await showTeamManagement();
    toast('Staff login created. Copy the temporary password above.');
  } catch (error) {
    toast(error.message);
    button.disabled = false;
    button.textContent = '＋ Create staff account';
  }
}


function emailTemplateStarter() {
 return '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{subject}}</title></head>\n<body style="margin:0;padding:24px;background:#f3f5f7;font-family:Arial,Helvetica,sans-serif;color:#10233e">\n<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:640px;margin:auto;background:#fff"><tr><td style="padding:28px">\n<img src="{{logo_src}}" alt="Airvox Logistics" width="140" style="display:block;max-width:100%;height:auto">\n<h1 style="margin:28px 0 12px;color:#10233e">Your headline goes here.</h1>\n<p style="color:#536176;line-height:1.7">{{body_html}}</p>\n{{cta_html}}\n{{attachments_html}}\n<div style="height:48px"></div>\n<p style="font-size:10px;color:#94a0ad">{{unsubscribe_html}}</p>\n</td></tr></table>\n{{tracking_pixel}}\n</body></html>';
}
function emailTemplatePreviewHtml(source, subject, body) {
 const bodyHtml=previewMessageHtml(body||'Preview message from Airvox Logistics.');
 const cta='<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="padding:12px 18px;background:#f26722;border-radius:6px;color:#fff;font-weight:bold">Discuss Your Shipment →</td></tr></table>';
 const attachment='<div style="padding:13px;background:#f4f6f8;border:1px solid #e4e8ed"><b>Company Profile</b><br><span style="font-size:12px;color:#68778b">Explore our services, network and capabilities in detail.</span></div>';
 const values={
  '{{subject}}':escapeHtml(subject||'Your subject'),
  '{{body_html}}':bodyHtml,
  '{{logo_src}}':'https://airvoxlogistics.co.in/assets/logo_hq.png',
  '{{cta_html}}':cta,
  '{{attachment_url_html}}':'',
  '{{attachments_html}}':attachment,
  '{{unsubscribe_html}}':'<a href="#" style="color:#68778b">Unsubscribe</a>',
  '{{tracking_pixel}}':''
 };
 return String(source||'').replace(/\{\{(subject|body_html|logo_src|cta_html|attachment_url_html|attachments_html|unsubscribe_html|tracking_pixel)\}\}/g,token=>values[token]||'');
}
async function showEmailTemplates() {
 const data=await api('/email-templates');
 emailTemplatesCache=data.templates||[];
 const cards=emailTemplatesCache.map(t=>{
  const builtin=Number(t.is_builtin)===1,isDefault=Number(t.is_default)===1;
  const growthDesign=t.id==='builtin-airvox-growth';
  const cardLabel=growthDesign?'MARKETING DESIGN':(builtin?'STARTER DESIGN':'CUSTOM DESIGN');
  const cardDescription=growthDesign
   ?'An edge-to-edge white design with a custom freight route graphic, bold navy hero, clean service grid and compact contact footer.'
   :(builtin?'The original clean Airvox Logistics design with the company logo, message, services and contact details.':'Your saved custom HTML email design.');
  return '<article class="template-card"><div class="template-card-top"><div><div class="template-card-kicker">'+cardLabel+'</div><h3>'+escapeHtml(t.name)+'</h3></div>'+(isDefault?'<span class="template-default">DEFAULT</span>':'')+'</div><p>'+cardDescription+'</p><div class="template-card-actions"><button class="btn btn-light btn-small" data-template-edit="'+escapeHtml(t.id)+'"> '+(builtin?'Duplicate & edit':'Edit HTML')+' </button>'+(isDefault?'':'<button class="btn btn-light btn-small" data-template-default="'+escapeHtml(t.id)+'">Set default</button>')+(builtin?'':'<button class="btn btn-danger btn-small" data-template-delete="'+escapeHtml(t.id)+'">Delete</button>')+'</div></article>';
 }).join('');
 $('#pageContent').innerHTML=
  '<div class="welcome"><div><div class="kicker">DESIGN WORKSPACE</div><h2>Email templates</h2><p>Save multiple designs, build a fresh layout in HTML, and pick a design for every campaign.</p></div><button class="btn btn-primary" id="createEmailTemplate">＋ Create custom template</button></div>'+
  '<div class="template-info"><b>One campaign, one design snapshot.</b><span>Editing a saved template later will not change emails already queued or sent.</span></div>'+
  '<div class="template-grid">'+cards+'</div>'+
  '<div class="panel template-guide"><div class="panel-head"><h3>Build your own design</h3><span class="muted">HTML EMAIL EDITOR</span></div><p>Start from the Airvox Logistics layout or write a completely new HTML email. Use the live preview before saving.</p><div class="template-tokens"><b>Available placeholders</b><code>{{subject}}</code><code>{{body_html}}</code><code>{{logo_src}}</code><code>{{cta_html}}</code><code>{{attachment_url_html}}</code><code>{{attachments_html}}</code><code>{{unsubscribe_html}}</code><code>{{tracking_pixel}}</code></div></div>';
 $('#pageContent').addEventListener('click',async function(event){
  const edit=event.target.closest('[data-template-edit]');
  if(edit){const t=emailTemplatesCache.find(x=>x.id===edit.dataset.templateEdit);if(t)openEmailTemplateEditor(t,Number(t.is_builtin)===1);return;}
  const makeDefault=event.target.closest('[data-template-default]');
  if(makeDefault){try{await api('/email-templates/default',{method:'PUT',body:JSON.stringify({id:makeDefault.dataset.templateDefault})});toast('Default email design updated.');await showEmailTemplates();}catch(error){toast(error.message);}return;}
  const remove=event.target.closest('[data-template-delete]');
  if(remove){if(!window.confirm('Delete this saved email template? Existing campaigns will remain unchanged.'))return;try{await api('/email-templates/'+encodeURIComponent(remove.dataset.templateDelete),{method:'DELETE',body:'{}'});toast('Template deleted.');await showEmailTemplates();}catch(error){toast(error.message);}return;}
 });
 $('#createEmailTemplate').addEventListener('click',function(){openEmailTemplateEditor({id:'',name:'My custom design',html:emailTemplateStarter(),is_default:0},false);});
}
function openEmailTemplateEditor(template,duplicate) {
 const editingId=duplicate?'':template.id;
 const initialName=duplicate?(template.name==='Airvox Logistics Minimal'?'Airvox Logistics Minimal Custom':template.name+' Copy'):template.name;
 $('#pageContent').innerHTML=
  '<div class="welcome"><div><div class="kicker">CUSTOM EMAIL DESIGN</div><h2>'+(editingId?'Edit template':'Create a custom template')+'</h2><p>Write your own email HTML, keep the unsubscribe placeholder, and preview before saving.</p></div><button class="btn btn-light" id="backToTemplates">← All templates</button></div>'+
  '<form id="emailTemplateEditor" class="template-editor-form"><div class="panel"><div class="form-grid"><div class="field"><label>Template name<input name="name" maxlength="60" required value="'+escapeHtml(initialName)+'"></label></div><label class="consent template-default-check"><input type="checkbox" name="isDefault" '+(Number(template.is_default)===1?'checked':'')+'><span>Make this my default design for new campaigns</span></label></div></div>'+
  '<div class="template-editor-layout"><section class="panel template-code-panel"><div class="panel-head"><h3>HTML source</h3><span class="muted">MAX 50 KB</span></div><textarea name="html" id="emailTemplateSource" class="template-code" spellcheck="false" required>'+escapeHtml(template.html||emailTemplateStarter())+'</textarea><div class="template-editor-foot"><span>Use table layouts and inline CSS for best Gmail compatibility.</span><button class="btn btn-primary" type="submit">Save template ↗</button></div></section>'+
  '<aside class="panel template-preview-panel"><div class="panel-head"><h3>Live preview</h3><span class="status completed">SANDBOXED</span></div><iframe id="emailTemplatePreview" class="template-preview-frame" sandbox="" title="Email template preview"></iframe><p class="mail-note">Preview uses sample message text. Images may load from their hosted URL.</p></aside></div></form>';
 $('#backToTemplates').addEventListener('click',function(){
  if(returnToOutreachAfterTemplateSave){returnToOutreachAfterTemplateSave=false;navigate('outreach');}
  else showEmailTemplates();
 });
 const form=$('#emailTemplateEditor'),source=$('#emailTemplateSource'),frame=$('#emailTemplatePreview');
 function refreshPreview(){frame.srcdoc=emailTemplatePreviewHtml(source.value,'Move Your Business Globally.','Hello,\\n\\nWe help businesses move cargo by air, ocean and land, with customs clearance support.');}
 source.addEventListener('input',refreshPreview);
 refreshPreview();
 form.addEventListener('submit',async function(event){
  event.preventDefault();
  const button=form.querySelector('button[type="submit"]'),payload={name:form.elements.name.value.trim(),html:form.elements.html.value,isDefault:form.elements.isDefault.checked};
  button.disabled=true;button.textContent='Saving design...';
  try{
   const path=editingId?'/email-templates/'+encodeURIComponent(editingId):'/email-templates';
   const saved=await api(path,{method:editingId?'PUT':'POST',body:JSON.stringify(payload)});
   toast('Email template saved. You can select it in Email Outreach.');
   if(returnToOutreachAfterTemplateSave){
    returnToOutreachAfterTemplateSave=false;
    await navigate('outreach');
    const outreachForm=$('#campaignForm');
    if(outreachForm&&saved.template&&saved.template.id){
     outreachForm.elements.emailTemplateId.value=saved.template.id;
     lastSelectedEmailTemplateId=saved.template.id;
     saveDraft(outreachForm);updatePreview();
    }
   }else await showEmailTemplates();
  }catch(error){toast(error.message);button.disabled=false;button.textContent='Save template ↗';}
 });
}

async function showSettings() {
  const [senderData,brandData] = await Promise.all([api('/sender-profiles'),api('/brand-assets')]);
  const profiles = senderData.profiles || [];
  window.__airvoxSenderProfiles=profiles;
  const profile = brandData.profile || null;
  automaticProfileSize = 0;
  attachmentBudgetBytes = Number(brandData.attachmentBudgetBytes || 17 * 1024 * 1024);
  const isAdmin = currentUser && currentUser.role === 'admin';
  const profileCards = profiles.length ? profiles.map(function(p){
    const providerName = p.provider === 'zoho' ? 'Zoho Mail' : 'Google / Gmail';
    return '<article class="sender-profile-card"><div class="sender-profile-main"><span class="sender-provider-mark '+(p.provider==='zoho'?'zoho':'gmail')+'">'+(p.provider==='zoho'?'Z':'G')+'</span><div><b>'+escapeHtml(providerName)+'</b><small>'+escapeHtml(p.sender_address)+'</small><small>'+escapeHtml(p.smtp_host)+' · '+Number(p.smtp_port||465)+' SSL</small></div><span class="sender-profile-status">'+(Number(p.is_default)===1?'DEFAULT':'SAVED')+'</span></div>' +
      (isAdmin?'<div class="sender-profile-actions"><button class="btn btn-light btn-small" data-sender-profile-action="edit" data-id="'+escapeHtml(p.id)+'">Edit</button><button class="btn btn-light btn-small" data-sender-profile-action="test" data-id="'+escapeHtml(p.id)+'">Test SMTP</button>'+(Number(p.is_default)!==1?'<button class="btn btn-light btn-small" data-sender-profile-action="default" data-id="'+escapeHtml(p.id)+'">Make default</button>':'')+'</div>':'')+
      '</article>';
  }).join('') : '<div class="empty">No sender profiles saved yet. Add Gmail or Zoho Mail below.</div>';
  const initialProvider = profiles.some(p=>p.provider==='gmail') && !profiles.some(p=>p.provider==='zoho') ? 'zoho' : 'gmail';
  const initialHost = initialProvider==='zoho'?'smtp.zoho.com':'smtp.gmail.com';
  $('#pageContent').innerHTML =
    '<div class="welcome"><div><div class="kicker">MAIL CONFIGURATION</div><h2>Email settings</h2><p>Save Gmail and Zoho independently, test each connection, and choose a sender for every campaign.</p></div><span class="status completed">'+profiles.length+' SAVED SENDER'+(profiles.length===1?'':'S')+'</span></div>'+
    '<section class="panel sender-profiles-panel"><div class="panel-head"><div><h3>Saved sender profiles</h3><p class="muted">Each mailbox keeps its own encrypted credentials.</p></div><span class="muted">SMTP · AES-GCM</span></div>'+
      '<div class="sender-profile-list" id="senderProfileList">'+profileCards+'</div></section>'+
    (isAdmin?'<section class="panel sender-editor-panel"><div class="panel-head"><div><h3 id="senderFormTitle">Add another sender</h3><p class="muted">Saving one provider will not overwrite the other.</p></div></div>'+
      '<form id="senderProfileForm"><input type="hidden" name="profileId" value=""><div class="form-grid">'+
      '<div class="field"><label>Mail provider<select name="provider"><option value="'+initialProvider+'">'+(initialProvider==='zoho'?'Zoho Mail':'Google / Gmail')+'</option><option value="'+(initialProvider==='zoho'?'gmail':'zoho')+'">'+(initialProvider==='zoho'?'Google / Gmail':'Zoho Mail')+'</option></select></label></div>'+
      '<div class="field"><label>SMTP server<input name="smtpHost" type="text" list="senderSmtpHosts" required maxlength="80" value="'+initialHost+'" placeholder="smtp.zoho.com"></label><datalist id="senderSmtpHosts"><option value="smtp.zoho.com"><option value="smtppro.zoho.com"><option value="smtp.zoho.in"><option value="smtppro.zoho.in"><option value="smtp.zoho.eu"><option value="smtppro.zoho.eu"></datalist></div>'+
      '<div class="field full"><label>Sender display name<input name="senderName" required maxlength="100" value="Airvox Logistics"></label></div>'+
      '<div class="field full"><label>Sender email address<input name="senderAddress" type="email" required maxlength="254" autocomplete="email" placeholder="your-full-mailbox@example.com"></label></div>'+
      '<div class="field full"><label><span data-sender-password-label>Zoho App Password</span><input name="appPassword" type="password" maxlength="256" autocomplete="new-password" required placeholder="Paste this mailbox app-specific password"></label></div>'+
      '<label class="consent full"><input type="checkbox" name="makeDefault" '+(profiles.length?'':'checked')+'><span>Use this as the default sender for new campaigns.</span></label>'+
      '</div><div class="mail-note" id="senderProviderHint"></div>'+
      '<div class="form-actions"><button class="btn btn-primary" type="submit" id="saveSenderProfileButton">Save sender profile ↗</button><button class="btn btn-light" type="button" id="clearSenderProfileForm">Clear form</button></div>'+
      '<div class="inline-note">App passwords are encrypted before storage. They are never displayed again after saving. Use only mailboxes you control and recipients who have agreed to receive your business communication.</div></form></section>':'')+
    '<section class="panel brand-assets-panel"><div class="panel-head"><h3>Automatic company profile PDF</h3><span class="muted">LINKED IN EVERY EMAIL</span></div>'+
      '<div class="settings-line"><span>Profile status</span><b>'+(profile?'READY · AUTO-LINK ON':'NOT UPLOADED')+'</b></div>'+
      (profile?'<div class="settings-line"><span>Stored file</span><b>Airvox-Logistics-Company-Profile.pdf · '+sizeLabel(profile.size_bytes)+'</b></div><div class="settings-line"><span>Uploaded</span><b>'+escapeHtml(new Date(profile.created_at).toLocaleString())+'</b></div>':'<div class="inline-note">Upload the company profile once. It will be linked automatically in every individual recipient email.</div>')+
      (isAdmin?'<form id="brandAssetForm"><div class="form-grid"><div class="field full"><label>Company profile PDF<input name="profile" type="file" accept=".pdf,application/pdf" required></label></div></div><div class="form-actions"><button class="btn btn-primary" type="submit">'+(profile?'Replace company profile':'Upload company profile')+' ↗</button>'+(profile?'<button class="btn btn-light" type="button" id="removeBrandProfile">Remove profile</button>':'')+'</div><div class="inline-note">PDF only · max 12 MB. Stored in D1 and shared through an HTTPS link in campaign emails. Optional attachments remain provider-limited.</div></form>':'')+
    '</section>';
  const form=$('#senderProfileForm');
  if(form){
    form.addEventListener('submit',saveSenderProfile);
    form.elements.provider.addEventListener('change',syncSenderProfileUI);
    $('#clearSenderProfileForm').addEventListener('click',()=>showSettings());
    syncSenderProfileUI();
  }
  const list=$('#senderProfileList');
  if(list)list.addEventListener('click',handleSenderProfileAction);
  const brandForm=$('#brandAssetForm');
  if(brandForm)brandForm.addEventListener('submit',saveBrandProfile);
  const removeProfile=$('#removeBrandProfile');
  if(removeProfile)removeProfile.addEventListener('click',removeBrandProfile);
}
function syncSenderProfileUI() {
  const form=$('#senderProfileForm');
  if(!form)return;
  const provider=form.elements.provider.value;
  const host=form.elements.smtpHost;
  const editing=!!form.elements.profileId.value;
  if(provider==='zoho'){
    if(!host.value||host.value==='smtp.gmail.com')host.value='smtp.zoho.com';
    host.readOnly=false;host.placeholder='smtp.zoho.com';
    $('#senderProviderHint').innerHTML='<b>Zoho Mail:</b> Use the full Zoho mailbox address and its own app-specific password. Port <b>465 · SSL</b>. Select the exact SMTP host for your Zoho data centre.';
    form.querySelector('[data-sender-password-label]').textContent='Zoho App Password';
    form.elements.appPassword.placeholder=editing?'Leave blank to keep the saved password':'Paste the Zoho app-specific password';
  }else{
    host.value='smtp.gmail.com';host.readOnly=true;host.placeholder='smtp.gmail.com';
    $('#senderProviderHint').innerHTML='<b>Google / Gmail:</b> Use the same full Google account address that generated the 16-character App Password. 2-Step Verification is required. Port <b>465 · SSL</b>. This uses SMTP App Password, not OAuth.';
    form.querySelector('[data-sender-password-label]').textContent='Google App Password';
    form.elements.appPassword.placeholder=editing?'Leave blank to keep the saved password':'Paste the Google App Password';
  }
  form.elements.appPassword.required=!editing;
}
function editSenderProfile(profileId) {
  const profiles=window.__airvoxSenderProfiles||[];
  const profile=profiles.find(p=>p.id===profileId);
  const form=$('#senderProfileForm');
  if(!profile||!form)return;
  form.elements.profileId.value=profile.id;
  form.elements.provider.value=profile.provider;
  form.elements.smtpHost.value=profile.smtp_host;
  form.elements.senderName.value=profile.sender_name;
  form.elements.senderAddress.value=profile.sender_address;
  form.elements.appPassword.value='';
  form.elements.makeDefault.checked=Number(profile.is_default)===1;
  $('#senderFormTitle').textContent='Edit sender profile';
  $('#saveSenderProfileButton').textContent='Update sender profile ↗';
  syncSenderProfileUI();
  form.scrollIntoView({behavior:'smooth',block:'center'});
}
async function handleSenderProfileAction(event){
  const button=event.target.closest('[data-sender-profile-action]');
  if(!button)return;
  const action=button.dataset.senderProfileAction,id=button.dataset.id;
  if(action==='edit'){editSenderProfile(id);return;}
  button.disabled=true;
  try{
    if(action==='test'){
      const result=await api('/sender-profiles/'+encodeURIComponent(id)+'/test',{method:'POST',body:'{}'});
      toast(result.message||'SMTP authentication succeeded. No email was sent.');
    }else if(action==='default'){
      await api('/sender-profiles/'+encodeURIComponent(id)+'/default',{method:'POST',body:'{}'});
      toast('Default sender updated.');
      await showSettings();
    }
  }catch(error){toast(error.message);}
  finally{button.disabled=false;}
}
async function saveBrandProfile(event) {
  event.preventDefault();
  const form=event.currentTarget,file=form.elements.profile.files&&form.elements.profile.files[0];
  if(!file){toast('Choose the company profile PDF.');return;}
  if(file.size>12*1024*1024){toast('The profile PDF must be 12 MB or smaller.');return;}
  const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent='Uploading profile...';
  try{
    const response=await fetch('/api/brand-assets',{method:'PUT',credentials:'same-origin',body:new FormData(form)});
    let result={};try{result=await response.json();}catch(_){}
    if(!response.ok)throw new Error(result.error||('Upload failed ('+response.status+')'));
    toast('Company profile saved. It will be linked in every campaign email.');
    await showSettings();
  }catch(error){toast(error.message);}
  finally{button.disabled=false;button.textContent='Upload company profile ↗';}
}
async function removeBrandProfile() {
  if(!window.confirm('Remove the company profile from automatic email links?'))return;
  try{await api('/brand-assets',{method:'DELETE',body:'{}'});toast('Automatic profile link removed.');await showSettings();}
  catch(error){toast(error.message);}
}
async function saveSenderProfile(event){
  event.preventDefault();
  const form=event.currentTarget,values=new FormData(form);
  const payload={
    id:String(values.get('profileId')||'').trim()||undefined,
    provider:form.elements.provider.value,
    senderName:String(values.get('senderName')||'').trim(),
    senderAddress:String(values.get('senderAddress')||'').trim(),
    smtpHost:form.elements.provider.value==='gmail'?'smtp.gmail.com':String(values.get('smtpHost')||'').trim().toLowerCase(),
    smtpPort:465,
    appPassword:String(values.get('appPassword')||''),
    makeDefault:form.elements.makeDefault.checked
  };
  const button=$('#saveSenderProfileButton');
  button.disabled=true;button.textContent='Saving encrypted profile…';
  try{
    await api('/sender-profiles',{method:'POST',body:JSON.stringify(payload)});
    toast('Sender profile saved independently. Other profiles were not overwritten.');
    await showSettings();
  }catch(error){toast(error.message);}
  finally{button.disabled=false;button.textContent=form.elements.profileId.value?'Update sender profile ↗':'Save sender profile ↗';}
}
async function handleAction(action, id, status, value) {
  if (action === 'campaign-detail') {
    try { await showCampaignDetail(id); }
    catch (error) { toast(error.message); }
    return;
  }
  if (action === 'campaign-resume') {
    const confirmed = window.confirm('Resume the pending recipients? Any recipient currently marked SENDING will be marked FAILED with an uncertain-delivery note and will NOT be resent, to avoid accidental duplicate emails. Check the sender mailbox before manually retrying that address.');
    if (!confirmed) return;
    try {
      const result = await api('/campaigns/' + encodeURIComponent(id) + '/resume', { method: 'POST', body: '{}' });
      toast('Campaign resumed. ' + Number(result.pending || 0) + ' pending recipients re-queued.');
      await showCampaignDetail(id);
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === 'campaign-delete') {
    const confirmed = window.confirm('Permanently delete this completed campaign and its stored recipient/attachment records? This cannot be undone. The unsubscribe and suppression list will remain untouched.');
    if (!confirmed) return;
    try {
      await api('/campaigns/' + encodeURIComponent(id), { method: 'DELETE', body: '{}' });
      toast('Campaign and stored records deleted.');
      await navigate('campaigns');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (action === 'copy-temp-password') {
    try {
      await navigator.clipboard.writeText(value || '');
      toast('Temporary password copied.');
    } catch (_) {
      const input = $('#temporaryPasswordValue');
      if (input) { input.focus(); input.select(); }
      toast('Select the temporary password and copy it manually.');
    }
    return;
  }
  if (action === 'team-reset') {
    if (!window.confirm('Reset this employee password? Their existing sessions will be signed out.')) return;
    try {
      const result = await api('/team/' + encodeURIComponent(id) + '/reset-password', { method: 'POST', body: '{}' });
      latestCredential = { username: result.member.username, temporaryPassword: result.temporaryPassword };
      await showTeamManagement();
      toast('Temporary password reset. Share it privately with the employee.');
    } catch (error) { toast(error.message); }
    return;
  }
  if (action === 'team-toggle') {
    const active = status === 'active';
    if (active && !window.confirm('Disable this account? The employee will be signed out immediately.')) return;
    try {
      await api('/team/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ active: !active }) });
      await showTeamManagement();
      toast(active ? 'Staff account disabled.' : 'Staff account activated.');
    } catch (error) { toast(error.message); }
  }
}
async function logout() {
  try { await api('/logout', { method: 'POST', body: '{}' }); }
  catch (error) { toast(error.message); }
  currentUser = null;
  initialStatus = { initialized: true, authenticated: false };
  renderAuth();
}
boot();