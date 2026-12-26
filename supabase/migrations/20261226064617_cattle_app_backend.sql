-- ให้เว็บโคเนื้อใช้ schema cattle เป็นฐานข้อมูลโดยตรง
-- 1) ปรับช่องที่ระบบเดิมเก็บเป็นข้อความ (ตารางเหล่านี้ยังว่าง)
alter table cattle.ln2_logs rename column expected_min_date to expected_min_text;
alter table cattle.ln2_logs alter column expected_min_text type text using expected_min_text::text;
alter table cattle.sync_program_steps rename column within_window to within_window_text;
alter table cattle.sync_program_steps alter column within_window_text type text using within_window_text::text;
alter table cattle.weights rename column avg_daily_gain_kg to avg_daily_gain_text;
alter table cattle.weights alter column avg_daily_gain_text type text using avg_daily_gain_text::text;
alter table cattle.cattle add column last_edited_on date;
comment on column cattle.cattle.last_edited_on is 'วันที่แก้ไขล่าสุด';
-- ต้นทุนบางรายการเป็นของทั้งล็อต ไม่ได้ผูกกับโครายตัว
alter table cattle.costs alter column cattle_id drop not null;

-- 2) ค่าตั้งค่า (เช่น LINE) และหน่วยความจำชั่วคราว (นับรหัสผิด, กันบันทึกซ้ำ)
create table cattle.app_settings (key text primary key, value text not null, updated_at timestamptz not null default now());
create table cattle.app_cache (key text primary key, value text not null, expires_at timestamptz not null);
comment on table cattle.app_settings is 'ค่าตั้งค่าระบบ';
comment on table cattle.app_cache is 'หน่วยความจำชั่วคราวของแอป';
alter table cattle.app_settings enable row level security;
alter table cattle.app_cache enable row level security;

-- 3) บัญชีฐานข้อมูลของแอปโคเนื้อ: เข้าได้เฉพาะ schema cattle ไม่เห็นข้อมูลหนี้/ลงพื้นที่
--    ยังล็อกอินไม่ได้จนกว่าผู้ดูแลจะตั้งรหัสผ่านเอง:
--    alter role cattle_app login password '...';
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'cattle_app') then
    create role cattle_app nologin noinherit;
  end if;
end $$;
grant usage on schema cattle to cattle_app;
grant select, insert, update on all tables in schema cattle to cattle_app;
grant delete on cattle.app_settings, cattle.app_cache to cattle_app;
grant usage on all sequences in schema cattle to cattle_app;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'cattle' loop
    execute format('create policy cattle_app_all on cattle.%I for all to cattle_app using (true) with check (true)', t);
  end loop;
end $$;
