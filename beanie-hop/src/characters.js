// Each character's head: a sharp cut-out of their real photo (tools/make_face.py), and where their eyes and chin
// sit in it. Names and prices live in progress.js.
import beaniePhoto from '../assets/head_photo.webp';
import beaniePortrait from '../assets/portrait.webp';
import beanieMeta from '../assets/face_meta.json';
import redteePhoto from '../assets/redtee_head_photo.webp';
import redteePortrait from '../assets/redtee_portrait.webp';
import redteeMeta from '../assets/redtee_face_meta.json';
import pompomPhoto from '../assets/pompom_head_photo.webp';
import pompomPortrait from '../assets/pompom_portrait.webp';
import pompomMeta from '../assets/pompom_face_meta.json';
import curlsPhoto from '../assets/curls_head_photo.webp';
import curlsPortrait from '../assets/curls_portrait.webp';
import curlsMeta from '../assets/curls_face_meta.json';

export const LOOKS = {
  beanie: { files: { photo: beaniePhoto }, portrait: beaniePortrait, meta: beanieMeta },
  redtee: { files: { photo: redteePhoto }, portrait: redteePortrait, meta: redteeMeta },
  pompom: { files: { photo: pompomPhoto }, portrait: pompomPortrait, meta: pompomMeta },
  curls: { files: { photo: curlsPhoto }, portrait: curlsPortrait, meta: curlsMeta },
};
