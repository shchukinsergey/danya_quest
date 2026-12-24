const http = require('node:http')
const fs = require('node:fs')
const { createHash, timingSafeEqual } = require('node:crypto')
const path = require('node:path')
const digest = value => createHash('sha256').update(value).digest()
const expected = process.env.MONITOR_KEY ? digest(process.env.MONITOR_KEY) : Buffer.from('99c7445de6920d4a6a7c7fe58011530177b396457761aa336e1cac9045f9ba0d','hex')
const dir = process.env.QUEST_DATA || '/data'
const file = path.join(dir,'quest-stages-v1.json')
const pages = { '/':fs.readFileSync('index.html'), '/monitor':fs.readFileSync('monitor.html') }
const age = 72*3600000
let records = new Map()
try {
  const values = JSON.parse(fs.readFileSync(file,'utf8'))
  records = new Map(values.filter(x=>x.time>Date.now()-age).map(x=>[x.id,x]))
} catch(e) { if(e.code!=='ENOENT') console.warn('Stage storage unavailable') }
function persist(){
  try {
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(file+'.tmp',JSON.stringify([...records.values()]),{mode:0o600})
    fs.renameSync(file+'.tmp',file)
  } catch { console.warn('Using volatile stage storage') }
}
function expire(){
  const before=records.size
  for(const [id,item] of records)if(item.time<Date.now()-age)records.delete(id)
  if(records.size!==before)persist()
}
setInterval(expire,3600000).unref()
const limits = [0,0,0,3,6,0,0,7,0,0,0,15,5,0,0,12,0,0,0]
let quota=180
setInterval(()=>quota=180,60000).unref()
http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  function send(status,data='',type='text/plain'){
    res.writeHead(status,{'Content-Type':type+'; charset=utf-8'})
    res.end(data)
  }
  try{
    const url=req.url.split('?')[0]
    if(req.method==='GET'||req.method==='HEAD'){
      const route=url==='/index.html'?'/':url
      if(Object.hasOwn(pages,route))return send(200,pages[route],'text/html')
      if(route==='/api/progress'){
        const auth=req.headers.authorization||''
        if(!auth.startsWith('Bearer ')||!timingSafeEqual(expected,digest(auth.slice(7))))return send(401)
        expire()
        return send(200,JSON.stringify([...records.values()].map(({id,...r})=>({...r,code:id.slice(0,6)}))),'application/json')
      }
    }
    if(req.method!=='POST'||url!=='/api/stage')return send(404)
    if(req.headers['content-type']!=='application/json'||req.headers['sec-fetch-site']==='cross-site')return send(403)
    if(quota--<=0)return send(429)
    let body=''
    for await(const part of req){body+=part;if(body.length>256)return send(413)}
    const {id,stage,count}=JSON.parse(body)
    if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||!Number.isInteger(stage)||stage<0||stage>=limits.length||
       !Number.isInteger(count)||count<0||count>limits[stage])return send(400)
    const old=records.get(id)
    if(!old&&records.size>=150)return send(429)
    if(!old||stage!==old.stage||count!==old.count){
      records.set(id,{id,stage,count,furthest:Math.max(stage,old?.furthest||0),time:Date.now()})
      persist()
    }
    send(204)
  }catch{send(400)}
}).listen(Number(process.env.PORT||80),'0.0.0.0')
