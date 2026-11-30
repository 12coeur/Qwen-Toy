/* ORBITE — moteur canvas, monde logique 1000x640 mis à l'échelle (letterbox)
   1. constantes & secteurs   2. état/utilitaires/étoiles   3. entrée + physique
   4. rendu                   5. voile/son/AMORÇAGE                              */

'use strict';

/* ── 1. constantes & secteurs ─────────────────────────────── */
const W = 1000, H = 640;          // monde logique
const G = 2.30e6;                 // force gravitationnelle des astres
const PG = 1.5e5;                 // puits propre au portail : il rattrape la sonde
const PULL_MAX = 200;             // gl maximal (unités monde) → puissance nominale
const V_MIN = 90, V_MAX = 585;    // vitesse de lancement (u/s)
const SHIP_R = 7.5;               // rayon de la sonde
const LIFE = 6;                   // secondes de vol avant perte de télémétrie
const G_LOW = 6e4;
const WALL = 12, BOUNCE = 0.38;   // paroi de contention du cadre

const SECTORS = [
  { name:'I · Première courbe',
    spawn:[132,506], portal:[866,152,44],
    brief:'Rien ne t\'attire encore. Tire vers le portail.',
    bodies:[[512,352,30,0.34,'#3D6B62']],
    shards:[[352,412],[560,296],[716,214]] },

  { name:'II · Le gué',
    spawn:[124,540], portal:[878,134,30],
    brief:'Deux astres tiennent le passage. Passe entre eux.',
    bodies:[[408,392,40,1.22,'#4A3A78'],[636,236,40,1.22,'#2E4A7D']],
    shards:[[330,300],[520,470],[742,176]] },

  { name:'III · L\'assistance',
    spawn:[150,548], portal:[858,330,39],
    brief:'Le grand astre courbe tout. Sers-toi de sa chute.',
    bodies:[[520,326,58,1.55,'#7A4A55'],[268,196,22,0.42,'#3D6B62']],
    shards:[[392,464],[636,470],[700,206]] },

  { name:'IV · Binaires',
    spawn:[128,320], portal:[874,320,37],
    brief:'Deux masses serrées forment un goulet. Vise juste.',
    bodies:[[470,206,40,1.18,'#2E4A7D'],[470,436,40,1.18,'#4A3A78'],[736,320,26,0.7,'#8A6B3A']],
    shards:[[330,196],[330,446],[614,320]] },

  { name:'V · La boucle',
    spawn:[146,548], portal:[856,104,36],
    brief:'Le portail est derrière. Fais le tour, pas la ligne droite.',
    bodies:[[524,318,62,1.62,'#7A4A55'],[310,140,26,0.66,'#3D6B62'],[784,520,28,0.72,'#8A6B3A']],
    shards:[[380,470],[700,400],[742,196]] },

  { name:'VI · Champ dense',
    spawn:[120,96], portal:[884,544,35],
    brief:'Cinq astres, un seul couloir. Le plus court n\'est pas le bon.',
    bodies:[[340,266,36,1.08,'#2E4A7D'],[556,150,30,0.9,'#8A6B3A'],[706,352,38,1.14,'#4A3A78'],[430,470,28,0.86,'#3D6B62'],[210,414,24,0.6,'#7A4A55']],
    shards:[[296,368],[566,300],[806,438]] },

  { name:'VII · Les pinces',
    spawn:[500,592], portal:[500,74,28],
    brief:'Monte par le couloir, ressors au sommet.',
    bodies:[[356,430,46,1.3,'#7A4A55'],[648,430,46,1.3,'#7A4A55'],[292,188,34,1.02,'#2E4A7D'],[708,188,34,1.02,'#2E4A7D'],[500,330,26,0.66,'#8A6B3A']],
    shards:[[412,336],[588,336],[500,168]] },

  { name:'VIII · Orbite finale',
    spawn:[112,88], portal:[886,570,33],
    brief:'Un puits profond garde la sortie. Plonge large, ressors net.',
    bodies:[[498,330,74,1.95,'#6B3A4A'],[228,406,26,0.7,'#3D6B62'],[762,430,34,1.05,'#8A6B3A'],[700,588,24,0.9,'#2E4A7D'],[336,152,20,0.5,'#4A3A78']],
    shards:[[300,290],[662,410],[824,352]] }
];

/* ── 2. état, utilitaires, fond étoilé ────────────────────── */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const stage = document.getElementById('stage');
const el = {
  sector: document.getElementById('ro-sector'),
  shards: document.getElementById('ro-shards'),
  launches: document.getElementById('ro-launches'),
  brief: document.getElementById('brief'),
  turn: document.querySelector('.turn'),
  keys: document.getElementById('keys'),
  veil: document.getElementById('veil'),
  vEye: document.getElementById('veil-eyebrow'),
  vTitle: document.getElementById('veil-title'),
  vBody: document.getElementById('veil-body'),
  vActions: document.getElementById('veil-actions'),
  mute: document.getElementById('btn-mute'),
  retry: document.getElementById('btn-retry')
};

const clamp = (v,a,b)=>v<a?a:v>b?b:v;
const dist = (ax,ay,bx,by)=>Math.hypot(bx-ax,by-ay);
const pad2 = n=>String(n).padStart(2,'0');
const mix = (a,b,t)=>a+(b-a)*t;
const TAU = Math.PI*2;
const ROMAN = ['I','II','III','IV','V','VI','VII','VIII'];

const S = {
  scale:1, ox:0, oy:0, dpr:1,
  sector:0, launches:0, totalLaunches:0, totalShards:0,
  ship:{x:0,y:0,vx:0,vy:0,alive:false,life:0,inPortal:0},
  trail:[], shards:[], bodies:[], portal:{x:0,y:0,r:36,spin:0},
  phase:'idle',           // idle | aim | fly | dead | cleared | done
  pointer:{x:0,y:0}, dragging:false,
  particles:[], shake:0, clock:0, flash:0,
  stars:[], rings:[],
  best:[], secBest:[], muted:false,
  respawnAt:0, clearAt:0, gateFrom:[0,0], msg:''
};

