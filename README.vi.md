# CodeBranch

**[Hướng dẫn từ A đến Z bằng tiếng Việt · 29 ảnh thao tác trong app](docs/HUONG-DAN.md)**

[English](README.md) · **Tiếng Việt** · [Giấy phép MIT](LICENSE)

CodeBranch là ứng dụng Windows giúp bạn giao việc cho AI, xem mã đã đổi theo từng prompt và đối chiếu kết quả chạy hoặc kiểm thử. Từ **Chat → Trước / Sau → Kết quả**, bạn có thể mở từng bước để xem nghiệp vụ, hoạt động AI, kiến trúc và mã nguồn.

[Chạy trên máy mới](#chạy-trên-máy-mới) · [Thử với dự án mẫu](#thử-với-dự-án-mẫu) · [Thử website](#thử-website-từ-một-lượt-sửa) · [Ghi thực thi](RUNTIME.md) · [Kiểm thử](#kiểm-thử) · [Chuẩn bị đưa lên Git](PUBLISHING.md)

## Chạy trên máy mới

Cài Git, Python 3.12 có Python Launcher, Node.js kèm npm và Microsoft Edge WebView2 Runtime. Môi trường kiểm tra trên Windows dùng Python 3.12.10, Node.js 24.19 và npm 11.17. Mở PowerShell tại nơi bạn muốn lưu dự án. Nếu đã clone, mở thư mục gốc và bỏ qua hai lệnh đầu.

```powershell
git clone https://github.com/vuxgiakhanh-source/CodeBranch.git
Set-Location CodeBranch
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe desktop.py --project "$PWD"
```

Lệnh cuối mở chính mã nguồn CodeBranch để xem thử. Để theo dõi dự án khác, thay `"$PWD"` bằng đường dẫn thư mục gốc của dự án. Có thể xem mã trước khi thiết lập AI. Dùng Microsoft Edge để thử website local. Nếu cần phân tích sâu Java, cài JDK 17 trở lên và đặt `JAVA_HOME`.

### Kết nối Chat

Cài và đăng nhập CLI của nguồn bạn muốn dùng trên cùng tài khoản Windows. Chỉ cần thiết lập nguồn bạn chọn. CLI có thể sử dụng hạn mức của tài khoản và đọc, sửa hoặc chạy mã trong dự án.

| Nguồn trong Chat | Lệnh CLI | Lưu ý |
| --- | --- | --- |
| Codex | `codex` | Chọn phiên đúng thư mục hoặc tạo phiên mới. Xem tùy chọn MXC bên dưới nếu máy hỗ trợ. |
| Claude Code | `claude` | Có thể chọn model và duyệt từng yêu cầu sửa tệp. |
| Antigravity | `agy` | Tạo phiên CLI để gửi tin. Nhật ký IDE chỉ dùng để xem. |

CodeBranch tự dò các CLI hỗ trợ của tài khoản Windows đang chạy ứng dụng. Sau khi tải mã về máy mới, kiểm tra CLI bạn dùng trong PowerShell bằng `codex --version`, `claude --version` hoặc `agy --version`. Sau đó mở CodeBranch bình thường, chọn dự án và nguồn AI rồi chọn phiên cùng dự án hoặc bấm **+ Mới**. Lệnh kiểm tra phiên bản xác nhận CLI khởi chạy được. Gửi tin còn cần tài khoản đã đăng nhập.

## Thử với dự án mẫu

Từ thư mục CodeBranch, chạy đoạn PowerShell sau để tạo dự án tạm riêng. Kiểm tra đầu tiên cố ý thất bại ở điểm 5.

```powershell
$demo = Join-Path $env:TEMP ("DiemThi-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $demo | Out-Null
git -C $demo init -q
Set-Content "$demo\grade.js" 'module.exports = score => score > 5' -Encoding ascii
Set-Content "$demo\test.js" 'const passed = require("./grade"); for (const n of [0,4.99,5,8,10]) require("node:assert/strict").equal(passed(n), n >= 5, "score " + n); console.log("PASS 5/5")' -Encoding ascii
git -C $demo add grade.js test.js
node "$demo\test.js"
.\.venv\Scripts\python.exe desktop.py --project $demo
```

1. Mở **Chat**, chọn nguồn AI, mở dòng dự án và phiên rồi bấm **+ Mới**.
2. Gửi yêu cầu “Chỉ sửa grade.js để điểm từ 5 trở lên là đạt. Chạy node test.js và báo kết quả.” Nếu được hỏi quyền, xem kỹ tệp và lệnh trước khi duyệt.
3. Bấm **Trước / Sau** ở đúng lượt. Kiểm tra điều kiện đã đổi từ `> 5` thành `>= 5` hoặc biểu thức tương đương. Bấm vào bước để mở đoạn mã.
4. Mở **Kết quả**. Xem lệnh thực sự đã chạy và mã thoát. Sau khi đóng ứng dụng, chạy hai lệnh dưới đây trong cùng PowerShell để đối chiếu độc lập.

```powershell
git -C $demo diff -- grade.js test.js
node "$demo\test.js"
```

Kỳ vọng chỉ `grade.js` đổi và đầu ra là `PASS 5/5`. Mẫu này kiểm tra Chat và diff. Để thử giao diện, dùng một dự án web đang chạy theo phần tiếp theo.

**Khi thiếu diff Antigravity**. CLI có thể chỉ gửi đường dẫn. CodeBranch có thể đối chiếu nội dung quan sát trong bước sửa hoặc từ lần đọc tệp thành công trước đó trong cùng lượt. Diff quan sát có thể gồm chỉnh sửa đồng thời nên không dùng để hoàn tác. Nếu thiếu mốc phù hợp, kể cả ở phiên cũ, ứng dụng không lấy mã hiện tại để điền vào lịch sử.

## Thử website từ một lượt sửa

![Bản thử phát hiện trang Bài tập tràn ngang 260 px ở độ rộng 390 px](docs/images/web-check.png)

Trong dự án mẫu, CodeBranch thử bốn trang ở hai kích thước. Trang Bài tập chỉ xuất hiện lỗi tràn ngang trên điện thoại. Bấm **Lỗi mới** để mở ca này, **Đạt lại** để xem ca trước lỗi nay đạt hoặc **Chưa rõ** để xem bước còn thiếu bằng chứng. [Xem trên cửa sổ 820 × 600](docs/images/compact.png).

**So sánh Trước và Sau** chạy cùng nút **Kiểm tra AI vừa sửa** trên web local tin cậy. CodeBranch chạy bản hiện tại trước, ghi phản hồi đọc dữ liệu của trình duyệt vào bộ nhớ riêng cho từng trang và kích thước. Sau đó ứng dụng đảo các đoạn diff khớp duy nhất trong bản sao, chạy cùng kịch bản và phát lại dữ liệu đã ghi. Bản trước giữ các thay đổi khác trong thư mục hiện tại, nên có thể khác bản lịch sử đầy đủ. Không dùng thao tác này trên dự án lạ hoặc dữ liệu thật.

Với tệp web tĩnh khớp trực tiếp, trình duyệt thử nhận nội dung cũ. Với máy chủ Next.js dev hoặc Vite nhận diện được, CodeBranch có thể sao chép mã và thư viện đã cài vào thư mục tạm, chạy mã dự án trên cổng local riêng rồi dừng và dọn bản sao. Thao tác này cần thêm thời gian và dung lượng. Bộ lọc yêu cầu trong trình duyệt không cô lập tiến trình máy chủ. Chỉ chạy khi tin cậy cả hai bản. Dữ liệu do máy chủ tự đọc, thời gian, giá trị ngẫu nhiên và dịch vụ ngoài không được đồng bộ.

**Trước đạt, sau lỗi** nghĩa là cùng bước đã đạt trên bản dựng lại và lỗi trên bản hiện tại. **Cả hai bản cùng lỗi** cho biết vấn đề cũng xuất hiện ở bản trước. Nếu thiếu diff, thiếu dữ liệu hoặc các bước không tương ứng, kết quả sẽ nêu giới hạn. Ảnh **Lần trước** và **Lần này** chỉ so hai lần kiểm tra gần nhau khi chưa dựng được bản trước.

**Kiểm tra chức năng liên quan** dùng các trang đã nối với lượt sửa. Nếu trang có một nhóm tab rõ ràng, CodeBranch thử tối đa ba tab khác rồi quay về tab đầu, kiểm tra trạng thái chọn, nội dung vùng tương ứng và tràn ngang ở từng bước. Nếu không có nhóm tab phù hợp, ứng dụng có thể theo liên kết trong nội dung về trang chính, xác nhận tiêu đề rồi quay lại. Khi không xác định được thao tác an toàn, kết quả ghi rõ giới hạn. Mở danh sách bước để xem thao tác đã dừng hoặc chưa chạy.

Lần chạy lại có thể chỉ ra thao tác từng đạt nay gặp lỗi hoặc biến mất trong cùng lượt AI, phiên thử, kịch bản và kích thước. Đây là so sánh với lần thử trước trong bộ nhớ. Muốn kết luận nguyên nhân cần đối chiếu cùng dữ liệu trên hai phiên bản. Các bước tự động chưa đánh giá độ chính xác của số liệu nghiệp vụ.

Trong **Kết quả**, bấm **Kiểm tra AI vừa sửa** khi web thử đã bật. CodeBranch tìm cổng đang lắng nghe của tiến trình web trong thư mục dự án, đọc prompt, dòng thêm trong diff và các màn hình dùng chung mã hoặc liên kết với nhau. Ứng dụng thử tối đa bốn trang ở hai độ rộng. Sau khi mở trang, ứng dụng thử tối đa tám bước theo thứ tự, chẳng hạn “Bấm ‘Xem thêm’, chọn tab ‘Chi tiết’, thấy ‘Hạn nộp’”. Khi prompt thiếu thao tác, ứng dụng có thể tìm tiêu đề và theo một liên kết con duy nhất suy ra từ mã. Mở danh sách bước để xem bước nào đã chạy, gặp lỗi hoặc còn chờ. Khi một bước bị chặn, các bước sau sẽ không chạy. Các trang liên quan được kiểm tra tải trang, tiêu đề tĩnh nếu có, lỗi và tràn ngang. Khi không xác định được trang hoặc cổng duy nhất, có thể chuyển sang thử thủ công. Không tự khởi động dự án, đăng nhập hay xác nhận việc ghi dữ liệu.

Cài Microsoft Edge và các gói trong `requirements-desktop.txt`. Bật máy chủ thử của dự án với dữ liệu mẫu. Trong Chat hoặc Lịch sử, mở **Kết quả → Thử website** ở lượt có thay đổi đã đối chiếu. Điền địa chỉ HTTP của localhost hoặc 127.0.0.1 với cổng 1024–65535, không kèm tham số. Kiểm tra đường dẫn gợi ý. Có thể điền tên chính xác của một nút hoặc liên kết, chữ muốn thấy sau đó và đường dẫn thứ hai để kiểm tra thêm.

**Đối chiếu phiên bản** chạy cùng nút kiểm tra tự động. Mở dòng phiên bản bên dưới kết quả để xem từng tệp web của lượt AI. CodeBranch so nội dung web hoặc bản đồ mã nguồn đi kèm với mã SHA-256 đã lưu khi có, nếu thiếu thì so các đoạn sửa và ngữ cảnh trong diff. Với Next.js dev, bản biên dịch máy chủ của tuyến đã mở là bằng chứng gián tiếp. Kết quả trên đĩa được ghi riêng. Khớp đoạn sửa chưa đủ xác nhận toàn bộ bản phát hành, mã backend hoặc tác giả. Khi máy chủ đổi, mã thay đổi trong lúc kiểm tra hoặc thiếu bằng chứng, hãy kiểm tra lại đúng web đang chạy.

**Đăng nhập thử** trong bảng thử web mở Edge riêng, không dùng hồ sơ cá nhân. Bật web và API local trong thư mục dự án. Nhập trang đăng nhập (ví dụ `http://localhost:5173/login`) và địa chỉ API khi khác cổng (ví dụ `http://localhost:8000`). Kiểm tra đúng hai địa chỉ và dùng tài khoản thử. Đăng nhập trực tiếp trong Edge, giữ cửa sổ mở và quay lại CodeBranch bấm **Dùng phiên này** trong 5 phút. Trình thử chạy lại và dùng phiên cho các lần sau trên cùng dự án, địa chỉ và tiến trình máy chủ. **Quản lý phiên → Quên phiên** bỏ phiên và ảnh so sánh trong bộ nhớ, không đăng xuất tài khoản trên máy chủ.

CodeBranch giữ cookie và localStorage của phiên thử trong bộ nhớ tối đa một giờ sử dụng hoặc tới khi đóng ứng dụng. Không xác nhận tài khoản chỉ dựa vào việc lưu phiên. Nếu phiên hết hạn, hãy đăng nhập lại. Chưa hỗ trợ đăng nhập qua nhà cung cấp bên ngoài, sessionStorage hay tự làm mới phiên bằng POST.

Mặc định CodeBranch mở ngữ cảnh Edge riêng cho từng trang ở 1280 và 390 px. Chế độ này chỉ cho phép GET, HEAD và OPTIONS tới web local và API đã chọn. Cửa sổ đăng nhập thủ công cho phép thêm POST. Chỉ thử trang tin cậy và thao tác an toàn vì ngay cả GET cũng có thể thay đổi dữ liệu.

### Kiểm tra nghiệp vụ với dữ liệu thử

Chuẩn bị máy chủ local riêng với cơ sở dữ liệu dùng một lần. Người chuẩn bị dữ liệu đặt một tệp JSON ở `%LOCALAPPDATA%\CodeBranch\business-checks\<mã dự án>.json`. Từ thư mục CodeBranch, lấy mã dự án bằng lệnh dưới đây sau khi thay đường dẫn.

```powershell
.\.venv\Scripts\python.exe -c "from pathlib import Path; from run_history import project_id; print(project_id(Path(r'D:\demo')))"
```

Ví dụ dưới đây giả định giỏ hàng thử có hai món, đơn giá 1,25. Thay PID bằng tiến trình đang nghe ở cổng API thử. Tính kết quả mong đợi từ dữ liệu mẫu và quy tắc đã biết. Không lưu mật khẩu, token hoặc dữ liệu cá nhân trong tệp. CodeBranch kiểm tra tiến trình và tài khoản nhưng không tự xác định được cơ sở dữ liệu phía sau API có cách ly hay không.

```json
{
  "name": "Hai món giá 1,25 phải thành 2,50",
  "testOnly": true,
  "origin": "http://localhost:5173",
  "api": "http://127.0.0.1:8000",
  "apiPid": 12345,
  "path": "/cart",
  "writes": {"POST /order": 1},
  "steps": [
    {"op":"response","label":"Đúng tài khoản thử","request":"GET /me","equals":{"id":7}},
    {"op":"click","label":"Đặt hàng","text":"Đặt hàng"},
    {"op":"response","label":"Tổng tiền 2,50","request":"POST /order","sent":{"qty":2},"numbers":{"total":"2.50"}},
    {"op":"expect","label":"Có biên nhận","text":"Đã nhận đơn"}
  ]
}
```

Mở **Kết quả → Kiểm tra AI vừa sửa → Đăng nhập thử**. Nhập đúng địa chỉ, xem quyền ghi, chọn **Chạy một lần sau đăng nhập**, đăng nhập tài khoản thử và bấm **Dùng phiên này**. Trang phải thuộc nhóm trang suy ra từ lượt sửa. Kịch bản chạy một lần ở 1280 px trên bản hiện tại. Kiểm tra chỉ đọc và so sánh Trước / Sau không phát lại thao tác ghi. Khi dừng giữa chừng, thao tác đã hoàn thành vẫn có thể đã ghi dữ liệu.

Trang phải tự gọi API xác định tài khoản ở bước đầu. Các bước tiếp theo có thể bấm nút (`click`), chọn nút radio (`check`), tìm chữ đang hiển thị (`expect`) hoặc đối chiếu JSON (`response`). Dùng nhãn chính xác. `equals` kiểm tra các trường phản hồi, `sent` kiểm tra dữ liệu gửi đi và `numbers` so số thập phân. Bước API quan sát yêu cầu từ trang theo phương thức và đường dẫn. Với GET có tham số, nên kiểm tra cả mã bản ghi trong phản hồi. Chỉ cấp đúng các đường dẫn POST, PUT, PATCH cần thiết và giới hạn số lần cho mỗi đường dẫn.

Để web dev nhận thao tác, CodeBranch cấp quyền mạng cục bộ cho đúng địa chỉ web trong ngữ cảnh Edge tạm. Hai đường dẫn khởi tạo Next.js `/_next/hmr` và `/_next/webpack-hmr` trên cùng máy chủ được nhận thông điệp WebSocket một chiều. CodeBranch bỏ qua thông điệp ứng dụng gửi đi và chặn các WebSocket khác. Chức năng cần trao đổi hai chiều theo thời gian thực vẫn cần kiểm tra riêng.

Ảnh và mốc so sánh của tối đa 5 lần thiết lập gần đây nằm trong bộ nhớ cửa sổ. Chạy lại cùng thiết lập trong cùng dự án để xem hai ảnh cạnh nhau. Đây là so sánh hai lần mở website, chưa xác nhận bản mã nào đang phục vụ hoặc nguyên nhân của lỗi.

## Chạy bản đóng gói

Giữ nguyên thư mục chứa `CodeBranch.exe` và `_internal`. Mở `CodeBranch.exe`, rồi chọn **Dự án → Mở thư mục…** để thêm thư mục muốn theo dõi. Máy chạy cần Edge WebView2. Để dùng Chat Codex, cài Codex CLI và đăng nhập trên máy đó. Trình phân tích JavaScript và các ngôn ngữ dùng Tree-sitter cần Node.js. Tính năng ghi lượt chạy dùng Python và hướng dẫn trong `_internal/RUNTIME.md`.

Trên Windows đã kiểm tra MXC khả dụng, dùng `--codex-mxc` để CodeBranch chọn sandbox MXC trong lần mở đó. Tùy chọn giữ nguyên cấu hình Codex đã lưu.

```powershell
.\.venv\Scripts\python.exe desktop.py --project "D:\du-an" --codex-mxc
```

## Kiểm thử

```powershell
node --check app.js
npm.cmd test
.\.venv\Scripts\python.exe -m unittest discover
$start = Get-Date
.\.venv\Scripts\python.exe desktop.py --smoke-test
$smoke = Get-Item "$env:LOCALAPPDATA\CodeBranch\smoke.txt" -ErrorAction Stop
if ($LASTEXITCODE -ne 0 -or $smoke.LastWriteTime -lt $start -or (Get-Content $smoke.FullName -Raw).Trim() -ne 'OK') {
    throw "Kiểm tra lại $($smoke.FullName)"
}
```

Smoke test trên chạy bản nguồn. Khi chỉnh JSX, CSS hoặc module frontend, chạy lại `npm.cmd run build` trước khi thử giao diện. Đọc [AGENTS.md](AGENTS.md) và [CONTEXTS.md](CONTEXTS.md) nếu tham gia phát triển.

## Giấy phép

Phần mã gốc của CodeBranch do Vũ Gia Khánh phát hành theo [MIT](LICENSE). Các thành phần bên thứ ba giữ giấy phép tương ứng trong [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) và [thông báo AgentFlow Live](agentflow-notice.txt).
