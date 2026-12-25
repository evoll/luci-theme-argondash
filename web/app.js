const baseUrl=new URL('./',location.href);
const translations = {
  ru: {services:'Linux запущен. Запуск служб OpenWrt…',stop:'Стоп',release:'Версия OpenWrt',language:'Язык',demoLabel:'Демонстрация OpenWrt',eyebrow:'Интерактивная демонстрация',title:'OpenWrt с темой ArgonDash',lead:'Просмотрите OpenWrt с пользовательской системой Xiaomi Mi Router AX3000T на виртуальной ARM64-платформе. Выберите версию и язык.',start:'Запустить демонстрацию',startNote:'Первый запуск загружает образ и может занять несколько минут.',booting:'Запуск виртуального маршрутизатора…',console:'Консоль',hideConsole:'Скрыть консоль',footer:'Работающий экземпляр OpenWrt в браузере · ArgonDash и конфигуратор включены',loading:'Подготовка эмулятора…',registering:'Подключение локального моста…',fetching:'Загрузка образа OpenWrt…',starting:'Запуск гостевой системы…',connecting:'Ожидание ответа LuCI…',ready:'LuCI отвечает. Интерфейс загружен.',failed:'Не удалось запустить демонстрацию. Проверьте память браузера или остановите и запустите демо снова.'},
  en: {services:'Linux started. Starting OpenWrt services…',stop:'Stop',release:'OpenWrt version',language:'Language',demoLabel:'OpenWrt demo',eyebrow:'Interactive demo',title:'OpenWrt with ArgonDash',lead:'Explore the Xiaomi Mi Router AX3000T OpenWrt userspace on a virtual ARM64 machine. Choose a release and language.',start:'Start demo',startNote:'The first launch downloads the image and may take a few minutes.',booting:'Starting virtual router…',console:'Console',hideConsole:'Hide console',footer:'Running OpenWrt instance in your browser · ArgonDash and its configurator included',loading:'Preparing emulator…',registering:'Connecting the local bridge…',fetching:'Loading OpenWrt image…',starting:'Starting guest system…',connecting:'Waiting for LuCI to respond…',ready:'LuCI is responding. Interface loaded.',failed:'Could not start the demo. Check available browser memory or stop and restart the demo.'}
};

const byId=id=>document.getElementById(id);
const release=byId('release'),languageSelect=byId('language');
let language='en',stateKey='booting',runtime=null,consoleOpen=false,starting=false,bootAttempts=0;
const tr=key=>translations[language][key]||key;
function renderState(){
  byId('guest-state').textContent=tr(stateKey);
  byId('console-toggle').textContent=tr(consoleOpen?'hideConsole':'console');
}
function sendRuntime(message){runtime?.contentWindow?.postMessage(message,location.origin);}
function setLanguage(value){
  language=value==='ru'?'ru':'en';languageSelect.value=language;
  document.documentElement.lang=language;
  document.title=language==='ru'?'ArgonDash — демонстрация OpenWrt':'ArgonDash — OpenWrt demo';
  byId('brand').setAttribute('aria-label',language==='ru'?'Демонстрация ArgonDash':'ArgonDash demo');
  document.querySelectorAll('[data-i18n]').forEach(node=>{node.textContent=tr(node.dataset.i18n)});
  renderState();
  sendRuntime({type:'argondash-runtime-language',language});
}
function bridgeVersion(){
  return new Promise(resolve=>{
    const controller=navigator.serviceWorker.controller;
    if(!controller){resolve(false);return;}
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();resolve(false)},1500);
    channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data?.version==='runtime-v5')};
    controller.postMessage({type:'argondash-ping'},[channel.port2]);
  });
}
async function ensureBridge(){
  if(!('serviceWorker' in navigator))throw new Error('Service workers are unavailable');
  const registration=await navigator.serviceWorker.register(new URL('bridge-sw.js?v=5',baseUrl),{scope:baseUrl.pathname,updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  for(let i=0;i<30;i++){
    if(await bridgeVersion()){
      if(crossOriginIsolated){sessionStorage.removeItem('argondash-coi-attempts');return true;}
      const attempts=Number(sessionStorage.getItem('argondash-coi-attempts')||'0');
      if(attempts)throw new Error('Cross-origin isolation is unavailable');
      sessionStorage.setItem('argondash-coi-attempts','1');
      sessionStorage.setItem('argondash-pending',JSON.stringify({release:release.value,language,instance:crypto.randomUUID()}));
      location.reload();return false;
    }
    if(i===4)await registration.update().catch(()=>{});
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  throw new Error('Bridge service worker did not activate');
}
async function startDemo(retry=false){
  if(starting||runtime)return;
  if(!retry)bootAttempts=1;
  starting=true;byId('start').disabled=true;release.disabled=true;
  byId('state').textContent=tr('registering');
  try{
    if(!await ensureBridge())return;
    stateKey='starting';consoleOpen=false;
    byId('guest-title').textContent='OpenWrt '+release.value;
    byId('welcome').classList.add('hidden');byId('emulator').classList.remove('hidden');
    renderState();
    runtime=document.createElement('iframe');runtime.id='runtime';runtime.title='OpenWrt runtime';
    runtime.allow='cross-origin-isolated';
    runtime.src=new URL('runtime.html?'+new URLSearchParams({release:release.value,language,instance:crypto.randomUUID()}),baseUrl).href;
    runtime.addEventListener('load',()=>{
      sendRuntime({type:'argondash-runtime-language',language});
      sendRuntime({type:'argondash-runtime-console',open:consoleOpen});
    });
    byId('runtime-host').append(runtime);
  }catch(error){
    console.error(error);byId('state').textContent=tr('failed');
    release.disabled=false;byId('start').disabled=false;
  }finally{starting=false;}
}
function stopDemo(){
  if(runtime){runtime.remove();runtime=null;}
  consoleOpen=false;stateKey='booting';
  byId('emulator').classList.add('hidden');byId('welcome').classList.remove('hidden');
  byId('state').textContent='';byId('start').disabled=false;release.disabled=false;
  renderState();
}
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==runtime?.contentWindow)return;
  if(event.data?.type==='argondash-runtime-stalled'){
    runtime.remove();runtime=null;
    if(bootAttempts<3){bootAttempts++;startDemo(true);}
    else{stateKey='failed';renderState();release.disabled=false;byId('start').disabled=false;}
    return;
  }
  if(event.data?.type!=='argondash-runtime-state')return;
  if(['loading','registering','fetching','starting','services','connecting','ready','failed'].includes(event.data.key)){
    stateKey=event.data.key;renderState();
  }
});
languageSelect.addEventListener('change',()=>setLanguage(languageSelect.value));
byId('start').addEventListener('click',()=>startDemo());
byId('stop').addEventListener('click',stopDemo);
byId('console-toggle').addEventListener('click',()=>{
  consoleOpen=!consoleOpen;renderState();
  sendRuntime({type:'argondash-runtime-console',open:consoleOpen});
});
release.value='24.10';setLanguage('en');
const pending=sessionStorage.getItem('argondash-pending');
if(pending){
  sessionStorage.removeItem('argondash-pending');
  try{
    const selection=JSON.parse(pending);
    if(['23.05','24.10','25.12'].includes(selection.release))release.value=selection.release;
    setLanguage(selection.language);startDemo();
  }catch(error){console.error(error);}
}