function resize(){
  S.dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = stage.clientWidth, ch = stage.clientHeight;
  cv.width = Math.round(cw*S.dpr);
  cv.height = Math.round(ch*S.dpr);

  // hauteurs réellement occupées par le bandeau HUD et le bloc de texte bas
  const hudEl = document.querySelector('.hud');
  const hudH = (hudEl? hudEl.getBoundingClientRect().bottom : 76) + 14;
  const foot = document.getElementById('foot');
  const footH = foot ? foot.offsetHeight + 26 : 88;

  const availW = Math.max(180, cw - (cw>620?80:26));
  const availH = Math.max(140, ch - hudH - footH);
  const byW = availW/W, byH = availH/H;
  S.scale = Math.min(byW, byH);
  S.ox = (cw - W*S.scale)/2;
  // si la largeur borne (portrait), on colle l'arène sous le HUD : pas de vide entre les deux
  S.oy = hudH + Math.max(0,(availH - H*S.scale)/2);
  stage.style.setProperty('--at', Math.round(S.oy)+'px');
  stage.style.setProperty('--ah', Math.round(S.oy + H*S.scale)+'px');
}

const toWorld = (cx,cy)=>[(cx-S.ox)/S.scale, (cy-S.oy)/S.scale];
/* gain purement visuel : sonde, éclats et repères de visée restent lisibles sur petit écran.
   la collisions restent calculées en unités monde. */
const VS = ()=> clamp(0.42/Math.max(0.001,S.scale), 1, 1.9);
const US = ()=> clamp(1/Math.max(0.001,S.scale), 1, 1.9);

/* fond : étoiles + anneaux du planisphère */
function seedSky(){
  let s = 20261129;
  const rnd = ()=> (s = (s*1103515245+12345) & 0x7fffffff)/0x7fffffff;
  S.stars = [];
  for(let i=0;i<230;i++){
    S.stars.push({fx:rnd(), fy:rnd(), r:0.6+rnd()*1.5, a:0.14+rnd()*0.55, p:rnd()*TAU, sp:0.4+rnd()*1.4});
  }
  S.rings = [];
  for(let i=0;i<5;i++) S.rings.push({r:80+i*74, ph:i*0.7, sp:(i%2?-1:1)*(0.035+i*0.008)});
}

function loadSector(i){
  const d = SECTORS[i];
  S.sector = i;
  S.launches = 0;
  S.bodies = d.bodies.map(b=>({x:b[0],y:b[1],r:b[2],m:b[3],col:b[4],spin:Math.random()*TAU}));
  S.shards = d.shards.map(p=>({x:p[0],y:p[1],got:false,pop:0,ph:Math.random()*TAU}));
  S.portal = {x:d.portal[0], y:d.portal[1], r:d.portal[2], spin:0};
  resetShip();
  S.phase = 'aim';
  el.sector.textContent = pad2(i+1)+'/'+pad2(SECTORS.length);
  el.brief.textContent = d.brief;
  hud();
}

function resetShip(){
  const d = SECTORS[S.sector];
  S.ship = {x:d.spawn[0], y:d.spawn[1], vx:0, vy:0, alive:true, life:0, inPortal:0};
  S.trail.length = 0;
  S.dragging = false;
}

/* ── 3. entrée + physique ─────────────────────────────────── */
/* accélération subie en un point (tous les astres) */
function accelAt(x,y,out){
  let ax=0, ay=0;
  for(const b of S.bodies){
    const dx=b.x-x, dy=b.y-y;
    let d2=dx*dx+dy*dy;
    if(d2<G_LOW) d2=G_LOW;
    const d=Math.sqrt(d2);
    const a=G*b.m/d2;
    ax+=a*dx/d; ay+=a*dy/d;
  }
  // puits du portail : il rattrape une sonde proche et lente
  const px=S.portal.x-x, py=S.portal.y-y;
  const pd=Math.hypot(px,py);
  if(pd>0.5 && pd<300){
    let pd2=pd*pd; if(pd2<1600) pd2=1600;
    const pa=PG/pd2;
    ax+=pa*px/pd; ay+=pa*py/pd;
  }
  out[0]=ax; out[1]=ay;
}

const _a=[0,0];

/* prédiction de trajectoire (utilisée pendant le visé) */
function predict(vx,vy,steps){
  const pts=[]; let x=S.ship.x, y=S.ship.y, hit=null;
  const dt=1/90, sub=3, h=dt/sub;
  for(let i=0;i<steps && !hit;i++){
    for(let k=0;k<sub && !hit;k++){
      accelAt(x,y,_a);
      vx+=_a[0]*h; vy+=_a[1]*h;
      const sp=Math.hypot(vx,vy); if(sp>1200){ vx*=1200/sp; vy*=1200/sp; }
      x+=vx*h; y+=vy*h;
      for(const b of S.bodies) if(dist(x,y,b.x,b.y)<b.r+SHIP_R){ hit={x,y,type:'impact',b}; break; }
      if(hit) break;
      if(dist(x,y,S.portal.x,S.portal.y) < S.portal.r*0.85){ hit={x,y,type:'gate'}; break; }
      if(x<WALL){ x=WALL; vx=-vx*BOUNCE; } else if(x>W-WALL){ x=W-WALL; vx=-vx*BOUNCE; }
      if(y<WALL){ y=WALL; vy=-vy*BOUNCE; } else if(y>H-WALL){ y=H-WALL; vy=-vy*BOUNCE; }
    }
    if(!hit && i%2===0) pts.push(x,y);
  }
  return {pts,hit};
}

/* ── pointeurs ────────────────────────────────────────────── */
function down(cx,cy){
  if(S.phase!=='aim') return;
  S.dragging=true;
  const [x,y]=toWorld(cx,cy); S.pointer.x=x; S.pointer.y=y;
  sfx.aim();
}
function move(cx,cy){
  const [x,y]=toWorld(cx,cy); S.pointer.x=x; S.pointer.y=y;
}
function up(){
  if(!S.dragging || S.phase!=='aim'){ S.dragging=false; return; }
  S.dragging=false;
  const dx=S.pointer.x-S.ship.x, dy=S.pointer.y-S.ship.y;
  const len=Math.hypot(dx,dy);
  if(len<16) return;                                   // glisser trop court : rien
  const p=Math.min(len,PULL_MAX)/PULL_MAX;
  const sp=V_MIN+p*(V_MAX-V_MIN);
  S.ship.vx=dx/len*sp; S.ship.vy=dy/len*sp;
  S.phase='fly'; S.ship.life=0; S.ship.stall=0;
  S.launches++; S.totalLaunches++;
  sfx.launch(p);
  hud();
}

cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);down(e.offsetX,e.offsetY);});
cv.addEventListener('pointermove',e=>move(e.offsetX,e.offsetY));
cv.addEventListener('pointerup',e=>up());
cv.addEventListener('pointercancel',()=>{S.dragging=false;});

window.addEventListener('keydown',e=>{
  const k=e.key.toLowerCase();
  if(k==='r'){ if(!el.veil.hidden) return; loadSector(S.sector); hud(); sfx.tick(); }
  if(k==='m'){ toggleMute(); }
  if((k==='enter'||k===' ') && !el.veil.hidden){ e.preventDefault(); const b=el.vActions.querySelector('button'); if(b) b.click(); }
});

/* ── intégration ──────────────────────────────────────────── */
function step(dt){
  S.clock+=dt;
  S.portal.spin+=dt*0.55;
  for(const b of S.bodies) b.spin+=dt*0.22;
  if(S.shake>0) S.shake=Math.max(0,S.shake-dt*3.4);
  if(S.flash>0) S.flash=Math.max(0,S.flash-dt*2.2);
  for(const s of S.shards) if(s.got) s.pop=Math.min(1,s.pop+dt*4);

  // particules
  for(let i=S.particles.length-1;i>=0;i--){
    const p=S.particles[i];
    p.t-=dt;
    if(p.t<=0){ S.particles.splice(i,1); continue; }
    p.x+=p.vx*dt; p.y+=p.vy*dt; p.vx*=0.985; p.vy*=0.985;
  }

  if(S.phase==='dead'){
    if(S.clock>=S.respawnAt){ resetShip(); S.msg=''; S.phase='aim'; }
    return;
  }
  if(S.phase==='cleared'){
    // la sonde spirale dans le portail
    const t=Math.min(1,(S.clock-S.clearAt)*2.2);
    S.ship.inPortal=t;
    const a=S.portal.spin*3;
    S.ship.x=mix(S.gateFrom[0],S.portal.x,t)+Math.cos(a)*18*(1-t);
    S.ship.y=mix(S.gateFrom[1],S.portal.y,t)+Math.sin(a)*18*(1-t);
    if(t>=1 && S.phase==='cleared') showResult();
    return;
  }
  if(S.phase!=='fly') return;

  const sh=S.ship;
  // sous-pas pour rester stable près des masses fortes
  const sub=4, h=dt/sub;
  for(let k=0;k<sub;k++){
    accelAt(sh.x,sh.y,_a);
    sh.vx+=_a[0]*h; sh.vy+=_a[1]*h;
    const sp=Math.hypot(sh.vx,sh.vy);
    if(sp>1200){ sh.vx*=1200/sp; sh.vy*=1200/sp; }
    sh.x+=sh.vx*h; sh.y+=sh.vy*h;

    for(const b of S.bodies){
      if(dist(sh.x,sh.y,b.x,b.y) < b.r+SHIP_R){ die('astres'); return; }
    }
    for(const s of S.shards){
      if(!s.got && dist(sh.x,sh.y,s.x,s.y) < SHIP_R+15){
        s.got=true; s.pop=0; burst(s.x,s.y,'#E8B45C',16); sfx.pick(); hud();
      }
    }
    const dg=dist(sh.x,sh.y,S.portal.x,S.portal.y);
    if(dg < S.portal.r*0.85){ win(); return; }
    // paroi de contention : rebond amorti
    const spb=Math.hypot(sh.vx,sh.vy);
    let hitWall=false;
    if(sh.x<WALL){ sh.x=WALL; sh.vx=-sh.vx*BOUNCE; hitWall=true; }
    else if(sh.x>W-WALL){ sh.x=W-WALL; sh.vx=-sh.vx*BOUNCE; hitWall=true; }
    if(sh.y<WALL){ sh.y=WALL; sh.vy=-sh.vy*BOUNCE; hitWall=true; }
    else if(sh.y>H-WALL){ sh.y=H-WALL; sh.vy=-sh.vy*BOUNCE; hitWall=true; }
    if(hitWall && spb>40){ wallHit(sh.x,sh.y); }
  }

  sh.life+=dt;
  const spd=Math.hypot(sh.vx,sh.vy);
  if(spd<18 && dist(sh.x,sh.y,S.portal.x,S.portal.y)>S.portal.r*1.7){
    sh.stall+=dt;
    if(sh.stall>1.4){ die('dérive'); return; }
  } else sh.stall=0;
  if(sh.life>LIFE){ die('temps'); return; }
  S.trail.push(sh.x,sh.y,Math.hypot(sh.vx,sh.vy));
  if(S.trail.length>210) S.trail.splice(0,3);

  // ping visuel quand on entre dans un champ fort
  for(const b of S.bodies){
    const d=dist(sh.x,sh.y,b.x,b.y);
    if(!b.fed && d<b.r*3){ b.fed=true; S.particles.push({x:b.x,y:b.y,vx:0,vy:0,t:0.5,T:0.5,kind:'ring',c:'#F2E9D8',r0:b.r*1.2,r1:b.r*2.6}); }
    if(b.fed && d>b.r*4.2) b.fed=false;
  }
}

function wallHit(x,y){
  S.shake=Math.max(S.shake,0.42);
  for(let i=0;i<6;i++){
    const a=Math.random()*TAU, s=30+Math.random()*110;
    S.particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,t:0.22+Math.random()*0.22,T:0.44,kind:'spark',c:'#6FD6C8',r:1+Math.random()*1.4});
  }
  sfx.wall();
}

