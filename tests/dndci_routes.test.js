'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const R=require('../dndci');
const E=require('../dndci_engine');

// Use the project's better-sqlite3 when installed; node:sqlite is a local-test
// fallback with the same synchronous methods and immediate transaction semantics.
let Better;
try{Better=require('better-sqlite3');}catch(e){}
function connect(file){
  if(Better)return new Better(file);
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(file);
  db.transaction=fn=>({immediate:()=>{
    db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }});
  return db;
}
const user=id=>({id,username:'Director '+id});
const setup=id=>({corps:'Corps '+id,show:'Show '+id,buff:'GE 1'});
test('SQLite creates, joins, persists seasons and rolls back rejected mutations',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dndci-')),file=path.join(dir,'test.db');
  let db=connect(file);
  try{
    R.init(db);const room=R.createRoom(db,user(1),setup(1));
    assert.match(room.code,/^[A-HJ-NP-Z2-9]{6}$/);
    const joined=R.mutateRoom(db,room.code,g=>E.joinLobby(g,user(2),setup(2)));
    assert.equal(joined.version,2);assert.equal(R.listRooms(db,2).length,1);
    assert.throws(()=>R.mutateRoom(db,room.code,g=>{g.players=[];throw new Error('rollback');}),/rollback/);
    assert.equal(R.readRoom(db,room.code).players.length,2);
    R.mutateRoom(db,room.code,g=>E.startSeason(g,1,()=>.2,1000));db.close();db=connect(file);
    const resumed=R.readRoom(db,room.code);assert.equal(resumed.status,'active');assert.equal(resumed.players.length,2);
    const chosen=R.mutateRoom(db,room.code,g=>E.resolveEvent(g,1,{week:1,scenarioId:g.pending[1].scenarioId,choiceIndex:0},()=>.5,2000));
    assert.equal(chosen.week,1);
    assert.throws(()=>R.mutateRoom(db,room.code,g=>E.resolveEvent(g,1,{week:1,scenarioId:g.pending[1].scenarioId,choiceIndex:0},()=>.5,2000)),/no unresolved/i);
    const next=R.mutateRoom(db,room.code,g=>E.resolveEvent(g,2,{week:1,scenarioId:g.pending[2].scenarioId,choiceIndex:0},()=>.5,3000));
    assert.equal(next.week,2);assert.equal(next.history.length,2);assert.equal(R.readRoom(db,room.code).version,next.version);
  }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});

