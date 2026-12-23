-- 0. Tabel pemetaan sementara biar relasi ID lama <-> baru gampang dilacak & di-audit
CREATE TABLE IF NOT EXISTS staging_3nf.migration_id_map (
  entity_type text NOT NULL,
  old_key text NOT NULL,
  new_id uuid NOT NULL,
  PRIMARY KEY (entity_type, old_key)
);

-- 1. Pindahkan profiles (10 baris) dari public.profiles -> staging_3nf.profiles
INSERT INTO staging_3nf.profiles (id, full_name, role, created_at)
SELECT
  p.id,
  COALESCE(NULLIF(TRIM(p.full_name), ''), 'Unnamed Staff'),
  COALESCE(p.role, 'admin'),
  p.created_at
FROM public.profiles p
ON CONFLICT (id) DO NOTHING;

-- 2. Seed layanan dasar ke staging_3nf.services (bisa disesuaikan dengan tarif aktual)
INSERT INTO staging_3nf.services (code, name, category, session_count, default_price, default_admin_fee)
VALUES
  ('KONSELING_STD', 'Konseling Umum', 'konseling', 1, 0, 30000),
  ('TERAPI_STD', 'Sesi Terapi', 'terapi', 1, 0, 30000)
ON CONFLICT (code) DO NOTHING;

-- 3. Ekstrak pasien unik dari appointments (hindari duplikat nama/patient_id)
WITH raw_patients AS (
  SELECT DISTINCT
    COALESCE(a.patient_id::text, LOWER(TRIM(a.patient_name))) AS old_key,
    a.patient_id AS auth_user_id,
    COALESCE(NULLIF(TRIM(a.patient_name), ''), 'Pasien Tanpa Nama') AS full_name,
    MIN(a.created_at) AS first_seen
  FROM public.appointments a
  WHERE a.patient_id IS NOT NULL OR NULLIF(TRIM(a.patient_name), '') IS NOT NULL
  GROUP BY 1, 2, 3
),
inserted_patients AS (
  INSERT INTO staging_3nf.patients (auth_user_id, full_name, created_at)
  SELECT
    -- Kalau patient_id lama ternyata bukan auth.users valid, set NULL dulu saat staging
    NULL::uuid,
    rp.full_name,
    rp.first_seen
  FROM raw_patients rp
  RETURNING id, full_name, created_at
)
-- Catatan: untuk mapping pasti 1-by-1, lebih aman isi migration_id_map via blok DO $$ / CTE ber-ID
SELECT 1;

-- 4. Pindahkan appointments (352 baris) ke staging_3nf.appointments
--    Catatan: jalankan setelah mapping pasien & staf terverifikasi (lihat query audit di bawah)
-- =========================================================
-- 1. BACKFILL PASIEN UNIK + CATAT ID MAPPING
-- =========================================================
DO $$
DECLARE
  rec RECORD;
  v_new_patient_id uuid;
BEGIN
  FOR rec IN
    SELECT
      COALESCE(a.patient_id::text, 'name:' || LOWER(TRIM(a.patient_name))) AS old_key,
      COALESCE(NULLIF(TRIM(a.patient_name), ''), 'Pasien Tanpa Nama') AS full_name,
      MIN(a.created_at) AS first_seen
    FROM public.appointments a
    WHERE a.patient_id IS NOT NULL OR NULLIF(TRIM(a.patient_name), '') IS NOT NULL
    GROUP BY 1, 2
  LOOP
    SELECT new_id INTO v_new_patient_id
    FROM staging_3nf.migration_id_map
    WHERE entity_type = 'patient' AND old_key = rec.old_key;

    IF v_new_patient_id IS NULL THEN
      INSERT INTO staging_3nf.patients (auth_user_id, full_name, created_at)
      VALUES (NULL, rec.full_name, rec.first_seen)
      RETURNING id INTO v_new_patient_id;

      INSERT INTO staging_3nf.migration_id_map (entity_type, old_key, new_id)
      VALUES ('patient', rec.old_key, v_new_patient_id)
      ON CONFLICT (entity_type, old_key) DO NOTHING;
    END IF;
  END LOOP;
END $$;

