/* News: what students see in their portal. The database only lets admins change it. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, editing = null;
  function el(tag, text, cls) { var e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
  function say(m, ok) { P.status($("page-status"), m, ok); }
  function local(iso) { var d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); }

  function open(n) {
    editing = n;
    $("news-form").reset(); P.status($("news-form"), "");
    $("news-title").textContent = n ? "Change this post" : "Post something";
    if (n) { $("n-title").value = n.title; $("n-body").value = n.body; $("n-place").value = n.place; $("n-when").value = n.event_at ? local(n.event_at) : ""; }
    $("news-box").showModal();
  }
  function card(n) {
    var c = P.newsCard(n), row = el("div", "", "buttons"), sure = false;
    var edit = el("button", "Edit", "linkish dark"), del = el("button", "Delete", "linkish danger");
    edit.type = del.type = "button";
    edit.setAttribute("aria-label", "Edit " + n.title);
    edit.addEventListener("click", function () { open(n); });
    del.addEventListener("click", async function () {
      if (!sure) { sure = true; del.textContent = "Delete this post for good?"; return; }
      del.disabled = true;
      try { var r = await db.from("news").delete().eq("id", n.id); if (r.error) throw r.error; await load(); say("Deleted.", true); }
      catch (e) { del.disabled = false; say("That didn't work. Please try again.", false); }
    });
    row.append(edit, del); c.append(row);
    return c;
  }
  $("add").addEventListener("click", function () { open(null); });
  $("news-close").addEventListener("click", function () { $("news-box").close(); });
  P.onSubmit($("news-form"), async function () {
    var title = $("n-title").value.trim(), when = $("n-when").value;
    if (!title) return "Please write a title.";
    var values = { title: title, body: $("n-body").value.trim(), place: $("n-place").value.trim(), event_at: when ? new Date(when).toISOString() : null };
    var r = editing ? await db.from("news").update(values).eq("id", editing.id) : await db.from("news").insert(values);
    if (r.error) return "That didn't save. Please try again.";
    $("news-box").close(); await load(); say(editing ? "Saved." : "Posted. Students can see it now.", true);
  });
  async function load() {
    var r = await db.from("news").select("*").order("created_at", { ascending: false }).limit(200);
    if (r.error) throw r.error;
    $("list").replaceChildren.apply($("list"), r.data.length ? r.data.map(card) : [el("p", "Nothing posted yet.", "sub")]);
  }
  P.start(async function () {
    var me = await P.account();
    if (!me || me.kind !== "staff" || !me.verified) { location.replace("./#admin"); return new Promise(function () {}); }
    P.signedIn(me.name); P.menu(me);
    await load();
  });
})(window.Portal);
