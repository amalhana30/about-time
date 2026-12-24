// GitHub path: functions/api/apply.js
// About Time. — Cloudflare Pages application gateway.
const HOST = "about-time-49m.pages.dev";
const ORIGIN = "https://" + HOST;
const MAX_BODY = 3500000;
const FIELDS = [
  "name", "age", "gender", "status", "nationality", "location",
  "education", "educationHistory", "employment", "job", "employer",
  "religion", "prayer", "alcohol", "practice", "height", "bmi",
  "honestReason", "otherReasonText", "extra", "ageFrom", "ageTo",
  "educationPreference", "religionPreference", "dealbreakers",
  "social", "linkedin", "phone", "email", "adultConfirmed",
  "marriageReady", "privacyAcknowledged", "privacyVersion",
  "religiousConsent", "healthConsent"
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function headers(type) {
  return {
    "Content-Type": type,
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow"
  };
}
function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: headers("application/json; charset=utf-8")
  });
}
function error(code, status) {
  return reply({ok: false, error: code}, status);
}
function backendURL(env) {
  try {
    const url = new URL(env.BACKEND_URL);
    if (url.origin !== "https://script.google.com" ||
        !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname) ||
        url.search || url.hash || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}
function ready(env) {
  return typeof env.BACKEND_SECRET === "string" &&
    env.BACKEND_SECRET.length >= 64 && !!backendURL(env) &&
    typeof env.TURNSTILE_SECRET === "string" && env.TURNSTILE_SECRET.length > 0 &&
    typeof env.TURNSTILE_SITE_KEY === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(env.TURNSTILE_SITE_KEY) &&
    env.TURNSTILE_SITE_KEY !== env.TURNSTILE_SECRET &&
    env.TURNSTILE_SITE_KEY !== env.BACKEND_SECRET;
}
function open(env) {
  return ready(env) && env.APPLICATIONS_ENABLED === "true" &&
    typeof env.PRIVACY_NOTICE_VERSION === "string" &&
    env.PRIVACY_NOTICE_VERSION.length > 0;
}

export async function onRequest(ctx) {
  const {request, env} = ctx;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return error("not_available", 404);

  if (request.method === "GET") {
    if (!ready(env)) return error("configuration_missing", 503);
    if (url.searchParams.get("test") === "1") {
      if (open(env)) return error("not_available", 404);
      return testPage(env.TURNSTILE_SITE_KEY);
    }
    return reply({
      siteKey: env.TURNSTILE_SITE_KEY,
      accepting: open(env),
      privacyVersion: open(env) ? env.PRIVACY_NOTICE_VERSION : ""
    });
  }

  if (request.method !== "POST") return error("method_not_allowed", 405);
  if (!ready(env)) return error("configuration_missing", 503);
  if (request.headers.get("Origin") !== ORIGIN) return error("not_authorised", 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) {
    return error("invalid_request", 415);
  }

  try {
    const body = await readJSON(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return error("invalid_request", 400);
    }

    const isCheck = body.op === "check";
    if (isCheck ? open(env) : body.op !== "apply") {
      return error("not_available", 404);
    }
    if (!isCheck && !open(env)) return error("applications_closed", 503);

    let payload = {op: isCheck ? "check" : "apply"};
    if (!isCheck) {
      payload = applicationPayload(body, env.PRIVACY_NOTICE_VERSION);
      if (!payload) return error("invalid_application", 400);
    }

    const token = body.token;
    if (typeof token !== "string" || !token.length || token.length > 2048) {
      return error("verification_required", 403);
    }

    // Server-side verification; no personal application details go to Turnstile.
    const verification = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({secret: env.TURNSTILE_SECRET.trim(), response: token}),
        redirect: "error"
      }
    );
    let verified = null;
    try { verified = await verification.json(); } catch {}
    if (!verification.ok || !verified || verified.success !== true) {
      // Diagnostics contain only recognised error names and HTTP status, never raw output.
      const known = ["missing-input-secret", "invalid-input-secret",
        "missing-input-response", "invalid-input-response", "bad-request",
        "timeout-or-duplicate", "internal-error"];
      const codes = verified && Array.isArray(verified["error-codes"])
        ? verified["error-codes"].filter(code => known.includes(code)) : [];
      const diagnostic = "verification_http_" + verification.status +
        (codes.length ? "_" + codes.join("_") : "");
      return error(isCheck ? diagnostic : "verification_failed",
        verification.ok ? 403 : 503);
    }
    if (verified.success !== true || verified.hostname !== HOST ||
        verified.action !== (isCheck ? "connection_check" : "application")) {
      return error(isCheck ? "verification_hostname_or_action_mismatch" : "verification_failed", 403);
    }

    payload.secret = env.BACKEND_SECRET;
    let result;
    try { result = await callGoogle(backendURL(env), payload); }
    catch (err) {
      const diagnostic = err && typeof err.message === "string" &&
        /^google_(?:http_[0-9]{3}|unexpected_redirect|invalid_response)$/.test(err.message)
        ? err.message : "google_connection_error";
      return error(isCheck ? diagnostic : "connection_error", 502);
    }

    if (isCheck && result.ok === true && result.ready === true) {
      return reply({ok: true, ready: true});
    }
    if (!isCheck && result.ok === true &&
        result.applicantId === "AT-" + body.requestId) {
      return reply({ok: true, applicantId: result.applicantId});
    }
    if (isCheck && ["not_authorised", "invalid_request", "storage_error"].includes(result.error)) {
      return error("google_" + result.error, 502);
    }
    if (result.error === "invalid_application") return error("invalid_application", 400);
    if (result.error === "applications_closed") return error("applications_closed", 503);
    return error("connection_error", 502);
  } catch (err) {
    if (err && err.message === "body_too_large") return error("body_too_large", 413);
    if (err && err.message === "bad_json") return error("invalid_request", 400);
    // Do not log payloads, applicants or credentials.
    return error("connection_error", 502);
  }
}

