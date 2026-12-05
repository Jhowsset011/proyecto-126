export const VERSION = '2.0.0';
export const CATEGORIES = [
 {key:'monitores',label:'Monitores',seed:'monitor gamer',icon:'Monitor'},
 {key:'impresoras',label:'Impresoras',seed:'impresora',icon:'Printer'},
 {key:'consolas',label:'Consolas',seed:'consola ps5',icon:'Gamepad2'},
 {key:'graficas',label:'Tarjetas gráficas',seed:'tarjeta grafica',icon:'Cpu'},
 {key:'laptops',label:'Laptops gamer',seed:'laptop gamer',icon:'Laptop'},
 {key:'sillas',label:'Sillas gamer',seed:'silla gamer',icon:'Armchair'},
 {key:'mesas',label:'Mesas gaming',seed:'escritorio gamer',icon:'Table2'},
 {key:'cases',label:'Cases',seed:'case gamer pc',icon:'Box'},
 {key:'fuentes',label:'Fuentes de poder',seed:'fuente de poder pc',icon:'Zap'},
 {key:'coolers',label:'Refrigeración AIO',seed:'refrigeracion liquida pc',icon:'Fan'},
 {key:'audifonos',label:'Audífonos gamer',seed:'audifonos gamer',icon:'Headphones'},
 {key:'teclados',label:'Teclados y mouse',seed:'teclado mecanico mouse gamer',icon:'Keyboard'},
 {key:'almacenamiento',label:'SSD y RAM',seed:'ssd nvme memoria ram',icon:'HardDrive'},
 {key:'energia',label:'UPS y energía',seed:'ups para computadora',icon:'BatteryCharging'},
];
export function normalize(s:unknown):string {return String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();}
const MATCHES:Record<string,RegExp> = {
 monitores:/\bmonitor(?:es)?\b/,impresoras:/\bimpresora(?:s)?\b/,consolas:/\b(ps5|ps4|playstation|xbox|nintendo|consola)\b/,
 graficas:/\b(rtx|gtx|radeon|gpu)\b|tarjeta(?:s)? (?:de )?(?:video|grafica)/,laptops:/\b(laptop|notebook|portatil)\b/,
 sillas:/\bsilla/,mesas:/\b(mesa|escritorio)\b/,cases:/\b(case|gabinete|chasis)\b/,fuentes:/fuente(?:s)? (?:de )?(poder|alimentacion)|power supply|\bpsu\b/,
 coolers:/refrigeracion liquida|enfriamiento liquido|water cooling|\baio\b/,audifonos:/audifono|headset|auricular/,
 teclados:/teclado|\bmouse\b/,almacenamiento:/\b(ssd|nvme|ram|ddr[345])\b/,energia:/\bups\b|inversor/,
};
// El producto principal es el que se nombra primero («audífonos para PS5» → audífonos).
// Excepción: una GPU mencionada junto a una laptop describe la laptop («RTX 4060 laptop»).
export function categoryFor(text:string):string {
 const t=normalize(text);let best='otros',pos=Infinity;
 for(const c of CATEGORIES){const m=MATCHES[c.key].exec(t);if(m&&m.index<pos){best=c.key;pos=m.index;}}
 return best==='graficas'&&MATCHES.laptops.test(t)?'laptops':best;
}
export function intentFor(query:string):{level:'alta'|'media'|'exploratoria';reason:string} {
 const t=normalize(query);
 if(/como (reparar|instalar|arreglar|configurar)|\b(driver|drivers|manual|reparacion|tutorial|definicion)\b|\bque es\b/.test(t))return {level:'exploratoria',reason:'Consulta de información, configuración o reparación.'};
 if(/\b(comprar|compro|busco|cotizar|cotizacion|disponible|disponibilidad)\b|donde (comprar|consigo|conseguir)|entrega (hoy|inmediata)/.test(t))return {level:'alta',reason:'La frase expresa búsqueda de compra, cotización o disponibilidad.'};
 if(/\b(precio|precios|oferta|ofertas|barato|barata|cuesta|envio|tienda)\b/.test(t))return {level:'media',reason:'La frase evalúa precio, oferta o condiciones de venta.'};
 return {level:'exploratoria',reason:'Identifica un producto; no expresa una compra de forma explícita.'};
}
export function parseNumber(raw:unknown):number|null {
 if(typeof raw==='number')return Number.isFinite(raw)&&raw>=0?raw:null;
 let s=String(raw??'').replace(/RD\$|DOP|USD|\$|\s/gi,'');if(!s||!/^[\d.,]+$/.test(s))return null;
 const dot=s.lastIndexOf('.'),comma=s.lastIndexOf(',');
 if(dot>=0&&comma>=0){const decimal=Math.max(dot,comma);s=s.slice(0,decimal).replace(/[.,]/g,'')+'.'+s.slice(decimal+1);}
 else {const sep=dot>=0?'.':comma>=0?',':null;if(sep){const parts=s.split(sep);s=parts.length===2&&parts[1].length<=2?parts[0]+'.'+parts[1]:parts.join('');}}
 const n=Number(s);return Number.isFinite(n)&&n>=0?n:null;
}
// Acepta abreviaturas de Keyword Planner: «1K – 10K», «1 mil – 10 mil», «1 M».
function parseVolumeNumber(raw:string):number|null {
 const m=/^(.*?)\s*(k|mil|m|mill(?:on|ones)?)\.?$/i.exec(raw.trim());if(!m)return parseNumber(raw);
 const n=parseNumber(m[1]);if(n===null)return null;const factor=/^(k|mil)$/i.test(m[2])?1e3:1e6;return Math.round(n*factor);
}
export function parseVolume(raw:unknown):{min:number;max:number}|null {
 const s=String(raw??'').trim();if(!s||s==='—'||s==='--')return null;
 const parts=s.split(/\s*[-–]\s*/);if(parts.length>2)return null;const a=parseVolumeNumber(parts[0]);const b=parts.length>1?parseVolumeNumber(parts[1]):a;
 return a!==null&&b!==null&&Number.isInteger(a)&&Number.isInteger(b)&&a<=b?{min:a,max:b}:null;
}
export function csvRows(input:string):string[][] {
 const txt=input.replace(/^\uFEFF/,'');const lines=txt.split(/\r?\n/);
 // El separador se elige con la fila cuyo campo coincide exactamente con un encabezado conocido;
 // así un preámbulo como «Keyword Stats …» o «1 de noviembre, 2025 - …» no lo determina.
 const header=/^"?\s*(keyword|palabra clave|consulta|termino|término|query)\s*"?$/i;
 const seps=['\t',';',','];const found=lines.map(l=>seps.find(s=>l.split(s).length>1&&l.split(s).some(c=>header.test(c.trim())))).find(Boolean);
 const first=lines.find(l=>/keyword|palabra clave|consulta|termino|query/i.test(l))??lines[0]??'';
 const sep=found??[...seps.map(s=>[s,first.split(s).length] as const)].sort((a,b)=>b[1]-a[1])[0][0];
 let row:string[]=[],cell='',quoted=false;const rows:string[][]=[];
 for(let i=0;i<txt.length;i++){const ch=txt[i];if(ch==='"'){if(quoted&&txt[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(!quoted&&ch===sep){row.push(cell);cell='';}else if(!quoted&&(ch==='\n'||ch==='\r')){if(ch==='\r'&&txt[i+1]==='\n')i++;row.push(cell);if(row.some(c=>c.trim()))rows.push(row);row=[];cell='';}else cell+=ch;}
 if(quoted)throw new Error('El CSV contiene comillas sin cerrar.');row.push(cell);if(row.some(c=>c.trim()))rows.push(row);return rows;
}
export type KeywordRow={query:string;category:string;product:string;volumeMin:number|null;volumeMax:number|null;previousMin:number|null;previousMax:number|null;intent:ReturnType<typeof intentFor>};
export function parseKeywords(text:string):{rows:KeywordRow[];warnings:string[]} {
 const grid=csvRows(text);const headerIndex=grid.findIndex(r=>r.some(c=>/^(keyword|palabra clave|query|consulta|termino)$/.test(normalize(c))));if(headerIndex<0)throw new Error('No se encontró la columna Keyword, Palabra clave o consulta.');
 const h=grid[headerIndex].map(normalize);const idx=(rx:RegExp)=>h.findIndex(x=>rx.test(x));const q=idx(/^(keyword|palabra clave|query|consulta|termino)$/),v=idx(/avg.*monthly|promedio.*busquedas|busquedas.*mensuales|^volumen$|^volume$/),p=idx(/^producto$|^product$/),c=idx(/^categoria$|^category$/),prev=idx(/^volumen anterior$|^previous_volume$/);
 if(v<0)throw new Error('Falta una columna de volumen: Avg. monthly searches, Promedio de búsquedas mensuales o volumen.');
 const seen=new Set<string>(),rows:KeywordRow[]=[],warnings:string[]=[];
 for(const row of grid.slice(headerIndex+1)){const query=(row[q]??'').trim();if(!query)continue;const key=normalize(query);if(seen.has(key)){warnings.push('Consulta repetida omitida: '+query);continue;}seen.add(key);const vol=parseVolume(row[v]);if(!vol)throw new Error(`Volumen inválido o ausente para «${query}». Corrígelo antes de importar.`);const previous=prev>=0?parseVolume(row[prev]):null;
 const explicit=c>=0?normalize(row[c]):'';const cat=CATEGORIES.find(x=>x.key===explicit||normalize(x.label)===explicit)?.key??categoryFor(query);
 rows.push({query,category:cat,product:p>=0&&row[p]?.trim()?row[p].trim():query,volumeMin:vol.min,volumeMax:vol.max,previousMin:previous?.min??null,previousMax:previous?.max??null,intent:intentFor(query)});}
 if(!rows.length)throw new Error('El archivo no contiene consultas válidas.');if(rows.length>5000)throw new Error('El límite es de 5,000 consultas por importación.');return {rows,warnings};
}
export type Product={name:string;category:string;brand:string;price:number;stock:boolean;reference:string};
const PRODUCT_TITLES:Record<string,RegExp>={
 monitores:/^monitor\b/,impresoras:/^impresora\b/,consolas:/^(consola (sony|microsoft|nintendo|playstation|ps5|xbox)|playstation|ps5|xbox|nintendo switch)\b/,
 graficas:/^(tarjeta (de )?(video|grafica)|gpu|vga)\b/,laptops:/^(laptop|notebook|portatil)\b/,sillas:/^silla\b/,mesas:/^(mesa|escritorio)\b/,
 cases:/^(case|gabinete|chasis)\b/,fuentes:/^(fuente (de )?(poder|alimentacion)|power supply)\b/,coolers:/^(refrigeracion liquida|enfriamiento liquido|water cooling|cooler)\b/,
 audifonos:/^(audifonos?|headset|auriculares?)\b/,teclados:/^(mouse|teclado|combo)\b/,almacenamiento:/^(disco (solido|ssd)|ssd|memoria (ram|\d)|memorias? ddr|unidad (ssd|estado solido)|kit (de )?memoria)/,energia:/^(ups|inversor)\b/
};
export function catalogProducts(input:unknown):Product[]{
 const data=input as {products?:Record<string,unknown>[]};if(!Array.isArray(data?.products))throw new Error('El catálogo no contiene un arreglo products.');
 return data.products.flatMap(p=>{const name=String(p.name??'');const taxonomy=normalize(`${p.category??''} ${p.subcategory??''}`);const text=normalize(name);if(/\b(toner|tinta|cartucho|cable|adaptador|soporte|funda|repuesto|servicio|licencia|mouse pads?|alfombrilla|controles|control de juego)\b/.test(taxonomy)||/^(toner|tinta|cartucho|cable|adaptador|soporte|funda|repuesto|servicio|licencia)\b/.test(text)||/\b(soporte para|mouse pad|control para)\b/.test(text))return [];
 const category=categoryFor(taxonomy)==='otros'?categoryFor(name):categoryFor(taxonomy);if(category==='otros'||!PRODUCT_TITLES[category]?.test(text))return [];if(category==='monitores'&&/videoportero|cctv/.test(text))return [];if(category==='fuentes'&&!/\b\d{3,4}\s*w(?:atts)?\b/.test(text))return [];if(['laptops','sillas','mesas','audifonos'].includes(category)&&!/gamer|gaming|\brtx\b|\bgtx\b/.test(text))return [];const price=parseNumber(p.price);if(price===null||price<=0)return [];const stock=p.stock===true||(typeof p.stock==='number'&&p.stock>0);return [{name,category,brand:String(p.brand??''),price,stock,reference:String(p.reference??'')}];});
}
export function canonicalUrl(url:string):string|null {try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol))return null;for(const k of [...u.searchParams.keys()])if(/^(utm_|fbclid|gclid)/.test(k))u.searchParams.delete(k);u.hash='';return u.toString();}catch{return null;}}
export function localEvidence(text:string,url:string):boolean {let host='';try{host=new URL(url).hostname;}catch{return false;}return /\.do$/.test(host)||/republica dominicana|santo domingo|santiago de los caballeros|\brd\$|\bdop\b/.test(normalize(text));}
export function safeEvidenceUrl(url:string):string|null{return canonicalUrl(url);}

export function productMatchesQuery(query:string,text:string):boolean {
 const clean=(s:string)=>normalize(s).replace(/\bmonitores\b/g,'monitor').replace(/\bimpresoras\b/g,'impresora').replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=clean(query).split(' ').filter(t=>t.length>1&&!['de','del','para','en','un','una','el','la','los','las','comprar','precio','precios','busco'].includes(t));
 const words=clean(text).split(' ');return tokens.length>0&&tokens.every(t=>words.includes(t));
}
