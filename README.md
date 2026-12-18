# CodeBranch

**[Hướng dẫn từ A đến Z bằng tiếng Việt · 29 ảnh thao tác trong app](docs/HUONG-DAN.md)**

**English** · [Tiếng Việt](README.vi.md) · [Quick start](#quick-start) · [Try it](#try-it-on-a-small-project) · [License](LICENSE)

CodeBranch is a Windows desktop app for reviewing AI-assisted changes one prompt at a time. Ask an agent to edit a project, open the diff for its reply, then check which commands ran and what still needs testing.

**Windows preview** · Vietnamese interface · Python 3.12 · Node.js 24 · WebView2

![The homework page shows 260 pixels of new horizontal overflow in the mobile comparison.](docs/images/web-check.png)

*In this local demo, one of eight checks found a new issue. At 390 px, the Start button moved off screen. The desktop check passed.*

## Quick start

Install Git, Python 3.12 with the Windows Python Launcher, Node.js with npm and the Microsoft Edge WebView2 Runtime. Open PowerShell where you want to keep the repository.

```powershell
git clone https://github.com/vuxgiakhanh-source/CodeBranch.git
Set-Location CodeBranch
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-desktop.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe desktop.py --project "$PWD"
```

This opens CodeBranch's own source tree. To inspect another project, pass its root folder to `--project`. You can explore code without signing in to an AI provider. Browser checks use Microsoft Edge. For deeper Java analysis, install JDK 17 or later and set `JAVA_HOME`.

### Connect an agent

Install and sign in to your chosen CLI under the same Windows account. In **Chat**, select the provider, check the project and session, then choose **+ Mới** to start a conversation.

| Provider | CLI | What to check |
| --- | --- | --- |
| Codex | `codex` | Check the project folder before resuming a session. |
| Claude Code | `claude` | Select a model and review the permission mode. |
| Antigravity | `agy` | Use a CLI session to send messages. IDE logs are read-only. |

CodeBranch detects the supported CLIs on the current Windows account. To verify a fresh checkout, run the command for your provider in PowerShell: `codex --version`, `claude --version`, or `agy --version`. Then open CodeBranch normally, select the project and provider, and select a session from that project or choose **+ Mới**. The version command checks that the CLI launches. Sending a prompt also requires an authenticated provider account. Requests can use your provider quota and run with the selected permissions.

## Try it on a small project

From the CodeBranch folder, create a temporary project. The first test **should fail** because the function rejects a score of exactly five. Continue with the launch command after the assertion.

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

1. In the new project's **Chat**, ask the agent to “Change only grade.js so scores of 5 or higher pass. Run node test.js and report the result.” Review any approval requests.
2. Open **Trước / Sau** (Before / After) on that turn. Look for a change from `score > 5` to `score >= 5` or an equivalent expression. Select the step to inspect its source.
3. Open **Kết quả** (Results) to see recorded commands, exit status and available evidence.
4. Close the app and verify independently in the same shell. Only `grade.js` should change and the test should print `PASS 5/5`.

```powershell
git -C $demo diff -- grade.js test.js
node "$demo\test.js"
```

## Investigate a change

| View | Question it helps answer |
| --- | --- |
| **Nghiệp vụ** · Business flow | Which user-facing steps may be affected? |
| **Thực thi** · Execution | What did the agent do, and which program calls were recorded? |
| **Kiến trúc** · Architecture | Which files and dependencies connect to the change? |
| **Mã nguồn** · Source | Where is the corresponding code? |

Source analysis can miss dynamic calls. To inspect actual execution, use the [Python and Node.js tracing guide](RUNTIME.md) with test data. Recording runs the program.

### Check a local website

Start a trusted local site from its project directory. On the relevant turn, open **Kết quả → Kiểm tra AI vừa sửa**. CodeBranch can check up to four pages at 1280 and 390 px. Where a matching patch and environment are available, it reconstructs the previous frontend using a copy or browser interception and replays captured browser responses.

Use the filters to separate new issues, existing issues, inconclusive cases, recovered cases and passes on both versions. Comparing two recent runs gives weaker evidence than a reconstructed before/after pair. [Compact view](docs/images/compact.png) · [Setup, sign-in and business checks in Vietnamese](README.vi.md#thử-website-từ-một-lượt-sửa)

## Data and limits

- Use trusted projects and disposable test data. A temporary copy can still run project code and contact services. Some business scenarios can write data.
- Local history and app state live under `%LOCALAPPDATA%\CodeBranch`. Provider CLIs also maintain their own sessions. Review logs and screenshots before sharing.
- Antigravity may report only a file path. CodeBranch labels changes observed from local snapshots, which can include concurrent edits. They cannot be used for automatic rollback. Old sessions without a usable original may have no diff.
- A successful command does not establish that every business requirement passed. Browser comparisons cover only the tested steps, data and viewports.

## Development

After editing frontend sources, rebuild from `flow.jsx`. Commit the generated `flow.js`, `flow.css` and `THIRD_PARTY_NOTICES.txt` with their source changes.

```powershell
npm.cmd run build
node --check app.js
npm.cmd test
.\.venv\Scripts\python.exe -m unittest discover
.\.venv\Scripts\python.exe desktop.py --smoke-test
Get-Item "$env:LOCALAPPDATA\CodeBranch\smoke.txt" | Select-Object LastWriteTime
Get-Content "$env:LOCALAPPDATA\CodeBranch\smoke.txt"
```

The smoke report should be new and contain `OK`. This checks the source build. See [release checks](PUBLISHING.md) for packaging and [the source map](CONTEXTS.md) for module entry points.

## License

Original CodeBranch code is available under the [MIT License](LICENSE), copyright © 2026 Vũ Gia Khánh. Third-party components retain their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.txt) and the [AgentFlow Live notice](agentflow-notice.txt).
