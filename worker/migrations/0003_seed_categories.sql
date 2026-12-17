-- Migration number: 0003 	 2026-12-17T08:01:16.000Z
-- Seed categories, keywords and member aliases (DANHMUC). Defaults from docs/input/ghi-chu-hop.md,
-- final lists pending OQ-5 / OQ-6: later changes go in a new migration (UPDATE active = 0, INSERT new rows).
-- Keywords and aliases: lower case, no diacritics, each keyword in exactly one category.

INSERT INTO category (id, kind, name, name_fold, sort_order, active) VALUES
  ('chi_an_uong',   'chi', 'Ăn uống',              'an uong',             10, 1),
  ('chi_di_cho',    'chi', 'Đi chợ',               'di cho',              20, 1),
  ('chi_xang_xe',   'chi', 'Xăng xe',              'xang xe',             30, 1),
  ('chi_dien_nuoc', 'chi', 'Điện nước & Internet', 'dien nuoc & internet', 40, 1),
  ('chi_con_cai',   'chi', 'Con cái',              'con cai',             50, 1),
  ('chi_y_te',      'chi', 'Y tế',                 'y te',                60, 1),
  ('chi_mua_sam',   'chi', 'Mua sắm',              'mua sam',             70, 1),
  ('chi_hieu_hi',   'chi', 'Hiếu hỉ',              'hieu hi',             80, 1),
  ('chi_nha_cua',   'chi', 'Nhà cửa',              'nha cua',             90, 1),
  ('chi_khac',      'chi', 'Khác',                 'khac',               999, 1),
  ('thu_luong',     'thu', 'Lương',                'luong',               10, 1),
  ('thu_thuong',    'thu', 'Thưởng',               'thuong',              20, 1),
  ('thu_freelance', 'thu', 'Freelance',            'freelance',           30, 1),
  ('thu_dau_tu',    'thu', 'Đầu tư',               'dau tu',              40, 1),
  ('thu_khac',      'thu', 'Khác',                 'khac',               999, 1);

INSERT INTO category_keyword (keyword, category_id) VALUES
  ('an sang', 'chi_an_uong'), ('an trua', 'chi_an_uong'), ('an toi', 'chi_an_uong'),
  ('ca phe', 'chi_an_uong'), ('cafe', 'chi_an_uong'), ('tra sua', 'chi_an_uong'),
  ('pho', 'chi_an_uong'), ('bun', 'chi_an_uong'), ('com', 'chi_an_uong'),
  ('banh mi', 'chi_an_uong'), ('nha hang', 'chi_an_uong'), ('an ngoai', 'chi_an_uong'),

  ('di cho', 'chi_di_cho'), ('rau', 'chi_di_cho'), ('thit', 'chi_di_cho'), ('ca', 'chi_di_cho'),
  ('trung', 'chi_di_cho'), ('gao', 'chi_di_cho'), ('hoa qua', 'chi_di_cho'), ('trai cay', 'chi_di_cho'),
  ('sieu thi', 'chi_di_cho'), ('gia vi', 'chi_di_cho'),

  ('xang', 'chi_xang_xe'), ('do xang', 'chi_xang_xe'), ('gui xe', 'chi_xang_xe'),
  ('rua xe', 'chi_xang_xe'), ('sua xe', 'chi_xang_xe'), ('ve xe', 'chi_xang_xe'),
  ('grab', 'chi_xang_xe'), ('taxi', 'chi_xang_xe'),

  ('tien dien', 'chi_dien_nuoc'), ('tien nuoc', 'chi_dien_nuoc'), ('internet', 'chi_dien_nuoc'),
  ('wifi', 'chi_dien_nuoc'), ('cap quang', 'chi_dien_nuoc'), ('hoa don dien', 'chi_dien_nuoc'),

  ('hoc phi', 'chi_con_cai'), ('tien hoc', 'chi_con_cai'), ('hoc them', 'chi_con_cai'),
  ('bim', 'chi_con_cai'), ('sua bot', 'chi_con_cai'), ('do choi', 'chi_con_cai'),
  ('dong phuc', 'chi_con_cai'),

  ('thuoc', 'chi_y_te'), ('kham', 'chi_y_te'), ('benh vien', 'chi_y_te'),
  ('nha thuoc', 'chi_y_te'), ('vien phi', 'chi_y_te'), ('tiem', 'chi_y_te'),

  ('quan ao', 'chi_mua_sam'), ('giay', 'chi_mua_sam'), ('my pham', 'chi_mua_sam'),
  ('shopee', 'chi_mua_sam'), ('lazada', 'chi_mua_sam'), ('tiki', 'chi_mua_sam'),
  ('mua sam', 'chi_mua_sam'),

  ('dam cuoi', 'chi_hieu_hi'), ('mung cuoi', 'chi_hieu_hi'), ('dam gio', 'chi_hieu_hi'),
  ('phong bi', 'chi_hieu_hi'), ('dam hieu', 'chi_hieu_hi'), ('sinh nhat', 'chi_hieu_hi'),

  ('tien nha', 'chi_nha_cua'), ('thue nha', 'chi_nha_cua'), ('sua nha', 'chi_nha_cua'),
  ('gia dung', 'chi_nha_cua'), ('noi that', 'chi_nha_cua'), ('gas', 'chi_nha_cua'),

  ('luong', 'thu_luong'), ('nhan luong', 'thu_luong'), ('tien luong', 'thu_luong'),

  ('thuong', 'thu_thuong'), ('tien thuong', 'thu_thuong'), ('thuong tet', 'thu_thuong'),

  ('freelance', 'thu_freelance'), ('lam them', 'thu_freelance'), ('du an', 'thu_freelance'),

  ('co tuc', 'thu_dau_tu'), ('tien lai', 'thu_dau_tu'), ('lai suat', 'thu_dau_tu'),
  ('chung khoan', 'thu_dau_tu');

INSERT INTO member_alias (alias, role) VALUES
  ('chong', 'chong'), ('anh', 'chong'), ('ck', 'chong'), ('bo', 'chong'),
  ('vo', 'vo'), ('em', 'vo'), ('vk', 'vo'), ('me', 'vo');

