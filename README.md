# CodeBranch

Ứng dụng Windows quan sát luồng thực thi và hoạt động AI. Đọc AGENTS.md rồi CONTEXTS.md trước khi sửa.

## Chạy trên máy mới

Cài Git, Python 3.12, Node.js kèm npm và Edge WebView2. Mở PowerShell trong thư mục đã clone. Thay đường dẫn cuối bằng dự án muốn quan sát.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe desktop.py --project "D:\du-an"
```

Kho này không kèm dự án LMS, phiên chat hay lịch sử chạy ở máy cũ. Xem RUNTIME.md để ghi lượt chạy mới.

## Kiểm thử

```powershell
node --test activity.test.mjs
.\.venv\Scripts\python.exe -m unittest test_contract test_runtime test_server
```
