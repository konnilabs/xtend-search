import places from '../../vendor-inputs/postcodes/de.json' with {type:'json'};
export function germanPostcodePlace(postcode){
 if(!Object.hasOwn(places,postcode))return null;
 const [name,latitude,longitude]=places[postcode];
 return {id:`de-postcode:${postcode}`,name,label:`${postcode} ${name} · Deutschland`,latitude,longitude,countryCode:'DE',timezone:'Europe/Berlin'};
}
