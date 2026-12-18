export default String.raw`<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>点到 · 课堂签到</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#172847;font:16px system-ui,sans-serif}header{background:white;border-bottom:1px solid #e3e9f1}nav,main{max-width:1040px;margin:auto;padding:0 22px}nav,.line{display:flex;align-items:center;justify-content:space-between;gap:12px}nav{height:74px}strong{font-size:22px}i{display:inline-block;background:#145bec;color:white;border-radius:12px;padding:4px 10px;margin-right:10px}main{padding-top:5vh;padding-bottom:40px}section{background:white;border:1px solid #e1e7ef;border-radius:22px;padding:28px;margin-top:20px;box-shadow:0 8px 24px #23467507}h1{font-size:30px;margin:10px 0;overflow-wrap:anywhere}p,small,label{color:#62718a;line-height:1.7}input,select,button{font:inherit;border-radius:11px;padding:12px 16px;border:1px solid #dbe2ee;background:white;color:inherit;max-width:100%}input,select{width:100%;margin:8px 0 20px}button{cursor:pointer;color:#1553c8;font-weight:600}button:hover{filter:brightness(.94)}.primary{background:#135cee;color:white;border:none;width:100%;padding:15px}#formBox{max-width:510px;margin:4vh auto}#hero{background:#184ede;color:white;position:relative;overflow:hidden;padding:30px;border-radius:18px;margin:-16px -16px 24px}#hero:after{content:'✓';font:bold 130px system-ui;position:absolute;right:-10px;top:-24px;transform:rotate(-12deg);opacity:.14;border:16px solid;border-radius:50%;line-height:1}#hero small{color:#deedff}#grid{display:grid;grid-template-columns:4fr 6fr;gap:22px}.center{text-align:center}canvas{width:100%;max-width:290px;image-rendering:pixelated}#timer,b{color:#145bec;font-size:26px;font-variant-numeric:tabular-nums}article{display:grid;grid-template-columns:1fr 1fr auto;gap:10px;padding:16px 0;border-bottom:1px solid #edf1f6;overflow-wrap:anywhere}#msg{color:#be431b;text-align:center}#history{max-width:65%;margin:0}button{white-space:nowrap}[hidden]{display:none!important}@media(max-width:720px){#grid{display:block}section{padding:20px}main{padding:18px 14px}button{padding:10px}h1{font-size:25px}}
</style>
<header><nav><strong><i>✓</i>点到</strong><small id="role">教师工作台</small></nav></header>
<main><div id="msg" role=alert></div>
<section id=formBox><div id=hero><small id=tag>课堂考勤</small><h1 id=heading>发起课堂签到</h1></div>
<form id=f><div id=teach><label>课程名称<input id=course placeholder="例如：高等数学 · 一班" maxlength=50></label><label>签到时长<select id=duration><option value=2>2 分钟</option><option selected value=5>5 分钟</option><option value=10>10 分钟</option><option value=15>15 分钟</option><option value=30>30 分钟</option><option value=60>60 分钟</option></select></label></div>
<div hidden id=student><label>姓名<input id=person maxlength=32 autocomplete=name></label><label>学号<input id=numberBox maxlength=32 placeholder="请输入完整学号"></label><p>提交后，本次课程的教师可查看你的姓名、学号和签到时间。</p></div>
<button class=primary id=submitBtn>生成签到二维码</button></form><p id=hint>学生用手机相机扫码即可签到。请收藏当前教师网址，换设备可用它查看记录，切勿分享。</p><button hidden id=back>返回记录</button></section>
<div hidden id=dashboard><div class=line><select id=history></select><button id=add>＋ 发起签到</button></div>
<div id=grid><section class=center><h1 id=lesson></h1><div id=timer></div><canvas id=code></canvas><p id=guide>请使用手机相机或微信扫码签到</p><div class=line><button id=copy>复制学生链接</button><button id=stop>结束签到</button></div></section>
<section><div class=line><strong>已签到 <b id=count></b> 人</strong><button id=download>导出 CSV</button></div><p id=status></p><article><small>姓名</small><small>学号</small><small>签到时间</small></article><div id=records></div></section></div></div></main>
<script>
const $=x=>document.getElementById(x),join=new URLSearchParams(location.search).get('join')
let key,id,data,remaining,busy=false
async function api(path,extra={}){
 const r=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,key,...extra})})
 const v=await r.json();if(!r.ok)throw Error(v);$('msg').textContent='';return v
}
function error(e){$('msg').textContent=e.message||'连接失败，请重试'}
function show(form){$('formBox').hidden=!form;$('dashboard').hidden=form}
function tick(){
 const left=Math.max(0,Math.ceil((remaining-Date.now())/1000))
 $('timer').textContent=left?'剩余 '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'签到已结束'
 for(const x of ['code','guide','copy','stop'])$(x).hidden=!left
}
async function refresh(){
 if(busy)return
 busy=true
 try{
 const d=await api('list');if(!d.current)return
 data=d;id=d.current.id;show(false)
 $('lesson').textContent=d.current.title
 $('history').replaceChildren(...d.list.map(x=>new Option(x.title+' · '+new Date(x.started).toLocaleString(),x.id,false,x.id===id)))
 remaining=Date.now()+d.current.ends-d.now;tick()
 const c=$('code'),n=d.size;c.width=c.height=(n+8)*8
 const ctx=c.getContext('2d');ctx.fillStyle='#0d1d3e';d.qr.forEach((v,i)=>{if(v)ctx.fillRect((i%n+4)*8,(Math.floor(i/n)+4)*8,8,8)})
 $('count').textContent=d.rows.length
 $('status').textContent=d.rows.length?'最近同步 '+new Date().toLocaleTimeString():'等待学生扫码签到'
 $('records').replaceChildren(...d.rows.map(r=>{
 const row=document.createElement('article')
 for(const x of [r.name,r.num,new Date(r.ts).toLocaleTimeString('zh-CN',{hour12:false})]){const s=document.createElement('span');s.textContent=x;row.append(s)}
 return row}))
 }catch(e){error(e)}finally{busy=false}
}
$('f').onsubmit=async e=>{
 e.preventDefault();$('submitBtn').disabled=true
 try{if(join){
 const r=await api('join',{id:join,name:$('person').value.trim(),num:$('numberBox').value.trim()})
 $('f').hidden=true;$('hint').textContent='✓ 签到成功 · '+new Date(r.ts).toLocaleString()
 }else{
 id=(await api('create',{title:$('course').value.trim(),minutes:+$('duration').value})).id;await refresh()
 }}catch(e){error(e)}finally{$('submitBtn').disabled=false}
}
$('stop').onclick=async()=>{if(confirm('确定结束此次签到？'))try{await api('close');await refresh()}catch(e){error(e)}}
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(data.link);$('copy').textContent='已复制';setTimeout(()=>$('copy').textContent='复制学生链接',1400)}catch{prompt('复制学生链接',data.link)}}
$('download').onclick=()=>{
 const lines=[['课程','姓名','学号','签到时间'],...data.rows.map(r=>[data.current.title,r.name,r.num,new Date(r.ts).toLocaleString()])]
 const csv=lines.map(row=>row.map((x,i)=>'"'+(i===2||/^\s*[=+@-]/.test(x)?"'":"")+x.replaceAll('"','""')+'"').join(',')).join('\r\n')
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'}));a.download='课堂签到.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
$('history').onchange=e=>{if(!busy){id=e.target.value;refresh()}}
$('add').onclick=()=>{if(!busy){show(true);$('back').hidden=false}}
$('back').onclick=()=>refresh()
if(join!==null){
 $('role').textContent='学生签到';$('tag').textContent='课堂签到';$('teach').hidden=true;$('student').hidden=false;$('heading').textContent='正在确认课程';$('submitBtn').textContent='确认签到';$('hint').textContent='';$('f').hidden=true
 api('info',{id:join}).then(d=>{$('heading').textContent=d.title;$('f').hidden=false}).catch(e=>$('heading').textContent=e.message)
}else{
 key=location.hash.slice(1)||localStorage.teacher||Array.from(crypto.getRandomValues(new Uint8Array(18)),x=>x.toString(16).padStart(2,'0')).join('')
 localStorage.teacher=key;location.hash=key;refresh()
 setInterval(()=>{if(!$('dashboard').hidden)refresh()},3000);setInterval(()=>{if(data)tick()},500)
}
</script></html>`
