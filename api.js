import {randomBytes,randomUUID,timingSafeEqual,createHash} from 'node:crypto';
export function api(store,providers,env){
const {all,one,run,tx,check,day,createOrder,enqueue}=store;
const {payLink,reconcile}=providers;
const digest=x=>createHash('sha256').update(x).digest('hex');
function session(res,uid){
 const token=randomBytes(32).toString('hex');
 run('INSERT INTO sessions VALUES(?,?,?)',digest(token),uid,Date.now()+86400000);
 res.set('Set-Cookie','nf='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400'+'; Secure');
}
async function hash(p,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256);
 return Buffer.from(bits).toString('hex');
}
function text(s,max=100){check(typeof s==='string'&&s.trim()&&s.length<=max,'Enter valid details.');return s.trim();}
const attempts=new Map();
function orders(uid){return (uid?all('SELECT * FROM orders WHERE uid=? ORDER BY rowid DESC',uid):all('SELECT * FROM orders ORDER BY rowid DESC')).map(o=>({...o,items:JSON.parse(o.items)}));}
return async function handle(req){
 const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 const send=(status,data)=>Response.json(data,{status,headers});
 try{
 const path=new URL(req.url).pathname;
 if(path==='/api/health')return send(200,{status:one('SELECT 1 AS ok').ok?'UP':'DOWN'});
 const token=(req.headers.get('Cookie')||'').match(/(?:^|; )nf=([a-f0-9]{64})(?:;|$)/)?.[1]||'';
 const uid=one('SELECT uid FROM sessions WHERE token=? AND expires>?',digest(token),Date.now())?.uid;
 const user=uid&&uid!=='admin'?one('SELECT id,name,phone,address FROM users WHERE id=?',uid):null;
 if(req.method==='GET'&&path==='/api/shop')return send(200,{products:all('SELECT * FROM products'),user,admin:uid==='admin',gateway:!!env.RZP_KEY,ga:/^G-[A-Z0-9]+$/.test(env.GA_ID||'')?env.GA_ID:'',share:env.PUBLIC_URL||''});
 if(req.method==='GET'&&path==='/api/account'&&user)return send(200,{orders:orders(uid),plans:all('SELECT * FROM plans WHERE uid=?',uid)});
 if(req.method==='GET'&&path==='/api/admin'&&uid==='admin')return send(200,{orders:orders(),customers:all('SELECT id,name,phone,address FROM users'),notices:all('SELECT * FROM notices ORDER BY id DESC LIMIT 60')});
 if(req.method!=='POST')return send(403,{error:'Sign in for access.'});
 check(req.headers.get('Content-Type')?.startsWith('application/json'),'JSON request required.');
 if(req.headers.get('Origin'))check(new URL(req.headers.get('Origin')).host===new URL(req.url).host,'Invalid origin.');
 const reader=req.body?.getReader();let raw='',size=0;
 const decoder=new TextDecoder();
 if(reader)for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;check(size<32000,'Request too large.');raw+=decoder.decode(chunk.value,{stream:true});}
 raw+=decoder.decode();
 const b=JSON.parse(raw||'{}');
 if(['/api/login','/api/register','/api/owner'].includes(path)){
  const k=req.headers.get('CF-Connecting-IP')||'local', a=attempts.get(k)||{n:0,t:Date.now()};
  if(Date.now()-a.t>600000){a.n=0;a.t=Date.now();}attempts.set(k,a);check(++a.n<=80,'Too many attempts. Try again later.');
  if(path==='/api/owner'){check(env.ADMIN_PASSWORD,'Set the ADMIN_PASSWORD Worker secret to enable owner login.');check(timingSafeEqual(Buffer.from(digest(String(b.password))),Buffer.from(digest(env.ADMIN_PASSWORD))),'Incorrect owner password.');session(headers,'admin');}
  else{
   check(/^\d{10}$/.test(b.phone)&&typeof b.password==='string'&&b.password.length>=8&&b.password.length<=128,'Use 10 phone digits and a password of 8–128 characters.');
   if(path==='/api/register'){
    const name=text(b.name,60),salt=randomBytes(16).toString('hex');check(!one('SELECT id FROM users WHERE phone=?',b.phone),'Account already exists. Sign in.');
    run('INSERT INTO users(id,name,phone,hash) VALUES(?,?,?,?)',randomUUID(),name,b.phone,salt+':'+await hash(b.password,salt));
   }
   const u=one('SELECT * FROM users WHERE phone=?',b.phone);
   const [salt,stored]=(u?.hash||'test:').split(':');check(await hash(b.password,salt)===stored,'Incorrect login.');session(headers,u.id);
  }
 }else if(path==='/api/logout'){run('DELETE FROM sessions WHERE token=?',digest(token));headers.set('Set-Cookie','nf=; Path=/; Max-Age=0; SameSite=Strict');}
 else if(path==='/api/order'&&user){
  check(typeof b.request==='string'&&/^[\w-]{8,90}$/.test(b.request),'Missing request ID.');
  check(b.coverage===true,'Confirm delivery coverage.');delete b.day;
  const o=tx(()=>{run('INSERT OR REPLACE INTO preferences VALUES(?,?,?)',uid,+!!b.sms,+!!b.wa);run('UPDATE users SET address=? WHERE id=?',text(b.address,250),uid);return createOrder(uid,b);});
  const order=await payLink(o);return send(200,{id:order.id,url:order.url});
 }else if(path==='/api/payment'&&user){const o=one('SELECT * FROM orders WHERE id=? AND uid=?',b.id,uid);check(o,'Unknown order.');await reconcile(o);}
 else if(path==='/api/plan'&&user){check(run('UPDATE plans SET active=?,next=? WHERE id=? AND uid=?',b.active?1:0,day(1),b.id,uid).changes,'Unknown plan.');}
 else if(path.startsWith('/api/admin/')&&uid==='admin'){
  if(path.endsWith('/product')){
   check(Number.isInteger(b.rate)&&b.rate>=10&&b.rate<=10000&&Number.isInteger(b.stock)&&b.stock>=0&&b.stock<=10000000,'Invalid price or stock.');
   check(['Milk','Curd','Ghee'].includes(b.kind),'Choose a product category.');
   run('INSERT INTO products VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,rate=excluded.rate,stock=excluded.stock',b.id||randomUUID(),text(b.name),b.kind,b.rate,b.stock);
  }else if(path.endsWith('/delivery'))tx(()=>{
   const o=one('SELECT * FROM orders WHERE id=?',b.id);
   const next={Confirmed:'Packed',Packed:'Out for delivery','Out for delivery':'Delivered'};
   check(o&&next[o.status]===b.status,'Refresh to see the current delivery stage.');
   run('UPDATE orders SET status=? WHERE id=?',b.status,b.id);enqueue(b.id,b.status);
  });
  else if(path.endsWith('/customer')){check(run('UPDATE users SET name=?,address=? WHERE id=?',text(b.name),text(b.address,250),b.id).changes,'Customer missing.');}
  else return send(404,{error:'Unknown admin action'});
 }else return send(403,{error:'Sign in for access.'});
 return send(200,{ok:true});
 }catch(e){return send(400,{error:e.code?'Request could not be completed.':e.message});}

};
}
