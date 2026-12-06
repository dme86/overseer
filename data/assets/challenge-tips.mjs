// Deterministic hints. No inference service, runtime API or generated prose.
// Material rules: Nuka Knights (bulk scrapping) and the linked component guides.
import {normalize} from './model.mjs';
const norm = value => normalize(String(value ?? '').replaceAll('ß','ss'));
const navigator = 'https://nukesdragons.com/fallout-76/challenges';
const db = 'https://nukesdragons.com/fallout-76/db/';
const junkGuide = 'https://fo76challenges.com/guides/components';
const bulkGuide = de => de
 ? 'https://nukaknights.com/blog/tipp-fuer-alle-verwerte-schrott-challenges.html'
 : 'https://nukaknights.com/articles/tip-for-all-scrap-junk-challenges.html';

// English and German aliases, craftable bulk status, examples of actual scrap.
// Bulk purchased from vendors is not the same as bulk the player can craft.
const materials = [
 ['acid','saure',true,'Abraxo cleaner, coolant, makeshift batteries and bags of chlorine.','Abraxo-Putzmittel, Kühlmittel, provisorische Batterien und Chlorsäcke.'],
 ['adhesive','kleber',true,'Duct tape and wonderglue.','Klebeband und Wunderkleber.'],
 ['aluminum','aluminium',true,'Aluminum cans, trays and alarm clocks.','Aludosen, Tabletts und Wecker.'],
 ['antiseptic','antiseptikum',false,'Toothpaste, turpentine and Abraxo cleaner.','Zahnpasta, Terpentin und Abraxo-Putzmittel.'],
 ['asbestos','asbest',false,'Oven mitts and fire extinguishers.','Ofenhandschuhe und Feuerlöscher.'],
 ['ballistic fiber','ballistische faser',false,'Military ammo bags and military-grade duct tape.','Militärische Munitionstaschen und Militär-Klebeband.'],
 ['black titanium','schwarzes titan',false,'Loot miner suit scrap from mole miners.','Plündere Anzugschrott von Grubenhauer-Gegnern.'],
 ['bone','knochen',true,'Animal bones and skulls.','Tierknochen und Schädel.'],
 ['ceramic','keramik',true,'Coffee cups, plates and vases.','Kaffeetassen, Teller und Vasen.'],
 ['circuitry','schaltkreise',false,'Military-grade circuit boards, hot plates and telephones.','Militärische Platinen, Kochplatten und Telefone.'],
 ['cloth','stoff',true,'Pre-war money and pillows.','Vorkriegsgeld und Kissen.'],
 ['concrete','beton',true,'Bags of cement.','Zementsäcke.'],
 ['copper','kupfer',true,'Light bulbs, fuses and telephones.','Glühbirnen, Sicherungen und Telefone.'],
 ['cork','kork',true,'Globes and baseballs.','Globen und Baseballs.'],
 ['crystal','kristall',false,'Cameras and microscopes.','Kameras und Mikroskope.'],
 ['fertilizer','dunger',true,'Bags of fertilizer.','Düngersäcke.'],
 ['fiberglass','glasfaser',false,'Composite skis and cigar boxes.','Verbundski und Zigarrenkisten.'],
 ['fiber optics','glasfaser optik',false,'Microscopes and biometric scanners.','Mikroskope und biometrische Scanner.'],
 ['gear','zahnrader',true,'Desk fans and typewriters.','Tischventilatoren und Schreibmaschinen.'],
 ['glass','glas',true,'Empty bottles, drinking glasses and bowls. Search bars and diners.','Leere Flaschen, Trinkgläser und Schüsseln. Suche in Bars und Diners.'],
 ['gold','gold',false,'Gold watches and gold-plated lighters.','Golduhren und vergoldete Feuerzeuge.'],
 ['lead','blei',true,'Weights, dumbbells and pencils.','Gewichte, Hanteln und Bleistifte.'],
 ['leather','leder',true,'Baseball gloves and teddy bears.','Baseballhandschuhe und Teddybären.'],
 ['oil','ol',true,'Oil cans and blowtorches.','Ölkannen und Lötbrenner.'],
 ['plastic','plastik',true,'Plastic cutlery, plates and cafeteria trays.','Plastikbesteck, Plastikteller und Cafeteria-Tabletts.'],
 ['rubber','gummi',true,'Basketballs and kickballs.','Basketbälle und Kickbälle.'],
 ['screw','schrauben',false,'Desk fans, typewriters and globes.','Tischventilatoren, Schreibmaschinen und Globen.'],
 ['silver','silber',false,'Silver bowls, silver cutlery and silver lockets.','Silberschüsseln, Silberbesteck und Silbermedaillons.'],
 ['spring','federn',true,'Clipboards and cameras.','Klemmbretter und Kameras.'],
 ['steel','stahl',true,'Tin cans and spare weapons.','Konservendosen und überzählige Waffen.'],
 ['wood','holz',true,'Wooden blocks and pencils.','Holzklötze und Bleistifte.'],
];
const materialMap = new Map(materials.flatMap(row=>[row[0],row[0]+'s',row[1],...(row[0]==='fiber optics'?['glasfaseroptik']:[]),...(row[0]==='plastic'?['kunststoff']:[])].map(name=>[name,row])));
const guide = (url,title) => ({url,title});
const locations = (slug,de) => guide(db+(slug==='mirelurks'?'npcs/':'challenges/')+slug,de?'Fundorte & Karte':'Locations & map');
const general = de => guide(navigator,de?'Challenge-Navigator':'Challenge navigator');
function materialHint(name,de) {
 const match = name.match(/^scrap junk to produce (.+)$/) ?? name.match(/^verwerte schrott um (.+) herzustellen$/);
 if (!match) return null;
 const material = materialMap.get(match[1]);
 if (!material) return null;
 const [en,,bulk,examplesEn,examplesDe]=material;
 const links=[guide(bulkGuide(de),de?'Nuka Knights · Schrott-Tipp':'Nuka Knights · scrapping guide')];
 if (en==='acid') return {
  text:de?'Schon Säure im Lager? Stelle an der Bastelwerkbank ein Säure-Gebinde her (15 Säure + 2 Plastik) und verwerte es wieder. Ohne Vorrat: '+examplesDe+' Suche bei Arktos Pharma, der Blackwater-Mine oder Silva Homestead.':'Already have Acid? Craft Bulk Acid at a Tinker’s Workbench (15 Acid + 2 Plastic), then scrap it. Need supplies? '+examplesEn+' Try Arktos Pharma, Blackwater Mine or Silva Homestead.',
  links:[...links,locations('acid',de)]
 };
 if (en==='glass') links.push(guide(db+'components/glass',de?'Glas · Schrott & Fundorte':'Glass · junk and locations'));
 else links.push(guide(junkGuide+'/'+en.replaceAll(' ','-'),de?'Schrottteile & Fundorte':'Junk items & locations'));
 // Display the translated examples, not the normalized material name.
 return {text: (bulk
  ? de?'Hast du das Material bereits? Stelle an der Bastelwerkbank eine große Menge davon her (kostet zusätzlich 2 Plastik je Gebinde) und verwerte sie wieder. Ohne Vorrat: ':'Already have the material? Craft its bulk version at a Tinker’s Workbench (2 extra Plastic per bulk), then scrap it. Need supplies? '
  : de?'Dieses Material lässt sich nicht selbst zu einer großen Menge bündeln. Sammle und verwerte die passenden Schrottteile: ':'You cannot craft this material into bulk yourself. Collect and scrap the matching junk: ')
   +(de?examplesDe:examplesEn),links};
}

