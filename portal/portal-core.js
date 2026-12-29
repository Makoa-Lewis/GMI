/* Shared by every portal page. */
window.Portal = (function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.GMI_PORTAL || {};
  if (!cfg.url || !cfg.key) { $("closed").hidden = false; return null; }

  // Logins live in this tab only, so closing it logs you out. That suits shared computers.
  var db = window.supabase.createClient(cfg.url, cfg.key, {
    auth: { storage: window.sessionStorage, flowType: "implicit" }
  });

  function status(form, message, ok) {
    var p = form.querySelector ? form.querySelector(".form-status") || form : form;
    p.textContent = message || "";
    p.className = "form-status" + (message ? (ok ? " ok" : " err") : "");
  }

  /* Runs a form's work once at a time and always tells the person if it failed. */
  function onSubmit(form, work) {
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = form.querySelector("[type=submit]");
      if (btn.disabled) return;
      btn.disabled = true; status(form, "One moment…", true);
      try { status(form, (await work()) || "", false); }
      catch (err) { status(form, "Something went wrong. Please check your connection and try again.", false); }
      finally { btn.disabled = false; }
    });
  }

  async function account() {
    var s = await db.auth.getSession();
    if (!s.data.session) return null;
    var r = await db.rpc("my_account");
    if (r.error) throw r.error;
    return r.data;
  }

  /* Calls a server function and returns {status, data}. */
  async function call(name, body) {
    var s = await db.auth.getSession();
    var token = s.data.session && s.data.session.access_token;
    var headers = { "Content-Type": "application/json", apikey: cfg.key };
    if (token) headers.Authorization = "Bearer " + token;
    var res = await fetch(cfg.url + "/functions/v1/" + name, { method: "POST", headers: headers, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  }

  function signedIn(name) {
    $("who-name").textContent = name;
    $("who").hidden = false;
    $("log-out").addEventListener("click", async function () {
      await db.auth.signOut();
      location.replace("./");
    });
  }

  /* The menu. A chapter's President sees only My GMI and New members, and other chapter accounts need no menu. */
  function menu(me) {
    if (me.kind === "staff") { $("tag").textContent = "Admin"; $("tabs").hidden = false; countRequests(); return; }
    if (me.role !== "president") return;
    $("tabs").querySelectorAll('a[href="admin.html"], a[href="chapters.html"], a[href="requests.html"], a[href="news.html"]').forEach(function (a) { a.remove(); });
    $("tabs").hidden = false;
  }

  /* The number next to Contact Requests: how many are still waiting to be sorted. */
  function showCount(n) {
    var link = document.querySelector('.tabs a[href="requests.html"]'), badge = link.querySelector(".count");
    if (!badge) { badge = document.createElement("span"); badge.className = "count"; link.append(badge); }
    badge.hidden = !n;
    badge.textContent = n > 99 ? "99+" : n;
    link.setAttribute("aria-label", "Contact Requests" + (n ? ", " + n + " new" : ""));
  }
  async function countRequests() {
    async function look() {
      try {
        var r = await db.from("contact_requests").select("id", { count: "exact", head: true }).eq("place", "new");
        if (!r.error) showCount(r.count);
      } catch (e) { /* the page works without the number */ }
    }
    window.addEventListener("focus", look); // catch up when they come back to this tab
    await look();
  }

  /* One post, as students and admins both see it. */
  function newsCard(n) {
    var c = document.createElement("article"), add = function (tag, text) { var e = document.createElement(tag); e.textContent = text; c.append(e); return e; };
    c.className = "task request";
    add("small", (n.event_at ? "Event" : "News") + ", posted " + new Date(n.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    add("h2", n.title);
    if (n.event_at) add("strong", new Date(n.event_at).toLocaleString(undefined, { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) + (n.place ? ", " + n.place : ""));
    else if (n.place) add("strong", n.place);
    if (n.body) add("p", n.body).className = "words";
    return c;
  }

  /* Shows the page's content, or a plain message if the first load failed. */
  function start(work) {
    work().then(function () { $("app").hidden = false; }, function () {
      var c = $("closed");
      c.textContent = "We couldn't reach the portal. Please check your connection and reload the page.";
      c.hidden = false;
    });
  }

  return { $: $, db: db, status: status, onSubmit: onSubmit, account: account, call: call, signedIn: signedIn, menu: menu, countRequests: countRequests, showCount: showCount, newsCard: newsCard, start: start,
           digits: function (v) { return v.replace(/\D/g, ""); } };
})();