function die(how){
  const sh=S.ship;
  S.phase='dead'; S.respawnAt=S.clock+1.15;
  S.shake=1; S.flash=1; sh.alive=false;
  S.msg = how==='dérive' ? 'sonde immobilisée — récupération'
        : how==='temps' ? 'dérive trop longue — signal perdu'
        : how==='vide' ? 'hors champ — télémétrie perdue'
        : 'contact — sonde détruite';
  burst(sh.x,sh.y, how==='vide' ? '#6FD6C8' : '#FF7A4D', 30);
  sfx.crash(how);
  hud();
}

function win(){
  const sh=S.ship;
  S.phase='cleared'; S.clearAt=S.clock;
  S.gateFrom=[sh.x,sh.y];
  burst(S.portal.x,S.portal.y,'#6FD6C8',26);
  S.flash=1; sfx.win();
}

/* ── 4. rendu ─────────────────────────────────────────────── */
function burst(x,y,c,n){
  for(let i=0;i<n;i++){
    const a=Math.random()*TAU, s=40+Math.random()*230;
    S.particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,t:0.45+Math.random()*0.7,T:1,kind:'spark',c,r:0.9+Math.random()*2.1});
  }
  S.particles.push({x,y,vx:0,vy:0,t:0.55,T:0.55,kind:'ring',c,r0:6,r1:64,wt:0.55});
}

function render(){
  const t=S.clock;
  const vw=cv.width/S.dpr, vh=cv.height/S.dpr;
  ctx.setTransform(S.dpr,0,0,S.dpr,0,0);
  ctx.clearRect(0,0,vw,vh);
  drawNebula(vw,vh,t);
  drawSky(t,vw,vh);

  const sk = S.shake>0 ? S.shake*S.shake*9 : 0;
  ctx.translate(S.ox + (Math.random()-0.5)*sk, S.oy + (Math.random()-0.5)*sk);
  ctx.scale(S.scale,S.scale);

  drawArenaGlow();
  drawArena();
  drawGraticule(t);
  for(const b of S.bodies) drawBody(b,t);
  drawPortal(t);
  for(const s of S.shards) drawShard(s,t);
  if(S.dragging && S.phase==='aim') drawAim(t);
  drawTrail();
  drawShip(t);
  drawParticles();

  // trame papier : grain léger
  ctx.globalAlpha=0.035; ctx.fillStyle='#F2E9D8';
  for(let i=0;i<70;i++){ const x=((i*97+t*7)%W), y=(i*53)%H; ctx.fillRect(x,y,0.6,0.6); }
  ctx.globalAlpha=1;

  ctx.setTransform(S.dpr,0,0,S.dpr,0,0);
  if(S.phase==='dead' && S.msg) drawMsg(vw,vh);
  if(S.flash>0){ ctx.fillStyle='rgba(242,233,216,'+(S.flash*S.flash*0.16).toFixed(3)+')'; ctx.fillRect(0,0,vw,vh); }
  vignette();
}

function drawNebula(w,h,t){
  const drift = Math.sin(t*0.05)*0.06;
  let g=ctx.createRadialGradient(w*0.18,h*0.16,10,w*0.18,h*0.16,Math.max(w,h)*0.75);
  g.addColorStop(0,'rgba(38,58,120,'+(0.5+drift).toFixed(3)+')'); g.addColorStop(1,'rgba(7,11,23,0)');
  ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
  g=ctx.createRadialGradient(w*0.86,h*0.9,10,w*0.86,h*0.9,Math.max(w,h)*0.66);
  g.addColorStop(0,'rgba(96,44,64,.34)'); g.addColorStop(1,'rgba(7,11,23,0)');
  ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
  g=ctx.createRadialGradient(w*0.5,h*0.52,Math.min(w,h)*0.1,w*0.5,h*0.52,Math.max(w,h)*0.6);
  g.addColorStop(0,'rgba(111,214,200,.06)'); g.addColorStop(1,'rgba(7,11,23,0)');
  ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
}

function drawSky(t,w,h){
  // étoiles en espace écran : le ciel remplit tout le viewport, marges comprises
  for(const star of S.stars){
    const a = star.a*(0.55+0.45*Math.sin(t*star.sp+star.p));
    ctx.globalAlpha=a; ctx.fillStyle='#F2E9D8';
    ctx.fillRect(star.fx*w, star.fy*h, star.r, star.r);
  }
  ctx.globalAlpha=1;
}

function drawArena(){
  // paroi de contention : cadre gradué, coins en équerre
  ctx.save();
  ctx.lineWidth=1.2; ctx.strokeStyle='rgba(232,222,200,.22)';
  ctx.strokeRect(0,0,W,H);
  ctx.strokeStyle='rgba(232,222,200,.4)'; ctx.lineWidth=1.4;
  const cor=[[0,0,1,1],[W,0,-1,1],[0,H,1,-1],[W,H,-1,-1]];
  for(const c of cor){
    ctx.beginPath();
    ctx.moveTo(c[0]+c[2]*36,c[1]); ctx.lineTo(c[0]+c[2]*9,c[1]);
    ctx.lineTo(c[0],c[1]+c[3]*9); ctx.lineTo(c[0],c[1]+c[3]*36);
    ctx.stroke();
  }
  ctx.strokeStyle='rgba(232,222,200,.16)'; ctx.lineWidth=1;
  for(let x=60;x<W;x+=60){ const L=(x%180===0)?13:6;
    ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,L); ctx.moveTo(x,H); ctx.lineTo(x,H-L); ctx.stroke(); }
  for(let y=60;y<H;y+=60){ const L=(y%180===0)?13:6;
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(L,y); ctx.moveTo(W,y); ctx.lineTo(W-L,y); ctx.stroke(); }
  ctx.restore();
}

function drawArenaGlow(){
  // halo discret sous l'arène : évite l'effet « canvas posé sur du noir »
  const g=ctx.createRadialGradient(W/2,H/2,60,W/2,H/2,Math.max(W,H)*0.62);
  g.addColorStop(0,'rgba(23,36,80,.55)'); g.addColorStop(1,'rgba(9,14,32,0)');
  ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
}

