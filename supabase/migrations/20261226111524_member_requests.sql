-- เรื่องที่สมาชิกแจ้งเจ้าหน้าที่ (แจ้งสัด/ขอผสมเทียม, แจ้งคลอด, แจ้งโคป่วย)
-- เป็นเพียงคำแจ้ง ไม่แก้ทะเบียนโค เจ้าหน้าที่ตรวจแล้วบันทึกเข้าระบบเอง
create table cattle.member_requests (
  request_id bigint generated always as identity primary key,
  client_uid uuid not null unique,
  kind text not null check (kind in ('ai', 'birth', 'health')),
  requester_email text not null,
  requester_name text,
  farm_name text,
  cattle_id text references cattle.cattle (cattle_id),
  cow_label text not null check (length(cow_label) between 1 and 60),
  event_date date not null,
  event_time time,
  calf_sex text check (calf_sex in ('เพศผู้', 'เพศเมีย')),
  calf_condition text check (length(calf_condition) <= 60),
  symptoms text check (length(symptoms) <= 1000),
  is_urgent boolean not null default false,
  phone text check (length(phone) <= 30),
  note text check (length(note) <= 1000),
  status text not null default 'new' check (status in ('new', 'accepted', 'done')),
  staff_reply text check (length(staff_reply) <= 1000),
  handled_by text,
  accepted_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table cattle.member_requests is 'เรื่องแจ้งจากสมาชิก';
comment on column cattle.member_requests.client_uid is 'กันบันทึกซ้ำเมื่อกดส่งซ้ำ';
comment on column cattle.member_requests.cow_label is 'เบอร์หู/ชื่อโคตามที่สมาชิกแจ้ง (โคอาจยังไม่อยู่ในทะเบียน)';
create index on cattle.member_requests (requester_email, created_at desc);
create index on cattle.member_requests (status, created_at desc);
create index on cattle.member_requests (cattle_id);
create trigger set_updated_at before update on cattle.member_requests for each row execute function cattle.set_updated_at();

alter table cattle.member_requests enable row level security;
create policy cattle_app_all on cattle.member_requests for all to cattle_app using (true) with check (true);
revoke all on cattle.member_requests from public, anon, authenticated;
grant select, insert, update, delete on cattle.member_requests to service_role;
grant select, insert, update on cattle.member_requests to cattle_app;
