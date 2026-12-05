import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const compile=path=>ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const data=js=>'data:text/javascript;base64,'+Buffer.from(js).toString('base64');
const domain=data(compile('../lib/google-ads.ts'));
const bridge=compile('../pages-app/google-ads.ts').replace("import config from './google-config.json';",'const config={clientId:"test-only.apps.googleusercontent.com",customerId:"9956391072"};').replace("'../lib/google-ads'",JSON.stringify(domain));
test('la sesión envía el token solo a Google, no lo serializa y exige reconectar tras un 401',async()=>{
 const oldWindow=globalThis.window,oldFetch=globalThis.fetch;let sent;
 globalThis.window={google:{accounts:{oauth2:{initTokenClient:options=>({requestAccessToken:()=>options.callback({access_token:'TEST_TOKEN_NEVER_REAL',expires_in:3600,scope:'https://www.googleapis.com/auth/adwords'})})}}}};
 const session=await import(data(bridge));
 try{await session.loadGoogleIdentity();await session.connectAds();assert.equal(session.adsConnected(),true);
 globalThis.fetch=async(url,options)=>{sent={url,options};return {ok:true,json:async()=>({results:[{text:'monitor MSI',keywordMetrics:{avgMonthlySearches:'0'}}]})};};
 const report=await session.googleDemand('monitor MSI');assert.equal(report.status,'ok');assert.equal(report.keywords[0].average,0);assert.equal(sent.url,'https://googleads.googleapis.com/v26/customers/9956391072:generateKeywordHistoricalMetrics');assert.equal(sent.options.headers.Authorization,'Bearer TEST_TOKEN_NEVER_REAL');assert.deepEqual(JSON.parse(sent.options.body).geoTargetConstants,['geoTargetConstants/2214']);assert.equal(JSON.stringify(report).includes('TEST_TOKEN'),false);assert.equal(JSON.stringify(session.adsState()).includes('TEST_TOKEN'),false);
 globalThis.fetch=async()=>({ok:false,status:401});const expired=await session.googleDemand('monitor MSI');assert.equal(expired.status,'error');assert.equal(session.adsConnected(),false);assert.equal((await session.googleDemand('monitor MSI')).status,'sin_conectar');
 }finally{session.disconnectAds();globalThis.window=oldWindow;globalThis.fetch=oldFetch;}
});