async function readJSON(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY) throw new Error("body_too_large");
  if (!request.body) throw new Error("bad_json");
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw new Error("body_too_large");
      }
      chunks.push(item.value);
    }
  } finally { reader.releaseLock(); }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(data)); }
  catch { throw new Error("bad_json"); }
}

function applicationPayload(body, version) {
  if (typeof body.requestId !== "string" || !UUID.test(body.requestId)) return null;
  const x = body.application;
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  if (x.adultConfirmed !== true || x.marriageReady !== true ||
      x.privacyAcknowledged !== true || x.privacyVersion !== version ||
      typeof x.religiousConsent !== "boolean" || typeof x.healthConsent !== "boolean") return null;
  if (![x.age, x.ageFrom, x.ageTo].every(n => Number.isInteger(n) && n >= 18 && n <= 120) ||
      x.ageFrom > x.ageTo) return null;
  if (!["Female", "Male"].includes(x.gender) ||
      !["Never married", "Divorced", "Widowed"].includes(x.status)) return null;

  const a = {};
  for (const key of FIELDS) {
    if (Object.hasOwn(x, key)) {
      const value = x[key];
      if (value !== null && !["string", "number", "boolean"].includes(typeof value)) return null;
      if (typeof value === "string" && value.length > 4000) return null;
      a[key] = value;
    }
  }
  if (!x.religiousConsent &&
      (x.religion || x.prayer || x.alcohol || x.practice || x.religionPreference)) return null;
  if (!x.healthConsent && x.bmi) return null;
  if (!Array.isArray(body.photos) || body.photos.length < 3 || body.photos.length > 5) return null;
  for (const img of body.photos) {
    if (typeof img !== "string" || img.length > 666668 ||
        img.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(img)) return null;
    const bytes = atob(img);
    if (bytes.length < 4 || bytes.length > 500000 ||
        bytes.charCodeAt(0) !== 255 || bytes.charCodeAt(1) !== 216 ||
        bytes.charCodeAt(2) !== 255 ||
        bytes.charCodeAt(bytes.length - 2) !== 255 ||
        bytes.charCodeAt(bytes.length - 1) !== 217) return null;
  }
  return {op: "apply", requestId: body.requestId, application: a, photos: body.photos};
}

