// Admin only: invite a student, send an email again, or delete a student.
import { adminId, askParent, email, fingerprint, newToken, reply, serve, serverClient, text, welcomeStudent } from "../_shared/portal.ts";

serve(async (req, body) => {
  const admin = await adminId(req);
  if (!admin) return reply({ error: "admins_only" }, 403);
  const db = serverClient();

  if (body.action === "invite") {
    const s = {
      first: text(body.first_name, 60), email: email(body.email), age: text(body.age_group, 10),
      instrument: text(body.instrument, 60),
      guardian: text(body.guardian_name, 120), guardianEmail: email(body.guardian_email),
    };
    if (s.age === "under-13") return reply({ error: "too_young" }, 400);
    if (!s.first || !s.email || !["13-17", "18+"].includes(s.age)) return reply({ error: "missing_details" }, 400);
    const minor = s.age === "13-17";
    if (minor && (!s.guardian || !s.guardianEmail)) return reply({ error: "guardian_needed" }, 400);
    if (minor && s.guardianEmail === s.email) return reply({ error: "same_email" }, 400);

    const made = await db.auth.admin.createUser({ email: s.email, email_confirm: true });
    if (made.error || !made.data.user) {
      const taken = made.error?.code === "email_exists";
      return reply({ error: taken ? "already_invited" : "server_error" }, taken ? 409 : 500);
    }
    const id = made.data.user.id;
    const token = newToken();
    const added = await db.rpc("server_add_student", {
      p_actor: admin, p_id: id, p_first_name: s.first, p_email: s.email, p_age_group: s.age,
      p_instrument: s.instrument, p_guardian_name: minor ? s.guardian : null,
      p_guardian_email: minor ? s.guardianEmail : null, p_token_hash: minor ? await fingerprint(token) : null,
    });
    if (added.error) {
      await db.auth.admin.deleteUser(id); // leave nothing half-made
      return reply({ error: "server_error" }, 500);
    }
    const emailed = minor
      ? await askParent(s.guardianEmail, s.guardian, s.first, token)
      : await welcomeStudent(s.email, s.first);
    if (minor && emailed) await db.from("permissions").update({ sent_at: new Date().toISOString() }).eq("student_id", id);
    return reply({ ok: true, emailed });
  }

  const id = text(body.student_id, 36);
  if (!/^[0-9a-f-]{36}$/.test(id)) return reply({ error: "bad_request" }, 400);
  const { data: student } = await db.from("students").select("first_name, email, status").eq("id", id).maybeSingle();
  if (!student) return reply({ error: "not_found" }, 404);

  if (body.action === "resend") {
    if (student.status === "active") return reply({ ok: true, emailed: await welcomeStudent(student.email, student.first_name) });
    const { data: p } = await db.from("permissions").select("guardian_name, guardian_email").eq("student_id", id).maybeSingle();
    if (!p) return reply({ error: "not_found" }, 404);
    // A new link replaces the old one, which stops working.
    const token = newToken();
    const saved = await db.from("permission_links").upsert({ student_id: id, token_hash: await fingerprint(token), created_at: new Date().toISOString() });
    if (saved.error) return reply({ error: "server_error" }, 500);
    const emailed = await askParent(p.guardian_email, p.guardian_name, student.first_name, token);
    if (emailed) await db.from("permissions").update({ sent_at: new Date().toISOString() }).eq("student_id", id);
    await db.from("audit_log").insert({ actor: admin, action: "permission_email_resent", student_id: id });
    return reply({ ok: true, emailed });
  }

  if (body.action === "delete") {
    const gone = await db.auth.admin.deleteUser(id); // everything else about them goes with it
    if (gone.error) return reply({ error: "server_error" }, 500);
    await db.from("audit_log").insert({ actor: admin, action: "deleted_by_admin", student_id: id });
    return reply({ ok: true });
  }
  return reply({ error: "bad_request" }, 400);
});
