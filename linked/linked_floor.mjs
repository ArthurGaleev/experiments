import * as T from "../web/vendor/three/three.module.js";
import {OrbitControls} from "../web/vendor/three/OrbitControls.js";
import {floorPoint, insideRoom, onPlane, photoPoint, readPatches} from "./linked_geometry.mjs";

const $=id=>document.getElementById(id);
const data=JSON.parse($("data").textContent);
const {cameras,rooms,doors,scale}=data;
const canvas=document.querySelector("canvas");
const format=i=>String(i+1).padStart(2,"0");
const name=r=>r?"Room "+Number(r.id.slice(1)):"Unassigned";
const pose=i=>rooms.find(r=>r.photos.includes(i));
const pressed=id=>$(id).getAttribute("aria-pressed")==="true";
const setPressed=(id,value)=>$(id).setAttribute("aria-pressed",String(value));
const model=()=>new T.Vector3();
const point=(a,b)=>[a.toFixed(2),b.toFixed(2)];
const path=(ring,project)=>"M"+ring.map(project).join("L")+"Z";
const circle=([x,y],radius,fill,stroke="white",width=1.5)=>`<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;
const pinDot=xy=>circle(xy,7,"#ff9e2c","#452815",2)+circle(xy,5,"#ff9e2c","#fff",2);
const originalPath="../photos/";
const planPath="../plan/index.html";
const corners=rooms.flatMap(r=>r.rings[0]);
const bounds=[...corners,...cameras.map(c=>c.center)];
const min=axis=>Math.min(...bounds.map(p=>p[axis]));
const max=axis=>Math.max(...bounds.map(p=>p[axis]));
const origin=[(min(0)+max(0))/2,(min(1)+max(1))/2];
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,500);
const plane=new T.Plane(new T.Vector3(0,-1,0),0);
const hitTest=new T.Raycaster();
let renderer, controls, patches=[], objects=[], selected=0, room=null, pin=null, above=false;
let pendingPin;
let floorY=-.7, ceilingY=.45, half=2.5;
const photoURL=i=>originalPath+cameras[i].photo+".jpg";
const cameraNumber=(xy,i,r=12)=>circle(xy,r,"#064e40","#aeffe0",2)+
  `<text x="${xy[0]}" y="${xy[1]}" dy=".35em" text-anchor="middle" fill="white" style="font-size:12px;font-weight:650">${i+1}</text>`;

function mapView(){
  const svg=$("floor"),w=svg.clientWidth,h=svg.clientHeight;
  if(w<1||h<1)return;
  const k=Math.min((w-34)/(max(0)-min(0)),(h-24)/(max(1)-min(1)));
  const xy=([x,y])=>point(w/2+(x-origin[0])*k,h/2-(y-origin[1])*k);
  svg.setAttribute("viewBox",`0 0 ${w} ${h}`);
  const target=pin?.room;
  const outlines=rooms.map((r,i)=>`<path class="zone${r===room?" on":r===target?" destination":""}${r.source==="prior"?" prior":""}"
    tabindex="0" role="button" data-room="${i}" aria-label="${name(r)}, ${r.photos.length} photos"
    d="${r.rings.map(ring=>path(ring,xy)).join("")}"><title>${name(r)} · ${r.photos.length} photos</title></path>`);
  const gate=doors.map(p=>circle(xy(p),4,"#ffa635","#874915",1.2));
  const c=cameras[selected];
  const fan=c && pressed("rays")?`<path d="${c.endpoints.map(p=>"M"+xy(c.center)+"L"+xy(p)).join("")}"
    stroke="#008c79" stroke-opacity=".38" stroke-width=".85" fill="none"/>`:"";
  const pinXY=pin && xy(floorPoint(pin.position,scale));
  const marker=pin?`<path d="M${xy(c.center)}L${pinXY}" stroke="#a85700" stroke-dasharray="4 3" stroke-width="2"/>${pinDot(pinXY)}`:"";
  const camerasUI=cameras.map(({center,forward},i)=>{
    const [x,y]=xy(center),angle=Math.atan2(forward[0],forward[1])*180/Math.PI;
    const title=`Photo ${format(i)} · ${name(pose(i))}`;
    return `<g class="eye" data-camera="${i}" role="button" aria-label="${title}" tabindex="0"
      transform="translate(${x} ${y})"><title>${title}</title>
      <circle r="9" fill="transparent" stroke="none"/>
      <path d="M0 -7L5 5L0 3L-5 5Z" transform="rotate(${angle})"/></g>`;
  });
  let arrow="";
  if(c){
    const v=c.forward,[x,y]=xy(c.center);
    arrow=`<g pointer-events="none"><path d="M0 -20L6 -10H-6Z" fill="#064e40" stroke="white"
      transform="translate(${x} ${y}) rotate(${Math.atan2(v[0],v[1])*180/Math.PI})"/>
      ${cameraNumber([x,y],selected)}</g>`;
  }
  const ruler=k>77?.5:1;
  const labels=rooms.map(r=>{
    if(r!==room && r!==target)return "";
    const [x,y]=xy(r.label), obstacles=[...cameras.map(c=>xy(c.center)),...doors.map(xy)];
    if(pinXY)obstacles.push(pinXY);
    if(obstacles.some(([a,b])=>Math.abs(x-a)<32 && Math.abs(y-b)<18))return "";
    return `<text x="${x}" y="${y}" dy=".32em" text-anchor="middle" fill="${r===room?"#064e40":"#8a440d"}"
      style="font-size:12px;paint-order:stroke;stroke:#fafbf1;stroke-width:2.5px">${name(r)}</text>`;
  }).join("");
  svg.innerHTML=outlines.join("")+`<g pointer-events="none">${fan}${gate.join("")}${labels}
    <path d="M12 ${h-13}v4h${ruler*k}v-4" stroke="#465e55" fill="none"/>
    <text x="12" y="${h-17}" style="font-size:11px" fill="#465e55">${ruler} m</text></g>`+
    camerasUI.join("")+arrow+`<g pointer-events="none">${marker}</g>`;
}
function draw(){
  if(!renderer)return;
  renderer.render(scene,camera);
  const w=canvas.clientWidth,h=canvas.clientHeight;
  const project=coord=>{
    const p=model().fromArray(coord).project(camera);
    return point(w*(1+p.x)/2,h*(1-p.y)/2);
  };
  const atCut=coord=>project(onPlane(coord,floorY+(ceilingY-floorY)*cut(),scale));
  const line=r=>r.rings.map(ring=>path(ring,atCut)).join("");
  let elements="";
  if(pressed("overlay")){
    const outlines=rooms.map(line).join("");
    elements=`<path d="${outlines}" fill="none" stroke="#082928" stroke-opacity=".76" stroke-width="3.3"/>
    <path d="${outlines}" fill="none" stroke="#aaf8da" stroke-opacity=".93" stroke-width="1.45"/>
    ${room?`<path d="${line(room)}" fill="#08eec6" fill-rule="evenodd" fill-opacity=".15" stroke="#37ffe0" stroke-width="2.6"/>`:""}
    ${pin?.room && pin.room!==room?`<path d="${line(pin.room)}" fill="none" stroke="#ffc36b" stroke-width="2.4"/>`:""}
    ${doors.map(d=>circle(atCut(d),3.6,"#ffb34b","#562f0b",1.1)).join("")}`;
  }
  if(selected>=0){
    const c=cameras[selected],xy=atCut(c.center);
    const ahead=atCut(c.center.map((v,i)=>v+c.forward[i]));
    const angle=Math.atan2(ahead[1]-xy[1],ahead[0]-xy[0])*180/Math.PI;
    elements+=`<path d="M22 0L10 6V-6Z" fill="#064e40" stroke="#aeffe0" stroke-width="1.5"
      transform="translate(${xy}) rotate(${angle})"/>`+cameraNumber(xy,selected);
  }
  if(pin){
    const xy=project(pin.position);
    const planeXY=atCut(floorPoint(pin.position,scale));
    elements+=`<path d="M${xy}L${planeXY}" stroke="#ffe09d" stroke-width="2.4" stroke-dasharray="3 3"/>`+
      circle(planeXY,3,"#fac277","#713f19")+pinDot(xy);
  }
  $("lines").innerHTML=elements;
}
function cut(){return Number($("height").value)/100}
function setHeight(){
  plane.constant=cut()>=1?1e5:floorY+(ceilingY-floorY)*cut();
  $("percent").textContent=$("height").value+"%";
  draw();
}
function size(){
  mapView();
  if(!renderer)return;
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const v=Math.max(half,half*h/w);
  camera.left=-v*w/h;camera.right=-camera.left;
  camera.top=v;camera.bottom=-v;
  camera.updateProjectionMatrix();
  renderer.setSize(w,h,false);
  draw();
}
function fit(over){
  if(!controls)return;
  above=over;
  setPressed("topView",over);
  setPressed("orbit",!over);
  const middle=onPlane(origin,(floorY+ceilingY)/2,scale);
  controls.target.fromArray(middle);
  camera.zoom=1;
  camera.position.copy(controls.target).add(over?new T.Vector3(0,10,.0001):new T.Vector3(3,9,6));
  camera.up.set(0,1,0);
  controls.enableRotate=!over;
  controls.update();
  camera.updateMatrixWorld();
  let span=0;
  for(const xy of bounds)for(const y of [floorY,ceilingY]){
    const p=model().fromArray(onPlane(xy,y,scale)).applyMatrix4(camera.matrixWorldInverse);
    span=Math.max(span,Math.abs(p.x),Math.abs(p.y));
  }
  half=span*(over?1.16:1.05);
  size();
}
function isolate(){
  const single=pressed("solo") && selected>=0;
  objects.forEach((mesh,i)=>mesh.visible=!single||selected===i);
  $("solo").textContent=single?"Show all":"Isolate";
  $("solo").disabled=selected<0||!objects.length;
  $("solo").title=single?"Restore the entire mesh (I)":"Keep only the surface from the selected photo (I)";
}
function pinLabel(){
  const location=pin.room?name(pin.room):"Outside room interiors";
  const height=(pin.position[1]-patches[selected].height)*scale;
  const level=Math.abs(height)<.005?"at camera height":
    Math.abs(height).toFixed(2)+" m "+(height>0?"above":"below")+" camera";
  return "Pin · "+location+" · "+level;
}
function refresh(){
  const c=cameras[selected];
  const label=c?`Photo ${format(selected)} · ${name(room)}`:name(room);
  $("selected").textContent=label;
  $("number").textContent=c?`${format(selected)} / ${cameras.length}`:"";
  $("original").hidden=!c;
  $("meshLink").href=data.viewer+(c?"#photo="+c.photo+"&view=over":"");
  $("planLink").href=planPath+(c?"?photo="+c.photo:"?room="+room.id);
  if(c){
    $("small").src=photoURL(selected);
    $("small").alt=label;
    const n=room?.photos.length;
    const text=room?`${n} assigned photo${n===1?"":"s"} · ${room.area.toFixed(1)} m² estimated`:
      "Camera outside all proposed rooms";
    $("detail").textContent=pin?pinLabel():text+" · "+c.endpoints.length+" ranges";
  }else{
    $("detail").textContent=`No camera · ${room.area.toFixed(2)} m² estimated. ${room.source==="prior"?"No supporting rays. This may be a fragment.":"Check the supporting views."}`;
  }
  for(const dot of document.querySelectorAll(".dot")){
    dot.hidden=!pin;
    if(pin){dot.style.left=100*pin.uv[0]+"%";dot.style.top=100*pin.uv[1]+"%"}
  }
  $("clear").hidden=!pin;
  if(!c)setPressed("solo",false);
  isolate();
  const target=c?"photo="+c.photo:"room="+room.id;
  const uv=pin?.uv || (pendingPin?.index===selected && pendingPin.uv);
  const hash="#"+target+(uv?"&pin="+uv.map(v=>v.toFixed(7)).join(","):"")+(pressed("solo")?"&solo=1":"");
  if(hash!==location.hash)history.replaceState(null,"",hash);
  $("tip").textContent=pin?(plane.distanceToPoint(model().fromArray(pin.position))<0?
    "Pin above cut · Raise cut to reveal":"Pin linked to the plan and photo"):
    pressed("solo")?"Only the surface from photo "+format(selected):
    "Click a surface to locate it in the plan and photo";
  [...$("strip").children].forEach((b,i)=>{
    b.setAttribute("aria-pressed",i===selected);
    b.classList.toggle("related",Boolean(room?.photos.includes(i)));
  });
  const button=$("strip").children[selected];
  if(button){
    const box=button.getBoundingClientRect(),rail=$("strip").getBoundingClientRect();
    if(box.left<rail.left+3||box.right>rail.right-3)
      $("strip").scrollLeft+=box.left+box.width/2-rail.left-rail.width/2;
  }
  mapView();draw();
}
function select(i,area=pose(i),mark=null){
  selected=i;room=area;pin=mark;
  refresh();
}
function fromHash(){
  const hash=new URLSearchParams(location.hash.slice(1));
  const r=rooms.find(r=>r.id===hash.get("room"));
  const index=cameras.findIndex(c=>c.photo===hash.get("photo"));
  const uv=hash.get("pin")?.split(",").map(Number);
  pendingPin=null;
  setPressed("solo",hash.get("solo")==="1");
  if(!r && index>=0 && uv?.length===2 && uv.every(v=>v>=0&&v<=1)){
    if(patches.length){
      const p=photoPoint(patches[index],...uv);
      if(p)return pinAt(index,p,uv);
    }else pendingPin={index,uv};
  }
  if(r)select(r.photos[0]??-1,r);
  else select(index<0?19:index);
}
function change(by){
  const n=cameras.length;
  select(selected<0?(by<0?n-1:0):(selected+by+n)%n);
}
function pinAt(i,position,uv){
  if(position[1]>plane.constant){
    $("height").value=Math.min(100,Math.ceil(100*(position[1]-floorY)/(ceilingY-floorY))+1);
    setHeight();
  }
  const xy=floorPoint(position,scale);
  const matches=rooms.filter(r=>insideRoom(xy,r.rings));
  select(i,pose(i),{position,uv,room:matches.length===1?matches[0]:null});
}
function choose(event){
  const pick=event.target.closest("[data-camera],[data-room]");
  if(!pick)return;
  if(pick.hasAttribute("data-camera"))select(Number(pick.dataset.camera));
  else{
    const area=rooms[Number(pick.dataset.room)];
    const id=area.photos[0]??-1;
    select(id,area);
  }
  if(event.type==="keydown")$("floor").querySelector(pick.hasAttribute("data-camera")?
    `[data-camera="${selected}"]`:`[data-room="${rooms.indexOf(room)}"]`)?.focus();
}
function meshClick(event){
  const b=canvas.getBoundingClientRect();
  hitTest.setFromCamera({x:2*(event.clientX-b.left)/b.width-1,y:1-2*(event.clientY-b.top)/b.height},camera);
  const hit=hitTest.intersectObjects(objects.filter(o=>o.visible),false).find(h=>plane.distanceToPoint(h.point)>=0);
  if(hit)pinAt(objects.indexOf(hit.object),hit.point.toArray(),hit.uv.toArray());
}
function photoClick(event){
  if(!patches.length)return;
  const b=event.target.getBoundingClientRect();
  const uv=[(event.clientX-b.left)/b.width,(event.clientY-b.top)/b.height];
  const p=photoPoint(patches[selected],...uv);
  if(!p){
    $("phototip").textContent="No triangle covers this detail. Try a point away from the edge.";
    return;
  }
  $("large").close();pinAt(selected,p,uv);
}
function bind(){
  cameras.forEach((c,i)=>{
    const b=document.createElement("button");
    b.title=`Photo ${format(i)} · ${name(pose(i))}`;
    b.setAttribute("aria-label",b.title);
    b.innerHTML=`<img alt="" src="${photoURL(i)}"><span>${format(i)}</span>`;
    b.onclick=()=>select(i);
    $("strip").append(b);
  });
  $("floor").onclick=choose;
  $("floor").onkeydown=event=>{
    if(event.key==="Enter"||event.key===" "){event.preventDefault();choose(event)}
  };
  $("prev").onclick=()=>change(-1);$("next").onclick=()=>change(1);
  $("reset").onclick=()=>fit(above);
  $("orbit").onclick=()=>fit(false);
  $("topView").onclick=()=>fit(true);
  $("height").oninput=()=>{setHeight();if(pin)refresh()};
  $("solo").onclick=()=>{setPressed("solo",!pressed("solo"));refresh()};
  $("overlay").onclick=()=>{
    setPressed("overlay",!pressed("overlay"));
    document.querySelector(".swatch").hidden=!pressed("overlay");
    draw();
  };
  $("rays").onclick=()=>{setPressed("rays",!pressed("rays"));mapView()};
  $("clear").onclick=()=>{pin=null;refresh()};
  $("guideOpen").onclick=()=>$("guide").showModal();
  $("original").onclick=()=>{
    $("title").textContent=$("selected").textContent;
    $("originalImage").alt=$("title").textContent;
    $("originalImage").src=photoURL(selected);
    $("phototip").textContent=patches.length?"Click a detail to find it in the mesh and plan.":"The mesh is unavailable.";
    $("large").showModal();
  };
  $("originalImage").onclick=photoClick;
  for(const b of document.querySelectorAll("[data-close]"))b.onclick=()=>b.closest("dialog").close();
  document.addEventListener("keydown",event=>{
    if(event.target.closest("input,dialog,textarea")||event.altKey||event.metaKey||event.ctrlKey)return;
    if(event.key==="ArrowLeft"||event.key==="ArrowRight"){
      event.preventDefault();change(event.key==="ArrowLeft"?-1:1);
    }
    if(event.key==="Escape"&&pin){pin=null;refresh()}
    if(event.key.toLowerCase()==="f")fit(above);
    if(event.key.toLowerCase()==="i"&&!event.repeat)$("solo").click();
  });
  let down;
  canvas.addEventListener("pointerdown",e=>{
    down=e.isPrimary&&e.button===0?[e.clientX,e.clientY]:null;
  });
  canvas.addEventListener("pointermove",e=>{
    if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)down=null;
  });
  canvas.addEventListener("pointercancel",()=>down=null);
  canvas.addEventListener("pointerup",e=>{
    if(down && objects.length && Math.hypot(e.clientX-down[0],e.clientY-down[1])<=5)meshClick(e);
    down=null;
  });
  window.addEventListener("hashchange",fromHash);
  new ResizeObserver(size).observe($("stage"));
  new ResizeObserver(mapView).observe($("floor"));
}
async function start(){
  bind();fromHash();
  const res=await fetch(data.mesh);
  if(!res.ok)throw Error("Mesh unavailable");
  const bytes=await res.arrayBuffer();
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  if(Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("")!==data.mesh_sha256)
    throw Error("Mesh changed");
  renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
  renderer.localClippingEnabled=true;
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio));
  controls=new OrbitControls(camera,canvas);
  controls.zoomToCursor=true;
  controls.minZoom=.4;
  controls.maxZoom=18;
  controls.maxPolarAngle=Math.PI*.49;
  controls.addEventListener("change",draw);
  const loader=new T.TextureLoader(),ys=[];
  const list=readPatches(bytes,cameras);
  const photoTextures=await Promise.all(list.map(async p=>{
    const url=URL.createObjectURL(p.image);
    try{return await loader.loadAsync(url)}finally{URL.revokeObjectURL(url)}
  }));
  const surfaces=list.map((p,i)=>{
    const geometry=new T.BufferGeometry();
    geometry.setAttribute("position",new T.BufferAttribute(p.xyz,3));
    geometry.setAttribute("uv",new T.BufferAttribute(p.uv,2));
    geometry.setIndex(new T.BufferAttribute(p.faces,1));
    for(let j=1;j<p.xyz.length;j+=51)ys.push(p.xyz[j]);
    const map=photoTextures[i];
    map.flipY=false;map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({map,clippingPlanes:[plane]}));
    mesh.renderOrder=i;
    return mesh;
  });
  ys.sort((a,b)=>a-b);
  floorY=ys[Math.floor(.01*ys.length)];
  ceilingY=ys[Math.floor(.99*ys.length)];
  patches=list;objects=surfaces;scene.add(...surfaces);
  $("loading").hidden=true;
  isolate();setHeight();fit(false);
  if(pendingPin?.index===selected){
    const uv=pendingPin.uv;
    const xyz=photoPoint(patches[selected],...uv);
    if(xyz)pinAt(selected,xyz,uv);
    else{
      pendingPin=null;refresh();
      $("tip").textContent="The requested photo detail has no surface here.";
    }
  }
  pendingPin=null;
}
start().catch(error=>{
  console.error(error);
  $("loading").textContent="The 3D view could not load. Open this page from the local server with WebGL enabled. The plan and photos remain available.";
  for(const id of ["height","orbit","topView","overlay","reset"])$(id).disabled=true;
});
