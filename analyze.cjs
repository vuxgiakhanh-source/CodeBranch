const Parser=require('web-tree-sitter')
const fs=require('node:fs')
const path=require('node:path')
const grammars={js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',ts:'typescript',tsx:'tsx',java:'java',go:'go'}
const functions=new Set(['function_declaration','method_definition','method_declaration','arrow_function','function_expression','function','generator_function_declaration','constructor_declaration'])
const labels={if_statement:'Kiểm tra điều kiện',for_statement:'Lặp qua dữ liệu',for_in_statement:'Lặp qua dữ liệu',while_statement:'Lặp khi điều kiện còn đúng',switch_statement:'Chọn nhánh xử lý',throw_statement:'Báo lỗi',await_expression:'Chờ kết quả bất đồng bộ',try_statement:'Xử lý trường hợp có lỗi'}
const field=(n,k)=>n.childForFieldName(k)
function* walk(node,stop=false){
 const stack=[node]
 while(stack.length){
   const n=stack.pop()
   if(stop&&functions.has(n.type))continue
   yield n
   stack.push(...n.namedChildren.reverse())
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
   const pattern=field(p,'pattern')||field(p,'left')||field(p,'name')||(spread?field(p.namedChildren.at(-1),'name'):p)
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
 if(node.type==='call_expression'||node.type==='method_invocation'){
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
   const name=field(n,'name')||(['variable_declarator','public_field_definition','field_definition'].includes(n.parent.type)&&field(n.parent,'name'))
   if(!name||!body||!/^[$\p{L}_][$\p{L}\d_]*$/u.test(name.text))continue
   let owner=''
   for(let a=n.parent;a;a=a.parent){
     if(['class_declaration','interface_declaration','class'].includes(a.type)||functions.has(a.type)){
       owner=field(a,'name')?.text||'';break
     }
   }
   const receiver=field(n,'receiver')
   if(receiver)owner=[...walk(receiver)].find(t=>t.type==='type_identifier')?.text||''
   const parameters=field(n,'parameters')||field(n,'parameter')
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
     if(['call_expression','method_invocation'].includes(item.type)){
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
async function main(){
 await Parser.init()
 const parsers=new Map()
 const files=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''))
 for(const [file,source] of files){
  const lang=grammars[file.split('.').pop().toLowerCase()]
  if(!parsers.has(lang)){
   const parser=new Parser()
   parser.setLanguage(await Parser.Language.load(path.join(__dirname,'node_modules/tree-sitter-wasms/out/tree-sitter-'+lang+'.wasm')))
   parsers.set(lang,parser)
  }
  let tree
  try{
   tree=parsers.get(lang).parse(source)
   const result=tree.rootNode.hasError()?null:analyze(tree.rootNode,lang)
   console.log(JSON.stringify([file,result]))
  }catch{console.log(JSON.stringify([file,null]))}
  finally{tree?.delete()}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
