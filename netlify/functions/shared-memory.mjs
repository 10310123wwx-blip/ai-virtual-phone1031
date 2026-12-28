import { getStore } from '@netlify/blobs';
import { timingSafeEqual } from 'node:crypto';
const headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'GET, PUT, OPTIONS'};
const reply=(body,status=200)=>Response.json(body,{status,headers});
export default async function handler(request){
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 const secret=process.env.MEMORY_SYNC_TOKEN;
 if(!secret||secret.length<32)return reply({error:'Sync disabled'},503);
 const expected=Buffer.from('Bearer '+secret),actual=Buffer.from(request.headers.get('authorization')??'');
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return reply({error:'Unauthorized'},401);
 const q=new URL(request.url).searchParams,story=q.get('story')??'',source=q.get('source');
 if(!/^[a-z0-9_-]{1,64}$/.test(story)||!['phone','tavern'].includes(source))return reply({error:'Invalid story or source'},400);
 if(!['GET','PUT'].includes(request.method))return reply({error:'Method not allowed'},405);
 try{
 const store=getStore({name:'shared-memory-preview',consistency:'strong'}),key=story+'/'+source;
 if(request.method==='GET')return reply({memory:await store.get(key,{type:'json'})});
 const raw=await request.text();
 if(Buffer.byteLength(raw)>65536)return reply({error:'Payload too large'},413);
 let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid JSON'},400)}
 if(typeof input?.text!=='string'||!input.text.trim())return reply({error:'Expected nonempty text'},400);
 const memory={text:input.text,source,updatedAt:new Date().toISOString()};
 await store.setJSON(key,memory);return reply({memory});
 }catch{return reply({error:'Memory storage unavailable'},503)}
}
