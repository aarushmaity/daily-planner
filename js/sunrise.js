// The morning animation (doc R, build step 6): last night's sky over the cottage on the hills tilts down to the
// horizon, the sun rises (windows and the gate lamp go out), "good morning Aarush" writes itself in pen, sunlight
// floods the screen to the day's paper, and the recap slides in: yesterday (pressed with its stamp) and the first
// thing you wrote last night. Then the recap leaves, the stamp flies into the stamp book card, the greeting settles
// into the header and Today rises into place with the morning plan card open.
// Ported from the approved prototype (morning/src.html, Test 16); the scene code is the prototype's own.
// Plays on the first open between 5 AM and noon; click or Space skips to the recap, Esc skips to Today. Reduced motion
// starts at the recap.
import GLY from './glyphs.js';
import { stamp as stampHtml } from './subjects.js';

const KEY = (day) => `planner.sunrise.${day}`;
import { plannerDay as dayKey, plannerDate } from './day.js';
const mins = (m) => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };

export function shouldPlay(day) {
    if (/[?&]sunrise\b/.test(location.search)) return true;   // for testing: ?sunrise plays it any time
    const h = new Date().getHours();
    if (h < 5 || h >= 12) return false;   // after midnight it's still last night's planner day (doc N: the day runs until 4 AM)
    try { return !localStorage.getItem(KEY(day)); } catch { return false; }
}

// yesterday's numbers and last night's "first thing" for the recap cards
export async function loadRecap(sb, subjectOf, dayModes) {
    // the planner day before today: its date from 4 AM to 4 AM
    const y = plannerDate(); y.setDate(y.getDate() - 1); y.setHours(4, 0, 0, 0);
    const end = new Date(y); end.setDate(end.getDate() + 1);
    const yd = dayKey(y);
    const [blocksR, sessR, doneR, reflR] = await Promise.all([
        sb.from('time_blocks').select('id, state, tasks(courses(name, aliases))').eq('day', yd).neq('state', 'skipped'),
        sb.from('focus_sessions').select('actual_min').not('ended_at', 'is', null).gte('started_at', y.toISOString()).lt('started_at', end.toISOString()),
        sb.from('tasks').select('id, courses(name, aliases)').eq('status', 'done').gte('completed_at', y.toISOString()).lt('completed_at', end.toISOString()),
        sb.from('daily_reflections').select('tomorrow_first').eq('day', yd).maybeSingle(),
    ]);
    let local = new Set();
    try { local = new Set(JSON.parse(localStorage.getItem(`planner.doneBlocks.${yd}`) || '[]')); } catch { /* ignore */ }
    const blocks = blocksR.data || [];
    const doneBlocks = blocks.filter((b) => b.state === 'done' || local.has(b.id));
    const focused = (sessR.data || []).reduce((a, r) => a + (r.actual_min || 0), 0);
    // the stamp takes the subject you stamped most yesterday
    const count = {};
    for (const c of [...doneBlocks.map((b) => b.tasks?.courses), ...(doneR.data || []).map((t) => t.courses)]) { const k = subjectOf(c); if (k) count[k] = (count[k] || 0) + 1; }
    const subject = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const total = blocks.length, stamped = total ? doneBlocks.length : (doneR.data || []).length;
    return {
        yesterday: {
            rest: dayModes?.get(yd).kind === 'rest' && !total && !stamped,
            label: y.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
            focused, focusedText: focused ? mins(focused) : '0m', stamped, total,
            subject, allDone: total > 0 && stamped === total,
        },
        firstThing: reflR.data?.tomorrow_first || '',
    };
}

