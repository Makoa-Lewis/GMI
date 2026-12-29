/* The student's own pages. The database only ever gives a student their own practice and goals. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, me, mine, log = [], goals = [], news = [];
  var PAGES = ["home", "practice", "contact", "news", "account"], DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var ROLE = { president: "Chapter President", chair: "Committee chair" };
  var OFFLINE = "Something went wrong. Please check your connection and try again.";

  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
  function say(message, ok) { P.status($("page-status"), message, ok); }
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
  function must(r) { if (r.error) throw r.error; return r.data; }
  function key(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function weekDays() {
    var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return DAYS.map(function (_, i) { var x = new Date(d); x.setDate(d.getDate() + i); return key(x); });
  }
  function niceDay(day) {
    var today = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
    return day === key(today) ? "Today" : day === key(y) ? "Yesterday" : new Date(day + "T12:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }
  function describe(c) { return (c.committee ? c.committee + " chair" : ROLE[c.role]) + ", " + c.chapter; }

  function drawWeek() {
    var each = weekDays().map(function (d) { return log.reduce(function (n, p) { return n + (p.day === d ? p.minutes : 0); }, 0); });
    var total = each.reduce(function (a, b) { return a + b; }, 0), goal = mine.weekly_minutes, top = Math.max(30, Math.max.apply(null, each));
    $("week-total").replaceChildren(String(total), el("small", " of " + goal + " minutes" + (total >= goal ? ". You reached your goal!" : "")));
    $("week").replaceChildren.apply($("week"), each.map(function (n, i) {
      var col = el("div"), bar = el("i", "", n ? "on" : "");
      bar.style.height = n ? Math.max(8, Math.round(n / top * 100)) + "px" : "6px";
      col.append(el("b", n ? String(n) : ""), bar, el("span", DAYS[i]));
      return col;
    }));
    $("week").setAttribute("aria-label", "Minutes this week: " + each.map(function (n, i) { return DAYS[i] + " " + n; }).join(", "));
  }
  function drawGoals() {
    $("goals").replaceChildren.apply($("goals"), goals.length ? goals.map(function (g) {
      var li = el("li"), lab = el("label", "", "tick"), box = el("input");
      box.type = "checkbox"; box.checked = g.done;
      box.addEventListener("change", async function () {
        box.disabled = true;
        try { must(await db.from("goals").update({ done: box.checked }).eq("id", g.id)); if (box.checked) say("Nice work! Goal done.", true); await load(); }
        catch (e) { box.checked = g.done; box.disabled = false; say(OFFLINE, false); }
      });
      lab.append(box, el("span", g.title, g.done ? "is-done" : ""));
      li.append(lab, button("Remove", "linkish danger", "Remove the goal " + g.title, async function () { must(await db.from("goals").delete().eq("id", g.id)); await load(); }));
      return li;
    }) : [el("li", "No goals yet. Add one small thing you want to learn.", "sub")]);
  }
  function drawLog() {
    $("log").replaceChildren.apply($("log"), log.length ? log.slice(0, 60).map(function (p) {
      var li = el("li"), text = el("div");
      text.append(el("strong", p.minutes + " min" + (p.focus ? ", " + p.focus : "")), el("small", niceDay(p.day)));
      if (p.note) text.append(el("p", p.note));
      li.append(text, button("Remove", "linkish danger", "Remove " + p.minutes + " minutes on " + niceDay(p.day), async function () { must(await db.from("practice").delete().eq("id", p.id)); await load(); say("Removed.", true); }));
      return li;
    }) : [el("li", "Nothing logged yet. Even five minutes counts.", "sub")]);
  }
  function person(c, heading) {
    var box = el("div", "", "person-card"), text = el("div"), face = el("span", c.name.charAt(0).toUpperCase(), "face");
    face.setAttribute("aria-hidden", "true");
    text.append(el(heading, c.name), el("p", describe(c)));
    box.append(face, text);
    return box;
  }
  function drawContact() {
    var c = mine.contact, box = $("contact-box"), home = $("home-contact");
    box.replaceChildren(); home.replaceChildren();
    if (c) {
      var card = el("div", "", "pcard");
      card.append(person(c, "h2"));
      home.append(person(c, "h3"));
      if (c.ok) card.append(el("p", "To reach " + c.name + ", write to info@globalmusicinitiative.org and say it's for " + c.name + "." + (mine.age_group === "18+" ? "" : " Please copy your parent or guardian.")));
      else {
        card.append(el("p", "You asked for " + c.name + ". Someone at GMI will say yes or suggest another person."),
          button("Take back my choice", "linkish dark", "", async function () { must(await db.rpc("ask_for_contact", { p_team: null })); await load(); say("Your choice is taken back.", true); }));
        home.append(el("p", "Waiting for GMI to say yes."));
      }
      box.append(card);
    } else if (mine.choices.length) {
      home.append(el("p", "Choose a real person from GMI to help you along the way."));
      var link = el("a", "Choose my contact", "btn ghost"); link.href = "#contact"; home.append(link);
      box.append(el("p", "You don't have a contact yet. Choose someone from a local chapter. Everyone here has passed a background check."));
      mine.choices.forEach(function (x) {
        var card = el("div", "", "pcard");
        card.append(person(x, "h2"), button("Choose " + x.name, "btn", "", async function () {
          must(await db.rpc("ask_for_contact", { p_team: x.id })); await load(); say("You asked for " + x.name + ". GMI will confirm it.", true);
        }));
        box.append(card);
      });
    } else {
      home.append(el("p", "GMI is finding a real person for you."));
      box.append(el("p", "You don't have a contact yet. GMI is finding the right person for you. Until then, write to info@globalmusicinitiative.org and a real person will answer.", "notice-box"));
    }
    if (mine.age_group !== "18+") box.append(el("p", "Your contact should never ask you to keep a secret or to meet alone. If anything feels wrong, tell a parent or an adult you trust, and write to info@globalmusicinitiative.org.", "notice-box"));
  }
  function drawNews() {
    var none = function () { return el("p", "No news yet. Check back soon.", "sub"); };
    $("news-list").replaceChildren.apply($("news-list"), news.length ? news.map(P.newsCard) : [none()]);
    var first = el("div");
    news.slice(0, 2).forEach(function (n) { first.append(el("h3", n.title), el("p", n.event_at ? new Date(n.event_at).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) : n.body.length > 110 ? n.body.slice(0, 110) + "…" : n.body)); });
    if (news.length) { var a = el("a", "See all news"); a.href = "#news"; first.append(a); } else first.append(none());
    $("home-news").replaceChildren(first);
  }
  async function load() {
    var from = new Date(); from.setDate(from.getDate() - 90);
    var r = await Promise.all([
      db.rpc("my_student_page"),
      db.from("practice").select("id, day, minutes, focus, note").gte("day", key(from)).order("day", { ascending: false }).order("created_at", { ascending: false }),
      db.from("goals").select("id, title, done").order("done").order("created_at"),
      db.from("news").select("*").order("created_at", { ascending: false }).limit(50)
    ]);
    mine = must(r[0]); log = must(r[1]); goals = must(r[2]); news = must(r[3]);
    if (!mine) { location.reload(); return; } // the account was closed while this page was open
    drawWeek(); drawGoals(); drawLog(); drawContact(); drawNews();
  }

  /* Pages: the address after # decides which one shows. */
  function page() {
    var name = PAGES.indexOf(location.hash.slice(1)) > -1 ? location.hash.slice(1) : "home";
    PAGES.forEach(function (p) { $(p).hidden = p !== name; });
    document.querySelectorAll("#tabs a").forEach(function (a) { if (a.hash === "#" + name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    say("", true); window.scrollTo(0, 0);
  }

  /* Timer: remembers when it started, so locking the phone doesn't lose time. */
  var before = 0, since = 0, beat;
  function elapsed() { return before + (since ? Date.now() - since : 0); }
  function showClock() {
    var s = Math.floor(elapsed() / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    $("clock").textContent = (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0");
    $("go").textContent = since ? "Pause" : s ? "Keep going" : "Start";
    $("finish").hidden = $("reset").hidden = !elapsed();
    clearTimeout(beat);
    if (since) beat = setTimeout(showClock, 500);
    sessionStorage.setItem("gmi-timer", JSON.stringify([before, since]));
  }
  $("go").addEventListener("click", function () { if (since) { before = elapsed(); since = 0; } else since = Date.now(); showClock(); });
  $("reset").addEventListener("click", function () { before = since = 0; showClock(); });
  $("finish").addEventListener("click", function () {
    $("l-min").value = Math.min(600, Math.max(1, Math.round(elapsed() / 6e4)));
    before = since = 0; showClock();
    $("l-day").value = key(new Date()); $("l-focus").focus();
  });

  /* Metronome: sounds are scheduled a little ahead, so they stay steady. */
  var audio, next, count, looper;
  function click(at, strong) {
    var o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = strong ? 1500 : 1000;
    g.gain.setValueAtTime(0.5, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.06);
  }
  function ahead() {
    while (next < audio.currentTime + 0.12) { click(next, count % Number($("beats").value) === 0); count++; next += 60 / Number($("bpm").value); }
  }
  function stopTick() { clearInterval(looper); looper = 0; $("tick").textContent = "Start"; $("tick").setAttribute("aria-pressed", "false"); }
  $("tick").addEventListener("click", function () {
    if (looper) { stopTick(); return; }
    audio = audio || new AudioContext(); audio.resume();
    count = 0; next = audio.currentTime + 0.05; looper = setInterval(ahead, 25);
    $("tick").textContent = "Stop"; $("tick").setAttribute("aria-pressed", "true");
  });
  $("bpm").addEventListener("input", function () { $("bpm-now").textContent = $("bpm").value; });
  $("beats").addEventListener("change", function () { count = 0; });

  P.onSubmit($("log-form"), async function () {
    var r = await db.from("practice").insert({ day: $("l-day").value, minutes: Number($("l-min").value), focus: $("l-focus").value.trim(), note: $("l-note").value.trim() });
    if (r.error) return /bad_day/.test(r.error.message) ? "Please choose a day in the last two months." : "That didn't save. Please check it and try again.";
    $("log-form").reset(); $("l-day").value = key(new Date());
    await load(); say("Saved. Great job practicing!", true); $("page-status").scrollIntoView({ block: "center" });
  });
  P.onSubmit($("goal-form"), async function () {
    var title = $("g-title").value.trim();
    if (!title) return "Please write a goal.";
    var r = await db.from("goals").insert({ title: title });
    if (r.error) return /too_many/.test(r.error.message) ? "That's a lot of goals! Remove one first." : "That didn't save. Please try again.";
    $("goal-form").reset(); await load();
  });
  P.onSubmit($("settings-form"), async function () {
    must(await db.rpc("save_my_settings", { p_instrument: $("s-instrument").value, p_weekly_minutes: Number($("s-goal").value) }));
    await load(); say("Saved.", true);
  });

  function fact(name, value) { $("facts").append(el("dt", name), el("dd", value)); }
  P.start(async function () {
    me = await P.account();
    if (!me || me.kind !== "student") { location.replace("./"); return new Promise(function () {}); }
    P.signedIn(me.name);
    if (me.status !== "active") {
      if (!me.parent_emailed) $("wait-text").textContent = "Your account needs a yes from your parent or guardian, but our email to them hasn't gone out yet. GMI can see this and will send it again.";
      $(me.status === "paused" ? "paused" : "waiting").hidden = false;
      return;
    }
    $("hello").textContent = "Aloha, " + me.name + "!";
    await load();
    fact("First name", me.name); fact("Age group", mine.age_group === "18+" ? "18 or older" : "13 to 17");
    fact("Sending recordings", me.recordings_ok ? "Allowed" : "Not allowed");
    $("s-instrument").value = mine.instrument; $("s-goal").value = mine.weekly_minutes;
    $("l-day").value = $("l-day").max = key(new Date());
    var t = JSON.parse(sessionStorage.getItem("gmi-timer") || "[0,0]"); before = t[0]; since = t[1]; showClock();
    $("tabs").hidden = false; page();
    window.addEventListener("hashchange", page);
  });
})(window.Portal);
