const baseUrl=new URL('./',location.href);
const byId=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const series=params.get('release');
const instance=params.get('instance');
const releaseSelect={value:['23.05','24.10','25.12'].includes(series)?series:'24.10'};
let language=params.get('language')==='ru'?'ru':'en';
let terminal;
let wakeGuest=()=>{};
let serialTx=null;
let consoleOpen=false,consoleBacklog=[],consoleBytes=0;
function displaySerial(bytes){
  if(consoleOpen){terminal?.write(bytes);return;}
  consoleBacklog.push(bytes);consoleBytes+=bytes.byteLength;
  while(consoleBytes>131072&&consoleBacklog.length>1)consoleBytes-=consoleBacklog.shift().byteLength;
}
let luciReady=false;
let luciNavigationLanguage=null;
let warmLogin=null;
let luciRetryTimer;
let luciWatchdog;
function tr(key){return key;}
function setGuestState(key){
  parent.postMessage({type:'argondash-runtime-state',key},location.origin);
}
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
  language=value==='ru'?'ru':'en';
  sendGuestLanguage();
}
window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==location.origin)return;
  if(event.data?.type==='argondash-runtime-language')setLanguage(event.data.language);
  if(event.data?.type==='argondash-runtime-console'){
    consoleOpen=Boolean(event.data.open);
    byId('console-wrap').classList.toggle('closed',!consoleOpen);
    if(consoleOpen){for(const bytes of consoleBacklog)terminal?.write(bytes);consoleBacklog=[];consoleBytes=0;}
  }
});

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
  await navigator.serviceWorker.register(new URL('./bridge-sw.js?v=5',baseUrl),{scope:baseUrl.pathname,updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller){
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Bridge service worker did not take control')),12000);
      navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timeout);resolve()},{once:true});
      if(navigator.serviceWorker.controller){clearTimeout(timeout);resolve();}
    });
  }
  sendGuestLanguage();
  if(!crossOriginIsolated)throw new Error('Cross-origin isolation is not active');
}

