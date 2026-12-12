import {DurableObject} from 'cloudflare:workers';
import {openStore} from './store.js';
import {integrations} from './providers.js';
import {api} from './api.js';
export class Farm extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    if(env.RZP_KEY && (!env.RZP_KEY.startsWith('rzp_test_') || !env.RZP_SECRET))throw Error('Use a Razorpay test key pair.');
    this.store=openStore(ctx.storage,env);
    this.providers=integrations(this.store,env);
    this.handle=api(this.store,this.providers,env);
  }
  fetch(request){return this.handle(request);}
  async maintain(){
    this.store.schedule();
    for(const order of this.store.all("SELECT * FROM orders WHERE status='Awaiting payment'")){
      try{await this.providers.reconcile(order);}catch{console.warn('Payment reconciliation deferred',order.id);}
    }
    await this.providers.deliver();
  }
}
function farm(env){return env.FARM.get(env.FARM.idFromName('naga-farms'));}
export default {
  fetch(request,env){
    return new URL(request.url).pathname.startsWith('/api/')?farm(env).fetch(request):env.ASSETS.fetch(request);
  },
  scheduled(event,env,ctx){ctx.waitUntil(farm(env).maintain());}
};