function drawGraticule(t){
  const cx=W/2, cy=H/2;
  ctx.save();
  ctx.strokeStyle='rgba(232,222,200,.075)'; ctx.lineWidth=1;
  for(let i=0;i<6;i++){
    const r=110+i*86;
    ctx.beginPath(); ctx.arc(cx,cy,r,0,TAU); ctx.stroke();
  }
  ctx.strokeStyle='rgba(232,222,200,.045)';
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6 + t*0.012;
    ctx.beginPath();
    ctx.moveTo(cx+Math.cos(a)*110, cy+Math.sin(a)*110);
    ctx.lineTo(cx+Math.cos(a)*540, cy+Math.sin(a)*540);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBody(b,t){
  ctx.save();
  // halo de champ
  const g=ctx.createRadialGradient(b.x,b.y,b.r*0.7,b.x,b.y,b.r*3.4);
  g.addColorStop(0,'rgba(242,233,216,.085)'); g.addColorStop(1,'rgba(242,233,216,0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(b.x,b.y,b.r*3.4,0,TAU); ctx.fill();

  // disque
  ctx.fillStyle=b.col;
  ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,TAU); ctx.fill();

  // croissant d'ombre
  ctx.save();
  ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,TAU); ctx.clip();
  ctx.fillStyle='rgba(4,7,16,.66)';
  ctx.beginPath(); ctx.arc(b.x-b.r*0.46,b.y-b.r*0.5,b.r*1.05,0,TAU); ctx.fill();
  // hachures graveur
  ctx.strokeStyle='rgba(4,7,16,.4)'; ctx.lineWidth=0.9;
  for(let i=-6;i<=6;i++){
    const y=b.y+b.r*0.28+i*4.4;
    ctx.beginPath(); ctx.moveTo(b.x-b.r,y); ctx.lineTo(b.x+b.r,y); ctx.stroke();
  }
  ctx.restore();

  // limbe
  ctx.strokeStyle='rgba(242,233,216,.30)'; ctx.lineWidth=1.1;
  ctx.beginPath(); ctx.arc(b.x,b.y,b.r,0,TAU); ctx.stroke();
  ctx.strokeStyle='rgba(232,180,92,.22)';
  ctx.beginPath(); ctx.arc(b.x,b.y,b.r,Math.PI*1.05,Math.PI*1.75); ctx.stroke();

  // anneau de champ tournant
  ctx.setLineDash([2,7]); ctx.lineDashOffset=-b.spin*22;
  ctx.strokeStyle='rgba(232,222,200,.13)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.arc(b.x,b.y,b.r*1.55,0,TAU); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawShard(s,t){
  if(s.got){
    if(s.pop>=1) return;
    ctx.save();
    ctx.globalAlpha=(1-s.pop)*0.7;
    ctx.strokeStyle='#E8B45C'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.arc(s.x,s.y,10+s.pop*30,0,TAU); ctx.stroke();
    ctx.restore(); return;
  }
  const b=0.5+0.5*Math.sin(t*2.2+s.ph), a=s.ph+t*0.6, k=VS();
  ctx.save();
  ctx.translate(s.x,s.y); ctx.rotate(a); ctx.scale(k,k);
  // éclat : étincelle grave, volontairement différente d'un astre plein
  ctx.strokeStyle='rgba(232,180,92,'+(0.7+0.3*b).toFixed(2)+')'; ctx.lineWidth=1.25;
  ctx.beginPath();
  ctx.moveTo(0,-9.5); ctx.lineTo(3,-3); ctx.lineTo(9.5,0); ctx.lineTo(3,3);
  ctx.lineTo(0,9.5); ctx.lineTo(-3,3); ctx.lineTo(-9.5,0); ctx.lineTo(-3,-3);
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle='rgba(242,233,216,.45)'; ctx.lineWidth=0.9;
  ctx.beginPath();
  ctx.moveTo(0,-14.5); ctx.lineTo(0,-11.5); ctx.moveTo(0,11.5); ctx.lineTo(0,14.5);
  ctx.moveTo(-14.5,0); ctx.lineTo(-11.5,0); ctx.moveTo(11.5,0); ctx.lineTo(14.5,0);
  ctx.stroke();
  ctx.fillStyle='rgba(255,240,210,.92)';
  ctx.beginPath(); ctx.arc(0,0,1.6,0,TAU); ctx.fill();
  ctx.restore();
}

function drawPortal(t){
  const P=S.portal, pulse=0.5+0.5*Math.sin(t*1.7);
  ctx.save();
  const g=ctx.createRadialGradient(P.x,P.y,2,P.x,P.y,P.r*2.5);
  g.addColorStop(0,'rgba(111,214,200,'+(0.26+0.12*pulse).toFixed(3)+')');
  g.addColorStop(1,'rgba(111,214,200,0)');
  ctx.fillStyle=g; ctx.beginPath(); ctx.arc(P.x,P.y,P.r*2.5,0,TAU); ctx.fill();

  ctx.translate(P.x,P.y);
  ctx.rotate(P.spin);
  ctx.strokeStyle='rgba(111,214,200,.85)'; ctx.lineWidth=1.4*US();
  ctx.beginPath(); ctx.arc(0,0,P.r,0,TAU); ctx.stroke();
  ctx.setLineDash([4,9]); ctx.lineDashOffset=t*14;
  ctx.strokeStyle='rgba(232,242,238,.5)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.arc(0,0,P.r*0.72,0,TAU); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle='rgba(111,214,200,.45)';
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a)*(P.r+5),Math.sin(a)*(P.r+5));
    ctx.lineTo(Math.cos(a)*(P.r+11),Math.sin(a)*(P.r+11));
    ctx.stroke();
  }
  ctx.rotate(-P.spin);
  ctx.globalAlpha=0.2+0.25*pulse; ctx.strokeStyle='#F2E9D8'; ctx.lineWidth=0.9;
  ctx.beginPath(); ctx.arc(0,0,P.r*0.30,0,TAU); ctx.stroke();
  ctx.restore(); ctx.globalAlpha=1;
}

