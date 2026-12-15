# Bối cảnh dự án CodeBranch

CodeBranch là ứng dụng Windows giúp kỹ sư theo dõi hoạt động AI, xem thay đổi mã và lần theo quá trình thực thi. Thư mục phát triển trên máy này là `D:\CodeBranch`. Quy ước làm việc và lệnh kiểm tra nằm trong [AGENTS.md](AGENTS.md).

## Định hướng đã thống nhất ngày 15/12/2026

CodeBranch giúp kỹ sư vừa giao việc cho AI vừa quan sát, hiểu và kiểm soát quá trình AI phát triển phần mềm. Sơ đồ phục vụ việc truy vết. Mục tiêu trải nghiệm là trong 3 giây nhận ra tình trạng, 10 giây hiểu luồng, 30 giây tìm được vị trí cần kiểm tra trong mã. Đây là mục tiêu thiết kế, chưa có kết quả đo.

Kỹ sư cần biết agent nào đang làm gì, đã làm gì theo thứ tự nào, yêu cầu nào dẫn đến thay đổi, phần nào bị ảnh hưởng, có lỗi gì và bằng chứng nào xác nhận kết quả. Chỉ hiển thị mục đích được ghi nhận. Nếu chưa có bằng chứng, ghi rõ phần còn thiếu.

### Bốn góc nhìn của cùng một tác vụ

Bảng sau là mục tiêu sản phẩm. Phần “Bốn tầng của một bản ghi thực thi” bên dưới mô tả cách dùng bản hiện tại. Giữ tên các tầng hiện có. Các tên Quy trình, Luồng chạy và Phụ thuộc từng được đề xuất nhưng chưa chốt đổi tên.

| Tầng | Cần quan sát | Ví dụ giả định khi yêu cầu kiểm tra email trùng lúc nhập Excel |
| --- | --- | --- |
| Nghiệp vụ | Yêu cầu, quy tắc, bước và nhánh bị tác động. Đối chiếu yêu cầu với phần đã triển khai và đường đi đã quan sát. | Yêu cầu phát hiện email trùng trước khi lưu. Khi mới có yêu cầu, chưa kết luận đã chặn được bản ghi trùng. |
| Thực thi | Chuyển giữa Hoạt động AI và Thực thi chương trình. Giữ đúng tác vụ và bước đang xem khi có liên kết. | Một bên cho thấy AI đọc, sửa và chạy kiểm thử. Bên kia cho thấy lời gọi kiểm tra email, giá trị trả về và nhánh thực tế nếu có bản ghi. |
| Kiến trúc | Quan hệ giữa hàm, lớp, tệp, module, API và cơ sở dữ liệu. Phân biệt phụ thuộc tĩnh, lời gọi thực tế và ảnh hưởng tiềm năng. | Xem dịch vụ nhập có gọi hàm tra cứu trong repository hay chưa và nơi nào dùng chung hàm đó. |
| Mã nguồn | Tệp, lớp, hàm, dòng, phiên bản và diff thêm, sửa, xóa. Từ thay đổi truy ngược về yêu cầu, agent và bằng chứng. | Mở đúng đoạn kiểm tra email và xem kiểm thử liên quan nếu có. |

Ví dụ email trùng chỉ minh họa cách đánh giá tính năng tương lai. Không thêm bước này vào bản ghi Excel có sẵn hoặc sửa dự án Vision Education chỉ vì ví dụ trên.

### Hai loại thực thi

- **Hoạt động AI** ghi agent, thời gian, thao tác đọc hoặc sửa tệp, công cụ, lệnh, kết quả và lỗi. Phân biệt lệnh được đề xuất, đã gọi và đã hoàn tất.
- **Thực thi chương trình** ghi lượt chạy, thứ tự gọi, quan hệ cha con, đầu vào, đầu ra, thời lượng và ngoại lệ. Có thể có nhiều lượt cho một thay đổi hoặc chưa có lượt nào.
- Khi AI viết xong nhưng chưa chạy, hiển thị thay đổi và trạng thái chưa kiểm chứng. Nếu chỉ có bản ghi chạy độc lập, cho phép xem nó mà không gán cho một AI cụ thể.

### Đồng bộ thời gian thực và truy vết hai chiều

