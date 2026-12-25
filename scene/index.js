import * as T from "../web/vendor/three/three.module.js";
import {OrbitControls} from "../web/vendor/three/OrbitControls.js";
import {cameraAt,attachCameraTaps} from "../web/still-cameras.js";
import {attachExplore} from "../web/explore-controls.js";
import {decodeCloud} from "./cloud.mjs";

const $ = id => document.getElementById(id);
const canvas = document.querySelector("canvas");
const scene = new T.Scene();
const perspective = new T.PerspectiveCamera(42,1,0.001,1000);
const walker = new T.PerspectiveCamera(68,1,0.001,1000);
const overhead = new T.OrthographicCamera(-1,1,1,-1,0.001,1000);
let camera=perspective;
// Several cameras see almost the same wall. Ordinary perspective depth used to
// collapse their differences at room distance, so the visible photo flickered.
const renderer = new T.WebGLRenderer({canvas, antialias:true, alpha:true, logarithmicDepthBuffer:true});
const anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
renderer.localClippingEnabled=true;
const controls = new OrbitControls(camera, canvas);
controls.zoomToCursor=true;
const plane = new T.Plane(new T.Vector3(0,-1,0),0);
const solid = new T.MeshBasicMaterial({vertexColors:true,clippingPlanes:[plane]});
const ghost = new T.MeshBasicMaterial({color:0xd8f8eb, transparent:true, opacity:.11,
  depthWrite:false, clippingPlanes:[plane]});
