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
    frame.src=frame.src;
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

function bridgeRequest(message,port){
  const fs=window.argondashModule?.FS;
  if(!fs){port.postMessage({error:'Emulator filesystem is not ready'});if(message.path.startsWith('/cgi-bin/luci'))scheduleLuCIRetry();port.close();return;}
  const id=crypto.randomUUID().replaceAll('-','');
  const root='/.wasmenv/argondash-bridge';
  const req=`${root}/requests/${id}`;
  const res=`${root}/responses/${id}`;
  try{
    fs.mkdirTree(`${root}/requests`);fs.mkdirTree(`${root}/responses`);
    if(message.body?.byteLength) fs.writeFile(`${req}.body`,new Uint8Array(message.body));
    const meta=[message.method,message.path,...message.headers].join('\n')+'\n';
    fs.writeFile(`${req}.meta`,meta);
  }catch(error){port.postMessage({error:String(error)});if(message.path.startsWith('/cgi-bin/luci'))scheduleLuCIRetry();port.close();return;}
  const started=Date.now();
  const poll=()=>{
    try{
      if(fs.analyzePath(`${res}.status`).exists){
        const status=Number(fs.readFile(`${res}.status`,{encoding:'utf8'}).trim())||502;
        const headers=fs.analyzePath(`${res}.headers`).exists?fs.readFile(`${res}.headers`,{encoding:'utf8'}):'';
        const body=fs.analyzePath(`${res}.body`).exists?fs.readFile(`${res}.body`):new Uint8Array();
        const payload=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength);
        [`.status`,`.headers`,`.body`].forEach(ext=>{try{fs.unlink(`${res}${ext}`)}catch{}});
        port.postMessage({status,headers,body:payload},[payload]);
        if(message.path.startsWith('/cgi-bin/luci')){
          const loginHtml=status===403?new TextDecoder().decode(body):'';
          const isLoginPage=status===403&&loginHtml.includes('form-login')&&loginHtml.includes('luci_password');
          if(status===200||isLoginPage){
            if(luciNavigationLanguage!==language){
              luciReady=true;
              sendGuestLanguage();
              port.close();return;
            }
            luciReady=true;
            clearTimeout(luciRetryTimer);
            setGuestState('ready');
            byId('console-wrap').classList.add('closed');
            byId('console-toggle').textContent=tr('console');
          }else if(status>=500){
            scheduleLuCIRetry();
          }
        }
        port.close();return;
      }
      if(Date.now()-started>535000){port.postMessage({error:'OpenWrt request timed out'});scheduleLuCIRetry();port.close();return;}
      setTimeout(poll,50);
    }catch(error){port.postMessage({error:String(error)});if(message.path.startsWith('/cgi-bin/luci'))scheduleLuCIRetry();port.close();}
  };
  poll();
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
    const [kernelResponse,rootfs]=await Promise.all([
      fetch(new URL(`assets/openwrt/${series}/kernel.bin`,baseUrl)),
      readCompressedImage(new URL(`assets/openwrt/${series}/rootfs.ext4.gz`,baseUrl))
    ]);
    if(!kernelResponse.ok)throw new Error(`Kernel download failed: ${kernelResponse.status}`);
    const kernel=new Uint8Array(await kernelResponse.arrayBuffer());
    if(!kernel.byteLength||!rootfs.byteLength)throw new Error('OpenWrt image is empty');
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
      noInitialRun:true,
      noExitRuntime:false,
      pty:slave,
      mainScriptUrlOrBlob:new URL('assets/qemu/qemu.js',baseUrl).href,
      locateFile:path=>new URL(path,new URL('assets/qemu/',baseUrl)).href,
      print:text=>{terminal.writeln(String(text));console.info('QEMU stdout',String(text).slice(0,500))},
      printErr:text=>{terminal.write('\\x1b[31m');terminal.writeln(String(text));terminal.write('\\x1b[0m');console.error('QEMU stderr',String(text).slice(0,500))},
      onRuntimeInitialized:()=>console.info('QEMU runtime initialized',JSON.stringify({arguments:window.Module?.arguments})),
      onExit:code=>{console.error('QEMU exited',code);clearInterval(qemuDiagnosticsTimer);if(!luciReady)setGuestState('failed')},
      onAbort:reason=>{console.error('QEMU aborted',String(reason));clearInterval(qemuDiagnosticsTimer);setGuestState('failed')},
      arguments:['-nographic','-m','768M','-smp','1','-accel','tcg,tb-size=500',
        '-machine','virt','-cpu','cortex-a57','-kernel','/pack/kernel.bin','-drive','if=virtio,format=raw,file=/pack/rootfs.ext4',
        '-append','console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=8 no_console_suspend',
        '-fsdev','local,id=wasm0,path=/.wasmenv,security_model=none','-device','virtio-9p-device,fsdev=wasm0,mount_tag=wasm0'],
      preRun:[mod=>{mod.FS.mkdir('/pack');mod.FS.mkdir('/.wasmenv');mod.FS.mkdir('/.wasmenv/argondash-bridge');mod.FS.writeFile('/pack/kernel.bin',kernel);mod.FS.writeFile('/pack/rootfs.ext4',rootfs);mod.FS.mkdir('/.wasmenv/argondash-bridge/requests');mod.FS.mkdir('/.wasmenv/argondash-bridge/responses')}]
    };
    window.Module=Module;
    window.argondashModule=Module;
    const {default:initQemu}=await import(new URL('assets/qemu/qemu.js',baseUrl));
    let qemuDiagnosticsTimer;
    initQemu(Module).then(runtime=>{
      const pthread=runtime?.PThread;
      for(const [index,worker] of (pthread?.runningWorkers||[]).entries()){worker.addEventListener?.('error',event=>console.error('QEMU pthread worker error',JSON.stringify({index,message:event.message,filename:event.filename,lineno:event.lineno,colno:event.colno,error:String(event.error),stack:event.error?.stack})));worker.addEventListener?.('messageerror',event=>console.error('QEMU pthread worker message error',JSON.stringify({index,data:String(event.data)})));}
      const fileSize=path=>{try{return runtime.FS.stat(path).size}catch{return null}};
      console.info('QEMU runtime ready',JSON.stringify({calledRun:runtime?.calledRun,runtimeInitialized:runtime?.runtimeInitialized,effectiveArguments:runtime?.arguments,thisProgram:runtime?.thisProgram,noInitialRun:runtime?.noInitialRun,noExitRuntime:runtime?.noExitRuntime,calledMain:runtime?.calledMain,callMain:typeof runtime?.callMain,exportedMain:typeof runtime?._main,asmMain:typeof runtime?.asm?._main,asmKeys:Object.keys(runtime?.asm||{}).slice(0,24),runtimeKeys:Object.keys(runtime||{}).filter(key=>/main|asm|wasm/i.test(key)).slice(0,24),runningWorkerStates:(pthread?.runningWorkers||[]).map(w=>({keys:Object.keys(w||{}),name:w?.name,state:w?.state,url:w?.url,pthread_ptr:w?.pthread_ptr,threadInfoStruct:w?.threadInfoStruct})),unusedWorkerStates:(pthread?.unusedWorkers||[]).map(w=>({keys:Object.keys(w||{}),name:w?.name,state:w?.state,url:w?.url,pthread_ptr:w?.pthread_ptr,threadInfoStruct:w?.threadInfoStruct})),ttyReady:Boolean(runtime?.TTY),setThrew:typeof runtime?._setThrew,threadStates:Object.entries(runtime?.PThread?.pthreads||{}).map(([id,t])=>({id,keys:Object.keys(t||{}),running:t?.running,workerState:t?.worker?.state,workerKeys:Object.keys(t?.worker||{})})),pthreadKeys:Object.keys(pthread||{}),runningWorkers:pthread?.runningWorkers?.length,unusedWorkers:pthread?.unusedWorkers?.length,threadCount:pthread?.pthreads?Object.keys(pthread.pthreads).length:null,kernelBytes:fileSize('/pack/kernel.bin'),rootfsBytes:fileSize('/pack/rootfs.ext4')}));
      const listFiles=path=>{try{return runtime.FS.readdir(path).filter(name=>name!=='.'&&name!=='..').slice(0,8)}catch(error){return [String(error)]}};
      const bridgeReady=()=>{try{return runtime.FS.analyzePath('/.wasmenv/argondash-bridge/status').exists}catch{return false}};
      const bridgeStatus=()=>{try{return runtime.FS.readFile('/.wasmenv/argondash-bridge/status',{encoding:'utf8'}).trim()}catch{return ''}};
      let guestSerialOffset=0;
      const guestSerialText=()=>{try{return runtime.FS.readFile('/tmp/guest-serial.log',{encoding:'utf8'})}catch{return ''}};
      const guestSerial=()=>guestSerialText().slice(-2000);
      qemuDiagnosticsTimer=setInterval(()=>{
        const serial=guestSerialText();
        if(serial.length<guestSerialOffset)guestSerialOffset=0;
        if(serial.length>guestSerialOffset){terminal.write(serial.slice(guestSerialOffset));guestSerialOffset=serial.length;}
        let qemuLog='',qemuMonitor='';try{qemuLog=runtime.FS.readFile('/tmp/qemu.log',{encoding:'utf8'}).slice(-2000)}catch{}try{qemuMonitor=runtime.FS.readFile('/tmp/qemu-monitor.log',{encoding:'utf8'}).slice(-1000)}catch{}
        console.info('QEMU guest bridge status',JSON.stringify({bridgeReady:bridgeReady(),bridgeStatus:bridgeStatus(),requests:listFiles('/.wasmenv/argondash-bridge/requests'),responses:listFiles('/.wasmenv/argondash-bridge/responses'),guestSerial:serial.slice(-1000),qemuLog,qemuMonitor,guestState:guestStateKey}));
      },1000);
      console.info('Calling QEMU main explicitly after runtime initialization',JSON.stringify({arguments:runtime.arguments?.slice(1),calledRun:runtime.calledRun}));
      setTimeout(()=>{try{const result=runtime.callMain((runtime.arguments||[]).slice(0,-6));console.info('QEMU main call returned',JSON.stringify({resultType:typeof result,result:String(result),calledMain:runtime.calledMain}));if(result&&typeof result.then==='function')result.then(value=>console.info('QEMU main promise resolved',String(value))).catch(error=>{console.error('QEMU main promise rejected',String(error),error?.stack);setGuestState('failed')})}catch(error){console.error('QEMU main call failed',String(error),error?.stack);setGuestState('failed')}},0);
    }).catch(error=>{console.error('QEMU runtime rejected',error);setGuestState('failed')});
    const bridgeWaitStarted=Date.now();
    const bridgeWaitTimer=setInterval(()=>{
      const fs=window.argondashModule?.FS;
      let ready=false;
      try{ready=Boolean(fs?.analyzePath('/.wasmenv/argondash-bridge/status').exists)}catch{}
      if(ready){
        clearInterval(bridgeWaitTimer);
        luciNavigationLanguage=language;
        byId('luci').src=new URL('__luci__/cgi-bin/luci/',baseUrl).href;
        byId('luci').hidden=false;
        setGuestState('connecting');
      }else if(Date.now()-bridgeWaitStarted>180000){
        clearInterval(bridgeWaitTimer);
        console.error('OpenWrt bridge did not report ready within six minutes');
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
