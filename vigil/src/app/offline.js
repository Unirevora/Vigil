/** Registers the offline shell on secure origins. Failures stay silent because
 * offline support is an enhancement and must never block local writing. */
export function registerOfflineShell({
  location=globalThis.location,
  navigator:nav=globalThis.navigator,
  secure=globalThis.isSecureContext,
  moduleUrl=import.meta.url
}={}){
  if(!location||!nav||typeof nav.serviceWorker?.register!=='function')return false;
  if(!['https:','http:'].includes(location.protocol)||!secure)return false;
  try{
    const root=new URL('../../',moduleUrl);
    const scope=new URL('./',root);
    const worker=new URL('sw.js',root);
    Promise.resolve(nav.serviceWorker.register(worker,{scope})).catch(()=>{});
    return true;
  }catch{
    return false;
  }
}
