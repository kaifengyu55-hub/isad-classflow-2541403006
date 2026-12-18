import {database} from './local.js'
import app from './app.js'
import assert from 'node:assert/strict'
const DB=database(':memory:'),key=crypto.randomUUID()
async function call(route,args,status=200){
 const r=await app.fetch(new Request('https://example.org/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)}),{DB})
 assert.equal(r.status,status)
 return r.json()
}
const {id}=await call('create',{key,title:'数学',minutes:5})
const d=await call('list',{key})
assert.equal(d.link,'https://example.org/?join='+id)
assert.equal(d.qr.length,d.size*d.size)
assert.equal((await call('info',{id})).title,'数学')
const student={id,name:'测试',num:'001'}
await call('join',student)
await call('join',student,409)
assert.equal((await call('list',{key})).rows.length,1)
assert.equal((await call('list',{key:crypto.randomUUID()})).list.length,0)
await call('close',{key,id})
await call('join',{...student,num:'002'},410)
