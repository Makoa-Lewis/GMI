/* New members: a chapter's list of people who might join. The database checks every request again. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, data = null, editing = null, thenReport = false;
  var STEPS = [["new", "New"], ["interested", "Interested"], ["offered", "Offered a place"], ["reported", "Waiting for GMI"], ["not_now", "Not now"]];
  var NOTES = {
    new: "Everyone you've just added.", interested: "People who want to know more.", offered: "They said yes. Report them next.",
    reported: "No account until a GMI admin approves them.", not_now: "Keep them here, or remove them."
  };
  var WHY = {
    student_account: "That email has a student account, so it can't be used for a chapter account.",
    already_added: "Someone with that email already has a chapter account.",
    not_found: "That person isn't waiting for approval any more.",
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
  function full(p) { return (p.first_name + " " + p.last_name).trim(); }
  function button(text, cls, label, work) {
    var b = el("button", text, cls);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.addEventListener("click", async function () {
      b.disabled = true;
      try { await work(b); } catch (e) { say(OFFLINE, false); }
      b.disabled = false;
    });
    return b;
  }
  async function act(name, args, message) {
    var r = await db.rpc(name, args);
    say(r.error ? "That didn't work. The list may have changed, so here is the latest." : message, !r.error);
    await load();
    return !r.error;
  }

  async function approve(p) {
    var r = await P.call("admin-team", { action: "approve", prospect_id: p.id, email: p.email.toLowerCase() });
    if (r.status !== 200) say(WHY[r.data.error] || "That didn't work. Please try again.", false);
    else say(r.data.emailed ? p.first_name + " is in the chapter, and we emailed them how to get their code."
      : p.first_name + " is in the chapter, but the email could not be sent. Use Resend email on the Chapters page.", r.data.emailed);
    await load();
  }
  /* A President reports someone and an admin approves them. An admin does both at once. */
  async function report(p) {
    if (!p.email || !p.adult) { open(p, true); return; }
    if (!data.admin) { await act("move_prospect", { p_id: p.id, p_step: "reported" }, p.first_name + " is reported. A GMI admin has to approve them next."); return; }
    var r = await db.rpc("move_prospect", { p_id: p.id, p_step: "reported" });
    if (r.error) { say("That didn't work. The list may have changed, so here is the latest.", false); await load(); return; }
    await approve(p);
  }

  function card(p) {
    var c = el("article", "", "task"), row = el("div", "", "buttons"), sure = false, waiting = p.step === "reported";
    c.append(el("h4", full(p)), el("p", p.email || "No email yet"));
    if (!p.adult) c.append(el("p", "Not marked as 18 or older"));
    if (waiting && data.admin) {
      row.append(button("Approve", "btn", "Approve " + full(p), function () { return approve(p); }),
                 button("Send back", "btn ghost", "Send " + full(p) + " back to the chapter", function () { return act("move_prospect", { p_id: p.id, p_step: "offered" }, p.first_name + " is back in Offered a place."); }));
      c.append(row);
      return c;
    }
    if (waiting) {
      row.append(button("Take back", "linkish dark", "Take back " + full(p), function () { return act("move_prospect", { p_id: p.id, p_step: "offered" }, p.first_name + " is back in Offered a place."); }));
      c.append(row);
      return c;
    }
    if (p.step === "offered") c.append(button(data.admin ? "Add to the chapter" : "Report as a new member", "btn", (data.admin ? "Add " : "Report ") + full(p), function () { return report(p); }));
    var s = el("select");
    s.setAttribute("aria-label", "Step for " + full(p));
    STEPS.forEach(function (k) { if (k[0] !== "reported") s.add(new Option(k[1], k[0], false, k[0] === p.step)); });
    s.addEventListener("change", async function () {
      s.disabled = true;
      try { await act("move_prospect", { p_id: p.id, p_step: s.value }, p.first_name + " is moved."); }
      catch (e) { s.value = p.step; s.disabled = false; say(OFFLINE, false); }
    });
    row.append(s, button("Edit", "linkish dark", "Edit " + full(p), async function () { open(p); }),
      button("Remove", "linkish danger", "", async function (b) {
        if (!sure) { sure = true; b.textContent = "Remove " + p.first_name + "?"; return; }
        await act("delete_prospect", { p_id: p.id }, p.first_name + " is removed.");
      }));
    c.append(row);
    return c;
  }

  function draw() {
    var here = data.chapters.find(function (c) { return c.id === data.chapter; });
    $("about").textContent = data.admin ? "People chapters hope will join. Nobody gets an account until you approve them."
      : here.name + ". Add people, move them along, and report them once they say yes. A GMI admin approves each one.";
    $("pick").hidden = !data.admin || data.chapters.length < 2;
    $("chapter").replaceChildren();
    data.chapters.forEach(function (c) { $("chapter").add(new Option(c.name + (c.waiting ? " (" + c.waiting + " waiting)" : ""), c.id, false, c.id === data.chapter)); });
    $("board").replaceChildren.apply($("board"), STEPS.map(function (k) {
      var l = el("section", "", "lane"), h = el("header"), these = data.people.filter(function (p) { return p.step === k[0]; });
      h.append(el("h2", k[1] + (these.length ? " (" + these.length + ")" : "")), el("small", data.admin && k[0] === "offered" ? "They said yes. Add them next." : NOTES[k[0]]));
      l.append(h);
      these.forEach(function (p) { l.append(card(p)); });
      return l;
    }));
  }

  function open(p, reporting) {
    editing = p || null; thenReport = !!reporting;
    $("one-title").textContent = p ? "Edit " + full(p) : "Add a person";
    $("m-first").value = p ? p.first_name : ""; $("m-last").value = p ? p.last_name : "";
    $("m-email").value = p && p.email || ""; $("m-adult").checked = !!(p && p.adult);
    $("m-email").required = $("m-adult").required = thenReport;
    P.status($("one-form"), reporting ? "Please add their email and tick the box first." : "", false);
    $("one-box").showModal();
  }
  /* Turns pasted lines into people. Columns can be split by tabs or commas, in any order after the first name. */
  function people(text, adult) {
    return text.split(/\r?\n/).map(function (line) { return line.split(/[\t,;]/).map(function (x) { return x.trim(); }).filter(Boolean); })
      .filter(function (c) { return c.length && !/^(first )?name$/i.test(c[0]); })
      .map(function (c) {
        var mail = c.find(function (x) { return x.includes("@"); }) || "", names = c.filter(function (x) { return x !== mail; });
        if (names.length === 1 && names[0].includes(" ")) names = [names[0].split(/\s+/)[0], names[0].split(/\s+/).slice(1).join(" ")];
        return { first_name: names[0] || "", last_name: names[1] || "", email: mail, adult: adult };
      });
  }

  $("add").addEventListener("click", function () { open(null); });
  $("paste").addEventListener("click", function () { $("list-form").reset(); P.status($("list-form"), ""); $("list-box").showModal(); });
  document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  $("chapter").addEventListener("change", async function () {
    try { await load($("chapter").value); say("", true); } catch (e) { say(OFFLINE, false); }
  });

  P.onSubmit($("one-form"), async function () {
    var first = $("m-first").value.trim(), p = editing, r;
    if (!first) return "Please write their first name.";
    var one = { first_name: first, last_name: $("m-last").value.trim(), email: $("m-email").value.trim(), adult: $("m-adult").checked };
    if (p) r = await db.rpc("save_prospect", { p_id: p.id, p_first_name: one.first_name, p_last_name: one.last_name, p_email: one.email, p_adult: one.adult });
    else r = await db.rpc("add_prospects", { p_chapter: data.chapter, p_people: [one] });
    if ((r.error && r.error.code === "23505") || (!p && !r.error && !r.data)) return "Someone with that email is already on this list.";
    if (r.error) return "That didn't save. Please check the email address and try again.";
    $("one-box").close();
    if (p && thenReport) { await report({ id: p.id, first_name: first, last_name: one.last_name, email: one.email, adult: true }); return; }
    say(first + (p ? " is updated." : " is added."), true);
    await load();
  });
  P.onSubmit($("list-form"), async function () {
    var list = people($("l-text").value, $("l-adult").checked);
    if (!list.length) return "Please paste at least one person.";
    if (list.length > 100) return "That's " + list.length + " people. Please paste up to 100 at a time.";
    var bad = list.findIndex(function (p) { return !p.first_name || p.first_name.length > 60 || p.last_name.length > 60 || (p.email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(p.email)); });
    if (bad > -1) return "Please check person " + (bad + 1) + (list[bad].email ? " (" + list[bad].email + ")" : "") + ". Each line needs a first name and, if you have it, a full email address.";
    var r = await db.rpc("add_prospects", { p_chapter: data.chapter, p_people: list });
    if (r.error) return "That didn't work. Please try again.";
    $("list-box").close();
    var skipped = list.length - r.data;
    say(r.data + (r.data === 1 ? " person is" : " people are") + " added." + (skipped ? " " + skipped + " skipped, because their email was already on the list." : ""), true);
    await load();
  });

  async function load(chapter) {
    var r = await db.rpc("my_prospects", { p_chapter: chapter || (data && data.chapter) || null });
    if (r.error) throw r.error;
    data = r.data;
    draw();
  }

  P.start(async function () {
    var me = await P.account(), admin = me && me.kind === "staff";
    if (!me || (admin ? !me.verified : me.kind !== "chapter")) { location.replace(admin ? "./#admin" : "./#chapter"); return new Promise(function () {}); }
    if (!admin && me.role !== "president") { location.replace("tasks.html"); return new Promise(function () {}); }
    P.signedIn(me.name); P.menu(me);
    await load();
  });
})(window.Portal);
