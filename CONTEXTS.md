# Bối cảnh dự án CodeBranch

<!-- 15/12/2026: Đã đối chiếu mục tiêu bốn tầng với bàn giao chuyển máy để giải thích sản phẩm. Chỉ cập nhật tài liệu, chưa chạy ứng dụng. Phần tích hợp còn mở ở mục Chuyển máy. -->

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

## 15/12/2026 — Dùng thử trên máy mới
Tạo .venv, cài pywebview, mở desktop.py từ nguồn. Hai test_forwarding và test_missing_or_private_default đạt, bản ghi Đọc chữ ký hàm Python có 3 lượt, 20 lời gọi. Lượt 1 giữ visit #2 qua bốn tầng tới evidence.py dòng 105 và quay về, nhưng bộ lọc về Tất cả. Lượt 2 trả None. Kiến trúc hiện hai thẻ reference giống nhau. Hoạt động AI nhiều nhãn chung. Đề xuất giữ lọc, nêu kết quả từng nhánh và phân biệt lời gọi lặp. Chỉ đánh giá, chưa sửa ứng dụng, chưa thử Excel, bản đóng gói hay diff liên kết AI.

## 15/12/2026 — Nghiệp vụ và Chat thu gọn
- activity.mjs, flow.jsx, engineering.jsx, flow-theme.css và build-flow.cjs. Tách tên diễn giải khỏi hàm, hiển thị kết quả gốc theo nhánh, giữ lọc theo bản ghi, thêm số lời gọi và tô màu Python. Đã build lại bundle và thông báo giấy phép. Chưa suy ra điều kiện rẽ nhánh từ kết quả.
- index.html, app.js, desktop.py và codex_chat.py. Chat hai dòng, nháp theo phiên, tham chiếu đường dẫn tệp cục bộ. Model phiên dùng queue, chọn model riêng dùng exec resume trực tiếp sau kiểm tra lịch sử và hàng chờ. Đã đọc 9 model và kiểm tra đúng phiên trên UI. Chưa gửi tin, chưa thử hộp chọn tệp thật.
- Qua node --check, 26 test JS và 22 test Python gồm activity.test.mjs, test_chat_selection.py với gửi giả lập. Smoke trên CodeBranch dừng vì chỉ có 2 thẻ trong khung, bài thử yêu cầu trên 2 và có nhánh hai bên. Chạy lại với dự án tạm 4 thư mục đạt OK lúc 20:13:54. Bản nguồn lọc 17/1/2 lời gọi, qua 4 tầng và trở lại vẫn giữ lượt 1, visit #2 dòng 105. Chưa kiểm tra bản đóng gói, Excel, nhóm thao tác AI và đồ thị ảnh hưởng đầy đủ.

## 15/12/2026 — Chat và công việc hiện tại
- codex_chat.py, desktop.py và app.js theo dõi thay đổi nhật ký đúng phiên và ID hàng chờ mỗi 150 ms khi chờ, đọc lại lịch sử khi có thay đổi, có cơ chế đọc định kỳ dự phòng. Giữ vị trí đọc và thêm nút Tin mới nhất. Chỉ cập nhật theo tin đã ghi, chưa có dữ liệu từng chữ.
- app.js, engineering.jsx và flow-theme.css mở Nghiệp vụ mặc định cho luồng trực tiếp. Hiện yêu cầu đầu và cập nhật AI cuối khớp mã lượt, thu chi tiết kỹ thuật. Đã build, kiểm tra cú pháp, đạt 26 test JS và 23 test Python gồm test_chat_selection. Trên bản nguồn đã thấy cùng cập nhật mới tự hiện trong Chat và Nghiệp vụ đúng phiên. Không gửi thử. Chưa đo độ trễ đầu cuối, chưa chạy lại smoke hoặc bản đóng gói. Còn cải thiện nhóm công việc và bằng chứng khi một tác vụ trải qua nhiều lượt chạy.

## 15/12/2026 — Thu thanh bên và gửi trực tiếp
- flow-theme.css và bundle đã build. Thanh thu gọn không chiếm cột 62 px. Đã mở, thu lại và kiểm tra giao diện bản nguồn khi Chat mở.
- app.js và codex_chat.py dùng exec resume theo đúng phiên cả khi không chọn model. Nếu đang bận hoặc có tin chờ, giữ nháp và báo chưa gửi. Đối chiếu thêm sự kiện vòng đời vì lịch sử CLI có thể báo interrupted khi phiên desktop vẫn chạy. Không tự xử lý tin chờ.
- node --check app.js và 3 test_chat_selection đạt. Kiểm thử gửi bằng mock, chưa gửi thật khi đóng Codex, chưa chạy lại smoke hay thử bản đóng gói.

## 15/12/2026 — Phản hồi khi nhấn Enter
app.js hiển thị tin cục bộ ngay với trạng thái đang gửi, giữ ô soạn cho nháp mới, đối chiếu tin mới theo phiên và giữ tin lỗi để khôi phục. codex_chat.py chỉnh thông báo bận. Đã qua node --check app.js, 3 test_chat_selection và 6 điều kiện WebView giả lập trong check_chat_ui.py. Mở đúng phiên trên bản nguồn. Chưa gửi tin thật, chưa đo độ trễ phản hồi Codex. Không tự gửi nháp thứ hai khi lượt trước đang chạy.

## 15/12/2026 — Đóng Codex Desktop
Đối chiếu codex_chat.py, trợ giúp CLI và tài liệu Codex. CodeBranch gọi exec resume theo mã phiên khi rảnh. Chưa đóng Desktop hay gửi thật, chưa xác nhận quyền ghi và công cụ của lượt CLI. Chỉ sửa tài liệu.

