// Anyone: saves a short copy of a website form as a contact request.
// It sends no email and gives nothing back, so it can't be used to look anyone up or to send spam.
import { email, reply, serve, serverClient, text } from "../_shared/portal.ts";

const FORMS = ["contact", "student", "cohort", "member", "partner"];
const DAY_LIMIT = 200, PERSON_LIMIT = 5; // stops the list being flooded; GMI still gets the form by email

serve(async (_req, body) => {
  const name = text(body.name, 120), address = email(body.email), source = text(body.form, 20);
  if (!name || !address || !FORMS.includes(source)) return reply({ error: "missing_details" }, 400);

  const db = serverClient(), since = new Date(Date.now() - 864e5).toISOString();
  const recent = () => db.from("contact_requests").select("id", { count: "exact", head: true }).in("source", FORMS).gt("created_at", since);
  const [all, mine] = await Promise.all([recent(), recent().eq("email", address)]);
  if (all.error || mine.error) return reply({ error: "server_error" }, 500);
  if ((all.count ?? 0) >= DAY_LIMIT || (mine.count ?? 0) >= PERSON_LIMIT) return reply({ error: "too_many" }, 429);

  const given = (body.details && typeof body.details === "object" ? body.details : {}) as Record<string, unknown>;
  const details = source !== "student" ? {} : {
    first_name: text(given.first_name, 60), student_email: email(given.student_email),
    instrument: text(given.instrument, 60), guardian_name: text(given.guardian_name, 120),
  };
  const saved = await db.from("contact_requests").insert({ source, name, email: address, message: text(body.message, 6000), details });
  return saved.error ? reply({ error: "server_error" }, 500) : reply({ ok: true });
});
