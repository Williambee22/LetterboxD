'use strict';
// Only navigation and selected secondary-page layout assets are added at response time.
// Main Shows, Corps and Show Details use direct replacement EJS templates.
function addSeasonLink(html){
 return html.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi,nav=>{
   if(!/href=["']\/shows["']/i.test(nav)||/href=["']\/seasons["']/i.test(nav))return nav;
   return nav.replace(/(<a\b[^>]*href=["']\/shows["'][^>]*>[\s\S]*?<\/a>)/i,'$1\n<a href="/seasons">Seasons</a>');
 });
}
function pageType(path){if(path==='/me'||/^\/u\/[^/]+\/?$/.test(path))return 'profile';if(path==='/top')return 'rankings';if(path==='/top_users')return 'members';if(/^\/forums(?:\/|$)/.test(path))return 'forums';if(/^\/tierlists?(?:\/|$)/.test(path))return 'tierlists';if(path==='/predictions')return 'predictions';if(path==='/store'||path==='/me/cosmetics')return 'store';if(path==='/betting')return 'betting';return null;}
function transform(body,path){if(typeof body!=='string'||!/<html[\s>]/i.test(body)||!/<\/head>/i.test(body)||!/<\/body>/i.test(body))return body;
 let html=addSeasonLink(body);const kind=pageType(path);
 if(kind&&!html.includes('pb-secondary-layout.css')){
  html=html.replace(/<\/head>/i,`<link rel="stylesheet" href="/static/pb-secondary-layout.css?v=20261129-layout3">\n</head>`);
  html=html.replace(/<main\b([^>]*)>/i,(m,attrs)=>`<main${attrs} data-pb-layout="${kind}">`);
  if(!html.includes('/static/pb-secondary-layout.js'))html=html.replace(/<\/body>/i,`<script defer src="/static/pb-secondary-layout.js?v=20261129-layout3" data-page="${kind}"></script>\n</body>`);
 }
 return html;
}
function mount(app){app.use((req,res,next)=>{const send=res.send.bind(res);res.send=function(body){return send(transform(body,req.path));};next();});}
module.exports={mount,transform,pageType};