## 15/12/2026 — Khôi phục sơ đồ mặc định
app.js mở Thực thi khi khởi động và trở về Luồng AI trực tiếp. Giữ tóm tắt tại Nghiệp vụ. Đã mở sơ đồ ở cửa sổ bản nguồn hiện có, thu bảng chi tiết, giữ Chat. Qua kiểm tra cú pháp và 26 test JS. Chưa khởi động lại sau đổi mặc định.

## 15/12/2026 — Sơ đồ công việc và Chat
Cài frontend-design và web-design-guidelines vào Codex cá nhân. engineering.jsx, flow-theme.css, index.html và app.js hiển thị yêu cầu gần nhất cùng lượt, các nhóm hoạt động và cập nhật sau yêu cầu. Nhánh chỉ phân loại sự kiện, chưa chứng minh quan hệ nhân quả. Agent nằm trong menu ba chấm. chat-view.mjs dùng markdown-it, tắt HTML và tải ảnh ngoài, thay phần mô tả tệp bằng nhãn. Cập nhật package, build-flow.cjs và bundle.
Đã build, kiểm tra app.js, qua 29 test JS gồm chat-view.test.mjs, 3 test Chat Python và 6 điều kiện WebView giả lập. Đối chiếu 4 tin có 6 ảnh, đã ẩn phần bao và giữ nhãn. Đã khởi động lại bản nguồn, xem Thực thi mặc định, Nghiệp vụ với Chat và menu phụ. Chưa thử bản đóng gói, màn hình hẹp hoặc gửi thật. Chưa có ảnh thu nhỏ hay mở liên kết trong Chat.

## 15/12/2026 — Giao diện Studio
studio.css nhập từ flow.jsx. Đồng bộ màu, biểu tượng, sơ đồ, Chat, tìm hàm và tô màu mã. Gom thao tác JavaScript thành công liên tiếp cùng phạm vi, cho mở lại. Tìm lịch sử theo cả tiêu đề hiển thị.
Build, kiểm tra cú pháp, 30 test JS, 23 test Python, 6 kiểm tra Chat giả lập và smoke desktop dự án mẫu đều qua. Sau sửa tìm kiếm đã thử “chữ ký” và chuyển bốn tầng trên bản nguồn, giữ Lượt 1, visit #2 dòng 105. Đã xem ở hai chiều rộng và mở lại luồng AI cạnh Chat. Cửa sổ thấp có thể cần kéo sơ đồ xem bước cuối. Chưa gửi thật hay thử bản đóng gói.
<!-- 15/12/2026 Tổng quan dự án. Đã đọc bàn giao Studio và git status, chỉ cập nhật CONTEXTS.md và AGENTS.md. Chưa chạy lại ứng dụng. Còn mở việc xác minh đồng bộ thời gian thực. -->
<!-- 15/12/2026 Đánh giá hiện trạng. Đối chiếu activity.mjs và app.js, chạy lại 30 test JS và 20 test contract/runtime/server đều qua. Chỉ sửa tài liệu. Chưa đo 3/10/30 giây, thử hai AI thật hoặc bản đóng gói. -->
<!-- 15/12/2026 Người dùng báo Chat không hoạt động và vai trò bốn tầng chưa rõ. Ngoài sandbox, cầu nối Python thấy 2 phiên dự án, 9 model, đọc được lịch sử và trạng thái hàng chờ một phiên. 3 test Chat qua. Chưa xác định lỗi giao diện hay gửi nhận, chưa gửi thử. Đề xuất dùng cùng một ví dụ xuyên bốn tầng. -->
<!-- 15/12/2026 Đề xuất bốn góc nhìn cùng bước Gửi tin. Minh họa theo mã hiện tại và test_model giả lập đã chạy đạt, cú pháp JS đạt. Chưa thử giao diện, chưa xác định nguyên nhân lỗi thực tế. Chỉ sửa tài liệu trong dự án. -->

## 15/12/2026 — Gửi thật và sơ đồ Nghiệp vụ
Theo yêu cầu đã gửi một tin từ ô soạn WebView tách riêng qua DesktopAPI và Codex CLI thật trong dự án tạm. Tin hiện ngay, giao diện xác nhận nhận sau 3,98 giây và hiện CB-1157 sau 5,75 giây. Một lần đo, chưa phải phát từng token. Không thử gửi vào phiên người dùng đang bận. Kết nối lại đọc lại lịch sử đúng phiên, không gửi lại. Bản nguồn mở phiên khác theo nhật ký dự án, đã bấm và thấy báo đồng bộ. Cần kiểm tra chọn phiên khi có nhiều AI.
Mặc định trực tiếp chuyển sang Nghiệp vụ. Dòng “Luồng dự kiến · A → B” của AI sau yêu cầu mới nhất cùng lượt tạo các bước dự kiến. Tách thay đổi, kiểm thử, lỗi khỏi luồng dự kiến. Chưa tự dựng luồng từ mã hoặc chứng minh từng bước. Đã build, kiểm tra cú pháp, qua 31 test JS, 3 test Python Chat và 7 điều kiện WebView. Đã xem giao diện khi thiếu dữ liệu. Chưa thử Vision LMS, bản đóng gói hoặc đo lặp.

