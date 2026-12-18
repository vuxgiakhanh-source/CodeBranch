const Parser=require('web-tree-sitter')
const {parseSource}=require('./analyze.cjs')
const path=require('node:path')
const {execFile,execFileSync}=require('node:child_process')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:4000,maxBuffer:3000000})
const field=(n,k)=>n?.childForFieldName(k)
const nodes=(n,type)=>n?.descendantsOfType(type)||[]
const line=n=>n.startPosition.row+1
const ref=(file,n)=>({file,line:line(n),code:n.text.slice(0,600)})
const name=n=>field(n,'name')?.text
function callRef(file,call,definition){
 const callee=field(call,'function')?.text.replace(/^await\s+/,'')
 if(!callee||callee.length>100)return
 const args=(field(call,'arguments')?.namedChildren||[]).filter(arg=>arg.type!=='comment').map(arg=>{
   if(arg.type==='arrow_function'||arg.type==='function_expression')return 'hàm callback'
   return arg.text.length>72?arg.text.slice(0,71)+'…':arg.text
 })
 return {...ref(file,call),callee,args,definition:definition&&line(definition)}
}
function callsIn(file,node){
 const declarations=new Map(nodes(node,'function_declaration').map(fn=>[name(fn),fn]))
 const calls=[]
 for(const call of nodes(node,'call_expression')){
   const evidence=callRef(file,call,declarations.get(field(call,'function')?.text))
   if(!evidence)continue
   calls.push(evidence)
   if(calls.length===20)break
 }
 return calls
}
function propsAt(file,tag){
 return tag.namedChildren.filter(n=>n.type==='jsx_attribute').map(attr=>({
   ...ref(file,attr),parameter:attr.namedChildren[0].text,value:attr.namedChildren[1]?.text||'true'
 }))
}
const inspect=(file,node)=>({...ref(file,node),calls:callsIn(file,node)})

