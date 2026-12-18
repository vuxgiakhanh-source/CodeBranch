"""User-selected Windows captures. Never bring a window to the foreground."""
import ctypes
from ctypes import wintypes as w
import os

def choices():
    user = ctypes.windll.user32
    found = []
    @ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    def collect(handle, _):
        hwnd = w.HWND(handle)
        pid = w.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if user.IsWindowVisible(hwnd) and not user.IsIconic(hwnd) and pid.value != os.getpid():
            title = ctypes.create_unicode_buffer(513)
            if user.GetWindowTextW(hwnd,title,len(title)):
                found.append(dict(id=str(handle),pid=pid.value,title=title.value))
        return True
    user.EnumWindows(collect,0)
    return found

def capture(choice):
    import clr
    clr.AddReference('System.Drawing')
    from System import Convert
    from System.Drawing import Bitmap
    from System.Drawing.Imaging import ImageFormat
    from System.IO import MemoryStream
    from System.Drawing import Graphics
    if choice not in choices():
        raise ValueError
    hwnd = w.HWND(int(choice['id']))
    rect = w.RECT()
    user = ctypes.windll.user32
    if not user.GetClientRect(hwnd,ctypes.byref(rect)) or not (0 < rect.right*rect.bottom <= 10000000):
        raise ValueError
    bitmap = Bitmap(rect.right,rect.bottom)
    try:
        graphics = Graphics.FromImage(bitmap)
        try:
            dc = graphics.GetHdc()
            try:
                if not user.PrintWindow(hwnd, w.HDC(dc.ToInt64()), 3):
                    raise ValueError
            finally:
                graphics.ReleaseHdc(dc)
        finally:
            graphics.Dispose()
        stream = MemoryStream()
        try:
            bitmap.Save(stream,ImageFormat.Png)
            return 'data:image/png;base64,'+Convert.ToBase64String(stream.ToArray())
        finally:
            stream.Dispose()
    finally:
        bitmap.Dispose()
