"""Bounded read-only interaction checks for related pages selected by auto_trial."""
import re

from trial_steps import _WRITE, at_destination

# Never turn arbitrary DOM text into a selector or an executable instruction.
# Observe one unambiguous tab set. Require an actual panel, not just a highlight.
TABS = """() => {
 const visible=e=>!!e.getClientRects().length && getComputedStyle(e).visibility==='visible'
 const lists=[...document.querySelectorAll('[role=tablist]')].filter(visible)
 if(lists.length!==1)return []
 return [...lists[0].querySelectorAll('[role=tab]')].filter(visible).map(e=>({
    name:(e.getAttribute('aria-label')||e.innerText||'').trim().replace(/\\s+/g,' '),
    selected:e.getAttribute('aria-selected')==='true',
    safe:e.matches('button')&&!e.form&&!e.closest('a,form,[contenteditable=true]')&&
        !e.disabled&&!e.hasAttribute('formaction')&&e.getAttribute('aria-disabled')!=='true'
 }))
}"""

PANEL = """e=>{
 const visible=p=>!!p.getClientRects().length && getComputedStyle(p).visibility!=='hidden'
 const list=e.closest('[role=tablist]')
 if(!list || e.getAttribute('aria-selected')!=='true' ||
    list.querySelectorAll('[role=tab][aria-selected=true]').length!==1)return null
 const bound=t=>[...document.querySelectorAll('[role=tabpanel]')].filter(p=>
    visible(p) && ((p.id && p.id===t.getAttribute('aria-controls')) ||
    (t.id && (p.getAttribute('aria-labelledby')||'').split(/\\s+/).includes(t.id))))
 const panels=bound(e)
 if(panels.length!==1||[...list.querySelectorAll('[role=tab]')].some(t=>t!==e&&bound(t).length))return null
 const p=panels[0]
 return {text:p.innerText.trim().slice(0,4000),busy:!!p.querySelector('[aria-busy=true]')||p.getAttribute('aria-busy')==='true',
         alert:[...p.querySelectorAll('[role=alert]')].some(a=>visible(a)&&a.innerText.trim())}
}"""


def safe_label(name):
    return (0<len(name)<=64 and not _WRITE.search(name)
            and not re.search(r'@|\d{7}|\b(?:start|begin|purchase|buy|enroll|publish|join|cancel|bắt đầu|đăng ký|hủy|mua|tham gia)\b',name,re.I))


def tab_plan(page):
    tabs=page.evaluate(TABS)
    selected=[t for t in tabs if t['selected']]
    if len(selected)!=1 or len({t['name'] for t in tabs})!=len(tabs):
        return []
    original=selected[0]
    if not original['safe'] or not safe_label(original['name']):
        return []
    targets=[t['name'] for t in tabs if t['safe'] and not t['selected'] and safe_label(t['name'])][:3]
    if not targets:
        return []
    return [('tab',name,'Tab “'+name+'” · Kiểm tra nội dung') for name in targets]+[
        ('tab',original['name'],'Trở lại tab “'+original['name']+'”')]


def inspect(page,origin,case,result,timeout):
    issues,limits=result['issues'],result['limits']
    steps=result['steps']
    plan=tab_plan(page)
    back=case.get('returnTo')
    if not plan and back:
        plan=[('link',back['path'],'Theo liên kết về '+back['path']),
              ('back',case['path'],'Quay lại '+case['path'])]
    if not plan:
        limits.append('Chỉ kiểm tra trang, chưa tìm thấy tương tác an toàn')
        return
    progress=[dict(label=label,state='pending',related=True) for _,_,label in plan]
    steps.extend(progress)
    tabs=page.get_by_role('tablist').get_by_role('tab')
    initial=None
    for item,(kind,value,_) in zip(progress,plan):
        try:
            if kind=='tab':
                control=page.get_by_role('tablist').get_by_role('tab',name=value,exact=True)
                if (control.count()!=1 or not control.evaluate("""e=>e.matches('button')&&!e.form&&
                        !e.closest('a,form,[contenteditable=true]')&&!e.disabled&&!e.hasAttribute('formaction')&&
                        e.getAttribute('aria-disabled')!=='true'""")):
                    limits.append('Không xác định được tab an toàn')
                else:
                    selected=tabs.and_(page.locator('[aria-selected=true]'))
                    previous=selected.evaluate(PANEL)
                    if item is progress[0]:
                        initial=previous
                    control.click()
                    control.and_(page.locator('[aria-selected=true]')).wait_for()
            elif kind=='link':
                main=page.get_by_role('main').filter(visible=True)
                container=main if main.count()==1 else page
                links=container.get_by_role('link').filter(visible=True)
                matches=links.and_(page.locator('a[href="'+value+'"]'))
                if (matches.count()!=1 or not matches.evaluate("""(e,url)=>e.href===url&&!e.hasAttribute('download')
                        &&(!e.target||e.target==='_self')&&!e.closest('form,nav,aside,[role=navigation]')""",origin+value)
                        or not safe_label(matches.inner_text().strip())):
                    limits.append('Chưa xác định được liên kết quay lại an toàn')
                else:
                    matches.click()
            else:
                page.go_back(wait_until='domcontentloaded',timeout=5000)
            if not issues and not limits:
                destination=case['path'] if kind=='tab' else value
                if kind!='tab':
                    page.wait_for_url(lambda url: at_destination(url,origin,destination),timeout=3500,wait_until='domcontentloaded')
                page.wait_for_timeout(250)
                try:
                    page.wait_for_load_state('networkidle',timeout=1600)
                except timeout:
                    limits.append('Trang chưa tải ổn định')
                if not at_destination(page.url,origin,destination) or page.locator('input[type=password]:visible').count():
                    limits.append('Đã rời trang cần thử hoặc cần đăng nhập')
                elif not issues and not limits:
                    if kind=='tab':
                        panel=control.evaluate(PANEL)
                        if not panel:
                            limits.append('Chưa xác nhận được vùng nội dung của tab')
                        elif panel['busy'] or panel['alert']:
                            limits.append('Tab còn tải hoặc có thông báo cần xem')
                        elif not panel['text']:
                            issues.append('Tab không có nội dung hiển thị')
                        elif not previous:
                            limits.append('Chưa xác định được nội dung trước khi chuyển tab')
                        elif previous['text']==panel['text']:
                            limits.append('Nội dung hai tab giống nhau, cần kiểm tra thêm')
                        elif item is progress[-1] and initial and initial['text']!=panel['text']:
                            limits.append('Nội dung tab ban đầu đã thay đổi, cần đối chiếu')
                    else:
                        expected=back['expected'] if kind=='link' else case['expected']
                        page.get_by_role('heading',name=expected,exact=True).first.wait_for()
                    overflow=page.evaluate('document.documentElement.scrollWidth - innerWidth')
                    if overflow>2:
                        issues.append('Tràn ngang')
                        result['overflow']=overflow
        except timeout:
            if not limits and not issues:
                if kind=='tab' and control.count()==1 and control.get_attribute('aria-selected')=='false':
                    issues.append('Bấm tab nhưng lựa chọn không đổi')
                else:
                    limits.append('Chưa xác nhận được kết quả tương tác')
        except Exception:
            limits.append('Không thể xác nhận tương tác trên trang liên quan')
        item['state']='error' if issues else 'blocked' if limits else 'ok'
        if issues or limits:
            result['matched']=False
            return
    result['interactions']=len(plan)
