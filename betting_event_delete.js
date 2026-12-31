'use strict';
const crypto = require('node:crypto');
const bettingAdmin = require('./betting_admin_controls');
const {openingForEvent} = require('./betting_window');

function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pb_betting_admin_removed_events (
    event_id TEXT PRIMARY KEY, event_name TEXT NOT NULL,
    admin_id INTEGER NOT NULL, removed_ts INTEGER NOT NULL DEFAULT (unixepoch())
  )`);
}
function removeEvent(db, id, adminId) {
  return db.transaction(() => {
    const event = db.prepare('SELECT id,name,status FROM pb_betting_events WHERE id=?').get(id);
    if (!event || event.status !== 'scheduled') throw new Error('Only scheduled competitions can be deleted.');
    const single = db.prepare('SELECT 1 FROM pb_betting_bets b JOIN pb_betting_markets m ON m.id=b.market_id WHERE m.event_id=? LIMIT 1').get(id);
    const multi = db.prepare('SELECT 1 FROM pb_betting_entry_legs l JOIN pb_betting_markets m ON m.id=l.market_id WHERE m.event_id=? LIMIT 1').get(id);
    if (single || multi) throw new Error('Cannot delete a competition with submitted picks. No balances or picks were changed.');
    if (db.prepare("SELECT 1 FROM pb_betting_markets WHERE event_id=? AND status='settled' LIMIT 1").get(id)) throw new Error('Cannot delete a competition with settled markets.');
    if (db.prepare('SELECT 1 FROM pb_betting_no_score_events WHERE event_id=?').get(id)) throw new Error('Cannot delete a competition with a recorded refund.');
    db.prepare("UPDATE pb_betting_events SET status='canceled', updated_ts=unixepoch() WHERE id=?").run(id);
    db.prepare("UPDATE pb_betting_markets SET status='void' WHERE event_id=? AND status='active'").run(id);
    db.prepare('INSERT INTO pb_betting_admin_removed_events(event_id,event_name,admin_id) VALUES(?,?,?)').run(id,event.name,adminId);
    return event.name;
  }).immediate();
}
function mount(app, getConn) {
  function withDb(fn) { const db=getConn(); try { return fn(db); } finally { db.close(); } }
  function admin(req,res,next) {
    try {
      if (!req.session?.uid) return res.redirect('/login?next=%2Fbetsadmin%2Fevents');
      const allowed=withDb(db=>db.prepare('SELECT is_admin FROM users WHERE id=?').get(Number(req.session.uid)));
      if (Number(allowed?.is_admin)!==1) return res.sendStatus(403);
      res.setHeader('Cache-Control','private, no-store');
      next();
    } catch(e) { next(e); }
  }
  function token(req) { return req.session.betting_delete_csrf ||= crypto.randomBytes(32).toString('hex'); }
  function validToken(req) {
    const expected=req.session.betting_delete_csrf;
    const given=req.body?.csrf;
    return typeof expected==='string' && typeof given==='string' &&
      Buffer.byteLength(given)===Buffer.byteLength(expected) &&
      crypto.timingSafeEqual(Buffer.from(given),Buffer.from(expected));
  }
  app.get('/betsadmin/events', admin, (req,res,next)=>{
    try { withDb(db=>{
      init(db);
      const now=Math.floor(Date.now()/1000);
      const events=db.prepare(`SELECT e.id,e.name,e.season,e.start_ts,e.source_url,d.local_date,
        (SELECT opened_ts FROM pb_betting_manual_open o WHERE o.event_id=e.id) AS manual_opened_ts,
        (SELECT COUNT(*) FROM pb_betting_markets m WHERE m.event_id=e.id AND m.status='active') AS active_markets,
        (SELECT COUNT(*) FROM pb_betting_bets b JOIN pb_betting_markets m ON m.id=b.market_id WHERE m.event_id=e.id) AS singles,
        (SELECT COUNT(DISTINCT l.entry_id) FROM pb_betting_entry_legs l JOIN pb_betting_markets m ON m.id=l.market_id WHERE m.event_id=e.id) AS entries,
        EXISTS(SELECT 1 FROM pb_betting_markets m WHERE m.event_id=e.id AND m.status='settled') AS settled,
        EXISTS(SELECT 1 FROM pb_betting_no_score_events n WHERE n.event_id=e.id) AS refunded
        FROM pb_betting_events e LEFT JOIN pb_dci_event_dates d ON d.event_id=e.id
        WHERE e.status='scheduled' ORDER BY COALESCE(d.local_date,date(e.start_ts,'unixepoch'),'9999-12-31'),e.name`).all()
        .map(e=>{
          const open_ts=e.start_ts==null?null:openingForEvent(db,e);
          const status=e.refunded?'not_scored':e.start_ts==null?'tba':now>=e.start_ts?'closed':now>=open_ts?'open':'scheduled';
          return {...e,open_ts,betting_status:status,can_open:status==='scheduled' && e.active_markets>0 && e.source_url?.startsWith('https://www.dci.org/')===true};
        });
      const removed=db.prepare('SELECT r.*,u.username FROM pb_betting_admin_removed_events r LEFT JOIN users u ON u.id=r.admin_id ORDER BY removed_ts DESC LIMIT 100').all();
      res.render('betsadmin_events',{events,removed,csrf:token(req),notice:String(req.query.notice||'').slice(0,240),error:String(req.query.error||'').slice(0,240)});
    }); } catch(e) { next(e); }
  });
  app.post('/betsadmin/events/open', admin, (req,res,next)=>{
    if(!validToken(req))return res.sendStatus(403);
    const id=typeof req.body?.event_id==='string'?req.body.event_id.trim():'';
    if(!id||id.length>250)return res.sendStatus(400);
    try {
      const result=withDb(db=>db.transaction(()=>bettingAdmin.openCompetition(db,id,Number(req.session.uid))).immediate());
      const notice=result.event.name+(result.already_open?' is already open for betting.':' opened for betting.');
      return res.redirect(303,'/betsadmin/events?notice='+encodeURIComponent(notice));
    } catch(e) { return res.redirect(303,'/betsadmin/events?error='+encodeURIComponent(String(e.message||e).slice(0,240))); }
  });
  app.post('/betsadmin/events/delete', admin, (req,res,next)=>{
    if(!validToken(req))return res.sendStatus(403);
    const id=typeof req.body?.event_id==='string'?req.body.event_id.trim():'';
    if(!id||id.length>250||req.body?.confirm!=='yes')return res.sendStatus(400);
    try {
      const name=withDb(db=>{init(db);return removeEvent(db,id,Number(req.session.uid));});
      return res.redirect(303,'/betsadmin/events?notice='+encodeURIComponent(name+' deleted from the betting schedule.'));
    } catch(e) { return res.redirect(303,'/betsadmin/events?error='+encodeURIComponent(String(e.message||e).slice(0,240))); }
  });
}
module.exports={mount,init,removeEvent};
