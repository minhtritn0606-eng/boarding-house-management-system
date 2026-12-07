"""
Sinh tập dữ liệu chuẩn hóa thị trường phòng trọ TP. Đà Nẵng để huấn luyện:
1. room_prices_danang.csv  (~450 dòng) -> Mô hình dự đoán giá thuê & phát hiện phá giá
2. moderation_posts.csv    (~260 dòng) -> Mô hình phân loại tin hợp lệ vs spam/lừa đảo
"""
import csv
import os
import random

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
random.seed(42)

# Mặt bằng giá cơ sở theo 7 quận/huyện Đà Nẵng (VNĐ/tháng cho phòng đơn ~18m2 cơ bản)
DISTRICT_BASE_PRICE = {
    "Hải Châu": 2800000,
    "Sơn Trà": 2700000,
    "Thanh Khê": 2500000,
    "Ngũ Hành Sơn": 2350000,
    "Liên Chiểu": 1950000,
    "Cẩm Lệ": 2050000,
    "Hòa Vang": 1550000,
}

ROOM_TYPE_MULTIPLIER = {
    "shared": 0.62,
    "private": 1.00,
    "double": 1.22,
    "studio": 1.48,
    "house": 2.35,
}


def build_price_dataset():
    rows = []
    districts = list(DISTRICT_BASE_PRICE.keys())
    room_types = list(ROOM_TYPE_MULTIPLIER.keys())

    for _ in range(450):
        district = random.choice(districts)
        room_type = random.choices(room_types, weights=[12, 42, 16, 22, 8], k=1)[0]

        if room_type == "shared":
            area = random.randint(12, 22)
        elif room_type == "private":
            area = random.randint(13, 28)
        elif room_type == "double":
            area = random.randint(18, 32)
        elif room_type == "studio":
            area = random.randint(24, 42)
        else:
            area = random.randint(45, 90)

        has_ac = 1 if random.random() < (0.9 if room_type in ("studio", "house") else 0.72) else 0
        has_mezzanine = 1 if (room_type in ("private", "double", "studio") and random.random() < 0.55) else 0
        has_fridge = 1 if random.random() < (0.85 if room_type in ("studio", "house") else 0.45) else 0
        has_washer = 1 if random.random() < 0.65 else 0
        amenities_count = random.randint(2, 12) + has_ac + has_mezzanine + has_fridge + has_washer

        base = DISTRICT_BASE_PRICE[district] * ROOM_TYPE_MULTIPLIER[room_type]
        area_bonus = (area - 18) * 55000
        feature_bonus = (
            has_ac * 320000
            + has_mezzanine * 220000
            + has_fridge * 180000
            + has_washer * 120000
            + amenities_count * 45000
        )
        noise = random.uniform(-220000, 220000)
        price = max(800000, round((base + area_bonus + feature_bonus + noise) / 50000) * 50000)

        rows.append({
            "district": district,
            "area": area,
            "room_type": room_type,
            "amenities_count": amenities_count,
            "has_ac": has_ac,
            "has_mezzanine": has_mezzanine,
            "has_fridge": has_fridge,
            "has_washer": has_washer,
            "price": int(price),
        })

    out_path = os.path.join(BASE_DIR, "room_prices_danang.csv")
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    print(f"Generated {len(rows)} rows -> {out_path}")