// Minimal HTTP adapter exercises the real mounted route functions and SSE
// over actual local HTTP. No production credentials or databases are used.
function harness(file){
  const stack=[];
  const app={use:fn=>stack.push({method:null,fn}),get:(p,fn)=>stack.push({method:'GET',p,fn}),post:(p,fn)=>stack.push({method:'POST',p,fn})};
  const csrf='a'.repeat(64),sessions={};
  const server=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost');req.path=u.pathname;req.originalUrl=req.url;req.query=Object.fromEntries(u.searchParams);
    req.get=n=>req.headers[n.toLowerCase()];
    req.is=t=>String(req.headers['content-type']||'').startsWith(t);
    const id=Number(req.headers['x-test-user']||0);
    req.session=id?(sessions[id]||=( {uid:id,dndciCsrf:csrf,save:fn=>fn(null)} )):{};
    req.sessionID=String(id);
    req.sessionStore={get:(i,cb)=>cb(null,sessions[i])};
    res.locals={me:id?user(id):null,accent_color:'#3252b3'};
    res.set=(k,v)=>{if(typeof k==='object'){for(const [name,value] of Object.entries(k))res.setHeader(name,value);}
      else res.setHeader(k,v);return res;};
    res.status=n=>{res.statusCode=n;return res;};
    res.json=b=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(b));return res;};
    res.send=b=>{res.end(b);return res;};
    res.redirect=url=>{res.statusCode=302;res.setHeader('location',url);res.end();};
    res.render=(name,locals)=>res.json({name,initialCode:locals.initialCode,csrf:locals.csrf});
    if(req.method==='POST'){
      let raw='';for await(const chunk of req)raw+=chunk;
      req.body=raw?JSON.parse(raw):{};
    }
    function next(){handle();}
    let index=0;
    function handle(){
      while(index<stack.length){
        const entry=stack[index++];
        if(!entry.method){entry.fn(req,res,next);return;}
        if(entry.method!==req.method)continue;
        const parts=entry.p.split('/'),actual=req.path.split('/');
        if(parts.length!==actual.length)continue;
        const params={};let ok=true;
        for(let i=0;i<parts.length;i++){
          if(parts[i].startsWith(':'))params[parts[i].slice(1)]=decodeURIComponent(actual[i]);
          else if(parts[i]!==actual[i]){ok=false;break;}
        }
        if(!ok)continue;req.params=params;entry.fn(req,res,next);return;
      }
      res.statusCode=404;res.end();
    }
    handle();
  });
  R.mount(app,()=>connect(file));
  app.get('/test-nav',(req,res)=>res.send('<html><head></head><body><nav class="nav row"><a href="/shows">Shows</a></nav></body></html>'));
  return {server,csrf};
}
async function readSse(response){
  assert.match(response.headers.get('content-type'),/text\/event-stream/);
  const reader=response.body.getReader();
  const decoder=new TextDecoder();let remaining='';
  return {async next(){
    while(true){
      const idx=remaining.indexOf('\n\n');
      if(idx!==-1){
        const chunk=remaining.slice(0,idx);remaining=remaining.slice(idx+2);
        const line=chunk.split('\n').find(s=>s.startsWith('data: '));
        if(line)return JSON.parse(line.slice(6));continue;
      }
      const value=await reader.read();if(value.done)throw new Error('Stream closed');
      remaining+=decoder.decode(value.value,{stream:true});
    }
  },close:()=>reader.cancel()};
}
test('HTTP lobby endpoints enforce authentication/CSRF; two directors receive the same live week and persist results',{timeout:20000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dndci-http-')),file=path.join(dir,'test.db');
  const {server,csrf}=harness(file);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const streams=[];
  const req=(id,pathname,body,token=csrf)=>{
    const headers={'x-test-user':String(id)};
    const options={headers,redirect:'manual'};
    if(body!==undefined){options.method='POST';headers['content-type']='application/json';headers['x-dndci-csrf']=token;options.body=JSON.stringify(body);}
    return fetch(origin+pathname,options);
  };
  const json=async(id,p,b,t)=>{const r=await req(id,p,b,t);assert(r.ok,'HTTP '+r.status);return r.json();};
  try{
    assert.equal((await req(0,'/dndci')).status,302);
    assert.equal((await req(0,'/dndci/api/rooms')).status,401);
    assert.equal((await req(1,'/dndci/api/create',setup(1),'wrong')).status,403);
    const page=await json(1,'/dndci?join=ABC234');
    assert.equal(page.name,'dndci');assert.equal(page.initialCode,'ABC234');
    const nav=await req(1,'/test-nav');assert.match(await nav.text(),/href="\/dndci"/);
    const one=await json(1,'/dndci/api/create',setup(1));
    const prefix='/dndci/api/'+one.code;
    assert.equal((await req(3,prefix+'/state')).status,403);
    const a=await readSse(await req(1,prefix+'/events'));streams.push(a);
    assert.equal((await a.next()).players.length,1);
    const two=await json(2,'/dndci/api/join',{...setup(2),code:one.code});
    assert.equal(two.players.length,2);assert.equal((await a.next()).players.length,2);
    const b=await readSse(await req(2,prefix+'/events'));streams.push(b);
    assert.equal((await b.next()).players.length,2);
    assert.equal((await req(2,prefix+'/start',{})).status,403);
    await json(1,prefix+'/start',{});
    let sa=await a.next(),sb=await b.next();
    assert.equal(sa.week,1);assert.equal(sa.version,sb.version);assert.deepEqual(sa.history,sb.history);
    let lastVersion=sa.version;
    let steps=0;
    while(sa.status==='active'){
      assert(++steps<=24);
      const who=sa.event&&!sa.event.resolution?sa:sb;
      assert(who.event&&!who.event.resolution);
      await json(who.you,prefix+'/choice',{week:who.week,scenarioId:who.event.id,choiceIndex:0});
      sa=await a.next();sb=await b.next();
      assert.equal(sa.version,sb.version);assert(sa.version>lastVersion);lastVersion=sa.version;
      assert.deepEqual(sa.history,sb.history);
    }
    assert.equal(sa.history.length,12);assert.equal(sa.status,'revealing');
    assert.equal(sa.recap,null);assert.deepEqual(sa.ceremony.placements,[]);
    assert.deepEqual(sa.ceremony,sb.ceremony);
    assert.equal((await json(2,'/dndci/api/rooms')).rooms[0].status,'revealing');
    assert.equal((await req(2,prefix+'/reveal',{kind:'placement',place:sa.ceremony.nextPlace})).status,403);
    assert.equal((await req(1,prefix+'/reveal',{kind:'recap'})).status,409);
    await json(1,prefix+'/reveal',{kind:'caption',caption:'Percussion'});
    sa=await a.next();sb=await b.next();
    assert.deepEqual(sa.ceremony,sb.ceremony);
    assert.equal(sa.ceremony.captions[0].caption,'Percussion');
    assert.equal(sa.ceremony.placements.length,0);
    while(sa.ceremony.nextPlace!==null){
      const place=sa.ceremony.nextPlace;
      await json(1,prefix+'/reveal',{kind:'placement',place});
      sa=await a.next();sb=await b.next();
      assert.deepEqual(sa.ceremony,sb.ceremony);
      assert.equal(sa.recap,null);
      assert.equal((await json(2,prefix+'/state')).ceremony.nextPlace,sa.ceremony.nextPlace);
      assert.equal((await req(1,prefix+'/reveal',{kind:'placement',place})).status,409);
    }
    await json(1,prefix+'/reveal',{kind:'recap'});
    sa=await a.next();sb=await b.next();
    assert.deepEqual(sa.recap,sb.recap);
    assert.equal(sa.history.length,13);assert.equal(sa.status,'finished');
    assert.equal(sa.recap.awards.length,8);
    const refresh=await json(1,prefix+'/state');assert.deepEqual(refresh.recap,sa.recap);
    assert.equal((await json(2,'/dndci/api/rooms')).rooms[0].status,'finished');
    assert.equal((await req(2,prefix+'/close',{})).status,403);
    assert.equal((await req(1,prefix+'/close',{},'wrong')).status,403);
    assert.deepEqual(await json(1,prefix+'/close',{}),{ok:true});
    assert.deepEqual(await a.next(),{message:'Lobby closed.'});
    assert.deepEqual(await b.next(),{message:'Lobby closed.'});
    assert.equal((await req(1,prefix+'/state')).status,410);
    assert.equal((await req(2,prefix+'/events')).status,410);
    assert.deepEqual((await json(1,'/dndci/api/rooms')).rooms,[]);
    assert.deepEqual((await json(2,'/dndci/api/rooms')).rooms,[]);
    assert.equal((await req(2,'/dndci/api/join',{...setup(2),code:one.code})).status,410);
    assert.equal((await req(3,'/dndci/api/join',{...setup(3),code:one.code})).status,410);
    const db=connect(file);
    try{
      const stored=R.readRoom(db,one.code);
      assert.equal(stored.status,'closed');
      assert.equal(stored.closedFrom,'finished');
      assert.deepEqual(stored.history,sa.history);
      assert.deepEqual(stored.recap,sa.recap);
    }finally{db.close();}
  }finally{
    for(const stream of streams)await stream.close();
    server.closeAllConnections?.();
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
