const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os');
const QRCode=require('qrcode');
try{process.loadEnvFile()}catch{}
const E=process.env, PORT=E.PORT||3000, TABLES=+E.TABLES||10;
const PIN=E.STAFF_PIN||String(crypto.randomInt(100000,999999));
const lan=Object.values(os.networkInterfaces()).flat().find(i=>i.family==='IPv4'&&!i.internal);
const BASE=(E.BASE_URL||`http://${lan?lan.address:'localhost'}:${PORT}`).replace(/\/$/,'');
const file=n=>path.join(__dirname,n);
fs.mkdirSync(file('data'),{recursive:true});
const read=(n,d)=>{try{return JSON.parse(fs.readFileSync(file(n),'utf8'))}catch(e){if(e.code==='ENOENT')return d;throw e}};
const save=(n,v)=>{fs.writeFileSync(file(n+'.tmp'),JSON.stringify(v,null,1));fs.renameSync(file(n+'.tmp'),file(n))};
const menu=read('menu.json',[]), orders=read('data/orders.json',[]);
let secret=read('data/secret.json',null);
if(!secret){secret=crypto.randomBytes(32).toString('hex');save('data/secret.json',secret)}
const key=t=>crypto.createHmac('sha256',secret).update('table:'+t).digest('hex').slice(0,16);
const validTable=b=>Number.isInteger(b.table)&&b.table>0&&b.table<=TABLES&&b.key===key(b.table);
const hits=new Map();
const limited=(k,max)=>{const now=Date.now(),a=(hits.get(k)||[]).filter(t=>now-t<60000);a.push(now);hits.set(k,a);return a.length>max};
const send=(res,code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(type==='application/json'?JSON.stringify(body):body)};
const body=req=>new Promise((ok,no)=>{let s='';req.on('data',c=>{s+=c;if(s.length>20000){no(Error('Too large'));req.destroy()}});req.on('end',()=>{try{ok(JSON.parse(s||'{}')||{})}catch{no(Error('Bad JSON'))}})});

async function assistant(msg){
  const avail=menu.filter(m=>m.available!==false);
  if(E.ANTHROPIC_API_KEY){
    try{
      const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(20000),
        headers:{'x-api-key':E.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
        body:JSON.stringify({model:'claude-haiku-5-5',max_tokens:1000,messages:[{role:'user',content:msg}],
          system:'You are the EAZY menu assistant. Recommend only from this menu, with prices in ৳, in under 70 words, in the guest\'s language. Never guarantee allergen safety; tell guests with allergies to ask staff. Menu: '+JSON.stringify(avail)})});
      if(!r.ok)throw Error('API '+r.status+' '+await r.text());
      const text=(await r.json()).content.filter(c=>c.type==='text').map(c=>c.text).join('');
      if(text)return text;
    }catch(e){console.error(e.message)}
  }
  const budget=+(msg.match(/\d{2,5}/)||[])[0]||Infinity;
  const veg=/\bveg|vegetarian/i.test(msg)&&!/non.?veg/i.test(msg);
  const picks=avail.filter(m=>m.price<=budget&&(!veg||m.veg)).slice(0,3);
  return picks.length?'You could try: '+picks.map(m=>`${m.name} (৳${m.price})`).join(', '):'Nothing matches that. Try a higher budget.';
}

http.createServer(async(req,res)=>{
  try{
    const p=new URL(req.url,'http://x').pathname, M=req.method, ip=req.socket.remoteAddress;
    if(M==='GET'&&(p==='/'||p==='/staff'))return send(res,200,fs.readFileSync(file(p==='/'?'public/index.html':'public/staff.html')),'text/html');
    if(M==='GET'&&p==='/api/menu')return send(res,200,menu);
    if(M==='POST'&&p==='/api/orders'){
      const b=await body(req);
      if(!validTable(b))return send(res,403,{error:'Scan the QR code on your table to order.'});
      if(limited('o'+b.table,6))return send(res,429,{error:'Too many orders. Wait a minute.'});
      const items=(Array.isArray(b.items)?b.items:[]).map(i=>{const m=menu.find(x=>x.id===i?.id&&x.available!==false);
        return m&&Number.isInteger(i.qty)&&i.qty>0&&i.qty<=20?{id:m.id,name:m.name,price:m.price,qty:i.qty}:null});
      if(!items.length||items.includes(null))return send(res,400,{error:'An item is unavailable. Refresh the menu.'});
      const o={id:crypto.randomUUID(),table:b.table,items,note:String(b.note||'').slice(0,200),total:items.reduce((s,i)=>s+i.price*i.qty,0),status:'new',time:Date.now()};
      orders.push(o);save('data/orders.json',orders);return send(res,201,o);
    }
    if(M==='GET'&&p.startsWith('/api/orders/')){const o=orders.find(x=>x.id===p.slice(12));return o?send(res,200,o):send(res,404,{error:'Not found'})}
    if(M==='POST'&&p==='/api/ai'){
      const b=await body(req);
      if(!validTable(b))return send(res,403,{error:'Scan your table QR first.'});
      if(limited('a'+b.table,8))return send(res,429,{error:'Please wait a minute.'});
      return send(res,200,{reply:await assistant(String(b.message||'').slice(0,300))});
    }
    if(p.startsWith('/api/staff/')){
      if((hits.get('p'+ip)||[]).filter(t=>Date.now()-t<60000).length>=10)return send(res,429,{error:'Locked for a minute.'});
      if(req.headers['x-pin']!==PIN){limited('p'+ip,10);return send(res,401,{error:'Wrong PIN'})}
      const [,,,what,id]=p.split('/');
      if(M==='GET'&&what==='orders')return send(res,200,{orders:orders.slice(-100).reverse(),menu});
      if(M==='GET'&&what==='qr')return send(res,200,await Promise.all(Array.from({length:TABLES},async(_,i)=>{const t=i+1,url=`${BASE}/?t=${t}&k=${key(t)}`;return{table:t,url,svg:await QRCode.toString(url,{type:'svg',margin:2})}})));
      if(M==='PATCH'){
        const b=await body(req);
        const x=(what==='orders'?orders:menu).find(v=>v.id===id);
        if(!x)return send(res,404,{error:'Not found'});
        if(what==='orders'){if(!['new','cooking','ready','served','cancelled'].includes(b.status))return send(res,400,{error:'Bad status'});x.status=b.status;save('data/orders.json',orders)}
        else{x.available=!!b.available;save('menu.json',menu)}
        return send(res,200,x);
      }
    }
    send(res,404,{error:'Not found'});
  }catch(e){console.error(e);if(!res.headersSent)send(res,400,{error:'Request failed'})}
}).listen(PORT,()=>console.log(`EAZY running\nStaff: ${BASE}/staff\nPIN: ${PIN}`));
