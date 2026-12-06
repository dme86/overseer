export const FEEDS = {
  season:'season/current.json', ops:'daily-ops/current.json', codes:'nuke-codes/current.json',
  daily:'challenges/daily.json', weekly:'challenges/weekly.json', events:'events/current.json',
  minerva:'minerva/current.json', next:'minerva/next.json', schedule:'minerva/schedule.json',
  shop:'atomic-shop/current.json', upcoming:'atomic-shop/upcoming.json'
};
export const timestamp = v => typeof v === 'string' && v ? Date.parse(v) : NaN;
export const isExpired = (v, now = Date.now()) => Number.isFinite(timestamp(v)) && timestamp(v) <= now;
export const phase = (o, now = Date.now()) => {
  if (isExpired(o.ends_at, now)) return 'ended';
  if (timestamp(o.starts_at) > now) return 'upcoming';
  return Number.isFinite(timestamp(o.starts_at)) || o.active === true ? 'active' : 'unknown';
};
export function countdown(v, now = Date.now()) {
  const ms = timestamp(v) - now;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 'expired';
  const m = Math.ceil(ms / 60000), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return [d && d+'d', h && h+'h', (m % 60)+'m'].filter(Boolean).join(' ');
}
export function saleFor(feeds, now = Date.now()) {
  const records = [feeds.minerva?.sale, feeds.next?.sale, ...(feeds.schedule?.schedule ?? [])].filter(Boolean);
  return records.find(v => phase(v, now) === 'active') ??
    records.filter(v => phase(v, now) === 'upcoming').sort((a,b) => timestamp(a.starts_at)-timestamp(b.starts_at))[0] ?? null;
}
export function shopOffers(feeds, upcoming, now = Date.now()) {
  const records = [...(feeds.shop?.offers ?? []), ...(feeds.upcoming?.offers ?? [])];
  const seen = new Set();
  return records.filter(o => {
    const key = JSON.stringify([o.item,o.starts_at,o.ends_at,o.offer_type,o.price_text]);
    if (seen.has(key)) return false;
    seen.add(key);
    return phase(o,now) === (upcoming ? 'upcoming' : 'active') || (!upcoming && phase(o,now)==='unknown' && o.active === true);
  });
}
export const isDeal = o => Number(o.discount_percent)>0 || o.price_atoms===0 || /\b(free|kostenlos|gratis)\b/i.test(o.price_text ?? '');
export const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Known, verified articles take precedence over search. Unknown feed entries always
// get a wiki search, never a guessed article URL which may return a missing page.
const wikiArticles = new Map([
  ['Solar armor','Solar_armor'], ['Solarrüstung','Solar_armor'],
  ['Plasma caster','Plasma_caster_(Fallout_76)'], ['Plasmawerfer','Plasma_caster_(Fallout_76)'],
  ['Plasma cutter','Plasma_cutter'], ['Plasmaschneider','Plasma_cutter'],
  ['Floater freezer grenade','Floater_freezer_grenade'], ['Eis-Floater-Granate','Floater_freezer_grenade'],
  ['Science chalkboards','Plan: Science chalkboards'], ['Wissenschafts-Kreidetafeln','Plan: Science chalkboards'],
  ['Super mutant tube','Plan: Super mutant tube'], ['Supermutanten-Röhre','Plan: Super mutant tube'],
  ['Overgrown','Overgrown'], ['Überwucherte','Overgrown'],
].map(([name,article])=>[normalize(name),article]));

const wikiPlanFamilies = [
  ['solar armor','Solar_armor'], ['solarrustung','Solar_armor'],
  ['plasma caster','Plasma_caster_(Fallout_76)'], ['plasmawerfer','Plasma_caster_(Fallout_76)'],
  ['plasma cutter','Plasma_cutter'], ['plasmaschneider','Plasma_cutter'],
];

export function wikiTarget(name, locale='en-US', kind='item') {
  if(typeof name!=='string'||!name.trim())return null;
  const text=name.trim();
  const isPlan=/^(?:plan|bauplan|recipe|rezept):\s*/i.test(text);
  const title=text.replace(/^(?:plan|bauplan|recipe|rezept):\s*/i,'');
  const key=normalize(title);
  const family=isPlan?wikiPlanFamilies.find(([prefix])=>
    key===prefix||key.startsWith(prefix+' ')):null;
  const article=wikiArticles.get(key)??family?.[1];
  const base='https://fallout.fandom.com';
  if(article) return {url:base+'/wiki/'+encodeURIComponent(article.replaceAll(' ','_')),direct:true};

  // Bethesda's Atomic Shop names are English in both of Overseer's locales.
  // Localized names elsewhere are looked up in the corresponding language wiki.
  const language=locale==='de-DE'&&kind!=='shop'?'/de':'';
  const query=(kind==='shop'?'Fallout 76 ': '')+text;
  return {url:base+language+'/wiki/Special:Search?query='+encodeURIComponent(query),direct:false};
}
const places = [
  [58,15,'Crater'],[63,35,'Fort Atlas'],[59,55,'Whitespring','The Whitespring Resort','Whitespring Resort'],
  [59,73,'Foundation'],
  [36,76,'The Burning Mine','Das brennende Bergwerk'],[31,30,'Morgantown High School'],
  [37,36,'Arktos Pharma Biome Labs'],[23,61,'Charleston Capitol Building'],
  [31,60,'Community Center','Bürgerhaus'],[34,91,'Garrahan Mining Headquarter','Garrahan Mining Headquarters','Garrahan Mining Hauptquartier'],
  [82,84,'Glassed Cavern','Verglaste Höhle'],[82,48,'The Burrows','Die Höhlen'],
  [38,83,'Uncanny Caverns','Unheimliche Höhlen'],[88,58,'Valley Galeria','Valley Galleria'],
  [76,24,'Vault 94'],[53,90,'Vault 96'],[77,76,'Watoga High School'],[83,73,'Watoga Raider Arena'],
  [68,57,'West Tek','West Tek Research Center']
];
const placeByName = new Map(places.flatMap(([x,y,...aliases])=>aliases.map(name=>[normalize(name),{x,y}])));
export const position = name => placeByName.get(normalize(name)) ?? null;
export const SILOS = [{id:'alpha',name:'Alpha',x:65,y:51},{id:'bravo',name:'Bravo',x:62,y:22},{id:'charlie',name:'Charlie',x:57,y:84}];
export function mapSignals(feeds, showSilos, now = Date.now()) {
  const signals = [];
  if (feeds.ops && !isExpired(feeds.ops.reset_at,now)) {
    const p = position(feeds.ops.location);
    signals.push({id:'ops',kind:'ops',name:feeds.ops.location,point:p,feed:feeds.ops});
  }
  const sale = saleFor(feeds,now);
  if(sale) signals.push({id:'minerva',kind:'gold',name:sale.location,point:position(sale.location),feed:sale});
  if(showSilos) for(const silo of SILOS) signals.push({id:silo.id,kind:'silo',name:silo.name,point:silo,feed:feeds.codes});
  return signals;
}