## 15/12/2026 — Luồng từ mã Vision LMS
business.cjs đọc Git và Tree-sitter, business.jsx vẽ sơ đồ tư duy trong canvas, desktop.py cung cấp business_flows và --business. Đã nối index.html, app.js, flow.jsx, studio.css, CodeBranch.spec và build. engineering.jsx rút gọn yêu cầu, tách tệp xem, sửa, kiểm thử và lỗi. Chat giữ riêng bên phải.
Kiểm tra trên bản nguồn với --project D:\vision-education-lms --business --chat. DesktopAPI từ chối sai dự án, nhận diện GET /me, PUT /change-password và POST /login. Đối chiếu bd9446d với cha, tên mẫu đổi sang hồ sơ. Xác nhận dòng 23, 24, 25, 33, 45 và meService.ts dòng 6, bốn biến mock. Đã xem sơ đồ, bấm nhánh lỗi, kiểm tra Git Vision sạch, 31 test JS và 7 điều kiện Chat giả lập đạt. Chưa có phiên Codex cho Vision nên không gửi được tại đó.
Giới hạn phân tích tĩnh bản Git mới nhất sửa từng tệp, tối đa 55 tệp TSX/JSX, mẫu try/catch một await gọi dịch vụ nhập tương đối. Không chứng minh tác giả AI, không chạy LMS. Chưa thử đóng gói, chưa nối lựa chọn bản đồ Git qua bốn tầng hay cập nhật bản làm việc theo thời gian thực.

## 15/12/2026 — Gộp luồng AI và mã
Bỏ mục Luồng từ mã riêng. flow.jsx và business.jsx hiển thị sơ đồ ở Luồng AI → Nghiệp vụ, giữ Chat, chọn tự động hoặc ghim chức năng. business.cjs đọc bản làm việc TSX/JSX và import tương đối, tối đa 55 tệp đầu vào, 80 tệp phụ thuộc mỗi luồng. desktop.py kiểm tra thay đổi theo chu kỳ, flow-work.mjs lọc theo tác vụ, lượt, agent và đường dẫn, yêu cầu đúng SHA-256 cho thay đổi đã lưu. Mới so với HEAD không chứng minh AI tạo tệp.
Đã build, kiểm tra app.js, qua 33 test JS và 17 test Python gồm test_business.py trên Git tạm với thêm và gỡ import, bỏ qua tệp rời. Đã xem bản nguồn Vision LMS với Chat, Git LMS sạch. Không có phiên AI LMS, chưa thử nhiều AI thật hoặc bản đóng gói. Chưa hỗ trợ mọi kiểu import và luồng, chưa bảo đảm liên kết bốn tầng khi thiếu bản ghi. Thử tiếp trên phiên có sự kiện thật.

## 15/12/2026 — Lượt sửa thật hồ sơ Vision LMS
Theo yêu cầu đã chạy phiên Codex riêng tại Vision LMS, lần đầu lỗi khởi tạo môi trường, tiếp tục cùng phiên thành công. StudentDashboardPage.tsx hiện lỗi và Thử lại, bỏ qua kết quả muộn, meService.ts giới hạn 10 giây. Không commit. Đã quan sát trên bản nguồn CodeBranch nhãn yêu cầu đọc rồi đã lưu trên trang và dịch vụ khi đang chạy, Chat nhận cập nhật. Sau mở lại chỉ hiện yêu cầu sửa từ lịch sử. Cần kiểm tra lưu bằng chứng phiên bản qua khởi động lại.
business.cjs và business.jsx nhận diện trạng thái lỗi, nút thử lại nối với useEffect, timeout và so sánh HEAD. Đã build và xem vòng lặp trên bản nguồn mới, qua 33 test JS và test_business. Phiên LMS báo build và ESLint hai tệp đạt, git diff --check đạt. Trong WebView cô lập với adapter Axios giả lập và tắt interceptor yêu cầu, đã thấy lỗi, bấm thử lại và thấy tên đúng sau lần gọi thứ hai. Chưa thử backend thật, đo độ trễ hay bản đóng gói.
15/12/2026 mở lại bản nguồn Vision LMS, xác nhận sơ đồ hồ sơ, vòng Thử lại và Chat cùng hiển thị. Không chạy lại kiểm thử.

## 15/12/2026 — Sơ đồ tư duy trang học sinh
business.cjs đọc thuộc tính JSX truyền biến mock và trường được dùng trong thành phần. page-map.jsx, business.jsx, studio.css hiển thị năm nhánh màu, cho thu mở và ẩn bảng Chi tiết mặc định. Nhãn tiếng Việt dùng ánh xạ cho các thành phần đã biết. Đã build, qua 33 test JS và test_business. Xem bản nguồn Vision LMS với Chat, chọn Hạn nộp bài đối chiếu dòng 84 và 63 rồi đóng chi tiết, bật lại theo dõi. Cửa sổ nhỏ có thể cần cuộn. Chưa thử bản đóng gói hoặc mọi loại thành phần.

## 15/12/2026 — Kéo nút và xem chi tiết nhánh
page-map.jsx cho kéo từng nút và cập nhật đường nối, có đặt lại bố cục. Vị trí giữ trong lúc xem sơ đồ. business.cjs và business.jsx hiện props, lời gọi, đối số, dòng mã và tệp liên quan theo bước. Đây là phân tích tĩnh, lời gọi trong thành phần không khẳng định đã chạy. Đã build, qua 33 test JS và test_business. Thử kéo Lịch học và xem props cùng lời gọi trong Việc cần làm trên Vision LMS. Chưa thử bản đóng gói.

## 15/12/2026 — Sơ đồ tuần tự
sequence-map.jsx và business.jsx thêm lựa chọn Tổng quan hoặc Tuần tự trong Nghiệp vụ. Dùng dữ liệu phân tích tĩnh hiện có cho giao diện, dịch vụ, API và các nhánh. Bấm bước mở chi tiết đang có. studio.css tạo đường sống, mũi tên phản hồi nét đứt và khung phân nhánh. Giữ ba tầng truy sâu và Chat. Qua npm run build và 33 test JS. Đã mở bản nguồn Vision LMS, thấy hai nhánh và Thử lại, bấm GET /me đối chiếu timeout trong meService.ts dòng 6. Chưa kiểm tra bản đóng gói hoặc giao dịch API thực.

