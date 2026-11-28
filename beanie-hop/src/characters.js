// What each character looks like. Names and prices live in progress.js; faces come from tools/make_face.py.
import beanieFront from '../assets/head_front.webp';
import beanieSideL from '../assets/head_side_l.webp';
import beanieSideR from '../assets/head_side_r.webp';
import beanieBack from '../assets/head_back.webp';
import beanieTop from '../assets/head_top.webp';
import beaniePortrait from '../assets/portrait.webp';
import beanieMeta from '../assets/face_meta.json';
import redteeFront from '../assets/redtee_head_front.webp';
import redteeSideL from '../assets/redtee_head_side_l.webp';
import redteeSideR from '../assets/redtee_head_side_r.webp';
import redteeBack from '../assets/redtee_head_back.webp';
import redteeTop from '../assets/redtee_head_top.webp';
import redteePortrait from '../assets/redtee_portrait.webp';
import redteeMeta from '../assets/redtee_face_meta.json';
import pompomFront from '../assets/pompom_head_front.webp';
import pompomSideL from '../assets/pompom_head_side_l.webp';
import pompomSideR from '../assets/pompom_head_side_r.webp';
import pompomBack from '../assets/pompom_head_back.webp';
import pompomTop from '../assets/pompom_head_top.webp';
import pompomPortrait from '../assets/pompom_portrait.webp';
import pompomMeta from '../assets/pompom_face_meta.json';
import curlsFront from '../assets/curls_head_front.webp';
import curlsSideL from '../assets/curls_head_side_l.webp';
import curlsSideR from '../assets/curls_head_side_r.webp';
import curlsBack from '../assets/curls_head_back.webp';
import curlsTop from '../assets/curls_head_top.webp';
import curlsPortrait from '../assets/curls_portrait.webp';
import curlsMeta from '../assets/curls_face_meta.json';

export const LOOKS = {
  beanie: {
    files: { front: beanieFront, sideL: beanieSideL, sideR: beanieSideR, back: beanieBack, top: beanieTop },
    portrait: beaniePortrait, meta: beanieMeta,
    look: { body: 'feathers', cover: 'knit', cuffLine: 0.4, topper: 'comb' },
  },
  redtee: {
    files: { front: redteeFront, sideL: redteeSideL, sideR: redteeSideR, back: redteeBack, top: redteeTop },
    portrait: redteePortrait, meta: redteeMeta,
    look: { body: 'tee', bodyColor: 0xd8262e, cover: 'hair', topper: 'tuft', hairColor: 0x3b2f24 },
  },
  pompom: {
    files: { front: pompomFront, sideL: pompomSideL, sideR: pompomSideR, back: pompomBack, top: pompomTop },
    portrait: pompomPortrait, meta: pompomMeta,
    look: { body: 'puffer', bodyColor: 0x8b9099, cover: 'knit', cuffLine: 0.4, topper: 'pom', pomColors: [0xe8424b, 0xffffff] },
  },
  curls: {
    files: { front: curlsFront, sideL: curlsSideL, sideR: curlsSideR, back: curlsBack, top: curlsTop },
    portrait: curlsPortrait, meta: curlsMeta,
    look: { body: 'tee', bodyColor: 0x2152d9, cover: 'hair', curls: true, hairColor: 0x6a4128, hairColor2: 0x8e5a36, topper: 'comb' },
  },
};
