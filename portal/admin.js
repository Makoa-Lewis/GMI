/* Admin page: the student list and invites. The database checks every request again. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db;
  var WHY = {
    too_young: "The portal is for ages 13 and up for now.",
    already_invited: "Someone with that email already has an account.",
    same_email: "The parent's email has to be different from the student's.",
    guardian_needed: "Please add a parent or guardian's name and email.",
    missing_details: "Please check the name, email and age group.",
    admins_only: "Your login has expired. Please log in again."
  };
  function why(r) { return WHY[r.data.error] || "That didn't work. Please try again."; }

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function pill(text, tone) { return el("span", text, "pill " + tone); }
  function action(text, danger, work) {
    var b = el("button", text, "linkish dark" + (danger ? " danger" : ""));
    b.type = "button";
    b.addEventListener("click", async function () {
      b.disabled = true;
      try {
        var message = await work();
        if (message) { P.status($("list-status"), message, true); await list(); }
      }
      catch (e) { P.status($("list-status"), e.shown || "That didn't work. Please try again.", false); }
      b.disabled = false;
    });
    return b;
  }
  async function must(promise) {
    var r = await promise;
    if (r.error) throw r.error;
    if (r.status >= 400 && r.data && r.data.error) { var e = new Error("refused"); e.shown = why(r); throw e; }
    return r;
  }
  function permission(s) {
    var p = s.permissions;
    if (!p) return pill("Not needed", "n");
    if (p.portal_ok === null) return pill(p.sent_at ? "Waiting for answer" : "Email not sent", p.sent_at ? "y" : "r");
    if (!p.portal_ok) return pill("Said no", "r");
    return pill(p.recordings_ok ? "Yes, with recordings" : "Yes, no recordings", "g");
  }

  function row(s) {
    var tr = el("tr"), p = s.permissions, name = el("td"), perm = el("td"), acc = el("td"), act = el("td");
    name.append(el("strong", s.first_name), el("small", s.email), el("small", s.made_by === "self" ? "Signed up on their own" : "Added by an admin"));
    perm.append(permission(s));
    if (p) perm.append(el("small", p.guardian_name), el("small", p.guardian_email));
    acc.append({ active: pill("Open", "g"), waiting: pill("Closed until parent says yes", "y"), paused: pill("Paused", "r") }[s.status]);
    if (s.status !== "paused") act.append(action(s.status === "active" ? "Resend welcome" : "Resend to parent", false, async function () {
      var r = await must(P.call("admin-students", { action: "resend", student_id: s.id }));
      if (!r.data.emailed) { var e = new Error(); e.shown = "The email could not be sent. Please try again later."; throw e; }
      return "Email sent.";
    }));
    if (s.status === "active") act.append(action("Pause", false, async function () {
      await must(db.from("students").update({ status: "paused" }).eq("id", s.id));
      return s.first_name + "'s account is paused.";
    }));
    if (s.status === "paused") act.append(action("Reopen", false, async function () {
      var allowed = !p || p.portal_ok === true;
      await must(db.from("students").update({ status: allowed ? "active" : "waiting" }).eq("id", s.id));
      return allowed ? s.first_name + "'s account is open." : s.first_name + "'s account will open when a parent says yes.";
    }));
    var sure = false, del = action("Delete", true, async function () {
      if (!sure) { sure = true; del.textContent = "Delete everything for good?"; return; }
      await must(P.call("admin-students", { action: "delete", student_id: s.id }));
      return s.first_name + "'s account and information are deleted.";
    });
    act.append(del);
    [name, el("td", s.age_group === "18+" ? "18 or older" : "13 to 17"), el("td", s.instrument || "Not given"), perm, acc, act].forEach(function (td) { tr.append(td); });
    return tr;
  }

  /* What each student is doing, and who their contact is. */
  function care(s, helpers) {
    var tr = el("tr"), name = el("td"), did = el("td"), last = el("td"), who = el("td"), week = new Date(Date.now() - 6 * 864e5);
    var from = week.getFullYear() + "-" + String(week.getMonth() + 1).padStart(2, "0") + "-" + String(week.getDate()).padStart(2, "0");
    var minutes = s.practice.reduce(function (n, p) { return n + (p.day >= from ? p.minutes : 0); }, 0);
    var latest = s.practice.slice().sort(function (a, b) { return a.day + a.created_at < b.day + b.created_at ? 1 : -1; });
    name.append(el("strong", s.first_name), el("small", s.instrument || "No instrument yet"));
    did.append(el("strong", minutes + " min"), el("small", "Weekly goal " + s.weekly_minutes));
    function day(p) { return new Date(p.day + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }); }
    if (latest.length) {
      var more = el("details");
      more.append(el("summary", "Read their log"));
      latest.slice(0, 30).forEach(function (p) { more.append(el("p", [day(p) + ", " + p.minutes + " min", p.focus, p.note].filter(Boolean).join(". "))); });
      last.append(day(latest[0]), el("small", latest[0].focus), more);
    } else last.textContent = "Not yet";
    var aims = el("td", s.goals.filter(function (g) { return g.done; }).length + " of " + s.goals.length + " done");
    s.goals.forEach(function (g) { aims.append(el("small", (g.done ? "✓ " : "") + g.title)); });
    var pick = el("select"), asking = s.contact_id && !s.contact_ok;
    pick.setAttribute("aria-label", "Contact for " + s.first_name);
    pick.add(new Option("Nobody yet", ""));
    helpers.forEach(function (h) { pick.add(new Option(h.first_name + ", " + h.chapters.name, h.id, false, h.id === s.contact_id)); });
    async function set(values, message) {
      try { await must(db.from("students").update(values).eq("id", s.id)); await list(); P.status($("care-status"), message, true); }
      catch (e) { await list(); P.status($("care-status"), "That didn't work. Please try again.", false); }
    }
    pick.addEventListener("change", function () {
      pick.disabled = true;
      set({ contact_id: pick.value || null, contact_ok: !!pick.value }, pick.value ? pick.selectedOptions[0].text + " is now " + s.first_name + "'s contact. Please let them know." : s.first_name + " has no contact now.");
    });
    if (asking) {
      var yes = el("button", "Approve", "linkish dark");
      yes.type = "button";
      yes.addEventListener("click", function () { yes.disabled = true; set({ contact_ok: true }, "Approved. Please let " + pick.selectedOptions[0].text + " know."); });
      who.append(pill(s.first_name + " asked for this person", "y"), pick, yes);
    } else who.append(pick);
    [name, did, last, aims, who].forEach(function (td) { tr.append(td); });
    return tr;
  }

  async function list() {
    var r = await must(db.from("students").select("id, first_name, email, age_group, instrument, status, made_by, permissions(guardian_name, guardian_email, portal_ok, recordings_ok, sent_at), weekly_minutes, contact_id, contact_ok, practice(day, minutes, focus, note, created_at), goals(title, done)").order("created_at"));
    var helpers = await must(db.from("team").select("id, first_name, chapters(name)").eq("background", "cleared").in("role", ["president", "chair"]).order("first_name"));
    $("rows").replaceChildren.apply($("rows"), r.data.map(row));
    $("empty").hidden = r.data.length > 0;
    var open = r.data.filter(function (s) { return s.status === "active"; });
    $("care").replaceChildren.apply($("care"), open.map(function (s) { return care(s, helpers.data); }));
    $("care-empty").hidden = open.length > 0;
  }

  function ageChanged() {
    var age = $("i-age").value, minor = age === "13-17";
    $("guardian-row").hidden = !minor;
    $("g-name").required = $("g-email").required = minor;
    $("too-young").hidden = age !== "under-13";
    $("invite-form").querySelector("[type=submit]").disabled = age === "under-13";
    $("what-next").textContent = minor ? "We'll email the parent first. The student gets a welcome email after the parent says yes."
      : age === "18+" ? "We'll email the student a welcome right away." : "";
  }
  $("i-age").addEventListener("change", ageChanged);

  /* Contact Requests can hand someone over, so nothing has to be typed twice. */
  function fromRequest() {
    var r = JSON.parse(sessionStorage.getItem("gmi-invite") || "null");
    sessionStorage.removeItem("gmi-invite");
    if (!r) return;
    $("i-first").value = r.first || ""; $("i-email").value = r.email || ""; $("i-instrument").value = r.instrument || "";
    $("g-name").value = r.guardian || ""; $("g-email").value = r.guardianEmail || "";
    P.status($("invite-form"), "Filled in from Contact Requests. Check it, then choose an age group.", true);
    $("i-first").scrollIntoView({ block: "center" }); $("i-age").focus({ preventScroll: true });
  }

  P.onSubmit($("invite-form"), async function () {
    var r = await P.call("admin-students", {
      action: "invite", first_name: $("i-first").value, email: $("i-email").value, age_group: $("i-age").value,
      instrument: $("i-instrument").value, guardian_name: $("g-name").value, guardian_email: $("g-email").value
    });
    if (r.status !== 200) return why(r);
    $("invite-form").reset(); ageChanged(); await list();
    P.status($("list-status"), r.data.emailed ? "Invite sent." : "The student was added, but the email could not be sent. Use Resend in the list.", r.data.emailed);
  });

  P.start(async function () {
    var me = await P.account();
    if (!me || me.kind !== "staff" || !me.verified) { location.replace("./#admin"); return new Promise(function () {}); }
    P.signedIn(me.name); P.countRequests();
    await list();
    fromRequest();
  });
})(window.Portal);
