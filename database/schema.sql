-- ==============================================================================
-- BOARDING HOUSE MANAGEMENT SYSTEM - CƠ SỞ DỮ LIỆU HOÀN CHỈNH & DUY NHẤT
-- Hệ thống Quản lý Nhà trọ & Sàn Tìm phòng trọ (Đà Nẵng)
-- Tích hợp toàn diện: DDL (Cấu trúc bảng) + DML (Dữ liệu mẫu chuẩn)
-- ==============================================================================

CREATE DATABASE IF NOT EXISTS boarding_house_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE boarding_house_db;

-- ------------------------------------------------------------------------------
-- 1. XÓA CÁC BẢNG CŨ THEO THỨ TỰ RÀNG BUỘC TOÀN VẸN
-- ------------------------------------------------------------------------------
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS admin_audit_logs;
DROP TABLE IF EXISTS room_types;
DROP TABLE IF EXISTS post_amenities;
DROP TABLE IF EXISTS room_amenities;
DROP TABLE IF EXISTS amenities;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS viewing_requests;
DROP TABLE IF EXISTS payment_transactions;
DROP TABLE IF EXISTS house_banking_settings;
DROP TABLE IF EXISTS house_utility_settings;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS utility_bills;
DROP TABLE IF EXISTS contracts;
DROP TABLE IF EXISTS tenant_roommates;
DROP TABLE IF EXISTS tenants;
DROP TABLE IF EXISTS post_images;
DROP TABLE IF EXISTS posts;
DROP TABLE IF EXISTS room_images;
DROP TABLE IF EXISTS rooms;
DROP TABLE IF EXISTS boarding_houses;
DROP TABLE IF EXISTS landlords;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- ------------------------------------------------------------------------------
-- 2. TẠO CẤU TRÚC BẢNG CHUẨN (DDL)
-- ------------------------------------------------------------------------------

