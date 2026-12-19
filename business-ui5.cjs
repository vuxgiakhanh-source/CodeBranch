const path=require('node:path').posix
const fs=require('node:fs')
const field=(node,key)=>node?.childForFieldName(key)
const nodes=(node,type)=>node?.descendantsOfType(type)||[]
const ref=(file,node)=>({file,line:node.startPosition.row+1,code:node.text.slice(0,600)})
const value=node=>['string','string_literal'].includes(node?.type)&&!node.text.slice(1,-1).includes('\\')?node.text.slice(1,-1):null
const methods=(node,type)=>node?.namedChildren.filter(child=>child.type===type)||[]
const unique=items=>items.length===1?items[0]:null
const args=call=>field(call,'arguments')?.namedChildren.filter(node=>node.type!=='comment')||[]
const member=call=>field(call,'function')
const receiver=call=>field(member(call),'object')?.text
const method=call=>field(member(call),'property')?.text
const joinRoute=(...parts)=>'/'+parts.join('/').split('/').filter(Boolean).join('/')

function springRoutes(files,parse){
 const routes=[]
 for(const file of files){
   const root=parse(file)
   for(const cls of methods(root,'class_declaration')){
     const annotations=node=>node.namedChildren.find(n=>n.type==='modifiers')?.namedChildren||[]
     const annotationName=node=>field(node,'name')?.text.split('.').at(-1)
     const find=(node,name)=>unique(annotations(node).filter(n=>annotationName(n)===name))
     if(!find(cls,'RestController'))continue
     const body=field(cls,'body'),owner=field(cls,'name').text
     const constants=new Map()
     for(const declaration of methods(body,'field_declaration')){
       const flags=declaration.namedChildren.find(n=>n.type==='modifiers')?.text||''
       if(!/\bstatic\b/.test(flags)||!/\bfinal\b/.test(flags))continue
       for(const variable of methods(declaration,'variable_declarator')){
         const literal=value(field(variable,'value'))
         if(literal!==null)constants.set(field(variable,'name').text,{literal,ref:ref(file,variable)})
       }
     }
     function mapping(annotation){
       if(!annotation)return {literal:''}
       const entries=args(annotation)
       if(!entries.length)return {literal:''}
       if(entries.some(n=>n.type==='element_value_pair'&&!['value','path','produces','consumes'].includes(field(n,'key')?.text)))return
       const named=entries.filter(n=>['value','path'].includes(field(n,'key')?.text))
       const input=named.length===1?field(named[0],'value'):entries.length===1?entries[0]:null
       if(!input&&entries.every(n=>['produces','consumes'].includes(field(n,'key')?.text)))return {literal:''}
       const literal=value(input)
       if(literal!==null)return {literal}
       if(input?.type==='identifier')return constants.get(input.text)
       if(input?.type==='field_access'&&field(input,'object')?.text===owner)return constants.get(field(input,'field')?.text)
     }
     const baseAnnotation=find(cls,'RequestMapping'),base=mapping(baseAnnotation)
     if(!base)continue
     for(const declaration of methods(body,'method_declaration')){
       const annotation=unique(annotations(declaration).filter(n=>/^(Get|Post|Put|Delete|Patch)Mapping$/.test(annotationName(n))))
       if(!annotation)continue
       const suffix=mapping(annotation)
       if(!suffix)continue
       const declarationRef=ref(file,field(declaration,'name'))
       const declarationLines=declaration.text.split('\n')
       declarationRef.code=declarationLines.slice(declarationRef.line-declaration.startPosition.row-1).join('\n').slice(0,600)
       routes.push({verb:annotationName(annotation).slice(0,-7).toUpperCase(),endpoint:joinRoute(base.literal,suffix.literal),
         owner,name:field(declaration,'name').text,handler:declarationRef,decorator:ref(file,annotation),
         refs:[baseAnnotation&&ref(file,baseAnnotation),base.ref,suffix.ref].filter(Boolean)})
     }
   }
 }
 return routes
}

