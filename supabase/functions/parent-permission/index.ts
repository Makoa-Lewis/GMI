// Opened from a parent's private email link. The link's key is the only proof needed,
// so this shares as little as possible: the student's first name and the current answer.
import { fingerprint, NOTICE_VERSION, reply, serve, serverClient, text, welcomeStudent } from "../_shared/portal.ts";

serve(async (_req, body) => {
  const token = text(body.key, 100);
  if (!/^[\w-]{43}$/.test(token)) return reply({ error: "bad_link" }, 404);
  const db = serverClient();
  const hash = await fingerprint(token);

  if (body.action === "view") {
    const { data } = await db.from("permission_links")
      .select("permissions(portal_ok, recordings_ok, decided_at, students(first_name))").eq("token_hash", hash).maybeSingle();
    // deno-lint-ignore no-explicit-any
    const p = data?.permissions as any;
    if (!p) return reply({ error: "bad_link" }, 404);
    return reply({ student: p.students.first_name, portal_ok: p.portal_ok, recordings_ok: p.recordings_ok, decided_at: p.decided_at });
  }

  if (body.action === "decide") {
    if (typeof body.portal_ok !== "boolean" || typeof body.recordings_ok !== "boolean") return reply({ error: "bad_request" }, 400);
    const signed = text(body.signed_name, 120);
    if (!signed) return reply({ error: "name_needed" }, 400);
    const { data, error } = await db.rpc("server_decide_permission", {
      p_token_hash: hash, p_portal_ok: body.portal_ok, p_recordings_ok: body.recordings_ok,
      p_signed_name: signed, p_notice_version: NOTICE_VERSION,
    });
    if (error) return reply({ error: "server_error" }, 500);
    if (!data) return reply({ error: "bad_link" }, 404);
    if (data.opened) await welcomeStudent(data.email, data.first_name);
    return reply({ ok: true, portal_ok: body.portal_ok, recordings_ok: body.portal_ok && body.recordings_ok });
  }
  return reply({ error: "bad_request" }, 400);
});
