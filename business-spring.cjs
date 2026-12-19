// Static Java/Spring Data evidence. The project is parsed, never built or executed.
const field=(node,key)=>node?.childForFieldName(key)
const children=(node,type)=>node?.namedChildren.filter(n=>n.type===type)||[]
const nodes=(node,type)=>node?.descendantsOfType(type)||[]
const one=items=>items?.length===1?items[0]:null
const ref=(file,node)=>({file,line:node.startPosition.row+1,code:node.text.slice(0,2200)})
const typeName=text=>text?.split('<')[0].trim()
const simple=text=>typeName(text)?.split('.').at(-1)
const name=node=>field(node,'name')?.text
const list=node=>node?.namedChildren.filter(n=>!/comment$/.test(n.type))||[]
const annotations=node=>list(children(node,'modifiers')[0])
const annotation=(node,type)=>one(annotations(node).filter(a=>name(a)?.split('.').at(-1)===type))

function string(node){
 if(node?.type==='binary_expression'&&field(node,'operator')?.text==='+'){
   const left=string(field(node,'left')),right=string(field(node,'right'))
   return left!=null&&right!=null?left+right:null
 }
 if(node?.type!=='string_literal')return null
 if(node.text.startsWith('"""'))return node.text.slice(3,-3).trim()
 try{return JSON.parse(node.text)}catch{return null}
}

function argument(node,key='value'){
 const entries=list(field(node,'arguments'))
 const pair=one(entries.filter(n=>field(n,'key')?.text===key))
 return pair?field(pair,'value'):key==='value'&&entries.length===1&&entries[0].type!=='element_value_pair'?entries[0]:null
}

function declaration(node){
 return {node,body:field(node,'body'),params:children(field(node,'parameters'),'formal_parameter'),name:name(node)}
}

