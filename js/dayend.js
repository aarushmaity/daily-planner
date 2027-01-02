// The end of the day (doc N, build step 9).
// 1. The day-complete animation: when the last of today's tasks is finished in focus, the timer slides away,
//    today's nodes are pulled into an orb that flies into the web of completed days, the web glows, a new day
//    node appears, the view rises into the stars and "daily tasks completed" writes itself. Then: Finish for the
//    day / Get ahead. Ported from the approved prototype (Test 13, anim/proto.html).
// 2. Finish for the day: a whoosh, then the camera slides down to the cottage on the night hills, the relax
//    text lives in the sky, and the relax playlists are three little constellations. Ported from the approved
//    Finish prototype (Test 17, finish/src.html).
// 3. Back to Today: Today rises from the bottom edge and keeps the warm "Done for today" banner until 4 AM.
// The motion code inside makeComplete/makeFinish is the prototypes' own, adapted to real data.
import GLY from './dayglyphs.js';
import { colorsOf } from './subjects.js';
import { impact, whoosh, soundOn, setSound } from './sound.js';

export const RELAX_PLAYLISTS = [['Cozy Jazz', '37i9dQZF1DWTr1aQUUVrXx', '#F6D49A'], ['≈ Malcolm Todd', '5ZQ1y8vnpD90z5DsiCUmKn', '#F4C7B8'], ['🦋', '7KJzAuzRI00UjzomJvedKs', '#D9CFF2']];
export const MSGS = ['Go relax. You earned it.', 'Nothing else is due tonight. Really.', 'Close the laptop. The list will still be here tomorrow.',
    "Good day's work. Go do something that isn't work.", 'The plan held. Go enjoy the rest of it.', 'Done is done. Go rest.',
    'Tomorrow-you will thank today-you.', 'Go play something.', "You did what you said you would. That's the whole trick.",
    'Log off and go be a person for a while.'];

// the planner's day runs until 4 AM (doc N): finishing at 1 AM still counts for the day before
import { plannerDay } from './day.js';
export { plannerDay };
const DONE_KEY = 'planner.dayDone', WEB_KEY = 'planner.webDays', MSG_KEY = 'planner.relaxOrder';
export const dayIsDone = () => { try { return localStorage.getItem(DONE_KEY) === plannerDay(); } catch { return false; } };

// a new relax message each night, with no repeats until all of them have shown
function nextMessage() {
    let st;
    try { st = JSON.parse(localStorage.getItem(MSG_KEY) || 'null'); } catch { st = null; }
    const today = plannerDay();
    if (st && st.day === today) return st.order[st.i];
    if (!st || !Array.isArray(st.order) || st.i + 1 >= st.order.length) {
        const order = MSGS.map((_, i) => i);
        for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
        st = { order, i: 0, day: today };
    } else st = { ...st, i: st.i + 1, day: today };
    try { localStorage.setItem(MSG_KEY, JSON.stringify(st)); } catch { /* ignore */ }
    return st.order[st.i];
}
export const todaysMessage = () => {
    try { const st = JSON.parse(localStorage.getItem(MSG_KEY) || 'null'); if (st && st.day === plannerDay()) return MSGS[st.order[st.i]]; } catch { /* ignore */ }
    return MSGS[0];
};

export function openSpotify(id) {
    let left = false;
    const onBlur = () => { left = true; };
    window.addEventListener('blur', onBlur, { once: true });
    location.href = `spotify:playlist:${id}`;
    setTimeout(() => { window.removeEventListener('blur', onBlur); if (!left) window.open(`https://open.spotify.com/playlist/${id}`, '_blank', 'noopener'); }, 1200);
}

