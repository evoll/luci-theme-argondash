const baseUrl = new URL('./', location.href);
const translations = {
  ru: {release:'Версия OpenWrt',language:'Язык',demoLabel:'Демонстрация OpenWrt',eyebrow:'Интерактивная демонстрация',title:'OpenWrt с темой ArgonDash',lead:'Запустите полноценный экземпляр OpenWrt прямо в браузере. Выберите ветку прошивки и язык интерфейса.',start:'Запустить демонстрацию',startNote:'Первый запуск загружает образ и может занять несколько минут.',booting:'Запуск виртуального маршрутизатора…',console:'Консоль',hideConsole:'Скрыть консоль',footer:'Работающий экземпляр OpenWrt в браузере · ArgonDash и конфигуратор включены',loading:'Подготовка эмулятора…',registering:'Подключение локального моста…',fetching:'Загрузка образа OpenWrt…',starting:'Запуск гостевой системы…',connecting:'Ожидание ответа LuCI…',ready:'LuCI отвечает. Интерфейс загружен.',failed:'Не удалось запустить демонстрацию. Проверьте память браузера и перезагрузите страницу.'},
  en: {release:'OpenWrt version',language:'Language',demoLabel:'OpenWrt demo',eyebrow:'Interactive demo',title:'OpenWrt with ArgonDash',lead:'Run a full OpenWrt instance directly in your browser. Choose a firmware series and interface language.',start:'Start demo',startNote:'The first launch downloads the image and may take a few minutes.',booting:'Starting virtual router…',console:'Console',hideConsole:'Hide console',footer:'Running OpenWrt instance in your browser · ArgonDash and its configurator included',loading:'Preparing emulator…',registering:'Connecting the local bridge…',fetching:'Loading OpenWrt image…',starting:'Starting guest system…',connecting:'Waiting for LuCI to respond…',ready:'LuCI is responding. Interface loaded.',failed:'Could not start the demo. Check available browser memory and reload the page.'}
};
const byId = id => document.getElementById(id);
const releaseSelect = byId('release');
const languageSelect = byId('language');
let language = localStorage.getItem('argondash-demo-language') === 'en' ? 'en' : 'ru';
let terminal;
let luciReady=false;
let luciNavigationLanguage=null;
let luciRetryTimer;
let guestStateKey='booting';

function tr(key){return translations[language][key] || key;}
function setGuestState(key){guestStateKey=key;byId('guest-state').textContent=tr(key);}
function sendGuestLanguage(){
  const controller=navigator.serviceWorker?.controller;
  if(!controller)return;
  const channel=new MessageChannel();
  channel.port1.onmessage=event=>{
    channel.port1.close();
    if(event.data?.type!=='argondash-language-saved'||event.data.language!==language||!luciReady)return;
    const frame=byId('luci');
    if(frame.hidden)return;
    setGuestState('connecting');
    luciNavigationLanguage=language;
    const url=new URL(frame.contentWindow?.location?.href || frame.src);
    url.searchParams.set('__argon_lang',language);
    frame.src=url.href;
  };
  controller.postMessage({type:'argondash-language',language},[channel.port2]);
}
function setLanguage(value){
  language=value;
  localStorage.setItem('argondash-demo-language',language);
  document.documentElement.lang=language;
  document.title=language==='ru'?'ArgonDash — демонстрация OpenWrt':'ArgonDash — OpenWrt demo';
  byId('brand').setAttribute('aria-label',language==='ru'?'Демонстрация ArgonDash':'ArgonDash demo');
  document.querySelectorAll('[data-i18n]').forEach(node=>{node.textContent=tr(node.dataset.i18n)});
  setGuestState(guestStateKey);
  byId('console-toggle').textContent=byId('console-wrap').classList.contains('closed')?tr('console'):tr('hideConsole');
  sendGuestLanguage();
}
languageSelect.value=language;
setLanguage(language);
languageSelect.addEventListener('change',()=>setLanguage(languageSelect.value));

async function setGuestSeries(series){
  const controller=navigator.serviceWorker?.controller;
  if(!controller)throw new Error('Bridge service worker is unavailable');
  await new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>reject(new Error('Bridge configuration timed out')),12000);
    channel.port1.onmessage=event=>{
      clearTimeout(timer);channel.port1.close();
      event.data?.series===series?resolve():reject(new Error('Bridge configuration failed'));
    };
    controller.postMessage({type:'argondash-series',series},[channel.port2]);
  });
}

