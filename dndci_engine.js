'use strict';
const { randomInt } = require('node:crypto');
const { SCENARIOS, OATMEAL } = require('./dndci_scenarios');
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
const WEEKS = 12;
const MIN_SAFE_CHANCE = 80;
const GAME_SCHEMA = 2;
const PLATEAU_CHANCE = .20;
// Each subcaption gets a weighted .01–.08 boost; .08 is rare.
const SURGE_WEIGHTS = [24,20,16,12,8,5,3,1];
const ALL_SCENARIOS = [...SCENARIOS,OATMEAL];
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
  return { schema:GAME_SCHEMA,code,hostId:identity(user),status:'lobby',version:1,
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
  // Upgrade waiting rooms as they start; already-running ten-week seasons
  // retain their existing rules and length to avoid changing the game mid-tour.
  g.schema=GAME_SCHEMA;g.seasonWeeks=WEEKS;
  for(const p of g.players) {
    p.plateauWeek=r()<PLATEAU_CHANCE?rollInt(r,2,4):null;
    p.score=Object.fromEntries(CAPTIONS.map(c=>[c,[bounded(uniform(r,6.2,6.7)),bounded(uniform(r,6.2,6.7))]]));
    p.eventIds=[];p.events=[];
  }
  g.status='active';
  g.history=[{week:0,label:'Opening scores',judges:makeJudges(r),rows:ranking(g.players),events:[]}];
  beginWeek(g,1,r,now);return true;
}
function findScenario(id){return ALL_SCENARIOS.find(s=>s.id===id);}
function modern(g){return g.schema>=GAME_SCHEMA;}
function chooseScenario(g,p,r) {
  const pool=modern(g)?ALL_SCENARIOS:SCENARIOS;
  const unused=pool.filter(s=>!p.eventIds.includes(s.id));
  const candidates=unused.length?unused:pool;
  const scenario=candidates[rollInt(r,0,candidates.length-1)];
  p.eventIds.push(scenario.id);
  return scenario;
}
function chanceFor(choice){return choice.chance??(21-choice.dc)*5;}
const choiceRisk=chance=>.35+1.65*(1-chance/100);
function scaleChoice(choice,chance){
  const multiplier=(10/WEEKS)*choiceRisk(chance)/choiceRisk(chanceFor(choice));
  const adjust=mods=>Object.fromEntries(Object.entries(mods).map(([k,v])=>[k,round(v*multiplier,2)]));
  const {dc,...rest}=choice;
  return {...rest,chance,success:adjust(choice.success),failure:adjust(choice.failure)};
}
function ensureSafeChoices(s,choices,r=null){
  if(choices.some(choice=>chanceFor(choice)>=MIN_SAFE_CHANCE))return choices;
  // Keep the other random odds exactly as rolled. Only upgrade the highest
  // randomized option when every option is below the minimum.
  let best=-1;
  for(let i=0;i<choices.length;i++){
    if(s.choices[i]&&s.choices[i].chance===undefined&&
      (best===-1||chanceFor(choices[i])>chanceFor(choices[best])))best=i;
  }
  if(best===-1){
    // Preserve exact special-event odds. If a future fixed-odds event lacks a
    // safe option, offer a guaranteed no-change decision instead.
    return [...choices,{label:'Stick to the rehearsal plan',description:'Decline the gamble.',
      chance:100,success:{},failure:{}}];
  }
  const chance=r?rollInt(r,MIN_SAFE_CHANCE,95):MIN_SAFE_CHANCE;
  return choices.map((choice,i)=>i===best?scaleChoice(s.choices[i],chance):choice);
}
function randomChoices(s,r) {
  // Draw independent 5–95% odds and guarantee at least one 80%+ option.
  const choices=s.choices.map(choice=>choice.chance!==undefined?{...choice}:scaleChoice(choice,rollInt(r,5,95)));
  return ensureSafeChoices(s,choices,r);
}
function pendingChoices(p,s){
  const choices=p.choices||s.choices;
  // Upgrade any existing unresolved all-low-odds decision deterministically.
  // Never modify an option that has already been chosen and rolled.
  return p.choiceIndex===null?ensureSafeChoices(s,choices):choices;
}
// Legacy cached clients derive success percentage from DC. Supply its equivalent
// in the public choice payload only; actual modern decisions still use d100.
function publicChoice(choice){
  return Number.isFinite(choice.chance)?{...choice,dc:round(21-choice.chance/5,1)}:choice;
}
function beginWeek(g,week,r,now) {
  g.week=week;g.weekStartedAt=now;g.judges=makeJudges(r);g.pending={};
  const eligible=g.players.filter(p=>!modern(g)||p.plateauWeek!==week);
  // A plateau takes the entire week, so no competing decision is assigned.
  // If everybody plateaus together, publish the completed week and move on.
  if(!eligible.length){finishWeek(g,r,now);return;}
  const assigned=eligible.filter(()=>r()<.55);
  if(!assigned.length) assigned.push(eligible[rollInt(r,0,eligible.length-1)]);
  for(const p of assigned) {
    const s=chooseScenario(g,p,r);
    g.pending[p.id]={scenarioId:s.id,choiceIndex:null,roll:null,success:null,assisted:false,
      ...(modern(g)?{choices:randomChoices(s,r)}:{})};
  }
}
function surgeRoll(r){
  let pick=rollInt(r,1,SURGE_WEIGHTS.reduce((sum,w)=>sum+w,0));
  for(let i=0;i<SURGE_WEIGHTS.length;i++){
    pick-=SURGE_WEIGHTS[i];if(pick<=0)return (1+i)/100;
  }
  return .08;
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
function growth(p,finals,judges,r,isModern) {
  for(const c of CAPTIONS)for(let i=0;i<2;i++){
    let amount=rnd05(uniform(r,.20,finals?.55:.42));
    if(c===p.buff) amount+=.02;
    if(judges[c]==='J. Webb') amount+=rnd05(uniform(r,-.05,.1));
    if(isModern)amount=round(amount*10/WEEKS,2);
    p.score[c][i]=bounded(p.score[c][i]+amount);
  }
}
function applySurge(p,r){
  const surge={};
  for(const c of CAPTIONS)for(let i=0;i<2;i++){
    const boost=surgeRoll(r),before=p.score[c][i];
    p.score[c][i]=bounded(before+boost);
    surge[c+' '+(i===0?'Content':'Achievement')]={rolled:boost,applied:round(p.score[c][i]-before,2)};
  }
  return surge;
}
function eventEffect(p,modifiers,perSubcaption=false){
  const combined={};
  for(const [target,delta] of Object.entries(modifiers)){
    for(const c of expandTarget(target,p)) combined[c]=(combined[c]||0)+delta;
  }
  const actual={};
  for(const [c,delta] of Object.entries(combined)){
    const before=p.score[c][0]+p.score[c][1];
    for(let i=0;i<2;i++)p.score[c][i]=bounded(p.score[c][i]+(perSubcaption?delta:delta/2));
    actual[c]=round(p.score[c][0]+p.score[c][1]-before,2);
  }
  return actual;
}
function finishWeek(g,r,now) {
  const week=g.week,finals=week===g.seasonWeeks,events=[],penalties={},surges=[];
  const isModern=modern(g);
  for(const p of g.players) {
    if(isModern&&p.plateauWeek===week){
      events.push({id:p.id,username:p.username,corps:p.corps,week,scenarioId:'plateau-surge',
        title:'Plateau into surge',category:'Development',choice:'No growth this week; surge starts next week.',
        automatic:true,applied:{}});
      continue;
    }
    growth(p,finals,g.judges,r,isModern);
    const pending=g.pending[p.id];
    if(pending) {
      const s=findScenario(pending.scenarioId);
      const choice=pendingChoices(pending,s)[pending.choiceIndex];
      const applied=eventEffect(p,pending.success?choice.success:choice.failure,choice.perSubcaption);
      const result={id:p.id,username:p.username,corps:p.corps,week,scenarioId:s.id,title:s.title,
        category:s.category,choice:choice.label,dc:choice.dc,chance:choice.chance,roll:pending.roll,success:pending.success,
        assisted:pending.assisted,applied};
      p.events.push(result);events.push(result);
    }
    if(isModern&&p.plateauWeek&&week>p.plateauWeek)surges.push({id:p.id,corps:p.corps,boosts:applySurge(p,r)});
    if(finals&&rollInt(r,1,15)===1) penalties[p.id]=rollInt(r,isModern?4:5,isModern?12:15)/100;
  }
  g.history.push({week,label:finals?'Finals':'Week '+week,judges:{...g.judges},rows:ranking(g.players,penalties),events,surges});
  if(finals){
    g.status='revealing';g.pending={};g.weekStartedAt=null;g.recap=seasonRecap(g.history);
    g.ceremony={places:[],captions:[]};return;
  }
  beginWeek(g,week+1,r,now);
}
function resolveEvent(g,id,body,r=rng,now=Date.now(),assistantId=null) {
  member(g,id);
  if(g.status!=='active'||body?.week!==g.week) fail('The game has moved to a different week. Refresh the game state.',409);
  const p=g.pending[id];
  if(!p||p.choiceIndex!==null) fail('There is no unresolved decision for this player.',409);
  if(body.scenarioId!==p.scenarioId) fail('That decision is no longer available.',409);
  const s=findScenario(p.scenarioId),choices=pendingChoices(p,s);
  let index=body.choiceIndex;
  if(assistantId!==null) {
    requireHost(g,assistantId);
    if(now-g.weekStartedAt<ASSIST_AFTER_MS) fail('Give the player at least 90 seconds to choose.',409);
    index=choices.reduce((best,c,i)=>chanceFor(c)>chanceFor(choices[best])?i:best,0);
  }
  if(!Number.isInteger(index)||!choices[index]) fail('Choose one of the available options.');
  const choice=choices[index];
  // Persist the guaranteed options at resolution so the recorded outcome and
  // recap use the exact same modifier values and chances that were displayed.
  if(choices!==s.choices)p.choices=choices;
  p.choiceIndex=index;
  if(choice.chance!==undefined){
    p.roll=rollInt(r,1,100);p.success=p.roll<=choice.chance;
  }else{
    p.roll=rollInt(r,1,20);p.success=p.roll>=choice.dc;
  }
  p.assisted=assistantId!==null;
  if(Object.values(g.pending).every(e=>e.choiceIndex!==null)) finishWeek(g,r,now);
  return true;
}
function capValue(row,c){return c==='Percussion'?row.percussion:row.captions[c].total;}
function seasonRecap(history) {
  const first=history[0].rows,last=history[history.length-1].rows,allEvents=history.flatMap(h=>h.events).filter(e=>!e.automatic);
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
// Reveal only the authorized projections, not raw final rows, final order,
// champions, penalties, score progression, or stats before the ceremony ends.
function finalRows(g){return g.history.at(-1).rows;}
function nextPlace(g){
  const choices=finalRows(g).map(r=>r.place).filter(place=>!g.ceremony.places.includes(place));
  return choices.length?Math.max(...choices):null;
}
function captionLeaderboard(g,caption){
  const rows=finalRows(g).map(r=>({id:r.id,corps:r.corps,username:r.username,
    score:capValue(r,caption)})).sort((a,b)=>b.score-a.score||a.id-b.id);
  for(let i=0;i<rows.length;i++)rows[i].place=i&&rows[i].score===rows[i-1].score?rows[i-1].place:i+1;
  return {caption,rows};
}
function reveal(g,id,body){
  member(g,id);requireHost(g,id);
  if(g.status!=='revealing')fail('There is no active Finals ceremony.',409);
  if(body?.kind==='placement'){
    const place=nextPlace(g);
    if(place===null||body.place!==place)fail('That placement has already been revealed or is not next.',409);
    g.ceremony.places.push(place);
  }else if(body?.kind==='caption'){
    if(!AWARD_CAPTIONS.includes(body.caption)||g.ceremony.captions.includes(body.caption))
      fail('That caption is unavailable or already revealed.',409);
    g.ceremony.captions.push(body.caption);
  }else if(body?.kind==='recap'){
    if(nextPlace(g)!==null)fail('Reveal all placements before the full recap.',409);
    g.status='finished';
  }else fail('Select a reveal to perform.');
  return true;
}
function ceremonySnapshot(g){
  return {nextPlace:nextPlace(g),totalPlayers:g.players.length,
    placements:g.ceremony.places.flatMap(place=>finalRows(g).filter(r=>r.place===place)
      .map(({id,corps,username,show,place,total})=>({id,corps,username,show,place,total}))),
    availableCaptions:AWARD_CAPTIONS.filter(c=>!g.ceremony.captions.includes(c)),
    captions:g.ceremony.captions.map(c=>captionLeaderboard(g,c))};
}
function publicSnapshot(g,uid) {
  const you=member(g,uid);
  const my=g.pending[uid];
  const s=my?findScenario(my.scenarioId):null;
  const choices=my&&s?pendingChoices(my,s):null;
  const chosen=choices?.[my.choiceIndex];
  const revealing=g.status==='revealing';
  return {schema:g.schema,code:g.code,hostId:g.hostId,you:Number(uid),status:g.status,version:g.version,
    week:g.week,seasonWeeks:g.seasonWeeks,weekStartedAt:g.weekStartedAt,assistAfterMs:ASSIST_AFTER_MS,
    players:g.players.map(p=>({id:p.id,username:p.username,corps:p.corps,show:p.show,buff:p.buff,
      decision:g.pending[p.id]?(g.pending[p.id].choiceIndex===null?'pending':'done'):
        g.status==='active'&&modern(g)&&p.plateauWeek===g.week?'plateau':'none'})),
    required:Object.keys(g.pending).length,completed:Object.values(g.pending).filter(e=>e.choiceIndex!==null).length,
    plateau:g.status==='active'&&modern(g)&&you.plateauWeek===g.week,
    surge:g.status==='active'&&modern(g)&&!!you.plateauWeek&&g.week>you.plateauWeek,
    event:my&&s?{id:s.id,title:s.title,category:s.category,description:s.description,choices:choices.map(publicChoice),
      resolution:my.choiceIndex===null?null:{choice:chosen.label,roll:my.roll,dc:chosen.dc,chance:chosen.chance,success:my.success,assisted:my.assisted}}:null,
    history:revealing?g.history.slice(0,-1):g.history,
    judges:g.judges,recap:revealing?null:g.recap,ceremony:revealing?ceremonySnapshot(g):null};
}

module.exports={CAPTIONS,WEEKS,MAX_PLAYERS,ASSIST_AFTER_MS,rng,GameError,makeLobby,member,joinLobby,editPlayer,leaveLobby,closeLobby,startSeason,resolveEvent,reveal,publicSnapshot,totals,ranking,seasonRecap,surgeRoll,randomChoices};
