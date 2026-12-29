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
const menu=read('data/menu.json',null)||read('menu.json',[]), orders=read('data/orders.json',[]);
const cfg={name:'QISSA',bg:'#faf6ec',ink:'#141c27',btn:'#faf6ec',btnText:'#141c27',radius:4,add:'Add',place:'Place order',ask:'Ask',logo:'',art:{},...read('data/settings.json',{})};
const ADMIN=E.ADMIN_PIN||String(crypto.randomInt(10000000,99999999));
let secret=read('data/secret.json',null);
if(!secret){secret=crypto.randomBytes(32).toString('hex');save('data/secret.json',secret)}
const key=t=>crypto.createHmac('sha256',secret).update('table:'+t).digest('hex').slice(0,16);
const validTable=b=>Number.isInteger(b.table)&&b.table>0&&b.table<=TABLES&&b.key===key(b.table);
const hits=new Map();
const limited=(k,max)=>{const now=Date.now(),a=(hits.get(k)||[]).filter(t=>now-t<60000);a.push(now);hits.set(k,a);return a.length>max};
const send=(res,code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(type==='application/json'?JSON.stringify(body):body)};
const body=(req,max=20000)=>new Promise((ok,no)=>{let s='';req.on('data',c=>{s+=c;if(s.length>max){no(Error('Too large'));req.destroy()}});req.on('end',()=>{try{ok(JSON.parse(s||'{}')||{})}catch{no(Error('Bad JSON'))}})});

async function assistant(msg){
  const avail=menu.filter(m=>m.available!==false);
  if(E.ANTHROPIC_API_KEY){
    try{
      const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',signal:AbortSignal.timeout(20000),
        headers:{'x-api-key':E.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
        body:JSON.stringify({model:'claude-haiku-5-5',max_tokens:1000,messages:[{role:'user',content:msg}],
          system:'You are the QISSA menu assistant. Recommend only from this menu, with prices in ৳, in under 70 words, in the guest\'s language. Never guarantee allergen safety; tell guests with allergies to ask staff. Menu: '+JSON.stringify(avail)})});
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
 if(M==='GET'&&['/','/staff','/admin'].includes(p))return send(res,200,fs.readFileSync(file(p==='/'?'index.html':p.slice(1)+'.html')),'text/html');
    if(M==='GET'&&p==='/api/settings')return send(res,200,cfg);
    if(M==='GET'&&/^\/img\/[a-f0-9-]+\.jpg$/.test(p)){res.writeHead(200,{'Content-Type':'image/jpeg'});return res.end(fs.readFileSync(file('data'+p)))}if(M==='GET'&&p==='/api/menu')return send(res,200,menu);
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
    if(p.startsWith('/api/admin/')){
      if((hits.get('A'+ip)||[]).filter(t=>Date.now()-t<60000).length>=10)return send(res,429,{error:'Locked for a minute.'});
      if(req.headers['x-pin']!==ADMIN){limited('A'+ip,10);return send(res,401,{error:'Wrong admin PIN'})}
      const [,,,what,id]=p.split('/'), str=(v,n=80)=>String(v||'').slice(0,n), img=v=>/^\/img\/[a-f0-9-]+\.jpg$/.test(v)?v:'';
      if(M==='GET')return send(res,200,{menu,cfg,orders:orders.slice(-100).reverse()});
      const b=M==='DELETE'?{}:await body(req,2e6);
      if(what==='image'){
        const d=String(b.data).split('data:image/jpeg;base64,')[1];
        if(!d)return send(res,400,{error:'Bad image'});
        const n=crypto.randomUUID()+'.jpg';fs.mkdirSync(file('data/img'),{recursive:true});fs.writeFileSync(file('data/img/'+n),Buffer.from(d,'base64'));
        return send(res,200,{url:'/img/'+n});
      }
      if(what==='menu'){
        const list=(b.menu||[]).map(m=>({id:str(m.id)||crypto.randomUUID(),name:str(m.name).trim(),cat:str(m.cat).trim()||'Other',desc:str(m.desc,200),price:+m.price,veg:!!m.veg,available:!!m.available,image:img(m.image)}));
        if(!list.length||list.some(m=>!m.name||!(m.price>0)))return send(res,400,{error:'Every dish needs a name and a price.'});
        menu.splice(0,menu.length,...list);save('data/menu.json',menu);return send(res,200,{ok:1});
      }
      if(what==='settings'){
        for(const k of ['name','add','place','ask'])if(b[k])cfg[k]=str(b[k],30);
        for(const k of ['bg','ink','btn','btnText'])if(/^#[0-9a-f]{6}$/i.test(b[k]))cfg[k]=b[k];
        cfg.radius=Math.min(30,Math.max(0,+b.radius||0));cfg.logo=img(b.logo);
        cfg.art=Object.fromEntries(Object.entries(b.art||{}).filter(([,v])=>img(v)));
        save('data/settings.json',cfg);return send(res,200,cfg);
      }
      const i=orders.findIndex(o=>o.id===id);
      if(what!=='orders'||i<0)return send(res,404,{error:'Not found'});
      if(M==='DELETE')orders.splice(i,1);
      else{
        const o=orders[i], items=o.items.map((x,j)=>({...x,qty:Math.floor(+b.qty?.[j])})).filter(x=>x.qty>0&&x.qty<=20);
        if(!items.length||!['new','cooking','ready','served','cancelled'].includes(b.status))return send(res,400,{error:'Keep at least one item, or delete the order.'});
        Object.assign(o,{items,status:b.status,total:items.reduce((t,x)=>t+x.price*x.qty,0)});
      }
      save('data/orders.json',orders);return send(res,200,{ok:1});
    }
    if(p.startsWith('/api/staff/')){
      if((hits.get('p'+ip)||[]).filter(t=>Date.now()-t<60000).length>=10)return send(res,429,{error:'Locked for a minute.'});
      if(req.headers['x-pin']!==PIN){limited('p'+ip,10);return send(res,401,{error:'Wrong PIN'})}
      const [,,,what,id]=p.split('/');
      if(M==='GET'&&what==='orders')return send(res,200,{orders:orders.slice(-100).reverse(),menu});
      if(M==='GET'&&what==='qr')return send(res,200,await Promise.all(Array.from({length:TABLES},async(_,i)=>{const t=i+1,url=`${BASE}/?t=${t}&k=${key(t)}`;return{table:t,url,svg:await QRCode.toString(url,{type:'svg',margin:2})}})));
      if(M==='PATCH'){
        const b=await body(req);
        const x=(what==='orders'?orders:menu).find(v=>String(v.id)===id);
        if(!x)return send(res,404,{error:'Not found'});
        if(what==='orders'){if(!['new','cooking','ready','served','cancelled'].includes(b.status))return send(res,400,{error:'Bad status'});x.status=b.status;save('data/orders.json',orders)}
        else{x.available=!!b.available;save('data/menu.json',menu)}
        return send(res,200,x);
      }
    }
    send(res,404,{error:'Not found'});
  }catch(e){console.error(e);if(!res.headersSent)send(res,400,{error:'Request failed'})}
}).listen(PORT,()=>console.log(`QISSA running\nStaff: ${BASE}/staff\nPIN: ${PIN}\nAdmin: ${BASE}/admin\nAdmin PIN: ${ADMIN}`));