// ── 1. the day-complete animation (prototype code)
function makeComplete(root, data, hooks) {
    let impacted = false;
    const hintEl = root.querySelector('#de-hint');
    const ORB='#eaf4ff';
    const BEATS=[['slide','Slide away',1.0],['orb','Orb appears',1.0],['pull','Pull in',2.8],['settle','Settle',1.5],['fly','Fly left',1.8],['recede','Into the distance',1.6],['approach','Web and drop',2.0],['impact','Impact and glow',2.2],['rise','Rise to the stars',2.4],['write','Write title',2.8],['options','Options',1.0]];
    const cv=root.querySelector('canvas'),ctx=cv.getContext('2d');
    let W=0,H=0,DPR=1;
    function size(){DPR=Math.min(2,window.devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*DPR;cv.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0);}


    function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
    const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
    const lerp=(a,b,t)=>a+(b-a)*t;
    const eIO=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    const eOut=t=>1-Math.pow(1-t,3);
    const eIn=t=>t*t*t;
    function hex(c){const n=parseInt(c.slice(1),16);return[n>>16&255,n>>8&255,n&255];}
    function mix(a,b,t){const A=hex(a),B=hex(b);return`rgb(${A.map((v,i)=>Math.round(lerp(v,B[i],t))).join(',')})`;}
    function rgba(c,a){const A=hex(c);return`rgba(${A[0]},${A[1]},${A[2]},${a})`;}

    let starts={},TOTAL=0;
    function timeline(){let t=0;starts={};for(const b of BEATS){starts[b[0]]={s:t,d:b[2],e:t+b[2]};t+=b[2];}
      const w=starts.write,o=starts.options;w.s=starts.rise.s+0.4*starts.rise.d;w.e=w.s+w.d;o.s=w.e-0.3;o.e=o.s+o.d;
      TOTAL=Math.max(o.e,starts.rise.e);}
    function P(k,t){const b=starts[k];return clamp((t-b.s)/b.d);}

    let today=[],web=null,stars=[],lines=[];
    function build(){
      const r=rng(7);
      today=[];
      const cols=data.colors.length?data.colors:['#eaf4ff'];
      for(let i=0;i<cols.length;i++){
        today.push({c:cols[i],bx:0.56+r()*0.38,by:0.14+r()*0.72,ph:r()*6.28,ph2:r()*6.28,rad:6+r()*3,ord:r()});
      }
      const dist=n=>Math.hypot((n.bx-0.75)*W,(n.by-0.5)*H);const order=today.map((n,i)=>i).sort((a,b)=>dist(today[a])-dist(today[b]));
      order.forEach((idx,k)=>today[idx].k=k);
      // the web: one node per fully completed past day, sized by how many tasks it held (doc N)
      const past=data.past||[],nP=past.length;
      const r2=rng(11),nodes=[{x:0,z:0,hub:true,ph:0}];
      let tries=0;
      while(nodes.length<nP+1&&tries<20000){
        tries++;const a=r2()*6.283,rr=Math.pow(r2(),0.75)*1.55+0.1;const x=Math.cos(a)*rr,z=Math.sin(a)*rr*0.9;
        if(nodes.every(n=>(n.x-x)**2+(n.z-z)**2>(n.hub?0.05:0.028))){const d=past[nodes.length-1];nodes.push({x,z,ph:r2()*6.28,s:Math.min(1.6,0.5+(d?.n||3)*0.1)});}
      }
      const edges=new Set();
      nodes.forEach((n,i)=>{const rr=Math.hypot(n.x,n.z),k=n.hub?7:rr<0.8?4:3;const near=nodes.map((m,j)=>[j,(m.x-n.x)**2+(m.z-n.z)**2]).filter(v=>v[0]!==i).sort((a,b)=>a[1]-b[1]).slice(0,k);near.forEach(([j])=>edges.add(i<j?i+'-'+j:j+'-'+i));});
      const E=[...edges].map(s=>s.split('-').map(Number));
      const adj=nodes.map(()=>[]);E.forEach(([a,b])=>{adj[a].push(b);adj[b].push(a);});
      const hop=nodes.map(()=>Infinity);hop[0]=0;const q=[0];while(q.length){const c=q.shift();for(const m of adj[c])if(hop[m]===Infinity){hop[m]=hop[c]+1;q.push(m);}}
      let maxHop=0;hop.forEach((h,i)=>{if(h===Infinity)hop[i]=0;else maxHop=Math.max(maxHop,h);});
      const outer=nodes.map((n,i)=>[i,Math.hypot(n.x,n.z)]).sort((a,b)=>b[1]-a[1]);
      const fresh=[(()=>{
        const a=0.95,rr=1.68;const x=Math.cos(a)*rr,z=Math.sin(a)*rr*0.9;
        const near=nodes.map((m,j)=>[j,(m.x-x)**2+(m.z-z)**2]).sort((p,q)=>p[1]-q[1]).slice(0,3).map(v=>v[0]);
        return{x,z,cols:[...new Set(today.map(n=>n.c))],near,ph:r2()*6.28,s:Math.min(1.7,0.55+today.length*0.1)};
      })()];
      web={nodes,E,hop,maxHop:Math.max(1,maxHop),fresh};
      const r3=rng(5);stars=[];
      for(let i=0;i<200;i++){const r=r3()<.85?0.5+r3()*1.1:1.4+r3()*1.3;stars.push({x:r3(),y:r3(),r,tw:r3()*6.28,sp:0.6+r3()*1.6,big:false,d:0.02+r*0.03});}
      for(let i=0;i<18;i++)stars.push({x:r3(),y:r3(),r:6+r3()*6,tw:r3()*6.28,sp:0.5+r3(),big:true,rot:r3()*1.2,d:0.05+r3()*0.03});
      lines=[];const r4=rng(3);for(let i=0;i<16;i++)lines.push({y:r4(),len:0.06+r4()*0.1,sp:1.4+r4()*1.6,o:r4(),w:1.5+r4()*2.5});
    }

    function todayPos(n,t){return[n.bx*W+18*Math.sin(t*0.6+n.ph),n.by*H+14*Math.cos(t*0.5+n.ph2)];}
    function glowDot(x,y,r,c,a=1,blur=18){ctx.save();ctx.globalAlpha=a;ctx.shadowColor=c;ctx.shadowBlur=blur;ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,6.283);ctx.fill();ctx.restore();}
    function orb(x,y,r,c,glow,a=1){
      if(r<=0)return;ctx.save();ctx.globalAlpha=a;
      const R=r*(1.9+glow*1.15);const g=ctx.createRadialGradient(x,y,r*0.7,x,y,R);g.addColorStop(0,rgba2(c,0.36*glow));g.addColorStop(0.45,rgba2(c,0.12*glow));g.addColorStop(1,rgba2(c,0));
      ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,R,0,6.283);ctx.fill();
      ctx.shadowColor=c;ctx.shadowBlur=r*0.6;ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,6.283);ctx.fill();ctx.restore();
    }
    function rgba2(c,a){if(c[0]==='#')return rgba(c,a);return c.replace('rgb(','rgba(').replace(')',`,${a})`);}

    function cam(t){
      const F0=Math.min(W,H*1.6)*0.85;
      if(t<starts.impact.s){const fl=flight(),v=view(t),hs=toScr(fl.Hw,v);return{hc:1.15,cx:hs[0],cy:hs[1],d:2.3,F:F0*v.z/fl.ze};}
      const pr=eIO(P('rise',t));
      return{hc:lerp(1.15,0.42,pr),cx:0.2*W,cy:lerp(0.74*H,1.35*H,pr),d:2.3,F:F0};
    }
    function proj(x,y,z,c){
      const n=Math.hypot(c.hc,c.d),fy=-c.hc/n,fz=c.d/n,uy=c.d/n,uz=c.hc/n;
      const vy=y-c.hc,vz=z+c.d;const zc=vy*fy+vz*fz;if(zc<0.05)return null;
      const yc=vy*uy+vz*uz;return[c.cx+c.F*x/zc,c.cy-c.F*yc/zc,c.F/zc];
    }
    function star5(x,y,r,rot){ctx.beginPath();for(let i=0;i<10;i++){const a=rot+i*Math.PI/5-Math.PI/2,rr=i%2?r*0.45:r;ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}ctx.closePath();ctx.fill();}

    function drawWeb(t){
      const c=cam(t),imp=t>=starts.impact.s?(t-starts.impact.s):-1,ip=P('impact',t);
      const pts=web.nodes.map(n=>proj(n.x,0.03*Math.sin(t*0.9+n.ph),n.z,c));
      const wave=ip*(web.maxHop+2)-1;
      const glowOf=h=>imp<0?0:Math.exp(-((wave-h)**2)/1.1);
      ctx.save();ctx.lineCap='round';
      for(const [a,b] of web.E){const A=pts[a],B=pts[b];if(!A||!B)continue;const g=glowOf((web.hop[a]+web.hop[b])/2);const s=(A[2]+B[2])/2;
        ctx.strokeStyle=`rgba(234,242,255,${0.55+g*0.45})`;ctx.lineWidth=Math.max(0.8,s*0.0068)*(1+g*0.8);
        if(g>0.05){ctx.shadowColor='#bcd6ff';ctx.shadowBlur=14*g;}else ctx.shadowBlur=0;
        ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.stroke();}
      ctx.restore();
      web.nodes.forEach((n,i)=>{const p=pts[i];if(!p)return;const g=glowOf(web.hop[i]);let r=Math.max(1.5,p[2]*(n.hub?0.075:0.02*n.s));
        let blur=10+g*26;if(n.hub&&imp>=0){r*=1+0.16*Math.exp(-imp/0.35);blur+=18*Math.exp(-imp/0.5);}
        glowDot(p[0],p[1],r*(1+g*0.35),ORB,1,blur);});
      if(imp>=0){
        for(let k=0;k<3;k++){const tt=imp-k*0.22;if(tt<0)continue;const R=tt*1.2,al=clamp(1-tt/1.4)*0.8;if(al<=0)continue;
          ctx.save();ctx.strokeStyle=`rgba(169,200,255,${al})`;ctx.lineWidth=2;ctx.shadowColor='#a9c8ff';ctx.shadowBlur=10;ctx.beginPath();
          for(let s=0;s<=48;s++){const a=s/48*6.283;const p=proj(Math.cos(a)*R,0.02,Math.sin(a)*R,c);if(p)ctx.lineTo(p[0],p[1]);}ctx.stroke();ctx.restore();}
        const fa=clamp((ip-0.72)/0.28);
        const f=web.fresh[0],local=clamp((ip-0.7)/0.3),after=Math.max(0,t-(starts.impact.s+0.7*starts.impact.d));
        if(local>0){const p=proj(f.x,0.03*Math.sin(t*0.9+f.ph),f.z,c);
          if(p){ctx.save();ctx.strokeStyle=`rgba(234,242,255,${0.75*local})`;ctx.lineWidth=Math.max(0.8,p[2]*0.0068);
            for(const j of f.near){const q=pts[j];if(!q)continue;ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(lerp(p[0],q[0],eOut(local)),lerp(p[1],q[1],eOut(local)));ctx.stroke();}ctx.restore();
            const rr=Math.max(4,p[2]*0.028*f.s)*(local<1?1+0.5*Math.sin(local*Math.PI):1),mixA=local*Math.exp(-after/2.2);
            f.cols.forEach((col,k)=>{const a=t*0.9+k*6.283/f.cols.length;glowDot(p[0]+Math.cos(a)*rr*0.7,p[1]+Math.sin(a)*rr*0.5,rr*1.25,col,0.8*mixA,34);});
            glowDot(p[0],p[1],rr,ORB,local,14+20*mixA);}}
      }
      return{c,hub:pts[0]};
    }

    function drawShooting(t){
      const t0=starts.options.s+0.9;if(t<t0)return;
      const r=rng(42);let at=t0;
      for(let k=0;k<400&&at<=t;k++){
        const first=k===0,life=0.75+r()*0.35,sx=first?0.78:0.3+r()*0.65,sy=first?0.06:0.03+r()*0.3,ang=Math.PI*(1.12+r()*0.1),dist=(0.22+r()*0.12)*W,len=(0.09+r()*0.07)*W,gap=6+r()*7;
        const u=(t-at)/life;
        if(u>=0&&u<=1){
          const dx=Math.cos(ang),dy=-Math.sin(ang),e=eOut(u),hx=sx*W+dx*dist*e,hy=sy*H+dy*dist*e;
          const L=len*Math.sin(Math.PI*Math.min(1,u*1.15)),tx=hx-dx*L,ty=hy-dy*L;
          const a=Math.min(1,u*6)*(1-Math.max(0,(u-0.7)/0.3));
          const g=ctx.createLinearGradient(hx,hy,tx,ty);g.addColorStop(0,`rgba(240,246,255,${a})`);g.addColorStop(1,'rgba(240,246,255,0)');
          ctx.save();ctx.strokeStyle=g;ctx.lineWidth=2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(hx,hy);ctx.lineTo(tx,ty);ctx.stroke();
          ctx.globalAlpha=a;ctx.shadowColor='#dbe8ff';ctx.shadowBlur=12;ctx.fillStyle='#f4f8ff';ctx.beginPath();ctx.arc(hx,hy,1.8,0,6.283);ctx.fill();ctx.restore();}
        at+=life+gap;}
    }
    function drawStars(t){
      const fl=flight();let Cx=0,Cy=0,z=1;
      const pan=lerp(0,W*0.5-0.75*W,eIO(P('slide',t)));
      if(t>=starts.settle.e&&t<starts.impact.s){const v=view(t);Cx=v.C[0];Cy=v.C[1];z=v.z;}
      else if(t>=starts.impact.s){Cx=fl.Ce[0];Cy=fl.Ce[1];z=fl.ze;}
      const zs=lerp(1,0.88,(1-z)/(1-fl.ze));
      const shift=H*0.9*eIO(P('rise',t));
      for(const s of stars){const tw=0.55+0.45*Math.sin(t*s.sp+s.tw),d=s.d;
        const bx=0.5*W+(s.x*1.4*W-0.7*W)*zs+pan*d*3-Cx*d*z,by0=0.4*H+(s.y*1.6*H-0.7*H)*zs-Cy*d*z;
        const fw=1.4*W,fh=1.6*H,x=((bx+0.2*W)%fw+fw)%fw-0.2*W,y=((by0+shift+0.3*H)%fh+fh)%fh-0.3*H;
        if(y<-20||y>H+20||x<-20||x>W+20)continue;
        if(s.big){ctx.save();ctx.globalAlpha=0.75+0.25*tw;ctx.shadowColor='#dbe8ff';ctx.shadowBlur=22;ctx.fillStyle='#eef4ff';star5(x,y,s.r*(0.9+0.1*tw),s.rot);ctx.restore();}
        else{ctx.globalAlpha=tw;ctx.fillStyle='#e8efff';ctx.beginPath();ctx.arc(x,y,s.r,0,6.283);ctx.fill();ctx.globalAlpha=1;}}
    }

    let FL=null,_flSig='';
    function flight(){const sig=W+'x'+H+'|'+BEATS.map(b=>b[2]).join(',');if(sig!==_flSig){FL=buildFlight();_flSig=sig;}return FL;}
    function buildFlight(){
      const S=starts,ze=0.3,cen=[W/2,H/2],T0=S.settle.e+0.3,T1=S.approach.e;
      const scr=[[0.99,0.24],[0.8,0.3],[0.64,0.33],[0.46,0.25],[0.31,0.16],[0.235,0.36],[0.2,0.74]].map(p=>[p[0]*W,p[1]*H]);
      const entry=[-2.4*W,0.05*H];
      const Ce=[entry[0]-(scr[0][0]-cen[0])/ze,entry[1]-(scr[0][1]-cen[1])/ze];
      const toW=p=>[(p[0]-cen[0])/ze+Ce[0],(p[1]-cen[1])/ze+Ce[1]];
      const wind=[0.018*W,0.004*H];
      const P=[wind,[-1.1*W,0.04*H],...scr.map(toW)];
      const pts=[],segStart=[];
      for(let i=0;i<P.length-1;i++){const p0=i===0?[2*P[0][0]-P[1][0],2*P[0][1]-P[1][1]]:P[i-1],p1=P[i],p2=P[i+1],p3=P[Math.min(P.length-1,i+2)];segStart.push(pts.length);
        for(let k=0;k<80;k++){const u=k/80,u2=u*u,u3=u2*u;pts.push([0,1].map(j=>0.5*((2*p1[j])+(-p0[j]+p2[j])*u+(2*p0[j]-5*p1[j]+4*p2[j]-p3[j])*u2+(-p0[j]+3*p1[j]-3*p2[j]+p3[j])*u3)));}}
      pts.push(P[P.length-1].slice());segStart.push(pts.length-1);
      const cum=[0];for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
      const iE=segStart[2],sE=cum[iE],yE=pts[iE][1];
      let iPk=iE;for(let i=iE;i<pts.length;i++)if(pts[i][1]<pts[iPk][1])iPk=i;
      const g=(1-0.26*0.26)/(2*Math.max(1,yE-pts[iPk][1]));
      const vel=i=>{const s=cum[i];if(s<sE)return Math.max(0.03,Math.pow(s/sE,0.85));return Math.sqrt(Math.max(0.0676,1+2*g*(pts[i][1]-yE)));};
      const traw=[0];for(let i=1;i<pts.length;i++)traw.push(traw[i-1]+(cum[i]-cum[i-1])/((vel(i)+vel(i-1))/2));
      const TT=traw[traw.length-1],ts=traw.map(x=>T0+x/TT*(T1-T0));
      const zs=ts[Math.max(0,iE-70)],zeT=ts[iPk];
      const fl={pts,ts,ze,Ce,Hw:P[P.length-1],T0,T1,zs,zeT,wind,cen,L:0.19*W,t0:S.settle.e};
      const dt=1/240,gt=[],gy=[];let cy=0,vy=0,om=2.4;
      for(let t=S.settle.e;t<=T1+dt;t+=dt){const oy=orbAt(fl,t)[1];const a=om*om*(oy-cy)-2*om*vy;vy+=a*dt;cy+=vy*dt;gt.push(t);gy.push(cy);}
      fl.gt=gt;fl.gy=gy;return fl;
    }
    function orbW(t){return orbAt(flight(),t);}
    function orbAt(fl,t){
      if(t<=fl.T0){const u=eIO(clamp((t-starts.settle.e)/(fl.T0-starts.settle.e)));return[fl.wind[0]*u,fl.wind[1]*u];}
      if(t>=fl.T1)return fl.Hw.slice();
      const ts=fl.ts;let lo=0,hi=ts.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(ts[m]<=t)lo=m;else hi=m;}
      const f=(t-ts[lo])/Math.max(1e-6,ts[hi]-ts[lo]);return[lerp(fl.pts[lo][0],fl.pts[hi][0],f),lerp(fl.pts[lo][1],fl.pts[hi][1],f)];
    }
    function view(t){
      const fl=flight(),O=orbW(t);
      const z=lerp(1,fl.ze,eIO(clamp((t-fl.zs)/(fl.zeT-fl.zs))));
      const Dx=O[0]>0?O[0]:-fl.L*(1-Math.exp(O[0]/fl.L));
      const Cfx=O[0]-Dx/z;
      const gi=clamp(Math.round((t-fl.t0)*240),0,fl.gy.length-1),Cfy=t<fl.t0?0:fl.gy[gi];
      const lx=eIO(clamp((t-(fl.zeT-0.2))/((fl.T1-0.25)-(fl.zeT-0.2)))),ly=eIO(clamp((t-fl.zs)/((fl.zeT+0.35)-fl.zs)));
      return{z,C:[lerp(Cfx,fl.Ce[0],lx),lerp(Cfy,fl.Ce[1],ly)]};
    }
    function toScr(w,v){return[(w[0]-v.C[0])*v.z+W/2,(w[1]-v.C[1])*v.z+H/2];}
    function travel(t){
      const fl=flight(),r0=starts.fly.s+0.8;
      const inA=eIO(clamp((t-r0)/0.4)),outA=eIO(clamp((t-fl.zs)/0.8));
      return{c:Math.max(0,t-r0)*0.95,a:inA*(1-outA)};
    }
    function shakeAt(t){
      const fl=flight(),A=2.6*eIO(clamp((t-(starts.fly.s+0.5))/0.8))*(1-eIO(clamp((t-fl.zs)/0.7)));
      if(A<=0.01)return[0,0];return[A*(Math.sin(t*53.1)+Math.sin(t*31.7+1.3))/2,A*(Math.sin(t*47.3+2.1)+Math.sin(t*29.9))/2];
    }
    function absorbInfo(t){
      const ps=starts.pull,N=today.length;let count=0,flash=0,flashC=ORB;
      for(const n of today){const st=ps.s+ps.d*0.62*(n.k/Math.max(1,N-1)),en=st+ps.d*0.38;n._st=st;n._en=en;
        if(t>=en){count++;const dt=t-en,f=dt<0.12?eOut(dt/0.12):Math.exp(-(dt-0.12)/0.28);if(f>flash){flash=f;flashC=n.c;}}}
      return{count,frac:count/Math.max(1,N),flash,flashC};
    }

    const mock=document.getElementById('fm-fx'),titleSvg=root.querySelector('#de-title'),btns=root.querySelector('#de-btns'),endEl=root.querySelector('#de-end');
    titleSvg.setAttribute('viewBox',GLY.title.vb.join(' '));
    titleSvg.innerHTML=GLY.title.d.map(d=>`<path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`).join('');
    const tPaths=[...titleSvg.querySelectorAll('path')];
    const tLens=tPaths.map(p=>p.getTotalLength());const tTot=tLens.reduce((a,b)=>a+b,0);
    let acc=0;const tSched=tLens.map(L=>{const d=Math.max(0.03,L/tTot*1.2);const s=acc;acc+=d*0.8;return[s,d];});
    const tEnd=Math.max(...tSched.map(([s,d])=>s+d));tSched.forEach(v=>{v[0]/=tEnd;v[1]/=tEnd;});
    tPaths.forEach((p,i)=>{p.style.strokeDasharray=tLens[i];});

    function render(t){
      ctx.setTransform(DPR,0,0,DPR,0,0);
      const night=eIO(clamp((t-starts.orb.s)/(starts.orb.d+0.5)));
      // until the orb appears, the focus screen itself is the off-white page: the canvas is see-through
      if(night<=0)ctx.clearRect(0,0,W,H);
      else{ctx.fillStyle='#10172e';ctx.fillRect(0,0,W,H);
        // as the view rises into the stars, the sky takes the Finish scene's gradient, so Finish continues it without a seam
        const rp=eIO(P('rise',t));
        if(rp>0){const hy=H*0.66+H*1.35,g=ctx.createLinearGradient(0,hy-H*1.9,0,hy);g.addColorStop(0,'#10172e');g.addColorStop(0.6,'rgb(29,37,73)');g.addColorStop(1,'#2B3463');
          ctx.globalAlpha=rp;ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.globalAlpha=1;}
        drawStars(t);drawShooting(t);}
      if(night>0&&night<1){const D=Math.hypot(W,H)*0.62,soft=D*0.22,r=-soft+night*(D+soft*2),g=ctx.createRadialGradient(W/2,H/2,Math.max(0,r),W/2,H/2,Math.max(0.5,r+soft));g.addColorStop(0,'rgba(247,245,240,0)');g.addColorStop(1,'rgba(247,245,240,1)');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}
      hintEl.style.color=night<0.5?'#8a8378':'';
      const sp=eIO(P('slide',t));
      if(mock){mock.style.transform=`translateX(${-sp*115}%)`;mock.style.opacity=1-sp;}
      const orbsEl=document.getElementById('fm-orbs');if(orbsEl)orbsEl.style.opacity=1-sp;
      const panX=lerp(0,W*0.5-0.75*W,sp);
      const ab=absorbInfo(t);
      let shake=0;if(t>=starts.pull.s&&t<starts.settle.s)shake=(1.5+ab.frac*3)*(0.4+ab.flash);
      ctx.save();if(shake>0)ctx.translate((Math.random()-.5)*shake*2,(Math.random()-.5)*shake*2);
      const ox=W/2,oy=H/2;
      if(t<starts.fly.s){
        const tug=eIO(clamp((t-starts.orb.s)/(starts.orb.d+0.6)))*(0.05+0.09*ab.frac)+0.05*ab.flash;
        for(const n of today){let [x,y]=todayPos(n,t);x+=panX;
          {const dx=ox-x,dy=oy-y,dd=Math.hypot(dx,dy)||1,k=tug*Math.min(1.4,0.45*H/dd);x+=dx*k;y+=dy*k;}
          if(t>=n._en)continue;
          if(t>n._st){const q=(t-n._st)/(n._en-n._st),e=eIn(q);const dx=x-ox,dy=y-oy,a=e*0.9,cs=Math.cos(a),sn=Math.sin(a),k=1-e;x=ox+(dx*cs-dy*sn)*k;y=oy+(dx*sn+dy*cs)*k;
            for(let g=1;g<=3;g++){const q2=Math.max(0,q-g*0.05),e2=eIn(q2),a2=e2*0.9,k2=1-e2;glowDot(ox+(dx*Math.cos(a2)-dy*Math.sin(a2))*k2,oy+(dx*Math.sin(a2)+dy*Math.cos(a2))*k2,n.rad*0.9,n.c,0.18/g,10);}}
          glowDot(x,y,n.rad,n.c,clamp(sp*1.6),20);}
      }
      const R0=Math.min(W,H)*0.045;
      if(t>=starts.orb.s&&t<starts.fly.s){
        const op=eOut(P('orb',t));let r=R0*op*(1+0.55*ab.frac),glow=op*(0.75+0.5*ab.frac+0.35*ab.flash);
        if(t>=starts.settle.s){const s=eIO(P('settle',t));glow=lerp(glow,0.9,s);}
        orb(ox,oy,r,mix(ORB,ab.flashC,ab.flash*0.85),glow);
      }
      ctx.restore();
      const Rf=R0*1.55;
      const sh=shakeAt(t);ctx.save();ctx.translate(sh[0],sh[1]);
      if(t>=starts.fly.s&&t<starts.impact.s){
        const on0=starts.fly.s+0.8,on1=flight().zs,PER=0.55,N=18;
        ctx.save();ctx.lineCap='round';
        for(let i=0;i<N;i++){const off=i*PER/N;
          for(let n=Math.floor((t-on0-off)/PER)-3;n<=Math.floor((t-on0-off)/PER);n++){
            const born=on0+off+n*PER;if(born<on0||born>on1||born>t)continue;
            const r=rng(i*733+n*97+11);r();if(r()<0.25)continue;
            const sp=(1.1+r()*2.2)*W,len=(0.05+r()*0.22)*W,th=0.8+r()*2.8,y=(0.05+r()*0.9)*H,al=0.35+r()*0.5,tilt=(r()-0.5)*0.04;
            const head=-20+(t-born)*sp;if(head-len>W+20)continue;
            const tail=head-len,edge=v=>clamp(v/(0.12*W));
            const g=ctx.createLinearGradient(head,0,tail,0);
            const a1=al*edge(head+0.1*W)*edge(W-head+0.1*W);
            g.addColorStop(0,`rgba(234,242,255,${a1})`);g.addColorStop(1,'rgba(234,242,255,0)');
            ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(head,y-th/2);ctx.lineTo(tail,y+len*tilt-th*0.15);ctx.lineTo(tail,y+len*tilt+th*0.15);ctx.lineTo(head,y+th/2);ctx.closePath();ctx.fill();
            ctx.beginPath();ctx.arc(head,y,th/2,0,6.283);ctx.fill();}}
        ctx.restore();
      }
      const riseP=eIO(P('rise',t));
      if(t>=flight().zs-0.3)drawWeb(t);
      if(t>=starts.settle.e&&t<starts.impact.s){
        const v=view(t),p=toScr(orbW(t),v),r=Rf*v.z;
        const w1=orbW(t-1/60),spd=Math.hypot(...[0,1].map(j=>(orbW(t)[j]-w1[j])*60*v.z))/W;
        for(let g=5;g>=1;g--){const o=toScr(orbW(t-g*0.035),v);orb(o[0],o[1],r*(1-g*0.03),ORB,0.35,clamp(spd*0.7)*0.26/g);}
        orb(p[0],p[1],r,ORB,0.9);
      }
      ctx.restore();
      const wp=P('write',t);
      titleSvg.style.opacity=t>=starts.write.s?1:0;
      const fl2=eIO(clamp((t-starts.rise.e)/1.5)),fy=fl2*(5*Math.sin(t*0.75)+2*Math.sin(t*1.9+1)),fr=fl2*0.35*Math.sin(t*0.5+0.6);
      endEl.style.transform=`translate(-50%,calc(-50% - ${(H*0.9*(1-eIO(P('rise',t)))-fy).toFixed(1)}px)) rotate(${fr.toFixed(3)}deg)`;
      tPaths.forEach((p,i)=>{const [s,d]=tSched[i];const q=clamp((wp-s)/d);p.style.strokeDashoffset=tLens[i]*(1-q);p.style.fillOpacity=clamp((q-0.7)/0.3);});
      const op=eOut(P('options',t));btns.style.opacity=op;btns.style.transform=`translateY(${(1-op)*18}px)`;btns.style.pointerEvents=op>0.9?'auto':'none';
      if(!impacted&&t>=starts.impact.s){impacted=true;if(t<starts.impact.s+0.3)impact();}
    }

    size(); timeline(); build();
    let T = 0, last = performance.now(), raf = 0, running = false;
    function frame(ts) { const dt = Math.min(0.05, (ts - last) / 1000); last = ts; T += dt; render(T); if (running) raf = requestAnimationFrame(frame); }
    // the stars where they are on screen now (same maths as drawStars), for the Finish scene to take over
    function skyNow() {
        const t = T, fl = flight(); let Cx = 0, Cy = 0, z = 1;
        const pan = lerp(0, W * 0.5 - 0.75 * W, eIO(P('slide', t)));
        if (t >= starts.settle.e && t < starts.impact.s) { const v = view(t); Cx = v.C[0]; Cy = v.C[1]; z = v.z; }
        else if (t >= starts.impact.s) { Cx = fl.Ce[0]; Cy = fl.Ce[1]; z = fl.ze; }
        const zs = lerp(1, 0.88, (1 - z) / (1 - fl.ze)), shift = H * 0.9 * eIO(P('rise', t)), out = [];
        for (const s of stars) {
            const d = s.d, bx = 0.5 * W + (s.x * 1.4 * W - 0.7 * W) * zs + pan * d * 3 - Cx * d * z, by0 = 0.4 * H + (s.y * 1.6 * H - 0.7 * H) * zs - Cy * d * z;
            const fw = 1.4 * W, fh = 1.6 * H, x = ((bx + 0.2 * W) % fw + fw) % fw - 0.2 * W, y = ((by0 + shift + 0.3 * H) % fh + fh) % fh - 0.3 * H;
            if (y < -30 || y > H + 30 || x < -30 || x > W + 30) continue;
            out.push({ x, y, r: s.r, big: s.big, rot: s.rot, sp: s.sp, phase: t * s.sp + s.tw });
        }
        return out;
    }
    // the title group's gentle float, continued at any time
    const floatAt = (t) => ({ fy: 5 * Math.sin(t * 0.75) + 2 * Math.sin(t * 1.9 + 1), fr: 0.35 * Math.sin(t * 0.5 + 0.6) });
    return {
        start(at = 0) { size(); flight(); T = at; impacted = at > starts.impact.s; running = true; last = performance.now(); raf = requestAnimationFrame(frame); },
        skip() { if (T < starts.write.s) { T = starts.write.s; impacted = true; } },
        stop() { running = false; cancelAnimationFrame(raf); },
        onResize() { size(); },
        get T() { return T; }, starts, get TOTAL() { return TOTAL; }, skyNow, floatAt,
    };
}

