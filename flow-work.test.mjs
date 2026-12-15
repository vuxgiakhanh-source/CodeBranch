import test from 'node:test'
import assert from 'node:assert/strict'
import {locateWork} from './flow-work.mjs'
const f={file:'a/page.tsx',api:{file:'a/service.ts'},edges:[{target:'a/new.ts',fresh:true}],hashes:{'a/new.ts':'sha'}}
const e={agent:'A',run:'r',task:'t',file:'a/new.ts',state:'Đã gọi',time:100,label:'Đọc tệp'}
test('only related imports in current agent, task and run',()=>{
 const rows=[e,{...e,agent:'B'},{...e,run:'other'},{...e,task:'other'},{...e,ambiguous:true},{...e,file:'b/new.ts'}]
 const result=locateWork([f],rows,e,'',101000)
 assert.equal(result.matches[0].length,1)
 assert.equal(result.matches[0][0].active,true)
 assert.equal(locateWork([f],[{...e,lifecycle:'task_complete'},e],e,'',101000).matches[0][0].active,false)
})
test('shared file is ambiguous, saved edits require matching revision',()=>{
 const edit={...e,action:'Sửa',fileVersion:'sha'}
 const other={...edit,agent:'B',fileVersion:'other'}
 assert.deepEqual(locateWork([f,f],[edit,other],edit).candidates,[0,1])
 assert.deepEqual(locateWork([f],[edit,other],other).candidates,[])
 assert.deepEqual(locateWork([f],[{...edit,fileVersion:undefined}],edit).candidates,[])
})
