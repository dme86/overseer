import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {FEEDS,position,phase,saleFor,shopOffers,isDeal,countdown,mapSignals,wikiTarget,wikiKey,WIKI_TTL_MS} from '../data/assets/model.mjs';
import {challengeHint} from '../data/assets/challenge-tips.mjs';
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

test('wiki links use the generated verified index only, never guessed URLs',()=>{
 const name='Deathclaw Helmet',key=wikiKey(name,'en-US','shop');
 assert.equal(key,wikiKey(name,'de-DE','shop'));
 const target={title:'Deathclaw mascot helmet',url:'https://fallout.fandom.com/wiki/Deathclaw_mascot_helmet',checked_at:new Date(date).toISOString()};
 const index={schema_version:1,links:{[key]:target}};
 assert.deepEqual(wikiTarget(name,'en-US','shop',index,date),{url:target.url,title:target.title});
 assert.deepEqual(wikiTarget(name,'de-DE','shop',index,date),{url:target.url,title:target.title});
 assert.equal(wikiTarget('Plan: Solar armor left arm','en-US','item',index,date),null);
 assert.equal(wikiTarget(name,'en-US','shop',null,date),null);
 assert.equal(wikiTarget(name,'en-US','shop',index,date+WIKI_TTL_MS),null);
 for(const url of ['https://evil.example/wiki/Deathclaw','javascript:alert(1)','https://fallout.fandom.com/wiki/Special:Search?query=Deathclaw','https://fallout.fandom.com/de/wiki/Spezial:Suche','https://fallout.fandom.com/wiki/Deathclaw?action=edit']){
  assert.equal(wikiTarget(name,'en-US','shop',{schema_version:1,links:{[key]:{...target,url}}},date),null);
 }
 assert.equal(wikiTarget(''),null);
});

test('scrap hints distinguish craftable bulk and non-bulk components in both languages',()=>{
 const acid=challengeHint({name:'Scrap junk to produce Acid'});
 assert.equal(acid.kind,'quick');
 assert.match(acid.text,/15 Acid \+ 2 Plastic/);
 assert.match(acid.text,/Abraxo/);
 assert.match(acid.text,/Blackwater Mine/);
 assert.ok(acid.links.some(v=>v.url.endsWith('/acid')));
 const saure=challengeHint({name:'Verwerte Schrott, um Säure herzustellen.'},'de-DE');
 assert.match(saure.text,/15 Säure \+ 2 Plastik/);
 assert.match(saure.text,/verwerte es wieder/);
 const glass=challengeHint({name:'Scrap junk to produce Glass'});
 assert.match(glass.text,/craft its bulk/i);
 assert.match(glass.text,/bottles/i);
 const circuits=challengeHint({name:'Verwerte Schrott, um Schaltkreise herzustellen.'},'de-DE');
 assert.match(circuits.text,/nicht selbst/);
 assert.match(circuits.text,/Platinen/);
 const blackTitanium=challengeHint({name:'Scrap junk to produce Black Titanium'});
 assert.match(blackTitanium.text,/cannot craft/i);
 assert.match(blackTitanium.text,/mole miners/i);
});
test('upstream challenge guides are sanitized, deduplicated and paired with curated tips',()=>{
 const url='https://nukaknights.com/articles/tip-for-all-scrap-junk-challenges.html';
 const hint=challengeHint({name:'Scrap junk to produce Acid',tips:[
  {title:'Guide',url:url+'?tracking=1#comments'},{title:'Duplicate',url},
  {title:'Untrusted',url:'https://evil.example/articles/test.html'},
  {title:'Untrusted',url:'javascript:alert(1)'},{title:'Login',url:'https://nukaknights.com/login'},
  {title:'Credentials',url:'https://user:pass@nukaknights.com/articles/a.html'},
  null,
 ]});
 assert.equal(hint.links.filter(v=>v.url===url).length,1);
 assert.ok(hint.links.every(v=>new URL(v.url).hostname!=='evil.example'));
 assert.equal(hint.links.length,2);
 const guideOnly=challengeHint({name:'Future challenge',tips:[{title:'New guide',url:'https://nukaknights.com/blog/new-guide.html'}]},'de-DE');
 assert.equal(guideOnly.kind,'guide');
 assert.match(guideOnly.text,/Passende Anleitung/);
 assert.equal(guideOnly.links.length,1);
});
test('unknown challenges have an honest fallback rather than mismatched or invented tips',()=>{
 const hint=challengeHint({name:'Kill a Scorched with a future special weapon'});
 assert.equal(hint.kind,'fallback');
 assert.match(hint.text,/No verified quick tip/);
 assert.equal(hint.links[0].url,'https://nukesdragons.com/fallout-76/challenges');
 assert.equal(challengeHint({name:'Kill a Mirelurk'}).links[0].url,'https://nukesdragons.com/fallout-76/db/npcs/mirelurks');
 assert.equal(challengeHint({name:'Schließe eine Tagesquest ab.'},'de-DE').kind,'quick');
});
