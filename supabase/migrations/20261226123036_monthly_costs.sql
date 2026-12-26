-- ต้นทุนรวมรายเดือนแยกตามประเภทโค (แม่พันธุ์ / โคขุน / ลูกโค) ฝ่ายบัญชีกรอกยอดรวมและยืนยัน ระบบหารเท่ากันต่อตัว
-- ยึดประเภทโค ณ วันสิ้นเดือน (herd_snapshots) · ไม่เขียนทับช่องต้นทุนในทะเบียนโค
create table cattle.herd_snapshots (
  month date not null check (extract(day from month) = 1),
  cattle_id text not null references cattle.cattle (cattle_id),
  cow_tag_no text,
  cattle_type text,
  farm_name text,
  location text,
  taken_at timestamptz not null default now(),
  primary key (month, cattle_id)
);
comment on table cattle.herd_snapshots is 'ประเภทและสถานที่ของโคในฝูง ณ สิ้นเดือน (month = วันที่ 1 ของเดือนนั้น)';
create index on cattle.herd_snapshots (cattle_id);

create table cattle.cost_batches (
  batch_id bigint generated always as identity primary key,
  client_uid uuid not null unique,
  month date not null check (extract(day from month) = 1),
  cattle_type text not null check (cattle_type in ('แม่พันธุ์', 'โคขุน', 'ลูกโค')),
  sites text not null check (length(sites) <= 1000),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  total numeric(14,2) not null check (total > 0),
  head_count integer not null check (head_count > 0),
  note text check (length(note) <= 1000),
  created_by text not null,
  created_at timestamptz not null default now(),
  voided_by text,
  voided_at timestamptz,
  void_reason text check (length(void_reason) <= 500)
);
comment on table cattle.cost_batches is 'ต้นทุนรวมรายเดือนตามประเภทโค (ยกเลิกได้ แต่ไม่ลบ)';
comment on column cattle.cost_batches.items is 'รายการต้นทุน [{name, amount}]';
create index on cattle.cost_batches (month, cattle_type);

create table cattle.cost_shares (
  batch_id bigint not null references cattle.cost_batches (batch_id),
  cattle_id text not null references cattle.cattle (cattle_id),
  amount numeric(14,2) not null check (amount >= 0),
  primary key (batch_id, cattle_id)
);
comment on table cattle.cost_shares is 'ต้นทุนรายตัวที่ได้จากการหารต้นทุนรวม';
create index on cattle.cost_shares (cattle_id);

do $$
declare t text;
begin
  foreach t in array array['herd_snapshots', 'cost_batches', 'cost_shares'] loop
    execute format('alter table cattle.%I enable row level security', t);
    execute format('create policy cattle_app_all on cattle.%I for all to cattle_app using (true) with check (true)', t);
    execute format('revoke all on cattle.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on cattle.%I to service_role', t);
    execute format('grant select, insert on cattle.%I to cattle_app', t);
  end loop;
end $$;
-- แอปแก้ได้เฉพาะการยกเลิก ยอดที่ยืนยันแล้วแก้ย้อนหลังไม่ได้
grant update (voided_by, voided_at, void_reason) on cattle.cost_batches to cattle_app;
