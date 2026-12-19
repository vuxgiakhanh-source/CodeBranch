# Ghi luồng thực thi với CodeBranch

Mở **Ghi luồng thực thi** trong thanh bên trái, chọn môi trường và sao chép lệnh vào PowerShell. Lệnh chạy chương trình thật bằng quyền của bạn. Chọn môi trường kiểm thử và dữ liệu mẫu.

Trong **Lịch sử chạy**, chọn **Thực thi** của đúng dự án. Cột phải xếp theo thứ tự bắt đầu. Đường nối biểu thị quan hệ gọi, hai nhánh cùng cha có thể chạy nối tiếp hoặc đồng thời. Bấm tên hàm để xem dữ liệu đầu vào, kết quả, nơi gọi và các hàm con. Các lượt đang mở cập nhật định kỳ. Mở lại lượt đã lưu để xem sau.

## Python

Chạy từ thư mục dự án bằng Python của dự án. Dùng --root nếu thư mục hiện tại khác thư mục gốc.

    python D:/CodeBranch/trace_run.py --start main -- main.py
    python D:/CodeBranch/trace_run.py --module pytest -q tests/test_math.py

Bỏ --start để thu cả những hàm khác. Khi đặt --start, chỉ thu hàm có tên này và lời gọi con trong phạm vi ghi. Dùng --title để đặt tên. Ví dụ chạy từ backend của Vision Education với môi trường đã có pytest

    python D:/CodeBranch/trace_run.py --root .. --start test_late_entry_is_cut_at_close_not_extended --title "Hạn nộp khi vào thi muộn" --module pytest -q --noconftest -p no:cacheprovider tests/test_exam_domain.py::test_late_entry_is_cut_at_close_not_extended

Bộ ghi dùng sys.setprofile cho tiến trình Python hiện tại và luồng mới của threading. Không theo dõi mã C, tiến trình con hoặc tự nối hai phần qua hàng đợi hay HTTP. Hàm bị tạm dừng khi yield có thể chưa có kết quả. Thời gian tính cả khoảng chờ và chi phí ghi.

## Node.js

Bọc từng hàm cần xem trong tệp định nghĩa nó. Ví dụ CommonJS

    const {trace} = require('D:/CodeBranch/trace_node.cjs')
    const twice = trace(__filename, function twice(x) { return x * 2 }, ['x'])
    const main = trace(__filename, async function main(n) {
      return twice(n)
    }, ['n'])
    main(9)

    python D:/CodeBranch/trace_run.py --node -- main.js

Với ES modules, nhập module CommonJS bằng default import và truyền import.meta.url thay __filename. Đối số thứ tư là số dòng tùy chọn. Tên tham số do bên tích hợp cung cấp. Chỉ dùng cho hàm thông thường hoặc async, không dùng với constructor hay generator. Quan hệ gọi là ngữ cảnh cha gần nhất đã bọc trong tiến trình chính. Không hỗ trợ nhiều worker ghi chung.

## Giới hạn và dữ liệu

Mỗi lần thu tối đa 500 lời gọi. Chỉ ghi đường dẫn trong dự án. Dữ liệu nằm trong SQLite tại %LOCALAPPDATA%/CodeBranch/history. Bộ ghi ẩn chuỗi, đối tượng và giá trị có tên khớp mẫu nhạy cảm. Số, boolean, ngày giờ Python, tên hàm, tên tham số và đường dẫn vẫn có thể chứa thông tin riêng tư. Không dùng dữ liệu thật nhạy cảm. Lượt bị buộc dừng có thể thiếu phần cuối. Không thể dựng giá trị thực thi của các lượt trước khi bật ghi.

## Quan sát trang web trong lượt thử

Mở **Thử website**, nhập địa chỉ trang trên máy chủ local và chọn **Chạy thử**. CodeBranch mở đường dẫn đã nhập trên Edge ở hai kích thước. Kết quả trong từng lượt hiện điều hướng trang chính, các yêu cầu fetch/XHR, phản hồi hoặc yêu cầu thất bại và ngoại lệ JavaScript chưa được bắt. Công cụ chỉ cho phép các phương thức đọc trong lượt quan sát và giữ kết quả trong màn hình hiện tại.

Để xác nhận một nhánh đã bắt lỗi trong bản thử, ứng dụng có thể phát sự kiện ngay bên trong khối catch. Dùng nhãn cố định cho nhánh, tránh đưa thông báo lỗi, định danh người dùng hoặc dữ liệu từ phản hồi vào nhãn.

```js
window.dispatchEvent(new CustomEvent('codebranch:catch', { detail: 'exam.refresh' }))
```

Mã HTTP lỗi chỉ xác nhận phản hồi quan sát được. Muốn biết hàm nào thực sự chạy trong backend, cần ghi ở tiến trình backend và có định danh liên kết với yêu cầu tương ứng.

## Liên kết với một tác vụ AI

Trong Luồng AI, chọn một thao tác thuộc tác vụ đã lưu. Mở **Ghi luồng thực thi** và đánh dấu **Liên kết với tác vụ AI**. Kiểm tra mã tác vụ trước khi sao chép lệnh. Tùy chọn này sinh tham số `--ai-run` trước `--` với mã lượt AI đầy đủ trong cùng dự án. Lệnh chạy chương trình thật và có thể thay đổi dữ liệu. Bỏ dấu chọn để ghi độc lập.

Python và Node.js hỗ trợ liên kết cấp tác vụ. Để xem các lượt liên kết, mở tầng Thực thi và dùng danh sách chuyển lượt. Python lưu tên đầy đủ của hàm và SHA-256 của tệp trên đĩa ở lần ghi đầu tiên trong lượt có liên kết. Khi bản ghi sửa có cùng phiên bản, đường dẫn và hàm, CodeBranch có thể đối chiếu hai chiều. Nếu tệp được sửa khi chương trình đã nạp mã, dấu vân tay trên đĩa chưa đủ xác định bytecode trong bộ nhớ. Không suy diễn độ bao phủ kiểm thử từ liên kết này.
