import { connect } from 'cloudflare:sockets';

interface Env {
  DB: D1Database;
  EMAIL_QUEUE: Queue<{ campaignId: string }>;
  ASSETS: Fetcher;
  CREDENTIAL_ENCRYPTION_KEY: string;
  SETUP_TOKEN: string;
  UNSUBSCRIBE_SECRET: string;
}

type User = { id: string; email: string; username: string | null; display_name: string | null; role: string; is_active: number; must_change_password: number };
type MailConfig = {
  provider: string; sender_name: string; sender_address: string; smtp_host: string;
  smtp_port: number; encrypted_password: string; password_iv: string;
};
type SMTPConnection = {
  socket: ReturnType<typeof connect>;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  writer: WritableStreamDefaultWriter<Uint8Array>;
  buffer: string;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const COOKIE = 'airvox_session';

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
function fail(message: string, status = 400) { return json({ error: message }, status); }
function id() { return crypto.randomUUID(); }
function now() { return new Date().toISOString(); }
function hex(bytes: Uint8Array) { return [...bytes].map(x => x.toString(16).padStart(2, '0')).join(''); }
function fromB64(value: string) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
function toB64(bytes: Uint8Array) {
  let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function b64url(value: string) { return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); }
function safeEqual(a: string, b: string) {
  const aa = encoder.encode(a); const bb = encoder.encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0; for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i]; return diff === 0;
}
function temporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).split('+').join('-').split('/').join('_').replace(/=+$/g, '');
}
async function sha256(value: string) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))); }
async function passwordHash(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256));
}
async function encryptCredential(password: string, env: Env) {
  const raw = fromB64(env.CREDENTIAL_ENCRYPTION_KEY || '');
  if (raw.length !== 32) throw new Error('CREDENTIAL_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(password));
  return { encrypted_password: toB64(new Uint8Array(cipher)), password_iv: toB64(iv) };
}
async function decryptCredential(ciphertext: string, iv: string, env: Env) {
  const raw = fromB64(env.CREDENTIAL_ENCRYPTION_KEY || '');
  if (raw.length !== 32) throw new Error('Credential encryption key is unavailable.');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ciphertext));
  return decoder.decode(plain);
}
async function hmac(value: string, secret: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
}
function cookieValue(request: Request, name: string) {
  const raw = request.headers.get('cookie') || '';
  return raw.split(';').map(v => v.trim()).find(v => v.startsWith(`${name}=`))?.slice(name.length + 1) || '';
}
function cookie(token: string, maxAge: number, request: Request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=/; HttpOnly${secure}; SameSite=Strict; Max-Age=${maxAge}`;
}
function originOkay(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}
async function body<T>(request: Request): Promise<T> { return await request.json() as T; }
function validEmail(email: string) { return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && email.length <= 254; }
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}
function encodeHeader(value: string) { return `=?UTF-8?B?${toB64(encoder.encode(value))}?=`; }
function base64Lines(value: string) { return value.match(/.{1,76}/g)?.join('\r\n') || ''; }

const ATTACHMENT_MIME_TYPES: Record<string,string> = {
 pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
 doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 csv:'text/csv',txt:'text/plain'
};
const MAX_EMAIL_MESSAGE_BYTES = 24 * 1024 * 1024;
const GMAIL_RAW_ATTACHMENT_BUDGET = 17 * 1024 * 1024;
const ZOHO_RAW_ATTACHMENT_BUDGET = 14 * 1024 * 1024;
const MAX_SINGLE_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_PROFILE_PDF_BYTES = 12 * 1024 * 1024;
const D1_BLOB_CHUNK_BYTES = 1024 * 1024;
const AIRVOX_LOGO_URL = 'https://airvoxlogistics.co.in/assets/logo_hq.png';
function attachmentBudget(provider:string) { return provider === 'zoho' ? ZOHO_RAW_ATTACHMENT_BUDGET : GMAIL_RAW_ATTACHMENT_BUDGET; }
function safeAttachmentName(value:string){
 const name=String(value||'attachment').replace(/\\/g,'/').split('/').pop()||'attachment';
 return name.replace(/\r/g,'_').replace(/\n/g,'_').replace(/\0/g,'_').slice(0,120);
}
function attachmentMimeType(filename:string){return ATTACHMENT_MIME_TYPES[filename.toLowerCase().split('.').pop()||'']||'';}
function blobBytes(value:unknown):Uint8Array{
 if(value instanceof ArrayBuffer)return new Uint8Array(value);
 if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
 // D1 converts BLOB values to ordinary JavaScript byte arrays when reading.
 if(Array.isArray(value)&&value.every((byte)=>Number.isInteger(byte)&&byte>=0&&byte<=255))return Uint8Array.from(value as number[]);
 return new Uint8Array();
}
function mimeSafeFilename(value:string){return safeAttachmentName(value).replace(/[^\x20-\x7E]/g,'_').replace(/["\\;]/g,'_');}

function chunkRowsToBytes(rows:any[],expectedSize:number):Uint8Array {
 const parts=(rows||[]).map((row:any)=>blobBytes(row.data)).filter((x:Uint8Array)=>x.byteLength);
 const total=parts.reduce((n:number,x:Uint8Array)=>n+x.byteLength,0);
 if(total!==expectedSize)throw new Error('Stored file data is incomplete. Please re-upload the file.');
 const out=new Uint8Array(expectedSize);let offset=0;
 for(const part of parts){out.set(part,offset);offset+=part.byteLength;}
 return out;
}
async function loadCampaignFiles(env:Env,campaignId:string) {
 const result=await env.DB.prepare('SELECT id,filename,content_type,size_bytes,data FROM campaign_attachments WHERE campaign_id=? ORDER BY created_at ASC').bind(campaignId).all<any>();
 const files:any[]=[];
 for(const row of (result.results||[])){
  let data=blobBytes(row.data);
  if(!data.byteLength){
   const chunks=await env.DB.prepare('SELECT data FROM campaign_attachment_chunks WHERE attachment_id=? ORDER BY chunk_index ASC').bind(row.id).all<any>();
   data=chunkRowsToBytes(chunks.results||[],Number(row.size_bytes));
  }
  files.push({filename:safeAttachmentName(row.filename),content_type:row.content_type,size_bytes:Number(row.size_bytes),data});
 }
 return files;
}
async function loadBrandProfile(env:Env) {
 const row=await env.DB.prepare("SELECT id,size_bytes FROM brand_assets WHERE asset_type='company_profile_pdf' ORDER BY created_at DESC LIMIT 1").first<any>();
 if(!row)return null;
 const chunks=await env.DB.prepare('SELECT data FROM brand_asset_chunks WHERE asset_id=? ORDER BY chunk_index ASC').bind(row.id).all<any>();
 return {filename:'Airvox-Logistics-Company-Profile.pdf',content_type:'application/pdf',size_bytes:Number(row.size_bytes),data:chunkRowsToBytes(chunks.results||[],Number(row.size_bytes))};
}
let logoCache:Uint8Array|null=null,logoCacheAt=0;
async function loadAirvoxLogo():Promise<Uint8Array|null>{
 if(logoCache&&Date.now()-logoCacheAt<21600000)return logoCache;
 try{const r=await fetch(AIRVOX_LOGO_URL);if(!r.ok)return null;const t=(r.headers.get('content-type')||'').toLowerCase();if(!t.includes('image/png'))return null;const b=new Uint8Array(await r.arrayBuffer());if(!b.length||b.length>512*1024)return null;logoCache=b;logoCacheAt=Date.now();return b;}catch{return null;}
}
function stripAirvoxSignoff(value:string){
 const newline=String.fromCharCode(10);
 const lines=String(value||'').replace(String.fromCharCode(13),'').split(newline);
 while(lines.length&&!lines[lines.length-1].trim())lines.pop();
 if(lines.length&&/^AIRVOX(?: Logistics)?(?: Team)?$/i.test(lines[lines.length-1].trim())){
  lines.pop();
  while(lines.length&&!lines[lines.length-1].trim())lines.pop();
  if(lines.length&&/^(?:regards|kind regards|best regards|sincerely|thanks)[,!]?$/i.test(lines[lines.length-1].trim()))lines.pop();
 }
 return lines.join(newline).trim();
}


const DEFAULT_EMAIL_TEMPLATE_HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{{subject}}</title>\n<style>\n@media screen and (max-width:640px){\n .av-wrap{width:100%!important}\n .av-pad{padding-left:20px!important;padding-right:20px!important}\n .av-title{font-size:31px!important;line-height:1.08!important}\n .av-hero-copy,.av-hero-visual{display:block!important;width:100%!important}\n .av-hero-visual{text-align:center!important;padding-top:8px!important}\n .av-globe{width:174px!important;max-width:174px!important}\n .av-service{display:block!important;width:100%!important;border-left:0!important;border-right:0!important}\n .av-contact-cell{display:block!important;width:100%!important;padding:9px 0!important;border-right:0!important;border-bottom:1px solid #e8edf2!important}\n}\n</style>\n</head>\n<body style=\"margin:0;padding:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#10233e\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" bgcolor=\"#ffffff\" style=\"width:100%;background:#ffffff\">\n<tr><td align=\"center\" style=\"padding:0;background:#ffffff\">\n<table role=\"presentation\" class=\"av-wrap\" width=\"640\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" bgcolor=\"#ffffff\" style=\"width:100%;max-width:640px;background:#ffffff;border-collapse:collapse\">\n<tr><td height=\"4\" bgcolor=\"#f26722\" style=\"height:4px;background:#f26722;font-size:0;line-height:0\">&nbsp;</td></tr>\n\n<!-- Brand -->\n<tr><td class=\"av-pad\" style=\"padding:24px 32px 15px;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\">\n<tr>\n<td valign=\"middle\"><img src=\"{{logo_src}}\" width=\"142\" alt=\"Airvox Logistics\" style=\"display:block;width:142px;max-width:100%;height:auto;border:0\"></td>\n<td align=\"right\" valign=\"middle\" style=\"color:#718096;font-size:9px;font-weight:bold;letter-spacing:1.35px;line-height:1.8\">GLOBAL FREIGHT<br><span style=\"color:#f26722\">MADE CLEAR</span></td>\n</tr>\n</table>\n</td></tr>\n\n<!-- White marketing hero with compact 3D glass globe -->\n<tr><td class=\"av-pad\" style=\"padding:14px 32px 9px;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" style=\"width:100%;border-collapse:collapse\">\n<tr>\n<td class=\"av-hero-copy\" width=\"64%\" valign=\"middle\" style=\"width:64%;padding:5px 0 12px\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:2px;line-height:1.5\">Airvox Logistics &nbsp; / &nbsp; INTERNATIONAL SHIPPING</div>\n<h1 class=\"av-title\" style=\"margin:12px 0 11px;color:#10233e;font-size:36px;line-height:1.08;letter-spacing:-1.2px;font-weight:bold\">Your cargo.<br><span style=\"color:#f26722\">Our global reach.</span></h1>\n<p style=\"margin:0;color:#59697d;font-size:13px;line-height:1.7\">Connecting businesses to new markets with coordinated air, ocean, road and customs support.</p>\n</td>\n<td class=\"av-hero-visual\" width=\"36%\" align=\"right\" valign=\"middle\" style=\"width:36%;padding:0;text-align:right\">\n<img class=\"av-globe\" src=\"https://airvox-business-portal.hacker2-0indiaofficial.workers.dev/assets/airvox-globe-email-small.png\" width=\"184\" alt=\"Airvox Logistics global freight globe with shipping routes, cargo ship and aircraft\" style=\"display:inline-block;width:184px;max-width:100%;height:auto;border:0\">\n</td>\n</tr>\n</table>\n</td></tr>\n\n<!-- Compact route signature -->\n<tr><td class=\"av-pad\" style=\"padding:0 32px 20px;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" style=\"width:100%;border-top:1px solid #e8edf2;border-bottom:1px solid #e8edf2\">\n<tr>\n<td width=\"33%\" valign=\"middle\" style=\"padding:11px 5px 11px 0;color:#10233e;font-size:9px;font-weight:bold;letter-spacing:.7px\">AIR FREIGHT</td>\n<td width=\"34%\" align=\"center\" valign=\"middle\" style=\"padding:11px 5px;color:#f26722;font-size:13px;font-weight:bold\">ORIGIN &nbsp;→&nbsp; DESTINATION</td>\n<td width=\"33%\" align=\"right\" valign=\"middle\" style=\"padding:11px 0 11px 5px;color:#10233e;font-size:9px;font-weight:bold;letter-spacing:.7px\">OCEAN · LAND</td>\n</tr>\n</table>\n</td></tr>\n\n<!-- Message -->\n<tr><td class=\"av-pad\" style=\"padding:4px 32px 10px;background:#ffffff\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1.8px\">A note from Airvox Logistics</div>\n<div style=\"margin-top:10px;color:#536176;font-size:13px;line-height:1.8\">{{body_html}}</div>\n</td></tr>\n\n<!-- Services on a clean white canvas -->\n<tr><td class=\"av-pad\" style=\"padding:22px 32px 0;background:#ffffff\">\n<div style=\"color:#10233e;font-size:18px;font-weight:bold;line-height:1.3;letter-spacing:-.25px\">A smoother route for every shipment.</div>\n<p style=\"margin:6px 0 13px;color:#718096;font-size:11px;line-height:1.6\">Practical freight support, coordinated around your business.</p>\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" style=\"width:100%;border-collapse:collapse\">\n<tr>\n<td class=\"av-service\" width=\"50%\" valign=\"top\" style=\"width:50%;padding:13px 13px 13px 0;border-top:1px solid #e8edf2;border-bottom:1px solid #e8edf2\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px\">01 / AIR</div>\n<div style=\"margin-top:5px;color:#10233e;font-size:12px;font-weight:bold\">Air Freight</div>\n<div style=\"margin-top:4px;color:#65758a;font-size:10px;line-height:1.6\">Priority options for time-sensitive cargo.</div>\n</td>\n<td class=\"av-service\" width=\"50%\" valign=\"top\" style=\"width:50%;padding:13px 0 13px 13px;border-top:1px solid #e8edf2;border-bottom:1px solid #e8edf2;border-left:1px solid #e8edf2\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px\">02 / OCEAN</div>\n<div style=\"margin-top:5px;color:#10233e;font-size:12px;font-weight:bold\">Ocean Freight</div>\n<div style=\"margin-top:4px;color:#65758a;font-size:10px;line-height:1.6\">FCL and LCL shipping options.</div>\n</td>\n</tr>\n<tr>\n<td class=\"av-service\" width=\"50%\" valign=\"top\" style=\"width:50%;padding:13px 13px 13px 0;border-bottom:1px solid #e8edf2\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px\">03 / LAND</div>\n<div style=\"margin-top:5px;color:#10233e;font-size:12px;font-weight:bold\">Road &amp; Land Transport</div>\n<div style=\"margin-top:4px;color:#65758a;font-size:10px;line-height:1.6\">Domestic and cross-border movement.</div>\n</td>\n<td class=\"av-service\" width=\"50%\" valign=\"top\" style=\"width:50%;padding:13px 0 13px 13px;border-bottom:1px solid #e8edf2;border-left:1px solid #e8edf2\">\n<div style=\"color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px\">04 / CUSTOMS</div>\n<div style=\"margin-top:5px;color:#10233e;font-size:12px;font-weight:bold\">Customs &amp; Documentation</div>\n<div style=\"margin-top:4px;color:#65758a;font-size:10px;line-height:1.6\">Clearance and shipping document support.</div>\n</td>\n</tr>\n</table>\n</td></tr>\n\n<!-- CTA -->\n<tr><td class=\"av-pad\" style=\"padding:23px 32px 0;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" bgcolor=\"#10233e\" style=\"width:100%;background:#10233e;border-collapse:collapse\">\n<tr><td style=\"padding:20px 20px 21px\">\n<div style=\"color:#ff9a67;font-size:9px;font-weight:bold;letter-spacing:1.5px\">LET'S PLAN THE NEXT MOVE</div>\n<div style=\"margin-top:7px;color:#ffffff;font-size:17px;font-weight:bold;line-height:1.35\">Have an upcoming shipment?</div>\n<p style=\"margin:6px 0 13px;color:#d3deea;font-size:11px;line-height:1.65\">Share your route and cargo requirements. Our team can help discuss a suitable freight option.</p>\n{{cta_html}}\n</td></tr>\n</table>\n</td></tr>\n\n<tr><td class=\"av-pad\" style=\"padding:17px 32px 0;background:#ffffff\">{{attachments_html}}</td></tr>\n\n<!-- Contact and clean white footer -->\n<tr><td class=\"av-pad\" style=\"padding:22px 32px 0;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\" style=\"width:100%;border-top:1px solid #e8edf2;border-bottom:1px solid #e8edf2\">\n<tr>\n<td class=\"av-contact-cell\" width=\"31%\" valign=\"top\" style=\"padding:13px 9px 13px 0;border-right:1px solid #e8edf2\">\n<div style=\"color:#8995a4;font-size:8px;font-weight:bold;letter-spacing:1.1px\">CALL</div>\n<a href=\"tel:+918700938034\" style=\"display:block;margin-top:5px;color:#10233e;font-size:11px;font-weight:bold;text-decoration:none\">+91 8700938034</a>\n</td>\n<td class=\"av-contact-cell\" width=\"42%\" valign=\"top\" style=\"padding:13px 10px;border-right:1px solid #e8edf2\">\n<div style=\"color:#8995a4;font-size:8px;font-weight:bold;letter-spacing:1.1px\">EMAIL</div>\n<a href=\"mailto:airvoxlogistics@gmail.com\" style=\"display:block;margin-top:5px;color:#10233e;font-size:10px;font-weight:bold;text-decoration:none;overflow-wrap:anywhere\">airvoxlogistics@gmail.com</a>\n</td>\n<td class=\"av-contact-cell\" width=\"27%\" valign=\"top\" style=\"padding:13px 0 13px 10px\">\n<div style=\"color:#8995a4;font-size:8px;font-weight:bold;letter-spacing:1.1px\">WEBSITE</div>\n<a href=\"https://airvoxlogistics.co.in\" style=\"display:block;margin-top:5px;color:#10233e;font-size:10px;font-weight:bold;text-decoration:none\">airvoxlogistics.co.in</a>\n</td>\n</tr>\n</table>\n</td></tr>\n<tr><td class=\"av-pad\" style=\"padding:16px 32px 22px;background:#ffffff\">\n<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" border=\"0\">\n<tr><td valign=\"middle\" style=\"color:#a0aab6;font-size:9px;line-height:1.6\">Airvox Logistics<br>Freight solutions for your next move.</td>\n<td align=\"right\" valign=\"middle\" style=\"color:#a0aab6;font-size:9px;line-height:1.6\">AIR / OCEAN / LAND</td></tr>\n<tr><td colspan=\"2\" style=\"padding-top:11px;color:#98a3af;font-size:9px;line-height:1.6\">{{unsubscribe_html}}</td></tr>\n</table>\n</td></tr>\n</table>\n</td></tr>\n</table>\n{{tracking_pixel}}\n</body>\n</html>";

const DEFAULT_EMAIL_TEMPLATE_GROWTH_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{subject}}</title>
<style>
@media screen and (max-width:640px){
  .av-wrap{width:100%!important}
  .av-pad{padding-left:20px!important;padding-right:20px!important}
  .av-title{font-size:34px!important;line-height:1.08!important}
  .av-route-step{display:block!important;width:100%!important;padding:8px 0!important;text-align:left!important}
  .av-service{display:block!important;width:100%!important;padding:7px 0!important}
  .av-contact{display:block!important;width:100%!important;padding:9px 0!important;border-right:0!important;border-bottom:1px solid #e8edf1!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#12253a">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;background:#ffffff">
<tr><td align="center" style="padding:0;margin:0">
<table role="presentation" class="av-wrap" width="680" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:680px;background:#ffffff;border-collapse:collapse">

<tr><td height="5" bgcolor="#f26722" style="height:5px;background:#f26722;font-size:0;line-height:0">&nbsp;</td></tr>

<!-- Brand header -->
<tr><td class="av-pad" style="padding:24px 34px 22px;background:#ffffff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr>
<td valign="middle"><img src="{{logo_src}}" width="148" alt="Airvox Logistics" style="display:block;width:148px;max-width:100%;height:auto;border:0"></td>
<td align="right" valign="middle" style="color:#617184;font-size:9px;font-weight:bold;letter-spacing:1.1px;line-height:1.9">AIR FREIGHT<br>OCEAN FREIGHT<br>ROAD &amp; CUSTOMS</td>
</tr>
</table>
</td></tr>

<!-- Signature hero -->
<tr><td bgcolor="#10243b" style="background:#10243b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td style="padding:38px 36px 34px">
<div style="color:#ff9a67;font-size:9px;font-weight:bold;letter-spacing:2.2px">Airvox Logistics &nbsp; / &nbsp; GLOBAL FREIGHT</div>
<h1 class="av-title" style="margin:17px 0 13px;color:#ffffff;font-size:47px;line-height:1.04;letter-spacing:-1.8px;font-weight:bold">Go further.<br><span style="color:#ff8a42">We'll move</span><br>the details.</h1>
<p style="margin:0;max-width:470px;color:#d4deea;font-size:14px;line-height:1.75">A clearer way to move cargo across borders, with freight solutions shaped around your business.</p>
</td></tr>
<tr><td style="padding:0 36px 30px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid #3b5066">
<tr>
<td class="av-route-step" width="33%" style="padding:14px 8px 0 0;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px">
<span style="color:#ff8a42;font-size:15px">●</span><br><span style="display:block;padding-top:6px;color:#aebdca;font-size:8px;font-weight:normal;letter-spacing:1.2px">01 &nbsp; PLAN</span>
</td>
<td class="av-route-step" width="34%" align="center" style="padding:14px 4px 0;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px">
<span style="color:#ff8a42;font-size:15px">◆</span><br><span style="display:block;padding-top:6px;color:#aebdca;font-size:8px;font-weight:normal;letter-spacing:1.2px">02 &nbsp; MOVE</span>
</td>
<td class="av-route-step" width="33%" align="right" style="padding:14px 0 0 8px;color:#ffffff;font-size:10px;font-weight:bold;letter-spacing:1px">
<span style="color:#ff8a42;font-size:15px">●</span><br><span style="display:block;padding-top:6px;color:#aebdca;font-size:8px;font-weight:normal;letter-spacing:1.2px">03 &nbsp; DELIVER</span>
</td>
</tr>
</table>
</td></tr>
</table>
</td></tr>

<!-- Full-width freight visual -->
<tr><td style="padding:0;background:#ffffff">
<img src="https://images.unsplash.com/photo-1494412519320-aa613dfb7738?auto=format&amp;fit=crop&amp;w=1360&amp;q=85" width="680" alt="Aerial view of international cargo containers" style="display:block;width:100%;max-width:680px;height:auto;border:0">
</td></tr>

<!-- Message -->
<tr><td class="av-pad" style="padding:34px 36px 12px;background:#ffffff">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:2px">BUILT AROUND YOUR BUSINESS</div>
<h2 style="margin:10px 0 12px;color:#10243b;font-size:25px;line-height:1.2;letter-spacing:-.6px">A better route starts<br>with the right partner.</h2>
<div style="color:#536477;font-size:13px;line-height:1.85">{{body_html}}</div>
</td></tr>

<!-- Route graphic -->
<tr><td class="av-pad" style="padding:23px 36px 10px;background:#ffffff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#fff7f1" style="background:#fff7f1;border-left:3px solid #f26722">
<tr><td style="padding:15px 17px">
<div style="color:#a65a34;font-size:8px;font-weight:bold;letter-spacing:1.6px">The Airvox Logistics Approach</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:9px">
<tr>
<td width="33%" valign="middle" style="color:#10243b;font-size:11px;font-weight:bold">Your origin</td>
<td width="34%" align="center" valign="middle" style="color:#f26722;font-size:19px;font-weight:bold">······➜</td>
<td width="33%" align="right" valign="middle" style="color:#10243b;font-size:11px;font-weight:bold">Your market</td>
</tr>
</table>
<div style="margin-top:7px;color:#7c6c63;font-size:10px;line-height:1.6">One coordinated journey, with the right freight option for the shipment.</div>
</td></tr>
</table>
</td></tr>

<!-- Services -->
<tr><td class="av-pad" style="padding:29px 36px 0;background:#ffffff">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:2px">THE RIGHT WAY TO MOVE</div>
<h2 style="margin:8px 0 15px;color:#10243b;font-size:21px;line-height:1.25">One partner. Four ways forward.</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr>
<td class="av-service" width="50%" valign="top" style="padding:0 10px 15px 0">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:2px solid #f26722">
<tr><td style="padding:12px 0 0">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px">01 &nbsp; / &nbsp; AIR</div>
<div style="margin-top:5px;color:#10243b;font-size:14px;font-weight:bold">Air Freight</div>
<div style="margin-top:5px;color:#69798a;font-size:11px;line-height:1.65">For time-sensitive and priority cargo.</div>
</td></tr></table>
</td>
<td class="av-service" width="50%" valign="top" style="padding:0 0 15px 10px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:2px solid #d7e0e8">
<tr><td style="padding:12px 0 0">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px">02 &nbsp; / &nbsp; OCEAN</div>
<div style="margin-top:5px;color:#10243b;font-size:14px;font-weight:bold">Ocean Freight</div>
<div style="margin-top:5px;color:#69798a;font-size:11px;line-height:1.65">FCL and LCL shipping options.</div>
</td></tr></table>
</td>
</tr>
<tr>
<td class="av-service" width="50%" valign="top" style="padding:0 10px 0 0">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:2px solid #d7e0e8">
<tr><td style="padding:12px 0 0">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px">03 &nbsp; / &nbsp; ROAD</div>
<div style="margin-top:5px;color:#10243b;font-size:14px;font-weight:bold">Road Transportation</div>
<div style="margin-top:5px;color:#69798a;font-size:11px;line-height:1.65">Domestic and cross-border coordination.</div>
</td></tr></table>
</td>
<td class="av-service" width="50%" valign="top" style="padding:0 0 0 10px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:2px solid #d7e0e8">
<tr><td style="padding:12px 0 0">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:1px">04 &nbsp; / &nbsp; SUPPORT</div>
<div style="margin-top:5px;color:#10243b;font-size:14px;font-weight:bold">Customs &amp; Warehousing</div>
<div style="margin-top:5px;color:#69798a;font-size:11px;line-height:1.65">Documentation, clearance and storage.</div>
</td></tr></table>
</td>
</tr>
</table>
</td></tr>

<!-- Call to action and attachments -->
<tr><td class="av-pad" style="padding:30px 36px 0;background:#ffffff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#10243b" style="background:#10243b">
<tr><td style="padding:22px 22px 23px">
<div style="color:#ff9a67;font-size:8px;font-weight:bold;letter-spacing:1.8px">LET'S GET YOUR NEXT SHIPMENT MOVING</div>
<div style="margin:8px 0 14px;color:#ffffff;font-size:19px;font-weight:bold;line-height:1.3">Have cargo to move?</div>
{{cta_html}}
</td></tr>
</table>
<div style="padding-top:14px">{{attachment_url_html}}</div>
<div style="padding-top:9px">{{attachments_html}}</div>
</td></tr>

<!-- Contact -->
<tr><td class="av-pad" style="padding:29px 36px 0;background:#ffffff">
<div style="color:#f26722;font-size:9px;font-weight:bold;letter-spacing:2px">A direct line to Airvox Logistics</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:11px;border-top:1px solid #e5eaf0;border-bottom:1px solid #e5eaf0">
<tr>
<td class="av-contact" width="32%" valign="top" style="padding:14px 9px 14px 0;border-right:1px solid #e5eaf0">
<div style="color:#8a96a5;font-size:8px;font-weight:bold;letter-spacing:1px">CALL</div>
<a href="tel:+918700938034" style="display:block;margin-top:6px;color:#10243b;font-size:11px;font-weight:bold;text-decoration:none">+91 8700938034</a>
</td>
<td class="av-contact" width="40%" valign="top" style="padding:14px 9px;border-right:1px solid #e5eaf0">
<div style="color:#8a96a5;font-size:8px;font-weight:bold;letter-spacing:1px">EMAIL</div>
<a href="mailto:airvoxlogistics@gmail.com" style="display:block;margin-top:6px;color:#10243b;font-size:10px;font-weight:bold;text-decoration:none;overflow-wrap:anywhere">airvoxlogistics@gmail.com</a>
</td>
<td class="av-contact" width="28%" valign="top" style="padding:14px 0 14px 9px">
<div style="color:#8a96a5;font-size:8px;font-weight:bold;letter-spacing:1px">WEBSITE</div>
<a href="https://airvoxlogistics.co.in" style="display:block;margin-top:6px;color:#10243b;font-size:10px;font-weight:bold;text-decoration:none">airvoxlogistics.co.in</a>
</td>
</tr>
</table>
</td></tr>

<!-- Compact footer -->
<tr><td class="av-pad" style="padding:23px 36px 20px;background:#ffffff">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr>
<td valign="middle" style="color:#10243b;font-size:11px;font-weight:bold;letter-spacing:1.2px">Airvox Logistics</td>
<td align="right" valign="middle" style="color:#8a96a5;font-size:9px">Move The World Without Limits.</td>
</tr>
<tr><td colspan="2" style="padding-top:14px;color:#8995a3;font-size:10px;line-height:1.7">{{unsubscribe_html}}</td></tr>
</table>
</td></tr>
<tr><td height="5" bgcolor="#f26722" style="height:5px;background:#f26722;font-size:0;line-height:0">&nbsp;</td></tr>
</table>
</td></tr>
</table>
{{tracking_pixel}}
</body>
</html>`;


function sanitizeEmailMessageHtml(value:string):string {
 let html=String(value||'').slice(0,50000);
 html=html.replace(/<!--([\s\S]*?)-->/g,'');
 html=html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|video|audio|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,'');
 html=html.replace(/<\s*(script|style|iframe|object|embed|form|input|button|video|audio|svg|math)\b[^>]*\/?>/gi,'');
 html=html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
 html=html.replace(/\s+contenteditable\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
 const allowed=new Set(['p','br','strong','b','em','i','u','s','strike','ul','ol','li','blockquote','h2','h3','h4','a','span','div','font','hr']);
 const voidTags=new Set(['br','hr']);
 html=html.replace(/<\s*(\/?)\s*([a-z][a-z0-9:-]*)\b([^>]*)>/gi,(whole,closing,rawTag,attrs)=>{
  const tag=String(rawTag).toLowerCase();
  if(!allowed.has(tag))return '';
  if(voidTags.has(tag))return '<'+tag+'>';
  if(String(closing)==='/')return '</'+tag+'>';
  let safeAttrs='';
  if(tag==='a'){
   const hrefMatch=String(attrs).match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
   const href=String(hrefMatch?.[1]??hrefMatch?.[2]??hrefMatch?.[3]??'').trim();
   const normalised=href.replace(/[\u0000-\u0020]+/g,'');
   if(/^(https?:\/\/|mailto:|tel:)/i.test(normalised))safeAttrs+=' href="'+escapeHtml(normalised)+'"';
  }
  if(tag==='font'){
   const colorMatch=String(attrs).match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
   const color=String(colorMatch?.[1]??colorMatch?.[2]??colorMatch?.[3]??'').trim();
   if(/^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(color))safeAttrs+=' color="'+escapeHtml(color)+'"';
   const sizeMatch=String(attrs).match(/\bsize\s*=\s*(?:"([1-7])"|'([1-7])'|([1-7])(?:\s|$))/i);
   const size=String(sizeMatch?.[1]??sizeMatch?.[2]??sizeMatch?.[3]??'');
   if(size)safeAttrs+=' size="'+size+'"';
  }
  const styleMatch=String(attrs).match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const styleRaw=String(styleMatch?.[1]??styleMatch?.[2]??'');
  const declarations:string[]=[];
  for(const part of styleRaw.split(';')){
   const split=part.split(':');if(split.length<2)continue;
   const property=split.shift()!.trim().toLowerCase(),value=split.join(':').trim().toLowerCase();
   if(['color','background-color'].includes(property)&&(/^(#[0-9a-f]{3,8}|[a-z]{1,20})$/i.test(value)||/^(rgb|rgba)\([0-9,.%\s]+\)$/i.test(value)))declarations.push(property+':'+value);
   else if(property==='font-size'&&/^\d{1,3}(?:\.\d{1,2})?(?:px|pt|em|rem|%)$/.test(value))declarations.push(property+':'+value);
   else if(property==='font-weight'&&/^(normal|bold|[1-9]00)$/.test(value))declarations.push(property+':'+value);
   else if(property==='font-style'&&/^(normal|italic|oblique)$/.test(value))declarations.push(property+':'+value);
   else if(property==='text-decoration'&&/^(none|underline|line-through)$/.test(value))declarations.push(property+':'+value);
   else if(property==='text-align'&&/^(left|center|right|justify)$/.test(value))declarations.push(property+':'+value);
   else if(property==='line-height'&&/^(?:[0-9](?:\.[0-9]{1,2})?|[0-9]{1,3}(?:px|%))$/.test(value))declarations.push(property+':'+value);
  }
  if(declarations.length)safeAttrs+=' style="'+escapeHtml(declarations.join(';'))+'"';
  return '<'+tag+safeAttrs+'>';
 });
 return html.trim();
}
function normalizeEmailMessageHtml(value:string):string {
 const raw=String(value||'').trim().slice(0,50000);
 const hasMarkup=/<\/?[a-z][a-z0-9:-]*(?:\s[^>]*)?>/i.test(raw);
 const source=hasMarkup?raw:escapeHtml(stripAirvoxSignoff(raw)).replace(/\r?\n/g,'<br>');
 return sanitizeEmailMessageHtml(source);
}
function messageHtmlToPlainText(value:string):string {
 return sanitizeEmailMessageHtml(String(value||''))
  .replace(/<br\s*\/?>/gi,'\n')
  .replace(/<\/li>/gi,'\n')
  .replace(/<\/p>|<\/div>|<\/blockquote>|<\/h[2-4]>/gi,'\n')
  .replace(/<li\b[^>]*>/gi,'• ')
  .replace(/<[^>]*>/g,'')
  .replace(/&nbsp;/gi,' ')
  .replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
  .replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
  .replace(/&#(\d+);/g,(_m,code)=>{const n=Number(code);return Number.isInteger(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):'';})
  .replace(/&#x([0-9a-f]+);/gi,(_m,code)=>{const n=parseInt(code,16);return Number.isInteger(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):'';})
  .replace(/\n{3,}/g,'\n\n').trim();
}

function sanitizeEmailTemplateHtml(value:string):string {
 let html=String(value||'').slice(0,50000);
 html=html.replace(/<\s*(script|iframe|object|embed|form|input|button|video|audio)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,'');
 html=html.replace(/<\s*(script|iframe|object|embed|form|input|button|video|audio)\b[^>]*\/?>/gi,'');
 html=html.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,'');
 html=html.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|data):[\s\S]*?\2/gi,'$1="#"');
 html=html.replace(/@import[\s\S]*?;/gi,'');
 return html;
}
function validateEmailTemplate(value:string):string {
 const html=sanitizeEmailTemplateHtml(value);
 if(!/<html[\s>]/i.test(html))throw new Error('Use a complete HTML email document starting with <html>.');
 if(!html.includes('{{body_html}}'))throw new Error('Your template must include the {{body_html}} placeholder so the campaign message appears.');
 if(!html.includes('{{unsubscribe_html}}'))throw new Error('Your template must include {{unsubscribe_html}} so recipients can unsubscribe.');
 if(html.length<300)throw new Error('The email template is too short. Add your HTML layout and styles.');
 return html;
}
function compileEmailTemplate(templateHtml:string,bodyText:string,ctaLabel:string|null,ctaUrl:string|null,attachmentUrl:string|null,unsubscribeUrl:string,trackingUrl:string,attachmentNames:string[],logoSrc:string,subject:string,companyProfileUrl:string):string {
 const bodyHtml=normalizeEmailMessageHtml(bodyText);
 const cta=ctaLabel&&ctaUrl?'<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#f26722" style="border-radius:6px"><a href="'+escapeHtml(ctaUrl)+'" style="display:inline-block;padding:13px 21px;color:#ffffff;font-size:13px;font-weight:bold;text-decoration:none">'+escapeHtml(ctaLabel)+' &nbsp;&#8594;</a></td></tr></table>':'';
 const attachmentLink=attachmentUrl?'<p><a href="'+escapeHtml(attachmentUrl)+'" style="color:#f26722;font-weight:bold;text-decoration:none">View online document &#8599;</a></p>':'';
 const profileCard='<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f4f6f8;border:1px solid #e4e8ed;border-radius:7px"><tr><td style="padding:13px 15px"><div style="color:#10233e;font-size:13px;font-weight:bold">Airvox Logistics Company Profile</div><div style="margin-top:5px;color:#68778b;font-size:11px;line-height:1.5">Explore our services, network and capabilities in detail.</div><div style="margin-top:10px"><a href="'+escapeHtml(companyProfileUrl)+'" style="color:#f26722;font-size:12px;font-weight:bold;text-decoration:none">View company profile &#8599;</a></div>'+(attachmentNames.length?'<div style="margin-top:9px;color:#68778b;font-size:10px">'+attachmentNames.map(x=>'&#8226; '+escapeHtml(x)).join('<br>')+'</div>':'')+'</td></tr></table>';
 const unsubscribe='<a href="'+escapeHtml(unsubscribeUrl)+'" style="color:#68778b;text-decoration:underline">Unsubscribe</a>';
 const tracking=trackingUrl?'<img src="'+escapeHtml(trackingUrl)+'" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">':'';
 const replacements:Record<string,string>={'{{subject}}':escapeHtml(subject),'{{body_html}}':bodyHtml,'{{logo_src}}':escapeHtml(logoSrc),'{{cta_html}}':cta,'{{attachment_url_html}}':attachmentLink,'{{attachments_html}}':profileCard,'{{unsubscribe_html}}':unsubscribe,'{{tracking_pixel}}':tracking};
 let html=String(templateHtml||'').replace(/\{\{(subject|body_html|logo_src|cta_html|attachment_url_html|attachments_html|unsubscribe_html|tracking_pixel)\}\}/g,token=>replacements[token]??'');
 if(!String(templateHtml||'').includes('{{attachments_html}}'))html+='<p><a href="'+escapeHtml(companyProfileUrl)+'" style="color:#f26722;font-weight:bold;text-decoration:none">View Airvox Logistics company profile &#8599;</a></p>';
 if(!String(templateHtml||'').includes('{{unsubscribe_html}}'))html+=unsubscribe;
 if(!String(templateHtml||'').includes('{{tracking_pixel}}'))html+=tracking;
 return html;
}
function getHost(host: string) {
  const allowed = ['smtp.gmail.com', 'smtp.zoho.com', 'smtp.zoho.in', 'smtp.zoho.eu', 'smtppro.zoho.com', 'smtppro.zoho.in', 'smtppro.zoho.eu'];
  if (!allowed.includes(host)) throw new Error('Unsupported SMTP host. Choose Gmail or Zoho from Settings.');
  return host;
}

const SMTP_OPERATION_TIMEOUT_MS = 20000;
async function smtpWithTimeout<T>(operation: Promise<T>, label: string, timeoutMs = SMTP_OPERATION_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('SMTP timeout while ' + label + '.')), timeoutMs);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
async function smtpReadLine(conn: SMTPConnection): Promise<string> {
  while (!conn.buffer.includes('\r\n')) {
    const part = await smtpWithTimeout(conn.reader.read(), 'waiting for server response');
    if (part.done) throw new Error('SMTP server closed the connection unexpectedly.');
    conn.buffer += decoder.decode(part.value, { stream: true });
    if (conn.buffer.length > 65536) throw new Error('SMTP response was too large.');
  }
  const end = conn.buffer.indexOf('\r\n');
  const line = conn.buffer.slice(0, end);
  conn.buffer = conn.buffer.slice(end + 2);
  return line;
}
async function smtpReply(conn: SMTPConnection) {
  const lines: string[] = [];
  let line = await smtpReadLine(conn);
  lines.push(line);
  const code = Number(line.slice(0, 3));
  if (!Number.isFinite(code)) throw new Error('Invalid response from SMTP server.');
  while (line[3] === '-') { line = await smtpReadLine(conn); lines.push(line); if (lines.length > 30) throw new Error('SMTP response contained too many lines.'); }
  return { code, text: lines.join('\n') };
}
async function smtpWrite(conn: SMTPConnection, line: string) { await smtpWithTimeout(conn.writer.write(encoder.encode(`${line}\r\n`)), 'writing to server'); }
async function smtpCommand(conn: SMTPConnection, command: string, expected: number[]) {
  await smtpWrite(conn, command);
  const reply = await smtpReply(conn);
  if (!expected.includes(reply.code)) throw new Error(`SMTP ${reply.code}: ${reply.text.replace(/\r?\n/g, ' ').slice(0, 180)}`);
  return reply;
}
async function smtpConnect(config: MailConfig, password: string): Promise<SMTPConnection> {
  const socket = connect({ hostname: getHost(config.smtp_host), port: config.smtp_port }, { secureTransport: 'on' as const, allowHalfOpen: true });
  let conn: SMTPConnection | undefined;
  try {
    await smtpWithTimeout(socket.opened, 'connecting to server');
    conn = { socket, reader: socket.readable.getReader(), writer: socket.writable.getWriter(), buffer: '' };
    const greeting = await smtpReply(conn);
    if (greeting.code !== 220) throw new Error(`SMTP server rejected connection: ${greeting.code}`);
    await smtpCommand(conn, 'EHLO airvox-business-portal.local', [250]);
    await smtpCommand(conn, 'AUTH LOGIN', [334]);
    await smtpCommand(conn, toB64(encoder.encode(config.sender_address)), [334]);
    await smtpCommand(conn, toB64(encoder.encode(password)), [235]);
    return conn;
  } catch (error) {
    if (conn) await smtpClose(conn);
    else { try { await socket.close(); } catch { /* socket never opened */ } }
    throw error;
  }
}
async function smtpClose(conn: SMTPConnection) {
  // Never wait for a QUIT reply: some SMTP servers stall after accepting DATA.
  try { await conn.reader.cancel(); } catch { /* already closed */ }
  try { await conn.writer.abort(); } catch { /* already closed */ }
  try { await conn.socket.close(); } catch { /* already closed */ }
}
async function testSmtp(config: MailConfig, password: string) {
  const conn = await smtpConnect(config, password);
  try { await smtpCommand(conn, 'NOOP', [250]); }
  finally { await smtpClose(conn); }
}

function smtpErrorGuidance(error: unknown, config?: MailConfig): string {
  const message = error instanceof Error ? error.message : 'SMTP authentication failed.';
  if (!/\bSMTP 535\b/i.test(message)) return message;

  if (config?.provider === 'zoho') {
    return 'Zoho rejected the SMTP login (535) for ' + config.sender_address +
      '. The server was reached, but the mailbox credentials were rejected. Use the full Zoho mailbox address (or a verified alias), the password generated for that same Zoho mailbox, and the exact server shown in Zoho Mail > Server Configurations (' +
      config.smtp_host + '). If 2-Step Verification is enabled, use a Zoho app-specific password, not your Google or normal account password.';
  }
  if (config?.provider === 'gmail') {
    return 'Google rejected the SMTP login (535) for ' + config.sender_address +
      '. Use the full Google account address that generated the 16-character Google App Password. App Passwords require 2-Step Verification; a normal Google password will not work. Some managed, Advanced Protection, or security-key-only accounts cannot use App Passwords.';
  }
  return message;
}
async function sendOne(env:Env,campaign:any,recipient:string,config:MailConfig,recipientId:string){
 const attachments=await loadCampaignFiles(env,campaign.id);
 const profile=await env.DB.prepare("SELECT id FROM brand_assets WHERE asset_type='company_profile_pdf' ORDER BY created_at DESC LIMIT 1").first<any>();
 if(!profile)throw new Error('The Airvox Logistics company-profile PDF is missing. Upload it in Email Settings.');
 const total=attachments.reduce((sum:number,item:any)=>sum+Number(item.size_bytes||item.data?.byteLength||0),0);
 if(total>attachmentBudget(config.provider))throw new Error('Attachments exceed the safe size for this email provider. Reduce the files and retry.');
 const logo=await loadAirvoxLogo(),logoSrc=logo?'cid:airvox-logo':AIRVOX_LOGO_URL;
 const password=await decryptCredential(config.encrypted_password,config.password_iv,env);
 const senderName=normalizeSenderDisplayName(config.sender_name),subject=String(campaign.subject).replace(/[\r\n]/g,' ').slice(0,180);
 const sig=await hmac(recipient.toLowerCase(),env.UNSUBSCRIBE_SECRET||'');
 let baseUrl=String(campaign.app_base_url||'https://airvoxlogistics.co.in');if(baseUrl.endsWith('/'))baseUrl=baseUrl.slice(0,-1);
 const unsubscribeUrl=baseUrl+'/unsubscribe?email='+encodeURIComponent(recipient)+'&sig='+sig;
 const trackingSig=campaign.track_opens?await hmac('open:'+recipientId,env.UNSUBSCRIBE_SECRET||''):'';
 const trackingUrl=trackingSig?baseUrl+'/open/'+encodeURIComponent(recipientId)+'?sig='+trackingSig:'';
 const names=attachments.map((item:any)=>item.filename);
 const companyProfileUrl=baseUrl+'/company-profile';
 const plain=stripAirvoxSignoff(messageHtmlToPlainText(String(campaign.body)))+(campaign.attachment_url?'\n\nOnline document: '+campaign.attachment_url:'')+'\n\nCompany profile: '+companyProfileUrl+(names.length?'\n\nAdditional attachments: '+names.join(', '):'')+'\n\nAirvox Logistics\n+91 8700938034\nairvoxlogistics@gmail.com\nhttps://airvoxlogistics.co.in\n\nUnsubscribe: '+unsubscribeUrl;
 const template=validateEmailTemplate(String(campaign.email_template_html||DEFAULT_EMAIL_TEMPLATE_HTML));
 const html=compileEmailTemplate(template,campaign.body,campaign.cta_label,campaign.cta_url,campaign.attachment_url,unsubscribeUrl,trackingUrl,names,logoSrc,subject,companyProfileUrl);
 const mixed='airvox_mixed_'+crypto.randomUUID().replace(/-/g,''),related='airvox_related_'+crypto.randomUUID().replace(/-/g,''),alt='airvox_alt_'+crypto.randomUUID().replace(/-/g,'');
 const lines=['From: '+encodeHeader(senderName)+' <'+config.sender_address+'>','To: '+recipient,'Subject: '+encodeHeader(subject),'List-Unsubscribe: <'+unsubscribeUrl+'>','List-Unsubscribe-Post: List-Unsubscribe=One-Click','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+mixed+'"','',
 '--'+mixed,'Content-Type: multipart/related; boundary="'+related+'"','',
 '--'+related,'Content-Type: multipart/alternative; boundary="'+alt+'"','',
 '--'+alt,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',base64Lines(toB64(encoder.encode(plain))),
 '--'+alt,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',base64Lines(toB64(encoder.encode(html))),'--'+alt+'--'];
 if(logo)lines.push('--'+related,'Content-Type: image/png; name="Airvox-Logistics-Logo.png"','Content-Disposition: inline; filename="Airvox-Logistics-Logo.png"','Content-ID: <airvox-logo>','Content-Transfer-Encoding: base64','',base64Lines(toB64(logo)));
 lines.push('--'+related+'--');
 for(const item of attachments){
  const filename=safeAttachmentName(item.filename),ascii=mimeSafeFilename(filename),bytes=item.data as Uint8Array;
  if(!bytes.byteLength)throw new Error('Attachment data is empty: '+filename);
  const encoded=encodeURIComponent(filename).replace(/['()]/g,x=>'%'+x.charCodeAt(0).toString(16).toUpperCase());
  lines.push('--'+mixed,'Content-Type: '+item.content_type+'; name="'+ascii+'"','Content-Disposition: attachment; filename="'+ascii+'"; filename*=UTF-8\'\''+encoded,'Content-Transfer-Encoding: base64','',base64Lines(toB64(bytes)));
 }
 lines.push('--'+mixed+'--','');
 const message=lines.join('\r\n').split('\r\n').map(line=>line.startsWith('.')?'.'+line:line).join('\r\n');
 if(encoder.encode(message).byteLength>MAX_EMAIL_MESSAGE_BYTES)throw new Error('The encoded message is over the 24 MB delivery safety cap. Reduce the attachments.');
 const conn=await smtpConnect(config,password);
 try{
  await smtpCommand(conn,'MAIL FROM:<'+config.sender_address+'>',[250]);
  await smtpCommand(conn,'RCPT TO:<'+recipient+'>',[250,251]);
  await smtpCommand(conn,'DATA',[354]);
  await smtpWithTimeout(conn.writer.write(encoder.encode(message.replace(/\r?\n/g,'\r\n')+'\r\n.\r\n')), 'uploading the email message', 30000);
  const reply=await smtpReply(conn);if(reply.code!==250)throw new Error('SMTP '+reply.code+': '+reply.text.slice(0,180));
 }finally{await smtpClose(conn);}
}

async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = cookieValue(request, COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`SELECT users.id, users.email, users.username, users.display_name, users.role, users.is_active, users.must_change_password FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>? AND users.is_active=1`).bind(tokenHash, Math.floor(Date.now() / 1000)).first<User>();
  return row || null;
}
async function requireUser(request: Request, env: Env) {
  const user = await currentUser(request, env);
  return user;
}
function normalizeSenderDisplayName(value: string | null | undefined) {
  const clean = String(value || '').replace(/[\r\n]/g, ' ').trim().slice(0, 100);
  return !clean || /^airvox\s+logistics$/i.test(clean) ? 'Airvox Logistics' : clean;
}
async function senderProfileRow(env: Env, profileId?: string): Promise<(MailConfig & { id: string; is_default?: number }) | null> {
  const row = profileId
    ? await env.DB.prepare('SELECT * FROM email_sender_profiles WHERE id=?').bind(profileId).first<any>()
    : await env.DB.prepare('SELECT * FROM email_sender_profiles ORDER BY is_default DESC, updated_at DESC LIMIT 1').first<any>();
  if (row) return { ...row, sender_name: normalizeSenderDisplayName(row.sender_name) } as MailConfig & { id: string; is_default?: number };
  if (profileId) return null;
  const legacy = await env.DB.prepare('SELECT * FROM email_settings WHERE id=1').first<MailConfig>();
  return legacy ? { ...legacy, id: 'legacy-' + legacy.provider, is_default: 1, sender_name: normalizeSenderDisplayName(legacy.sender_name) } : null;
}
async function settingsRow(env: Env) { return senderProfileRow(env); }

async function saveSenderProfile(env: Env, input: {
  id?: string; provider?: string; senderName?: string; senderAddress?: string;
  smtpHost?: string; smtpPort?: number; appPassword?: string; makeDefault?: boolean;
}) {
  const provider = String(input.provider || '').toLowerCase();
  if (provider !== 'gmail' && provider !== 'zoho') throw new Error('Choose Gmail or Zoho Mail.');
  const requestedHost = String(input.smtpHost || '').trim().toLowerCase();
  if (provider === 'zoho' && !/^(smtp|smtppro)\\.zoho\\.(com|in|eu)$/.test(requestedHost)) {
    throw new Error('Choose a valid Zoho SMTP server host.');
  }
  const host = provider === 'gmail' ? 'smtp.gmail.com' : requestedHost;
  const email = String(input.senderAddress || '').trim().toLowerCase();
  const password = String(input.appPassword || '').replace(/\\s/g, '');
  if (!validEmail(email)) throw new Error('Enter the full sender mailbox address.');
  if (password.length > 256) throw new Error('App password is too long.');
  const requestedId = String(input.id || '').trim();
  const existing = requestedId
    ? await env.DB.prepare('SELECT * FROM email_sender_profiles WHERE id=?').bind(requestedId).first<any>()
    : await env.DB.prepare('SELECT * FROM email_sender_profiles WHERE provider=? AND sender_address=? COLLATE NOCASE').bind(provider, email).first<any>();
  if (requestedId && !existing) throw new Error('Sender profile not found. Refresh Email Settings.');
  if (!password && !existing) throw new Error('Enter the app password for this new sender profile.');
  if (!password && existing && (
    existing.provider !== provider ||
    String(existing.sender_address).toLowerCase() !== email ||
    existing.smtp_host !== host
  )) throw new Error('Enter the new app password when changing the provider, mailbox address or SMTP host.');
  const encrypted = password
    ? await encryptCredential(password, env)
    : { encrypted_password: existing.encrypted_password, password_iv: existing.password_iv };
  const profileId = existing ? String(existing.id) : id();
  const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM email_sender_profiles').first<any>();
  const shouldBeDefault = input.makeDefault === true || Number(count?.count || 0) === 0;
  const senderName = normalizeSenderDisplayName(String(input.senderName || 'Airvox Logistics').trim().slice(0, 100));
  const timestamp = now();
  const statements: D1PreparedStatement[] = [];
  if (shouldBeDefault) statements.push(env.DB.prepare('UPDATE email_sender_profiles SET is_default=0 WHERE is_default=1'));
  if (existing) {
    statements.push(env.DB.prepare('UPDATE email_sender_profiles SET provider=?,sender_name=?,sender_address=?,smtp_host=?,smtp_port=465,encrypted_password=?,password_iv=?,is_default=?,updated_at=? WHERE id=?')
      .bind(provider, senderName, email, host, encrypted.encrypted_password, encrypted.password_iv, shouldBeDefault ? 1 : Number(existing.is_default || 0), timestamp, profileId));
  } else {
    statements.push(env.DB.prepare('INSERT INTO email_sender_profiles(id,provider,sender_name,sender_address,smtp_host,smtp_port,encrypted_password,password_iv,is_default,created_at,updated_at) VALUES(?,?,?,?,?,465,?,?,?,?,?)')
      .bind(profileId, provider, senderName, email, host, encrypted.encrypted_password, encrypted.password_iv, shouldBeDefault ? 1 : 0, timestamp, timestamp));
  }
  await env.DB.batch(statements);
  return profileId;
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '');
  const method = request.method.toUpperCase();
  if (method !== 'GET' && !originOkay(request)) return fail('Request origin could not be verified.', 403);

  if (path === '/status' && method === 'GET') {
    const userCount = await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
    const user = await currentUser(request, env);
    return json({ initialized: (userCount?.count || 0) > 0, authenticated: !!user, user: user ? { id: user.id, email: user.role === 'admin' ? user.email : null, username: user.username, displayName: user.display_name, role: user.role, mustChangePassword: !!user.must_change_password } : undefined });
  }

  if (path === '/quote' && method === 'POST') {
    const input = await body<{ name: string; email: string; phone?: string; company?: string; service?: string; origin?: string; destination?: string; details?: string; website?: string }>(request);
    if (String(input.website || '').trim()) return json({ success: true }, 201);
    const name = String(input.name || '').trim().slice(0, 100);
    const email = String(input.email || '').trim().toLowerCase();
    const phone = String(input.phone || '').trim().slice(0, 30);
    const company = String(input.company || '').trim().slice(0, 120);
    const service = String(input.service || '').trim().slice(0, 80);
    const origin = String(input.origin || '').trim().slice(0, 120);
    const destination = String(input.destination || '').trim().slice(0, 120);
    const details = String(input.details || '').trim().slice(0, 3000);
    if (name.length < 2 || !validEmail(email)) return fail('Enter your name and a valid email address.');
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
    const ipHash = await sha256(clientIp + ':' + (env.SETUP_TOKEN || 'airvox-quote-rate-limit'));
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = await env.DB.prepare('SELECT COUNT(*) AS count FROM quote_requests WHERE ip_hash=? AND created_at>?').bind(ipHash, cutoff).first<{ count: number }>();
    if ((recent?.count || 0) >= 5) return fail('Too many enquiries from this connection. Please contact AIRVOX by email or phone.', 429);
    await env.DB.prepare('INSERT INTO quote_requests(id,name,email,phone,company,service,origin,destination,details,status,ip_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id(), name, email, phone || null, company || null, service || null, origin || null, destination || null, details || null, 'new', ipHash, now()).run();
    return json({ success: true }, 201);
  }
  if (path === '/setup' && method === 'POST') {
    const input = await body<{ email: string; password: string; setupToken: string }>(request);
    if (!env.SETUP_TOKEN || !safeEqual(input.setupToken || '', env.SETUP_TOKEN)) return fail('Invalid one-time setup token.', 403);
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!validEmail(email)) return fail('Enter a valid admin email address.');
    if (password.length < 12 || password.length > 128) return fail('Use a password between 12 and 128 characters.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await passwordHash(password, salt);
    const userId = id();
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO setup_lock(id,created_at) VALUES(1,?)').bind(now()),
        env.DB.prepare('INSERT INTO users(id,email,password_hash,password_salt,role,created_at) VALUES(?,?,?,?,?,?)').bind(userId, email, toB64(hash), toB64(salt), 'admin', now()),
      ]);
    } catch {
      return fail('Initial administrator setup has already been completed.', 409);
    }
    const token = toB64(crypto.getRandomValues(new Uint8Array(32))).replace(/=+$/g, '');
    await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').bind(await sha256(token), userId, Math.floor(Date.now() / 1000) + SESSION_SECONDS, now()).run();
    return json({ success: true }, 201, { 'set-cookie': cookie(token, SESSION_SECONDS, request) });
  }

  if (path === '/login' && method === 'POST') {
    const input = await body<{ identifier?: string; email?: string; password: string }>(request);
    const identifier = String(input.identifier || input.email || '').trim().toLowerCase().slice(0, 254);
    const password = String(input.password || '');
    if (!identifier || !password) return fail('Email/username or password is incorrect.', 401);
    const t = Math.floor(Date.now() / 1000);
    const attempt = await env.DB.prepare('SELECT attempts,window_started_at,blocked_until FROM login_attempts WHERE email=?').bind(identifier).first<any>();
    if (attempt?.blocked_until > t) return fail('Too many login attempts. Try again later.', 429);
    const user = await env.DB.prepare('SELECT * FROM users WHERE (email=? COLLATE NOCASE OR username=? COLLATE NOCASE) AND is_active=1 LIMIT 1').bind(identifier, identifier).first<any>();
    const candidate = user ? await passwordHash(password, fromB64(user.password_salt)) : await passwordHash(password, new Uint8Array(16));
    const valid = !!user && safeEqual(toB64(candidate), user.password_hash);
    if (!valid) {
      const windowStarted = !attempt || t - attempt.window_started_at > 900 ? t : attempt.window_started_at;
      const attempts = !attempt || t - attempt.window_started_at > 900 ? 1 : (attempt.attempts || 0) + 1;
      const blockedUntil = attempts >= 5 ? t + 900 : 0;
      await env.DB.prepare('INSERT INTO login_attempts(email,attempts,window_started_at,blocked_until) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET attempts=excluded.attempts,window_started_at=excluded.window_started_at,blocked_until=excluded.blocked_until').bind(identifier, attempts, windowStarted, blockedUntil).run();
      return fail('Email/username or password is incorrect.', 401);
    }
    await env.DB.prepare('DELETE FROM login_attempts WHERE email=?').bind(identifier).run();
    const token = toB64(crypto.getRandomValues(new Uint8Array(32))).replace(/=+$/g, '');
    await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)').bind(await sha256(token), user.id, t + SESSION_SECONDS, now()).run();
    return json({ success: true }, 200, { 'set-cookie': cookie(token, SESSION_SECONDS, request) });
  }

  if (path === '/logout' && method === 'POST') {
    const token = cookieValue(request, COOKIE);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
    return json({ success: true }, 200, { 'set-cookie': cookie('', 0, request) });
  }

  if (path.startsWith('/unsubscribe') && method === 'GET') return unsubscribe(request, env);

  const user = await requireUser(request, env);
  if (!user) return fail('Please log in to continue.', 401);

  if (user.must_change_password && !(path === '/change-password' && method === 'POST')) {
    return fail('Change your temporary password before using the portal.', 403);
  }

  if (path === '/change-password' && method === 'POST') {
    if (!user.must_change_password) return fail('No forced password change is pending.', 409);
    const input = await body<{ newPassword: string; confirmPassword: string }>(request);
    const newPassword = String(input.newPassword || '');
    const confirmPassword = String(input.confirmPassword || '');
    if (newPassword.length < 12 || newPassword.length > 128) return fail('Use a password between 12 and 128 characters.');
    if (newPassword !== confirmPassword) return fail('The passwords do not match.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await passwordHash(newPassword, salt);
    const token = cookieValue(request, COOKIE);
    const tokenHash = await sha256(token);
    await env.DB.prepare('UPDATE users SET password_hash=?,password_salt=?,must_change_password=0 WHERE id=?').bind(toB64(hash), toB64(salt), user.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(user.id, tokenHash).run();
    return json({ success: true });
  }

  if (path === '/sender-profiles' && method === 'GET') {
    const result = await env.DB.prepare('SELECT id,provider,sender_name,sender_address,smtp_host,smtp_port,is_default,updated_at FROM email_sender_profiles ORDER BY is_default DESC,created_at ASC').all<any>();
    return json({ profiles: result.results || [] });
  }
  if (path === '/sender-profiles' && method === 'POST') {
    if (user.role !== 'admin') return fail('Only administrators can manage sender profiles.', 403);
    try {
      const input = await body<{ id?: string; provider?: string; senderName?: string; senderAddress?: string; smtpHost?: string; smtpPort?: number; appPassword?: string; makeDefault?: boolean }>(request);
      const profileId = await saveSenderProfile(env, input);
      return json({ success: true, profileId });
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Could not save sender profile.', 400);
    }
  }
  const senderProfileTestMatch = path.match(/^\\/sender-profiles\\/([^/]+)\\/test$/);
  if (senderProfileTestMatch && method === 'POST') {
    if (user.role !== 'admin') return fail('Only administrators can test sender profiles.', 403);
    const profile = await senderProfileRow(env, decodeURIComponent(senderProfileTestMatch[1]));
    if (!profile) return fail('Sender profile not found.', 404);
    try {
      await testSmtp(profile, await decryptCredential(profile.encrypted_password, profile.password_iv, env));
    } catch (error) {
      return fail(smtpErrorGuidance(error, profile), 502);
    }
    return json({ success: true, message: 'SMTP authentication succeeded for ' + profile.sender_address + '. No email was sent.' });
  }
  const senderProfileDefaultMatch = path.match(/^\\/sender-profiles\\/([^/]+)\\/default$/);
  if (senderProfileDefaultMatch && method === 'POST') {
    if (user.role !== 'admin') return fail('Only administrators can change the default sender.', 403);
    const profileId = decodeURIComponent(senderProfileDefaultMatch[1]);
    const profile = await senderProfileRow(env, profileId);
    if (!profile) return fail('Sender profile not found.', 404);
    await env.DB.batch([
      env.DB.prepare('UPDATE email_sender_profiles SET is_default=0 WHERE is_default=1'),
      env.DB.prepare('UPDATE email_sender_profiles SET is_default=1,updated_at=? WHERE id=?').bind(now(), profileId)
    ]);
    return json({ success: true });
  }

  if (path === '/brand-assets' && method === 'GET') {
    const [profile,mail]=await Promise.all([
      env.DB.prepare("SELECT filename,size_bytes,created_at FROM brand_assets WHERE asset_type='company_profile_pdf' ORDER BY created_at DESC LIMIT 1").first<any>(),
      settingsRow(env)
    ]);
    return json({profile:profile?{filename:'Airvox-Logistics-Company-Profile.pdf',size_bytes:Number(profile.size_bytes),created_at:profile.created_at}:null,attachmentBudgetBytes:attachmentBudget(mail?.provider||'gmail')});
  }
  if ((path === '/brand-assets' || path === '/brand-assets/remove') && user.role !== 'admin') return fail('Only administrators can manage the automatic company profile.',403);
  if (path === '/brand-assets' && method === 'PUT') {
    const form=await request.formData(),file=form.get('profile');
    if(!(file instanceof File)||!file.size)return fail('Choose the company-profile PDF first.');
    if(file.size>MAX_PROFILE_PDF_BYTES)return fail('The company-profile PDF must be 12 MB or smaller.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(decoder.decode(bytes.subarray(0,5))!=='%PDF-')return fail('The selected file is not a valid PDF.');
    // Campaign emails link to the shared profile URL, so replacing the PDF
    // is safe while campaigns are active and avoids blocking routine updates.
    const assetId=id(),createdAt=now(),filename=safeAttachmentName(file.name);
    const statements:any[]=[env.DB.prepare("INSERT INTO brand_assets(id,asset_type,filename,content_type,size_bytes,created_at,updated_by) VALUES(?,?,?,?,?,?,?)").bind(assetId,'company_profile_pdf',filename,'application/pdf',file.size,createdAt,user.id)];
    for(let offset=0,index=0;offset<bytes.length;offset+=D1_BLOB_CHUNK_BYTES,index++)statements.push(env.DB.prepare('INSERT INTO brand_asset_chunks(asset_id,chunk_index,data) VALUES(?,?,?)').bind(assetId,index,bytes.slice(offset,offset+D1_BLOB_CHUNK_BYTES)));
    try{for(let offset=0;offset<statements.length;offset+=50)await env.DB.batch(statements.slice(offset,offset+50));await env.DB.prepare("DELETE FROM brand_assets WHERE asset_type='company_profile_pdf' AND id<>?").bind(assetId).run();}
    catch{await env.DB.prepare('DELETE FROM brand_assets WHERE id=?').bind(assetId).run();return fail('The profile PDF could not be stored. The previous profile remains unchanged.',503);}
    return json({success:true,profile:{filename:'Airvox-Logistics-Company-Profile.pdf',size_bytes:file.size,created_at:createdAt}});
  }
  if (path === '/brand-assets' && method === 'DELETE') {
    const active=await env.DB.prepare("SELECT COUNT(*) AS count FROM campaigns WHERE status IN ('queued','sending')").first<any>();
    if((active?.count||0)>0)return fail('Wait until the active campaign finishes before removing the company profile.',409);
    await env.DB.prepare("DELETE FROM brand_assets WHERE asset_type='company_profile_pdf'").run();
    return json({success:true});
  }


  if(path==='/saved-messages'&&method==='GET'){
    const rows=await env.DB.prepare('SELECT id,name,content_html,created_at,updated_at FROM saved_messages WHERE user_id=? ORDER BY updated_at DESC,name COLLATE NOCASE ASC').bind(user.id).all<any>();
    return json({messages:rows.results||[]});
  }
  if(path==='/saved-messages'&&method==='POST'){
    const input=await body<{name:string;contentHtml:string}>(request);
    const name=String(input.name||'').trim().slice(0,80);
    const raw=String(input.contentHtml||'');
    const content=normalizeEmailMessageHtml(raw);
    if(name.length<2)return fail('Give this saved message a name of at least 2 characters.');
    if(raw.length>50000||!messageHtmlToPlainText(content)||messageHtmlToPlainText(content).length>12000)return fail('Write a message before saving it (maximum 12,000 text characters).');
    const messageId=id(),stamp=now();
    try{
      await env.DB.prepare('INSERT INTO saved_messages(id,user_id,name,content_html,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind(messageId,user.id,name,content,stamp,stamp).run();
    }catch{return fail('A saved message with that name already exists. Choose another name or update the existing message.',409);}
    return json({success:true,message:{id:messageId,name,content_html:content,created_at:stamp,updated_at:stamp}},201);
  }
  const savedMessageMatch=path.match(/^\/saved-messages\/([^/]+)$/);
  if(savedMessageMatch&&method==='PUT'){
    const messageId=decodeURIComponent(savedMessageMatch[1]);
    const existing=await env.DB.prepare('SELECT id FROM saved_messages WHERE id=? AND user_id=?').bind(messageId,user.id).first<any>();
    if(!existing)return fail('Saved message not found.',404);
    const input=await body<{name:string;contentHtml:string}>(request);
    const name=String(input.name||'').trim().slice(0,80),raw=String(input.contentHtml||''),content=normalizeEmailMessageHtml(raw);
    if(name.length<2)return fail('Give this saved message a name of at least 2 characters.');
    if(raw.length>50000||!messageHtmlToPlainText(content)||messageHtmlToPlainText(content).length>12000)return fail('Write a message before saving it (maximum 12,000 text characters).');
    try{await env.DB.prepare('UPDATE saved_messages SET name=?,content_html=?,updated_at=? WHERE id=? AND user_id=?').bind(name,content,now(),messageId,user.id).run();}
    catch{return fail('A saved message with that name already exists. Choose another name.',409);}
    return json({success:true,message:{id:messageId,name,content_html:content}});
  }
  if(savedMessageMatch&&method==='DELETE'){
    const messageId=decodeURIComponent(savedMessageMatch[1]);
    const result=await env.DB.prepare('DELETE FROM saved_messages WHERE id=? AND user_id=?').bind(messageId,user.id).run();
    if(!result.meta.changes)return fail('Saved message not found.',404);
    return json({success:true});
  }

  if (path === '/email-templates' && method === 'GET') {
    await env.DB.prepare("INSERT INTO email_templates(id,name,html,is_builtin,is_default,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,html=excluded.html,is_builtin=1,updated_at=excluded.updated_at")
      .bind('builtin-airvox-minimal','Airvox Logistics Minimal',DEFAULT_EMAIL_TEMPLATE_HTML,1,1,user.id,now(),now()).run();
    await env.DB.prepare("INSERT INTO email_templates(id,name,html,is_builtin,is_default,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,html=excluded.html,is_builtin=1,updated_at=excluded.updated_at")
      .bind('builtin-airvox-growth','Airvox Logistics Growth',DEFAULT_EMAIL_TEMPLATE_GROWTH_HTML,1,0,user.id,now(),now()).run();
    const rows=await env.DB.prepare('SELECT id,name,html,is_builtin,is_default,created_at,updated_at FROM email_templates ORDER BY is_default DESC,is_builtin DESC,name COLLATE NOCASE ASC').all<any>();
    return json({templates:rows.results||[]});
  }
  if (path === '/email-templates' && method === 'POST') {
    if(user.role!=='admin')return fail('Only administrators can create email templates.',403);
    const input=await body<{name:string;html:string;isDefault?:boolean}>(request);
    const name=String(input.name||'').trim().slice(0,60);
    if(name.length<2)return fail('Template name must contain at least 2 characters.');
    let html='';try{html=validateEmailTemplate(String(input.html||''));}catch(error){return fail(error instanceof Error?error.message:'Invalid email template.');}
    const templateId=id(),stamp=now(),makeDefault=!!input.isDefault;
    if(makeDefault)await env.DB.prepare('UPDATE email_templates SET is_default=0').run();
    await env.DB.prepare('INSERT INTO email_templates(id,name,html,is_builtin,is_default,created_by,created_at,updated_at) VALUES(?,?,?,0,?,?,?,?)')
      .bind(templateId,name,html,makeDefault?1:0,user.id,stamp,stamp).run();
    return json({success:true,template:{id:templateId,name,html,is_builtin:0,is_default:makeDefault?1:0,created_at:stamp,updated_at:stamp}},201);
  }
  if(path==='/email-templates/default'&&method==='PUT'){
    if(user.role!=='admin')return fail('Only administrators can change the default email design.',403);
    const input=await body<{id:string}>(request),templateId=String(input.id||'');
    const target=await env.DB.prepare('SELECT id FROM email_templates WHERE id=?').bind(templateId).first<any>();
    if(!target)return fail('Email template not found.',404);
    await env.DB.prepare('UPDATE email_templates SET is_default=CASE WHEN id=? THEN 1 ELSE 0 END').bind(templateId).run();
    return json({success:true,defaultTemplateId:templateId});
  }
  const emailTemplateMatch=path.match(/^\/email-templates\/([^/]+)$/);
  if(emailTemplateMatch&&method==='PUT'){
    if(user.role!=='admin')return fail('Only administrators can edit email templates.',403);
    const templateId=decodeURIComponent(emailTemplateMatch[1]);
    const existing=await env.DB.prepare('SELECT id,is_builtin FROM email_templates WHERE id=?').bind(templateId).first<any>();
    if(!existing)return fail('Email template not found.',404);
    if(Number(existing.is_builtin)===1)return fail('The starter template is protected. Create a custom copy to edit its design.',409);
    const input=await body<{name:string;html:string;isDefault?:boolean}>(request);
    const name=String(input.name||'').trim().slice(0,60);
    if(name.length<2)return fail('Template name must contain at least 2 characters.');
    let html='';try{html=validateEmailTemplate(String(input.html||''));}catch(error){return fail(error instanceof Error?error.message:'Invalid email template.');}
    if(input.isDefault)await env.DB.prepare('UPDATE email_templates SET is_default=0').run();
    await env.DB.prepare('UPDATE email_templates SET name=?,html=?,is_default=CASE WHEN ?=1 THEN 1 ELSE is_default END,updated_at=? WHERE id=?')
      .bind(name,html,input.isDefault?1:0,now(),templateId).run();
    return json({success:true});
  }
  if(emailTemplateMatch&&method==='DELETE'){
    if(user.role!=='admin')return fail('Only administrators can delete email templates.',403);
    const templateId=decodeURIComponent(emailTemplateMatch[1]);
    const existing=await env.DB.prepare('SELECT id,is_builtin,is_default FROM email_templates WHERE id=?').bind(templateId).first<any>();
    if(!existing)return fail('Email template not found.',404);
    if(Number(existing.is_builtin)===1)return fail('The Airvox Logistics starter template cannot be deleted.',409);
    await env.DB.prepare('DELETE FROM email_templates WHERE id=?').bind(templateId).run();
    if(Number(existing.is_default)===1)await env.DB.prepare("UPDATE email_templates SET is_default=CASE WHEN id='builtin-airvox-minimal' THEN 1 ELSE 0 END").run();
    return json({success:true});
  }

  if ((path === '/team' || path.startsWith('/team/')) && user.role !== 'admin') {
    return fail('Only administrators can manage team accounts.', 403);
  }

  if (path === '/team' && method === 'GET') {
    const members = await env.DB.prepare("SELECT id,username,display_name,is_active,created_at FROM users WHERE role='staff' ORDER BY created_at DESC").all();
    return json({ members: members.results });
  }

  if (path === '/team' && method === 'POST') {
    const input = await body<{ displayName: string; username: string }>(request);
    const displayName = String(input.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const username = String(input.username || '').trim().toLowerCase();
    if (displayName.length < 2) return fail('Enter the employee display name.');
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) return fail('Username must be 3–32 characters: letters, numbers, dots, underscores or hyphens.');
    const duplicate = await env.DB.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').bind(username).first<any>();
    if (duplicate) return fail('That username is already in use.', 409);
    const userId = id();
    const temporary = temporaryPassword();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await passwordHash(temporary, salt);
    try {
      await env.DB.prepare('INSERT INTO users(id,email,username,display_name,password_hash,password_salt,role,created_at,is_active,must_change_password,created_by) VALUES(?,?,?,?,?,?,?,?,1,1,?)')
        .bind(userId, 'staff-' + userId + '@airvox.invalid', username, displayName, toB64(hash), toB64(salt), 'staff', now(), user.id).run();
    } catch {
      return fail('Could not create this staff account. Check the username and try again.', 409);
    }
    return json({ member: { id: userId, username, displayName, isActive: true }, temporaryPassword: temporary }, 201);
  }

  const resetTeamMatch = path.match(/^\/team\/([^/]+)\/reset-password$/);
  if (resetTeamMatch && method === 'POST') {
    const memberId = decodeURIComponent(resetTeamMatch[1]);
    const member = await env.DB.prepare("SELECT id,username,display_name FROM users WHERE id=? AND role='staff'").bind(memberId).first<any>();
    if (!member) return fail('Staff account not found.', 404);
    const temporary = temporaryPassword();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await passwordHash(temporary, salt);
    await env.DB.prepare('UPDATE users SET password_hash=?,password_salt=?,must_change_password=1 WHERE id=?').bind(toB64(hash), toB64(salt), memberId).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(memberId).run();
    return json({ member: { id: member.id, username: member.username, displayName: member.display_name }, temporaryPassword: temporary });
  }

  const teamMemberMatch = path.match(/^\/team\/([^/]+)$/);
  if (teamMemberMatch && method === 'PATCH') {
    const memberId = decodeURIComponent(teamMemberMatch[1]);
    const input = await body<{ active: boolean }>(request);
    if (typeof input.active !== 'boolean') return fail('Choose whether the account should be active.');
    const member = await env.DB.prepare("SELECT id FROM users WHERE id=? AND role='staff'").bind(memberId).first<any>();
    if (!member) return fail('Staff account not found.', 404);
    await env.DB.prepare('UPDATE users SET is_active=? WHERE id=?').bind(input.active ? 1 : 0, memberId).run();
    if (!input.active) await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(memberId).run();
    return json({ success: true, active: input.active });
  }

  if ((path === '/quotes' || path.startsWith('/quotes/')) && user.role !== 'admin') {
    return fail('This module is not available to staff accounts.', 403);
  }

  if (path === '/quotes' && method === 'GET') {
    const quotes = await env.DB.prepare('SELECT id,name,email,phone,company,service,origin,destination,details,status,created_at FROM quote_requests ORDER BY created_at DESC LIMIT 100').all();
    return json({ quotes: quotes.results });
  }

  if (path.startsWith('/quotes/') && method === 'PATCH') {
    const quoteId = decodeURIComponent(path.slice('/quotes/'.length));
    const input = await body<{ status: string }>(request);
    const status = ['new', 'contacted', 'closed'].includes(input.status) ? input.status : '';
    if (!quoteId || !status) return fail('Choose a valid enquiry status.');
    const result = await env.DB.prepare('UPDATE quote_requests SET status=? WHERE id=?').bind(status, quoteId).run();
    if ((result.meta?.changes || 0) === 0) return fail('Quote enquiry not found.', 404);
    return json({ success: true });
  }
  if (path === '/overview' && method === 'GET') {
    const stats = await env.DB.prepare(`SELECT COUNT(*) AS campaigns, COALESCE(SUM(total_recipients),0) AS recipients, COALESCE(SUM(sent_count),0) AS sent, COALESCE(SUM(failed_count),0) AS failed FROM campaigns`).first<any>();
    const recent = await env.DB.prepare('SELECT id,name,subject,status,total_recipients,sent_count,failed_count,created_at FROM campaigns ORDER BY created_at DESC LIMIT 6').all();
    const configured = await env.DB.prepare('SELECT sender_address FROM email_settings WHERE id=1').first<any>();
    return json({ stats, recent: recent.results, mailConfigured: !!configured });
  }

  if (path === '/campaigns' && method === 'GET') {
    const campaigns = await env.DB.prepare(`SELECT campaigns.id,campaigns.name,campaigns.subject,campaigns.status,campaigns.total_recipients,campaigns.sent_count,campaigns.failed_count,campaigns.created_at,campaigns.completed_at,campaigns.track_opens,(SELECT COUNT(*) FROM recipients WHERE recipients.campaign_id=campaigns.id AND recipients.first_opened_at IS NOT NULL) AS opened_count FROM campaigns ORDER BY campaigns.created_at DESC LIMIT 100`).all();
    return json({ campaigns: campaigns.results });
  }

  const campaignResumeMatch = path.match(/^\/campaigns\/([^/]+)\/resume$/);
  if (campaignResumeMatch && method === 'POST') {
    if (user.role !== 'admin') return fail('Only administrators can resume campaigns.', 403);
    const campaignId = decodeURIComponent(campaignResumeMatch[1]);
    const existing = await env.DB.prepare('SELECT id,status FROM campaigns WHERE id=?').bind(campaignId).first<any>();
    if (!existing) return fail('Campaign not found.', 404);
    if (String(existing.status) !== 'sending') return fail('Only a stalled sending campaign can be resumed.', 409);
    const pending = await env.DB.prepare("SELECT COUNT(*) AS count FROM recipients WHERE campaign_id=? AND status='pending'").bind(campaignId).first<any>();
    if (Number(pending?.count || 0) < 1) return fail('There are no pending recipients to resume.', 409);
    const uncertain = await env.DB.prepare("UPDATE recipients SET status='failed',error_message='Delivery outcome could not be confirmed during manual recovery. Check the sender mailbox before retrying.' WHERE campaign_id=? AND status='sending'").bind(campaignId).run();
    if (Number(uncertain.meta?.changes || 0) > 0) {
      await env.DB.prepare('UPDATE campaigns SET failed_count=failed_count+? WHERE id=?').bind(Number(uncertain.meta.changes), campaignId).run();
    }
    const resumed = await env.DB.prepare("UPDATE campaigns SET status='queued',completed_at=NULL WHERE id=? AND status='sending'").bind(campaignId).run();
    if (Number(resumed.meta?.changes || 0) === 0) return fail('Campaign state changed. Refresh and try again.', 409);
    try { await env.EMAIL_QUEUE.send({ campaignId }); }
    catch {
      await env.DB.prepare("UPDATE campaigns SET status='failed',completed_at=? WHERE id=? AND status='queued'").bind(now(), campaignId).run();
      return fail('The campaign could not be re-queued. Pending recipients were preserved.', 503);
    }
    return json({ success: true, pending: Number(pending.count), uncertainMarkedFailed: Number(uncertain.meta?.changes || 0) });
  }

  const campaignDeleteMatch = path.match(/^\/campaigns\/([^/]+)$/);
  if (campaignDeleteMatch && method === 'DELETE') {
    if (user.role !== 'admin') return fail('Only administrators can delete campaign history.', 403);
    const campaignId = decodeURIComponent(campaignDeleteMatch[1]);
    const existing = await env.DB.prepare('SELECT id,status FROM campaigns WHERE id=?').bind(campaignId).first<any>();
    if (!existing) return fail('Campaign not found.', 404);
    if (!['completed', 'failed'].includes(String(existing.status))) {
      return fail('Only completed or failed campaigns can be deleted. Queued and sending campaigns are protected.', 409);
    }
    const guard = "EXISTS(SELECT 1 FROM campaigns WHERE id=? AND status IN ('completed','failed'))";
    const deleted = await env.DB.batch([
      env.DB.prepare('DELETE FROM campaign_attachment_chunks WHERE attachment_id IN (SELECT id FROM campaign_attachments WHERE campaign_id=? AND '+guard+')').bind(campaignId, campaignId),
      env.DB.prepare('DELETE FROM campaign_attachments WHERE campaign_id=? AND '+guard).bind(campaignId, campaignId),
      env.DB.prepare('DELETE FROM recipients WHERE campaign_id=? AND '+guard).bind(campaignId, campaignId),
      env.DB.prepare("DELETE FROM campaigns WHERE id=? AND status IN ('completed','failed')").bind(campaignId)
    ]);
    if (Number(deleted[3]?.meta?.changes || 0) === 0) {
      return fail('Campaign status changed. Refresh the history and try again.', 409);
    }
    return json({ success: true });
  }

  if (path.startsWith('/campaigns/') && method === 'GET') {
    const campaignId = path.split('/')[2];
    const campaign = await env.DB.prepare('SELECT * FROM campaigns WHERE id=?').bind(campaignId).first<any>();
    if (!campaign) return fail('Campaign not found.', 404);
    const recipients = await env.DB.prepare('SELECT id,email,status,error_message,sent_at,first_opened_at FROM recipients WHERE campaign_id=? ORDER BY created_at ASC').bind(campaignId).all();
    const attachments = await env.DB.prepare('SELECT id,filename,content_type,size_bytes FROM campaign_attachments WHERE campaign_id=? ORDER BY created_at ASC').bind(campaignId).all();
    return json({ campaign, recipients: recipients.results, attachments: attachments.results });
  }

  if(path==='/campaigns'&&method==='POST'){
   const form=await request.formData();let parsed:unknown=[];
   try{parsed=JSON.parse(String(form.get('recipients')||'[]'));}catch{return fail('Recipient list is not valid.');}
   const input={name:String(form.get('name')||''),subject:String(form.get('subject')||''),message:String(form.get('message')||''),recipients:parsed,ctaLabel:String(form.get('ctaLabel')||''),ctaUrl:String(form.get('ctaUrl')||''),attachmentUrl:String(form.get('attachmentUrl')||''),templateId:String(form.get('templateId')||'builtin-airvox-minimal'),consentConfirmed:String(form.get('consentConfirmed')||'')==='true',trackOpens:String(form.get('trackOpens')||'')==='true'};
   const files=form.getAll('attachments').filter((x):x is File=>x instanceof File&&x.size>0);
   if(files.length>4)return fail('A campaign can have at most 4 optional attachments.');
   const profileMeta=await env.DB.prepare("SELECT size_bytes FROM brand_assets WHERE asset_type='company_profile_pdf' ORDER BY created_at DESC LIMIT 1").first<any>();
   if(!profileMeta)return fail('Upload the Airvox Logistics company-profile PDF in Email Settings before sending campaigns.',409);
   const senderProfileId=String(form.get('senderProfileId')||'').trim();
   const mailForBudget=senderProfileId?await senderProfileRow(env,senderProfileId):await settingsRow(env);
   if(!mailForBudget)return fail('Save at least one sender profile in Email Settings before creating a campaign.',409);
   const rawBudget=attachmentBudget(mailForBudget.provider||'gmail');
   const customBytes=files.reduce((sum,f)=>sum+f.size,0);
   if(customBytes>rawBudget)return fail('Keep optional attachments within '+Math.floor(rawBudget/1048576)+' MB total for this email provider. The company profile will be linked securely in the email instead of attached.');
   const upload:Array<{id:string;filename:string;contentType:string;size:number;data:Uint8Array}>=[];
   for(const file of files){
    if(file.size>MAX_SINGLE_ATTACHMENT_BYTES)return fail(safeAttachmentName(file.name)+' is larger than 10 MB.');
    const filename=safeAttachmentName(file.name),contentType=attachmentMimeType(filename);
    if(!contentType)return fail('Unsupported file type. Use PDF, images, Word, Excel, CSV or TXT.');
    upload.push({id:id(),filename,contentType,size:file.size,data:new Uint8Array(await file.arrayBuffer())});
   }
   const name=String(input.name||'New campaign').trim().slice(0,100),subject=String(input.subject||'').trim(),rawMessage=String(input.message||'').trim();
   const message=normalizeEmailMessageHtml(rawMessage),plainMessage=messageHtmlToPlainText(message);
   if(!subject||subject.length>180||!plainMessage||plainMessage.length>12000||rawMessage.length>50000)return fail('Add a subject and message (maximum 12,000 text characters).');
   const selectedTemplate=await env.DB.prepare('SELECT id,name,html FROM email_templates WHERE id=?').bind(input.templateId).first<any>();
   if(!selectedTemplate)return fail('The selected email design no longer exists. Refresh the template list and choose another.',409);
   let selectedTemplateHtml='';try{selectedTemplateHtml=validateEmailTemplate(String(selectedTemplate.html||''));}catch(error){return fail(error instanceof Error?error.message:'The selected email template is invalid.',409);}

   if(!input.consentConfirmed)return fail('Confirm that recipients have permission to receive this message.');
   if(!Array.isArray(input.recipients))return fail('Add at least one recipient.');
   const submitted=input.recipients.map(e=>String(e).trim().toLowerCase()).filter(Boolean);
   if(!submitted.length)return fail('No email addresses were found.');
   if(submitted.some(e=>!validEmail(e)))return fail('One or more email addresses are invalid.');
   const recipients=[...new Set(submitted)];if(recipients.length>100)return fail('A campaign can contain at most 100 recipients.');
   const mail=mailForBudget;
   if(!env.UNSUBSCRIBE_SECRET||env.UNSUBSCRIBE_SECRET.length<32)return fail('UNSUBSCRIBE_SECRET is not configured on the server.',503);
   const active=await env.DB.prepare("SELECT COUNT(*) AS count FROM campaigns WHERE status IN ('queued','sending')").first<any>();
   if((active?.count||0)>=5)return fail('Please wait for an active campaign to finish before creating another.',429);
   const suppressedRows=await env.DB.prepare('SELECT email FROM suppression_list WHERE email IN ('+recipients.map(()=>'?').join(',')+')').bind(...recipients).all<any>();
   const suppressed=new Set(suppressedRows.results.map((r:any)=>r.email.toLowerCase())),allowed=recipients.filter(e=>!suppressed.has(e));
   if(!allowed.length)return fail('All submitted addresses are on the suppression list.');
   const campaignId=id(),ctaUrl=input.ctaUrl?String(input.ctaUrl).trim():'',attachmentUrl=input.attachmentUrl?String(input.attachmentUrl).trim():'',createdAt=now();
   if(ctaUrl&&!/^https:\/\//i.test(ctaUrl))return fail('CTA link must start with https://.');
   if(attachmentUrl&&!/^https:\/\//i.test(attachmentUrl))return fail('Document link must start with https://.');
   await env.DB.prepare('INSERT INTO campaigns(id,name,subject,body,cta_label,cta_url,attachment_url,status,total_recipients,created_by,created_at,consent_confirmed,app_base_url,track_opens,email_template_id,email_template_name,email_template_html,sender_profile_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)').bind(campaignId,name,subject,message,String(input.ctaLabel||'').slice(0,80)||null,ctaUrl||null,attachmentUrl||null,'queued',allowed.length,user.id,createdAt,url.origin,input.trackOpens?1:0,selectedTemplate.id,selectedTemplate.name,selectedTemplateHtml,mail.id).run();
   const recipientsSql=allowed.map(email=>env.DB.prepare('INSERT INTO recipients(id,campaign_id,email,status,created_at) VALUES(?,?,?,?,?)').bind(id(),campaignId,email,'pending',createdAt));
   const filesSql=upload.map(f=>env.DB.prepare('INSERT INTO campaign_attachments(id,campaign_id,filename,content_type,size_bytes,data,created_at) VALUES(?,?,?,?,?,?,?)').bind(f.id,campaignId,f.filename,f.contentType,f.size,new Uint8Array(0),createdAt));
   const chunks:any[]=[];
   for(const file of upload)for(let offset=0,index=0;offset<file.data.length;offset+=D1_BLOB_CHUNK_BYTES,index++)chunks.push(env.DB.prepare('INSERT INTO campaign_attachment_chunks(attachment_id,chunk_index,data) VALUES(?,?,?)').bind(file.id,index,file.data.slice(offset,offset+D1_BLOB_CHUNK_BYTES)));
   try{await env.DB.batch([...recipientsSql,...filesSql]);for(let offset=0;offset<chunks.length;offset+=50)await env.DB.batch(chunks.slice(offset,offset+50));}
   catch{await env.DB.prepare('DELETE FROM campaigns WHERE id=?').bind(campaignId).run();return fail('Campaign storage failed. No emails were queued.',503);}
   try{await env.EMAIL_QUEUE.send({campaignId});}
   catch{
    await env.DB.prepare("UPDATE campaigns SET status='failed',completed_at=? WHERE id=?").bind(now(),campaignId).run();
    await env.DB.prepare("UPDATE recipients SET status='failed',error_message='The email queue could not accept this campaign. No messages were sent.' WHERE campaign_id=? AND status='pending'").bind(campaignId).run();
    await env.DB.prepare('UPDATE campaigns SET failed_count=total_recipients WHERE id=?').bind(campaignId).run();
    await env.DB.prepare('DELETE FROM campaign_attachment_chunks WHERE attachment_id IN (SELECT id FROM campaign_attachments WHERE campaign_id=?)').bind(campaignId).run();
      await env.DB.prepare("UPDATE campaign_attachments SET data=X'' WHERE campaign_id=?").bind(campaignId).run();
    return fail('The campaign could not be queued. No emails were sent.',503);
   }
   return json({campaignId,total:allowed.length,suppressed:recipients.length-allowed.length,attachments:upload.length},201);
  }

  if ((path === '/settings' || path === '/settings/test') && user.role !== 'admin') return fail('Only administrators can manage email settings.', 403);

  if (path === '/settings' && method === 'GET') {
    const s = await settingsRow(env);
    return json({ settings: s ? { provider:s.provider,sender_name:s.sender_name,sender_address:s.sender_address,smtp_host:s.smtp_host,smtp_port:s.smtp_port,updated_at:(s as any).updated_at,configured:true,id:(s as any).id } : { provider:'gmail',sender_name:'Airvox Logistics',sender_address:'',smtp_host:'smtp.gmail.com',smtp_port:465,configured:false } });
  }
  if (path === '/settings' && method === 'PUT') {
    try {
      const input = await body<{ id?:string; provider?:string; senderName?:string; senderAddress?:string; smtpHost?:string; smtpPort?:number; appPassword?:string }>(request);
      const current = await settingsRow(env);
      const profileId = await saveSenderProfile(env,{...input,id:input.id || (current as any)?.id,makeDefault:true});
      return json({ success:true,profileId });
    } catch (error) {
      return fail(error instanceof Error?error.message:'Could not save sender settings.',400);
    }
  }
  if (path === '/settings/test' && method === 'POST') {
    const s = await settingsRow(env);
    if (!s) return fail('Save at least one sender profile first.', 409);
    try { await testSmtp(s, await decryptCredential(s.encrypted_password, s.password_iv, env)); }
    catch (e) { return fail(smtpErrorGuidance(e, s), 502); }
    return json({ success: true, message: 'SMTP authentication succeeded. No email was sent.' });
  }

  return fail('Not found.', 404);
}

async function unsubscribe(request: Request, env: Env) {
  const url = new URL(request.url);
  const email = (url.searchParams.get('email') || '').trim().toLowerCase();
  const signature = url.searchParams.get('sig') || '';
  if (!validEmail(email) || !env.UNSUBSCRIBE_SECRET) return new Response('Invalid unsubscribe link.', { status: 400 });
  if (request.method === 'POST') {
    const content = await request.text();
    if (content !== 'List-Unsubscribe=One-Click') return new Response('Invalid unsubscribe request.', { status: 400 });
  } else if (request.method !== 'GET') return new Response('Method not allowed.', { status: 405 });
  const expected = await hmac(email, env.UNSUBSCRIBE_SECRET);
  if (!safeEqual(signature, expected)) return new Response('Invalid unsubscribe link.', { status: 403 });
  await env.DB.prepare('INSERT INTO suppression_list(email,reason,created_at) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING').bind(email, 'unsubscribe', now()).run();
  if (request.method === 'POST') return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
  return new Response('<!doctype html><html><body style="font-family:Arial;background:#f4f7fb;padding:48px;color:#172b45"><main style="max-width:520px;margin:auto;background:white;padding:32px;border-radius:12px"><h2>You are unsubscribed</h2><p>This email address has been added to the AIRVOX suppression list.</p></main></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}


async function companyProfile(request: Request, env: Env): Promise<Response> {
 if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed.', { status: 405, headers: { Allow: 'GET, HEAD' } });
 const profile = await loadBrandProfile(env);
 if (!profile) return new Response('Company profile not found.', { status: 404 });
 return new Response(request.method === 'HEAD' ? null : profile.data, {
  headers: {
   'content-type': 'application/pdf',
   'content-length': String(profile.size_bytes),
   'content-disposition': 'inline; filename="Airvox-Logistics-Company-Profile.pdf"',
   'cache-control': 'public, max-age=3600',
   'x-content-type-options': 'nosniff'
  }
 });
}

const OPEN_PIXEL = Uint8Array.from([71,73,70,56,57,97,1,0,1,0,128,0,0,0,0,0,255,255,255,33,249,4,1,0,0,0,0,44,0,0,0,0,1,0,1,0,0,2,2,68,1,0,59]);
async function trackOpen(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const match = url.pathname.match(/^\/open\/([0-9a-f-]{36})$/i);
  if (!match || !env.UNSUBSCRIBE_SECRET) return new Response(null, { status: 404 });
  const recipientId = match[1];
  const signature = url.searchParams.get('sig') || '';
  const expected = await hmac('open:' + recipientId, env.UNSUBSCRIBE_SECRET);
  if (!safeEqual(signature, expected)) return new Response(null, { status: 404 });
  try {
    const eligible = await env.DB.prepare('SELECT recipients.id FROM recipients JOIN campaigns ON campaigns.id=recipients.campaign_id WHERE recipients.id=? AND campaigns.track_opens=1').bind(recipientId).first<{ id: string }>();
    if (!eligible) return new Response(null, { status: 404 });
    if (request.method === 'GET') {
      await env.DB.prepare('UPDATE recipients SET first_opened_at=COALESCE(first_opened_at,?) WHERE id=?').bind(now(), recipientId).run();
    }
  } catch {
    // Analytics failures must not affect normal email rendering.
  }
  return new Response(request.method === 'HEAD' ? null : OPEN_PIXEL, {
    status: 200,
    headers: {
      'content-type': 'image/gif',
      'content-length': String(OPEN_PIXEL.length),
      'cache-control': 'no-store, no-cache, must-revalidate, private',
      pragma: 'no-cache',
      expires: '0',
    },
  });
}

async function consumeQueue(batch: MessageBatch<{ campaignId: string }>, env: Env) {
  for (const message of batch.messages) {
    const campaignId = message.body.campaignId;
    const campaign = await env.DB.prepare('SELECT * FROM campaigns WHERE id=?').bind(campaignId).first<any>();
    if (!campaign || !['queued', 'sending'].includes(campaign.status)) { message.ack(); continue; }
    const mail = campaign.sender_profile_id ? await senderProfileRow(env, String(campaign.sender_profile_id)) : await settingsRow(env);
    const interrupted = await env.DB.prepare("SELECT id FROM recipients WHERE campaign_id=? AND status='sending' LIMIT 1").bind(campaignId).first<any>();
    if (interrupted) {
      await env.DB.prepare("UPDATE recipients SET status='failed',error_message='Delivery outcome could not be confirmed after a worker interruption. Check the sender mailbox before retrying.' WHERE id=?").bind(interrupted.id).run();
      await env.DB.prepare('UPDATE campaigns SET failed_count=failed_count+1 WHERE id=?').bind(campaignId).run();
    }
    const next = await env.DB.prepare('SELECT id,email FROM recipients WHERE campaign_id=? AND status=\'pending\' ORDER BY created_at ASC LIMIT 1').bind(campaignId).first<any>();
    if (!next) {
      await env.DB.prepare('UPDATE campaigns SET status=\'completed\',completed_at=? WHERE id=?').bind(now(), campaignId).run();
      await env.DB.prepare('DELETE FROM campaign_attachment_chunks WHERE attachment_id IN (SELECT id FROM campaign_attachments WHERE campaign_id=?)').bind(campaignId).run();
      await env.DB.prepare("UPDATE campaign_attachments SET data=X'' WHERE campaign_id=?").bind(campaignId).run();
      message.ack(); continue;
    }
    const claimed = await env.DB.prepare('UPDATE recipients SET status=\'sending\' WHERE id=? AND status=\'pending\'').bind(next.id).run();
    if ((claimed.meta?.changes || 0) === 0) { message.ack(); continue; }
    await env.DB.prepare('UPDATE campaigns SET status=\'sending\' WHERE id=?').bind(campaignId).run();
    try {
      if (!mail) throw new Error('Sender settings were removed before sending.');
      await sendOne(env, campaign, next.email, mail, next.id);
      const markedSent = await env.DB.prepare("UPDATE recipients SET status='sent',sent_at=?,error_message=NULL WHERE id=? AND status='sending'").bind(now(), next.id).run();
      if (Number(markedSent.meta?.changes || 0) > 0) await env.DB.prepare('UPDATE campaigns SET sent_count=sent_count+1 WHERE id=?').bind(campaignId).run();
    } catch (error) {
      const messageText = smtpErrorGuidance(error, mail || undefined).slice(0, 240);
      const markedFailed = await env.DB.prepare("UPDATE recipients SET status='failed',error_message=? WHERE id=? AND status='sending'").bind(messageText, next.id).run();
      if (Number(markedFailed.meta?.changes || 0) > 0) await env.DB.prepare('UPDATE campaigns SET failed_count=failed_count+1 WHERE id=?').bind(campaignId).run();
    }
    const remaining = await env.DB.prepare('SELECT COUNT(*) AS count FROM recipients WHERE campaign_id=? AND status=\'pending\'').bind(campaignId).first<any>();
    if ((remaining?.count || 0) > 0) await env.EMAIL_QUEUE.send({ campaignId }, { delaySeconds: 1 });
    else {
      await env.DB.prepare('UPDATE campaigns SET status=\'completed\',completed_at=? WHERE id=?').bind(now(), campaignId).run();
      await env.DB.prepare('DELETE FROM campaign_attachment_chunks WHERE attachment_id IN (SELECT id FROM campaign_attachments WHERE campaign_id=?)').bind(campaignId).run();
      await env.DB.prepare("UPDATE campaign_attachments SET data=X'' WHERE campaign_id=?").bind(campaignId).run();
    }
    message.ack();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    let response: Response;
    if (url.pathname === '/' || url.pathname === '/index.html') response = Response.redirect(new URL('/portal.html', url).toString(), 302);
    else if (url.pathname === '/company-profile') response = await companyProfile(request, env);
    else if (url.pathname.startsWith('/api/')) response = await api(request, env);
    else if (url.pathname.startsWith('/open/')) response = await trackOpen(request, env);
    else if (url.pathname === '/unsubscribe') response = await unsubscribe(request, env);
    else response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://images.unsplash.com https://airvoxlogistics.co.in; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  async queue(batch: MessageBatch<{ campaignId: string }>, env: Env) { await consumeQueue(batch, env); },
} satisfies ExportedHandler<Env, { campaignId: string }>;
