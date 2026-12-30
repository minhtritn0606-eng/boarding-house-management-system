# Sổ Tay Câu Lệnh Build & Deploy Production

Tài liệu tổng hợp nhanh toàn bộ câu lệnh thường dùng để **cập nhật code, rebuild Docker trên VPS Azure, build file Android `.apk`, sao lưu/khôi phục MySQL và kiểm tra log** cho hệ thống **Boarding House Management System**.

---

## Thông tin triển khai hiện tại
- **Web Production:** `https://boardinghouse.me`
- **Backend API:** `https://api.boardinghouse.me/api`
- **Kiểm tra sức khỏe API:** `https://api.boardinghouse.me/health`
- **VPS Azure SSH:** `ssh azureuser@48.193.43.248`
- **Thư mục mã nguồn trên VPS:** `/opt/boarding-house`
- **File cấu hình môi trường trên VPS:** `/opt/boarding-house/.env.prod` *(không commit lên GitHub)*

---

## 1. Kiểm thử trên máy Windows trước khi đẩy code *(Khuyên chạy trước mỗi lần deploy)*

Mở PowerShell tại `C:\Users\ASUS\boarding-house-management-system`:

```powershell
# Chạy bộ unit test Backend
npm --prefix backend test

# Kiểm tra biên dịch TypeScript & build Web
npm --prefix web run build

# Kiểm tra TypeScript Mobile
.\mobile\node_modules\.bin\tsc.cmd -p mobile\tsconfig.json --noEmit
```

Đẩy code mới lên GitHub:

```powershell
git add .
git commit -m "Mo ta ngan gon thay doi"
git push origin main
```

---

## 2. Rebuild & Cập nhật trên VPS Azure *(Không giới hạn số lần)*

### Bước 1: Đăng nhập SSH vào VPS *(từ PowerShell máy Windows)*
```powershell
ssh azureuser@48.193.43.248
```

### Bước 2: Kéo code mới nhất từ GitHub
```bash
cd /opt/boarding-house
git pull origin main
```

### Bước 3: Chọn lệnh rebuild đúng phần bạn vừa sửa *(nhanh và gọn nhất)*

- **Chỉ sửa Web (`web/`):** *(~20–30 giây)*
  ```bash
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build caddy
  ```

- **Chỉ sửa Backend (`backend/`):** *(~15–20 giây)*
  ```bash
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build backend
  ```

- **Sửa cả Web và Backend:**
  ```bash
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build backend caddy
  ```

- **Chỉ sửa AI Service (`ai-service/`):** *(~2–4 phút)*
  ```bash
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build ai-service
  ```

- **Rebuild lại toàn bộ hệ thống (Web + Backend + AI):**
  ```bash
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
  ```

- **Trường hợp sửa `.env.prod` (không đổi code):**
  ```bash
  nano /opt/boarding-house/.env.prod
  sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --force-recreate backend caddy
  ```

---

## 3. Build lại Mobile Android `.apk` *(Expo EAS Cloud — giới hạn 30 lượt/tháng gói Free)*

> **Lưu ý:** Nếu bạn chỉ sửa Backend, Web hoặc AI Service thì **KHÔNG cần build lại `.apk`**. Chỉ chạy bước này khi có thay đổi trong thư mục `mobile/`.

Mở PowerShell tại `C:\Users\ASUS\boarding-house-management-system`:

```powershell
# Đăng nhập Expo (nếu chưa đăng nhập)
eas login

# Vào thư mục mobile và chạy build file .apk
cd mobile
eas build --platform android --profile preview
```

- File cấu hình URL API đang nằm tại `mobile/eas.json` (`https://api.boardinghouse.me/api`).
- Khi build xong (~10–15 phút), mở link hoặc quét mã QR trên terminal để tải `.apk` cài đè lên máy Android.
- Chạy test nhanh trên máy trước khi chốt build `.apk`:
  ```powershell
  cd mobile
  npx expo start
  ```

---

## 4. Kiểm tra trạng thái & Xem log trên VPS

Chạy trong thư mục `/opt/boarding-house` trên SSH VPS:

```bash
# Xem trạng thái tất cả container (cả 4 phải ở trạng thái Up / healthy)
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml ps

# Xem 50 dòng log mới nhất của từng dịch vụ
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=50 backend
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=50 ai-service
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=50 caddy
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs --tail=50 mysql

# Theo dõi log realtime (bấm Ctrl + C để thoát)
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs -f backend ai-service

# Kiểm tra sức khỏe AI Service (OCR + Chatbot NLP) từ bên trong container
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec ai-service \
  python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health').read().decode())"

# Kiểm tra sức khỏe Backend từ bên trong VPS
curl -s https://api.boardinghouse.me/health
```

---

## 5. Sao lưu (Backup) & Khôi phục (Restore) CSDL MySQL

### A. Chép dữ liệu từ máy Windows local lên VPS

1. **Xuất file SQL chuẩn UTF-8 trên máy Windows:**
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe" -u root -p `
     --default-character-set=utf8mb4 --no-create-db --single-transaction --set-gtid-purged=OFF `
     --result-file="C:\Users\ASUS\boarding-house-management-system\backup_prod.sql" boarding_house_db
   ```
2. **Tải file lên VPS:**
   ```powershell
   scp "C:\Users\ASUS\boarding-house-management-system\backup_prod.sql" azureuser@48.193.43.248:/opt/boarding-house/
   ```
3. **Nạp vào MySQL Docker trên VPS:**
   ```bash
   cd /opt/boarding-house
   set -a && source .env.prod && set +a
   sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T mysql \
     mysql --default-character-set=utf8mb4 -u root -p"$MYSQL_ROOT_PASSWORD" "$DB_NAME" < backup_prod.sql
   rm -f backup_prod.sql
   ```

### B. Tạo bản sao lưu trực tiếp trên VPS *(rất nên làm trước ngày bảo vệ)*
```bash
cd /opt/boarding-house
set -a && source .env.prod && set +a
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T mysql \
  mysqldump --default-character-set=utf8mb4 --no-create-db --single-transaction \
  -u root -p"$MYSQL_ROOT_PASSWORD" "$DB_NAME" > backup_vps_$(date +%Y%m%d_%H%M).sql
```

### C. Khôi phục lại từ 1 file backup trên VPS
```bash
cd /opt/boarding-house
set -a && source .env.prod && set +a
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T mysql \
  mysql --default-character-set=utf8mb4 -u root -p"$MYSQL_ROOT_PASSWORD" "$DB_NAME" < ten_file_backup.sql
```

---

## 6. Dọn rác Docker & Bảo trì VPS

```bash
# Kiểm tra dung lượng ổ cứng và RAM đang dùng
df -h
free -h

# Dọn image cũ & build cache sau nhiều lần rebuild (AN TOÀN — KHÔNG xóa dữ liệu MySQL hay SSL)
sudo docker image prune -f && sudo docker builder prune -f

# Khởi động lại nhanh 1 dịch vụ nếu cần
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml restart backend
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml restart ai-service
```

> **Cảnh báo:** Tuyệt đối **KHÔNG** chạy `docker compose down -v` hoặc `docker system prune --volumes` trên VPS vì cờ `-v` / `--volumes` sẽ xóa toàn bộ dữ liệu MySQL và chứng chỉ HTTPS!
