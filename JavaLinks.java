import com.sun.source.tree.*;
import com.sun.source.util.*;
import javax.lang.model.element.ElementKind;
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
    private String owner;
    private String callback = "";

    JavaLinks(Trees trees, CompilationUnitTree unit, Map<CompilationUnitTree,Integer> ids) {
        this.trees = trees;
        this.unit = unit;
        this.ids = ids;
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
        callback = "";
        owner = key(unit,m);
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
            scan(m.getBody(),v);
        }
        callback = old;
        owner = parent;
        return null;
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
            for(var unit:ids.keySet()) new JavaLinks(trees,unit,ids).scan(unit,null);
        }
    }
}