-- 2.1. BẢNG TÀI KHOẢN NGƯỜI DÙNG (users)
CREATE TABLE users (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    phone VARCHAR(20) DEFAULT NULL,
    role ENUM('admin', 'landlord', 'poster') NOT NULL DEFAULT 'poster',
    approval_status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    approved_at TIMESTAMP NULL DEFAULT NULL,
    rejection_reason VARCHAR(255) DEFAULT NULL,
    is_locked TINYINT(1) NOT NULL DEFAULT 0,
    avatar VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB AUTO_INCREMENT=100001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.2. BẢNG HỒ SƠ CHỦ TRỌ (landlords)
CREATE TABLE landlords (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    company_name VARCHAR(150) DEFAULT NULL,
    address VARCHAR(255) DEFAULT NULL,
    identity_number VARCHAR(50) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_landlords_user_id (user_id),
    CONSTRAINT fk_landlords_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=200001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.3. BẢNG DÃY TRỌ / CƠ SỞ NHÀ TRỌ (boarding_houses)
CREATE TABLE boarding_houses (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    landlord_id BIGINT NOT NULL,
    name VARCHAR(150) NOT NULL,
    address VARCHAR(255) NOT NULL,
    image_url LONGTEXT DEFAULT NULL,
    description TEXT DEFAULT NULL,
    city VARCHAR(100) NOT NULL DEFAULT 'Đà Nẵng',
    district VARCHAR(100) DEFAULT NULL,
    ward VARCHAR(100) DEFAULT NULL,
    latitude DECIMAL(10, 8) DEFAULT NULL,
    longitude DECIMAL(11, 8) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_boarding_houses_landlord FOREIGN KEY (landlord_id) REFERENCES landlords(id) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=300001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.4. BẢNG PHÒNG TRỌ NỘI BỘ (rooms)
CREATE TABLE rooms (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    boarding_house_id BIGINT NOT NULL,
    title VARCHAR(150) NOT NULL,
    description TEXT DEFAULT NULL,
    price DECIMAL(12, 2) NOT NULL,
    area DECIMAL(8, 2) DEFAULT 20.00,
    floor INT DEFAULT 1,
    room_type VARCHAR(50) NOT NULL DEFAULT 'private',
    status VARCHAR(50) NOT NULL DEFAULT 'available',
    is_published BOOLEAN NOT NULL DEFAULT FALSE,
    available_from DATE DEFAULT NULL,
    amenities TEXT DEFAULT NULL,
    electric_rate DECIMAL(10, 2) DEFAULT NULL,
    water_rate DECIMAL(10, 2) DEFAULT NULL,
    internet_fee DECIMAL(10, 2) DEFAULT NULL,
    trash_fee DECIMAL(10, 2) DEFAULT NULL,
    initial_electric_meter INT NOT NULL DEFAULT 0,
    initial_water_meter INT NOT NULL DEFAULT 0,
    note TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_rooms_boarding_house FOREIGN KEY (boarding_house_id) REFERENCES boarding_houses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.5. BẢNG BÀI ĐĂNG CHO THUÊ TRÊN SÀN WEB (posts)
CREATE TABLE posts (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    landlord_id BIGINT NOT NULL,
    boarding_house_id BIGINT DEFAULT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT NULL,
    price DECIMAL(12, 2) NOT NULL,
    area DECIMAL(8, 2) DEFAULT 20.00,
    room_type VARCHAR(50) DEFAULT 'private',
    address VARCHAR(255) NOT NULL,
    city VARCHAR(100) NOT NULL DEFAULT 'Đà Nẵng',
    district VARCHAR(100) DEFAULT NULL,
    latitude DECIMAL(10, 8) DEFAULT NULL,
    longitude DECIMAL(11, 8) DEFAULT NULL,
    amenities TEXT DEFAULT NULL,
    contact_phone VARCHAR(20) DEFAULT NULL,
    contact_name VARCHAR(100) DEFAULT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    view_count INT NOT NULL DEFAULT 0,
    ai_risk_score INT DEFAULT 0,
    ai_review_status VARCHAR(50) DEFAULT 'approved',
    ai_flags TEXT DEFAULT NULL,
    ai_summary TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_posts_landlord FOREIGN KEY (landlord_id) REFERENCES landlords(id) ON DELETE CASCADE,
    CONSTRAINT fk_posts_house FOREIGN KEY (boarding_house_id) REFERENCES boarding_houses(id) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=400001 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.6. BẢNG HÌNH ẢNH BÀI ĐĂNG (post_images)
CREATE TABLE post_images (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    post_id BIGINT NOT NULL,
    image_url LONGTEXT NOT NULL,
    image_hash VARCHAR(64) DEFAULT NULL,
    image_dhash CHAR(16) DEFAULT NULL,
    is_primary BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_post_images_hash (image_hash),
    INDEX idx_post_images_dhash (image_dhash),
    CONSTRAINT fk_post_images_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.7. BẢNG HỒ SƠ KHÁCH THUÊ (tenants)
CREATE TABLE tenants (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT DEFAULT NULL,
    landlord_id BIGINT DEFAULT NULL,
    full_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    email VARCHAR(100) DEFAULT NULL,
    id_card VARCHAR(50) DEFAULT NULL,
    identity_number VARCHAR(50) DEFAULT NULL,
    hometown VARCHAR(150) DEFAULT NULL,
    job VARCHAR(100) DEFAULT NULL,
    emergency_contact VARCHAR(100) DEFAULT NULL,
    note TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_tenants_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.8. BẢNG HỢP ĐỒNG THUÊ (contracts)
CREATE TABLE contracts (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    contract_number VARCHAR(50) DEFAULT NULL,
    room_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    landlord_id BIGINT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    deposit_amount DECIMAL(12, 2) DEFAULT 0.00,
    rent_amount DECIMAL(12, 2) NOT NULL,
    status ENUM('active', 'expired', 'cancelled', 'terminated') NOT NULL DEFAULT 'active',
    note TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_contracts_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_contracts_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    CONSTRAINT fk_contracts_landlord FOREIGN KEY (landlord_id) REFERENCES landlords(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.9. BẢNG HÓA ĐƠN & DỊCH VỤ ĐIỆN NƯỚC (utility_bills)
CREATE TABLE utility_bills (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    bill_number VARCHAR(50) DEFAULT NULL,
    room_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    landlord_id BIGINT DEFAULT NULL,
    month DATE NOT NULL,
    
    -- Tiền phòng
    room_fee DECIMAL(12, 2) DEFAULT 0.00,
    
    -- Chỉ số điện & thành tiền
    old_electric_meter INT DEFAULT 0,
    new_electric_meter INT DEFAULT 0,
    electricity_units INT DEFAULT 0,
    electric_rate DECIMAL(10, 2) DEFAULT 3500.00,
    electricity_amount DECIMAL(12, 2) DEFAULT 0.00,
    
    -- Chỉ số nước & thành tiền
    old_water_meter INT DEFAULT 0,
    new_water_meter INT DEFAULT 0,
    water_units INT DEFAULT 0,
    water_rate DECIMAL(10, 2) DEFAULT 15000.00,
    water_amount DECIMAL(12, 2) DEFAULT 0.00,
    
    -- Các khoản phí dịch vụ
    internet_fee DECIMAL(10, 2) DEFAULT 100000.00,
    trash_fee DECIMAL(10, 2) DEFAULT 30000.00,
    service_fee DECIMAL(12, 2) DEFAULT 0.00,
    other_fee DECIMAL(12, 2) DEFAULT 0.00,
    other_fee_note VARCHAR(255) DEFAULT NULL,
    
    -- Tổng kết & thanh toán (hỗ trợ đối soát VietQR)
    total_amount DECIMAL(12, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'unpaid',
    payment_method VARCHAR(50) DEFAULT NULL,
    payment_code VARCHAR(50) DEFAULT NULL,
    paid_amount DECIMAL(12, 2) DEFAULT 0.00,
    transaction_id VARCHAR(100) DEFAULT NULL,
    qr_code_url TEXT DEFAULT NULL,
    due_date DATE DEFAULT NULL,
    paid_at TIMESTAMP NULL DEFAULT NULL,
    note TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_utility_bills_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_utility_bills_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.10. BẢNG GIAO DỊCH THANH TOÁN (payments)
CREATE TABLE payments (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    bill_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    amount DECIMAL(12, 2) NOT NULL,
    payment_method VARCHAR(50) DEFAULT NULL,
    payment_date DATE DEFAULT NULL,
    status ENUM('pending', 'success', 'failed') NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payments_bill FOREIGN KEY (bill_id) REFERENCES utility_bills(id) ON DELETE CASCADE,
    CONSTRAINT fk_payments_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.11. BẢNG YÊU CẦU ĐẶT LỊCH XEM PHÒNG (viewing_requests)
CREATE TABLE viewing_requests (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    room_id BIGINT NOT NULL,
    landlord_id BIGINT DEFAULT NULL,
    visitor_name VARCHAR(150) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    viewing_date DATE NOT NULL,
    viewing_time VARCHAR(50) NOT NULL,
    note TEXT DEFAULT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.12. BẢNG THÔNG BÁO HỆ THỐNG (notifications)
CREATE TABLE notifications (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    boarding_house_id BIGINT DEFAULT NULL,
    title VARCHAR(150) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) DEFAULT 'system',
    link VARCHAR(255) DEFAULT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notifications_house (boarding_house_id),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_notifications_house FOREIGN KEY (boarding_house_id) REFERENCES boarding_houses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.13. BẢNG DANH MỤC TIỆN ÍCH CHUẨN (amenities - Chuẩn hóa 1NF)
CREATE TABLE amenities (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL UNIQUE,
    code VARCHAR(50) NOT NULL UNIQUE,
    icon VARCHAR(50) DEFAULT 'check-circle',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.15. BẢNG LIÊN KẾT BÀI ĐĂNG - TIỆN ÍCH (post_amenities)
CREATE TABLE post_amenities (
    post_id BIGINT NOT NULL,
    amenity_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (post_id, amenity_id),
    CONSTRAINT fk_pa_post FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT fk_pa_amenity FOREIGN KEY (amenity_id) REFERENCES amenities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.16. BẢNG LIÊN KẾT PHÒNG NỘI BỘ - TIỆN ÍCH (room_amenities)
CREATE TABLE room_amenities (
    room_id BIGINT NOT NULL,
    amenity_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_id, amenity_id),
    CONSTRAINT fk_ra_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
    CONSTRAINT fk_ra_amenity FOREIGN KEY (amenity_id) REFERENCES amenities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.17. BẢNG NHẬT KÝ HOẠT ĐỘNG & KIỂM DUYỆT ADMIN / AI (admin_audit_logs)
CREATE TABLE admin_audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    admin_id BIGINT NULL,
    admin_name VARCHAR(150) DEFAULT 'Admin',
    action_type VARCHAR(60) NOT NULL,
    target_type VARCHAR(40) NOT NULL,
    target_id VARCHAR(64) NULL,
    target_label VARCHAR(255) NULL,
    details TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_action (action_type),
    INDEX idx_audit_target (target_type, target_id),
    INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.17. BẢNG DANH MỤC LOẠI PHÒNG HỆ THỐNG (room_types)
CREATE TABLE room_types (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    code VARCHAR(80) NOT NULL UNIQUE,
    description VARCHAR(255) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.18. BẢNG NGƯỜI Ở GHÉP CỦA KHÁCH THUÊ (tenant_roommates - Chuẩn hóa 1NF)
CREATE TABLE tenant_roommates (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NULL,
    id_card VARCHAR(50) NULL,
    hometown VARCHAR(150) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_tenant_id (tenant_id),
    CONSTRAINT fk_roommates_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.20. BẢNG CẤU HÌNH ĐƠN GIÁ DỊCH VỤ NHÀ TRỌ (house_utility_settings)
CREATE TABLE house_utility_settings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    house_id BIGINT NOT NULL UNIQUE,
    electric_rate DECIMAL(10, 2) DEFAULT 3500.00,
    water_rate DECIMAL(10, 2) DEFAULT 15000.00,
    water_unit VARCHAR(16) DEFAULT 'm3',
    internet_fee DECIMAL(10, 2) DEFAULT 100000.00,
    trash_fee DECIMAL(10, 2) DEFAULT 30000.00,
    internet_unit VARCHAR(16) DEFAULT 'room',
    trash_unit VARCHAR(16) DEFAULT 'room',
    payment_due_day INT DEFAULT 25,
    notification_prefs TEXT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_house_id (house_id),
    CONSTRAINT fk_utility_settings_house FOREIGN KEY (house_id) REFERENCES boarding_houses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.21. BẢNG CẤU HÌNH TÀI KHOẢN NGÂN HÀNG VIETQR (house_banking_settings)
CREATE TABLE house_banking_settings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    house_id BIGINT NOT NULL UNIQUE,
    bank_bin VARCHAR(20) DEFAULT '',
    bank_name VARCHAR(100) DEFAULT '',
    bank_account VARCHAR(50) DEFAULT '',
    bank_holder_name VARCHAR(150) DEFAULT '',
    webhook_secret VARCHAR(120) DEFAULT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_banking_settings_house FOREIGN KEY (house_id) REFERENCES boarding_houses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2.22. BẢNG LỊCH SỬ GIAO DỊCH WEBHOOK THANH TOÁN (payment_transactions)
CREATE TABLE payment_transactions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    casso_id BIGINT UNIQUE NOT NULL,
    bill_id BIGINT NULL,
    payment_code VARCHAR(50) NULL,
    amount DECIMAL(12, 2) NOT NULL,
    description TEXT NOT NULL,
    bank_sub_acc_id VARCHAR(50) NULL,
    transaction_time DATETIME NOT NULL,
    raw_payload JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payment_tx_bill FOREIGN KEY (bill_id) REFERENCES utility_bills(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------------------
-- 3. CHỈ MỤC TỐI ƯU TỐC ĐỘ TRUY VẤN (INDEXES)
-- ------------------------------------------------------------------------------
CREATE INDEX idx_users_approval_status ON users(approval_status);
CREATE INDEX idx_rooms_status ON rooms(status);
CREATE INDEX idx_rooms_price ON rooms(price);
CREATE INDEX idx_boarding_houses_city ON boarding_houses(city);
CREATE INDEX idx_posts_status ON posts(status);
CREATE INDEX idx_posts_landlord ON posts(landlord_id);
CREATE INDEX idx_contracts_status ON contracts(status);
CREATE INDEX idx_contracts_tenant_room ON contracts(tenant_id, room_id);
CREATE INDEX idx_utility_bills_month ON utility_bills(month);
CREATE INDEX idx_utility_bills_status ON utility_bills(status);
CREATE INDEX idx_viewing_requests_landlord ON viewing_requests(landlord_id);
CREATE INDEX idx_viewing_requests_status ON viewing_requests(status);
CREATE INDEX idx_notifications_user_unread ON notifications(user_id, is_read);
CREATE INDEX idx_posts_views ON posts(view_count);

-- ------------------------------------------------------------------------------
-- 4. DỮ LIỆU DANH MỤC TIỆN ÍCH CHUẨN (24 TIỆN ÍCH CƠ BẢN)
-- ------------------------------------------------------------------------------
INSERT IGNORE INTO amenities (id, name, code, icon) VALUES
(1, 'Wifi', 'wifi', 'wifi'),
(2, 'Điều hòa', 'ac', 'wind'),
(3, 'Máy giặt', 'washing_machine', 'disc'),
(4, 'Bình nóng lạnh', 'water_heater', 'droplet'),
(5, 'Toilet riêng', 'private_wc', 'check-circle'),
(6, 'Tủ lạnh', 'fridge', 'box'),
(7, 'Gác lửng', 'mezzanine', 'layers'),
(8, 'Chỗ để xe', 'parking', 'shield'),
(9, 'Ban công', 'balcony', 'sun'),
(10, 'Thang máy', 'elevator', 'arrow-up'),
(11, 'Giờ giấc tự do', 'free_hours', 'clock'),
(12, 'Bếp nấu ăn', 'kitchen', 'coffee'),
(13, 'Camera an ninh', 'cctv', 'video'),
(14, 'Bảo vệ 24/7', 'security_247', 'shield'),
(15, 'Khóa vân tay', 'fingerprint_lock', 'key'),
(16, 'Không chung chủ', 'independent', 'home'),
(17, 'Tủ quần áo', 'wardrobe', 'box'),
(18, 'Giường nệm', 'bed', 'moon'),
(19, 'Bàn làm việc', 'desk', 'layout'),
(20, 'Cửa sổ', 'window', 'sun'),
(21, 'Nuôi thú cưng', 'pet_allowed', 'heart'),
(22, 'Sân phơi', 'drying_yard', 'sun'),
(23, 'Tủ bếp', 'kitchen_cabinet', 'box'),
(24, 'Tivi', 'tv', 'tv');
