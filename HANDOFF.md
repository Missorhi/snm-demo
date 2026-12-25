# Bàn giao: SNM 5.0

Bản đồ thẩm quyền SNM. Hệ thống độc lập: máy chủ, database, người dùng và khoá riêng. Chỉ đọc hệ thống khác, không ghi.

| Đường dẫn | Là gì |
|---|---|
| `/` | Bản đồ mẫu Bank X, dữ liệu giả định, không cần đăng nhập (như bản 4.2) |
| `/live` | Dữ liệu thật: theo dõi, cấu hình kết nối, người dùng. Cần đăng nhập |
| `/api/*` | Máy chủ, một hàm `api/snm.js` |

## Cấu trúc

- `api/snm.js`: đăng nhập, quyền, kết nối, nguồn. `api/_out.js`: gọi ra ngoài (chỉ GET, chặn mạng nội bộ, không theo chuyển hướng). `api/_read.js`: đọc và hiểu dữ liệu theo khai báo trên màn hình. `api/_view.js`: số liệu và luật thay đổi bất thường. `api/_db.js`: PostgreSQL, tự tạo bảng.
- `server.js`: chạy ngoài Vercel. `tests/`: hai bộ thử.

## Biến môi trường

| Biến | Để làm gì |
|---|---|
| `DATABASE_URL` | PostgreSQL riêng của SNM. Nối Neon trong Vercel thì có sẵn |
| `SNM_SECRET` | Từ 24 ký tự. Mã hoá khoá kết nối, và dùng một lần để tạo người quản trị. Đổi giá trị thì phải nhập lại khoá |

Thiếu một trong hai thì `/live` hiện phần còn thiếu, bản đồ mẫu vẫn chạy.

## Đọc dữ liệu

Không có hệ thống nào được khai sẵn trong mã. Chủ SNM tạo kết nối, rồi khai đường dẫn và vị trí từng trường (có nút điền theo mẫu BDE). SNM lưu vị trí đọc cùng lúc với dữ liệu, nên mất kết nối thì đọc tiếp, không sót, không trùng. Trang `/live` có hai nút Tắt và Live, mở trang luôn là Tắt (chỉ xem số đã lưu). Bật Live thì đọc mỗi 30 giây. Tab bị ẩn hoặc 10 phút không chạm thì nghỉ, để database miễn phí được ngủ; lần xem sau đọc bù.

Luật thay đổi bất thường: so tỷ lệ 7 ngày gần nhất với 28 ngày trước đó, báo khi |z| > 4 và lệch từ 3 điểm phần trăm, mỗi bên từ 20 quyết định.

## Test

```bash
npm install
DATABASE_URL=postgres://…/<database_trong> node tests/server.test.js
BDE=../bde DATABASE_URL=…/<trong_1> BDE_DATABASE_URL=…/<trong_2> python3 tests/guide.py   # nối với BDE thật qua màn hình
```

## Chưa có

- Số liệu thật chưa vẽ lên bản đồ 3D, mới ở dạng bảng và biểu đồ theo GNM.
- Chưa đặt thời hạn lưu dữ liệu.