1. Theo dõi từng dự án, nguồn AI, phiên, tác vụ và agent. Giữ danh tính agent cha và con khi có. Hai AI có thể sửa cùng một tệp, kể cả cùng một hàm. Tên tệp, tên hàm hoặc thời điểm gần nhau không đủ để quy tác giả.
2. Mục tiêu là đi từ yêu cầu → thao tác AI → phần mã thay đổi → thành phần liên quan → lượt chạy và kiểm thử, rồi truy ngược lại. Ưu tiên mã định danh do nguồn cung cấp, đường dẫn tương đối trong dự án và phiên bản mã. Đây là quan hệ có thể nhiều đối nhiều. Chỉ nối phần có căn cứ.
3. Khi AI đọc, thêm, sửa hoặc xóa mã, cập nhật các tầng có bằng chứng liên quan. Giữ phân biệt giữa bước AI đang xử lý và bước người dùng đang xem. Không tự kéo người dùng khỏi bước đã chọn hoặc trộn dữ liệu mới vào bản ghi lịch sử.
4. Khi đổi tầng, giữ lựa chọn và đồng bộ viền chọn, cột Chi tiết, đường đi và vị trí mã. Nếu có nhiều kết quả, cho chọn đúng lượt hoặc agent. Nếu thiếu liên kết, giải thích dữ liệu còn thiếu thay vì nhảy đến bước đầu tiên.
5. Có thể kiểm tra lại bằng dữ liệu có nguồn gốc rõ ràng. Bảo toàn dữ liệu đã che. Không lưu nội dung chat, khóa, mật khẩu hay tham số nhạy cảm vào tài liệu bàn giao.

### Ý nghĩa trạng thái

| Trạng thái | Căn cứ tối thiểu |
| --- | --- |
| Đã viết | Ghi nhận thay đổi thành công hoặc có diff. Đọc tệp hay thông báo dự định sửa chưa đủ. |
| Đã chạy | Có bằng chứng thực thi đúng phạm vi. Phân biệt bắt đầu, đang chạy, đã trả về và kết thúc lỗi. |
| Đã kiểm thử | Có kết quả kiểm thử, nêu rõ qua, trượt hoặc bỏ qua, phạm vi và phiên bản nếu biết. |
| Có lỗi | Hiển thị ngoại lệ, mã thoát, kiểm thử trượt hoặc lỗi công cụ tại đúng bước. Phân biệt cảnh báo với lỗi. |
| Chưa kiểm chứng | Thiếu bằng chứng cho yêu cầu hoặc phiên bản hiện tại. Kiểm thử cũ hay cùng tác vụ chưa đủ chứng minh thay đổi mới đúng. |

Các trạng thái có thể cùng tồn tại. Ví dụ một hàm đã viết và đã chạy nhưng còn thiếu kiểm thử cho nhánh email trùng. Không hiển thị phần trăm hay thời gian dự kiến khi không đo được. Đã xếp hàng chat chưa đồng nghĩa với AI đã nhận hoặc đã phản hồi.

### Hướng giao diện

- Ưu tiên sơ đồ dọc ở giữa, đường nối mảnh có nhãn rõ, tránh chồng mũi tên. Cho phép lọc lượt, thu nhánh, cuộn và phóng to mà vẫn đọc được chữ. Thu nhỏ để nhìn quan hệ tổng thể, phóng to để xem hàm và thao tác. Chỉ hiện bản đồ nhỏ khi cần.
- Nền trắng hoặc xám nhạt, góc thẻ 6–8 px, viền mảnh, ít bóng. Inter cho giao diện, JetBrains Mono cho mã. Xanh dương đang chạy, xanh lá thành công, cam chờ, đỏ lỗi. Kèm chữ hoặc biểu tượng. Tránh neon, gradient trang trí và điều hướng lặp.
- Giữ thanh bốn tầng nổi bật, lịch sử theo dự án bên trái, Chi tiết và Chat bên phải, bảng phụ thu gọn ở dưới. Giữ tối đa hai cửa sổ CodeBranch, ưu tiên dùng lại bản xem thử và bảo vệ nội dung chưa gửi.

### Bàn giao cho nhiều AI

