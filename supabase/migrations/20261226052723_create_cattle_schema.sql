create schema cattle;
comment on schema cattle is 'ระบบบริหารโคเนื้อ WC (แยกจากระบบลงพื้นที่/หนี้ใน public)';

create table cattle.app_users (
  email text primary key,
  password_hash text,
  full_name text,
  role text,
  status text,
  farm_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table cattle.app_users is 'ผู้ใช้งาน';
comment on column cattle.app_users.password_hash is 'รหัสผ่านที่เข้ารหัสแบบ hash เท่านั้น ห้ามเก็บรหัสผ่านตัวจริง';

create table cattle.breeds (
  breed_id text primary key,
  name text not null,
  is_active boolean not null default true,
  note text
);
comment on table cattle.breeds is 'ตั้งค่าสายพันธุ์';

create table cattle.farmers (
  farmer_id text primary key,
  full_name text,
  farm_name text,
  phone text,
  address text,
  latitude numeric(9,6),
  longitude numeric(9,6),
  line_user_id text,
  line_notify boolean,
  consent_pdpa_at timestamptz,
  pdpa_version text,
  consent_received_by text,
  member_status text,
  note text
);
comment on table cattle.farmers is 'ทะเบียนเกษตรกร';

create table cattle.cattle (
  cattle_id text primary key,
  qr_code text,
  microchip_no text,
  cow_tag_no text,
  cattle_type text,
  body_score numeric(3,1),
  sex text,
  breed text,
  color_marks text,
  birth_date date,
  birth_date_precision text not null default 'day' check (birth_date_precision in ('day','month','year')),
  origin text,
  owner_group text,
  farm_name text,
  purchase_date date,
  purchase_price numeric(14,2),
  total_cost numeric(14,2),
  accumulated_cost numeric(14,2),
  location text,
  pen text,
  status text,
  photo_url text,
  repro_status text,
  lot_no text,
  latest_weight_kg numeric(8,2),
  farmer_id text references cattle.farmers (farmer_id),
  sire text,
  dam_id text references cattle.cattle (cattle_id) deferrable initially deferred,
  fattening_start_date date,
  screening_group text,
  screening_reason text
);
comment on table cattle.cattle is 'ทะเบียนโค';
comment on column cattle.cattle.birth_date_precision is 'ความละเอียดของวันเกิด: day=ทราบวัน, month=ทราบเดือน, year=ทราบแค่ปี';
comment on column cattle.cattle.total_cost is 'ต้นทุนรวม (ตามชีตเดิม รอบัญชียืนยันยอดหลัก)';
comment on column cattle.cattle.accumulated_cost is 'ต้นทุนสะสม (ตามชีตเดิม รอบัญชียืนยันยอดหลัก)';
create index on cattle.cattle (cow_tag_no);
create index on cattle.cattle (microchip_no);
create index on cattle.cattle (status, cattle_type);
create index on cattle.cattle (farmer_id);
create index on cattle.cattle (dam_id);

create table cattle.semen_lots (
  semen_id text primary key,
  lot_code text,
  sire_name text,
  sire_code text,
  sire_breed text,
  supplier text,
  received_date date,
  expiry_date date,
  tank text,
  canister text,
  goblet text,
  qty_received integer,
  qty_used integer,
  qty_remaining integer,
  qty_discarded integer,
  qty_field_tank integer,
  price_per_straw numeric(12,2),
  status text,
  note text
);
comment on table cattle.semen_lots is 'คลังน้ำเชื้อ (จำนวนหน่วยเป็นหลอด)';
create index on cattle.semen_lots (lot_code);

create table cattle.semen_transactions (
  tx_id text primary key,
  tx_date date,
  tx_type text,
  semen_lot_code text,
  sire_name text,
  from_tank text,
  to_tank text,
  qty integer,
  withdrawn_by text,
  note text
);
comment on table cattle.semen_transactions is 'เบิกจ่ายน้ำเชื้อ';
create index on cattle.semen_transactions (semen_lot_code);

create table cattle.ln2_logs (
  ln2_id text primary key,
  measured_date date,
  tank text,
  level_cm numeric(8,2),
  min_level_cm numeric(8,2),
  refill_liters numeric(8,2),
  level_after_cm numeric(8,2),
  evaporation_cm_per_day numeric(8,3),
  expected_min_date date,
  tank_status text,
  measured_by text,
  note text
);
comment on table cattle.ln2_logs is 'บันทึกระดับไนโตรเจนเหลว';

create table cattle.sync_program_steps (
  step_id text primary key,
  program_id text not null,
  cattle_id text not null references cattle.cattle (cattle_id),
  microchip_no text,
  program_name text,
  step_no integer,
  step_name text,
  drug text,
  dose text,
  route text,
  scheduled_at timestamptz,
  tolerance_hours numeric(6,2),
  step_status text,
  performed_at timestamptz,
  deviation_hours numeric(8,2),
  within_window boolean,
  scanned_rfid text,
  performed_by text,
  note text
);
comment on table cattle.sync_program_steps is 'โปรแกรมเหนี่ยวนำการเป็นสัด';
create index on cattle.sync_program_steps (cattle_id);
create index on cattle.sync_program_steps (program_id);

create table cattle.inseminations (
  ai_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  heat_date date,
  ai_date date,
  ai_time time,
  sire_code text,
  sire_breed text,
  inseminator text,
  heat_signs text,
  expected_return_heat_date date,
  preg_check_due_date date,
  preg_check_result text,
  expected_calving_date date,
  outcome text,
  photo_url text,
  note text,
  semen_lot_code text,
  thaw_time time,
  thaw_temp_c numeric(5,2),
  thaw_seconds numeric(8,2),
  insertion_time time,
  thaw_to_insert_minutes numeric(8,2),
  thaw_assessment text,
  sync_program_id text,
  straws_used integer,
  tank_used text
);
comment on table cattle.inseminations is 'บันทึกการผสมเทียม';
create index on cattle.inseminations (cattle_id, ai_date);
create index on cattle.inseminations (ai_date);

create table cattle.births (
  birth_id text primary key,
  dam_id text not null references cattle.cattle (cattle_id),
  ai_id text references cattle.inseminations (ai_id),
  calving_date date,
  calf_id text references cattle.cattle (cattle_id),
  calf_tag_no text,
  calf_sex text,
  calf_breed text,
  birth_weight_kg numeric(6,2),
  birth_condition text,
  calving_ease text,
  placenta_normal text,
  dam_health text,
  calf_health text,
  photo_url text
);
comment on table cattle.births is 'บันทึกการเกิด';
create index on cattle.births (dam_id);
create index on cattle.births (ai_id);
create index on cattle.births (calf_id);
create index on cattle.births (calving_date);

create table cattle.repro_exams (
  exam_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  exam_date date,
  examiner text,
  days_postpartum integer,
  uterus_condition text,
  left_ovary text,
  right_ovary text,
  ovarian_cyst text,
  ultrasound_result text,
  gestation_days integer,
  fit_for_breeding text,
  treatment_advice text,
  recheck_date date,
  note text
);
comment on table cattle.repro_exams is 'ตรวจระบบสืบพันธุ์';
create index on cattle.repro_exams (cattle_id);

create table cattle.health_records (
  health_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  record_date date,
  illness_type text,
  symptoms text,
  diagnosis text,
  treatment text,
  drug_vaccine text,
  dose text,
  cost numeric(14,2),
  treated_by text,
  followup_date date,
  result text,
  photo_url text,
  note text,
  last_drug_date date,
  withdrawal_days integer,
  withdrawal_end_date date
);
comment on table cattle.health_records is 'บันทึกสุขภาพโค';
create index on cattle.health_records (cattle_id);

create table cattle.weights (
  weight_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  weigh_date date,
  weight_kg numeric(8,2),
  previous_weight_kg numeric(8,2),
  gain_kg numeric(8,2),
  days_since_previous integer,
  avg_daily_gain_kg numeric(8,3),
  note text
);
comment on table cattle.weights is 'บันทึกน้ำหนักโค';
create index on cattle.weights (cattle_id, weigh_date);

create table cattle.costs (
  cost_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  lot_no text,
  cost_date date,
  cost_type text,
  description text,
  amount numeric(14,2),
  interim_cost numeric(14,2),
  category text
);
comment on table cattle.costs is 'บันทึกต้นทุนรายตัว (ฝ่ายบัญชีเป็นผู้บันทึก)';
comment on column cattle.costs.interim_cost is 'ต้นทุนระหว่างปี';
create index on cattle.costs (cattle_id, cost_date);
create index on cattle.costs (cost_date);

create table cattle.disposals (
  disposal_id text primary key,
  cattle_id text not null references cattle.cattle (cattle_id),
  disposal_type text,
  disposal_date date,
  buyer_name text,
  sale_weight_kg numeric(8,2),
  price_per_kg numeric(12,2),
  sale_total numeric(14,2),
  accumulated_cost numeric(14,2),
  profit_loss numeric(14,2),
  reason text,
  payment_status text
);
comment on table cattle.disposals is 'บันทึกการตัดจำหน่าย / ขาย';
create index on cattle.disposals (cattle_id);
create index on cattle.disposals (disposal_date);

create table cattle.feed_ingredients (
  ing_id text primary key,
  name text not null,
  ingredient_type text,
  dm_pct numeric(6,2),
  cp_pct_dm numeric(6,2),
  tdn_pct_dm numeric(6,2),
  price_per_kg numeric(12,2),
  is_local boolean,
  max_pct numeric(6,2),
  note text
);
comment on table cattle.feed_ingredients is 'วัตถุดิบอาหาร';

create table cattle.tmr_formulas (
  formula_id text primary key,
  name text not null,
  target_cp_pct numeric(6,2),
  calculated_cp_pct_dm numeric(6,2),
  tdn_pct_dm numeric(6,2),
  dm_pct numeric(6,2),
  cost_per_kg numeric(12,2),
  ingredients jsonb,
  target_group text,
  status text,
  note text
);
comment on table cattle.tmr_formulas is 'สูตรอาหาร TMR';

create table cattle.feed_qc (
  qc_id text primary key,
  test_date date,
  ingredient text,
  lot_supplier text,
  target_group text,
  moisture_pct numeric(6,2),
  aflatoxin_ppb numeric(10,2),
  zearalenone_ppb numeric(10,2),
  test_method text,
  result text,
  result_reason text,
  tested_by text,
  note text
);
comment on table cattle.feed_qc is 'QC วัตถุดิบ';

create table cattle.mou_purchases (
  mou_id text primary key,
  purchase_date date,
  farmer_id text references cattle.farmers (farmer_id),
  farmer_name text,
  cattle_id text references cattle.cattle (cattle_id),
  mou_breed text,
  calf_grade text,
  weaning_weight_kg numeric(8,2),
  base_price numeric(14,2),
  excess_weight_kg numeric(8,2),
  excess_rate_per_kg numeric(12,2),
  total_price numeric(14,2),
  status text,
  note text
);
comment on table cattle.mou_purchases is 'MOU รับซื้อลูกโค';
create index on cattle.mou_purchases (farmer_id);
create index on cattle.mou_purchases (cattle_id);

create table cattle.point_transactions (
  txn_id text primary key,
  txn_date date,
  farmer_id text references cattle.farmers (farmer_id),
  farmer_name text,
  txn_type text,
  item text,
  quantity numeric(12,2),
  unit text,
  points_per_unit numeric(12,2),
  points numeric(12,2),
  balance numeric(12,2),
  note text
);
comment on table cattle.point_transactions is 'แต้มสะสมหมุนเวียน';
create index on cattle.point_transactions (farmer_id);

create table cattle.notification_logs (
  id bigint generated always as identity primary key,
  sent_at timestamptz,
  role text,
  recipient text,
  item_count integer,
  message text,
  result text
);
comment on table cattle.notification_logs is 'บันทึกการแจ้งเตือน';
create index on cattle.notification_logs (sent_at);

create table cattle.activity_logs (
  log_id text primary key,
  logged_at timestamptz,
  user_email text,
  action_type text,
  menu_name text,
  related_id text,
  old_value text,
  new_value text,
  detail text
);
comment on table cattle.activity_logs is 'บันทึกการเข้าใช้งาน';
create index on cattle.activity_logs (logged_at);

create function cattle.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke execute on function cattle.set_updated_at() from public;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'cattle' loop
    if t not in ('app_users','notification_logs','activity_logs') then
      execute format('alter table cattle.%I
        add column recorded_by text,
        add column recorded_at timestamptz,
        add column source_row jsonb,
        add column created_at timestamptz not null default now(),
        add column updated_at timestamptz not null default now()', t);
      execute format('comment on column cattle.%I.source_row is %L', t, 'ค่าเดิมทั้งแถวจาก Google Sheet ตอนนำเข้า ใช้ตรวจสอบย้อนหลัง');
    end if;
    if t not in ('notification_logs','activity_logs') then
      execute format('create trigger set_updated_at before update on cattle.%I for each row execute function cattle.set_updated_at()', t);
    end if;
    execute format('alter table cattle.%I enable row level security', t);
  end loop;
end $$;

revoke all on schema cattle from public;
revoke all on all tables in schema cattle from public, anon, authenticated;
grant usage on schema cattle to service_role;
grant select, insert, update, delete on all tables in schema cattle to service_role;
grant usage on all sequences in schema cattle to service_role;
