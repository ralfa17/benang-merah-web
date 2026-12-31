-- ============================================================================
-- BENANG MERAH - MIGRASI FASE 1:
--   A. Folder HPP per pasien (public.hpp_documents + bucket PRIVATE hpp-documents)
--   B. Data intake pasien (public.patient_intake - terpisah dari appointments)
--   C. Blok layanan Direct Terapis (public.therapy_blocks + kolom nullable di appointments)
--
-- PENTING:
--   - File ini untuk ditinjau terlebih dahulu. JANGAN dijalankan sebelum backup.
--   - TIDAK mengubah data lama dan TIDAK mengubah policy RLS tabel lama
--     (profiles, appointments, admin_shift_reports).
--   - Aman dijalankan ulang (idempotent).
--   - Rollback tersedia di: 20261230_01_intake_hpp_blocks_rollback.sql
--
-- MATRIKS HAK AKSES (RLS & STORAGE):
--   Tabel / Bucket                  | Terapis | Psikolog       | Admin / Master
--   --------------------------------|---------|----------------|---------------
--   public.patient_intake           | DITOLAK | SELECT, INSERT | FULL CRUD
--   public.hpp_documents            | DITOLAK | SELECT, INSERT | FULL CRUD
--   storage bucket hpp-documents    | DITOLAK | SELECT, INSERT | FULL CRUD
--   public.therapy_blocks           | FULL*   | FULL*          | FULL*
--   (*mengikuti hak akses existing tabel public.appointments)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) TRIGGER HELPER updated_at
-- ----------------------------------------------------------------------------
create or replace function public.bm_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1) FITUR B: TABEL public.patient_intake (TERPISAH DARI appointments)
--    Menyimpan sumber info ("tahu dari mana") & status pasien lama.
--    Menggunakan patient_key = hasil normalisasi nama pasien (lowercase, trim, spasi tunggal)
--    plus kolom patient_id uuid nullable untuk kesiapan migrasi 3NF di masa depan.
-- ----------------------------------------------------------------------------
create table if not exists public.patient_intake (
  patient_key text primary key,
  patient_id uuid null,
  patient_name text not null,
  source_channel text null check (
    source_channel is null or source_channel in (
      'instagram',
      'tiktok',
      'teman_keluarga',
      'rujukan',
      'google',
      'lainnya'
    )
  ),
  source_other text null,
  is_returning_patient boolean null,
  previous_psychologist text null,
  updated_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_patient_intake_updated_at on public.patient_intake;
create trigger trg_patient_intake_updated_at
before update on public.patient_intake
for each row execute function public.bm_set_updated_at();

alter table public.patient_intake enable row level security;

-- Revoke default anon access (defense in depth)
revoke all on table public.patient_intake from anon;

-- SELECT: hanya admin, master, it_admin, psikolog (terapis DITOLAK)
drop policy if exists "patient_intake_select_authorized" on public.patient_intake;
create policy "patient_intake_select_authorized"
on public.patient_intake
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- INSERT: hanya admin, master, it_admin, psikolog (terapis DITOLAK)
drop policy if exists "patient_intake_insert_authorized" on public.patient_intake;
create policy "patient_intake_insert_authorized"
on public.patient_intake
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- UPDATE: khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "patient_intake_update_admin_master" on public.patient_intake;
create policy "patient_intake_update_admin_master"
on public.patient_intake
for update
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

-- DELETE: khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "patient_intake_delete_admin_master" on public.patient_intake;
create policy "patient_intake_delete_admin_master"
on public.patient_intake
for delete
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

-- ----------------------------------------------------------------------------
-- 2) FITUR A: TABEL public.hpp_documents (METADATA DOKUMEN HPP)
--    HPP = Hasil Pemeriksaan Psikologi.
--    File fisik disimpan di bucket PRIVATE 'hpp-documents' dengan path berbasis UUID
--    (BUKAN nama pasien) dan maksimal ukuran 10 MB (10485760 bytes).
-- ----------------------------------------------------------------------------
create table if not exists public.hpp_documents (
  id uuid primary key default gen_random_uuid(),
  patient_key text not null,
  patient_id uuid null,
  patient_name text null,
  storage_path text not null unique check (
    storage_path ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|jpg|jpeg|png)$'
  ),
  original_filename text not null,
  mime_type text not null check (
    mime_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/jpeg',
      'image/png'
    )
  ),
  file_size bigint not null check (file_size > 0 and file_size <= 10485760),
  uploaded_by uuid null references auth.users(id) on delete set null,
  uploaded_by_name text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_hpp_documents_patient_key_created
  on public.hpp_documents (patient_key, created_at desc);

drop trigger if exists trg_hpp_documents_updated_at on public.hpp_documents;
create trigger trg_hpp_documents_updated_at
before update on public.hpp_documents
for each row execute function public.bm_set_updated_at();

alter table public.hpp_documents enable row level security;

revoke all on table public.hpp_documents from anon;

