import { getStore } from '@netlify/blobs';
import { timingSafeEqual, createHmac } from 'node:crypto';

const headers = {
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
};
const reply = (body, status = 200) => Response.json(body, { status, headers });

export default async function handler(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const secret = process.env.MEMORY_SYNC_TOKEN;
  if (!secret || secret.length < 32) return reply({ error: 'Sync disabled' }, 503);
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const bearer = expected.length === actual.length && timingSafeEqual(expected, actual);
  const host=new URL(request.url).origin;
  const same=request.headers.get('sec-fetch-site')==='same-origin' && (!request.headers.has('origin') || request.headers.get('origin')===host) && request.headers.get('X-Library')==='1';
  const name='__Host-memorylib';
  const sign=t=>createHmac('sha256',secret).update(host+'|library|'+t).digest('hex');
  const [t,sig]=(request.headers.get('cookie')?.split(/; */).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'').split('.');
  const valid=same && Number(t)>Date.now() && sig===sign(t);
  if(request.method==='POST' && same){
    const logout=new URL(request.url).searchParams.has('logout');
    if(!logout&&!bearer)return reply({},401);
    const expires=Date.now()+2592000000;
    return Response.json({ok:true},{headers:{'Cache-Control':'no-store','Set-Cookie':`${name}=${logout?'':expires+'.'+sign(expires)}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${logout?0:2592000}`}});
  }
  if(!bearer&&!valid)return reply({error:'Unauthorized'},401);
  const q = new URL(request.url).searchParams;
  const story = q.get('story') ?? '';
  const source = q.get('source');
  if (!/^[a-z0-9_-]{1,64}$/.test(story) || !['tavern', 'phone'].includes(source)) return reply({ error: 'Invalid story or source' }, 400);
  if (!['GET', 'PUT','PATCH'].includes(request.method)) return reply({ error: 'Method not allowed' }, 405);
  try {
    const store = getStore({ name: 'shared-memory-preview', consistency: 'strong' });
    const key = `${story}/${source}`;
    if (request.method === 'GET') {const m=await store.get(key,{type:'json'});return reply({memory:m?.deleted?null:m});}
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 65536) return reply({ error: 'Payload too large' }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return reply({ error: 'Invalid JSON' }, 400); }
    if(request.method==='PATCH'){
      const prior=await store.getWithMetadata(key,{type:'json'});
      if(!prior?.etag||!input?.updatedAt||prior.data.updatedAt!==input.updatedAt)return reply({},409);
      if(typeof input.text!=='string')return reply({},400);
      const memory={source,text:input.text,deleted:!input.text.trim(),updatedAt:new Date().toISOString()};
      const result=await store.setJSON(key,memory,{onlyIfMatch:prior.etag});
      return result.modified?reply({memory:memory.deleted?null:memory}):reply({},409);
    }
    if (typeof input?.text !== 'string' || !input.text.trim()) return reply({ error: 'Expected nonempty text' }, 400);
    const memory = { text: input.text, source, updatedAt: new Date().toISOString() };
    await store.setJSON(key, memory);
    return reply({ memory });
  } catch {
    return reply({ error: 'Memory storage unavailable' }, 503);
  }
}
