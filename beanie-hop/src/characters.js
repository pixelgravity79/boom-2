// What each character looks like. Names and prices live in progress.js; faces come from tools/make_face.py
// (head_cutout = the face with soft transparent edges; hat_knit = their real beanie's yarn, crown to brim;
//  head_top = their hair).
import beanieKnit from '../assets/hat_knit.webp';
import beaniePortrait from '../assets/portrait.webp';
import beanieCutout from '../assets/head_cutout.webp';
import beanieMeta from '../assets/face_meta.json';
import redteeTop from '../assets/redtee_head_top.webp';
import redteePortrait from '../assets/redtee_portrait.webp';
import redteeCutout from '../assets/redtee_head_cutout.webp';
import redteeMeta from '../assets/redtee_face_meta.json';
import pompomKnit from '../assets/pompom_hat_knit.webp';
import pompomPortrait from '../assets/pompom_portrait.webp';
import pompomCutout from '../assets/pompom_head_cutout.webp';
import pompomMeta from '../assets/pompom_face_meta.json';
import curlsTop from '../assets/curls_head_top.webp';
import curlsPortrait from '../assets/curls_portrait.webp';
import curlsCutout from '../assets/curls_head_cutout.webp';
import curlsMeta from '../assets/curls_face_meta.json';

export const LOOKS = {
  beanie: {
    files: { cutout: beanieCutout, knit: beanieKnit },
    portrait: beaniePortrait, meta: beanieMeta,
    look: { cover: 'knit', cuff: 0.3, slouch: 0.05, topper: 'comb' },
  },
  redtee: {
    files: { cutout: redteeCutout, top: redteeTop },
    portrait: redteePortrait, meta: redteeMeta,
    look: { cover: 'hair', topper: 'tuft', hairColor: 0x3b2f24 },
  },
  pompom: {
    files: { cutout: pompomCutout, knit: pompomKnit },
    portrait: pompomPortrait, meta: pompomMeta,
    look: { cover: 'knit', cuff: 0.42, topper: 'pom', pomColors: [0xd9303c, 0xf4f1ec] },
  },
  curls: {
    files: { cutout: curlsCutout, top: curlsTop },
    portrait: curlsPortrait, meta: curlsMeta,
    look: { cover: 'hair', curls: true, hairColor: 0x6a4128, hairColor2: 0x8e5a36, topper: 'comb' },
  },
};
