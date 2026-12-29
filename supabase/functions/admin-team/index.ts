// Admin only: add someone to a chapter's team, send their welcome again, or remove them.
// A chapter account never gives access to students. The database checks that again.
import { adminId, email, reply, sendEmail, serve, serverClient, SITE_URL, text } from "../_shared/portal.ts";

const ROLES = ["president", "chair", "committee", "active"];
const isId = (v: string) => /^[0-9a-f-]{36}$/.test(v);

const welcome = (to: string, first: string, chapter: string) =>
  sendEmail(to, "Your GMI chapter account", `Hi ${first},

You now have a chapter account with the ${chapter} at the Global Music Initiative. You can see your tasks here:

${SITE_URL}/portal/#chapter

Type in this email address and we'll send you a code. There's no password to remember.

If you weren't expecting this, reply to this email and we'll remove you.

Global Music Initiative`);

serve(async (req, body) => {
  const admin = await adminId(req);
  if (!admin) return reply({ error: "admins_only" }, 403);
  const db = serverClient();

  if (body.action === "add") {
    const first = text(body.first_name, 60), address = email(body.email), role = text(body.role, 20);
    const chapter = text(body.chapter_id, 36), committee = text(body.committee_id, 36);
    const needsCommittee = role === "chair" || role === "committee";
    if (!first || !address || !ROLES.includes(role) || !isId(chapter) || (needsCommittee && !isId(committee))) {
      return reply({ error: "missing_details" }, 400);
    }
    const place = await db.from("chapters").select("name").eq("id", chapter).maybeSingle();
    if (!place.data) return reply({ error: "missing_details" }, 400);

    const found = await db.rpc("server_find_login", { p_email: address });
    if (found.error) return reply({ error: "server_error" }, 500);
    let id = found.data as string | null, isNew = false;
    if (id) {
      const student = await db.from("students").select("id").eq("id", id).maybeSingle();
      if (student.error) return reply({ error: "server_error" }, 500);
      if (student.data) return reply({ error: "student_account" }, 409);
    }
    if (body.adult !== true) return reply({ error: "adult_needed" }, 400);

    if (!id) {
      const made = await db.auth.admin.createUser({ email: address, email_confirm: true });
      if (made.error || !made.data.user) return reply({ error: "server_error" }, 500);
      id = made.data.user.id; isNew = true;
    }
    const added = await db.from("team").insert({
      user_id: id, first_name: first, email: address, chapter_id: chapter, role, committee_id: needsCommittee ? committee : null,
    });
    if (added.error) {
      if (isNew) await db.auth.admin.deleteUser(id); // leave nothing half-made
      if (added.error.code !== "23505") return reply({ error: "server_error" }, 500);
      return reply({ error: added.error.message.includes("one_president") ? "has_president" : "already_added" }, 409);
    }
    return reply({ ok: true, emailed: await welcome(address, first, place.data.name) });
  }

  const id = text(body.person_id, 36);
  if (!isId(id)) return reply({ error: "bad_request" }, 400);
  const { data: person, error } = await db.from("team").select("user_id, first_name, email, chapters(name)").eq("id", id).maybeSingle();
  if (error) return reply({ error: "server_error" }, 500);
  if (!person) return reply({ error: "not_found" }, 404);

  if (body.action === "resend") {
    const chapter = (person.chapters as unknown as { name: string }).name;
    return reply({ ok: true, emailed: await welcome(person.email, person.first_name, chapter) });
  }
  if (body.action === "remove") {
    const gone = await db.from("team").delete().eq("id", id);
    if (gone.error) return reply({ error: "server_error" }, 500);
    // Delete their login too, unless they also use it as an admin.
    const staff = await db.from("staff").select("user_id").eq("user_id", person.user_id).maybeSingle();
    if (staff.error) return reply({ error: "server_error" }, 500);
    if (!staff.data) {
      const out = await db.auth.admin.deleteUser(person.user_id);
      if (out.error) return reply({ error: "server_error" }, 500);
    }
    return reply({ ok: true });
  }
  return reply({ error: "bad_request" }, 400);
});
