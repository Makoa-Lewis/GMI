/* Chapters and their teams, for admins only. The database and the admin-team function check every request again. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, chapters = [];
  var ROLES = { president: "President", chair: "Chair", committee: "Committee member", active: "Active member" };
  var CHECKS = { not_started: "Not started", waiting: "Waiting", cleared: "Cleared" };
  var WHY = {
    missing_details: "Please check the name, email, chapter, role and committee.",
    adult_needed: "Chapter accounts are for ages 18 and up for now. Please tick the box if they're 18 or older.",
    student_account: "That email has a student account. Use a different email, or delete the student account first.",
    has_president: "This chapter already has a President. Change that person's role first.",
    already_added: "Someone with that email already has a chapter account.",
    admins_only: "Your login has expired. Please log in again."
  };
  var OFFLINE = "Something went wrong. Please check your connection and try again.";

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function say(message, ok) { P.status($("page-status"), message, ok); }
  function needsCommittee(role) { return role === "chair" || role === "committee"; }
  function button(text, danger, work) {
    var b = el("button", text, "linkish " + (danger ? "danger" : "dark"));
    b.type = "button";
    b.addEventListener("click", async function () {
      b.disabled = true;
      try { await work(b); } catch (e) { say(OFFLINE, false); }
      b.disabled = false;
    });
    return b;
  }
  function choice(label, who, options, value, change) {
    var l = el("label", label), s = el("select");
    s.setAttribute("aria-label", label + " for " + who);
    options.forEach(function (o) { s.add(new Option(o[1], o[0], false, o[0] === value)); });
    s.addEventListener("change", async function () {
      s.disabled = true;
      try { await change(s.value); } catch (e) { say(OFFLINE, false); s.value = value; }
      s.disabled = false;
    });
    l.append(s);
    return l;
  }
  function entries(o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }); }

  async function update(t, change) {
    var r = await db.from("team").update(change).eq("id", t.id).select("id");
    if (r.error && r.error.code !== "23505") throw r.error;
    say(r.error ? WHY.has_president : t.first_name + " is updated.", !r.error);
    await load();
  }

  function person(t, c) {
    var row = el("div", "", "member-row"), name = el("div"), acts = el("div"), sure = false;
    name.append(el("strong", t.first_name), el("small", t.email));
    row.append(name);
    row.append(choice("Role", t.first_name, entries(ROLES), t.role, async function (role) {
      if (needsCommittee(role) && !c.committees.length) { say("Add a committee to " + c.name + " first.", false); return load(); }
      await update(t, { role: role, committee_id: needsCommittee(role) ? t.committee_id || c.committees[0].id : null });
    }));
    row.append(needsCommittee(t.role) ? choice("Committee", t.first_name, c.committees.map(function (k) { return [k.id, k.name]; }), t.committee_id, function (id) { return update(t, { committee_id: id }); }) : el("span"));
    row.append(choice("Background check", t.first_name, entries(CHECKS), t.background, function (v) { return update(t, { background: v }); }));
    acts.append(button("Resend email", false, async function () {
      var r = await P.call("admin-team", { action: "resend", person_id: t.id });
      say(r.data.emailed ? "Email sent to " + t.first_name + "." : WHY[r.data.error] || "The email could not be sent. Please try again later.", !!r.data.emailed);
    }), button("Remove", true, async function (b) {
      if (!sure) { sure = true; b.textContent = "Remove them and their tasks?"; return; }
      var r = await P.call("admin-team", { action: "remove", person_id: t.id });
      say(r.status === 200 ? t.first_name + " is removed and can't see the team's tasks." : WHY[r.data.error] || "That didn't work. Please try again.", r.status === 200);
      await load();
    }));
    row.append(acts);
    return row;
  }

  function chapter(c) {
    var box = el("section", "", "pcard"), chips = el("div", "", "committees"), form = el("form", "", "mini-form"), field = el("div", "", "field");
    box.append(el("h2", c.name));
    chips.append(el("strong", "Committees:"));
    c.committees.forEach(function (k) {
      var chip = el("span", k.name, "committee-tag"), used = c.team.some(function (t) { return t.committee_id === k.id; });
      if (!used) {
        var b = button("Remove", true, async function () {
          var r = await db.from("committees").delete().eq("id", k.id);
          if (r.error) throw r.error;
          say(k.name + " is removed.", true); await load();
        });
        b.setAttribute("aria-label", "Remove the " + k.name + " committee");
        chip.append(b);
      }
      chips.append(chip);
    });
    if (!c.committees.length) chips.append(el("span", "None yet", "hint"));
    var input = el("input"), label = el("label", "New committee"), add = el("button", "Add committee", "btn ghost");
    input.id = "k-" + c.id; input.required = true; input.maxLength = 60; input.autocomplete = "off"; label.htmlFor = input.id; add.type = "submit";
    field.append(label, input); form.append(field, add);
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var name = input.value.trim();
      if (!name || add.disabled) return;
      add.disabled = true;
      try {
        var r = await db.from("committees").insert({ name: name, chapter_id: c.id });
        if (r.error && r.error.code !== "23505") throw r.error;
        say(r.error ? "That committee is already there." : name + " is added.", !r.error);
        await load();
      } catch (err) { say(OFFLINE, false); }
      add.disabled = false;
    });
    var order = Object.keys(ROLES);
    c.team.sort(function (a, b) { return order.indexOf(a.role) - order.indexOf(b.role) || a.first_name.localeCompare(b.first_name); });
    box.append(chips, form);
    c.team.forEach(function (t) { box.append(person(t, c)); });
    if (!c.team.length) box.append(el("p", "Nobody is on this team yet.", "hint"));
    return box;
  }

  function fillCommittees() {
    var c = chapters.find(function (x) { return x.id === $("p-chapter").value; }), need = needsCommittee($("p-role").value), s = $("p-committee"), was = s.value;
    s.replaceChildren();
    (c ? c.committees : []).forEach(function (k) { s.add(new Option(k.name, k.id)); });
    if (was && Array.from(s.options).some(function (o) { return o.value === was; })) s.value = was;
    if (!s.options.length) s.add(new Option("Add a committee above first", ""));
    $("p-committee-row").hidden = !need; s.required = need;
  }

  async function load() {
    var r = await db.from("chapters").select("id, name, committees(id, name), team(id, first_name, email, role, committee_id, background)").order("name");
    if (r.error) throw r.error;
    chapters = r.data;
    chapters.forEach(function (c) { c.committees.sort(function (a, b) { return a.name.localeCompare(b.name); }); });
    $("chapters").replaceChildren.apply($("chapters"), chapters.map(chapter));
    var was = $("p-chapter").value;
    $("p-chapter").replaceChildren();
    chapters.forEach(function (c) { $("p-chapter").add(new Option(c.name, c.id)); });
    if (was) $("p-chapter").value = was;
    fillCommittees();
  }

  $("p-chapter").addEventListener("change", fillCommittees);
  $("p-role").addEventListener("change", fillCommittees);
  P.onSubmit($("person-form"), async function () {
    var name = $("p-first").value.trim();
    var r = await P.call("admin-team", {
      action: "add", first_name: name, email: $("p-email").value, chapter_id: $("p-chapter").value,
      role: $("p-role").value, committee_id: $("p-committee").value, adult: $("p-adult").checked
    });
    if (r.status !== 200) return WHY[r.data.error] || "That didn't work. Please try again.";
    $("person-form").reset(); await load();
    say(r.data.emailed ? name + " is added, and we emailed them how to log in." : name + " is added, but the email could not be sent. Use Resend email in the list.", r.data.emailed);
    $("page-status").scrollIntoView({ block: "center" });
  });
  P.onSubmit($("chapter-form"), async function () {
    var name = $("c-name").value.trim();
    if (!name) return "Please write the chapter's name.";
    var r = await db.from("chapters").insert({ name: name });
    if (r.error && r.error.code !== "23505") throw r.error;
    if (r.error) return "There's already a chapter with that name.";
    $("chapter-form").reset(); await load();
    say(name + " is added.", true);
  });

  P.start(async function () {
    var me = await P.account();
    if (!me || me.kind !== "staff" || !me.verified) { location.replace("./#admin"); return new Promise(function () {}); }
    P.signedIn(me.name); P.countRequests();
    await load();
  });
})(window.Portal);
