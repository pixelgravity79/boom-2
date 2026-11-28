// What each character looks like. Names and prices live in progress.js; faces come from tools/make_face.py
// (head_cutout = the face with soft transparent edges; hat_knit = their real beanie's yarn, crown to brim;
//  hair_wrap = their real hair; face_meta = landmarks, depth, skin and hair colours, where the hat / hair meets the forehead).
import beanieKnit from '../assets/hat_knit.webp';
import beaniePortrait from '../assets/portrait.webp';
import beanieCutout from '../assets/head_cutout.webp';
import beanieMeta from '../assets/face_meta.json';
import redteeHair from '../assets/redtee_hair_wrap.webp';
import redteePortrait from '../assets/redtee_portrait.webp';
import redteeCutout from '../assets/redtee_head_cutout.webp';
import redteeMeta from '../assets/redtee_face_meta.json';
import pompomKnit from '../assets/pompom_hat_knit.webp';
import pompomPortrait from '../assets/pompom_portrait.webp';
import pompomCutout from '../assets/pompom_head_cutout.webp';
import pompomMeta from '../assets/pompom_face_meta.json';
import curlsHair from '../assets/curls_hair_wrap.webp';
import curlsPortrait from '../assets/curls_portrait.webp';
import curlsCutout from '../assets/curls_head_cutout.webp';
import curlsMeta from '../assets/curls_face_meta.json';

export const LOOKS = {
  beanie: {
    files: { cutout: beanieCutout, knit: beanieKnit },
    portrait: beaniePortrait, meta: beanieMeta,
    look: { cover: 'knit', cuff: 0.3, cuffAng: 0.5, back: 0.72, side: 0.66, lift: 0.035, slouch: 0.06 },
  },
  redtee: {
    files: { cutout: redteeCutout, hair: redteeHair },
    portrait: redteePortrait, meta: redteeMeta,
    look: { cover: 'hair', back: 0.76, side: 0.5, thick: 0.035, lift: 0.03, mess: 0.018, topper: 'cowlick' },
  },
  pompom: {
    files: { cutout: pompomCutout, knit: pompomKnit },
    portrait: pompomPortrait, meta: pompomMeta,
    look: { cover: 'knit', cuff: 0.42, cuffAng: 0.52, back: 0.72, side: 0.66, lift: 0.06, topper: 'pom', pomColors: [0xd9303c, 0xf4f1ec] },
  },
  curls: {
    files: { cutout: curlsCutout, hair: curlsHair },
    portrait: curlsPortrait, meta: curlsMeta,
    look: { cover: 'hair', curls: true, back: 0.8, thick: 0.065, lift: 0.07, mess: 0.04, flare: 0.12, hang: 0.38 },
  },
};
