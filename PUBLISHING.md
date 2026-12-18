# Chuẩn bị CodeBranch trước khi đưa lên Git

## 1. Kiểm tra nội dung sẽ chia sẻ

Chạy PowerShell ở thư mục gốc. Xem tên remote và nhánh trước khi chọn đích đẩy mã. Không dán URL có token vào tài liệu hoặc ảnh.

```powershell
git branch --show-current
git remote
git status --short --untracked-files=all
git diff --stat
git ls-files --others --exclude-standard
```

- Giữ mã Python, Java, JavaScript, JSX, CSS, HTML, kiểm thử và tài nguyên ứng dụng. Kiểm tra cả các tệp mới chưa được Git theo dõi, đặc biệt `agy_live.py`, `JavaLinks.java`, các module review và thử web. Đối chiếu danh sách tài nguyên với `CodeBranch.spec`.
- Giữ `package.json`, `package-lock.json`, `requirements-desktop.txt`, `build-flow.cjs`, `README.md`, `RUNTIME.md` và hướng dẫn này. Kho hiện theo dõi cả `flow.js`, `flow.css`, `THIRD_PARTY_NOTICES.txt`. Dựng lại khi nguồn frontend đổi.
- Không đưa môi trường ảo, thư viện đã cài, thư mục build, gói EXE, khóa, tệp môi trường, hồ sơ trình duyệt, cơ sở dữ liệu, bản sao dự án thử hoặc nhật ký AI vào Git. Đọc lại `.gitignore`. Quy tắc bỏ qua không loại được tệp đã được theo dõi.
- Trước khi công khai, rà cả lịch sử Git và các tệp bàn giao `AGENTS.md`, `CONTEXTS.md` để tìm đường dẫn máy cá nhân, tên dự án, định danh phiên hoặc dữ liệu riêng. Kiểm tra riêng các báo cáo `REVIEW-*` và `UX-AFTER-*` vì HTML có thể nhúng ảnh. Không chọn hàng loạt khi chưa xem nội dung.
- Giữ [LICENSE](LICENSE) của CodeBranch, `agentflow-notice.txt` và thông báo thư viện. Nếu phát hiện bí mật từng được commit, dừng chia sẻ, thu hồi hoặc đổi bí mật và xử lý lịch sử với người quản lý kho.

## 2. Xác minh nội dung commit

Làm theo [README](README.md) để cài đặt, dựng giao diện và chạy kiểm thử. Chọn tệp theo từng nhóm bằng `git add -- <đường-dẫn>` hoặc giao diện Git. Sau khi chọn, kiểm tra cả các tệp vẫn còn dấu `??`.

```powershell
git status --short
git diff --cached --name-status
git diff --cached --stat
git diff --cached --check
git diff --cached -- . ':!flow.js' ':!flow.css'
```

Sau khi kiểm tra và commit trên nhánh làm việc, thử clone chính commit đó vào một thư mục trống. Thực hiện các bước cài đặt trong README từ đầu, chạy bộ kiểm thử và mở dự án mẫu. Bước này giúp phát hiện module chỉ có ở máy phát triển.

## 3. Đẩy nhánh đã kiểm tra

Khi đã xác nhận quyền truy cập, đích và phạm vi chia sẻ, dùng lệnh dưới đây nếu remote tên `origin` và đang ở đúng nhánh làm việc.

```powershell
git push -u origin HEAD
```

Nếu chia sẻ bản chạy Windows, tạo gói riêng từ commit đã kiểm tra bằng `.\.venv\Scripts\python.exe -m PyInstaller CodeBranch.spec` ở bản clone sạch. Thử chính EXE, kiểm tra `_internal` và tài nguyên ghi thực thi trước khi phát hành cả thư mục gói.
