/* Parent permission page: opened from the private link in the parent's email. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, key = new URLSearchParams(location.hash.slice(1)).get("k") || "";
  function picked(name) { return document.querySelector("input[name=" + name + "]:checked").value === "yes"; }
  function onlyIfYes() { $("recordings-group").hidden = document.querySelector("input[name=portal]:checked")?.value === "no"; }

  P.start(async function () {
    var r = await P.call("parent-permission", { action: "view", key: key });
    if (r.status >= 500) throw new Error("server");
    if (r.status !== 200) { $("bad-link").hidden = false; return; }
    document.querySelectorAll(".student").forEach(function (s) { s.textContent = r.data.student; });
    if (r.data.decided_at) {
      $("current").textContent = "Your answer now: " + (r.data.portal_ok ? "yes to the portal, " + (r.data.recordings_ok ? "yes" : "no") + " to recordings." : "no, the account is closed.") + " You can change it below.";
      $("current").hidden = false;
    }
    $("ask").hidden = false;
  });
  document.querySelectorAll("input[name=portal]").forEach(function (i) { i.addEventListener("change", onlyIfYes); });

  P.onSubmit($("permission-form"), async function () {
    var yes = picked("portal"), rec = yes && picked("recordings");
    var r = await P.call("parent-permission", { action: "decide", key: key, portal_ok: yes, recordings_ok: rec, signed_name: $("signed").value });
    if (r.status !== 200) return r.data.error === "name_needed" ? "Please type your full name." : "We couldn't save your answer. Please try again.";
    $("done-text").textContent = yes
      ? "The portal is allowed" + (rec ? ", and so are recordings." : ", and recordings are not.")
      : "The account is closed. The student can't use the portal.";
    $("ask").hidden = true; $("done").hidden = false;
  });
})(window.Portal);
