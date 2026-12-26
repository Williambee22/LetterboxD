'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../dndci_engine');
const {SCENARIOS,OATMEAL}=require('../dndci_scenarios');
const user=i=>({id:i,username:'Director '+i});
const setup=i=>({corps:'Corps '+i,show:'Show '+i,buff:E.CAPTIONS[(i-1)%E.CAPTIONS.length]});
function lobby(n=3) {
  const g=E.makeLobby('ABC234',user(1),setup(1),1000);
  for(let i=2;i<=n;i++)E.joinLobby(g,user(i),setup(i));
  return g;
}
function decide(g,id,random=()=>.5,choiceIndex=1,now=5000){
  const p=g.pending[id];
  return E.resolveEvent(g,+id,{week:g.week,scenarioId:p.scenarioId,choiceIndex},random,now);
}
function playToFinals(g,r=()=>.5){
  while(g.status==='active'){
    for(const id of Object.keys(g.pending))decide(g,id,r);
  }
}
function finishCeremony(g){
  while(E.publicSnapshot(g,1).ceremony.nextPlace!==null){
    const place=E.publicSnapshot(g,1).ceremony.nextPlace;
    E.reveal(g,1,{kind:'placement',place});
  }
  E.reveal(g,1,{kind:'recap'});
}
test('32 unique scenarios have exactly three valid choices and valid caption modifiers',()=>{
  assert.equal(SCENARIOS.length,32);
  assert.equal(new Set(SCENARIOS.map(s=>s.id)).size,32);
  const targets=new Set([...E.CAPTIONS,'GE','VIS','MUSIC','PERC','ALL','WEAKEST']);
  for(const s of SCENARIOS){
    assert.equal(s.choices.length,3);
    for(const c of s.choices){
      assert(c.dc>=1&&c.dc<=20);
      for(const effect of [c.success,c.failure])for(const [key,n] of Object.entries(effect)){
        assert(targets.has(key),key);assert(Number.isFinite(n));
      }
    }
  }
});
test('caption weights produce 80.000 when all subcaptions are 8; penalties subtract from total',()=>{
  const p={id:1,username:'Director',corps:'Corps',show:'Show',buff:'GE 1',score:Object.fromEntries(E.CAPTIONS.map(c=>[c,[8,8]]))};
  const row=E.totals(p,.15);
  assert.equal(row.ge,32);assert.equal(row.visual,24);assert.equal(row.percussion,16);assert.equal(row.music,24);
  assert.equal(row.subtotal,80);assert.equal(row.total,79.85);
});
test('lobby access, unique corps and host restrictions',()=>{
  const g=lobby(2);
  assert.throws(()=>E.joinLobby(g,user(3),setup(1)),/already taken/i);
  assert.throws(()=>E.startSeason(g,2),/host/i);
  assert.throws(()=>E.publicSnapshot(g,3),/not a member/i);
  E.leaveLobby(g,1);assert.equal(g.hostId,2);
  E.startSeason(g,2,()=>.25,2000);
  assert.equal(E.joinLobby(g,user(2),setup(2)),false);
  assert.throws(()=>E.joinLobby(g,user(3),setup(3)),/already started/i);
  assert.throws(()=>E.leaveLobby(g,2),/already started/i);
});
test('only the host can close a waiting, active or finished lobby; closed seasons cannot resume',()=>{
  for(const status of ['lobby','active','revealing','finished']){
    const g=lobby(2);
    if(status!=='lobby')E.startSeason(g,1,()=>.25,2000);
    if(['revealing','finished'].includes(status))playToFinals(g);
    if(status==='finished')finishCeremony(g);
    assert.equal(g.status,status);
    const previous=structuredClone(g);
    assert.throws(()=>E.closeLobby(g,2),{status:403});
    assert.deepEqual(g,previous);
    E.closeLobby(g,1,9000);
    assert.equal(g.status,'closed');
    assert.equal(g.closedFrom,status);assert.equal(g.closedAt,9000);
    assert.deepEqual(g.history,previous.history);assert.deepEqual(g.recap,previous.recap);
    assert.deepEqual(g.players,previous.players);
    assert.throws(()=>E.publicSnapshot(g,1),{status:410});
    assert.throws(()=>E.joinLobby(g,user(1),setup(1)),{status:410});
    assert.throws(()=>E.joinLobby(g,user(3),setup(3)),{status:410});
    assert.throws(()=>E.startSeason(g,1),{status:410});
    assert.throws(()=>E.closeLobby(g,1),{status:410});
  }
});
test('week advances only after every assigned director resolves exactly once',()=>{
  const g=lobby(3);E.startSeason(g,1,()=>.25,2000);
  assert.equal(g.week,1);assert.equal(Object.keys(g.pending).length,3);
  const s=E.publicSnapshot(g,2);
  assert.equal(s.event.id,g.pending[2].scenarioId);
  assert.equal(s.players[0].decision,'pending');
  assert(!JSON.stringify(s.players).includes('scenarioId'));
  const old=g.pending[1].scenarioId;
  decide(g,1);
  assert.equal(g.week,1);assert.equal(g.history.length,1);
  assert.throws(()=>decide(g,1),/no unresolved/i);
  assert.equal(E.publicSnapshot(g,2).completed,1);
  decide(g,2);assert.equal(g.week,1);
  decide(g,3);assert.equal(g.week,2);assert.equal(g.history.length,2);
  assert.equal(g.history[1].events.length,3);
  assert.throws(()=>E.resolveEvent(g,1,{week:1,scenarioId:old,choiceIndex:1}),/different week/i);
});
test('zero random assignments produce one fallback event; unassigned players cannot resolve',()=>{
  const g=lobby(4);E.startSeason(g,1,()=>.99,2000);
  assert.equal(Object.keys(g.pending).length,1);
  const id=Number(Object.keys(g.pending)[0]),non=g.players.find(p=>p.id!==id);
  assert.equal(E.publicSnapshot(g,non.id).event,null);
  assert.throws(()=>E.resolveEvent(g,non.id,{week:1,scenarioId:'none',choiceIndex:0}),/no unresolved/i);
  decide(g,id,()=>.99,0,3000);assert.equal(g.week,2);
});
test('host assistance waits 90 seconds and chooses safest option',()=>{
  const g=lobby(2);E.startSeason(g,1,()=>.2,1000);
  const body={week:1,scenarioId:g.pending[2].scenarioId};
  assert.throws(()=>E.resolveEvent(g,2,body,()=>.5,5000,1),/90 seconds/);
  assert.throws(()=>E.resolveEvent(g,2,body,()=>.5,100_000,2),/host/);
  E.resolveEvent(g,2,body,()=>.5,100_000,1);
  assert.equal(g.pending[2].choiceIndex,0);
  assert.equal(g.pending[2].assisted,true);
});
test('ties share the correct competition rank',()=>{
  const p=i=>({id:i,...setup(i),username:user(i).username,score:Object.fromEntries(E.CAPTIONS.map(c=>[c,[8,8]]))});
  const rows=E.ranking([p(1),p(2),p(3)],{3:.05});
  assert.deepEqual(rows.map(r=>r.place),[1,1,3]);
});
test('complete 12-player seasons produce 13 recaps, valid scores and all eight awards',()=>{
  for(let run=0;run<40;run++){
    const g=lobby(12);E.startSeason(g,1);
    while(g.status==='active'){
      const w=g.week;
      const assignments=Object.entries(g.pending);
      assert(assignments.length>=1);
      for(const [id,p] of assignments)E.resolveEvent(g,+id,{week:w,scenarioId:p.scenarioId,choiceIndex:run%(p.choices?.length||3)});
    }
    assert.equal(g.status,'revealing');assert.equal(g.history.length,13);assert.equal(g.history.at(-1).label,'Finals');
    assert.equal(g.recap.awards.length,8);assert(g.recap.champions.length);
    for(const p of g.players)assert.equal(new Set(p.eventIds).size,p.eventIds.length);
    for(const week of g.history)for(const row of week.rows){
      assert(row.total>=0&&row.total<=100);
      assert(Math.abs(row.total-(row.ge+row.visual+row.music-row.penalty))<.002);
      for(const cap of Object.values(row.captions)){
        assert(cap.content>=0&&cap.content<=10&&cap.achievement>=0&&cap.achievement<=10);
        assert(Math.abs(cap.total-cap.content-cap.achievement)<.001);
      }
    }
    const stat=g.recap.playerStats[0];
    assert.equal(stat.overallGain,Number((stat.final-stat.opening).toFixed(3)));
    assert.equal(stat.placementGain,stat.openingPlace-stat.finalPlace);
    finishCeremony(g);
    assert.equal(g.status,'finished');
    assert.throws(()=>E.startSeason(g,1),/already started/i);
  }
});

