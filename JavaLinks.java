import com.sun.source.tree.*;
import com.sun.source.util.*;
import javax.lang.model.element.ElementKind;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.TypeElement;
import javax.lang.model.type.TypeKind;
import javax.tools.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

// Source analysis only. Never load project classes, processors or build plugins.
class JavaLinks extends TreePathScanner<Void, Void> {
    private final Trees trees;
    private final CompilationUnitTree unit;
    private final Map<CompilationUnitTree,Integer> ids;
    private final boolean protocol;
    private String owner;
    private String callback = "";
    private MethodTree currentMethod;
    private ClassTree currentClass;
    private TreePath methodPath;

    JavaLinks(Trees trees, CompilationUnitTree unit, Map<CompilationUnitTree,Integer> ids, boolean protocol) {
        this.trees = trees;
        this.unit = unit;
        this.ids = ids;
        this.protocol = protocol;
    }
    long position(Tree n) { return trees.getSourcePositions().getStartPosition(unit,n); }
    long line(Tree n) { return unit.getLineMap().getLineNumber(position(n)); }
    String key(CompilationUnitTree u, Tree n) {
        return ids.get(u)+":"+trees.getSourcePositions().getStartPosition(u,n);
    }
    void emit(Object... values) {
        if (owner==null) return;
        StringJoiner row = new StringJoiner("\t");
        row.add(owner);
        for (Object v : values) row.add(v.toString().replaceAll("[\\t\\r\\n]+"," "));
        System.out.println(row);
    }
    @Override public Void visitMethod(MethodTree m, Void v) {
        String parent = owner, old = callback;
        var previousMethod=currentMethod;
        var previousClass=currentClass;
        var previousPath=methodPath;
        callback = "";
        owner = key(unit,m);
        currentMethod=m;
        methodPath=getCurrentPath();
        currentClass=methodPath.getParentPath().getLeaf() instanceof ClassTree cls?cls:null;
        if (m.getReturnType()!=null && m.getBody()!=null && position(m)>=0) {
            StringJoiner params = new StringJoiner(",");
            for (var p : m.getParameters()) params.add(p.getType().toString());
            emit("M",line(m),m.getName(),params);
            if (getCurrentPath().getParentPath().getLeaf() instanceof ClassTree cls &&
                getCurrentPath().getParentPath().getParentPath().getLeaf() instanceof CompilationUnitTree) {
                var annotations = m.getModifiers().getAnnotations();
                boolean visible = m.getModifiers().getFlags().contains(javax.lang.model.element.Modifier.PUBLIC) ||
                    annotations.stream().anyMatch(a->a.getAnnotationType().toString().matches("(.+[.])?FXML"));
                boolean initializable = cls.getImplementsClause().stream().anyMatch(i ->
                    i.toString().matches("(javafx[.]fxml[.])?Initializable")) &&
                    params.toString().matches("(java[.]net[.])?URL,(java[.]util[.])?ResourceBundle");
                if (visible && m.getName().contentEquals("initialize") && (m.getParameters().isEmpty() || initializable) &&
                    m.getReturnType().toString().equals("void")) emit("I",line(m),"initialize");
                if (m.getName().toString().matches("on[A-Z].*") && !cls.getImplementsClause().isEmpty() &&
                    annotations.stream().anyMatch(a->a.getAnnotationType().toString().equals("Override")))
                    emit("I",line(m),"listener");
            }
            if(protocol) {
                packetSupport(m);
                if(m.getName().contentEquals("onPacketReceived")&&m.getParameters().size()==3&&currentClass!=null)
                    for(var contract:currentClass.getImplementsClause())
                        emit("N",line(m),qualified(methodPath),qualified(new TreePath(methodPath.getParentPath(),contract)));
            }
            scan(m.getBody(),v);
        } else if (protocol && m.getBody()!=null && websocketClass("server.WebSocketServer")) scan(m.getBody(),v);
        callback = old;
        owner = parent;
        currentMethod=previousMethod;
        currentClass=previousClass;
        methodPath=previousPath;
        return null;
    }
    boolean websocketClass(String libraryType) {
        if(currentClass==null||currentClass.getExtendsClause()==null)return false;
        String qualified="org.java_websocket."+libraryType;
        String declared=currentClass.getExtendsClause().toString();
        return declared.equals(qualified)||qualified.endsWith("."+declared)&&unit.getImports().stream()
            .anyMatch(item->item.getQualifiedIdentifier().toString().equals(qualified));
    }
    String qualified(TreePath path) {
        var element=trees.getElement(path);
        return element instanceof TypeElement type ? type.getQualifiedName().toString() :
            element!=null && element.getEnclosingElement() instanceof TypeElement type ? type.getQualifiedName().toString() : "";
    }
    String declaredType(TreePath path){
        var type=trees.getTypeMirror(path);
        return type==null?"":type.toString();
    }
    boolean importedType(String declared,String qualified){
        return declared.equals(qualified)||qualified.endsWith("."+declared)&&unit.getImports().stream()
            .anyMatch(item->item.getQualifiedIdentifier().toString().equals(qualified));
    }
    String methodKey(TreePath path) {
        var element=trees.getElement(path);
        var target=element==null?null:trees.getPath(element);
        return element instanceof ExecutableElement && target!=null && ids.containsKey(target.getCompilationUnit()) &&
            target.getLeaf() instanceof MethodTree m&&m.getBody()!=null?key(target.getCompilationUnit(),m):"";
    }
    static String callName(MethodInvocationTree call){
        return call.getMethodSelect() instanceof MemberSelectTree select?select.getIdentifier().toString():call.getMethodSelect().toString();
    }
    static String receiver(MethodInvocationTree call){
        return call.getMethodSelect() instanceof MemberSelectTree select?select.getExpression().toString().replaceFirst("^this[.]",""):"";
    }
    String enumConstant(TreePath path) {
        var item=trees.getElement(path);
        return item!=null&&item.getKind()==ElementKind.ENUM_CONSTANT?qualified(path)+"."+item.getSimpleName():"";
    }
    String packetType(TreePath path, int depth) {
        if(depth>2||!(path.getLeaf() instanceof MethodInvocationTree call))return "";
        if(callName(call).equals("of")&&!call.getArguments().isEmpty()){
            String packet=qualified(path),constant=enumConstant(new TreePath(path,call.getArguments().get(0)));
            if(packet.endsWith(".Packet")&&constant.startsWith(packet.substring(0,packet.length()-7)+".PacketType."))return constant;
        }
        var element=trees.getElement(path);
        var target=element==null?null:trees.getPath(element);
        if(target!=null&&ids.containsKey(target.getCompilationUnit())&&target.getLeaf() instanceof MethodTree method&&
           method.getBody()!=null&&method.getBody().getStatements().size()==1&&method.getBody().getStatements().get(0) instanceof ReturnTree result&&result.getExpression()!=null)
            return packetType(new TreePath(new TreePath(new TreePath(target,method.getBody()),result),result.getExpression()),depth+1);
        return "";
    }
    int parameter(Tree input) {
        if(input instanceof MethodInvocationTree call&&receiver(call).equals("Objects")&&
           callName(call).equals("requireNonNull")&&!call.getArguments().isEmpty())input=call.getArguments().get(0);
        if(!(input instanceof IdentifierTree id)||currentMethod==null)return -1;
        for(int i=0;i<currentMethod.getParameters().size();i++)
            if(currentMethod.getParameters().get(i).getName().contentEquals(id.getName()))return i;
        return -1;
    }
    void packetSupport(MethodTree m){
        if(!m.getName().contentEquals("supports")||m.getBody().getStatements().size()!=1||
           !(m.getBody().getStatements().get(0) instanceof ReturnTree result)||
           !(result.getExpression() instanceof MethodInvocationTree call)||!callName(call).equals("contains")||
           call.getArguments().size()!=1||parameter(call.getArguments().get(0))!=0||
           !(call.getMethodSelect() instanceof MemberSelectTree select))return;
        var invocation=new TreePath(new TreePath(new TreePath(methodPath,m.getBody()),result),call);
        var member=new TreePath(invocation,select);
        var field=trees.getElement(new TreePath(member,select.getExpression()));
        var path=field==null?null:trees.getPath(field);
        if(path==null||!(path.getLeaf() instanceof VariableTree declaration)||
           !(declaration.getInitializer() instanceof MethodInvocationTree factory)||!callName(factory).equals("of"))return;
        var initializer=new TreePath(path,factory);
        if(!Set.of("java.util.Set","java.util.EnumSet").contains(qualified(initializer)))return;
        for(var arg:factory.getArguments()){
            String constant=enumConstant(new TreePath(initializer,arg));
            if(!constant.isEmpty())emit("Y",line(m),qualified(methodPath),constant);
        }
    }
    void protocolCall(MethodInvocationTree call) {
        if(currentMethod==null||currentClass==null)return;
        String name=callName(call),receiver=receiver(call),target=methodKey(getCurrentPath());
        var args=call.getArguments();
        if(name.equals("send")&&(receiver.isEmpty()||receiver.equals("super"))&&args.size()==1&&
           args.get(0) instanceof MethodInvocationTree codec&&callName(codec).equals("encode")&&codec.getArguments().size()==1&&
           websocketClass("client.WebSocketClient")){
            String type=qualified(new TreePath(getCurrentPath(),codec));
            int i=parameter(codec.getArguments().get(0));
            if(i>=0&&!type.isEmpty())emit("W",line(call),i,type,qualified(methodPath));
        }
        if(name.equals("send")&&!receiver.isEmpty()&&args.size()==1&&
           args.get(0) instanceof MethodInvocationTree codec&&callName(codec).equals("encode")&&codec.getArguments().size()==1&&
           currentClass.getMembers().stream().anyMatch(member->member instanceof VariableTree variable&&
               variable.getName().contentEquals(receiver)&&importedType(variable.getType().toString(),"org.java_websocket.WebSocket"))){
            String type=qualified(new TreePath(getCurrentPath(),codec));
            int i=parameter(codec.getArguments().get(0));
            if(i>=0&&!type.isEmpty())emit("O",line(call),i,type);
        }
        if(websocketClass("client.WebSocketClient")&&currentMethod.getName().contentEquals("onMessage")){
            if(name.equals("valueOf")&&qualified(getCurrentPath()).endsWith(".PacketType"))
                emit("J",line(call),qualified(methodPath),qualified(getCurrentPath()));
            if(name.equals("onPacketReceived")&&call.getMethodSelect() instanceof MemberSelectTree select&&args.size()==3)
                emit("H",line(call),qualified(methodPath),declaredType(new TreePath(new TreePath(getCurrentPath(),select),select.getExpression())));
        }
        if(name.equals("addHandler")&&call.getMethodSelect() instanceof MemberSelectTree select&&args.size()==1){
            String client=declaredType(new TreePath(new TreePath(getCurrentPath(),select),select.getExpression()));
            String dispatcher=declaredType(new TreePath(getCurrentPath(),args.get(0)));
            if(!client.isEmpty()&&!dispatcher.isEmpty())emit("D",line(call),client,dispatcher);
        }
        if(websocketClass("server.WebSocketServer")){
            var ownerType=qualified(methodPath);
            if(currentMethod.getReturnType()==null&&name.equals("register")&&args.size()==1&&args.get(0) instanceof NewClassTree handler)
                emit("G",line(call),ownerType,receiver,qualified(new TreePath(getCurrentPath(),handler)));
            if(currentMethod.getName().contentEquals("onMessage")&&name.equals("route")&&args.size()>1&&
               parameter(args.get(1))==1&&!target.isEmpty())emit("S",line(call),ownerType,receiver,target);
        }
        if(!target.isEmpty()){
            for(int i=0;i<args.size();i++){
                var arg=args.get(i);
                int parameter=parameter(arg);
                if(parameter>=0)emit("T",line(call),parameter,target,i);
                String packet=packetType(new TreePath(getCurrentPath(),arg),0);
                if(!packet.isEmpty())emit("P",line(call),packet,target,i);
            }
        }
    }
    @Override public Void visitAssignment(AssignmentTree n,Void v) {
        if(protocol&&n.getExpression() instanceof MethodInvocationTree call&&callName(call).equals("peekType")&&
           call.getArguments().size()==1&&parameter(call.getArguments().get(0))==1)
            emit("V",line(call),n.getVariable(),qualified(new TreePath(getCurrentPath(),call)));
        return super.visitAssignment(n,v);
    }
    @Override public Void visitIf(IfTree n,Void v){
        var condition=n.getCondition();
        if(condition instanceof ParenthesizedTree parent)condition=parent.getExpression();
        if(protocol&&condition instanceof MethodInvocationTree support&&callName(support).equals("supports")&&support.getArguments().size()==1){
            String variable=support.getArguments().get(0).toString(), handler=receiver(support);
            new TreeScanner<Void,Void>(){
                @Override public Void visitMethodInvocation(MethodInvocationTree call, Void unused){
                    if(callName(call).equals("handle")&&receiver(call).equals(handler)&&call.getArguments().size()>1&&
                       call.getArguments().get(1).toString().equals(variable))emit("Q",line(call),variable);
                    return super.visitMethodInvocation(call,unused);
                }
            }.scan(n.getThenStatement(),null);
        }
        return super.visitIf(n,v);
    }
    @Override public Void visitCase(CaseTree n,Void v){
        var parent=getCurrentPath().getParentPath().getLeaf();
        var branch=n.getBody();
        if(protocol&&currentMethod!=null&&currentMethod.getName().contentEquals("handle")&&parent instanceof SwitchTree dispatch&&
           parameter(dispatch.getExpression() instanceof ParenthesizedTree expr?expr.getExpression():dispatch.getExpression())==1&&
           branch instanceof ExpressionStatementTree expression&&expression.getExpression() instanceof MethodInvocationTree call){
            String target=methodKey(new TreePath(new TreePath(getCurrentPath(),branch),call));
            for(var label:n.getExpressions()){
                String constant=enumConstant(new TreePath(getCurrentPath(),label));
                if(!constant.isEmpty()&&!target.isEmpty())emit("K",line(n),qualified(methodPath),constant,target);
            }
        }
        if(protocol&&currentMethod!=null&&parent instanceof SwitchTree dispatch&&
           parameter(dispatch.getExpression() instanceof ParenthesizedTree expr?expr.getExpression():dispatch.getExpression())==0&&
           branch instanceof ExpressionStatementTree expression&&expression.getExpression() instanceof MethodInvocationTree call&&
           callName(call).equals("forEach")&&call.getArguments().size()==1&&call.getArguments().get(0) instanceof MemberReferenceTree callback){
            var invocation=new TreePath(new TreePath(getCurrentPath(),branch),call);
            var reference=new TreePath(invocation,callback);
            var target=methodKey(reference);
            if(!target.isEmpty())for(var label:n.getExpressions()){
                String constant=enumConstant(new TreePath(getCurrentPath(),label));
                if(!constant.isEmpty())emit("F",line(n),qualified(methodPath),constant,target);
            }
        }
        return super.visitCase(n,v);
    }
    @Override public Void visitLambdaExpression(LambdaExpressionTree n, Void v) {
        String old = callback;
        var parent = getCurrentPath().getParentPath().getLeaf();
        if (parent instanceof MethodInvocationTree call) {
            String method = call.getMethodSelect().toString();
            method = method.substring(method.lastIndexOf('.')+1);
            if (old.isEmpty() || old.equals("callback")) callback = method;
            if (owner!=null && method.matches("setOn[A-Z].*|addListener|addEventFilter|addEventHandler")) {
                String previous = owner;
                owner = key(unit,n);
                emit("B",line(n),method,previous);
                callback = "";
                super.visitLambdaExpression(n,v);
                owner = previous;
                emit("L",line(n),key(unit,n),method);
                callback = old;
                return null;
            }
        } else if (callback.isEmpty()) callback = "callback";
        super.visitLambdaExpression(n,v);
        callback = old;
        return null;
    }
    @Override public Void visitCatch(CatchTree n,Void v) {
        emit("E",line(n),"catch",n.getParameter().getType(),callback);
        return super.visitCatch(n,v);
    }
    @Override public Void visitThrow(ThrowTree n,Void v) {
        var expr = n.getExpression();
        var type = trees.getTypeMirror(new TreePath(getCurrentPath(),expr));
        String label = expr instanceof NewClassTree c ? c.getIdentifier().toString()
            : type==null || type.getKind()==TypeKind.ERROR ? expr.toString() : type.toString();
        emit("E",line(n),"throw",label,callback);
        return super.visitThrow(n,v);
    }
    void link(Tree n,String name) {
        var element = trees.getElement(getCurrentPath());
        var target = element==null ? null : trees.getPath(element);
        if (target!=null && target.getLeaf() instanceof MethodTree m &&
            element.getKind()==ElementKind.METHOD && ids.containsKey(target.getCompilationUnit()) &&
            m.getBody()!=null) {
            boolean inCatch = false;
            for (TreePath p = getCurrentPath().getParentPath(); p != null; p = p.getParentPath()) {
                Tree parent = p.getLeaf();
                if (parent instanceof MethodTree || parent instanceof LambdaExpressionTree) break;
                if (parent instanceof CatchTree) { inCatch = true; break; }
            }
            emit("C",line(n),position(n),key(target.getCompilationUnit(),m),name,callback,inCatch);
        } else if (element==null || element.getKind()!=ElementKind.METHOD) {
            emit("U",line(n),name);
        }
    }
    @Override public Void visitMethodInvocation(MethodInvocationTree n,Void v) {
        scan(n.getMethodSelect(),v);
        for (var arg:n.getArguments()) if (!(arg instanceof LambdaExpressionTree)) scan(arg,v);
        String name = n.getMethodSelect().toString();
        if (name.endsWith(".addListener") && n.getArguments().size()==1 &&
            n.getArguments().get(0).toString().equals("this")) emit("R",line(n),"listener");
        link(n,name.substring(name.lastIndexOf('.')+1));
        if(protocol&&owner!=null)protocolCall(n);
        for (var arg:n.getArguments()) if (arg instanceof LambdaExpressionTree) scan(arg,v);
        return null;
    }
    @Override public Void visitMemberReference(MemberReferenceTree n,Void v) {
        String old = callback;
        callback = "callback";
        link(n,n.getName().toString());
        callback = old;
        return super.visitMemberReference(n,v);
    }
    public static void main(String[] args) throws Exception {
        var compiler = ToolProvider.getSystemJavaCompiler();
        var input = new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
        var paths = input.lines().map(Path::of).toList();
        try (var fm = compiler.getStandardFileManager(null,null,StandardCharsets.UTF_8)) {
            fm.setLocationFromPaths(StandardLocation.CLASS_PATH,List.of());
            fm.setLocationFromPaths(StandardLocation.SOURCE_PATH,List.of());
            var task = (JavacTask)compiler.getTask(null,fm,d->{},List.of("-proc:none","-implicit:none","-Xmaxerrs","10000"),null,fm.getJavaFileObjectsFromPaths(paths));
            var trees = Trees.instance(task);
            var ids = new LinkedHashMap<CompilationUnitTree,Integer>();
            for(var unit:task.parse()) ids.put(unit,paths.indexOf(Path.of(unit.getSourceFile().toUri())));
            task.analyze();
            boolean protocol = ids.keySet().stream().flatMap(unit->unit.getImports().stream())
                .anyMatch(item->item.getQualifiedIdentifier().toString().startsWith("org.java_websocket."));
            if(!protocol)protocol=ids.keySet().stream().flatMap(unit->unit.getTypeDecls().stream())
                .anyMatch(type->type instanceof ClassTree cls&&cls.getExtendsClause()!=null&&
                    cls.getExtendsClause().toString().startsWith("org.java_websocket."));
            for(var unit:ids.keySet()) new JavaLinks(trees,unit,ids,protocol).scan(unit,null);
        }
    }
}
