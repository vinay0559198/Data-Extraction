create table if not exists public.sheetport_documents (
 id uuid primary key, filename text not null, result jsonb, created_at timestamptz default now()
);
alter table public.sheetport_documents enable row level security;
revoke all on public.sheetport_documents from anon, authenticated;
grant all on public.sheetport_documents to service_role;
insert into storage.buckets(id,name,public) values ('sheetport','sheetport',false) on conflict do nothing;
