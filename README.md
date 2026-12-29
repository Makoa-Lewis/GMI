# GMI
Global Music Initiative website

## Pages
- index.html home · how.html how it works · makoa.html founder portfolio
- join.html student application with financial need · member.html member interest · apply.html 2027 Nepal cohort
- nepal.html Nepal project and archive explorer · team.html team and governance · partners.html partners and investors · network.html hubs and partners (start a hub, become a partner)
- login.html, student.html, hub.html, admin.html portal demos with sample data (portal.js). hub.html is for hub leaders and partners
- plan.html and vanderbilt.html now redirect to partners.html and team.html

- portal/ the real student and admin logins (see below). privacy.html is the privacy page. login.html links to both the real logins and the demos

Styles are styles.css, ai.css and v2.css. Forms send through formsubmit.co to info@globalmusicinitiative.org, and `copyToPortal` in script.js sends a short copy to Contact Requests in the portal.

## Hulili AI features

Files are `ai.css` and `ai.js`, loaded on every page.

- **Roadmap preview** is in the `#roadmap` section of `index.html`
- **Archival AI Explorer** is in the `#archive` section of `index.html`
- **Ask Hulili drawer** is added to every page automatically by `ai.js`

Right now every answer comes from built-in mock responses, so the site works without a backend.

### Connecting the real model

1. Build a small server route (a Netlify, Vercel or Cloudflare function) that receives the request, adds your secret API key, and forwards it to the custom model.
2. Put that route's URL in `endpoint` at the top of `ai.js`, or set it before `ai.js` loads

   ```html
   <script>window.GMI_AI_CONFIG = { endpoint: "https://YOUR-ROUTE/v1/query" };</script>
   ```

3. Have the route return JSON in the shape described at the top of `ai.js`.

Never put an API key in `ai.js`. Anything in front-end JavaScript is public.

Set `mockFallback: false` once the model is live if you'd rather show an error than a mock answer when the backend is down.

## Student portal and admin logins

The pages are in `portal/`. Accounts and data live in Supabase, never in this repository, which is public.

- `portal/index.html` log in and create an account · `student.html` student's page · `admin.html` student list and invites · `permission.html` a parent's private link · `reset.html` admin password reset
- `portal/chapters.html` admins add chapters, committees and people · `portal/members.html` new members, reported by a chapter's President and approved by an admin · `portal/requests.html` contact requests · `portal/news.html` news for students · `portal/tasks.html` My GMI, the task board for admins and chapter accounts
- Accounts: **Admin** is Big GMI (`staff`), **Chapter** is a local chapter's team (`team`, added by an admin), **Student** is anyone not in a chapter (`students`, own sign-up). The rules for who can give tasks to whom are in the database function `can_give`
- `supabase/migrations/` the database and its access rules · `supabase/functions/` sign-ups, invites, emails and parent permission · `supabase/config.toml` login settings · `supabase/templates/` login emails

The Supabase project is `gmi-portal` (`dmxeapehjtkcwfvnqyle`). The database and all four functions are already set up there. If `portal/config.js` is emptied, the portal says that logins aren't open yet.

### Turning it on

1. In Supabase, copy the login settings and email templates from `config.toml`. Leave sign-ups on: a new login has no access until the `student-signup` function makes it a student account, and nothing on the website can make an admin. The login code template is used twice, for "Magic link" and "Confirm sign up".
2. Set up a Resend account with the globalmusicinitiative.org domain. Use it as Supabase's email (SMTP) sender, and save its key as the function secret `RESEND_API_KEY`.
3. Never put a secret key in this repository. `portal/config.js` holds only the project's URL and publishable key, which are safe to be public.
4. Create the first admin in Supabase under Authentication, then add their user id to the `staff` table. They set up their authenticator app the first time they log in.
5. Test with made-up people, finish `privacy.html`, and point the site's Log in link to `portal/`.
