'use strict';
const { randomInt } = require('node:crypto');
const { SCENARIOS } = require('./dndci_scenarios');
const CAPTIONS = [
  'GE 1', 'GE 2', 'Visual Performance', 'Visual Analysis', 'Color Guard',
  'Brass Performance', 'Music Analysis', 'Percussion 1', 'Percussion 2'
];
const GROUPS = {
  GE: CAPTIONS.slice(0, 2), VIS: CAPTIONS.slice(2, 5), MUSIC: CAPTIONS.slice(5),
  PERC: CAPTIONS.slice(7), ALL: CAPTIONS
};
const AWARD_CAPTIONS = [...CAPTIONS.slice(0,7), 'Percussion'];
const JUDGES = ['J. Webb','J. Hebron','D. Ceclan','C. Moon','C. Morizz',
  'B. Newton','T. Ravis','A. Ellis','M. Cole','S. Rivers','R. Dawson','P. Lane'];
const WEEKS = 10;
const MAX_PLAYERS = 12;
const ASSIST_AFTER_MS = 90_000;
const rng = () => randomInt(0, 1_000_000) / 1_000_000;
const round = (n, d=3) => Number(n.toFixed(d));
const rollInt = (r, low, high) => low + Math.floor(r() * (high-low+1));
const uniform = (r, low, high) => low+r()*(high-low);
const rnd05 = n => Math.round(n*20)/20;
const bounded = n => round(Math.min(10, Math.max(0,n)), 2);
class GameError extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
const fail = (message,status) => { throw new GameError(message,status); };
const identity = u => Number(u.id);
function clean(value, max, label) {
  if (typeof value !== 'string') fail(label+' is required.');
  const s = value.trim().replace(/\s+/g, ' ');
  if (!s || s.length>max || /[\x00-\x1f\x7f]/.test(s)) fail(label+' must contain 1–'+max+' characters.');
  return s;
}
function setupPlayer(user, data, others=[]) {
  const id=identity(user);
  if (!Number.isSafeInteger(id) || id < 1) fail('Sign in to play.',401);
  const corps=clean(data?.corps,48,'Corps name');
  const show=clean(data?.show,72,'Show title');
  const buff=data?.buff;
  if (!CAPTIONS.includes(buff)) fail('Choose a valid caption strength.');
  if (others.some(p=>p.id!==id && p.corps.toLowerCase()===corps.toLowerCase())) fail('That corps name is already taken.',409);
  return {id, username:clean(String(user.username||'Director'),80,'Username'),corps,show,buff,score:null,eventIds:[],events:[]};
}
function makeLobby(code,user,data,now=Date.now()) {
  return { schema:1,code,hostId:identity(user),status:'lobby',version:1,
    createdAt:now,updatedAt:now,week:0,seasonWeeks:WEEKS,players:[setupPlayer(user,data)],
    pending:{},history:[],weekStartedAt:null,judges:{},recap:null };
}
function member(g,id) {
  const p=g.players.find(p=>p.id===Number(id));
  if (!p) fail('You are not a member of this lobby.',403);
  requireOpen(g);
  return p;
}
function requireOpen(g) { if(g.status==='closed') fail('This lobby is closed.',410); }
function requireHost(g,id) { if (g.hostId!==Number(id)) fail('Only the lobby host can do that.',403); }
function requireLobby(g) { requireOpen(g); if (g.status!=='lobby') fail('This season has already started.',409); }
function joinLobby(g,user,data) {
  requireOpen(g);
  if (g.players.some(p=>p.id===identity(user))) return false; // reconnect, even after start
  requireLobby(g);
  if(g.players.length>=MAX_PLAYERS) fail('This lobby is full.',409);
  g.players.push(setupPlayer(user,data,g.players));return true;
}
function editPlayer(g,user,data) {
  requireLobby(g);member(g,user.id);
  const index=g.players.findIndex(p=>p.id===identity(user));
  g.players[index]=setupPlayer(user,data,g.players);return true;
}
function leaveLobby(g,id) {
  requireLobby(g);member(g,id);
  g.players=g.players.filter(p=>p.id!==Number(id));
  if (!g.players.length) { g.status='closed'; return true; }
  if (g.hostId===Number(id)) g.hostId=g.players[0].id;
  return true;
}
// Closing a lobby is separate from finishing its season. Keep the complete
// history and recap in the persisted state, including for an early closure.
function closeLobby(g,id,now=Date.now()) {
  requireHost(g,id);requireOpen(g);
  g.closedFrom=g.status;g.closedAt=now;g.status='closed';
  return true;
}
function makeJudges(r) {
  const pool=JUDGES.slice();
  const out={};
  for (const c of CAPTIONS) out[c]=pool.splice(rollInt(r,0,pool.length-1),1)[0];
  return out;
}
function startSeason(g,id,r=rng,now=Date.now()) {
  requireHost(g,id);requireLobby(g);
  for(const p of g.players) {
    p.score=Object.fromEntries(CAPTIONS.map(c=>[c,[bounded(uniform(r,6.2,6.7)),bounded(uniform(r,6.2,6.7))]]));
    p.eventIds=[];p.events=[];
  }
  g.status='active';
  g.history=[{week:0,label:'Opening scores',judges:makeJudges(r),rows:ranking(g.players),events:[]}];
  beginWeek(g,1,r,now);return true;
}
function chooseScenario(p,r) {
  const unused=SCENARIOS.filter(s=>!p.eventIds.includes(s.id));
  const candidates=unused.length?unused:SCENARIOS;
  const scenario=candidates[rollInt(r,0,candidates.length-1)];
  p.eventIds.push(scenario.id);
  return scenario;
}
function beginWeek(g,week,r,now) {
  g.week=week;g.weekStartedAt=now;g.judges=makeJudges(r);g.pending={};
  const assigned=g.players.filter(()=>r()<.55);
  if(!assigned.length) assigned.push(g.players[rollInt(r,0,g.players.length-1)]);
  for(const p of assigned) {
    const s=chooseScenario(p,r);
    g.pending[p.id]={scenarioId:s.id,choiceIndex:null,roll:null,success:null,assisted:false};
  }
}
function expandTarget(target,p) {
  if(target==='WEAKEST') return [CAPTIONS.reduce((a,b)=>
    p.score[a][0]+p.score[a][1]<=p.score[b][0]+p.score[b][1]?a:b)];
  if(GROUPS[target]) return GROUPS[target];
  return CAPTIONS.includes(target)?[target]:[];
}
function totals(p,penalty=0) {
  const captions={};
  for(const c of CAPTIONS) {
    const [content,achievement]=p.score[c];
    captions[c]={content,achievement,total:round(content+achievement)};
  }
  const val=c=>captions[c].total;
  const ge=round(val('GE 1')+val('GE 2'));
  const visual=round((val('Visual Performance')+val('Visual Analysis')+val('Color Guard'))/2);
  const percussion=round((val('Percussion 1')+val('Percussion 2'))/2);
  const music=round((val('Brass Performance')+val('Music Analysis')+percussion)/2);
  const subtotal=round(ge+visual+music);
  return {id:p.id,username:p.username,corps:p.corps,show:p.show,buff:p.buff,captions,ge,visual,percussion,music,subtotal,penalty,total:round(subtotal-penalty)};
}
function ranking(players,penalties={}) {
  const rows=players.map(p=>totals(p,penalties[p.id]||0)).sort((a,b)=>b.total-a.total||a.id-b.id);
  for(let i=0;i<rows.length;i++)rows[i].place=i>0&&rows[i].total===rows[i-1].total?rows[i-1].place:i+1;
  return rows;
}
function growth(p,finals,judges,r) {
  for(const c of CAPTIONS)for(let i=0;i<2;i++){
    let amount=rnd05(uniform(r,.20,finals?.55:.42));
    if(c===p.buff) amount+=.02;
    if(judges[c]==='J. Webb') amount+=rnd05(uniform(r,-.05,.1));
    p.score[c][i]=bounded(p.score[c][i]+amount);
  }
}
function eventEffect(p,modifiers){
  const combined={};
  for(const [target,delta] of Object.entries(modifiers)){
    for(const c of expandTarget(target,p)) combined[c]=(combined[c]||0)+delta;
  }
  const actual={};
  for(const [c,delta] of Object.entries(combined)){
    const before=p.score[c][0]+p.score[c][1];
    for(let i=0;i<2;i++)p.score[c][i]=bounded(p.score[c][i]+delta/2);
    actual[c]=round(p.score[c][0]+p.score[c][1]-before,2);
  }
  return actual;
}
function finishWeek(g,r,now) {
  const week=g.week,finals=week===g.seasonWeeks,events=[],penalties={};
  for(const p of g.players) {
    growth(p,finals,g.judges,r);
    const pending=g.pending[p.id];
    if(pending) {
      const s=SCENARIOS.find(x=>x.id===pending.scenarioId);
      const choice=s.choices[pending.choiceIndex];
      const applied=eventEffect(p,pending.success?choice.success:choice.failure);
      const result={id:p.id,username:p.username,corps:p.corps,week,scenarioId:s.id,title:s.title,
        category:s.category,choice:choice.label,dc:choice.dc,roll:pending.roll,success:pending.success,
        assisted:pending.assisted,applied};
      p.events.push(result);events.push(result);
    }
    if(finals&&rollInt(r,1,15)===1) penalties[p.id]=rollInt(r,5,15)/100;
  }
  g.history.push({week,label:finals?'Finals':'Week '+week,judges:{...g.judges},rows:ranking(g.players,penalties),events});
  if(finals){
    g.status='finished';g.pending={};g.weekStartedAt=null;g.recap=seasonRecap(g.history);return;
  }
  beginWeek(g,week+1,r,now);
}
function resolveEvent(g,id,body,r=rng,now=Date.now(),assistantId=null) {
  member(g,id);
  if(g.status!=='active'||body?.week!==g.week) fail('The game has moved to a different week. Refresh the game state.',409);
  const p=g.pending[id];
  if(!p||p.choiceIndex!==null) fail('There is no unresolved decision for this player.',409);
  if(body.scenarioId!==p.scenarioId) fail('That decision is no longer available.',409);
  const s=SCENARIOS.find(x=>x.id===p.scenarioId);
  let index=body.choiceIndex;
  if(assistantId!==null) {
    requireHost(g,assistantId);
    if(now-g.weekStartedAt<ASSIST_AFTER_MS) fail('Give the player at least 90 seconds to choose.',409);
    // Host may resolve an absent player using only the most conservative option.
    index=s.choices.reduce((best,c,i)=>c.dc<s.choices[best].dc?i:best,0);
  }
  if(!Number.isInteger(index)||!s.choices[index]) fail('Choose one of the available options.');
  p.choiceIndex=index;p.roll=rollInt(r,1,20);
  p.success=p.roll>=s.choices[index].dc;p.assisted=assistantId!==null;
  if(Object.values(g.pending).every(e=>e.choiceIndex!==null)) finishWeek(g,r,now);
  return true;
}
function capValue(row,c){return c==='Percussion'?row.percussion:row.captions[c].total;}
function seasonRecap(history) {
  const first=history[0].rows,last=history[history.length-1].rows,allEvents=history.flatMap(h=>h.events);
  const playerStats=last.map(f=>{
    const start=first.find(r=>r.id===f.id),rows=history.map(h=>h.rows.find(r=>r.id===f.id));
    const scores=rows.map(r=>r.total);
    const caps=AWARD_CAPTIONS.map(c=>({caption:c,gain:round(capValue(f,c)-capValue(start,c))})).sort((a,b)=>b.gain-a.gain);
    const myEvents=allEvents.filter(e=>e.id===f.id);
    let bestWeek=null,biggestJump=null,biggestFall=null;
    for(let i=1;i<rows.length;i++){
      const gain=round(rows[i].total-rows[i-1].total),movement=rows[i-1].place-rows[i].place;
      const week=history[i].week;
      if(!bestWeek||gain>bestWeek.value)bestWeek={week,value:gain};
      if(!biggestJump||movement>biggestJump.value)biggestJump={week,value:movement};
      if(!biggestFall||movement<biggestFall.value)biggestFall={week,value:movement};
    }
    return {id:f.id,corps:f.corps,username:f.username,opening:start.total,final:f.total,overallGain:round(f.total-start.total),
      openingPlace:start.place,finalPlace:f.place,placementGain:start.place-f.place,
      bestCaption:caps[0],captionGains:caps,average:round(scores.reduce((s,n)=>s+n,0)/scores.length),
      events:myEvents.length,successes:myEvents.filter(e=>e.success).length,bestWeek,biggestJump,biggestFall};
  });
  const award=(label, candidates, get, condition=()=>true) => {
    const sorted=candidates.filter(condition).sort((a,b)=>get(b)-get(a));
    if(!sorted.length)return {label,winners:[],value:null};
    const value=get(sorted[0]);return {label,winners:sorted.filter(s=>get(s)===value),value};
  };
  const caps=playerStats.flatMap(p=>p.captionGains.map(c=>({id:p.id,corps:p.corps,username:p.username,...c})));
  const aw=[
    award('Most improved overall',playerStats,p=>p.overallGain,p=>p.overallGain>0),
    award('Most improved caption',caps,c=>c.gain,c=>c.gain>0),
    award('Furthest climb',playerStats,p=>p.placementGain,p=>p.placementGain>0),
    award('Furthest fall',playerStats,p=>-p.placementGain,p=>p.placementGain<0),
    award('Best single-week score gain',playerStats,p=>p.bestWeek.value,p=>p.bestWeek.value>0),
    award('Biggest single-week jump',playerStats,p=>p.biggestJump.value,p=>p.biggestJump.value>0),
    award('Biggest single-week drop',playerStats,p=>-p.biggestFall.value,p=>p.biggestFall.value<0),
    award('Most successful decisions',playerStats,p=>p.successes,p=>p.successes>0)
  ];
  return {champions:last.filter(r=>r.place===1),awards:aw,playerStats};
}
function publicSnapshot(g,uid) {
  member(g,uid);
  const my=g.pending[uid];
  const s=my?SCENARIOS.find(x=>x.id===my.scenarioId):null;
  return {schema:g.schema,code:g.code,hostId:g.hostId,you:Number(uid),status:g.status,version:g.version,
    week:g.week,seasonWeeks:g.seasonWeeks,weekStartedAt:g.weekStartedAt,assistAfterMs:ASSIST_AFTER_MS,
    players:g.players.map(p=>({id:p.id,username:p.username,corps:p.corps,show:p.show,buff:p.buff,
      decision:g.pending[p.id]?(g.pending[p.id].choiceIndex===null?'pending':'done'):'none'})),
    required:Object.keys(g.pending).length,completed:Object.values(g.pending).filter(e=>e.choiceIndex!==null).length,
    event:my&&s?{id:s.id,title:s.title,category:s.category,description:s.description,choices:s.choices,
      resolution:my.choiceIndex===null?null:{choice:s.choices[my.choiceIndex].label,roll:my.roll,dc:s.choices[my.choiceIndex].dc,success:my.success,assisted:my.assisted}}:null,
    history:g.history,judges:g.judges,recap:g.recap};
}

module.exports={CAPTIONS,WEEKS,MAX_PLAYERS,ASSIST_AFTER_MS,rng,GameError,makeLobby,member,joinLobby,editPlayer,leaveLobby,closeLobby,startSeason,resolveEvent,publicSnapshot,totals,ranking,seasonRecap};
