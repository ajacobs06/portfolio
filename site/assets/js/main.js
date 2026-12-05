/* ajacobs.dev: progressive enhancement. The page's text reads without this file. */
(() => {
"use strict";
document.documentElement.classList.add("js");
const $=(s,el=document)=>el.querySelector(s),$$=(s,el=document)=>Array.from(el.querySelectorAll(s));
const still=matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- sliding highlights ---------- */
function slider(box,items,tone,rest){
  box.classList.add("slide");
  const ind=document.createElement("span");ind.className="ind "+tone;ind.setAttribute("aria-hidden","true");box.append(ind);
  let over=null,shown=false;
  function move(){
    let t=over||rest();
    if(t&&!t.offsetWidth)t=null;
    items.forEach(i=>i.classList.toggle("on",i===t));
    if(!t){ind.style.opacity="0";shown=false;return}
    if(!shown)ind.style.transition="opacity .2s"; /* appear in place, don't travel in from an old spot */
    ind.style.width=t.offsetWidth+"px";ind.style.height=t.offsetHeight+"px";ind.style.transform=`translate(${t.offsetLeft}px,${t.offsetTop}px)`;
    if(!shown){void ind.offsetWidth;ind.style.transition="";shown=true}
    ind.style.opacity="1";
  }
  items.forEach(i=>{
    i.addEventListener("pointerenter",()=>{over=i;move()});
    i.addEventListener("focus",()=>{over=i;move()});
    i.addEventListener("blur",()=>{over=null;move()});
    i.addEventListener("click",()=>setTimeout(move));
  });
  box.addEventListener("pointerleave",()=>{over=null;move()});
  addEventListener("resize",move);move();
  return move;
}
const navItems=$$("nav > a"),navCv=navItems.find(a=>a.classList.contains("btn"));
const navLinks=navItems.filter(a=>a!==navCv);
function currentLink(){
  if(scrollY<120)return null;
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-4)return navLinks[navLinks.length-1];
  let hit=null;
  navLinks.forEach(a=>{const el=$(a.hash);if(el&&el.getBoundingClientRect().top<innerHeight*.45)hit=a});
  return hit;
}
const navMove=slider($("nav"),navItems,"blue",currentLink);
addEventListener("scroll",navMove,{passive:true});
$$("main .ctas").forEach(c=>{const a=Array.from(c.children);slider(c,a,"blue",()=>a[0])});

/* ---------- project filter ---------- */
const cards=$$(".card"),filters=$$(".seg button");
function layout(){const v=cards.filter(c=>!c.hidden);cards.forEach(c=>c.classList.remove("full"));if(v.length%2)v[0].classList.add("full")}
filters.forEach(b=>b.addEventListener("click",()=>{
  filters.forEach(o=>o.setAttribute("aria-pressed",String(o===b)));
  cards.forEach(c=>{c.hidden=b.dataset.f!=="all"&&c.dataset.g!==b.dataset.f});
  layout();
}));
layout();
slider($(".seg"),filters,"white",()=>$('.seg button[aria-pressed="true"]'));

/* ---------- breakdown panel ---------- */
const sheet=$("#sheet");let from=null,opener=null,closing=false;
const delta=()=>{const a=from.getBoundingClientRect(),b=sheet.getBoundingClientRect();return `translate(${a.left+a.width/2-b.left-b.width/2}px,${a.top+a.height/2-b.top-b.height/2}px) scale(${a.width/b.width},${a.height/b.height})`};
$$("[data-open]").forEach(el=>el.addEventListener("click",()=>{
  const src=document.getElementById(el.dataset.open);if(!src||!sheet.showModal)return;
  from=el.closest(".card,.row");opener=el;
  sheet.innerHTML='<div class="grab"></div><button type="button" class="x" aria-label="Close">×</button>';
  sheet.append(...Array.from(src.childNodes,n=>n.cloneNode(true)));
  sheet.setAttribute("aria-label",$("h3",sheet).textContent);
  const demos=$$("[data-demo]",sheet);sheet.classList.toggle("wide",demos.length>0);
  sheet.showModal();sheet.scrollTop=0;document.body.classList.add("open");
  demos.forEach(mount);
  if(el.classList.contains("try")&&demos.length)demos[0].scrollIntoView({block:"start"});
  if(!still.matches)sheet.animate([{transform:delta(),opacity:.3},{transform:"none",opacity:1}],{duration:460,easing:"cubic-bezier(.22,1.12,.36,1)"});
}));
/* A live demo loads only while its panel is open: it keeps running until the panel closes. */
function mount(box){
  const f=document.createElement("iframe");f.title=box.dataset.title;
  f.addEventListener("load",()=>f.contentWindow.addEventListener("keydown",e=>{if(e.key==="Escape")close()}));
  f.src=box.dataset.demo;box.append(f);
}
const unmount=()=>$$("[data-demo]",sheet).forEach(box=>box.replaceChildren());
function done(){unmount();sheet.close();closing=false;if(opener)opener.focus({preventScroll:true})}
function close(){
  if(closing||!sheet.open)return;
  document.body.classList.remove("open");
  if(still.matches)return done();
  closing=true;
  sheet.animate([{transform:"none",opacity:1},{transform:delta(),opacity:0}],{duration:260,easing:"cubic-bezier(.4,0,.2,1)"}).onfinish=done;
}
const outside=e=>{const r=sheet.getBoundingClientRect();return e.target===sheet&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)};
let pressedOutside=false;
sheet.addEventListener("pointerdown",e=>{pressedOutside=outside(e)});
sheet.addEventListener("click",e=>{if(e.target.closest(".x")||(pressedOutside&&outside(e)))close()});
sheet.addEventListener("cancel",e=>{e.preventDefault();close()});
sheet.addEventListener("close",()=>{unmount();document.body.classList.remove("open");closing=false});