function indexJava(javaFiles,parse,hasLombokConfig){
 const classes=new Map(),entities=new Map(),tables=new Map(),advice=new Map()
 const add=(map,key,item)=>map.set(key,[...(map.get(key)||[]),item])
 for(const file of javaFiles){
   const root=parse(file)
   if(!root)continue
   const pkg=list(children(root,'package_declaration')[0]).at(-1)?.text||''
   const imports=new Map(children(root,'import_declaration').filter(node=>!node.text.includes('static '))
     .map(node=>[list(node).at(-1)?.text?.split('.').at(-1),list(node).at(-1)?.text]))
   for(const node of list(root).filter(n=>['class_declaration','interface_declaration','record_declaration'].includes(n.type)&&name(n))){
     const short=name(node),qualified=pkg?pkg+'.'+short:short,body=field(node,'body')
     const fieldNodes=children(body,'field_declaration').flatMap(declaration=>children(declaration,'variable_declarator')
       .map(variable=>[name(variable),{declaration,variable,type:field(declaration,'type')?.text}]))
     const fields=new Map(fieldNodes.map(([key,item])=>[key,item.type]))
     const accessors=new Map()
     if(node.type==='record_declaration')for(const component of children(field(node,'parameters'),'formal_parameter')){
       accessors.set(name(component),{node:component,detail:'Accessor được khai báo ngầm bởi Java record'})
     }
     const annotationIs=(target,qualified)=>annotations(target).some(a=>
       (imports.get(name(a))||name(a))===qualified)
     const classGetter=annotationIs(node,'lombok.Getter')&&annotation(node,'Getter')?.type==='marker_annotation'
     if(!hasLombokConfig(file)&&!annotationIs(node,'lombok.experimental.Accessors'))for(const [key,item] of fieldNodes){
       const {declaration,type}=item
       if(!key||!/^[a-z][a-zA-Z0-9]*$/.test(key)||/^is[A-Z]/.test(key)||
          /\bstatic\b/.test(children(declaration,'modifiers')[0]?.text||'')||annotationIs(declaration,'lombok.experimental.Accessors'))continue
       const ownGetter=annotation(declaration,'Getter')
       if(ownGetter?!(annotationIs(declaration,'lombok.Getter')&&ownGetter.type==='marker_annotation'):!classGetter)continue
       const getter=(type==='boolean'?'is':'get')+key[0].toUpperCase()+key.slice(1)
       accessors.set(getter,{node:declaration,evidence:ref(file,ownGetter||annotation(node,'Getter')),
         detail:'Getter dự kiến do Lombok sinh từ trường '+key+' · chưa kiểm tra bytecode'})
     }
     const methods=children(body,'method_declaration').map(declaration)
     const repository=one(nodes(children(node,'extends_interfaces')[0],'generic_type').filter(n=>{
       const type=list(n)[0]?.text
       return new Set(['org.springframework.data.jpa.repository.JpaRepository','org.springframework.data.repository.Repository','org.springframework.data.repository.CrudRepository',
         'org.springframework.data.repository.ListCrudRepository','org.springframework.data.repository.PagingAndSortingRepository']).has(imports.get(type)||type)
     }))
     const stereotypes=['Service','Component','Repository','Controller','Configuration']
     const bean=stereotypes.some(type=>annotationIs(node,'org.springframework.stereotype.'+type)||
       annotationIs(node,'org.springframework.context.annotation.'+type))
     const implementsList=list(children(children(node,'super_interfaces')[0],'type_list')[0]).map(type=>type.text)
     const superclass=children(node,'superclass')[0]?.firstNamedChild?.text
     const info={file,node,pkg,imports,short,fields,methods,accessors,bean,implementsList,superclass,
       entityType:list(children(repository,'type_arguments')[0])[0]?.text}
     add(classes,qualified,info)
     const entity=annotation(node,'Entity'),table=annotation(node,'Table'),tableName=string(argument(table,'name'))
     if(entity){
       add(entities,string(argument(entity,'name'))||short,info)
       if(tableName){
         const schema=string(argument(table,'schema'))
         info.table={name:[schema,tableName].filter(Boolean).join('.'),target:ref(file,table)}
         add(tables,info.table.name.toLowerCase(),info.table)
       }
     }
     const adviceAnnotation=annotation(node,'RestControllerAdvice')||annotation(node,'ControllerAdvice')
     if(adviceAnnotation&&!list(field(adviceAnnotation,'arguments')).length){
       for(const method of methods){
         const handler=annotation(method.node,'ExceptionHandler'),input=argument(handler)
         for(const item of input?.type==='element_value_array_initializer'?list(input):[input]){
           if(item?.type==='class_literal'){
             const type=list(item)[0]?.text,full=imports.get(type)||(type?.includes('.')||!pkg?type:pkg+'.'+type)
             if(full)add(advice,full,{name:short+'.'+method.name+'()',ref:ref(file,method.node)})
           }
         }
       }
     }
   }
 }
 const resolve=(owner,type)=>{
   const raw=typeName(type)
   if(!raw)return null
   const imported=owner.imports.get(raw)
   return one(classes.get(imported||(raw.includes('.')||!owner.pkg?raw:owner.pkg+'.'+raw)))
 }
 const implementations=new Map()
 for(const cls of [...classes.values()].flat()){
   if(!cls.bean||cls.node.type!=='class_declaration'||/\babstract\b/.test(children(cls.node,'modifiers')[0]?.text||''))continue
   for(const type of cls.implementsList){
     const contract=resolve(cls,type)
     if(contract)add(implementations,contract,cls)
   }
 }
 const parent=cls=>resolve(cls,cls.superclass)
 function lookup(owner,method,arity){
   const candidates=cls=>cls.methods.filter(methodInfo=>methodInfo.name===method&&methodInfo.params.length===arity)
   const direct=candidates(owner)
   if(direct.length||owner.entityType||!owner.superclass)return {owner,candidates:direct}
   const seen=new Set([owner])
   for(let ancestor=parent(owner);ancestor&&!seen.has(ancestor);ancestor=parent(ancestor)){
     seen.add(ancestor)
     const inherited=candidates(ancestor).filter(info=>{
       const modifiers=children(info.node,'modifiers')[0]?.text||''
       return !/\bprivate\b/.test(modifiers)&&(owner.pkg===ancestor.pkg||/\b(?:public|protected)\b/.test(modifiers))
     })
     if(inherited.length)return {owner:ancestor,candidates:inherited}
   }
   return {owner,candidates:direct}
 }
 return {classes,entities,tables,advice,resolve,implementations,lookup}
}