async function registerBridge(){
  if(!('serviceWorker' in navigator)) throw new Error('Service workers are unavailable');
  await navigator.serviceWorker.register(new URL('./bridge-sw.js',baseUrl),{scope:baseUrl.pathname,updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller){
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Bridge service worker did not take control')),12000);
      navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timeout);resolve()},{once:true});
      if(navigator.serviceWorker.controller){clearTimeout(timeout);resolve();}
    });
  }
  sendGuestLanguage();
  if(!crossOriginIsolated){
    const attempts=Number(sessionStorage.getItem('argondash-coi-attempts')||'0');
    if(attempts===0){
      sessionStorage.setItem('argondash-coi-attempts','1');
      sessionStorage.setItem('argondash-demo-release',releaseSelect.value);
      location.reload();
      await new Promise(()=>{});
    }
    throw new Error('Cross-origin isolation is not active');
  }
  sessionStorage.removeItem('argondash-coi-attempts');
}

const freeBridgeSlots=new Set(Array.from({length:32},(_,i)=>String(i).padStart(2,'0')));
const pendingBridgeRequests=new Map();
let serialBridgeBuffer='';
let serialBridgeReady=false;
const serialDecoder=new TextDecoder();
const bridgeDiagnostics=window.argondashBridgeDiagnostics={requests:0,responses:0,last:null,error:null};
function finishBridgeResponse(token,status,headers,body){
  const pending=pendingBridgeRequests.get(token);
  if(!pending)return;
  bridgeDiagnostics.responses++;
  bridgeDiagnostics.last={token,status,matched:true,headerLength:headers.length,bodyLength:body.length};
  pendingBridgeRequests.delete(token);
  freeBridgeSlots.add(pending.id);
  clearTimeout(pending.timer);
  try{
    if(pending.message.path.startsWith('/cgi-bin/luci')){
      const loginHtml=status===403?new TextDecoder().decode(body):'';
      const isLoginPage=status===403&&loginHtml.includes('form-login')&&loginHtml.includes('luci_password');
      if(status===200||isLoginPage){
        if(luciNavigationLanguage!==language){luciReady=true;sendGuestLanguage();}
        else{
          luciReady=true;clearTimeout(luciRetryTimer);setGuestState('ready');
          byId('console-wrap').classList.add('closed');
          byId('console-toggle').textContent=tr('console');
        }
      }else if(status>=500)scheduleLuCIRetry();
    }
    const payload=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength);
    pending.port.postMessage({status,headers,body:payload},[payload]);
  }catch(error){bridgeDiagnostics.error=String(error);pending.port.postMessage({error:String(error)});}
  pending.port.close();
}
function consumeBridgeSerial(bytes){
  serialBridgeBuffer+=serialDecoder.decode(bytes,{stream:true}).replaceAll('\r','');
  if(serialBridgeBuffer.includes('__ARGON_BRIDGE_READY__'))serialBridgeReady=true;
  const pattern=/__ARGON_BEGIN__ ([a-z0-9-]+) (\d+)\n__ARGON_HEADERS__\n([\s\S]*?)__ARGON_BODY__\n([\s\S]*?)__ARGON_END__ \1(?:\n|$)/;
  let match;
  const decode=value=>Uint8Array.from(atob(value.replace(/\s/g,'')),char=>char.charCodeAt(0));
  while((match=pattern.exec(serialBridgeBuffer))){
    serialBridgeBuffer=serialBridgeBuffer.slice(match.index+match[0].length);
    try{finishBridgeResponse(match[1],Number(match[2])||502,new TextDecoder().decode(decode(match[3])),decode(match[4]));}
    catch(error){bridgeDiagnostics.error=String(error);console.error('Serial response failed',error);}
  }
  if(!serialBridgeBuffer.includes('__ARGON_BEGIN__'))serialBridgeBuffer=serialBridgeBuffer.slice(-128);
}
function bridgeRequest(message,port){
  const fs=window.argondashModule?.FS;
  if(!fs){port.postMessage({error:'Emulator filesystem is not ready'});port.close();return;}
  const id=freeBridgeSlots.values().next().value;
  if(id===undefined){setTimeout(()=>bridgeRequest(message,port),50);return;}
  freeBridgeSlots.delete(id);bridgeDiagnostics.requests++;
  const token=crypto.randomUUID();
  const req=`/.wasmenv/argondash-bridge/slots/${id}`;
  try{
    for(const ext of ['meta','result','headers','response'])fs.writeFile(`${req}.${ext}`,'');
    fs.writeFile(`${req}.body`,message.body?new Uint8Array(message.body):'');
    const timer=setTimeout(()=>{
      pendingBridgeRequests.delete(token);
      port.postMessage({error:'OpenWrt request timed out'});port.close();
    },1800000);
    pendingBridgeRequests.set(token,{id,port,message,timer});
    const headers=message.headers.filter(header=>!/^accept-language:/i.test(header));
    headers.push(`X-ArgonDash-Language: ${language}`);
    headers.push(language==='ru'?'Accept-Language: ru-RU,ru;q=0.9,en;q=0.7':'Accept-Language: en-US,en;q=0.9,ru;q=0.7');
    fs.writeFile(`${req}.meta`,[token,message.method,message.path,...headers].join('\n')+'\n');
    const poll=()=>{
      if(!pendingBridgeRequests.has(token))return;
      try{
        const result=fs.readFile(`${req}.result`,{encoding:'utf8'}).trim().split(' ');
        if(result[0]===token&&result[1]){
          finishBridgeResponse(token,Number(result[1])||502,fs.readFile(`${req}.headers`,{encoding:'utf8'}),fs.readFile(`${req}.response`));
          return;
        }
      }catch(error){bridgeDiagnostics.error=String(error);}
      setTimeout(poll,100);
    };
    poll();
  }catch(error){
    pendingBridgeRequests.delete(token);freeBridgeSlots.add(id);
    port.postMessage({error:String(error)});port.close();
  }
}
function scheduleLuCIRetry(){
  if(luciReady||luciRetryTimer||byId('luci').hidden)return;
  luciRetryTimer=setTimeout(()=>{
    luciRetryTimer=null;
    if(!luciReady){
      luciNavigationLanguage=language;
      byId('luci').src=new URL('__luci__/cgi-bin/luci/',baseUrl).href;
    }
  },5000);
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
  if(event.data?.type==='argondash-request'&&event.ports[0])bridgeRequest(event.data,event.ports[0]);
});

