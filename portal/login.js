/* Log in page: students get an emailed code, new or not; admins use a password and an authenticator app. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, email = "", factorId = "", newStudent = null, backTo = "student-login", verified = false, problem = "";
  var AGE_NOTE = "gmi-portal-age";
  var WHY = {
    same_email: "Your parent or guardian's email has to be different from yours.",
    guardian_needed: "Please add your parent or guardian's name and email.",
    missing_details: "Please check your name and age.",
    guardian_limit: "We can't send more requests to that parent's email. Please write to info@globalmusicinitiative.org.",
    login_needed: "That took too long. Please reload the page and start again."
  };

  function show(id) {
    ["student-login", "sign-up", "too-young", "check-email", "admin-login", "second-step"].forEach(function (s) { $(s).hidden = s !== id; });
  }
  /* Students and chapter teams log in the same way, with an emailed code. */
  function setKind(chapter) {
    $("login-title").textContent = chapter ? "Chapter log in" : "Student log in";
    $("chapter-note").hidden = $("to-student").hidden = !chapter;
    $("to-new").hidden = $("to-chapter").hidden = chapter;
  }
  function fromHash() {
    setKind(location.hash === "#chapter");
    if (location.hash === "#admin") show("admin-login");
    else if (location.hash === "#student" && verified) {
      verified = false; db.auth.signOut(); show("student-login");
    } else if (location.hash === "#new" || verified) showSignUp();
    else show("student-login");
  }
  function showSignUp() {
    // Someone who said they're under 13 can't go back and pick another age in this tab.
    show(sessionStorage.getItem(AGE_NOTE) ? "too-young" : "sign-up");
    $("n-email-field").hidden = verified; $("n-email").required = !verified;
    if (verified) $("sign-up-intro").textContent = "Your email is checked. Tell us a little about you to finish.";
  }
  async function tooYoung() {
    sessionStorage.setItem(AGE_NOTE, "1");
    $("sign-up-form").reset(); newStudent = null;
    show("too-young");
    if (!verified) return;
    // They had already checked an email address, so have the server forget it.
    verified = false;
    try { await P.call("student-signup", { age_group: "under-13" }); } finally { await db.auth.signOut(); }
  }

  async function route() {
    var me = await P.account();
    if (!me) return false;
    if (me.kind === "student") { location.replace("student.html"); return true; }
    if (me.kind === "chapter") { location.replace("tasks.html"); return true; }
    if (me.kind === "staff") {
      if (me.verified) location.replace("admin.html"); else await secondStep();
      return true;
    }
    // A checked email address with no account yet: finish signing up.
    if (newStudent) {
      var r = await P.call("student-signup", newStudent);
      newStudent = null;
      if (r.status === 200 || r.data.error === "already_set_up") { location.replace("student.html"); return true; }
      problem = WHY[r.data.error] || "Something went wrong. Please try again.";
      verified = true; showSignUp();
      P.status($("sign-up-form"), problem, false);
      return true;
    }
    verified = true; showSignUp();
    return true;
  }

  async function sendCode(address, isNew) {
    email = address;
    var r = await db.auth.signInWithOtp({ email: email, options: { shouldCreateUser: isNew } });
    if (r.error && r.error.status === 429) return "Please wait a minute before asking for another code.";
    if (r.error && (isNew || !r.error.status || r.error.status >= 500)) throw r.error;
    // When logging in, the same words whether or not the address has an account.
    $("code-sent").textContent = isNew ? "We sent a code to " + email + ". Check your spam folder too."
      : "If " + email + " has an account, a code is on its way. Check your spam folder too.";
    backTo = isNew ? "sign-up" : "student-login";
    P.status($("code-form"), ""); $("code").value = "";
    show("check-email"); $("code").focus();
  }

  async function secondStep() {
    var f = await db.auth.mfa.listFactors();
    if (f.error) throw f.error;
    var ready = f.data.totp[0];
    if (ready) factorId = ready.id;
    else {
      // Clear a setup that was started but never finished, then begin a fresh one.
      for (var old of f.data.all) await db.auth.mfa.unenroll({ factorId: old.id });
      var made = await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app", issuer: "GMI portal" });
      if (made.error) throw made.error;
      factorId = made.data.id;
      $("qr").src = made.data.totp.qr_code;
      $("secret").textContent = made.data.totp.secret;
      $("set-up").hidden = false; $("use-app").hidden = true;
      $("second-title").textContent = "Protect your account";
    }
    show("second-step");
    $("app-code").focus();
  }

  P.onSubmit($("email-form"), async function () {
    newStudent = null;
    return sendCode($("email").value.trim(), false);
  });

  $("n-age").addEventListener("change", function () {
    var age = $("n-age").value, minor = age === "13-17";
    if (age === "under-13") { tooYoung(); return; }
    $("n-details").hidden = !age; $("n-guardian").hidden = !minor;
    $("n-g-name").required = $("n-g-email").required = minor;
  });
  P.onSubmit($("sign-up-form"), async function () {
    var minor = $("n-age").value === "13-17", mine = $("n-email").value.trim(), theirs = $("n-g-email").value.trim();
    if (minor && !verified && mine.toLowerCase() === theirs.toLowerCase()) return WHY.same_email;
    newStudent = { age_group: $("n-age").value, first_name: $("n-first").value, instrument: $("n-instrument").value,
                   guardian_name: minor ? $("n-g-name").value : "", guardian_email: minor ? theirs : "" };
    if (!verified) return sendCode(mine, true);
    problem = "";
    await route();
    return problem;
  });
  $("start-over").addEventListener("click", function () {
    show(backTo);
  });
  P.onSubmit($("code-form"), async function () {
    var r = await db.auth.verifyOtp({ email: email, token: P.digits($("code").value), type: "email" });
    if (r.error) return "That code didn't work. It may be mistyped or too old.";
    await route();
  });

  P.onSubmit($("password-form"), async function () {
    var r = await db.auth.signInWithPassword({ email: $("admin-email").value.trim(), password: $("password").value });
    $("password").value = "";
    if (r.error && r.error.status === 429) return "Too many tries. Please wait a few minutes.";
    if (r.error) return "That email and password don't match.";
    var me = await P.account();
    if (!me || me.kind !== "staff") { await db.auth.signOut(); return "This account isn't an admin account."; }
    await route();
  });
  $("forgot").addEventListener("click", async function () {
    var form = $("password-form"), who = $("admin-email");
    if (!who.reportValidity()) return;
    await db.auth.resetPasswordForEmail(who.value.trim(), { redirectTo: new URL("reset.html", location.href).href });
    P.status(form, "If that's an admin account, a reset link is on its way.", true);
  });

  P.onSubmit($("app-form"), async function () {
    var r = await db.auth.mfa.challengeAndVerify({ factorId: factorId, code: P.digits($("app-code").value) });
    $("app-code").value = "";
    if (r.error) return "That code didn't work. Wait for a new one and try again.";
    await route();
  });

  window.addEventListener("hashchange", fromHash);
  fromHash();
  P.start(route);
})(window.Portal);