Đọc cả hai tệp trước khi sửa. Đối chiếu mã và thay đổi hiện có trong vùng sẽ sửa, kể cả khi không có Git. Không ghi đè công việc của người dùng hoặc AI khác. Nếu nhiều AI làm song song, ghi phạm vi từng phần và đọc lại bản mới nhất trước khi hợp nhất tài liệu. Khi kết thúc, ghi ngày, mục tiêu, tệp đã thay đổi, quyết định và lý do, cách kiểm tra, kết quả, giới hạn và bước tiếp theo. Ghi rõ phần nào chỉ là đề xuất.

**Đã có** bốn tầng, lịch sử, cây thực thi, bảng Chi tiết, Chat, quan hệ trực tiếp, đọc mã Python hiện tại và diff khi có. Đã thử đường đi từ bước lưu học sinh đến hàm trong bản ghi Excel. Những kiểm tra đó không chứng minh toàn bộ mục tiêu đồng bộ thời gian thực.

### Đồng bộ bốn tầng · 15/12/2026

- `app.js`, `index.html`, `flow-theme.css`, `flow.jsx`, `engineering.jsx` và `activity.mjs` dùng chung lựa chọn. Ở Luồng AI trực tiếp, máy chủ và giao diện kiểm tra dữ liệu theo chu kỳ khoảng 2 giây mỗi bên, có thể chậm hơn khi quét dự án. Khi người dùng chọn thao tác để xem, giữ bước đó cho tới khi bấm Theo dõi tiếp. Nếu bước rời cửa sổ dữ liệu, giữ ảnh chụp gần nhất và báo phạm vi. Lịch sử độc lập với luồng trực tiếp. Bản ghi chạy chưa kết thúc vẫn nhận cập nhật.
- `syncObservation` đối chiếu sự kiện, `taskItems` giới hạn bằng chứng theo lượt, tác vụ, agent và loại hoạt động. `evidence` phân biệt thay đổi, thực thi, kết quả lệnh kiểm thử và lỗi. Tầng Nghiệp vụ của tác vụ AI chưa có luồng chạy chỉ tổng hợp bằng chứng. Không dựng nhánh nghiệp vụ từ nhật ký công cụ.
- `server.py`, `run_history.py`, `trace_run.py` hỗ trợ liên kết rõ ràng bằng mã lượt AI trong dự án. Trong Ghi luồng thực thi, chọn Liên kết với tác vụ AI để tạo lệnh có `--ai-run`. Xem [RUNTIME.md](RUNTIME.md). Tầng Thực thi cho đổi giữa hoạt động AI và các lượt chương trình đã liên kết. Những lượt cũ như Excel vẫn độc lập.
- `matchingCalls` chỉ nối trực tiếp hàm khi cùng mã lượt AI, đường dẫn, tên hàm đầy đủ và SHA-256 tệp. Nhiều kết quả thì chọn vị trí. Python đọc tệp trên đĩa ở lần gọi đầu, không chứng minh mã đã nạp giống tệp khi có chỉnh sửa giữa lượt. Node.js hiện liên kết cấp tác vụ.
- Đã build, kiểm tra cú pháp, 24 kiểm thử JS và 20 Python đều qua. `activity.test.mjs`, `test_runtime.py` và smoke test trong `desktop.py` kiểm tra lựa chọn, hai agent mô phỏng, khác phiên bản, nhiều lời gọi, tiếp tục theo dõi và cách ly dự án. Đã xem lại Excel #42 qua bốn tầng và quay lại Nghiệp vụ trên bản chạy từ mã nguồn. Không chạy lại chương trình LMS.
- **Còn mở** thử xuyên suốt bằng hai AI thật cùng sửa mã và một lượt chạy có liên kết, đối chiếu phiên bản Node.js, độ bao phủ kiểm thử, ảnh hưởng gián tiếp và tự động kiểm chứng quy tắc nghiệp vụ. Chưa đóng gói lại.

**Các tình huống cần thử khi triển khai** gồm hai agent sửa cùng tệp, AI chỉ đọc, đã sửa nhưng chưa chạy, chạy có ngoại lệ, kiểm thử trượt rồi sửa và chạy lại, thiếu lịch sử hội thoại, xem bản ghi cũ sau khi mã thay đổi. Với từng tình huống, thử chuyển tầng theo cả hai chiều, kiểm tra nguồn bằng chứng và xác nhận không gán nhầm tác vụ.

