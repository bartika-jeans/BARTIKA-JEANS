-- The storefront asks about a product on WhatsApp. A wa.me link with the question already written
-- needs the number in international digits; a chat short link (wa.me/message/...) cannot carry text.
-- The owner can set a dedicated WhatsApp number here; until he does, the shop phone is used.
alter table public.store_settings add column if not exists whatsapp_number text;