function migrationIndex(files,read){
 const tables=new Map()
 for(const file of files){
   const text=read(file)
   if(text==null)continue
   const clean=text.replace(/\/\*[\s\S]*?\*\/|--[^\r\n]*/g,comment=>comment.replace(/[^\r\n]/g,' '))
   for(const match of clean.matchAll(/(?:^|;)\s*(create\s+table\s+(?:if\s+not\s+exists\s+)?([\w.]+)\s*\()/gim)){
     const line=clean.slice(0,match.index+match[0].indexOf(match[1])).split('\n').length
     const key=match[2].toLowerCase()
     tables.set(key,[...(tables.get(key)||[]),{file,line,code:match[1]}])
   }
 }
 return tables
}

function compatible(argument,parameter){
 if(!argument||!parameter)return true
 const a=simple(argument),b=simple(parameter)
 if(a===b)return true
 const numbers=['byte','short','int','long','float','double','Byte','Short','Integer','Long','Float','Double']
 const collections=['Collection','List','Set','Iterable','ArrayList','HashSet','LinkedHashSet']
 if(b==='Object'||b==='var'||a==='var')return true
 if(numbers.includes(a))return numbers.includes(b)
 if(collections.includes(a))return collections.includes(b)
 if(numbers.includes(b)||collections.includes(b))return false
 return true
}

function queryFor(index,owner,methodName,node){
 const explicit=annotation(node,'Query')
 if(explicit){
   const query=string(argument(explicit)),native=argument(explicit,'nativeQuery')?.text==='true'
   const action=/^\s*(select|from|with|update|delete|insert)\b/i.exec(query||'')?.[1]?.toLowerCase()
   const op=({select:'Đọc',from:'Đọc',update:'Sửa',delete:'Xóa',insert:'Thêm'})[action]||
     (action==='with'&&!/\b(insert|update|delete|merge)\b/i.test(query)?'Đọc':null)
   const cte=native?/^\s*with\s+(?:recursive\s+)?(\w+)\s*(?:\([^)]*\))?\s+as\s*\(/i.exec(query||'')?.[1]?.toLowerCase():null
   const tables=new Map()
   const missing=[]
   if(!query||!op)missing.push('Biểu thức @Query chưa phân tích được.')
   for(const match of (query||'').replace(/'(?:''|[^'])*'/g,"''").matchAll(/(?<![:\w.])(?:from|join|update|into)\s+([\w.]+)(?![\w.(])/gi)){
     const token=match[1],table=native?one(index.tables.get(token.toLowerCase())):one(index.entities.get(token))?.table
     if(table)tables.set(table.name,table)
     else if(token.toLowerCase()!==cte)missing.push('Chưa nối được '+token+' với bảng có khai báo.')
   }
   return {label:native?'SQL khai báo':'JPQL khai báo',query,evidence:ref(owner.file,explicit),op,tables:[...tables.values()],missing}
 }
 const op=/^(find|read|get|query|search|stream|count|exists)(?:All|First|Top|Distinct|By|\d|$)/.test(methodName)?'Đọc':
   /^(delete|remove)/.test(methodName)?'Xóa':/^(save|saveAll|saveAndFlush)$/.test(methodName)?'Ghi':null
 if(!op)return {label:'Repository',tables:[],missing:['Chưa xác định được truy vấn cho '+methodName+'().']}
 const table=index.resolve(owner,owner.entityType)?.table
 return {label:op==='Ghi'?'Thao tác lưu Spring Data · INSERT/UPDATE tùy trạng thái entity':'Truy vấn Spring Data sinh từ phương thức',op,tables:table?[table]:[],
   missing:table?[]:['Chưa thấy @Table rõ ràng trên entity của repository.']}
}

