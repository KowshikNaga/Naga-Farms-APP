export function openStore(storage, env) {
const sql=storage.sql;
const all=(query,...params)=>sql.exec(query,...params).toArray();
const one=(query,...params)=>all(query,...params)[0];
const run=(query,...params)=>({changes:sql.exec(query,...params).rowsWritten});
const tx=fn=>storage.transactionSync(fn);
sql.exec(`
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,name TEXT NOT NULL,kind TEXT,rate INTEGER,stock INTEGER);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,phone TEXT UNIQUE,hash TEXT,address TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid TEXT,request TEXT,items TEXT,total INTEGER,status TEXT,method TEXT,paid INTEGER,day TEXT,slot TEXT,address TEXT,link TEXT DEFAULT '',url TEXT DEFAULT '',UNIQUE(uid,request));
CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY,uid TEXT,items TEXT,slot TEXT,address TEXT,next TEXT,active INTEGER,notice TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,oid TEXT,channel TEXT,state TEXT,detail TEXT);
CREATE TABLE IF NOT EXISTS preferences(uid TEXT PRIMARY KEY,sms INTEGER,wa INTEGER);`);
for(const p of [['cow','Cow milk','Milk',68,30000],['curd','Set curd','Curd',84,15000],['ghee','Cow ghee','Ghee',820,8000],['desi','Desi milk · A2 range','Milk',96,18000],['buff','Buffalo milk','Milk',88,20000],['rich','High-fat milk','Milk',86,12000],['toned','Toned milk','Milk',58,15000]])run('INSERT OR IGNORE INTO products VALUES(?,?,?,?,?)',...p);
function check(condition,message){if(!condition)throw new Error(message);}
function day(offset=0){return new Date(Date.now()+19800000+offset*86400000).toISOString().slice(0,10);}
function createOrder(uid,b){
 const prior=one('SELECT * FROM orders WHERE uid=? AND request=?',uid,b.request);if(prior)return prior;
 check(Array.isArray(b.items)&&b.items.length&&b.items.length<=40,'Add at least one product.');
 check(['Morning','Evening'].includes(b.slot)&&typeof b.address==='string'&&b.address.trim().length>=5&&b.address.length<=250,'Enter the delivery address and slot.');
 check(['COD','UPI','Card','Wallet'].includes(b.method),'Choose a payment method.');
 const items=[];let total=0;
 for(const l of b.items){
  const p=one('SELECT * FROM products WHERE id=?',String(l.id));
  check(p&&[100,250,500,1000].includes(l.size)&&Number.isInteger(l.qty)&&l.qty>0&&l.qty<=99,'Invalid pack or quantity.');
  const n=l.size*l.qty;
  check(run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?',n,p.id,n).changes,'Insufficient stock for '+p.name);
  const price=Math.round(p.rate*l.size/1000);total+=price*l.qty;items.push({id:p.id,name:p.name,size:l.size,qty:l.qty,price});
 }
 const id='NF-'+crypto.randomUUID().slice(0,12).toUpperCase(), online=b.method!=='COD', gateway=online&&!!env.RZP_KEY;
 run('INSERT INTO orders(id,uid,request,items,total,status,method,paid,day,slot,address) VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,uid,b.request,JSON.stringify(items),total,gateway?'Awaiting payment':'Confirmed',b.method,gateway||!online?0:1,b.day||day(1),b.slot,b.address);
 if(b.daily){
  check(!online,'Daily deliveries use cash on delivery.');
  run('INSERT INTO plans VALUES(?,?,?,?,?,?,1,?)',crypto.randomUUID(),uid,JSON.stringify(items),b.slot,b.address,day(2),'');
 }
 if(!gateway)enqueue(id,'Confirmed');
 return one('SELECT * FROM orders WHERE id=?',id);
}
function enqueue(id,status){
 const order=one('SELECT * FROM orders WHERE id=?',id);
 const pref=one('SELECT * FROM preferences WHERE uid=?',order.uid);
 for(const [channel,on] of [['SMS',pref?.sms],['WhatsApp',pref?.wa]])if(on)run('INSERT INTO notices(oid,channel,state,detail) VALUES(?,?,?,?)',id,channel,'Queued',status);
}
function schedule(){
 for(const p of all('SELECT * FROM plans WHERE active=1 AND next<=?',day())){
  try{tx(()=>{createOrder(p.uid,{items:JSON.parse(p.items),method:'COD',day:day(),slot:p.slot,address:p.address,request:p.id+day()});run("UPDATE plans SET next=?,notice='' WHERE id=?",day(1),p.id);});}
  catch(e){run('UPDATE plans SET notice=?,next=? WHERE id=?',e.message,day(1),p.id);}
 }
}

return {all,one,run,tx,check,day,createOrder,schedule,enqueue};
}