## 15/12/2026 — Thu gọn điều hướng sơ đồ
index.html, app.js và studio.css gom Thực thi, Kiến trúc, Mã nguồn vào Xem sâu. Giữ tên tầng đang xem trên nút, đóng khi chọn, bấm ra ngoài hoặc nhấn Escape. Dải trạng thái rút ngắn khi thiếu chỗ. business.jsx chuyển Tổng quan và Tuần tự lên cạnh bộ chọn chức năng. Build, node --check app.js và 33 test JS đạt. Trên bản nguồn Vision LMS đã mở menu, chọn Mã nguồn, quay lại Nghiệp vụ và chọn Tuần tự với Chat bên phải. Chưa thử bản đóng gói.

## 15/12/2026 — Bảng chi tiết và hoạt ảnh AI
business.jsx, app.js và studio.css tách vùng cuộn sơ đồ với bảng chi tiết, chỉ zoom sơ đồ. Giữ tên bước trong tiêu đề và cuộn tối thiểu nếu nút bị khuất. page-map.jsx và sequence-map.jsx đánh dấu tệp có hoạt động AI đang diễn ra, riêng Tổng quan có đường nối chạy nét. Tôn trọng giảm chuyển động. Nút minh họa chạy trên tệp dịch vụ với nhãn Minh họa. Đã build, kiểm tra cú pháp và qua 33 test JS. Đã đối chiếu bảng Kết quả học tập ở zoom 70% và bật minh họa trên hai kiểu sơ đồ trong CodeBranch Vision LMS. Chưa quan sát chuyển trạng thái trên phiên AI thật trong lượt này hoặc thử bản đóng gói.

## 15/12/2026 — Thanh zoom và nhóm điều khiển
index.html, app.js và studio.css thêm thanh trượt 50–250% trong nhóm zoom các tầng dùng detail-zoom, đồng bộ nút trừ, cộng và về 100%. Các nút chi tiết lượt, theo dõi và ngừng cập nhật chuyển vào Tùy chọn với nhãn chữ. page-map.jsx hiện nhãn Đặt lại bố cục. Đã build, node --check app.js và 33 test JS đạt. Đã kéo từ 100% về 70% trong CodeBranch Vision LMS, mở Tùy chọn kiểm tra nhãn và đóng lại. Chưa kiểm tra bản đóng gói.

## 19/12/2026 — Thiết lập máy nguồn và đồng bộ smoke test

- Đã dùng Python 3.12.10 tại `C:\Users\HP\AppData\Local\Programs\Python\Python312\python.exe` để tạo `.venv`, cài toàn bộ `requirements-desktop.txt`, chạy `npm.cmd ci` và `npm.cmd run build`. Máy có Node.js 26.13.0, npm 11.20.0, Git 2.53.0, Codex CLI 0.173.0-alpha.4.1 và Claude Code 2.1.352. Chưa cài Antigravity vì đây là nguồn tùy chọn.
- Smoke test ban đầu phát hiện selector cũ: nút **Xem sơ đồ** đã chuyển khỏi tiêu đề sang nhóm tùy chọn kỹ thuật. `desktop.py` nay mở tab kỹ thuật, chờ nhóm tùy chọn render rồi bấm đúng nút; không đổi hành vi ứng dụng.
- Đã kiểm tra `node --check app.js`, 81 kiểm thử JavaScript và 170 kiểm thử Python đều đạt. Sau khi sửa smoke test, `py_compile desktop.py` đạt và báo cáo `%LOCALAPPDATA%\CodeBranch\smoke.txt` được ghi mới lúc 12:07:26 ngày 19/12/2026 với nội dung `OK`.
- Đây là bản chạy từ mã nguồn. Chưa đóng gói hoặc thử `CodeBranch.exe`; chưa gửi tin Chat thật và chưa cài nguồn Antigravity.

## 19/12/2026 — Sơ đồ chức năng OpenUI5 của Lena

- Đã tái hiện trong cửa sổ Lena: phần Nghiệp vụ chỉ hiện danh sách hàm. Thư mục gốc không có Git, bộ phân tích JS trước đó vẫn gọi Git, và cấu hình tuyến OpenUI5 chưa được hỗ trợ.
- `business_ui5.py` đọc tuyến và đích trong manifest, nối tới view XML và controller JS/TS có khai báo khớp. `desktop.py` đưa kết quả vào Sơ đồ chức năng và cấp danh sách tệp cho `business.cjs` khi dự án không có Git. Phân tích dựa trên mã hiện tại, chưa có bằng chứng chạy hoặc liên kết nghiệp vụ tới API Java.
- Đã build, qua 81 test JS và 17 test `test_business` gồm ca OpenUI5 không có Git. Trên bản nguồn Lena đã thấy 12 tuyến, mở Budgeting ở Tổng quan và Tuần tự, rồi quay lại toàn dự án. Chưa chạy ứng dụng Lena, chưa chạy lại smoke tự động hoặc bản đóng gói cho thay đổi này.

## 19/12/2026 — Budgeting từ OpenUI5 tới Spring Java