// ── 2. Finish for the day (prototype code)
function makeFinish(root, data, hooks) {
    // ── beats: [key, label, duration, start = previous start + previous duration × overlap fraction]
    const BEATS={idle:{l:'Day complete (idle)',d:1.6},slide:{l:'Slide down',d:3.2},write:{l:'Write "go relax"',d:1.8},notes:{l:'Draw the music note',d:1.8}};
    const S={};
    function timing(){
      S.idle={s:0,d:BEATS.idle.d};S.slide={s:S.idle.s+S.idle.d,d:BEATS.slide.d};
      S.write={s:S.slide.s+S.slide.d*0.32,d:BEATS.write.d};
      S.notes={s:S.write.s+0.5,d:BEATS.notes.d};
      for(const k in S)S[k].e=S[k].s+S[k].d;
      S.total=Math.max(S.write.e,S.slide.e)+0.6;
    }
    timing();
    const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*t;
    const P=(k,t)=>clamp((t-S[k].s)/S[k].d);
    const INK='#3A3530';
    const eIO=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2, eOut=t=>1-Math.pow(1-t,3), eS=t=>t*t*(3-2*t);
    const eIOq=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
    // camera: slow start, long settle (a softer tail than eIO so it "catches up" instead of stopping)
    const eCam=t=>{const a=t<.42?0.5*Math.pow(t/.42,2.6):0.5+0.5*(1-Math.pow(Math.max(0,1-(t-.42)/.58),3.2));return a;};
    function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
    function hex(c){const n=parseInt(c.slice(1),16);return[n>>16&255,n>>8&255,n&255];}
    function mixA(a,b,t){return a.map((v,i)=>v+(b[i]-v)*t);}
    const css=(a,al=1)=>`rgba(${a.map(Math.round).join(',')},${al})`;

    // ── canvas
    const cv=root.querySelector('#de-f'),ctx=cv.getContext('2d');let W=0,H=0,DPR=1;
    function size(){DPR=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*DPR;cv.height=H*DPR;fitStage();}
    const r3=rng(5),stars=[];
    for(let i=0;i<220;i++){const r=r3()<.85?0.5+r3()*1.1:1.4+r3()*1.3;stars.push({x:r3(),a:r3(),r,tw:r3()*6.28,sp:0.6+r3()*1.6,big:false,k:0.9+r*0.04});}
    for(let i=0;i<14;i++)stars.push({x:r3(),a:r3(),r:6+r3()*6,tw:r3()*6.28,sp:0.5+r3(),big:true,rot:r3()*1.2,k:0.97+r3()*0.03});
    function star5(x,y,r,rot){ctx.beginPath();for(let i=0;i<10;i++){const a=rot+i*Math.PI/5-Math.PI/2,rr=i%2?r*0.45:r;ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}ctx.closePath();ctx.fill();}
    const NIGHT_TOP=hex('#10172e'),NIGHT_LOW=hex('#2B3463');
    // the morning's three hills, in their night colours
    const HILLS=[{base:-0.02,amp:0.05,fr:[1.3,2.9],ph:[0.4,2.1],k:0.75,col:'#474A7C'},
                 {base:0.07,amp:0.045,fr:[1.7,3.6],ph:[1.9,0.3],k:0.88,col:'#383A67'},
                 {base:0.17,amp:0.05,fr:[1.1,2.3],ph:[2.8,1.2],k:1.0,col:'#2B2C52'}];
    function blob(circles,fill,shadow=3,flatBottom=null,lw=4){
      const path=()=>{ctx.beginPath();for(const [x,y,r] of circles){ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,6.283);}
        if(flatBottom){const xs=circles.map(c=>c[0]),r0=circles[0][2];ctx.rect(Math.min(...xs),flatBottom-r0*0.9,Math.max(...xs)-Math.min(...xs),r0*0.9);}};
      ctx.save();if(shadow){ctx.translate(0,shadow);path();ctx.fillStyle=INK;ctx.fill();ctx.translate(0,-shadow);}
      path();ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.stroke();path();ctx.fillStyle=fill;ctx.fill();ctx.restore();
    }
    const rc=rng(19),GRASS=[];for(let h=0;h<3;h++){const a=[];for(let i=0;i<30;i++)a.push({u:rc(),d:0.03+rc()*0.16,s:0.7+rc()*0.6});GRASS.push(a);}
    const FLOW=[];{const rq=rng(44);for(const cx of [0.2,0.37,0.63,0.8,0.95])for(let i=0;i<7;i++)FLOW.push({x:cx+(rq()-0.5)*0.05,d:0.03+rq()*0.07,c:['#E9A8B4','#F3D08A','#C9B6EE','#F2EEE2'][i%4],r:0.16+rq()*0.1});}
    const CLOUDS=[{x:0.06,a:0.22,w:0.8,k:0.93},{x:0.36,a:0.36,w:0.6,k:0.94}];
    function hillY(h,x,hy){const u=x/W;return hy+H*(h.base-h.amp*(0.6*Math.sin(u*Math.PI*h.fr[0]+h.ph[0])+0.4*Math.sin(u*Math.PI*h.fr[1]+h.ph[1])));}
    // fireflies: slow wandering, varied size and speed, a soft blink
    const rf=rng(77),FLIES=[];for(let i=0;i<13;i++)FLIES.push({x:0.12+rf()*0.42,y:0.03+rf()*0.2,ax:0.015+rf()*0.035,ay:0.01+rf()*0.03,f1:0.13+rf()*0.25,f2:0.17+rf()*0.3,ph:rf()*6.28,bl:0.4+rf()*0.8,bp:rf()*6.28,r:1.6+rf()*2.2});
    // idle shooting stars: one ~0.9s after the scene settles, then every 6–13s
    const rs=rng(31);let shoots=[];
    function planShoots(){shoots=[];let t=S.slide.e+0.9;for(let i=0;i<60;i++){shoots.push({t,x:0.35+rs()*0.6,y:0.04+rs()*0.22,ang:Math.PI*(1.08+rs()*0.12),len:0.08+rs()*0.08,life:0.7+rs()*0.6});t+=6+rs()*7;}}
    planShoots();
    function drawShoot(t){
      for(const s of shoots){const u=(t-s.t)/s.life;if(u<0||u>1)continue;
        const dx=Math.cos(s.ang),dy=-Math.sin(s.ang),e=eOut(u),hx=s.x*W+dx*0.22*W*e,hy=s.y*H+dy*0.22*W*e;
        const L=s.len*W*Math.sin(Math.PI*Math.min(1,u*1.15)),tx=hx-dx*L,ty=hy-dy*L,a=Math.min(1,u*6)*(1-Math.max(0,(u-0.7)/0.3));
        const g=ctx.createLinearGradient(hx,hy,tx,ty);g.addColorStop(0,`rgba(240,246,255,${a})`);g.addColorStop(1,'rgba(240,246,255,0)');
        ctx.save();ctx.strokeStyle=g;ctx.lineWidth=2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(hx,hy);ctx.lineTo(tx,ty);ctx.stroke();ctx.restore();}
    }
    const HYf=0.66;
    function camOff(t){return H*1.35*(1-eCam(P('slide',t)));}

    function cottage(t,cx,base,u,light){
      const w=10*u,hgt=5.6*u,x0=cx-w/2,top=base-hgt,roofH=4.4*u,ov=0.9*u;
      // light spilling onto the grass in front of the window
      const wx=cx+1.9*u,wy=top+2.6*u;
      let gl=ctx.createRadialGradient(wx,base+0.6*u,0,wx,base+0.6*u,7*u);gl.addColorStop(0,`rgba(255,205,130,${0.22*light})`);gl.addColorStop(1,'rgba(255,205,130,0)');
      ctx.save();ctx.scale(1,0.42);ctx.fillStyle=gl;ctx.beginPath();ctx.arc(wx,(base+0.6*u)/0.42,7*u,0,6.283);ctx.fill();ctx.restore();
      const shape=(f)=>{ctx.beginPath();f();};
      const sh=(f,fill,lw=2.2)=>{ctx.save();ctx.translate(0,3);shape(f);ctx.fillStyle=INK;ctx.fill();ctx.restore();shape(f);ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.stroke();};
      // chimney behind the roof
      const chx=cx-2.6*u;sh(()=>ctx.rect(chx-0.7*u,top-roofH*0.95,1.4*u,roofH*0.8),'#7A5E66');
      ctx.fillStyle='#8E7078';ctx.fillRect(chx-0.7*u+1.2,top-roofH*0.95+1.2,1.4*u-2.4,0.35*u);
      sh(()=>ctx.rect(chx-0.9*u,top-roofH*0.95-0.5*u,1.8*u,0.55*u),'#8E7078');
      // walls
      sh(()=>ctx.rect(x0,top,w,hgt),'#B49C8A');
      ctx.strokeStyle='rgba(58,53,48,.22)';ctx.lineWidth=1.4;   // a few hand-drawn plank lines
      for(let i=1;i<4;i++){const y=top+hgt*i/4;ctx.beginPath();ctx.moveTo(x0+0.3*u+(i%2)*u,y);ctx.lineTo(x0+w*0.35+(i%2)*u,y);ctx.stroke();}
      // roof with a lighter rim band, like the hills
      const roof=()=>{ctx.moveTo(x0-ov,top+0.25*u);ctx.lineTo(cx,top-roofH);ctx.lineTo(x0+w+ov,top+0.25*u);ctx.closePath();};
      sh(roof,'#6E4656',2.4);
      ctx.save();shape(roof);ctx.clip();ctx.strokeStyle='rgba(255,236,220,.22)';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x0-ov+4,top+0.25*u-3);ctx.lineTo(cx,top-roofH+5);ctx.lineTo(x0+w+ov-4,top+0.25*u-3);ctx.stroke();ctx.restore();
      shape(roof);ctx.strokeStyle=INK;ctx.lineWidth=2.4;ctx.stroke();
      // round attic window, faintly lit
      const ar=0.75*u,ay=top-roofH*0.42;
      sh(()=>ctx.arc(cx,ay,ar,0,6.283),css(mixA(hex('#5A4A60'),hex('#F6C98A'),0.35*light)),2);
      // door
      const dw=2*u,dh=3.5*u,dx=cx-2.8*u;
      sh(()=>{ctx.moveTo(dx-dw/2,base);ctx.lineTo(dx-dw/2,base-dh+dw/2);ctx.arc(dx,base-dh+dw/2,dw/2,Math.PI,0);ctx.lineTo(dx+dw/2,base);ctx.closePath();},'#5E4239');
      ctx.fillStyle='#F6D49A';ctx.beginPath();ctx.arc(dx+0.55*u,base-dh*0.45,0.17*u,0,6.283);ctx.fill();
      // the lit window: warm glow, frame, mullions, a little curtain
      const ww=3*u,wh=2.4*u,wl=wx-ww/2,wt=wy-wh/2;
      const flick=light*(0.93+0.05*Math.sin(t*2.3)+0.025*Math.sin(t*5.1+1));
      gl=ctx.createRadialGradient(wx,wy,ww*0.3,wx,wy,ww*2.4);gl.addColorStop(0,`rgba(255,214,150,${0.38*flick})`);gl.addColorStop(1,'rgba(255,214,150,0)');
      ctx.fillStyle=gl;ctx.beginPath();ctx.arc(wx,wy,ww*2.4,0,6.283);ctx.fill();
      const glass=ctx.createLinearGradient(0,wt,0,wt+wh);glass.addColorStop(0,css(mixA(hex('#4A3F58'),hex('#FFE3A6'),flick)));glass.addColorStop(1,css(mixA(hex('#4A3F58'),hex('#FFB877'),flick)));
      sh(()=>ctx.rect(wl,wt,ww,wh),glass,2.2);
      ctx.fillStyle=css(mixA(hex('#6E4656'),hex('#E8836A'),0.6*light));   // curtain edges
      ctx.beginPath();ctx.moveTo(wl+1.5,wt+1.5);ctx.lineTo(wl+ww*0.24,wt+1.5);ctx.quadraticCurveTo(wl+ww*0.12,wt+wh*0.5,wl+ww*0.2,wt+wh-1.5);ctx.lineTo(wl+1.5,wt+wh-1.5);ctx.fill();
      ctx.beginPath();ctx.moveTo(wl+ww-1.5,wt+1.5);ctx.lineTo(wl+ww*0.76,wt+1.5);ctx.quadraticCurveTo(wl+ww*0.88,wt+wh*0.5,wl+ww*0.8,wt+wh-1.5);ctx.lineTo(wl+ww-1.5,wt+wh-1.5);ctx.fill();
      ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(wx,wt);ctx.lineTo(wx,wt+wh);ctx.moveTo(wl,wy);ctx.lineTo(wl+ww,wy);ctx.stroke();
      ctx.strokeRect(wl,wt,ww,wh);
      sh(()=>ctx.rect(wl-0.3*u,wt+wh,ww+0.6*u,0.4*u),'#8E7078',2);   // sill
      return {chx,chTop:top-roofH*0.95-0.5*u,dx,base};
    }
    // chimney smoke: soft puffs that rise, drift with the wind, grow and thin out
    function smoke(t,x,y,u){
      const n=7,per=1.05;
      for(let i=0;i<n;i++){const age=((t/per+i/n*n)%n)/n;   // 0..1
        const yy=y-age*9*u,xx=x+Math.pow(age,1.4)*5*u+Math.sin(age*5+i)*0.5*u,r=(0.55+age*1.6)*u,a=0.42*Math.sin(Math.PI*Math.min(1,age*1.25))*(1-age*0.5);
        ctx.fillStyle=`rgba(196,200,226,${a})`;ctx.beginPath();ctx.arc(xx,yy,r,0,6.283);ctx.arc(xx+r*0.7,yy+r*0.2,r*0.7,0,6.283);ctx.fill();}
    }

    function sh2(f,fill,lw=2){ctx.save();ctx.translate(0,2);ctx.beginPath();f();ctx.fillStyle=INK;ctx.fill();ctx.restore();ctx.beginPath();f();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.stroke();}
    function pine(x,y,s,fill){ctx.fillStyle='#4A3A3A';ctx.fillRect(x-s*0.15,y-s*0.6,s*0.3,s*0.6);
      sh2(()=>{ctx.moveTo(x-s*1.1,y-s*0.5);ctx.lineTo(x,y-s*2.2);ctx.lineTo(x+s*1.1,y-s*0.5);ctx.closePath();},fill,1.8);
      sh2(()=>{ctx.moveTo(x-s*0.85,y-s*1.5);ctx.lineTo(x,y-s*3.1);ctx.lineTo(x+s*0.85,y-s*1.5);ctx.closePath();},fill,1.8);}
    function roundTree(x,y,s,leaf){ctx.fillStyle='#5E4A44';ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.rect(x-s*0.24,y-s*2.3,s*0.48,s*2.4);ctx.fill();ctx.stroke();
      blob([[x,y-s*3.1,s*1.2],[x-s*0.95,y-s*2.4,s*0.9],[x+s*0.95,y-s*2.45,s*0.95]],leaf,3,null,3);}
    function farHouse(t,x,y,s,col){const w=4*s,hgt=2.6*s;sh2(()=>ctx.rect(x-w/2,y-hgt,w,hgt),css(mixA(col,hex('#8E7F8C'),0.5)),1.6);
      sh2(()=>{ctx.moveTo(x-w/2-s*0.4,y-hgt);ctx.lineTo(x,y-hgt-2.2*s);ctx.lineTo(x+w/2+s*0.4,y-hgt);ctx.closePath();},css(mixA(col,hex('#6E4656'),0.6)),1.6);
      const g=ctx.createRadialGradient(x+s*0.8,y-hgt*0.55,0,x+s*0.8,y-hgt*0.55,s*3);g.addColorStop(0,'rgba(255,210,140,.35)');g.addColorStop(1,'rgba(255,210,140,0)');
      ctx.fillStyle=g;ctx.beginPath();ctx.arc(x+s*0.8,y-hgt*0.55,s*3,0,6.283);ctx.fill();
      ctx.fillStyle='#FFD58E';ctx.fillRect(x+s*0.35,y-hgt*0.8,s*0.9,s*0.8);ctx.strokeStyle=INK;ctx.lineWidth=1.2;ctx.strokeRect(x+s*0.35,y-hgt*0.8,s*0.9,s*0.8);}
    function fence(h,hh,x0,x1,u){const n=Math.floor((x1-x0)/(1.7*u));const pts=[];for(let i=0;i<=n;i++){const x=x0+i*(x1-x0)/n;pts.push([x,hillY(h,x,hh)+u*0.25]);}
      ctx.strokeStyle=INK;ctx.lineCap='round';
      for(const off of [0.75,1.35]){ctx.lineWidth=5;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y-off*u):ctx.moveTo(x,y-off*u));ctx.stroke();
        ctx.strokeStyle='#8A7466';ctx.lineWidth=2.4;ctx.stroke();ctx.strokeStyle=INK;}
      for(const [x,y] of pts)sh2(()=>{ctx.moveTo(x-u*0.22,y);ctx.lineTo(x-u*0.22,y-u*1.7);ctx.lineTo(x,y-u*1.95);ctx.lineTo(x+u*0.22,y-u*1.7);ctx.lineTo(x+u*0.22,y);ctx.closePath();},'#9A8274',1.6);}
    function lamp(t,x,y,u){const top=y-u*3.4,fl=0.94+0.04*Math.sin(t*3.1)+0.02*Math.sin(t*7.3);
      const g=ctx.createRadialGradient(x,top,0,x,top,u*4.5);g.addColorStop(0,`rgba(255,212,140,${0.42*fl})`);g.addColorStop(1,'rgba(255,212,140,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,top,u*4.5,0,6.283);ctx.fill();
      sh2(()=>ctx.rect(x-u*0.13,top+u*0.5,u*0.26,y-top-u*0.4),'#4A3D45',1.6);
      sh2(()=>{ctx.moveTo(x-u*0.45,top+u*0.5);ctx.lineTo(x-u*0.38,top-u*0.35);ctx.lineTo(x+u*0.38,top-u*0.35);ctx.lineTo(x+u*0.45,top+u*0.5);ctx.closePath();},css(mixA(hex('#6A5560'),hex('#FFE0A0'),fl)),1.6);
      sh2(()=>{ctx.moveTo(x-u*0.55,top-u*0.35);ctx.lineTo(x,top-u*0.8);ctx.lineTo(x+u*0.55,top-u*0.35);ctx.closePath();},'#4A3D45',1.6);}
    function rock(x,y,u){sh2(()=>{ctx.ellipse(x,y,u*0.8,u*0.45,0,Math.PI,0);ctx.closePath();},'#5D5E80',1.6);}
    function stone(x,y,r){ctx.save();ctx.translate(x,y);ctx.scale(1,0.45);ctx.beginPath();ctx.arc(0,0,r*1.3,0,6.283);ctx.restore();ctx.fillStyle='#6B6A8C';ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=1.6;ctx.stroke();}
    function drawScene(t){
      const HY=H*HYf,off=camOff(t),hyx=HY+off;
      const g=ctx.createLinearGradient(0,hyx-H*1.9,0,hyx);
      g.addColorStop(0,css(NIGHT_TOP));g.addColorStop(0.6,css(mixA(NIGHT_TOP,NIGHT_LOW,0.55)));g.addColorStop(1,css(NIGHT_LOW));
      ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
      // stars: part of the scene, parallax with the camera, never fade
      for(const s of stars){
        const y=HY-(0.1+s.a*1.95)*H+off*s.k, x=s.x*W;if(y<-24||y>H+24)continue;
        const tw=0.55+0.45*Math.sin(t*s.sp+s.tw);
        if(s.big){ctx.save();ctx.globalAlpha=0.75+0.25*tw;ctx.shadowColor='#dbe8ff';ctx.shadowBlur=22;ctx.fillStyle='#eef4ff';star5(x,y,s.r*(0.9+0.1*tw),s.rot);ctx.restore();}
        else{ctx.globalAlpha=tw;ctx.fillStyle='#e8efff';ctx.beginPath();ctx.arc(x,y,s.r,0,6.283);ctx.fill();ctx.globalAlpha=1;}
      }
      drawShoot(t);
      // moon: stamp-like, like the morning's sun (ink outline, inner ring), cool cream with a soft halo
      const mr=Math.min(W,H)*0.05,mx=0.17*W,my=HY-0.5*H+off*0.96;
      if(my>-mr*4&&my<H+mr*4){
        const mg=ctx.createRadialGradient(mx,my,mr*0.8,mx,my,mr*3.4);mg.addColorStop(0,'rgba(236,232,255,.16)');mg.addColorStop(1,'rgba(236,232,255,0)');
        ctx.fillStyle=mg;ctx.beginPath();ctx.arc(mx,my,mr*3.4,0,6.283);ctx.fill();
        ctx.fillStyle='#F3ECD6';ctx.strokeStyle=INK;ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(mx,my,mr,0,6.283);ctx.fill();ctx.stroke();
        ctx.strokeStyle='rgba(255,252,240,.9)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(mx,my,mr*0.78,0,6.283);ctx.stroke();
        ctx.fillStyle='rgba(180,170,150,.45)';for(const [a,b,c] of [[-0.3,-0.2,0.16],[0.28,0.15,0.11],[-0.05,0.38,0.09]]){ctx.beginPath();ctx.arc(mx+a*mr,my+b*mr,c*mr,0,6.283);ctx.fill();}
      }
      for(const c of CLOUDS){const cy=HY-c.a*H+off*c.k,cx=((c.x*W+t*5*c.w)%(W+400))-100,u=Math.min(W,H)*0.045*c.w;if(cy<-u*3||cy>H+u*3)continue;
        blob([[cx,cy,u],[cx+u*1.1,cy-u*0.55,u*1.25],[cx+u*2.3,cy-u*0.2,u*1.05],[cx+u*3.2,cy+u*0.1,u*0.8]],'#39416E',3,cy+u*0.9);}
      drawNotes(t,off);
      const u=Math.min(W,H)*0.022, light=1, cu=u*1.25;
      let ch=null;
      HILLS.forEach((h,hi)=>{
        const hh=HY+off*h.k,col=hex(h.col);
        let top=1e9;for(let x=0;x<=W;x+=40)top=Math.min(top,hillY(h,x,hh));
        if(top-24*cu>H)return;   // tall things (cottage, smoke, trees) stand on it, so it's drawn until all of them are below the edge
        ctx.beginPath();ctx.moveTo(-4,H+4);for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh));ctx.lineTo(W+4,H+4);ctx.closePath();
        ctx.fillStyle=css(col);ctx.fill();
        ctx.save();ctx.clip();ctx.beginPath();for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh)+5);
        ctx.strokeStyle=css(mixA(col,[220,225,255],0.18));ctx.lineWidth=7;ctx.stroke();   // lighter rim (moonlit)
        ctx.strokeStyle=css(mixA(col,hex(INK),0.45),0.6);ctx.lineWidth=1.6;ctx.lineCap='round';
        for(const gg of GRASS[hi]){const x=gg.u*W,y=hillY(h,x,hh)+gg.d*H*0.7,l=7*gg.s;ctx.beginPath();ctx.moveTo(x-l*0.5,y);ctx.lineTo(x-l*0.15,y-l);ctx.moveTo(x+l*0.1,y);ctx.lineTo(x+l*0.45,y-l*0.8);ctx.stroke();}
        ctx.restore();
        ctx.beginPath();for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh));ctx.strokeStyle=INK;ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.stroke();
        const leaf=css(mixA(col,hex('#2E4A3A'),0.45));
        if(hi===0){   // the far hill: a few small trees and a far-off house with one lit window
          for(const [fx,sc] of [[0.03,0.8],[0.52,0.55],[0.555,0.7],[0.76,0.6],[0.795,0.8],[0.93,0.65]])pine(fx*W,hillY(h,fx*W,hh)+2,u*sc,css(mixA(col,hex('#22304A'),0.5)));
          farHouse(t,0.665*W,hillY(h,0.665*W,hh)+2,u*0.55,col);
        }
        if(hi===1){
          fence(h,hh,0.465*W,0.6*W,u);lamp(t,0.455*W,hillY(h,0.455*W,hh),u);
          roundTree(0.7*W,hillY(h,0.7*W,hh)+2,u*0.95,leaf);pine(0.75*W,hillY(h,0.75*W,hh)+2,u*0.9,leaf);pine(0.775*W,hillY(h,0.775*W,hh)+2,u*0.65,leaf);
          const cx=0.33*W,base=Math.max(hillY(h,cx-5*cu,hh),hillY(h,cx+5*cu,hh))+0.2*cu;
          ch=cottage(t,cx,base,cu,light);
          for(const fx of [0.235,0.405]){const x=fx*W,y=hillY(h,x,hh);blob([[x,y-u*0.4,u],[x+u*1.2,y-u*0.7,u*1.2],[x+u*2.3,y-u*0.3,u*0.9]],leaf,2,y+u*0.2);}
          if(ch){   // stepping stones: out of the door, dipping down the hill and curving back up to the lamp at the gate, following the hill's slope
            const x0=ch.dx,x1=0.452*W,pts=[];   // sample the curve finely, then place stones at equal distances along it
            for(let i=0;i<=80;i++){const q=i/80,x=lerp(x0,x1,q);pts.push([x,hillY(h,x,hh)+u*(0.55+1.9*Math.sin(Math.PI*Math.pow(q,0.8)))]);}
            const len=[0];for(let i=1;i<pts.length;i++)len.push(len[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
            const tot=len[len.length-1],n=Math.max(4,Math.round(tot/(u*2.15)));
            for(let i=0;i<n;i++){const d=(i+0.5)/n*tot;let j=1;while(j<len.length-1&&len[j]<d)j++;const f=(d-len[j-1])/(len[j]-len[j-1]||1);
              const x=lerp(pts[j-1][0],pts[j][0],f),y=lerp(pts[j-1][1],pts[j][1],f);stone(x,y,u*0.62);}
            smoke(t,ch.chx,ch.chTop,cu);}
        }
        if(hi===2){const x=0.12*W,y=hillY(h,x,hh);ctx.fillStyle='#5E4A44';ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.rect(x-u*0.26,y-u*2.6,u*0.52,u*2.7);ctx.fill();ctx.stroke();
          blob([[x,y-u*3.5,u*1.35],[x-u*1.05,y-u*2.7,u*1],[x+u*1.05,y-u*2.75,u*1.05]],leaf,3);
          for(const fx of [0.5,0.9]){const x2=fx*W,y2=hillY(h,x2,hh);blob([[x2,y2-u*0.3,u*0.8],[x2+u*1,y2-u*0.55,u*0.95],[x2+u*1.9,y2-u*0.2,u*0.7]],leaf,2,y2+u*0.2);}
          for(const fx of [0.585,0.715])rock(fx*W,hillY(h,fx*W,hh)+u*0.9,u);
          for(const f of FLOW){const x=f.x*W,y=hillY(h,x,hh)+f.d*H;ctx.fillStyle=f.c;ctx.globalAlpha=0.8;ctx.beginPath();ctx.arc(x,y,f.r*u,0,6.283);ctx.fill();ctx.globalAlpha=1;}
    }
      });
      // fireflies around the cottage and the near hill
      for(const f of FLIES){
        const y0=HY+off*0.95+f.y*H;if(y0>H+30)continue;
        const x=(f.x+f.ax*Math.sin(t*f.f1*6.28*0.3+f.ph)+f.ax*0.4*Math.sin(t*f.f2*6.28*0.21))*W,y=y0+f.ay*H*Math.sin(t*f.f2*6.28*0.25+f.ph*1.3);
        const b=0.25+0.75*Math.pow(0.5+0.5*Math.sin(t*f.bl*2+f.bp),2);
        const gr=ctx.createRadialGradient(x,y,0,x,y,f.r*6);gr.addColorStop(0,`rgba(255,230,140,${0.55*b})`);gr.addColorStop(1,'rgba(255,230,140,0)');
        ctx.fillStyle=gr;ctx.beginPath();ctx.arc(x,y,f.r*6,0,6.283);ctx.fill();
        ctx.fillStyle=`rgba(255,244,196,${0.5+0.5*b})`;ctx.beginPath();ctx.arc(x,y,f.r*0.7,0,6.283);ctx.fill();
      }
    }

    // ── stage (design height 900, 1440–2100 wide, scaled to fit), as in the morning flow
    const stage=root.querySelector('#de-stage');let SC=1,SW=1440,OX=0,OY=0;
    function fitStage(){const sh=innerHeight/900;SW=innerWidth/sh;
      if(SW<1440){SW=1440;SC=innerWidth/1440;}else{SW=Math.min(SW,2100);SC=sh;}
      OX=innerWidth/2-SW/2*SC;OY=innerHeight/2-450*SC;
      stage.style.width=SW+'px';stage.style.transform=`translate(${-SW/2*SC}px,${-450*SC}px) scale(${SC})`;}
    const view=()=>({L:-OX/SC,R:(innerWidth-OX)/SC,T:-OY/SC,B:(innerHeight-OY)/SC});
    function gsvg(g,stroke){return `<svg viewBox="${g.vb.join(' ')}">${g.d.map(d=>`<path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="${stroke}" stroke-linejoin="round"/>`).join('')}</svg>`;}

    const tg=document.createElement('div');tg.className='a';tg.id='de-tg';
    tg.innerHTML=gsvg(GLY.title,1.6)+'<div id="de-fbtns"><button id="de-bfinish" type="button">Finish for the day</button><button id="de-bahead" type="button">Get ahead</button></div>';
    stage.appendChild(tg);

    const MSGS=['Go relax. You earned it.','Nothing else is due tonight. Really.','Close the laptop. The list will still be here tomorrow.','Good day\'s work. Go do something that isn\'t work.','The plan held. Go enjoy the rest of it.','Done is done. Go rest.','Tomorrow-you will thank today-you.','Go play something.','You did what you said you would. That\'s the whole trick.','Log off and go be a person for a while.'];
    const msgI=data.msgIndex%MSGS.length;
    const PL=[['Cozy Jazz','37i9dQZF1DWTr1aQUUVrXx','#F6D49A','♪'],['≈ Malcolm Todd','5ZQ1y8vnpD90z5DsiCUmKn','#F4C7B8','♪'],['🦋','7KJzAuzRI00UjzomJvedKs','#D9CFF2','♪']];
    const card=document.createElement('div');card.className='a';card.id='de-rx';
    card.innerHTML=`<div class="it gr">${gsvg(GLY.relax,1.4)}</div>
      <div class="it msg" id="de-msg"></div>
      <div class="it sstats"><div><b>${data.stamped}</b><span>tasks stamped</span></div><div><b>${data.focused}</b><span>focused</span></div>
        <div><b><span class="swirl" style="margin:0;background:${data.swirl}"></span>Day ${data.dayN}</b><span>added to your web</span></div></div>
      <div class="it"><button class="sbtn" id="de-today" type="button">Back to Today</button></div>`;
    stage.appendChild(card);
    document.getElementById('de-msg').textContent=MSGS[msgI];
    // ── music-note constellation: three beamed notes, one star per playlist (the note heads). Lives in the sky at the same depth as the text.
    const KN=0.69,KC=0.95;   // KN: the text's depth; KC: the constellations sit with the stars around them
    // one big eighth note, drawn faintly so it's just a shape in the sky; each playlist is its own tiny constellation, at its own angle
    const bez=(p0,c1,c2,p3,n)=>{const o=[];for(let i=0;i<=n;i++){const u=i/n,v=1-u;o.push([v*v*v*p0[0]+3*v*v*u*c1[0]+3*v*u*u*c2[0]+u*u*u*p3[0],v*v*v*p0[1]+3*v*v*u*c1[1]+3*v*u*u*c2[1]+u*u*u*p3[1]]);}return o;};
    const OVB=(cx,cy,rx,ry,tilt,a)=>{const c=Math.cos(tilt),s=Math.sin(tilt);return[cx+rx*Math.cos(a)*c-ry*Math.sin(a)*s,cy+rx*Math.cos(a)*s+ry*Math.sin(a)*c];};
    const BIG=(()=>{const ov=[];for(let i=0;i<=12;i++)ov.push(OVB(0,300,62,40,-0.38,-0.25+i/12*6.283));const sx=ov[0][0];
      const flag=bez([sx,0],[sx+10,50],[sx+70,70],[sx+60,165],6);   // one simple curve, like the ♪ symbol
      const segs=[];for(let k=0;k<12;k++)segs.push([ov[k],ov[k+1]]);
      const stem=[[sx,ov[0][1]],[sx,150],[sx,0]];segs.push([stem[0],stem[1]],[stem[1],stem[2]]);
      for(let k=0;k<6;k++)segs.push([flag[k],flag[k+1]]);
      const pts=[ov[2],ov[5],ov[8],ov[10],stem[0],stem[1],stem[2],flag[3],flag[6]];return{segs,pts};})();
    // tiny constellations (local coords, rotated by ang, centered at pos): lines + the key star that holds the playlist
    const TINY=[
      {pos:[-70,270],ang:-0.32,sc:1.6,key:[0,20],   // Cozy Jazz: a little ♪
       lines:(()=>{const o=[],ov=[];for(let i=0;i<=6;i++)ov.push(OVB(0,20,10,7,-0.4,-0.3+i/6*6.283));for(let k=0;k<6;k++)o.push([ov[k],ov[k+1]]);const sx=ov[0][0];
         o.push([[sx,ov[0][1]],[sx,-24]],[[sx,-24],[sx+12,-10]],[[sx+12,-10],[sx+11,4]]);return o;})()},
      {pos:[-140,90],ang:0.26,sc:1.5,key:[-14,20],     // ≈ Malcolm Todd: a little ♫
       lines:[[[-14,20],[-8,17]],[[-8,17],[-8,-20]],[[-8,-20],[20,-27]],[[20,-27],[20,11]],[[20,11],[13,15]],[[-8,-11],[20,-18]]]},
      {pos:[110,165],ang:-0.2,sc:1.5,key:[0,-12],      // 🦋: a little butterfly (two wings each side, a body)
       lines:[[[0,-12],[0,2]],[[0,2],[0,14]],
              [[0,-6],[-24,-20]],[[-24,-20],[-21,2]],[[-21,2],[0,2]],[[0,2],[-14,17]],[[-14,17],[0,14]],
              [[0,-6],[24,-20]],[[24,-20],[21,2]],[[21,2],[0,2]],[[0,2],[14,17]],[[14,17],[0,14]]]},
    ];
    const tx=(c,[x,y])=>{const cs=Math.cos(c.ang),sn=Math.sin(c.ang);return[c.pos[0]+(x*cs-y*sn)*c.sc,c.pos[1]+(x*sn+y*cs)*c.sc];};
    const SEGS=[];
    TINY.forEach((c,i)=>c.lines.forEach(([a,b])=>SEGS.push([tx(c,a),tx(c,b),i,0.7])));
    const SEGW=SEGS.map(s=>s[3]),SEGT=SEGW.reduce((a,b)=>a+b,0);let _c=0;const SEGS0=SEGW.map(w=>{const a=_c/SEGT;_c+=w;return[a,w/SEGT];});
    const TPTS=[];TINY.forEach((c,i)=>{const seen=new Set();c.lines.flat().forEach(p=>{const k=p.join();if(seen.has(k)||k===c.key.join())return;seen.add(k);TPTS.push([...tx(c,p),i]);});});
    let NOX=0,NOY=0,hov=-1;
    const notesWrap=document.createElement('div');notesWrap.className='a';notesWrap.style.left='0';notesWrap.style.top='0';stage.appendChild(notesWrap);
    const noteEls=PL.map(([n,id],i)=>{const a=document.createElement('a');a.className='cn';a.href='https://open.spotify.com/playlist/'+id;a.target='_blank';a.rel='noopener';
      a.addEventListener('click',e=>{e.preventDefault();openSpotify(id);});
      a.innerHTML=`<span class="hit"></span><span class="nm">${n}</span>`;a.onmouseenter=()=>hov=i;a.onmouseleave=()=>{if(hov===i)hov=-1;};a.onfocus=()=>hov=i;a.onblur=()=>{if(hov===i)hov=-1;};notesWrap.appendChild(a);return a;});
    const noteHint=document.createElement('div');noteHint.className='a nhint';noteHint.textContent='each little constellation opens a playlist in Spotify';notesWrap.appendChild(noteHint);
    function placeNotes(off){NOX=Math.min(SW*0.56+500,SW-280);NOY=60;const dy=off*KC/SC;
      noteEls.forEach((a,i)=>{const c=TINY[i];a.style.left=(NOX+c.pos[0]-50)+'px';a.style.top=(NOY+c.pos[1]-50+dy)+'px';});
      noteHint.style.left=(NOX-15-150)+'px';noteHint.style.top=(NOY+370+dy)+'px';}
    const nHov=[0,0,0];
    function drawNotes(t,off){
      const X=x=>OX+(NOX+x)*SC,Y=y=>OY+(NOY+y)*SC+off*KC;
      if(Y(-170)>H+40)return;
      for(let i=0;i<3;i++)nHov[i]+=((hov===i?1:0)-nHov[i])*0.15;
      const p=P('notes',t);
      ctx.save();ctx.lineCap='round';
      SEGS.forEach(([a,b,ni],k)=>{const q=1;   // always there, like the rest of the sky
        const x1=X(a[0]),y1=Y(a[1]),x2=lerp(x1,X(b[0]),q),y2=lerp(y1,Y(b[1]),q);
        if(ni<0){ctx.strokeStyle='rgba(205,214,255,.16)';ctx.lineWidth=1.2;ctx.shadowBlur=0;}
        else{const hl=nHov[ni];ctx.strokeStyle=`rgba(${Math.round(lerp(215,255,hl))},${Math.round(lerp(222,226,hl))},${Math.round(lerp(255,170,hl))},${0.38+0.5*hl})`;
          ctx.lineWidth=1.4+hl;ctx.shadowColor='rgba(255,220,160,.7)';ctx.shadowBlur=8*hl;}
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();});
      ctx.restore();
      // stars never fade: the big note's are faint, the tiny constellations' are brighter, the key stars brightest
      if(false)BIG.pts.forEach(([x,y],k)=>{const tw=0.6+0.4*Math.sin(t*(1.1+k*0.13)+k*1.7);ctx.fillStyle='#dfe6ff';ctx.globalAlpha=0.3+0.25*tw;ctx.beginPath();ctx.arc(X(x),Y(y),1.4*SC+0.4,0,6.283);ctx.fill();});
      TPTS.forEach(([x,y,i],k)=>{const tw=0.6+0.4*Math.sin(t*(1.3+k*0.11)+k);ctx.fillStyle=css(mixA(hex('#e8efff'),hex('#FFE2AE'),nHov[i]));ctx.globalAlpha=0.65+0.35*tw;ctx.beginPath();ctx.arc(X(x),Y(y),(1.7+0.6*nHov[i])*SC+0.5,0,6.283);ctx.fill();});
      ctx.globalAlpha=1;
      ctx.save();ctx.textAlign='center';ctx.textBaseline='alphabetic';
      PL.forEach(([n],i)=>{const c=TINY[i],hl=nHov[i];ctx.font=`${24*SC}px 'Gochi Hand',cursive`;ctx.fillStyle=css(mixA(hex('#C9CFDF'),hex('#FFE2AE'),hl));
        if(hl<0.01)return;ctx.globalAlpha=eS(hl);ctx.shadowColor='rgba(255,226,174,.5)';ctx.shadowBlur=12*hl;ctx.fillText(n,X(c.pos[0]),Y(c.pos[1]+64-6*(1-hl)));ctx.globalAlpha=1;});   // names show only on hover
      ctx.shadowBlur=0;ctx.font=`${12.5*SC}px Outfit,sans-serif`;ctx.fillStyle='#7F88A6';ctx.fillText('hover a little constellation · click to open the playlist in Spotify',X(-15),Y(385));
      ctx.restore();
      TINY.forEach((c,i)=>{
        const [px,py]=tx(c,c.key),tw=0.75+0.25*Math.sin(t*1.3+i*2);
        const hx=X(px),hy=Y(py),hl=nHov[i],r=(7+3*hl)*SC*(0.92+0.08*tw);
        const g=ctx.createRadialGradient(hx,hy,0,hx,hy,r*3.2);g.addColorStop(0,`rgba(255,226,170,${0.3+0.3*hl})`);g.addColorStop(1,'rgba(255,226,170,0)');
        ctx.fillStyle=g;ctx.beginPath();ctx.arc(hx,hy,r*3.2,0,6.283);ctx.fill();
        ctx.save();ctx.shadowColor='#FFE2AE';ctx.shadowBlur=14+10*hl;ctx.fillStyle=css(mixA(hex('#F4F0FF'),hex('#FFE2AE'),0.5+0.5*hl));star5(hx,hy,r,0.2+i*0.3);ctx.restore();
      });
    }
    const items=[...card.querySelectorAll('.it')];
    const rPaths=[...card.querySelectorAll('.gr path')],rLens=rPaths.map(p=>p.getTotalLength()),rTot=rLens.reduce((a,b)=>a+b,0);
    let acc=0;const rSched=rLens.map(L=>{const d=Math.max(0.05,L/rTot*1.25);const s=acc;acc+=d*0.78;return[s,d];});const rEnd=Math.max(...rSched.map(([s,d])=>s+d));rSched.forEach(v=>{v[0]/=rEnd;v[1]/=rEnd;});
    rPaths.forEach((p,i)=>{p.style.strokeDasharray=rLens[i];});

    let CW=640,CH=460,TGW=760,TGH=0;
    function measure(){CH=card.offsetHeight;TGH=tg.offsetHeight;}
    function frameDom(t){
      const off=camOff(t),off0=H*1.35;
      // title group lives in the sky: it scrolls up with the camera (like the stars) and leaves through the top edge
      const lift=(off0-off)/SC;
      const idleBob=Math.sin(t*0.9)*5,idleSway=Math.sin(t*0.6)*0.35;
      tg.style.left=(SW/2-TGW/2)+'px';tg.style.top=(450-TGH/2-30)+'px';
      tg.style.transform=`translateY(${idleBob-lift}px) rotate(${idleSway}deg)`;
      if(hooks.titleAt){tg.style.visibility='hidden';hooks.titleAt(t,off0-off);}
      // relax content lives in the sky, deep (parallax a little under the far hill's), so it rises in from the bottom edge
      // with the camera and always stays above the hills; each line has a slightly different depth, so they spread and then settle together
      card.style.left=(SW*0.56-CW/2)+'px';card.style.top=(285-CH/2)+'px';
      placeNotes(off);
      const bobOn=eS(clamp((t-S.slide.e+0.4)/1.6));
      // "go relax" writes as the card comes in
      const wp=P('write',t);
      rPaths.forEach((pp,i)=>{const [s,d]=rSched[i],q=eIOq(clamp((wp-s)/d));pp.style.strokeDashoffset=rLens[i]*(1-q);pp.style.fillOpacity=eS(clamp((q-0.55)/0.45));});
      items.forEach((it,i)=>{const k=0.69+i*0.012,bob=Math.sin(t*0.8+i*0.5)*4*bobOn,sway=Math.sin(t*0.55+i)*0.25*bobOn;
        it.style.transform=`translateY(${off*k/SC+bob}px) rotate(${sway}deg)`;});
      const btn=document.getElementById('de-bfinish');btn.classList.toggle('press',t>S.idle.e-0.35&&t<S.slide.s+1.2);
      if(hooks.titleAt)document.getElementById('de-finish')?.classList.toggle('press',t>S.idle.e-0.35&&t<S.slide.s+1.2);
    }

    // ── clock: plays once, then idles (the scene keeps living) until Back to Today
    let T=0,last=performance.now(),raf=0,whooshed=false,running=false;
    function loop(n){
      const dt=Math.min(0.05,(n-last)/1000);last=n;
      const before=T;T+=dt;
      if(before<S.slide.s&&T>=S.slide.s&&!whooshed){whooshed=true;whoosh();}
      ctx.setTransform(DPR,0,0,DPR,0,0);drawScene(T);frameDom(T);
      if(running)raf=requestAnimationFrame(loop);
    }
    document.getElementById('de-today').onclick=()=>hooks.onBack();
    tg.querySelectorAll('button').forEach(b=>{b.tabIndex=-1;b.style.pointerEvents='none';});
    if(!data.hasAhead)tg.querySelector('#de-bahead').style.visibility='hidden';
    function onResize(){size();measure();}
    // coming from the day-complete sky: the stars on screen are exactly the ones that were there, and the title is
    // the same element, so Finish continues that sky instead of cutting to a new one
    function adoptSky(list,T0){
      if(!list)return;
      const HY=H*HYf,off0=H*1.35;
      for(let i=stars.length-1;i>=0;i--){const st=stars[i],y=HY-(0.1+st.a*1.95)*H+off0*st.k;if(y>-30&&y<H+30)stars.splice(i,1);}
      for(const p of list){const k=p.big?0.985:0.9+p.r*0.04;stars.push({x:p.x/W,a:((HY+off0*k-p.y)/H-0.1)/1.95,r:p.r,tw:p.phase-p.sp*T0,sp:p.sp,big:p.big,rot:p.rot,k});}
    }
    return{
      start(at=0){size();measure();T=at;adoptSky(hooks.sky,at);whooshed=T>=S.slide.s;running=true;last=performance.now();cancelAnimationFrame(raf);raf=requestAnimationFrame(loop);},
      skip(){if(T<S.total){T=S.total;whooshed=true;}},
      stop(){running=false;cancelAnimationFrame(raf);},
      onResize,S,
    };

}

