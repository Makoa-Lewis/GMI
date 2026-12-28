/* Log in page: students get an emailed code; admins use a password and an authenticator app. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, email = "", factorId = "";

  function show(id) {
    ["student-login", "admin-login", "second-step"].forEach(function (s) { $(s).hidden = s !== id; });
  }
  function fromHash() { show(location.hash === "#admin" ? "admin-login" : "student-login"); }

  async function route() {
    var me = await P.account();
    if (!me) return false;
    if (me.kind === "student") { location.replace("student.html"); return true; }
    if (me.kind === "staff") {
      if (me.verified) location.replace("admin.html"); else await secondStep();
      return true;
    }
    await db.auth.signOut();
    return false;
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
    email = $("email").value.trim();
    var r = await db.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } });
    if (r.error && r.error.status === 429) return "Please wait a minute before asking for another code.";
    if (r.error && (!r.error.status || r.error.status >= 500)) throw r.error;
    // The same words whether or not the address was invited.
    $("code-sent").textContent = "If " + email + " has been invited, a code is on its way. Check your spam folder too.";
    $("email-form").hidden = true; $("code-form").hidden = false; $("code").focus();
  });
  $("start-over").addEventListener("click", function () {
    $("code").value = ""; P.status($("code-form"), "");
    $("code-form").hidden = true; $("email-form").hidden = false; $("email").focus();
  });
  P.onSubmit($("code-form"), async function () {
    var r = await db.auth.verifyOtp({ email: email, token: P.digits($("code").value), type: "email" });
    if (r.error) return "That code didn't work. It may be mistyped or too old.";
    if (!(await route())) return "This account isn't set up yet. Please write to info@globalmusicinitiative.org.";
  });

  P.onSubmit($("password-form"), async function () {
    var r = await db.auth.signInWithPassword({ email: $("admin-email").value.trim(), password: $("password").value });
    $("password").value = "";
    if (r.error && r.error.status === 429) return "Too many tries. Please wait a few minutes.";
    if (r.error) return "That email and password don't match.";
    if (!(await route())) return "This account isn't an admin account.";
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
