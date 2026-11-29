'use strict';
(function(){
 const source=document.getElementById('pb-history-data');const target=document.getElementById('pb-history-chart');const select=document.getElementById('pb-history-metric');const note=document.getElementById('pb-history-note');if(!source||!target||!select)return;
 let rows;try{rows=JSON.parse(source.textContent)}catch(_){rows=[]}if(!Array.isArray(rows))rows=[];
 rows=rows.filter(r=>Number.isInteger(r.year)&&r.year>0).sort((a,b)=>a.year-b.year||a.id-b.id);
 const ns='http://www.w3.org/2000/svg';const create=(tag,attrs,text)=>{const el=document.createElementNS(ns,tag);Object.entries(attrs||{}).forEach(([k,v])=>el.setAttribute(k,String(v)));if(text!=null)el.textContent=String(text);return el;};
 const valid=(r,k)=>r[k]!=null&&Number.isFinite(Number(r[k]))&&Number(r[k])>=0&&(k==='placement'?Number.isInteger(Number(r[k]))&&Number(r[k])>0:k==='rating'?Number(r[k])<=5:Number(r[k])<=100);
 const fmt=(v,k)=>k==='score'?v.toFixed(3):k==='rating'?v.toFixed(2):String(v);
 function render(){
   const k=select.value;const available=rows.filter(r=>valid(r,k));target.replaceChildren();if(!available.length){const el=document.createElement('div');el.className='pb-chart-empty';el.textContent='No '+(k==='score'?'cached scores':k==='placement'?'known placements':'community ratings')+' available for this corps yet.';target.append(el);return}
   const w=Math.max(300,Math.floor(target.clientWidth||900)-24);const h=w<500?240:330;const m={l:w<500?40:64,r:22,t:18,b:42};const spanW=w-m.l-m.r,spanH=h-m.t-m.b;
   const yrs=rows.map(r=>r.year);const first=Math.min(...yrs),last=Math.max(...yrs);const vals=available.map(r=>Number(r[k]));let lo,hi;
   if(k==='placement'){lo=1;hi=Math.max(4,...vals);hi=Math.ceil(hi/4)*4;}else if(k==='rating'){lo=0;hi=5;}else{lo=Math.max(0,Math.floor(Math.min(...vals)/5)*5-5);hi=100;}
   const x=y=>first===last?m.l+spanW/2:m.l+(y-first)/(last-first)*spanW;const y=v=>k==='placement'?m.t+(v-lo)/(hi-lo)*spanH:m.t+(hi-v)/(hi-lo)*spanH;
   const svg=create('svg',{viewBox:`0 0 ${w} ${h}`,role:'img','aria-label':`Corps ${k} by season`});svg.append(create('title',{},`Historical ${k} by season`));
   let ticks=k==='placement'?Array.from(new Set(Array.from({length:5},(_,i)=>Math.round(lo+(hi-lo)*i/4)))):Array.from({length:5},(_,i)=>lo+(hi-lo)*i/4);
   for(const t of ticks){const yy=y(t);svg.append(create('line',{x1:m.l,x2:w-m.r,y1:yy,y2:yy,stroke:'#272727','stroke-width':1}));svg.append(create('text',{x:m.l-9,y:yy+4,'text-anchor':'end',fill:'#aaa','font-size':11},k==='placement'?String(t):t.toFixed(k==='rating'?1:0)));}
   const step=Math.max(1,Math.ceil((last-first+1)/Math.max(2,Math.floor(spanW/65))));let labels=[];for(let yr=first;yr<=last;yr+=step)labels.push(yr);if(labels.at(-1)!==last&&last-labels.at(-1)>=step*.5)labels.push(last);for(const yr of labels){svg.append(create('text',{x:x(yr),y:h-15,'text-anchor':'middle',fill:'#aaa','font-size':11},yr));}
   // Only connect adjacent seasons with a unique valid show in each. Do not interpolate missing data or connect different championship rounds.
   const byYear=new Map();for(const r of rows){if(!byYear.has(r.year))byYear.set(r.year,[]);byYear.get(r.year).push(r)}
   const accent=getComputedStyle(document.body).getPropertyValue('--accent').trim()||'#3252b3';
   for(let yr=first;yr<last;yr++){const a=(byYear.get(yr)||[]).filter(r=>valid(r,k)),b=(byYear.get(yr+1)||[]).filter(r=>valid(r,k));if(a.length!==1||b.length!==1)continue;if(k!=='rating'&&String(a[0].round||'')!==String(b[0].round||''))continue;svg.append(create('line',{x1:x(yr),x2:x(yr+1),y1:y(Number(a[0][k])),y2:y(Number(b[0][k])),stroke:accent,'stroke-width':2.5,'stroke-linecap':'round'}));}
   for(const r of available){const a=create('a',{href:`/show/${Number(r.id)}`,tabindex:0,'aria-label':`${r.year} ${r.title}: ${fmt(Number(r[k]),k)}`});const c=create('circle',{cx:x(r.year),cy:y(Number(r[k])),r:5,fill:accent,stroke:'#f2f2f2','stroke-width':1.1});c.append(create('title',{},`${r.year} · ${r.title} · ${fmt(Number(r[k]),k)}${k!=='rating'&&r.round?' · '+r.round:''}`));a.append(c);svg.append(a);}
   target.append(svg);if(note)note.textContent=k==='rating'?'Shows with no community ratings are omitted. Click a point to view the production.':'Cached historical records only. Missing seasons and differing championship rounds are not connected. Click a point to view the production.';
 }
 select.addEventListener('change',render);let pending=false;const redraw=()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;render()})};window.addEventListener('resize',redraw);render();
})();
