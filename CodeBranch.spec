# -*- mode: python ; coding: utf-8 -*-

from pathlib import Path


a = Analysis(
    ['desktop.py'],
    pathex=[],
    binaries=[],
    datas=[(file, '.') for file in (
        'JavaLinks.java', 'analyze.cjs', 'business.cjs', 'business-ui5.cjs', 'business-spring.cjs', 'business-query.cjs', 'business-typescript.cjs', 'index.html', 'app.js', 'flow.js', 'flow.css',
        'CodeBranch.ico', 'THIRD_PARTY_NOTICES.txt',
        'trace_run.py', 'trace_node.cjs', 'run_history.py', 'RUNTIME.md',
    )]
        + [('node_modules/typescript/'+name, 'node_modules/typescript')
           for name in ('package.json', 'LICENSE.txt', 'ThirdPartyNoticeText.txt')]
        + [('node_modules/typescript/lib/'+name, 'node_modules/typescript/lib')
           for name in ('typescript.js',)]
        + [(str(file), 'node_modules/typescript/lib')
           for file in Path('node_modules/typescript/lib').glob('lib*.d.ts')]
        + [('node_modules/web-tree-sitter/'+name, 'node_modules/web-tree-sitter')
           for name in ('tree-sitter.js','tree-sitter.wasm','package.json','LICENSE')]
        + [('node_modules/tree-sitter-wasms/out/tree-sitter-'+lang+'.wasm','node_modules/tree-sitter-wasms/out')
           for lang in ('javascript','typescript','tsx','go','java','rust','c_sharp','php','c','cpp')],

    hiddenimports=['webview.platforms.edgechromium'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='CodeBranch',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['CodeBranch.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='CodeBranch',
)
