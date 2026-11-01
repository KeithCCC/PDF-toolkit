export type FileSaveState={dirty:boolean;dirtyGroups:string[];projectDirty:boolean};
export type FileResolution='saved'|'discard'|'cancel';
export async function resolveFileChanges<S extends FileSaveState>(tabId:string,io:{read:(id:string)=>Promise<S>;ask:(state:S)=>Promise<'save'|'discard'|'cancel'>;savePdf:(id:string,groupId:string)=>Promise<boolean>;saveProject:(id:string)=>Promise<boolean>}):Promise<FileResolution> {
 let state=await io.read(tabId);if(!state.dirty)return 'saved';
 const choice=await io.ask(state);if(choice!=='save')return choice;
 for(const id of state.dirtyGroups){if(!await io.savePdf(tabId,id))return 'cancel';}
 state=await io.read(tabId);if(state.projectDirty&&!await io.saveProject(tabId))return 'cancel';
 return (await io.read(tabId)).dirty?'cancel':'saved';
}
export async function resolveAllFileChanges(ids:readonly string[],resolve:(id:string)=>Promise<FileResolution>,discard:(id:string)=>Promise<unknown>) {
 const discarded:string[]=[];
 for(const id of ids){const choice=await resolve(id);if(choice==='cancel')return false;if(choice==='discard')discarded.push(id);}
 // Defer deletions until every document's close decision is confirmed.
 for(const id of discarded)await discard(id);
 return true;
}