test('modern event odds spread from 5 to 95%, with lower odds producing larger risks and rewards',()=>{
  const scenario=SCENARIOS[0];
  const risky=E.randomChoices(scenario,()=>0);
  const safe=E.randomChoices(scenario,()=>.99999);
  for(let i=0;i<risky.length;i++){
    assert.equal(risky[i].chance,i===0?80:5);assert.equal(safe[i].chance,95);
    for(const k of Object.keys(risky[i].success))assert(risky[i].success[k]>safe[i].success[k]);
    for(const k of Object.keys(risky[i].failure))assert(risky[i].failure[k]<safe[i].failure[k]);
  }
  const g=lobby(2);E.startSeason(g,1,()=>.25,2000);
  assert.equal(g.seasonWeeks,12);
  const before=structuredClone(E.publicSnapshot(g,1).event.choices);
  assert.deepEqual(E.publicSnapshot(g,1).event.choices,before);
  for(let i=0;i<before.length;i++){
    const {dc,...visible}=before[i];
    assert.deepEqual(visible,g.pending[1].choices[i]);
    assert.equal(Math.round((21-dc)*5),visible.chance);
  }
  assert.deepEqual(E.randomChoices(OATMEAL,()=>.99),OATMEAL.choices);
});

test('bad oatmeal has exact 20% threshold and +.05/-.02 applied to every individual subcaption',()=>{
  function simulate(randomRoll,takeChance){
    const g=lobby(1);E.startSeason(g,1,()=>.5,2000);
    g.players[0].plateauWeek=null;
    g.pending[1]={scenarioId:OATMEAL.id,choices:E.randomChoices(OATMEAL,()=>.5),choiceIndex:null,roll:null,success:null,assisted:false};
    const first=()=>{let calls=0;return ()=>calls++===0?randomRoll:.5;};
    E.resolveEvent(g,1,{week:1,scenarioId:OATMEAL.id,choiceIndex:takeChance?0:1},first(),3000);
    return g.history[1];
  }
  const success=simulate(.19,true),failure=simulate(.20,true),control=simulate(.50,false);
  assert.equal(success.events[0].roll,20);assert.equal(success.events[0].success,true);
  assert.equal(failure.events[0].roll,21);assert.equal(failure.events[0].success,false);
  for(const c of E.CAPTIONS)for(const sub of ['content','achievement']){
    const base=control.rows[0].captions[c][sub];
    assert.equal(success.rows[0].captions[c][sub],Number((base+.05).toFixed(2)));
    assert.equal(failure.rows[0].captions[c][sub],Number((base-.02).toFixed(2)));
  }
});
test('plateau leaves every subcaption unchanged, then rerolls weighted independent surge bonuses each week',()=>{
  // Force plateau for one director at week 2, so both the live plateau view and
  // post-week results can be compared to the previous week's scores.
  const g=lobby(2);E.startSeason(g,1,()=>.25,2000);
  g.players[0].plateauWeek=2;g.players[1].plateauWeek=null;
  for(const id of Object.keys(g.pending))decide(g,id,()=>.5);
  assert.equal(g.week,2);assert(!g.pending[1]);assert(E.publicSnapshot(g,1).plateau);
  const row=h=>h.rows.find(x=>x.id===1);
  decide(g,2,()=>.5);
  assert.deepEqual(row(g.history[1]).captions,row(g.history[2]).captions);
  assert.equal(row(g.history[1]).total,row(g.history[2]).total);
  assert.equal(g.history[2].events.find(x=>x.id===1).automatic,true);
  assert(E.publicSnapshot(g,1).surge);
  let i=0;const varied=()=>((i++*37)%100)/100;
  while(g.status==='active'){
    for(const id of Object.keys(g.pending))decide(g,id,varied);
  }
  for(const h of g.history.slice(3)){
    const surge=h.surges.find(s=>s.id===1);
    assert.equal(Object.keys(surge.boosts).length,18);
    for(const v of Object.values(surge.boosts)){assert(v.rolled>=.01&&v.rolled<=.08);assert(v.applied<=v.rolled);}
  }
  assert(new Set(Object.values(g.history[3].surges[0].boosts).map(v=>v.rolled)).size>1);
  const counts=Array(8).fill(0);
  for(let i=0;i<10000;i++)counts[Math.round(E.surgeRoll(()=>i/10000)*100)-1]++;
  assert(counts.every((v,i)=>i===0||v<counts[i-1]));
  assert(counts[7]>0);
});
test('all players plateau without getting stuck; existing ten-week seasons keep their rules',()=>{
  const g=lobby(1);E.startSeason(g,1,()=>0,2000);
  assert.equal(g.players[0].plateauWeek,2);
  decide(g,1,()=>.5);
  assert.equal(g.week,3);assert.deepEqual(g.history[1].rows[0].captions,g.history[2].rows[0].captions);
  const legacy=lobby(2);E.startSeason(legacy,1,()=>.5,2000);
  legacy.schema=1;legacy.seasonWeeks=10;
  for(const p of legacy.players)delete p.plateauWeek;
  for(const p of Object.values(legacy.pending))delete p.choices;
  playToFinals(legacy);
  assert.equal(legacy.history.length,11);assert.equal(legacy.status,'revealing');
});
test('Finals reveals are host-only, ordered, tie-aware, and never expose unrevealed final data',()=>{
  const g=lobby(4);E.startSeason(g,1,()=>.5,2000);
  playToFinals(g);
  // Deliberately force a tie and distinct scores to exercise skipped ranks.
  const rows=g.history.at(-1).rows;
  rows[0].place=1;rows[0].total=99;
  rows[1].place=2;rows[1].total=98;
  rows[2].place=2;rows[2].total=98;
  rows[3].place=4;rows[3].total=97;
  g.recap=E.seasonRecap(g.history);
  let view=E.publicSnapshot(g,1);
  assert.equal(view.status,'revealing');assert.equal(view.history.length,12);assert.equal(view.recap,null);
  assert.deepEqual(view.ceremony.placements,[]);assert.deepEqual(view.ceremony.captions,[]);
  assert.equal(view.ceremony.nextPlace,4);
  assert.throws(()=>E.reveal(g,2,{kind:'placement',place:4}),{status:403});
  assert.throws(()=>E.reveal(g,1,{kind:'placement',place:1}),{status:409});
  assert.throws(()=>E.reveal(g,1,{kind:'recap'}),{status:409});
  E.reveal(g,1,{kind:'caption',caption:'GE 1'});
  view=E.publicSnapshot(g,2);
  assert.equal(view.ceremony.captions[0].rows.length,4);
  assert(!('total' in view.ceremony.captions[0].rows[0]));
  assert.equal(view.ceremony.placements.length,0);
  assert.throws(()=>E.reveal(g,1,{kind:'caption',caption:'GE 1'}),{status:409});
  E.reveal(g,1,{kind:'placement',place:4});
  view=E.publicSnapshot(g,2);
  assert.equal(view.ceremony.nextPlace,2);assert.equal(view.ceremony.placements.length,1);
  assert(!('captions' in view.ceremony.placements[0]));
  assert.equal(view.ceremony.placements[0].total,97);
  E.reveal(g,1,{kind:'placement',place:2});
  view=E.publicSnapshot(g,2);assert.equal(view.ceremony.placements.length,3);
  assert.equal(view.ceremony.nextPlace,1);
  E.reveal(g,1,{kind:'placement',place:1});
  E.reveal(g,1,{kind:'recap'});
  view=E.publicSnapshot(g,2);
  assert.equal(view.status,'finished');assert.equal(view.history.length,13);assert(view.recap);
});

