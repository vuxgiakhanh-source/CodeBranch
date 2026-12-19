const ts=require('typescript')
const path=require('node:path')

function callbackResolver(root,files){
 const configs=new Map(),programs=new Map(),hookParameters=new WeakMap()
 function configFor(directory){
   if(configs.has(directory))return configs.get(directory)
   const config=['tsconfig.json','jsconfig.json'].map(name=>path.join(directory,name)).find(ts.sys.fileExists)
   const result=config|| (directory===root?null:configFor(path.dirname(directory)))
   configs.set(directory,result)
   return result
 }
 function project(file){
   const config=configFor(path.dirname(file))
   if(!programs.has(config)){
     const directory=config?path.dirname(config):root
     const defaults={allowJs:true,noEmit:true,jsx:ts.JsxEmit.ReactJSX,
       module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,types:[]}
     const parsed=config&&ts.getParsedCommandLineOfConfigFile(config,{},{
       ...ts.sys,readDirectory:()=>[],onUnRecoverableConfigFileDiagnostic:()=>{}
     })
     const options={...defaults,...parsed?.options,allowJs:true,noEmit:true}
     const roots=[...files].filter(name=>!name.endsWith('.d.ts')&&
       (directory===root||path.resolve(root,name).startsWith(directory+path.sep))).map(name=>path.resolve(root,name))
     const program=ts.createProgram(roots,options)
     programs.set(config,{program,checker:program.getTypeChecker()})
   }
   return programs.get(config)
 }
 function symbolOf(checker,node){
   const symbol=checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node)?node.name:node)
   return symbol&&(symbol.flags&ts.SymbolFlags.Alias)?checker.getAliasedSymbol(symbol):symbol
 }
 function implementation(checker,node,call=false){
   while(ts.isParenthesizedExpression(node))node=node.expression
   const symbol=symbolOf(checker,node)
   const signature=call&&ts.isCallExpression(node.parent)&&node.parent.expression===node?
     checker.getResolvedSignature(node.parent)?.declaration:null
   const declarations=[...(symbol?.declarations||[]),...(signature?[signature]:[])]
   const functions=[...new Set(declarations.flatMap(declaration=>{
     if((ts.isFunctionDeclaration(declaration)||ts.isMethodDeclaration(declaration))&&declaration.body)
       return [declaration]
     const init=(ts.isVariableDeclaration(declaration)||ts.isPropertyAssignment(declaration))&&declaration.initializer
     return init&&(ts.isArrowFunction(init)||ts.isFunctionExpression(init))?[init]:[]
   }))]
   return functions.length===1?functions[0]:null
 }
 function locateIn(file,expression){
   const absolute=path.resolve(root,file)
   const {program,checker}=project(absolute)
   const source=program.getSourceFile(absolute)
   if(!source)return
   const start=expression.startIndex,end=expression.endIndex
   function locate(node){
     if(node.getStart(source)>start||node.end<end)return
     return ts.forEachChild(node,locate)||
       (node.getStart(source)===start&&node.end===end?node:null)
   }
   const node=locate(source)
   return node&&node.getText(source)===expression.text?{node,checker}:null
 }
 function ref(node,label){
   const source=node.getSourceFile()
   const file=path.relative(root,source.fileName).split(path.sep).join('/')
   if(!files.has(file)||source.isDeclarationFile)return
   return {file,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1,
     code:node.getText(source).slice(0,600),...(label?{label}:{})}
 }
 function resolve(file,expression,call=false){
   const located=locateIn(file,expression)
   if(!located)return
   return describe(located.checker,located.node,call)
 }
 function describe(checker,node,call){
   const fn=implementation(checker,node,call)
   if(!fn)return
   const declaration=ts.isVariableDeclaration(fn.parent)||ts.isPropertyAssignment(fn.parent)?fn.parent:fn
   const target=ref(declaration)
   if(target)return {...target,name:declaration.name?.getText()||symbolOf(checker,node)?.getName()||node.getText(),
     body:fn.body.getStart()}
 }
 function participant(fn){
   const location=fn&&ref(fn)
   const name=fn?.name?.getText()||(fn&&ts.isVariableDeclaration(fn.parent)?fn.parent.name.getText():null)
   return location&&{file:location.file,line:location.line,name}
 }
 function propUses(file,tag,prop){
   const located=locateIn(file,tag)
   if(!located)return {related:[]}
   const {checker}=located
   const results=[],seen=new Map()
   const initial=implementation(checker,located.node)
   const receiver=participant(initial)
   function follow(fn,key,depth){
     if(!fn||!ref(fn)||depth>=8||results.length>=20)return
     if(!seen.has(fn))seen.set(fn,new Set())
     if(seen.get(fn).has(key))return
     seen.get(fn).add(key)
     const parameter=fn.parameters[0]?.name
     if(!parameter)return
     const destructured=ts.isObjectBindingPattern(parameter)&&parameter.elements.find(element=>
       !element.dotDotDotToken&&ts.isIdentifier(element.name)&&
       ((element.propertyName||element.name).text===key))
     const binding=destructured?destructured.name:ts.isIdentifier(parameter)?parameter:null
     const symbol=binding&&symbolOf(checker,binding)
     if(!symbol)return
     function matches(node){
       if(destructured)return ts.isIdentifier(node)&&symbolOf(checker,node)===symbol
       return ts.isPropertyAccessExpression(node)&&node.name.text===key&&
         ts.isIdentifier(node.expression)&&symbolOf(checker,node.expression)===symbol
     }
     const from=participant(fn)
     function visit(node){
       if(results.length>=20)return
       if(ts.isCallExpression(node)&&matches(node.expression)){
         results.push({...ref(node,'Lời gọi callback'),from,kind:'invoke'})
       }else if(ts.isJsxAttribute(node)&&node.initializer&&ts.isJsxExpression(node.initializer)&&
                node.initializer.expression&&matches(node.initializer.expression)){
         const opening=node.parent.parent
         const tagName=opening.tagName
         if(ts.isIdentifier(tagName)&&/^[a-z]/.test(tagName.text)){
           results.push({...ref(node,'Gắn sự kiện giao diện'),from,kind:'event',prop:node.name.getText()})
         }else{
           const child=implementation(checker,tagName)
           const to=participant(child)
           if(to){
             const prop=node.name.getText()
             results.push({...ref(node,'Truyền callback qua thành phần'),from,to,kind:'forward',prop})
             follow(child,prop,depth+1)
           }
         }
       }
       ts.forEachChild(node,visit)
     }
     visit(fn.body)
   }
   follow(initial,prop,0)
   return {receiver,related:results}
 }
 function hookCallbacks(file,expression){
   const located=locateIn(file,expression)
   if(!located||!ts.isCallExpression(located.node))return []
   const {node,checker}=located
   const fn=implementation(checker,node.expression)
   if(!fn)return []
   const receiver=participant(fn)
   if(!receiver)return []
   if(!hookParameters.has(fn)){
     const names=new Map()
     fn.parameters.forEach((parameter,i)=>{
       if(!parameter.dotDotDotToken&&ts.isIdentifier(parameter.name))
         names.set(parameter.name.text,{i,symbol:symbolOf(checker,parameter.name),related:[]})
     })
     function visit(usage){
       if(ts.isCallExpression(usage)&&ts.isIdentifier(usage.expression)){
         const input=names.get(usage.expression.text)
         if(input?.symbol&&input.related.length<12&&symbolOf(checker,usage.expression)===input.symbol)
           input.related.push({...ref(usage,'Lời gọi callback'),from:receiver,kind:'invoke'})
       }
       ts.forEachChild(usage,visit)
     }
     visit(fn.body)
     hookParameters.set(fn,new Map([...names].filter(([,value])=>value.related.length)
       .map(([parameter,data])=>[data.i,{parameter,related:data.related}])))
   }
   const parameters=hookParameters.get(fn)
   return node.arguments.flatMap((argument,position)=>{
     const parameter=parameters.get(position)
     if(!parameter||!(ts.isIdentifier(argument)||ts.isPropertyAccessExpression(argument)))return []
     const target=describe(checker,argument)
     return target?[{target,receiver,position,...parameter}]:[]
   })
 }
 return {resolve,propUses,hookCallbacks}
}
module.exports={callbackResolver}
