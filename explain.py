"""Vietnamese descriptions derived from syntax. Never import or execute project code."""
import ast


PARAMS = {
    'user_id':'Mã tài khoản', 'student_id':'Mã học sinh', 'teacher_id':'Mã giáo viên',
    'class_id':'Mã lớp', 'classroom_id':'Mã lớp', 'exam_id':'Mã kỳ thi',
    'attempt_id':'Mã lượt làm bài', 'session_id':'Mã phiên hoặc buổi học',
    'paper_id':'Mã đề thi', 'source_file_id':'Mã tệp nguồn', 'owner_id':'Mã chủ sở hữu',
    'now':'Thời điểm dùng để kiểm tra dữ liệu', 'request':'Yêu cầu đầu vào',
    'response':'Phản hồi HTTP', 'service':'Đối tượng xử lý nghiệp vụ',
    'db':'Phiên làm việc với cơ sở dữ liệu', 'grade':'Khối hoặc điểm theo ngữ cảnh',
    'data':'Dữ liệu đầu vào', 'value':'Giá trị cần xử lý', 'answers':'Các câu trả lời',
    'reason':'Lý do', 'claims':'Thông tin xác thực', 'rows':'Các dòng dữ liệu',
    'refresh_token':'Mã làm mới phiên đăng nhập', 'text':'Nội dung văn bản',
    'password':'Mật khẩu', 'phone':'Số điện thoại', 'q':'Từ khóa tìm kiếm',
    'start_date':'Ngày bắt đầu', 'end_date':'Ngày kết thúc', 'limit':'Số mục tối đa',
    'offset':'Số mục bỏ qua', 'file':'Tệp đầu vào', 'ids':'Danh sách mã',
}
VERBS = {
    'get':'Lấy', 'list':'Liệt kê', 'find':'Tìm', 'create':'Tạo', 'add':'Thêm',
    'save':'Lưu', 'update':'Cập nhật', 'delete':'Xóa', 'remove':'Loại bỏ',
    'lock':'Khóa', 'validate':'Kiểm tra tính hợp lệ của', 'check':'Kiểm tra',
    'read':'Đọc', 'submit':'Nộp', 'build':'Tạo', 'record':'Ghi nhận',
    'revoke':'Thu hồi', 'set':'Đặt', 'count':'Đếm', 'is':'Kiểm tra trạng thái',
    'has':'Kiểm tra sự tồn tại của', 'require':'Kiểm tra điều kiện',
    'start':'Bắt đầu', 'confirm':'Xác nhận', 'extend':'Gia hạn',
}
OBJECTS = {
    'student':'học sinh', 'students':'học sinh', 'teacher':'giáo viên',
    'user':'tài khoản', 'users':'tài khoản', 'class':'lớp', 'classes':'các lớp',
    'exam':'kỳ thi', 'exams':'các kỳ thi', 'paper':'đề thi', 'papers':'các đề thi',
    'answers':'câu trả lời', 'attempt':'lượt làm bài', 'attempts':'các lượt làm bài',
    'draft':'bản nháp', 'results':'kết quả', 'report_results':'kết quả báo cáo',
    'user_by_id':'tài khoản theo mã', 'student_grade':'khối của học sinh',
    'source_file':'tệp nguồn', 'presence':'sự có mặt', 'events':'các sự kiện',
    'sessions_in_range':'các buổi trong khoảng thời gian', 'scores':'điểm số',
}
ACTIONS = {
    'change_password':'Đổi mật khẩu', 'verify_password':'Đối chiếu mật khẩu với bản đã băm',
    'hash_password':'Băm mật khẩu', 'validate_new_password_length':'Kiểm tra độ dài mật khẩu mới',
    'revoke_user':'Thu hồi phiên của người dùng', 'commit':'Xác nhận giao dịch',
    'rollback':'Hoàn tác giao dịch', 'flush':'Đồng bộ thay đổi xuống cơ sở dữ liệu',
    'select':'Tạo truy vấn chọn dữ liệu', 'with_for_update':'Yêu cầu khóa dòng khi truy vấn',
    'begin':'Mở giao dịch', 'transaction':'Làm việc với giao dịch', 'len':'Đếm số phần tử',
    'sorted':'Sắp xếp dữ liệu', 'sum':'Tính tổng', 'append':'Thêm phần tử vào cuối danh sách',
    'set_cookie':'Đặt cookie', 'delete_cookie':'Xóa cookie', 'strip':'Bỏ ký tự ở hai đầu',
    'execute':'Thực thi câu lệnh', 'scalar':'Lấy giá trị đơn', 'scalars':'Lấy các giá trị từ truy vấn',
}
ERRORS = {
    'EmptyNewPasswordException':'Mật khẩu mới bị bỏ trống',
    'IncorrectCurrentPasswordError':'Mật khẩu hiện tại chưa đúng',
    'PasswordUnchangedException':'Mật khẩu mới trùng mật khẩu cũ',
    'UserLockedException':'Tài khoản đã bị khóa', 'UserNotFoundException':'Không tìm thấy tài khoản',
}