**Bàn giao ngày 15/12/2026** đã bổ sung định hướng và quy trình phối hợp vào `CONTEXTS.md` và `AGENTS.md`. Chỉ thay đổi tài liệu. Kiểm tra bằng cách đọc lại, đối chiếu các mục bắt buộc và kiểm tra liên kết nội bộ. Không chạy lại ứng dụng trong lần ghi tài liệu này.

## Quy ước cập nhật sau mỗi công việc

Trước khi báo kết quả, cập nhật `CONTEXTS.md` trước rồi cập nhật `AGENTS.md`. Ghi việc đã làm, quyết định, kết quả kiểm tra và phần còn mở vào đây. Ghi hướng dẫn cho lần làm việc tiếp theo vào `AGENTS.md`. Nếu không có quy tắc mới, chỉ cập nhật mục bàn giao ngắn trong tệp đó.

### Cập nhật ngày 15/12/2026

- Đã gọn điều hướng, giữ bốn tầng, đồng bộ bước chọn với cột Chi tiết và chuyển các tab phụ xuống bảng dưới. Đã kiểm tra 40 bài tự động, smoke test và xem lại lượt Excel trên bản chạy từ mã nguồn.
- Đã ghi quy ước cập nhật cả hai tệp theo yêu cầu của người dùng. Lần này chỉ sửa tài liệu, kiểm tra bằng cách đọc lại hai tệp.

## Bốn tầng của một bản ghi thực thi

| Tầng | Câu hỏi cần trả lời | Cách xem |
| --- | --- | --- |
| Nghiệp vụ | Quá trình đi qua những bước nào và tách nhánh ở đâu? | Lọc theo lượt, bấm một nút để xem chi tiết ở bên phải. Bấm đúp hoặc chọn Thực thi để xem cây gọi hàm. |
| Thực thi | Hàm nào gọi hàm nào, mất bao lâu? | Chọn lượt, đọc cây lời gọi và phần diễn giải điều kiện nếu có. Bấm tên hàm để mở Mã nguồn. |
| Kiến trúc | Thành phần nào gọi hoặc được gọi trực tiếp? | Đổi mức thu phóng để xem theo tệp, hàm và chi tiết. Phân biệt lời gọi đã ghi với quan hệ từ chỉ mục. |
| Mã nguồn | Lời gọi này nhận gì, trả gì và nằm ở đâu? | Chọn nút trên cây để xem tệp, dòng, tham số, kết quả và mã Python hiện tại nếu khớp chỉ mục. |

Người dùng muốn nhìn thấy luồng thực sự với điểm bắt đầu, mũi tên, hình thoi ở điểm phân nhánh và điểm kết thúc. Tránh bố cục chỉ có các danh sách đặt cạnh nhau. Với cây hàm lớn, các hàm con nằm bên dưới hàm cha, nối qua đường dọc chung và mũi tên ngắn.

## Ví dụ kiểm tra trên máy này

Lượt **LMS · Nhập Excel, mật khẩu ban đầu và lưu MySQL** thuộc dự án Vision Education. Mở lại bản ghi đã lưu bằng PowerShell từ thư mục CodeBranch.

```powershell
.\.venv\Scripts\python.exe desktop.py --project D:/vision-education-lms --run 359541f68a8ec8c446e30509
```

Lệnh mở một cửa sổ mới. Mã lượt chỉ dùng được khi máy có lịch sử tương ứng trong `%LOCALAPPDATA%\CodeBranch\history`. Nếu thiếu, chọn một lượt có sẵn trong **Lịch sử chạy**. Xem [RUNTIME.md](RUNTIME.md) khi cần ghi lượt mới.

- Bản ghi có 56 lời gọi trong 6 tệp. Ba lần gọi `upload()` lần lượt gồm 14, 28 và 14 lời gọi, tính cả hàm gốc.
- Cả ba lượt đều đọc và kiểm tra dữ liệu. Chỉ lượt 2 ghi nhận hai lần gọi `hash_password()`, một lần kiểm tra lại và lời gọi `insert()`. Việc gọi hàm lưu chưa đủ để xác nhận giao dịch đã commit.
- Chọn **Ghi danh sách học sinh** rồi mở **Thực thi** để xem #42 `insert()`. Trong **Kiến trúc**, kiểm tra quan hệ từ #18 `process()` đến #42. Mở **Mã nguồn** để xem `repository.py` từ dòng 37.

