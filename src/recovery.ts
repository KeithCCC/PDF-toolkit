/** Settings may already have changed even if file deletion fails. Always resync. */
export async function clearRecovery(call:(request:object)=>Promise<unknown>,reload:()=>Promise<void>) {
  try {await call({op:'clear_recovery',confirmed:true});}
  finally {await reload();}
}
