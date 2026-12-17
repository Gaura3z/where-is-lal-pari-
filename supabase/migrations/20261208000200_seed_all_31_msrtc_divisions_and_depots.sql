-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Seed All 31 Official MSRTC Divisions & 260 Depots across
--            Maharashtra's 6 Administrative Regions
--
-- Safety & Idempotency:
--   - Matches existing divisions by code, current name, or legacy name
--     (e.g. Aurangabad -> Chhatrapati Sambhajinagar, Ahmednagar -> Ahilyanagar,
--     Osmanabad -> Dharashiv) so zero duplicates are created.
--   - Matches existing depots by code OR normalized (division_id, depot base name)
--     so existing depots (CIDCO Depot, Vaijapur Depot, Swargate Depot, etc.)
--     are preserved untouched.
--   - Uses INSERT ... ON CONFLICT DO NOTHING exclusively.
--   - Does NOT create tables or modify any RLS policy.
-- =============================================================================

-- 1. Insert any missing divisions among the 31 official MSRTC divisions
WITH division_seed(code, name, region, legacy_names) AS (
  VALUES
    -- Mumbai Region (6 Divisions)
    ('DIV-MUM', 'Mumbai Division', 'Mumbai Region', ARRAY[]::text[]),
    ('DIV-THN', 'Thane Division', 'Mumbai Region', ARRAY[]::text[]),
    ('DIV-PLG', 'Palghar Division', 'Mumbai Region', ARRAY[]::text[]),
    ('DIV-RGD', 'Raigad Division', 'Mumbai Region', ARRAY[]::text[]),
    ('DIV-RTG', 'Ratnagiri Division', 'Mumbai Region', ARRAY[]::text[]),
    ('DIV-SND', 'Sindhudurg Division', 'Mumbai Region', ARRAY[]::text[]),
    -- Pune Region (5 Divisions)
    ('DIV-PUN', 'Pune Division', 'Pune Region', ARRAY[]::text[]),
    ('DIV-STR', 'Satara Division', 'Pune Region', ARRAY[]::text[]),
    ('DIV-SGL', 'Sangli Division', 'Pune Region', ARRAY[]::text[]),
    ('DIV-KOP', 'Kolhapur Division', 'Pune Region', ARRAY[]::text[]),
    ('DIV-SUR', 'Solapur Division', 'Pune Region', ARRAY[]::text[]),
    -- Nashik Region (4 Divisions)
    ('DIV-NSK', 'Nashik Division', 'Nashik Region', ARRAY[]::text[]),
    ('DIV-DHL', 'Dhule Division', 'Nashik Region', ARRAY[]::text[]),
    ('DIV-JLG', 'Jalgaon Division', 'Nashik Region', ARRAY[]::text[]),
    ('DIV-AHN', 'Ahilyanagar Division', 'Nashik Region', ARRAY['ahmednagar division', 'ahmednagar']),
    -- Chhatrapati Sambhajinagar Region (7 Divisions)
    ('DIV-CSN', 'Chhatrapati Sambhajinagar Division', 'Chhatrapati Sambhajinagar Region', ARRAY['aurangabad division', 'aurangabad']),
    ('DIV-JLN', 'Jalna Division', 'Chhatrapati Sambhajinagar Region', ARRAY[]::text[]),
    ('DIV-BED', 'Beed Division', 'Chhatrapati Sambhajinagar Region', ARRAY[]::text[]),
    ('DIV-OSB', 'Dharashiv Division', 'Chhatrapati Sambhajinagar Region', ARRAY['osmanabad division', 'osmanabad']),
    ('DIV-LTR', 'Latur Division', 'Chhatrapati Sambhajinagar Region', ARRAY[]::text[]),
    ('DIV-NED', 'Nanded Division', 'Chhatrapati Sambhajinagar Region', ARRAY[]::text[]),
    ('DIV-PBN', 'Parbhani Division', 'Chhatrapati Sambhajinagar Region', ARRAY[]::text[]),
    -- Amravati Region (4 Divisions)
    ('DIV-AMR', 'Amravati Division', 'Amravati Region', ARRAY[]::text[]),
    ('DIV-AKL', 'Akola Division', 'Amravati Region', ARRAY[]::text[]),
    ('DIV-BLD', 'Buldhana Division', 'Amravati Region', ARRAY[]::text[]),
    ('DIV-YVT', 'Yavatmal Division', 'Amravati Region', ARRAY[]::text[]),
    -- Nagpur Region (5 Divisions)
    ('DIV-NGP', 'Nagpur Division', 'Nagpur Region', ARRAY[]::text[]),
    ('DIV-WRD', 'Wardha Division', 'Nagpur Region', ARRAY[]::text[]),
    ('DIV-BHD', 'Bhandara Division', 'Nagpur Region', ARRAY[]::text[]),
    ('DIV-CHD', 'Chandrapur Division', 'Nagpur Region', ARRAY[]::text[]),
    ('DIV-GDC', 'Gadchiroli Division', 'Nagpur Region', ARRAY[]::text[])
)
INSERT INTO public.divisions (code, name, region, status)
SELECT s.code, s.name, s.region, 'active'
FROM division_seed s
WHERE NOT EXISTS (
  SELECT 1
  FROM public.divisions d
  WHERE upper(d.code) = upper(s.code)
     OR lower(trim(d.name)) = lower(trim(s.name))
     OR lower(trim(d.name)) = ANY (s.legacy_names)
)
ON CONFLICT DO NOTHING;

