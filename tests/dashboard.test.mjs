import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {FEEDS,position,phase,saleFor,shopOffers,isDeal,countdown,mapSignals} from '../data/assets/model.mjs';
const date = Date.parse('2026-12-06T22:00:00Z');
const testFeed = {starts_at:'2026-12-07T17:00:00Z',ends_at:'2026-12-09T17:00:00Z',active:false,location:'Fort Atlas'};
test('time boundaries change announced visits to active and then ended',()=>{
 assert.equal(phase(testFeed,date),'upcoming');
 assert.equal(phase(testFeed,Date.parse(testFeed.starts_at)),'active');
 assert.equal(phase(testFeed,Date.parse(testFeed.ends_at)),'ended');
 assert.equal(saleFor({next:{sale:testFeed}},Date.parse(testFeed.starts_at)),testFeed);
 assert.equal(saleFor({next:{sale:testFeed}},Date.parse(testFeed.ends_at)),null);
});
test('countdowns do not fabricate unknown times',()=>{
 assert.equal(countdown(null,date),null);
 assert.equal(countdown('2026-12-06T22:01:00Z',date),'1m');
 assert.equal(countdown('2026-12-06T22:00:00Z',date),'expired');
});
test('shop automatically activates known future offers, deduplicates, detects deals',()=>{
 const offer={...testFeed,item:'Hat',price_atoms:100,discount_percent:50};
 const f={shop:{offers:[offer]},upcoming:{offers:[offer]}};
 assert.equal(shopOffers(f,true,date).length,1);
 assert.equal(shopOffers(f,false,date).length,0);
 assert.equal(shopOffers(f,false,Date.parse(testFeed.starts_at)).length,1);
 assert.equal(isDeal(offer),true);
 assert.equal(isDeal({price_text:'FREE!'}),true);
 assert.equal(isDeal({price_atoms:500}),false);
});
test('both language feeds use the supported schema and mapped archived ops',()=>{
 for(const locale of ['en-US','de-DE']){
  const root=new URL('../data/'+locale+'/',import.meta.url);
  for(const path of Object.values(FEEDS)){
   const feed=JSON.parse(readFileSync(new URL(path,root)));
   assert.equal(feed.schema_version,1);assert.equal(feed.locale,locale);
  }
  const ops=new URL('daily-ops/archive/',root);
  for(const path of readdirSync(ops,{recursive:true}).filter(x=>x.endsWith('.json'))){
   const f=JSON.parse(readFileSync(new URL(path,ops)));
   // Existing names are mapped; new locations should be handled, not invented.
   if(f.location==='The Burning Mine'||f.location==='Das brennende Bergwerk')assert.ok(position(f.location));
  }
 }
 assert.deepEqual(position('The Burning Mine'),position('Das brennende Bergwerk'));
 assert.equal(position('Unknown future place'),null);
});
test('unmapped signals are explicit and expired ops do not retain a pin',()=>{
 const ops={location:'Unknown future place',reset_at:'2026-12-07T17:00:00Z'};
 const f={ops,next:{sale:testFeed}};
 assert.equal(mapSignals(f,false,date)[0].point,null);
 assert.equal(mapSignals(f,false,date)[1].name,'Fort Atlas');
 assert.equal(mapSignals(f,false,Date.parse(ops.reset_at)).some(s=>s.id==='ops'),false);
});