- `business_ui5.py`, `business-ui5.cjs` và `business.cjs` nối sự kiện XML hoặc `attachMatched` tới controller, lần theo lời gọi cục bộ và wrapper HTTP rồi khớp duy nhất phương thức và đường dẫn với khai báo Spring. `sequence-map.jsx` có nhóm theo thao tác, bằng chứng từng bước và tùy chọn hiện cập nhật model. `business.jsx` đưa đường dẫn XML → controller → `Api.ts` → handler Java sang Kiến trúc và Chi tiết. `CodeBranch.spec` đã thêm tài nguyên Node mới.
- Trên bản nguồn Lena, Budgeting hiện hai API. Mở trang hoặc làm mới nối `GET /api/planning-periods` tới `PlanningPeriodController.list()` rồi gọi danh sách ngân sách khi có kỳ mặc định. Đổi kỳ nối `GET /api/budgets?periodId=…` tới `BudgetController.forPeriod()`. Bấm hàng dẫn tới tuyến `budgetDetail`. Đã chọn API ngân sách, mở Kiến trúc, chọn nút Java để đọc `forPeriod()` và quay lại Tuần tự giữ đúng lựa chọn.
- Kiểm tra bản sao Lena đang mở: bản đồ liệt kê 492 tệp, nhận diện 12 tuyến OpenUI5, 11 tuyến có controller và nhóm lời gọi. Trong các nhóm đã dựng, 25 vị trí HTTP phân biệt theo tệp, dòng, phương thức và URL đều khớp một handler Spring. Số này chỉ tính nguồn và mẫu nhận diện được. Chưa kiểm chứng toàn bộ fragment, lời gọi động, dịch vụ Java xuống cơ sở dữ liệu hoặc đường đi lúc chạy.
- Build, 81 test JS, 17 test `test_business` và kiểm tra lại ca OpenUI5 không Git đều đạt. Chưa chạy máy chủ Lena, smoke tự động hoặc bản đóng gói trong lượt này.

## 19/12/2026 — Tuần tự linh hoạt, ngoại lệ và dữ liệu Spring của Budgeting

- Số cột của trình vẽ Tuần tự lấy từ danh sách thành phần. OpenUI5 thêm dịch vụ HTTP và API Java khi có căn cứ. Phần Spring thêm các cột Service, Repository, Truy vấn và Bảng dữ liệu theo kết quả phân tích. Giữ trình bày hiện tại của các bộ đọc khác. Tách `.catch()` và callback từ chối của `.then()` khỏi nhánh chính. Hiện `catch` Java và `throw new` từ mã nếu nhận diện được, chỉ gợi ý advice khớp loại lỗi nếu lỗi thoát tới Spring.
- `business-spring.cjs` đọc kiểu Java, lời gọi, Spring Data, `@Query`, `@Table` và DDL migration. Truy vấn sinh từ tên được ghi nhãn riêng, chưa biết SQL ORM phát ra. Hỗ trợ cả dự án Spring chỉ có backend. Nút **Vị trí chưa nối** mở dòng mã và lý do, ví dụ kiểu `JwtPrincipal`, `EmployeeService` hoặc phương thức thiếu khai báo tĩnh.
- Lena: `PlanningPeriodController.list()` nối tới `planning_period`, `org_unit`, `budget`, `training_request`. `BudgetController.forPeriod()` nối tới `budget`, `org_unit`, `audit_log`, `training_request`. Phân tích ghi 12 vị trí chưa nối ở API kỳ và 8 ở API ngân sách. Hai API không có khối catch Java được nhận diện trong các hàm đã nối. Controller OpenUI5 có `.catch()` ở dòng 171 và 188; đã thấy nhánh lỗi trong giao diện.
- Đã build, qua 81 test JS, 18 test `test_business` và chạy lại hai ca OpenUI5/Spring sau sửa nhánh lỗi. Đã xem bốn cột ở Đổi kỳ, mở năm cột qua **Xem phần xử lý**, đối chiếu `drawnByBudget()` và `Budget.java` / `V5__budget.sql` dòng 9. Chưa chạy Lena, xác nhận truy vấn thực thi, chạy smoke tự động hoặc bản đóng gói. Framework khác, mã sinh và phân giải động cần bộ đọc hoặc bằng chứng bổ sung.

## 19/12/2026 — Rà soát tám vị trí Budgeting và phạm vi đọc dự án

- `business-spring.cjs` bỏ comment khỏi khi đếm đối số Java và nối `BudgetView.of()`. Bốn vị trí getter `Budget.getId()`, `getStatus()` và hai `getUnitCode()` trỏ tới trường và `@Getter`. Ghi đây là suy luận từ mã, chưa xác minh bytecode do Lombok sinh; không suy luận khi có cấu hình Lombok hoặc accessor ngoài mẫu hỗ trợ. Nhận diện Java record accessor từ khai báo thành phần.
- Nối `scope.getClass()` tới hàm JDK và khai báo kiểu `AccessScope`. Mục **Cần chạy thật** giữ riêng câu hỏi phạm vi quyền thực tế của lần gọi. Hai vị trí **Vị trí chưa nối** còn thiếu mã hoặc bytecode phụ thuộc, gồm `JwtPrincipal.getPersonalNumber()` và `EmployeeService.getRolesForEmployee()`. Đã đối chiếu import, POM và tìm trong bản sao Lena cũng như cache Maven trên máy; chưa thấy hai thư viện tương ứng. Chưa chạy Lena, chưa biết dữ liệu quyền thực tế hoặc SQL do ORM phát ra.
- **Phạm vi đọc** có tìm đường dẫn, lọc trạng thái và mở tệp trong Bản đồ dự án. Trên giao diện Lena ghi 492 tệp trong danh mục: 97 tệp có bằng chứng liên kết sơ đồ, 200 tệp có chỉ mục hàm chưa vào sơ đồ, 195 tệp chỉ được liệt kê. Đây là trạng thái theo tệp, không đo bao phủ mọi hàm hay tệp bị loại khỏi danh mục quét.
- Đã build, kiểm tra cú pháp app.js, qua 81 test JS và 19 test `test_business`. Đã đối chiếu các số trong Phạm vi đọc, mở lại Budgeting → API ngân sách → Xem phần xử lý trên bản nguồn, thấy 2 vị trí chưa nối và 1 vị trí cần chạy thật. Chưa làm smoke tự động hoặc thử bản đóng gói.

