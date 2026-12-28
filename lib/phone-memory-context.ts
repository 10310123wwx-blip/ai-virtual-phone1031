export type PhoneLine = {createdAt:string; role:'user'|'assistant'; content:string};
export type PhoneBlock = {story:string; from:string; to:string; summary:string; embedding?:number[]; model?:string};
export function splitTurns(lines:PhoneLine[], keep=3, batch=10) {
    const turns:PhoneLine[][]=[];
    for(const line of lines){
        const last=turns[turns.length-1];
        if(!last || (line.role==='user' && last[last.length-1].role==='assistant')) turns.push([line]);
        else last.push(line);
    }
    return {pending:turns.slice(0,Math.max(0,turns.length-keep-batch+1)?batch:0).flat(),recent:turns.slice(-keep).flat()};
}
function score(a:number[],b:number[]){
    if(!a.length||a.length!==b.length)return -1;
    const dot=(x:number[],y:number[])=>x.reduce((v,n,i)=>v+n*y[i],0);
    return dot(a,b)/(Math.sqrt(dot(a,a)*dot(b,b))||1);
}
export function phoneContext(story:string,blocks:PhoneBlock[],recent:PhoneLine[],query?:{model:string;vector:number[]}) {
    const time=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
    const local=blocks.filter(b=>b.story===story).sort((a,b)=>Date.parse(a.from)-Date.parse(b.from));
    const hits=query?local.slice(0,-3).filter(b=>b.model===query.model&&b.embedding).map(b=>({b,s:score(query.vector,b.embedding!)})).filter(h=>h.s>0.35).sort((a,b)=>b.s-a.s).slice(0,3).map(h=>h.b):[];
    const selected=[...hits,...local.slice(-3)].sort((a,b)=>Date.parse(a.from)-Date.parse(b.from));
    return ['以下是你的手机聊天记录：',...selected.map(b=>`（${time(b.from)} 至 ${time(b.to)}）${b.summary}`),'最近几轮聊天原文：',...recent.map(m=>`[${time(m.createdAt)}] ${m.role==='assistant'?'你':'对方'}：${m.content}`)].join('\n');
}
