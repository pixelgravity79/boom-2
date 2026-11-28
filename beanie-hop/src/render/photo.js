// Heads are real photos: a sharp cut-out of the person's (or the dog's) head that always turns to face the
// camera, like a photo bobblehead on a blocky body. Drawn unlit, so it looks exactly like the photo.
import * as THREE from 'three';

/** A width x height picture of `tex` (with its transparent surroundings), facing +z, centred on its middle. */
export function photoPlane(tex, width, height) {
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex || null, transparent: true, alphaTest: 0.04 }));
  // its shadow has the head's shape, not the picture's rectangle
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex || null, alphaTest: 0.5 });
  mesh.castShadow = true;
  return mesh;
}

const qParent = new THREE.Quaternion(), qCam = new THREE.Quaternion(), qRoll = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);

/** Turn `obj` (inside whatever moves it) to face the camera square on, then tilt it by `roll` radians. */
export function faceCamera(obj, camera, roll = 0) {
  obj.parent.getWorldQuaternion(qParent).invert();
  camera.getWorldQuaternion(qCam);
  obj.quaternion.copy(qParent.multiply(qCam));
  if (roll) obj.quaternion.multiply(qRoll.setFromAxisAngle(Z, roll));
}
