// GMI's own Gmail inbox: saves emails sent to info@ as contact requests.
// The inbox proves who it is with a key an admin made in the portal. Nothing is ever given back.
import { email, fingerprint, reply, serve, serverClient, text } from "../_shared/portal.ts";

serve(async (req, body) => {
  const key = req.headers.get("x-gmi-key") ?? "";
  if (!/^[0-9a-f]{64}$/.test(key)) return reply({ error: "not_allowed" }, 403);
  const db = serverClient();
  const known = await db.from("inbox_link").update({ last_seen: new Date().toISOString() }).eq("key_hash", await fingerprint(key)).select("only_one");
  if (known.error) return reply({ error: "server_error" }, 500);
  if (!known.data.length) return reply({ error: "not_allowed" }, 403);

  const emails = Array.isArray(body.emails) ? body.emails.slice(0, 20) as Record<string, unknown>[] : [];
  const rows = emails.map((e) => {
    const address = email(e?.email), subject = text(e?.subject, 200);
    return {
      source: "email", mail_id: text(e?.id, 60), email: address, name: text(e?.name, 120) || address,
      message: `${subject ? `Subject: ${subject}\n\n` : ""}${text(e?.message, 5500)}`.replaceAll("\u0000", ""),
    };
  }).filter((r) => r.mail_id && r.email);
  if (rows.length) {
    const saved = await db.from("contact_requests").upsert(rows, { onConflict: "mail_id", ignoreDuplicates: true });
    if (saved.error) return reply({ error: "server_error" }, 500);
  }
  return reply({ ok: true });
});
