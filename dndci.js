'use strict';

const crypto = require('node:crypto');
const game = require('./dndci_engine');
const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HUB = '/dndci';
const API = '/dndci/api';
const MAX_ACTIVE_ROOMS = 8;
const MAX_STREAMS_PER_USER = 4;

function init(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pb_dndci_lobbies (
      code TEXT PRIMARY KEY,
      host_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      version INTEGER NOT NULL,
      state_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pb_dndci_members (
      code TEXT NOT NULL REFERENCES pb_dndci_lobbies(code) ON DELETE CASCADE,
      user_id INTEGER NOT NULL,
      PRIMARY KEY(code,user_id)
    );
    CREATE INDEX IF NOT EXISTS pb_dndci_members_user ON pb_dndci_members(user_id);
  `);
}
function newCode() {
  return Array.from({length:6},()=>ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
}
function normalizeCode(raw) {
  const code=String(raw||'').trim().toUpperCase();
  if(!CODE_RE.test(code)) throw new game.GameError('Enter a valid six-character lobby code.');
  return code;
}
function readRoom(db,code){
  const row=db.prepare('SELECT state_json FROM pb_dndci_lobbies WHERE code=?').get(code);
  if(!row)throw new game.GameError('Lobby not found. Check the code.',404);
  return JSON.parse(row.state_json);
}
function syncMembers(db,g) {
  db.prepare('DELETE FROM pb_dndci_members WHERE code=?').run(g.code);
  const insert=db.prepare('INSERT INTO pb_dndci_members(code,user_id) VALUES (?,?)');
  for(const p of g.players)insert.run(g.code,p.id);
}
function createRoom(db,user,data) {
  return db.transaction(()=>{
    const count=db.prepare(`SELECT COUNT(*) AS n FROM pb_dndci_members m JOIN pb_dndci_lobbies l USING(code)
      WHERE m.user_id=? AND l.status IN ('lobby','active','revealing')`).get(user.id).n;
    if(count>=MAX_ACTIVE_ROOMS)throw new game.GameError('You have too many open seasons. Finish one or leave a waiting lobby.',409);
    let code;
    for(let i=0;i<20;i++){
      code=newCode();
      if(!db.prepare('SELECT 1 FROM pb_dndci_lobbies WHERE code=?').get(code))break;
      code=null;
    }
    if(!code)throw new game.GameError('Could not create a code. Try again.',503);
    const g=game.makeLobby(code,user,data);
    db.prepare(`INSERT INTO pb_dndci_lobbies(code,host_id,status,version,state_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(code,g.hostId,g.status,g.version,JSON.stringify(g),g.createdAt,g.updatedAt);
    syncMembers(db,g);return g;
  }).immediate();
}
function mutateRoom(db,code,fn) {
  return db.transaction(()=>{
    const g=readRoom(db,code);
    const oldMembers=g.players.map(p=>p.id).join(',');
    const changed=fn(g,db);
    if(changed!==false) {
      g.version++;g.updatedAt=Date.now();
      db.prepare(`UPDATE pb_dndci_lobbies SET host_id=?,status=?,version=?,state_json=?,updated_at=? WHERE code=?`)
        .run(g.hostId,g.status,g.version,JSON.stringify(g),g.updatedAt,g.code);
      if(oldMembers!==g.players.map(p=>p.id).join(','))syncMembers(db,g);
    }
    return g;
  }).immediate();
}
function listRooms(db,uid) {
  return db.prepare(`SELECT l.state_json FROM pb_dndci_members m JOIN pb_dndci_lobbies l USING(code)
    WHERE m.user_id=? AND l.status!='closed' ORDER BY l.updated_at DESC LIMIT 60`).all(uid).map(row=>{
    const g=JSON.parse(row.state_json),host=g.players.find(p=>p.id===g.hostId);
    const you=g.players.find(p=>p.id===uid);
    return {code:g.code,status:g.status,week:g.week,seasonWeeks:g.seasonWeeks,playerCount:g.players.length,
      host:host?.username||'Director',corps:you?.corps||'',updatedAt:g.updatedAt};
  });
}
function activeCount(db,uid) {
  return db.prepare(`SELECT COUNT(*) AS n FROM pb_dndci_members m JOIN pb_dndci_lobbies l USING(code)
    WHERE m.user_id=? AND l.status IN ('lobby','active','revealing')`).get(uid).n;
}
function user(req,res) {
  const id=Number(req.session?.uid);
  const me=res.locals?.me;
  if(!Number.isSafeInteger(id)||id<1||!me||Number(me.id)!==id)
    throw new game.GameError('Sign in to play DNDCI.',401);
  return {id,username:String(me.username||'Director')};
}
function token(req) {
  if(!req.session.dndciCsrf)req.session.dndciCsrf=crypto.randomBytes(32).toString('hex');
  return req.session.dndciCsrf;
}
function csrf(req){
  const expected=String(req.session?.dndciCsrf||''),actual=String(req.get('X-DNDCI-CSRF')||'');
  if(!/^[a-f0-9]{64}$/.test(expected)||!/^[a-f0-9]{64}$/.test(actual)||
    !crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(actual))) {
    throw new game.GameError('Session token expired. Reload DNDCI and try again.',403);
  }
  if(!req.is('application/json')) throw new game.GameError('Use a JSON request.',415);
}