/* ---------- hosting graph ---------- */
const cv=$("#map"),g=cv&&cv.getContext("2d");
if(!g)return;
const COLS=["pi3a","k3s-server","pi3b"],X=[.18,.5,.82];
const N=[["Cloudflare","edge",.5,.07],["cloudflared","tunnel",.28,.27],["cloudflared","tunnel",.72,.27],["Traefik","ingress",.5,.45]]
  .concat(X.map((x,i)=>["nginx pod",String(i+1),x,.65]),X.map((x,i)=>[COLS[i],"node",x,.85]));
const L=[[0,1],[0,2],[1,3],[2,3],[3,4],[3,5],[3,6],[4,7],[5,8],[6,9]];
const heat=N.map(()=>0);let packets=[],tunnel=1,onScreen=true,raf=0;

/* The layout is one site pod per node. Each pod that answers takes a column: its reported
   node's if that is still free, otherwise the next free one. */
const seats=new Map();
function seat(pod,node){
  if(seats.has(pod))return seats.get(pod);
  if(seats.size>=3)seats.clear(); /* pods were replaced by a new rollout */
  const taken=new Set(seats.values());
  let col=COLS.indexOf(node);
  if(col<0||taken.has(col))col=[1,0,2].find(c=>!taken.has(c));
  seats.set(pod,col);return col;
}
function draw(){
  const w=cv.clientWidth,h=cv.clientHeight,r=devicePixelRatio||1,now=performance.now();
  if(cv.width!==Math.round(w*r)||cv.height!==Math.round(h*r)){cv.width=Math.round(w*r);cv.height=Math.round(h*r)}
  g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);
  const Q=N.map(n=>[w*n[2],h*n[3]]);
  g.lineWidth=1.3;L.forEach(([a,b])=>{g.strokeStyle="rgba(0,113,227,.26)";g.beginPath();g.moveTo(...Q[a]);g.lineTo(...Q[b]);g.stroke()});
  packets.forEach(k=>{
    const t=(now-k.start)/420,i=Math.floor(t);if(i<0||i>=4)return;
    const a=Q[k.path[i]],b=Q[k.path[i+1]],f=t-i,x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f;
    heat[k.path[i]]=Math.max(heat[k.path[i]],1-f);if(f>.85)heat[k.path[i+1]]=1;
    g.strokeStyle="rgba(0,184,148,.95)";g.lineWidth=2.6;g.beginPath();g.moveTo(...a);g.lineTo(x,y);g.stroke();
    g.shadowColor="#00c49a";g.shadowBlur=18;g.fillStyle="#00a884";g.beginPath();g.arc(x,y,5.5,0,7);g.fill();g.shadowBlur=0;
  });
  N.forEach((n,i)=>{
    const [x,y]=Q[i],q=heat[i];
    g.shadowColor=q>.1?"#00c49a":"rgba(0,113,227,.55)";g.shadowBlur=14+30*q;g.fillStyle=q>.1?`rgba(0,184,148,${.65+.35*q})`:"#0a84ff";
    g.beginPath();g.arc(x,y,8+5*q,0,7);g.fill();g.shadowBlur=0;
    g.textAlign="center";g.fillStyle="#1d1d1f";g.font="600 13px -apple-system,'Segoe UI',sans-serif";g.fillText(n[0],x,y+28);
    g.fillStyle="rgba(60,60,67,.75)";g.font="11px -apple-system,'Segoe UI',sans-serif";g.fillText(n[1],x,y+43);
    if(!still.matches)heat[i]*=.94;
  });
  packets=packets.filter(k=>now-k.start<1800);
}
function loop(){raf=0;draw();if(onScreen&&!document.hidden&&(packets.length||heat.some(v=>v>.01))&&!still.matches)raf=requestAnimationFrame(loop)}
function wake(){if(!raf)raf=requestAnimationFrame(loop)}

const readout=$("#readout"),idle=readout.textContent;
let inFlight=false;
let lastPing=-Infinity;
function ping(){
  const t0=performance.now();
  if(inFlight||t0-lastPing<2000)return; /* one trail at a time: a trail takes about 1.7s to reach its node */
  lastPing=t0;inFlight=true;
  const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),8000);
  fetch("/served-by",{cache:"no-store",signal:stop.signal}).then(r=>r.ok?r.json():null).then(d=>{
    if(!d||!d.node||!d.pod||d.node.includes("$")){readout.textContent=idle;return}
    const ms=Math.max(1,Math.round(performance.now()-t0)),col=seat(d.pod,d.node);
    tunnel=tunnel===1?2:1; /* the browser cannot tell which replica carried it, so no text claims one */
    const path=[0,tunnel,3,4+col,7+col];
    if(still.matches){heat.fill(0);path.forEach(i=>{heat[i]=1})}else packets.push({path,start:performance.now()});
    const b=t=>{const e=document.createElement("b");e.textContent=t;return e};
    readout.textContent="";readout.append(b(ms+" ms"),", answered by ",b("pod "+d.pod.split("-").pop())," on ",b(COLS[col]));
    wake();
  }).catch(()=>{readout.textContent=idle}).finally(()=>{clearTimeout(timer);inFlight=false});
}
const poll=()=>{if(onScreen&&!document.hidden)ping()};
if("IntersectionObserver" in window)new IntersectionObserver(es=>{onScreen=es[0].isIntersecting;if(onScreen)wake()}).observe(cv);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){poll();wake()}});
addEventListener("resize",wake);
wake();ping();setInterval(poll,4000);
})();
