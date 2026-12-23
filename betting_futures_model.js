'use strict';
const day = s => Date.parse(s+'T12:00:00Z')/86400000;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const staff=require('./betting_staff');
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const median=a=>{a=[...a].sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null};
const world=r=>/^world(?:\s*class)?$/i.test(String(r.cls||'').trim());
const finalsName=s=>/world\s+championship/i.test(s)&&/\bfinals?\b/i.test(s)&&!/semi[- ]?final|prelim|open class|all.age|sound.?sport/i.test(s);
const score=r=>Number(r.total);
const valid=r=>world(r)&&r.total!=null&&Number.isFinite(score(r))&&score(r)>0&&score(r)<=100&&Number.isFinite(day(r.date));
function project(rows,{season,finalDate,asOf,roster=[],canonical=s=>String(s).toLowerCase(),staffEffect=()=>0}){
 const data=rows.filter(valid).filter(r=>r.year<season||(+r.year===season&&r.date<=asOf));
 const historical=data.filter(r=>+r.year<season&&+r.year>=season-8);
 const panels=new Map();
 for(const r of historical){if(!finalsName(String(r.event||'')+' '+String(r.event_id||'').replace(/-/g,' ')))continue;const k=r.year+'|'+r.event_id; if(!panels.has(k))panels.set(k,[]);panels.get(k).push(r)}
 const bySeason=new Map();for(const p of panels.values()){const sorted=[...new Map(p.map(r=>[canonical(r.corps),r])).values()].sort((a,b)=>score(b)-score(a));if(sorted.length<12)continue;const old=bySeason.get(+sorted[0].year);if(!old||old[0].date<sorted[0].date)bySeason.set(+sorted[0].year,sorted.slice(0,12));}
 const fields=[...bySeason.values()]; if(!fields.length)return null;
 const prior=fields.sort((a,b)=>+b[0].year-+a[0].year)[0];
 const finalsByCorps=new Map();for(const p of fields)for(const r of p){const k=canonical(r.corps);if(!finalsByCorps.has(k))finalsByCorps.set(k,[]);finalsByCorps.get(k).push(r)}
 const names=new Map();for(const x of (roster.length?roster:prior.map(r=>r.corps)))names.set(canonical(x),x);
 const current=data.filter(r=>+r.year===season);for(const r of current)names.set(canonical(r.corps),r.corps);
 // Preseason finals growth comes from the corps' own historical opening-to-finals
 // improvement, with the historical field as a fallback for sparse corps histories.
 const seasonGrowth=f=>{
  const opening=historical.filter(r=>+r.year===+f.year&&canonical(r.corps)===canonical(f.corps)&&
    day(f.date)-day(r.date)>=10&&day(f.date)-day(r.date)<=65).sort((a,b)=>a.date.localeCompare(b.date))[0];
  return opening?Math.max(0,score(f)-score(opening)):null;
 };
 let fieldGain;
 const predictions=[];
 for(const [k,name] of names){const past=finalsByCorps.get(k)||[];const own=current.filter(r=>canonical(r.corps)===k).sort((a,b)=>b.date.localeCompare(a.date));const latest=own[0];let baseline=past.length?past.reduce((s,r)=>s+score(r)*Math.pow(.7,season-1-r.year),0)/past.reduce((s,r)=>s+Math.pow(.7,season-1-r.year),0):null;
 if(!latest&&baseline==null)continue;
 const adjustment=Number(staffEffect(name)||0);
 const staffPrior=staff.growthPrior(adjustment,{rows:data,season,corps:name,cls:'World Class'});
 // No fixed finals offset: the prior changes the expected amount of improvement.
 if(!latest&&baseline!=null&&staffPrior.rate){
  const ownGain=median(past.map(seasonGrowth).filter(v=>v!=null));
  if(ownGain==null&&fieldGain===undefined)fieldGain=median(fields.flat().map(seasonGrowth).filter(v=>v!=null))??0;
  baseline=clamp(baseline+(ownGain??fieldGain??0)*staffPrior.rate,0,100);
 }
 let estimate=baseline, samples=0;
 if(latest){const remaining=Math.max(0,day(finalDate)-day(latest.date));const ownDeltas=[],peerDeltas=[];
 for(const panel of fields){for(const f of panel){const fk=canonical(f.corps);const candidates=historical.filter(r=>+r.year===+f.year&&canonical(r.corps)===fk&&r.date<=f.date).map(r=>({r,gap:Math.abs((day(f.date)-day(r.date))-remaining)})).sort((a,b)=>a.gap-b.gap);if(!candidates.length||candidates[0].gap>14)continue;const d=score(f)-score(candidates[0].r);if(fk===k)ownDeltas.push(d);if(Math.abs(score(candidates[0].r)-score(latest))<=5)peerDeltas.push(d);}}
 const peer=median(peerDeltas), individual=median(ownDeltas);const w=ownDeltas.length/(ownDeltas.length+3);const growth=peer==null?(individual??Math.max(0,remaining*.3)):(w*(individual??peer)+(1-w)*peer);samples=ownDeltas.length+peerDeltas.length;const observed=score(latest)+growth+Math.max(0,growth)*staffPrior.rate;const confidence=clamp(.50+own.length*.035+(45-remaining)*.008,.40,.96);estimate=baseline==null?observed:confidence*observed+(1-confidence)*baseline;
 }
 predictions.push({corps:name,score:clamp(estimate,0,100),lastScore:latest?score(latest):null,lastDate:latest?.date||null,samples});}
 predictions.sort((a,b)=>b.score-a.score);const top=predictions.slice(0,12);if(top.length<12)return null;
 const bands=[[1,4,.10],[4,8,.10],[8,12,.10]];const leader=top[0].score;const priorWinner=mean(fields.map(p=>score(p[0])));let line=.65*leader+.05*priorWinner;
 const factors=[{name:'Projected leader',weight:.65,estimate:leader}];
 for(const [a,b,w] of bands){const gaps=fields.map(p=>score(p[0])-mean(p.slice(a,b).map(score)));const projected=mean(top.slice(a,b).map(r=>r.score));const implied=projected+median(gaps);line+=w*implied;factors.push({name:`Places ${a+1}–${b}`,weight:w,estimate:implied,fieldMean:projected,historicalGap:median(gaps)});}
 factors.push({name:'Historical winners',weight:.05,estimate:priorWinner});line=clamp(line,Math.max(0,leader-.75),Math.min(100,leader+.75));
 const remaining=Math.max(0,day(finalDate)-day(asOf));const sigma=clamp(.25+remaining*.012,.25,1.4);return {line:Math.round(line*1000)/1000,contenders:top,factors,historicalSeasons:fields.map(p=>p[0].year),sigma};
}
const choices={far_less:-.3,mid_less:-.2,less:0,more:0,mid_more:.2,far_more:.3};
const threshold=(line,c)=>Math.round((line+choices[c])*1000)/1000;
const isUnder=c=>c==='less'||c==='mid_less'||c==='far_less';
function outcome(actual,t,c){const d=Math.round(actual*1000)-Math.round(t*1000);return d===0?'push':(isUnder(c)?d<0:d>0)?'won':'lost';}
function decimal(o){return 1+(o>0?o/100:100/Math.abs(o));}
function payout(stake,o){return Math.floor(stake*2*decimal(o)+1e-8);}
function quotes(line,sigma,wagers){return Object.keys(choices).map(c=>{const t=threshold(line,c);const base=choices[c]===0?.5:1/(1+Math.exp(Math.abs(choices[c])/Math.max(.1,sigma)*1.7));
 // The six choices overlap. Compare each side against its corresponding opposite, not all choices.
 const opposite={less:'more',more:'less',mid_less:'mid_more',mid_more:'mid_less',far_less:'far_more',far_more:'far_less'}[c];let side=0,opp=0;for(const b of wagers){const w=b.stake*Math.exp(-Math.abs(b.line-line)/.5);if(b.choice===c)side+=w;if(b.choice===opposite)opp+=w;}
 const pressure=(side-opp)/(side+opp+2000);const prob=clamp(base+pressure*.22,.10,.85);const d=Math.max(1.10,.96/prob);const raw=d>=2?(d-1)*100:-100/(d-1);const odds=Math.round(raw/5)*5;return {choice:c,threshold:t,odds:odds===0?100:odds,probability:prob,wagered:wagers.filter(b=>b.choice===c).reduce((s,b)=>s+b.stake,0)};});}
module.exports={project,quotes,threshold,outcome,payout,finalsName,world,choices};
