'use strict';
module.exports = function mountSeasonRoutes(app, {getConn, dbx, normalizeRow, posterUrlForShow, showHistory}) {
  app.get('/seasons', (req,res,next) => {
    let conn;
    try {
      conn=getConn();
      const latest=conn.prepare('SELECT MAX(year) AS year FROM shows WHERE year > 0').get();
      if (!latest?.year) return res.status(404).send('No seasons available.');
      return res.redirect('/season/'+latest.year);
    } catch(e){return next(e)} finally {if(conn) dbx.close(conn)}
  });
  app.get('/season/:year', async (req,res,next) => {
    const year=String(req.params.year);
    if(!/^\d{4}$/.test(year)) return res.status(404).send('Season not found.');
    let conn;
    try {
      conn=getConn();
      const years=conn.prepare('SELECT DISTINCT year FROM shows WHERE year > 0 ORDER BY year DESC').all().map(r=>Number(r.year));
      if(!years.includes(Number(year))) return res.status(404).send('Season not found.');
      const raw=await dbx.listShows(conn,{year,sort:'corps',viewerUserId:req.session?.uid || null});
      const positive=v=>v!=null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
      const rows=raw.map(r=>{
        const d=normalizeRow(r); let h=null;
        try{h=showHistory.getCachedHistoricalShowData(conn,Number(d.id))}catch(e){console.warn('Season history unavailable for show',d.id,e.message)}
        return {...d,poster_url:posterUrlForShow(d.corps||'',d.year||0),placement:positive(h?.placement)??positive(d.placement),final_score:positive(h?.final_score),round:h?.championship_round||null,avg_rating:Number(d.avg_rating||0),cnt:Number(d.cnt||0)};
      });
      const rated=rows.filter(r=>r.cnt>=5&&r.avg_rating>0);
      const topRated=[...rated].sort((a,b)=>b.avg_rating-a.avg_rating||b.cnt-a.cnt).slice(0,10);
      rows.sort((a,b)=>(a.placement??Infinity)-(b.placement??Infinity)||a.corps.localeCompare(b.corps));
      return res.render('season',{year:Number(year),years,rows,topRated,average:rated.length?rated.reduce((s,r)=>s+r.avg_rating,0)/rated.length:null});
    } catch(e){return next(e)} finally {if(conn) dbx.close(conn)}
  });
};
