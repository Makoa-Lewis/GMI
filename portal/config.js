/* Connects the portal to GMI's Supabase project.
   Both values are safe to be public. The database's own rules protect the data.
   NEVER put a key that starts with "sb_secret_" or the "service_role" key here.
   While these are empty, the portal says that logins aren't open yet. */
window.GMI_PORTAL = {
  url: "",  // looks like https://abcdefgh.supabase.co
  key: ""   // starts with sb_publishable_
};
