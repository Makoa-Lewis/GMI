/* Contact Requests: everyone who wrote to GMI. The database only lets admins see this. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, people = [], chapters = [], showing = "new";
  var PLACES = [["new", "New"], ["student", "Students"], ["chapter", "Chapters"], ["cohort", "Cohort"], ["partner", "Partners"], ["other", "Something else"], ["done", "Done"]];
  var FROM = { contact: "Contact form", student: "Student application", cohort: "Cohort application", member: "Member form", partner: "Partner form", email: "Email", added: "Added by an admin" };
  var OFFLINE = "Something went wrong. Please check your connection and try again.";

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function say(message, ok) { P.status($("page-status"), message, ok); }
  function placeName(key) { return PLACES.find(function (p) { return p[0] === key; })[1]; }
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

  async function put(p, place, message) {
    var r = await db.from("contact_requests").update({ place: place }).eq("id", p.id);
    if (r.error) throw r.error;
    await load();
    say(message || p.name + (place === "new" ? " is back in New." : " is now in " + placeName(place) + "."), true);
  }
  /* Puts the person on a chapter's New members list too. They still need approval before they get an account. */
  async function toChapter(p, chapter) {
    var names = p.name.split(/\s+/);
    var r = await db.rpc("add_prospects", { p_chapter: chapter.id, p_people: [{ first_name: names[0].slice(0, 60), last_name: names.slice(1).join(" ").slice(0, 60), email: p.email, adult: false }] });
    if (r.error) throw r.error;
    await put(p, "chapter", p.name + (r.data ? " is now on the New members list for " : " was already on the New members list for ") + chapter.name + ".");
  }
  function invite(p) {
    var d = p.details, grownUp = p.source === "student";
    sessionStorage.setItem("gmi-invite", JSON.stringify({
      first: grownUp ? d.first_name : p.name.split(/\s+/)[0], email: grownUp ? d.student_email : p.email, instrument: d.instrument,
      guardian: d.guardian_name, guardianEmail: grownUp ? p.email : ""
    }));
    location.href = "admin.html";
  }

  function card(p) {
    var c = el("article", "", "task request"), row = el("div", "", "buttons"), s = el("select"), sure = false;
    var date = new Date(p.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    var who = el("p"), mail = el("a", p.email);
    mail.href = "mailto:" + encodeURIComponent(p.email).replace("%40", "@") + "?subject=" + encodeURIComponent("Your message to the Global Music Initiative");
    who.append(mail);
    c.append(el("small", FROM[p.source] + ", " + date), el("h2", p.name), who);
    if (p.message) c.append(el("p", p.message, "words"));
    if (p.source === "student" || p.source === "cohort" || p.source === "member" || p.source === "partner") c.append(el("p", "The full form is in the info@ inbox.", "hint"));

    s.setAttribute("aria-label", "Sort " + p.name);
    s.add(new Option("Sort into…", ""));
    chapters.forEach(function (ch) { s.add(new Option(ch.name + ", new members", "chapter:" + ch.id)); });
    PLACES.forEach(function (k) { if (k[0] !== "chapter" && k[0] !== p.place) s.add(new Option(k[1], k[0])); });
    s.addEventListener("change", async function () {
      var to = s.value;
      if (!to) return;
      s.disabled = true;
      try {
        if (to.indexOf("chapter:") === 0) await toChapter(p, chapters.find(function (ch) { return ch.id === to.slice(8); }));
        else await put(p, to);
      } catch (e) { s.value = ""; s.disabled = false; say(OFFLINE, false); }
    });
    if (p.place === "student") row.append(button("Invite as a student", "btn", "Invite " + p.name + " as a student", async function () { invite(p); }));
    row.append(s, button("Delete", "linkish danger", "", async function (b) {
      if (!sure) { sure = true; b.textContent = "Delete " + p.name + " for good?"; return; }
      var r = await db.from("contact_requests").delete().eq("id", p.id);
      if (r.error) throw r.error;
      await load(); say(p.name + " is deleted.", true);
    }));
    c.append(row);
    return c;
  }

  /* The script that runs inside GMI's own Gmail. It passes on the first email of each conversation, once. */
  async function script(key) {
    var r = await fetch("gmail-script.txt");
    if (!r.ok) throw new Error("no script");
    return (await r.text()).replace("ADDRESS_HERE", window.GMI_PORTAL.url + "/functions/v1/contact-email").replace("KEY_HERE", key);
  }
  async function newKey() {
    var hex = function (b) { return Array.from(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, "0"); }).join(""); };
    var key = hex(crypto.getRandomValues(new Uint8Array(32)));
    return { key: key, hash: hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))) };
  }
  $("connect").addEventListener("click", function () { P.status($("connect-status"), "", true); $("connect-box").showModal(); });
  $("connect-close").addEventListener("click", function () { $("connect-box").close(); });
  $("copy").addEventListener("click", async function () {
    $("copy").disabled = true;
    try {
      var k = await newKey(), code = await script(k.key);
      await navigator.clipboard.writeText(code); // copy first, so a failed copy never turns off a working inbox
      var r = await db.rpc("connect_inbox", { p_key_hash: k.hash });
      if (r.error) throw r.error;
      P.status($("connect-status"), "Copied. Now paste it into the Google script.", true);
      await load();
    } catch (e) { P.status($("connect-status"), "That didn't work. Please try again.", false); }
    $("copy").disabled = false;
  });

  function draw() {
    P.showCount(people.filter(function (p) { return p.place === "new"; }).length);
    $("show").replaceChildren();
    PLACES.forEach(function (k) {
      var n = people.filter(function (p) { return p.place === k[0]; }).length;
      $("show").add(new Option(k[1] + (n ? " (" + n + ")" : ""), k[0], false, k[0] === showing));
    });
    var these = people.filter(function (p) { return p.place === showing; });
    $("list").replaceChildren.apply($("list"), these.length ? these.map(card)
      : [el("p", showing === "new" ? "Nobody is waiting. New messages will show up here." : "Nobody is here yet.", "sub")]);
  }

  $("show").addEventListener("change", function () { showing = $("show").value; say("", true); draw(); });
  $("add").addEventListener("click", function () { $("add-form").reset(); P.status($("add-form"), ""); $("add-box").showModal(); });
  $("add-close").addEventListener("click", function () { $("add-box").close(); });
  P.onSubmit($("add-form"), async function () {
    var name = $("r-name").value.trim();
    if (!name) return "Please write their name.";
    var r = await db.from("contact_requests").insert({ name: name, email: $("r-email").value.trim().toLowerCase(), message: $("r-message").value.trim() });
    if (r.error) return "That didn't save. Please check the email address and try again.";
    $("add-box").close();
    showing = "new"; await load(); say(name + " is added.", true);
  });

  async function load() {
    var r = await Promise.all([
      db.from("contact_requests").select("id, source, name, email, message, details, place, created_at").order("created_at", { ascending: false }).limit(1000),
      db.from("chapters").select("id, name").order("name"),
      db.rpc("inbox_status")
    ]);
    var bad = r.find(function (x) { return x.error; });
    if (bad) throw bad.error;
    var inbox = r[2].data;
    $("inbox").textContent = !inbox ? "Emails to info@ don't come here yet. Press Connect Gmail to set that up."
      : !inbox.last_seen ? "Gmail is not finished connecting. Run the script to finish."
      : "Gmail last checked in " + new Date(inbox.last_seen).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) + ".";
    people = r[0].data; chapters = r[1].data;
    draw();
  }

  P.start(async function () {
    var me = await P.account();
    if (!me || me.kind !== "staff" || !me.verified) { location.replace("./#admin"); return new Promise(function () {}); }
    P.signedIn(me.name); P.menu(me);
    await load();
  });
})(window.Portal);
