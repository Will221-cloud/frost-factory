import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildings, cachesInSnow, landmarks, platform, bands, zoneColors } from './terrain.ts';
import { createSeededRng } from './expedition.ts';

// A baked snow surface keeps roads, paint and wind streaks out of the draw loop.
export function snowfield() {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d')!;
  const rng = createSeededRng(8181);
  g.scale(2048/128,2048/128);
  g.translate(64,14);
  g.fillStyle = '#819eb8';
  g.fillRect(-64,-14,128,128);
  for (let i=0;i<2800;i++) {
    const x = rng()*128-64, z = rng()*128-14;
    g.fillStyle = i%3 ? '#e5f6ff12' : '#182e4e15';
    g.beginPath();
    g.ellipse(x,z,rng()*5,0.08+rng()*0.75,-0.35,0,Math.PI*2);
    g.fill();
  }
  for (const path of [
    [[-5,0],[-18,19],[-34,30],[-34,57],[-26,78],[-27,100]],
    [[-5,0],[3,19],[3,40],[-4,58],[3,73],[4,92],[26,92],[40,94]],
    [[-5,0],[13,9],[29,29],[32,61],[24,79],[26,92]],
    [[-53,37],[-25,35],[3,40],[32,39],[54,45]],
    [[-51,72],[-26,78],[3,73],[24,79],[54,77]],
  ]) {
    g.beginPath();
    for (const [x,z] of path) g.lineTo(x,z);
    for (const [width,color] of [[5,'#c8e0ee60'],[3.6,'#445f7c88'],[2.8,'#94acbf'],[1.7,'#526e8780'],[1.35,'#92abbe']] as const) {
      g.lineWidth=width; g.strokeStyle=color; g.stroke();
    }
  }
  for(let i=0;i<45000;i++) {
    g.fillStyle = i%2 ? '#09264c26' : '#ffffff42';
    g.fillRect(rng()*128-64,rng()*128-14,rng()*0.32,0.08);
  }
  g.setLineDash([1.2,0.65]);
  bands.forEach((radius,i) => {
    g.strokeStyle = zoneColors[[1,1,2,3][i]];
    g.lineWidth=0.18;
    g.beginPath(); g.arc(platform.x,platform.z,radius,0,Math.PI*2); g.stroke();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildTerrain(scene: THREE.Scene) {
  const snow = 0xd3e8f1, steel = 0x253d56, amber = 0xf7a43a, ice = 0x70d4eb;
  const mat = new THREE.MeshLambertMaterial({vertexColors:true});
  // Fade only the part of a roof or cliff between the orthographic camera
  // and the player's silhouette. Keep the rest opaque and depth-tested.
  const hero = new THREE.Vector3();
  mat.onBeforeCompile = shader => {
    shader.uniforms.heroView = {value:hero};
    shader.vertexShader = 'varying vec3 terrainView;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nterrainView=mvPosition.xyz;');
    shader.fragmentShader = 'uniform vec3 heroView; varying vec3 terrainView;\n' +
      shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        vec3 delta = terrainView - heroView;
        if (delta.z > 0.0 && dot(delta.xy,delta.xy) < 4.0) {
          float fade = smoothstep(1.10,2.0,length(delta.xy));
          if (fade < fract(dot(floor(gl_FragCoord.xy),vec2(.7549,.5698)))) discard;
        }`);
  };
  const cube = new THREE.BoxGeometry().toNonIndexed();
  const shard = new THREE.CylinderGeometry(0.62,1,1,6).toNonIndexed();
  const pieces: THREE.BufferGeometry[] = [];
  const rng = createSeededRng(91);
  function part(x:number,y:number,z:number,w:number,h:number,d:number,color:number,angle=0,rock=false) {
    const geo = (rock ? shard : cube).clone();
    geo.deleteAttribute('uv');
    geo.scale(w,h,d).rotateZ(angle).translate(x,y,z);
    const rgb = new THREE.Color(color);
    const data = new Float32Array(geo.attributes.position.count*3);
    for(let i=0;i<data.length;i+=3) rgb.toArray(data,i);
    geo.setAttribute('color',new THREE.BufferAttribute(data,3));
    pieces.push(geo);
  }
  // Batch each landmark separately so that the camera can cull distant clusters.
  function flush() {
    const mesh = new THREE.Mesh(mergeGeometries(pieces),mat);
    mesh.receiveShadow = mesh.castShadow = true;
    scene.add(mesh);
    pieces.length = 0;
  }
  landmarks.forEach(({x,z,type},i) => {
    const {minX,maxX,minZ,maxZ}=buildings[i];
    const w=maxX-minX, d=maxZ-minZ;
    part(x,0.1,z,w+0.4,0.2,d+0.4,steel);
    if(type==='cargo') {
      for(const side of [-1,1]) {
        part(x,1.3,z+side,7.9,2.5,1.95,side>0?0xba5534:0x43728c);
        for(let j=-3.6;j<=3.7;j+=0.48) part(x+j,1.3,z+side*2,0.09,2.3,0.1,steel);
      }
      part(x,2.59,z,8,0.18,4,snow);
    } else if(type==='nest') {
      for(let j=0;j<12;j++) {
        const a=j*Math.PI/6, h=2+rng()*3;
        part(x+Math.cos(a)*2.3,h/2,z+Math.sin(a)*1.8,0.6,h,0.6,j%2?0x652d56:0x982943,-Math.cos(a)*0.28,true);
      }
      part(x,3,z,1.3,6,1.3,0xe45847,0,true);
    } else if(type==='tower'||type==='stop') {
      const h=type==='tower'?7:3;
      for(const dx of [-1,1]) for(const dz of [-1,1])
        part(x+dx*(w/2-0.25),h/2,z+dz*(d/2-0.25),0.28,h,0.28,steel);
      part(x,h,z,w+0.5,0.36,d+0.5,steel);
      part(x,h+0.25,z,w+0.6,0.2,d+0.6,snow);
      part(x,h-0.32,z+d/2,w,0.26,0.2,amber);
      if(type==='tower') {
        for(let j=0;j<10;j++) part(x,j*0.62+0.4,z+1.26,2.4,0.13,0.15,steel);
        part(x,h+1,z,0.2,2,0.2,steel);
        part(x+0.75,h+1.75,z,1.5,0.65,0.1,amber);
      } else part(x,0.55,z,w,1,d,0x496579);
    } else {
      const office=type==='office', h=office?4.6:3.2;
      part(x,h/2,z,w,h,d,office?0xe7edf0:0x42627e);
      part(x,h,z,w+0.45,0.48,d+0.48,steel);
      part(x,h+0.33,z,w+0.6,0.23,d+0.6,snow);
      for(const sign of [-1,1]) {
        part(x,1.4,z+sign*d/2,2.4,2.8,0.16,steel);
        for(const dx of [-3,3]) {
          part(x+dx,1.9,z+sign*d/2,1.25,1.25,0.2,steel);
          part(x+dx,1.9,z+sign*d/2,1.05,0.95,0.22,office?amber:ice);
        }
        part(x,h-0.6,z+sign*d/2,w,0.27,0.24,office?0xd4453b:amber);
      }
      part(x+2,h+0.92,z,1.3,1.4,1.3,steel);
      if(office) {
        part(x-2,h+1.6,z,2.9,2.5,2.7,0xf1f2e7);
        part(x-2,h+3,z,3.3,0.35,3.1,0xbc4942);
        part(x-2,h+1.75,z+1.4,1.6,1.6,0.1,steel);
        part(x-2,h+2.02,z+1.48,0.1,0.65,0.1,snow);
        part(x-1.74,h+1.75,z+1.48,0.62,0.1,0.1,snow);
      }
    }
    flush();
  });
  cachesInSnow.forEach(({x,z,kind})=>{
    if(kind==='翻覆貨櫃') part(x,0.65,z,2.4,1.5,1.2,0x9a573c,-0.28);
    else if(kind==='月台下') part(x,0.5,z,2.5,0.24,1.1,steel);
    else if(kind==='冰縫') part(x,0.028,z,2.6,0.05,0.72,0x122946);
    else part(x,0.35,z,1.65,0.76,1,snow,-0.18,true);
    part(x-0.5,0.36,z+0.32,1,0.67,0.78,ice,0.24,true);
    flush();
  });
  // Frost pillars and a moving translucent spindrift curtain on all four edges.
  const mist = new THREE.ShaderMaterial({
    uniforms:{time:{value:0}},transparent:true,side:THREE.DoubleSide,depthWrite:false,
    vertexShader:'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader:`varying vec2 v; uniform float time;
    void main(){ float wind=sin(v.x*123.+v.y*9.+time*2.)*.1+sin(v.x*346.+time*4.+v.y*12.)*.07;
      gl_FragColor=vec4(.36,.8,1.,(.46+wind)*(1.-v.y)); }`,
  });
  const abyss = new THREE.Mesh(new THREE.PlaneGeometry(220,220),
    new THREE.MeshBasicMaterial({color:0x294964}));
  abyss.rotation.x=-Math.PI/2;
  abyss.position.set(0,-3,50);
  scene.add(abyss);
  for(let side=0;side<4;side++) {
    const alongX=side<2, sign=side%2?1:-1;
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(120,10),mist);
    curtain.position.set(alongX?0:sign*60,5,50+(alongX?sign*60:0));
    if(!alongX) curtain.rotation.y=Math.PI/2;
    scene.add(curtain);
    for(let j=0;j<60;j++) {
      const u=-59+j*2, h=2+rng()*4;
      const x=alongX?u:sign*61.6, z=50+(alongX?sign*61.6:u);
      const lean=rng()*0.34-0.17;
      part(x,h/2,z,2.3,h,2.3,j%3===0?0x5694b2:0x4785a8,lean,true);
      part(x-h/2*Math.sin(lean),h,z,1.54,0.35,1.54,snow,lean,true);
      const peak=3+rng()*5;
      part(alongX?u:sign*65,peak/2-2,alongX?50+sign*65:z,3.2,peak,3.2,0x315777,lean*2,true);
      part(x*(alongX?1:0.98),h*0.35,z-(alongX?sign*1.4:0),0.84,h*0.7,0.85,ice,rng()*0.42-0.21,true);
      if(j%10===9) flush();
    }
  }
  cube.dispose(); shard.dispose();
  return (time:number, player:THREE.Vector3, camera:THREE.Camera)=>{
    mist.uniforms.time.value=time;
    hero.set(player.x,0.85,player.z).applyMatrix4(camera.matrixWorldInverse);
  };
}

// Combine hundreds of static rivets, hull panels and wheel parts before adding moving mounts.
export function batchHull(group: THREE.Group) {
  group.updateMatrixWorld(true);
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  group.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geom = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    geom.applyMatrix4(obj.matrixWorld);
    const list = parts.get(obj.material) ?? [];
    list.push(geom);
    parts.set(obj.material, list);
  });
  group.clear();
  parts.forEach((list, material) => {
    const hull = new THREE.Mesh(mergeGeometries(list), material);
    hull.castShadow = hull.receiveShadow = true;
    group.add(hull);
  });
}
