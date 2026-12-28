<!doctype html><title>EAZY menu</title>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;800&display=swap" rel="stylesheet">
<style>
:root{--ink:#10332e;--bg:#f3f8f5;--card:#fff;--hot:#ffb000;--line:#cfe0d8}
*{box-sizing:border-box}body{margin:0;font:16px/1.45 'Bricolage Grotesque',system-ui,sans-serif;background:var(--bg);color:var(--ink)}
header{background:var(--ink);color:#fff;padding:20px 16px}h1{margin:0;font-size:2.4rem;font-weight:800}
main{max-width:760px;margin:auto;padding:16px 16px 110px}
button,input,textarea{font:inherit;border-radius:10px;border:1px solid var(--line);padding:9px 14px;color:var(--ink);background:var(--card)}
button{cursor:pointer;font-weight:600}.hot{background:var(--hot);border-color:var(--hot);color:var(--ink)}
.row{display:flex;gap:10px;align-items:center;padding:14px 0;border-bottom:1px solid var(--line)}.grow{flex:1;min-width:0}
.chips{display:flex;gap:8px;overflow-x:auto;padding:10px 0}.chips button{white-space:nowrap}.on{background:var(--ink);color:#fff}
.box{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin:12px 0}
input,textarea{width:100%}
</style>

<style>#bar{position:fixed;bottom:0;left:0;right:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:var(--ink)}#bar button{width:100%}dialog{border:0;border-radius:16px;width:min(94vw,500px);color:var(--ink)}.food{font-size:2.2rem}</style>
<header><h1>EAZY</h1><div id="tbl"></div></header>
<main>
<div id="status"></div>
<div class="box"><b>Not sure what to eat?</b><div style="display:flex;gap:8px;margin-top:8px"><input id="q" maxlength="300" placeholder="Veg food under 200 taka"><button id="ask">Ask</button></div><div id="ans" aria-live="polite"></div></div>
<input id="search" placeholder="Search the menu" aria-label="Search the menu">
<div class="chips" id="chips"></div><div id="list"></div>
</main>
<div id="bar" hidden><button class="hot" id="open"></button></div>
<dialog id="cart"><h2>Your order</h2><div id="lines"></div><textarea id="note" maxlength="200" placeholder="Note for the kitchen (less spicy, no onion)"></textarea><p id="err" role="alert"></p><button class="hot" id="place">Place order</button> <button id="close">Back to menu</button></dialog>
<script>
const $=id=>document.getElementById(id),u=new URLSearchParams(location.search),table=+u.get('t'),key=u.get('k');
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let menu=[],cat='All',cart={},mine=[];
try{mine=JSON.parse(localStorage.getItem('eazy'+table))||[]}catch{}
$('tbl').textContent=table&&key?'Table '+table+'. Order here, pay at the counter.':'Scan the QR code on your table to order.';
async function api(url,data){const r=await fetch(url,data&&{method:'POST',body:JSON.stringify(data)});const j=await r.json();if(!r.ok)throw Error(j.error);return j}
const picked=()=>menu.filter(m=>cart[m.id]);
const stepper=m=>cart[m.id]?`<button data-id="${m.id}" data-d="-1" aria-label="Remove one">−</button><b>${cart[m.id]}</b><button data-id="${m.id}" data-d="1" aria-label="Add one">+</button>`:`<button data-id="${m.id}" data-d="1">Add</button>`;
function draw() {
  const categories = [
    'All',
    'Veg only',
    ...new Set(menu.map(m => m.cat).filter(Boolean))
  ];

  $('chips').innerHTML = categories.map(c =>
    `<button data-cat="${esc(c)}"
      class="${c === cat ? 'on' : ''}">
      ${esc(c)}
    </button>`
  ).join('');

  const s = $('search').value.toLowerCase();

  $('list').innerHTML = menu
    .filter(m =>
      (cat === 'All' ||
       (cat === 'Veg only' ? m.veg : m.cat === cat)) &&
      (m.name + ' ' + (m.desc || '')).toLowerCase().includes(s)
    )
    .map(m => `
      <div class="row">
        ${
          m.image
            ? `<img class="food-img"
                 src="${esc(m.image)}"
                 alt="${esc(m.name)}"
                 loading="lazy"
                 onerror="this.replaceWith(document.createTextNode('🍽️'))">`
            : `<span class="food">${esc(m.emoji || '🍽️')}</span>`
        }

        <div class="grow">
          <b>${esc(m.name)}</b><br>
          <small>${esc(m.desc || '')}</small><br>
          ৳${+m.price}
        </div>

        ${
          m.available === false
            ? '<small>Sold out</small>'
            : stepper(m)
        }
      </div>
    `).join('') || '<p>No dishes match. Clear the search.</p>';

  const p = picked();
  const n = p.reduce((a, m) => a + cart[m.id], 0);
  const total = p.reduce((a, m) => a + m.price * cart[m.id], 0);

  $('bar').hidden = !n;
  $('open').textContent = `View order (${n}) ৳${total}`;

  $('lines').innerHTML = p.map(m =>
    `<div class="row">
      <div class="grow">${esc(m.name)}<br>৳${m.price * cart[m.id]}</div>
      ${stepper(m)}
    </div>`
  ).join('') + `<p><b>Total ৳${total}</b></p>`;

  $('place').disabled = !n || !table || !key;
}
document.onclick=e=>{const b=e.target.closest('button');if(!b)return;const {id,d,cat:c}=b.dataset;
  if(id){cart[id]=Math.min(20,(cart[id]||0)+ +d);if(cart[id]<=0)delete cart[id];draw()}if(c){cat=c;draw()}};
$('search').oninput=draw;$('open').onclick=()=>$('cart').showModal();$('close').onclick=()=>$('cart').close();
$('place').onclick=async()=>{$('place').disabled=true;$('err').textContent='';
  try{const o=await api('/api/orders',{table,key,note:$('note').value,items:picked().map(m=>({id:m.id,qty:cart[m.id]}))});
    mine.push(o.id);try{localStorage.setItem('eazy'+table,JSON.stringify(mine))}catch{}
    cart={};$('note').value='';$('cart').close();draw();track();scrollTo(0,0)}
  catch(e){$('err').textContent=e.message;load();$('place').disabled=false}};
$('ask').onclick=async()=>{$('ans').textContent='Thinking…';try{$('ans').textContent=(await api('/api/ai',{table,key,message:$('q').value})).reply}catch(e){$('ans').textContent=e.message}};
const label={new:'Sent to kitchen',cooking:'Being cooked',ready:'Ready, coming to you',served:'Served',cancelled:'Cancelled. Please ask staff.'};
async function track(){const list=await Promise.all(mine.slice(-5).map(id=>api('/api/orders/'+id).catch(()=>null)));
  $('status').innerHTML=list.filter(o=>o&&Date.now()-o.time<432e5).map(o=>`<div class="box"><b>${label[o.status]}</b><br><small>${o.items.map(i=>i.qty+' × '+esc(i.name)).join(', ')}. ৳${o.total}</small></div>`).join('')}
async function load(){menu=await api('/api/menu');draw()}
load();track();setInterval(track,5000);
</script>
