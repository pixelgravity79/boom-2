// What each character looks like. Names and prices live in progress.js; faces come from tools/make_face.py
// (head_cutout = the face with soft transparent edges, head_top = their hat / hair, for the round 3D head).
import beanieTop from '../assets/head_top.webp';
import beaniePortrait from '../assets/portrait.webp';
import beanieCutout from '../assets/head_cutout.webp';
import beanieMeta from '../assets/face_meta.json';
import redteeTop from '../assets/redtee_head_top.webp';
import redteePortrait from '../assets/redtee_portrait.webp';
import redteeCutout from '../assets/redtee_head_cutout.webp';
import redteeMeta from '../assets/redtee_face_meta.json';
import pompomTop from '../assets/pompom_head_top.webp';
import pompomPortrait from '../assets/pompom_portrait.webp';
import pompomCutout from '../assets/pompom_head_cutout.webp';
import pompomMeta from '../assets/pompom_face_meta.json';
import curlsTop from '../assets/curls_head_top.webp';
import curlsPortrait from '../assets/curls_portrait.webp';
import curlsCutout from '../assets/curls_head_cutout.webp';
import curlsMeta from '../assets/curls_face_meta.json';

export const LOOKS = {
  beanie: {
    files: { cutout: beanieCutout, top: beanieTop },
    portrait: beaniePortrait, meta: beanieMeta,
    look: { body: 'feathers', cover: 'knit', cuffLine: 0.4, topper: 'comb' },
  },
  redtee: {
    files: { cutout: redteeCutout, top: redteeTop },
    portrait: redteePortrait, meta: redteeMeta,
    look: { body: 'tee', bodyColor: 0xd8262e, cover: 'hair', topper: 'tuft', hairColor: 0x3b2f24 },
  },
  pompom: {
    files: { cutout: pompomCutout, top: pompomTop },
    portrait: pompomPortrait, meta: pompomMeta,
    look: { body: 'puffer', bodyColor: 0x8b9099, cover: 'knit', cuffLine: 0.4, topper: 'pom', pomColors: [0xe8424b, 0xffffff] },
  },
  curls: {
    files: { cutout: curlsCutout, top: curlsTop },
    portrait: curlsPortrait, meta: curlsMeta,
    look: { body: 'tee', bodyColor: 0x2152d9, cover: 'hair', curls: true, hairColor: 0x6a4128, hairColor2: 0x8e5a36, topper: 'comb' },
  },
};