-- =========================================================
-- 2. BACKFILL APPOINTMENTS (352 baris)
-- =========================================================
INSERT INTO staging_3nf.appointments (
  id,
  patient_id,
  service_id,
  psychologist_id,
  therapist_id,
  booking_date,
  booking_time,
  visit_number,
  status,
  notes,
  created_at
)
SELECT
  a.id,
  m_pat.new_id AS patient_id,
  COALESCE(
    svc_match.id,
    (SELECT id FROM staging_3nf.services WHERE code = 'KONSELING_STD' LIMIT 1)
  ) AS service_id,
  -- Cocokkan nama dokter/psikolog ke profiles jika ada, kalau tidak NULL dulu (aman di-audit)
  p_psy.id AS psychologist_id,
  p_ter.id AS therapist_id,
  a.booking_date,
  a.booking_time,
  GREATEST(COALESCE(a.visit_number, 1), 1) AS visit_number,
  COALESCE(NULLIF(TRIM(a.status), ''), 'pending') AS status,
  a.notes,
  a.created_at
FROM public.appointments a
JOIN staging_3nf.migration_id_map m_pat
  ON m_pat.entity_type = 'patient'
 AND m_pat.old_key = COALESCE(a.patient_id::text, 'name:' || LOWER(TRIM(a.patient_name)))
LEFT JOIN LATERAL (
  SELECT s.id
  FROM staging_3nf.services s
  WHERE LOWER(TRIM(a.category)) = LOWER(s.category)
     OR LOWER(TRIM(COALESCE(a.service_type, ''))) LIKE '%' || LOWER(s.name) || '%'
  LIMIT 1
) svc_match ON true
LEFT JOIN LATERAL (
  SELECT p.id
  FROM staging_3nf.profiles p
  WHERE LOWER(TRIM(p.full_name)) = LOWER(TRIM(a.doctor_name))
  LIMIT 1
) p_psy ON true
LEFT JOIN LATERAL (
  SELECT p.id
  FROM staging_3nf.profiles p
  WHERE a.assigned_terapis IS NOT NULL
    AND LOWER(TRIM(p.full_name)) = LOWER(TRIM(a.assigned_terapis))
  LIMIT 1
) p_ter ON true
ON CONFLICT (id) DO NOTHING;

-- =========================================================
-- 3. BACKFILL PAYMENTS (pisah tarif layanan & admin_fee)
-- =========================================================
INSERT INTO staging_3nf.payments (
  appointment_id,
  service_price,
  admin_fee,
  overtime_minutes,
  overtime_fee,
  payment_status,
  payment_method,
  paid_at,
  created_at
)
SELECT
  a.id AS appointment_id,
  GREATEST(COALESCE(a.price, 0), 0) AS service_price,
  GREATEST(COALESCE(a.admin_fee, 30000), 0) AS admin_fee,
  0 AS overtime_minutes,
  0 AS overtime_fee,
  CASE
    WHEN LOWER(COALESCE(a.status, '')) IN ('completed', 'done', 'selesai', 'paid') THEN 'paid'
    WHEN LOWER(COALESCE(a.status, '')) IN ('cancelled', 'canceled', 'batal') THEN 'cancelled'
    ELSE 'pending'
  END AS payment_status,
  NULL AS payment_method,
  NULL AS paid_at,
  a.created_at
FROM public.appointments a
JOIN staging_3nf.appointments sa ON sa.id = a.id
WHERE NOT EXISTS (
  SELECT 1 FROM staging_3nf.payments pay WHERE pay.appointment_id = a.id
);

-- =========================================================
-- 4. BACKFILL ADMIN SHIFT REPORTS (65 baris)
-- =========================================================
INSERT INTO staging_3nf.admin_shift_reports (
  id,
  admin_id,
  shift_date,
  shift_label,
  check_in_time,
  check_out_time,
  operational_summary,
  payment_summary,
  total_patients,
  total_transactions,
  created_at
)
SELECT
  r.id,
  COALESCE(
    p_adm.id,
    (SELECT id FROM staging_3nf.profiles WHERE role IN ('admin', 'master', 'it_admin') LIMIT 1)
  ) AS admin_id,
  r.shift_date,
  r.shift_label,
  r.check_in_time,
  r.check_out_time,
  r.operational_summary,
  COALESCE(r.payment_summary, '{}'::jsonb),
  GREATEST(COALESCE(r.total_patients, 0), 0),
  GREATEST(COALESCE(r.total_transactions, 0), 0),
  COALESCE(r.created_at, now())
FROM public.admin_shift_reports r
LEFT JOIN LATERAL (
  SELECT p.id
  FROM staging_3nf.profiles p
  WHERE LOWER(TRIM(p.full_name)) = LOWER(TRIM(r.admin_name))
  LIMIT 1
) p_adm ON true
WHERE COALESCE(
  p_adm.id,
  (SELECT id FROM staging_3nf.profiles WHERE role IN ('admin', 'master', 'it_admin') LIMIT 1)
) IS NOT NULL
ON CONFLICT (id) DO NOTHING;