function addNavigation(app) {
  // Pressboxd uses repeated nav markup across EJS templates. Limit the change to
  // existing site navs, rather than replacing templates and losing later edits.
  app.use((req,res,next)=>{
    const send=res.send.bind(res);
    res.send=function(body){
      if(typeof body==='string'&&/^\s*(?:<!doctype html[^>]*>\s*)?<html[\s>]/i.test(body)){
        body=body.replace(/<nav\b[^>]*\bclass=["'][^"']*\bnav\b[^"']*["'][^>]*>[\s\S]*?<\/nav>/gi,nav=>{
          if(/href=["']\/dndci(?:[?"']|\/)/i.test(nav))return nav;
          if(!/href=["']\/(?:shows|top)["']/i.test(nav))return nav;
          return nav.replace(/<\/nav>$/i,'<a href="/dndci">DNDCI</a></nav>');
        });
        // The Capacitor header hides the normal site nav; offer an entry point
        // on Shows without altering or squeezing the existing five bottom tabs.
        if(req.path==='/shows'&&!body.includes('dndci-native-entry')){
          body=body.replace(/<\/head>/i,
            '<style>.dndci-native-entry{display:none}.native-capacitor .dndci-native-entry{display:block;margin:10px 0 18px;text-align:center}</style></head>');
          body=body.replace(/<main\b[^>]*>/i,m=>m+'<a class="btn dndci-native-entry" href="/dndci">DNDCI · Play a season</a>');
        }
      }
      return send(body);
    };
    next();
  });
}

function mount(app,getConn) {
  addNavigation(app);
  // getConn() is Pressboxd's existing better-sqlite3 database connection.
  // Initialize lazily, because the persistent volume may not yet be available
  // until startup completes. Each connection is released synchronously.
  let initialized=false;
  function withDb(fn){
    const db=getConn();
    try{ if(!initialized){init(db);initialized=true;}return fn(db); }
    finally{db.close();}
  }

  // Each open game sends per-account snapshots. The database, not this map,
  // is authoritative; the interval also detects changes from another process
  // if the deployment shares a single SQLite database.
  const streams=new Map();
  let pulse=null;
  function stopPulse(){if(pulse&&streams.size===0){clearInterval(pulse);pulse=null;}}
  function remove(code,entry){
    const set=streams.get(code);
    if(set){set.delete(entry);if(!set.size)streams.delete(code);}
    stopPulse();
  }
  function closeStream(code,entry){
    remove(code,entry);if(!entry.res.writableEnded)entry.res.end();
  }
  function write(code,entry,g){
    if(entry.res.writableEnded||entry.res.destroyed){remove(code,entry);return;}
    if(g.status==='closed'){
      entry.res.write('event: closed\ndata: '+JSON.stringify({message:'Lobby closed.'})+'\n\n');
      closeStream(code,entry);return;
    }
    if(entry.version===g.version)return;
    if(!g.players.some(p=>p.id===entry.uid)){
      entry.res.write('event: revoked\ndata: {}\n\n');closeStream(code,entry);return;
    }
    const data=JSON.stringify(game.publicSnapshot(g,entry.uid));
    const ok=entry.res.write('id: '+g.version+'\nevent: state\ndata: '+data+'\n\n');
    // An indefinitely stalled client should reconnect instead of accumulating
    // full snapshots in memory.
    if(!ok&&entry.res.writableLength>512_000){closeStream(code,entry);return;}
    entry.version=g.version;
  }
  function publish(g){
    const set=streams.get(g.code);
    if(!set)return;
    for(const entry of [...set]) {
      try{write(g.code,entry,g);}catch(e){closeStream(g.code,entry);}
    }
  }
  function ensurePulse(){
    if(pulse)return;
    pulse=setInterval(()=>{
      for(const [code,set] of [...streams]){
        try{
          const g=withDb(db=>readRoom(db,code));
          publish(g);
          for(const entry of [...set]) {
            if(entry.res.writableEnded||entry.res.destroyed){remove(code,entry);continue;}
            if(Date.now()-entry.opened>45*60_000){closeStream(code,entry);continue;}
            // A comment heartbeat keeps intermediary proxies from idling out.
            if(Date.now()-entry.lastHeartbeat>=15_000){
              entry.res.write(': heartbeat\n\n');entry.lastHeartbeat=Date.now();
              // An authenticated stream must stop shortly after logout/session removal.
              if(entry.sessionStore?.get && entry.sessionId){
                entry.sessionStore.get(entry.sessionId,(err,session)=>{
                  if(err||!session||Number(session.uid)!==entry.uid)closeStream(code,entry);
                });
              }
            }
          }
        }catch(e){
          console.error('[DNDCI stream]',e.message);
          for(const entry of [...set])closeStream(code,entry);
        }
      }
    },5000);
    pulse.unref?.();
  }
  function json(handler,post=false){
    return (req,res)=>{
      res.set('Cache-Control','private, no-store');
      try{
        const u=user(req,res);if(post)csrf(req);
        if(post&&Number(req.get('content-length')||0)>8192)throw new game.GameError('Request is too large.',413);
        return handler(req,res,u);
      }catch(e){
        if(e instanceof game.GameError)return res.status(e.status).json({error:e.message});
        console.error('[DNDCI]',e);
        if(!res.headersSent)res.status(500).json({error:'DNDCI had a server error. Please try again.'});
        else if(!res.writableEnded)res.end();
      }
    };
  }
  app.get(HUB,(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    let u;
    try{u=user(req,res);}catch(e){return res.redirect('/login?next='+encodeURIComponent(req.originalUrl));}
    try{
      const initialCode=String(req.query.room||req.query.join||'').trim().toUpperCase();
      res.render('dndci',{me:res.locals.me,accent_color:res.locals.accent_color||'#3252b3',
        csrf:token(req),initialCode:CODE_RE.test(initialCode)?initialCode:'',captions:game.CAPTIONS,
        maxPlayers:game.MAX_PLAYERS,weeks:game.WEEKS,username:u.username});
    }catch(e){next(e);}
  });
  app.get(API+'/rooms',json((req,res,u)=>res.json({rooms:withDb(db=>listRooms(db,u.id))})));
  app.post(API+'/create',json((req,res,u)=>{
    const g=withDb(db=>createRoom(db,u,req.body));
    res.status(201).json(game.publicSnapshot(g,u.id));publish(g);
  },true));
  app.post(API+'/join',json((req,res,u)=>{
    const code=normalizeCode(req.body?.code);
    const g=withDb(db=>mutateRoom(db,code,(g,db)=>{
      const already=g.players.some(p=>p.id===u.id);
      if(!already&&activeCount(db,u.id)>=MAX_ACTIVE_ROOMS)throw new game.GameError('You have too many open seasons.',409);
      return game.joinLobby(g,u,req.body);
    }));
    res.json(game.publicSnapshot(g,u.id));publish(g);
  },true));
  app.get(API+'/:code/state',json((req,res,u)=>{
    const g=withDb(db=>readRoom(db,normalizeCode(req.params.code)));
    res.json(game.publicSnapshot(g,u.id));
  }));
  app.get(API+'/:code/events',json((req,res,u)=>{
    const code=normalizeCode(req.params.code);
    const g=withDb(db=>readRoom(db,code));
    game.member(g,u.id);
    let count=0;
    for(const set of streams.values())for(const e of set)if(e.uid===u.id)count++;
    if(count>=MAX_STREAMS_PER_USER)throw new game.GameError('Too many open game tabs.',429);
    const open=err=>{
      if(err){console.error('[DNDCI session]',err);return res.status(500).json({error:'Could not open the live session.'});}
      if(res.destroyed||res.writableEnded)return;
      try{
        // Re-read after the async session save so there is no stale gap before subscription.
        const latest=withDb(db=>readRoom(db,code));
        game.member(latest,u.id);
        res.set({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'private, no-cache, no-store, no-transform',
          'X-Accel-Buffering':'no','Connection':'keep-alive'});
        res.flushHeaders();
        res.write('retry: 2500\n\n');
        const entry={uid:u.id,res,version:0,opened:Date.now(),lastHeartbeat:Date.now(),
          sessionId:req.sessionID,sessionStore:req.sessionStore};
        if(!streams.has(code))streams.set(code,new Set());
        streams.get(code).add(entry);
        res.on('close',()=>remove(code,entry));
        write(code,entry,latest);ensurePulse();
      }catch(e){
        if(res.headersSent){res.end();return;}
        if(e instanceof game.GameError)return res.status(e.status).json({error:e.message});
        console.error('[DNDCI stream]',e);
        res.status(500).json({error:'Unable to reconnect to this lobby.'});
      }
    };
    // Save upstream session updates now, rather than holding stale state until
    // the long-lived HTTP response closes.
    if(typeof req.session.save==='function')req.session.save(open);else open();

  }));
  function action(path,fn,returnOk=false){
    app.post(API+'/:code/'+path,json((req,res,u)=>{
      const code=normalizeCode(req.params.code);
      const g=withDb(db=>mutateRoom(db,code,g=>fn(g,u,req.body||{})));
      res.json(returnOk?{ok:true}:game.publicSnapshot(g,u.id));publish(g);
    },true));
  }
  action('setup',(g,u,b)=>game.editPlayer(g,u,b));
  action('leave',(g,u)=>game.leaveLobby(g,u.id),true);
  action('close',(g,u)=>game.closeLobby(g,u.id),true);
  action('start',(g,u)=>game.startSeason(g,u.id));
  action('choice',(g,u,b)=>game.resolveEvent(g,u.id,b));
  action('reveal',(g,u,b)=>game.reveal(g,u.id,b));
  action('assist',(g,u,b)=>{
    const id=Number(b.playerId);
    return game.resolveEvent(g,id,{week:b.week,scenarioId:g.pending[id]?.scenarioId},game.rng,Date.now(),u.id);
  });
}

module.exports={mount,init,createRoom,readRoom,mutateRoom,listRooms,normalizeCode};