## 19/12/2026 — Rà danh mục Lena, fragment, API độc lập và tác vụ định kỳ

- Bộ đọc dùng khai báo OpenUI5/Spring dùng chung: nhận `rootView`, fragment XML gắn tĩnh hoặc `Fragment.load({name, controller:this})` của controller hay lớp trợ giúp được khởi tạo rõ trong mã. Mở API Spring chưa ghép được frontend dưới nhóm riêng. Đọc tác vụ `@Scheduled`, thêm nguồn cho lịch thực tế chưa xác minh. Nhận thêm wrapper tải tệp bằng fetch và hằng chuỗi module ở mẫu có căn cứ. Không suy diễn URL động.
- Danh mục vẫn 492 tệp. Sau đối chiếu theo tệp: 157 có liên kết sơ đồ, 159 chỉ có chỉ mục hàm, 176 chỉ được liệt kê; tăng 60 tệp có liên kết so với lần trước. Bản đồ có 39 mục: 12 tuyến UI, 1 khung ứng dụng, 23 API Spring chưa nối frontend, 3 tác vụ định kỳ. Cả 13 view và 7 fragment XML trong danh mục đã có ít nhất một liên kết. Chưa xác nhận từng hàm hoặc toàn bộ nghiệp vụ. Nhóm còn lại gồm mã hỗ trợ, cấu hình, tài liệu và tài nguyên, không tự tạo chức năng từ tên tệp.
- Tuần tự OpenUI5 hiển thị `catch`, `finally` và `throw` có nguồn; Java giữ khai báo `throws`, lệnh ném lại và lời gọi bên trong khối catch ở nhánh lỗi. Request Export còn hai vị trí không phân biệt được overload của `RequestSpecifications.of`. Bộ đọc cú pháp toàn dự án vẫn báo tệp `RequestSpecifications.java`; có thể giữ các khai báo Java đọc được xung quanh. JPA Specification cần dữ liệu thử và log SQL; tác vụ định kỳ cần cấu hình hiệu lực và nhật ký. Vẫn giữ các điểm thiếu phụ thuộc như hai thư viện Budgeting đã ghi trước.
- Build, 81 test JS và 20 test `test_business` đạt. Đã mở bản nguồn, đối chiếu tổng 39 mục sau bỏ đếm trùng khung, rồi mở YearEndCloseJob → Tuần tự và thấy nhánh `catch (RuntimeException e)`. Chưa chạy Lena, job, smoke tự động hoặc bản đóng gói.

## 19/12/2026 — Tự nhận framework khi mở repo

- `framework_scan.py` nhận diện stack từ tệp khai báo và mẫu import trong danh mục dự án, kể cả nhiều stack trong thư mục con. Bộ đọc dựng sơ đồ tĩnh ở nền. **Framework** trong Nghiệp vụ chỉ rõ có sơ đồ, mới đọc một phần, thiếu điểm vào, thiếu công cụ hay chưa có bộ đọc, kèm tệp làm căn cứ. Phạm vi đọc và chỉ mục hàm vẫn dùng được khi chưa dựng được sơ đồ.
- FastAPI đọc độc lập với Node.js, thêm API chỉ có backend, lấy đường dẫn khi include router tương đối có đích duy nhất. Giữ tách handler Java và Python đã nối. Next.js, TanStack Router, React/JSX, OpenUI5, Spring Java, JavaFX và pywebview dùng bộ đọc hiện có. Vue, Django, Flask, Express và các stack đã nhận diện mà chưa có bộ dựng sơ đồ được báo rõ. Không thực thi mã hay script cài gói của repo để nhận diện.
- Kết quả lưu theo dự án, danh mục và phiên bản tệp khai báo. Bộ đọc báo lỗi tạm được thử lại, thiếu Git thì quét tệp trên đĩa. Node.js thiếu chỉ chặn phần cần Node; JDK 17+ hỗ trợ đọc JavaFX sâu hơn. Tuyến động, cách đăng ký mà bộ đọc chưa hiểu và framework chưa có adapter vẫn có thể thiếu sơ đồ.
- Đã build, kiểm tra cú pháp, qua 81 test JS và 46 test Python thuộc `test_business test_server test_contract`. Repo mẫu trộn Next.js, FastAPI, Vue tự dựng `/report` và `GET /items`, Vue có thông báo chưa có bộ đọc. Mô phỏng thiếu Node vẫn dựng FastAPI. Đã mở bảng Framework của repo mẫu trên bản nguồn; API đọc Lena vẫn trả 39 mục. Chưa chạy dự án được phân tích, smoke tự động hoặc bản đóng gói.

## 19/12/2026 — Thử mở repo thật hospitality-web

- Mở qua bộ chọn thư mục của bản nguồn trên cửa sổ tổng quan sẵn có. CodeBranch tự nhận TanStack Router và React/JSX, lập danh mục 512 tệp và dựng 14 tuyến qua TanStack Router thành 5 nhóm. Đã mở `/bills`, đối chiếu kết quả trên giao diện với `DesktopAPI.business_flows`, rồi để lại sơ đồ toàn dự án cùng bảng Framework.
- Framework báo React/JSX chưa có sơ đồ riêng và cần liên kết tĩnh được bộ đọc JSX hỗ trợ. `@tanstack/react-start` có trong package.json và plugin Vite nhưng chưa được báo riêng. `__root.tsx` và layout không có đoạn URL `_phone.tsx` không xuất hiện thành mục riêng trong 14 tuyến.
- Kết quả 14 tuyến chưa có liên kết HTTP. Đã đối chiếu loader `/bills` qua `getListClosedVisitsQueryOptions`, mã Orval và `apiClient` tới `GET /order/closed-visits`; sơ đồ dừng ở lời gọi tạo tùy chọn truy vấn và chưa báo cụ thể chỗ thiếu liên kết. Backend nằm trong repo riêng `hospitality-be`, ngoài phạm vi lần mở này. Cần cấu hình hoặc bản ghi chạy để xác minh base URL, giả lập và kết quả HTTP thực tế.
- Git của hospitality-web sạch sau khi kiểm tra. Chỉ cập nhật tài liệu bàn giao CodeBranch; không chạy frontend/backend, không chạy lại build, bộ test hoặc bản đóng gói.

