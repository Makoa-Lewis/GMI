/* My GMI: the task board. The database decides what each person sees and can do. */
if (window.Portal) (function (P) {
  "use strict";
  var $ = P.$, db = P.db, board = null, editing = null;
  var STATUS = { todo: "To do", doing: "Working on it", done: "Done" };
  var ABOUT = {
    president: "You give tasks to the executive board, and approve tasks for active members.",
    chair: "You give tasks to your committee. Tasks for active members go to the President first.",
    committee: "These are your tasks from your committee chair.",
    active: "These are your tasks, once the President has approved them."
  };

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function day(s) {
    return new Date(s + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: s.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" });
  }
  function role(p) {
    return p.role === "president" ? "President" : p.role === "chair" ? p.committee + " chair" : p.role === "committee" ? p.committee + " committee" : "Active member";
  }
  function person(id) { return board.people.find(function (p) { return p.id === id; }); }

  /* Does one thing, then shows the board as it now is. */
  async function act(name, args, message) {
    var r = await db.rpc(name, args);
    P.status($("page-status"), r.error ? "That didn't work. The task may have changed, so here is the latest." : message, !r.error);
    await load();
  }
  function button(text, cls, work) {
    var b = el("button", text, cls);
    b.type = "button";
    b.addEventListener("click", async function () {
      b.disabled = true;
      try { await work(); } catch (e) { P.status($("page-status"), "Something went wrong. Please check your connection and try again.", false); }
      b.disabled = false;
    });
    return b;
  }

  function card(t) {
    var late = t.approval === "ok" && t.status !== "done" && t.due < today();
    var c = el("article", "", "task" + (t.status === "done" ? " done" : "")), row = el("div", "", "buttons");
    c.append(el("h4", t.title));
    if (t.notes) c.append(el("p", t.notes));
    c.append(el("p", (late ? "Late, was due " : "Due ") + day(t.due), late ? "late" : ""));
    c.append(el("p", "From " + (t.from === board.me ? "you" : t.from_name || "someone who has left")));
    if (t.approval !== "ok") c.append(el("span", t.approval === "waiting" ? "Waiting for the President" : "The President said no", "pill " + (t.approval === "waiting" ? "y" : "r")));
    if (t.can_move) {
      var s = el("select");
      s.setAttribute("aria-label", "Status of " + t.title);
      Object.keys(STATUS).forEach(function (k) { s.add(new Option(STATUS[k], k, false, k === t.status)); });
      s.addEventListener("change", async function () {
        s.disabled = true;
        try { await act("move_task", { p_id: t.id, p_status: s.value }, "Updated."); }
        catch (e) { s.value = t.status; s.disabled = false; P.status($("page-status"), "Something went wrong. Please check your connection and try again.", false); }
      });
      row.append(s);
    } else if (t.approval === "ok") c.append(el("p", STATUS[t.status]));
    if (t.can_edit) {
      var b = button("Edit", "linkish dark", async function () { open(t); });
      b.setAttribute("aria-label", "Edit " + t.title);
      row.append(b);
    }
    if (row.children.length) c.append(row);
    return c;
  }

  function lane(p) {
    var l = el("section", "", "lane"), h = el("header"), mine = board.tasks.filter(function (t) { return t.assignee === p.id; });
    h.append(el("h3", p.name + (p.id === board.me ? " (you)" : "")), el("small", role(p)));
    l.append(h);
    mine.sort(function (a, b) { return (a.status === "done") - (b.status === "done"); }).forEach(function (t) { l.append(card(t)); });
    if (!mine.length) l.append(el("p", "No tasks yet.", "hint"));
    if (p.can_give) l.append(button("Add a task for " + p.name, "linkish dark", async function () { open(null, p.id); }));
    return l;
  }
  function group(title, note, people) {
    var g = el("section", "", "group"), l = el("div", "", "lanes");
    if (title) g.append(el("h2", title), el("p", note, "hint"));
    people.forEach(function (p) { l.append(lane(p)); });
    g.append(l);
    return g;
  }
  function ask(t) {
    var c = el("section", "", "pcard"), row = el("div", "", "buttons"), who = person(t.assignee).name;
    c.append(el("h2", (t.from_name || "Someone") + " wants to give " + who + " a task"), el("p", t.title + ", due " + day(t.due)));
    if (t.notes) c.append(el("p", t.notes, "hint"));
    row.append(button("Approve", "btn", function () { return act("decide_task", { p_id: t.id, p_yes: true }, "Approved. " + who + " can see it now."); }),
               button("Say no", "btn ghost", function () { return act("decide_task", { p_id: t.id, p_yes: false }, "You said no. " + who + " won't see it."); }));
    c.append(row);
    return c;
  }

  function draw() {
    var lead = board.role === "president" || board.role === "chair", open = board.tasks.filter(function (t) { return t.approval === "ok"; });
    var n = function (s) { return open.filter(function (t) { return t.status === s; }).length; };
    $("about").textContent = board.chapter + ". " + ABOUT[board.role];
    $("add").hidden = !board.people.some(function (p) { return p.can_give; });
    $("tally").textContent = n("todo") + " to do, " + n("doing") + " being worked on, " + n("done") + " done";
    var asks = board.role === "president" ? board.tasks.filter(function (t) { return t.approval === "waiting"; }) : [];
    $("asks").replaceChildren.apply($("asks"), asks.map(ask));
    var isBoard = function (p) { return p.role === "president" || p.role === "chair"; };
    var others = board.people.filter(function (p) { return !isBoard(p); });
    var parts = lead ? [group("Executive board", "Only the President can give these tasks.", board.people.filter(isBoard))] : [group("", "", board.people)];
    if (lead && others.length) parts.push(group("Committees and active members", "Each chair gives tasks to their own committee. Tasks for active members need the President's approval.", others));
    $("board").replaceChildren.apply($("board"), parts);
  }

  function askNote() {
    var p = person($("t-who").value);
    $("t-ask").hidden = !(board.role === "chair" && p && p.role === "active");
  }
  function open(t, who) {
    editing = t;
    $("task-title").textContent = t ? "Edit task" : "Add a task";
    $("t-name").value = t ? t.title : ""; $("t-notes").value = t ? t.notes : "";
    var week = new Date(Date.now() + 7 * 864e5);
    $("t-due").value = t ? t.due : week.getFullYear() + "-" + String(week.getMonth() + 1).padStart(2, "0") + "-" + String(week.getDate()).padStart(2, "0");
    $("t-who").replaceChildren();
    board.people.forEach(function (p) { if (p.can_give || (t && t.assignee === p.id)) $("t-who").add(new Option(p.name + ", " + role(p), p.id)); });
    if (t || who) $("t-who").value = t ? t.assignee : who;
    $("t-delete").hidden = !t; $("t-delete").textContent = "Delete";
    P.status($("task-form"), ""); askNote();
    $("task-box").showModal();
  }
  $("t-who").addEventListener("change", askNote);
  $("add").addEventListener("click", function () { open(null); });
  $("t-close").addEventListener("click", function () { $("task-box").close(); });
  $("t-delete").addEventListener("click", async function () {
    if ($("t-delete").textContent === "Delete") { $("t-delete").textContent = "Delete for good?"; return; }
    $("t-delete").disabled = true;
    try { var id = editing.id; $("task-box").close(); await act("delete_task", { p_id: id }, "Task deleted."); }
    catch (e) { P.status($("page-status"), "Something went wrong. Please check your connection and try again.", false); }
    $("t-delete").disabled = false;
  });
  P.onSubmit($("task-form"), async function () {
    if (!$("t-name").value.trim()) return "Please write the task.";
    var waiting = !$("t-ask").hidden;
    var r = await db.rpc("save_task", { p_id: editing ? editing.id : null, p_title: $("t-name").value, p_notes: $("t-notes").value, p_assignee: $("t-who").value, p_due: $("t-due").value });
    if (r.error) return "That didn't save. Please close this and try again.";
    $("task-box").close();
    P.status($("page-status"), waiting ? "Sent to the President to approve." : "Task saved.", true);
    await load();
  });

  async function load() {
    var r = await db.rpc("my_board");
    if (r.error) throw r.error;
    board = r.data;
    if (board) draw();
  }

  P.start(async function () {
    var me = await P.account();
    var admin = me && me.kind === "staff";
    if (!me || (admin ? !me.verified : me.kind !== "chapter")) { location.replace(admin ? "./#admin" : "./#chapter"); return new Promise(function () {}); }
    P.signedIn(me.name);
    if (admin) { $("tag").textContent = "Admin"; $("tabs").hidden = false; }
    await load();
    $("no-seat").hidden = !!board;
  });
})(window.Portal);
