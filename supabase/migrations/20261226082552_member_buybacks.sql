-- ซื้อคืนจากสมาชิก: โคที่ขายให้สมาชิกไปเลี้ยงแล้วซื้อกลับเข้าฝูงด้วยรหัสเดิม
create table cattle.member_buybacks (
  buyback_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  buyback_date date not null,
  seller_name text,
  weight_kg numeric(8,2),
  price_per_kg numeric(12,2),
  total_price numeric(14,2),
  location_after text,
  disposal_id text references cattle.disposals (disposal_id),
  note text,
  recorded_by text,
  recorded_at timestamptz,
  source_row jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table cattle.member_buybacks is 'บันทึกการซื้อคืน';
comment on column cattle.member_buybacks.disposal_id is 'ใบขายครั้งล่าสุดก่อนซื้อคืน';
create index on cattle.member_buybacks (cattle_id);
create index on cattle.member_buybacks (disposal_id);
create trigger set_updated_at before update on cattle.member_buybacks for each row execute function cattle.set_updated_at();

alter table cattle.member_buybacks enable row level security;
create policy cattle_app_all on cattle.member_buybacks for all to cattle_app using (true) with check (true);
revoke all on cattle.member_buybacks from public, anon, authenticated;
grant select, insert, update, delete on cattle.member_buybacks to service_role;
grant select, insert, update on cattle.member_buybacks to cattle_app;