function drawAim(t){
  const sh=S.ship;
  const dx=S.pointer.x-sh.x, dy=S.pointer.y-sh.y;
  const len=Math.hypot(dx,dy);
  if(len<6) return;
  const p=Math.min(len,PULL_MAX)/PULL_MAX;
  const sp=V_MIN+p*(V_MAX-V_MIN);
  const vx=dx/len*sp, vy=dy/len*sp;

  // ligne de visée
  ctx.save();
  const ku=US();
  ctx.setLineDash([3*ku,6*ku]); ctx.strokeStyle='rgba(242,233,216,.32)'; ctx.lineWidth=ku;
  ctx.beginPath(); ctx.moveTo(sh.x,sh.y); ctx.lineTo(S.pointer.x,S.pointer.y); ctx.stroke();
  ctx.setLineDash([]);

  // jauge de puissance
  ctx.strokeStyle='rgba(232,180,92,.9)'; ctx.lineWidth=2*ku;
  ctx.beginPath(); ctx.arc(sh.x,sh.y,SHIP_R+9*ku,-Math.PI/2,-Math.PI/2+TAU*p); ctx.stroke();
  ctx.restore();

  // trajectoire prévue
  const {pts,hit}=predict(vx,vy,150);
  for(let i=0;i<pts.length;i+=2){
    const k=i/2, a=Math.max(0,0.92-k*0.0075);
    ctx.globalAlpha=a*0.55; ctx.fillStyle='#04070F';
    ctx.fillRect(pts[i]-1.7*ku,pts[i+1]-1.7*ku,3.4*ku,3.4*ku);
    ctx.globalAlpha=a;
    ctx.fillStyle = (hit && i>=pts.length-6) ? (hit.type==='gate'?'#6FD6C8':'#FF7A4D') : '#CFE6FF';
    ctx.fillRect(pts[i]-ku,pts[i+1]-ku,2*ku,2*ku);
  }
  ctx.globalAlpha=1;
  if(hit){
    const col = hit.type==='impact' ? '#FF7A4D' : hit.type==='gate' ? '#6FD6C8' : '#F2E9D8';
    ctx.save();
    ctx.translate(hit.x,hit.y);
    ctx.strokeStyle=col; ctx.globalAlpha=hit.type==='out'?0.35:0.9; ctx.lineWidth=1.1;
    if(hit.type==='impact'){
      // réticule d'impact prévu : cercle pointillé + amorces de croix
      ctx.setLineDash([2.5,3]);
      ctx.beginPath(); ctx.arc(0,0,9,0,TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      for(let i=0;i<4;i++){ const a=i*Math.PI/2+Math.PI/4;
        ctx.moveTo(Math.cos(a)*5,Math.sin(a)*5); ctx.lineTo(Math.cos(a)*12,Math.sin(a)*12); }
      ctx.stroke();
      ctx.globalAlpha=0.75;
      ctx.fillStyle=col; ctx.beginPath(); ctx.arc(0,0,1.7,0,TAU); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0,0,8,0,TAU); ctx.stroke();
      ctx.globalAlpha=0.5;
      ctx.beginPath(); ctx.arc(0,0,13,0,TAU); ctx.stroke();
    }
    ctx.restore();
  } else {
    // fin de course hors obstacle : capuchon ouvert sur le dernier point prévu
    const m=pts.length;
    if(m>=2){
      ctx.save();
      ctx.translate(pts[m-2],pts[m-1]);
      ctx.globalAlpha=0.45; ctx.strokeStyle='#F2E9D8'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.arc(0,0,5,0,TAU); ctx.stroke();
      ctx.restore();
    }
  }
}

function drawTrail(){
  // le passé est chaud (or → braise), le futur est froid (points papier) : lecture immédiate
  const n=S.trail.length/3;
  for(let i=1;i<n;i++){
    const k=i/n;
    const spv=Math.min(1,S.trail[i*3]/520);
    ctx.globalAlpha=0.22+0.58*k;
    ctx.strokeStyle = spv>0.62 ? '#E8B45C' : spv>0.34 ? '#FF9A5E' : '#FF7A4D';
    ctx.lineWidth=0.5+k*2.1;
    ctx.beginPath();
    ctx.moveTo(S.trail[(i-1)*3],S.trail[(i-1)*3+1]);
    ctx.lineTo(S.trail[i*3],S.trail[i*3+1]);
    ctx.stroke();
  }
  ctx.globalAlpha=1;
}

function drawShip(t){
  if(S.phase==='done' || S.phase==='dead') return;
  const sh=S.ship;
  let ang;
  if(S.phase==='fly'||S.phase==='cleared') ang=Math.atan2(sh.vy,sh.vx);
  else if(S.dragging) ang=Math.atan2(S.pointer.y-sh.y,S.pointer.x-sh.x);
  else ang=Math.atan2(S.portal.y-sh.y,S.portal.x-sh.x);

  const sc = S.phase==='cleared' ? Math.max(0.1,1-sh.inPortal) : 1;
  const kv = VS()*sc;
  ctx.save();
  ctx.translate(sh.x,sh.y); ctx.rotate(ang); ctx.scale(kv,kv);

  // lueur
  ctx.globalAlpha=0.2; ctx.fillStyle='#F2E9D8';
  ctx.beginPath(); ctx.arc(0,0,SHIP_R*2.4,0,TAU); ctx.fill();
  ctx.globalAlpha=1;

  // silhouette de sonde : flèche + panneaux
  ctx.fillStyle='#F2E9D8';
  ctx.beginPath();
  ctx.moveTo(SHIP_R*1.7,0); ctx.lineTo(-SHIP_R*0.9,SHIP_R*0.72); ctx.lineTo(-SHIP_R*0.45,0); ctx.lineTo(-SHIP_R*0.9,-SHIP_R*0.72);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle='#E8B45C'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(-SHIP_R*0.2,-SHIP_R*1.5); ctx.lineTo(-SHIP_R*0.2,SHIP_R*1.5); ctx.stroke();
  ctx.fillStyle='rgba(111,214,200,.8)';
  ctx.fillRect(-SHIP_R*0.5,-SHIP_R*1.9,0.9,0.9);

  if(S.phase==='fly'){
    const f=0.7+Math.random()*0.5;
    ctx.globalAlpha=0.75; ctx.fillStyle='#FF7A4D';
    ctx.beginPath(); ctx.moveTo(-SHIP_R*0.9,0); ctx.lineTo(-SHIP_R*(1.4+ f*1.6),0); ctx.lineTo(-SHIP_R*0.9,SHIP_R*0.4); ctx.closePath(); ctx.fill();
    ctx.globalAlpha=1;
  }
  ctx.restore();

  // halo de recharge au repos
  if(S.phase==='aim'){
    ctx.save();
    ctx.globalAlpha=0.28+0.16*Math.sin(t*3);
    ctx.strokeStyle='#E8B45C'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.arc(sh.x,sh.y,SHIP_R+7*US(),0,TAU); ctx.stroke();
    ctx.restore(); ctx.globalAlpha=1;
  }
}

