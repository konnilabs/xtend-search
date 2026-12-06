import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';
import {WeatherService} from '../../server/weather/service.mjs';import {DwdService,parseDwd,pointInGeometry} from '../../server/weather/dwd.mjs';import {readZip} from '../../server/weather/zip.mjs';import {weatherCondition,weatherTemperature,WEATHER_BUDGETS} from '../../shared/weather.mjs';import {Store} from '../../server/control/store.mjs';import {ControlPlane} from '../../server/control/plane.mjs';import {zip,cap,place,weatherReply} from './weather-fixture.mjs';
import {SearchExecutor} from '../../server/control/executor.mjs';
import {parseSearch} from '../../server/search.mjs';
import {captureSearchResource,restoreSearchResource,clearSearchResources} from '../../frontend/cache-service-core.mjs';
const admin={actor:'admin',role:'administrator'};
test('explicit weather forms resolve the input afresh while tab/deep-link URLs retain the city',()=>{
 const url='http://fixture/search?q=ambiguous&categories=weather&language=all&time_range=&safesearch=1&location=2';
 assert.equal(parseSearch(new URL(url)).location,'2');
 assert.equal(parseSearch(new URL(url+'&location_q=ambiguous')).location,'');
 assert.equal(parseSearch(new URL(url+'&location_q=other')).location,'');
});
test('complete forecasts with a fresh partially mapped warning snapshot remain reusable until warning expiry',async()=>{
 const h=await harness();try{
  await h.approve();h.w.dwd={snapshot:{version:'partial-fixture'},async forLocation(){return {status:'partial',rows:[],message:'Nur teilweise zuordenbar.',version:'partial-fixture',expiresAt:h.now+60000};}};
  const result=await h.w.load(state('ambiguous','2'));
  assert.equal(result.cache.cacheable,true);assert.equal(result.cache.expiresAt,h.now+60000);assert.equal(result.weather.alerts.status,'partial');
  assert.equal(result.cache.alertsVersion,h.w.context().alertsVersion);
  for(const status of ['stale','unavailable']){h.w.dwd.forLocation=async()=>({status,rows:[],version:'partial-fixture',expiresAt:h.now+60000});assert.equal((await h.w.load(state('ambiguous','2'))).cache.cacheable,false);}
 }finally{await h.close();}
});
test('temperature conversion retains precision, handles negatives and missing values, and labels both units',()=>{
 for(const [c,f] of [[0,32],[-40,-40],[100,212],[18,64.4],[1.04,33.9],[-12.5,9.5]]){
  assert.equal(weatherTemperature(c,true).label,f+' °F');
  assert.equal(weatherTemperature(c).label,Math.round(c*10)/10+' °C');
 }
 for(const missing of [null,undefined,NaN,Infinity,'18'])assert.deepEqual(weatherTemperature(missing,true),{value:'–',label:'–'});
 assert.equal(weatherTemperature(-0.01).value,'0');
});
test('completed and incremental weather snapshots include both units without changing cache identity',async()=>{
 const h=await harness();try{
  await h.approve();const frames=[];for await(const frame of h.w.run(state('Fixture','1')))frames.push(frame);
  const data=frames.at(-1).data,w=data.weather;assert.equal(w.current.temperature,'18 °C');assert.equal(w.current.temperatureValue,'18');assert.equal(w.current.temperatureFahrenheit,'64.4');assert.equal(w.current.apparentFahrenheit,'Gefühlt 62.6 °F');
  assert.equal(w.hourly[0].rainValue,'20');assert.equal(w.daily[0].rainValue,'30');assert.equal(w.hourly[0].temperature,'18 °C');assert.equal(w.hourly[0].temperatureFahrenheit,'64.4');assert.equal(w.daily[0].low,'8 °C');assert.equal(w.daily[0].lowFahrenheit,'46.4');assert.equal(w.daily[0].highFahrenheit,'66.2');
  assert.equal(frames.find(f=>f.event==='weather.current').data.weather.current.temperatureFahrenheit,'64.4');
  const count=h.requests;const repeated=await h.w.load(state('Fixture','1'));assert.equal(h.requests,count);assert.deepEqual(repeated.cache.identity,data.cache.identity);
 }finally{await h.close();}
});
const state=(q='Fixture',location='')=>({q,location,category:'weather',language:'all',timeRange:'year',safeSearch:'1',page:1});
test('late weather capture preserves the DWD deadline and expired history refreshes only the warning provider',async t=>{
 const h=await harness({now:Date.UTC(2026,0,15,12)}),scope={version:'weather-expiry-test',contextKey:'public'};let dwdRequests=0,metadata=0;
 t.mock.method(Date,'now',()=>h.now);clearSearchResources();
 h.w.dwd=new DwdService({now:()=>h.now,fetchImpl:async()=>{dwdRequests++;return new Response(zip({'warning.xml':cap({id:'warning-'+dwdRequests,sent:h.now,expires:h.now+3600000})}));}});
 const context={cacheContextQuery:async()=>{metadata++;return h.w.context();}};
 try{
  await h.approve();const initial=await h.w.load(state('Fixture','1')),deadline=h.now+300000;
  assert.equal(initial.cache.expiresAt,deadline);assert.equal(initial.weather.alerts.status,'active');assert.equal(dwdRequests,1);assert.equal(h.requests,3);
  h.advance(299999);const late=await h.w.load(state('Fixture','1'));
  assert.equal(late.cache.expiresAt,deadline,'A new location view must not extend the shared warning snapshot lifetime');
  assert.equal(dwdRequests,1);assert.equal(h.requests,3);assert(captureSearchResource({data:late,scope}));
  const request={url:late.cache.url,scope};
  assert.equal((await restoreSearchResource(request,context)).data.cache.alertsVersion,initial.cache.alertsVersion);assert.equal(metadata,1);
  h.advance(1);
  assert.equal(await restoreSearchResource(request,context),null,'History cannot restore at the exact expiry boundary');
  assert.equal(metadata,1,'Expired entries are rejected before metadata validation');
  assert.equal(captureSearchResource({data:late,scope}),false,'An expired snapshot cannot be recaptured');
  const refreshed=await h.w.load(state('Fixture','1'));
  assert.equal(dwdRequests,2,'The expired DWD snapshot must really be fetched again');
  assert.equal(h.requests,3,'Geocoding, current and forecast provider caches remain fresh');
  assert.equal(refreshed.cache.expiresAt,deadline+300000);assert.notEqual(refreshed.cache.alertsVersion,initial.cache.alertsVersion);
  assert.equal(refreshed.weather.alerts.status,'active');assert(captureSearchResource({data:refreshed,scope}));
  assert.equal((await restoreSearchResource(request,context)).data.cache.alertsVersion,refreshed.cache.alertsVersion);assert.equal(metadata,2);
 }finally{clearSearchResources();await h.close();}
});
async function harness(options={}){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'weather-')),store=new Store(dir),adapter={status:'compatible',catalog:new Map(),async discover(){return this.catalog;}},plane=new ControlPlane({store,adapter});await plane.initialize();let requests=0,now=options.now??Date.now();const fetchImpl=async(url,{signal})=>{requests++;signal.throwIfAborted();const u=new URL(url);await new Promise(r=>setTimeout(r,options.delay||5));signal.throwIfAborted();if(options.failCurrent&&u.pathname==='/v1/forecast'&&u.searchParams.has('current'))throw new DOMException('Fixture timeout','TimeoutError');if(options.status)return new Response('{}',{status:options.status,headers:{'Retry-After':'60'}});return Response.json(u.pathname==='/v1/forecast'?weatherReply(u):u.pathname==='/v1/get'?place(Number(u.searchParams.get('id'))):{results:u.searchParams.get('name')==='missing'?[]:u.searchParams.get('name')==='ambiguous'?[place(1),place(2)]:[place(1)]});};const w=new WeatherService(plane,new SearchExecutor(plane,{sign:()=>''},'fixture'),{fetchImpl,enabled:true,now:()=>now,dwd:{snapshot:null,async forLocation(){return {status:'clear',rows:[],message:'Keine aktiven Warnungen',version:'none',expiresAt:now+300000};}}});return {w,plane,store,dir,get requests(){return requests;},get now(){return now;},advance(ms){now+=ms;},async approve(patch={}){return w.mutate({...WEATHER_BUDGETS,enabled:true,paused:false,alerts:true,revision:plane.revision,requestKey:randomUUID(),...patch},admin);},async close(){await plane.close();await fs.rm(dir,{recursive:true,force:true});}};}
test('weather is unapproved by default, roles/revision protect policy and GET weather identity preserves other filters',async()=>{const h=await harness();try{let result=await h.w.load(state());assert.match(result.errorMessage,/nicht freigegeben/);assert.equal(h.requests,0);await assert.rejects(()=>h.w.mutate({...WEATHER_BUDGETS,enabled:true,paused:false,alerts:true,revision:h.plane.revision,requestKey:randomUUID()},{actor:'viewer',role:'viewer'}));await h.approve();await assert.rejects(()=>h.approve({revision:0}));assert.equal(h.w.context().enabled,true);result=await h.w.load(state());assert.equal(result.cache.identity.timeRange,'year');assert.equal(result.cache.identity.safeSearch,'1');assert.equal(result.weather.hourly.length,24);assert.equal(result.weather.daily.length,7);assert.equal(result.weather.daily[0].label,'Heute');assert.ok(result.weather.daily.slice(1).every(d=>['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag'].includes(d.label)));assert.equal(new Set(result.weather.daily.map(d=>d.label)).size,7);assert.ok(result.weather.daily.every(d=>d.label!==d.conditionLabel));assert.ok(result.weather.hourly.every(h=>/^\d{2}:\d{2}$/.test(h.label)));assert.match(result.weather.hourly[0].label,/^\d{2}:\d{2}$/);assert.notEqual(result.weather.hourly[0].label,result.weather.hourly[0].conditionLabel);assert.equal(result.cache.cacheable,true);}finally{await h.close();}});
test('weather tabs follow rollout and Observatory approval, including deep links and administrative pauses',async()=>{
 const h=await harness();
 const hasWeather=s=>h.w.search.base(s).tabs.some(tab=>tab.id==='weather');
 try{
  for(const category of ['general','images','weather'])assert.equal(hasWeather({...state(''),category}),false);
  let result=await h.w.load(state());assert.equal(result.tabs.some(tab=>tab.id==='weather'),false);assert.equal(h.requests,0);
  await h.approve();assert.equal(hasWeather({...state(''),category:'general'}),true);assert.equal(h.w.context().enabled,true);
  h.w.blockedUntil=h.now+60000;assert.equal(hasWeather(state()),true,'a temporary provider cooldown does not remove an approved mode');
  await h.approve({paused:true});assert.equal(hasWeather(state()),false);assert.equal(h.w.context().enabled,false);
  result=await h.w.load(state());assert.equal(result.error,true);assert.equal(h.requests,0);
  await h.approve();h.w.enabled=false;assert.equal(hasWeather(state()),false);assert.equal(h.w.context().enabled,false);
  result=await h.w.load(state());assert.equal(result.error,true);assert.equal(h.requests,0);
 }finally{await h.close();}
});
test('shared provider caches coalesce, abort one waiter safely, expire without sessions and reserve weighted forecast budget',async()=>{const h=await harness({delay:30,now:Date.UTC(2026,0,15,12)});try{await h.approve();const abort=new AbortController(),one=h.w.load(state(),{signal:abort.signal}),two=h.w.load(state());setTimeout(()=>abort.abort(),5);await assert.rejects(()=>one);const result=await two;assert.equal(result.error,false);assert.equal(h.requests,3);assert.equal(h.w.budget.day,4);await h.w.load(state());assert.equal(h.requests,3);h.advance(16*60000);await h.w.load(state());assert.equal(h.requests,4);h.advance(31*60000);await h.w.load(state());assert.equal(h.requests,6);await h.approve({day:1});const failed=await h.w.load(state('uncached'));assert.match(failed.errorMessage,/budget/i);const durable=await h.store.call('load');assert.equal(durable.weather.day,1);assert.ok(!JSON.stringify(durable).includes('uncached'));assert.ok((await h.store.call('weatherBudget',{time:h.now})).day>=8);}finally{await h.close();}});
test('ambiguous/empty places do not request forecast, valid ID survives deep link, missing metrics stay neutral',async()=>{const h=await harness();try{await h.approve();let r=await h.w.load(state('ambiguous'));assert.equal(r.weather.places.length,2);assert.equal(h.requests,1);assert.match(r.weather.places[0].url,/location=1/);r=await h.w.load(state('missing'));assert.equal(r.emptyTitle,'Kein passender Ort gefunden');assert.equal(r.cache.cacheable,true);await h.w.load(state('missing'));assert.equal(h.requests,2);r=await h.w.load(state('ambiguous','2'));assert.equal(r.weather.place.id,2);assert.equal(r.weather.metrics.find(m=>m.id==='wind').value,'12 km/h');}finally{await h.close();}});
test('provider 429 is a bounded terminal state, no retry and no cache capture',async()=>{const h=await harness({status:429});try{await h.approve();let r=await h.w.load(state());assert.match(r.errorMessage,/pausiert/);assert.equal(r.stream.phase,'complete');assert.equal(r.cache.cacheable,false);assert.equal(h.requests,1);r=await h.w.load(state('another'));assert.equal(h.requests,1);}finally{await h.close();}});
test('two permits never exceed two concurrent calls, including queued aborts',async()=>{const h=await harness();try{let active=0,max=0;await Promise.all(Array.from({length:20},async()=>{const release=await h.w.slot(new AbortController().signal);active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;release();}));assert.equal(max,2);assert.equal(h.w.active,0);const a=await h.w.slot(new AbortController().signal),b=await h.w.slot(new AbortController().signal),c=new AbortController();const wait=h.w.slot(c.signal);c.abort();await assert.rejects(()=>wait);a();b();assert.equal(h.w.active,0);}finally{await h.close();}});
test('WMO codes have local day/night assets and neutral unknown/null fallback',()=>{for(const code of [0,1,2,3,45,48,51,53,55,56,57,61,63,65,66,67,71,73,75,77,80,81,82,85,86,95,96,99])assert.notEqual(weatherCondition(code).kind,'unknown');assert.match(weatherCondition(0,0).icon,/moon/);assert.match(weatherCondition(2,0).icon,/partly-night/);assert.equal(weatherCondition(1000).kind,'unknown');assert.equal(weatherCondition(null).kind,'unknown');});
test('DWD ZIP/XML limits reject paths, corrupt CRC, oversized archive and external entities',()=>{assert.throws(()=>readZip(zip({'../evil.xml':'x'})));assert.throws(()=>readZip(zip({'a':'long'}),{maxBytes:1}));const broken=zip({'a':'valid'});broken[31]^=1;assert.throws(()=>readZip(broken));assert.throws(()=>parseDwd(zip({'a.xml':'<!DOCTYPE alert [<!ENTITY x SYSTEM "file:///etc/passwd">]><alert>&x;</alert>'})));assert.throws(()=>parseDwd(zip({'a.xml':'<broken>'})));});
test('DWD update/cancel/expiry and polygon holes are honored; pinned geometry provenance matches',async()=>{const now=Date.now(),raw=zip({'a.xml':cap({id:'old'}),'b.xml':cap({id:'new',type:'Update',references:'DWD,old,sent'}),'c.xml':cap({id:'expired',expires:now-1})});assert.deepEqual(parseDwd(raw,now).alerts.map(a=>a.id),['new']);assert.equal(parseDwd(zip({'a.xml':cap({id:'old'}),'c.xml':cap({id:'cancel',type:'Cancel',references:'DWD,old,sent'})}),now).alerts.length,0);const geometry={type:'Polygon',coordinates:[[[0,0],[4,0],[4,4],[0,4],[0,0]],[[1,1],[2,1],[2,2],[1,2],[1,1]]]};assert.equal(pointInGeometry([3,3],geometry),true);assert.equal(pointInGeometry([1.5,1.5],geometry),false);assert.equal(pointInGeometry([0,2],geometry),true);const data=await fs.readFile(new URL('../../vendor-inputs/dwd/warncells.json',import.meta.url)),provenance=JSON.parse(await fs.readFile(new URL('../../vendor-inputs/dwd/provenance.json',import.meta.url)));assert.equal(createHash('sha256').update(data).digest('hex'),provenance.outputSha256);});
test('DWD snapshot freshness, exclusions, missing shapes and official ID fallback never falsely claim clear',async()=>{let now=Date.now(),fetches=0;const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dwd-')),file=path.join(dir,'cells.json');await fs.writeFile(file,JSON.stringify({cell:{type:'Polygon',coordinates:[[[13,52],[14,52],[14,53],[13,53],[13,52]]]}}));let payload=zip({'a.xml':cap({sent:now,expires:now+3600000,polygon:'',ids:'cell'})});const dwd=new DwdService({now:()=>now,geometryFile:file,fetchImpl:async()=>{fetches++;return new Response(payload);}});try{let r=await dwd.forLocation({...place(),countryCode:'DE'});assert.equal(r.status,'active');await dwd.forLocation({...place(),countryCode:'DE'});assert.equal(fetches,1);payload=zip({'a.xml':cap({sent:now,polygon:'',ids:'missing'})});now+=300001;r=await dwd.forLocation({...place(),countryCode:'DE'});assert.equal(r.status,'partial');payload=zip({'a.xml':cap({sent:now-3600000})});now+=300001;r=await dwd.forLocation({...place(),countryCode:'DE'});assert.equal(r.status,'stale');r=await dwd.forLocation(place(2));assert.equal(r.status,'not_covered');}finally{await fs.rm(dir,{recursive:true,force:true});}});

test('partial current failure preserves forecast with stable metric identities and completes without capture',async()=>{const h=await harness({failCurrent:true});try{await h.approve();const frames=[];for await(const frame of h.w.run(state('10115')))frames.push(frame);const final=frames.at(-1);assert.equal(final.event,'weather.summary');assert.equal(final.data.stream.phase,'complete');assert.equal(final.data.weather.hasForecast,true);assert.equal(final.data.weather.hasCurrent,false);assert.equal(final.data.weather.hourly.length,24);assert.equal(final.data.cache.cacheable,false);assert.equal(final.data.warnings.length,1);const initial=frames.find(f=>f.event==='weather.location');assert.deepEqual(initial.data.weather.metrics.map(m=>m.id),final.data.weather.metrics.map(m=>m.id));assert.equal(final.data.weather.metrics.length,7);}finally{await h.close();}});
test('weather approval and weighted quota survive an actual storage restart',async()=>{const h=await harness();try{await h.approve();await h.w.load(state());const before=await h.store.call('weatherBudget',{time:h.now});await h.plane.close();const store=new Store(h.dir),adapter={status:'compatible',catalog:new Map(),async discover(){return this.catalog;}},plane=new ControlPlane({store,adapter});try{await plane.initialize();assert.equal(plane.weatherState.enabled,true);assert.deepEqual(await store.call('weatherBudget',{time:h.now}),before);}finally{await plane.close();}}finally{await fs.rm(h.dir,{recursive:true,force:true});}});
test('malformed CAP geometry cannot produce a complete clear snapshot',()=>{assert.equal(parseDwd(zip({'a.xml':cap({polygon:'52,13 53,13'})})).incomplete,true);assert.equal(parseDwd(zip({'a.xml':cap({extra:'<geocode><valueName>EXCLUDE_POLYGON</valueName><value>91,0 92,0 92,1 91,0</value></geocode>'})})).incomplete,true);});

test('rolling weather limits retain the previous month at the UTC boundary',async()=>{const h=await harness();try{await h.approve();const date=new Date(h.now),boundary=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);h.advance(boundary-30000-h.now);await h.store.call('weatherReserve',{time:h.now,units:5});h.advance(60000);assert.deepEqual(await h.store.call('weatherBudget',{time:h.now}),{minute:5,hour:5,day:0,month:0});const reserved=await h.store.call('weatherReserve',{time:h.now,units:1});assert.equal(reserved.ok,true);assert.deepEqual(reserved.totals,{minute:6,hour:6,day:1,month:1});}finally{await h.close();}});

test('German postal codes resolve locally, retain leading zeros and never fall through to a foreign match',async()=>{
 const h=await harness();
 try{
  await h.approve();
  for(const [postcode,city,latitude] of [['10115','Berlin',52.5323],['01067','Dresden',51.0547]]){
   const result=await h.w.load(state(' '+postcode+' '));
   assert.equal(result.weather.place.name,city);
   assert.equal(result.weather.place.countryCode,'DE');
   assert.equal(result.weather.place.latitude,latitude);
   assert.equal(result.weather.place.id,'de-postcode:'+postcode);
   assert.equal(result.weather.hasForecast,true);
   assert.equal(result.weather.hasCurrent,true);
  }
  assert.equal(h.requests,4,'Only current and forecast are requested for each postcode');
  assert.equal(h.w.budget.day,6);
  assert.equal((await h.w.load(state('99999'))).empty,true);
  assert.equal(h.requests,4,'Unknown German postcodes must not dispatch another lookup');
 }finally{await h.close();}
});
