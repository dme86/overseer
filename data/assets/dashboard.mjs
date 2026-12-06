import {challengeHint} from './challenge-tips.mjs';
import {FEEDS, timestamp, isExpired, phase, countdown, saleFor, shopOffers, isDeal, mapSignals, wikiTarget} from './model.mjs';
const $ = id => document.getElementById(id);
const EN = {overview:'Overview',challenges:'Challenges',minerva:'Minerva',events:'Events',shop:'Atomic Shop',transmission:'APPALACHIA / FIELD REPORT',hero:'The wasteland at a glance.',intro:'Your daily intel, mission briefings and market signals. Everything you need before heading out.',loading:'Receiving transmission…',refresh:'Refresh data',mapKicker:'01 / GEOGRAPHIC INTEL',map:'Appalachia signal map',schematic:'SCHEMATIC',mapNote:'Approximate locations · not an in-game navigation map',dailyOps:'Daily Ops',silos:'Silos',showSilos:'Show silos',mission:'02 / MISSION BRIEF',launch:'03 / LAUNCH CONTROL',codes:'Nuke codes',objectives:'04 / OBJECTIVES',localProgress:'Your checklist is saved on this browser.',daily:'Daily challenges',weekly:'Weekly challenges',exchange:'05 / GOLD EXCHANGE',goldBullion:'Prices in gold bullion',sale:'Sale inventory',schedule:'Travel schedule',calendar:'06 / TRANSMISSIONS',timeZone:'All times in your local timezone.',market:'07 / MARKET INTEL',current:'Current',upcoming:'Upcoming',deals:'Deals / free only',unofficial:'Independent fan project. Not affiliated with Bethesda or ZeniMax.',api:'JSON API',season:'Season',resets:'Resets',activeEvents:'Active events',nextSale:'Minerva',nextReset:'Daily reset',unknown:'Not announced',offAir:'No data available',noSale:'No known sale',pending:'Inventory not published yet.',available:'Available now',next:'Next visit',bigSale:'Big sale',list:'List',enemies:'Enemies',mode:'Operation',mutations:'Mutations',expired:'Expired — awaiting sync',copy:'Copy',copied:'Copied!',copyError:'Select code manually',score:'SCORE',done:'completed',total:'SCORE in list',search:'Search items…',items:'items',noMatches:'No matching offers.',noEvents:'No upcoming or active events in the feed.',source:'Source',signal:'Select a signal on the map for details.',unmapped:'Location not mapped yet',signalOk:'Feeds loaded',signalPartial:'Partial feed availability',signalError:'Unable to receive feeds',lastChange:'Latest feed change',partial:'Some feeds could not be loaded. Unavailable data is marked below; please retry.',stale:'One or more periods have expired. Awaiting the next source synchronization.',dateUnknown:'Date not announced',silo:'Silo',openCodes:'View launch codes',openSale:'View inventory',openOps:'View mission',free:'FREE',active:'Active',ended:'Ended',noCodes:'Codes are not currently valid.',noOffers:'No published offers in this period.',offers:'offers'};
const DE = {overview:'Übersicht',challenges:'Challenges',minerva:'Minerva',events:'Events',shop:'Atomic Shop',transmission:'APPALACHIA / LAGEBERICHT',hero:'Das Ödland auf einen Blick.',intro:'Tagesinfos, Einsatzberichte und Marktangebote. Alles, was du für deinen nächsten Ausflug brauchst.',loading:'Empfange Daten…',refresh:'Daten aktualisieren',mapKicker:'01 / Kartenübersicht',map:'Appalachia-Signalkarte',schematic:'SCHEMATISCH',mapNote:'Ungefähre Positionen · keine Spielkarte zur Navigation',dailyOps:'Daily Ops',silos:'Silos',showSilos:'Silos anzeigen',mission:'02 / EINSATZBERICHT',launch:'03 / STARTKONTROLLE',codes:'Nuke Codes',objectives:'04 / ZIELE',localProgress:'Deine Checkliste bleibt in diesem Browser gespeichert.',daily:'Tages-Challenges',weekly:'Wochen-Challenges',exchange:'05 / GOLDHANDEL',goldBullion:'Preise in Goldbarren',sale:'Inventar',schedule:'Reiseplan',calendar:'06 / MELDUNGEN',timeZone:'Alle Zeiten in deiner lokalen Zeitzone.',market:'07 / MARKTBERICHT',current:'Aktuell',upcoming:'Demnächst',deals:'Nur Rabatte / gratis',unofficial:'Unabhängiges Fanprojekt. Nicht mit Bethesda oder ZeniMax verbunden.',api:'JSON-API',season:'Season',resets:'Reset',activeEvents:'Aktive Events',nextSale:'Minerva',nextReset:'Tagesreset',unknown:'Nicht angekündigt',offAir:'Keine Daten verfügbar',noSale:'Kein bekannter Verkauf',pending:'Inventar noch nicht veröffentlicht.',available:'Jetzt verfügbar',next:'Nächster Besuch',bigSale:'Großer Verkauf',list:'Liste',enemies:'Gegner',mode:'Operation',mutations:'Mutationen',expired:'Abgelaufen — Sync ausstehend',copy:'Kopieren',copied:'Kopiert!',copyError:'Code manuell auswählen',score:'SCORE',done:'erledigt',total:'SCORE in Liste',search:'Items suchen…',items:'Items',noMatches:'Keine passenden Angebote.',noEvents:'Keine angekündigten oder aktiven Events im Feed.',source:'Quelle',signal:'Wähle ein Signal auf der Karte.',unmapped:'Ort noch nicht kartiert',signalOk:'Feeds geladen',signalPartial:'Feeds teilweise geladen',signalError:'Feeds nicht erreichbar',lastChange:'Letzte Feed-Änderung',partial:'Einige Feeds sind nicht erreichbar. Fehlende Daten sind markiert; bitte erneut versuchen.',stale:'Mindestens ein Zeitraum ist abgelaufen. Warte auf die nächste Datensynchronisation.',dateUnknown:'Datum nicht angekündigt',silo:'Silo',openCodes:'Startcodes anzeigen',openSale:'Inventar ansehen',openOps:'Einsatz ansehen',free:'GRATIS',active:'Aktiv',ended:'Abgelaufen',noCodes:'Codes sind aktuell nicht gültig.',noOffers:'Keine veröffentlichten Angebote in diesem Zeitraum.',offers:'Angebote'};
const readStore = (key, fallback) => {try{return JSON.parse(localStorage.getItem(key)) ?? fallback;}catch{return fallback;}};
const saveStore = (key,value) => {try{localStorage.setItem(key,JSON.stringify(value));}catch{/* storage can be disabled */}};
let locale = readStore('overseer.locale', 'en-US');
if(!['en-US','de-DE'].includes(locale)) locale='en-US';
let data={}, failures=[], selected='ops', shopUpcoming=false, generation=0, isLoading=false;
const pinnedTips=new Set();
const t = name => (locale==='de-DE'?DE:EN)[name] ?? EN[name] ?? name;
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = value => Number.isFinite(value)?new Intl.NumberFormat(locale).format(value):'—';
const date = (value, withTime=false) => Number.isFinite(timestamp(value)) ? new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',...(withTime?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(value)) : t('dateUnknown');
const range = o => date(o.starts_at,true)+' – '+date(o.ends_at,true);
const safeUrl = v => {try {const u=new URL(v); return u.protocol==='https:' ? esc(u.href):null;}catch{return null;}};
const link = (url, text) => safeUrl(url) ? '<a href="'+safeUrl(url)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+'</a>' : esc(text);
let wikiIndex=null;
const wikiLink = (name, kind='item',fallback=null) => {
 const target=wikiTarget(name,locale,kind,wikiIndex);
 if(target){
  const hint=locale==='de-DE'?'Geprüften Fallout-Wiki-Artikel öffnen':'Open verified Fallout Wiki article';
  return '<a class="wiki-link" href="'+esc(target.url)+'" target="_blank" rel="noopener noreferrer" title="'+esc(hint)+'"><span>'+esc(name)+'</span><span class="wiki-arrow" aria-hidden="true">↗</span></a>';
 }
 // Bethesda's published monthly post is already fetched by the core sync.
 // It is a useful, honest fallback, unlike a guessed wiki URL or dead search.
 if(kind==='shop'&&fallback){
  try{
   const u=new URL(fallback);
   if(u.protocol==='https:'&&u.hostname==='fallout.bethesda.net'&&!u.username&&!u.password&&!u.port&&/^\/[^/]+\/news\//.test(u.pathname)){
    const hint=locale==='de-DE'?'Offizielle Atomic-Shop-Ankündigung (kein geprüfter Wiki-Artikel)':'Official Atomic Shop announcement (no verified Wiki article)';
    return '<a class="wiki-link source-fallback" href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer" title="'+esc(hint)+'" aria-label="'+esc(name+' — '+hint)+'"><span>'+esc(name)+'</span><span class="source-fallback-label" aria-hidden="true">Bethesda</span></a>';
   }
  }catch{/* An invalid source must not become a link. */}
 }
 return esc(name);
};
const source = o => o?.source ? '<div class="source">'+esc(t('source'))+': '+link(o.source.url,o.source.provider)+'</div>':'';
const empty = (msg=t('offAir')) => '<p class="empty">'+esc(msg)+'</p>';
const tag = name => '<span class="tag">'+esc(name)+'</span>';
const chip = (label, cls='')=>'<span class="chip '+cls+'">'+esc(label)+'</span>';
const time = (label,value) => '<div class="time-row"><span>'+esc(label)+': '+esc(date(value,true))+'</span><span class="countdown" data-until="'+esc(value??'')+'"></span></div>';
const set = (id,html)=>{$(id).innerHTML=html;};
function translate(){
 document.documentElement.lang=locale==='de-DE'?'de':'en';
 $('locale').value=locale;
 document.querySelectorAll('[data-i]').forEach(el=>{
  const k=el.dataset.i;
  if(k==='hero'){el.innerHTML=locale==='de-DE'?'Das Ödland<br>auf einen Blick<span class="accent">.</span>':'The wasteland<br>at a glance<span class="accent">.</span>';}
  else el.textContent=t(k);
 });
 $('shop-search').placeholder=t('search');
}
function renderStatus(){
 const valid=Object.values(data).filter(Boolean);
 const latest=valid.map(v=>timestamp(v.generated_at)).filter(Number.isFinite).sort((a,b)=>b-a)[0];
 const stale=[data.daily?.reset_at,data.weekly?.reset_at,data.ops?.reset_at,data.codes?.resets_at].some(x=>isExpired(x));
 $('status').classList.toggle('warning',!!failures.length||stale);
 set('status','<span class="pulse-dot"></span><span>'+esc(isLoading?t('loading'):!valid.length?t('signalError'):failures.length?t('signalPartial'):t('signalOk'))+'</span>');
 $('updated').textContent=latest? t('lastChange')+': '+new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(latest)):'—';
 $('notice').hidden=!failures.length&&!stale;
 $('notice').textContent=[failures.length?t('partial'):'',stale?t('stale'):''].filter(Boolean).join(' ');
}
function getEvents(){
 const now=Date.now();
 return [...(data.events?.active??[]),...(data.events?.upcoming??[])].filter(o=>phase(o,now)!=='ended').sort((a,b)=>timestamp(a.starts_at)-timestamp(b.starts_at));
}
function renderMetrics(){
 const sale=saleFor(data), events=getEvents(), active=events.filter(o=>phase(o)==='active').length, season=data.season, reset=data.daily?.reset_at??data.ops?.reset_at;
 const m=(label,value,sub,extra='')=>'<article class="metric"><div class="label">'+esc(label)+'</div><strong class="value" '+extra+'>'+esc(value)+'</strong><div class="sub">'+esc(sub)+'</div></article>';
 set('metrics',m(t('season'),season?.season_number?'#'+season.season_number:'—',season?.season_name??t('unknown'))+
 m(t('nextReset'),reset?'—':'—',reset?date(reset,true):t('unknown'),reset?'data-until="'+esc(reset)+'"':'')+
 m(t('nextSale'),sale?.location??'—',sale?(phase(sale)==='active'?t('available'):t('next')+' · '+date(sale.starts_at)):t('noSale'))+
 m(t('activeEvents'),data.events?num(active):'—',data.events?num(events.length-active)+' '+t('upcoming').toLowerCase():t('offAir')));
}
function renderOps(){
 const o=data.ops;
 set('ops-body',o?'<div class="brief-title">'+wikiLink(o.location,'location')+'</div>'+
 '<div class="ops-info"><div><span class="detail-label">'+esc(t('mode'))+'</span>'+esc(o.mode)+'</div><div><span class="detail-label">'+esc(t('enemies'))+'</span>'+wikiLink(o.enemies,'enemy')+'</div></div>'+
 '<span class="detail-label">'+esc(t('mutations'))+'</span><div class="tags">'+(o.mutations??[]).map(tag).join('')+'</div>'+time(t('resets'),o.reset_at)+source(o):empty());
}
function renderCodes(){
 const o=data.codes, valid=o&&!isExpired(o.resets_at);
 set('codes-body',o?['alpha','bravo','charlie'].map(k=>'<div class="code-row"><span class="code-name">'+esc(k)+'</span><span class="code-value">'+esc(o[k]??'—')+'</span><button class="copy" data-copy="'+esc(o[k]??'')+'" '+(!valid||!o[k]?'disabled':'')+'>'+esc(t('copy'))+'</button></div>').join('')+(!valid?empty(t('noCodes')):'')+time(t('resets'),o.resets_at)+source(o):empty());
}
function renderMap(){
 const signals=mapSignals(data,$('show-silos').checked);
 const mapped=signals.filter(s=>s.point);
 if(!signals.some(s=>s.id===selected))selected=signals[0]?.id??'';
 set('markers',mapped.map(s=>'<button class="marker '+s.kind+(s.id===selected?' selected':'')+'" data-marker="'+s.id+'" style="left:'+s.point.x+'%;top:'+s.point.y+'%" aria-label="'+esc(s.name)+'" aria-pressed="'+(s.id===selected)+'"><span aria-hidden="true">'+(s.kind==='ops'?'⌖':s.kind==='gold'?'M':s.name[0])+'</span><span class="marker-label">'+esc(s.name)+'</span></button>').join(''));
 renderMapDetail(signals);
}
function renderMapDetail(signals){
 const s=signals.find(s=>s.id===selected);
 const missing=signals.filter(s=>!s.point);
 const missingNote=missing.length?'<div>'+esc(t('unmapped'))+': '+missing.map(s=>'<button type="button" class="ghost" data-marker="'+s.id+'">'+esc(s.name)+'</button>').join(' ')+'</div>':'';
 if(!s){set('map-detail',esc(t('signal'))+missingNote);return;}
 const title=s.kind==='silo'?t('silo')+' '+s.name:s.name;
 let description='',action='';
 if(s.kind==='ops'){description=s.feed.mode+' · '+s.feed.enemies;action='<a href="#ops">'+esc(t('openOps'))+'</a>';}
 else if(s.kind==='gold'){description=(phase(s.feed)==='active'?t('available'):t('next'))+' · '+t('list')+' '+s.feed.list+' · '+range(s.feed);action='<a href="#minerva">'+esc(t('openSale'))+'</a>';}
 else {description=s.feed&&!isExpired(s.feed.resets_at)?s.feed[s.id]??t('offAir'):t('noCodes');action='<a href="#codes">'+esc(t('openCodes'))+'</a>';}
 set('map-detail','<strong>'+esc(title)+'</strong>'+esc(description)+' · '+action+missingNote);
}
function checkKey(kind,feed){return 'overseer.check.'+locale+'.'+kind+'.'+feed.period_start;}
function renderChallengeRow(c,i,kind,feed,checked){
 const hint=challengeHint(c,locale), de=locale==='de-DE';
 const key=checkKey(kind,feed)+'.'+i+'.'+c.name, id=kind+'-tip-'+i, open=pinnedTips.has(key);
 const tipLabel=de?'Tipp anzeigen':'Show tip';
 return '<div class="challenge-row" data-tip-key="'+esc(key)+'"><div class="challenge-main">'+
 '<label class="challenge '+(checked?'checked':'')+'"><input type="checkbox" data-check="'+kind+'" data-index="'+i+'" '+(checked?'checked':'')+'><span class="challenge-name">'+esc(c.name)+(c.target!==null&&c.target!==undefined?' <span class="target">×'+num(c.target)+'</span>':'')+'</span><span class="reward">+'+num(c.score_reward)+'</span></label>'+
 '<button type="button" class="tip-trigger" aria-expanded="'+open+'" aria-controls="'+id+'" aria-label="'+esc(tipLabel+': '+c.name)+'" title="'+esc(tipLabel)+'">?</button></div>'+
 '<div class="challenge-tip" id="'+id+'" '+(open?'':'hidden')+'><div class="tip-kicker">'+esc(de?'FELD-TIPP':'FIELD TIP')+'</div><p>'+esc(hint.text)+'</p>'+
 (hint.links.length?'<div class="tip-links">'+hint.links.map(o=>link(o.url,o.title)).join('')+'</div>':'')+'</div></div>';
}
function renderChallenge(kind){
 const o=data[kind], body=kind+'-body';
 if(!o){$(kind+'-count').textContent='—';set(body,empty());return;}
 const list=o.challenges??[], key=checkKey(kind,o), stored=readStore(key,[]), checked=new Set(Array.isArray(stored)?stored:[]);
 const done=list.filter((v,i)=>checked.has(i)).length,total=list.reduce((n,x)=>n+(x.score_reward??0),0);
 $(kind+'-count').textContent=done+'/'+list.length;
 set(body,'<div class="time-row"><span>'+num(done)+' '+esc(t('done'))+'</span><span class="reward">'+num(total)+' '+esc(t('total'))+'</span></div><div class="progress-track" role="progressbar" aria-label="'+esc(t('done'))+'" aria-valuenow="'+done+'" aria-valuemin="0" aria-valuemax="'+list.length+'"><span style="width:'+(list.length?done/list.length*100:0)+'%"></span></div>'+
 list.map((c,i)=>renderChallengeRow(c,i,kind,o,checked.has(i))).join('')+time(t('resets'),o.reset_at)+source(o));
}
function renderMinerva(){
 const sale=saleFor(data);
 $('minerva-title').textContent=sale?t('list')+' '+sale.list+' · '+sale.location:t('sale');
 $('minerva-date').textContent=sale?range(sale):'';
 $('minerva-state').textContent=sale?(phase(sale)==='active'?t('available'):t('next')):'—';
 set('minerva-body',sale?((sale.big_sale?chip(t('bigSale'),'gold-chip'):'')+
 (sale.items?.length?'<div class="list-scroll">'+sale.items.map(o=>'<div class="inventory-item">'+wikiLink(o.name)+'<span class="price">◈ '+num(o.price_gold)+'</span></div>').join('')+'</div>':empty(t('pending')))+(!sale.inventory_complete&&sale.items?.length?empty(t('pending')):'')+source(data.minerva??data.next??data.schedule)):empty(t('noSale')));
 const schedule=(data.schedule?.schedule??[]).filter(o=>phase(o)!=='ended');
 set('schedule-body',schedule.length?schedule.map(o=>'<div class="schedule-item"><div><strong>'+esc(o.location)+' · '+esc(t('list'))+' '+esc(o.list)+'</strong><div class="tiny">'+esc(range(o))+'</div></div>'+chip(phase(o)==='active'?t('active'):o.big_sale?t('bigSale'):t('upcoming'),phase(o)==='active'?'':'neutral')+'</div>').join('')+source(data.schedule):empty(data.schedule?t('noSale'):t('offAir')));
}
function renderEvents(){
 const events=getEvents();
 set('events-body',events.length?events.map(o=>{
  const active=phase(o)==='active';
  return '<article class="event '+(active?'active-event':'')+'">'+chip(active?t('active'):t('upcoming'),active?'':'neutral')+'<h3>'+link(o.url,o.title)+'</h3><span class="event-date">'+esc(range(o))+'</span><div class="tags">'+(o.tags??[]).map(v=>tag(v.replaceAll('_',' '))).join('')+'</div></article>';
 }).join(''):empty(data.events?t('noEvents'):t('offAir')));
}
function renderShop(){
 $('shop-current').classList.toggle('active',!shopUpcoming);$('shop-current').setAttribute('aria-pressed',String(!shopUpcoming));
 $('shop-upcoming').classList.toggle('active',shopUpcoming);$('shop-upcoming').setAttribute('aria-pressed',String(shopUpcoming));
 const q=$('shop-search').value.trim().toLocaleLowerCase(locale);
 const feed=(shopUpcoming?data.upcoming:data.shop);
 const all=shopOffers(data,shopUpcoming), offers=all.filter(o=>(!q||o.item?.toLocaleLowerCase(locale).includes(q))&&(!$('shop-deals').checked||isDeal(o)));
 $('shop-count').textContent=num(offers.length)+' / '+num(all.length)+' '+t('offers');
 set('shop-body',offers.length?offers.map(o=>{
  const free=o.price_atoms===0||/\b(free|kostenlos|gratis)\b/i.test(o.price_text??'');
  return '<article class="offer"><div class="offer-top">'+chip(o.offer_type??'','neutral')+(o.discount_percent?chip('−'+o.discount_percent+'%','gold-chip'):'')+'</div><h3>'+wikiLink(o.item,'shop',feed?.source?.url)+'</h3><div><span class="price '+(free?'free':'')+'">'+esc(free?t('free'):Number.isFinite(o.price_atoms)?num(o.price_atoms)+' ATOMS':o.price_text||'—')+'</span><div class="tiny">'+esc(shopUpcoming?date(o.starts_at,true):date(o.ends_at,true))+'</div></div></article>';
 }).join(''):empty(!data.shop&&!data.upcoming?t('offAir'):all.length?t('noMatches'):t('noOffers')));
 if(feed?.source){$('shop-body').insertAdjacentHTML('beforeend','<div class="source" style="grid-column:1/-1">'+esc(t('source'))+': '+link(feed.source.url,feed.source.provider)+'</div>');}
}
function tick(){
 document.querySelectorAll('[data-until]').forEach(el=>{const val=countdown(el.dataset.until);el.textContent=val==='expired'?(el.classList.contains('value')?'—':t('expired')):val??'—';el.classList.toggle('expired',val==='expired');});
}
function render(){
 renderStatus();renderMetrics();renderOps();renderCodes();renderMap();renderChallenge('daily');renderChallenge('weekly');renderMinerva();renderEvents();renderShop();tick();
}
async function load(){
 const request=++generation, requestedLocale=locale;
 isLoading=true;$('refresh').disabled=true;renderStatus();
 const wikiRequest=fetch('./wiki-links.json',{cache:'no-cache'}).then(async r=>r.ok?await r.json():null).catch(()=>null);
 const entries=await Promise.all(Object.entries(FEEDS).map(async ([name,path])=>{
  try{const response=await fetch('./'+requestedLocale+'/'+path,{cache:'no-cache'});if(!response.ok)throw Error(response.status);const json=await response.json();if(json.locale!==requestedLocale||json.schema_version!==1)throw Error('Schema or locale mismatch');return [name,json];}catch{return [name,null];}
 }));
 const loadedWiki=await wikiRequest;
 if(request!==generation)return;
 wikiIndex=loadedWiki?.schema_version===1?loadedWiki:null;
 data=Object.fromEntries(entries);failures=entries.filter(([,v])=>!v).map(([k])=>k);isLoading=false;$('refresh').disabled=false;render();
}
$('locale').addEventListener('change',()=>{locale=$('locale').value;pinnedTips.clear();saveStore('overseer.locale',locale);data={};failures=[];selected='ops';translate();render();load();});
$('refresh').addEventListener('click',load);
$('show-silos').addEventListener('change',renderMap);
$('shop-current').addEventListener('click',()=>{shopUpcoming=false;renderShop();});
$('shop-upcoming').addEventListener('click',()=>{shopUpcoming=true;renderShop();});
$('shop-search').addEventListener('input',renderShop);
$('shop-deals').addEventListener('change',renderShop);
$('map-panel').addEventListener('click',ev=>{const b=ev.target.closest('[data-marker]');if(!b)return;selected=b.dataset.marker;document.querySelectorAll('.marker').forEach(m=>{m.classList.toggle('selected',m.dataset.marker===selected);m.setAttribute('aria-pressed',String(m.dataset.marker===selected));});renderMapDetail(mapSignals(data,$('show-silos').checked));});
$('codes-body').addEventListener('click',async ev=>{const b=ev.target.closest('[data-copy]');if(!b||b.disabled)return;try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent=t('copied');}catch{b.textContent=t('copyError');}setTimeout(()=>{if(b.isConnected)b.textContent=t('copy');},1800);});
// The help button is independent of the checkbox. Hover is a preview;
// clicking (including touch and keyboard) pins or collapses the inline tip.
function showTip(row,open){
 row.querySelector('.tip-trigger').setAttribute('aria-expanded',String(open));
 row.querySelector('.challenge-tip').hidden=!open;
}
$('challenges').addEventListener('pointerover',ev=>{
 const trigger=ev.target.closest('.tip-trigger');
 if(trigger&&ev.pointerType==='mouse')showTip(trigger.closest('.challenge-row'),true);
});
$('challenges').addEventListener('pointerout',ev=>{
 const row=ev.target.closest('.challenge-row');
 if(row&&ev.pointerType==='mouse'&&!row.contains(ev.relatedTarget)&&!row.contains(document.activeElement)&&!pinnedTips.has(row.dataset.tipKey))showTip(row,false);
});
$('challenges').addEventListener('click',ev=>{
 const trigger=ev.target.closest('.tip-trigger');if(!trigger)return;
 const row=trigger.closest('.challenge-row'), key=row.dataset.tipKey;
 if(pinnedTips.has(key)){pinnedTips.delete(key);showTip(row,false);}
 else {pinnedTips.add(key);showTip(row,true);}
});
$('challenges').addEventListener('focusout',ev=>{
 const row=ev.target.closest('.challenge-row');
 if(row&&!row.contains(ev.relatedTarget)&&!row.matches(':hover')&&!pinnedTips.has(row.dataset.tipKey))showTip(row,false);
});
$('challenges').addEventListener('keydown',ev=>{
 const row=ev.target.closest('.challenge-row');
 if(ev.key==='Escape'&&row&&!row.querySelector('.challenge-tip').hidden){
  pinnedTips.delete(row.dataset.tipKey);showTip(row,false);row.querySelector('.tip-trigger').focus();
 }
});
$('challenges').addEventListener('change',ev=>{
 const el=ev.target,kind=el.dataset.check;if(!kind||!data[kind])return;
 const key=checkKey(kind,data[kind]), stored=readStore(key,[]), values=new Set(Array.isArray(stored)?stored:[]), i=Number(el.dataset.index);
 if(el.checked)values.add(i);else values.delete(i);saveStore(key,[...values]);renderChallenge(kind);tick();document.querySelector('[data-check="'+kind+'"][data-index="'+i+'"]')?.focus();
});
translate();render();load();
setInterval(tick,15000);
setInterval(()=>{if(!isLoading&&!document.hidden)load();},300000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!isLoading)load();});
