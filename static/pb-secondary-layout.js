'use strict';
// Move existing DOM nodes (not copies), preserving controls, IDs and handlers.
(function(){
 const main=document.querySelector('main[data-pb-layout]');if(!main)return;
 const page=main.dataset.pbLayout;
 const section=(className)=>{const el=document.createElement('section');el.className=className;return el};
 if(page==='profile'){
  const hero=main.querySelector('.profile_hero'),favorites=main.querySelector('.profile_favorites_box');
  if(hero&&favorites&&hero.contains(favorites)){const showcase=section('pb-profile-showcase');hero.after(showcase);showcase.append(favorites);}
  const actions=main.querySelector('.profile_top_actions');if(hero&&actions&&!hero.contains(actions)){hero.after(actions);actions.classList.add('pb-profile-social');}
 }
 if(page==='rankings'){
  main.querySelectorAll('.ts_card').forEach(card=>{
   const rank=card.querySelector('.ts_rank'),thumb=card.querySelector('.ts_thumb'),meta=card.querySelector('.ts_meta'),review=card.querySelector('.ts_review');
   if(!rank||!thumb||!meta||!review||rank.parentNode!==card||thumb.parentNode!==card||meta.parentNode!==card||review.parentNode!==card)return;
   const feature=document.createElement('div');feature.className='pb-ranking-feature';card.prepend(feature);feature.append(rank,thumb,meta);
   review.classList.add('pb-ranking-review');
  });
 }
 if(page==='members'){
  main.querySelectorAll('.ts_card').forEach(card=>{const rank=card.querySelector('.ts_rank'),thumb=card.querySelector('.ts_thumb'),meta=card.querySelector('.ts_meta');if(!rank||!thumb||!meta||rank.parentNode!==card||thumb.parentNode!==card||meta.parentNode!==card)return;const group=document.createElement('div');group.className='pb-member-identity';card.prepend(group);group.append(rank,thumb,meta);});
 }
 if(page==='tierlists'){
  const side=main.querySelector('.tierSidebar'),workspace=main.querySelector('.tierWorkspace');if(side&&workspace&&workspace.contains(side)){const toolbar=section('pb-tier-toolbar');workspace.before(toolbar);toolbar.append(side);side.classList.add('pb-tier-controls');}
 }
 if(page==='store'){
  const side=main.querySelector('.pc2-sidebar'),grid=main.querySelector('.pc2-content-grid');if(side&&grid&&grid.contains(side)){const toolbar=section('pb-store-toolbar');grid.before(toolbar);toolbar.append(side);side.classList.add('pb-store-categories');}
 }
 // Other pages retain the existing interactive markup, but have dedicated layouts.
})();
