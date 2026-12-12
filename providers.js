export function integrations(store,env){
const {all,one,run,tx,enqueue}=store;
const auth=(user,password)=>'Basic '+Buffer.from(user+':'+password).toString('base64');
async function razor(path,body){
 const r=await fetch('https://api.razorpay.com/v1/'+path,{method:body?'POST':'GET',headers:{Authorization:auth(env.RZP_KEY,env.RZP_SECRET),'Content-Type':'application/json'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Gateway unavailable. Check the order in your account before retrying.');
 return r.json();
}
async function payLink(o){
 if(!env.RZP_KEY||o.status!=='Awaiting payment'||o.link)return o;
 // Recover a previously created remote link even if the process stopped before saving it.
 const found=await razor('payment_links?reference_id='+encodeURIComponent(o.id));
 const p=found.payment_links?.find(p=>p.reference_id===o.id) || await razor('payment_links',{amount:o.total*100,currency:'INR',reference_id:o.id,description:'Naga Farms '+o.id,notify:{sms:false,email:false},accept_partial:false});
 run('UPDATE orders SET link=?,url=? WHERE id=?',p.id,p.short_url,o.id);return one('SELECT * FROM orders WHERE id=?',o.id);
}
async function reconcile(o){
 o=await payLink(o);if(!o.link||o.status!=='Awaiting payment')return;
 const p=await razor('payment_links/'+encodeURIComponent(o.link));
 if(p.reference_id!==o.id||p.currency!=='INR'||p.amount!==o.total*100)return;
 tx(()=>{
  if(p.status==='paid'&&p.amount_paid===p.amount&&run("UPDATE orders SET paid=1,status='Confirmed' WHERE id=? AND paid=0 AND status='Awaiting payment'",o.id).changes)enqueue(o.id,'Confirmed');
  if(['expired','cancelled'].includes(p.status)&&run("UPDATE orders SET status='Cancelled' WHERE id=? AND status='Awaiting payment'",o.id).changes)
   for(const l of JSON.parse(o.items))run('UPDATE products SET stock=stock+? WHERE id=?',l.size*l.qty,l.id);
 });
}
async function deliver(){
 for(const n of all("SELECT n.*,u.phone FROM notices n JOIN orders o ON o.id=n.oid JOIN users u ON u.id=o.uid WHERE state='Queued' LIMIT 20")){
  const wa=n.channel==='WhatsApp', sender=wa?env.TWILIO_WA:env.TWILIO_SMS;
  if(!sender||!env.TWILIO_SID||!env.TWILIO_TOKEN||(wa&&!env.TWILIO_TEMPLATE)){run("UPDATE notices SET state='Demo log' WHERE id=?",n.id);continue;}
  if(!run("UPDATE notices SET state='Sending' WHERE id=? AND state='Queued'",n.id).changes)continue;
  try{
   const body=new URLSearchParams({From:sender,To:(wa?'whatsapp:':'')+'+91'+n.phone});
   if(wa){body.set('ContentSid',env.TWILIO_TEMPLATE);body.set('ContentVariables',JSON.stringify({'1':n.oid,'2':n.detail}));}
   else body.set('Body','Naga Farms order '+n.oid+' · '+n.detail);
   const r=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+env.TWILIO_SID+'/Messages.json',{method:'POST',headers:{Authorization:auth(env.TWILIO_SID,env.TWILIO_TOKEN)},body,signal:AbortSignal.timeout(10000)});
   run('UPDATE notices SET state=? WHERE id=?',r.ok?'Provider accepted':'Provider error',n.id);
  }catch{run("UPDATE notices SET state='Check provider' WHERE id=?",n.id);}
 }
}

return {deliver,reconcile,payLink};
}