## Cột phải và Chat

Ở tầng Nghiệp vụ trên màn hình rộng, cột phải có Chi tiết và Chat. Chi tiết gộp vị trí mã, đầu vào, đầu ra và tệp trong lượt. Bấm bước để cập nhật cả viền chọn và bảng chi tiết. Timeline, Logs, Kết quả và Tệp liên quan mở bên dưới sơ đồ. Kéo cạnh trên để đổi chiều cao hoặc bấm lại tab để thu gọn. Trên màn hình hẹp có thể mở Chat từ thanh trên cùng. Chat dùng phiên Codex mà dự án hiện tại nhận diện, có thể khác phiên đã tạo bản ghi lịch sử. Khi mở, bảng tải lại hội thoại mỗi 5 giây. Gửi tin nhắn dùng hàng đợi Codex. Không gửi tin thử khi chỉ kiểm tra hiển thị.

## Bản đồ mã nguồn

| Tệp | Vai trò |
| --- | --- |
| `desktop.py`, `server.py` | Cửa sổ pywebview, cầu nối Python, theo dõi dự án, lập chỉ mục và cung cấp dữ liệu. |
| `index.html`, `app.js` | Khung ứng dụng, trạng thái, lịch sử, chuyển tầng và bảng chi tiết. |
| `activity.mjs` | `executionGroups` nhóm lượt và bước nghiệp vụ. `runtimeTree` xếp cây lời gọi. `agentFlow` xếp hoạt động AI và nhánh tệp. |
| `engineering.jsx` | Hiển thị yêu cầu, kiến trúc và mã nguồn dựa trên dữ liệu từ `inspectTrace` trong `activity.mjs`, lịch sử hội thoại và chỉ mục. |
| `flow.jsx`, `flow-theme.css` | `BusinessMap` vẽ lưu đồ SVG. `TraceOverview` hiển thị Nghiệp vụ và Thực thi. React Flow vẽ cây chi tiết. |
| `run_history.py`, `trace_run.py`, `trace_node.cjs` | Lưu lịch sử SQLite theo dự án, ghi lời gọi Python và Node.js. |
| `build-flow.cjs`, `CodeBranch.spec` | Build giao diện bằng esbuild và đóng gói ứng dụng bằng PyInstaller. Đây là hai bước riêng. |

## Giới hạn của bản thử nghiệm

Các nhãn nghiệp vụ và phần diễn giải điều kiện nhập Excel được viết riêng cho mô-đun nhập học sinh. Luồng khác dùng tên hàm và quan hệ gọi đã ghi. Hình thoi thể hiện nơi các đường đi quan sát được khác nhau. Nhật ký có thể thiếu giá trị điều kiện, dữ liệu đầu vào hoặc kết quả.

Tầng Mã nguồn hiển thị phần thay đổi khi có bản ghi và có thể đọc hàm Python hiện tại kèm số dòng khi khớp chỉ mục. Mã hiện tại có thể khác phiên bản lúc chạy. Quan hệ trực tiếp chưa bao quát tác động gián tiếp tới API hay cơ sở dữ liệu.

Với hoạt động AI, chỉ hiện yêu cầu khi tìm thấy tin nhắn cùng mã lượt trong lịch sử gần đây. Kiểm thử cùng tác vụ chỉ là đầu mối để đối chiếu. Không tự gán hội thoại hiện tại cho lượt nhập Excel đã lưu.

## Độ rộng cột phải · 15/12/2026

Ở cửa sổ rộng trên 1000 px, kéo đường phân cách giữa sơ đồ và Chi tiết hoặc Chat. Phím trái và phải chỉnh 16 px, bấm đúp đặt lại 320 px. DesktopAPI.sidebar_width lưu độ rộng tại %LOCALAPPDATA%\CodeBranch\sidebar-width.txt. Đã build, kiểm tra đọc ghi riêng và kéo trên luồng Excel từ 320 lên 440 px, xác nhận tệp lưu 440. Chưa thử kéo trong Chat.