async function main(){
 await Parser.init()
 const parsers={}
 for(const [ext,lang] of Object.entries({tsx:'tsx',ts:'typescript',jsx:'javascript',js:'javascript'})){
   const p=new Parser()
   p.setLanguage(await Parser.Language.load(path.join(__dirname,'node_modules/tree-sitter-wasms/out/tree-sitter-'+lang+'.wasm')))
   parsers[ext]=p
 }
 const fs=require('node:fs'),crypto=require('node:crypto')
 const baseDir=fs.realpathSync('.')
 const files=new Set(git('ls-files','-z','--cached','--others','--exclude-standard','--','*.tsx','*.jsx','*.ts','*.js').split('\0').filter(f=>f&&!/(node_modules|dist|vendor)\//.test(f)))
 const head=new Set(git('ls-tree','-r','--name-only','-z','HEAD').split('\0'))
 // Git is asked once for the working tree and ahead of time for page history:
 // one process per page made up more than half of the analysis.
 const prefix=git('rev-parse','--show-prefix').trim()
 const dirty=new Set(git('status','--porcelain','-z','--no-renames','--untracked-files=all','--','.').split('\0')
   .filter(Boolean).map(entry=>entry.slice(3)).filter(file=>file.startsWith(prefix)).map(file=>file.slice(prefix.length)))
 const isDirty=file=>dirty.has(file)
 const revisions=new Map()
 const pages=[...files].filter(file=>/(?:^|\/)page\.[jt]sx$|Page\.[jt]sx$/i.test(file))
 await Promise.all(Array.from({length:8},async()=>{
   for(let file;file=pages.pop();)await new Promise(done=>execFile('git',['log','-1','--format=%H','--',file],
     {encoding:'utf8',windowsHide:true,timeout:4000},(error,out)=>{if(!error)revisions.set(file,out.trim());done()}))
 }))
 const lastCommit=file=>{
   if(!revisions.has(file))revisions.set(file,git('log','-1','--format=%H','--',file).trim())
   return revisions.get(file)
 }
 const cache=new Map(),hashes={}
 const configs=new Map()
 function parse(rev,file){
   if(!rev){
     if(!files.has(file)||!fs.existsSync(file))return
     if(cache.has(file))return cache.get(file)
     if(fs.realpathSync(file)!==path.resolve(baseDir,file)||fs.statSync(file).size>350000)return
   }
   const src=rev?git('show',rev+':'+file):fs.readFileSync(file,'utf8')
   if(src.length>350000)return
   const root=parseSource(parsers[file.split('.').pop()],src).rootNode
   if(root.hasError())return
   if(!rev){cache.set(file,root);hashes[file]=crypto.createHash('sha256').update(src).digest('hex')}
   return root
 }
 function tsPaths(file){
   let directory=path.posix.dirname(file)
   while(true){
     if(configs.has(directory))return configs.get(directory)
     const candidate=path.posix.join(directory,'tsconfig.json')
     if(fs.existsSync(candidate)){
       let configuration=[]
       try{
         if(fs.realpathSync(candidate)!==path.resolve(baseDir,candidate)||fs.statSync(candidate).size>150000)return []
         const root=parsers.ts.parse('('+fs.readFileSync(candidate,'utf8')+')').rootNode
         const property=(node,key)=>field(node?.namedChildren.find(child=>child.type==='pair'&&
           field(child,'key')?.text.replace(/^['"]|['"]$/g,'')===key),'value')
         const options=property(nodes(root,'object')[0],'compilerOptions')
         const paths=property(options,'paths')
         const base=property(options,'baseUrl')?.text.slice(1,-1)||'.'
         configuration=(paths?.namedChildren||[]).filter(child=>child.type==='pair').flatMap(pair=>{
           const alias=field(pair,'key')?.text.slice(1,-1)
           const destinations=field(pair,'value')?.namedChildren.filter(node=>node.type==='string')
           return alias&&destinations?.length===1?[{alias,destination:path.posix.join(directory,base,destinations[0].text.slice(1,-1))}]:[]
         })
       }catch{}
       configs.set(directory,configuration)
       return configuration
     }
     if(directory==='.')return []
     directory=path.posix.dirname(directory)
   }
 }
 function linkedModule(file,spec){
   if(!spec)return
   let base
   if(spec.startsWith('.'))base=path.posix.join(path.posix.dirname(file),spec)
   else{
     const matches=tsPaths(file).flatMap(({alias,destination})=>{
       if(!alias.includes('*'))return alias===spec?[destination]:[]
       if(!alias.endsWith('*')||!destination.endsWith('*')||!spec.startsWith(alias.slice(0,-1)))return []
       return [path.posix.normalize(destination.slice(0,-1)+spec.slice(alias.length-1))]
     })
     if(matches.length!==1)return
     base=matches[0]
   }
   return ['','.ts','.tsx','.js','.jsx','/index.ts','/index.tsx','/index.js','/index.jsx']
     .map(ext=>base+ext).find(candidate=>files.has(candidate))
 }
 function links(file,service){
   const queue=[file,service],seen=new Set(),edges=[]
   while(queue.length&&seen.size<80){
     const parent=queue.shift()
     if(seen.has(parent))continue
     seen.add(parent)
     let tree
     try{tree=parse(null,parent)}catch{continue}
     for(const imp of [...nodes(tree,'import_statement'),...nodes(tree,'export_statement')]){
       const spec=field(imp,'source')?.text.slice(1,-1)
       const target=linkedModule(parent,spec)
       if(!target||target===parent)continue
       edges.push({...ref(parent,imp),parent,target,fresh:!head.has(target)})
       if(!seen.has(target))queue.push(target)
     }
   }
   return edges
 }
 function pageBranches(file,root,edges){
   const parts=[]
   for(const tag of nodes(root,'jsx_self_closing_element')){
     const component=name(tag)
     if(!component||!/^[A-Z]/.test(component))continue
     const attr=tag.namedChildren.find(n=>n.type==='jsx_attribute'&&field(n,'value')?.namedChildren[0]?.type==='identifier')||
       tag.namedChildren.find(n=>n.type==='jsx_attribute'&&n.namedChildren[1]?.namedChildren[0]?.type==='identifier')
     const input=attr?.namedChildren[1]?.namedChildren[0]?.text
     if(!input||!/^mock[A-Z]/.test(input))continue
     const sourceFor=id=>{
       const imp=nodes(root,'import_statement').find(n=>nodes(n,'import_specifier').some(v=>v.text===id))
       return imp&&edges.find(e=>e.parent===file&&e.line===line(imp))?.target
     }
     const target=sourceFor(component),source=sourceFor(input)
     if(!target||!source)continue
     const tree=cache.get(target),mock=cache.get(source)
     const declaration=nodes(mock,'variable_declarator').find(n=>name(n)===input)
     if(!declaration||!tree)continue
     const prop=attr.namedChildren[0].text
     const mapped=nodes(tree,'call_expression').find(n=>field(n,'function')?.text===prop+'.map')
     const fn=field(mapped,'arguments')?.namedChildren[0]
     const item=field(fn,'parameter')?.text||nodes(field(fn,'parameters'),'identifier')[0]?.text
     const owner=nodes(tree,'variable_declarator').find(n=>name(n)===component)||
       nodes(tree,'function_declaration').find(n=>name(n)===component)
     const definition=owner&&{file:target,line:line(owner),code:owner.text.split('\n')[0]}
     const fields=new Map()
     for(const member of nodes(owner||tree,'member_expression')){
       const obj=field(member,'object')?.text,key=field(member,'property')?.text
       if((obj===prop||item&&obj===item)&&key&&!['map','id','length'].includes(key)&&!fields.has(key))fields.set(key,ref(target,member))
     }
     parts.push({component,input,target,definition,props:propsAt(file,tag),calls:callsIn(target,owner),usage:ref(file,tag),source:{file:source,line:line(declaration),code:declaration.text.split('\n')[0]},fields:[...fields].map(([key,where])=>({key,where}))})
   }
   return parts
 }
 function sectionDetails(file,tag){
   let scope=tag.type==='jsx_opening_element'?tag.parent:tag
   for(let node=scope.parent;node;node=node.parent){
     if(node.type==='jsx_expression')break
     if(node.type==='jsx_element'&&/^(article|aside|section)$/.test(name(node.firstNamedChild))){
       scope=node
       break
     }
   }
   const details=new Map()
   const elements=nodes(scope,'jsx_element').sort((a,b)=>a.startIndex-b.startIndex)
   for(const node of elements){
     const opening=node.firstNamedChild
     const kind=name(opening)
     const role=propsAt(file,opening).find(prop=>prop.parameter==='role')?.value
     if(!/^(button|a|Link|h[2-6]|li)$/.test(kind||'')&&!/^["'](status|alert)["']$/.test(role||''))continue
     const label=node.namedChildren.filter(child=>child.type==='jsx_text')
       .map(child=>child.text.trim()).filter(Boolean).join(' ').replace(/[:\s]+$/,'')
     if(label&&label.length<=54&&!details.has(label))details.set(label,ref(file,node))
   }
   return [...details].slice(0,3).map(([label,where],i)=>({key:'text'+i,label,where}))
 }
 function componentBranches(file,root,edges){
   const parts=[]
   const seen=new Set()
   for(const tag of [...nodes(root,'jsx_opening_element'),...nodes(root,'jsx_self_closing_element')].sort((a,b)=>a.startIndex-b.startIndex)){
     const component=name(tag)
     if(!component||!/^\p{Lu}/u.test(component))continue
     const props=propsAt(file,tag)
     if(props.some(prop=>prop.parameter==='aria-hidden'))continue
     const label=props.find(prop=>['title','heading','label'].includes(prop.parameter)&&/^["']/.test(prop.value))?.value.slice(1,-1)
     if(!label||seen.has(label))continue
     seen.add(label)
     const imported=nodes(root,'import_statement').find(imp=>imp.namedChildren.some(child=>child.type==='import_clause'&&nodes(child,'identifier').some(id=>id.text===component)))
     const target=edges.find(edge=>edge.parent===file&&imported&&edge.line===line(imported))?.target||file
     const usage=ref(file,tag)
     parts.push({component,label,target,usage,props,fields:sectionDetails(file,tag)})
   }
   return parts
 }
 function navigationLabels(root,labels){
   for(const entry of nodes(root,'object')){
     const values=new Map(entry.namedChildren.filter(node=>node.type==='pair')
       .map(node=>[name(node)||field(node,'key')?.text,field(node,'value')]))
     const href=values.get('href'),label=values.get('label')
     if(href?.type!=='string'||label?.type!=='string')continue
     const route=href.namedChildren[0]?.text,text=label.namedChildren[0]?.text
     if(!route?.startsWith('/')||!text)continue
     if(!labels.has(route))labels.set(route,new Set())
     labels.get(route).add(text)
   }
 }
 function relativeImports(file,root,edges){
   const imports=new Map()
   for(const statement of nodes(root,'import_statement')){
     const target=edges.find(edge=>edge.parent===file&&edge.line===line(statement))?.target
     if(!target)continue
     for(const spec of nodes(statement,'import_specifier')){
       imports.set(field(spec,'alias')?.text||name(spec),{target,exported:name(spec)})
     }
     const defaultImport=statement.namedChildren.find(child=>child.type==='import_clause')
       ?.namedChildren.find(child=>child.type==='identifier')
     if(defaultImport)imports.set(defaultImport.text,{target,exported:'default'})
   }
   return imports
 }
 function exportedFunction(root,exported){
   const exports=root.namedChildren.filter(node=>node.type==='export_statement')
   const declarations=exports.flatMap(node=>node.namedChildren
     .filter(child=>child.type==='function_declaration'||child.type==='function_expression')
     .filter(child=>exported==='default'?node.children.some(token=>token.type==='default'):name(child)===exported))
   const defaultNames=exports.filter(node=>node.children.some(child=>child.type==='default'))
     .flatMap(node=>node.namedChildren.filter(child=>child.type==='identifier')).map(node=>node.text)
   const symbol=exported==='default'?(defaultNames.length===1?defaultNames[0]:null):exported
   const topLevel=[...root.namedChildren,...exports.flatMap(node=>node.namedChildren)]
   const local=symbol?topLevel.flatMap(node=>{
     if(node.type==='function_declaration'&&name(node)===symbol)return [node]
     if(node.type!=='lexical_declaration')return []
     return node.namedChildren.filter(child=>child.type==='variable_declarator'&&name(child)===symbol)
       .map(child=>field(child,'value')).filter(value=>['arrow_function','function_expression'].includes(value?.type))
   }):[]
   const candidates=declarations.length?declarations:local
   return candidates.length===1?candidates[0]:null
 }
 function renderedComponents(file,root,edges,view=root){
   const imports=relativeImports(file,root,edges)
   const parts=[]
   if(view.id===root.id){
     for(const statement of root.namedChildren.filter(node=>node.type==='export_statement')){
       const spec=nodes(statement,'export_specifier').find(node=>field(node,'alias')?.text==='default')
       const target=edges.find(edge=>edge.parent===file&&edge.line===line(statement))?.target
       const component=name(spec)
       if(!target||!component)continue
       const targetRoot=parse(null,target)
       if(targetRoot)parts.push({file,target,component,tag:statement,targetRoot,reexport:true,
         definition:exportedFunction(targetRoot,component)})
     }
   }
   for(const tag of [...nodes(view,'jsx_opening_element'),...nodes(view,'jsx_self_closing_element')]){
     const component=name(tag)
     if(!component||!/^\p{Lu}/u.test(component)||parts.some(part=>part.component===component))continue
     const {target,exported}=imports.get(component)||{target:file,exported:component}
     const targetRoot=target===file?root:parse(null,target)
     if(!targetRoot)continue
     const definition=exportedFunction(targetRoot,exported)
     if(definition||target!==file)parts.push({file,target,component,tag,targetRoot,definition})
   }
   return parts
 }
 function navigationParts(file,root,edges,view){
   return renderedComponents(file,root,edges,view).map(({component,target,tag,targetRoot,definition})=>{
     const parameters=field(definition,'parameters')
     return {component,label:component,target,usage:ref(file,tag),
       source:ref(target,definition||targetRoot),
       definition:definition&&ref(target,definition),parameters:parameters&&ref(target,parameters),
       calls:definition?callsIn(target,definition):[],
       props:propsAt(file,tag),fields:sectionDetails(file,tag)}
   })
 }
 function literalEndpoint(node,root){
   if(node?.type==='string')return node.text.slice(1,-1)
   if(node?.type==='identifier'){
     const bindings=nodes(root,'variable_declarator').filter(binding=>name(binding)===node.text)
     const declaration=bindings[0]
     if(bindings.length===1&&declaration.parent.parent.id===root.id&&declaration.parent.text.startsWith('const ')){
       const value=field(declaration,'value')
       if(value?.type==='string')return value.text.slice(1,-1)
     }
   }
   if(node?.type==='template_string'&&node.namedChildren.every(child=>child.type==='string_fragment'||child.type==='template_substitution')){
     let value=''
     for(const child of node.namedChildren){
       const fragment=child.type==='string_fragment'?child.text:
         child.namedChildren[0]?.type==='identifier'?literalEndpoint(child.namedChildren[0],root):null
       if(fragment==null)return
       value+=fragment
     }
     return value
   }
 }
 // Path with {name} where the code inserts a value, so it can be compared with a registered route.
 function endpointPattern(node,root,depth=0){
   if(!node||depth>4)return
   if(node.type==='string')return node.text.slice(1,-1)
   if(node.type==='binary_expression'&&field(node,'operator')?.text==='+'){
     const left=endpointPattern(field(node,'left'),root,depth+1),right=endpointPattern(field(node,'right'),root,depth+1)
     return left==null||right==null?undefined:left+right
   }
   if(node.type==='identifier')return literalEndpoint(node,root)
   if(node.type==='call_expression'){
     const helper=field(node,'function')?.type==='identifier'&&exportedFunction(root,field(node,'function').text)
     if(!helper)return
     const body=field(helper,'body')
     const returned=body?.type==='statement_block'?nodes(body,'return_statement'):[]
     return endpointPattern(body?.type==='statement_block'?returned.length===1&&returned[0].namedChildren[0]:body,root,depth+1)
   }
   if(node.type!=='template_string')return
   let value=''
   for(const child of node.namedChildren){
     if(child.type==='string_fragment'){value+=child.text;continue}
     if(child.type!=='template_substitution')return
     const inner=child.namedChildren[0]
     value+=endpointPattern(inner,root,depth+1)??'{'+(inner?.text.match(/[A-Za-z_]\w*(?=\W*$)/)?.[0]||'giá trị')+'}'
   }
   return value
 }
 // Words the user sees on a control or heading, read from the JSX.
 function visibleText(element){
   if(!element)return
   const text=nodes(element,'jsx_text').map(node=>node.text.replace(/\s+/g,' ').trim()).filter(value=>/\p{L}/u.test(value)).slice(0,2).join(' · ')
   const options=text?[]:nodes(element,'jsx_expression').filter(node=>node.parent.type==='jsx_element')
     .flatMap(node=>nodes(node,'string')).map(node=>node.text.slice(1,-1)).filter(value=>/\p{L}/u.test(value)&&/[\s\u00c0-\u1ef9]/.test(value))
   const value=(text||options.at(-1))?.replace(/[\s(:·]+$/,'')
   return value&&value.length<=48?value:undefined
 }
 function controlText(attribute){
   const tag=attribute.parent
   if(!/^[a-z]/.test(name(tag)||''))return
   const label=propsAt('',tag).find(prop=>/^(aria-label|title)$/.test(prop.parameter)&&/^["']/.test(prop.value))
   const text=/^(button|a|summary)$/.test(name(tag))&&tag.type==='jsx_opening_element'?visibleText(tag.parent):null
   return text||label?.value.slice(1,-1)
 }
 // A dialog nested in a screen names the dialog, not the screen.
 function inNestedDialog(element,definition){
   for(let node=element.parent;node&&node.id!==definition.id;node=node.parent){
     if(node.type!=='jsx_element')continue
     const tag=node.namedChildren[0]
     if(!/dialog|modal/i.test(name(tag)||'')&&!/role=["'](alert)?dialog["']/.test(tag.text))continue
     for(let outer=node.parent;outer&&outer.id!==definition.id;outer=outer.parent)if(outer.type==='jsx_element'&&name(outer.namedChildren[0]))return true
   }
   return false
 }
 function headingText(definition){
   for(const element of nodes(definition,'jsx_element')){
     if(/^h[1-3]$/.test(name(element.namedChildren[0])||'')&&!nodes(element,'jsx_expression').some(node=>node.parent.type==='jsx_element')){
       const value=visibleText(element)
       if(value&&!value.endsWith('?')&&!inNestedDialog(element,definition))return value
     }else if(/^h[1-3]$/.test(name(element.namedChildren[0])||'')&&!inNestedDialog(element,definition)){
       // A conditional heading still names the screen when only one branch is fixed text.
       const inside=element.namedChildren.slice(1,-1).filter(node=>node.type!=='jsx_text'||node.text.trim())
       const choice=inside.length===1&&inside[0].type==='jsx_expression'&&inside[0].namedChildren[0]
       if(choice&&choice.type==='ternary_expression'){
         const fixed=[field(choice,'consequence'),field(choice,'alternative')].filter(node=>node?.type==='string').map(node=>node.text.slice(1,-1).trim())
           .filter(value=>/\p{L}/u.test(value)&&value.length<=48&&!value.endsWith('?'))
         if(fixed.length===1)return fixed[0]
       }
     }
   }
   // Without a fixed heading, use the name given to the tabs, then to a banner or dialog.
   const tags=[...nodes(definition,'jsx_opening_element'),...nodes(definition,'jsx_self_closing_element')]
   const named=(matches,key)=>{
     for(const tag of tags.filter(matches)){
       const value=propsAt('',tag).find(prop=>prop.parameter===key&&/^["']/.test(prop.value))?.value.slice(1,-1).trim()
       if(value&&value.length<=48&&!value.endsWith('?')&&!inNestedDialog(tag.type==='jsx_opening_element'?tag.parent:tag,definition))return value
     }
   }
   return named(tag=>/role=["']tablist["']/.test(tag.text),'aria-label')
     ||named(tag=>/^[A-Z].*(Banner|Header|Dialog|Modal|Drawer)$/.test(name(tag)||''),'title')
 }
 function tanStackRoute(root){
   const importedNames=new Set(nodes(root,'import_statement')
     .filter(node=>field(node,'source')?.text.slice(1,-1)==='@tanstack/react-router')
     .flatMap(node=>nodes(node,'import_specifier'))
     .filter(spec=>name(spec)==='createFileRoute')
     .map(spec=>field(spec,'alias')?.text||name(spec)))
   if(!importedNames.size)return
   const route=nodes(root,'variable_declarator').find(node=>name(node)==='Route'&&node.parent.parent.type==='export_statement')
   const registration=field(route,'value')
   const factory=field(registration,'function')
   const routeId=field(factory,'arguments')?.namedChildren[0]
   if(!importedNames.has(field(factory,'function')?.text)||routeId?.type!=='string')return
   const value=routeId.text.slice(1,-1)
   if(!value.startsWith('/'))return
   const segments=value.split('/').filter(Boolean)
   if(segments.at(-1)?.startsWith('_')&&!value.endsWith('/'))return
   const routePath='/'+segments.filter(segment=>!/^[_()]/.test(segment))
     .map(segment=>segment.replace(/_$/,'').replace(/\[([^\]]+)\]/g,'$1')).join('/')
   const options=field(registration,'arguments')?.namedChildren[0]
   const component=options?.namedChildren.find(node=>node.type==='pair'&&field(node,'key')?.text==='component')
   const target=field(component,'value')
   const definition=target?.type==='identifier'?exportedFunction(root,target.text):
     ['arrow_function','function_expression'].includes(target?.type)?target:null
   return {route:routePath,definition}
 }
 function nextRoute(file){
   const match=/(?:^|\/)app\/(.*\/)?(?:page|route)\.[jt]sx?$/.exec(file)
   if(!match)return
   const segments=(match[1]||'').split('/').filter(segment=>segment&&!/^\([^.)][^)]*\)$/.test(segment))
   if(segments.every(segment=>!/^[@(]/.test(segment)))return '/'+segments.join('/')
 }
 const chainMethod=call=>{
   const member=field(call,'function')
   const method=member?.type==='member_expression'&&field(member,'property')?.text
   return /^(then|catch|finally)$/.test(method)?method:null
 }
 const chained=call=>field(field(call,'function'),'object')
 // Where a call sits: try, catch, finally or a promise callback, read up to its group.
 function callFlow(call,scope){
   const frames=[]
   let condition,wait
   for(let child=call,node=call.parent;node&&child.id!==scope.id;child=node,node=node.parent){
     if(node.type==='if_statement'&&!condition){
       const negative=field(node,'alternative')?.id===child.id
       if(negative||field(node,'consequence')?.id===child.id){
         const text=field(node,'condition').text.replace(/^\(|\)$/g,'').replace(/\s+/g,' ')
         condition=(negative?'nếu không: ':'nếu ')+(text.length>48?text.slice(0,47)+'…':text)
       }
     }
     if(node.type==='await_expression'&&!frames.some(frame=>frame.kind==='try'))wait=node
     if(node.type==='try_statement'){
       const part=field(node,'body')?.id===child.id?'body':field(node,'handler')?.id===child.id?'fail':'finally'
       frames.push({kind:'try',node,part,wait:part==='body'?wait:null})
     }
     const method=node.type==='call_expression'&&chainMethod(node)
     if(method){
       let top=node
       while(top.parent?.type==='member_expression'&&chainMethod(top.parent.parent)&&chained(top.parent.parent)?.id===top.id)top=top.parent.parent
       let part='before'
       if(field(node,'arguments')?.id===child.id){
         const args=child.namedChildren.filter(arg=>arg.type!=='comment')
         const second=args[1]&&call.startIndex>=args[1].startIndex
         part=method==='finally'?'finally':method==='catch'||second?'fail':'ok'
         // A then placed after catch also runs once the error was handled.
         for(let prior=chained(node);part==='ok'&&prior?.type==='call_expression'&&chainMethod(prior);prior=chained(prior))
           if(chainMethod(prior)==='catch')part='after'
       }
       const known=frames.find(frame=>frame.node.id===top.id)
       if(!known)frames.push({kind:'promise',node:top,part})
     }
   }
   const frame=frames.at(-1)
   const inner=frames.slice(0,-1).find(item=>item.part==='fail'||item.part==='finally')
   const within=inner&&(inner.part==='finally'?'trong finally bên trong':'trong nhánh lỗi bên trong')
   return {frame,inner:frames.slice(0,-1).some(item=>item.kind==='promise'&&item.part!=='before'),
     context:[condition,within].filter(Boolean).join(' · ')}
 }
 // Split each group into the request, its success path and its error path.
 function markFlows(file,rows,placed){
   const byBlock=new Map()
   for(const row of rows){
     const place=placed.get(row)
     if(place?.context)row.context=place.context
     if(!place?.frame)continue
     const {node}=place.frame
     if(!byBlock.has(node.id))byBlock.set(node.id,{...place.frame,rows:[]})
     byBlock.get(node.id).rows.push(row)
   }
   for(const {kind,node,rows:own} of byBlock.values()){
     const body=own.filter(row=>placed.get(row).frame.part==='body')
     const pivot=(body.find(row=>row.http&&placed.get(row).frame.wait)||body.find(row=>placed.get(row).frame.wait))
     const wait=pivot&&placed.get(pivot).frame.wait
     for(const row of own){
       const place=placed.get(row)
       let part=place.frame.part
       if(part==='body'){
         const inWait=wait&&place.call.startIndex>=wait.startIndex&&place.call.endIndex<=wait.endIndex
         part=!wait?'before':inWait?(place.inner?'ok':'before'):
           place.call.endIndex>wait.startIndex?'ok':'before'
       }
       row.flow={id:node.startIndex,kind,part}
     }
     const empty=(label,where)=>rows.push({label,ref:ref(file,where),flow:{id:node.startIndex,kind,part:'fail'},silent:true})
     const handler=kind==='try'&&field(node,'handler')
     if(handler&&!nodes(handler,'call_expression').length)empty('Khối catch không gọi hàm nào',handler)
     for(let link=node;kind==='promise'&&link?.type==='call_expression'&&chainMethod(link);link=chained(link)){
       const handlers=field(link,'arguments').namedChildren.filter(arg=>arg.type!=='comment')
       const fail=chainMethod(link)==='catch'?handlers[0]:chainMethod(link)==='then'?handlers[1]:null
       if(fail&&/function/.test(fail.type)&&!nodes(fail,'call_expression').length)empty('Hàm xử lý lỗi không gọi hàm nào',fail)
     }
   }
 }
 function callScope(call,view){
   for(let node=call.parent;node&&node.id!==view.id;node=node.parent){
     if(node.type==='jsx_attribute')return {node,label:node.namedChildren[0]?.text||'Thuộc tính JSX',caption:controlText(node)}
     if(node.type==='arrow_function'||node.type==='function_expression'||node.type==='function_declaration'){
       const parent=node.parent
       if(parent.type==='arguments'){
         // Promise callbacks stay with the request they answer.
         if(chainMethod(parent.parent))continue
         const callee=field(parent.parent,'function')?.text
         if(callee)return {node,label:'Callback của '+callee}
       }
       const label=name(node)||name(parent)
       if(label)return {node,label:label+'()'}
     }
   }
   return {node:view,label:'Thân thành phần'}
 }
 function attachSourceGroups(flow,root,entry=exportedFunction(root,'default')){
   const queue=[{target:flow.file,targetRoot:root,definition:entry||root,component:name(entry)||path.posix.basename(flow.file)}]
   const visited=new Set()
   const grouped=[]
   while(queue.length){
     const {target,targetRoot,definition,component}=queue.shift()
     const id=target+':'+definition.startIndex
     if(visited.has(id))continue
     visited.add(id)
     const owner=target+':'+line(definition),heading=headingText(definition)
     const imports=relativeImports(target,targetRoot,flow.edges)
     const local=new Map()
     for(const fn of [...targetRoot.namedChildren,...definition.namedChildren.flatMap(node=>node.namedChildren)]){
       if(fn.type==='function_declaration'&&name(fn)){
         const id=name(fn)
         local.set(id,local.has(id)?null:fn)
       }
     }
     const children=renderedComponents(target,targetRoot,flow.edges,definition)
     const groups=new Map()
     function add(scope,row){
       if(!groups.has(scope.node.startIndex))groups.set(scope.node.startIndex,{component,label:scope.label,caption:scope.caption,file:target,owner,heading,rows:[]})
       groups.get(scope.node.startIndex).rows.push(row)
     }
     const placed=new Map()
     const callSites=nodes(definition,'call_expression').flatMap(call=>{
       if(!chainMethod(call))return [call]
       // .then(setItems) names its callback instead of calling it.
       const named=(field(call,'arguments')?.namedChildren||[]).filter(arg=>arg.type==='identifier'&&arg.text!=='undefined'||arg.type==='member_expression')
       return chained(call)?.type==='call_expression'?named:[call,...named]
     }).sort((a,b)=>a.startIndex-b.startIndex)
     for(const call of callSites){
       const evidence=call.type==='call_expression'?callRef(target,call):{...ref(target,call),callee:call.text,args:[]}
       if(!evidence)continue
       const row={label:evidence.callee,ref:{...evidence,calls:[evidence]}}
       const [symbol,method,...suffix]=evidence.callee.split('.')
       const reference=suffix.length?null:imports.get(symbol)
       const declaration=reference&&importedDeclaration(reference,method)
       const localTarget=!method&&local.get(symbol)
       if(localTarget&&localTarget.id!==definition.id){
         row.target=ref(target,localTarget)
         if(!nodes(definition,'function_declaration').some(node=>node.id===localTarget.id))
           queue.push({target,targetRoot,definition:localTarget,component})
       }
       const callee=declaration?.node
       if(callee){
         const service=declaration.root
         row.target=ref(declaration.file,callee)
         if(!method&&/^use[A-Z]/.test(symbol))
           queue.push({target:declaration.file,targetRoot:service,definition:callee,component:symbol})
         const http=nodes(callee,'call_expression').map(candidate=>{
           const fn=field(candidate,'function')
           const member=fn?.type==='await_expression'?fn.namedChildren[0]:fn
           return {candidate,receiver:field(member,'object')?.text,method:field(member,'property')?.text}
         }).filter(({receiver,method})=>/^(get|put|post|delete|patch)$/.test(method)&&
           /^(api|authenticatedApi|axios|apiClient|\(options\??\.client\s*\?\?\s*client\))$/.test(receiver))
         if(http.length===1){
           const {candidate,method}=http[0]
           const arg=field(candidate,'arguments')?.namedChildren[0]
           const url=arg?.type==='object'?field(arg.namedChildren.find(node=>node.type==='pair'&&field(node,'key')?.text==='url'),'value'):arg
           const endpoint=(literalEndpoint(url,service)??endpointPattern(url,service))?.split('?')[0]
           if(endpoint?.startsWith('/'))row.http={...inspect(declaration.file,candidate),endpoint,verb:method.toUpperCase(),api:true}
         }
       }
       const scope=callScope(call,definition)
       placed.set(row,{...callFlow(call,scope.node),call})
       add(scope,row)
     }
     for(const group of groups.values())markFlows(target,group.rows,placed)
     for(const child of children){
       add(callScope(child.tag,definition),{label:(child.reexport?'Xuất lại ':'Render ')+child.component,ref:ref(target,child.tag),
         target:ref(child.target,child.definition||child.targetRoot)})
       if(child.definition)queue.push(child)
     }
     const linkAliases=new Set(nodes(targetRoot,'import_statement').filter(node=>field(node,'source')?.text.slice(1,-1)==='next/link')
       .flatMap(node=>node.namedChildren.filter(child=>child.type==='import_clause')
         .flatMap(clause=>clause.namedChildren.filter(child=>child.type==='identifier').map(id=>id.text))))
     const tags=[...nodes(definition,'jsx_opening_element'),...nodes(definition,'jsx_self_closing_element')]
     for(const tag of tags){
       if(name(tag)!=='a'&&!linkAliases.has(name(tag)))continue
       const href=propsAt(target,tag).find(prop=>prop.parameter==='href')
       if(href&&/^['"]\/(?!\/)/.test(href.value))add(callScope(tag,definition),
         {label:'Điều hướng '+href.value.slice(1,-1),ref:href})
     }
     if(!groups.size&&tags.length)add({node:definition,label:'Khai báo giao diện'},
       {label:'Render '+name(tags[0]),ref:ref(target,tags[0])})
     grouped.push(...groups.values())
   }
   flow.sourceGroups=grouped
 }
 function importedDeclaration({target,exported},method,seen=new Set()){
   if(seen.has(target)||seen.size>=8)return
   seen.add(target)
   const root=parse(null,target)
   if(!root)return
   if(method){
     const classes=root.namedChildren.filter(node=>node.type==='export_statement')
       .flatMap(node=>node.namedChildren).filter(node=>node.type==='class_declaration'&&name(node)===exported)
     const allMethods=classes.length===1?field(classes[0],'body').namedChildren:[]
     const matches=allMethods.filter(node=>node.type==='method_definition'&&name(node)===method&&node.children.some(child=>child.type==='static'))
     if(matches.length===1)return {file:target,root,node:matches[0]}
     // Services are often written as one exported object of functions.
     const objects=root.namedChildren.filter(node=>node.type==='export_statement').flatMap(node=>nodes(node,'variable_declarator'))
       .filter(node=>name(node)===exported&&node.parent.parent.type==='export_statement').map(node=>field(node,'value')).filter(value=>value?.type==='object')
     const members=objects.length===1?objects[0].namedChildren.flatMap(node=>
       node.type==='method_definition'&&name(node)===method?[node]:
       node.type==='pair'&&field(node,'key')?.text===method&&/function/.test(field(node,'value')?.type)?[field(node,'value')]:[]):[]
     if(members.length===1)return {file:target,root,node:members[0]}
   }else{
     const node=exportedFunction(root,exported)
     if(node)return {file:target,root,node}
   }
   const reexports=[]
   for(const statement of root.namedChildren.filter(node=>node.type==='export_statement')){
     const file=linkedModule(target,field(statement,'source')?.text.slice(1,-1))
     if(!file)continue
     for(const spec of nodes(statement,'export_specifier'))
       if((field(spec,'alias')?.text||name(spec))===exported)reexports.push({target:file,exported:name(spec)})
   }
   if(reexports.length===1)return importedDeclaration(reexports[0],method,seen)
 }
 function importedPromiseFlows(file,root){
   const flows=[]
   let edges
   for(const call of nodes(root,'call_expression')){
     const then=field(call,'function')
     if(field(then,'property')?.text!=='then')continue
     const request=field(then,'object')
     const fn=field(request,'function')?.text
     if(!fn)continue
     const imp=nodes(root,'import_statement').find(node=>nodes(node,'import_specifier').some(spec=>!field(spec,'alias')&&name(spec)===fn))
     if(!imp)continue
     edges??=links(file,file)
     const service=edges.find(link=>link.parent===file&&imp&&link.line===line(imp))?.target
     if(!service)continue
     const api=parse(null,service)
     const fun=nodes(api,'function_declaration').find(node=>name(node)===fn&&node.parent.type==='export_statement')
     const http=nodes(fun,'call_expression').find(node=>/\.(get|put|post|delete|patch)$/.test(field(node,'function')?.text))
     const endpoint=literalEndpoint(field(http,'arguments')?.namedChildren[0],api)
     const catchMember=call.parent
     const catchCall=catchMember.parent
     const rejection=field(call,'arguments')?.namedChildren[1]
     const fail=rejection||(field(catchMember,'property')?.text==='catch'&&field(catchCall,'arguments')?.namedChildren[0])
     const ok=field(call,'arguments')?.namedChildren[0]
     if(!endpoint?.startsWith('/')||!ok||!fail)continue
     const rev=lastCommit(file)
     const parts=componentBranches(file,root,edges)
     flows.push({file,fn,verb:field(http,'function').text.split('.').pop().toUpperCase(),
       endpoint,api:inspect(service,http),signature:ref(service,fun),
       request:inspect(file,request),start:inspect(file,rejection?call:catchCall),ok:inspect(file,ok),
       fail:inspect(file,fail),promiseCatch:true,promiseError:rejection?'then-rejection':'chain-catch',parts,edges,hashes,mocks:[],rev,
       changed:!rev||(isDirty(file)||isDirty(service))})
   }
   return flows
 }
 const results=[],labels=new Map(),navigationPages=[]
 for(const file of [...files].sort((a,b)=>Number(/Page\./.test(b))-Number(/Page\./.test(a)))){
   try{
    const root=parse(null,file)
    if(!root)continue
    navigationLabels(root,labels)
    const next=nextRoute(file)
    if(next&&/(?:^|\/)route\.[jt]s$/.test(file)){
      const methods=root.namedChildren.filter(node=>node.type==='export_statement')
        .flatMap(node=>node.namedChildren.filter(child=>child.type==='function_declaration').map(name))
        .filter(method=>/^(GET|HEAD|POST|PUT|DELETE|PATCH|OPTIONS)$/.test(method))
      if(methods.length){
        const edges=links(file,file)
        const rev=lastCommit(file)
        const changed=!rev||isDirty(file)
        for(const verb of new Set(methods)){
          const handler=exportedFunction(root,verb)
          if(!handler)continue
          const start=ref(file,handler)
          const flow={file,fn:verb,verb,endpoint:next,title:verb+' '+next,
            parts:[],edges,hashes,rev,mocks:[],start,changed}
          attachSourceGroups(flow,root,handler)
          if(!flow.sourceGroups.length)flow.sourceGroups=[{component:verb,file,label:'Khai báo handler',
            rows:[{label:verb,ref:start}]}]
          results.push(flow)
        }
      }
      continue
    }
    const tanStack=tanStackRoute(root)
    if(tanStack)navigationPages.push({file,root,edges:links(file,file),...tanStack})
    const first=results.length
    for(const awaited of nodes(root,'await_expression')){
      const call=awaited.namedChildren[0]
      const method=/^(?:window\.)?pywebview\.api\.([a-zA-Z][\w]*)$/.exec(field(call,'function')?.text||'')?.[1]
      if(!method||call.type!=='call_expression')continue
      results.push({file,fn:method,bridge:'pywebview',start:ref(file,awaited),request:inspect(file,call),
        endpoint:'Dòng '+line(call)+':'+(call.startPosition.column+1),
        parts:[],edges:[],mocks:[],hashes,changed:true,rev:''})
    }
    if(!/\.[jt]sx$/.test(file))continue
    for(const tr of nodes(root,'try_statement')){
     const block=field(tr,'body'),handler=field(tr,'handler')
     const awaits=nodes(block,'await_expression')
     if(!handler||awaits.length!==1)continue
     const call=awaits[0].namedChildren[0],fn=field(call,'function')?.text
     if(!fn||!/^\w+\.\w+$/.test(fn))continue
     const [obj,method]=fn.split('.')
     const imp=nodes(root,'import_statement').find(n=>nodes(n,'import_specifier').some(v=>v.text===obj))
     const from=field(imp,'source')?.text.slice(1,-1)
     if(!from?.startsWith('.'))continue
     const base=path.posix.join(path.posix.dirname(file),from)
     if(base.startsWith('../'))continue
     let api,service
     for(const ext of ['.ts','.js','.tsx','.jsx']){
       service=base+ext
       try{api=parse(null,service);if(api)break}catch{}
     }
     const owner=nodes(api,'variable_declarator').find(n=>name(n)===obj)
     const fun=nodes(owner,'method_definition').find(n=>name(n)===method)
     const http=nodes(fun,'call_expression').find(n=>/\.(get|put|post|delete|patch)$/.test(field(n,'function')?.text))
     const url=field(http,'arguments')?.namedChildren[0]
     if(url?.type!=='string'||!url.text.slice(1,-1).startsWith('/'))continue
     const verb=field(http,'function').text.split('.').pop().toUpperCase()
     const endpoint=url.text.slice(1,-1).split('?')[0]
     const variable=name(awaits[0].parent)
     const setter=nodes(block,'call_expression').find(n=>variable&&field(n,'arguments')?.text==='('+variable+')'&&/^set[A-Z]/.test(field(n,'function')?.text))
     const state=nodes(root,'variable_declarator').find(n=>setter&&field(n,'name')?.type==='array_pattern'&&field(n,'name').namedChildren[1]?.text===field(setter,'function').text)
     const key=field(state,'name')?.namedChildren[0]?.text
     const display=nodes(root,'ternary_expression').find(n=>key&&field(n,'condition')?.text===key&&n.parent.type==='variable_declarator')
     const output=nodes(root,'jsx_attribute').find(n=>display&&name(display.parent)&&nodes(n,'identifier').some(v=>v.text===name(display.parent)))
     const alt=field(display,'alternative')
     const fallback=alt?.type==='string'?alt.text.slice(1,-1):null
     const errorSetter=nodes(handler,'call_expression').find(n=>field(n,'arguments')?.text==='(true)'&&/^set[A-Z]/.test(field(n,'function')?.text))
     const stateFor=setter=>nodes(root,'variable_declarator').find(n=>setter&&field(n,'name')?.type==='array_pattern'&&field(n,'name').namedChildren[1]?.text===setter)
     const flag=field(stateFor(field(errorSetter,'function')?.text),'name')?.namedChildren[0]?.text
     const errorView=nodes(root,'ternary_expression').find(n=>flag&&field(n,'condition')?.text===flag&&nodes(field(n,'consequence'),'jsx_element').length)
     const button=nodes(field(errorView,'consequence'),'jsx_element').find(n=>n.text.startsWith('<button')&&/Thử lại/i.test(n.text))
     const click=nodes(button,'jsx_attribute').find(n=>n.namedChildren[0]?.text==='onClick')
     const retryFn=nodes(root,'function_declaration').find(n=>click&&name(n)===nodes(click,'identifier')[0]?.text)
     const timeout=nodes(field(http,'arguments'),'pair').find(n=>field(n,'key')?.text==='timeout'&&field(n,'value')?.type==='number')
     const timeoutMs=Number(field(timeout,'value')?.text.replaceAll('_',''))||null
     const logs=field(handler,'body').namedChildren.filter(n=>n.type!=='comment')
     const onlyLog=logs.length===1&&/^console\.(error|warn|log)\(/.test(logs[0].text)
     const rev=lastCommit(file)
     const changed=!rev||!head.has(service)||(isDirty(file)||isDirty(service))
     let before=null
     try{
       const old=rev&&parse(changed?'HEAD':rev+'^',file)
       const prior=nodes(old,'jsx_attribute').find(n=>output&&n.namedChildren[0]?.text===output.namedChildren[0]?.text&&field(n.parent,'name')?.text===field(output.parent,'name')?.text)
       if(prior&&prior.text!==output.text)before=ref(file,prior)
     }catch{}
     const loader=nodes(root,'function_declaration').reverse().find(n=>n.startIndex<tr.startIndex&&n.endIndex>=tr.endIndex)
     const effect=nodes(root,'call_expression').find(n=>field(n,'function')?.text==='useEffect'&&loader&&nodes(n,'call_expression').some(c=>field(c,'function')?.text===name(loader)))
     const deps=nodes(field(effect,'arguments'),'array').at(-1)
     const retry=nodes(retryFn,'call_expression').some(n=>{
       const state=stateFor(field(n,'function')?.text)
       const id=field(state,'name')?.namedChildren[0]?.text
       return id&&nodes(deps,'identifier').some(v=>v.text===id)
     })
     let priorError=null
     if(changed&&retry&&rev){
       try{
         const old=parse('HEAD',file)
         const prev=nodes(old,'try_statement').find(n=>nodes(field(n,'body'),'call_expression').some(c=>field(c,'function')?.text===fn))
         const catchNode=field(prev,'handler')
         if(catchNode&&field(catchNode,'body').namedChildren.length===1&&/^console\.error\(/.test(field(catchNode,'body').namedChildren[0].text))priorError=ref(file,catchNode)
       }catch{}
     }
     const profile=endpoint==='/me'&&verb==='GET'&&display?.text.includes('full_name')&&output
     const mocks=[...new Set(nodes(root,'jsx_attribute').flatMap(n=>nodes(n,'identifier').map(id=>id.text).filter(t=>/^mock[A-Z]/.test(t))))]
     const edges=links(file,service)
     const mockParts=pageBranches(file,root,edges).map(part=>({...part,mock:true}))
     const parts=mockParts.length?mockParts:componentBranches(file,root,edges)
     results.push({parts,file,rev,fn,verb,endpoint,mocks,before,timeoutMs,priorError,retry:retry?inspect(file,retryFn):null,retryButton:retry?ref(file,button):null,profile:!!profile,onlyLog,fallback,
       start:inspect(file,effect||loader||tr),request:inspect(file,call),api:inspect(service,http),signature:{...ref(service,fun),code:fun.text.split('\n')[0]},
       ok:inspect(file,setter||block),fail:inspect(file,handler),errorScope:inspect(file,tr),display:display&&inspect(file,display),output:output&&ref(file,output),
       mounted:!!effect,changed,edges,hashes})
    }
    if(/(?:^|\/)page\.[jt]sx$|Page\.[jt]sx$/i.test(file)){
      results.push(...importedPromiseFlows(file,root))
      if(results.length===first){
        const edges=links(file,file)
        if(next){
          navigationPages.push({file,root,edges,route:next})
          continue
        }
        const parts=componentBranches(file,root,edges)
        if(parts.length){
          const rev=lastCommit(file)
          const flow={file,parts,edges,hashes,rev,mocks:[],start:ref(file,root),
            changed:!rev||isDirty(file)}
          attachSourceGroups(flow,root)
          results.push(flow)
        }
      }
    }
   }catch{}
 }
 for(const {file,root,edges,route,definition} of navigationPages){
   const labelsForRoute=labels.get(route)
   const entry=definition||exportedFunction(root,'default')||root
   const parts=navigationParts(file,root,edges,entry)
   const rev=lastCommit(file)
   const title=labelsForRoute?.size===1?[...labelsForRoute][0]+' · '+route:route
   const direct=parts.length===1?results.filter(flow=>flow.file===parts[0].target&&flow.promiseCatch):[]
   if(direct.length===1&&!direct[0].route){
     Object.assign(direct[0],{route,title})
     const outline={file,edges}
     attachSourceGroups(outline,root,entry)
     direct[0].sourceGroups=outline.sourceGroups
     continue
   }
   const flow={file,parts,edges,hashes,rev,mocks:[],start:ref(file,entry),route,
     title,changed:!rev||isDirty(file)}
   attachSourceGroups(flow,root,entry)
   results.push(flow)
 }
 return results
}
main().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1})
