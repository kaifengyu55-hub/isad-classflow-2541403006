import QR from 'qrcode/lib/core/qrcode.js'
import page from './page.js'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}
export default {async fetch(req,{DB}){
 const u=new URL(req.url)
 if(req.method==='GET')return new Response(page,{headers:{...headers,'Content-Type':'text/html;charset=utf-8'}})
 const reply=(data,status=200)=>Response.json(data,{status,headers})
 if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return reply('请求无效',400)
 const {key,id,title,minutes,name,num}=await req.json().catch(()=>null)||{}
 const sql=(s,...p)=>DB.prepare(s).bind(...p)
 await DB.prepare('CREATE TABLE IF NOT EXISTS lessons(id TEXT PRIMARY KEY,owner TEXT,title TEXT,ends INTEGER,started INTEGER)').run()
 await DB.prepare('CREATE TABLE IF NOT EXISTS marks(id TEXT,num TEXT,name TEXT,ts INTEGER,PRIMARY KEY(id,num))').run()
 const now=Date.now()
 if(['/join','/info'].includes(u.pathname)){
 const l=await sql('SELECT title,ends FROM lessons WHERE id=?',String(id)).first()
 if(!l||l.ends<=now)return reply('签到已结束或二维码无效',410)
 if(u.pathname==='/info')return reply(l)
 if(typeof name!=='string'||!name.trim()||name.length>32||!/^\w[\w-]{0,31}$/.test(String(num))||typeof num!=='string')return reply('请填写姓名和有效学号',400)
 const r=await sql('INSERT OR IGNORE INTO marks SELECT id,?,?,? FROM lessons WHERE id=? AND ends>?',num.toUpperCase(),name.trim(),now,id,now).run()
 return r.meta.changes?reply({ts:now}):reply('该学号已签到或签到已结束',409)
 }
 if(!/^[a-f0-9-]{36}$/.test(key))return reply('请使用教师管理链接',403)
 const owner=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)))).join('-')
 if(u.pathname==='/create'){
 if(typeof title!=='string'||!title.trim()||title.length>50||![2,5,10,15,30,60].includes(minutes))return reply('课程或时长无效',400)
 const uid=crypto.randomUUID()
 await sql('INSERT INTO lessons VALUES(?,?,?,?,?)',uid,owner,title,now+minutes*60000,now).run()
 return reply({id:uid})
 }
 if(u.pathname==='/close')await sql('UPDATE lessons SET ends=min(ends,?) WHERE id=? AND owner=?',now,id,owner).run()
 const list=(await sql('SELECT id,title,ends,started FROM lessons WHERE owner=? ORDER BY started DESC',owner).all()).results
 const current=list.find(x=>x.id===id)||list[0]
 if(!current)return reply({list})
 const rows=(await sql('SELECT num,name,ts FROM marks WHERE id=? ORDER BY ts DESC',current.id).all()).results
 const link=(u.origin)+'/?join='+current.id
 const m=QR.create(link).modules
 return reply({list,current,rows,link,now,qr:Array.from(m.data),size:m.size})
}}
