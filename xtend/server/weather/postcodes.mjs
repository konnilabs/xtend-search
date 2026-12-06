import {existsSync,readFileSync} from 'node:fs';

let places;
export function germanPostcodePlace(postcode){
 // The server service bundle moves at build time. Like the DWD dataset, the
 // postcode index is resolved from the installation root shared by both hosts.
 if(!places){
  const file='vendor-inputs/postcodes/de.json';
  places=JSON.parse(readFileSync(existsSync('xtend/'+file)?'xtend/'+file:file,'utf8'));
 }
 if(!Object.hasOwn(places,postcode))return null;
 const [name,latitude,longitude]=places[postcode];
 return {id:`de-postcode:${postcode}`,name,label:`${postcode} ${name} · Deutschland`,latitude,longitude,countryCode:'DE',timezone:'Europe/Berlin'};
}