function drawParticles(){
  for(const p of S.particles){
    if(p.kind==='ring'){
      const k=1-p.t/p.T;
      ctx.globalAlpha=(1-k)*0.55; ctx.strokeStyle=p.c; ctx.lineWidth=1.1;
      ctx.beginPath(); ctx.arc(p.x,p.y,mix(p.r0,p.r1,k),0,TAU); ctx.stroke();
    } else {
      const k=Math.max(0,p.t/p.T);
      ctx.globalAlpha=k; ctx.fillStyle=p.c;
      ctx.beginPath(); ctx.arc(p.x,p.y,p.r*k,0,TAU); ctx.fill();
    }
  }
  ctx.globalAlpha=1;
}

function drawMsg(vw,vh){
  // libellé d'échec : projeté en écran, toujours lisible
  const sx=clamp(S.ox+S.ship.x*S.scale, 96, vw-96);
  const sy=clamp(S.oy+S.ship.y*S.scale+34, 40, vh-30);
  ctx.save();
  ctx.textAlign='center'; ctx.textBaseline='middle';
  ctx.font='500 11px "IBM Plex Mono", ui-monospace, monospace';
  const w=ctx.measureText(S.msg.toUpperCase()).width+18;
  ctx.fillStyle='rgba(6,9,20,.78)';
  ctx.fillRect(sx-w/2,sy-11,w,22);
  ctx.strokeStyle='rgba(255,122,77,.5)'; ctx.lineWidth=1;
  ctx.strokeRect(sx-w/2,sy-11,w,22);
  ctx.fillStyle='#FF7A4D';
  ctx.fillText(S.msg.toUpperCase(), sx, sy+0.5);
  ctx.restore();
}

function vignette(){
  const w=cv.width/S.dpr,h=cv.height/S.dpr;
  const g=ctx.createRadialGradient(w/2,h/2,Math.min(w,h)*0.32,w/2,h/2,Math.max(w,h)*0.78);
  g.addColorStop(0,'rgba(7,11,23,0)'); g.addColorStop(1,'rgba(4,6,14,.72)');
  ctx.fillStyle=g; ctx.fillRect(0,0,w,h);
}

/* ── 5. voile, son, amorçage ──────────────────────────────── */
/* ── HUD ──────────────────────────────────────────────────── */
function hud(){
  el.sector.textContent = pad2(S.sector+1)+'/'+pad2(SECTORS.length);
  el.shards.textContent = S.shards.filter(s=>s.got).length+'\u2009/\u20093';
  el.launches.textContent = String(S.launches);
}

/* ── voile ────────────────────────────────────────────────── */
function veil(eyebrow,title,bodyHTML,actions){
  el.vEye.textContent=eyebrow;
  el.vTitle.innerHTML=title;
  el.vBody.innerHTML=bodyHTML;
  el.vActions.innerHTML='';
  actions.forEach((a,i)=>{
    const b=document.createElement('button');
    b.type='button';
    b.className='btn'+(a.ghost?' ghost':'');
    b.textContent=a.label;
    b.onclick=()=>{ sfx.tick(); a.run(); };
    el.vActions.appendChild(b);
    if(i===0) b.focus({preventScroll:true});
  });
  el.veil.hidden=false;
  stage.classList.add('over');
}
function hideVeil(){ el.veil.hidden=true; stage.classList.remove('over'); }

function introVeil(){
  const saved=+ (localStorage.getItem('orbite.sector')||0);
  const acts=[{label: saved>0 ? 'Secteur '+ROMAN[saved] : 'Commencer', run:()=>{ start(saved||0); }}];
  if(saved>0) acts.push({label:'Reprendre au début', ghost:true, run:()=>start(0)});
  veil('manuel de vol', 'Orbite',
    '<p>Tu guides une sonde sans moteur. Une impulsion, puis la gravité fait tout le travail&nbsp;: elle courbe la trajectoire autour des astres, ou la précipite dessus.</p>'+
    '<ul class="rules">'+
    '<li><span>1</span><div><b>Glisse</b> depuis la sonde pour fixer le cap et la puissance. Les points blancs prédisent la trajectoire.</div></li>'+
    '<li><span>2</span><div><b>Relâche</b> pour lancer. Raté&nbsp;? La sonde repart du même point, le secteur reste intact.</div></li>'+
    '<li><span>3</span><div>Traverse le <b>portail</b>. Récupère les trois <b>éclats</b> d\'or avant d\'y entrer pour un secteur parfait.</div></li>'+
    '</ul>', acts);
}

function showResult(){
  const got=S.shards.filter(s=>s.got).length;
  const last=S.sector===SECTORS.length-1;
  if(got>(S.secBest[S.sector]||0)) S.secBest[S.sector]=got;
  S.totalShards=S.secBest.reduce((a,b)=>a+b,0);
  if(got===3 && !S.best.includes(S.sector)) S.best.push(S.sector);
  const body='<p>'+(got===3
      ? 'Trajectoire nette, trois éclats, portail franchi. Secteur parfait.'
      : 'Portail franchi avec <b>'+got+' éclat'+(got===2?'s':'')+' sur 3</b>. Le total se joue à la reprise.')+'</p>'+
    '<div class="scoreline">'+
      '<div><span class="k">éclats</span><span class="v gold">'+got+' / 3</span></div>'+
      '<div><span class="k">lancers</span><span class="v">'+S.launches+'</span></div>'+
      '<div><span class="k">cumul</span><span class="v teal">'+S.totalShards+' / '+(SECTORS.length*3)+'</span></div>'+
    '</div>';
  S.phase='done';
  veil('secteur '+ROMAN[S.sector]+' · franchi', sectTitle(),
    body,
    last
      ? [{label:'Bilan', run:finalVeil},{label:'Rejouer le secteur',ghost:true,run:()=>start(S.sector)}]
      : [{label:'Secteur '+ROMAN[S.sector+1], run:()=>start(S.sector+1)},
         {label:'Rejouer pour les 3 éclats',ghost:true,run:()=>start(S.sector)}]);
}

