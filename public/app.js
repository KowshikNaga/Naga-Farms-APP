'use strict';
const $=s=>document.querySelector(s), panel=$('#panel'), modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unit=(n,kind)=>kind==='Curd'?(n===1000?'1 kg':n+' g'):(n===1000?'1 L':n+' ml');
let shop={products:[]}, filter='All', cart=[], pending='', timer;
try{pending=sessionStorage.nfRequest||'';cart=JSON.parse(localStorage.nfCart||'[]');if(!Array.isArray(cart))cart=[];}catch{cart=[];}
const prefs=new Map();
async function api(path,body){
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Request failed');return result;
}
function error(e){if(modal.open)$('#error').textContent=e.message;else toast(e.message);}
function guarded(fn){return async e=>{try{await fn(e);}catch(err){error(err);}};}
function toast(s){$('#toast').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3200);}
function show(title,html){$('#title').textContent=title;panel.innerHTML=html;$('#error').textContent='';if(!modal.open)modal.showModal();}
function save(){try{localStorage.nfCart=JSON.stringify(cart);}catch{}$('#count').textContent=cart.reduce((s,l)=>s+l.qty,0);}
function editCart(){pending='';try{sessionStorage.removeItem('nfRequest');}catch{}save();}
function formData(form){return Object.fromEntries(new FormData(form));}
function bindForm(id,fn){$(id).onsubmit=guarded(async e=>{e.preventDefault();const f=e.currentTarget,btn=f.querySelector('[type=submit]');btn.disabled=true;try{await fn(formData(f));}finally{btn.disabled=false;}});}
function btn(label,attr='',cls=''){return '<button class="'+cls+'" '+attr+'>'+esc(label)+'</button>';}
function product(id){return shop.products.find(p=>p.id===id);}
function price(p,n){return Math.round(p.rate*n/1000);}
function add(id,size,daily,qty=1){
 const p=product(id);if(!p)throw Error('Product unavailable.');
 if(cart.length&&cart[0].daily!==daily)throw Error('Checkout daily and one-time deliveries separately.');
 const used=cart.filter(x=>x.id===id).reduce((a,x)=>a+x.size*x.qty,0);
 if(used+size*qty>p.stock)throw Error('Not enough stock for this pack.');
 const l=cart.find(l=>l.id===id&&l.size===size);if((l?.qty||0)+qty>99)throw Error('Maximum 99 packs per line.');
 if(l)l.qty+=qty;else cart.push({id,size,qty,daily});editCart();
}
function products(){
 const list=shop.products.filter(p=>filter==='All'||p.kind===filter);
 $('#products').innerHTML=list.map(p=>{
  const [size,daily]=prefs.get(p.id)||[500,false],status=p.stock>=size?'In stock':p.stock>=100?'Choose a smaller pack':'Sold out';
  return `<article class="card" data-id="${esc(p.id)}"><img loading="lazy" src="images/${p.kind.toLowerCase()}.webp" alt="${esc(p.kind)} at the dairy counter"><div class="body"><span class="stock">${status}</span><h3>${esc(p.name)}</h3><label>Pack size<select class="size">${[100,250,500,1000].map(n=>'<option value="'+n+'" '+(n===size?'selected':'')+'>'+unit(n,p.kind)+'</option>').join('')}</select></label><label>Frequency<select class="freq"><option>Once</option><option ${daily?'selected':''}>Daily</option></select></label><div class="line"><strong>₹${price(p,size)}</strong>${btn('Add to basket','data-add '+(p.stock<size?'disabled':''),'solid')}</div></div></article>`;
 }).join('');
}
$('#products').onchange=e=>{const c=e.target.closest('.card');prefs.set(c.dataset.id,[+c.querySelector('.size').value,c.querySelector('.freq').value==='Daily']);products();};
$('#products').onclick=guarded(e=>{if(!e.target.closest('[data-add]'))return;const c=e.target.closest('.card');add(c.dataset.id,+c.querySelector('.size').value,c.querySelector('.freq').value==='Daily');toast('Added to your basket');});
$('#filters').onclick=e=>{if(e.target.tagName!=='BUTTON')return;filter=e.target.textContent;for(const b of $('#filters').children)b.setAttribute('aria-pressed',String(b===e.target));products();};
async function load(){shop=await api('shop');$('#account').textContent=shop.user?'My orders':'Account';products();save();$('#analytics').hidden=!shop.ga||!!window.gtag;}
function basket(){
 show('Your basket',cart.length?cart.map((l,i)=>{const p=product(l.id);return `<div class="box line"><div><b>${esc(p?.name||'Unavailable')}</b><br>${unit(l.size,p?.kind)} · ${l.daily?'Daily':'Once'} · ₹${p?price(p,l.size)*l.qty:0}</div><div>${btn('−','data-minus="'+i+'" aria-label="Decrease quantity"')}　${l.qty}　${btn('+','data-plus="'+i+'" aria-label="Increase quantity"')}</div></div>`;}).join('')+`<h3>Total ₹${cart.reduce((s,l)=>s+(product(l.id)?price(product(l.id),l.size)*l.qty:0),0)}</h3>${btn('Continue to checkout','id="next"','solid')}`:'<p>Your basket is empty.</p><a href="#shop" id="browse">Browse the dairy shop ↓</a>');
 if(!cart.length){$('#browse').onclick=()=>modal.close();return;}
 panel.querySelectorAll('[data-minus]').forEach(b=>b.onclick=()=>{let i=+b.dataset.minus;if(!--cart[i].qty)cart.splice(i,1);editCart();basket();});
 panel.querySelectorAll('[data-plus]').forEach(b=>b.onclick=guarded(()=>{const l=cart[+b.dataset.plus];add(l.id,l.size,l.daily);basket();}));
 $('#next').onclick=()=>shop.user?checkout():login(false,checkout);
}
function login(register=false,after=account){
 show(register?'Create an account':'Customer sign in',`<form id="auth">${register?'<label>Name<input name="name" required maxlength="60"></label>':''}<label>Mobile number<input name="phone" type="tel" pattern="[0-9]{10}" maxlength="10" required></label><label>Password<input name="password" type="password" autocomplete="${register?'new-password':'current-password'}" minlength="8" maxlength="128" required></label><button type="submit" class="solid">${register?'Create account':'Sign in'}</button></form>${btn(register?'Already registered? Sign in':'New customer? Create an account','id="switch"')}`);
 $('#switch').onclick=()=>login(!register,after);
 bindForm('#auth',async b=>{await api(register?'register':'login',b);await load();await after();});
}
function checkout(){
 const daily=cart[0].daily;show('Delivery & payment',`<p>${daily?'Daily delivery, billed separately by cash on delivery. Pause anytime under My orders.':'One-time order for tomorrow.'}</p><form id="checkout"><label>Delivery address<textarea required minlength="5" maxlength="250" name="address">${esc(shop.user.address)}</textarea></label><label><input required name="coverage" type="checkbox"> My address is within 10 km of the farm.</label><label>Delivery window<select name="slot"><option value="Morning">Morning · 7–9 AM</option><option value="Evening">Evening · 5–7 PM</option></select></label><label>Payment<select name="method">${(daily?['COD']:['COD','UPI','Card','Wallet']).map(v=>'<option value="'+v+'">'+(v==='COD'?'Cash on delivery':v)+'</option>').join('')}</select></label><p class="small">${shop.gateway?'Online choices open a Razorpay test payment link. Available methods depend on the merchant account.':'Online methods simulate payment locally. Use sample customer details.'}</p><label><input name="sms" type="checkbox"> SMS order updates</label><label><input name="wa" type="checkbox"> WhatsApp order updates</label><button class="solid" type="submit">Place demo order</button></form>`);
 bindForm('#checkout',async b=>{pending=pending||crypto.randomUUID();try{sessionStorage.nfRequest=pending;}catch{}const o=await api('order',{...b,coverage:!!b.coverage,items:cart,daily,request:pending});cart=[];editCart();await load();await account();toast('Order placed · '+o.id);});
}
async function account(){
 if(!shop.user)return login();
 const a=await api('account');
 show('My orders',`<p>${esc(shop.user.name)} · ${esc(shop.user.phone)}</p>`+(a.orders.length?a.orders.map((o,i)=>`<div class="box"><b>${esc(o.id)} · ${esc(o.status)}</b><p>${o.items.map(l=>esc(l.name)+' '+unit(l.size,product(l.id)?.kind)+' × '+l.qty).join(', ')}</p><p>₹${o.total} · ${esc(o.method)} · ${o.day} · ${esc(o.slot)}</p>${o.status==='Awaiting payment'?(o.url?'<a target="_blank" rel="noopener" href="'+esc(o.url)+'">Open test checkout ↗</a>　':'')+btn('Refresh payment','data-pay="'+i+'"'):btn('Order again','data-repeat="'+i+'"')}</div>`).join(''):'<p>Your first order will appear here.</p>')+a.plans.map((p,i)=>`<div class="box"><b>Daily delivery · ${p.active?'Active':'Paused'}</b><p>${JSON.parse(p.items).map(l=>esc(l.name)+' × '+l.qty).join(', ')} · ${esc(p.slot)}</p><p>Next scheduled date: ${p.next} · ${esc(p.notice)}</p>${btn(p.active?'Pause':'Resume','data-plan="'+i+'"')}</div>`).join('')+btn('Sign out','id="logout"'));
 panel.querySelectorAll('[data-repeat]').forEach(b=>b.onclick=guarded(()=>{const before=structuredClone(cart);try{for(const l of a.orders[b.dataset.repeat].items)add(l.id,l.size,false,l.qty);}catch(e){cart=before;editCart();throw e;}basket();}));
 panel.querySelectorAll('[data-pay]').forEach(b=>b.onclick=guarded(async()=>{await api('payment',{id:a.orders[b.dataset.pay].id});await account();}));
 panel.querySelectorAll('[data-plan]').forEach(b=>b.onclick=guarded(async()=>{const p=a.plans[b.dataset.plan];await api('plan',{id:p.id,active:!p.active});await account();}));
 $('#logout').onclick=guarded(logout);
}
async function logout(){await api('logout',{});await load();modal.close();}
$('#account').onclick=guarded(account);$('#basket').onclick=basket;$('#close').onclick=()=>modal.close();
async function owner(){
 if(!shop.admin){show('Owner sign in','<form id="ownerLogin"><label>Owner password<input type="password" name="password" required></label><button class="solid" type="submit">Open farm desk</button></form>');bindForm('#ownerLogin',async b=>{await api('owner',b);await load();await owner();});return;}
 const a=await api('admin');
 show('Farm desk',`<p>${a.orders.length} orders · ${a.customers.length} customers</p><details open><summary>Orders & delivery rounds</summary>${a.orders.map(o=>{const next={Confirmed:'Packed',Packed:'Out for delivery','Out for delivery':'Delivered'}[o.status];return `<div class="box"><b>${esc(o.id)} · ${esc(o.status)}</b><p>${esc(a.customers.find(c=>c.id===o.uid)?.name)} · ${o.day} · ${esc(o.slot)} · ₹${o.total} · ${esc(o.method)}</p><p>${esc(o.address)}</p><small>${o.items.map(l=>esc(l.name)+' '+unit(l.size,product(l.id)?.kind)+' × '+l.qty).join(', ')}</small><p>${next?btn('Mark '+next,'data-order="'+esc(o.id)+'" data-stage="'+next+'"'):''}</p></div>`;}).join('')||'<p>No orders yet.</p>'}</details><details><summary>Products, prices & stock</summary><form id="item"><label>Product<select name="id" id="pick"><option value="">Add product</option>${shop.products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('')}</select></label><label>Name<input name="name" required maxlength="100"></label><label>Category<select name="kind"><option>Milk</option><option>Curd</option><option>Ghee</option></select></label><label>Price per litre or kg (₹)<input type="number" name="rate" min="10" max="10000" required></label><label>Available ml or grams<input type="number" name="stock" min="0" max="10000000" required></label><button type="submit">Save product</button></form></details><details><summary>Customer directory</summary>${a.customers.map((c,i)=>'<form class="box customer" data-n="'+i+'"><b>'+esc(c.phone)+'</b><label>Name<input required name="name" value="'+esc(c.name)+'"></label><label>Default address<input required name="address" value="'+esc(c.address)+'"></label><button>Save customer</button></form>').join('')||'<p>No customers yet.</p>'}</details><details><summary>Notification log</summary>${a.notices.map(n=>'<p>'+esc(n.oid+' · '+n.channel+' · '+n.detail+' · '+n.state)+'</p>').join('')||'<p>No opted-in order updates yet.</p>'}</details>${btn('Sign out','id="logout"')}`);
 $('#pick').onchange=()=>{const p=product($('#pick').value)||{name:'',kind:'Milk',rate:'',stock:''};for(const k of ['name','kind','rate','stock'])$('#item').elements[k].value=p[k];};
 bindForm('#item',async b=>{await api('admin/product',{...b,rate:+b.rate,stock:+b.stock});await load();await owner();toast('Product saved');});
 panel.querySelectorAll('[data-order]').forEach(b=>b.onclick=guarded(async()=>{await api('admin/delivery',{id:b.dataset.order,status:b.dataset.stage});await owner();}));
 panel.querySelectorAll('.customer').forEach(f=>f.onsubmit=guarded(async e=>{e.preventDefault();await api('admin/customer',{...formData(f),id:a.customers[f.dataset.n].id});toast('Customer saved');}));
 $('#logout').onclick=guarded(logout);
}
$('#owner').onclick=guarded(owner);
$('#share').onclick=()=>{const local=location.protocol==='file:'||['localhost','127.0.0.1','0.0.0.0'].includes(location.hostname);const url=shop.share||(local?'':location.origin+'/#shop');const msg='Naga Farms · Milk, curd and ghee in Konayagaripalli. Morning and evening delivery within 10 km. '+(url||'Contact the farm: https://wa.me/916303940164');window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank','noopener');};
$('#analytics').onclick=()=>{if(!shop.ga)return;window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments);};gtag('js',new Date());gtag('config',shop.ga);const s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(shop.ga);document.head.append(s);$('#analytics').hidden=true;toast('Analytics enabled for this visit');};
$('#mapLoad').onclick=()=>{const frame=document.createElement('iframe');frame.src='https://maps.google.com/maps?q=Konayagaripalli%20516107%20Andhra%20Pradesh&output=embed';frame.title='Konayagaripalli postal area map';frame.style.cssText='width:100%;height:230px;border:0';$('#mapFrame').replaceChildren(frame);$('#mapLoad').hidden=true;};
if (location.protocol === 'file:') {
  shop.products = previewProducts;
  products();
  save();
  const banner = document.createElement('p');
  banner.className = 'preview-note';
  banner.textContent = 'Local preview · Sample prices and stock. Start the server to sign in and place orders.';
  document.querySelector('#shop .grid').before(banner);
  const runHelp = () => show('Run the full shop',
    '<p>This file previews the shop. Open your deployed Cloudflare Worker URL to sign in, order or manage deliveries.</p><p>For local testing, open a terminal beside <code>wrangler.jsonc</code>, run <code>npm ci</code> and then <code>npm run dev</code>. Open the address Wrangler prints.</p>');
  $('#account').onclick = runHelp;
  $('#owner').onclick = runHelp;
  panel.addEventListener('click', event => {
    if (event.target.closest('#next')) {event.stopImmediatePropagation(); runHelp();}
  }, true);
} else {
  load().catch(() => toast('Start the Naga Farms server to load ordering.'));
}
