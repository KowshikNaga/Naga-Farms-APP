import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {api} from './api.js';
import {openStore} from './store.js';
import {integrations} from './providers.js';
// Exercise the same handlers locally, using SQLite in memory as the storage adapter.
const db=new DatabaseSync(':memory:');
const storage={sql:{exec(sql,...args){
 if(sql.includes('CREATE TABLE')){db.exec(sql);return;}
 const stmt=db.prepare(sql);
 if(stmt.columns().length)return {toArray:()=>stmt.all(...args)};
 return {rowsWritten:stmt.run(...args).changes};
}},transactionSync(fn){
 db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
}};
const env={ADMIN_PASSWORD:'local-test'};
const store=openStore(storage,env),handle=api(store,integrations(store,env),env);
 const call=async(path,body,cookie='')=>{const r=await handle(new Request('https://test.local/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:cookie},body:body&&JSON.stringify(body)}));const data=await r.json();assert.equal(r.status,200,JSON.stringify(data));return {data,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 assert.equal((await call('shop')).data.products.length,7);
 const u=(await call('register',{name:'Demo',phone:'9000000001',password:'example-password'})).cookie;
 const o=await call('order',{coverage:true,request:'local-test-order',address:'Demo village road',slot:'Morning',method:'COD',daily:true,items:[{id:'cow',qty:1,size:500}]},u);
 const a=(await call('owner',{password:'local-test'})).cookie;
 await call('admin/delivery',{id:o.data.id,status:'Packed'},a);
 assert.equal((await call('account',null,u)).data.orders[0].status,'Packed');
 console.log('Checkout and delivery API checks passed');
