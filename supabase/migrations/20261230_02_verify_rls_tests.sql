-- ============================================================================
-- BENANG MERAH - QUERY UJI VERIFIKASI RLS & STORAGE FASE 1
-- Menggunakan DATA PALSU ('pasien uji dummy').
-- Bagian simulasi dibungkus BEGIN ... ROLLBACK sehingga TIDAK meninggalkan
-- data uji di database.
--
-- Cara pakai di Supabase SQL Editor:
--   1. Jalankan Bagian A (read-only) untuk memastikan tabel, kolom, bucket,
--      dan policy sudah terpasang.
--   2. Ganti placeholder UUID di Bagian B dengan UUID akun asli dari:
--        select id, full_name, role from public.profiles order by role;
--      lalu jalankan per blok role untuk memverifikasi hasil sesuai matriks:
--        - terapis  : DITOLAK di patient_intake, hpp_documents, & storage hpp-documents;
--                     DIIZINKAN di therapy_blocks.
--        - psikolog : DIIZINKAN SELECT & INSERT di patient_intake, hpp_documents, storage;
--                     DITOLAK UPDATE & DELETE.
--        - admin    : FULL CRUD.
--        - master   : FULL CRUD.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- BAGIAN A: AUDIT KONFIGURASI (READ-ONLY)
-- ----------------------------------------------------------------------------
-- A1. Cek status RLS tabel baru
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('patient_intake', 'hpp_documents', 'therapy_blocks')
order by tablename;

-- A2. Cek bucket hpp-documents harus PRIVATE (public = false) & limit 10 MB
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'hpp-documents';

-- A3. Cek daftar policy RLS pada 3 tabel baru + storage.objects
select schemaname, tablename, policyname, cmd, roles
from pg_policies
where (schemaname = 'public' and tablename in ('patient_intake', 'hpp_documents', 'therapy_blocks'))
   or (schemaname = 'storage' and tablename = 'objects' and policyname like 'hpp_storage_%')
order by schemaname, tablename, policyname;

-- A4. Cek kolom nullable baru di public.appointments
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'appointments'
  and column_name in ('block_id', 'block_number', 'session_in_block')
order by column_name;

-- ----------------------------------------------------------------------------
-- BAGIAN B: UJI SIMULASI PER ROLE (OTOMATIS ROLLBACK)
-- Ganti UUID contoh di bawah sebelum menjalankan!
-- ----------------------------------------------------------------------------

-- [1] SIMULASI SEED DATA DUMMY SEBAGAI ADMIN/MASTER (digunakan di tes berikut)
--     Catat bahwa seluruh transaksi ditutup dengan ROLLBACK.
begin;
  -- Pastikan admin & master memiliki akses penuh
  -- GANTI UUID di bawah dengan UUID akun ADMIN/MASTER:
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';

  -- Uji INSERT patient_intake (HARUS SUKSES)
  insert into public.patient_intake (patient_key, patient_name, source_channel, is_returning_patient)
  values ('pasien uji dummy', 'Pasien Uji Dummy', 'instagram', false);

  -- Uji UPDATE patient_intake (HARUS SUKSES)
  update public.patient_intake
  set source_channel = 'tiktok'
  where patient_key = 'pasien uji dummy';

  -- Uji INSERT hpp_documents (HARUS SUKSES)
  insert into public.hpp_documents (
    patient_key, patient_name, storage_path, original_filename, mime_type, file_size
  ) values (
    'pasien uji dummy',
    'Pasien Uji Dummy',
    '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.pdf',
    'laporan-dummy.pdf',
    'application/pdf',
    12345
  );

  -- Uji INSERT therapy_blocks (HARUS SUKSES)
  insert into public.therapy_blocks (
    patient_key, patient_name, service_type, block_number, target_sessions, payment_scheme, block_price, admin_fee
  ) values (
    'pasien uji dummy', 'Pasien Uji Dummy', 'Kelas Anak Usia Dini (Pra-Literasi)', 1, 8, 'start', 500000, 30000
  );

  -- Uji DELETE hpp_documents & patient_intake (HARUS SUKSES)
  delete from public.hpp_documents where patient_key = 'pasien uji dummy';
  delete from public.patient_intake where patient_key = 'pasien uji dummy';