-- SELECT: admin, master, it_admin, psikolog (terapis DITOLAK)
drop policy if exists "hpp_documents_select_authorized" on public.hpp_documents;
create policy "hpp_documents_select_authorized"
on public.hpp_documents
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- INSERT (Upload): admin, master, it_admin, psikolog (terapis DITOLAK)
drop policy if exists "hpp_documents_insert_authorized" on public.hpp_documents;
create policy "hpp_documents_insert_authorized"
on public.hpp_documents
for insert
to authenticated
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- UPDATE (Edit metadata): khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "hpp_documents_update_admin_master" on public.hpp_documents;
create policy "hpp_documents_update_admin_master"
on public.hpp_documents
for update
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

-- DELETE (Hapus): khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "hpp_documents_delete_admin_master" on public.hpp_documents;
create policy "hpp_documents_delete_admin_master"
on public.hpp_documents
for delete
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

-- ----------------------------------------------------------------------------
-- 3) FITUR C: TABEL public.therapy_blocks & KOLOM NULLABLE DI public.appointments
--    Melacak riwayat blok paket layanan Direct Terapis (Blok 1, Blok 2, dst.)
--    pada pasien yang sama tanpa membuat pasien duplikat.
-- ----------------------------------------------------------------------------
create table if not exists public.therapy_blocks (
  id uuid primary key default gen_random_uuid(),
  patient_key text not null,
  patient_id uuid null,
  patient_name text not null,
  service_type text not null,
  block_number integer not null check (block_number >= 1),
  target_sessions integer not null default 8 check (target_sessions >= 1 and target_sessions <= 100),
  assigned_terapis text null,
  payment_scheme text not null default 'start' check (payment_scheme in ('start', 'end')),
  block_price numeric(12,2) not null default 0 check (block_price >= 0),
  admin_fee numeric(12,2) not null default 0 check (admin_fee >= 0),
  status text not null default 'active' check (status in ('active', 'completed')),
  started_at date not null default current_date,
  completed_at date null,
  notes text null,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (patient_key, block_number)
);

create index if not exists idx_therapy_blocks_patient_key
  on public.therapy_blocks (patient_key, block_number);

drop trigger if exists trg_therapy_blocks_updated_at on public.therapy_blocks;
create trigger trg_therapy_blocks_updated_at
before update on public.therapy_blocks
for each row execute function public.bm_set_updated_at();

alter table public.therapy_blocks enable row level security;

revoke all on table public.therapy_blocks from anon;

-- RLS mengikuti policy existing tabel public.appointments (semua tim internal)
drop policy if exists "therapy_blocks_team_all" on public.therapy_blocks;
create policy "therapy_blocks_team_all"
on public.therapy_blocks
for all
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog', 'terapis')
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog', 'terapis')
  )
);

-- Tambahkan 3 kolom NULLABLE pada public.appointments (TIDAK mengubah data/policy lama)
alter table public.appointments
  add column if not exists block_id uuid null references public.therapy_blocks(id) on delete set null,
  add column if not exists block_number integer null check (block_number is null or block_number >= 1),
  add column if not exists session_in_block integer null check (session_in_block is null or session_in_block >= 1);

create index if not exists idx_appointments_block_id
  on public.appointments (block_id)
  where block_id is not null;

-- ----------------------------------------------------------------------------
-- 4) SUPABASE STORAGE: BUCKET PRIVATE 'hpp-documents' & POLICY storage.objects
--    - public = false (akses wajib lewat signed URL berumur pendek)
--    - file_size_limit = 10485760 (10 MB)
--    - allowed_mime_types: PDF, DOCX, JPG, PNG
--    - Path wajib UUID: <uuid>/<uuid>.<ext> (tanpa nama pasien)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'hpp-documents',
  'hpp-documents',
  false,
  10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Policy SELECT (lihat / buat signed URL): admin, master, it_admin, psikolog (terapis DITOLAK)
drop policy if exists "hpp_storage_select_authorized" on storage.objects;
create policy "hpp_storage_select_authorized"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'hpp-documents'
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- Policy INSERT (upload): admin, master, it_admin, psikolog (terapis DITOLAK)
-- Sekaligus memvalidasi pola path UUID & ekstensi yang diizinkan (pdf, docx, jpg, jpeg, png).
drop policy if exists "hpp_storage_insert_authorized" on storage.objects;
create policy "hpp_storage_insert_authorized"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'hpp-documents'
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|jpg|jpeg|png)$'
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin', 'psikolog')
  )
);

-- Policy UPDATE (ganti/timpa file): khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "hpp_storage_update_admin_master" on storage.objects;
create policy "hpp_storage_update_admin_master"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'hpp-documents'
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
)
with check (
  bucket_id = 'hpp-documents'
  and name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|jpg|jpeg|png)$'
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

-- Policy DELETE (hapus file): khusus admin, master, it_admin (psikolog & terapis DITOLAK)
drop policy if exists "hpp_storage_delete_admin_master" on storage.objects;
create policy "hpp_storage_delete_admin_master"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'hpp-documents'
  and exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(trim(coalesce(p.role, ''))) in ('admin', 'master', 'it_admin')
  )
);

commit;
