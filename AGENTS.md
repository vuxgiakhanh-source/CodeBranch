# Hướng dẫn làm việc với CodeBranch

Đọc [CONTEXTS.md](CONTEXTS.md) để nắm kiến trúc, các quyết định giao diện và ví dụ kiểm tra trên máy này. Trước khi báo kết quả mỗi công việc, luôn cập nhật cả hai tệp theo thứ tự sau.

1. Cập nhật `CONTEXTS.md` với việc đã làm, quyết định, kiểm tra và phần còn mở. Ghi rõ nếu chưa kiểm tra.
2. Cập nhật `AGENTS.md` với quy ước mới và mục bàn giao cho lần tiếp theo. Thay nội dung bàn giao cũ để giữ tệp ngắn gọn.
3. Đọc lại hai tệp để kiểm tra tính nhất quán. Chỉ cần một lượt cập nhật cho mỗi công việc, kể cả khi công việc chỉ sửa tài liệu.

## Phối hợp nhiều AI

- Đọc mục Định hướng đã thống nhất và Bàn giao cho nhiều AI trong `CONTEXTS.md` trước khi sửa. Đây là tài liệu chung giữa các phiên và công cụ. Phân biệt mục tiêu, tính năng đã có và kết quả đã kiểm chứng.
- Kiểm tra thay đổi đang có trước khi sửa. Giữ phần của người khác. Đọc lại tệp mới nhất trước khi ghi bàn giao, hợp nhất các cập nhật song song và tránh đưa dữ liệu nhạy cảm vào tài liệu.
- Giữ bốn góc nhìn của cùng tác vụ đồng bộ hai chiều khi có căn cứ. Tách Hoạt động AI và Thực thi chương trình trong tầng Thực thi. Ưu tiên giữ lựa chọn của người dùng khi sự kiện mới đến.
- Phân biệt nguồn AI, dự án, phiên, tác vụ, agent, phiên bản mã và lượt chạy. Không gán thay đổi theo tên tệp hay thời gian gần nhau. Kiểm tra trường hợp nhiều AI cùng sửa một hàm.
- Nêu rõ bằng chứng cho đã viết, đã chạy, đã kiểm thử và có lỗi. Đánh dấu chưa kiểm chứng nếu thiếu bằng chứng. Không suy diễn đường đi, kết quả kiểm thử hay mức hoàn thành.
- Khi sửa Chat, kiểm tra đúng phiên và phân biệt hàng chờ với phản hồi. Không tự gửi thử, gửi lại, xóa hoặc kích hoạt tin chờ. Khi đổi phiên bản CLI, kiểm tra khả năng đọc hàng đợi và danh sách phiên.

## Bàn giao gần nhất

19/12/2026 xem Nối PhoneStack, overload Export và WebSocket cuối CONTEXTS.md. Đã xác minh 9 tuyến PhoneStack, hai chữ ký Export và đường gửi WebSocket tới handler. Khi nối mạng tĩnh cần codec, loại gói và đăng ký máy chủ khớp. Còn phản hồi WebSocket, record pattern/phụ thuộc Lena và bằng chứng chạy thật. Build, 81 test JS, 53 test Python và desktop smoke đạt.

## Làm việc với người dùng

- Trao đổi bằng tiếng Việt, ngắn gọn. Khi sửa giao diện, mở đúng màn hình hoặc lượt chạy người dùng muốn xem.
- **Giữ tối đa hai cửa sổ CodeBranch.** Ưu tiên dùng lại cửa sổ sẵn có. Nếu cần mở cửa sổ thứ ba, đóng một bản xem thử cũ trước. Giữ nguyên cửa sổ đang làm việc và nội dung chưa gửi của người dùng.
- Phân biệt bản chạy từ mã nguồn với bản đóng gói. Nêu rõ bản đã kiểm tra và những phần chưa xác minh.

## Khi sửa sơ đồ

- Giữ liên kết Nghiệp vụ → Thực thi → Kiến trúc → Mã nguồn theo bước đang chọn. Chỉ hiện tiến độ có căn cứ đo lường. Chỉ gắn yêu cầu khi khớp lượt hội thoại. Kiểm thử cùng tác vụ chưa chứng minh một bước đúng nghiệp vụ.
- Ưu tiên nền trắng và xám nhạt, viền mảnh, góc 6–8 px, Inter cho giao diện và JetBrains Mono cho mã. Dùng xanh dương cho đang chạy, xanh lá cho thành công, cam cho chờ và đỏ cho lỗi.

- Giữ hướng đọc từ trên xuống, chữ dễ đọc, đường nối ngắn. Với luồng lớn, cho phép cuộn, lọc hoặc thu nhánh. Kiểm tra cả lúc bảng chi tiết mở.
- Dùng quan hệ `parentCall` để nối hàm cha và con. Dùng `order` cho thứ tự bắt đầu. Các nhánh cùng cha chưa đủ để kết luận chúng chạy song song.
- Tách dữ liệu ghi được khỏi diễn giải theo mã hiện tại. Giữ nguyên các giá trị đã ẩn. Khi thiếu dữ liệu, ghi rõ giới hạn quan sát.
- Dùng lịch sử đã lưu khi xem lại luồng. Ghi một lượt mới có thể thực thi chương trình và thay đổi dữ liệu của dự án được theo dõi.

## Build và kiểm tra

Chạy PowerShell tại thư mục gốc dự án. Sửa `flow.jsx`, `engineering.jsx`, `activity.mjs` hoặc `flow-theme.css` rồi chạy `npm run build`. Script tạo lại `flow.js`, `flow.css` và `THIRD_PARTY_NOTICES.txt`. Sửa trực tiếp các tệp sinh ra sẽ mất thay đổi khi build lại.

Chọn các kiểm tra phù hợp với phần đã sửa.

```powershell
node --check app.js
node --test activity.test.mjs
.\.venv\Scripts\python.exe -m unittest test_contract test_runtime test_server
.\.venv\Scripts\python.exe desktop.py --smoke-test
Get-Item "$env:LOCALAPPDATA\CodeBranch\smoke.txt" | Select-Object LastWriteTime
Get-Content "$env:LOCALAPPDATA\CodeBranch\smoke.txt" -Encoding utf8
```

Kiểm tra thời gian sửa của `smoke.txt` thuộc lần chạy vừa rồi và nội dung là `OK`. Nếu có traceback, đọc lỗi dù tiến trình đã thoát bình thường.

Khi sửa bốn tầng, thử lọc từng lượt, chọn một bước, mở hàm tương ứng rồi quay lại Nghiệp vụ. Kiểm tra các tầng không đè lên nhau và nhánh được chọn khớp với bản ghi.





