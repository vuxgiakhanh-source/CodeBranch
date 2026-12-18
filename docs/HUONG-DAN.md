<a id="top"></a>
# CodeBranch trên Windows · Hướng dẫn từ A đến Z

Bạn muốn biết AI đã sửa đúng chưa? Hãy bắt đầu ở **Chat**, mở **Trước / Sau** ngay dưới yêu cầu của bạn, rồi đối chiếu **Kết quả** với một lần chạy độc lập. Hướng dẫn này dùng ví dụ chấm điểm và trang Bài tập bị tràn trên điện thoại.

[1. Cài đặt](#setup) · [2. Mở dự án](#project) · [3. Chat](#chat) · [4. Đọc thay đổi](#diff) · [5. Kiểm tra web](#web) · [6. Ghi thực thi](#trace) · [7. Bốn tầng](#layers) · [8. Sơ đồ JavaFX](#maps) · [9. Lịch sử và hoàn tác](#history) · [10. Cập nhật và xử lý lỗi](#help)

> Ảnh chụp từ CodeBranch bản nguồn chạy trong WebView2 trên Windows. Dự án, phiên Claude Code, yêu cầu, diff và dòng “2 test · OK” là dữ liệu mẫu. Phép thử web và bản ghi Python được chạy thật trên dữ liệu thử. Bạn có thể bấm ảnh để xem rõ hơn. Tên phiên, mã lượt và cổng trên máy bạn sẽ khác.

<a id="setup"></a>
## 1. Cài và mở lần đầu

**Đã có gói Windows?** Giải nén toàn bộ, giữ `CodeBranch.exe` cạnh thư mục `_internal`, rồi mở EXE. Máy cần Edge WebView2 Runtime. Cài thêm Node.js để phân tích JavaScript và các ngôn ngữ dùng Tree-sitter, Python khi ghi thực thi, và CLI của AI bạn muốn dùng. Đi tới [bước 2](#project).

**Tải mã từ GitHub?** Dùng PowerShell thường. Cài Git, Python 3.12 kèm Python Launcher, Node.js 24 kèm npm và WebView2 Runtime. Dùng Edge cho thử web và JDK 17 trở lên với `JAVA_HOME` cho phân tích Java sâu. Kiểm tra trước khi tiếp tục.

```powershell
git --version
py -3.12 --version
node --version
npm.cmd --version
```

Mỗi lệnh cần in ra phiên bản. Nếu vừa cài, mở lại PowerShell. Chọn thư mục chứa dự án, chạy từng lệnh và dừng nếu có lỗi. Nếu đã có mã, mở PowerShell ở thư mục chứa `desktop.py` và bỏ hai lệnh đầu.

```powershell
git clone https://github.com/vuxgiakhanh-source/CodeBranch.git
Set-Location CodeBranch
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe desktop.py --project "$PWD"
```

Lần này app mở chính CodeBranch. Để xem dự án khác, thay `"$PWD"` bằng đường dẫn trong dấu ngoặc kép. Nếu app đang chạy trong PowerShell, hãy mở một tab PowerShell khác ở thư mục CodeBranch để chạy các ví dụ.

<a id="project"></a>
## 2. Từ thư mục đến một hàm

**Chọn đúng thư mục.** Bấm biểu tượng thanh bên ở góc trái nếu cột đang ẩn. Chọn **Dự án** trên thanh trên cùng, mở danh sách bên trái → **Mở thư mục…** → chọn thư mục gốc. Đợi tên trên bản đồ khớp với lựa chọn. Ảnh dưới là dự án mẫu LopHoc, bạn sẽ thấy tên thư mục vừa chọn.

![Bản đồ Dự án với bộ chọn bên trái và nút gốc LopHoc](guide/project.png)

**Mở nhánh.** Bấm dấu cộng hoặc tên nhóm, chẳng hạn **Gốc và cấu hình**. Nếu đang tìm một hàm cụ thể, dùng ô tìm kiếm trên thanh trên cùng hoặc Ctrl+K.

![Nhóm gốc mở ra các tệp HTML và grade.py](guide/files.png)

**Mở tệp.** Bấm `grade.py` trong ví dụ. Kiểm tra tên hàm và dòng trong bảng bên phải, rồi chọn `passed()`. Nếu chưa có dự án để thử, [bước 6](#trace) tạo chính tệp Python này.

![Hai hàm trong grade.py và số dòng tương ứng](guide/functions.png)

**Đọc giải thích.** Sau khi bấm hàm, xem tham số và kết quả dự kiến ở bên phải. Đây là thông tin từ mã. Bước 6 cho biết cách ghi giá trị khi chạy.

![Giải thích hàm passed và tham số score](guide/function-detail.png)

<a id="chat"></a>
## 3. Giao việc đầu tiên

### Chọn một nguồn AI

Cài CLI theo hướng dẫn của nhà cung cấp và đăng nhập bằng cùng tài khoản Windows đang chạy app. Chỉ cần một nguồn. Trong PowerShell, kiểm tra bằng `Get-Command codex`, `Get-Command claude` hoặc `Get-Command agy` rồi mở CLI tương ứng để hoàn tất đăng nhập. Đóng CLI sau khi kiểm tra và mở lại CodeBranch nếu vừa cài.

| Chọn trong Chat | Lệnh | Điều cần kiểm tra |
|---|---|---|
| Codex | `codex` | Kiểm tra thư mục và phiên. Nếu dùng worktree, xem kỹ đường dẫn trước khi gửi. |
| Claude Code | `claude` | Chọn model và quyền. Lần đầu nên dùng **Duyệt thủ công** để xem từng yêu cầu sửa. |
| Antigravity | `agy` | Chọn phiên CLI để gửi. Bỏ chọn **Xem nhật ký Antigravity IDE** khi muốn chat. Nhật ký IDE chỉ đọc. |

Có thể xem bản đồ và ghi thực thi khi chưa có AI. Gửi yêu cầu có thể dùng hạn mức tài khoản, thay đổi tệp và chạy lệnh. Hãy lưu công việc đang làm và dùng dự án thử trước.

### Thực hành với lỗi điểm 5

Từ thư mục CodeBranch, chạy [khối tạo dự án DiemThi trong README](../README.vi.md#thử-với-dự-án-mẫu). Dòng báo lỗi `score 5` là kết quả ban đầu mong đợi. Giữ tab PowerShell đó để dùng lại biến `$demo`.

1. Bấm **Chat** ở góc trên bên phải, chọn nguồn ở đầu bảng. Mở dòng dự án và phiên. Kiểm tra đúng thư mục DiemThi vừa tạo rồi bấm **+ Mới** hoặc chọn phiên cũ của cùng dự án. Trong ảnh, vị trí này hiển thị LopHoc.

![Bộ chọn Claude Code, dự án, phiên và nút tạo mới](guide/session.png)

2. Nhập yêu cầu dưới đây, kiểm tra model và quyền rồi bấm **Gửi** một lần. Nếu có yêu cầu phê duyệt, đọc đường dẫn và lệnh. Từ chối nếu lệnh vượt phạm vi.

> Chỉ sửa grade.js để điểm từ 5 trở lên là đạt. Giữ nguyên test.js. Chạy node test.js và báo kết quả.

3. Đợi phản hồi. Tin đang chờ chưa chứng minh CLI đã xử lý. Nếu chưa thấy kết quả, kiểm tra trạng thái kết nối và phiên trước khi quyết định gửi lại. Mỗi lượt có nút riêng. Trong ảnh, hai câu hỏi cùng phiên nhưng thay đổi của chúng khác nhau.

![Hai yêu cầu với hai cặp nút Trước / Sau và Kết quả](guide/chat.png)

4. Với DiemThi, mở **Trước / Sau** dưới đúng câu hỏi. Kiểm tra chỉ `grade.js` đổi từ `> 5` thành `>= 5` hoặc tương đương. Sau khi app trả lại dấu nhắc PowerShell, kiểm chứng trong tab còn biến `$demo`.

```powershell
git -C "$demo" diff -- grade.js test.js
node "$demo\test.js"
```

Kết quả mong đợi là `PASS 5/5`. Nếu test bị sửa, hãy xem lại test trước khi kết luận. Các bước tiếp theo dùng ví dụ web để minh họa trường hợp lệnh báo thành công mà giao diện vẫn có lỗi.


<a id="diff"></a>
## 4. Đọc thay đổi của một lượt

**So đoạn mã.** Mở **Trước / Sau**. Dùng bộ chọn tệp phía trên nếu có nhiều tệp. Đọc cùng một hàng từ trái sang phải, rồi bấm bước để xem mã. Trong ảnh, Bài tập chuyển từ `auto` sang `650px` và Ôn tập chuyển từ `550px` về `auto`. Đây là thay đổi trong mã. Cần mở trang để biết tác động thực tế.

![Bảng so sánh hai thay đổi chiều rộng](guide/diff.png)

**Đọc kết quả.** Chọn **Kết quả → Tóm tắt**. Bắt đầu ở **Lần thử này**, lần lượt mở các nhánh về yêu cầu, tệp đã sửa, kiểm tra và ảnh hưởng. Chỉ chọn **Thử ổn** hoặc **Gặp lỗi** sau khi bạn tự thực hiện bước tương ứng. Đóng hộp thoại để quay về đúng lượt.

![Bốn nhánh kiểm tra và các nút thử phía dưới](guide/review.png)

**Kiểm tra lệnh.** Vào **Chi tiết kỹ thuật → Mã và lệnh**. Mở từng tệp ở trái và xem lệnh, mã thoát, số ca ở phải. Mã 0 cho biết lệnh kết thúc thành công. Một lệnh ghép có thể che lỗi ở giữa. Chỉ ghi số ca đạt khi có báo cáo của bộ kiểm thử. Ở đây, “2 test · OK” chưa trả lời được giao diện điện thoại có vừa màn hình hay không.

![Hai tệp và kết quả lệnh Python minh họa](guide/technical.png)

**Đối chiếu từng ý.** Quay lại **Kết quả → Từng yêu cầu**. So từng dòng với prompt gốc, mở danh sách trạng thái bên phải. Nếu còn thiếu bước thử hoặc thiếu liên kết với tệp, giữ **Chưa xác nhận**. Một lệnh chạy trong cùng lượt chưa chứng minh từng yêu cầu.

![Mục chưa xác nhận dù có lệnh kiểm thử](guide/requests.png)

**So giao diện thủ công.** Trước khi giao việc, dùng biểu tượng chụp ảnh ở cuối Chat để lưu mốc. Sau sửa, mở lại cùng cửa sổ, cùng dữ liệu và kích thước. Vào **Giao diện**, chọn cửa sổ hoặc mở ảnh cho hai phía. Nếu thiếu ảnh trước, chỉ dùng ảnh cũ mà bạn biết đúng phiên bản. Đóng hoặc che thông tin riêng trước khi chụp.

![Hai vị trí chọn cửa sổ hoặc ảnh trước và sau](guide/visual.png)

**Chuẩn bị báo cáo.** Trong **Báo cáo**, chọn thay đổi cần giải thích. Ghi rõ thao tác tái hiện, điều mong đợi, kết quả đã thấy và phần chưa thử. Dùng **Đối chiếu từng ý** nếu cần rà lại. Kiểm tra đường dẫn, nội dung Chat và dữ liệu nhạy cảm trước khi chia sẻ.

![Báo cáo gồm lệnh, thay đổi đang mở và phạm vi cần kiểm tra](guide/report.png)

<a id="web"></a>
## 5. Tìm lỗi web mà kiểm thử mã có thể bỏ sót

### Tự tạo một trang thử

Đoạn PowerShell dưới tạo thư mục mới, chỉ phục vụ trang mẫu trên máy bạn. Giữ terminal này mở. Nếu cổng 8765 đã có người dùng, đổi cả lệnh và địa chỉ trong app.

```powershell
$web = Join-Path $env:TEMP ("LopHoc-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $web | Out-Null
Set-Location $web
git init -q
Set-Content bai-tap.html '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}main{width:auto}</style><main><h1>Bài tập</h1><a href="/on-tap.html">Ôn tập</a></main>' -Encoding utf8
Set-Content on-tap.html '<!doctype html><meta charset="utf-8"><h1>Ôn tập</h1>' -Encoding utf8
git add bai-tap.html on-tap.html
Get-Location
py -3.12 -m http.server 8765 --bind 127.0.0.1
```

1. Mở `http://127.0.0.1:8765/bai-tap.html` và kiểm tra liên kết **Ôn tập**. Trong app, mở thư mục vừa in ở `Get-Location`. Tạo phiên thử. Để chủ động tạo lỗi trên bản mẫu, yêu cầu AI “Chỉ đổi width:auto của main trong bai-tap.html thành width:650px, giữ nguyên mọi nội dung khác”. Kiểm tra diff trước khi tiếp tục.
2. Chọn **Kết quả → Kiểm tra AI vừa sửa**. Giữ bảng mở khi app thử trang. Chọn **Lỗi mới** rồi chọn hàng 390 px. Với đoạn mẫu, khung 650 px vượt màn hình 390 px đúng 260 px. Để kiểm tra, bấm ảnh trước và sau để phóng lớn, nhấn Esc để quay lại.

![Bài tập đạt trước sửa và tràn 260 px sau sửa ở 390 px](guide/web.png)

Ảnh trên dùng mẫu đầy đủ gồm bốn trang ở hai kích thước. Mẫu rút gọn bạn vừa tạo có hai trang nên số ca có thể ít hơn. Đừng dùng tổng số ca làm tiêu chí duy nhất.

| Bộ lọc | Cách xử lý |
|---|---|
| Lỗi mới | Xem bước đầu tiên trước đạt, sau lỗi. Ghi lại trang và kích thước. |
| Lỗi có sẵn | Mở bằng chứng cả hai bản. Tách lỗi này khỏi yêu cầu vừa làm. |
| Chưa rõ | Kiểm tra đăng nhập, đường dẫn, bước bị chặn hoặc thiếu bản trước. |
| Đạt lại | Thử lại bước trước đây bị lỗi và kiểm tra trang liên quan. |
| Cả hai đạt | Chỉ xác nhận các bước và kích thước đã thử. |

**Khi app không tìm đúng cổng**, chọn **Thử website** hoặc **Thử website thủ công**. Điền `http://127.0.0.1:8765/bai-tap.html`. Để kiểm tra tràn ngang ngay tại Bài tập, bỏ trống ô bấm. Trong lượt thử khác, nhập **Ôn tập** vào ô nút và ô chữ cần thấy, thêm `/on-tap.html` làm trang liên quan rồi bấm **Chạy thử**.

![Biểu mẫu thử thủ công với địa chỉ, thao tác và chữ mong đợi](guide/manual.png)

**Khi cần đăng nhập**, bật web và API thử. Chọn **Đăng nhập thử**, nhập địa chỉ đăng nhập và API nếu khác cổng. Chọn **Mở Edge để đăng nhập**, dùng tài khoản thử trong cửa sổ riêng. Giữ Edge mở và quay lại bấm **Dùng phiên này** trong 5 phút. **Quản lý phiên → Quên phiên** bỏ phiên trong app. Đăng xuất máy chủ riêng nếu cần.

![Cấu hình đăng nhập web local trong Edge riêng](guide/login.png)

**Sửa lại và kiểm tra.** Yêu cầu đổi chiều rộng về `auto`, mở đúng lượt mới và thử lại cả hai kích thước. Khi xong, nhấn Ctrl+C trong terminal chạy máy chủ. Nếu không thấy bản trước, kiểm tra bằng tay, không suy ra rằng AI gây lỗi chỉ từ ảnh hiện tại.

> Chỉ thử web local tin cậy với dữ liệu dùng một lần. App có thể dựng lại bản trước bằng cách đảo các đoạn khớp trong bản sao và chạy mã máy chủ. Bản dựng lại có thể chứa thay đổi khác. Với quy trình ghi dữ liệu như đặt hàng, xem [cấu hình ca nghiệp vụ, tài khoản và giới hạn](../README.vi.md#kiểm-tra-nghiệp-vụ-với-dữ-liệu-thử) trước khi chạy.


<a id="trace"></a>
## 6. Ghi một lần chạy Python thật

Bạn không cần AI cho bài này. Từ thư mục CodeBranch, chạy PowerShell để tạo một dự án tạm. Hàm `report` gọi `passed` ba lần, trong đó lần thứ hai dùng điểm biên 5.

```powershell
$cb = (Get-Location).Path
$lab = Join-Path $env:TEMP ("LopHoc-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $lab | Out-Null
@"
def passed(score):
    return score >= 5

def report(scores):
    return [passed(n) for n in scores]

print(report([4,5,8]))
"@ | Set-Content "$lab\grade.py" -Encoding ascii
Write-Output $lab
```

Mở thư mục vừa in trong app. Tại cột trái chọn **＋ Ghi luồng thực thi**, môi trường **Python**, tệp `grade.py`, bắt đầu từ hàm `report`. Để trống liên kết AI. Xem lại thư mục đích và lệnh.

![Cấu hình ghi grade.py từ hàm report](guide/recorder.png)

Nếu `python` trỏ đúng môi trường dự án, chọn **Sao chép lệnh**, dán và chạy trong PowerShell. Với bản nguồn, có thể dùng đoạn tương đương sau trong tab đã tạo `$lab`. Chỉ cần chạy một trong hai cách.

```powershell
Push-Location $lab
try {
    & "$cb\.venv\Scripts\python.exe" "$cb\trace_run.py" --start report -- grade.py
} finally {
    Pop-Location
}
```

Bạn sẽ thấy `[False, True, True]` và **4 lời gọi**. Chọn **Luồng AI** và mở thanh bên. Tìm **Thực thi · report** ở **Lịch sử dự án**. Nếu chưa thấy, kiểm tra thư mục trùng `$lab`. Thư mục cùng tên ở vị trí khác có lịch sử riêng.

![Lượt report trong thanh bên](guide/history.png)

**Gắn với tác vụ AI.** Chọn một hoạt động của tác vụ đã lưu trước khi mở hộp ghi. Nếu có **Liên kết với tác vụ AI**, chỉ đánh dấu sau khi kiểm tra mã tác vụ. Để kết luận một hàm đã được kiểm tra, còn phải xem đúng phiên bản mã, đường đi và kết quả mong đợi.

**Node.js.** Chọn Node.js và bọc các hàm muốn ghi bằng `trace_node.cjs`. Xem [ví dụ CommonJS và ES modules](../RUNTIME.md#nodejs). Với Python, bỏ `--start` để mở rộng phạm vi. Mỗi lượt ghi tối đa 500 lời gọi trong dự án. Tên hàm, số và đường dẫn vẫn có thể tiết lộ dữ liệu. Chỉ ghi trên môi trường thử.

<a id="layers"></a>
## 7. Lần theo điểm 5 qua bốn tầng

**Nghiệp vụ.** Mở **Thực thi · report** rồi chọn **Nghiệp vụ**. Nút giữa là `report`, ba nhánh gọi `passed` ứng với ba điểm. Bấm một nhánh và đọc **Chi tiết**. Nếu chưa chạy chương trình, sơ đồ có thể chỉ dựa trên mã. Tìm nhãn **Đã ghi** và mã lượt trước khi kết luận.

![Nhánh nhận điểm 8 trong lượt Python](guide/runtime.png)

**Thực thi.** Chọn **Thực thi chương trình** nếu có nhiều nguồn. **Hoạt động AI** cho biết AI đọc, sửa hoặc chạy lệnh. Trong bản ghi Python, `#1` là hàm cha và `#2–#4` là các lần gọi con. Số thứ tự theo lúc bắt đầu. Cùng cha chưa đủ để kết luận các hàm chạy song song.

![Report gọi passed ba lần](guide/execution.png)

Bấm **#3 · passed()**. Kiểm tra cột phải có **score = 5** và nơi gọi là `report`. Dấu `•••` là dữ liệu ẩn. Đối chiếu đầu ra PowerShell để biết kết quả. **Truy tới mã nguồn** mở mã khi có liên kết.

![Chi tiết lời gọi số 3 với tham số score bằng 5](guide/step.png)

**Kiến trúc.** Mở tầng này để xem quan hệ tệp và hàm. Lần theo `report → grade.py → passed`. Xem phạm vi của sơ đồ trước khi suy rộng ra toàn dự án. Thu nhánh hoặc dùng nút căn lại nếu bị mất dấu.

![Quan hệ giữa report, grade.py và passed](guide/architecture.png)

**Mã nguồn.** Đọc tên tệp, dòng và nhãn phiên bản. Dòng 2 dùng `score >= 5`. Nếu app chỉ có mã hiện tại, kiểm tra Git hoặc bản đã lưu trước khi kết luận nội dung này đã chạy trong lượt cũ.

![Hàm passed và điều kiện đạt](guide/source.png)

Quay lại **Nghiệp vụ** và kiểm tra **score = 5** còn được chọn. Nếu thiếu liên kết, tìm lại theo mã lượt, số lời gọi và hàm. Chọn **Tự theo dõi** hoặc **Theo dõi tiếp** để trở về hoạt động mới.

![Trở lại nhánh nhận điểm 5](guide/selection.png)

<a id="maps"></a>
## 8. Đọc sơ đồ chức năng và Tuần tự

Ví dụ chuyển sang dự án JavaFX mẫu có FXML khai báo nút **Nạp tiền** và controller `Wallet`. Sơ đồ đọc từ mã, chưa có bằng chứng giao dịch. Dự án chỉ có `grade.py` có thể hiện danh sách hàm thay cho sơ đồ chức năng.

1. Mở **Luồng AI → Nghiệp vụ → Sơ đồ chức năng**. Từ tên dự án ở giữa, mở nhóm **Wallet** và chọn **Nạp tiền**. Kéo nền để di chuyển, cuộn tại vị trí muốn phóng và dùng nút căn lại để trở về toàn cảnh.

![Từ LopKhac đến Wallet và Nạp tiền](guide/mindmap.png)

2. Ở **Tổng quan**, đọc các nhánh từ thao tác chính. Mở nhóm thu gọn để xem kiểm tra, xử lý và nơi lưu. Chọn một bước rồi mở **Chi tiết** để đối chiếu tệp.

![Tổng quan Nạp tiền](guide/overview.png)

3. Chọn **Tuần tự**. Đọc từ trên xuống theo mũi tên giữa giao diện, controller và lớp liên quan. Kéo nền để đọc tiếp luồng dài. Trong ví dụ này, nút **Nạp tiền** gọi `deposit()` ở controller, lấy số tiền qua `amount()` rồi chuyển cho `WalletService.deposit()`.

![Nạp tiền với hai nhãn ngoại lệ màu cam và showError trong khối catch](guide/sequence.png)

**Đọc hai đường đi trong ảnh**

- **Bình thường, nền vàng kem.** Khi số tiền hợp lệ, dịch vụ gọi `save()`.
- **Ngoại lệ, màu cam.** Với số tiền không dương, dịch vụ có thể ném `IllegalArgumentException` ở `WalletService.java:4`. Controller bắt ngoại lệ ở `Wallet.java:7` rồi gọi `showError()` trong khối `catch`. Trường hợp này bỏ qua `save()`.

Hai nhãn viền cam chỉ nơi có thể ném và nơi bắt ngoại lệ. Nền cam đánh dấu lời gọi xử lý lỗi. Sơ đồ đọc từ mã có thể đặt cả hai nhánh trên cùng một hình. Muốn biết nhánh nào thực sự chạy, hãy đối chiếu bản ghi tương ứng. Một điều kiện `if` đơn thuần chưa đủ để đánh dấu ngoại lệ.

Với web có API, phân biệt đối số gửi từ frontend, tham số khai báo ở handler và giá trị đo lúc chạy. Nếu thiếu tuyến khớp duy nhất hoặc thiếu bản ghi, giữ phần đó ở trạng thái cần kiểm tra.


<a id="history"></a>
## 9. Mở lại công việc và hoàn tác có chọn lọc

**Tìm đúng lượt.** Chọn dự án, mở **Lịch sử dự án**, lọc theo tên, tệp hoặc mã lượt. Dùng **Xem tất cả** nếu lượt cũ chưa hiện. Với hội thoại, chọn cùng nguồn AI và phiên trong Chat. Đối chiếu câu hỏi trước khi mở lại diff. Nếu nhiều AI sửa cùng một hàm, kiểm tra mã lượt và bản mã của từng bên. Tên tệp và thời gian gần nhau chưa đủ để xác định tác giả.

**Đọc hoạt động.** Trong **Luồng AI**, dùng **Dòng thời gian** để lần theo thứ tự, **Nhật ký** để đọc sự kiện, **Kết quả** để xem lệnh và **Tệp liên quan** để thu hẹp phạm vi. Bấm một bước để dừng ở đó. Kiểm tra nguồn và dự án nếu bảng trống. Dữ liệu cũ có thể thiếu mã gốc hoặc tham số chưa từng được ghi.

**Trước khi hoàn tác**, dừng các tác vụ đang ghi vào cùng tệp và tạo bản sao độc lập của công việc cần giữ. Kiểm tra `git status --short` và `git diff` ở dự án đích. Đừng dùng lịch sử của dự án khác dù tên tệp giống nhau.

1. Mở **Chi tiết kỹ thuật → Hoàn tác → Xem trước thay đổi**. Bước này chỉ đọc. Nếu là diff quan sát hoặc tệp đã đổi khiến đoạn không khớp duy nhất, dừng lại và đối chiếu thủ công.

![Hộp xem trước các đoạn có thể đảo](guide/undo.png)

2. So từng dòng đỏ và xanh với kết quả bạn muốn giữ. Chỉ chọn các tệp cần đảo. Nếu có ai vừa sửa, bấm **Đọc lại tệp**. Đóng hộp thoại nếu chỉ muốn xem.

![Xem trước nội dung tệp trước khi chọn và xác nhận](guide/preview.png)

3. Chỉ khi chắc chắn, đánh dấu ô đồng ý ghi đúng số tệp rồi bấm **Sao lưu và hoàn tác**. Lưu đường dẫn bản sao app thông báo, kiểm tra lại diff và chạy lại test. Thao tác này thay đổi tệp trên đĩa, giữ nguyên Git index và lịch sử. Nó không tự tạo commit hay hoàn tác dữ liệu trong cơ sở dữ liệu.

<a id="help"></a>
## 10. Cập nhật và xử lý lỗi

**Đã clone trước đó?** Đóng app trước khi cập nhật. Trong thư mục CodeBranch chạy `git status --short` và `git branch --show-current`. Nếu còn thay đổi, lưu chúng trước. Khi đang ở `main` sạch và đã có `.venv`, dùng các lệnh sau. Nếu Git báo hai nhánh đã phân kỳ, dừng để kiểm tra lịch sử.

```powershell
git pull --ff-only origin main
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe desktop.py --project "$PWD"
```

**Cần nhắc lại cách dùng?** Bấm dấu **?** góc trên bên phải. Chọn câu hỏi gần với việc đang làm để mở phần tương ứng.

![Hộp trợ giúp có các lối vào theo câu hỏi](guide/help.png)

| Hiện tượng | Kiểm tra theo thứ tự |
|---|---|
| Không nhận `py`, `node` hoặc `npm.cmd` | Mở terminal mới, chạy lại lệnh phiên bản ở bước 1. Kiểm tra PATH và Python Launcher. |
| Không thấy `desktop.py` hoặc `package.json` | Chạy `Get-Location` và `Get-ChildItem`. Quay về thư mục CodeBranch, đừng chạy lệnh cài trong dự án đang theo dõi. |
| Màn hình trắng hoặc không mở | Kiểm tra WebView2 Runtime, chạy từ PowerShell để đọc lỗi, kiểm tra `npm.cmd run build`. Với EXE, kiểm tra `_internal` nằm cạnh EXE. |
| Chat chưa sẵn sàng | Mở CLI bằng cùng tài khoản, kiểm tra đăng nhập, quay lại bấm kết nối lại. Với Antigravity, kiểm tra chế độ nhật ký IDE. |
| Không thấy phiên, nháp hoặc thay đổi | So thư mục gốc, nguồn AI và phiên ở đầu Chat với cột trái. Đợi chuyển xong. Không gửi lặp để tìm lại tin. |
| Có tin nhưng thiếu diff | Mở đúng lượt và kiểm tra tác vụ đã ghi tệp chưa. CLI đôi khi chỉ trả đường dẫn. Với Antigravity, xem [giới hạn diff quan sát](../README.vi.md#thử-với-dự-án-mẫu). |
| Lệnh thành công nhưng chưa rõ kết quả | Mở từng lệnh, kiểm tra số ca và thử lại riêng lệnh kiểm thử trên dữ liệu mẫu. |
| Không thấy sơ đồ nghiệp vụ | Mở **Dự án**, kiểm tra tệp và hàm đã lập chỉ mục. Kiểm tra JDK với Java. Dùng bản ghi thực thi khi chưa nhận diện được luồng. |
| Không thấy lượt Python | Kiểm tra thư mục thực thi, tên hàm bắt đầu và đầu ra terminal. Mở đúng dự án, lọc tên lượt. Không thể lấy lại giá trị từ trước khi ghi. |
| Web không kết nối hoặc hiện Chưa rõ | Mở URL bằng Edge, kiểm tra cổng và API, dùng thử thủ công và xác nhận phiên thử còn hiệu lực. |
| Hoàn tác bị chặn | Đọc lý do từng tệp. So với bản sao và lịch sử Git, giữ lại thay đổi mới hơn. |

### Tự kiểm tra bản nguồn

Trong thư mục CodeBranch, chạy từng lệnh. Kiểm thử có thể mở tiến trình và máy chủ thử. Smoke test mặc định mở cửa sổ ẩn và kiểm tra chính thư mục CodeBranch, kể cả khi bạn vừa dùng AI ở dự án khác. Đợi lệnh kết thúc trước khi đọc báo cáo. Xem thời gian báo cáo để tránh đọc nhầm kết quả cũ.

```powershell
node --check app.js
npm.cmd test
.\.venv\Scripts\python.exe -m unittest discover
$start = Get-Date
.\.venv\Scripts\python.exe desktop.py --smoke-test
$file = Get-Item "$env:LOCALAPPDATA\CodeBranch\smoke.txt"
$file.LastWriteTime -gt $start
Get-Content $file.FullName
```

Hai dòng cuối cần trả về `True` và `OK`. Nếu thấy traceback, ghi lại lỗi cuối, phiên bản Python và Node, mã `git rev-parse --short HEAD`, thao tác và kết quả mong đợi. Xóa đường dẫn riêng, token và nội dung hội thoại khỏi báo cáo trước khi chia sẻ.

[Trở về đầu](#top) · [README tiếng Việt](../README.vi.md) · [Ghi thực thi](../RUNTIME.md) · [English](../README.md)
