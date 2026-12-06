// Build the optional dashboard link index from current feeds. No external
// libraries, search engines or browser lookups. The persistent title cache
// survives Actions runs; only new or expired titles are checked.
import {readFile, writeFile, rename, mkdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {normalize,wikiKey,validWikiUrl,WIKI_TTL_MS} from '../data/assets/model.mjs';

const DAY=86400000;
export const NEGATIVE_TTL=3*DAY;
const CACHE_RETENTION=180*DAY;
const COOLDOWN=6*60*60*1000;
const BATCH_SIZE=35;
const MAX_REQUESTS=9;
const MAX_TITLE_LENGTH=180;
const locales=['en-US','de-DE'];
const titleKey=(lang,title)=>JSON.stringify([lang,title]);
const emptyCache=()=>({schema_version:1,titles:{}});
const aliases=new Map([
 // Bethesda's display name is not necessarily the actual wiki article title.
 ['shop','Deathclaw Helmet','Deathclaw mascot helmet'],
 ['location','Das brennende Bergwerk','The Burning Mine'],
 ['enemy','Überwucherte','Overgrown'],
 ['enemy','Overgrown','Overgrown'],
 ...[
  ['Solar armor','Solar armor'],['Solarrüstung','Solar armor'],
  ['Plasma caster','Plasma caster (Fallout 76)'],['Plasmawerfer','Plasma caster (Fallout 76)'],
  ['Plasma cutter','Plasma cutter'],['Plasmaschneider','Plasma cutter'],
  ['Floater freezer grenade','Floater freezer grenade'],['Eis-Floater-Granate','Floater freezer grenade'],
  ['Science chalkboards','Plan: Science chalkboards'],['Wissenschafts-Kreidetafeln','Plan: Science chalkboards'],
  ['Super mutant tube','Plan: Super mutant tube'],['Supermutanten-Röhre','Plan: Super mutant tube'],
 ].map(([name,title])=>['item',name,title]),
].map(([kind,name,title])=>[kind+':'+normalize(name),title]));
const planFamilies=[
 ['solar armor','Solar armor'],['solarrustung','Solar armor'],
 ['plasma caster','Plasma caster (Fallout 76)'],['plasmawerfer','Plasma caster (Fallout 76)'],
 ['plasma cutter','Plasma cutter'],['plasmaschneider','Plasma cutter'],
];

function sentenceCase(s) {
 // MediaWiki's first character is normalized, but the rest is case-sensitive.
 // Preserve a few common game acronyms and punctuation.
 return s.toLowerCase().replace(/^./u,c=>c.toUpperCase())
  .replace(/\bc\.a\.m\.p\./gi,'C.A.M.P.').replace(/\bnuka-cola\b/gi,'Nuka-Cola')
  .replace(/\bmr\. fuzzy\b/gi,'Mr. Fuzzy').replace(/\bmr fuzzy\b/gi,'Mr. Fuzzy');
}
export function candidates({name,locale,kind}) {
 const text=name.trim().replace(/\s+/g,' ');
 if(!text||text.length>MAX_TITLE_LENGTH||/[|\u0000-\u001f]/.test(text))return [];
 const plan=/^(?:plan|bauplan|recipe|rezept):\s*/i.test(text);
 const stripped=text.replace(/^(?:plan|bauplan|recipe|rezept):\s*/i,'');
 const key=normalize(kind==='item'?stripped:text);
 const alias=aliases.get(kind+':'+key)??(kind==='item'&&plan?planFamilies.find(([prefix])=>key===prefix||key.startsWith(prefix+' '))?.[1]:null);
 const lang=kind==='shop'||locale==='en-US'?'en':'de';
 const base=text.replace(/\s+\(Fallout 1st\)$/i,'').replace(/\s+\(x\d+\)$/i,'');
 const variants=[base,sentenceCase(base)];
 if(plan){
  const prefix=base.slice(0,base.indexOf(':')+1);
  variants.push(prefix+' '+sentenceCase(stripped).replace(/^./u,c=>c.toLowerCase()));
 }
 // Prefer explicit, reviewed aliases and game's qualified article over an
 // unqualified exact title; do not choose arbitrary/fuzzy search results.
 const results=alias?[{lang:'en',title:alias,trusted:true}]:[];
 if(lang==='en'&&!plan){
  for(const name of variants)if(!/\(Fallout 76\)$/i.test(name))results.push({lang,title:name+' (Fallout 76)',trusted:false});
 }
 for(const name of variants)results.push({lang,title:name,trusted:false});
 const seen=new Set();
 return results.filter(c=>c.title.length<=MAX_TITLE_LENGTH&&!seen.has(titleKey(c.lang,c.title))&&seen.add(titleKey(c.lang,c.title)));
}

async function readJson(path, fallback) {
 try{return JSON.parse(await readFile(path,'utf8'));}
 catch(e){if(e.code==='ENOENT')return fallback;throw e;}
}
async function writeStable(path,value) {
 const text=JSON.stringify(value,null,2)+'\n';
 try{if(await readFile(path,'utf8')===text)return false;}catch(e){if(e.code!=='ENOENT')throw e;}
 await mkdir(dirname(path),{recursive:true});
 const tmp=path+'.tmp';
 await writeFile(tmp,text);
 await rename(tmp,path);
 return true;
}
export async function collectItems(root) {
 const unique=new Map();
 function add(name,locale,kind) {
  const key=wikiKey(name,locale,kind);
  if(key&&!unique.has(key))unique.set(key,{name,locale,kind,key});
 }
 // Current data first, then announced inventory. Never scan historic archives.
 for(const locale of locales){
  const base=join(root,locale);
  const ops=await readJson(join(base,'daily-ops/current.json'),{});
  add(ops.location,locale,'location');add(ops.enemies,locale,'enemy');
  for(const path of ['minerva/current.json','minerva/next.json']){
   const feed=await readJson(join(base,path),{});
   for(const item of feed.sale?.items??[])add(item.name,locale,'item');
  }
  const shop=await readJson(join(base,'atomic-shop/current.json'),{});
  for(const item of shop.offers??[])add(item.item,locale,'shop');
 }
 for(const locale of locales){
  const base=join(root,locale);
  const schedule=await readJson(join(base,'minerva/schedule.json'),{});
  for(const sale of schedule.schedule??[])for(const item of sale.items??[])add(item.name,locale,'item');
  const shop=await readJson(join(base,'atomic-shop/upcoming.json'),{});
  for(const item of shop.offers??[])add(item.item,locale,'shop');
 }
 return [...unique.values()];
}
const age=(entry,now)=>now-Date.parse(entry?.checked_at??'');
const fresh=(entry,now)=>entry&&Number.isFinite(age(entry,now))&&age(entry,now)>=0&&age(entry,now)<(entry.page?WIKI_TTL_MS:NEGATIVE_TTL);

export function parseBatch(payload,titles,lang) {
 if(payload?.error||!Array.isArray(payload?.query?.pages)||payload.continue)throw Error('Incomplete MediaWiki title response');
 const q=payload.query;
 const transitions=new Map([...(q.normalized??[]),...(q.converted??[]),...(q.redirects??[])].map(({from,to})=>[from,to]));
 const pages=new Map(q.pages.map(p=>[p.title,p]));
 const matches=new Map();
 for(const requested of titles) {
  let title=requested;
  const seen=new Set();
  while(transitions.has(title)&&!seen.has(title)){
   seen.add(title);title=transitions.get(title);
  }
  const p=pages.get(title);
  if(!p)continue; // Incomplete response: never negative-cache an unconfirmed miss.
  const path=lang==='de'?'/de/wiki/':'/wiki/';
  let page=null;
  if(p.ns===0&&Number.isInteger(p.pageid)&&p.pageid>0&&!p.missing&&!p.invalid&&!p.redirect&&
     !Object.hasOwn(p.pageprops??{},'disambiguation')&&validWikiUrl(p.fullurl)&&new URL(p.fullurl).pathname.startsWith(path)) {
   const evidence=/fallout[\s\u00a0]*76|appalachia|appalachen|atomic shop/i.test(p.title+' '+(p.pageprops?.fandomdescription??''));
   page={title:p.title,url:p.fullurl,evidence};
  }
  matches.set(requested,page);
 }
 return matches;
}
export async function fetchTitles(lang,titles,fetcher=fetch) {
 const url=new URL('https://fallout.fandom.com'+(lang==='de'?'/de':'')+'/api.php');
 for(const [key,value] of Object.entries({
  action:'query',format:'json',formatversion:'2',redirects:'1',prop:'info|pageprops',
  inprop:'url',ppprop:'disambiguation|fandomdescription',titles:titles.join('|'),maxlag:'5'
 }))url.searchParams.set(key,value);
 const response=await fetcher(url,{
  headers:{'User-Agent':'Overseer/0.1 (https://github.com/dme86/overseer; cached wiki link resolver)','Accept':'application/json'},
  signal:AbortSignal.timeout(9000),
 });
 if(!response.ok)throw Error('MediaWiki HTTP '+response.status);
 return parseBatch(await response.json(),titles,lang);
}
export async function resolveLinks(items,oldCache,{now=Date.now(),lookup=fetchTitles,maxRequests=MAX_REQUESTS}={}){
 const previous=oldCache?.schema_version===1&&oldCache.titles&&typeof oldCache.titles==='object'?oldCache:emptyCache();
 const cache={schema_version:1,titles:Object.fromEntries(Object.entries(previous.titles).filter(([,v])=>Number.isFinite(age(v,now))&&age(v,now)>=0&&age(v,now)<CACHE_RETENTION))};
 const planned=items.map(item=>({...item,candidates:candidates(item)}));
 const needed=new Map();
 for(const item of planned){
  for(const c of item.candidates){
   const key=titleKey(c.lang,c.title);
   const existing=cache.titles[key];
   if(!fresh(existing,now))needed.set(key,c);
   // A fresh usable preferred title means subsequent fallbacks needn't be fetched.
   if(fresh(existing,now)&&existing.page&&(existing.page.evidence||c.trusted)&&validWikiUrl(existing.page.url))break;
  }
 }
 let requests=0;
 const retryAt=Date.parse(previous.retry_after??'');
 if(Number.isFinite(retryAt)&&retryAt>now)cache.retry_after=previous.retry_after;
 else{
  // Unique titles across both locales; bulk queries of up to 35 titles each.
  // Stop immediately on a provider failure, not a series of redundant retries.
  for(const lang of ['en','de']){
   const queue=[...needed.values()].filter(c=>c.lang===lang);
   for(let i=0;i<queue.length&&requests<maxRequests;i+=BATCH_SIZE){
    const batch=queue.slice(i,i+BATCH_SIZE).map(c=>c.title);
    requests++;
    try{
     const matches=await lookup(lang,batch);
     for(const [title,page] of matches)if(batch.includes(title)){
      cache.titles[titleKey(lang,title)]={checked_at:new Date(now).toISOString(),page};
     }
    }catch(e){
     console.warn('Wiki resolver paused:',e.message);
     cache.retry_after=new Date(now+COOLDOWN).toISOString();
     break;
    }
   }
   if(cache.retry_after||requests>=maxRequests)break;
  }
 }
 const links={};
 for(const item of planned){
  for(const c of item.candidates){
   const result=cache.titles[titleKey(c.lang,c.title)];
   if(!fresh(result,now)||!result.page||!validWikiUrl(result.page.url)||!(result.page.evidence||c.trusted))continue;
   links[item.key]={url:result.page.url,title:result.page.title,checked_at:result.checked_at};break;
  }
 }
 // Sorted output avoids churn; only timestamps for titles actually requested change.
 cache.titles=Object.fromEntries(Object.entries(cache.titles).sort(([a],[b])=>a.localeCompare(b)));
 return {cache,index:{schema_version:1,links:Object.fromEntries(Object.entries(links).sort(([a],[b])=>a.localeCompare(b)))},requests};
}
export async function syncWiki(root){
 const cachePath=join(root,'wiki-cache.json'),indexPath=join(root,'wiki-links.json');
 const previous=await readJson(cachePath,emptyCache());
 const items=await collectItems(root);
 const {cache,index,requests}=await resolveLinks(items,previous);
 await writeStable(cachePath,cache);
 await writeStable(indexPath,index);
 console.log('Wiki links: '+Object.keys(index.links).length+'/'+items.length+' verified, '+requests+' batched API requests');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 // This optional enrichment should never prevent the core data or Pages deploy.
 // On filesystem/parse errors the frontend still refuses stale/unverified links.
 const root=resolve(process.argv[2]??'data');
 await syncWiki(root).catch(e=>{console.warn('Wiki enrichment skipped:',e.message);});
}
