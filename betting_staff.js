'use strict';
// Admin-defined per-corps/per-season opening-strength and growth priors; never writes real scores.
// The saved value is in overall-score points. Its growth influence is relative, not a flat deduction.
const { } = Object;
const ALIASES = {'the cavaliers':'cavaliers','the academy':'academy','scv':'santa clara vanguard','spirit':'spirit of atlanta','seattle cascades':'cascades','the cadets':'cadets'};
function keyFor(name) { const s=String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); return ALIASES[s]||s; }
function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pb_betting_staff_changes (
    season INTEGER NOT NULL,
    corps_key TEXT NOT NULL,
    corps_name TEXT NOT NULL,
    adjustment REAL NOT NULL CHECK(adjustment BETWEEN -10 AND 10),
    updated_by INTEGER NOT NULL,
    updated_ts INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY(season,corps_key)
  )`);
}
function value(db, season, corps) {
  init(db);
  const row=db.prepare('SELECT adjustment FROM pb_betting_staff_changes WHERE season=? AND corps_key=?').get(Number(season),keyFor(corps));
  return row?Number(row.adjustment):0;
}
function scheduledEarlier(db, {eventId,startTs,season,corps,eventDate}) {
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pb_dci_event_sources'").get()) return null;
  const day=eventDate || (startTs!=null ? new Date(Number(startTs)*1000).toISOString().slice(0,10) : null);
  if(!day)return [];
  // Date-only imported events count as earlier performances too.
  const rows=db.prepare(`SELECT e.id,s.lineup_json,COALESCE(d.local_date,date(e.start_ts,'unixepoch')) AS local_date FROM pb_betting_events e
    JOIN pb_dci_event_sources s ON s.event_id=e.id
    LEFT JOIN pb_dci_event_dates d ON d.event_id=e.id
    WHERE e.season=? AND e.id<>? AND e.status<>'canceled'
      AND COALESCE(d.local_date,date(e.start_ts,'unixepoch'))<?
    ORDER BY COALESCE(d.local_date,date(e.start_ts,'unixepoch')),e.id`).all(season,eventId,day);
  const own=keyFor(corps);
  return rows.filter(row=>{
    let lineup=[];
    try{lineup=JSON.parse(row.lineup_json)}catch{}
    return Array.isArray(lineup)&&lineup.some(x=>keyFor(typeof x==='string'?x:x?.corps)===own);
  });
}
function competitionNumber(db,{eventId,startTs,season,corps,eventDate}) {
  const ids=(scheduledEarlier(db,{eventId,startTs,season,corps,eventDate})||[]).map(row=>row.id);
  const names=new Set(ids);
  const day=eventDate || (startTs!=null?new Date(Number(startTs)*1000).toISOString().slice(0,10):null);
  let verifiedCount=0;
  if(day&&db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pb_dci_verified_scores'").get()) {
    const rows=db.prepare('SELECT DISTINCT event_slug,date,corps FROM pb_dci_verified_scores WHERE season=? AND date<?').all(season,day);
    const datedScores=new Set(rows.filter(r=>keyFor(r.corps)===keyFor(corps)).map(r=>r.date));
    let knownDates=new Set();
    if(names.size&&db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pb_dci_event_dates'").get()) {
      const details=db.prepare('SELECT event_id,local_date FROM pb_dci_event_dates WHERE local_date<?').all(day);
      knownDates=new Set(details.filter(x=>names.has(x.event_id)).map(x=>x.local_date));
    }
    verifiedCount=[...datedScores].filter(d=>!knownDates.has(d)).length;
  }
  return ids.length+verifiedCount+1;
}
function firstScheduledDate(db,options) {
  if(!db||typeof db.prepare!=='function')return options.eventDate;
  const earlier=scheduledEarlier(db,options)||[];
  return earlier[0]?.local_date||options.eventDate;
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const day=date=>Date.parse(date+'T12:00:00Z')/86400000;
const calendarDay=date=>day('2000-'+String(date).slice(5));
const classKey=cls=>String(cls||'').toLowerCase().replace(/class|[^a-z]/g,'');
const validScore=r=>r.total!=null&&Number.isFinite(Number(r.total))&&Number(r.total)>0&&Number(r.total)<=100&&Number.isFinite(day(r.date));
const median=values=>{const a=[...values].sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:null;};
function distinctDates(rows) {
  return [...new Map(rows.filter(validScore).sort((a,b)=>a.date.localeCompare(b.date))
    .map(r=>[r.date,r])).values()];
}
// Compare observed growth with historical growth at the SAME point in the season.
// Matching both ends of the interval avoids comparing early-July gains with late-August gains.
function historicalRate(rows,{season,corps,cls,from,to}) {
  const a=calendarDay(from),b=calendarDay(to),span=b-a;
  if(!(span>=1))return null;
  const groups=new Map(),own=keyFor(corps),category=classKey(cls);
  for(const r of rows){
    if(+r.year>=season||+r.year<season-5||classKey(r.cls)!==category||!validScore(r))continue;
    const key=r.year+'|'+keyFor(r.corps);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  const ownRates=[],peerRates=[];
  for(const records of groups.values()){
    const ordered=distinctDates(records);
    const starts=ordered.filter(r=>Math.abs(calendarDay(r.date)-a)<=7);
    const ends=ordered.filter(r=>Math.abs(calendarDay(r.date)-b)<=7);
    let best=null;
    for(const x of starts)for(const y of ends){
      const days=day(y.date)-day(x.date);
      if(days<Math.max(1,span*.4)||days>span+10)continue;
      const cost=Math.abs(calendarDay(x.date)-a)+Math.abs(calendarDay(y.date)-b)+Math.abs(days-span)*.5;
      const rate=(Number(y.total)-Number(x.total))/days;
      if(rate<-.25||rate>1.5)continue;
      if(!best||cost<best.cost)best={cost,rate};
    }
    if(best)(keyFor(records[0].corps)===own?ownRates:peerRates).push(best.rate);
  }
  const individual=median(ownRates),peer=median(peerRates);
  if(individual==null&&peer==null)return null;
  return individual==null?peer:peer==null?individual:.7*individual+.3*peer;
}
// A 0.600-point adjustment implies a 1.5% prior change to *expected growth*,
// not a fixed 0.600-point change to each score. Verified scores reduce the prior,
// and matching historical growth (or growth in the opposite direction) discards it.
function growthPrior(adjustment,{rows,season,corps,cls}) {
  const a=Number(adjustment);
  if(!Number.isFinite(a)||a===0)return {rate:0,scored:0};
  const current=distinctDates(rows.filter(r=>+r.year===+season&&keyFor(r.corps)===keyFor(corps)&&classKey(r.cls)===classKey(cls)));
  const scored=current.length,weights=[1,.65,.40,.20,.10];
  if(scored>=weights.length)return {rate:0,scored};
  if(scored>=2){
    const from=current[0],to=current[current.length-1],span=day(to.date)-day(from.date);
    if(span>=1){
      const expected=historicalRate(rows,{season,corps,cls,from:from.date,to:to.date});
      if(expected!=null){
        const observed=(Number(to.total)-Number(from.total))/span;
        // No reliable evidence of the anticipated direction: trust the usual results model.
        if(Math.sign(a)*(observed-expected)<=.005)return {rate:0,scored};
      }
    }
  }
  return {rate:clamp(a/40,-.25,.25)*weights[scored],scored};
}
function update(db,{season,corps,adjustment,adminId}) {
  init(db);
  const a=Number(adjustment),uid=Number(adminId),year=Number(season),name=String(corps||'').trim();
  if(!name||name.length>120||!keyFor(name))throw Error('Select a valid corps.');
  if(!Number.isSafeInteger(uid)||uid<=0)throw Error('Invalid administrator.');
  if(!Number.isInteger(year)||year<2022||year>2100)throw Error('Invalid season.');
  if(!Number.isFinite(a)||Math.abs(a)>10||Math.abs(a*1000-Math.round(a*1000))>1e-7)throw Error('Adjustment must be between -10 and +10 points, in 0.001 increments.');
  if(a===0){db.prepare('DELETE FROM pb_betting_staff_changes WHERE season=? AND corps_key=?').run(year,keyFor(name));return 0;}
  db.prepare(`INSERT INTO pb_betting_staff_changes(season,corps_key,corps_name,adjustment,updated_by)
    VALUES(?,?,?,?,?) ON CONFLICT(season,corps_key) DO UPDATE SET
    corps_name=excluded.corps_name,adjustment=excluded.adjustment,updated_by=excluded.updated_by,updated_ts=unixepoch()`).run(year,keyFor(name),name,a,uid);
  return a;
}
module.exports={init,value,competitionNumber,firstScheduledDate,growthPrior,update,keyFor};