def identifier(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = identifier(node.value)
        return (base + '.' if base else '') + node.attr
    if isinstance(node, ast.Call):
        return identifier(node.func)
    return ''


def kind(node):
    if isinstance(node, ast.Subscript):
        return identifier(node.value) + '[' + kind(node.slice) + ']'
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
        return kind(node.left) + ' | ' + kind(node.right)
    if isinstance(node, ast.Tuple):
        return ', '.join(map(kind,node.elts))
    if isinstance(node, ast.Constant) and node.value is None:
        return 'None'
    return identifier(node) or '…'


def action(name):
    name = name.strip('_')
    if name in ACTIONS:
        return ACTIONS[name]
    verb, _, subject = name.partition('_')
    if verb in VERBS and subject in OBJECTS:
        return VERBS[verb] + ' ' + OBJECTS[subject]
    return ''


def parameters(fn):
    a = fn.args
    pos = a.posonlyargs + a.args
    defaults = [None]*(len(pos)-len(a.defaults)) + a.defaults + a.kw_defaults
    result = []
    for arg, default in zip(pos+a.kwonlyargs,defaults):
        if arg.arg in ('self','cls'):
            continue
        extra = ''
        if default is not None:
            extra = 'Có mặc định'
            if isinstance(default,ast.Constant) and (default.value is None or isinstance(default.value,bool)):
                extra = 'Mặc định ' + str(default.value)
            elif isinstance(default,ast.Call) and identifier(default.func)=='Depends':
                extra = 'FastAPI cung cấp'
        result.append([arg.arg,kind(arg.annotation) if arg.annotation else '',
                       PARAMS.get(arg.arg,'Tham số đầu vào'),extra])
    for arg,desc in [(a.vararg,'Các đối số theo vị trí'),(a.kwarg,'Các đối số theo tên')]:
        if arg:
            result.append([arg.arg,'',desc,''])
    return result


def nodes(fn):
    def visit(node):
        if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef,ast.Lambda)):
            return
        yield node
        for child in ast.iter_child_nodes(node):
            yield from visit(child)
    for stmt in fn.body:
        yield from visit(stmt)


def returned(value):
    if value is None or isinstance(value,ast.Constant) and value.value is None:
        return 'None'
    if isinstance(value,ast.Call):
        return 'kết quả của ' + (identifier(value.func) or 'hàm được gọi') + '()'
    if isinstance(value,ast.Constant):
        return str(value.value) if isinstance(value.value,bool) else type(value.value).__name__
    if isinstance(value,ast.Compare):
        return 'giá trị đúng hoặc sai'
    if isinstance(value,ast.IfExp):
        return 'giá trị tùy điều kiện'
    return identifier(value) or {ast.List:'danh sách',ast.ListComp:'danh sách',ast.Tuple:'bộ giá trị',
        ast.Dict:'bảng khóa và giá trị',ast.DictComp:'bảng khóa và giá trị',ast.Set:'tập hợp',
        ast.SetComp:'tập hợp'}.get(type(value),'giá trị được tính')


def condition(node):
    if isinstance(node,ast.UnaryOp) and isinstance(node.op,ast.Not):
        term = condition(node.operand)
        return 'không ('+term+')' if term else ''
    if isinstance(node,ast.BoolOp):
        parts = [condition(x) for x in node.values]
        joiner = ' và ' if isinstance(node.op,ast.And) else ' hoặc '
        return joiner.join('('+x+')' for x in parts) if all(parts) else ''
    if isinstance(node,ast.Compare) and len(node.ops)==1:
        op = {ast.Is:'là',ast.IsNot:'không phải',ast.Eq:'bằng',ast.NotEq:'khác',
              ast.In:'thuộc',ast.NotIn:'không thuộc',ast.Lt:'nhỏ hơn',ast.Gt:'lớn hơn',
              ast.GtE:'ít nhất',ast.LtE:'không vượt quá'}.get(type(node.ops[0]))
        left,right = condition(node.left),condition(node.comparators[0])
        return ' '.join([left,op,right]) if op and left and right else ''
    if isinstance(node,ast.Constant) and (node.value is None or isinstance(node.value,bool)):
        return str(node.value)
    if isinstance(node,ast.Call):
        label = identifier(node.func)
        return label+'()' if label else ''
    return identifier(node)


def explain(fn):
    steps, outputs, calls, seen = [], [], [], set()
    for node in nodes(fn):
        line = getattr(node,'lineno',0)
        if isinstance(node,ast.Call):
            full = identifier(node.func)
            if not full or full in seen:
                continue
            seen.add(full)
            calls.append([line,full])
            desc = action(full.split('.')[-1])
            if desc or full.startswith(('self.','service.','repo.')):
                steps.append([line,desc or 'Gọi hàm',full+'()','call'])
        elif isinstance(node,ast.If):
            test = condition(node.test)
            if test:
                steps.append([line,'Nếu',test,'check'])
        elif isinstance(node,ast.Raise):
            error = identifier(node.exc)
            steps.append([line,ERRORS.get(error,'Có thể phát sinh lỗi' if error else 'Chuyển tiếp lỗi'),error,'error'])
        elif isinstance(node,(ast.For,ast.AsyncFor)):
            steps.append([line,'Duyệt từng phần tử',identifier(node.iter),'loop'])
        elif isinstance(node,(ast.Yield,ast.YieldFrom,ast.Return)):
            outputs.append([line,('Trả về ' if isinstance(node,ast.Return) else 'Phát ra ') + returned(node.value)])
        elif isinstance(node,ast.Assign):
            for target in node.targets:
                if isinstance(target,ast.Attribute):
                    steps.append([line,'Gán giá trị cho',identifier(target),'write'])
    if not outputs:
        outputs.append([fn.lineno,'Không có lệnh trả giá trị trực tiếp'])
    purpose = action(fn.name)
    if not purpose:
        purpose = next((step[1] for step in steps if step[3]=='call' and step[1]!='Gọi hàm'),'')
        purpose = 'Có bước ' + purpose[0].lower()+purpose[1:] if purpose else outputs[0][1]
        if len(outputs)>1 and purpose==outputs[0][1]:
            purpose = 'Có nhiều nhánh trả kết quả'
    return dict(summary=purpose,params=parameters(fn),steps=sorted(steps),calls=calls,
                outputs=outputs,returns=kind(fn.returns) if fn.returns else '')
