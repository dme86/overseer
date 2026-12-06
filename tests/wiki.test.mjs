import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {candidates, collectItems, parseBatch, fetchTitles, resolveLinks, NEGATIVE_TTL} from '../scripts/sync-wiki.mjs';
import {wikiKey,wikiTarget,WIKI_TTL_MS} from '../data/assets/model.mjs';

const now=Date.parse('2026-12-07T00:00:00Z');
const day=86400000;
const item=(name,kind='shop',locale='en-US')=>({name,kind,locale,key:wikiKey(name,locale,kind)});
const mascot={title:'Deathclaw mascot helmet',url:'https://fallout.fandom.com/wiki/Deathclaw_mascot_helmet',evidence:true};
const solar={title:'Solar armor',url:'https://fallout.fandom.com/wiki/Solar_armor',evidence:true};
const empty={schema_version:1,titles:{}};
const page=(title,extra={})=>({pageid:1,ns:0,title,fullurl:'https://fallout.fandom.com/wiki/'+encodeURIComponent(title.replaceAll(' ','_')),pageprops:{fandomdescription:'An item in Fallout 76.'},...extra});

test('article title candidates prioritize reviewed aliases and deduplicate English shop names',()=>{
 assert.equal(candidates(item('Deathclaw Helmet'))[0].title,'Deathclaw mascot helmet');
 assert.equal(candidates(item('Bauplan: Solarrüstung - Brustteil','item','de-DE'))[0].title,'Solar armor');
 assert.equal(candidates(item('Plan: Solar armor left arm','item'))[0].title,'Solar armor');
 assert.ok(candidates(item('New Item')).some(x=>x.title==='New item (Fallout 76)'));
 assert.equal(candidates(item('a|b')).length,0);
 assert.equal(wikiKey('Deathclaw Helmet','de-DE','shop'),wikiKey('Deathclaw Helmet','en-US','shop'));
});
test('batched API response follows normalization and redirects but rejects missing, disambiguation, and unsafe pages',()=>{
 const data={query:{normalized:[{from:'deathclaw helmet',to:'Deathclaw helmet'}],redirects:[{from:'Deathclaw helmet',to:'Deathclaw mascot helmet'}],pages:[
  page('Deathclaw mascot helmet'),
  page('Missing',{pageid:undefined,missing:true}),
  page('Ambiguous',{pageprops:{disambiguation:''}}),
  page('Wrong namespace',{ns:14}),
  page('Unsafe',{fullurl:'https://evil.example/wiki/Unsafe'}),
  page('Wrong language',{fullurl:'https://fallout.fandom.com/de/wiki/Wrong_language'}),
  page('Unrelated',{pageprops:{fandomdescription:'A gun in Fallout 4.'}}),
 ]}};
 const result=parseBatch(data,['deathclaw helmet','Missing','Ambiguous','Wrong namespace','Unsafe','Wrong language','Unrelated','Not returned'],'en');
 assert.deepEqual(result.get('deathclaw helmet'),mascot);
 for(const title of ['Missing','Ambiguous','Wrong namespace','Unsafe','Wrong language'])assert.equal(result.get(title),null);
 assert.equal(result.get('Unrelated').evidence,false);
 assert.equal(result.has('Not returned'),false);
 assert.throws(()=>parseBatch({error:{code:'maxlag'}},['Missing'],'en'));
 assert.throws(()=>parseBatch({...data,continue:{}},['Missing'],'en'));
});
test('mediawiki API sends one batched request including redirect and minimal page checks',async()=>{
 const result=await fetchTitles('de',['Foo','Bar'],async (url,options)=>{
  assert.equal(url.origin,'https://fallout.fandom.com');
  assert.equal(url.pathname,'/de/api.php');
  assert.equal(url.searchParams.get('titles'),'Foo|Bar');
  assert.equal(url.searchParams.get('redirects'),'1');
  assert.equal(url.searchParams.get('ppprop'),'disambiguation|fandomdescription');
  assert.ok(options.signal);
  return {ok:true,json:async()=>({query:{pages:[page('Foo',{fullurl:'https://fallout.fandom.com/de/wiki/Foo'}),{title:'Bar',ns:0,missing:true}]}})};
 });
 assert.ok(result.get('Foo').evidence);assert.equal(result.get('Bar'),null);
});
test('persistent positive and negative caching, deduplication, and expiry are deterministic',async()=>{
 const items=[item('Deathclaw Helmet'),item('Plan: Solar armor left arm','item'),item('Bauplan: Solarrüstung - Brustteil','item','de-DE'),item('Brand new item')];
 const calls=[];
 const lookup=async (lang,titles)=>{
  calls.push({lang,titles});
  return new Map(titles.map(t=>[t,t==='Deathclaw mascot helmet'?mascot:t==='Solar armor'?solar:null]));
 };
 const first=await resolveLinks(items,empty,{now,lookup});
 assert.equal(Object.keys(first.index.links).length,3);
 assert.equal(first.index.links[items[0].key].url,mascot.url);
 assert.equal(calls.flatMap(x=>x.titles).filter(t=>t==='Solar armor').length,1);
 assert.ok(calls.every(c=>c.titles.length<=35));
 calls.length=0;
 const second=await resolveLinks(items,first.cache,{now:now+day,lookup});
 assert.equal(second.requests,0);assert.equal(calls.length,0);assert.deepEqual(second.index,first.index);assert.deepEqual(second.cache,first.cache);
 const negativeRefresh=await resolveLinks(items,second.cache,{now:now+NEGATIVE_TTL,lookup});
 assert.ok(negativeRefresh.requests>0);
 assert.ok(!calls.flatMap(x=>x.titles).includes('Solar armor'));
 calls.length=0;
 const positiveRefresh=await resolveLinks(items,negativeRefresh.cache,{now:now+WIKI_TTL_MS,lookup});
 assert.ok(calls.flatMap(x=>x.titles).includes('Solar armor'));
 assert.ok(wikiTarget('Deathclaw Helmet','de-DE','shop',positiveRefresh.index,now+WIKI_TTL_MS));
});
test('outages do not poison cache or publish expired, unrelated, or fabricated links',async()=>{
 const helmet=item('Deathclaw Helmet'),unknown=item('Unknown');
 const seeded=await resolveLinks([helmet],empty,{now,lookup:async(_lang,titles)=>new Map(titles.map(t=>[t,t===mascot.title?mascot:null]))});
 let calls=0;
 const offline=async()=>{calls++;throw Error('HTTP 429');};
 const failed=await resolveLinks([helmet,unknown],seeded.cache,{now:now+day,lookup:offline});
 assert.equal(calls,1);assert.deepEqual(failed.index,seeded.index);
 assert.equal(Object.keys(failed.cache.titles).length,Object.keys(seeded.cache.titles).length);
 const cooldown=await resolveLinks([helmet,unknown],failed.cache,{now:now+day+1000,lookup:offline});
 assert.equal(calls,1);assert.equal(cooldown.requests,0);
 const expired=await resolveLinks([helmet,unknown],failed.cache,{now:now+WIKI_TTL_MS,lookup:offline});
 assert.deepEqual(expired.index.links,{});
 const unrelated=await resolveLinks([unknown],empty,{now,lookup:async(_lang,titles)=>new Map(titles.map(t=>[t,{...mascot,evidence:false}]))});
 assert.deepEqual(unrelated.index.links,{});
});
test('collector covers both current and upcoming feeds while deduplicating shop names; no archives',async()=>{
 const root=await mkdtemp(join(tmpdir(),'overseer-wiki-test-'));
 try{
  async function put(path,data){const dest=join(root,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,JSON.stringify(data));}
  await put('en-US/daily-ops/current.json',{location:'Location A',enemies:'Enemy A'});
  await put('de-DE/daily-ops/current.json',{location:'Ort A',enemies:'Gegner A'});
  await put('en-US/minerva/current.json',{sale:{items:[{name:'Plan: A'}]}});
  await put('en-US/minerva/schedule.json',{schedule:[{items:[{name:'Plan: A'},{name:'Plan: B'}]}]});
  await put('en-US/atomic-shop/current.json',{offers:[{item:'Deathclaw Helmet'}]});
  await put('de-DE/atomic-shop/current.json',{offers:[{item:'Deathclaw Helmet'}]});
  await put('de-DE/atomic-shop/upcoming.json',{offers:[{item:'New Thing'}]});
  await put('en-US/atomic-shop/archive/old.json',{offers:[{item:'Old Thing'}]});
  const entries=await collectItems(root);
  assert.equal(entries.length,8);
  assert.equal(entries.filter(x=>x.name==='Deathclaw Helmet').length,1);
  assert.equal(entries.filter(x=>x.name==='Plan: A').length,1);
  assert.ok(entries.some(x=>x.name==='Plan: B'));
  assert.ok(entries.some(x=>x.name==='New Thing'));
  assert.ok(!entries.some(x=>x.name==='Old Thing'));
 }finally{await rm(root,{recursive:true,force:true});}
});
