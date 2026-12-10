/* Durable local owner draft store. Never transmitted separately from publish RPC. */
(function(){
"use strict";
const PREFIX="brondels-owner-draft-v1:";
function storageKey(userId){
 if(typeof userId!=="string"||!userId)return null;
 return PREFIX+userId;
}
function save(userId,revision,data){
 const key=storageKey(userId);
 if(!key||!Number.isInteger(revision)||revision<0)throw Error("Invalid draft identity or revision");
 if(!data||data.version!==1||!Array.isArray(data.cards))throw Error("Invalid draft snapshot");
 const value={version:1,baseRevision:revision,savedAt:Date.now(),data};
 localStorage.setItem(key,JSON.stringify(value));
 return value;
}
function read(userId,validCard){
 const key=storageKey(userId);
 if(!key)return null;
 const raw=localStorage.getItem(key);
 if(!raw)return null;
 const draft=JSON.parse(raw);
 if(!draft||draft.version!==1||!Number.isInteger(draft.baseRevision)||
    draft.baseRevision<0||!Number.isFinite(draft.savedAt)||
    !draft.data||draft.data.version!==1||!Array.isArray(draft.data.cards)||
    !draft.data.cards.every(validCard)||
    !draft.data.prices||typeof draft.data.prices!=="object"||Array.isArray(draft.data.prices)||
    !draft.data.sf||typeof draft.data.sf!=="object"||Array.isArray(draft.data.sf)){
  throw Error("Damaged owner draft");
 }
 return draft;
}
function clear(userId){
 const key=storageKey(userId);
 if(key)localStorage.removeItem(key);
}
window.MTG_ADMIN_DRAFTS={save,read,clear};
})();
