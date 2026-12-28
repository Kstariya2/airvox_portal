import { useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Bell,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clock3, Command,
  FileText, LayoutDashboard, Loader2, LockKeyhole, LogOut, Mail, Menu, MoreHorizontal,
  Plus, Search, Send, Settings, ShieldCheck, Sparkles, Truck, Users, X,
} from 'lucide-react';
import { api } from './api';
import type { Campaign, MailSettings, User } from './types';

type Page = 'overview' | 'outreach' | 'campaigns' | 'settings';
type Toast = { type: 'success' | 'error' | 'info'; message: string } | null;

function cx(...classes: Array<string | false | null | undefined>) { return classes.filter(Boolean).join(' '); }
function dateLabel(date?: string) {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function timeLabel(date?: string) {
  if (!date) return '—';
  return new Date(date).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function parseRecipients(value: string) {
  return [...new Set(value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];
}

function Brand({ small = false }: { small?: boolean }) {
  return <div className="brand-lockup">
    <div className="brand-mark"><span>A</span><i /></div>
    <div className="brand-text"><strong>AIRVOX</strong><span>{small ? 'BUSINESS PORTAL' : 'LOGISTICS · BUSINESS PORTAL'}</span></div>
  </div>;
}

function LoginScreen({ initialized, onLogin, onSetup }: {
  initialized: boolean; onLogin: (email: string, password: string) => Promise<void>;
  onSetup: (email: string, password: string, token: string) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setLoading(true);
    try { initialized ? await onLogin(email, password) : await onSetup(email, password, token); }
    catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); }
    finally { setLoading(false); }
  }
  return <div className="login-shell">
    <div className="login-visual">
      <div className="login-grid" />
      <div className="login-visual-top"><Brand /></div>
      <div className="login-visual-copy">
        <div className="eyebrow"><span className="eyebrow-dot" /> INTERNAL OPERATIONS</div>
        <h1>Move business<br /><em>forward.</em></h1>
        <p>One workspace for smarter outreach, stronger relationships and seamless logistics operations.</p>
        <div className="visual-route"><span className="route-line" /><span className="route-node" /><span className="route-label">GLOBAL CONNECTIVITY · ONE WORKSPACE</span></div>
      </div>
      <div className="login-visual-bottom"><span>BUILT TO CONNECT</span><span>EST. AIRVOX LOGISTICS</span></div>
    </div>
    <div className="login-panel">
      <div className="login-mobile-brand"><Brand /></div>
      <div className="login-form-wrap">
        <div className="login-icon"><LockKeyhole size={21} /></div>
        <span className="section-kicker">SECURE ACCESS</span>
        <h2>{initialized ? 'Welcome back.' : 'Set up your portal.'}</h2>
        <p className="muted-copy">{initialized ? 'Sign in to your AIRVOX workspace.' : 'Create the first administrator account to activate your private workspace.'}</p>
        <form onSubmit={submit} className="login-form">
          <label className="field-label">Work email</label>
          <input className="field-input" type="email" autoComplete="username" placeholder="name@airvoxlogistics.co.in" value={email} onChange={e => setEmail(e.target.value)} required />
          <div className="field-label-row"><label className="field-label">{initialized ? 'Password' : 'Create password'}</label>{!initialized && <span className="field-hint">12+ characters</span>}</div>
          <div className="password-wrap"><input className="field-input" type={showPassword ? 'text' : 'password'} autoComplete={initialized ? 'current-password' : 'new-password'} placeholder={initialized ? 'Enter your password' : 'Use a strong password'} value={password} onChange={e => setPassword(e.target.value)} minLength={12} required /><button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div>
          {!initialized && <><label className="field-label">One-time setup token</label><input className="field-input" type="password" autoComplete="off" placeholder="Paste the setup token from your server secret" value={token} onChange={e => setToken(e.target.value)} required /></>}
          {error && <div className="form-error"><CircleAlert size={16} />{error}</div>}
          <button className="btn btn-primary btn-full login-submit" disabled={loading}>{loading ? <Loader2 className="spin" size={17} /> : <>{initialized ? 'Sign in securely' : 'Create admin account'}<ArrowRight size={17} /></>}</button>
        </form>
        <div className="login-security"><ShieldCheck size={15} /><span>Protected admin access · Encrypted sessions</span></div>
      </div>
      <div className="login-footer"><span>© {new Date().getFullYear()} AIRVOX LOGISTICS</span><span>PRIVATE WORKSPACE</span></div>
    </div>
  </div>;
}

function Sidebar({ page, setPage, user, onLogout, mobileOpen, closeMobile }: {
  page: Page; setPage: (p: Page) => void; user: User; onLogout: () => void; mobileOpen: boolean; closeMobile: () => void;
}) {
  const items: Array<{ id: Page; label: string; icon: any; caption?: string }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'outreach', label: 'Email outreach', icon: Send, caption: 'BUSINESS TOOL' },
    { id: 'campaigns', label: 'Campaign history', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];
  return <>
    {mobileOpen && <button className="mobile-backdrop" onClick={closeMobile} aria-label="Close navigation" />}
    <aside className={cx('sidebar', mobileOpen && 'sidebar-open')}>
      <div className="sidebar-brand"><Brand small /></div>
      <div className="workspace-switch"><div className="workspace-icon"><Truck size={17} /></div><div><strong>Airvox Logistics</strong><span>Internal workspace</span></div><ChevronDown size={14} /></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="side-nav">
        {items.map(item => {
          const Icon = item.icon;
          return <button key={item.id} className={cx('nav-item', page === item.id && 'nav-active')} onClick={() => { setPage(item.id); closeMobile(); }}>
            <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.caption && <small>NEW</small>}
          </button>;
        })}
      </nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-help"><div className="help-orbit"><Sparkles size={17} /></div><strong>Built for what's next.</strong><p>More tools and AI-powered workflows are on the roadmap.</p><span>PHASE 01 · EMAIL OUTREACH</span></div>
      <div className="sidebar-user"><div className="user-avatar">{user.email.slice(0, 1).toUpperCase()}</div><div className="user-meta"><strong>{user.email.split('@')[0]}</strong><span>Administrator</span></div><button className="icon-btn sidebar-logout" onClick={onLogout} title="Sign out"><LogOut size={17} /></button></div>
    </aside>
  </>;
}