## 19/12/2026 — TanStack Start, React Query và API Spring ở repo bên cạnh

- Framework nhận riêng TanStack Start từ khai báo gói/import; 14 tuyến tệp của hospitality-web dùng chung sơ đồ TanStack Router. Layout gốc, SSR và đăng ký động chưa có sơ đồ riêng. Bộ đọc Orval lần theo `queryFn`, hàm sinh request, mutator có đích tĩnh và `fetch`. Sơ đồ tuần tự thêm cột theo các đích có căn cứ, kèm mục Vị trí chưa nối và Cần chạy thật.
- Với dự án có cấu hình Orval, bộ đọc tìm hợp đồng OpenAPI 3 JSON hoặc YAML dạng khối trong repo Spring Git cùng thư mục. Liên kết ngoài repo cần tiêu đề trùng với client sinh mã, cùng operationId, HTTP method, mẫu đường dẫn và controller khớp duy nhất sau khi áp dụng đường dẫn từ servers. Không chọn thay người dùng khi nhiều tuyến khớp. Cho mở cả tệp đối với bằng chứng ngoài repo đã được phép theo kết quả; dấu phiên bản tính cả tệp liên quan của backend.
- Đã đối chiếu `/bills` → `getListClosedVisitsQueryOptions` → `listClosedVisits` → `apiClient` → `GET /api/v1/order/closed-visits` → `ClosedVisitController.listClosedVisits` của hospitality-be. Bộ đọc Spring tiếp tục qua cài đặt duy nhất tìm thấy của `OrderService`, tới `ClosedVisits.list`, repository, truy vấn và bốn bảng `plt_parameter`, `ord_visit`, `ord_check`, `ord_order`. Còn một liên kết tĩnh ở `visit.getId()`; đã tìm thấy khai báo trong `BaseEntity`, bộ đọc chưa truy vết lời gọi kế thừa này. Đã loại cảnh báo nhầm tham số JPQL `:from` thành tên bảng.
- Cần lượt chạy để xác nhận cache/preload, base URL và giả lập, quyền/mã phản hồi, bean được Spring tiêm, truy vấn SQL và dữ liệu thực. Đã build, qua 81 test JS và 47 test Python thuộc `test_business test_server test_contract`, gồm fixture repo khác và trường hợp có hai backend khớp. Đã mở Framework, sơ đồ tuần tự năm cột và phần xử lý Spring của `/bills` trên bản nguồn. Để lại tuần tự `/bills`. Chưa chạy hospitality-web, hospitality-be, smoke tự động hoặc bản đóng gói.

## 19/12/2026 — Chốt thay đổi để đẩy lên origin

- Gom các thay đổi CodeBranch về sơ đồ nghiệp vụ, nhận diện framework, phạm vi đọc và tuần tự vào cùng commit với bundle và test. Đã kiểm tra danh sách tệp và xác nhận `main` đang theo dõi `origin/main` cùng nền commit trước khi đẩy. Kết quả chức năng và giới hạn vẫn theo mục ngay trên.

## 19/12/2026 — Rà bộ đọc trên năm dự án thật

- Đối chiếu bản nguồn với hospitality-web (TanStack Start/React Query/Orval), hospitality-be (Spring), Lena (OpenUI5/Spring), online-auction-system (JavaFX) và CodeBranch (pywebview). Chạy bộ phân tích tĩnh qua `DesktopAPI.business_flows`, không thực thi các dự án đích. Bản standalone hospitality-be có 68 mục Spring; CodeBranch có 43 luồng pywebview.
- TanStack giữ riêng các điểm vào `beforeLoad`, `loader`, `component` và các component trạng thái khi nối được. Theo dõi component import và re-export có tên, phân biệt import cùng một dòng, đọc helper trả thẳng query options và hook `useQuery` do Orval sinh. hospitality-web vẫn có 14 tuyến, tăng từ 5 lên 9 vị trí HTTP nối được tới 5 controller method; đã kiểm tra `/kitchen/$stationId` ở cả loader và hook. Framework ghi component React được nối ở 3 tuyến và báo 9 loader chưa nối màn hình được chọn trong `PhoneStack`.
- Spring lần được phương thức có khai báo trong lớp cha theo kiểu đã xác định; `/bills` đã nối `Visit.getId()` tới `BaseEntity.getId()`. OpenUI5 ưu tiên đường dẫn Spring trùng nguyên văn khi cùng khớp một đường dẫn biến, nên `GET /api/requests/export` nối đúng `RequestController.export()`. Lena từ 105/106 lên 106/106 vị trí HTTP đã nhận diện nối được tới handler; từ 39 xuống 38 mục vì Export đã nằm trong luồng Request. Bên trong Export còn hai lời gọi overload của `RequestSpecifications.of`. Hai phụ thuộc `JwtPrincipal` và `EmployeeService` trong Budgeting vẫn thiếu mã/bytecode trong lần quét.
- online-auction-system có đủ 133 sự kiện FXML đối chiếu được với khai báo và 103 callback/điểm vào Java được compiler đọc. Ví dụ `handleLogout` nối được tới mã client; chưa theo WebSocket sang handler phía máy chủ. Cần bản ghi chạy để xác minh trao đổi qua mạng, điều kiện phân nhánh, HTTP và SQL thực tế. Chưa kiểm tra bản đóng gói.
- Qua 81 test JS, 51 test Python và desktop smoke bản nguồn với báo cáo mới `OK`. Sau sửa chọn tuyến Export đã quét lại Lena và hospitality-web, chạy lại riêng 23 test `test_business` và kiểm tra cú pháp bốn mô-đun Node. Không sửa mã của các repo được quét.

