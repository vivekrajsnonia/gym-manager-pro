-- Razorpay payment persistence and access policies.
-- Run this migration in the Supabase SQL Editor if migrations are not deployed through CLI.

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms(id) on delete cascade,
  member_id uuid references public.members(id) on delete set null,
  application_id uuid references public.admission_applications(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'INR',
  payment_for text not null default 'membership'
    check (payment_for in ('admission','membership','personal_training','other')),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','refunded')),
  gateway text,
  gateway_order_id text,
  gateway_payment_id text,
  receipt_number text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.payments
  add column if not exists member_id uuid references public.members(id) on delete set null,
  add column if not exists application_id uuid references public.admission_applications(id) on delete set null,
  add column if not exists currency text not null default 'INR',
  add column if not exists payment_for text not null default 'membership',
  add column if not exists status text not null default 'pending',
  add column if not exists gateway text,
  add column if not exists gateway_order_id text,
  add column if not exists gateway_payment_id text,
  add column if not exists receipt_number text,
  add column if not exists paid_at timestamptz,
  add column if not exists created_at timestamptz not null default now();

create unique index if not exists payments_gateway_order_id_uidx
  on public.payments(gateway_order_id) where gateway_order_id is not null;
create unique index if not exists payments_gateway_payment_id_uidx
  on public.payments(gateway_payment_id) where gateway_payment_id is not null;
create unique index if not exists payments_receipt_number_uidx
  on public.payments(receipt_number) where receipt_number is not null;
create index if not exists payments_gym_created_idx
  on public.payments(gym_id, created_at desc);

alter table public.payments enable row level security;

drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
for select to authenticated
using (
  public.has_gym_access(gym_id)
  or exists (
    select 1 from public.members m
    where m.id = member_id and m.user_id = (select auth.uid())
  )
);

-- Deliberately no client INSERT/UPDATE policy: trusted Edge Functions use
-- the service-role key after authenticating the user and verifying Razorpay.
revoke insert, update, delete on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
