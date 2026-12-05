import config from './google-config.json';
import {historicalRequest,parseAdsKeywords,type AdsDemand} from '../lib/google-ads';
const SCOPE='https://www.googleapis.com/auth/adwords';
type TokenResponse={access_token?:string;expires_in?:number;scope?:string;error?:string};
type GoogleIdentity={accounts:{oauth2:{initTokenClient:(config:{client_id:string;scope:string;include_granted_scopes:boolean;callback:(r:TokenResponse)=>void;error_callback:()=>void})=>{requestAccessToken:(options:{prompt:string})=>void}}}};
const identity=()=> (window as unknown as {google?:GoogleIdentity}).google;
// Short-lived credentials remain only in this module's memory, never in a record,
// URL, IndexedDB, localStorage, backup, log, or public configuration file.
let token='',expiresAt=0,customerId=config.customerId,expiration:ReturnType<typeof setTimeout>|undefined;
let ready=false,loadError='',loading:Promise<void>|undefined,busy=false;
const listeners=new Set<()=>void>();
const emit=()=>listeners.forEach(fn=>fn());
export const subscribeAds=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
export const adsConnected=()=>!!token&&Date.now()<expiresAt-30000;
export const adsState=()=>({configured:/^[\w-]+\.apps\.googleusercontent\.com$/.test(config.clientId),ready,loadError,busy,connected:adsConnected(),customerId});
export function setAdsCustomer(value:string){const clean=value.replaceAll('-','').trim();if(!/^\d{10}$/.test(clean))throw new Error('El ID de cliente debe contener 10 dígitos.');customerId=clean;emit();}
export function disconnectAds(){token='';expiresAt=0;clearTimeout(expiration);emit();}
export function loadGoogleIdentity(){
 if(loading)return loading;if(!adsState().configured)return Promise.resolve();
 loading=new Promise<void>((resolve,reject)=>{if(identity()?.accounts.oauth2){ready=true;emit();resolve();return;}const script=document.createElement('script');let settled=false;const timer=setTimeout(()=>finish(false),15000);
 function finish(ok:boolean){if(settled)return;settled=true;clearTimeout(timer);if(ok&&identity()?.accounts.oauth2){ready=true;emit();resolve();}else{loadError='No se pudo cargar la conexión de Google. Revisa tu conexión o el bloqueo de contenido y recarga la página.';emit();reject(new Error(loadError));}}
 script.src='https://accounts.google.com/gsi/client';script.async=true;script.referrerPolicy='no-referrer';script.onload=()=>finish(true);script.onerror=()=>finish(false);document.head.appendChild(script);
 });return loading;
}
export function connectAds():Promise<void>{
 if(!ready||!adsState().configured)throw new Error('La conexión con Google todavía no está preparada.');
 if(busy)throw new Error('Ya hay una autorización de Google en curso.');
 return new Promise((resolve,reject)=>{busy=true;emit();let settled=false;const timer=setTimeout(()=>fail('La autorización no se completó. Puedes volver a intentarlo.'),120000);
 function fail(message:string){if(settled)return;settled=true;clearTimeout(timer);busy=false;emit();reject(new Error(message));}
 const client=identity()!.accounts.oauth2.initTokenClient({client_id:config.clientId,scope:SCOPE,include_granted_scopes:false,callback:r=>{if(settled)return;if(r.error||!r.access_token||!r.scope?.split(' ').includes(SCOPE)){fail('Google no concedió el permiso necesario. Puedes volver a conectar cuando quieras.');return;}settled=true;clearTimeout(timer);token=r.access_token;expiresAt=Date.now()+Math.min(Number(r.expires_in)||3600,3600)*1000;busy=false;clearTimeout(expiration);expiration=setTimeout(disconnectAds,Math.max(0,expiresAt-Date.now()-30000));emit();resolve();},error_callback:()=>fail('Se cerró o bloqueó la ventana de autorización de Google.')});
 try{client.requestAccessToken({prompt:'select_account'});}catch{fail('No se pudo abrir la autorización. Permite la ventana emergente de Google e inténtalo de nuevo.');}
 });
}
export async function googleDemand(query:string,related:string[]=[]):Promise<AdsDemand>{
 const base={source:'Google Ads API' as const,country:'DO' as const,language:'es' as const,network:'GOOGLE_SEARCH' as const,observedAt:new Date().toISOString(),keywords:[]};
 if(!adsConnected())return {...base,status:'sin_conectar',error:'Conecta Google Ads para consultar el volumen de este producto.'};
 try{
  // Validate the primary phrase independently so it cannot silently disappear.
  historicalRequest([query]);const body=historicalRequest([query,'comprar '+query,'precio '+query,...related]);
  const response=await fetch('https://googleads.googleapis.com/v26/customers/'+customerId+':generateKeywordHistoricalMetrics',{method:'POST',credentials:'omit',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  if(!response.ok){if(response.status===401){disconnectAds();throw new Error('La autorización venció. Vuelve a conectar Google Ads.');}if(response.status===403)throw new Error('Google denegó la consulta. Verifica el acceso Basic para palabras clave y el acceso de tu cuenta al ID de cliente indicado.');if(response.status===429)throw new Error('Google limitó temporalmente las consultas. Inténtalo más tarde.');throw new Error('Google no pudo completar la consulta (HTTP '+response.status+'). No se generaron estimaciones.');}
  return {...base,status:'ok',keywords:parseAdsKeywords(await response.json())};
 }catch(e){return {...base,status:'error',error:e instanceof TypeError?'No se pudo conectar con Google Ads desde el navegador. Revisa tu conexión o bloqueo de contenido.':(e as Error).name==='TimeoutError'?'Google tardó demasiado en responder. Inténtalo de nuevo.':(e as Error).message};}
}