const freeBridgeSlots=new Set(Array.from({length:1},(_,i)=>String(i).padStart(2,'0')));
const pendingBridgeRequests=new Map();
let serialBridgeBuffer='';
let serialLog='';
window.argondashSerialLog=()=>serialLog;
let serialBridgeReady=false;
let fileBridgeReady=false;
let serialBootStage=0;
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
  clearTimeout(pending.fileTimer);
  try{
    if(!pending.message.probe && pending.message.path.startsWith('/cgi-bin/luci')){
      const loginHtml=status===403?new TextDecoder().decode(body):'';
      const isLoginPage=status===403&&loginHtml.includes('form-login')&&loginHtml.includes('luci_password');
      if(status===200||isLoginPage){
        if(luciNavigationLanguage!==language){luciReady=true;sendGuestLanguage();}
        else{
          luciReady=true;clearTimeout(luciRetryTimer);clearTimeout(luciWatchdog);setGuestState('ready');
          byId('boot-placeholder').hidden=true;
        }
      }else if(status>=500)scheduleLuCIRetry();
    }
    const payload=body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength);
    pending.port.postMessage({status,headers,body:payload},[payload]);
  }catch(error){bridgeDiagnostics.error=String(error);pending.port.postMessage({error:String(error)});}
  pending.port.close();
}
// The serial port carries both guest console output and framed HTTP messages.
// Parse complete lines incrementally so large responses never reach xterm.
let serialFrame=null;
const serialEncoder=new TextEncoder();
function consumeBridgeSerial(bytes){
  serialBridgeBuffer+=serialDecoder.decode(bytes,{stream:true}).replaceAll('\r','');
  let newline,visible='';
  while((newline=serialBridgeBuffer.indexOf('\n'))!==-1){
    const line=serialBridgeBuffer.slice(0,newline);
    serialBridgeBuffer=serialBridgeBuffer.slice(newline+1);
    const ack=/^__ARGON_ACK__ ([a-f0-9-]+) (\d+)$/.exec(line);
    if(ack){
      if(serialTx?.token===ack[1] && serialTx.index===Number(ack[2])){
        const next=serialTx.lines[serialTx.index++];
        bridgeDiagnostics.txIndex=serialTx.index;
        if(next!==undefined)setTimeout(()=>wakeGuest(next+'\r'),0);
        if(serialTx.index>=serialTx.lines.length)serialTx=null;
      }
      continue;
    }
    const begin=/^__ARGON_BEGIN__ ([a-z0-9-]+) (\d+)$/.exec(line);
    if(begin){
      serialFrame={token:begin[1],status:Number(begin[2]),section:'',headers:[],body:[],size:0,overflow:false};
      continue;
    }
    if(serialFrame){
      if(line==='__ARGON_HEADERS__'){serialFrame.section='headers';continue;}
      if(line==='__ARGON_BODY__'){serialFrame.section='body';continue;}
      const end=/^__ARGON_END__ ([a-z0-9-]+)$/.exec(line);
      if(end && end[1]===serialFrame.token){
        const frame=serialFrame;serialFrame=null;
        const decode=parts=>Uint8Array.from(atob(parts.join('')),c=>c.charCodeAt(0));
        try{
          if(frame.overflow)throw new Error('Guest response exceeds bridge limit');
          finishBridgeResponse(frame.token,frame.status,new TextDecoder().decode(decode(frame.headers)),decode(frame.body));
        }catch(error){
          bridgeDiagnostics.error=String(error);
          finishBridgeResponse(frame.token,502,'',serialEncoder.encode('Invalid guest response'));
        }
        continue;
      }
      if(serialFrame.section && line){
        serialFrame.size+=line.length;
        if(serialFrame.size>64*1024*1024)serialFrame.overflow=true;
        if(!serialFrame.overflow)serialFrame[serialFrame.section].push(line);
      }
      continue;
    }
    if(line.includes('Please press Enter to activate this console.') && serialBootStage<1){
      serialBootStage=1;setGuestState('services');
    }
    if(line.includes('argondash-webbridge: 9P mounted') && serialBootStage<2){
      serialBootStage=2;setGuestState('connecting');
    }
    if(line==='__ARGON_FILE_READY__'){fileBridgeReady=true;continue;}
    const fileFailed=/^__ARGON_FILE_FAILED__ ([a-f0-9-]+)$/.exec(line);
    if(fileFailed){retryWithoutFileBridge(fileFailed[1],'Guest could not read shared request');continue;}
    const fileDone=/^__ARGON_FILE_DONE__ ([a-f0-9-]+) (\d+)$/.exec(line);
    if(fileDone){
      const token=fileDone[1], fs=window.argondashModule?.FS;
      bridgeDiagnostics.transport='9p';
      try{
        const base='/.wasmenv/argondash-bridge';
        const headers=new TextDecoder().decode(fs.readFile(base+'/responses/'+token+'.headers'));
        const body=fs.readFile(base+'/responses/'+token+'.body');
        finishBridgeResponse(token,Number(fileDone[2]),headers,body);
      }catch(error){
        bridgeDiagnostics.error=String(error);
        finishBridgeResponse(token,502,'',serialEncoder.encode('Invalid guest file response'));
      }finally{
        for(const suffix of ['requests/'+token+'.meta','requests/'+token+'.body','responses/'+token+'.headers','responses/'+token+'.body']){
          try{fs?.unlink('/.wasmenv/argondash-bridge/'+suffix)}catch{}
        }
      }
      continue;
    }
    if(line==='__ARGON_BRIDGE_READY__'){serialBridgeReady=true;continue;}
    // During a request the guest may echo transmitted base64 before its ACK.
    if(pendingBridgeRequests.size || line.startsWith('__ARGON_'))continue;
    visible+=line+'\r\n';
  }
  if(serialBridgeBuffer.length>8192){
    // Never retain an unbounded line if the guest emits malformed output.
    serialBridgeBuffer='';
  }
  if(visible){
    serialLog=(serialLog+visible).slice(-20000);
    displaySerial(serialEncoder.encode(visible));
  }
}
// xterm-pty only releases the next output chunk after this callback.
function handleSerialWrite([bytes,flush]){
  try{
    const data=typeof bytes==='string'?serialEncoder.encode(bytes):bytes;
    consumeBridgeSerial(data);
  }finally{flush();}
}
function encode64(bytes){
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
function retryWithoutFileBridge(token,reason){
  const pending=pendingBridgeRequests.get(token);
  if(!pending)return;
  fileBridgeReady=false;
  bridgeDiagnostics.fileError=reason;
  clearTimeout(pending.timer);
  clearTimeout(pending.fileTimer);
  pendingBridgeRequests.delete(token);
  freeBridgeSlots.add(pending.id);
  const fs=window.argondashModule?.FS;
  for(const suffix of ['requests/'+token+'.meta','requests/'+token+'.body','responses/'+token+'.headers','responses/'+token+'.body']){
    try{fs?.unlink('/.wasmenv/argondash-bridge/'+suffix)}catch{}
  }
  if(['GET','HEAD'].includes(pending.message.method)||reason==='Guest could not read shared request'){
    bridgeRequest(pending.message,pending.port);
  }else{
    pending.port.postMessage({error:'Request outcome is unknown. Reload the page before retrying.'});
    pending.port.close();
  }
}
function bridgeRequest(message,port){
  if(!message.probe && warmLogin && warmLogin.language===language &&
     message.method==='GET' && message.path==='/cgi-bin/luci/'){
    const body=warmLogin.body.slice(0);
    port.postMessage({status:warmLogin.status,headers:warmLogin.headers,body},[body]);
    port.close();warmLogin=null;luciReady=true;clearTimeout(luciWatchdog);
    setGuestState('ready');byId('boot-placeholder').hidden=true;return;
  }
  const id=freeBridgeSlots.values().next().value;
  if(id===undefined){setTimeout(()=>bridgeRequest(message,port),50);return;}
  freeBridgeSlots.delete(id);bridgeDiagnostics.requests++;
  const token=crypto.randomUUID();
  const headers=message.headers.filter(header=>!/^accept-language:/i.test(header));
  headers.push(`X-ArgonDash-Language: ${language}`);
  headers.push(language==='ru'?'Accept-Language: ru-RU,ru;q=0.9,en;q=0.7':'Accept-Language: en-US,en;q=0.9,ru;q=0.7');
  const meta=[token,message.method,message.path,...headers].join('\n')+'\n';
  const chunks=value=>value.match(/.{1,512}/g)||[];
  const body=message.body?encode64(new Uint8Array(message.body)):'';
  const lines=[...chunks(encode64(new TextEncoder().encode(meta))),'__ARGON_BODY__',...chunks(body),'__ARGON_END__'];
  const timer=setTimeout(()=>{
    pendingBridgeRequests.delete(token);freeBridgeSlots.add(id);serialTx=null;
    port.postMessage({error:'OpenWrt request timed out'});port.close();
  },300000);
  pendingBridgeRequests.set(token,{id,port,message,timer});
  try{
    const fs=window.argondashModule?.FS;
    if(fileBridgeReady && fs){
      const base='/.wasmenv/argondash-bridge/requests/'+token;
      try{
        fs.writeFile(base+'.meta',meta);
        if(message.body)fs.writeFile(base+'.body',new Uint8Array(message.body));
        wakeGuest('__ARGON_FILE_REQUEST__ '+token+'\r');
        pendingBridgeRequests.get(token).fileTimer=setTimeout(()=>retryWithoutFileBridge(token,'9P response timed out'),15000);
        return;
      }catch(error){
        bridgeDiagnostics.fileError=String(error);
        fileBridgeReady=false;
        for(const suffix of ['.meta','.body'])try{fs.unlink(base+suffix)}catch{}
      }
    }
    bridgeDiagnostics.transport='serial';
    serialTx={token,lines,index:0};
    wakeGuest('__ARGON_REQUEST__ '+token+'\r');
  }catch(error){
    clearTimeout(timer);pendingBridgeRequests.delete(token);freeBridgeSlots.add(id);
    port.postMessage({error:String(error)});port.close();
  }
}
function scheduleLuCIRetry(){
  if(luciReady||luciRetryTimer||byId('luci').hidden)return;
  luciRetryTimer=setTimeout(()=>{
    luciRetryTimer=null;
    if(!luciReady){
      luciNavigationLanguage=language;
      byId('luci').src=new URL('__luci__/'+instance+'/cgi-bin/luci/',baseUrl).href;
      armLuCIWatchdog();
    }
  },5000);
}
// The first CGI invocation can take minutes under emulation. Warm it through
// the runtime channel before opening a navigation handled by a service worker.
async function openLuCI(){
  const requestedLanguage=language;
  try{
    const reply=await new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      channel.port1.onmessage=event=>{
        channel.port1.close();
        event.data?.error?reject(new Error(event.data.error)):resolve(event.data);
      };
      bridgeRequest({method:'GET',path:'/cgi-bin/luci/',headers:[],body:null,probe:true},channel.port2);
    });
    const html=new TextDecoder().decode(reply.body);
    const login=reply.status===200||(reply.status===403&&html.includes('form-login')&&html.includes('luci_password'));
    if(!login||requestedLanguage!==language){
      setTimeout(openLuCI,5000);return;
    }
    warmLogin={...reply,language:requestedLanguage};
    luciNavigationLanguage=language;
    byId('luci').src=new URL('__luci__/'+instance+'/cgi-bin/luci/',baseUrl).href;
    byId('luci').hidden=false;
    armLuCIWatchdog();
    setGuestState('connecting');
  }catch(error){
    console.error('LuCI readiness probe failed',error);
    setTimeout(openLuCI,5000);
  }
}
function armLuCIWatchdog(){
  clearTimeout(luciWatchdog);
  luciWatchdog=setTimeout(()=>{
    if(!luciReady && !byId('luci').hidden)scheduleLuCIRetry();
  },300000);
}
byId('luci').addEventListener('load',()=>{
  if(luciReady||byId('luci').hidden)return;
  try{
    const body=byId('luci').contentDocument?.body;
    if(body && /(?:404|not found|gateway timeout|not connected)/i.test(body.innerText||''))scheduleLuCIRetry();
  }catch{}
});
setInterval(()=>{
  if(pendingBridgeRequests.size)navigator.serviceWorker?.controller?.postMessage({type:'argondash-keepalive'});
},15000);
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
  const say=setGuestState;
  try{
    say('registering');await registerBridge();
    say('fetching');
    const series=releaseSelect.value;
    await setGuestSeries(series);
    const [kernelResponse,rootfs,romResponse,migration]=await Promise.all([
      fetch(new URL(`assets/openwrt/${series}/kernel.bin`,baseUrl)),
      readCompressedImage(new URL(`assets/openwrt/${series}/snapshot.ext4.gz`,baseUrl)),
      fetch(new URL('assets/qemu/efi-virtio.rom',baseUrl)),
      readCompressedImage(new URL(`assets/openwrt/${series}/state.mig.gz`,baseUrl))
    ]);
    if(!kernelResponse.ok)throw new Error(`Kernel download failed: ${kernelResponse.status}`);
    if(!romResponse.ok)throw new Error(`QEMU firmware download failed: ${romResponse.status}`);
    const [kernelBuffer,romBuffer]=await Promise.all([kernelResponse.arrayBuffer(),romResponse.arrayBuffer()]);
    const kernel=new Uint8Array(kernelBuffer),rom=new Uint8Array(romBuffer);
    if(!kernel.byteLength||!rootfs.byteLength||!migration.byteLength||!rom.byteLength)throw new Error('OpenWrt image is empty');
    await import(new URL('assets/vendor/xterm/lib/xterm.js',baseUrl));
    await import(new URL('assets/vendor/xterm-pty/index.js',baseUrl));
    const Terminal=globalThis.Terminal;
    if(!Terminal||typeof globalThis.openpty!=='function')throw new Error('Terminal dependencies did not load');
    terminal=new Terminal({convertEol:true,cursorBlink:true,fontSize:13,theme:{background:'#0b0d13',foreground:'#e7edf9'}});
    terminal.open(byId('terminal'));
    const {master,slave}=openpty();
    const attrs=slave.ioctl('TCGETS');attrs.lflag &= ~8;slave.ioctl('TCSETS',attrs);
    // The pinned xterm-pty slave exposes its readable byte queue. Feed it
    // directly to avoid terminal echo and canonical-mode buffering.
    wakeGuest=frame=>{
      const bytes=new TextEncoder().encode(frame.replaceAll('\r','\n'));
      slave.fromLdiscToUpperBuffer.push(...bytes);
      slave._onReadable.fire();
    };
    // Do not let console input corrupt an in-flight HTTP frame.
    terminal.onData(input=>{
      if(!serialBridgeReady || pendingBridgeRequests.size || serialFrame)return;
      wakeGuest(input);
      if(input==='\r')terminal.write('\r\n');
      else if(input==='\x7f')terminal.write('\b \b');
      else if(!input.startsWith('\x1b'))terminal.write(input);
    });
    master.onWrite(handleSerialWrite);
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
      arguments:['-display','none','-monitor','none','-serial','stdio','-m','256M','-smp','1','-accel','tcg,tb-size=128',
        '-nic','none',
        '-L','/pack','-machine','virt','-cpu','cortex-a57','-kernel','/pack/kernel.bin','-drive','if=virtio,format=raw,cache=unsafe,file=/pack/rootfs.ext4',
        '-append','console=ttyAMA0,115200 earlycon=pl011,mmio,0x9000000 root=/dev/vda rootfstype=ext4 rootwait rw loglevel=7 nokaslr no_console_suspend argondash_snapshot=1',
        '-incoming','file:/pack/state.mig',
        '-fsdev','local,id=wasm0,path=/.wasmenv,security_model=none','-device','virtio-9p-pci,fsdev=wasm0,mount_tag=wasm0'],
      preRun:[mod=>{mod.FS.mkdir('/pack');mod.FS.mkdir('/.wasmenv');mod.FS.mkdir('/.wasmenv/argondash-bridge');mod.FS.writeFile('/pack/efi-virtio.rom',rom);mod.FS.writeFile('/pack/state.mig',migration);mod.FS.writeFile('/pack/kernel.bin',kernel);mod.FS.writeFile('/pack/rootfs.ext4',rootfs);mod.FS.mkdir('/.wasmenv/argondash-bridge/requests');mod.FS.mkdir('/.wasmenv/argondash-bridge/responses');mod.FS.writeFile('/.wasmenv/argondash-bridge/status','');}]
    };
    window.Module=Module;
    window.argondashModule=Module;
    const {default:initQemu}=await import(new URL('assets/qemu/qemu.js',baseUrl));
    initQemu(Module).then(runtime=>{
      window.argondashModule=runtime;
      console.info('QEMU runtime ready');
      const attrs=slave.ioctl('TCGETS');attrs.lflag &= ~8;slave.ioctl('TCSETS',attrs);
      // Release the saved guest's serial gate after incoming migration.
      let attempts=0;
      const resumeTimer=setInterval(()=>{
        if(serialBridgeReady||++attempts>60){clearInterval(resumeTimer);return;}
        wakeGuest('\n');
      },3000);
    }).catch(error=>{console.error('QEMU runtime rejected',error);setGuestState('failed')});
    const bridgeWaitStarted=Date.now();
    const bridgeWaitTimer=setInterval(()=>{
      const fs=window.argondashModule?.FS;
      let ready=false;
      ready=serialBridgeReady;
      if(ready){
        clearInterval(bridgeWaitTimer);
        setGuestState('connecting');
        openLuCI();
      }else if(Date.now()-bridgeWaitStarted>1200000){
        clearInterval(bridgeWaitTimer);
        console.error('OpenWrt bridge did not report ready within twenty minutes');
        setGuestState('failed');
      }
    },1000);
  }catch(error){
    console.error(error);say('failed');
  }
}

startDemo();

