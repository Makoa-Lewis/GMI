// A person who has just proved they own their email address finishes a student account.
// It can only ever make a student account, only for the caller, and only once.
import { askParent, callerToken, email, fingerprint, newToken, reply, serve, serverClient, studentDetails } from "../_shared/portal.ts";

const MAX_PER_GUARDIAN = 6; // stops the form being used to flood someone's inbox

serve(async (req, body) => {
  const token = callerToken(req);
  if (!token) return reply({ error: "login_needed" }, 401);
  const db = serverClient();
  const { data: { user } } = await db.auth.getUser(token);
  // The address comes from the login, never from the form.
  if (!user?.email || !user.email_confirmed_at) return reply({ error: "login_needed" }, 401);

  const staff = await db.from("staff").select("user_id").eq("user_id", user.id).maybeSingle();
  const student = await db.from("students").select("id").eq("id", user.id).maybeSingle();
  const chapter = await db.from("team").select("id").eq("user_id", user.id).maybeSingle();
  if (staff.error || student.error || chapter.error) return reply({ error: "server_error" }, 500);
  if (staff.data || student.data || chapter.data) return reply({ error: "already_set_up" }, 409);

  const s = studentDetails(body, email(user.email));
  if (s.problem === "too_young") {
    await db.auth.admin.deleteUser(user.id); // don't keep a child's email address
    return reply({ error: "too_young" }, 400);
  }
  if (s.problem) return reply({ error: s.problem }, 400);

  if (s.minor) {
    const { count, error } = await db.from("permissions").select("student_id", { count: "exact", head: true }).eq("guardian_email", s.guardianEmail);
    if (error) return reply({ error: "server_error" }, 500);
    if ((count ?? 0) >= MAX_PER_GUARDIAN) return reply({ error: "guardian_limit" }, 400);
  }

  const key = newToken();
  const added = await db.rpc("server_add_student", {
    p_actor: user.id, p_id: user.id, p_first_name: s.first, p_email: s.email, p_age_group: s.age,
    p_instrument: s.instrument, p_guardian_name: s.minor ? s.guardian : null,
    p_guardian_email: s.minor ? s.guardianEmail : null, p_token_hash: s.minor ? await fingerprint(key) : null,
  });
  if (added.error) return added.error.code === "23505" ? reply({ error: "already_set_up" }, 409) : reply({ error: "server_error" }, 500);
  if (s.minor && await askParent(s.guardianEmail, s.guardian, s.first, key)) {
    await db.from("permissions").update({ sent_at: new Date().toISOString() }).eq("student_id", user.id);
  }
  return reply({ ok: true });
});