async function readCompressedImage(url){
  const response=await fetch(url);
  if(!response.ok)throw new Error(`Image download failed: ${response.status}`);
  if(!response.body?.pipeThrough)throw new Error('Streaming decompression is unavailable');
  const raw=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new Uint8Array(raw);
}

async function startDemo(){
  const start=byId('start');start.disabled=true;releaseSelect.disabled=true;
  const state=byId('state');
  const say=key=>{state.textContent=tr(key);setGuestState(key)};
  try{
    byId('welcome').classList.add('hidden');
    byId('emulator').classList.remove('hidden');
    say('registering');await registerBridge();
    say('fetching');
    const series=releaseSelect.value;
    await setGuestSeries(series);
    const [kernelResponse,rootfs,romResponse]=await Promise.all([
      fetch(new URL(`assets/openwrt/${series}/kernel.bin`,baseUrl)),
      readCompressedImage(new URL(`assets/openwrt/${series}/rootfs.ext4.gz`,baseUrl)),
      fetch(new URL('assets/qemu/efi-virtio.rom',baseUrl))
    ]);
    if(!kernelResponse.ok)throw new Error(`Kernel download failed: ${kernelResponse.status}`);
    if(!romResponse.ok)throw new Error(`QEMU firmware download failed: ${romResponse.status}`);
    const [kernelBuffer,romBuffer]=await Promise.all([kernelResponse.arrayBuffer(),romResponse.arrayBuffer()]);
    const kernel=new Uint8Array(kernelBuffer),rom=new Uint8Array(romBuffer);
    if(!kernel.byteLength||!rootfs.byteLength||!rom.byteLength)throw new Error('OpenWrt image is empty');
    byId('guest-title').textContent=`OpenWrt ${series}`;
    await import(new URL('assets/vendor/xterm/lib/xterm.js',baseUrl));
    await import(new URL('assets/vendor/xterm-pty/index.js',baseUrl));
    const Terminal=globalThis.Terminal;
    if(!Terminal||typeof globalThis.openpty!=='function')throw new Error('Terminal dependencies did not load');
    terminal=new Terminal({convertEol:true,cursorBlink:true,fontSize:13,theme:{background:'#0b0d13',foreground:'#e7edf9'}});
    terminal.open(byId('terminal'));
    const {master,slave}=openpty();terminal.loadAddon(master);
    say('starting');
    const Module={
      noInitialRun:false,
      noExitRuntime:false,
      pty:slave,
      mainScriptUrlOrBlob:new URL('assets/qemu/qemu.js',baseUrl).href,
      locateFile:path=>new URL(path,new URL('assets/qemu/',baseUrl)).href,
      print:text=>{terminal.writeln(String(text))},
      printErr:text=>{const line=String(text);if(/^warning: unsupported syscall: __syscall_/.test(line)){const counts=bridgeDiagnostics.runtimeWarnings??={};counts[line]=(counts[line]||0)+1;if(counts[line]>1)return;terminal.writeln(line);console.warn('QEMU runtime',line);return;}terminal.write('\\x1b[31m');terminal.writeln(line);terminal.write('\\x1b[0m');console.error('QEMU stderr',line.slice(0,500))},
      onRuntimeInitialized:()=>console.info('QEMU runtime initialized',JSON.stringify({arguments:window.Module?.arguments})),
      onExit:code=>{console.error('QEMU exited',code);if(!luciReady)setGuestState('failed')},
      onAbort:reason=>{console.error('QEMU aborted',String(reason));setGuestState('failed')},
      arguments:['-display','none','-monitor','none','-serial','file:/tmp/guest-serial.log','-m','256M','-smp','1','-accel','tcg,tb-size=128',
        '-L','/pack','-machine','virt','-cpu','cortex-a57','-kernel','/pack/kernel.bin','-drive','if=virtio,format=raw,file=/pack/rootfs.ext4',
        '-append','console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=4 no_console_suspend',
        '-fsdev','local,id=wasm0,path=/.wasmenv,security_model=none','-device','virtio-9p-pci,fsdev=wasm0,mount_tag=wasm0'],
      preRun:[mod=>{mod.FS.mkdir('/pack');mod.FS.mkdir('/.wasmenv');mod.FS.mkdir('/.wasmenv/argondash-bridge');mod.FS.writeFile('/pack/efi-virtio.rom',rom);mod.FS.writeFile('/pack/kernel.bin',kernel);mod.FS.writeFile('/pack/rootfs.ext4',rootfs);mod.FS.mkdir('/.wasmenv/argondash-bridge/slots');mod.FS.writeFile('/.wasmenv/argondash-bridge/status','');for(let i=0;i<32;i++){const slot=String(i).padStart(2,'0');for(const ext of ['meta','body','result','headers','response','error'])mod.FS.writeFile(`/.wasmenv/argondash-bridge/slots/${slot}.${ext}`,'')}}]
    };
    window.Module=Module;
    window.argondashModule=Module;
    const {default:initQemu}=await import(new URL('assets/qemu/qemu.js',baseUrl));
    initQemu(Module).then(runtime=>{
      window.argondashModule=runtime;
      console.info('QEMU runtime ready');
    }).catch(error=>{console.error('QEMU runtime rejected',error);setGuestState('failed')});
    let serialOffset=0;
    const serialTimer=setInterval(()=>{
      try{
        const fs=window.argondashModule?.FS;
        if(!fs?.analyzePath('/tmp/guest-serial.log').exists)return;
        const stream=fs.open('/tmp/guest-serial.log','r');
        try{
          const size=fs.stat('/tmp/guest-serial.log').size;
          if(size>serialOffset){
            const bytes=new Uint8Array(size-serialOffset);
            const count=fs.read(stream,bytes,0,bytes.length,serialOffset);
            terminal.write(bytes.subarray(0,count));
            serialOffset+=count;
            consumeBridgeSerial(bytes.subarray(0,count));
          }
        }finally{fs.close(stream)}
      }catch(error){bridgeDiagnostics.error=String(error);console.error('Serial bridge failed',error);}
    },1000);
    const bridgeWaitStarted=Date.now();
    const bridgeWaitTimer=setInterval(()=>{
      const fs=window.argondashModule?.FS;
      let ready=false;
      try{ready=serialBridgeReady}catch{}
      if(ready){
        clearInterval(bridgeWaitTimer);
        luciNavigationLanguage=language;
        byId('luci').src=new URL('__luci__/cgi-bin/luci/',baseUrl).href;
        byId('luci').hidden=false;
        setGuestState('connecting');
      }else if(Date.now()-bridgeWaitStarted>1200000){
        clearInterval(bridgeWaitTimer);
        console.error('OpenWrt bridge did not report ready within twenty minutes');
        setGuestState('failed');
      }
    },1000);
  }catch(error){
    console.error(error);say('failed');byId('welcome').classList.remove('hidden');byId('emulator').classList.add('hidden');start.disabled=false;releaseSelect.disabled=false;
  }
}
byId('start').addEventListener('click',startDemo);
byId('console-toggle').addEventListener('click',()=>{
  const closed=byId('console-wrap').classList.toggle('closed');
  byId('console-toggle').textContent=closed?tr('console'):tr('hideConsole');
});
const pendingRelease=sessionStorage.getItem('argondash-demo-release');
if(pendingRelease){sessionStorage.removeItem('argondash-demo-release');releaseSelect.value=pendingRelease;startDemo();}