test('every new event guarantees at least one 80%+ choice without changing fixed special odds',()=>{
  for(const scenario of [...SCENARIOS,OATMEAL]){
    for(let i=0;i<200;i++){
      let j=i;
      const choices=E.randomChoices(scenario,()=>((j++*37)%100)/100);
      assert(choices.some(c=>c.chance>=80),scenario.id);
      assert(choices.every(c=>c.chance>=5&&c.chance<=100));
    }
  }
  const forced=E.randomChoices(SCENARIOS[0],()=>0);
  assert.deepEqual(forced.map(c=>c.chance),[80,5,5]);
  const safeAlready=E.randomChoices(SCENARIOS[0],()=>.9);
  assert(safeAlready.every(c=>c.chance===86));
  assert.deepEqual(E.randomChoices(OATMEAL,()=>0).map(c=>c.chance),[20,100]);
});
test('previously assigned unresolved low-odds events get a stable safe option; locked outcomes stay unchanged',()=>{
  const g=lobby(2);E.startSeason(g,1,()=>.5,2000);
  const s=SCENARIOS[0];
  const low=E.randomChoices(s,()=>.2).map((c,i)=>({...c,chance:20+i*10}));
  for(const id of [1,2]){
    g.pending[id]={scenarioId:s.id,choiceIndex:null,choices:structuredClone(low),roll:null,success:null,assisted:false};
  }
  // Director 2 already locked in a decision before the update.
  Object.assign(g.pending[2],{choiceIndex:2,roll:35,success:true});
  assert.equal(E.publicSnapshot(g,2).event.resolution.chance,40);
  assert.deepEqual(E.publicSnapshot(g,2).event.choices.map(c=>c.chance),[20,30,40]);
  const first=E.publicSnapshot(g,1).event.choices;
  assert.deepEqual(first.map(c=>c.chance),[20,30,80]);
  assert.deepEqual(E.publicSnapshot(g,1).event.choices,first);
  assert.deepEqual(g.pending[1].choices,low);
  E.resolveEvent(g,1,{week:1,scenarioId:s.id,choiceIndex:2},()=>.79,3000);
  const e=g.history[1].events.find(e=>e.id===1);
  assert.equal(e.chance,80);assert.equal(e.roll,80);assert.equal(e.success,true);
  assert.equal(g.history[1].events.find(e=>e.id===2).chance,40);
});
