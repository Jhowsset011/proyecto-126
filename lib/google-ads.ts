// Google Ads v26. IDs verified against Google's geo-target CSV and language table.
export const ADS_COUNTRY='geoTargetConstants/2214';
export const ADS_LANGUAGE='languageConstants/1003';
export type MonthlySearch={period:string;searches:number|null};
export type AdsKeyword={query:string;closeVariants:string[];average:number|null;monthly:MonthlySearch[];advertiserCompetition:string|null};
export type AdsDemand={status:'ok'|'error'|'sin_conectar';source:'Google Ads API';country:'DO';language:'es';network:'GOOGLE_SEARCH';observedAt:string;keywords:AdsKeyword[];error?:string};
const months=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
export const adsKey=(text:string)=>text.toLowerCase().normalize('NFKC').replace(/\s+/g,' ').trim();
export function adsCount(value:unknown):number|null {
 if(value===null||value===undefined||value==='')return null;
 if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+$/.test(value)))return null;
 const n=Number(value);return Number.isSafeInteger(n)&&n>=0?n:null;
}
export function historicalRequest(keywords:string[]){
 const seen=new Set<string>();const clean=keywords.map(k=>k.trim()).filter(k=>{const key=adsKey(k);if(!key||k.length>80||k.split(/\s+/).length>10||seen.has(key))return false;seen.add(key);return true;}).slice(0,20);
 if(!clean.length)throw new Error('La consulta debe tener hasta 80 caracteres y 10 palabras.');
 return {keywords:clean,geoTargetConstants:[ADS_COUNTRY],language:ADS_LANGUAGE,keywordPlanNetwork:'GOOGLE_SEARCH',includeAdultKeywords:false};
}
export function parseAdsKeywords(payload:unknown):AdsKeyword[]{
 const data=payload as {results?:unknown[]};if(data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).length===0)return [];if(!Array.isArray(data?.results))throw new Error('Google no devolvió una lista de métricas reconocible.');
 return data.results.flatMap(raw=>{
  const r=raw as Record<string,unknown>;if(typeof r.text!=='string'||!r.text.trim())return [];
  const metric=(r.keywordMetrics??{}) as Record<string,unknown>,points=new Map<string,number|null>();
  for(const item of Array.isArray(metric.monthlySearchVolumes)?metric.monthlySearchVolumes:[]){const p=item as Record<string,unknown>,year=adsCount(p.year),month=months.indexOf(String(p.month));if(year===null||year<2000||year>2100||month<0)continue;points.set(year+'-'+String(month+1).padStart(2,'0'),adsCount(p.monthlySearches));}
  const periods=[...points.keys()].sort(),monthly:MonthlySearch[]=[];
  if(periods.length){let cursor=periods[0];for(let i=0;i<60&&cursor<=periods[periods.length-1];i++){monthly.push({period:cursor,searches:points.get(cursor)??null});const [y,m]=cursor.split('-').map(Number);cursor=m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');}}
  return [{query:r.text,closeVariants:Array.isArray(r.closeVariants)?r.closeVariants.filter((v):v is string=>typeof v==='string'):[],average:adsCount(metric.avgMonthlySearches),monthly,advertiserCompetition:typeof metric.competition==='string'?metric.competition:null}];
 });
}
export function primaryAdsKeyword(query:string,keywords:AdsKeyword[]):AdsKeyword|undefined{return keywords.find(k=>[k.query,...k.closeVariants].some(text=>adsKey(text)===adsKey(query)));}