## Chat và lịch sử · 15/12/2026

Đã lọc khối công cụ và dấu nhập phiên khỏi tin nhắn. Phiên nhập chỉ xem khi nhận diện dấu nhập. Chat cho chọn tối đa 20 phiên Codex Desktop cùng thư mục. Đọc riêng hàng chờ theo phiên từ queue_1.sqlite và danh sách phiên từ state_5.sqlite ở chế độ chỉ đọc. Phiên thử nghiệm đuôi f22e1e01 có hai tin đang chờ. Chưa gửi lại hoặc xóa. Tin mới dùng queue --resume, không đảm bảo phiên sẽ trả lời. Đã kiểm tra đọc hai tin chờ, danh sách phiên, 40 kiểm thử và smoke test. Chưa gửi thử. Mặc định ẩn các mốc vòng đời đơn lẻ khi có lượt khác, vẫn xem qua tìm kiếm hoặc Xem tất cả.

## Zoom Thực thi và rà soát Mã nguồn · 15/12/2026

Đã sửa flow.jsx và app.js, build lại giao diện. Cây lời gọi hỗ trợ zoom 8–200% bằng con lăn quanh con trỏ và nút trừ/cộng. Kéo nền để di chuyển, bấm tỷ lệ để trở về 100% tại lời gọi đã chọn. Nút căn toàn bộ vẫn riêng. Qua kiểm tra cú pháp và 24 kiểm thử JS. Trên lượt Excel đã thử con lăn 100% → 57% → 100% và hai nút 100% → 80% → 100%, giữ lựa chọn #47. Chưa thử cảm ứng. Đề xuất chưa áp dụng ở Mã nguồn gồm gộp các thông báo thiếu dữ liệu, bỏ nút quay lại Kiến trúc trùng tab và ẩn bản mã lặp ở cột phải.

## Thực thi từng lượt và zoom bốn tầng · 15/12/2026

- Sửa activity.mjs, flow.jsx, engineering.jsx, app.js, index.html và flow-theme.css. Tầng Thực thi của chương trình hiển thị một cây dọc theo lượt đang chọn. Danh sách phía trên đổi lượt, đường gọi hàm theo bước, cột phải lọc cùng lượt. Timeline vẫn có đủ các lượt. Việc thu nhánh không xóa bản ghi. Khi đổi kích thước cửa sổ, căn giữa cây theo chiều ngang.
- Cả bốn tầng có nút +, − và phím Ctrl +/−/0. Sơ đồ Nghiệp vụ hỗ trợ con lăn và nút vừa khung. Thực thi dùng React Flow. Kiến trúc có zoom riêng với bộ chọn mức chi tiết. Mã nguồn dùng Ctrl + con lăn để giữ cuộn đọc code. Kiến trúc và Mã nguồn có tỷ lệ riêng 50–250%.
- Đã build, kiểm tra cú pháp app.js, qua 25 kiểm thử JS gồm bài mới trong activity.test.mjs và smoke test. Đã thử nút zoom Nghiệp vụ, Kiến trúc, Mã nguồn và con lăn Thực thi, đổi lượt 1 sang 2 trên bản ghi Excel. Chưa thử đầy đủ phím tắt và màn hình cảm ứng.

## 15/12/2026 — Chuyển máy
Chuẩn bị Git nhánh main cho vuxgiakhanh-source/CodeBranch. Xem README.md để cài và chạy. Bỏ qua môi trường, upstream, bản đóng gói và dữ liệu cục bộ. Đã đạt 25 test Node và 20 test Python.
Tạm dừng nâng cấp Kiến trúc và Mã nguồn theo yêu cầu chuyển máy. structure.py và server.py phân tích route, ORM và phụ thuộc. desktop.py và run_history.py bổ sung truy vấn phiên bản và dòng nguồn. explore.mjs có mô hình đồ thị và so sánh mã. app.js chỉnh zoom và giảm hiển thị trùng. Còn nối các phần này và highlight.js vào engineering.jsx, kiểm tra đồng bộ lựa chọn, zoom bốn tầng và mở lại luồng Excel khi có dữ liệu. Chưa kiểm chứng giao diện mới.