rollback;

-- [2] UJI ROLE TERAPIS (SEMUA AKSES A & B WAJIB DITOLAK / 0 BARIS)
--     GANTI UUID di bawah dengan UUID akun TERAPIS:
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';

  -- SELECT HARUS MENGEMBALIKAN 0 BARIS
  select count(*) as intake_visible_to_terapis from public.patient_intake;
  select count(*) as hpp_visible_to_terapis from public.hpp_documents;
  select count(*) as hpp_files_visible_to_terapis from storage.objects where bucket_id = 'hpp-documents';

  -- INSERT therapy_blocks HARUS SUKSES
  insert into public.therapy_blocks (
    patient_key, patient_name, service_type, block_number, target_sessions
  ) values (
    'pasien uji dummy', 'Pasien Uji Dummy', 'Terapi Anak Spesial', 1, 8
  );

  -- Jalankan query berikut satu per satu (masing-masing WAJIB GAGAL "row-level security policy"):
  -- insert into public.patient_intake (patient_key, patient_name, source_channel) values ('uji-terapis', 'Uji', 'google');
  -- insert into public.hpp_documents (patient_key, storage_path, original_filename, mime_type, file_size)
  --   values ('uji-terapis', '11111111-1111-1111-1111-111111111111/33333333-3333-3333-3333-333333333333.pdf', 'x.pdf', 'application/pdf', 100);
rollback;

-- [3] UJI ROLE PSIKOLOG (SELECT & INSERT OK; UPDATE & DELETE WAJIB 0 BARIS / DITOLAK)
--     GANTI UUID di bawah dengan UUID akun PSIKOLOG:
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';

  -- INSERT HARUS SUKSES
  insert into public.patient_intake (patient_key, patient_name, source_channel)
  values ('pasien uji psikolog', 'Pasien Uji Psikolog', 'rujukan');

  insert into public.hpp_documents (
    patient_key, patient_name, storage_path, original_filename, mime_type, file_size
  ) values (
    'pasien uji psikolog',
    'Pasien Uji Psikolog',
    '11111111-1111-1111-1111-111111111111/44444444-4444-4444-4444-444444444444.pdf',
    'hpp-psikolog-dummy.pdf',
    'application/pdf',
    2048
  );

  -- SELECT HARUS MENGEMBALIKAN DATA (termasuk baris yang baru dimasukkan)
  select count(*) as intake_visible_to_psikolog from public.patient_intake where patient_key = 'pasien uji psikolog';
  select count(*) as hpp_visible_to_psikolog from public.hpp_documents where patient_key = 'pasien uji psikolog';

  -- UPDATE & DELETE HARUS MEMENGARUHI 0 BARIS (karena tidak lolos RLS policy admin/master)
  with upd as (
    update public.hpp_documents set original_filename = 'diubah.pdf'
    where patient_key = 'pasien uji psikolog' returning id
  ) select count(*) as hpp_updated_by_psikolog_must_be_0 from upd;

  with del as (
    delete from public.hpp_documents
    where patient_key = 'pasien uji psikolog' returning id
  ) select count(*) as hpp_deleted_by_psikolog_must_be_0 from del;

  with del_i as (
    delete from public.patient_intake
    where patient_key = 'pasien uji psikolog' returning patient_key
  ) select count(*) as intake_deleted_by_psikolog_must_be_0 from del_i;
rollback;

-- [4] UJI VALIDASI PATH STORAGE (WAJIB GAGAL: nama file non-UUID / ekstensi terlarang)
--     Dijalankan sebagai role psikolog/admin/master -> harus gagal CHECK constraint:
-- begin;
--   insert into public.hpp_documents (patient_key, storage_path, original_filename, mime_type, file_size)
--   values ('uji', 'nama-pasien/file.pdf', 'file.pdf', 'application/pdf', 100);
-- rollback;
-- begin;
--   insert into public.hpp_documents (patient_key, storage_path, original_filename, mime_type, file_size)
--   values ('uji', '11111111-1111-1111-1111-111111111111/55555555-5555-5555-5555-555555555555.exe', 'x.exe', 'application/pdf', 100);
-- rollback;