// Resolve a literal URL, a query suffix, or a whole path segment from an interpolation.
function urlPattern(node,constant=()=>null,active=new Set()){
 const text=value(node)
 if(text!==null)return text
 if(node?.type==='identifier'&&!active.has(node.text)){
   const definition=constant(node)
   return definition?urlPattern(definition,constant,new Set([...active,node.text])):null
 }
 if(node?.type==='binary_expression'&&field(node,'operator')?.text==='+'){
   const left=urlPattern(field(node,'left'),constant,active)
   const right=field(node,'right')
   if(left!==null)return left+(urlPattern(right,constant,active)??'{…}')
 }
 if(node?.type==='template_string'&&!node.text.includes('\\')){
   let offset=node.startIndex+1,result=''
   for(const sub of methods(node,'template_substitution')){
     result+=node.text.slice(offset-node.startIndex,sub.startIndex-node.startIndex)+'{…}'
     offset=sub.endIndex
   }
   return result+node.text.slice(offset-node.startIndex,-1)
 }
 return null
}

function matchesPath(request,route){
 const a=request.split('/'),b=route.split('/')
 return a.length===b.length&&a.every((part,i)=>part===b[i]||
   (/^\{\w+\}$/.test(b[i])&&(part==='{…}'||!!part&&!part.includes('{'))))
}

const returnsEarly=branch=>branch?.type==='return_statement'||methods(branch,'return_statement').length>0
const condition=node=>field(node,'condition')?.text.replace(/^\((.*)\)$/s,'$1')

function stepContext(node,declaration,inherited){
 const contexts=[]
 let callback=false
 for(let child=node,parent=node.parent;parent&&parent.id!==declaration.id;child=parent,parent=parent.parent){
   if(parent.type==='if_statement'&&condition(parent)){
     if(field(parent,'consequence')?.id===child.id)contexts.push('Nếu '+condition(parent))
     if(field(parent,'alternative')?.id===child.id)contexts.push('Nếu không: '+condition(parent))
   }
   if(parent.type==='statement_block'){
     const previous=parent.namedChildren.slice(0,parent.namedChildren.findIndex(item=>item.id===child.id)).reverse()
     const guard=previous.find(item=>item.type==='if_statement'&&!field(item,'alternative')&&returnsEarly(field(item,'consequence')))
     if(guard)contexts.push('Tiếp tục nếu không: '+condition(guard))
   }
   if(!callback&&['arrow_function','function_expression'].includes(parent.type)){
     const call=parent.parent?.parent
     const kind=call?.type==='call_expression'&&method(call)
     contexts.push(({then:'Khi Promise hoàn thành',catch:'Khi Promise bị từ chối'})[kind]||'Trong callback')
     callback=true
   }
 }
 return [inherited,...contexts.reverse()].filter(Boolean).join(' · ')
}

function errorBranch(node){
 for(let parent=node.parent;parent;parent=parent.parent){
   if(parent.type==='catch_clause')return {id:'try-'+parent.startIndex,kind:'try',part:'fail'}
   if(parent.type==='finally_clause')return {id:'try-'+parent.startIndex,kind:'try',part:'finally'}
   if(!['arrow_function','function_expression'].includes(parent.type))continue
   const call=parent.parent?.parent
   if(call?.type==='call_expression'&&(method(call)==='catch'||method(call)==='then'&&args(call)[1]?.id===parent.id))
     return {id:'ui5-error-'+call.startIndex,kind:'promise',part:'fail'}
 }
}