function sectTitle(){
  const n=SECTORS[S.sector].name.split(' · ')[1]||'';
  return ROMAN[S.sector]+' <em>'+n+'</em>';
}

function finalVeil(){
  const perfect=S.best.length;
  veil('mission achevée','Tu sors du champ',
    '<p>Huit orbites tenues. Le champ gravitationnel ne t\'attire plus.</p>'+
    '<div class="scoreline">'+
      '<div><span class="k">éclats d\'or</span><span class="v gold">'+S.totalShards+' / '+(SECTORS.length*3)+'</span></div>'+
      '<div><span class="k">lancers</span><span class="v">'+S.totalLaunches+'</span></div>'+
      '<div><span class="k">secteurs purs</span><span class="v teal">'+perfect+' / '+SECTORS.length+'</span></div>'+
    '</div>',
    [{label:'Rejouer la mission',run:()=>start(0)},{label:'Revoir le manuel',ghost:true,run:introVeil}]);
}

function start(i){
  S.totalShards = i===0 ? 0 : S.totalShards;
  if(i===0){ S.totalLaunches=0; S.best=[]; }
  hideVeil();
  loadSector(i);
  const saved=+(localStorage.getItem('orbite.sector')||0);
  if(i>saved) localStorage.setItem('orbite.sector',String(i));
}

/* ── son ──────────────────────────────────────────────────── */
const sfx = (function(){
  let A=null;
  function ac(){ if(!A){ try{ A=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ A=null; } } return A; }
  function tone(f,dur,type,gain,to){
    if(S.muted) return; const c=ac(); if(!c) return;
    const o=c.createOscillator(), g=c.createGain();
    o.type=type||'sine'; o.frequency.setValueAtTime(f,c.currentTime);
    if(to) o.frequency.exponentialRampToValueAtTime(Math.max(30,to),c.currentTime+dur);
    g.gain.setValueAtTime(0.0001,c.currentTime);
    g.gain.exponentialRampToValueAtTime(gain||0.05,c.currentTime+0.012);
    g.gain.exponentialRampToValueAtTime(0.0001,c.currentTime+dur);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime+dur+0.02);
  }
  function noise(dur,gain,f){
    if(S.muted) return; const c=ac(); if(!c) return;
    const n=c.sampleRate*dur, b=c.createBuffer(1,n,c.sampleRate), d=b.getChannelData(0);
    for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
    const s=c.createBufferSource(); s.buffer=b;
    const bp=c.createBiquadFilter(); bp.type='lowpass'; bp.frequency.value=f||700;
    const g=c.createGain(); g.gain.value=gain||0.06;
    s.connect(bp); bp.connect(g); g.connect(c.destination); s.start();
  }
  return {
    aim(){ tone(880,0.05,'triangle',0.012); },
    tick(){ tone(1320,0.06,'triangle',0.02); },
    launch(p){ tone(180+p*160,0.34,'sine',0.05,60); noise(0.14,0.03,1400); },
    pick(){ tone(1180,0.1,'triangle',0.04,1760); setTimeout(()=>tone(1760,0.09,'triangle',0.025),70); },
    crash(how){ noise(0.5,0.09,how==='vide'?420:900); tone(90,0.5,'sine',0.05,44); },
    wall(){ tone(250,0.1,'triangle',0.022,150); },
    win(){ [0,90,180,300].forEach((d,i)=>setTimeout(()=>tone([523,659,784,1047][i],0.4,'sine',0.045),d)); },
    resume(){ const c=ac(); if(c&&c.state==='suspended') c.resume(); }
  };
})();

function toggleMute(){
  S.muted=!S.muted;
  el.mute.setAttribute('aria-pressed',String(S.muted));
  el.mute.title = S.muted ? 'Rendre le son (M)' : 'Couper le son (M)';
  if(!S.muted) sfx.tick();
}
el.mute.addEventListener('click',toggleMute);
el.retry.addEventListener('click',()=>{ if(S.phase==='idle') return; sfx.tick(); loadSector(S.sector); });

/* ── boucle ───────────────────────────────────────────────── */
let prev=performance.now();
function frame(now){
  const dt=Math.min(0.05,(now-prev)/1000);
  prev=now;
  if(!el.veil.hidden) { render(); requestAnimationFrame(frame); return; }
  step(dt);
  render();
  requestAnimationFrame(frame);
}

/* ── amorçage ─────────────────────────────────────────────── */
let rq=false;
function queueResize(){
  if(rq) return; rq=true;
  const go=()=>{ rq=false; resize(); };
  if(window.requestAnimationFrame) requestAnimationFrame(go); else setTimeout(go,16);
}
window.addEventListener('resize',queueResize);
window.addEventListener('orientationchange',()=>setTimeout(resize,140));
if(document.fonts && document.fonts.ready) document.fonts.ready.then(resize);
window.addEventListener('load',resize);
// le bloc du bas change de hauteur (polices, width) : on recalcule l'arène après coup
if(window.ResizeObserver){
  const ro=new ResizeObserver(queueResize);
  const f=document.getElementById('foot'), hd=document.querySelector('.hud');
  if(f) ro.observe(f);
  if(hd) ro.observe(hd);
}
document.addEventListener('pointerdown',()=>sfx.resume(),{once:true});
resize();
seedSky();
S.phase='idle';
loadSector(0);
S.phase='idle';
introVeil();
requestAnimationFrame(frame);