const planUrl=$("drawing").getAttribute("href");
const initialHint=$("hint").textContent;
const photo=$("photo"), expanded=$("expanded"), guide=$("guide");
const vec = a => new T.Vector3(...a);
let parts=[], mode="skin", chosen=-1, showCameras=false, viewMode="angle";
let span=1, lo=0, hi=1, context=false, full=false, total=0, overWidth=1, overHeight=1;
let extent=1, floorSpan=1, hot=null, preview=-1;
const walk=attachExplore({
  renderer,controls,plot:$("stage"),camera:walker,
  get unit(){return floorSpan},
  invalidate(){highlight(null);draw()}
},{
  yUp:true,
  speed:()=>floorSpan*.105,
  keyboard:document,
  accepts:event=>!photo.open&&!guide.open&&!event.target.closest("input,textarea,select,[contenteditable]")
});
$("openGuide").onclick=()=>{
  if(walk.enabled)walk.stop();
  guide.showModal();
};
const markerPoint=new T.Vector3();
function draw(){
  // Include outliers in the depth range even though we ignore them for framing.
  // Orthographic depth is linear and benefits from a tight far plane too.
  camera.far=camera.position.length()+extent+span;
  camera.updateProjectionMatrix();
  for(const [i,a] of parts.entries()){
    const selected=chosen===i;
    const active=selected||a===hot;
    // The selected camera remains identifiable even with other cameras hidden.
    const clearance=walk.enabled?span*.055:camera.near;
    a.frustum.visible=(selected||showCameras&&(chosen<0||context))&&
      camera.position.distanceToSquared(a.center)>clearance**2;
    a.frustum.material.color.setHex(active?0x17f4e4:0xffa832);
    a.frustum.renderOrder=active?11:10;
    a.marker.classList.toggle("current",selected);
    a.marker.hidden=!active||!a.frustum.visible;
  }
  renderer.render(scene,camera);
  // Leave all pointer events on the canvas, including over the number.
  for(const a of parts){
    if(a.marker.hidden)continue;
    const p=markerPoint.copy(a.center).project(camera);
    a.marker.hidden=!Number.isFinite(p.z)||Math.abs(p.z)>1;
    a.marker.style.left=(p.x+1)*50+"%";
    a.marker.style.top=(1-p.y)*50+"%";
  }
}
function projection(){
  const half=.56*Math.max(overHeight,overWidth/perspective.aspect);
  overhead.top=half;
  overhead.bottom=-half;
  overhead.left=-half*perspective.aspect;
  overhead.right=-overhead.left;
}
function updateSize(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  perspective.aspect=walker.aspect=w/h;
  if(chosen>=0 && viewMode==="eye"){
    matchPhoto(parts[chosen]);
  }
  projection();
  renderer.setSize(w,h,false);
  draw();
}
new ResizeObserver(updateSize).observe($("stage"));
controls.addEventListener("change",()=>{
  highlight(null);
  draw();
});
function mark(group,key,val){
  for(const btn of $(group).children)btn.setAttribute("aria-pressed",String(btn.dataset[key]===val));
}
function unpack(buffer){
  // Read the embedded mesh and texture layout emitted by encode_glb.
  const data=new DataView(buffer);
  if(data.getUint32(0,true)!==0x46546c67 || data.getUint32(8,true)!==buffer.byteLength)throw Error("Invalid GLB");
  const n=data.getUint32(12,true), start=28+n;
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n)));
  function array(id){
    const a=doc.accessors[id], v=doc.bufferViews[a.bufferView];
    return new (a.componentType===5126?Float32Array:Uint32Array)(buffer,start+v.byteOffset,v.byteLength/4);
  }
  return doc.nodes.map((node,i)=>{
    const p=doc.meshes[node.mesh].primitives[0];
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.BufferAttribute(array(p.attributes.POSITION),3));
    geo.setAttribute("uv",new T.BufferAttribute(array(p.attributes.TEXCOORD_0),2));
    geo.setIndex(new T.BufferAttribute(array(p.indices),1));
    geo.computeBoundingBox();
    const colors=doc.accessors[p.attributes._BASE_COLOR];
    const raw=doc.bufferViews[colors.bufferView];
    if(colors.componentType!==5121||!colors.normalized||colors.type!=="VEC4"||
       colors.count!==geo.attributes.position.count||raw.byteLength!==colors.count*4){
      throw Error("Missing vertex colors");
    }
    geo.setAttribute("color",new T.BufferAttribute(new Uint8Array(buffer,start+raw.byteOffset,raw.byteLength),4,true));
    const v=doc.bufferViews[doc.images[i].bufferView];
    // PLY support belongs to the unpadded depth raster, not the photo texture.
    const [width,height]=node.extras.grid_wh;
    const samples=width*height;
    const image=new Blob([new Uint8Array(buffer,start+v.byteOffset,v.byteLength)],{type:"image/png"});
    const url=URL.createObjectURL(image);
    const tex=new T.TextureLoader().load(url,draw);
    tex.colorSpace=T.SRGBColorSpace;
    tex.anisotropy=anisotropy;
    tex.flipY=false;
    const tint=new T.Color().setHSL((i*.618+.025)%1,.63,.56,T.SRGBColorSpace);
    const mat=new T.MeshBasicMaterial({map:tex,clippingPlanes:[plane]});
    const color=new T.MeshBasicMaterial({color:tint,clippingPlanes:[plane]});
    const skin=new T.Mesh(geo,mat);
    // Exact ties must resolve in the same order under both finishes and all zooms.
    skin.renderOrder=i-doc.nodes.length;
    const pointGeo=new T.BufferGeometry();
    pointGeo.setAttribute("position",geo.attributes.position);
    pointGeo.setAttribute("albedo",geo.attributes.color);
    const dots=pointLayer(pointGeo,false);
    const extra=node.extras;
    const center=vec(extra.camera_to_world_opencv.slice(0,3).map(r=>r[3]));
    const rays=extra.rays.map(vec);
    const lines=[];
    for(let j=0;j<4;j++)lines.push(new T.Vector3(),rays[j],rays[j],rays[(j+1)%4]);
    const frustum=new T.LineSegments(new T.BufferGeometry().setFromPoints(lines),new T.LineBasicMaterial({color:0xffc168,depthTest:false}));
    frustum.position.copy(center);
    frustum.renderOrder=10;
    return {skin,dots,frustum,center,extra,name:node.name,url,tex,mat,color,tint,samples};
  });
}
function pointLayer(geometry,srgb){
  // Points and a faint context mesh share a depth buffer. Transform depth
  // identically for both. Only the sampled mesh colors need linear to sRGB.
  return new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{diameter:{value:Number($("dot").value)},height:{value:plane.constant}},
    vertexShader:`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 albedo;
      varying vec3 tint;
      varying float y;
      uniform float diameter;
      void main(){
        tint=albedo;
        y=position.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=diameter;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader:`
      #include <logdepthbuf_pars_fragment>
      varying vec3 tint;
      varying float y;
      uniform float height;
      void main(){
        if(y>height)discard;
        #include <logdepthbuf_fragment>
        gl_FragColor=vec4(tint,1.);
        ${srgb?"":"#include <colorspace_fragment>"}
      }`
  }));
}
function includeBounds(geometry){
  if(!geometry.boundingSphere)geometry.computeBoundingSphere();
  const {center,radius}=geometry.boundingSphere;
  extent=Math.max(extent,center.length()+radius);
}
function densePoints({xyz,rgb}){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.BufferAttribute(xyz,3));
  geometry.setAttribute("albedo",new T.BufferAttribute(rgb,3,true));
  includeBounds(geometry);
  return pointLayer(geometry,true);
}
async function allPoints(){
  const button=$("full");
  if(!parts[0].dense){
    button.disabled=true;
    $("cloudStatus").textContent="Loading 4.2 million points · 63 MB…";
    try{
      const res=await fetch($("cloud").href);
      if(!res.ok)throw Error("Missing point cloud");
      const bytes=await res.arrayBuffer();
      const chunks=decodeCloud(bytes,parts.map(a=>a.samples));
      chunks.map(densePoints).forEach((obj,i)=>{
        parts[i].dense=obj;
        obj.visible=false;
        scene.add(obj);
      });
      $("cloudStatus").textContent="";
    }catch(error){
      $("cloudStatus").textContent="Showing the sample. "+error.message+" Try All points again.";
      return;
    }finally{button.disabled=false}
  }
  full=!full;
  if(full)$("height").value=100;
  button.setAttribute("aria-pressed",String(full));
  height();
  appearance();
}
function height(){
  const n=Number($("height").value);
  plane.constant=n===100?1e6:lo+(hi-lo)*n/100;
  for(const a of parts)for(const layer of [a.dots,a.dense]){
    if(!layer)continue;
    layer.material.uniforms.height.value=plane.constant;
    layer.material.uniforms.diameter.value=Number($("dot").value);
  }
  $("value").textContent=n+"%";
  draw();
}
function matchPhoto(part){
  const k=part.extra.intrinsics;
  perspective.fov=T.MathUtils.radToDeg(2*Math.atan(Math.max(
    (k[1][2]+.5)/k[1][1],(k[0][2]+.5)/k[0][0]/perspective.aspect)));
}
function setView(view){
  viewMode=view;
  mark("views","view",view);
}
function placeWalker(part){
  walk.place({
    position:part.center.toArray(),
    direction:part.extra.camera_to_world_opencv.slice(0,3).map(row=>row[2])
  });
}
function toggleWalk(){
  if(walk.enabled){
    const previous=leaveWalk();
    // Returning to Photo view must use the newly selected camera's pose and lens.
    if(viewMode==="eye"&&previous.chosen!==chosen)fit("eye",previous.cut);
  }else{
    const distance=a=>a.center.distanceToSquared(controls.target);
    const start=parts[chosen]||parts.reduce((a,b)=>distance(a)<distance(b)?a:b);
    walk.enter({camera,target:controls.target.clone(),cut:$("height").value,view:viewMode,chosen});
    camera=walker;
    camera.near=floorSpan*.0001;
    $("height").value=100;
    $("stage").classList.add("walking");
    setView("walk");
    placeWalker(start);
    height();
  }
  appearance();
}
function leaveWalk(){
  const previous=walk.leave();
  camera=previous.camera;
  controls.target.copy(previous.target);
  $("height").value=previous.cut;
  $("stage").classList.remove("walking");
  setView(previous.view==="eye"&&chosen<0?"angle":previous.view);
  height();
  if(document.activeElement===canvas)document.querySelector('[data-view=walk]').focus({preventScroll:true});
  return previous;
}
function fit(view="angle",photoCut=100){
  if(!parts.length)return;
  if(walk.enabled)leaveWalk();
  const a=parts[chosen];
  if(view==="eye"&&!a)return;
  const box=new T.Box3();
  const sample=[];
  for(const b of parts){
    if(a&&a!==b&&!context)continue;
    const pos=b.skin.geometry.attributes.position;
    for(let i=0;i<pos.count;i+=17)sample.push(new T.Vector3().fromBufferAttribute(pos,i));
  }
  // Robust framing only. Orbit and zoom still reach outlying surfaces.
  for(const axis of ["x","y","z"]){
    const sorted=sample.map(p=>p[axis]).sort((x,y)=>x-y);
    box.min[axis]=sorted[Math.floor(.01*sorted.length)];
    box.max[axis]=sorted[Math.floor(.99*sorted.length)];
  }
  const size=box.getSize(new T.Vector3()), target=box.getCenter(new T.Vector3());
  span=Math.max(size.x,size.z,size.y,.001);
  if(!a)floorSpan=span;
  lo=box.min.y;hi=box.max.y;
  for(const b of parts)b.frustum.scale.setScalar(span*.033);
  const dir=view==="over"?vec([0,1,.0001]):vec([.68,.78,1]).normalize();
  if(view==="angle"&&a){
    const first=a.extra.camera_to_world_opencv;
    dir.set(-first[0][2],.5,-first[2][2]).normalize();
  }
  camera.up.set(0,1,0);
  camera=view==="over"?overhead:perspective;
  controls.object=camera;
  camera.up.set(0,1,0);
  camera.zoom=1;
  perspective.fov=42;
  overWidth=size.x;
  overHeight=size.z;
  if(view==="eye"){
    const m=a.extra.camera_to_world_opencv;
    camera.position.copy(a.center);
    camera.up.copy(vec(m.slice(0,3).map(row=>-row[1])));
    const axis=vec(m.slice(0,3).map(row=>row[2]));
    target.copy(a.center).addScaledVector(axis,span*.4);
    matchPhoto(a);
    $("height").value=photoCut;
  }else{
    const radius=Math.max(size.x,size.z)/Math.min(1,perspective.aspect);
    camera.position.copy(target).addScaledVector(dir,Math.max(radius,size.y)*1.85);
  }
  camera.near=span/10000;
  projection();
  controls.target.copy(target);
  controls.update();
  setView(view);
  height();
}
function appearance(){
  const hash=chosen<0?"":"#photo="+encodeURIComponent(parts[chosen].name)+
    (viewMode==="eye"?"":"&view="+viewMode);
  if(location.hash!==hash)history.replaceState(null,"",location.pathname+location.search+hash);
  parts.forEach((a,i)=>{
    const visible=chosen===-1||chosen===i;
    a.skin.material=!visible?ghost:mode==="source"?a.color:mode==="solid"?solid:a.mat;
    a.skin.visible=visible?mode!=="dots":context;
    a.dots.visible=visible&&mode==="dots"&&!full;
    if(a.dense)a.dense.visible=visible&&mode==="dots"&&full;
    a.button.setAttribute("aria-pressed",String(chosen===i));
    a.button.querySelector("span").style.background=mode==="source"?"#"+a.tint.getHexString():"";
  });
  $("cameras").setAttribute("aria-pressed",String(showCameras));
  $("hint").textContent=showCameras?"Tap a camera to highlight its surface":initialHint;
  $("all").disabled=chosen===-1;
  $("size").hidden=mode!=="dots";

  $("surface").textContent={
    skin:"Original photographs on the mesh.",
    solid:"Vertex colors from the depth grid. No photo texture.",
    source:"One identifying color per source photo.",
    dots:full?"All depth samples, with their original grid colors.":"Sampled vertices. Choose All points to load the full cloud."
  }[mode];
  $("inspect").hidden=chosen<0;
  $("context").setAttribute("aria-pressed",String(context));
  $("context").textContent=context?"Isolate":"Show context";
  const focus=chosen<0?"":"photo="+encodeURIComponent(parts[chosen].name);
  $("drawing").href=planUrl+(focus?"?"+focus:"");
  $("linked").hash=focus;
  $("drawing").textContent=chosen<0?"2D plan ↗":"Photo in 2D ↗";
  document.querySelector("[data-view=eye]").disabled=chosen===-1;
  $("selection").textContent=chosen<0?(showCameras?"Tap an outline to highlight its surface.":"Select a photo to inspect its surface."):"Photo "+parts[chosen].number+" · "+parts[chosen].name+" · Select again for all.";
  const faces=parts.reduce((s,a,i)=>s+((chosen<0||i===chosen)?a.skin.geometry.index.count/3:0),0);
  const points=parts.reduce((s,a,i)=>s+((chosen<0||i===chosen)?a.dots.geometry.attributes.position.count:0),0);
  const n=full?(chosen<0?total:parts[chosen].samples):points;
  $("count").textContent=(mode==="dots"?n.toLocaleString("en-US")+(full?" points":" sampled points"):faces.toLocaleString("en-US")+" triangles")+
    (Number($("height").value)<100?" before cut":"");
  draw();
}
function select(i,view="here"){
  highlight(null);
  const changed=i!==chosen;
  chosen=i;
  if(i<0)context=false;
  else if(view==="here"||view==="walk")context=true;
  if(view==="walk"){
    // Relocate the existing walker, preserving its wider lens and return view.
    placeWalker(parts[i]);
  }else if(view==="here"){
    // A scene pick never moves the camera, even when looking through a different photo.
    if(changed&&viewMode==="eye")setView("angle");
  }else{
    $("height").value=chosen<0&&!(mode==="dots"&&full)?68:100;
    fit(view);
  }
  appearance();
}
function browse(i){
  // Only the two first-person modes follow a photo's estimated pose.
  select(i,viewMode==="eye"||viewMode==="walk"?viewMode:"here");
}
function move(step){
  const next=chosen<0?(step<0?parts.length-1:0):(chosen+step+parts.length)%parts.length;
  browse(next);
}
function highlight(part){
  if(part===hot)return;
  hot?.button.classList.remove("hot");
  hot=part;
  canvas.style.cursor=hot?"pointer":"";
  hot?.button.classList.add("hot");
  draw();
}
function cameraHit(event){
  return showCameras||chosen>=0?cameraAt(parts,camera,canvas.getBoundingClientRect(),event):null;
}
function original(i){
  if(walk.enabled)walk.stop();
  preview=(i+parts.length)%parts.length;
  const a=parts[preview];
  $("photoName").textContent="Photo "+a.number+" of "+parts.length+" · "+a.name;
  $("sourceImage").alt="Original photo "+a.number;
  $("sourceImage").src=a.url;
  if(!photo.open)photo.showModal();
}
function expand(){
  if(expanded.open){expanded.close();return}
  expanded.append($("scene"));
  $("stage").append($("inspect"));
  $("next").before($("all"));
  $("expand").textContent="Restore";
  $("expand").setAttribute("aria-pressed","true");
  // Put dialog focus on Restore instead of drawing a ring around the canvas.
  $("expand").autofocus=true;
  expanded.showModal();
  $("expand").autofocus=false;
}
expanded.onclose=()=>{
  document.querySelector("main").prepend($("scene"));
  $("sourceTitle").after($("all"));
  $("selection").after($("inspect"));
  $("expand").textContent="Expand";
  $("expand").setAttribute("aria-pressed","false");
  $("expand").focus({preventScroll:true});
};
function pickSurface(event){
  if(cameraHit(event)||photo.open)return;
  const r=canvas.getBoundingClientRect();
  const ndc=new T.Vector2(2*(event.clientX-r.left)/r.width-1,1-2*(event.clientY-r.top)/r.height);
  const pick=new T.Raycaster();
  pick.setFromCamera(ndc,camera);
  const surfaces=parts.filter((p,i)=>chosen<0||i===chosen||context).map(p=>p.skin);
  const hit=pick.intersectObjects(surfaces,false).find(h=>plane.distanceToPoint(h.point)>=0);
  if(!hit)return;
  if(event.shiftKey&&!walk.enabled){
    // Translate both together so the new pivot preserves angle and distance.
    camera.position.add(hit.point.clone().sub(controls.target));
    controls.target.copy(hit.point);
    controls.update();
  }else pickCamera(parts.find(p=>p.skin===hit.object));
}
function pickCamera(part){
  select(parts.indexOf(part),"here");
}
async function start(){
  const {whole}=await (await fetch("k4/scenes.json")).json();
  const res=await fetch("k4/textured.glb");
  if(!res.ok)throw Error("Missing model");
  const bytes=await res.arrayBuffer();
  parts=unpack(bytes);
  total=parts.reduce((sum,p)=>sum+p.samples,0);
  const faces=parts.reduce((sum,p)=>sum+p.skin.geometry.index.count/3,0);
  if(parts.length!==23||total!==whole.points||faces!==whole.faces||parts.some((part,i)=>part.name!==whole.photos[i])){
    throw Error("The saved camera list differs from the model");
  }
  $("photos").replaceChildren();
  parts.forEach((a,i)=>{
    includeBounds(a.skin.geometry);
    extent=Math.max(extent,a.center.length());
    scene.add(a.skin,a.dots,a.frustum);
    const number=i+1;
    a.number=number;
    a.marker=document.createElement("span");
    a.marker.textContent=number;
    $("markers").append(a.marker);
    const btn=document.createElement("button");
    btn.title="Select photo "+number+" · "+a.name;
    const image=new Image();image.alt=btn.title;image.src=a.url;
    const tag=document.createElement("span");tag.textContent=number;
    btn.append(image,tag);btn.onclick=()=>chosen===i?select(-1):browse(i);
    btn.onpointerenter=()=>{if(a.frustum.visible)highlight(a)};
    btn.onpointerleave=()=>highlight(null);
    $("photos").append(btn);a.button=btn;
  });
  $("sourceTitle").textContent=parts.length+" source photo"+(parts.length===1?"":"s");
  $("detail").textContent=whole.points.toLocaleString("en-US")+" depth samples";
  $("detail").title="LoopMap "+whole.revision+" on "+whole.device.toUpperCase();
  $("state").hidden=true;
  $("height").oninput=()=>{height();appearance()};
  $("dot").oninput=height;
  $("full").onclick=allPoints;
  $("context").onclick=()=>{context=!context;appearance()};
  attachCameraTaps(canvas,cameraHit,highlight,pickCamera);
  $("original").onclick=()=>original(chosen);
  $("photoPrev").onclick=()=>original(preview-1);
  $("photoNext").onclick=()=>original(preview+1);
  $("closePhoto").onclick=()=>photo.close();
  $("fromCamera").onclick=()=>{photo.close();select(preview,"eye")};
  $("expand").onclick=expand;
  $("prev").onclick=()=>move(-1);
  $("next").onclick=()=>move(1);
  $("fit").onclick=()=>{fit(camera===overhead?"over":"angle");appearance()};
  canvas.ondblclick=pickSurface;
  document.addEventListener("keydown",event=>{
    if(guide.open||event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||event.target.matches("input,textarea,[contenteditable]"))return;
    const key=event.key.toLowerCase();
    if(photo.open){
      if(key==="arrowleft"||key==="arrowright"){
        event.preventDefault();
        original(preview+(key==="arrowleft"?-1:1));
      }
      return;
    }
    if(key==="escape"&&walk.enabled){
      event.preventDefault();
      toggleWalk();
      return;
    }
    // Native Escape closes the top dialog without clearing the photo selection.
    if(key==="escape"&&expanded.open)return;
    if(event.key==="ArrowLeft"||event.key==="ArrowRight"){
      event.preventDefault();
      move(event.key==="ArrowLeft"?-1:1);
    }else if(event.key==="Escape")select(-1);
    else if(!event.repeat){
      if(key==="f")$(event.shiftKey?"expand":"fit").click();
      if(key==="t")document.querySelector('[data-view=over]').click();
      if(key==="c")$("cameras").click();
      if(key==="o"&&chosen>=0)original(chosen);
    }
  });
  $("all").onclick=()=>select(-1);
  $("cameras").onclick=()=>{highlight(null);showCameras=!showCameras;appearance()};
  for(const btn of $("views").children)btn.onclick=btn.dataset.view==="walk"?toggleWalk:()=>{fit(btn.dataset.view);appearance()};
  for(const btn of $("modes").children)btn.onclick=()=>{mode=btn.dataset.mode;mark("modes","mode",mode);appearance()};
  function restore(){
    const params=new URLSearchParams(location.hash.slice(1));
    const id=params.get("photo");
    const i=parts.findIndex(p=>p.name===id);
    const view=params.get("view");
    if(i>=0&&["angle","over","walk"].includes(view)){
      chosen=-1;
      if(walk.enabled)leaveWalk();
      $("height").value=68;
      fit(view==="over"?"over":"angle");
      pickCamera(parts[i]);
      if(view==="walk")toggleWalk();
    }else select(i,i===-1?"angle":"eye");
  }
  window.addEventListener("hashchange",restore);
  updateSize();restore();
}
function failed(err){$("state").textContent="Unable to display the reconstruction. "+err.message;$("state").hidden=false}
start().catch(failed);
