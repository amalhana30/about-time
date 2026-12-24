// About Time. — questionnaire connector
// Place at the end of apply.html, after both existing scripts.
// Keep applications closed until the privacy notice, inbox and launch checks are ready.
(() => {
  "use strict";
  const API = "/api/apply";
  const NOTICE = "/privacy.html";
  const $ = id => document.getElementById(id);
  const steps = [...document.querySelectorAll(".card .step")];
  const originalGo = window.go;
  if (steps.length !== 5 || typeof originalGo !== "function") return;
  const [welcome, about, preferences, final, complete] = steps;
  const start = welcome.querySelector(".next");
  const submit = final.querySelector(".next");
  const back = final.querySelector(".back");
  const preview = document.querySelector(".preview");
  const errors = [$("aboutError"), $("preferenceError"), $("error")];
  let open = false, version = "", siteKey = "";
  let busy = false, preparing = false, submitted = false;
  let pending = null, token = "", widget = null, loadingWidget = false;
  let photos = [];
  const read = id => $(id).value.trim();
  const say = (where, message) => { where.textContent = message; };
  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };

  // Fail closed while loading or if notice/configuration is unavailable.
  start.disabled = true;
  say(preview, "Checking application availability…");
  const availability = make("p", "small", "Please wait…");
  availability.setAttribute("role", "status");
  welcome.insertBefore(availability, welcome.querySelector(".buttons"));
  const style = make("style");
  style.textContent = `
    .at-consent {display:flex;align-items:flex-start;gap:10px;margin:14px 0;
      padding:13px;background:#ffffffb0;border:1px solid white;border-radius:14px;
      font-size:14px;font-weight:500;line-height:1.5}
    .at-consent input {width:19px;height:19px;flex:0 0 19px;margin:2px 0 0;
      accent-color:#758dbb}
    .at-consent-box {margin:18px 0}
    .at-link {color:#344b79;text-decoration:underline}
    button:disabled {opacity:.55;cursor:not-allowed}
    .at-security {margin:18px 0 8px;max-width:100%;min-height:1px}
    .at-reference {font-size:13px;overflow-wrap:anywhere;padding:12px;
      background:#ffffffb0;border-radius:13px;user-select:all}
  `;
  document.head.appendChild(style);

  function checkbox(id, text, parent, before = null) {
    const label = make("label", "at-consent");
    const input = make("input");
    input.type = "checkbox";
    input.id = id;
    label.append(input, document.createTextNode(text));
    parent.insertBefore(label, before);
    return input;
  }
  const welcomeBox = make("div", "at-consent-box");
  welcomeBox.hidden = true;
  const intro = make("p", "small",
    "Please read the privacy notice before continuing. Your application is not a public profile.");
  const link = make("a", "at-link", "Read our privacy notice");
  link.href = NOTICE;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  intro.append(document.createTextNode(" "), link);
  welcomeBox.append(intro);
  const adult = checkbox("atAdult", "I confirm that I am at least 18 years old.", welcomeBox);
  const ready = checkbox("atReady", "I confirm that I am eligible and genuinely looking for marriage.", welcomeBox);
  const acknowledged = checkbox("atPrivacy", "I have read and understood the privacy notice.", welcomeBox);
  const welcomeError = make("p", "error");
  welcomeError.setAttribute("role", "alert");
  welcomeBox.append(welcomeError);
  welcome.insertBefore(welcomeBox, welcome.querySelector(".buttons"));

  const religion = $("religion");
  const religionLabel = about.querySelector('label[for="religion"]');
  const religionPref = $("religionPreference");
  const prefLabel = preferences.querySelector('label[for="religionPreference"]');
  const bmi = $("bmi");
  const bmiLabel = about.querySelector('label[for="bmi"]');
  const relConsent = checkbox("atReligiousConsent",
    "Optional: I explicitly consent to About Time processing my religious beliefs, religious practice and religious preferences to assess possible matches.",
    about, religionLabel);
  const healthConsent = checkbox("atHealthConsent",
    "Optional: I explicitly consent to About Time processing my self-reported BMI category to assess possible matches.",
    about, bmiLabel);
  const relNote = make("p", "small", "You can continue without answering religious questions. You can withdraw your consent through Contact Cupid.");
  relConsent.parentElement.after(relNote);
  const healthNote = make("p", "small", "You can continue without sharing your BMI category.");
  healthConsent.parentElement.after(healthNote);
  const practice = $("practice");
  const practiceConsent = checkbox("atPracticeAnswer",
    "I want to answer the practising-level question.", $("islamQuestions"),
    $("islamQuestions").querySelector('label[for="practice"]'));
  const prefNote = make("p", "small", "Religious preferences are optional and only appear if you chose to share religious information.");
  preferences.insertBefore(prefNote, prefLabel);
  const oldReligionQuestions = window.religionQuestions;
  function syncPractice() {
    practice.disabled = !practiceConsent.checked;
    $("practiceValue").textContent = practiceConsent.checked ? practice.value + " / 5" : "Not answered";
  }
  practiceConsent.addEventListener("change", syncPractice);
  practice.addEventListener("input", syncPractice);
  window.religionQuestions = function () {
    oldReligionQuestions();
    if (!relConsent.checked || read("religion") !== "Islam") practiceConsent.checked = false;
    if (!relConsent.checked) $("islamQuestions").hidden = true;
    syncPractice();
  };
  function syncConsent() {
    for (const [control, label] of [[religion, religionLabel], [religionPref, prefLabel]]) {
      control.hidden = label.hidden = !relConsent.checked;
      control.disabled = !relConsent.checked;
      if (!relConsent.checked) control.value = "";
    }
    bmi.hidden = bmiLabel.hidden = !healthConsent.checked;
    bmi.disabled = !healthConsent.checked;
    if (!healthConsent.checked) bmi.value = "";
    window.religionQuestions();
  }
  relConsent.addEventListener("change", syncConsent);
  healthConsent.addEventListener("change", syncConsent);
  syncConsent();

  for (const id of ["extra", "otherReasonText", "dealbreakers"]) {
    const note = make("p", "small", "Please don't include other people's personal details, private contact information or sensitive health or religious details here.");
    $(id).after(note);
  }
  const limits = {
    name:150, nationality:150, location:200, job:200, employer:200,
    otherReasonText:2000, extra:4000, dealbreakers:4000,
    social:300, linkedin:300, phone:50, email:254
  };
  Object.entries(limits).forEach(([id, max]) => $(id).maxLength = max);
  for (const id of ["age", "ageFrom", "ageTo"]) {
    $(id).min = 18; $(id).max = 120; $(id).step = 1;
  }
  $("height").max = 300;
  $("location").placeholder = "City and country (no street address)";
  const integer = id => Number(read(id));
  const validAge = id => !!read(id) && Number.isInteger(integer(id)) && integer(id) >= 18 && integer(id) <= 120;
  function history() {
    return [...$("qualifications").querySelectorAll(".subcard")].map(card => {
      const [a, b] = [...card.querySelectorAll("input")].map(input => input.value.trim());
      return [a, b].filter(Boolean).join(" — ");
    }).filter(Boolean).join("\n");
  }
  function aboutIssue() {
    if (!validAge("age")) return "Please enter your age (18 or above).";
    if (["name", "gender", "status", "nationality", "location", "education", "employment"].some(id => !read(id))) {
      return "Please complete your name, gender, marital status, nationality, location, education and employment status.";
    }
    if (history().length > 4000) return "Please shorten your education history.";
    if (read("height") && (!Number.isFinite(+read("height")) || +read("height") <= 0 || +read("height") > 300)) return "Please enter a valid height in centimetres, or leave it blank.";
    return "";
  }
  function preferencesIssue() {
    if (!validAge("ageFrom") || !validAge("ageTo") || integer("ageFrom") > integer("ageTo")) {
      return "Please enter a valid preferred age range between 18 and 120.";
    }
    return "";
  }

  // Replace preview navigation while preserving the exact existing mascot messages.
  window.go = number => {
    if (number !== 0 && !open) return;
    if (busy || (pending && number !== 3) || (submitted && number !== 4)) return;
    if (number === 1 && !(adult.checked && ready.checked && acknowledged.checked)) {
      say(welcomeError, "Please read the privacy notice and tick all three confirmations to continue.");
      return;
    }
    if (number === 4 && !submitted) return;
    originalGo(number);
    if (number === 3) initWidget();
  };
  window.checkAbout = () => {
    const issue = aboutIssue();
    say(errors[0], issue);
    if (!issue) window.go(2);
  };
  window.checkPreferences = () => {
    const issue = preferencesIssue();
    say(errors[1], issue);
    if (!issue) window.go(3);
  };

  // Only actual user-selected photographs. Process locally; no image upload occurs
  // until the final submission. The canvas export strips original image metadata.
  const photoInput = $("photos");
  const sampleButton = final.querySelector('button[onclick="samplePhotos()"]');
  if (sampleButton) sampleButton.remove();
  window.samplePhotos = () => {};
  const addButton = final.querySelector('button[onclick*="getElementById"]');
  addButton.textContent = "+ Add photographs";
  const photoNote = final.querySelector("h3 + p + p.small");
  if (photoNote) say(photoNote, "Choose 3–5 recent photos of yourself only. No identification documents or photos of other people. Photos are resized on your device and sent only when you submit.");
  submit.textContent = "Submit application ♡";
  function renderPhotos() {
    const grid = $("photoGrid");
    grid.replaceChildren();
    photos.forEach((photo, i) => {
      const button = make("button", "photo");
      button.type = "button";
      button.disabled = busy || preparing || !!pending;
      button.setAttribute("aria-label", "Remove photograph " + (i + 1));
      const img = make("img");
      img.src = photo.url; img.alt = "Selected photograph " + (i + 1);
      button.append(img);
      button.onclick = () => window.removePhoto(i);
      grid.append(button);
    });
    for (let i = photos.length; i < 3; i++) {
      const button = make("button", "photo");
      button.type = "button";
      button.disabled = busy || preparing || !!pending;
      button.append(make("span", "", "+"));
      button.setAttribute("aria-label", "Add photograph");
      button.onclick = () => photoInput.click();
      grid.append(button);
    }
    say($("photoCount"), photos.length + " / 3 minimum · 5 maximum");
    addButton.disabled = busy || preparing || !!pending || photos.length >= 5;
    photoInput.disabled = addButton.disabled;
  }
  window.renderPhotos = renderPhotos;
  window.removePhoto = i => {
    if (busy || preparing || pending || !photos[i]) return;
    URL.revokeObjectURL(photos[i].url);
    photos.splice(i, 1);
    renderPhotos();
  };
  async function resize(file) {
    if (file.size > 20000000) throw Error("size");
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve; image.onerror = reject; image.src = url;
      });
      if (!image.naturalWidth || !image.naturalHeight) throw Error("image");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("image");
      for (const max of [1280, 1000, 750, 500]) {
        const ratio = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [.87, .72, .57]) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
          if (blob && blob.type === "image/jpeg" && blob.size <= 500000) return blob;
        }
      }
      throw Error("size");
    } finally { URL.revokeObjectURL(url); }
  }
  window.addPhotos = async event => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!open || busy || preparing || pending || !files.length) return;
    preparing = true;
    say(errors[2], "Preparing your photographs…");
    renderPhotos(); updateSubmit();
    let failed = false;
    let limitReached = files.length > 5 - photos.length;
    try {
      for (const file of files.slice(0, 5 - photos.length)) {
        try {
          const blob = await resize(file);
          photos.push({blob, url: URL.createObjectURL(blob)});
        } catch { failed = true; }
      }
    } finally {
      preparing = false;
      say(errors[2], failed
        ? "Some images couldn't be opened. Try a JPEG or PNG photo under 20 MB."
        : limitReached ? "Only five photographs can be selected." : "");
      renderPhotos(); updateSubmit();
    }
  };
  function encode(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  const security = make("div", "at-security");
  security.id = "atTurnstile";
  const securityStatus = make("p", "small", "Loading security check…");
  securityStatus.setAttribute("role", "status");
  const retrySecurity = make("button", "add", "Retry security check");
  retrySecurity.type = "button";
  retrySecurity.hidden = true;
  final.insertBefore(security, errors[2]);
  final.insertBefore(securityStatus, errors[2]);
  final.insertBefore(retrySecurity, errors[2]);
  function updateSubmit() {
    submit.disabled = !open || busy || preparing || !token || submitted;
    back.disabled = busy || !!pending;
  }
  function clearToken(message) {
    token = "";
    say(securityStatus, message);
    updateSubmit();
  }
  function initWidget() {
    if (!open || widget !== null || loadingWidget || submitted) return;
    loadingWidget = true;
    retrySecurity.hidden = true;
    const render = () => {
      try {
        widget = window.turnstile.render(security, {
          sitekey: siteKey, action: "application", theme: "light",
          size: "flexible", appearance: "interaction-only",
          callback: response => {
            token = response;
            say(securityStatus, "Security check complete.");
            retrySecurity.hidden = true;
            updateSubmit();
          },
          "expired-callback": () => {
            clearToken("Security check expired. Please retry.");
            retrySecurity.hidden = false;
          },
          "error-callback": () => {
            clearToken("Security check unavailable. Please retry.");
            retrySecurity.hidden = false;
          },
          "timeout-callback": () => {
            clearToken("Security check timed out. Please retry.");
            retrySecurity.hidden = false;
          }
        });
      } catch {
        clearToken("Security check could not load.");
        retrySecurity.hidden = false;
      } finally { loadingWidget = false; }
    };
    if (window.turnstile && typeof window.turnstile.ready === "function") {
      window.turnstile.ready(render);
      return;
    }
    const script = make("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => {
      if (window.turnstile) window.turnstile.ready(render);
      else script.onerror();
    };
    script.onerror = () => {
      script.remove();
      loadingWidget = false;
      clearToken("Security check could not load. Check your internet connection.");
      retrySecurity.hidden = false;
    };
    document.head.append(script);
  }
  function resetWidget() {
    clearToken("Refreshing security check…");
    retrySecurity.hidden = false;
    if (widget !== null && window.turnstile) {
      try { window.turnstile.reset(widget); } catch {}
    } else initWidget();
  }
  retrySecurity.onclick = resetWidget;

  function collect() {
    const selected = name => document.querySelector('input[name="' + name + '"]:checked')?.value || "";
    const a = {};
    for (const id of ["name","gender","status","nationality","location","education",
      "employment","job","employer","height","honestReason","extra","educationPreference",
      "dealbreakers","social","linkedin","phone","email"]) a[id] = read(id);
    a.age = integer("age");
    a.ageFrom = integer("ageFrom");
    a.ageTo = integer("ageTo");
    a.educationHistory = history();
    a.otherReasonText = a.honestReason === "Other" ? read("otherReasonText") : "";
    a.religiousConsent = relConsent.checked;
    a.healthConsent = healthConsent.checked;
    a.religion = a.religiousConsent ? read("religion") : "";
    a.religionPreference = a.religiousConsent ? read("religionPreference") : "";
    const muslim = a.religion === "Islam";
    a.prayer = muslim ? selected("prayer") : "";
    a.alcohol = muslim ? selected("alcohol") : "";
    a.practice = muslim && practiceConsent.checked ? integer("practice") : null;
    a.bmi = a.healthConsent ? read("bmi") : "";
    a.adultConfirmed = adult.checked;
    a.marriageReady = ready.checked;
    a.privacyAcknowledged = acknowledged.checked;
    a.privacyVersion = version;
    return a;
  }
  function finalIssue() {
    if (!(adult.checked && ready.checked && acknowledged.checked)) return "Please complete the welcome confirmations.";
    if (aboutIssue() || preferencesIssue()) return "Please go back and complete the earlier questions.";
    if (photos.length < 3 || photos.length > 5) return "Please add three to five photographs.";
    const phone = read("phone"), email = read("email");
    if (!phone && !email) return "Please provide a phone number or email.";
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !$("email").checkValidity())) return "Please enter a valid email address.";
    if (phone && (!/^[+0-9(). -]+$/.test(phone) || phone.replace(/\D/g, "").length < 7)) return "Please enter a valid phone number including country code.";
    return "";
  }
  function lockFinal(locked) {
    for (const id of ["social","linkedin","phone","email"]) $(id).disabled = locked;
    renderPhotos();
    updateSubmit();
  }
  function success(id) {
    submitted = true;
    pending = null;
    token = "";
    if (widget !== null && window.turnstile) {
      try { window.turnstile.remove(widget); } catch {}
    }
    photos.forEach(p => URL.revokeObjectURL(p.url));
    photos = [];
    document.querySelectorAll(".card input, .card textarea, .card select").forEach(el => {
      if (el.type === "checkbox" || el.type === "radio") el.checked = false;
      else if (el.type !== "range") el.value = "";
    });
    $("qualifications").replaceChildren();
    renderPhotos();
    say(complete.querySelector("p"), "Your application has been received. Thank you for trusting Cupid. Keep your reference number for future enquiries.");
    const reference = make("p", "at-reference", id);
    complete.insertBefore(reference, complete.querySelector(".buttons"));
    originalGo(4);
  }
  window.finish = async () => {
    if (!open || busy || preparing || submitted || !token) return;
    if (!pending) {
      const issue = finalIssue();
      if (issue) { say(errors[2], issue); return; }
    }
    busy = true;
    say(errors[2], "");
    submit.textContent = "Sending securely…";
    lockFinal(true);
    try {
      if (!pending) {
        pending = {
          op: "apply", requestId: crypto.randomUUID(),
          application: collect(), photos: await Promise.all(photos.map(p => encode(p.blob)))
        };
      }
      const usedToken = token;
      token = "";
      const data = JSON.stringify({...pending, token: usedToken});
      if (new TextEncoder().encode(data).length > 3500000) {
        pending = null;
        throw Error("size");
      }
      const response = await fetch(API, {
        method: "POST", headers: {"Content-Type":"application/json"},
        credentials: "same-origin", cache: "no-store", body: data,
        signal: AbortSignal.timeout(90000)
      });
      const result = await response.json();
      if (response.ok && result.ok === true && result.applicantId === "AT-" + pending.requestId) {
        success(result.applicantId);
        return;
      }
      // Validation errors occur before a write, so the applicant may edit and retry.
      if (response.status === 400 && result.error === "invalid_application") {
        pending = null;
        say(errors[2], "Some details could not be accepted. Please check your answers and try again.");
      } else if (result.error === "applications_closed") {
        say(errors[2], "Applications are currently closed. Your submission has not been confirmed. Please try again when applications reopen.");
      } else if (result.error === "verification_failed" || result.error === "verification_required") {
        say(errors[2], "Please repeat the security check and retry your submission.");
      } else {
        say(errors[2], "We couldn't confirm receipt. Please retry on this page so Cupid can safely check the same submission.");
      }
    } catch (err) {
      say(errors[2], err.message === "size"
        ? "The photos are too large. Try selecting smaller photos."
        : "We couldn't confirm receipt. Please retry on this page without refreshing.");
    } finally {
      busy = false;
      if (!submitted) {
        submit.textContent = pending ? "Retry submission" : "Submit application ♡";
        lockFinal(!!pending);
        resetWidget();
      }
    }
  };
  renderPhotos();
  updateSubmit();

  async function initialise() {
    try {
      const response = await fetch(API, {cache:"no-store", credentials:"same-origin"});
      if (!response.ok) throw Error("unavailable");
      const config = await response.json();
      if (config.accepting !== true) {
        say(preview, "Applications opening soon");
        say(availability, "Cupid is getting things ready. Applications aren't open yet.");
        start.textContent = "Opening soon";
        return;
      }
      // Require a matching, published privacy notice before any data-entry screens.
      if (typeof config.privacyVersion !== "string" || !config.privacyVersion ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(config.siteKey || "")) throw Error("unavailable");
      const noticeRes = await fetch(NOTICE, {cache:"no-store", credentials:"same-origin"});
      if (!noticeRes.ok) throw Error("unavailable");
      const noticeDoc = new DOMParser().parseFromString(await noticeRes.text(), "text/html");
      if (noticeDoc.querySelector('meta[name="about-time-privacy-version"]')?.content !== config.privacyVersion) {
        throw Error("unavailable");
      }
      siteKey = config.siteKey;
      version = config.privacyVersion;
      open = true;
      welcomeBox.hidden = false;
      say(preview, "Private application");
      availability.hidden = true;
      start.disabled = false;
    } catch {
      say(preview, "Applications temporarily unavailable");
      say(availability, "Cupid is taking a little break. Please try again later.");
      start.textContent = "Please try again later";
    }
  }
  initialise();
})();