async function callGoogle(url, payload) {
  const first = await fetch(url, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
    redirect: "manual"
  });
  let response = first;
  // Apps Script ContentService returns a one-time googleusercontent.com URL.
  // Follow only that destination, using GET; never forward the secret/body.
  if ([301, 302, 303].includes(first.status)) {
    const location = first.headers.get("Location");
    if (!location) throw new Error("google_unexpected_redirect");
    const target = new URL(location, url);
    if (target.origin !== "https://script.googleusercontent.com" ||
        target.username || target.password) throw new Error("google_unexpected_redirect");
    response = await fetch(target.href, {method: "GET", redirect: "error"});
  }
  if (!response.ok) throw new Error("google_http_" + response.status);
  if (!/^application\/json\b/i.test(response.headers.get("Content-Type") || "")) {
    throw new Error("google_invalid_response");
  }
  const raw = await response.text();
  if (raw.length > 5000) throw new Error("google_invalid_response");
  return JSON.parse(raw);
}

function testPage(siteKey) {
  const nonce = crypto.randomUUID();
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>About Time. — Connection test</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:radial-gradient(at 15% 15%,#d4edfa,transparent 65%),radial-gradient(at 100% 65%,#eacbf4,transparent 65%),#eef1fc;color:#243850;font:16px system-ui,sans-serif}main{max-width:420px;width:100%;padding:26px 20px;border:1px solid white;border-radius:26px;background:#ffffffb0;box-shadow:0 18px 60px #7885ba30}h1{font-size:26px;margin:0}h2{font-size:20px;margin-top:24px}p{line-height:1.5}button{width:100%;padding:15px;border:0;border-radius:30px;background:#405b96;color:white;font:600 16px system-ui;cursor:pointer}button:disabled{opacity:.45;cursor:default}#status{min-height:44px;font-weight:600;overflow-wrap:anywhere}.cf-turnstile{margin:16px 0;min-height:65px}</style>
</head><body><main>
<h1>About Time.</h1><small>The Single Logbook</small>
<h2>Private connection test</h2><small>Connection test v2</small><p>This checks your website's connection to the private Logbook. No applicant details or photos will be saved.</p>
<div class="cf-turnstile" data-sitekey="${siteKey}" data-action="connection_check" data-size="flexible" data-callback="onVerified" data-expired-callback="onExpired" data-error-callback="onExpired"></div>
<button id="test" disabled>Test connection</button><p id="status" role="status">Waiting for security check…</p>
</main>
<script nonce="${nonce}">
let token = "";
let previousResult = false;
const button = document.getElementById("test");
const status = document.getElementById("status");
window.onVerified = function(t){token=t;button.disabled=false;if(!previousResult)status.textContent="Security check complete.";};
window.onExpired = function(){token="";button.disabled=true;if(!previousResult)status.textContent="Security check expired. Please refresh or try again.";};
button.addEventListener("click",async function(){
  if(!token)return;
  button.disabled=true;previousResult=true;status.textContent="Checking connection…";
  try{
    const r=await fetch("/api/apply",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({op:"check",token:token})});
    const data=await r.json();
    if(r.ok&&data.ok&&data.ready){status.textContent="Connection successful! Your private Logbook and photo folder are reachable. Nothing was saved.";return;}
    status.textContent="Connection failed: "+(data.error||"unknown_error");
  }catch(e){status.textContent="Connection failed. Please try again.";}
  token="";if(window.turnstile)window.turnstile.reset();
});
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
</body></html>`;
  const h = headers("text/html; charset=utf-8");
  h["Content-Security-Policy"] = `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; style-src 'nonce-${nonce}'; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;
  return new Response(html, {headers: h});
}
