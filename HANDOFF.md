# Bàn giao: SNM demo v4.2 lên Vercel

## App này là gì

"Bản đồ thẩm quyền SNM" là trang demo tương tác cho phương pháp MFM › GNM › SNM: nhìn bằng mắt các tham số của ngân hàng do ai đặt, ai giới hạn, AI được chỉnh trong biên nào, và truy một kết quả về luật MFM thuộc GNM nào.

- Phiên bản: v4.2 (bản 3D có vòng sát biên, mũi tên đổi kỳ, dấu đỏ vi phạm, nút "Chỉ làm nổi điểm cần nhìn", chuyển VI / EN).
- Dữ liệu: **toàn bộ là dữ liệu mẫu của "Bank X"**, viết sẵn trong file. Không có dữ liệu ngân hàng thật, không gọi API nào.
- Kỹ thuật: một file HTML tĩnh duy nhất, tự chứa JavaScript và CSS. Không cần build, không cần Node, không cần biến môi trường.
- Bên ngoài duy nhất: phông chữ từ Google Fonts. Nếu không tải được, trang vẫn chạy với phông dự phòng.
- Lựa chọn ngôn ngữ được nhớ trong localStorage của trình duyệt (khóa `snm-lang`).

## Cấu trúc thư mục

```
snm-vercel/
├── index.html    trang SNM v4.2 (giống hệt bản đang chạy trên Claude)
├── vercel.json   cấu hình tĩnh: URL gọn, chặn máy tìm kiếm lập chỉ mục
├── robots.txt    chặn máy tìm kiếm
└── HANDOFF.md    file này
```

Mã kiểm tra của `index.html` (SHA-256), để đối chiếu sau khi giải nén:

```
b30da5f940854c829c0ad426aa6ea2f7ddb7b5aaaf71df23532e854e34a293cc
```

## Trước khi deploy

- Trang trên Vercel mặc định **ai có link cũng xem được**. Trang chỉ có dữ liệu mẫu, nhưng mô tả cách tổ chức thẩm quyền tham số. Nếu chỉ muốn nội bộ xem, bật **Vercel Authentication** hoặc **Password Protection** trong Settings › Deployment Protection của project.
- `vercel.json` và `robots.txt` đã chặn Google lập chỉ mục, nhưng không chặn người có link.

## Cách 1: Vercel CLI (nhanh nhất)

Cần Node.js 18 trở lên và một tài khoản Vercel.

```bash
cd snm-vercel
sha256sum index.html            # so với mã ở trên
npx vercel login                # đăng nhập tài khoản Vercel
npx vercel                      # lần đầu: tạo project, trả lời các câu hỏi bên dưới
npx vercel --prod               # đưa lên bản chính thức
```

Khi `npx vercel` hỏi:

| Câu hỏi | Trả lời |
|---|---|
| Set up and deploy? | Yes |
| Which scope? | tài khoản hoặc team của anh |
| Link to existing project? | No |
| Project name | `snm-demo` (hoặc tên khác) |
| In which directory is your code located? | `./` |
| Want to modify these settings? | No (Vercel tự nhận là trang tĩnh, không có build) |

Lệnh cuối in ra link dạng `https://snm-demo.vercel.app`.

## Cách 2: Import từ Git (GitHub, GitLab, Bitbucket)

1. Tạo một repo mới (nên để private), đẩy nguyên 4 file trong `snm-vercel/` lên nhánh `main`, ở thư mục gốc của repo.
2. Vào vercel.com › Add New › Project › Import repo vừa tạo.
3. Cấu hình:
   - Framework Preset: **Other**
   - Root Directory: `./` (hoặc tên thư mục nếu để file trong thư mục con)
   - Build Command: để trống
   - Output Directory: để trống
   - Install Command: để trống
4. Bấm Deploy. Mỗi lần đẩy commit mới lên `main`, Vercel tự deploy lại.

## Kiểm tra sau khi deploy

1. Mở link, trang mở ở màn "Bản đồ SNM" với không gian 3D.
2. Góc phải thanh trên có hai nút **VI | EN**. Bấm EN, toàn bộ chữ chuyển sang tiếng Anh; tải lại trang vẫn giữ EN.
3. Kéo để xoay 3D, bấm một bảng GNM để bung các điểm luật MFM.
4. Bấm nút **"Chỉ làm nổi điểm cần nhìn"** dưới 3D, các điểm không có tín hiệu mờ đi.
5. Mở trên iPhone, kiểm tra nút VI | EN vẫn nằm trong màn hình.
6. Mở công cụ nhà phát triển (Console), không có lỗi đỏ.

## Cập nhật bản mới sau này

Thay `index.html` bằng bản mới rồi chạy lại `npx vercel --prod` (cách 1) hoặc đẩy commit mới (cách 2). Không có file nào khác cần đổi.

## Không có trong gói này

- Không có kết nối API tới backend ngân hàng. Việc nối dữ liệu thật theo "Kế hoạch go-live SNM" là phần làm sau.
- Không có tài khoản, mật khẩu hay khóa bí mật nào.