// Match only complete, unqualified names so special conditions are never lost.
const rows=[
 [['complete a daily quest','schliesse eine tagesquest ab'],'Open the Pip-Boy’s Daily tab and finish an available daily quest; Camden Park and Whitespring have several. A daily SCORE challenge is not a daily quest.','Öffne im Pip-Boy den Tagesquest-Reiter und erledige eine verfügbare Tagesquest; Camden Park und Whitespring bieten mehrere. Eine SCORE-Challenge zählt nicht.','daily-quest'],
 [['gold star complete a daily challenge','complete a gold star daily challenge','goldstern schliesse eine tagliche challenge ab','schliesse eine tagliche goldstern challenge ab'],'Complete the required number of daily challenges to earn that day’s Gold Star. Weekly Gold Stars require separate daily completions.','Erledige die geforderte Anzahl Tages-Challenges für den Goldstern. Für Wochen-Goldsterne brauchst du mehrere abgeschlossene Tage.'],
 [['repeatable under rank 100 gain xp','wiederholbar unter rang 100 erhalte ep'],'Earn XP through enemies, quests and public events; Intelligence and XP buffs help. Only counts below Season rank 100.','Sammle EP durch Gegner, Quests und öffentliche Events. Intelligenz und EP-Buffs helfen. Zählt nur unter Season-Rang 100.'],
 [['repeatable at rank 100 or above complete a public event','wiederholbar ab rang 100 schliesse ein offentliches event ab'],'Join public events marked with an exclamation point on the world map and finish them successfully. Counts from Season rank 100.','Nimm an öffentlichen Events mit Ausrufezeichen auf der Weltkarte teil und schließe sie erfolgreich ab. Zählt ab Season-Rang 100.'],
 [['craft a grenade mine or thrown weapon','stelle eine granate mine oder wurfwaffe her'],'Open a Tinker’s Workbench, choose a known grenade or mine recipe and craft the required number.','Öffne die Bastelwerkbank und stelle die geforderte Menge bekannter Granaten oder Minen her.'],
 [['rank up a perk card','erhohe den rang einer skill karte'],'In the perk menu, combine duplicate cards that have not reached their maximum rank.','Kombiniere im Skill-Karten-Menü doppelte Karten, die ihren maximalen Rang noch nicht erreicht haben.'],
 [['build anything in a workshop or c a m p','baue etwas in werkstatten oder c a m p s'],'Build cheap objects such as wooden floors or decorations in your C.A.M.P. or claimed workshop; remove extras afterward.','Baue günstige Objekte wie Holzböden oder Deko im C.A.M.P. oder einer beanspruchten Werkstatt. Entferne sie danach wieder.'],
 [['complete an event or activity','schliesse ein event oder eine aktivitat ab'],'Join an event in the world map and stay until it completes successfully.','Tritt einem Event auf der Weltkarte bei und bleibe bis zum erfolgreichen Abschluss.'],
 [['craft bulk wood','stelle eine grosse menge holz her'],'Craft Bulk Wood at a Tinker’s Workbench using wood and plastic. You can scrap the bulk afterward to get the wood back.','Stelle große Mengen Holz an der Bastelwerkbank aus Holz und Plastik her. Danach kannst du sie wieder verwerten.'],
 [['collect pre war food','eat pre war food','sammle vorkriegsnahrung','iss vorkriegsnahrung'],'Look for packaged food such as Cram, Sugar Bombs and canned meals at Starlight Drive-In or Sunday Brothers’ Cabin. Consume it only if the task asks you to eat.','Suche abgepackte Nahrung wie Cram, Sugar Bombs und Konserven am Starlight Drive-In oder bei der Sunday Brothers’ Cabin. Iss sie nur, wenn die Challenge das verlangt.','pre-war-food'],
 [['eat a box of dandy boy apples','iss eine kiste dandy boy apfel'],'Search food shelves and kitchens, including Highway Town or Nuka-World on Tour. Eat the box of Dandy Boy Apples from your inventory.','Suche in Küchen und Lebensmittelregalen, etwa in Highway Town oder Nuka-World on Tour. Iss die Dandy-Boy-Äpfel aus deinem Inventar.','pre-war-food'],
 [['collect any flavor of nuka cola','drink nuka cola','sammle irgendeine nuka cola sorte','trinke eine nuka cola'],'Try Starlight Drive-In, Sunday Brothers’ Cabin and Kanawha Nuka-Cola Plant. A Nuka-Cola Collectron at your C.A.M.P. also helps. Pick up bottles for collection challenges; drink the required cola from your inventory for drinking challenges.','Suche am Starlight Drive-In, bei der Sunday Brothers’ Cabin und in der Kanawha-Nuka-Cola-Fabrik. Auch ein Nuka-Cola-Sammler im C.A.M.P. hilft. Hebe Flaschen für Sammel-Challenges auf; trinke die verlangte Sorte aus dem Inventar für Trink-Challenges.','nuka-cola'],
 [['kill a mirelurk','tote einen mirelurk'],'Try Wendigo Cave, Uncanny Caverns or Spruce Knob Lake.','Suche in der Wendigo-Höhle, den Uncanny Caverns oder am Spruce Knob Lake.','mirelurks'],
 [["cripple a mirelurk s limb",'verkruppele ein mirelurk korperteil'],'Try Wendigo Cave or Spruce Knob Lake. Target legs or arms; Concentrated Fire enables limb targeting in V.A.T.S.','Suche in der Wendigo-Höhle oder am Spruce Knob Lake. Ziele auf Beine oder Arme; die Skill-Karte Konzentriertes Feuer ermöglicht Körperteil-Ziele in V.A.T.S.','mirelurks'],
 [['kill insects','tote insekten'],'Try Carleton Mine or Shenandoah Visitor Center for insects.','Suche etwa in der Carleton-Mine oder am Shenandoah Visitor Center nach Insekten.','insects'],
 [['kill a scorched','tote einen verbrannten'],'Try Morgantown Airport, Helvetia or Poseidon Energy Plant.','Suche am Flughafen Morgantown, in Helvetia oder beim Poseidon-Kraftwerk.','scorched'],
];
const rules=new Map(rows.flatMap(row=>row[0].map(name=>[name,row])));
function sourceLinks(challenge) {
 if(!Array.isArray(challenge?.tips))return [];
 return challenge.tips.flatMap(tip=>{
  try {
   const url=new URL(tip.url);
   if(url.protocol!=='https:'||!['nukaknights.com','www.nukaknights.com'].includes(url.hostname)||url.username||url.password||url.port||!/^\/(articles|blog)\//.test(url.pathname)||typeof tip.title!=='string'||!tip.title.trim())return [];
   url.hash='';url.search='';
   return [guide(url.href,'Nuka Knights · '+tip.title.trim())];
  } catch{return [];}
 });
}
export function challengeHint(challenge,locale='en-US') {
 const de=locale==='de-DE', name=norm(challenge?.name);
 let hint=materialHint(name,de);
 if (!hint&&rules.has(name)) {
  const [,en,ger,slug]=rules.get(name);
  hint={text:de?ger:en,links:slug?[locations(slug,de)]:[]};
 }
 const scraped=sourceLinks(challenge);
 const links=[...scraped,...(hint?.links??[])];
 if (!links.length&&!hint)links.push(general(de));
 const seen=new Set();
 return {
  text:hint?.text??(scraped.length?(de?'Passende Anleitung für diese Challenge:':'A guide matching this challenge:'):(de?'Noch kein geprüfter Kurztipp für diese Challenge. Suche im Challenge-Navigator nach passenden Fundorten.':'No verified quick tip for this challenge yet. Look up matching locations in the Challenge Navigator.')),
  links:links.filter(({url})=>!seen.has(url)&&seen.add(url)),
  kind:hint?'quick':scraped.length?'guide':'fallback',
 };
}
