import { hasLineOfSightXZ } from './logic.ts';
import type { BuiltSnowTrainWorld } from './sceneBuilder.ts';
import { activeCaches, band, bands, cachesInSnow, distanceHome, landmarks, platform, zoneColors, zoneNames, type Point } from './terrain.ts';

type Project = (x:number,y:number,z:number) => Point2D & {visible:boolean};
type Point2D = {x:number; y:number};

export function navigation(root:HTMLElement, world:BuiltSnowTrainWorld) {
  const ui=document.createElement('div');
  ui.id='snow-nav';
  const xMap=(x:number)=> (60-x)*5+42;
  const zMap=(z:number)=> (110-z)*5+35;
  ui.innerHTML=`
    <button id="field-guide" class="p3d-btn" aria-expanded="false">◇ 區域圖　N</button>
    <div id="return-marker"><b>➤</b><span></span></div>
    <div id="field-map" hidden>
      <div class="field-sheet">
        <svg viewBox="0 0 684 680" aria-label="地圖全景">
          <defs>
            <clipPath id="limits"><rect x="42" y="35" width="600" height="600" rx="5"/></clipPath>
            <pattern id="grid" patternUnits="userSpaceOnUse" width="50" height="50" x="42" y="35">
              <path d="M0 50V0H50" fill="none" stroke="#b7d6f5" stroke-opacity=".2"/>
            </pattern>
          </defs>
          <g clip-path="url(#limits)">
            <rect x="42" y="35" width="600" height="600" fill="#392952"/>
            ${bands.map((r,i)=>`<circle cx="${xMap(platform.x)}" cy="${zMap(platform.z)}" r="${5*r}" fill="${['#194738','#594725','#463e2e','#512b36'][i]}" stroke="${zoneColors[[1,1,2,3][i]]}" stroke-dasharray="5 4"/>`).reverse().join('')}
            <rect x="42" y="35" width="600" height="600" fill="url(#grid)"/>
            ${world.baseColliders.filter(b=>b.blocksBullets).map(b=>`<rect x="${xMap(b.maxX)}" y="${zMap(b.maxZ)}" width="${5*(b.maxX-b.minX)}" height="${5*(b.maxZ-b.minZ)}" fill="#0e2031" stroke="#9ab6c7"/>`).join('')}
            ${landmarks.map(({name,x,z})=>`<text x="${xMap(x)}" y="${zMap(z)-22}">${name}</text>`).join('')}
            <text x="${xMap(platform.x)}" y="624" fill="#74fbe1">列車撤離</text>
            <g id="field-player"><circle r="13" fill="none" stroke="white"/><circle r="6" fill="#fff"/></g>
          </g>
          <text x="342" y="21">▲ 北</text>
          <text x="342" y="661">南　／　每格 10 m</text>
        </svg>
        <section>
          <small>STATION　/　120 × 120 m</small>
          <h2>雪線搜索區</h2>
          <p>北側深入搜索，南側列車撤離。<br>按住 A ＋ S 往北。</p>
          <h3>01　外圍</h3><p>0–44 m　穩定補給</p>
          <h3>02　中層</h3><p>44–76 m　巡邏異獸</p>
          <h3>03　深處</h3><p>76 m 以上　獸巢與站長室</p>
          <div>${zoneColors.map((c,i)=>`<span style="color:${c}">● ${[1,1.4,2,2.8][i].toFixed(1)}× </span>`).join('')}</div>
          <p>◇ 搜索點　✧ 藏點地形<br>只在附近、視線可及時標記。</p>
          <button class="p3d-btn">返回探索　N</button>
        </section>
      </div>
    </div>`;
  root.append(ui);
  const map=ui.querySelector<HTMLElement>('#field-map')!;
  const open=ui.querySelector<HTMLButtonElement>('#field-guide')!;
  const player=ui.querySelector<SVGGElement>('#field-player')!;
  const home=ui.querySelector<HTMLElement>('#return-marker')!;
  const arrow=home.querySelector('b')!;
  const distance=home.querySelector('span')!;
  const toggle=(show=map.hidden)=>{
    map.hidden=!show;
    open.setAttribute('aria-expanded',String(show));
  };
  open.onclick=()=>toggle();
  map.querySelector('button')!.onclick=()=>toggle(false);
  const marker=(text:string,kind:string)=>{
    const el=document.createElement('span');
    el.className='field-label '+kind;
    el.textContent=text;
    el.hidden=true;
    ui.append(el);
    return el;
  };
  const pois=landmarks.map(l=>marker(l.name,'poi'));
  const loot=world.crates.map((_,i)=>marker(i?'◇':'◆ 金色補給箱',i?'loot':'gold'));
  const hidden=cachesInSnow.map(c=>marker('✧ '+c.kind,'cache'));
  let active:number[]=[];
  return {
    toggle, get visible(){return !map.hidden;},
    reset(seed:number){active=activeCaches(seed); toggle(false);},
    get active(){return active.slice();},
    update(p:Point, exterior:boolean, project:Project) {
      ui.hidden=root.dataset.phase!=='playing';
      const w=innerWidth,h=innerHeight;
      const dist=distanceHome(p);
      const title=zoneNames[band(p)]+'　◇ N';
      if(open.textContent!==title) open.textContent=title;
      if(!map.hidden) player.setAttribute('transform',`translate(${xMap(p.x)} ${zMap(p.z)})`);
      const hero=project(p.x,0.9,p.z);
      const put=(el:HTMLElement,pt:Point,y:number,r:number,enabled=true,site=false)=>{
        const dx=pt.x-p.x,dz=pt.z-p.z;
        const close=exterior&&enabled&&dx*dx+dz*dz<r*r;
        el.hidden=!close;
        if(!close) return;
        const sc=project(pt.x,y,pt.z);
        if(!sc.visible||sc.x<45||sc.y<65||sc.x>w-45||sc.y>h-50||
          (!site&&!hasLineOfSightXZ(p.x,p.z,pt.x,pt.z,world.colliders))) {el.hidden=true;return;}
        if(site && Math.abs(sc.x-hero.x)<75 && Math.abs(sc.y-hero.y)<48) sc.y=hero.y-52;
        el.style.left=Math.round(sc.x)+'px';
        el.style.top=Math.round(sc.y)+'px';
      };
      landmarks.forEach((pt,i)=>put(pois[i],pt,pt.type==='tower'||pt.type==='office'?10.5:5,20,true,true));
      world.crates.forEach((c,i)=>put(loot[i],c,1.65,10,c.items.length>0));
      cachesInSnow.forEach((c,i)=>put(hidden[i],c,1.7,9,active.includes(i)));
      home.hidden=!exterior || dist<3;
      if(!home.hidden) {
        const screen=project(platform.x,0.3,platform.z);
        const a=Math.atan2(screen.y-h/2,screen.x-w/2);
        const k=Math.min((w/2-105)/Math.abs(Math.cos(a)),(h/2-112)/Math.abs(Math.sin(a)));
        home.style.left=Math.round(w/2+Math.cos(a)*k)+'px';
        home.style.top=Math.round(h/2+Math.sin(a)*k)+'px';
        arrow.style.transform=`rotate(${a}rad)`;
        distance.textContent='列車撤離　'+Math.round(dist)+' m';
      }
    },
  };
}
