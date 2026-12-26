'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const E=require('../dndci_engine');
const main=path.join(__dirname,'../static/dndci-v7.js');
// Exercise the actual rendering functions in a minimal DOM harness, without
// starting sockets or network requests. The production source is unchanged.
function ui(){
  const script=fs.readFileSync(main,'utf8');
  const startup="  loadRooms();\n  if(app.dataset.initialCode){$('dnJoinCode').value=app.dataset.initialCode;resume(app.dataset.initialCode,true);}";
  assert(script.includes(startup));
  const element={dataset:{},options:[],addEventListener(){}};
  const ctx={document:{getElementById:()=>element,addEventListener(){}},setInterval(){}};
  vm.runInNewContext(script.replace(startup,'globalThis.testUI={eventPanel,choiceOdds,rollText,ceremonyContent};'),ctx);
  return ctx.testUI;
}
test('the new script renders percentages for modern and legacy choices, never NaN for missing odds',()=>{
  const {eventPanel,choiceOdds,rollText}=ui();
  const base={label:'Choice',description:'Test',success:{ALL:.1},failure:{}};
  const html=eventPanel({history:[],you:1,event:{title:'Decision',description:'Test',category:'Test',
    choices:[{...base,chance:67,dc:7.6},{...base,dc:9},{...base,chance:20,perSubcaption:true},{...base}] }});
  assert.match(html,/67%<small>success/);
  assert.match(html,/60%<small>success/);
  assert.match(html,/20%<small>success/);
  assert.match(html,/Odds unavailable/);
  assert.doesNotMatch(html,/NaN|undefined/);
  assert.match(choiceOdds({chance:100}),/100%/);
  assert.match(choiceOdds({chance:0}),/0%/);
  assert.match(choiceOdds({chance:null,dc:4}),/85%/);
  assert.doesNotMatch(choiceOdds({chance:'NaN'}),/NaN/);
  assert.match(rollText({chance:67,roll:54}),/54 \/ 100/);
  assert.match(rollText({dc:9,roll:15}),/d20 15/);
});
test('server provides a numerical legacy DC without changing the persisted modern chance',()=>{
  const g=E.makeLobby('ABC234',{id:1,username:'Host'},{corps:'Corps',show:'Show',buff:'GE 1'});
  E.startSeason(g,1,()=>.5);
  const pending=g.pending[1];
  pending.choices[0].chance=67;
  pending.choices[1].chance=85;
  delete pending.choices[0].dc;
  const c=E.publicSnapshot(g,1).event.choices[0];
  assert.equal(c.chance,67);
  assert.equal(Math.round((21-c.dc)*5),67);
  assert(!('dc' in pending.choices[0]));
});
test('template uses fresh asset path and both script copies are identical',()=>{
  const template=fs.readFileSync(path.join(__dirname,'../templates/dndci.ejs'),'utf8');
  assert.match(template,/src="\/static\/dndci-v7\.js"/);
  assert.equal(fs.readFileSync(main,'utf8'),fs.readFileSync(path.join(__dirname,'../static/dndci.js'),'utf8'));
});

test('client correctly displays the adjusted surge range in both states',()=>{
  const {eventPanel}=ui();
  assert.match(eventPanel({history:[],plateau:true}),/0\.01–0\.08/);
  assert.match(eventPanel({history:[],surge:true}),/0\.01–0\.08/);
});

test('Finals renders only announced caption winners in the top sidebar, including ties',()=>{
  const {ceremonyContent}=ui();
  const ceremony={nextPlace:3,totalPlayers:4,placements:[{id:2,place:4,corps:'Corps 2',show:'Show 2',username:'D2',total:90}],
    availableCaptions:['Color Guard'],captions:[
      {caption:'Music Analysis',rows:[{id:1,place:1,corps:'Corps 1',score:19.5},{id:2,place:2,corps:'Unannounced runner-up',score:19.4}]},
      {caption:'Brass Performance',rows:[{id:3,place:1,corps:'Corps 3',score:19.8},{id:4,place:1,corps:'Corps 4',score:19.8},{id:1,place:3,corps:'Unannounced third',score:19.2}]}]};
  const html=ceremonyContent({ceremony,hostId:1,you:1});
  assert.match(html,/dn-grid dn-ceremony-grid/);
  assert.match(html,/aside class="panel dn-panel dn-ceremony-captions"/);
  assert.match(html,/Music Analysis:<\/b> Corps 1/);
  assert.match(html,/Brass Performance:<\/b> <b>\(TIE\)<\/b> Corps 3 and Corps 4/);
  assert.doesNotMatch(html,/Unannounced runner-up|Unannounced third|Caption place|Score \/ 20/);
  assert.match(html,/Reveal 3rd/);
  assert.match(html,/Reveal Color Guard/);
  assert(html.indexOf('Music Analysis:')<html.indexOf('Reveal Color Guard'));
  assert.doesNotMatch(ceremonyContent({ceremony,hostId:1,you:2}),/data-action="reveal-caption"|data-action="reveal-place"/);
  const empty=ceremonyContent({ceremony:{...ceremony,captions:[]},hostId:1,you:2});
  assert.match(empty,/No caption winners revealed yet/);
  assert.doesNotMatch(empty,/Music Analysis|Corps 3 and Corps 4/);
});
