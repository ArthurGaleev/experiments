// Use the old cloud viewer's pixel tolerance and segment test. A photo is
// picked on its camera outline, independently of the visible mesh or PLY.
import {Vector3} from "./vendor/three/three.module.js";
import {segmentDistance2D} from "./cloud-buffers.js";

export function cameraAt(parts, camera, rect, event) {
  const pointer = [event.clientX - rect.left, event.clientY - rect.top];
  let best = null, distance = event.pointerType === "touch" ? 14 : 8;
  const a = new Vector3(), b = new Vector3();
  const pixels = p => [(p.x+1)*rect.width/2, (1-p.y)*rect.height/2];
  for (const part of parts) {
    const line = part.frustum;
    if (!line.visible) continue;
    const positions = line.geometry.attributes.position;
    for (let i=0; i<positions.count; i+=2) {
      a.fromBufferAttribute(positions,i).applyMatrix4(line.matrixWorld).project(camera);
      b.fromBufferAttribute(positions,i+1).applyMatrix4(line.matrixWorld).project(camera);
      if (Math.abs(a.z)>1 || Math.abs(b.z)>1) continue;
      const d = segmentDistance2D(pointer,pixels(a),pixels(b));
      if (d < distance) {
        distance = d;
        best = part;
      }
    }
  }
  return best;
}

export function attachCameraTaps(canvas, hit, highlight, open) {
  let down;
  const moved = e => Math.hypot(e.clientX-down.x,e.clientY-down.y) >= 4;
  function cancel() {
    down = null;
    highlight(null);
  }
  canvas.addEventListener("pointerdown", e => {
    const part = e.isPrimary && e.button===0 ? hit(e) : null;
    down = part && {part,id:e.pointerId,x:e.clientX,y:e.clientY};
    highlight(part);
  });
  canvas.addEventListener("pointermove", e => {
    // A drag can end on the very same pixel. Cancel as soon as it moves.
    if (down && (down.id!==e.pointerId || moved(e))) down = null;
    highlight(e.buttons || e.pointerType==="touch" ? null : hit(e));
  });
  canvas.addEventListener("pointerup", e => {
    const part = down && down.id===e.pointerId && !moved(e) && down.part;
    cancel();
    if (part && hit(e)===part) open(part);
  });
  for (const name of ["pointercancel","lostpointercapture","pointerleave"]) {
    canvas.addEventListener(name,cancel);
  }
}
