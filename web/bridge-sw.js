const frameParents=new Map();
const languageByClient=new Map();
const cookiesByClient=new Map();
let cookieDb;
const prefix=new URL('__luci__/',self.registration.scope).pathname;

self.addEventListener('message',event=>{
  if(event.data?.type==='argondash-language'&&event.source?.id){
    const language=event.data.language==='en'?'en':'ru';
    languageByClient.set(event.source.id,language);
    event.waitUntil((async()=>{
      await saveLanguage(event.source.id,language);
      event.ports[0]?.postMessage({type:'argondash-language-saved',language});
    })());
  }
});
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(self.registration.scope.replace(self.location.origin,'')))return;
  if(url.pathname.startsWith(prefix)){
    if(event.request.mode==='navigate'&&event.resultingClientId&&event.clientId)frameParents.set(event.resultingClientId,event.clientId);
    event.respondWith(proxyRequest(event.request,event.clientId,url));
    return;
  }
  if(event.request.mode==='navigate')event.respondWith(fetch(event.request).then(withIsolationHeaders));
});

async function withIsolationHeaders(response){
  const headers=new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy','same-origin');
  headers.set('Cross-Origin-Embedder-Policy','require-corp');
  headers.set('Cross-Origin-Resource-Policy','same-origin');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

async function proxyRequest(request,clientId,url){
  const parentId=frameParents.get(clientId)||clientId;
  let client=parentId?await self.clients.get(parentId).catch(()=>null):null;
  if(!client||client.frameType!=='top-level'){
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    client=windows.find(item=>item.frameType==='top-level'&&item.url.startsWith(self.registration.scope))||null;
  }
  if(!client)return new Response('Emulator page is not connected',{status:503});
  const jar=await getCookieJar(client.id);
  const language=await getLanguage(client.id);
  const path='/'+url.pathname.slice(prefix.length)+url.search;
  const headers=[];
  for(const [name,value] of request.headers){
    const lower=name.toLowerCase();
    if(['host','connection','content-length','cookie','accept-language','origin','referer'].includes(lower))continue;
    headers.push(`${name}: ${value}`);
  }
  if(jar.size)headers.push(`Cookie: ${[...jar].map(([key,value])=>`${key}=${value}`).join('; ')}`);
  headers.push(`Accept-Language: ${language==='ru'?'ru-RU,ru;q=0.9,en;q=0.7':'en-US,en;q=0.9,ru;q=0.7'}`);
  const body=['GET','HEAD'].includes(request.method)?null:await request.arrayBuffer();
  const channel=new MessageChannel();
  const result=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Bridge timeout')),135000);
    channel.port1.onmessage=event=>{clearTimeout(timer);event.data?.error?reject(new Error(event.data.error)):resolve(event.data)};
  });
  const transfer=[channel.port2];if(body)transfer.push(body);
  client.postMessage({type:'argondash-request',method:request.method,path,headers,body},transfer);
  let upstream;
  try{upstream=await result}catch(error){return new Response(String(error),{status:504})}
  const responseHeaders=new Headers();
  let cookiesChanged=false;
  const lines=String(upstream.headers||'').split(/\r?\n/);
  for(const line of lines){
    const colon=line.indexOf(':');if(colon<1)continue;
    const name=line.slice(0,colon).trim();const value=line.slice(colon+1).trim();
    const low=name.toLowerCase();
    if(['set-cookie','connection','transfer-encoding','content-length','content-encoding','keep-alive'].includes(low)){
      if(low==='set-cookie'){rememberCookie(jar,value);cookiesChanged=true;}
      continue;
    }
    try{responseHeaders.append(name,value)}catch{}
  }
  cookiesByClient.set(client.id,jar);
  if(cookiesChanged)await saveCookieJar(client.id,jar);
  if(upstream.status>=300&&upstream.status<400&&responseHeaders.has('location')){
    let location=responseHeaders.get('location');
    if(location?.startsWith('/'))location=prefix.slice(0,-1)+location;
    else if(location)location=location.replace(/^https?:\/\/(?:192\.168\.1\.1|localhost)(?::\d+)?/i,prefix.slice(0,-1));
    if(location)responseHeaders.set('location',location);
  }
  let responseBody=upstream.body?new Uint8Array(upstream.body):new Uint8Array();
  const contentType=responseHeaders.get('content-type')||'';
  if(/text\/html|javascript|json|text\/css/i.test(contentType)){
    const text=new TextDecoder().decode(responseBody);
    const root=prefix.slice(0,-1);
    const rewritten=text
      .replaceAll('http://192.168.1.1',root)
      .replaceAll('https://192.168.1.1',root)
      .replaceAll('/cgi-bin/',`${root}/cgi-bin/`)
      .replaceAll('/luci-static/',`${root}/luci-static/`)
      .replace(/(["'])\/ubus(\/?)\1/g,(_,quote,slash)=>`${quote}${root}/ubus${slash}${quote}`)
      .replaceAll('href="/"',`href="${root}/"`)
      .replaceAll("href='/",`href='${root}/`)
      .replaceAll('action="/',`action="${root}/`)
      .replaceAll("action='/",`action='${root}/`);
    responseBody=new TextEncoder().encode(rewritten);
  }
  if(request.mode==='navigate'){
    responseHeaders.set('Cross-Origin-Opener-Policy','same-origin');
    responseHeaders.set('Cross-Origin-Embedder-Policy','require-corp');
    responseHeaders.set('Cross-Origin-Resource-Policy','same-origin');
  }
  return new Response(['204','304'].includes(String(upstream.status))?null:responseBody,{status:upstream.status||502,headers:responseHeaders});
}
function rememberCookie(map,value){
  const pair=value.split(';',1)[0];const equals=pair.indexOf('=');if(equals<1)return;
  const name=pair.slice(0,equals).trim();
  if(/max-age\s*=\s*0/i.test(value)||/expires=Thu, 01 Jan 1970/i.test(value))map.delete(name);else map.set(name,pair.slice(equals+1).trim());
}
function openCookieDb(){
  if(cookieDb)return cookieDb;
  cookieDb=new Promise((resolve,reject)=>{
    const request=indexedDB.open('argondash-openwrt-demo',1);
    request.onupgradeneeded=()=>{
      if(!request.result.objectStoreNames.contains('cookies'))request.result.createObjectStore('cookies');
      if(!request.result.objectStoreNames.contains('preferences'))request.result.createObjectStore('preferences');
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return cookieDb;
}
async function getLanguage(id){
  if(languageByClient.has(id))return languageByClient.get(id);
  try{
    const db=await openCookieDb();
    const value=await new Promise((resolve,reject)=>{
      const request=db.transaction('preferences','readonly').objectStore('preferences').get(id);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    const language=value==='en'?'en':'ru';languageByClient.set(id,language);return language;
  }catch{return 'ru'}
}
async function saveLanguage(id,language){
  try{
    const db=await openCookieDb();
    await new Promise((resolve,reject)=>{
      const transaction=db.transaction('preferences','readwrite');
      transaction.objectStore('preferences').put(language,id);
      transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);
    });
  }catch{}
}
async function getCookieJar(id){
  if(cookiesByClient.has(id))return cookiesByClient.get(id);
  try{
    const db=await openCookieDb();
    const value=await new Promise((resolve,reject)=>{
      const request=db.transaction('cookies','readonly').objectStore('cookies').get(id);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const jar=new Map(value||[]);cookiesByClient.set(id,jar);return jar;
  }catch{return new Map()}
}
async function saveCookieJar(id,jar){
  try{
    const db=await openCookieDb();
    await new Promise((resolve,reject)=>{
      const transaction=db.transaction('cookies','readwrite');
      transaction.objectStore('cookies').put([...jar],id);
      transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);
    });
  }catch{}
}