function springBackend(javaFiles,sqlFiles,parse,read,hasLombokConfig=()=>false,recordCases=()=>[]){
 const index=indexJava(javaFiles,parse,hasLombokConfig),migrations=migrationIndex(sqlFiles,read),memo=new Map()
 return route=>{
   const id=route.handler.file+':'+route.handler.line
   if(memo.has(id))return memo.get(id)
   const owner=one([...index.classes.values()].flat().filter(cls=>cls.file===route.handler.file&&cls.short===route.owner))
   const method=one(owner?.methods.filter(m=>m.name===route.name&&field(m.node,'name').startPosition.row+1===route.handler.line))
   const calls=[],tables=new Map(),unresolved=new Map(),runtime=new Map(),exceptions=[],cases=new Map(),files=new Set([route.handler.file])
   let truncated=false
   function gap(call,reason,kind){
     unresolved.set(call.file+':'+call.line+':'+call.code,{...call,reason,kind})
   }
   function walk(cls,current,parent,depth,ancestors,inheritedCatch){
     if(!current.body)return
     const patterns=recordCases(cls.file).filter(({label})=>label.startIndex>=current.body.startIndex&&label.endIndex<=current.body.endIndex)
     const recovered=node=>{
       if(node.isMissing())return false
       if(!node.hasError())return true
       if(patterns.some(({label})=>node.id===label.id))return true
       return node.type!=='ERROR'&&node.children.length>0&&node.children.every(recovered)
     }
     if(!recovered(current.node)){
       gap(ref(cls.file,current.node),'Cú pháp Java chưa đọc được trong thân hàm. Đã giữ vị trí khai báo.', 'syntax')
       return
     }
     if(depth>7||calls.length>=95){truncated=true;return}
     if(ancestors.has(current.node.id))return
     for(const block of new Map(patterns.map(({label})=>[label.parent.parent.id,label.parent.parent])).values()){
       for(const rule of children(block,'switch_rule')){
         const label=children(rule,'switch_label')[0]
         if(label)cases.set(cls.file+':'+label.startIndex,{label:label.text,ref:ref(cls.file,rule),parent})
       }
     }
     const visited=new Set([...ancestors,current.node.id])
     const declared=children(current.node,'throws')[0]
     if(declared)exceptions.push({label:declared.text,ref:ref(cls.file,declared),parent,
       detail:'Ngoại lệ khai báo ở chữ ký; cần lượt chạy để biết có phát sinh.'})
     const catches=new Map()
     for(const clause of nodes(current.body,'catch_clause')){
       const parameter=children(clause,'catch_formal_parameter')[0]
       const branch='catch-'+exceptions.length
       catches.set(clause.id,branch)
       exceptions.push({label:'catch ('+(parameter?.text||'lỗi')+')',ref:ref(cls.file,clause),parent,branch})
     }
     for(const thrown of nodes(current.body,'throw_statement')){
       const type=field(children(thrown,'object_creation_expression')[0],'type')?.text
       if(!type){
         exceptions.push({label:'Ném hoặc ném lại ngoại lệ',ref:ref(cls.file,thrown),parent,
           detail:'Kiểu thực tế của biểu thức throw chưa xác định.'})
         continue
       }
       const full=cls.imports.get(type)||(type.includes('.')||!cls.pkg?type:cls.pkg+'.'+type)
       // A surrounding try can intercept this before it reaches Spring advice.
       let intercepted=false
       for(let ancestor=thrown.parent;ancestor&&ancestor.id!==current.body.id;ancestor=ancestor.parent){
         if(/try.*statement/.test(ancestor.type)){intercepted=true;break}
       }
       const handler=intercepted?null:one(index.advice.get(full))
       exceptions.push({label:'Có thể ném '+type,ref:ref(cls.file,thrown),parent,
         handler:handler?.ref,detail:handler?'Advice khớp loại lỗi nếu lỗi thoát tới Spring':'Chưa xác định bộ xử lý cuối cùng từ mã'})
     }
     const params=new Map(current.params.map(p=>[name(p),field(p,'type')?.text]))
     const locals=nodes(current.body,'local_variable_declaration')
     function qualifiedType(owner,type){
       const raw=typeName(type)
       const declared=index.resolve(owner,raw)
       return owner.imports.get(raw)||(declared?.pkg?declared.pkg+'.'+declared.short:raw)
     }
     function typeOf(node,depth=0){
       if(!node)return
       if(depth>5)return
       if(node.type.endsWith('integer_literal'))return 'int'
       if(node.type==='string_literal')return 'String'
       if(node.type==='method_invocation'){
         const receiver=field(node,'object')
         const owner=!receiver||receiver.text==='this'?cls:
           index.resolve(cls,typeOf(receiver,depth+1)||(/^[A-Z]\w*$/.test(receiver.text)?receiver.text:null))
         if(!owner)return
         const args=list(field(node,'arguments'))
         const lookup=index.lookup(owner,name(node),args.length)
         const target=overload(lookup,args.map(arg=>typeOf(arg,depth+1)))
         return target&&qualifiedType(lookup.owner,field(target.node,'type')?.text)
       }
       if(node.type==='field_access'&&field(node,'object')?.text==='this')return cls.fields.get(field(node,'field')?.text)
       if(node.type!=='identifier')return
       const bindings=locals.filter(local=>local.startIndex<node.startIndex&&children(local,'variable_declarator').some(decl=>name(decl)===node.text))
       if(bindings.length)return one(bindings)&&field(bindings[0],'type')?.text
       return params.get(node.text)||cls.fields.get(node.text)
     }
     function overload(lookup,args){
       const types=method=>method.params.map(param=>field(param,'type')?.text)
       const exact=args.every(Boolean)&&lookup.candidates.filter(method=>types(method).every((type,i)=>
         qualifiedType(lookup.owner,type)===qualifiedType(cls,args[i])))
       return one(exact)||one(lookup.candidates.filter(method=>types(method).every((type,i)=>compatible(args[i],type))))
     }
     for(const invocation of nodes(current.body,'method_invocation').sort((a,b)=>a.endIndex-b.endIndex)){
       if(calls.length>=95){truncated=true;break}
       const receiver=field(invocation,'object'),methodName=name(invocation),args=list(field(invocation,'arguments'))
       const location=ref(cls.file,invocation)
       if(patterns.some(({pattern})=>invocation.startIndex>=pattern.startIndex&&invocation.endIndex<=pattern.endIndex))continue
       let condition
       let branch=inheritedCatch
       for(let ancestor=invocation.parent;ancestor&&ancestor.id!==current.body.id;ancestor=ancestor.parent){
         if(!condition&&ancestor.type==='switch_rule'){
           const label=children(ancestor,'switch_label')[0]
           if(label)condition=ref(cls.file,label)
         }
         if(catches.has(ancestor.id)){branch=catches.get(ancestor.id);break}
       }
       const type=typeOf(receiver)||(/^[A-Z]\w*$/.test(receiver?.text||'')?receiver.text:null)
       let targetOwner=!receiver||receiver.text==='this'?cls:index.resolve(cls,type)
       if(!targetOwner){
         const imported=type&&cls.imports.get(simple(type))
         if(imported&&!/^(java\.|org\.springframework\.)/.test(imported))gap(location,
           'Thiếu khai báo '+imported+' trong nguồn đã đọc. Cần mã hoặc bytecode của phụ thuộc để nối hàm.', 'dependency')
         continue
       }
       if(methodName==='getClass'&&!args.length&&(!receiver||receiver.text==='this'||typeOf(receiver))){
         const symbol={...location,reason:'Object.getClass() lấy kiểu thực tế của đối tượng. Muốn biết lớp nào được trả về cần quan sát lượt chạy.',
           declaration:ref(targetOwner.file,targetOwner.node),parent}
         runtime.set(location.file+':'+location.line+':'+location.code,symbol)
         calls.push({key:'java-'+calls.length,parent,depth,kind:'rule',name:'getClass',owner:'java.lang.Object',call:location,
           target:symbol.declaration,detail:'Hàm JDK · kiểu khai báo '+targetOwner.short+' · kiểu thực tế cần lượt chạy',tables:[],branch})
         files.add(targetOwner.file)
         continue
       }
       const lookup=index.lookup(targetOwner,methodName,args.length)
       const inheritedFrom=lookup.owner!==targetOwner?targetOwner:null
       targetOwner=lookup.owner
       const {candidates}=lookup
       let target=overload(lookup,args.map(arg=>typeOf(arg)))
       let interfaceMethod
       if(target&&!target.body&&targetOwner.node.type==='interface_declaration'&&!targetOwner.entityType){
         const implementation=one(index.implementations.get(targetOwner))
         const override=one(implementation?.methods.filter(method=>method.name===methodName&&method.body&&
           method.params.length===target.params.length&&method.params.every((p,i)=>
             typeName(field(p,'type')?.text)===typeName(field(target.params[i],'type')?.text))))
         if(override){
           interfaceMethod=ref(targetOwner.file,target.node)
           files.add(targetOwner.file)
           targetOwner=implementation
           target=override
         }
       }
       const criteria=targetOwner.imports.get('JpaSpecificationExecutor')==='org.springframework.data.jpa.repository.JpaSpecificationExecutor'&&
         /\bJpaSpecificationExecutor\s*</.test(children(targetOwner.node,'extends_interfaces')[0]?.text||'')&&
         ['findAll','count','exists'].includes(methodName)&&typeName(typeOf(
           args[0]?.type==='method_invocation'?field(args[0],'object'):args[0]))==='Specification'
       const baseArity={findAll:[0,1],findAllById:[1],findById:[1],existsById:[1],count:[0],deleteById:[1],save:[1],saveAll:[1],saveAndFlush:[1]}
       const inherited=targetOwner.entityType&&!candidates.length&&(criteria||baseArity[methodName]?.includes(args.length)&&
         nodes(children(targetOwner.node,'extends_interfaces')[0],'generic_type').some(node=>/^(?:[\w.]*\.)?(?:JpaRepository|ListCrudRepository|CrudRepository)$/.test(list(node)[0]?.text||''))
       )
       const accessor=!target&&!args.length&&!candidates.length?targetOwner.accessors.get(methodName):null
       if(!target&&!inherited&&!accessor){gap(location,candidates.length>1?'Chưa phân biệt được overload.':'Chưa có khai báo duy nhất trong kiểu '+targetOwner.short+'.');continue}
       const kind=targetOwner.entityType?'data':accessor||targetOwner===cls||targetOwner.short.endsWith('Scope')?'rule':'service'
       const entry={key:'java-'+calls.length,parent,depth,kind,name:methodName,owner:targetOwner.short,call:location,
         target:ref(targetOwner.file,target?.node||accessor?.node||targetOwner.node),tables:[],branch,condition}
       calls.push(entry)
       files.add(targetOwner.file)
       if(inheritedFrom)entry.detail='Khai báo kế thừa từ '+targetOwner.short+' qua '+inheritedFrom.short
       if(interfaceMethod){
         entry.detail='Cài đặt Spring duy nhất tìm thấy trong nguồn'
         entry.evidence=[interfaceMethod]
         runtime.set(location.file+':'+location.line+':'+location.code,{...location,parent:entry.key,
           reason:'Cần cấu hình hiệu lực hoặc lượt chạy để xác nhận Spring tiêm đúng lớp '+targetOwner.short+'.'})
       }
       if(kind==='data'){
         const query=queryFor(index,targetOwner,methodName,target?.node)
         entry.detail=criteria?'JPA Specification · điều kiện và SQL phụ thuộc lúc chạy':(inherited?'Kế thừa từ Spring Data · ':'')+query.label
         if(criteria)runtime.set(location.file+':'+location.line+':'+location.code,{...location,
           reason:'Cần dữ liệu thử và log SQL để xác nhận predicate JPA, phạm vi quyền và bộ lọc được áp dụng.',parent:entry.key})
         entry.evidence=query.evidence?[query.evidence]:[]
         if(query.query)entry.query=query.query
         for(const reason of query.missing)gap(location,reason)
         for(const table of query.tables){
           entry.tables.push(table.name)
           const ddl=one(migrations.get(table.name.toLowerCase()))
           const record=tables.get(table.name)||{...table,ddl,ops:[],uses:[],calls:[]}
           if(query.op&&!record.ops.includes(query.op))record.ops.push(query.op)
           record.uses.push({...query.evidence||entry.target,by:methodName,op:query.op||'Chưa rõ'})
           record.calls.push(entry.key)
           tables.set(table.name,record)
           files.add(table.target.file)
           if(ddl)files.add(ddl.file)
         }
       }else if(accessor){
         entry.detail=accessor.detail
         entry.evidence=accessor.evidence?[accessor.evidence]:[]
       }else if(target?.body)walk(targetOwner,target,entry.key,depth+1,visited,branch)
       else gap(location,'Chưa nối được phần cài đặt của '+targetOwner.short+'.'+methodName+'().')
     }
   }
   if(owner&&method)walk(owner,method,null,0,new Set())
   else gap(route.handler,'Chưa đọc được thân phương thức Java.')
   if(route.trigger==='scheduled')runtime.set(id,{...route.decorator,
     reason:'Cần cấu hình và bản ghi chạy để biết lịch hiệu lực, lần kích hoạt và nhánh thực tế.'})
   const result={...route,framework:'Spring',calls,guards:[],tables:[...tables.values()],files:[...files],
     unresolved:[...unresolved.values()].slice(0,40),runtime:[...runtime.values()].slice(0,30),exceptions:exceptions.slice(0,30),
     cases:[...cases.values()].slice(0,30),truncated}
   memo.set(id,result)
   return result
 }
}

function scheduledJobs(files,parse){
 const jobs=[]
 const qualified='org.springframework.scheduling.annotation.Scheduled'
 for(const file of files){
   const root=parse(file)
   const imported=children(root,'import_declaration').some(node=>list(node).at(-1)?.text===qualified)
   for(const cls of children(root,'class_declaration')){
     for(const method of children(field(cls,'body'),'method_declaration')){
       const trigger=annotation(method,'Scheduled')
       if(!trigger||!(name(trigger)===qualified||imported&&name(trigger)==='Scheduled'))continue
       const owner=name(cls),fn=field(method,'name')
       const handler=ref(file,fn)
       handler.code=method.text.split('\n').slice(fn.startPosition.row-method.startPosition.row).join('\n').slice(0,2200)
       jobs.push({verb:'@Scheduled',endpoint:owner+'.'+fn.text+'()',owner,name:fn.text,
         trigger:'scheduled',handler,decorator:ref(file,trigger),refs:[]})
     }
   }
 }
 return jobs
}

module.exports={springBackend,scheduledJobs}
