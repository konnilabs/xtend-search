import {focusElement} from './browser-capabilities.mjs';
import {installCategoryTabs} from './category-tabs.mjs';
import {installFilterMotion} from './filter-motion.mjs';
import {installMotd} from './motd.mjs';
import {installFeedback} from './feedback.mjs';
import {installFavicons} from './favicons.mjs';
import {installAbout} from './about.mjs';
import {installPreferences} from './preferences.mjs';
import {installImagePreview} from './preview.mjs';
import {installSearchAlerts} from './alerts.mjs';
import {installResultImages} from './images.mjs';
import {installSearchStreaming} from './standalone-streaming.mjs';
import {installFilterNavigation} from './filter-navigation.mjs';
import {installSearchMotion} from './search-motion.mjs';
// Browser integration only. XTend owns navigation, history, state and all UI commits.
export function installSearchHost(){
 let draft='',revision=0,submittedRevision=0,pending=false;
 const command=(name,payload={})=>window.XTendPage?.getRuntime()?.dispatchCommand(name,payload).catch(()=>{});
 installFeedback();
 installFilterNavigation(command);
 installFilterMotion(command);
 const motion=installSearchMotion();
 installCategoryTabs();
 installAbout();installMotd();
 installFavicons();
 installPreferences(command);
 installImagePreview(command);
 installSearchAlerts(command);
 installResultImages(command);
 installSearchStreaming();
 const visibility=()=>void command('search.weather.visible',{visible:!document.hidden});document.addEventListener('visibilitychange',visibility);window.addEventListener('xtend-page:ready',visibility);
 let activityQueue=Promise.resolve(),presentationGeneration=0;
 const activity=(name,payload={},own=presentationGeneration)=>activityQueue=activityQueue.catch(()=>{}).then(()=>own===presentationGeneration?command(name,payload):undefined);
 window.addEventListener('xtend-page:ready',()=>{const streaming=['pending','partial'].includes(window.XTendPage.page.props?.['search.data']?.stream?.phase);void activity('search.streaming',{busy:streaming,message:''});});
 document.addEventListener('input',event=>{if(event.target.id==='search-input'){draft=event.target.value;revision++;}},true);
 window.addEventListener('xtend-page:event',async({detail:event})=>{
  if(event.type==='ready'){const streaming=['pending','partial'].includes(window.XTendPage?.page?.props?.['search.data']?.stream?.phase);await activity('search.streaming',{busy:streaming,message:''});}
  if(event.type==='pending'){
   const own=++presentationGeneration;pending=true;submittedRevision=revision;
   const target=new URL(event.url,location.origin);
   if(target.pathname==='/'&&!target.searchParams.get('q')?.trim()){draft='';revision++;submittedRevision=revision;await command('search.home',{key:'search-input:'+own});}
   // Commit only presentation immediately; PageClient still owns data/history.
   // Slow page/asset responses must not postpone the intentional header move.
   await activity('search.pending',{view:target.searchParams.get('q')?.trim()?'results':'home'},own);
   if(own===presentationGeneration)motion.commit();
  }
  if(event.type==='navigate'){
   const newerInput=pending && revision>submittedRevision;
   pending=false;
   if(newerInput){await command('search.edit',{value:draft});focusElement(document.getElementById('search-input'), {preventScroll:true});}
   // The results heading owns the count; this region reports loading and errors.
   const streaming=['pending','partial'].includes(event.page.props?.['search.data']?.stream?.phase);
   await activity('search.streaming',{busy:streaming,message:''});
   motion.commit();
  }
  if(event.type==='error'){pending=false;await activity('search.ready',{message:'Die Anfrage ist fehlgeschlagen. Bitte erneut suchen.'});motion.commit();}
 });
 window.addEventListener('keydown',event=>{
  if(!document.querySelector('#search-about[open],#report-discard-dialog[open]') && event.key==='/' && !event.ctrlKey && !event.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable){event.preventDefault();focusElement(document.getElementById('search-input'));}
 });
}
