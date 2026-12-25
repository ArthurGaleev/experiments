// Only the pinned, uncompressed private photo mesh uses this layout.
export function readPatches(buffer, cameras) {
  const view = new DataView(buffer);
  if (view.getUint32(0,true)!==0x46546c67 || view.getUint32(8,true)!==buffer.byteLength)
    throw Error("Incomplete 3D model");
  const length = view.getUint32(12,true), binary = 28+length;
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,length)));
  if (doc.nodes.length!==cameras.length) throw Error("Missing cameras");
  function array(id, type, components) {
    const a=doc.accessors[id], v=doc.bufferViews[a.bufferView];
    if (a.componentType!==type || v.byteLength!==a.count*components*4 || v.byteStride || a.byteOffset)
      throw Error("Unexpected mesh layout");
    const ArrayType=type===5126?Float32Array:Uint32Array;
    return new ArrayType(buffer,binary+v.byteOffset,v.byteLength/4);
  }
  return doc.nodes.map((node,i)=>{
    if (node.name!==cameras[i].photo) throw Error("Camera order mismatch");
    const p=doc.meshes[node.mesh].primitives[0];
    const t=doc.materials[p.material].pbrMetallicRoughness.baseColorTexture;
    const img=doc.images[doc.textures[t.index].source];
    const v=doc.bufferViews[img.bufferView];
    return {
      height:node.extras.camera_to_world_opencv[1][3],
      xyz:array(p.attributes.POSITION,5126,3),
      uv:array(p.attributes.TEXCOORD_0,5126,2),
      faces:array(p.indices,5125,1),
      image:new Blob([new Uint8Array(buffer,binary+v.byteOffset,v.byteLength)],{type:img.mimeType})
    };
  });
}

// The mesh omits triangles across depth jumps. A click there has no 3D claim.
export function photoPoint({xyz,uv,faces},u,v) {
  for(let i=0;i<faces.length;i+=3){
    const a=faces[i], b=faces[i+1], c=faces[i+2];
    const ax=uv[2*a], ay=uv[2*a+1];
    const bx=uv[2*b]-ax, by=uv[2*b+1]-ay;
    const cx=uv[2*c]-ax, cy=uv[2*c+1]-ay;
    const det=bx*cy-by*cx;
    if(Math.abs(det)<1e-14)continue;
    const beta=((u-ax)*cy-(v-ay)*cx)/det;
    const gamma=(bx*(v-ay)-by*(u-ax))/det;
    if(beta<0 || gamma<0 || beta+gamma>1)continue;
    return [0,1,2].map(k=>xyz[3*a+k]*(1-beta-gamma)+xyz[3*b+k]*beta+xyz[3*c+k]*gamma);
  }
  return null;
}

// Three uses Y up. The floor's positive second axis runs along negative Z.
export const floorPoint = ([x,,z],scale)=>[x*scale,-z*scale];
export const onPlane = ([x,y],height,scale)=>[x/scale,height,-y/scale];

// Evaluate the projected point, independent of the room that owns the photo.
// Odd/even crossing handles interior holes. An edge itself has no unique room.
export function insideRoom([x,y],rings){
  let inside=false;
  for(const ring of rings){
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [a,b]=ring[j], [c,d]=ring[i];
      if(Math.abs((c-a)*(y-b)-(d-b)*(x-a))<1e-8 &&
          (x-a)*(x-c)<=0 && (y-b)*(y-d)<=0)return false;
      if((b>y)!==(d>y) && x<a+(y-b)*(c-a)/(d-b))inside=!inside;
    }
  }
  return inside;
}
