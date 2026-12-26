'use strict';
(() => {
  const app=document.getElementById('dndciApp');
  if(!app)return;
  const $=id=>document.getElementById(id);
  const hub=$('dnHub'),room=$('dnRoom'),notice=$('dnNotice'),connection=$('dnConnection');
  const apiRoot='/dndci/api';
  const token=app.dataset.csrf;
  const captions=[...$('dnBuff').options].map(o=>o.value);
  const groupNames={GE:'both GE captions',VIS:'all visual captions',MUSIC:'all music captions',PERC:'both percussion judges',ALL:'all captions',WEAKEST:'weakest caption'};
  const colors=['#92baff','#f7b868','#85d6a2','#da9df6','#f08383','#6ce3e8','#e3df80','#bd9a85','#bcade8','#eab9c6','#a2aaa4','#90b5ac'];
  let state=null,source=null,poll=null,busy=false,hubBusy=false,viewWeek=null,detail=false,editing=false,chartObserver=null;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n3=n=>Number(n||0).toFixed(3);
  const n2=n=>Number(n||0).toFixed(2);
  const delta=(n,d=3)=>Number(n)>0?'+'+Number(n).toFixed(d):Number(n).toFixed(d);
  const tone=n=>n>0?'dn-gain':n<0?'dn-loss':'dn-neutral';
  const upDown=n=>n>0?'↑ '+n:n<0?'↓ '+Math.abs(n):'—';
  const attr=s=>esc(s);
  function say(message,error=false){
    notice.hidden=!message;notice.textContent=message||'';notice.dataset.error=String(error);notice.classList.toggle('ok',!error);notice.classList.toggle('error',error);
  }
  function setConnection(status,text){
    connection.hidden=!state;connection.dataset.state=status;$('dnConnectionText').textContent=text;
  }
  async function api(path,body){
    const options={credentials:'same-origin',cache:'no-store'};
    if(body!==undefined){options.method='POST';options.headers={'Content-Type':'application/json','X-DNDCI-CSRF':token};options.body=JSON.stringify(body);}
    const response=await fetch(apiRoot+path,options);
    let data;
    try{data=await response.json();}catch(e){throw new Error('Could not read the game response. Try again.');}
    if(!response.ok){const error=new Error(data.error||'Request failed.');error.status=response.status;throw error;}
    return data;
  }
  function routeCode(code){return '/'+encodeURIComponent(code);}
  function stopStream(){
    if(source){source.close();source=null;}
    if(poll){clearInterval(poll);poll=null;}
    if(chartObserver){chartObserver.disconnect();chartObserver=null;}
  }
  function setUrl(code){
    const url=new URL(location.href);
    url.searchParams.delete('join');url.searchParams.delete('room');
    if(code)url.searchParams.set('room',code);
    history.replaceState(null,'',url.pathname+url.search+url.hash);
  }
  async function loadRooms(){
    try{
      const data=await api('/rooms');
      if(!data.rooms.length){$('dnRooms').innerHTML='<div class="empty_state small">No lobbies yet.</div>';return;}
      $('dnRooms').innerHTML=data.rooms.map(g=>{
        const status=g.status==='lobby'?'Waiting to start':g.status==='finished'?'Season completed':g.status==='revealing'?'Finals ceremony':g.week===g.seasonWeeks?'Finals in progress':'Week '+g.week+' in progress';
        return '<button type="button" class="dn-room-card" data-open-room="'+attr(g.code)+'"><span><span class="dn-room-name">'+esc(g.corps)+'</span><span class="dn-room-code">'+esc(g.code)+'</span><span class="dn-room-meta">'+esc(status)+' · '+g.playerCount+' director'+(g.playerCount===1?'':'s')+' · Host: '+esc(g.host)+'</span></span><span class="dn-room-arrow">Open</span></button>';
      }).join('');
    }catch(error){$('dnRooms').innerHTML='<p class="dn-muted">'+esc(error.message)+'</p>';}
  }
  function returnHub(){
    stopStream();state=null;editing=false;viewWeek=null;detail=false;busy=false;
    hub.hidden=false;room.hidden=true;$('dnBack').hidden=true;connection.hidden=true;
    setUrl(null);say('');loadRooms();
  }
  function applyState(next){
    if(!state||next.code!==state.code||next.version<=state.version)return;
    const wasActive=state.status==='active';
    state=next;
    if(wasActive&&['revealing','finished'].includes(state.status)){viewWeek=null;detail=false;}
    if(state.status!=='lobby')editing=false;
    renderRoom();
  }
  function startPoll(code){
    if(poll)return;
    let polling=false;
    const update=async()=>{
      if(polling||state?.code!==code)return;
      polling=true;
      try{const next=await api(routeCode(code)+'/state');if(state?.code===code){applyState(next);if(!source||source.readyState!==EventSource.OPEN)setConnection('offline','Live polling');}}
      catch(error){
        if(state?.code!==code)return;
        if([401,403,404,410].includes(error.status)){returnHub();say(error.message,true);}
        else setConnection('offline','Reconnecting…');
      }finally{polling=false;}
    };
    poll=setInterval(update,3500);update();
  }
  function connect(code){
    if(!state||state.code!==code)return;
    if(typeof EventSource==='undefined'){
      setConnection('offline','Live polling');startPoll(code);return;
    }
    setConnection('offline','Connecting…');
    source=new EventSource(apiRoot+routeCode(code)+'/events');
    const current=source;
    current.addEventListener('open',()=>{
      if(current!==source)return;
      setConnection('live','Live session');
      if(poll){clearInterval(poll);poll=null;}
    });
    current.addEventListener('state',event=>{
      if(current!==source||state?.code!==code)return;
      try{applyState(JSON.parse(event.data));setConnection('live','Live session');}
      catch(error){say('A live update could not be read. Reconnecting…',true);startPoll(code);}
    });
    current.addEventListener('closed',()=>{
      if(current===source){returnHub();say('Lobby closed.');}
    });
    current.addEventListener('revoked',()=>{
      if(current===source){returnHub();say('You are no longer in that lobby.',true);}
    });
    current.addEventListener('error',()=>{
      if(current!==source||state?.code!==code)return;
      setConnection('offline','Reconnecting…');startPoll(code);
    });
  }
  function openRoom(next){
    stopStream();state=next;viewWeek=null;detail=false;editing=false;busy=false;
    hub.hidden=true;room.hidden=false;$('dnBack').hidden=false;connection.hidden=false;
    setUrl(next.code);say('');renderRoom();connect(next.code);
  }
  async function resume(code,silent=false){
    try{const next=await api(routeCode(code)+'/state');openRoom(next);}
    catch(error){
      if(silent&&(error.status===403||error.status===404)){ $('dnJoinCode').value=code;say('Enter your corps details, then join using the code.'); }
      else say(error.message,true);
    }
  }
  function busyAttr(){return busy?' disabled':'';}
  function effectText(mod){
    const parts=Object.entries(mod||{}).map(([name,val])=>delta(val,2)+' '+(groupNames[name]||name));
    return parts.length?parts.join(' · '):'No score change';
  }
  function progress(g){
    const pct=g.required?100*g.completed/g.required:100;
    return '<div class="dn-progress-info"><strong>'+g.completed+' / '+g.required+'</strong><span class="dn-muted">Decisions resolved</span></div><div class="dn-progress" role="progressbar" aria-label="Decisions resolved" aria-valuemin="0" aria-valuemax="'+Math.max(g.required,1)+'" aria-valuenow="'+g.completed+'"><span style="width:'+pct+'%"></span></div>';
  }
  function header(g){
    const status=g.status==='lobby'?'Waiting room':g.status==='finished'?'Season complete':g.status==='revealing'?'Finals awards ceremony':g.week===g.seasonWeeks?'Finals':'Week '+g.week+' of '+g.seasonWeeks;
    const subtitle=g.status==='lobby'?'Share the code with other directors.':g.status==='finished'?'Final standings and season awards.':g.status==='revealing'?'The host reveals results live.':'The week closes automatically once all assigned events are resolved.';
    return '<section class="panel dn-panel dn-room-header '+(g.status==='finished'?'dn-finished':'')+'"><div><h2>'+esc(status)+'</h2><div class="dn-code">Lobby code: <b>'+esc(g.code)+'</b></div><div class="muted small" style="margin-top:4px;">'+esc(subtitle)+'</div></div><div class="dn-room-controls"><button type="button" class="btn ghost dn-btn dn-secondary" data-action="copy-code">Copy code</button><button type="button" class="btn ghost dn-btn dn-secondary" data-action="copy-link">Invite link</button>'+(g.status==='lobby'&&g.hostId===g.you?'<button class="btn primary dn-btn dn-primary" type="button" data-action="start"'+busyAttr()+'>Start season</button>':'')+(g.hostId===g.you?'<button class="btn ghost dn-btn dn-secondary" type="button" data-action="close"'+busyAttr()+'>'+(g.status==='active'?'End season':'Close lobby')+'</button>':'')+'</div></section>';
  }
  function roster(g){
    const isHost=g.hostId===g.you,live=g.status==='active';
    return '<section class="panel dn-panel"><div class="dn-section-heading"><h2>'+ (live?'Party progress':'Directors')+'</h2><span class="dn-muted">'+g.players.length+' / 12</span></div>'+
      (live?progress(g):'')+'<div class="dn-roster">'+g.players.map(p=>{
        const status=live?(p.decision==='pending'?'Deciding':p.decision==='done'?'Ready':p.decision==='plateau'?'Plateau':'No event'):(g.status==='lobby'?'Joined':'Finished');
        const assist=live&&isHost&&p.id!==g.you&&p.decision==='pending';
        return '<div class="dn-player"><div><div class="dn-player-name">'+esc(p.corps)+(p.id===g.you?' <span class="dn-muted">(you)</span>':'')+'</div><div class="dn-player-meta">'+esc(p.username)+(p.id===g.hostId?' · Host':'')+' · '+esc(p.show)+'</div><div class="dn-player-meta">'+esc(p.buff)+'</div></div><div class="dn-roster-aside"><span class="dn-status '+(p.decision==='pending'?'pending':p.decision==='done'?'done':'')+'">'+status+'</span>'+(assist?'<button class="btn ghost dn-btn dn-secondary dn-assist" type="button" data-action="assist" data-player="'+p.id+'" disabled>Resolve safely</button>':'')+'</div></div>';
      }).join('')+'</div>'+
      (live&&isHost&&g.players.some(p=>p.id!==g.you&&p.decision==='pending')?'<p id="dnAssistNote" class="dn-assist-note">If someone is away, the host can select their safest option after 90 seconds.</p>':'')+'</section>';
  }
  function lobbyContent(g,draft){
    const you=g.players.find(p=>p.id===g.you);
    const values=draft||you;
    return '<div class="dn-grid"><div class="dn-stack"><section class="panel dn-panel"><div class="dn-section-heading"><h2>Your corps</h2><button class="dn-text-btn" data-action="toggle-edit" type="button">'+(editing?'Cancel':'Edit setup')+'</button></div>'+
      (editing?'<form id="dnEditForm" class="stack"><div class="field"><label for="dnEditCorps">Corps name</label><input id="dnEditCorps" name="corps" maxlength="48" value="'+attr(values.corps)+'" required></div><div class="field"><label for="dnEditShow">Show title</label><input id="dnEditShow" name="show" maxlength="72" value="'+attr(values.show)+'" required></div><div class="field"><label for="dnEditBuff">Caption specialty</label><select id="dnEditBuff" name="buff">'+captions.map(c=>'<option '+(values.buff===c?'selected':'')+' value="'+attr(c)+'">'+esc(c)+'</option>').join('')+'</select></div><button class="btn primary dn-btn dn-primary" type="submit"'+busyAttr()+'>Save setup</button></form>':
       '<h3>'+esc(you.corps)+'</h3><p class="dn-muted">'+esc(you.show)+'<br>Specialty: '+esc(you.buff)+'</p>')+'<div class="actions"><button class="btn ghost dn-btn dn-secondary" type="button" data-action="leave"'+busyAttr()+'>Leave lobby</button></div></section></div>'+roster(g)+'</div>';
  }
  function finiteNumber(value){
    if(value==null||value===''||typeof value==='boolean')return null;
    const n=Number(value);
    return Number.isFinite(n)?n:null;
  }
  function displayedChance(choice){
    const odds=finiteNumber(choice.chance);
    if(odds!==null&&odds>=0&&odds<=100)return Math.round(odds);
    const dc=finiteNumber(choice.dc);
    return dc!==null&&dc>=1&&dc<=21?Math.round((21-dc)*5):null;
  }
  function choiceOdds(choice){
    const chance=displayedChance(choice);
    return chance===null?'Odds unavailable':chance+'%<small>success</small>';
  }
  function rollText(e){
    if(e.automatic)return 'Automatic event';
    const chance=finiteNumber(e.chance),dc=finiteNumber(e.dc);
    if(chance!==null&&chance>=0&&chance<=100)return 'Roll '+e.roll+' / 100 · '+Math.round(chance)+'% success chance';
    if(dc!==null&&dc>=1&&dc<=21)return 'd20 '+e.roll+' / DC '+dc;
    return 'Roll '+e.roll;
  }
  function choiceEffectText(choice,mods){
    if(choice.perSubcaption&&Object.keys(mods||{}).length)return Object.entries(mods).map(([k,v])=>delta(v,2)+' per subcaption'+(k==='ALL'?'':' ('+(groupNames[k]||k)+')')).join(' · ');
    return effectText(mods);
  }
  function recentResult(g){
    const last=g.history.at(-1),e=last?.events?.find(e=>e.id===g.you);
    if(!e)return '';
    return '<div class="dn-result '+(!e.automatic&&!e.success?'failed':'')+'"><strong>'+esc(last.label)+' · '+esc(e.title)+'</strong><div class="dn-result-line">'+esc(e.choice)+(e.automatic?'':' · '+esc(rollText(e))+' · '+(e.success?'Success':'Setback'))+'</div><div class="dn-result-line">'+esc(effectText(e.applied))+'</div></div>';
  }
  function eventPanel(g){
    const e=g.event;
    let content=recentResult(g);
    if(g.surge)content+='<p class="dn-gain small"><b>Surge active:</b> Every subcaption gets its own extra +0.01–0.08 roll this week.</p>';
    if(g.plateau)content+='<h2>Plateau into surge</h2><p class="dn-idle">Your scores stay exactly the same this week. Starting next week, each Content and Achievement subcaption gets its own randomly weighted +0.01–0.08 boost on top of normal improvement, through Finals.</p>';
    else if(!e)content+='<h2>No decision this week</h2><p class="dn-idle">Your corps will continue its normal rehearsal plan while the other directors make their decisions.</p>';
    else if(e.resolution){
      const r=e.resolution;
      content+='<div class="kicker dn-event-type">'+esc(e.category)+'</div><h2 class="dn-event-title">'+esc(e.title)+'</h2><p class="dn-event-story">'+esc(e.description)+'</p><div class="dn-result '+(r.success?'':'failed')+'"><strong>'+esc(r.choice)+'</strong><div class="dn-result-line">'+esc(rollText(r))+' · '+(r.success?'Success':'Setback')+'</div><div class="dn-result-line">Decision locked. Your score will update when the week closes.</div></div>';
    }else{
      content+='<div class="kicker dn-event-type">'+esc(e.category)+'</div><h2 class="dn-event-title">'+esc(e.title)+'</h2><p class="dn-event-story">'+esc(e.description)+'</p><div class="dn-options">'+e.choices.map((c,i)=>'<button type="button" class="btn ghost dn-choice" data-action="choose" data-choice="'+i+'"'+busyAttr()+'><span><span class="dn-choice-title">'+esc(c.label)+'</span><span class="dn-choice-desc">'+esc(c.description)+'</span><span class="dn-effects"><span class="dn-gain">Success: '+esc(choiceEffectText(c,c.success))+'</span><span class="dn-loss">Setback: '+esc(choiceEffectText(c,c.failure))+'</span></span></span><span class="dn-choice-dc">'+choiceOdds(c)+'</span></button>').join('')+'</div><p class="dn-note">Choose once. A server-side roll determines the outcome; modifiers apply when the week closes.</p>';
    }
    return '<section class="panel dn-panel">'+content+'</section>';
  }
  function scoreHistory(g){return g.history.find(h=>h.week===viewWeek)||g.history.at(-1);}
  function standings(g){
    const h=scoreHistory(g);
    if(!h)return '';
    const previous=g.history.find(x=>x.week===h.week-1);
    const val=(r,k)=>detail?(r.captions[k]?.total||0):r[k];
    const cols=detail?captions:['ge','visual','music'];
    const l={ge:'GE / 40',visual:'Visual / 30',music:'Music / 30'};
    const bounds=Object.fromEntries(cols.map(c=>[c,{hi:Math.max(...h.rows.map(r=>val(r,c))),lo:Math.min(...h.rows.map(r=>val(r,c)))}]));
    const body=h.rows.map(r=>{
      const prior=previous?.rows.find(x=>x.id===r.id),move=prior?prior.place-r.place:0;
      const cells=cols.map(c=>{
        let value=val(r,c),cls='';
        if(bounds[c].hi!==bounds[c].lo)cls=value===bounds[c].hi?'dn-max':value===bounds[c].lo?'dn-min':'';
        return detail?'<td class="dn-detail-value '+cls+'">'+n2(value)+'<span class="dn-subcell">'+n2(r.captions[c].content)+' / '+n2(r.captions[c].achievement)+'</span></td>':'<td class="'+cls+'">'+n3(value)+'</td>';
      }).join('');
      return '<tr class="'+(r.id===g.you?'dn-you':'')+'"><td class="dn-rank">'+r.place+'</td><td><span class="dn-corps">'+esc(r.corps)+'</span><span class="dn-subcell">'+esc(r.show)+' · '+esc(r.username)+'</span></td>'+cells+'<td>'+n3(r.percussion)+'</td><td>'+n3(r.penalty)+'</td><td class="dn-total">'+n3(r.total)+'</td><td class="'+tone(move)+'">'+upDown(move)+'</td></tr>';
    }).join('');
    return '<section class="panel dn-panel" id="dnStandings"><div class="dn-score-header"><h2>'+esc(h.label)+' scores</h2><div class="dn-tabs"><div class="field"><select id="dnWeekSelect" class="dn-week-select" aria-label="Score week"><option value="latest" '+(viewWeek===null?'selected':'')+'>Latest results</option>'+g.history.slice().reverse().map(x=>'<option value="'+x.week+'" '+(viewWeek===x.week?'selected':'')+'>'+esc(x.label)+'</option>').join('')+'</select></div><button class="btn ghost dn-btn dn-secondary" data-action="summary-table" aria-pressed="'+(!detail)+'" type="button">Summary</button><button class="btn ghost dn-btn dn-secondary" data-action="caption-table" aria-pressed="'+detail+'" type="button">Captions</button></div></div><div class="dn-table-wrap"><table class="dn-table"><thead><tr><th>Place</th><th>Corps / show</th>'+cols.map(c=>'<th class="'+(detail?'dn-detail-head':'')+'">'+esc(l[c]||c)+(detail?'<span class="dn-subcell">Total · C / A</span>':'')+'</th>').join('')+'<th>Perc. avg</th><th>Penalty</th><th>Total / 100</th><th>Move</th></tr></thead><tbody>'+body+'</tbody></table></div><p class="dn-note">'+(detail?'Each caption: Content / 10 and Achievement / 10. Percussion average combines both percussion judges.':'Green: highest caption; red: lowest. Movement compares placement with the previous completed week.')+'</p></section>';
  }
  function logs(g){
    const h=scoreHistory(g);
    if(!h)return '';
    const events=h.events.map(e=>'<article class="dn-log-entry"><div class="dn-log-title">'+esc(e.corps)+' · '+esc(e.title)+'</div><div class="dn-log-info">'+esc(e.choice)+(e.automatic?'':' · <span class="'+(e.success?'dn-gain':'dn-loss')+'">'+esc(rollText(e))+' · '+(e.success?'Success':'Setback')+'</span>')+(e.assisted?' · Host assisted':'')+'</div><div class="dn-log-info">'+esc(effectText(e.applied))+'</div></article>');
    const surges=(h.surges||[]).map(s=>'<article class="dn-log-entry"><div class="dn-log-title">'+esc(s.corps)+' · Surge bonus</div><div class="dn-log-info">'+Object.entries(s.boosts).map(([k,v])=>esc(k)+' <span class="dn-gain">'+delta(v.rolled,2)+'</span>'+(v.applied!==v.rolled?' (applied '+delta(v.applied,2)+')':'')).join(' · ')+'</div></article>');
    return '<section class="panel dn-panel"><h2>'+esc(h.label)+' event log</h2><div class="dn-events-list">'+([...events,...surges].join('')||'<p class="dn-muted">No events this week.</p>')+'</div></section>';
  }
  function judges(g){
    const h=scoreHistory(g);
    if(!h)return '';
    return '<section class="panel dn-panel"><h2>'+esc(h.label)+' judging panel</h2><div class="dn-judge-list">'+Object.entries(h.judges).map(([c,j])=>'<span>'+esc(c)+'</span><span>'+esc(j)+'</span>').join('')+'</div></section>';
  }
  function activeContent(g){return '<div class="dn-grid"><div class="dn-stack">'+eventPanel(g)+'</div>'+roster(g)+'<div class="dn-full">'+standings(g)+'</div><div class="dn-stack">'+logs(g)+'</div>'+judges(g)+'</div>';}
  function awardValue(a,i){
    if(a.value===null)return '—';
    if([2,3,5,6].includes(i))return (i===3||i===6?'−':'+')+a.value+' place'+(a.value===1?'':'s');
    if(i===7)return a.value+' win'+(a.value===1?'':'s');
    return delta(a.value,3);
  }
  function awards(g){
    return '<section class="panel dn-panel dn-awards"><h2>Season awards</h2><div class="dn-table-wrap"><table class="dn-table"><thead><tr><th>Award</th><th>Director / corps</th><th>Result</th></tr></thead><tbody>'+g.recap.awards.map((a,i)=>{
      const winners=a.winners.length?a.winners.map(w=>'<div class="dn-award-winner">'+esc(w.corps)+'</div><div class="dn-award-meta">'+esc(w.username)+(w.caption?' · '+esc(w.caption):i===4?' · Week '+w.bestWeek.week:i===5?' · Week '+w.biggestJump.week:i===6?' · Week '+w.biggestFall.week:'')+'</div>').join(''):'<span class="muted small">—</span>';
      return '<tr><td><b>'+esc(a.label)+'</b></td><td>'+winners+'</td><td class="dn-award-number '+(a.value===null?'muted':i===3||i===6?'dn-loss':'dn-gain')+'">'+esc(awardValue(a,i))+'</td></tr>';
    }).join('')+'</tbody></table></div></section>';
  }
  function recapTable(g){
    return '<section class="panel dn-panel"><h2>Director season stats</h2><div class="dn-table-wrap" style="margin-top:14px"><table class="dn-table"><thead><tr><th>Final place</th><th>Corps</th><th>Opening</th><th>Final</th><th>Improvement</th><th>Average</th><th>Place change</th><th>Best caption gain</th><th>Events won</th></tr></thead><tbody>'+g.recap.playerStats.map(p=>'<tr class="'+(p.id===g.you?'dn-you':'')+'"><td>'+p.finalPlace+'</td><td><strong>'+esc(p.corps)+'</strong><span class="dn-subcell">'+esc(p.username)+'</span></td><td>'+n3(p.opening)+'</td><td class="dn-total">'+n3(p.final)+'</td><td class="'+tone(p.overallGain)+'">'+delta(p.overallGain)+'</td><td>'+n3(p.average)+'</td><td class="'+tone(p.placementGain)+'">'+upDown(p.placementGain)+'</td><td>'+esc(p.bestCaption.caption)+' '+delta(p.bestCaption.gain)+'</td><td>'+p.successes+' / '+p.events+'</td></tr>').join('')+'</tbody></table></div></section>';
  }
  function ordinal(n){
    return n+([11,12,13].includes(n%100)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th'));
  }
  function winnerNames(winners){
    const names=winners.map(w=>esc(w.corps));
    if(names.length<=1)return names[0]||'—';
    if(names.length===2)return names.join(' and ');
    return names.slice(0,-1).join(', ')+', and '+names.at(-1);
  }
  function ceremonyContent(g){
    const c=g.ceremony,isHost=g.hostId===g.you;
    const placementButton=c.nextPlace!==null?'<button class="btn primary dn-btn dn-primary" type="button" data-action="reveal-place"'+busyAttr()+'>Reveal '+ordinal(c.nextPlace)+'</button>':
      '<button class="btn primary dn-btn dn-primary" type="button" data-action="reveal-recap"'+busyAttr()+'>Show full recap</button>';
    const rows=[...c.placements].reverse().map(r=>'<tr class="'+(r.id===g.you?'dn-you':'')+'"><td class="dn-rank">'+r.place+'</td><td><span class="dn-corps">'+esc(r.corps)+'</span><span class="dn-subcell">'+esc(r.show)+' · '+esc(r.username)+'</span></td><td class="dn-total">'+n3(r.total)+'</td></tr>').join('');
    const winners=c.captions.map(a=>{
      const tied=a.rows.filter(r=>r.place===1);
      return '<div class="dn-caption-winner"><b>'+esc(a.caption)+':</b> '+(tied.length>1?'<b>(TIE)</b> ':'')+winnerNames(tied)+'</div>';
    }).join('');
    return '<div class="dn-grid dn-ceremony-grid"><section class="panel dn-panel dn-ceremony-placements"><div class="dn-section-heading"><h2>Final placements</h2><span class="dn-muted">'+c.placements.length+' / '+c.totalPlayers+' revealed</span></div>'+
      (isHost?'<div class="actions">'+placementButton+'</div>':'<p class="dn-muted">'+(c.nextPlace!==null?'Waiting for the host to reveal '+ordinal(c.nextPlace)+' place.':'Waiting for the host to open the full recap.')+'</p>')+
      '<div class="dn-table-wrap"><table class="dn-table"><thead><tr><th>Place</th><th>Corps / show</th><th>Score / 100</th></tr></thead><tbody>'+(rows||'<tr><td colspan="3" class="dn-muted">No placements revealed yet.</td></tr>')+'</tbody></table></div></section>'+
      '<aside class="panel dn-panel dn-ceremony-captions"><div class="dn-section-heading"><h2>Caption winners</h2><span class="dn-muted">'+c.captions.length+' / '+(c.captions.length+c.availableCaptions.length)+' revealed</span></div>'+
      '<div class="dn-caption-winners" aria-live="polite">'+(winners||'<p class="dn-muted">No caption winners revealed yet.</p>')+'</div>'+
      (isHost&&c.availableCaptions.length?'<div class="actions dn-caption-reveal-controls">'+c.availableCaptions.map(cap=>'<button class="btn ghost dn-btn dn-secondary" type="button" data-action="reveal-caption" data-caption="'+attr(cap)+'"'+busyAttr()+'>Reveal '+esc(cap)+'</button>').join('')+'</div>':'')+'</aside></div>';
  }
  function finishedContent(g){
    return '<section class="panel dn-panel dn-champion"><h2>'+(g.recap.champions.length>1?'Co-champions':'DNDCI champion')+'</h2>'+g.recap.champions.map(p=>'<div class="dn-champion-row"><div><strong>'+esc(p.corps)+'</strong><div class="muted small">'+esc(p.username)+' · '+esc(p.show)+'</div></div><div class="dn-champion-score">'+n3(p.total)+'</div></div>').join('')+'</section><div class="dn-stack">'+awards(g)+'<section class="panel dn-panel"><h2>Season score progression</h2><canvas id="dnSeasonChart" class="dn-season-chart" role="img" aria-label="Chart of every corps’ weekly scores, with exact values in the week selector and recap tables"></canvas><div class="dn-chart-legend">'+g.players.map((p,i)=>'<span><b style="background:'+colors[i%colors.length]+'"></b>'+esc(p.corps)+'</span>').join('')+'</div></section>'+recapTable(g)+standings(g)+'<div class="dn-grid">'+logs(g)+judges(g)+'</div></div>';
  }
  function drawChart(){
    const canvas=$('dnSeasonChart');if(!canvas||!state)return;
    const width=canvas.clientWidth,height=canvas.clientHeight;if(!width||!height)return;
    const dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=width*dpr;canvas.height=height*dpr;
    const c=canvas.getContext('2d');if(!c)return;c.scale(dpr,dpr);
    const pad={left:42,right:16,top:15,bottom:30},w=width-pad.left-pad.right,h=height-pad.top-pad.bottom;
    if(w<=0||h<=0)return;
    const min=Math.max(0,Math.floor(Math.min(...state.history.flatMap(h=>h.rows.map(r=>r.total)))/5)*5);
    const max=100;
    const xp=i=>pad.left+i*w/Math.max(1,state.history.length-1),yp=n=>pad.top+(max-n)*h/(max-min||1);
    c.font='11px Arial';c.fillStyle='#a3adbb';c.strokeStyle='#292929';c.textAlign='right';c.textBaseline='middle';
    for(let value=min;value<=100;value+=5){const y=yp(value);c.beginPath();c.moveTo(pad.left,y);c.lineTo(width-pad.right,y);c.stroke();c.fillText(value,pad.left-7,y);}
    c.textAlign='center';c.textBaseline='top';
    state.history.forEach((week,i)=>{if(width>580||i%2===0||i===state.history.length-1)c.fillText(i===0?'Open':i===state.history.length-1?'Final':String(week.week),xp(i),height-pad.bottom+10);});
    state.players.forEach((player,index)=>{c.strokeStyle=colors[index%colors.length];c.lineWidth=player.id===state.you?3:1.65;c.beginPath();state.history.forEach((week,i)=>{const row=week.rows.find(r=>r.id===player.id);if(!row)return;const x=xp(i),y=yp(row.total);if(i===0)c.moveTo(x,y);else c.lineTo(x,y);});c.stroke();});
  }
  function updateAssist(){
    if(!state||state.status!=='active')return;
    const seconds=Math.max(0,Math.ceil((state.weekStartedAt+state.assistAfterMs-Date.now())/1000));
    room.querySelectorAll('[data-action="assist"]').forEach(b=>{b.disabled=busy||seconds>0;b.textContent=seconds>0?'Available in '+seconds+'s':'Resolve safely';});
  }
  function renderRoom(){
    if(!state)return;
    // Preserve a setup draft and the score scroller during live snapshots.
    const oldForm=$('dnEditForm'),draft=oldForm?Object.fromEntries(new FormData(oldForm)):null;
    const oldActive=oldForm?.contains(document.activeElement)?document.activeElement:null;
    const fieldName=oldActive?.name,selection=oldActive&&oldActive.tagName==='INPUT'?[oldActive.selectionStart,oldActive.selectionEnd]:null;
    const oldScroll=room.querySelector('.dn-table-wrap')?.scrollLeft||0;
    if(chartObserver){chartObserver.disconnect();chartObserver=null;}
    room.innerHTML=header(state)+(state.status==='lobby'?lobbyContent(state,draft):state.status==='finished'?finishedContent(state):state.status==='revealing'?ceremonyContent(state):activeContent(state));
    const scroll=room.querySelector('.dn-table-wrap');if(scroll)scroll.scrollLeft=oldScroll;
    const field=fieldName&&$('dnEditForm')?.elements.namedItem(fieldName);
    if(field){field.focus({preventScroll:true});if(selection&&field.setSelectionRange)field.setSelectionRange(...selection);}
    updateAssist();
    if(state.status==='finished'){
      requestAnimationFrame(drawChart);
      if(typeof ResizeObserver!=='undefined'&&$('dnSeasonChart')){
        chartObserver=new ResizeObserver(drawChart);chartObserver.observe($('dnSeasonChart'));
      }
    }
  }
  async function action(path,payload,leave=false){
    if(busy||!state)return;
    const code=state.code;busy=true;say('');renderRoom();
    try{
      const result=await api(routeCode(code)+'/'+path,payload);
      if(state?.code!==code)return;
      if(leave){returnHub();if(path==='close')say('Lobby closed.');return;}
      if(path==='setup')editing=false;
      applyState(result);
    }catch(error){
      if(state?.code===code){
        if(error.status===410){returnHub();say(error.message,true);return;}
        say(error.message,true);
        if(error.status===409){
          try{applyState(await api(routeCode(code)+'/state'));}catch(e){/* keep original error */}
        }
      }
    }finally{busy=false;if(state?.code===code)renderRoom();}
  }
  async function copyText(text,label){
    try{await navigator.clipboard.writeText(text);say(label+' copied.');}
    catch(error){say(label+': '+text);}
  }
  $('dnSetupForm').addEventListener('submit',async event=>{
    event.preventDefault();if(hubBusy)return;
    const button=event.submitter,join=button?.id==='dnJoin';
    const form=Object.fromEntries(new FormData(event.currentTarget));
    if(join){form.code=String(form.code||'').trim().toUpperCase();if(!/^[A-HJ-NP-Z2-9]{6}$/.test(form.code)){say('Enter the six-character lobby code.',true);return;}}
    hubBusy=true;$('dnCreate').disabled=true;$('dnJoin').disabled=true;say('');
    try{openRoom(await api(join?'/join':'/create',form));}
    catch(error){say(error.message,true);}
    finally{hubBusy=false;$('dnCreate').disabled=false;$('dnJoin').disabled=false;}
  });
  $('dnRooms').addEventListener('click',event=>{
    const b=event.target.closest('[data-open-room]');if(b)resume(b.dataset.openRoom);
  });
  $('dnRefreshRooms').addEventListener('click',loadRooms);
  $('dnBack').addEventListener('click',returnHub);
  room.addEventListener('submit',event=>{
    if(event.target.id!=='dnEditForm')return;
    event.preventDefault();action('setup',Object.fromEntries(new FormData(event.target)));
  });
  room.addEventListener('change',event=>{
    if(event.target.id==='dnWeekSelect'){viewWeek=event.target.value==='latest'?null:Number(event.target.value);renderRoom();}
  });
  room.addEventListener('click',event=>{
    const button=event.target.closest('[data-action]');if(!button||button.disabled||!state)return;
    const a=button.dataset.action;
    if(a==='copy-code')copyText(state.code,'Lobby code');
    if(a==='copy-link'){
      const url=new URL('/dndci',location.origin);url.searchParams.set('join',state.code);copyText(url.href,'Invite link');
    }
    if(a==='start')action('start',{});
    if(a==='reveal-place'&&state.ceremony&&state.ceremony.nextPlace!==null)action('reveal',{kind:'placement',place:state.ceremony.nextPlace});
    if(a==='reveal-caption')action('reveal',{kind:'caption',caption:button.dataset.caption});
    if(a==='reveal-recap')action('reveal',{kind:'recap'});
    if(a==='close'){
      const message=['finished','revealing'].includes(state.status)?'Close this lobby for everyone? Results stay saved, but the lobby will no longer appear in My lobbies.':state.status==='active'?'End this season early for everyone, without playing Finals? It cannot be resumed.':'Close this waiting lobby for everyone?';
      if(window.confirm(message))action('close',{},true);
    }
    if(a==='leave'&&window.confirm('Leave this waiting lobby? You can rejoin while it is open.'))action('leave',{},true);
    if(a==='toggle-edit'){editing=!editing;renderRoom();}
    if(a==='summary-table'){detail=false;renderRoom();}
    if(a==='caption-table'){detail=true;renderRoom();}
    if(a==='choose'&&state.event&&!state.event.resolution)action('choice',{week:state.week,scenarioId:state.event.id,choiceIndex:Number(button.dataset.choice)});
    if(a==='assist'&&window.confirm('Resolve this absent director’s event using their safest option?'))action('assist',{week:state.week,playerId:Number(button.dataset.player)});
  });
  setInterval(updateAssist,1000);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&state&&(!source||source.readyState!==EventSource.OPEN))startPoll(state.code);
  });
  loadRooms();
  if(app.dataset.initialCode){$('dnJoinCode').value=app.dataset.initialCode;resume(app.dataset.initialCode,true);}
})();
