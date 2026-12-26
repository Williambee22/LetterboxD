'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../dndci_engine');
const {SCENARIOS}=require('../dndci_scenarios');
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
  for(const status of ['lobby','active','finished']){
    const g=lobby(2);
    if(status!=='lobby')E.startSeason(g,1,()=>.25,2000);
    if(status==='finished')while(g.status==='active'){
      for(const id of Object.keys(g.pending))decide(g,id);
    }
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
test('complete 12-player seasons produce 11 recaps, valid scores and all eight awards',()=>{
  for(let run=0;run<40;run++){
    const g=lobby(12);E.startSeason(g,1);
    while(g.status==='active'){
      const w=g.week;
      const assignments=Object.entries(g.pending);
      assert(assignments.length>=1);
      for(const [id,p] of assignments)E.resolveEvent(g,+id,{week:w,scenarioId:p.scenarioId,choiceIndex:run%3});
    }
    assert.equal(g.status,'finished');assert.equal(g.history.length,11);assert.equal(g.history.at(-1).label,'Finals');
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
    assert.throws(()=>E.startSeason(g,1),/already started/i);
  }
});