## 19/12/2026 — Nối PhoneStack, overload Export và WebSocket

- TanStack đọc bảng stack tĩnh trong layout không có đoạn URL khi khóa tra cứu bắt nguồn từ `useMatches` và khớp chính xác route ID. Giữ loader, màn hình trên cùng và các màn hình nằm dưới theo thứ tự trong bảng. Đã xác minh đủ 9 tuyến PhoneStack của hospitality-web, vẫn 14 tuyến toàn dự án; 41 vị trí HTTP khớp 10 phương thức Spring. Cần lượt chạy để xác nhận preload, cache, điều hướng và màn hình còn được mount tại một thời điểm.
- Bộ đọc Spring lấy kiểu trả về từ khai báo của biểu thức gọi hàm và ưu tiên chữ ký trùng kiểu khi đủ bằng chứng. Export của Lena đã nối hai lời gọi `RequestSpecifications.of` ở `RequestQueryService.java` dòng 123 và 126 đến chữ ký `(AccessScope, Set)` và `(RequestFilter, Collection)`. Còn thân overload một tham số dùng record pattern trong switch mà parser chưa đọc trọn, mã/bytecode các phụ thuộc riêng, một ánh xạ bảng Employee và SQL JPA hiệu lực.
- JavaFX dùng javac để nối gói WebSocket qua kiểu enum, luồng truyền tham số, codec và handler đã đăng ký ở server. Đối chiếu 110 vị trí gửi trong các sơ đồ dự án đấu giá, gồm `LOGOUT` → `AuctionWebSocketServer.onMessage` → `PacketRouter.route` → `AuthHandler.handleLogout`. Tổng quan có nhánh WebSocket, tuần tự có thêm cột và bằng chứng `catch` phía gửi/định tuyến. Bộ đọc chưa tự ghép đường phản hồi; mã `LOGOUT_SUCCESS` có ở AuthHandler và ClientPacketDispatcher. Cần lượt chạy để xác nhận URL, phiên, gói gửi/nhận và phản hồi thực tế.
- Build, 81 test JS, 53 test Python và desktop smoke bản nguồn `OK`. Fixture kiểm tra stack theo route ID và trường hợp gói WebSocket thiếu đăng ký handler. Đã quét lại các dự án thật, mở Đăng xuất ở bản nguồn và kiểm tra tuần tự cùng chi tiết mã của WebSocket. Chưa chạy các ứng dụng đích hoặc bản đóng gói. Commit trên main bao gồm cả lần sửa bộ đọc trước đó còn ở cây làm việc.

## 19/12/2026 — Phản hồi LOGOUT_SUCCESS và record pattern Lena

- Bộ đọc ghép gói phản hồi phát từ handler máy chủ với transport dùng cùng codec, loại gói được client giải mã, dispatcher đã đăng ký và callback theo nhánh. Giữ riêng vị trí chưa nối khi thiếu đăng ký hoặc callback. Hai sơ đồ Đăng xuất của online-auction-system đều nối `AuthHandler` → `ClientSession.send` → `AuctionWebSocketClient.onMessage` → `ClientPacketDispatcher` → `ClientEventListener.onLogoutSuccess()`. Source production có khai báo default rỗng; controller đổi màn hình theo lời gọi riêng, chưa thấy override callback trong nguồn được quét.
- Đã chạy end-to-end phần giao thức qua WebSocket loopback, dùng jar dựng từ snapshot Git sạch của mã đấu giá với JDK 17. Dùng session giả lập và listener kiểm thử, gọi `ClientNetworkFacade.logout()`; `PacketRouter` và `AuthHandler` thật nhận `LOGOUT`, xóa xác thực và gửi `LOGOUT_SUCCESS`. Client nhận gói và gọi listener đúng một lần. Không chạy giao diện JavaFX hay dùng DB/phiên người dùng. Maven offline build cần JDK 17 theo Enforcer; lần thử JDK mặc định 25 bị từ chối, chạy lại với JDK 17 đạt.
- Spring phục hồi giới hạn cho qualified record pattern trong `case` bằng phân tích lại nhãn với tiền tố được thay bằng khoảng trắng để giữ vị trí. Hiển thị mã gốc và giữ lỗi cú pháp ngoài nhãn. Export Lena đã hiện đủ ba nhánh `AccessScope.All`, `Units(Set<String>)`, `Self(String)`, hết lỗi phân tích thân overload liên quan; fixture có hàm hỏng riêng để kiểm tra không bỏ lọt lỗi.
- Lena còn thiếu bằng chứng nguồn/bytecode của `oauth-adapter:2.6.5` (`JwtPrincipal`) và `sf-commons:2.1.4` (`EmployeeService`); không thấy hai jar ở cache Maven mặc định. Chưa xác định bảng cho entity Employee trong luồng ủy quyền và chưa chạy để xác minh SQL, quyền hoặc file xuất. Các phản hồi WebSocket khác dùng callback lambda hoặc nhánh phức tạp vẫn có thể chưa ghép được.
- Build, 81 test JS, 54 test Python, desktop smoke nguồn `OK` và kiểm tra giao diện bản nguồn ở tuần tự `LOGOUT_SUCCESS`. Đã đối chiếu ba nhánh Export qua API bộ đọc trên repo thật. Chưa chạy Lena, UI JavaFX của dự án đấu giá hoặc bản CodeBranch đóng gói. Không sửa mã repo dự án đích.