function Topbar({ title, subtitle, onMenu }: { title: string; subtitle: string; onMenu: () => void }) {
  return <header className="topbar"><button className="mobile-menu icon-btn" onClick={onMenu}><Menu size={20} /></button><div className="topbar-title"><h1>{title}</h1><p>{subtitle}</p></div><div className="topbar-actions"><div className="topbar-status"><span /> All systems ready</div><div className="topbar-divider" /><div className="topbar-date"><span>MONDAY</span><strong>{new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong></div><div className="topbar-avatar">A</div></div></header>;
}

function StatCard({ label, value, hint, icon: Icon, trend }: { label: string; value: string | number; hint: string; icon: any; trend?: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={18} /></div></div><div className="stat-value">{value}</div><div className="stat-bottom"><span>{hint}</span>{trend && <span className="stat-trend"><ArrowUpRight size={13} />{trend}</span>}</div></div>;
}

function StatusPill({ status }: { status: string }) {
  const value = (status || 'pending').toLowerCase();
  return <span className={cx('status-pill', `status-${value}`)}><i />{value}</span>;
}

function Overview({ data, setPage, campaigns, mailConfigured }: { data: any; setPage: (p: Page) => void; campaigns: Campaign[]; mailConfigured: boolean }) {
  const stats = data?.stats || {};
  const recent = (data?.recent || []) as Campaign[];
  return <div className="page-content">
    <div className="welcome-row"><div><div className="section-kicker">YOUR BUSINESS AT A GLANCE</div><h2>Good to see you.</h2><p>Here's what's happening across your AIRVOX workspace.</p></div><button className="btn btn-primary" onClick={() => setPage('outreach')}><Plus size={17} />Create campaign</button></div>
    {!mailConfigured && <div className="setup-banner"><div className="setup-banner-icon"><Mail size={20} /></div><div><strong>Connect your sending mailbox</strong><p>Set up Gmail or Zoho SMTP to start creating campaigns.</p></div><button className="text-action" onClick={() => setPage('settings')}>Configure email <ArrowRight size={15} /></button></div>}
    <div className="stats-grid">
      <StatCard label="TOTAL CAMPAIGNS" value={stats.campaigns || 0} hint="Created in this workspace" icon={FileText} />
      <StatCard label="RECIPIENTS ADDED" value={stats.recipients || 0} hint="Across all campaigns" icon={Users} />
      <StatCard label="EMAILS SENT" value={stats.sent || 0} hint="Successfully submitted" icon={Send} />
      <StatCard label="FAILED SENDS" value={stats.failed || 0} hint="Review campaign details" icon={CircleAlert} />
    </div>
    <div className="dashboard-grid">
      <section className="panel recent-panel"><div className="panel-heading"><div><span className="section-kicker">LATEST ACTIVITY</span><h3>Recent campaigns</h3></div><button className="link-button" onClick={() => setPage('campaigns')}>View all <ArrowRight size={14} /></button></div>
        {recent.length ? <div className="table-wrap"><table><thead><tr><th>CAMPAIGN</th><th>RECIPIENTS</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{recent.map(c => <tr key={c.id}><td><strong>{c.name}</strong><small>{c.subject}</small></td><td>{c.total_recipients}</td><td><StatusPill status={c.status} /></td><td>{dateLabel(c.created_at)}</td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Send size={21} /></div><strong>No campaigns yet</strong><p>Your outreach activity will appear here.</p><button className="btn btn-outline btn-sm" onClick={() => setPage('outreach')}>Create first campaign <ArrowRight size={14} /></button></div>}
      </section>
      <section className="panel quick-panel"><div className="panel-heading"><div><span className="section-kicker">GET STARTED</span><h3>Quick actions</h3></div><div className="quick-spark"><Sparkles size={17} /></div></div>
        <button className="quick-action" onClick={() => setPage('outreach')}><div className="quick-icon quick-blue"><Send size={18} /></div><div><strong>New email campaign</strong><span>Reach your business contacts</span></div><ChevronRight size={17} /></button>
        <button className="quick-action" onClick={() => setPage('campaigns')}><div className="quick-icon quick-purple"><Activity size={18} /></div><div><strong>Review campaign history</strong><span>See recipient-level activity</span></div><ChevronRight size={17} /></button>
        <button className="quick-action" onClick={() => setPage('settings')}><div className="quick-icon quick-teal"><Settings size={18} /></div><div><strong>Manage email settings</strong><span>Configure your sender account</span></div><ChevronRight size={17} /></button>
        <div className="roadmap-note"><div className="roadmap-line"><span>PHASE 01</span><span>IN PROGRESS</span></div><div className="roadmap-bar"><i /></div><p>AI research, lead discovery and PDF automation are planned for future releases.</p></div>
      </section>
    </div>
    <div className="bottom-note"><ShieldCheck size={15} /><span>Your workspace is private. Account credentials are encrypted and never displayed after saving.</span><span className="bottom-note-right">AIRVOX BUSINESS PORTAL · V1.0</span></div>
  </div>;
}

function Outreach({ onCreated, configured }: { onCreated: (id: string) => void; configured: boolean }) {
  const [name, setName] = useState('New business outreach');
  const [subject, setSubject] = useState('A logistics partner for your shipping requirements');
  const [message, setMessage] = useState('Hello,\n\nI am reaching out from AIRVOX Logistics. We support businesses with reliable air freight, ocean freight, customs clearance and end-to-end logistics solutions.\n\nIf your team is reviewing logistics partners or has upcoming shipment requirements, we would be glad to understand your needs and share how we can help.\n\nWould you be open to a brief conversation?');
  const [recipientsText, setRecipientsText] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Explore AIRVOX');
  const [ctaUrl, setCtaUrl] = useState('https://airvoxlogistics.co.in');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(true);
  const [error, setError] = useState('');
  const recipients = useMemo(() => parseRecipients(recipientsText), [recipientsText]);
  const invalid = useMemo(() => recipients.filter(e => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e)), [recipients]);
  async function create(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!configured) { setError('Connect a Gmail or Zoho account in Settings first.'); return; }
    if (!authorized) { setError('Confirm that these recipients have permission to receive this email.'); return; }
    if (recipients.length > 100) { setError('Please keep each campaign to 100 recipients or fewer.'); return; }
    if (invalid.length) { setError(`${invalid.length} email address(es) need to be corrected.`); return; }
    if (!recipients.length) { setError('Add at least one recipient.'); return; }
    setLoading(true);
    try {
      const result = await api.createCampaign({ name, subject, message, recipients, ctaLabel, ctaUrl, attachmentUrl, consentConfirmed: authorized });
      onCreated(result.campaignId);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create campaign.'); }
    finally { setLoading(false); }
  }
  return <div className="page-content">
    <div className="welcome-row outreach-heading"><div><div className="section-kicker">BUSINESS TOOL · EMAIL</div><h2>Create an email campaign</h2><p>One consistent message, delivered individually to each approved recipient.</p></div><button className={cx('preview-toggle', preview && 'preview-on')} onClick={() => setPreview(!preview)}><FileText size={16} />{preview ? 'Hide preview' : 'Show preview'}</button></div>
    {!configured && <div className="setup-banner"><div className="setup-banner-icon"><Mail size={20} /></div><div><strong>Email account not configured</strong><p>Add Gmail or Zoho SMTP details in Settings before creating a campaign.</p></div></div>}
    <form className={cx('outreach-layout', !preview && 'outreach-no-preview')} onSubmit={create}>
      <div className="outreach-main">
        <section className="panel form-panel"><div className="form-section-heading"><div className="step-number">01</div><div><h3>Campaign details</h3><p>Set up the message your recipients will receive.</p></div></div>
          <div className="form-grid"><div className="form-field form-field-full"><label>Campaign name <span>INTERNAL ONLY</span></label><input className="field-input" value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="e.g. Q1 Freight Outreach" required /></div><div className="form-field form-field-full"><label>Email subject</label><input className="field-input" value={subject} onChange={e => setSubject(e.target.value)} maxLength={180} required /></div><div className="form-field form-field-full"><label>Message body <span>PLAIN TEXT · PERSONALIZED FOOTER</span></label><textarea className="field-input message-area" value={message} onChange={e => setMessage(e.target.value)} maxLength={12000} required /><div className="field-foot"><span>Line breaks are preserved in the email.</span><span>{message.length.toLocaleString()} / 12,000</span></div></div></div>
        </section>
        <section className="panel form-panel"><div className="form-section-heading"><div className="step-number">02</div><div><h3>Recipients</h3><p>Add up to 100 addresses. Every email is sent separately.</p></div><div className="recipient-counter">{recipients.length}<span>/ 100</span></div></div>
          <div className="form-field"><label>Recipient email addresses</label><textarea className="field-input recipient-area" value={recipientsText} onChange={e => setRecipientsText(e.target.value)} placeholder={'contact@company.com\noperations@business.com\nprocurement@example.com'} /><div className="field-foot"><span>Separate addresses with a comma, space or new line.</span><span>{recipients.length} unique address{recipients.length === 1 ? '' : 'es'}</span></div></div>
          {invalid.length > 0 && <div className="inline-warning"><CircleAlert size={15} />{invalid.length} invalid address(es) will need correction before continuing.</div>}
          {recipients.length > 0 && invalid.length === 0 && <div className="recipient-preview"><div className="recipient-preview-head"><CheckCircle2 size={15} /> Addresses ready for review</div><div className="recipient-chips">{recipients.slice(0, 8).map(e => <span key={e}>{e}</span>)}{recipients.length > 8 && <span className="more-chip">+{recipients.length - 8} more</span>}</div></div>}
        </section>
        <section className="panel form-panel"><div className="form-section-heading"><div className="step-number">03</div><div><h3>Links & resources</h3><p>Add a company website, catalogue or hosted PDF link.</p></div><span className="optional-tag">OPTIONAL</span></div>
          <div className="form-grid"><div className="form-field"><label>Button label</label><input className="field-input" value={ctaLabel} onChange={e => setCtaLabel(e.target.value)} maxLength={80} placeholder="View our services" /></div><div className="form-field"><label>Destination URL <span>HTTPS ONLY</span></label><input className="field-input" type="url" value={ctaUrl} onChange={e => setCtaUrl(e.target.value)} placeholder="https://..." /></div><div className="form-field form-field-full"><label>PDF / document link <span>OPTIONAL · HOSTED HTTPS URL</span></label><input className="field-input" type="url" value={attachmentUrl} onChange={e => setAttachmentUrl(e.target.value)} placeholder="https://your-site.com/company-profile.pdf" /></div></div>
          <div className="resource-note"><FileText size={17} /><div><strong>PDF attachments</strong><p>A hosted PDF link is included as a clickable document link in each message. Direct PDF uploads and true file attachments will be added when R2 storage is enabled.</p></div></div>
        </section>
        <section className="panel consent-panel"><label className="consent-check"><input type="checkbox" checked={authorized} onChange={e => setAuthorized(e.target.checked)} /><span className="custom-check"><Check size={13} /></span><span><strong>Recipient permission confirmation</strong><small>I confirm these contacts have agreed to receive this business communication, or there is an appropriate existing business relationship. I will not use scraped, purchased or unsolicited bulk address lists.</small></span></label><div className="consent-foot"><ShieldCheck size={14} />An unsubscribe link is automatically included in every email.</div></section>
        {error && <div className="form-error"><CircleAlert size={16} />{error}</div>}
        <div className="form-submit-row"><span><LockKeyhole size={14} /> Review before sending. Campaigns cannot be recalled.</span><button className="btn btn-primary" type="submit" disabled={loading}>{loading ? <><Loader2 size={17} className="spin" />Creating…</> : <>Create campaign <ArrowRight size={17} /></>}</button></div>
      </div>
      {preview && <aside className="preview-column"><div className="preview-sticky"><div className="preview-title"><div><span className="section-kicker">LIVE PREVIEW</span><h3>Recipient view</h3></div><div className="preview-live"><i />LIVE</div></div><div className="email-preview"><div className="email-preview-toolbar"><span /><span /><span /><small>New message</small></div><div className="email-preview-meta"><div><span>From</span><strong>AIRVOX Logistics</strong></div><div><span>To</span><strong>recipient@company.com</strong></div><div><span>Subject</span><strong>{subject || 'Your email subject'}</strong></div></div><div className="email-preview-body"><div className="email-logo">AIRVOX</div><div className="email-body-copy">{message || 'Your message will appear here.'}</div>{ctaLabel && <div className="email-cta">{ctaLabel}</div>}{attachmentUrl && <div className="email-document-link">↗ View attached document / PDF</div>}<div className="email-signature">Regards,<br /><strong>AIRVOX Logistics Team</strong><br /><span>airvoxlogistics.co.in</span></div><div className="email-unsub">You are receiving this business message from AIRVOX. <u>Unsubscribe</u> from future messages.</div></div></div><div className="send-summary"><div><span>RECIPIENTS</span><strong>{recipients.length}</strong></div><div><span>DELIVERY</span><strong>One by one</strong></div><div><span>FORMAT</span><strong>Individual emails</strong></div></div><div className="preview-note"><ShieldCheck size={15} /><span>Every recipient gets a separate message. Other recipients' addresses are never exposed.</span></div></div></aside>}
    </form>
  </div>;
}

function Campaigns({ openCampaign }: { openCampaign: (id: string) => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  async function load() { setLoading(true); try { const r = await api.campaigns(); setCampaigns(r.campaigns); } finally { setLoading(false); } }
  useEffect(() => { void load(); }, []);
  const filtered = campaigns.filter(c => `${c.name} ${c.subject}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="page-content"><div className="welcome-row"><div><div className="section-kicker">OUTREACH ACTIVITY</div><h2>Campaign history</h2><p>Keep track of campaigns and recipient-level delivery activity.</p></div><button className="btn btn-outline" onClick={() => void load()}><Activity size={16} />Refresh</button></div>
    <section className="panel history-panel"><div className="history-toolbar"><div className="history-count"><strong>{campaigns.length}</strong><span>total campaigns</span></div><div className="search-field"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search campaigns…" /></div></div>
      {loading ? <div className="loading-row"><Loader2 className="spin" />Loading campaigns…</div> : filtered.length ? <div className="table-wrap"><table className="history-table"><thead><tr><th>CAMPAIGN</th><th>RECIPIENTS</th><th>SENT</th><th>FAILED</th><th>STATUS</th><th>CREATED</th><th></th></tr></thead><tbody>{filtered.map(c => <tr key={c.id} onClick={() => openCampaign(c.id)} className="click-row"><td><strong>{c.name}</strong><small>{c.subject}</small></td><td>{c.total_recipients}</td><td><span className="sent-number">{c.sent_count}</span></td><td><span className={c.failed_count ? 'failed-number' : ''}>{c.failed_count}</span></td><td><StatusPill status={c.status} /></td><td>{dateLabel(c.created_at)}</td><td><ChevronRight size={17} /></td></tr>)}</tbody></table></div> : <div className="empty-state"><div className="empty-icon"><FileText size={21} /></div><strong>{search ? 'No matching campaigns' : 'No campaign history yet'}</strong><p>{search ? 'Try another search term.' : 'Campaigns you create will appear here.'}</p></div>}
    </section>
    <div className="bottom-note"><ShieldCheck size={15} /><span>Campaign statuses update as each individual email is processed.</span></div>
  </div>;
}

function CampaignDetail({ id: campaignId, onBack }: { id: string; onBack: () => void }) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  async function load() { try { setData(await api.campaign(campaignId)); } finally { setLoading(false); } }
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 5000); return () => window.clearInterval(timer); }, [campaignId]);
  if (loading) return <div className="page-content"><div className="loading-row"><Loader2 className="spin" />Loading campaign…</div></div>;
  if (!data) return <div className="page-content"><button className="link-button" onClick={onBack}><ArrowLeft size={15} /> Back to history</button><p>Campaign not found.</p></div>;
  const c = data.campaign; const recipients = data.recipients || [];
  return <div className="page-content"><button className="link-button back-link" onClick={onBack}><ArrowLeft size={15} /> Back to campaign history</button><div className="welcome-row detail-welcome"><div><div className="section-kicker">CAMPAIGN DETAILS</div><h2>{c.name}</h2><p>{c.subject}</p></div><StatusPill status={c.status} /></div>
    <div className="stats-grid detail-stats"><StatCard label="TOTAL RECIPIENTS" value={c.total_recipients} hint="Unique email addresses" icon={Users} /><StatCard label="SENT" value={c.sent_count} hint="Submitted successfully" icon={CheckCircle2} /><StatCard label="FAILED" value={c.failed_count} hint="Could not be submitted" icon={CircleAlert} /><StatCard label="CREATED" value={dateLabel(c.created_at)} hint={timeLabel(c.created_at)} icon={Clock3} /></div>
    <section className="panel history-panel"><div className="panel-heading"><div><span className="section-kicker">RECIPIENT LOG</span><h3>Individual delivery status</h3></div><button className="icon-btn" onClick={() => void load()} title="Refresh"><Activity size={17} /></button></div><div className="table-wrap"><table><thead><tr><th>RECIPIENT</th><th>STATUS</th><th>SENT AT</th><th>DETAILS</th></tr></thead><tbody>{recipients.map((r: any) => <tr key={r.id}><td><strong>{r.email}</strong></td><td><StatusPill status={r.status} /></td><td>{timeLabel(r.sent_at)}</td><td className="error-cell">{r.error_message || '—'}</td></tr>)}</tbody></table></div></section>
  </div>;
}

function SettingsPage({ notify, configuredChanged }: { notify: (t: Toast) => void; configuredChanged: (v: boolean) => void }) {
  const [settings, setSettings] = useState<MailSettings>({ provider: 'gmail', sender_name: 'AIRVOX Logistics', sender_address: '', smtp_host: 'smtp.gmail.com', smtp_port: 465, configured: false });
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  async function load() { try { const r = await api.settings(); setSettings(r.settings); configuredChanged(r.settings.configured); } catch (e) { notify({ type: 'error', message: e instanceof Error ? e.message : 'Could not load settings.' }); } finally { setLoading(false); } }
  useEffect(() => { void load(); }, []);
  function chooseProvider(provider: string) { setSettings(s => ({ ...s, provider, smtp_host: provider === 'gmail' ? 'smtp.gmail.com' : 'smtp.zoho.in', smtp_port: 465 })); }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try { await api.saveSettings({ provider: settings.provider, senderName: settings.sender_name, senderAddress: settings.sender_address, smtpHost: settings.smtp_host, smtpPort: 465, appPassword: password }); setPassword(''); notify({ type: 'success', message: 'Email settings saved securely.' }); await load(); }
    catch (e) { notify({ type: 'error', message: e instanceof Error ? e.message : 'Could not save settings.' }); }
    finally { setSaving(false); }
  }
  async function test() {
    setTesting(true);
    try { const r = await api.testSmtp(); notify({ type: 'success', message: r.message }); }
    catch (e) { notify({ type: 'error', message: e instanceof Error ? e.message : 'SMTP connection test failed.' }); }
    finally { setTesting(false); }
  }
  if (loading) return <div className="page-content"><div className="loading-row"><Loader2 className="spin" />Loading settings…</div></div>;
  return <div className="page-content"><div className="welcome-row"><div><div className="section-kicker">WORKSPACE CONFIGURATION</div><h2>Settings</h2><p>Manage your AIRVOX email sender and workspace security.</p></div><div className="secure-tag"><ShieldCheck size={15} />SECURE CONFIGURATION</div></div>
    <div className="settings-layout"><div className="settings-main">
      <section className="panel settings-panel"><div className="panel-heading"><div><span className="section-kicker">EMAIL PROVIDER</span><h3>Sending account</h3><p>Use a Gmail or Zoho app password. Your credentials are encrypted before they are stored.</p></div><div className={cx('connection-state', settings.configured ? 'connected' : 'not-connected')}><i />{settings.configured ? 'Configured' : 'Not connected'}</div></div>
        <form onSubmit={save}><div className="provider-options"><button type="button" className={cx('provider-card', settings.provider === 'gmail' && 'provider-selected')} onClick={() => chooseProvider('gmail')}><div className="provider-logo gmail-logo">G</div><div><strong>Google Gmail</strong><span>smtp.gmail.com · Port 465</span></div>{settings.provider === 'gmail' && <CheckCircle2 size={17} />}</button><button type="button" className={cx('provider-card', settings.provider === 'zoho' && 'provider-selected')} onClick={() => chooseProvider('zoho')}><div className="provider-logo zoho-logo">Z</div><div><strong>Zoho Mail</strong><span>smtp.zoho.in · Port 465</span></div>{settings.provider === 'zoho' && <CheckCircle2 size={17} />}</button></div>
          <div className="form-grid settings-fields"><div className="form-field"><label>Sender display name</label><input className="field-input" value={settings.sender_name} onChange={e => setSettings(s => ({ ...s, sender_name: e.target.value }))} maxLength={100} required /></div><div className="form-field"><label>Sender email address</label><input className="field-input" type="email" value={settings.sender_address} onChange={e => setSettings(s => ({ ...s, sender_address: e.target.value }))} placeholder="business@airvoxlogistics.co.in" required /></div>{settings.provider === 'zoho' && <div className="form-field form-field-full"><label>Zoho account region</label><select className="field-input" value={settings.smtp_host} onChange={e => setSettings(s => ({ ...s, smtp_host: e.target.value }))}><option value="smtp.zoho.in">India · smtp.zoho.in</option><option value="smtp.zoho.com">Global · smtp.zoho.com</option><option value="smtp.zoho.eu">Europe · smtp.zoho.eu</option></select></div>}<div className="form-field form-field-full"><div className="field-label-row"><label className="field-label">App password</label>{settings.configured && <span className="field-hint">Saved · leave blank to keep current</span>}</div><div className="password-wrap"><input className="field-input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder={settings.configured ? '••••••••••••••••' : 'Enter your app password'} required={!settings.configured} /><button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div><div className="field-foot"><span>Stored using AES-256-GCM encryption.</span><span>Never sent back to the browser.</span></div></div></div>
          <div className="settings-actions"><button className="btn btn-primary" type="submit" disabled={saving}>{saving ? <Loader2 className="spin" size={16} /> : <Check size={16} />}{saving ? 'Saving…' : 'Save configuration'}</button><button className="btn btn-outline" type="button" disabled={!settings.configured || testing} onClick={() => void test()}>{testing ? <Loader2 className="spin" size={16} /> : <Activity size={16} />}Test connection</button></div>
        </form>
      </section>
      <section className="panel settings-panel"><div className="panel-heading"><div><span className="section-kicker">WORKSPACE SECURITY</span><h3>Access protection</h3><p>Security controls currently enabled for this portal.</p></div><ShieldCheck className="security-blue" size={23} /></div><div className="security-list"><div><div className="security-list-icon"><LockKeyhole size={17} /></div><span><strong>Administrator authentication</strong><small>Only the first configured admin can access this workspace.</small></span><BadgeCheck size={17} /></div><div><div className="security-list-icon"><ShieldCheck size={17} /></div><span><strong>Secure sessions</strong><small>HttpOnly, SameSite cookies with seven-day expiry.</small></span><BadgeCheck size={17} /></div><div><div className="security-list-icon"><LockKeyhole size={17} /></div><span><strong>Encrypted sender credentials</strong><small>App password encrypted with an environment secret.</small></span><BadgeCheck size={17} /></div></div></section>
    </div><aside className="settings-aside"><div className="settings-info-card"><div className="settings-info-icon"><Mail size={19} /></div><h3>About app passwords</h3><p>Use an app-specific password generated by your mail provider. Do not enter your normal mailbox password.</p><div className="info-divider" /><strong>Connection details</strong><div className="info-detail"><span>Protocol</span><b>SMTP over TLS</b></div><div className="info-detail"><span>Port</span><b>465</b></div><div className="info-detail"><span>Recipients per campaign</span><b>Up to 100</b></div><div className="info-detail"><span>Sending order</span><b>Sequential</b></div><div className="info-warning"><CircleAlert size={15} /><span>Some providers restrict automated sending or impose daily limits. Follow your mailbox provider's terms.</span></div></div><div className="future-card"><div className="future-icon"><Sparkles size={18} /></div><span className="section-kicker">COMING IN FUTURE PHASES</span><h3>More control.<br />Less manual work.</h3><p>AI-assisted research, PDF generation, contact management and analytics.</p><span className="future-tag">ROADMAP · PHASE 02</span></div></aside></div>
  </div>;
}

export default function App() {
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState<Page>('overview');
  const [toast, setToast] = useState<Toast>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [mailConfigured, setMailConfigured] = useState(false);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  function notify(next: Toast) { setToast(next); window.setTimeout(() => setToast(null), 4200); }
  async function checkStatus() {
    try {
      const data = await api.status(); setInitialized(data.initialized);
      if (data.authenticated && data.user) { setUser({ ...data.user, role: 'admin' }); }
      else setUser(null);
    } catch { setToast({ type: 'error', message: 'Could not connect to the AIRVOX API.' }); }
    finally { setLoading(false); }
  }
  useEffect(() => { void checkStatus(); }, []);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(null), 4200); return () => window.clearTimeout(t); }, [toast]);
  async function login(email: string, password: string) { await api.login(email, password); await checkStatus(); }
  async function setup(email: string, password: string, token: string) { await api.setup(email, password, token); setInitialized(true); await checkStatus(); }
  async function logout() { await api.logout(); setUser(null); setPage('overview'); notify({ type: 'info', message: 'You have been signed out.' }); }
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = async () => { try { const data = await api.overview(); if (alive) { setOverview(data); setMailConfigured(data.mailConfigured); } } catch { /* Session may expire; next action will request sign-in. */ } };
    void load(); const interval = window.setInterval(() => void load(), 12000);
    return () => { alive = false; window.clearInterval(interval); };
  }, [user]);
  const titles: Record<Page, [string, string]> = {
    overview: ['Overview', 'Your AIRVOX workspace at a glance'],
    outreach: ['Email outreach', 'Create, review and manage business outreach'],
    campaigns: ['Campaign history', 'A clear view of your outreach activity'],
    settings: ['Settings', 'Manage your workspace configuration'],
  };
  if (loading) return <div className="app-loading"><div className="loader-mark"><span>A</span></div><span>Preparing your workspace</span><Loader2 className="spin" size={17} /></div>;
  if (!user) return <><LoginScreen initialized={!!initialized} onLogin={login} onSetup={setup} />{toast && <div className={cx('toast', `toast-${toast.type}`)}>{toast.message}</div>}</>;
  const pageContent = selectedCampaign ? <CampaignDetail id={selectedCampaign} onBack={() => setSelectedCampaign('')} /> : page === 'overview' ? <Overview data={overview} setPage={setPage} campaigns={[]} mailConfigured={mailConfigured} /> : page === 'outreach' ? <Outreach configured={mailConfigured} onCreated={id => { setSelectedCampaign(id); setPage('campaigns'); notify({ type: 'success', message: 'Campaign created. Emails will be processed individually.' }); }} /> : page === 'campaigns' ? <Campaigns openCampaign={setSelectedCampaign} /> : <SettingsPage notify={notify} configuredChanged={setMailConfigured} />;
  return <div className="app-shell"><Sidebar page={page} setPage={p => { setSelectedCampaign(''); setPage(p); }} user={user} onLogout={() => void logout()} mobileOpen={mobileOpen} closeMobile={() => setMobileOpen(false)} /><div className="app-main"><Topbar title={selectedCampaign ? 'Campaign details' : titles[page][0]} subtitle={selectedCampaign ? 'Track individual recipient delivery' : titles[page][1]} onMenu={() => setMobileOpen(true)} /><main>{pageContent}</main></div>{toast && <div className={cx('toast', `toast-${toast.type}`)}>{toast.type === 'success' ? <CheckCircle2 size={17} /> : toast.type === 'error' ? <CircleAlert size={17} /> : <Bell size={17} />}{toast.message}<button onClick={() => setToast(null)}><X size={15} /></button></div>}</div>;
}
