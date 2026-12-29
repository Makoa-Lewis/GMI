/* Reset password page: opened from the emailed link. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db;
  P.start(async function () {
    var s = await db.auth.getSession();
    if (!s.data.session) {
      $("reset-help").textContent = "This link has expired or was already used. Go back to the admin log in page and ask for a new one.";
      return;
    }
    var f = await db.auth.mfa.listFactors();
    var app = f.data && f.data.totp[0];
    if (!app) $("app-code").closest(".field").hidden = true; else $("app-code").required = true;
    $("confirm-form").hidden = false;
    P.onSubmit($("confirm-form"), async function () {
      var level = await db.auth.mfa.getAuthenticatorAssuranceLevel();
      if (app && level.data.currentLevel !== "aal2") {
        var v = await db.auth.mfa.challengeAndVerify({ factorId: app.id, code: P.digits($("app-code").value) });
        if (v.error) return "That authenticator code didn't work. Wait for a new one and try again.";
      }
      var r = await db.auth.updateUser({ password: $("new-password").value });
      if (r.error) return r.error.code === "same_password" ? "That's already your password. Choose a new one." : "That password wasn't accepted. Try a longer one.";
      await db.auth.signOut();
      location.replace("./#admin");
    });
  });
})(window.Portal);
