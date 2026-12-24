// GitHub path: functions/api/contact.js
const HOST = "about-time-49m.pages.dev";
const ORIGIN = "https://" + HOST;
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const TICKET = new RegExp("^CT-" + uuid + "$");
const categories = ["General enquiry","Application update","Correct my information","Withdraw consent","Delete my information","Match enquiry","Other privacy request"];
function json(x,status=200) {
  return new Response(JSON.stringify(x),{status,headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"
  }});
}
const error = (code,status) => json({ok:false,error:code},status);
function backend(env) {
  try {
    const u = new URL(env.BACKEND_URL);
    return u.origin === "https://script.google.com" &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u.pathname) &&
      !u.search && !u.hash && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
function configured(env) {
  return !!backend(env) && typeof env.BACKEND_SECRET === "string" && env.BACKEND_SECRET.length >= 64 &&
    typeof env.TURNSTILE_SECRET === "string" && !!env.TURNSTILE_SECRET &&
    /^[A-Za-z0-9_-]{1,100}$/.test(env.TURNSTILE_SITE_KEY || "") &&
    env.TURNSTILE_SITE_KEY !== env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY !== env.BACKEND_SECRET;
}
async function readBody(req) {
  if (!req.body || Number(req.headers.get("Content-Length") || 0) > 12000) throw Error("body");
  const reader = req.body.getReader(), chunks = [];
  let total = 0;
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      total += r.value.length;
      if (total > 12000) { await reader.cancel(); throw Error("body"); }
      chunks.push(r.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk,at); at += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
async function google(url,payload) {
  let r = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),redirect:"manual"});
  if ([301,302,303].includes(r.status)) {
    const loc = r.headers.get("Location");
    if (!loc) throw Error("redirect");
    const u = new URL(loc,url);
    if (u.origin !== "https://script.googleusercontent.com" || u.username || u.password) throw Error("redirect");
    r = await fetch(u.href,{method:"GET",redirect:"error"});
  }
  if (!r.ok || !/^application\/json\b/i.test(r.headers.get("Content-Type") || "")) throw Error("backend");
  const raw = await r.text();
  if (raw.length > 18000) throw Error("backend");
  return JSON.parse(raw);
}
export async function onRequest({request,env}) {
  if (new URL(request.url).origin !== ORIGIN) return error("not_available",404);
  if (!configured(env)) return error("configuration_missing",503);
  const enabled = env.CONTACT_ENABLED === "true" && typeof env.PRIVACY_NOTICE_VERSION === "string" && !!env.PRIVACY_NOTICE_VERSION;
  if (request.method === "GET") return json({siteKey:env.TURNSTILE_SITE_KEY,accepting:enabled,privacyVersion:enabled ? env.PRIVACY_NOTICE_VERSION : ""});
  if (request.method !== "POST") return error("method_not_allowed",405);
  if (!enabled) return error("contact_closed",503);
  if (request.headers.get("Origin") !== ORIGIN ||
      !/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) return error("not_authorised",403);
  let b;
  try { b = await readBody(request); } catch { return error("invalid_request",400); }
  if (!b || typeof b !== "object" || !["contact_create","contact_read"].includes(b.op) ||
      typeof b.ticket !== "string" || !TICKET.test(b.ticket) ||
      typeof b.accessCode !== "string" || !/^[0-9a-f]{64}$/.test(b.accessCode) ||
      typeof b.token !== "string" || !b.token || b.token.length > 2048) return error("invalid_request",400);
  const payload = {op:b.op,ticket:b.ticket,accessCode:b.accessCode,secret:env.BACKEND_SECRET};
  if (b.op === "contact_create") {
    if (!categories.includes(b.category) || typeof b.reference !== "string" ||
        (b.reference && !/^AT-[0-9a-f-]{36}$/.test(b.reference)) ||
        typeof b.message !== "string" || !b.message.trim() || b.message.length > 1500 ||
        b.privacyAcknowledged !== true || b.privacyVersion !== env.PRIVACY_NOTICE_VERSION) return error("invalid_request",400);
    Object.assign(payload,{category:b.category,reference:b.reference,message:b.message.trim(),
      privacyAcknowledged:true,privacyVersion:b.privacyVersion});
  }
  try {
    const v = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({secret:env.TURNSTILE_SECRET.trim(),response:b.token}),redirect:"error"
    });
    const verified = await v.json();
    if (!v.ok || verified.success !== true || verified.hostname !== HOST || verified.action !== b.op) return error("verification_failed",403);
    const result = await google(backend(env),payload);
    if (result.ok === true && result.ticket === b.ticket) {
      return b.op === "contact_create" ? json({ok:true,ticket:b.ticket})
        : json({ok:true,ticket:b.ticket,status:String(result.status || "").slice(0,40),reply:String(result.reply || "").slice(0,3000)});
    }
    if (result.error === "not_found") return error("not_found",404);
    if (result.error === "contact_closed") return error("contact_closed",503);
    if (result.error === "invalid_request") return error("invalid_request",400);
    return error("connection_error",502);
  } catch { return error("connection_error",502); }
}
