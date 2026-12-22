let selectedLanguage='ru';
let cookies='';
const prefix=new URL('__luci__/',self.registration.scope).pathname;
const sameOrigin=(a,b)=>a.origin===b.origin;

self.addEventListener('message',event=>{
  if(event.data?.type==='argondash-language')selectedLanguage=event.data.language==='en'?'en':'ru';
});
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith(self.registration.scope.replace(self.location.origin,'')))return;
  if(url.pathname.startsWith(prefix)){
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
  const client=await self.clients.get(clientId).catch(()=>null);
  if(!client)return new Response('Emulator page is not connected',{status:503});
  const path='/'+url.pathname.slice(prefix.length)+url.search;
  const headers=[];
  for(const [name,value] of request.headers){
    const lower=name.toLowerCase();
    if(['host','connection','content-length','cookie','accept-language','origin','referer'].includes(lower))continue;
    headers.push(`${name}: ${value}`);
  }
  if(cookies)headers.push(`Cookie: ${cookies}`);
  headers.push(`Accept-Language: ${selectedLanguage==='ru'?'ru-RU,ru;q=0.9,en;q=0.7':'en-US,en;q=0.9,ru;q=0.7'}`);
  const body=['GET','HEAD'].includes(request.method)?null:await request.arrayBuffer();
  const channel=new MessageChannel();
  const result=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Bridge timeout')),135000);
    channel.port1.onmessage=event=>{clearTimeout(timer);event.data?.error?reject(new Error(event.data.error)):resolve(event.data)};
  });
  client.postMessage({type:'argondash-request',method:request.method,path,headers,body},body?[channel.port2]:[channel.port2]);
  let upstream;
  try{upstream=await result}catch(error){return new Response(String(error),{status:504})}
  const responseHeaders=new Headers();
  const lines=String(upstream.headers||'').split(/\r?\n/);
  for(const line of lines){
    const colon=line.indexOf(':');if(colon<1)continue;
    const name=line.slice(0,colon).trim();const value=line.slice(colon+1).trim();
    const low=name.toLowerCase();
    if(['set-cookie','connection','transfer-encoding','content-length','content-encoding','keep-alive'].includes(low)){
      if(low==='set-cookie')rememberCookie(value);
      continue;
    }
    try{responseHeaders.append(name,value)}catch{}
  }
  if(upstream.status>=300&&upstream.status<400&&responseHeaders.has('location')){
    const location=responseHeaders.get('location');
    if(location?.startsWith('/'))responseHeaders.set('location',prefix.slice(0,-1)+location);
  }
  let responseBody=upstream.body?new Uint8Array(upstream.body):new Uint8Array();
  const contentType=responseHeaders.get('content-type')||'';
  if(/text\/html|javascript|json|text\/css/i.test(contentType)){
    const text=new TextDecoder().decode(responseBody);
    const root=prefix.slice(0,-1);
    const rewritten=text
      .replaceAll('/cgi-bin/',`${root}/cgi-bin/`)
      .replaceAll('/luci-static/',`${root}/luci-static/`)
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
function rememberCookie(value){
  const pair=value.split(';',1)[0];const equals=pair.indexOf('=');if(equals<1)return;
  const name=pair.slice(0,equals).trim();const map=new Map(cookies.split(/;\s*/).filter(Boolean).map(item=>{const i=item.indexOf('=');return [item.slice(0,i),item.slice(i+1)]}));
  if(/max-age=0/i.test(value)||/expires=Thu, 01 Jan 1970/i.test(value))map.delete(name);else map.set(name,pair.slice(equals+1).trim());
  cookies=[...map].map(([key,val])=>`${key}=${val}`).join('; ');
}
