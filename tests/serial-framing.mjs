import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../web/runtime.js',import.meta.url),'utf8');
const start=source.indexOf('let serialFrame=null;');
const end=source.indexOf('function encode64(bytes)',start);
assert.ok(start>=0&&end>start);
const visible=[],responses=[],states=[],sent=[];
const ctx=vm.createContext({
  TextDecoder,TextEncoder,Uint8Array,atob,
  serialDecoder:new TextDecoder(),serialBridgeBuffer:'',serialLog:'',
  serialBootStage:0,serialBridgeReady:false,serialTx:null,
  pendingBridgeRequests:new Map(),bridgeDiagnostics:{},
  displaySerial:b=>visible.push(new TextDecoder().decode(b)),
  setGuestState:s=>states.push(s),setTimeout:fn=>fn(),
  wakeGuest:s=>sent.push(s),
  finishBridgeResponse:(...args)=>{responses.push(args);ctx.pendingBridgeRequests.clear();}
});
vm.runInContext(source.slice(start,end),ctx);
const feed=s=>{for(const byte of new TextEncoder().encode(s))ctx.consumeBridgeSerial(Uint8Array.of(byte));};
feed('Linux boot\r\n__ARGON_BRIDGE_READY__\r\n');
assert.equal(ctx.serialBridgeReady,true);
ctx.pendingBridgeRequests.set('abc',true);
ctx.serialTx={token:'abc',lines:['__ARGON_END__'],index:0};
feed('__ARGON_ACK__ abc 0\n');
assert.deepEqual(sent,['__ARGON_END__\r']);
const headers=Buffer.from('Content-Type: text/html\r\n').toString('base64');
const body=Buffer.from('Привет '.repeat(20000)).toString('base64');
feed('echoed-encoded-request\n__ARGON_BEGIN__ abc 200\n__ARGON_HEADERS__\n'+headers+'\n__ARGON_BODY__\n'+body.match(/.{1,76}/g).join('\n')+'\n__ARGON_END__ abc\n');
assert.equal(responses.length,1);
assert.equal(responses[0][1],200);
assert.equal(new TextDecoder().decode(responses[0][3]),'Привет '.repeat(20000));
assert.equal(visible.join(''),'Linux boot\r\n');
feed('root@OpenWrt:~#\n');
assert.ok(visible.join('').includes('root@OpenWrt'));
let acknowledgements=0;
ctx.handleSerialWrite([new TextEncoder().encode('another chunk\n'),()=>acknowledgements++]);
ctx.handleSerialWrite([new TextEncoder().encode('second chunk\n'),()=>acknowledgements++]);
assert.equal(acknowledgements,2);
assert.ok(visible.join('').includes('second chunk'));
console.log('Serial framing tests passed');