// recap = { yesterday: { label, focused, stamped, total, subject, allDone } , firstThing }
export function playSunrise(recap, day) {
    try { localStorage.setItem(KEY(day), '1'); } catch { /* private mode: it just plays again */ }
    return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'sunrise';
    root.innerHTML = '<canvas></canvas><div class="sr-paper"></div><div class="sr-stage"></div><div class="sr-hint">Click or press Space to skip ahead · Esc for Today</div>';
    document.body.appendChild(root);
    document.documentElement.classList.add('ov-sunrise');
    document.body.classList.add('sunrise-wait');

    // beats: [key, seconds, overlap with the previous beat]
    const BEATS = [['night', 1.0, 0], ['tilt', 3.0, 0], ['sun', 2.2, 1.4], ['write', 2.4, 1.6], ['flood', 2.0, -0.6],
        ['recap', 1.4, 0.35], ['read', 2.6, 0], ['out', 1.8, 0]];
    let S = {}, TOTAL = 0;
    { let e = 0; for (const [k, d, ov] of BEATS) { const s = Math.max(0, e - ov); S[k] = { s, d, e: s + d }; e = s + d; } TOTAL = e; }

    const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),lerp=(a,b,t)=>a+(b-a)*t;
    const P=(k,t)=>clamp((t-S[k].s)/S[k].d);
    const INK='#3A3530';
    const eIO=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2, eOut=t=>1-Math.pow(1-t,3), eIn=t=>t*t*t, eS=t=>t*t*(3-2*t);
    const eIOq=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;   // gentler in-out
    function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
    function hex(c){const n=parseInt(c.slice(1),16);return[n>>16&255,n>>8&255,n&255];}
    function mixA(a,b,t){return a.map((v,i)=>v+(b[i]-v)*t);}
    const css=(a,al=1)=>`rgba(${a.map(Math.round).join(',')},${al})`;

    // ── canvas sky
    const cv=root.querySelector('canvas'),ctx=cv.getContext('2d');let W=0,H=0,DPR=1;
    function size(){DPR=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;cv.width=W*DPR;cv.height=H*DPR;fitStage();}
    const r3=rng(5),stars=[];
    for(let i=0;i<200;i++){const r=r3()<.85?0.5+r3()*1.1:1.4+r3()*1.3;stars.push({x:r3(),a:r3(),r,tw:r3()*6.28,sp:0.6+r3()*1.6,big:false,k:0.9+r*0.04});}
    for(let i=0;i<16;i++)stars.push({x:r3(),a:r3(),r:6+r3()*6,tw:r3()*6.28,sp:0.5+r3(),big:true,rot:r3()*1.2,k:0.97+r3()*0.03});
    function star5(x,y,r,rot){ctx.beginPath();for(let i=0;i<10;i++){const a=rot+i*Math.PI/5-Math.PI/2,rr=i%2?r*0.45:r;ctx.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}ctx.closePath();ctx.fill();}
    const NIGHT_TOP=hex('#10172e'),NIGHT_LOW=hex('#26305A'),DAWN_LOW=hex('#F6C9A6'),DAWN_MID=hex('#C9B3DC'),DAWN_TOP=hex('#5D6A9E'),CREAM=hex('#FBF7EE');
    // hills: three flat layers with ink edges (doc O scenery style), dusk colours warming toward sage at sunrise
    const HILLS=[{base:-0.02,amp:0.05,fr:[1.3,2.9],ph:[0.4,2.1],k:0.75,dusk:'#474A7C',day:'#B5C9A6'},
                 {base:0.07,amp:0.045,fr:[1.7,3.6],ph:[1.9,0.3],k:0.88,dusk:'#383A67',day:'#97B48D'},
                 {base:0.17,amp:0.05,fr:[1.1,2.3],ph:[2.8,1.2],k:1.0,dusk:'#2B2C52',day:'#7E9E77'}];
    // ── the Finish scene's cottage and surroundings, shared: colours run from night to day with the dawn
    let DAWN=0;
    const CD=(n,d)=>css(mixA(hex(n),hex(d),eS(DAWN)));
    const FLOW=[];{const rq=rng(44);for(const cx of [0.2,0.37,0.63,0.8,0.95])for(let i=0;i<7;i++)FLOW.push({x:cx+(rq()-0.5)*0.05,d:0.03+rq()*0.07,c:['#E9A8B4','#F3D08A','#C9B6EE','#F2EEE2'][i%4],r:0.16+rq()*0.1});}
    function sh2(f,fill,lw=2){ctx.save();ctx.translate(0,2);ctx.beginPath();f();ctx.fillStyle=INK;ctx.fill();ctx.restore();ctx.beginPath();f();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.stroke();}
    function pine(x,y,s,fill){ctx.fillStyle=CD('#4A3A3A','#7A5A48');ctx.fillRect(x-s*0.15,y-s*0.6,s*0.3,s*0.6);
      sh2(()=>{ctx.moveTo(x-s*1.1,y-s*0.5);ctx.lineTo(x,y-s*2.2);ctx.lineTo(x+s*1.1,y-s*0.5);ctx.closePath();},fill,1.8);
      sh2(()=>{ctx.moveTo(x-s*0.85,y-s*1.5);ctx.lineTo(x,y-s*3.1);ctx.lineTo(x+s*0.85,y-s*1.5);ctx.closePath();},fill,1.8);}
    function roundTree(x,y,s,leaf){ctx.fillStyle=CD('#5E4A44','#8A6A4C');ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.rect(x-s*0.24,y-s*2.3,s*0.48,s*2.4);ctx.fill();ctx.stroke();
      blob([[x,y-s*3.1,s*1.2],[x-s*0.95,y-s*2.4,s*0.9],[x+s*0.95,y-s*2.45,s*0.95]],leaf,3);}
    function farHouse(x,y,s,light){const w=4*s,hgt=2.6*s;sh2(()=>ctx.rect(x-w/2,y-hgt,w,hgt),CD('#6E6A8C','#E6D4BC'),1.6);
      sh2(()=>{ctx.moveTo(x-w/2-s*0.4,y-hgt);ctx.lineTo(x,y-hgt-2.2*s);ctx.lineTo(x+w/2+s*0.4,y-hgt);ctx.closePath();},CD('#5A4060','#C97A66'),1.6);
      if(light>0.01){const g=ctx.createRadialGradient(x+s*0.8,y-hgt*0.55,0,x+s*0.8,y-hgt*0.55,s*3);g.addColorStop(0,`rgba(255,210,140,${0.35*light})`);g.addColorStop(1,'rgba(255,210,140,0)');
        ctx.fillStyle=g;ctx.beginPath();ctx.arc(x+s*0.8,y-hgt*0.55,s*3,0,6.283);ctx.fill();}
      ctx.fillStyle=css(mixA(hex('#BFD6E2'),hex('#FFD58E'),light));ctx.fillRect(x+s*0.35,y-hgt*0.8,s*0.9,s*0.8);ctx.strokeStyle=INK;ctx.lineWidth=1.2;ctx.strokeRect(x+s*0.35,y-hgt*0.8,s*0.9,s*0.8);}
    function fence(h,hh,x0,x1,u){const n=Math.floor((x1-x0)/(1.7*u));const pts=[];for(let i=0;i<=n;i++){const x=x0+i*(x1-x0)/n;pts.push([x,hillY(h,x,hh)+u*0.25]);}
      ctx.strokeStyle=INK;ctx.lineCap='round';
      for(const off of [0.75,1.35]){ctx.lineWidth=5;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y-off*u):ctx.moveTo(x,y-off*u));ctx.stroke();
        ctx.strokeStyle=CD('#8A7466','#C9A586');ctx.lineWidth=2.4;ctx.stroke();ctx.strokeStyle=INK;}
      for(const [x,y] of pts)sh2(()=>{ctx.moveTo(x-u*0.22,y);ctx.lineTo(x-u*0.22,y-u*1.7);ctx.lineTo(x,y-u*1.95);ctx.lineTo(x+u*0.22,y-u*1.7);ctx.lineTo(x+u*0.22,y);ctx.closePath();},CD('#9A8274','#D9B896'),1.6);}
    function lamp(t,x,y,u,light){const top=y-u*3.4,fl=light*(0.94+0.04*Math.sin(t*3.1)+0.02*Math.sin(t*7.3));
      if(fl>0.01){const g=ctx.createRadialGradient(x,top,0,x,top,u*4.5);g.addColorStop(0,`rgba(255,212,140,${0.42*fl})`);g.addColorStop(1,'rgba(255,212,140,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,top,u*4.5,0,6.283);ctx.fill();}
      sh2(()=>ctx.rect(x-u*0.13,top+u*0.5,u*0.26,y-top-u*0.4),CD('#4A3D45','#5E5058'),1.6);
      sh2(()=>{ctx.moveTo(x-u*0.45,top+u*0.5);ctx.lineTo(x-u*0.38,top-u*0.35);ctx.lineTo(x+u*0.38,top-u*0.35);ctx.lineTo(x+u*0.45,top+u*0.5);ctx.closePath();},css(mixA(mixA(hex('#6A5560'),hex('#E8E2D6'),eS(DAWN)),hex('#FFE0A0'),fl)),1.6);
      sh2(()=>{ctx.moveTo(x-u*0.55,top-u*0.35);ctx.lineTo(x,top-u*0.8);ctx.lineTo(x+u*0.55,top-u*0.35);ctx.closePath();},CD('#4A3D45','#5E5058'),1.6);}
    function rock(x,y,u){sh2(()=>{ctx.ellipse(x,y,u*0.8,u*0.45,0,Math.PI,0);ctx.closePath();},CD('#5D5E80','#A7A49A'),1.6);}
    function stone(x,y,r){ctx.save();ctx.translate(x,y);ctx.scale(1,0.45);ctx.beginPath();ctx.arc(0,0,r*1.3,0,6.283);ctx.restore();ctx.fillStyle=CD('#6B6A8C','#C9C2B4');ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=1.6;ctx.stroke();}
    function cottage(t,cx,base,u,light){
      const w=10*u,hgt=5.6*u,x0=cx-w/2,top=base-hgt,roofH=4.4*u,ov=0.9*u,wx=cx+1.9*u,wy=top+2.6*u;
      let gl;
      if(light>0.01){gl=ctx.createRadialGradient(wx,base+0.6*u,0,wx,base+0.6*u,7*u);gl.addColorStop(0,`rgba(255,205,130,${0.22*light})`);gl.addColorStop(1,'rgba(255,205,130,0)');
        ctx.save();ctx.scale(1,0.42);ctx.fillStyle=gl;ctx.beginPath();ctx.arc(wx,(base+0.6*u)/0.42,7*u,0,6.283);ctx.fill();ctx.restore();}
      const sh=(f,fill,lw=2.2)=>{ctx.save();ctx.translate(0,3);ctx.beginPath();f();ctx.fillStyle=INK;ctx.fill();ctx.restore();ctx.beginPath();f();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.stroke();};
      const chx=cx-2.6*u;sh(()=>ctx.rect(chx-0.7*u,top-roofH*0.95,1.4*u,roofH*0.8),CD('#7A5E66','#B07A6E'));
      sh(()=>ctx.rect(chx-0.9*u,top-roofH*0.95-0.5*u,1.8*u,0.55*u),CD('#8E7078','#C48A7C'));
      sh(()=>ctx.rect(x0,top,w,hgt),CD('#B49C8A','#F1E2CB'));
      ctx.strokeStyle='rgba(58,53,48,.22)';ctx.lineWidth=1.4;for(let i=1;i<4;i++){const y=top+hgt*i/4;ctx.beginPath();ctx.moveTo(x0+0.3*u+(i%2)*u,y);ctx.lineTo(x0+w*0.35+(i%2)*u,y);ctx.stroke();}
      const roof=()=>{ctx.moveTo(x0-ov,top+0.25*u);ctx.lineTo(cx,top-roofH);ctx.lineTo(x0+w+ov,top+0.25*u);ctx.closePath();};
      sh(roof,CD('#6E4656','#D9876E'),2.4);
      ctx.save();ctx.beginPath();roof();ctx.clip();ctx.strokeStyle='rgba(255,236,220,.25)';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x0-ov+4,top+0.25*u-3);ctx.lineTo(cx,top-roofH+5);ctx.lineTo(x0+w+ov-4,top+0.25*u-3);ctx.stroke();ctx.restore();
      ctx.beginPath();roof();ctx.strokeStyle=INK;ctx.lineWidth=2.4;ctx.stroke();
      sh(()=>ctx.arc(cx,top-roofH*0.42,0.75*u,0,6.283),css(mixA(hex(DAWN>0.5?'#BFD6E2':'#5A4A60'),hex('#F6C98A'),0.35*light)),2);
      const dw=2*u,dh=3.5*u,dx=cx-2.8*u;
      sh(()=>{ctx.moveTo(dx-dw/2,base);ctx.lineTo(dx-dw/2,base-dh+dw/2);ctx.arc(dx,base-dh+dw/2,dw/2,Math.PI,0);ctx.lineTo(dx+dw/2,base);ctx.closePath();},CD('#5E4239','#8A5E4C'));
      ctx.fillStyle='#F6D49A';ctx.beginPath();ctx.arc(dx+0.55*u,base-dh*0.45,0.17*u,0,6.283);ctx.fill();
      const ww=3*u,wh=2.4*u,wl=wx-ww/2,wt=wy-wh/2,flick=light*(0.93+0.05*Math.sin(t*2.3)+0.025*Math.sin(t*5.1+1));
      if(flick>0.01){gl=ctx.createRadialGradient(wx,wy,ww*0.3,wx,wy,ww*2.4);gl.addColorStop(0,`rgba(255,214,150,${0.38*flick})`);gl.addColorStop(1,'rgba(255,214,150,0)');ctx.fillStyle=gl;ctx.beginPath();ctx.arc(wx,wy,ww*2.4,0,6.283);ctx.fill();}
      const dayGlass=mixA(hex('#4A3F58'),hex('#CFE3EE'),eS(DAWN));
      const glass=ctx.createLinearGradient(0,wt,0,wt+wh);glass.addColorStop(0,css(mixA(dayGlass,hex('#FFE3A6'),flick)));glass.addColorStop(1,css(mixA(dayGlass,hex('#FFB877'),flick)));
      sh(()=>ctx.rect(wl,wt,ww,wh),glass,2.2);
      ctx.fillStyle=CD('#B06070','#E8836A');
      ctx.beginPath();ctx.moveTo(wl+1.5,wt+1.5);ctx.lineTo(wl+ww*0.24,wt+1.5);ctx.quadraticCurveTo(wl+ww*0.12,wt+wh*0.5,wl+ww*0.2,wt+wh-1.5);ctx.lineTo(wl+1.5,wt+wh-1.5);ctx.fill();
      ctx.beginPath();ctx.moveTo(wl+ww-1.5,wt+1.5);ctx.lineTo(wl+ww*0.76,wt+1.5);ctx.quadraticCurveTo(wl+ww*0.88,wt+wh*0.5,wl+ww*0.8,wt+wh-1.5);ctx.lineTo(wl+ww-1.5,wt+wh-1.5);ctx.fill();
      ctx.strokeStyle=INK;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(wx,wt);ctx.lineTo(wx,wt+wh);ctx.moveTo(wl,wy);ctx.lineTo(wl+ww,wy);ctx.stroke();ctx.strokeRect(wl,wt,ww,wh);
      sh(()=>ctx.rect(wl-0.3*u,wt+wh,ww+0.6*u,0.4*u),CD('#8E7078','#C48A7C'),2);
      return {chx,chTop:top-roofH*0.95-0.5*u,dx,base};
    }
    function smoke(t,x,y,u){const n=7,per=1.05;
      for(let i=0;i<n;i++){const age=((t/per+i)%n)/n,yy=y-age*9*u,xx=x+Math.pow(age,1.4)*5*u+Math.sin(age*5+i)*0.5*u,r=(0.55+age*1.6)*u,a=0.42*Math.sin(Math.PI*Math.min(1,age*1.25))*(1-age*0.5);
        ctx.fillStyle=css(mixA(hex('#C4C8E2'),hex('#FFFFFF'),eS(DAWN)),a);ctx.beginPath();ctx.arc(xx,yy,r,0,6.283);ctx.arc(xx+r*0.7,yy+r*0.2,r*0.7,0,6.283);ctx.fill();}}
    let CH=null;
    function decorate(hi,h,hh,col,t){
      const u=Math.min(W,H)*0.022,cu=u*1.25,light=1-eS(clamp((DAWN-0.15)/0.55)),leaf=css(mixA(col,hex('#2E4A3A'),0.45-0.1*DAWN));
      if(hi===0){for(const [fx,sc] of [[0.03,0.8],[0.52,0.55],[0.555,0.7],[0.76,0.6],[0.795,0.8],[0.93,0.65]])pine(fx*W,hillY(h,fx*W,hh)+2,u*sc,css(mixA(col,hex('#22304A'),0.5-0.25*DAWN)));
        farHouse(0.665*W,hillY(h,0.665*W,hh)+2,u*0.55,light);}
      if(hi===1){fence(h,hh,0.465*W,0.6*W,u);lamp(t,0.455*W,hillY(h,0.455*W,hh),u,light);
        roundTree(0.7*W,hillY(h,0.7*W,hh)+2,u*0.95,leaf);pine(0.75*W,hillY(h,0.75*W,hh)+2,u*0.9,leaf);pine(0.775*W,hillY(h,0.775*W,hh)+2,u*0.65,leaf);
        const cx=0.33*W,base=Math.max(hillY(h,cx-5*cu,hh),hillY(h,cx+5*cu,hh))+0.2*cu;CH=cottage(t,cx,base,cu,light);
        for(const fx of [0.235,0.405]){const x=fx*W,y=hillY(h,x,hh);blob([[x,y-u*0.4,u],[x+u*1.2,y-u*0.7,u*1.2],[x+u*2.3,y-u*0.3,u*0.9]],leaf,2,y+u*0.2);}
        const x0=CH.dx,x1=0.452*W,pts=[];for(let i=0;i<=80;i++){const q=i/80,x=lerp(x0,x1,q);pts.push([x,hillY(h,x,hh)+u*(0.55+1.9*Math.sin(Math.PI*Math.pow(q,0.8)))]);}
        const len=[0];for(let i=1;i<pts.length;i++)len.push(len[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
        const tot=len[len.length-1],n=Math.max(4,Math.round(tot/(u*2.15)));
        for(let i=0;i<n;i++){const d=(i+0.5)/n*tot;let j=1;while(j<len.length-1&&len[j]<d)j++;const f=(d-len[j-1])/(len[j]-len[j-1]||1);stone(lerp(pts[j-1][0],pts[j][0],f),lerp(pts[j-1][1],pts[j][1],f),u*0.62);}
        smoke(t,CH.chx,CH.chTop,cu);}
      if(hi===2){const x=0.12*W,y=hillY(h,x,hh);roundTree(x,y+2,u*1.12,leaf);
        for(const fx of [0.5,0.9]){const x2=fx*W,y2=hillY(h,x2,hh);blob([[x2,y2-u*0.3,u*0.8],[x2+u*1,y2-u*0.55,u*0.95],[x2+u*1.9,y2-u*0.2,u*0.7]],leaf,2,y2+u*0.2);}
        for(const fx of [0.585,0.715])rock(fx*W,hillY(h,fx*W,hh)+u*0.9,u);
        for(const f of FLOW){const x=f.x*W,y=hillY(h,x,hh)+f.d*H;ctx.fillStyle=f.c;ctx.globalAlpha=0.8;ctx.beginPath();ctx.arc(x,y,f.r*u,0,6.283);ctx.fill();ctx.globalAlpha=1;}}
    }
    // union of circles with an ink outline and a solid offset shadow, like the app's cards (clouds, bushes, tree tops)
    function blob(circles,fill,shadow=3,flatBottom=null){
      const path=()=>{ctx.beginPath();for(const [x,y,r] of circles){ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,6.283);}
        if(flatBottom){const xs=circles.map(c=>c[0]),r0=circles[0][2];ctx.rect(Math.min(...xs),flatBottom-r0*0.9,Math.max(...xs)-Math.min(...xs),r0*0.9);}};
      ctx.save();if(shadow){ctx.translate(0,shadow);path();ctx.fillStyle=INK;ctx.fill();ctx.translate(0,-shadow);}
      path();ctx.strokeStyle=INK;ctx.lineWidth=4;ctx.lineJoin='round';ctx.stroke();path();ctx.fillStyle=fill;ctx.fill();ctx.restore();
    }
    const rc=rng(19),GRASS=HILLS_SEED();
    function HILLS_SEED(){const out=[];for(let h=0;h<3;h++){const a=[];for(let i=0;i<16;i++)a.push({u:rc(),d:0.03+rc()*0.16,s:0.7+rc()*0.6});out.push(a);}return out;}
    const CLOUDS=[{x:0.03,a:0.2,w:0.9,k:0.93},{x:0.83,a:0.27,w:0.75,k:0.94},{x:0.36,a:0.12,w:0.55,k:0.91}];
    function hillY(h,x,hy){const u=x/W;return hy+H*(h.base-h.amp*(0.6*Math.sin(u*Math.PI*h.fr[0]+h.ph[0])+0.4*Math.sin(u*Math.PI*h.fr[1]+h.ph[1])));}

    function drawShooting(t,off){   // one early shooting star while it's still night
      const t0=S.night.s+0.35,life=0.9,u=(t-t0)/life;if(u<0||u>1)return;
      const ang=Math.PI*1.14,dx=Math.cos(ang),dy=-Math.sin(ang),e=eOut(u);
      const hx=0.82*W+dx*0.26*W*e,hy=0.12*H+off*0.98+dy*0.26*W*e;
      const L=0.12*W*Math.sin(Math.PI*Math.min(1,u*1.15)),tx=hx-dx*L,ty=hy-dy*L,a=Math.min(1,u*6)*(1-Math.max(0,(u-0.7)/0.3));
      const g=ctx.createLinearGradient(hx,hy,tx,ty);g.addColorStop(0,`rgba(240,246,255,${a})`);g.addColorStop(1,'rgba(240,246,255,0)');
      ctx.save();ctx.strokeStyle=g;ctx.lineWidth=2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(hx,hy);ctx.lineTo(tx,ty);ctx.stroke();ctx.restore();
    }

    function floodR(fl,sr){return lerp(sr*3.2,Math.hypot(W,H)*1.2,eIOq(fl));}
    function sunPos(t,hy){const r=eIOq(P('sun',t));return[0.68*W,hy+H*0.06-r*H*0.25];}
    function drawSky(t){
      const tp=eIO(P('tilt',t)),dawn=eS(clamp((t-S.tilt.s-S.tilt.d*0.35)/(S.sun.e-S.tilt.s-S.tilt.d*0.35)));
      DAWN=dawn;const HY=H*0.66,hy=lerp(HY+H*1.35,HY,tp),off=hy-HY;   // horizon on screen; off = how far the camera still looks up
      const fl=P('flood',t);
      if(fl>=1){ctx.fillStyle=css(CREAM);ctx.fillRect(0,0,W,H);return;}
      // sky gradient: anchored to the horizon so it moves with the camera
      const g=ctx.createLinearGradient(0,hy-H*1.9,0,hy);
      const top=mixA(NIGHT_TOP,DAWN_TOP,dawn*0.55),mid=mixA(mixA(NIGHT_TOP,NIGHT_LOW,0.5),DAWN_MID,dawn*0.85),low=mixA(NIGHT_LOW,DAWN_LOW,dawn);
      g.addColorStop(0,css(NIGHT_TOP));g.addColorStop(0.45,css(top));g.addColorStop(0.8,css(mid));g.addColorStop(1,css(low));
      ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
      // stars live in the sky above the horizon; tilting down carries them out through the top edge (no fading)
      for(const s of stars){
        const y=HY-(0.72+s.a*1.25)*H+off*s.k, x=s.x*W;if(y<-24||y>H+24)continue;
        const tw=0.55+0.45*Math.sin(t*s.sp+s.tw);
        if(s.big){ctx.save();ctx.globalAlpha=0.75+0.25*tw;ctx.shadowColor='#dbe8ff';ctx.shadowBlur=18;ctx.fillStyle='#eef4ff';star5(x,y,s.r*(0.9+0.1*tw),s.rot);ctx.restore();}
        else{ctx.globalAlpha=tw;ctx.fillStyle='#e8efff';ctx.beginPath();ctx.arc(x,y,s.r,0,6.283);ctx.fill();ctx.globalAlpha=1;}
      }
      drawShooting(t,off);
      for(const c of CLOUDS){const cy=HY-c.a*H+off*c.k,cx=c.x*W+(t*6*c.w),u=Math.min(W,H)*0.05*c.w;if(cy<-u*3||cy>H+u*3)continue;
        const col=css(mixA(hex('#3A4270'),hex('#FFF2E4'),eS(dawn)));
        blob([[cx,cy,u],[cx+u*1.1,cy-u*0.55,u*1.25],[cx+u*2.3,cy-u*0.2,u*1.05],[cx+u*3.2,cy+u*0.1,u*0.8]],col,3,cy+u*0.9);}
      // sun rises behind the far hill
      const [sx,sy]=sunPos(t,hy),sr=Math.min(W,H)*0.07;
      if(t>=S.sun.s-0.2){
        const gl=ctx.createRadialGradient(sx,sy,sr*0.8,sx,sy,sr*(3.2+dawn));gl.addColorStop(0,`rgba(255,206,150,${0.38*dawn})`);gl.addColorStop(1,'rgba(255,206,150,0)');
        ctx.fillStyle=gl;ctx.beginPath();ctx.arc(sx,sy,sr*(3.2+dawn),0,6.283);ctx.fill();
        ctx.fillStyle='#FFDD9A';ctx.strokeStyle=INK;ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(sx,sy,sr,0,6.283);ctx.fill();ctx.stroke();
        ctx.strokeStyle='rgba(255,246,222,.9)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(sx,sy,sr*0.78,0,6.283);ctx.stroke();
      }
      // hills: flat fills, ink outline; nearer layers sit lower and move a touch more with the camera
      for(const h of HILLS){
        const hh=HY+off*h.k,col=mixA(hex(h.dusk),hex(h.day),eS(dawn));
        const hi=HILLS.indexOf(h);let topY=1e9;for(let x=0;x<=W;x+=40)topY=Math.min(topY,hillY(h,x,hh));if(topY-30*Math.min(W,H)*0.022>H)continue;   // tall things stand on it
        ctx.beginPath();ctx.moveTo(-4,H+4);for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh));ctx.lineTo(W+4,H+4);ctx.closePath();
        ctx.fillStyle=css(col);ctx.fill();
        ctx.save();ctx.clip();ctx.beginPath();for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh)+5);
        ctx.strokeStyle=css(mixA(col,[255,252,240],0.28));ctx.lineWidth=7;ctx.stroke();   // lighter rim, like the shelf's top band
        ctx.strokeStyle=css(mixA(col,hex(INK),0.35),0.55);ctx.lineWidth=1.6;ctx.lineCap='round';
        for(const g of GRASS[hi]){const x=g.u*W,y=hillY(h,x,hh)+g.d*H*0.7,l=7*g.s;ctx.beginPath();ctx.moveTo(x-l*0.5,y);ctx.lineTo(x-l*0.15,y-l);ctx.moveTo(x+l*0.1,y);ctx.lineTo(x+l*0.45,y-l*0.8);ctx.stroke();}
        ctx.restore();
        ctx.beginPath();for(let x=-4;x<=W+4;x+=8)ctx.lineTo(x,hillY(h,x,hh));ctx.strokeStyle=INK;ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.stroke();
        decorate(hi,h,hh,col,t);
      }
      // sunlight floods out from the sun until the screen is the day's cream paper
      if(fl>0){
        const R=floodR(fl,sr),grow=eS(clamp(fl/0.3));   // brightens out of the existing halo instead of popping in
        const warm=1-eS(clamp((fl-0.35)/0.65));   // warm while spreading, cream once it fills the page
        const gf=ctx.createRadialGradient(sx,sy,R*0.2,sx,sy,R);
        gf.addColorStop(0,css(mixA(CREAM,hex('#FFE2AE'),warm),grow));gf.addColorStop(0.55,css(mixA(CREAM,hex('#FBE3C6'),warm),grow));
        gf.addColorStop(0.8,css(mixA(CREAM,hex('#F7CFB0'),warm),0.85*grow));gf.addColorStop(1,css(hex('#F7CFB0'),0));
        ctx.fillStyle=gf;ctx.beginPath();ctx.arc(sx,sy,R,0,6.283);ctx.fill();
      }
    }
    // how lit a screen point is by the flood (0..1), so the greeting's ink can change exactly as the light reaches it
    function litAt(t,px,py){const fl=P('flood',t);if(fl<=0)return 0;if(fl>=1)return 1;
      const HY=H*0.66,[sx,sy]=sunPos(t,HY),sr=Math.min(W,H)*0.07,R=floodR(fl,sr);
      return clamp((R*0.92-Math.hypot(px-sx,py-sy))/(R*0.3));}

    // ── stage: the recap cards and greeting at a design height of 900, scaled to the window (as in the prototype)
    const stage = root.querySelector('.sr-stage'), paperEl = root.querySelector('.sr-paper');
    let SC = 1, SW = 1440, OX = 0, OY = 0;
    function fitStage() {
        const sh = innerHeight / 900; SW = innerWidth / sh;
        if (SW < 1440) { SW = 1440; SC = innerWidth / 1440; } else { SW = Math.min(SW, 2100); SC = sh; }
        OX = innerWidth / 2 - SW / 2 * SC; OY = innerHeight / 2 - 450 * SC;
        stage.style.width = SW + 'px'; stage.style.transform = `translate(${-SW / 2 * SC}px,${-450 * SC}px) scale(${SC})`;
    }
    const view = () => ({ L: -OX / SC, R: (innerWidth - OX) / SC, T: -OY / SC, B: (innerHeight - OY) / SC });
    const toStage = (x, y) => ({ x: (x - OX) / SC, y: (y - OY) / SC });
    function el(html, x, y, w, h, cls = '') {
        const d = document.createElement('div'); d.className = 'a ' + cls; d.style.left = x + 'px'; d.style.top = y + 'px';
        if (w) d.style.width = w + 'px'; if (h) d.style.height = h + 'px'; d.innerHTML = html; stage.appendChild(d); return d;
    }
    const box = (e, r) => { e.style.left = r.x + 'px'; e.style.top = r.y + 'px'; if (r.w != null) e.style.width = r.w + 'px'; if (r.h != null) e.style.height = r.h + 'px'; };
    const setT = (e, x, y, s = 1, o = 1, r = 0) => { e.style.transform = `translate(${x - parseFloat(e.style.left)}px,${y - parseFloat(e.style.top)}px) rotate(${r}deg) scale(${s})`; e.style.opacity = o; };
    const vis = (e, v) => { e.style.visibility = v ? 'visible' : 'hidden'; };
    const lerpR = (a, b, u) => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), w: lerp(a.w, b.w, u), h: lerp(a.h, b.h, u) });
    const arc = (p0, p1, u, lift) => { const mx = (p0.x + p1.x) / 2, my = Math.min(p0.y, p1.y) - lift, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u; return { x: a * p0.x + b * mx + c * p1.x, y: a * p0.y + b * my + c * p1.y }; };
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // greeting, written in pen
    const gsvg = (g, stroke) => `<svg viewBox="${g.vb.join(' ')}" width="100%" height="100%" style="overflow:visible">${g.d.map((d) => `<path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="${stroke}" stroke-linejoin="round"/>`).join('')}</svg>`;
    const GMH = 64, GMW = GMH * GLY.gm.vb[2] / GLY.gm.vb[3], NMH = 60, NMW = NMH * GLY.name.vb[2] / GLY.name.vb[3];
    const gWrap = el(gsvg(GLY.gm, 1.6), 0, 0, GMW, GMH), nWrap = el(gsvg(GLY.name, 0.8), 0, 0, NMW, NMH);
    gWrap.style.transformOrigin = '0 0'; nWrap.style.transformOrigin = '0 0';
    const gPaths = [...gWrap.querySelectorAll('path')], gLens = gPaths.map((p) => p.getTotalLength()), gTot = gLens.reduce((a, b) => a + b, 0);
    let acc = 0;
    const gSched = gLens.map((L) => { const d = Math.max(0.03, L / gTot * 1.2); const s = acc; acc += d * 0.8; return [s, d]; });
    const gEnd = Math.max(...gSched.map(([s, d]) => s + d)); gSched.forEach((v) => { v[0] /= gEnd; v[1] /= gEnd; });
    gPaths.forEach((p, i) => { p.style.strokeDasharray = gLens[i]; });
    const GREET_MID_S = 1.55;
    const subEl = el(esc(document.getElementById('t-sub')?.textContent || ''), 0, 0, 700, 22, 'sr-sub');
    subEl.style.transformOrigin = '0 0';

    // where the header's text really is: the pen origin and baseline of each word, read live (fonts load late)
    function penAt(span, g, H0) {
        if (!span) return null;
        // a 100px-wide mark at the pen origin: its left/top is the origin, its on-screen width gives the page's zoom.
        // (The span's height can't be used for the font size: with line-height normal it depends on the font, and
        // Sacramento's is much taller than Dancing Script's, so the name landed about 20% too big.)
        const mark = document.createElement('span'); mark.style.cssText = 'display:inline-block;width:100px;height:0;vertical-align:baseline;margin-right:-100px';
        span.prepend(mark);
        const r = mark.getBoundingClientRect(); mark.remove();
        const fontPx = parseFloat(getComputedStyle(span).fontSize) * (r.width / 100);
        const p = toStage(r.left, r.top), unit = fontPx / 100 / SC;   // stage px per glyph unit (glyphs are drawn at 100px)
        const s = unit * g.vb[3] / H0;
        return { x: p.x + g.vb[0] * unit, y: p.y + g.vb[1] * unit, s };
    }
    const realGm = () => penAt(document.querySelector('#greet .gm'), GLY.gm, GMH);
    const realNm = () => penAt(document.querySelector('#greet .nm'), GLY.name, NMH);

    // recap cards
    const y = recap.yesterday;
    const cards = [];
    const A = el(`<div class="rc"><h3>Yesterday <span>${esc(y.label)}</span></h3><div class="rc-row">
        <div data-ph class="rc-ph"></div><div><div class="rc-big">${y.rest ? 'Rest day' : y.total || y.focused ? esc(y.focusedText) : 'A quiet day'}</div>
        <div class="muted">${y.rest ? 'you took the day off' : y.total ? `focused · ${y.stamped} of ${y.total} stamped` : y.focused ? 'focused' : 'nothing was planned'}</div></div></div></div>`, 0, 0, 380, 200, 'sr-card');
    cards.push(A);
    let B = null;
    if (recap.firstThing) {
        B = el(`<div class="rc"><h3>First thing today <span>from last night</span></h3><div class="hand">${esc(recap.firstThing)}</div></div>`, 0, 0, 380, 200, 'sr-card');
        cards.push(B);
    }
    const stampEl = y.stamped ? el(stampHtml(y.subject, { size: 84, label: y.allDone ? 'ALL DONE' : 'DONE', rot: -10 }), 0, 0, 84, 84, '') : null;
    if (stampEl) stampEl.style.transformOrigin = '0 0';

    const CW = 380, G = 48;
    let KR = 1.3, ROW = [];
    function layout() {
        KR = Math.min(1.32, (SW - 2 * 60 - 2 * G) / (3 * CW));
        const n = cards.length, step = CW * KR + G;
        ROW = cards.map((_, i) => ({ x: SW / 2 + (i - (n - 1) / 2) * step - CW / 2, y: 340, w: CW, h: 200 }));
    }
    const phPos = () => { let e = A.querySelector('[data-ph]'), x = 0, yy = 0; while (e && e !== A) { x += e.offsetLeft; yy += e.offsetTop; e = e.offsetParent; } return { x, y: yy }; };
    // the stamp book card on Today: the stamp lands just right of its little stack
    function bookSlot() {
        const st = document.querySelector('#t-book .bookstack');
        if (!st) return null;
        const r = st.getBoundingClientRect(); return toStage(r.right + 4, r.top + r.height / 2 - 22);
    }

    let handedOff = false;
    function handOff() {
        if (handedOff) return; handedOff = true;
        document.body.classList.remove('sunrise-wait'); document.body.classList.add('sunrise-rise');
        setTimeout(() => document.body.classList.remove('sunrise-rise'), 2400);
    }

    function render(t) {
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0); drawSky(t);
        const V = view();
        const fl = P('flood', t), op = P('out', t);
        paperEl.style.opacity = eS(clamp((fl - 0.55) / 0.45));
        // the page shows through once the light has become paper and the recap is leaving
        const show = eS(clamp((op - 0.3) / 0.35));
        cv.style.opacity = 1 - show; paperEl.style.opacity = Math.min(paperEl.style.opacity, 1 - show);
        if (op > 0.3) handOff();

        // greeting: written big in the sky, then glides to the header during the recap
        const wp = P('write', t), rp = eIOq(P('recap', t));
        const midX = SW / 2 - (GMW + 14 + NMW) * GREET_MID_S / 2, midY = 170;
        const gT = realGm() || { x: 60, y: 30, s: 1 }, nT = realNm() || { x: gT.x + (GMW + 14) * gT.s, y: gT.y, s: gT.s };
        const gs = lerp(GREET_MID_S, gT.s, rp), gx = lerp(midX, gT.x, rp), gy = lerp(midY, gT.y, rp);
        const ns = lerp(GREET_MID_S, nT.s, rp), nx = lerp(midX + (GMW + 14) * GREET_MID_S, nT.x, rp), ny = lerp(midY + 4 * GREET_MID_S, nT.y, rp);
        const dp = Math.min(1, wp / 0.78);
        gPaths.forEach((p, i) => { const [s, d] = gSched[i]; const q = clamp((dp - s) / d); p.style.strokeDashoffset = gLens[i] * (1 - q); p.style.fillOpacity = clamp((q - 0.7) / 0.3); });
        vis(gWrap, t >= S.write.s); vis(nWrap, t >= S.write.s);
        const np = eIO(clamp((wp - 0.6) / 0.4));
        const inkAt = (x, yy) => css(mixA(hex('#FFF4E2'), hex('#3A3530'), litAt(t, OX + x * SC, OY + yy * SC)));
        gWrap.style.color = inkAt(gx + GMW * gs / 2, gy + GMH * gs / 2); nWrap.style.color = inkAt(nx + NMW * ns / 2, ny + NMH * ns / 2);
        const float = t >= S.write.e && rp < 1 ? Math.sin((t - S.write.e) * 1.3) * 4 * (1 - rp) : 0;
        setT(gWrap, gx, gy + float, gs);
        setT(nWrap, nx, ny + float + (1 - np) * 30 * ns, ns, eS(clamp(np * 1.25)));
        // the date line under the greeting: Today fills it in while the animation is already playing, so copy it live
        const subTxt = document.getElementById('t-sub')?.textContent || '';
        if (subEl.textContent !== subTxt) subEl.textContent = subTxt;
        const subR = document.getElementById('t-sub')?.getBoundingClientRect();
        const so = eS(clamp((rp - 0.8) / 0.2)); const sp = subR ? toStage(subR.left, subR.top) : { x: 62, y: 108 };
        const subK = (parseFloat(document.getElementById('page')?.style.zoom) || 1) / SC;   // the page is zoomed to the window; the stage is scaled on its own
        setT(subEl, sp.x, sp.y + (1 - so) * 10, subK, so * (1 - show)); vis(subEl, so > 0);
        if (show >= 1) { gWrap.style.opacity = 0; nWrap.style.opacity = 0; }

        // recap cards: slide in from the left, bottom and right edges, then leave through the right edge
        const cardR = [];
        cards.forEach((e, k) => {
            const u = eOut(clamp((t - S.recap.s - k * 0.12) / (S.recap.d * 0.9)));
            const ov = CW * (KR - 1) / 2 + 40;
            const from = [{ ...ROW[k], x: V.L - CW - ov }, { ...ROW[k], y: V.B + ov }][k] || ROW[k];
            let r = lerpR(from, ROW[k], u);
            const ex = eIn(clamp((op - 0.04 - k * 0.07) / 0.42));
            if (ex > 0) r = { ...r, x: lerp(ROW[k].x, V.R + 40 + CW * (KR - 1), ex) };
            r.k = KR; box(e, r);
            e.style.transformOrigin = '50% 50%'; e.style.transform = `rotate(${[lerp(-4, 0, u), lerp(3, 0, u)][k] || 0}deg) scale(${KR})`;
            vis(e, t >= S.recap.s && ex < 1); cardR.push(r);
        });
        // stamp: pressed onto the Yesterday card, rides with it, then arcs into the stamp book card
        const pr = clamp((t - S.recap.s - S.recap.d * 0.75) / 0.55), down = eIn(clamp(pr / 0.55)), reb = clamp((pr - 0.55) / 0.45);
        const dip = pr >= 0.55 ? Math.sin(Math.PI * reb) * 2 : 0; A.style.marginTop = dip + 'px';
        if (stampEl) {
            const pS = pr < 0.55 ? lerp(1.7, 0.93, down) : lerp(0.93, 1, eOut(reb)), pY = pr < 0.55 ? lerp(-70, 0, down) : 0, pO = eS(clamp(pr / 0.25));
            const inCard = (r, px, py) => ({ x: r.x + r.w / 2 + (px - r.w / 2) * r.k, y: r.y + r.h / 2 + (py - r.h / 2) * r.k });
            const PH = phPos(), stA = inCard(cardR[0], PH.x, PH.y), k0 = cardR[0].k;
            const slot = bookSlot();
            const su = eIO(clamp(op / 0.6));
            if (su > 0 && slot) { const p = arc(stA, slot, su, 120); setT(stampEl, p.x, p.y, lerp(k0, 44 / 84, su), 1 - eS(clamp((op - 0.75) / 0.25))); }
            else setT(stampEl, stA.x - (pS - 1) * 42 * k0, stA.y + pY * k0 - (pS - 1) * 42 * k0 + dip, pS * k0, su > 0 ? 1 - su : pO);
            vis(stampEl, pr > 0);
            A.querySelector('[data-ph]').style.opacity = pr >= 0.55 ? 0 : 1;
        }
    }

    // ── loop
    let T = 0, last = performance.now(), raf = 0, done = false;
    function frame(ts) {
        const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
        T = Math.min(TOTAL, T + dt);
        render(T);
        if (T >= TOTAL) return finish();
        raf = requestAnimationFrame(frame);
    }
    function finish() {
        if (done) return; done = true;
        cancelAnimationFrame(raf);
        handOff();
        removeEventListener('keydown', onKey, true); removeEventListener('resize', onResize);
        root.classList.add('gone');
        setTimeout(() => { root.remove(); document.documentElement.classList.remove('ov-sunrise'); resolve(); }, 250);
    }
    const skip = () => { if (T < S.read.s) T = S.read.s; else if (T < S.out.s) T = S.out.s; };
    function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); T = S.out.s; }
        else if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); skip(); }
    }
    const onResize = () => { size(); layout(); };
    root.addEventListener('click', skip);
    addEventListener('keydown', onKey, true);
    addEventListener('resize', onResize);
    size(); layout();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) T = S.read.s;
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { last = performance.now(); raf = requestAnimationFrame(frame); });
    });
}