def build_moderation_dataset():
    valid_templates = [
        "Phòng trọ mới xây gần ĐH Bách Khoa, có gác lửng, điều hòa, wifi tốc độ cao, giờ giấc tự do.",
        "Cho thuê phòng khép kín đường Lê Trung Đình Ngũ Hành Sơn, an ninh camera 24/7, chỗ để xe rộng.",
        "Phòng studio full nội thất gần biển Mỹ Khê Sơn Trà, ban công thoáng mát, máy giặt riêng.",
        "Phòng trọ sinh viên giá hợp lý quận Liên Chiểu, sạch sẽ, không chung chủ, gần chợ Hòa Khánh.",
        "Cho thuê căn hộ mini Hải Châu trung tâm, đầy đủ giường nệm, tủ lạnh, bếp nấu ăn riêng biệt.",
        "Phòng đôi rộng 25m2 quận Thanh Khê, ở được 2-3 bạn, có điều hòa, bình nóng lạnh, sân phơi.",
        "Phòng trọ Cẩm Lệ yên tĩnh, phù hợp người đi làm, khóa vân tay an toàn, điện nước giá hợp lý.",
        "Chính chủ cho thuê phòng trọ đường Nguyễn Lương Bằng, gần ĐH Sư Phạm, thoáng mát sạch đẹp.",
        "Cho thuê phòng có ban công cửa sổ lớn, ánh sáng tự nhiên, đầy đủ nội thất cơ bản, vào ở ngay.",
        "Phòng trọ khu vực Hòa Hải gần FPT và VKU, wifi mạnh, có chỗ để xe miễn phí, khu dân cư an ninh.",
        "Phòng đơn 18m2 trung tâm quận Hải Châu, tiện đi làm đi học, vệ sinh khép kín, máy lạnh mới.",
        "Tìm bạn ở ghép phòng rộng 28m2 gần ĐH Kinh Tế, chia đều tiền phòng điện nước, ưu tiên sạch sẽ.",
        "Cho thuê nhà nguyên căn 2 tầng quận Sơn Trà, 2 phòng ngủ, phù hợp gia đình nhỏ hoặc nhóm sinh viên.",
        "Phòng trọ mới sơn sửa sạch sẽ đường Ngô Quyền, có thang máy, bảo vệ 24/7, giờ giấc thoải mái.",
        "Phòng gác lửng cao ráo không đụng đầu, có kệ bếp nấu ăn, tủ quần áo, khu vực không ngập nước.",
    ]

    spam_scam_templates = [
        "GIÁ SỐC 300K FULL NỘI THẤT TRUNG TÂM HẢI CHÂU CHUYỂN CỌC GIỮ CHỖ NGAY KẺO HẾT!!!",
        "Cho thuê phòng 5 sao miễn phí điện nước chỉ 200k/tháng, cọc trước 500k qua tài khoản mới cho xem phòng.",
        "Vay tiền nhanh lãi suất 0% giải ngân trong 5 phút liên hệ zalo 0999888777 không cần thế chấp.",
        "Tuyển cộng tác viên bán hàng online tại nhà lương 15 triệu/tháng không cần kinh nghiệm ib ngay.",
        "Phòng siêu rẻ 100k trung tâm Đà Nẵng, ai chuyển khoản cọc trước giữ phòng trước không xem trực tiếp.",
        "asdfghjkl qwertyy test thu bai dang 1234567890 aaaaaa bbbbbb cccccc.",
        "Bán sim số đẹp, nhận chạy quảng cáo facebook giá rẻ, tăng like follow uy tín toàn quốc.",
        "CHO THUÊ PHÒNG VIP 400K CÓ HỒ BƠI RIÊNG!!! CLICK LINK BIT.LY/NHANQUA ĐỂ ĐĂNG KÝ NGAY.",
        "Cần tiền gấp chuyển cọc giữ phòng 1 triệu trước khi đến xem, cam kết hoàn tiền nếu không ưng.",
        "Game bài đổi thưởng nổ hũ uy tín nạp rút 1:1 tặng ngay 100k cho tân thủ đăng ký mới.",
        "Phòng đẹp giá 0 đồng chỉ cần đóng phí môi giới 300k trước khi dẫn đi xem nhà.",
        "Đầu tư chứng khoán tài chính lợi nhuận 30%/tuần cam kết không rủi ro liên hệ telegram.",
        "test test test 123 123 abc xyz kiểm tra hệ thống đăng bài thử.",
        "Phòng giá rẻ bất ngờ 350k full đồ gần biển, nhắn zalo chuyển cọc ngay vì nhiều người hỏi.",
        "Nhận làm bằng đại học chứng chỉ tiếng anh lấy nhanh trong ngày bảo mật tuyệt đối.",
    ]

    streets = [
        "Lê Duẩn", "Nguyễn Văn Linh", "Ngô Quyền", "Lê Trung Đình", "Nguyễn Lương Bằng",
        "Tôn Đức Thắng", "Hàm Nghi", "Phan Tứ", "Châu Thị Vĩnh Tế", "Trần Đại Nghĩa",
    ]
    extras_valid = [
        "Liên hệ xem phòng trực tiếp.", "Ưu tiên sinh viên và người đi làm.",
        "Hợp đồng rõ ràng minh bạch.", "Có thể dọn vào ở ngay trong tuần.",
        "Chủ trọ thân thiện hỗ trợ nhiệt tình.",
    ]
    extras_spam = [
        "NHANH TAY SỐ LƯỢNG CÓ HẠN!!!", "Inbox zalo chuyển cọc ngay.",
        "Cam kết rẻ nhất thị trường 100%.", "Liên hệ gấp trong hôm nay.",
        "Miễn trung gian chuyển khoản trước.",
    ]

    rows = []
    # 135 valid rows
    for i in range(135):
        base = valid_templates[i % len(valid_templates)]
        street = random.choice(streets)
        extra = random.choice(extras_valid)
        rows.append({"text": f"{base} Khu vực đường {street}. {extra}", "label": 0})

    # 135 spam/scam rows
    for i in range(135):
        base = spam_scam_templates[i % len(spam_scam_templates)]
        extra = random.choice(extras_spam)
        rows.append({"text": f"{base} {extra}", "label": 1})

    random.shuffle(rows)
    out_path = os.path.join(BASE_DIR, "moderation_posts.csv")
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["text", "label"])
        writer.writeheader()
        writer.writerows(rows)
    print(f"Generated {len(rows)} rows -> {out_path}")


if __name__ == "__main__":
    build_price_dataset()
    build_moderation_dataset()
