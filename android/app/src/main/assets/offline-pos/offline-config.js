/* Public runtime configuration for the offline POS page.

   Nothing here is a secret: the Supabase anon key is the public key that already ships in every
   browser bundle, and row level security is what protects the data. The key is here so the copy of
   this page that is bundled inside the Windows and Android apps can talk to the database directly
   when the website itself is unreachable.

   siteBaseUrl is the single value that has to change when the shop moves to a new domain or
   hosting account. scripts/sync-offline-pos.mjs reads it from this file when it rebuilds the
   copies inside the apps. */
window.BARTIKA_OFFLINE_CONFIG = {
  siteBaseUrl: "https://bartika-jeans-henna.vercel.app",
  supabaseUrl: "https://rhrwdrqrmqsuoaujhwuo.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJocndkcnFybXFzdW9hdWpod3VvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4Mjk4NTksImV4cCI6MjExMjQwNTg1OX0.8v7BWtf1r2TcQiY1MXzeyZ2NVqWEVBZ9CBZa6c32Dyo"
};
