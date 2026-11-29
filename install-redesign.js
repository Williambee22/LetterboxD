'use strict';
// Run from the repository root after copying the package files into it.
const fs=require('fs'),path=require('path');
const root=process.cwd(), app=path.join(root,'app.js'), templates=path.join(root,'templates');
const marker="  app.get('/', (_req, res) => res.redirect('/shows'));";
const mount="  require('./season_routes')(app, {getConn, dbx, normalizeRow, posterUrlForShow, showHistory});";
const link='<link rel="stylesheet" href="/static/pressboxd-redesign.css?v=1">';
for(const f of ['app.js','season_routes.js','templates/season.ejs','static/pressboxd-redesign.css']) if(!fs.existsSync(path.join(root,f))) throw Error('Missing '+f+'; run from repository root after copying files.');
let source=fs.readFileSync(app,'utf8'); if(!source.includes(mount)&&!source.includes(marker)) throw Error('app.js route marker changed; no files modified.');
const changes=[];
if(!source.includes(mount))changes.push([app,source.replace(marker,mount+'\n'+marker)]);
for(const name of fs.readdirSync(templates)){
 if(!name.endsWith('.ejs')||name==='season.ejs')continue;
 const f=path.join(templates,name), old=fs.readFileSync(f,'utf8'); let s=old;
 if(/<\/head>/i.test(s)&&!s.includes('/static/pressboxd-redesign.css'))s=s.replace(/<\/head>/i,'  '+link+'\n</head>');
 // Only add a new link inside existing public navigation, never replace it.
 s=s.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi,nav=>{
   if(!/href=["']\/shows["']/.test(nav)||/href=["']\/seasons["']/.test(nav))return nav;
   return nav.replace(/(<a\b[^>]*href=["']\/shows["'][^>]*>[\s\S]*?<\/a>)/i,'$1\n        <a href="/seasons">Seasons</a>');
 });
 if(s!==old)changes.push([f,s]);
}
const backup=path.join(root,'.pb-redesign-backup');
for(const [f,s] of changes){const dest=path.join(backup,path.relative(root,f));fs.mkdirSync(path.dirname(dest),{recursive:true});if(!fs.existsSync(dest))fs.copyFileSync(f,dest);fs.writeFileSync(f,s);console.log('Updated '+path.relative(root,f));}
console.log('Finished. Original modified files backed up in .pb-redesign-backup (do not commit that directory).');
