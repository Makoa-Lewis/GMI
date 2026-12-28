/* The student's own page. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$;
  function fact(name, value) {
    var t = document.createElement("dt"), d = document.createElement("dd");
    t.textContent = name; d.textContent = value;
    $("facts").append(t, d);
  }
  P.start(async function () {
    var me = await P.account();
    if (!me || me.kind !== "student") { location.replace("./"); return new Promise(function () {}); }
    P.signedIn(me.name);
    if (me.status === "active") {
      $("hello").textContent = "Aloha, " + me.name + "!";
      fact("Instrument", me.instrument || "Not chosen yet");
      fact("Sending recordings", me.recordings_ok ? "Allowed" : "Not allowed");
      $("open").hidden = false;
    } else {
      if (!me.parent_emailed) $("wait-text").textContent = "Your account needs a yes from your parent or guardian, but our email to them hasn't gone out yet. GMI can see this and will send it again.";
      $(me.status === "paused" ? "paused" : "waiting").hidden = false;
    }
  });
})(window.Portal);