function urlClients(controller,allScripts,parse,routes){
 const clients=new Map()
 const controllerRoot=parse(controller)
 const constants=methods(controllerRoot,'lexical_declaration').filter(node=>/^const\b/.test(node.text))
   .flatMap(node=>methods(node,'variable_declarator'))
 function constant(input){
   for(let parent=input.parent;parent&&parent.id!==controllerRoot.id;parent=parent.parent){
     if(field(parent,'parameters')?.namedChildren.some(node=>nodes(node,'identifier').some(id=>id.text===input.text)))return null
     if(parent.type==='statement_block'&&methods(parent,'lexical_declaration').some(node=>
       methods(node,'variable_declarator').some(decl=>field(decl,'name')?.text===input.text)))return null
   }
   return field(unique(constants.filter(node=>field(node,'name')?.text===input.text)),'value')
 }
 for(const statement of methods(controllerRoot,'import_statement')){
   const source=value(field(statement,'source'))
   const binding=statement.namedChildren.find(node=>node.type==='import_clause')?.namedChildren.find(node=>node.type==='identifier')
   if(!binding||!source?.startsWith('.'))continue
   const base=path.normalize(path.join(path.dirname(controller),source))
   const file=unique([base,base+'.ts',base+'.js'].filter(name=>allScripts.has(name)))
   const root=file&&parse(file)
   const exported=unique(methods(root,'export_statement').filter(n=>/^export\s+default\s/.test(n.text)))
   const declaration=exported?.namedChildren[0]
   if(declaration?.type!=='identifier')continue
   const object=unique(nodes(root,'variable_declarator').filter(n=>field(n,'name')?.text===declaration.text&&n.parent.parent.id===root.id))
   const wrappers=methods(field(object,'value'),'method_definition')
   const byName=name=>unique(wrappers.filter(n=>field(n,'name')?.text===name))
   const mapped=new Map()
   for(const wrapper of wrappers){
     const methodName=field(wrapper,'name')?.text
     const parameters=node=>field(node,'parameters')?.namedChildren.map(n=>field(n,'pattern')?.text)||[]
     const direct=unique(nodes(field(wrapper,'body'),'call_expression').filter(n=>field(n,'function')?.text==='fetch'))
     if(direct){
       const [url,options]=args(direct)
       const verb=value(field(unique(methods(options,'pair').filter(n=>field(n,'key')?.text==='method')),'value'))
       const prefix=value(field(url,'left'))
       if(['GET','POST','PUT','DELETE','PATCH'].includes(verb)&&prefix!==null&&field(url,'operator')?.text==='+'&&
          parameters(wrapper)[0]&&field(url,'right')?.text===parameters(wrapper)[0])
         mapped.set(methodName,{verb,prefix,refs:[ref(file,field(wrapper,'name')),ref(file,direct)]})
     }
     const returned=unique(nodes(field(wrapper,'body'),'return_statement'))?.namedChildren[0]
     if(returned?.type!=='call_expression'||receiver(returned)!=='this')continue
     const [verb,pathArg]=args(returned),request=byName(method(returned))
     const [verbName,pathName]=parameters(request)
     if(!pathName||!verbName||pathArg?.text!==parameters(wrapper)[0]||!['GET','POST','PUT','DELETE','PATCH'].includes(value(verb)))continue
     const fetch=unique(nodes(field(request,'body'),'call_expression').filter(n=>field(n,'function')?.text==='fetch'))
     const [url,options]=args(fetch)
     const fetchMethod=unique(methods(options,'pair').filter(n=>field(n,'key')?.text==='method'))
     if(field(fetchMethod,'value')?.text!==verbName||url?.type!=='binary_expression'||field(url,'operator')?.text!=='+'||field(url,'right')?.text!==pathName)continue
     const prefix=value(field(url,'left'))
     if(prefix===null)continue
     mapped.set(methodName,{verb:value(verb),prefix,refs:[ref(file,returned),ref(file,fetch)]})
   }
   if(mapped.size)clients.set(binding.text,mapped)
 }
 return call=>{
   const transport=clients.get(receiver(call))?.get(method(call))
   if(!transport)return
   const url=urlPattern(args(call)[0],constant)
   if(!url?.startsWith('/')||url.startsWith('//'))return {dynamic:true}
   const endpoint=url.split('?')[0]
   const candidates=routes.filter(route=>route.verb===transport.verb&&matchesPath(endpoint,route.endpoint))
   // A literal Spring mapping wins over a path-variable mapping for the same request.
   const exact=candidates.filter(route=>route.endpoint===endpoint)
   const matches=exact.length?exact:candidates
   return {verb:transport.verb,endpoint:url,transport:transport.refs,fetchPath:transport.prefix+url,
     spring:unique(matches),ambiguous:matches.length>1}
 }
}