export function createDayEnd({ sb, esc, onGetAhead, onRest }) {
    let root = null, A = null, F = null, mode = null;
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

    function mount() {
        root = document.createElement('div');
        root.id = 'de';
        root.innerHTML = `<canvas id="de-a"></canvas><canvas id="de-f"></canvas><div id="de-stage"></div>
          <div id="de-end"><svg id="de-title" aria-label="daily tasks completed" role="img"></svg>
            <div id="de-btns"><button id="de-finish" type="button">Finish for the day</button><button id="de-ahead" type="button">Get ahead</button></div></div>
          <div id="de-hint">Click anywhere to skip</div><div id="de-glow"></div>`;
        document.body.appendChild(root);
        document.documentElement.classList.add('ov-dayend');
        for (const id of ['page', 'fm']) { const e = document.getElementById(id); if (e) e.inert = true; }   // Tab stays in the scene
        addEventListener('resize', onResize);
    }
    function onResize() { A?.onResize(); F?.onResize(); }
    function unmount() {
        A?.stop(); F?.stop(); A = F = null; mode = null;
        removeEventListener('resize', onResize);
        root?.remove(); root = null;
        document.documentElement.classList.remove('ov-dayend');
        document.getElementById('fm')?.removeAttribute('inert');
        if (document.getElementById('fm')?.hidden !== false) document.getElementById('page')?.removeAttribute('inert');   // focus mode still open (Get ahead) keeps Today inert
    }

    // the web: every fully completed past day
    async function loadWeb(today) {
        let local = [];
        try { local = JSON.parse(localStorage.getItem(WEB_KEY) || '[]'); } catch { /* ignore */ }
        const byDay = new Map(local.map((d) => [d.day, d]));
        const { data, error } = await sb.from('daily_plans').select('day, tasks_done').not('completed_at', 'is', null);
        if (!error) for (const r of data || []) byDay.set(r.day, { day: r.day, n: r.tasks_done || 3 });
        byDay.delete(today);
        return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
    }
    // remember today as completed (a column from migration 009; until that runs, it's kept on this device)
    async function record(today, n) {
        try {
            const local = JSON.parse(localStorage.getItem(WEB_KEY) || '[]').filter((d) => d.day !== today);
            local.push({ day: today, n }); localStorage.setItem(WEB_KEY, JSON.stringify(local));
            localStorage.setItem(DONE_KEY, today);
        } catch { /* ignore */ }
        const { error } = await sb.from('daily_plans').upsert({ day: today, completed_at: new Date().toISOString(), tasks_done: n }, { onConflict: 'user_id,day' });
        if (error && !/completed_at|tasks_done|column/i.test(error.message || '')) console.warn('day not saved', error);
    }
    async function focusedToday() {
        const start = new Date(); if (start.getHours() < 4) start.setDate(start.getDate() - 1); start.setHours(4, 0, 0, 0);
        const { data } = await sb.from('focus_sessions').select('actual_min').not('ended_at', 'is', null).gte('started_at', start.toISOString());
        const m = Math.round((data || []).reduce((a, r) => a + (r.actual_min || 0), 0));
        return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
    }

    let finishData = null;
    // done = [{ subj }] for each task finished today; total = how many tasks today held
    async function play({ done, total, hasAhead }) {
        const today = plannerDay();
        const colors = done.map((t) => (colorsOf(t.subj).dot));
        const past = await loadWeb(today);
        await record(today, done.length);
        finishData = {
            stamped: `${done.length} of ${Math.max(total, done.length)}`, focused: await focusedToday(), dayN: past.length + 1,
            swirl: `conic-gradient(${[...new Set(colors), colors[0] || '#F6D49A'].join(',')})`, msgIndex: nextMessage(), hasAhead,
        };
        mount(); mode = 'complete';
        root.querySelector('#de-ahead').hidden = !hasAhead;
        A = makeComplete(root, { colors, past }, {});
        root.addEventListener('click', (e) => { if (mode === 'complete' && !e.target.closest('button')) A.skip(); else if (mode === 'finish' && !e.target.closest('a,button')) F.skip(); });
        root.querySelector('#de-finish').onclick = () => toFinish();
        root.querySelector('#de-ahead').onclick = () => getAhead();
        A.start(reduced() ? A.TOTAL : 0);
    }

    // from the stars to the cottage: the day-complete sky cross-fades into the Finish scene's idle sky, then it slides down
    function toFinish() {
        if (mode !== 'complete') return;
        mode = 'finish';
        // the Finish scene takes over the same sky: the stars on screen, the title element and its float carry on,
        // so there's no cross-fade between two different skies
        const a = root.querySelector('#de-a'), end = root.querySelector('#de-end');
        const tA0 = A.T, sky = A.skyNow(), at0 = reduced() ? 1e3 : null;
        A.stop();
        let T0 = null;
        F = makeFinish(root, finishData, {
            onBack: back, sky,
            titleAt: (t, liftPx) => {
                if (T0 === null) T0 = t;
                const { fy, fr } = A ? A.floatAt(tA0 + (t - T0)) : { fy: 0, fr: 0 };
                end.style.transform = `translate(-50%,calc(-50% + ${(fy - liftPx).toFixed(1)}px)) rotate(${fr.toFixed(3)}deg)`;
            },
        });
        root.querySelector('#de-btns').style.pointerEvents = 'none';
        root.classList.add('finishing', 'handover');
        F.start(at0 ?? Math.max(0, F.S.idle.e - 0.35));
        a.style.opacity = 0;
        setTimeout(() => onRest?.(), 600);
    }

    // Get ahead: back to focus with upcoming tasks; the sky fades away over the focus screen
    function getAhead() {
        if (mode !== 'complete') return;
        mode = 'leaving';
        A.stop();   // stop driving the focus screen's slide, so focus can put it back
        // the opening slide in reverse: the sky moves off to the right as the focus screen comes back in from the left
        const dur = reduced() ? 0 : 900;
        root.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: dur, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' });
        onGetAhead?.(dur);
        setTimeout(unmount, dur + 30);
    }

    // after bonus tasks (or Finish during them): a short gold glow, then straight into the Finish scene
    async function finishNow({ done, total }) {
        if (root) return;
        const today = plannerDay();
        const colors = done.map((t) => colorsOf(t.subj).dot);
        const past = await loadWeb(today);
        finishData = {
            stamped: `${done.length} of ${Math.max(total, done.length)}`, focused: await focusedToday(), dayN: past.length + (dayIsDone() ? 1 : 0) || 1,
            swirl: `conic-gradient(${[...new Set(colors.length ? colors : ['#F6D49A']), colors[0] || '#F6D49A'].join(',')})`, msgIndex: nextMessage(), hasAhead: false,
        };
        mount(); mode = 'finish';
        root.classList.add('finishing', 'glowing');
        root.querySelector('#de-a').style.display = 'none'; root.querySelector('#de-end').style.display = 'none';
        F = makeFinish(root, finishData, { onBack: back });
        root.addEventListener('click', (e) => { if (mode === 'finish' && !e.target.closest('a,button')) F.skip(); });
        F.start(reduced() ? 1e3 : 0);
        setTimeout(() => { root?.classList.remove('glowing'); onRest?.(); }, 700);
    }

    // Back to Today: Today rises from the bottom edge with a slow start and a long settle; its parts trail behind
    function back() {
        if (mode !== 'finish') return;
        mode = 'back';
        showBanner();
        document.body.classList.add('de-rise');
        const done = () => { document.body.classList.remove('de-rise'); unmount(); };
        if (reduced()) done(); else setTimeout(done, 2600);
    }

    // the warm "Done for today" banner on Today, until 4 AM
    function showBanner() {
        const b = document.getElementById('donebanner');
        if (!b) return;
        if (!dayIsDone()) { b.hidden = true; return; }
        b.hidden = false;
        b.innerHTML = `<span class="swirl" aria-hidden="true"></span><div class="db-t"><div class="h">Done for today</div><div class="m">${esc(todaysMessage())}</div></div>
          <div class="db-pl">${RELAX_PLAYLISTS.map(([n, id, c]) => `<button type="button" class="pl" data-sp="${id}"><i style="background:${c}">♪</i>${esc(n)}</button>`).join('')}</div>`;
        b.querySelectorAll('[data-sp]').forEach((x) => { x.onclick = () => openSpotify(x.dataset.sp); });
    }

    return { play, finishNow, showBanner, isDone: dayIsDone, soundOn, setSound };
}
