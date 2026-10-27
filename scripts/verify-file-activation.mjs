import assert from 'node:assert/strict';
const [port,channel,filename]=process.argv.slice(2);
let tabs;
for(let i=0;i<100;i++){try{tabs=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();break;}catch{await new Promise(resolve=>setTimeout(resolve,100));}}
assert.ok(tabs?.length,'Installed app diagnostics endpoint did not start');
const ws=new WebSocket(tabs.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
let id=0;const pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}};
const evaluate=expression=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve:r=>r.exceptionDetails?reject(Error(JSON.stringify(r.exceptionDetails))):resolve(r.result.value),reject});ws.send(JSON.stringify({id:next,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));});
try{
 let state;
 for(let i=0;i<120;i++){state=await evaluate("window.__TAURI_INTERNALS__?.invoke('dispatch',{request:{op:'state',locale:'en'}}).catch(()=>null)");if(state?.project.groups.length && state.document.mode==='view')break;await new Promise(resolve=>setTimeout(resolve,100));}
 assert.equal(state.document.mode,'view');assert.equal(state.dirty,false);assert.equal(state.project.groups[0].pages[0].source_path.toLowerCase(),filename.toLowerCase());
 let settings;
 for(let i=0;i<100;i++){settings=await evaluate("window.__TAURI_INTERNALS__.invoke('dispatch',{request:{op:'settings',locale:'en'}}).catch(()=>null)");if(settings)break;await new Promise(resolve=>setTimeout(resolve,100));}
 assert.equal(settings.channel,channel);
 console.log(JSON.stringify({passed:true,channel,filename,mode:state.document.mode,pages:state.project.groups[0].pages.length}));
}finally{ws.close();}
