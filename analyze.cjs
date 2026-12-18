const Parser=require('web-tree-sitter')
const fs=require('node:fs')
const path=require('node:path')
const grammars={js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',ts:'typescript',tsx:'tsx',java:'java',go:'go',rs:'rust',cs:'c_sharp',php:'php',c:'c',h:'c',cpp:'cpp',cc:'cpp',cxx:'cpp',hpp:'cpp'}
const functions=new Set(['function_declaration','method_definition','method_declaration','arrow_function','function_expression','function','generator_function_declaration','constructor_declaration','function_item','function_definition'])
const callTypes=new Set(['call_expression','method_invocation','invocation_expression','function_call_expression'])
const labels={if_statement:'Kiểm tra điều kiện',for_statement:'Lặp qua dữ liệu',for_in_statement:'Lặp qua dữ liệu',while_statement:'Lặp khi điều kiện còn đúng',switch_statement:'Chọn nhánh xử lý',throw_statement:'Báo lỗi',await_expression:'Chờ kết quả bất đồng bộ',try_statement:'Xử lý trường hợp có lỗi'}
const field=(n,k)=>n?.childForFieldName(k)
function* walk(node,stop=false){
 const stack=[node]
 while(stack.length){
   const n=stack.pop()
   if(stop&&functions.has(n.type))continue
   yield n
   stack.push(...[...n.namedChildren].reverse())
 }
}
const cleanType=n=>n?.text.replace(/^:\s*/,'').replace(/\s+/g,' ').slice(0,180)||''
function argumentsOf(node,language){
 if(!node)return []
 const result=[]
 const list=node.type==='identifier'?[node]:node.namedChildren
 for(const p of list){
   if(p.type==='comment')continue
   const spread=p.type==='spread_parameter'
   const annotation=field(p,'type')||(spread?p.namedChildren.at(-2):null)
   const value=field(p,'value')||field(p,'right')
   const pattern=field(p,'pattern')||field(p,'left')||field(p,'name')||field(p,'declarator')||(spread?field(p.namedChildren.at(-1),'name'):p)
   const rest=spread||pattern.type==='rest_pattern'||p.type==='variadic_parameter_declaration'
   const kind=rest?'nhiều đối số':p.type==='optional_parameter'?'tùy chọn':''
   let names=language==='go'?p.namedChildren.filter(x=>x.type==='identifier').map(x=>x.text):[pattern.text.replace(/^\.\.\./,'')]
   if(!names.length)names=['#'+(result.length+1)]
   if(['object_pattern','array_pattern'].includes(pattern.type)){
     const keys=[...walk(pattern)].filter(x=>['shorthand_property_identifier_pattern','identifier'].includes(x.type)&&x.parent.type!=='call_expression'&&field(x.parent,'right')?.id!==x.id).map(x=>x.text)
     names=[pattern.text[0]+keys.join(', ')+pattern.text.at(-1)]
   }
   const def=!value?'':/^(?:-?[\d.]+|true|false|null|undefined|''|"")$/.test(value.text)?value.text:'ẩn giá trị'
   for(const name of names)result.push({name,type:cleanType(annotation),default:def,kind})
 }
 return result
}
function targetOf(node){
 let fn=field(node,'function')||field(node,'name')
 while(fn&&['await_expression','parenthesized_expression'].includes(fn.type))fn=fn.namedChildren[0]
 return fn
}
function argumentLabel(node,depth=0){
 if(node.type==='object'&&depth<2){
   return '{'+node.namedChildren.map(v=>{
     if(v.type==='shorthand_property_identifier')return v.text
     const key=field(v,'key'),value=field(v,'value')
     if(!key||!value||!/^[\w$]+$/.test(key.text))return '…'
     return key.text+': '+argumentLabel(value,depth+1)
   }).join(', ')+'}'
 }
 return /^[\w$.]+$/.test(node.text)?node.text:'…'
}
function resultOf(node){
 if(!node)return ''
 if(['await_expression','parenthesized_expression'].includes(node.type))return resultOf(node.namedChildren[0])
 if(callTypes.has(node.type)){
   const name=targetOf(node)
   const obj=field(node,'object')
   const ref=(obj?obj.text+'.':'')+name?.text
   if(/^[\w$.]+$/.test(ref))return 'Kết quả của '+ref+'()'
 }
 if(['identifier','member_expression','selector_expression'].includes(node.type)&&/^[\w$.]+$/.test(node.text))return 'Giá trị '+node.text
 return ({object:'Đối tượng',array:'Mảng',string:'Chuỗi',number:'Số',true:'true',false:'false',null:'null',jsx_element:'Giao diện JSX',jsx_self_closing_element:'Giao diện JSX'})[node.type]||''
}
function analyze(root,language){
 const out=[]
 for(const n of walk(root)){
   if(!functions.has(n.type))continue
   const body=field(n,'body')
   let declarator=field(n,'declarator')
   while(declarator&&declarator.type!=='function_declarator')declarator=field(declarator,'declarator')
   const name=field(n,'name')||field(declarator,'declarator')||(['variable_declarator','public_field_definition','field_definition'].includes(n.parent.type)&&field(n.parent,'name'))
   if(!name||!body||!/^[$\p{L}_][$\p{L}\d_]*$/u.test(name.text))continue
   let owner=''
   for(let a=n.parent;a;a=a.parent){
     if(['class_declaration','interface_declaration','struct_declaration','class_specifier','struct_specifier','namespace_definition','impl_item','class'].includes(a.type)||functions.has(a.type)){
       owner=(field(a,'name')||field(a,'type'))?.text||'';break
     }
   }
   const receiver=field(n,'receiver')
   if(receiver)owner=[...walk(receiver)].find(t=>t.type==='type_identifier')?.text||''
   const parameters=field(n,'parameters')||field(n,'parameter')||field(declarator,'parameters')
   const inputs=argumentsOf(parameters,language)
   const params=inputs.map(p=>[p.name,p.type,p.kind||'Đầu vào',p.default])
   const output=cleanType(field(n,'return_type')||field(n,'result')||field(n,'type'))
   const direct=[],returns=new Set()
   if(n.type==='arrow_function'&&body.type!=='statement_block')returns.add(resultOf(body))
   const steps=[],calls=[],outputs=[],refs=[]
   for(const item of walk(body,true)){
     const line=item.startPosition.row+1
     if(item.type==='return_statement')returns.add(resultOf(item.namedChildren[0]))
     if(Object.hasOwn(labels,item.type))steps.push([line,labels[item.type],'',''])
     if(item.type==='return_statement')outputs.push([line,'Trả kết quả cho nơi gọi'])
     if(callTypes.has(item.type)){
       const fn=targetOf(item)
       if(!fn)continue
       const obj=field(item,'object')
       const ref=(obj?obj.text+'.':'')+fn.text
       if(!/^[\w$.]+$/.test(ref))continue
       calls.push([line,ref])
       const args=(field(item,'arguments')?.namedChildren||[]).filter(v=>v.type!=='comment').map(v=>argumentLabel(v))
       direct.push({name:ref,args})
       if(!ref.includes('.')||ref.startsWith('this.'))refs.push([ref.replace(/^this\./,''),line,ref.startsWith('this.')])
     }
   }
   if(n.type==='arrow_function'&&body.type!=='statement_block')outputs.push([body.startPosition.row+1,'Trả giá trị của biểu thức'])
   const summary=name.text+' nhận '+params.length+' tham số. '+(calls.length?'Có lời gọi tới '+calls.slice(0,3).map(c=>c[1]+'()').join(', ')+'.':'Không thấy lời gọi trực tiếp trong phần mã đã đọc.')
   const contract={name:name.text,params:inputs,output,calls:direct,returns:[...returns].filter(Boolean)}
   out.push({contract,name:name.text,owner,start:n.startPosition.row+1,end:n.endPosition.row+1,refs,summary,params,steps,outputs,calls,language})
 }
 return out
}
const arity=call=>field(call,'arguments').namedChildren.filter(n=>n.type!=='comment').length
function javaModel(root) {
 const packageName=root.namedChildren.find(n=>n.type==='package_declaration')?.namedChildren[0]?.text||''
 const imports=root.namedChildren.filter(n=>n.type==='import_declaration')
   .map(n=>/^import\s+([\w.]+);$/.exec(n.text)?.[1]).filter(Boolean)
 const classes=[]
 for(const node of root.namedChildren.filter(n=>['class_declaration','enum_declaration'].includes(n.type))){
   const name=field(node,'name').text
   const members=field(node,'body').namedChildren.flatMap(n=>n.type==='enum_body_declarations'?n.namedChildren:[n])
   const fields={}
   for(const member of members.filter(n=>n.type==='field_declaration')){
     const type=field(member,'type')?.text
     for(const decl of member.namedChildren.filter(n=>n.type==='variable_declarator')){
       fields[field(decl,'name').text]=type
     }
   }
   const methods=[]
   for(const method of members.filter(n=>n.type==='method_declaration')){
     const body=field(method,'body')
     if(!body)continue
     const parameters=field(method,'parameters').namedChildren
     const shadowed=new Set(parameters.map(n=>field(n,'name')?.text))
     for(const local of walk(body,true)){
       if(['variable_declarator','formal_parameter','catch_formal_parameter'].includes(local.type))
         shadowed.add(field(local,'name')?.text)
       if(local.type==='lambda_expression'){
         const params=field(local,'parameters')
         for(const node of params?walk(params):[])if(node.type==='identifier')shadowed.add(node.text)
       }
     }
     const calls=[],issues=[]
     const paramTypes=new Map(parameters.map(p=>[field(p,'name')?.text,field(p,'type')?.text]))
     function argType(arg){
       if(arg.type==='string_literal')return 'String'
       if(arg.type==='identifier')return paramTypes.get(arg.text)||''
       if(arg.type==='field_access'&&/^[A-Z]\w*\.[A-Z_0-9]+$/.test(arg.text))return {constant:arg.text}
       if(arg.type==='method_invocation'&&!arity(arg)){
         const type=paramTypes.get(field(arg,'object')?.text)
         if(type)return {type,getter:field(arg,'name').text}
       }
       return ''
     }
     for(const call of walk(body,true)){
       if(['throw_statement','catch_clause'].includes(call.type)){
         let nested=false
         for(let p=call.parent;p&&p.id!==body.id;p=p.parent)
           if(['lambda_expression','class_body','method_declaration'].includes(p.type))nested=true
         const caught=call.namedChildren.find(n=>n.type==='catch_formal_parameter')
         const type=caught?.namedChildren.find(n=>n.type==='catch_type')?.text||field(call.namedChildren[0],'type')?.text
         if(type&&!nested)issues.push({kind:caught?'catch':'throw',type,line:call.startPosition.row+1,code:call.text.split('\n')[0].slice(0,240)})
       }
       if(call.type!=='method_invocation')continue
       // Follow Navigator.getInstance().goToLogin(): the earlier calls say which class answers.
       const chain=[]
       let origin=field(call,'object')
       while(origin?.type==='method_invocation'){
         chain.unshift({name:field(origin,'name').text,arity:arity(origin),end:origin.endIndex})
         origin=field(origin,'object')
       }
       const obj=origin?.text||''
       if(obj&&!/^(?:this\.)?\w+$/.test(obj))continue
       const receiver=obj.replace(/^this\./,'')
       if(obj&&!obj.startsWith('this.')&&obj!=='this'&&shadowed.has(receiver))continue
       if(receiver!=='this'&&receiver&& !Object.hasOwn(fields,receiver)&&!/^[A-Z]/.test(receiver)&&!imports.some(i=>i.endsWith('.'+receiver)))continue
       let context='',inCallback=false
       for(let parent=call.parent;parent&&parent.id!==body.id;parent=parent.parent){
         if(parent.type==='lambda_expression'){
           const invocation=parent.parent?.parent
           const callback=invocation?.type==='method_invocation'&&field(invocation,'name')?.text
           // An outer thenAccept still decides when a callback nested inside it runs.
           const outcome=['thenAccept','thenRun','thenApply','thenCompose'].includes(callback)?'Nếu tác vụ bất đồng bộ thành công':
             callback==='exceptionally'?'Nếu tác vụ bất đồng bộ báo lỗi':''
           if(outcome){context=outcome;break}
           context='Trong hàm gọi lại'
           inCallback=true
         }
         if(!inCallback&&parent.type==='if_statement'){
           const condition=field(parent,'condition')
           if(condition&&call.startIndex>=condition.startIndex&&call.endIndex<=condition.endIndex)continue
           const yes=field(parent,'consequence')
           context=condition&&yes&&call.startIndex>=yes.startIndex&&call.endIndex<=yes.endIndex&&condition.text.length<=60
             ?'Nếu '+condition.text:'Nếu đi tới dòng gọi'
         }else if(!inCallback&&parent.type==='catch_clause'){
           context='Trong khối catch'
           break
         }else if(!inCallback&&['switch_expression','for_statement','while_statement'].includes(parent.type))
           context='Nếu đi tới dòng gọi'
       }
       calls.push({name:field(call,'name').text,receiver:obj,
         type:fields[receiver]||'',arity:arity(call),chain,context,
         argTypes:field(call,'arguments').namedChildren.map(argType),
         // A call runs before the callbacks handed to it, but after its ordinary arguments.
         at:field(call,'arguments').namedChildren.some(n=>n.type==='lambda_expression')?field(call,'arguments').startIndex:call.endIndex,
         line:call.startPosition.row+1,end:call.endIndex,code:call.text.slice(0,240)})
     }
     methods.push({name:field(method,'name').text,line:method.startPosition.row+1,issues,
       code:method.text.split('\n').slice(0,8).join('\n').slice(0,500),
       params:parameters.map(n=>field(n,'type')?.text||''),returns:field(method,'type')?.text||'',calls:calls.sort((a,b)=>a.at-b.at)})
   }
   classes.push({name,packageName,imports,methods,constants:members.filter(m=>m.type==='enum_constant').map(m=>field(m,'name').text)})
 }
 return classes
}

// The bundled grammar rejects literal ampersands in JSX and sometimes reads
// an "in_" property after a line break as the "in" operator. Retry only
// these error nodes. Keep offsets and serve the original text to node.text.
function parseSource(parser,source){
 const tree=parser.parse(source)
 if(!tree?.rootNode.hasError())return tree
 const positions=[]
 const pending=[tree.rootNode]
 while(pending.length){
  const error=pending.pop()
  if(error.type!=='ERROR'){
   for(const child of error.namedChildren)if(child.hasError())pending.push(child)
   continue
  }
  const parent=error.parent
  if((parent?.type==='jsx_element'||parent?.type==='string'&&parent.parent?.type==='jsx_attribute')&&/^&\s/.test(error.text)){
   positions.push(error.startIndex)
  }else if(parent?.type==='property_signature'&&/^:\s*\w+[ \t]*\r?\n\s*in_\w+$/.test(error.text)&&/^\s*:/.test(source.slice(error.endIndex))){
   positions.push(error.startIndex+error.text.lastIndexOf('in_'))
  }
 }
 if(!positions.length)return tree
 const chars=source.split('')
 for(const pos of positions)chars[pos]='x'
 let input=chars.join('')
 const retry=parser.parse(i=>input.slice(i,i+8192))
 input=source
 tree.delete()
 return retry
}
module.exports={parseSource}

async function main(){
 await Parser.init()
 const parsers=new Map()
 const files=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''))
 for(const [file,source] of files){
  const lang=grammars[file.split('.').pop().toLowerCase()]
  if(!lang){console.log(JSON.stringify([file,null]));continue}
  let tree
  try{
   if(!parsers.has(lang)){
    const parser=new Parser()
    parser.setLanguage(await Parser.Language.load(path.join(__dirname,'node_modules/tree-sitter-wasms/out/tree-sitter-'+lang+'.wasm')))
    parsers.set(lang,parser)
   }
   tree=parseSource(parsers.get(lang),source)
   const result=tree.rootNode.hasError()?null:process.argv.includes("--review-model")?reviewModel(tree.rootNode):process.argv.includes("--java-model")?javaModel(tree.rootNode):analyze(tree.rootNode,lang)
   console.log(JSON.stringify([file,result]))
  }catch{console.log(JSON.stringify([file,null]))}
  finally{tree?.delete()}
 }
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
// Direct module bindings only. Never run project code to trace a saved turn.
// Trace the value consumed by an event handler, including data previously
// loaded into React state. A shared URL prefix is not a relationship.
function reviewActions(body,bindings){
 if(!body.text.includes('onClick'))return []
 const all=[...walk(body)], line=n=>n.startPosition.row+1
 const vars=new Map(), setters=new Map(), modes=new Map(), handlers=new Map()
 const callee=n=>field(n,'function')?.text.replace(/^await\s+/,'')
 const args=n=>field(n,'arguments')?.namedChildren||[]
 const unique=(map,k,v)=>map.set(k,map.has(k)?null:v)
 const imported=new Set(bindings.map(b=>b[0]))
 for(const n of all){
   if(['formal_parameters','catch_clause'].includes(n.type)){
     for(const id of walk(n))if(id.type==='identifier')imported.delete(id.text)
   }
   if(n.type==='function_declaration')unique(handlers,field(n,'name')?.text,n)
   if(n.type!=='variable_declarator')continue
   const key=field(n,'name'),v=field(n,'value')
   if(!v||!key)continue
   if(key.type==='identifier'){
     unique(vars,key.text,v)
     if(functions.has(v.type))unique(handlers,key.text,v)
   }
   if(key.type==='array_pattern'&&/^(React\.)?useState\b/.test(v.text)){
     const [state,set]=key.namedChildren
     if(!state||!set)continue
     unique(setters,set.text,state.text)
     const init=args(v)[0]?.text
     if(['true','false'].includes(init))modes.set(state.text,init==='true')
   }
 }
 const calls=all.filter(n=>n.type==='call_expression')
 for(const n of calls){
   const state=setters.get(callee(n)),value=args(n)[0]
   if(state&&value&&value.type!=='null')unique(vars,state,value)
 }
 function trace(n,flags,seen=new Set()){
   if(!n||seen.has(n.id)||seen.size>=25)return
   seen.add(n.id)
   if(n.type==='identifier'){
     const src=trace(vars.get(n.text),flags,seen)
     if(src&&[...setters.values()].includes(n.text))src.cached=true
     return src
   }
   if(['parenthesized_expression','await_expression','as_expression'].includes(n.type))return trace(n.namedChildren[0],flags,seen)
   if(n.type==='binary_expression'&&['??','||'].includes(n.children[1]?.text)&&
      ['[]','null'].includes(field(n,'right')?.text))return trace(field(n,'left'),flags,seen)
   if(n.type==='ternary_expression'){
     const k=field(n,'condition').text
     if(!modes.has(k))return
     const value=flags.get(k)??modes.get(k)
     flags.set(k,value)
     return trace(field(n,value?'consequence':'alternative'),flags,seen)
   }
   if(n.type!=='call_expression')return
   const f=field(n,'function')
   if(['filter','map','slice','sort'].includes(field(f,'property')?.text)){
     const src=trace(field(f,'object'),flags,seen)
     if(src&&field(f,'property').text==='filter'){
       const arg=args(n)[0]
       src.filters.push((vars.get(arg?.text)||arg)?.text.slice(0,400)||'')
       src.filterLine=line(n)
     }
     return src
   }
   const name=callee(n)
   if(imported.has(name)&&!vars.has(name)&&!handlers.has(name))return {name,line:line(n),filters:[]}
 }
 const result=[]
 for(const attr of all){
   if(attr.type!=='jsx_attribute'||attr.namedChildren[0]?.text!=='onClick')continue
   const tag=attr.parent,expr=attr.namedChildren[1]?.namedChildren[0]
   if(!expr)continue
   const names=expr.type==='identifier'?[expr.text]:[...walk(expr)].filter(c=>c.type==='call_expression').map(callee).filter(k=>handlers.has(k))
   if(names.length!==1)continue
   const handler=handlers.get(names[0])
   if(!handler)continue
   const label=tag.parent.namedChildren.flatMap(c=>c.type==='jsx_text'?[c.text.trim()]:
     c.type==='jsx_expression'?[...walk(c)].filter(x=>x.type==='string').map(x=>x.text.slice(1,-1)):[]).filter(Boolean).at(-1)
   if(!label||label.length>80||!field(handler,'body'))continue
   const steps=[...walk(field(handler,'body'),true)]
   const sinks=steps.filter(n=>n.type==='call_expression'&&
      ['expression_statement','return_statement'].includes((n.parent.type==='await_expression'?n.parent.parent:n.parent).type)&&
      args(n).length&&!setters.has(callee(n))&&
      !callee(n)?.includes('.')&&trace(args(n)[0],new Map()))
   if(sinks.length!==1)continue
   const sink=sinks[0],value=args(sink)[0]
   const flags=new Map(),initial=trace(value,flags)
   if(!initial||flags.size>1)continue
   const mode=[...flags.keys()][0]
   const alternate=mode&&trace(value,new Map([[mode,!modes.get(mode)]]))
   const checks=steps.filter(n=>n.type==='if_statement'&&n.startIndex<sink.startIndex&&/\breturn\b/.test(n.text))
   const gate=checks[0]&&field(checks[0],'condition')
   const conditions=gate?[...walk(gate)].filter(n=>n.type==='identifier').map(n=>vars.get(n.text)).filter(n=>n?.type==='ternary_expression'&&field(n,'condition').text===mode):[]
   const empty=checks.find(n=>field(n,'condition').text.includes('!'+value.text+'.length'))
   const message=empty&&[...walk(empty)].find(n=>n.type==='string')?.text.slice(1,-1)
   const dynamic=steps.find(n=>n.type==='variable_declarator'&&field(n,'name')?.namedChildren.some(c=>c.text===callee(sink))&&
     /^await import\(['"]/.test(field(n,'value')?.text))
   const module=dynamic&&field(dynamic,'value').text.match(/^await import\(['"]([^'"]+)['"]\)$/)?.[1]
   result.push({label,handler:names[0],line:line(handler),sink:callee(sink),sinkLine:line(sink),module,
     gate:gate?.text,gateLine:conditions.length?line(conditions[0]):gate?line(gate):line(handler),
     condition:conditions[0]?.text,message,initial,alternate,mode,defaultOn:modes.get(mode)})
 }
 return result
}

function reviewModel(root){
 const bindings=[],defs=[],constants=new Map(),clients=[]
 for(const top of root.namedChildren){
   const decl=top.type==='export_statement'?field(top,'declaration'):top
   if(decl?.type!=='lexical_declaration'||decl.firstChild.text!=='const')continue
   for(const item of decl.namedChildren){
     const value=field(item,'value'),name=field(item,'name')?.text
     if(value?.type==='string')constants.set(name,value.text.slice(1,-1))
     if(value?.type==='call_expression'){
       const base=/^(\w+)\.create$/.exec(field(value,'function')?.text)
       if(base)clients.push([name,base[1]])
     }
   }
 }
 function request(f,n,hidden){
   const method=/^(\w+)\.(get|post|put|patch|delete)$/.exec(f.text)
   if(!method&&f.text!=='fetch')return
   const client=method?.[1]||'fetch'
   if(hidden.has(client))return
   const [url,opts]=field(n,'arguments')?.namedChildren||[]
   if(!url)return
   let path
   if(url.type==='identifier'&&!hidden.has(url.text))path=constants.get(url.text)
   if(url.type==='string')path=url.text.slice(1,-1)
   if(url.type==='template_string'){
     path=url.text.slice(1,-1).replace(/\$\{([\w.]+)\}/g,(token,id,at)=>at?'{}':hidden.has(id)?token:constants.get(id)||token)
   }
   if(!path||!/^\/(?!\/)/.test(path)||path.includes('$')||path.includes('\\'))return
   let verb=method?.[2]||'get'
   if(!method&&opts){
     if(opts.type!=='object'||opts.namedChildren.some(x=>x.type!=='pair'))return
     const key=opts.namedChildren.find(x=>field(x,'key')?.text.replace(/['"]/g,'')==='method')
     if(key){
       const v=field(key,'value')
       if(v?.type!=='string')return
       verb=v.text.slice(1,-1)
     }
   }
   return {client,verb:verb.toUpperCase(),endpoint:path.split(/[?#]/)[0],line:n.startPosition.row+1}
 }
 for(const top of root.namedChildren){
   if(top.type==='import_statement'){
     const source=field(top,'source')?.text.slice(1,-1)
     if(!source||/^import\s+type\b/.test(top.text))continue
     const clause=top.namedChildren.find(n=>n.type==='import_clause')
     for(const child of clause?.namedChildren||[]){
       if(child.type==='identifier')bindings.push([child.text,source,'default'])
       if(child.type==='named_imports')for(const item of child.namedChildren){
         const name=field(item,'name')?.text
         if(name&&!/^type\s/.test(item.text))bindings.push([field(item,'alias')?.text||name,source,name])
       }
     }
   }
   const exported=top.type==='export_statement'
   const decl=exported?field(top,'declaration'):top
   if(!decl)continue
   const list=decl.type==='function_declaration'?[decl]:decl.namedChildren.filter(n=>n.type==='variable_declarator')
   for(const item of list){
     const fn=item===decl?decl:field(item,'value')
     const name=field(item,'name')?.text,body=field(fn,'body')
     if(!name||!body||!functions.has(fn.type))continue
     const calls=[],hidden=new Set(),notes=[],requests=[]
     const params=field(fn,'parameters')||field(fn,'parameter')
     if(params)for(const n of walk(params))if(n.type==='identifier')hidden.add(n.text)
     const stack=[body]
     while(stack.length){
       const n=stack.pop()
       if(functions.has(n.type)){
         if(field(n,'name'))hidden.add(field(n,'name').text)
         notes.push('Hàm lồng')
         continue
       }
       if(n.type==='variable_declarator'||n.type==='catch_clause'){
         const key=field(n,'name')||field(n,'parameter')
         if(key)for(const id of walk(key))hidden.add(id.text)
       }
       if(n.type==='call_expression'){
         const callee=field(n,'function')
         const f=callee?.type==='await_expression'?callee.namedChildren[0]:callee
         if(f&&/^(fetch|\w+\.(get|post|put|patch|delete))$/.test(f.text))requests.push([f,n,calls.length])
         if(f)calls.push([f.text.slice(0,100),n.startPosition.row+1,f.type==='identifier'])
       }
       if(n.type==='jsx_opening_element'||n.type==='jsx_self_closing_element'){
         const tag=field(n,'name')?.text
         if(tag&&/^[A-Z]/.test(tag))calls.push([tag,n.startPosition.row+1,true])
       }
       stack.push(...[...n.namedChildren].reverse())
     }
     const sourceNode=item===decl||list.length===1?top:item
     defs.push({name,source:sourceNode.text,sourceLine:sourceNode.startPosition.row+1,exported:exported?(/^export\s+default\b/.test(top.text)?'default':name):null,
       line:item.startPosition.row+1,hash:require('node:crypto').createHash('sha256').update(item.text).digest('hex'),
       calls:calls.map(([n,l,d])=>[n,l,d&&!hidden.has(n)]),nested:!!notes.length,
       actions:reviewActions(body,bindings),
       requests:requests.flatMap(([f,n,index])=>{
         const req=request(f,n,hidden)
         return req?[{...req,index}]:[]
       }),
       summary:body.text.replace(/\s+/g,' ').slice(0,240)})
   }
 }
 return {bindings,defs,clients}
}
