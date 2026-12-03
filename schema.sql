-- ZENO MVP D1 schema
CREATE TABLE IF NOT EXISTS hospital_settings (
  hospital_id TEXT PRIMARY KEY CHECK(hospital_id IN ('soo','naeum','tnd')),
  status TEXT NOT NULL DEFAULT 'check',
  notice TEXT NOT NULL DEFAULT '',
  emergency INTEGER NOT NULL DEFAULT 0,
  prices TEXT NOT NULL DEFAULT '[]',
  services TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  pet_name TEXT NOT NULL,
  species TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  service TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  proposed_at TEXT NOT NULL DEFAULT '',
  hospital_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_owner ON bookings(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_hospital ON bookings(hospital_id,created_at DESC);
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  pet_name TEXT NOT NULL,
  text TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS questions_owner ON questions(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS questions_hospital ON questions(hospital_id,created_at DESC);
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  booking_id TEXT NOT NULL UNIQUE,
  hospital_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  text TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reviews_owner ON reviews(owner_id,created_at DESC);


-- ZENO authenticated owners and controlled login attempts
CREATE TABLE IF NOT EXISTS owners (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  profile_json TEXT NOT NULL DEFAULT '{"pets":[],"records":[],"favorites":[]}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS owners_name ON owners(username);
CREATE TABLE IF NOT EXISTS login_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Optional guardian/patient details. Existing bookings are preserved.
CREATE TABLE IF NOT EXISTS booking_details (
 booking_id TEXT PRIMARY KEY,
 owner_phone TEXT NOT NULL DEFAULT '',
 breed TEXT NOT NULL DEFAULT '',
 age TEXT NOT NULL DEFAULT '',
 weight TEXT NOT NULL DEFAULT '',
 visit_type TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);

-- Hospital state and submitted corrections, without deleting existing data.
CREATE TABLE IF NOT EXISTS hospital_operational_status (
 hospital_id TEXT PRIMARY KEY,
 emergency_status TEXT NOT NULL DEFAULT 'check',
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hospital_change_requests (
 id TEXT PRIMARY KEY,
 hospital_id TEXT NOT NULL,
 kind TEXT NOT NULL,
 payload_json TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL,
 reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS hospital_change_requests_by_hospital ON hospital_change_requests(hospital_id,created_at DESC);

-- Separately stored, hospital-declared representative specialties.
-- Status changes to '확인됨' are never performed by the hospital app.
CREATE TABLE IF NOT EXISTS hospital_specialty_keywords (
 hospital_id TEXT NOT NULL,
 keyword TEXT NOT NULL,
 position INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT '병원 안내' CHECK(status IN ('병원 안내','확인됨')),
 evidence_url TEXT NOT NULL DEFAULT '',
 registered_at TEXT NOT NULL,
 saved_at TEXT NOT NULL,
 last_checked_at TEXT NOT NULL,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
 PRIMARY KEY(hospital_id,keyword)
);
CREATE INDEX IF NOT EXISTS hospital_specialty_keywords_active
 ON hospital_specialty_keywords(hospital_id,is_active,position);

CREATE TABLE IF NOT EXISTS hospital_specialty_evidence (
  hospital_id TEXT NOT NULL,
  keyword TEXT NOT NULL,
  evidence_type TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  approved_type TEXT NOT NULL DEFAULT '',
  approved_issuer TEXT NOT NULL DEFAULT '',
  approved_url TEXT NOT NULL DEFAULT '',
  approved_at TEXT,
  PRIMARY KEY(hospital_id,keyword)
);

-- Cached coordinates from NAVER Maps Geocoding; never stores a guardian's GPS.
CREATE TABLE IF NOT EXISTS hospital_geo_cache (
 hospital_id TEXT PRIMARY KEY,
 address TEXT NOT NULL,
 lat REAL,
 lon REAL,
 updated_at TEXT NOT NULL
);

-- 수의사 Q&A (2026-11-18): 공개 질문 + 제휴 병원 수의사 답변. 기존 questions(진료 전 질문)와 별개.
CREATE TABLE IF NOT EXISTS vetqa_questions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  species TEXT NOT NULL,
  field TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vetqa_questions_created ON vetqa_questions(status,created_at DESC);
CREATE INDEX IF NOT EXISTS vetqa_questions_owner ON vetqa_questions(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS vetqa_answers (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  vet_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(question_id,hospital_id)
);
CREATE INDEX IF NOT EXISTS vetqa_answers_question ON vetqa_answers(question_id,created_at);

-- A home_ad debit is the placement itself. Its expiry never affects the balance.
CREATE TABLE IF NOT EXISTS hospital_point_entries (
  hospital_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  reference TEXT NOT NULL,
  points INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  PRIMARY KEY (hospital_id, kind, reference),
  CHECK (
    (kind IN ('vetqa','previsit') AND points > 0 AND expires_at IS NULL) OR
    (kind = 'home_ad' AND points < 0 AND expires_at IS NOT NULL AND expires_at > created_at)
  )
);
CREATE INDEX IF NOT EXISTS hospital_point_history ON hospital_point_entries(hospital_id,created_at DESC);
CREATE INDEX IF NOT EXISTS hospital_home_ads ON hospital_point_entries(expires_at) WHERE kind='home_ad';

-- ZENO PASS (2026-11-26): 월 1,800원 멤버십. 시범 운영 중에는 결제가 없습니다(billing='pilot-free').
CREATE TABLE IF NOT EXISTS pass_memberships (
  owner_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('active','cancelled')),
  plan TEXT NOT NULL DEFAULT 'monthly-1800',
  billing TEXT NOT NULL DEFAULT 'pilot-free',
  started_at TEXT NOT NULL,
  cancelled_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pass_prefs (
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,kind)
);

-- PASS 01 처방식 재고 (병원 입력 상태만, 수량·EMR 연동 없음, 현장 결제)
CREATE TABLE IF NOT EXISTS rx_stock (
  hospital_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  form TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('in','low','ask','out')),
  checked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(hospital_id,product_id)
);
CREATE TABLE IF NOT EXISTS rx_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  pet_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
  owner_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','cancelled','picked_up')),
  available_qty INTEGER,
  visit_by TEXT NOT NULL DEFAULT '',
  hospital_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  needed_by TEXT NOT NULL DEFAULT '',
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS rx_requests_owner ON rx_requests(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS rx_requests_hospital ON rx_requests(hospital_id,created_at DESC);
CREATE TABLE IF NOT EXISTS rx_alerts (
  owner_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','notified')),
  created_at TEXT NOT NULL,
  notified_at TEXT,
  PRIMARY KEY(owner_id,hospital_id,product_id)
);
CREATE INDEX IF NOT EXISTS rx_alerts_product ON rx_alerts(hospital_id,product_id,status);
-- 2026-12-01 병원별 '따로 빼 두기' 사용 여부 (기본 끔)
CREATE TABLE IF NOT EXISTS rx_settings (
  hospital_id TEXT PRIMARY KEY,
  hold_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
-- PASS 02 공개 진료비 통합 비교: 비교 설정은 pass_prefs(kind='fee-plan')에 저장 (가격 자료는 공개 가격표만 사용)
-- PASS 03 맞춤 영양 관리: 아이별 정보·입력 가격은 pass_prefs(kind='nutrition')에 저장, 사료 자료는 worker.js의 ZP_FEED_CATALOG(제조사 공식 페이지 확인값)

-- PASS 04 영수증 통합 관리: 사진은 본인만 조회(공개 주소 없음), 해지 후에도 열람·수정·삭제·내보내기 가능
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  pet_id TEXT NOT NULL,
  hospital_id TEXT NOT NULL DEFAULT '',
  hospital_name TEXT NOT NULL,
  visit_date TEXT NOT NULL,
  total INTEGER NOT NULL CHECK(total BETWEEN 0 AND 100000000),
  items_json TEXT NOT NULL DEFAULT '[]',
  memo TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','photo')),
  ocr_status TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS receipts_owner ON receipts(owner_id,visit_date DESC);
CREATE TABLE IF NOT EXISTS receipt_photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  receipt_id TEXT,
  mime TEXT NOT NULL,
  image_data TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS receipt_photos_owner ON receipt_photos(owner_id,receipt_id);
-- PASS 04 보완 (2026-11-27): 같은 날 여러 아이를 함께 진료받은 영수증 1장을 아이별 금액으로 나눠 저장
-- receipts.pet_id는 첫 번째 아이(예전 기록 호환), 행이 없는 예전 영수증은 pet_id 한 마리 = 총액
CREATE TABLE IF NOT EXISTS receipt_pets (
  receipt_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  pet_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 0 AND 100000000),
  sort INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(receipt_id,pet_id)
);
CREATE INDEX IF NOT EXISTS receipt_pets_owner ON receipt_pets(owner_id,receipt_id);
-- PASS 03 보완 (2026-11-27): 일반 사료 41개(제조사 공식 자료) 추가, 아이별 하루 급여량·체형·활동량은 pass_prefs(kind='nutrition')에 저장
-- 입원·야간 관리 (2026-11-27): 24시간 진료·야간 수의사 상주·입원환자 관리는 서로 다른 항목으로 따로 저장
-- 병원용 앱에서 제휴 병원이 자기 병원만 저장(source='hospital', 보호자 화면에 '병원 직접 등록'으로 표시)
-- 행이 없는 병원·항목은 모두 'unknown'(미확인). 다른 항목(예: 24시간 진료)으로 자동 설정하지 않음
CREATE TABLE IF NOT EXISTS hospital_care_profiles (
  hospital_id TEXT PRIMARY KEY,
  inpatient TEXT NOT NULL DEFAULT 'unknown',
  night_vet TEXT NOT NULL DEFAULT 'unknown',
  night_staff TEXT NOT NULL DEFAULT 'unknown',
  care24 TEXT NOT NULL DEFAULT 'unknown',
  monitoring TEXT NOT NULL DEFAULT 'unknown',
  monitoring_note TEXT NOT NULL DEFAULT '',
  cat_ward TEXT NOT NULL DEFAULT 'unknown',
  icu TEXT NOT NULL DEFAULT 'unknown',
  night_surgery TEXT NOT NULL DEFAULT 'unknown',
  night_vet_hours TEXT NOT NULL DEFAULT '',
  check_interval TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'hospital' CHECK(source IN ('hospital')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hospital_care_extensions (
 hospital_id TEXT PRIMARY KEY, profile_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hospital_visit_intakes (
 id TEXT PRIMARY KEY, hospital_id TEXT NOT NULL, owner_id TEXT NOT NULL,
 intake_json TEXT NOT NULL, consent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hospital_visit_intakes ON hospital_visit_intakes(hospital_id, consent_at);

-- 보호자 커뮤니티 (2026-12-02): 실시간 그룹 대화방. 기존 테이블은 변경하지 않습니다.
-- 대화방 기본 8개는 Worker가 처음 실행될 때 INSERT OR IGNORE로 만듭니다. 지역 방은 kind='region' 행을 추가하면 됩니다.
CREATE TABLE IF NOT EXISTS community_rooms (id TEXT PRIMARY KEY,name TEXT NOT NULL,intro TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL CHECK(kind IN ('general','species','topic','region')),region_code TEXT,notice TEXT NOT NULL DEFAULT '',sort_order INTEGER NOT NULL DEFAULT 100,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS community_profiles (owner_id TEXT PRIMARY KEY,public_id TEXT NOT NULL UNIQUE,nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,avatar_key TEXT,muted_until TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS community_members (room_id TEXT NOT NULL,owner_id TEXT NOT NULL,joined_at TEXT NOT NULL,last_read_seq INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(room_id,owner_id));
CREATE INDEX IF NOT EXISTS community_members_owner ON community_members(owner_id);
CREATE TABLE IF NOT EXISTS community_messages (seq INTEGER PRIMARY KEY AUTOINCREMENT,room_id TEXT NOT NULL,owner_id TEXT NOT NULL,client_id TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',image_id TEXT,reply_to INTEGER,status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','deleted','hidden')),hidden_reason TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(owner_id,client_id));
CREATE INDEX IF NOT EXISTS community_messages_room ON community_messages(room_id,seq);
CREATE INDEX IF NOT EXISTS community_messages_owner ON community_messages(owner_id,created_at);
CREATE INDEX IF NOT EXISTS community_messages_changed ON community_messages(room_id,updated_at);
CREATE TABLE IF NOT EXISTS community_images (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,room_id TEXT NOT NULL,r2_key TEXT NOT NULL,bytes INTEGER NOT NULL,message_seq INTEGER,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS community_images_owner ON community_images(owner_id,created_at);
CREATE TABLE IF NOT EXISTS community_blocks (owner_id TEXT NOT NULL,blocked_owner_id TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(owner_id,blocked_owner_id));
CREATE TABLE IF NOT EXISTS community_reports (id TEXT PRIMARY KEY,message_seq INTEGER NOT NULL,room_id TEXT NOT NULL,reporter_id TEXT NOT NULL,reported_owner_id TEXT NOT NULL,reason TEXT NOT NULL,detail TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','hidden','dismissed')),created_at TEXT NOT NULL,handled_at TEXT,UNIQUE(message_seq,reporter_id));
CREATE INDEX IF NOT EXISTS community_reports_status ON community_reports(status,created_at);
CREATE TABLE IF NOT EXISTS community_media (key TEXT PRIMARY KEY,data BLOB NOT NULL,bytes INTEGER NOT NULL,created_at TEXT NOT NULL);

-- 2026-12-03 잃어버린 아이 찾기 게시판 (worker.js가 처음 호출될 때 자동으로 만듭니다. 기존 테이블 변경 없음)
CREATE TABLE IF NOT EXISTS lost_posts (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('missing','protecting')),status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','reunited','deleted')),species TEXT NOT NULL CHECK(species IN ('cat','dog','other')),name TEXT NOT NULL DEFAULT '',breed TEXT NOT NULL DEFAULT '',sex TEXT NOT NULL DEFAULT 'unknown',neutered TEXT NOT NULL DEFAULT 'unknown',age TEXT NOT NULL DEFAULT '',event_date TEXT NOT NULL,sido TEXT NOT NULL,sigungu TEXT NOT NULL DEFAULT '',place TEXT NOT NULL DEFAULT '',features TEXT NOT NULL DEFAULT '',behavior TEXT NOT NULL DEFAULT '',wear TEXT NOT NULL DEFAULT 'unknown',description TEXT NOT NULL DEFAULT '',photos_json TEXT NOT NULL DEFAULT '[]',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,resolved_at TEXT);
CREATE INDEX IF NOT EXISTS lost_posts_list ON lost_posts(status,kind,created_at);
CREATE INDEX IF NOT EXISTS lost_posts_owner ON lost_posts(owner_id,created_at);
CREATE TABLE IF NOT EXISTS lost_sightings (id TEXT PRIMARY KEY,post_id TEXT NOT NULL,owner_id TEXT NOT NULL,seen_date TEXT NOT NULL,seen_time TEXT NOT NULL DEFAULT '',place TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',contact TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','deleted')),created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS lost_sightings_post ON lost_sightings(post_id,created_at);
CREATE INDEX IF NOT EXISTS lost_sightings_owner ON lost_sightings(owner_id,created_at);
CREATE TABLE IF NOT EXISTS lost_media (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,post_id TEXT,data BLOB NOT NULL,bytes INTEGER NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS lost_media_owner ON lost_media(owner_id,created_at);
CREATE INDEX IF NOT EXISTS lost_media_post ON lost_media(post_id);
