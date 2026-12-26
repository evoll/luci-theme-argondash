const languageByClient=new Map();
const cookiesByClient=new Map();
let cookieDb;
const prefix=new URL('__luci__/',self.registration.scope).pathname;

self.addEventListener('message',event=>{
  if(event.data?.type==='argondash-ping'){
    event.ports[0]?.postMessage({version:'runtime-v5'});return;
  }
  if(event.data?.type==='argondash-series'&&event.source?.id){
    const series=event.data.series;
    if(!['23.05','24.10','25.12'].includes(series))return;
    seriesByClient.set(event.source.id,series);
    event.waitUntil((async()=>{
      await saveSeries(event.source.id,series);
      event.ports[0]?.postMessage({series});
    })());
  }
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
  // LuCI also constructs absolute URLs at runtime, including in its static
  // JavaScript. Route those requests back to the guest that issued them.
  if(url.origin===self.location.origin && /^\/(?:ubus(?:\/|$)|cgi-bin\/luci(?:\/|$)|luci-static\/)/.test(url.pathname)){
    event.respondWith((async()=>{
      const client=event.clientId?await self.clients.get(event.clientId).catch(()=>null):null;
      const source=client?.url||event.request.referrer;
      let match;
      try{match=new URL(source).pathname.slice(prefix.length).match(/^([0-9a-f-]{36})\//);
        if(!new URL(source).pathname.startsWith(prefix))match=null;
      }catch{}
      if(!match)return fetch(event.request);
      const target=new URL(prefix+match[1]+url.pathname+url.search,self.location.origin);
      return proxyRequest(event.request,event.clientId,target).catch(error=>{
        console.error('LuCI absolute URL bridge failed',error);
        return new Response('LuCI bridge unavailable',{status:503});
      });
    })());
    return;
  }
  if(url.origin!==self.location.origin||!url.pathname.startsWith(self.registration.scope.replace(self.location.origin,'')))return;
  if(url.pathname.startsWith(prefix)){
    event.respondWith(proxyRequest(event.request,event.clientId,url).catch(error=>{
      console.error('LuCI bridge failed',error);
      return new Response('LuCI bridge unavailable',{status:503});
    }));
    return;
  }
  event.respondWith(fetch(event.request).then(withIsolationHeaders));
});

async function withIsolationHeaders(response){
  const headers=new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy','same-origin');
  headers.set('Cross-Origin-Embedder-Policy','require-corp');
  headers.set('Cross-Origin-Resource-Policy','same-origin');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

async function proxyRequest(request,clientId,url){
  const remainder=url.pathname.slice(prefix.length);
  const slash=remainder.indexOf('/');
  const instance=remainder.slice(0,slash);
  if(slash<0||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(instance))
    return new Response('Invalid emulator instance',{status:400});
  const resource=remainder.slice(slash+1);
  const root=prefix.slice(0,-1)+'/'+instance;
  const runtimePath=new URL('runtime.html',self.registration.scope).pathname;
  const matches=client=>{
    try{const address=new URL(client.url);return address.pathname===runtimePath&&address.searchParams.get('instance')===instance;}catch{return false;}
  };
  let client=clientId?await self.clients.get(clientId).catch(()=>null):null;
  if(!matches(client)){
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    client=windows.find(matches);
  }
  if(!client)return new Response('Emulator instance is not connected',{status:503});
  if(['GET','HEAD'].includes(request.method)&&resource.startsWith('luci-static/')){
    const series=await getSeries(client.id);
    if(series){
      try{
        const response=await staticResponse(series,resource,request.method,root);
        if(response)return response;
      }catch(error){console.warn('LuCI static archive unavailable',error);}
    }
  }
  const jar=await getCookieJar(client.id);
  const language=await getLanguage(client.id);
  const path='/'+resource+url.search;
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
    const timer=setTimeout(()=>reject(new Error('Bridge timeout')),1810000);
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
    if(location?.startsWith('/')&&!location.startsWith(root+'/'))location=root+location;
    else if(location)location=location.replace(/^https?:\/\/(?:192\.168\.1\.1|localhost)(?::\d+)?/i,root);
    if(location)responseHeaders.set('location',location);
  }
  let responseBody=upstream.body?new Uint8Array(upstream.body):new Uint8Array();
  const contentType=responseHeaders.get('content-type')||'';
  if(/text\/html|javascript|json|text\/css/i.test(contentType)){
    let rewritten=rewriteLuciText(new TextDecoder().decode(responseBody),root);
    if(/text\/html/i.test(contentType)){
      // LuCI constructs some absolute URLs in JavaScript after HTML rewriting.
      const bootstrap='<script>(function(){const root='+JSON.stringify(root)+';'+
        'function map(u){try{const x=new URL(u,location.href);if(x.origin===location.origin&&/^\\/(?:cgi-bin\\/luci(?:\\/|$)|ubus(?:\\/|$)|luci-static\\/)/.test(x.pathname))return root+x.pathname+x.search+x.hash;}catch(e){}return u;}'+
        'const open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u,...a){return open.call(this,m,map(u),...a)};'+
        'const fetchOriginal=window.fetch;window.fetch=function(u,...a){return fetchOriginal.call(this,u instanceof Request?new Request(map(u.url),u):map(u),...a)};'+
        '})();<\/script>';
      rewritten=rewritten.replace(/<head(?:\s[^>]*)?>/i,match=>match+bootstrap);
    }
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
    const language=value==='ru'?'ru':'en';languageByClient.set(id,language);return language;
  }catch{return 'en'}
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


const seriesByClient=new Map();
const staticArchives=new Map();
async function saveSeries(id,series){
  try{
    const db=await openCookieDb();
    await new Promise((resolve,reject)=>{
      const transaction=db.transaction('preferences','readwrite');
      transaction.objectStore('preferences').put(series,id+':series');
      transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error);
    });
  }catch{}
}
async function getSeries(id){
  if(seriesByClient.has(id))return seriesByClient.get(id);
  try{
    const db=await openCookieDb();
    const value=await new Promise((resolve,reject)=>{
      const request=db.transaction('preferences','readonly').objectStore('preferences').get(id+':series');
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    if(['23.05','24.10','25.12'].includes(value)){seriesByClient.set(id,value);return value;}
  }catch{}
  return null;
}
function rewriteLuciText(text,root){
  // Rewrite HTML attributes first, then standalone URLs in scripts and CSS.
  // Already-prefixed paths must never be prefixed a second time.
  const escaped=root.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const unprefixed=new RegExp('(?<!'+escaped+')/(cgi-bin|luci-static)/','g');
  return text
    .replaceAll('http://192.168.1.1',root)
    .replaceAll('https://192.168.1.1',root)
    .replace(/\b(href|action)=(["'])(\/(?!\/)[^"']*)\2/g,(match,attr,quote,path)=>{
      if(path===root||path.startsWith(root+'/'))return match;
      return attr+'='+quote+root+path+quote;
    })
    .replace(unprefixed,(_,directory)=>root+'/'+directory+'/')
    .replace(/(["'])\/ubus(\/?)\1/g,(_,quote,slash)=>quote+root+'/ubus'+slash+quote);
}
async function loadStaticArchive(series){
  if(!staticArchives.has(series)){
    const loading=(async()=>{
      const response=await fetch(new URL('assets/openwrt/'+series+'/luci-static.tar.gz',self.registration.scope));
      if(!response.ok||!response.body)throw new Error('Static archive download failed');
      const bytes=new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      const decoder=new TextDecoder();
      const field=(offset,length)=>decoder.decode(bytes.subarray(offset,offset+length)).replace(/\0.*$/s,'');
      const files=new Map();
      for(let offset=0;offset+512<=bytes.length;){
        const name=field(offset,100);
        if(!name)break;
        const prefixName=field(offset+345,155);
        const path=(prefixName?prefixName+'/':'')+name.replace(/^\.\/?/,'');
        const size=parseInt(field(offset+124,12).trim()||'0',8);
        const type=field(offset+156,1);
        if(!Number.isSafeInteger(size)||size<0||offset+512+size>bytes.length)throw new Error('Invalid static archive');
        if(type===''||type==='0')files.set(path,{data:bytes.subarray(offset+512,offset+512+size)});
        else if(type==='2'||type==='1')files.set(path,{link:field(offset+157,100),hard:type==='1'});
        offset+=512+Math.ceil(size/512)*512;
      }
      return files;
    })();
    staticArchives.set(series,loading);
    loading.catch(()=>staticArchives.delete(series));
  }
  return staticArchives.get(series);
}
async function staticResponse(series,path,method,root){
  const files=await loadStaticArchive(series);
  let name;
  try{name=decodeURIComponent(path.slice('luci-static/'.length));}catch{return null;}
  if(name.split('/').includes('..'))return null;
  let entry=files.get(name);
  for(let i=0;entry?.link&&i<8;i++){
    const base=entry.hard?'':name.slice(0,name.lastIndexOf('/')+1);
    const resolved=new URL(base+entry.link,'https://archive.invalid/').pathname.slice(1);
    name=resolved;entry=files.get(name);
  }
  if(!entry?.data)return null;
  const extension=name.split('.').pop().toLowerCase();
  const types={js:'application/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',ico:'image/x-icon',webp:'image/webp',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',html:'text/html',txt:'text/plain',map:'application/json'};
  const type=types[extension]||'application/octet-stream';
  let data=entry.data;
  if(/javascript|text\/css|text\/html|application\/json/.test(type)){
    let text=rewriteLuciText(new TextDecoder().decode(data),root);
    // Browser emulation serializes guest requests; LuCI's 20s RPC default
    // can expire while a legitimate batch is still being processed.
    if(name==='resources/rpc.js')text=text.replaceAll('L.env.rpctimeout??20','L.env.rpctimeout??180');
    data=new TextEncoder().encode(text);
  }
  return withIsolationHeaders(new Response(method==='HEAD'?null:data,{headers:{'Content-Type':type,'X-ArgonDash-Static':'1','Cache-Control':'no-cache'}}));
}
