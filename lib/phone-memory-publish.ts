import {access,prefs} from './sync-controls';
import {splitTurns,phoneContext,type PhoneBlock,type PhoneLine} from './phone-memory-context';
import {phoneVector,summarizePhoneBlock} from './phone-memory-api';
import {loadChatMessages} from './chat-storage';
const busy=new Set<string>();
async function digest(lines:PhoneLine[]){
 const bytes=new TextEncoder().encode(JSON.stringify(lines));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
}
export async function publishPhone(session:string){
 const story=localStorage.getItem('shared-memory-story:'+session);
 const auth=access(session),opt=prefs(session);
 const key='sync-phone:'+JSON.stringify([session,story]);
 const mode=opt.mode;
 if(!story || !Object.keys(auth).length || !mode || !opt.enabled || busy.has(key))return;
 const enabled=()=>JSON.stringify(opt)===JSON.stringify(prefs(session))&&story===localStorage.getItem('shared-memory-story:'+session)&&JSON.stringify(auth)===JSON.stringify(access(session));
 busy.add(key);
 try{
 const lines:PhoneLine[]=[];
 for(const m of loadChatMessages(session)){
 if(m.sessionId!==session || m.mediaType || m.isRetracted || !['read','sent'].includes(m.status) || !m.content?.trim() || (m.role!=='user'&&m.role!=='assistant')) continue;
 lines.push({createdAt:m.createdAt,role:m.role,content:m.content});
 }
 if(!lines.length)return;
 const saved:{blocks:PhoneBlock[],cursor:number,hash?:string}=JSON.parse(localStorage.getItem(key)||'{"blocks":[],"cursor":0}');
 if(saved.cursor && (lines.length<saved.cursor || saved.hash!==await digest(lines.slice(0,saved.cursor)))){
    throw Error('历史已变更，暂停旧摘要上传');
 }
 const stamp=await digest(lines);
 if(sessionStorage.getItem(key+':last')===mode+stamp)return;
 const {pending}=splitTurns(lines.slice(saved.cursor),opt.keep,opt.batch);
 const {recent}=splitTurns(lines,opt.keep);
 if(mode!=='raw'&&pending.length&&enabled()){
 const block=await summarizePhoneBlock(story,pending,mode==='vector');
 if(!enabled())return;
 saved.blocks.push(block);saved.cursor+=pending.length;saved.hash=await digest(lines.slice(0,saved.cursor));localStorage.setItem(key,JSON.stringify(saved));
 }
 const query=mode==='vector'&&saved.blocks.length>3&&enabled()?await phoneVector(recent.map(x=>x.content).join('\n').slice(-1500)):null;
 const text=phoneContext(story,mode==='raw'?[]:saved.blocks,recent,query??undefined);
 const body=JSON.stringify({text});
 if(!enabled())return;
 if(new TextEncoder().encode(body).length>65536)throw Error('超过同步大小限制');
 const response=await fetch('/.netlify/functions/shared-memory?'+new URLSearchParams({story,source:'phone'}),{method:'PUT',headers:{...auth,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('同步失败 '+response.status);
 if(enabled())sessionStorage.setItem(key+':last',mode+stamp);
 localStorage.setItem(key+':time',new Date().toLocaleString());return true;
 } finally {busy.delete(key);}
}
