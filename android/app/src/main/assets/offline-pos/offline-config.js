/* Public runtime configuration for the offline POS page.

   Nothing here is a secret: the Supabase anon key is the public key that already ships in every
   browser bundle, and row level security is what protects the data. The key is here so the copy of
   this page that is bundled inside the Windows and Android apps can talk to the database directly
   when the website itself is unreachable.

   siteBaseUrl is the single value that has to change when the shop moves to a new domain or
   hosting account. scripts/sync-offline-pos.mjs reads it from this file when it rebuilds the
   copies inside the apps. */
window.BARTIKA_OFFLINE_CONFIG = {
  siteBaseUrl: "https://bartika-jeans.vercel.app",
  supabaseUrl: "https://gnebcwgaahwowxwiqqlj.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImduZWJjd2dhYWh3b3d4d2lxcWxqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3OTY2MDAsImV4cCI6MjExMDM3MjYwMH0.YIAAY2CEbIPMjpnbymBs7QX44Yk9f8ICx8fDvNWk1xM"
};
