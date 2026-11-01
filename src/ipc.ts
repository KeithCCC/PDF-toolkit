// A busy response means the operation never started; all other failures are final.
export async function retryBusy<T>(send:()=>Promise<T>,wait:(delay:number)=>Promise<void>=delay=>new Promise(resolve=>setTimeout(resolve,delay)),attempts=100):Promise<T> {
  for(let attempt=0;;attempt++) {
    try {return await send();}
    catch(error) {
      if(!error||typeof error!=='object'||!('code' in error)||error.code!=='busy'||attempt+1>=attempts)throw error;
      await wait(100);
    }
  }
}
