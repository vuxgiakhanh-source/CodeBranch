"""Ordered, read-only browser scenarios. No generated scripts or user-supplied selectors."""
import re

_QUOTE = r"""\s*[:=]?\s*["“‘'`]([^"”’'`\n]{1,100})["”’'`]"""
_ACTION = r'\b(?:bấm|nhấn|click|chọn|select)\s*(?:vào\s*)?(?:(tab|thẻ|nút|button|liên kết)\s*)?'
_CHECK = r'\b(?:hiển thị|hiện|thấy|đổi thành|đổi sang|show|expect|see)'
_RELOAD = r'\b(?:tải lại(?: trang)?|reload|refresh)\b'
_SAFE = re.compile(r'^(xem|mở|chi tiết|lọc|tìm kiếm|tiếp theo|quay lại|view|open|details|filter|search|next|back)\b', re.I)
_WRITE = re.compile(r'\b(xóa|xoá|lưu|gửi|nộp|thanh toán|đăng xuất|delete|save|submit|send|pay|logout|remove|reset|confirm)\b', re.I)
_TITLE = re.compile(r"""<\w*(?:Banner|Heading|Header|Title)\b[^>\n]*?\btitle\s*=\s*["']([^"'{}\n]{2,90})["']""")
_LABEL = re.compile(r'<(?:button|a|Link|h[12])\b[^>]*>\s*([^<>{}\n]{2,80}?)\s*</', re.I)


def heading(diff):
    match = _TITLE.search(diff)
    return match[1] if match else ''


def ordered(prompt, source, diff):
    """Parse exact quoted labels or literal labels found in the current component and patch."""
    labels = set(_LABEL.findall(diff+'\n'+source))
    alternatives = '|'.join(re.escape(t) for t in sorted(labels, key=lambda s:(-len(s),s))[:100])
    label = _QUOTE + (r'|('+alternatives+r')(?!\w)' if alternatives else '')
    action = re.compile(_ACTION+'(?:'+label+')', re.I)
    check = re.compile(_CHECK+r'\s*(?:'+label+')', re.I)
    events = []
    for regex, kind in [(action,'click'),(check,'expect'),(re.compile(_RELOAD,re.I),'reload')]:
        for match in regex.finditer(prompt):
            text = next((s for s in match.groups()[1 if kind=='click' else 0:] if s), '')
            op = 'tab' if kind=='click' and (match[1] or '').lower() in ('tab','thẻ') else kind
            events.append((match.start(),match.end(),op,text))
    recognized = {start for start,_,op,_ in events if op in ('click','tab')}
    for match in re.finditer(_ACTION, prompt, re.I):
        if match.start() not in recognized:
            events.append((match.start(),match.end(),'unknown',''))
    steps = []
    previous = -1
    for start,end,op,text in sorted(events):
        if start < previous:
            continue
        if op=='unknown':
            return steps, 'Chưa xác định được thao tác trong yêu cầu'
        if len(steps)>=8:
            return steps, 'Kịch bản dài hơn 8 bước, chưa thử hết'
        if re.search(r'\b(không|đừng|never|not|avoid)\b[^,.!?\n]{0,32}$',prompt[max(0,start-40):start],re.I):
            return steps, 'Cần kiểm tra riêng yêu cầu phủ định'
        if op in ('click','tab') and (_WRITE.search(text) or op=='click' and not _SAFE.match(text)):
            return steps, 'Chưa thử thao tác trong yêu cầu'
        steps.append(dict(kind=op, value=text, explicit=True))
        previous=end
    return steps, ''


def describe(step):
    kind, value = step['kind'], step['value']
    if kind=='reload':
        return 'Tải lại trang'
    if step.get('heading'):
        return 'Tìm tiêu đề “'+value+'”'
    return {'click':'Bấm ', 'tab':'Chọn tab ', 'expect':'Tìm nguyên văn ', 'link':'Theo liên kết '}[kind]+'“'+value+'”'


def at_destination(url, origin, path):
    return url.split('?')[0].split('#')[0].rstrip('/') == (origin+path).rstrip('/')


def execute(page, origin, steps, result, timeout):
    """Stop on the first broken prerequisite, preserving the unexecuted tail."""
    issues,limits = result['issues'],result['limits']
    progress = result['steps']
    existed = False
    for i,step in enumerate(steps):
        item = progress[i+1]
        kind, value = step['kind'],step['value']
        before = len(issues),len(limits)
        try:
            if kind=='expect':
                target = (page.get_by_role('heading',name=value,exact=True) if step.get('heading')
                          else page.get_by_text(value,exact=True))
                target.filter(visible=True).first.wait_for()
                # A link can have the same label as the destination heading.
                # Require both the new URL and that heading, even after SPA navigation.
                if step.get('destination') and not at_destination(page.url, origin, step['destination']):
                    limits.append('Không còn ở trang đích')
                elif existed and not (step.get('destination') and step.get('heading')):
                    limits.append('Chữ đã có trước khi bấm')
                existed=False
            elif kind=='reload':
                page.reload(wait_until='domcontentloaded')
            else:
                following = steps[i+1] if i+1<len(steps) else None
                existed = bool(following and following['kind']=='expect' and
                               page.get_by_text(following['value'],exact=True).filter(visible=True).count())
                if kind=='link':
                    control = page.get_by_role('link').and_(page.locator('a[href="'+value+'"]'))
                elif kind=='tab':
                    control = page.get_by_role('tab',name=value,exact=True)
                else:
                    control = page.get_by_role('button',name=value,exact=True).or_(page.get_by_role('link',name=value,exact=True))
                control = control.filter(visible=True)
                control.first.wait_for()
                if control.count()!=1:
                    limits.append('Có nhiều phần tử cùng khớp')
                elif control.evaluate("""e=>e.hasAttribute('download') || (e.href && new URL(e.href).origin!==location.origin)
                    || (e.form && e.type==='submit')"""):
                    limits.append('Bỏ qua thao tác gửi biểu mẫu, tải tệp hoặc rời website')
                else:
                    control.click()
                    page.wait_for_timeout(400)
                    if kind=='tab':
                        try:
                            control.and_(page.locator('[aria-selected="true"]')).wait_for()
                        except timeout:
                            limits.append('Chưa xác nhận tab đã được chọn')
                    if kind=='link':
                        try:
                            page.wait_for_url(lambda url: at_destination(url, origin, value),
                                              timeout=3500,wait_until='domcontentloaded')
                        except timeout:
                            limits.append('Liên kết không mở đúng trang đích')
            if not page.url.startswith(origin+'/') or page.locator('input[type=password]:visible').count():
                limits.append('Cần đăng nhập hoặc đã rời trang thử')
        except timeout:
            if limits or not step.get('explicit'):
                limits.append('Chưa xác nhận bước suy ra từ mã' if not step.get('explicit') else 'Không thử đủ các bước')
            else:
                issues.append({'expect':'Không thấy nguyên văn mong đợi','reload':'Không tải lại được trang',
                               'tab':'Không chọn được tab'}.get(kind,'Không bấm được nút đã chọn'))
        except Exception:
            limits.append('Không thể xác nhận thao tác')
        if before!=(len(issues),len(limits)):
            item['state']='error' if len(issues)>before[0] else 'blocked'
            return
        item['state']='ok'
    result['matched']=bool(steps and steps[-1]['kind']=='expect')