-- 2. Insert all official depots across the 31 MSRTC divisions (idempotent)
WITH division_meta(div_code, div_name, legacy_names) AS (
  VALUES
    ('DIV-MUM', 'Mumbai Division', ARRAY[]::text[]),
    ('DIV-THN', 'Thane Division', ARRAY[]::text[]),
    ('DIV-PLG', 'Palghar Division', ARRAY[]::text[]),
    ('DIV-RGD', 'Raigad Division', ARRAY[]::text[]),
    ('DIV-RTG', 'Ratnagiri Division', ARRAY[]::text[]),
    ('DIV-SND', 'Sindhudurg Division', ARRAY[]::text[]),
    ('DIV-PUN', 'Pune Division', ARRAY[]::text[]),
    ('DIV-STR', 'Satara Division', ARRAY[]::text[]),
    ('DIV-SGL', 'Sangli Division', ARRAY[]::text[]),
    ('DIV-KOP', 'Kolhapur Division', ARRAY[]::text[]),
    ('DIV-SUR', 'Solapur Division', ARRAY[]::text[]),
    ('DIV-NSK', 'Nashik Division', ARRAY[]::text[]),
    ('DIV-DHL', 'Dhule Division', ARRAY[]::text[]),
    ('DIV-JLG', 'Jalgaon Division', ARRAY[]::text[]),
    ('DIV-AHN', 'Ahilyanagar Division', ARRAY['ahmednagar division', 'ahmednagar']),
    ('DIV-CSN', 'Chhatrapati Sambhajinagar Division', ARRAY['aurangabad division', 'aurangabad']),
    ('DIV-JLN', 'Jalna Division', ARRAY[]::text[]),
    ('DIV-BED', 'Beed Division', ARRAY[]::text[]),
    ('DIV-OSB', 'Dharashiv Division', ARRAY['osmanabad division', 'osmanabad']),
    ('DIV-LTR', 'Latur Division', ARRAY[]::text[]),
    ('DIV-NED', 'Nanded Division', ARRAY[]::text[]),
    ('DIV-PBN', 'Parbhani Division', ARRAY[]::text[]),
    ('DIV-AMR', 'Amravati Division', ARRAY[]::text[]),
    ('DIV-AKL', 'Akola Division', ARRAY[]::text[]),
    ('DIV-BLD', 'Buldhana Division', ARRAY[]::text[]),
    ('DIV-YVT', 'Yavatmal Division', ARRAY[]::text[]),
    ('DIV-NGP', 'Nagpur Division', ARRAY[]::text[]),
    ('DIV-WRD', 'Wardha Division', ARRAY[]::text[]),
    ('DIV-BHD', 'Bhandara Division', ARRAY[]::text[]),
    ('DIV-CHD', 'Chandrapur Division', ARRAY[]::text[]),
    ('DIV-GDC', 'Gadchiroli Division', ARRAY[]::text[])
),
resolved_divisions AS (
  SELECT DISTINCT ON (m.div_code)
    m.div_code,
    d.id AS division_id
  FROM division_meta m
  JOIN public.divisions d
    ON upper(d.code) = upper(m.div_code)
    OR lower(trim(d.name)) = lower(trim(m.div_name))
    OR lower(trim(d.name)) = ANY (m.legacy_names)
  ORDER BY m.div_code, (upper(d.code) = upper(m.div_code)) DESC
),
depot_seed(div_code, code, name, city, district) AS (
  VALUES
    -- Mumbai Division (5)
    ('DIV-MUM', 'DEP-MUM-MCT', 'Mumbai Central Depot', 'Mumbai', 'Mumbai City'),
    ('DIV-MUM', 'DEP-MUM-PRL', 'Parel Depot', 'Mumbai', 'Mumbai City'),
    ('DIV-MUM', 'DEP-MUM-KRL', 'Kurla Nehru Nagar Depot', 'Mumbai', 'Mumbai Suburban'),
    ('DIV-MUM', 'DEP-MUM-PNV', 'Panvel Depot', 'Panvel', 'Raigad'),
    ('DIV-MUM', 'DEP-MUM-URN', 'Uran Depot', 'Uran', 'Raigad'),
    -- Thane Division (9)
    ('DIV-THN', 'DEP-THN-TH1', 'Thane-1 (Khopat) Depot', 'Thane', 'Thane'),
    ('DIV-THN', 'DEP-THN-TH2', 'Thane-2 (Vandana) Depot', 'Thane', 'Thane'),
    ('DIV-THN', 'DEP-THN-KYN', 'Kalyan Depot', 'Kalyan', 'Thane'),
    ('DIV-THN', 'DEP-THN-VTW', 'Vitthalwadi Depot', 'Ulhasnagar', 'Thane'),
    ('DIV-THN', 'DEP-THN-BWD', 'Bhiwandi Depot', 'Bhiwandi', 'Thane'),
    ('DIV-THN', 'DEP-THN-SHP', 'Shahapur Depot', 'Shahapur', 'Thane'),
    ('DIV-THN', 'DEP-THN-MRB', 'Murbad Depot', 'Murbad', 'Thane'),
    ('DIV-THN', 'DEP-THN-WDA', 'Wada Depot', 'Wada', 'Palghar'),
    ('DIV-THN', 'DEP-THN-BRV', 'Borivali Depot', 'Mumbai', 'Mumbai Suburban'),
    -- Palghar Division (8)
    ('DIV-PLG', 'DEP-PLG-PLG', 'Palghar Depot', 'Palghar', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-VSI', 'Vasai Depot', 'Vasai', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-ARN', 'Arnala Depot', 'Virar', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-DHN', 'Dahanu Depot', 'Dahanu', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-SFL', 'Saphale Depot', 'Saphale', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-JWH', 'Jawhar Depot', 'Jawhar', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-BSR', 'Boisar Depot', 'Boisar', 'Palghar'),
    ('DIV-PLG', 'DEP-PLG-NSP', 'Nalasopara Depot', 'Nalasopara', 'Palghar'),
    -- Raigad Division (8)
    ('DIV-RGD', 'DEP-RGD-ALB', 'Alibag Depot', 'Alibag', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-PEN', 'Pen Depot', 'Pen', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-MHD', 'Mahad Depot', 'Mahad', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-RHA', 'Roha Depot', 'Roha', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-KJT', 'Karjat Depot', 'Karjat', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-MNG', 'Mangaon Depot', 'Mangaon', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-SRW', 'Shrivardhan Depot', 'Shrivardhan', 'Raigad'),
    ('DIV-RGD', 'DEP-RGD-MRD', 'Murud Depot', 'Murud', 'Raigad'),
    -- Ratnagiri Division (9)
    ('DIV-RTG', 'DEP-RTG-RTG', 'Ratnagiri Depot', 'Ratnagiri', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-CHP', 'Chiplun Depot', 'Chiplun', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-DPL', 'Dapoli Depot', 'Dapoli', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-KHD', 'Khed Depot', 'Khed', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-DRK', 'Deorukh Depot', 'Deorukh', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-RJP', 'Rajapur Depot', 'Rajapur', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-GHG', 'Guhagar Depot', 'Guhagar', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-LNJ', 'Lanja Depot', 'Lanja', 'Ratnagiri'),
    ('DIV-RTG', 'DEP-RTG-MND', 'Mandangad Depot', 'Mandangad', 'Ratnagiri'),
    -- Sindhudurg Division (7)
    ('DIV-SND', 'DEP-SND-SWD', 'Sawantwadi Depot', 'Sawantwadi', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-KDL', 'Kudal Depot', 'Kudal', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-VNG', 'Vengurla Depot', 'Vengurla', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-MLV', 'Malvan Depot', 'Malvan', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-KNK', 'Kankavali Depot', 'Kankavali', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-DVG', 'Devgad Depot', 'Devgad', 'Sindhudurg'),
    ('DIV-SND', 'DEP-SND-VJD', 'Vijaydurg Depot', 'Vijaydurg', 'Sindhudurg'),
    -- Pune Division (14)
    ('DIV-PUN', 'DEP-PUN-SWG', 'Swargate Depot', 'Pune', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-SHV', 'Shivajinagar Depot', 'Pune', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-PST', 'Pune Station Depot', 'Pune', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-VLN', 'Vallabh Nagar Depot', 'Pimpri-Chinchwad', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-BMT', 'Baramati Depot', 'Baramati', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-IND', 'Indapur Depot', 'Indapur', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-NGN', 'Narayangaon Depot', 'Narayangaon', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-BHR', 'Bhor Depot', 'Bhor', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-DND', 'Daund Depot', 'Daund', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-RGN', 'Rajgurunagar Depot', 'Rajgurunagar', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-SSW', 'Saswad Depot', 'Saswad', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-SHR', 'Shirur Depot', 'Shirur', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-TLG', 'Talegaon Dabhade Depot', 'Talegaon Dabhade', 'Pune'),
    ('DIV-PUN', 'DEP-PUN-MNC', 'Manchar Depot', 'Manchar', 'Pune'),
    -- Satara Division (11)
    ('DIV-STR', 'DEP-STR-STR', 'Satara Depot', 'Satara', 'Satara'),
    ('DIV-STR', 'DEP-STR-KRD', 'Karad Depot', 'Karad', 'Satara'),
    ('DIV-STR', 'DEP-STR-PLT', 'Phaltan Depot', 'Phaltan', 'Satara'),
    ('DIV-STR', 'DEP-STR-WAI', 'Wai Depot', 'Wai', 'Satara'),
    ('DIV-STR', 'DEP-STR-MHB', 'Mahabaleshwar Depot', 'Mahabaleshwar', 'Satara'),
    ('DIV-STR', 'DEP-STR-KRG', 'Koregaon Depot', 'Koregaon', 'Satara'),
    ('DIV-STR', 'DEP-STR-PTN', 'Patan Depot', 'Patan', 'Satara'),
    ('DIV-STR', 'DEP-STR-MDH', 'Medha Depot', 'Medha', 'Satara'),
    ('DIV-STR', 'DEP-STR-DWD', 'Dahiwadi Depot', 'Dahiwadi', 'Satara'),
    ('DIV-STR', 'DEP-STR-WDJ', 'Waduj Depot', 'Waduj', 'Satara'),
    ('DIV-STR', 'DEP-STR-PRL', 'Pargaon Khandala Depot', 'Khandala', 'Satara'),
    -- Sangli Division (10)
    ('DIV-SGL', 'DEP-SGL-SGL', 'Sangli Depot', 'Sangli', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-MRJ', 'Miraj Depot', 'Miraj', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-ISL', 'Islampur Depot', 'Islampur', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-VIT', 'Vita Depot', 'Vita', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-TSG', 'Tasgaon Depot', 'Tasgaon', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-JAT', 'Jat Depot', 'Jat', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-ATP', 'Atpadi Depot', 'Atpadi', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-KVM', 'Kavathe Mahankal Depot', 'Kavathe Mahankal', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-PLS', 'Palus Depot', 'Palus', 'Sangli'),
    ('DIV-SGL', 'DEP-SGL-SHR', 'Shirala Depot', 'Shirala', 'Sangli'),
    -- Kolhapur Division (12)
    ('DIV-KOP', 'DEP-KOP-KOP', 'Kolhapur Depot', 'Kolhapur', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-ICH', 'Ichalkaranji Depot', 'Ichalkaranji', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-GDH', 'Gadhinglaj Depot', 'Gadhinglaj', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-AJR', 'Ajra Depot', 'Ajra', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-CHG', 'Chandgad Depot', 'Chandgad', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-GRG', 'Gargoti Depot', 'Gargoti', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-KGL', 'Kagal Depot', 'Kagal', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-KRD', 'Kurundwad Depot', 'Kurundwad', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-MLK', 'Malkapur Depot', 'Malkapur', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-RDN', 'Radhanagari Depot', 'Radhanagari', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-SBJ', 'Sambhajinagar (Kolhapur) Depot', 'Kolhapur', 'Kolhapur'),
    ('DIV-KOP', 'DEP-KOP-GRK', 'Gaganbawada Depot', 'Gaganbawada', 'Kolhapur'),
    -- Solapur Division (9)
    ('DIV-SUR', 'DEP-SUR-SUR', 'Solapur Depot', 'Solapur', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-PNP', 'Pandharpur Depot', 'Pandharpur', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-BRS', 'Barshi Depot', 'Barshi', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-AKL', 'Akkalkot Depot', 'Akkalkot', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-AKJ', 'Akluj Depot', 'Akluj', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-KML', 'Karmala Depot', 'Karmala', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-KRD', 'Kurduwadi Depot', 'Kurduwadi', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-MNG', 'Mangalwedha Depot', 'Mangalwedha', 'Solapur'),
    ('DIV-SUR', 'DEP-SUR-SNG', 'Sangola Depot', 'Sangola', 'Solapur'),
    -- Nashik Division (13)
    ('DIV-NSK', 'DEP-NSK-N1', 'Nashik-1 Depot', 'Nashik', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-N2', 'Nashik-2 Depot', 'Nashik', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-MLG', 'Malegaon Depot', 'Malegaon', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-MNW', 'Manmad Depot', 'Manmad', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-SNR', 'Sinnar Depot', 'Sinnar', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-IGP', 'Igatpuri Depot', 'Igatpuri', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-STN', 'Satana Depot', 'Satana', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-KLW', 'Kalwan Depot', 'Kalwan', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-PMP', 'Pimpalgaon Depot', 'Pimpalgaon Baswant', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-LSL', 'Lasalgaon Depot', 'Lasalgaon', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-YVL', 'Yeola Depot', 'Yeola', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-NDG', 'Nandgaon Depot', 'Nandgaon', 'Nashik'),
    ('DIV-NSK', 'DEP-NSK-PTH', 'Peint Depot', 'Peint', 'Nashik'),
    -- Dhule Division (9)
    ('DIV-DHL', 'DEP-DHL-DHL', 'Dhule Depot', 'Dhule', 'Dhule'),
    ('DIV-DHL', 'DEP-DHL-SHP', 'Shirpur Depot', 'Shirpur', 'Dhule'),
    ('DIV-DHL', 'DEP-DHL-SND', 'Sakri Depot', 'Sakri', 'Dhule'),
    ('DIV-DHL', 'DEP-DHL-DDN', 'Dondaicha Depot', 'Dondaicha', 'Dhule'),
    ('DIV-DHL', 'DEP-DHL-NDB', 'Nandurbar Depot', 'Nandurbar', 'Nandurbar'),
    ('DIV-DHL', 'DEP-DHL-SHD', 'Shahada Depot', 'Shahada', 'Nandurbar'),
    ('DIV-DHL', 'DEP-DHL-NVP', 'Navapur Depot', 'Navapur', 'Nandurbar'),
    ('DIV-DHL', 'DEP-DHL-AKK', 'Akkalkuwa Depot', 'Akkalkuwa', 'Nandurbar'),
    ('DIV-DHL', 'DEP-DHL-TLD', 'Taloda Depot', 'Taloda', 'Nandurbar'),
    -- Jalgaon Division (11)
    ('DIV-JLG', 'DEP-JLG-JLG', 'Jalgaon Depot', 'Jalgaon', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-BSL', 'Bhusawal Depot', 'Bhusawal', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-CSG', 'Chalisgaon Depot', 'Chalisgaon', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-AML', 'Amalner Depot', 'Amalner', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-CHP', 'Chopda Depot', 'Chopda', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-ERD', 'Erandol Depot', 'Erandol', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-JMN', 'Jamner Depot', 'Jamner', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-MKT', 'Muktainagar Depot', 'Muktainagar', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-PCH', 'Pachora Depot', 'Pachora', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-RVR', 'Raver Depot', 'Raver', 'Jalgaon'),
    ('DIV-JLG', 'DEP-JLG-YWL', 'Yawal Depot', 'Yawal', 'Jalgaon'),
    -- Ahilyanagar Division (15)
    ('DIV-AHN', 'DEP-AHN-TRK', 'Ahilyanagar Tarakpur Depot', 'Ahilyanagar', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-MLW', 'Ahilyanagar Maliwada Depot', 'Ahilyanagar', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-AKL', 'Akole Depot', 'Akole', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-JMK', 'Jamkhed Depot', 'Jamkhed', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-KJT', 'Karjat (Ahilyanagar) Depot', 'Karjat', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-KPG', 'Kopargaon Depot', 'Kopargaon', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-NWS', 'Newasa Depot', 'Newasa', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-PRN', 'Parner Depot', 'Parner', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-PTD', 'Pathardi Depot', 'Pathardi', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-RHR', 'Rahuri Depot', 'Rahuri', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-SGM', 'Sangamner Depot', 'Sangamner', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-SVG', 'Shevgaon Depot', 'Shevgaon', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-SRD', 'Shirdi Depot', 'Shirdi', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-SRP', 'Shrirampur Depot', 'Shrirampur', 'Ahilyanagar'),
    ('DIV-AHN', 'DEP-AHN-SRG', 'Shrigonda Depot', 'Shrigonda', 'Ahilyanagar'),
    -- Chhatrapati Sambhajinagar Division (8)
    ('DIV-CSN', 'DEP-CSN-CBS', 'Chhatrapati Sambhajinagar CBS Depot', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-CID', 'CIDCO Depot', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-VJP', 'Vaijapur Depot', 'Vaijapur', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-PTN', 'Paithan Depot', 'Paithan', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-GNG', 'Gangapur Depot', 'Gangapur', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-SLD', 'Sillod Depot', 'Sillod', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-KND', 'Kannad Depot', 'Kannad', 'Chhatrapati Sambhajinagar'),
    ('DIV-CSN', 'DEP-CSN-SYG', 'Soygaon Depot', 'Soygaon', 'Chhatrapati Sambhajinagar'),
    -- Jalna Division (5)
    ('DIV-JLN', 'DEP-JLN-JLN', 'Jalna Depot', 'Jalna', 'Jalna'),
    ('DIV-JLN', 'DEP-JLN-AMB', 'Ambad Depot', 'Ambad', 'Jalna'),
    ('DIV-JLN', 'DEP-JLN-BHK', 'Bhokardan Depot', 'Bhokardan', 'Jalna'),
    ('DIV-JLN', 'DEP-JLN-JFR', 'Jafrabad Depot', 'Jafrabad', 'Jalna'),
    ('DIV-JLN', 'DEP-JLN-PRT', 'Partur Depot', 'Partur', 'Jalna'),
    -- Beed Division (9)
    ('DIV-BED', 'DEP-BED-BED', 'Beed Depot', 'Beed', 'Beed'),
    ('DIV-BED', 'DEP-BED-AMB', 'Ambajogai Depot', 'Ambajogai', 'Beed'),
    ('DIV-BED', 'DEP-BED-AST', 'Ashti Depot', 'Ashti', 'Beed'),
    ('DIV-BED', 'DEP-BED-DHR', 'Dharur Depot', 'Dharur', 'Beed'),
    ('DIV-BED', 'DEP-BED-GVR', 'Georai Depot', 'Georai', 'Beed'),
    ('DIV-BED', 'DEP-BED-MJG', 'Majalgaon Depot', 'Majalgaon', 'Beed'),
    ('DIV-BED', 'DEP-BED-PRL', 'Parali Depot', 'Parali Vaijnath', 'Beed'),
    ('DIV-BED', 'DEP-BED-PTD', 'Patoda Depot', 'Patoda', 'Beed'),
    ('DIV-BED', 'DEP-BED-KAI', 'Kaij Depot', 'Kaij', 'Beed'),
    -- Dharashiv Division (8)
    ('DIV-OSB', 'DEP-OSB-OSB', 'Dharashiv Depot', 'Dharashiv', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-TLJ', 'Tuljapur Depot', 'Tuljapur', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-OMR', 'Omerga Depot', 'Omerga', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-BHM', 'Bhoom Depot', 'Bhoom', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-KLM', 'Kallam Depot', 'Kallam', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-PRD', 'Paranda Depot', 'Paranda', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-LHR', 'Lohara Depot', 'Lohara', 'Dharashiv'),
    ('DIV-OSB', 'DEP-OSB-WSH', 'Washi Depot', 'Washi', 'Dharashiv'),
    -- Latur Division (5)
    ('DIV-LTR', 'DEP-LTR-LTR', 'Latur Depot', 'Latur', 'Latur'),
    ('DIV-LTR', 'DEP-LTR-AHP', 'Ahmedpur Depot', 'Ahmedpur', 'Latur'),
    ('DIV-LTR', 'DEP-LTR-AUS', 'Ausa Depot', 'Ausa', 'Latur'),
    ('DIV-LTR', 'DEP-LTR-NLG', 'Nilanga Depot', 'Nilanga', 'Latur'),
    ('DIV-LTR', 'DEP-LTR-UDG', 'Udgir Depot', 'Udgir', 'Latur'),
    -- Nanded Division (9)
    ('DIV-NED', 'DEP-NED-NED', 'Nanded Depot', 'Nanded', 'Nanded'),
    ('DIV-NED', 'DEP-NED-BKR', 'Bhokar Depot', 'Bhokar', 'Nanded'),
    ('DIV-NED', 'DEP-NED-BLL', 'Biloli Depot', 'Biloli', 'Nanded'),
    ('DIV-NED', 'DEP-NED-DGL', 'Degloor Depot', 'Degloor', 'Nanded'),
    ('DIV-NED', 'DEP-NED-HDG', 'Hadgaon Depot', 'Hadgaon', 'Nanded'),
    ('DIV-NED', 'DEP-NED-KND', 'Kandhar Depot', 'Kandhar', 'Nanded'),
    ('DIV-NED', 'DEP-NED-KNW', 'Kinwat Depot', 'Kinwat', 'Nanded'),
    ('DIV-NED', 'DEP-NED-MHR', 'Mahur Depot', 'Mahur', 'Nanded'),
    ('DIV-NED', 'DEP-NED-MKD', 'Mukhed Depot', 'Mukhed', 'Nanded'),
    -- Parbhani Division (7)
    ('DIV-PBN', 'DEP-PBN-PBN', 'Parbhani Depot', 'Parbhani', 'Parbhani'),
    ('DIV-PBN', 'DEP-PBN-GKH', 'Gangakhed Depot', 'Gangakhed', 'Parbhani'),
    ('DIV-PBN', 'DEP-PBN-JNT', 'Jintur Depot', 'Jintur', 'Parbhani'),
    ('DIV-PBN', 'DEP-PBN-PTR', 'Pathri Depot', 'Pathri', 'Parbhani'),
    ('DIV-PBN', 'DEP-PBN-HGL', 'Hingoli Depot', 'Hingoli', 'Hingoli'),
    ('DIV-PBN', 'DEP-PBN-KLM', 'Kalamnuri Depot', 'Kalamnuri', 'Hingoli'),
    ('DIV-PBN', 'DEP-PBN-BSM', 'Basmath Depot', 'Basmath', 'Hingoli'),
    -- Amravati Division (8)
    ('DIV-AMR', 'DEP-AMR-AMR', 'Amravati Depot', 'Amravati', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-BDN', 'Badnera Depot', 'Badnera', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-CHB', 'Chandur Bazar Depot', 'Chandur Bazar', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-CHR', 'Chandur Railway Depot', 'Chandur Railway', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-DRP', 'Daryapur Depot', 'Daryapur', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-MRS', 'Morshi Depot', 'Morshi', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-PRT', 'Paratwada Depot', 'Paratwada', 'Amravati'),
    ('DIV-AMR', 'DEP-AMR-WRD', 'Warud Depot', 'Warud', 'Amravati'),
    -- Akola Division (9)
    ('DIV-AKL', 'DEP-AKL-AK1', 'Akola-1 Depot', 'Akola', 'Akola'),
    ('DIV-AKL', 'DEP-AKL-AK2', 'Akola-2 Depot', 'Akola', 'Akola'),
    ('DIV-AKL', 'DEP-AKL-AKT', 'Akot Depot', 'Akot', 'Akola'),
    ('DIV-AKL', 'DEP-AKL-MRT', 'Murtijapur Depot', 'Murtijapur', 'Akola'),
    ('DIV-AKL', 'DEP-AKL-TLH', 'Telhara Depot', 'Telhara', 'Akola'),
    ('DIV-AKL', 'DEP-AKL-WSM', 'Washim Depot', 'Washim', 'Washim'),
    ('DIV-AKL', 'DEP-AKL-KRJ', 'Karanja Lad Depot', 'Karanja', 'Washim'),
    ('DIV-AKL', 'DEP-AKL-MGP', 'Mangrulpir Depot', 'Mangrulpir', 'Washim'),
    ('DIV-AKL', 'DEP-AKL-RSD', 'Risod Depot', 'Risod', 'Washim'),
    -- Buldhana Division (7)
    ('DIV-BLD', 'DEP-BLD-BLD', 'Buldhana Depot', 'Buldhana', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-CHK', 'Chikhli Depot', 'Chikhli', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-JGJ', 'Jalgaon Jamod Depot', 'Jalgaon Jamod', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-KMG', 'Khamgaon Depot', 'Khamgaon', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-MLK', 'Malkapur (Buldhana) Depot', 'Malkapur', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-MHK', 'Mehkar Depot', 'Mehkar', 'Buldhana'),
    ('DIV-BLD', 'DEP-BLD-SHG', 'Shegaon Depot', 'Shegaon', 'Buldhana'),
    -- Yavatmal Division (9)
    ('DIV-YVT', 'DEP-YVT-YVT', 'Yavatmal Depot', 'Yavatmal', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-DRW', 'Darwha Depot', 'Darwha', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-DGR', 'Digras Depot', 'Digras', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-NER', 'Ner Depot', 'Ner', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-PKW', 'Pandharkawada Depot', 'Pandharkawada', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-PSD', 'Pusad Depot', 'Pusad', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-RLG', 'Ralegaon Depot', 'Ralegaon', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-UMK', 'Umarkhed Depot', 'Umarkhed', 'Yavatmal'),
    ('DIV-YVT', 'DEP-YVT-WNI', 'Wani Depot', 'Wani', 'Yavatmal'),
    -- Nagpur Division (8)
    ('DIV-NGP', 'DEP-NGP-GNP', 'Nagpur Ganeshpeth (CBS) Depot', 'Nagpur', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-IMW', 'Nagpur Imamwada Depot', 'Nagpur', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-GHT', 'Nagpur Ghat Road Depot', 'Nagpur', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-WRD', 'Wardhaman Nagar Depot', 'Nagpur', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-KTL', 'Katol Depot', 'Katol', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-RMT', 'Ramtek Depot', 'Ramtek', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-SNR', 'Saoner Depot', 'Saoner', 'Nagpur'),
    ('DIV-NGP', 'DEP-NGP-UMR', 'Umred Depot', 'Umred', 'Nagpur'),
    -- Wardha Division (5)
    ('DIV-WRD', 'DEP-WRD-WRD', 'Wardha Depot', 'Wardha', 'Wardha'),
    ('DIV-WRD', 'DEP-WRD-ARV', 'Arvi Depot', 'Arvi', 'Wardha'),
    ('DIV-WRD', 'DEP-WRD-HNG', 'Hinganghat Depot', 'Hinganghat', 'Wardha'),
    ('DIV-WRD', 'DEP-WRD-PLG', 'Pulgaon Depot', 'Pulgaon', 'Wardha'),
    ('DIV-WRD', 'DEP-WRD-TLG', 'Talegaon (Wardha) Depot', 'Talegaon', 'Wardha'),
    -- Bhandara Division (6)
    ('DIV-BHD', 'DEP-BHD-BHD', 'Bhandara Depot', 'Bhandara', 'Bhandara'),
    ('DIV-BHD', 'DEP-BHD-PNI', 'Pauni Depot', 'Pauni', 'Bhandara'),
    ('DIV-BHD', 'DEP-BHD-SKL', 'Sakoli Depot', 'Sakoli', 'Bhandara'),
    ('DIV-BHD', 'DEP-BHD-TMS', 'Tumsar Depot', 'Tumsar', 'Bhandara'),
    ('DIV-BHD', 'DEP-BHD-GND', 'Gondia Depot', 'Gondia', 'Gondia'),
    ('DIV-BHD', 'DEP-BHD-TRD', 'Tiroda Depot', 'Tiroda', 'Gondia'),
    -- Chandrapur Division (5)
    ('DIV-CHD', 'DEP-CHD-CHD', 'Chandrapur Depot', 'Chandrapur', 'Chandrapur'),
    ('DIV-CHD', 'DEP-CHD-BRP', 'Brahmapuri Depot', 'Brahmapuri', 'Chandrapur'),
    ('DIV-CHD', 'DEP-CHD-CMR', 'Chimur Depot', 'Chimur', 'Chandrapur'),
    ('DIV-CHD', 'DEP-CHD-RJR', 'Rajura Depot', 'Rajura', 'Chandrapur'),
    ('DIV-CHD', 'DEP-CHD-WRR', 'Warora Depot', 'Warora', 'Chandrapur'),
    -- Gadchiroli Division (2)
    ('DIV-GDC', 'DEP-GDC-GDC', 'Gadchiroli Depot', 'Gadchiroli', 'Gadchiroli'),
    ('DIV-GDC', 'DEP-GDC-AHR', 'Aheri Depot', 'Aheri', 'Gadchiroli')
)
INSERT INTO public.depots (division_id, code, name, city, district, state, status)
SELECT
  rd.division_id,
  ds.code,
  ds.name,
  ds.city,
  ds.district,
  'Maharashtra',
  'active'
FROM depot_seed ds
JOIN resolved_divisions rd ON rd.div_code = ds.div_code
WHERE NOT EXISTS (
  SELECT 1
  FROM public.depots existing
  WHERE upper(existing.code) = upper(ds.code)
     OR (
       existing.division_id = rd.division_id
       AND regexp_replace(lower(trim(existing.name)), '\s+depot$', '') =
           regexp_replace(lower(trim(ds.name)), '\s+depot$', '')
     )
)
ON CONFLICT DO NOTHING;
