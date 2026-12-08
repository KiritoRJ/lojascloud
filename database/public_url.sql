-- Link público da loja (definido pelo super admin, painel de cada loja)
-- Rode uma vez no SQL Editor do Supabase.
alter table public.tenants add column if not exists public_url text;
