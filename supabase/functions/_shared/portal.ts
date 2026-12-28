// Shared by the portal's server functions.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const env = (name: string) => Deno.env.get(name) ?? "";

export const SITE_URL = env("SITE_URL") || "https://globalmusicinitiative.org";
export const CONTACT = "info@globalmusicinitiative.org";
// Change this whenever the wording a parent agrees to changes.
export const NOTICE_VERSION = "draft-2026-12-28";

/** The key that can bypass the access rules. It exists only on the server. */
function secretKey(): string {
  const named = env("SUPABASE_SECRET_KEYS");
  if (named) {
    const keys = JSON.parse(named) as Record<string, string>;
    if (keys.default) return keys.default;
  }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
export const serverClient = () => createClient(env("SUPABASE_URL"), secretKey(), noSession);

/** The caller's login token, or an empty string. */
export const callerToken = (req: Request) => (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");

/** The caller's user id if they are an admin who used their authenticator app, else null. */
export async function adminId(req: Request): Promise<string | null> {
  const token = callerToken(req);
  if (!token) return null;
  const db = serverClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  const asCaller = createClient(env("SUPABASE_URL"), req.headers.get("apikey") ?? "", {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const check = await asCaller.rpc("is_admin");
  return check.data === true ? data.user.id : null;
}

export function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": new URL(SITE_URL).origin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });
}

/** Wraps a function: handles browser pre-checks, bad input and unexpected errors. */
export function serve(handler: (req: Request, body: Record<string, unknown>) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return reply({});
    if (req.method !== "POST") return reply({ error: "not_allowed" }, 405);
    try {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "bad_request" }, 400);
      return await handler(req, body as Record<string, unknown>);
    } catch (e) {
      // Log what broke, never who it was about.
      console.error("portal function failed:", e instanceof Error ? e.name : "unknown");
      return reply({ error: "server_error" }, 500);
    }
  });
}

export const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const email = (v: unknown) => {
  const e = text(v, 254).toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) ? e : "";
};

/** Checks what was typed about a new student. Used for sign-ups and invites alike. */
export function studentDetails(body: Record<string, unknown>, studentEmail: string) {
  const s = {
    first: text(body.first_name, 60), email: studentEmail, age: text(body.age_group, 10),
    instrument: text(body.instrument, 60),
    guardian: text(body.guardian_name, 120), guardianEmail: email(body.guardian_email),
  };
  const minor = s.age === "13-17";
  const problem = s.age === "under-13" ? "too_young"
    : !s.first || !s.email || !["13-17", "18+"].includes(s.age) ? "missing_details"
    : minor && (!s.guardian || !s.guardianEmail) ? "guardian_needed"
    : minor && s.guardianEmail === s.email ? "same_email"
    : "";
  return { ...s, minor, problem };
}

export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export async function fingerprint(token: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Sends a plain-text email through Resend. Returns false if it could not be sent. */
export async function sendEmail(to: string, subject: string, body: string): Promise<boolean> {
  try {
    const res = await fetch(env("RESEND_URL") || "https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env("MAIL_FROM") || "Global Music Initiative <portal@globalmusicinitiative.org>",
        reply_to: CONTACT, to: [to], subject, text: body,
      }),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

export const askParent = (to: string, guardian: string, student: string, token: string) =>
  sendEmail(to, `Your permission is needed for ${student}'s GMI student portal`,
`Hello ${guardian},

${student} would like to use the student portal of the Global Music Initiative (GMI).
Because ${student} is under 18, the account stays closed until you decide.

Read what the portal does and give or refuse permission here:
${SITE_URL}/portal/permission.html#k=${token}

This link is private to you, so please don't forward it. Keep this email: you can use
the same link to change your mind at any time.

If you weren't expecting this, you can ignore it and the account will stay closed.
Questions? Reply to this email or write to ${CONTACT}.

Global Music Initiative
`);

export const welcomeStudent = (to: string, student: string) =>
  sendEmail(to, "Your GMI student portal is open",
`Aloha ${student},

Your GMI student portal is ready. Go to:
${SITE_URL}/portal/

Type in this email address and we'll send you a code to log in. There's no password.

GMI staff will never ask you for your code, so please don't share it with anyone.
Questions? Reply to this email or write to ${CONTACT}.

Global Music Initiative
`);