function ui5Chains(inputs,scriptFiles,javaFiles,parse,parseJava){
 const routes=springRoutes(javaFiles,parseJava),byController=new Map()
 const screens=new Map(inputs.map(item=>[item.manifest+'|'+item.route,item.screen]))
 function controller(file){
   if(!byController.has(file)){
     const root=parse(file)
     const cls=unique(methods(root,'export_statement').filter(n=>/^export\s+default\s/.test(n.text)))?.namedChildren[0]
     const local=methods(field(cls,'body'),'method_definition')
     const imports=methods(root,'import_statement').flatMap(statement=>{
       const source=value(field(statement,'source'))
       const binding=statement.namedChildren.find(n=>n.type==='import_clause')?.namedChildren.find(n=>n.type==='identifier')?.text
       return source&&binding?[{source,binding}]:[]
     })
     byController.set(file,{cls,imports,find:name=>unique(local.filter(n=>field(n,'name')?.text===name)),http:urlClients(file,scriptFiles,parse,routes)})
   }
   return byController.get(file)
 }
 function groupsFor(input,file,events,extra){
   const {find,http}=controller(file),groups=[],unbound=[]
   const entries=events.flatMap(event=>{
     const target=find(event.name)
     if(!target)unbound.push({label:'Chưa nối '+event.name+'()',ref:event.ref,from:0,to:0,
       context:'Không thấy khai báo trực tiếp trong lớp; kiểm tra lớp cha hoặc binding lúc chạy.'})
     return target?[{label:event.label,target,first:{label:event.name+'()',ref:event.ref,target:ref(file,target),from:0,to:1}}]:[]
   })
   if(!extra)for(const call of nodes(field(find('onInit'),'body'),'call_expression')){
     if(method(call)!=='attachMatched'||args(call)[1]?.text!=='this')continue
     const receiver=field(member(call),'object')
     const route=receiver?.type==='non_null_expression'?receiver.namedChildren[0]:receiver
     const callback=args(call)[0]
     if(method(route)!=='getRoute'||value(args(route)[0])!==input.route||field(callback,'object')?.text!=='this')continue
     const name=field(callback,'property')?.text,target=find(name)
     if(target)entries.unshift({label:'Mở trang',target,first:{label:'Khớp tuyến → '+name+'()',ref:input.start,target:ref(file,target),related:[ref(file,call)],from:0,to:1}})
   }
   if(!extra&&!entries.some(entry=>entry.label==='Mở trang')&&find('onInit')){
     const target=find('onInit')
     entries.unshift({label:'Khởi tạo controller',target,first:{label:'onInit()',ref:input.screen,target:ref(file,target),from:0,to:1}})
   }
   if(unbound.length)groups.push({label:'Sự kiện chưa nối',component:extra?.name||input.component,file,rows:unbound,ui5:true,fragment:extra})
   for(const {label,target,first} of entries){
     const rows=[first]
     function walk(declaration,ancestors,context,inheritedError){
       if(ancestors.size>=8||rows.length>=60||ancestors.has(declaration.id))return
       const seen=new Set([...ancestors,declaration.id])
       const body=field(declaration,'body')
       const position=node=>node.type==='call_expression'&&method(node)==='catch'?(args(node)[0]?.startIndex??node.startIndex):
         node.type==='call_expression'&&method(node)==='then'&&args(node)[1]?args(node)[1].startIndex:node.startIndex
       const steps=[...nodes(body,'call_expression'),...nodes(body,'catch_clause'),...nodes(body,'finally_clause'),
         ...nodes(body,'throw_statement'),...nodes(body,'if_statement').filter(node=>
         returnsEarly(field(node,'consequence')))].sort((a,b)=>position(a)-position(b))
       for(const call of steps){
         if(rows.length>=60)break
         const current=ref(file,call)
         const when=stepContext(call,declaration,context)
         const error=errorBranch(call)??inheritedError
         const failure=error
         if(call.type==='catch_clause'||call.type==='finally_clause'){
           const final=call.type==='finally_clause'
           rows.push({label:final?'finally':'catch ('+(field(call,'parameter')?.text||'lỗi')+')',ref:current,from:1,to:1,
             flow:{id:'try-'+call.startIndex,kind:'try',part:final?'finally':'fail'}})
           continue
         }
         if(call.type==='throw_statement'){
           rows.push({label:'Ném lỗi',ref:current,context:when,from:1,to:1,flow:failure})
           continue
         }
         if(call.type==='if_statement'){
           rows.push({label:'Dừng nhánh nếu '+condition(call),ref:current,context:when,from:1,to:1,flow:failure})
           continue
         }
         const catchCallback=method(call)==='catch'?args(call)[0]:method(call)==='then'?args(call)[1]:null
         if(catchCallback){
           rows.push({label:method(call)==='catch'?'.catch()':'Callback lỗi của .then()',ref:ref(file,catchCallback),
             related:[current],from:1,to:1,flow:{id:'ui5-error-'+call.startIndex,kind:'promise',part:'fail'}})
           continue
         }
         const request=http(call)
         if(request){
           if(request.dynamic){
             rows.push({label:'URL chưa xác định',ref:current,context:'Thiếu đường dẫn tĩnh. Cần cấu hình hoặc bản ghi yêu cầu lúc chạy.',from:1,to:1,flow:failure})
             continue
           }
           const label=method(call)+'()'
           rows.push({label,ref:current,context:when,from:1,to:1,flow:failure,http:{...current,...request}})
           continue
         }
         const nested=receiver(call)==='this'&&find(method(call))
         if(nested&&nodes(field(nested,'body'),'call_expression').length){
           rows.push({label:method(call)+'()',ref:current,target:ref(file,nested),context:when,from:1,to:1,flow:failure})
           // Only expand local methods that contribute calls to another step or the network.
           const before=rows.length
           walk(nested,seen,when,error)
           if(rows.length===before&&method(call)!=='_fail')rows.pop()
         }else if(method(call)==='setProperty'&&value(args(call)[0])?.startsWith('/')){
           rows.push({label:'Cập nhật '+value(args(call)[0]),ref:current,context:when,from:1,to:1,modelUpdate:true,flow:failure})
         }else if(method(call)==='navTo'&&method(field(member(call),'object'))==='getRouterFor'){
           const name=value(args(call)[0]),screen=screens.get(input.manifest+'|'+name)
           if(screen)rows.push({label:'Đi tới '+name,ref:current,target:screen,context:when,from:1,to:0})
         }
       }
     }
     walk(target,new Set(),undefined)
     groups.push({label,component:extra?.name||input.component,file,rows,ui5:true,fragment:extra})
   }
   return groups
 }
 function fragmentGroups(input,file,ownerRef){
   const {cls,imports}=controller(file)
   const aliases=imports.filter(item=>item.source==='sap/ui/core/Fragment').map(item=>item.binding)
   return nodes(cls,'call_expression').flatMap(call=>{
     if(!aliases.includes(receiver(call))||method(call)!=='load')return []
     const options=args(call)[0]
     const properties=methods(options,'pair')
     const option=key=>field(unique(properties.filter(p=>field(p,'key')?.text===key)),'value')
     if(field(call,'function')?.type!=='member_expression'||option('controller')?.text!=='this')return []
     const key=value(option('name'))
     const declared=input.fragments[key]
     if(!declared)return [{label:'Fragment chưa nối',component:input.component,file,ui5:true,rows:[{
       label:'Thiếu tệp hoặc tên fragment',ref:ref(file,call),context:'Cần nguồn XML hoặc tên fragment ở lượt chạy.',from:1,to:1}]}]
     const {events,...evidence}=declared
     const fragment={...evidence,name:key.split('.').at(-1),load:ref(file,call),owner:ownerRef}
     return [{label:'Tải '+fragment.name,component:fragment.name,file,fragment,ui5:true,rows:[{
       label:'Fragment.load()',ref:fragment.load,target:fragment.ref,related:[ownerRef].filter(Boolean),from:1,to:0}]},
       ...groupsFor(input,file,events,fragment)]
   })
 }
 const result=inputs.map(input=>{
   const file=input.controller
   if(!file)return []
   const {cls,imports}=controller(file)
   const helpers=imports.flatMap(({source,binding})=>{
     if(!source.startsWith('.'))return []
     const base=path.normalize(path.join(path.dirname(file),source))
     const helper=unique([base,base+'.ts',base+'.js'].filter(candidate=>scriptFiles.has(candidate)))
     const created=unique(nodes(cls,'new_expression').filter(node=>field(node,'constructor')?.text===binding))
     return helper&&created?fragmentGroups(input,helper,ref(file,created)):[]
   })
   return [...groupsFor(input,file,input.events),...fragmentGroups(input,file),...helpers]
 })
 return {groups:result,routes}
}

module.exports={ui5Chains,springRoutes}
