import {t} from './i18n/index';
import {r} from './reader-labels';

const paths = {
  rotateLeft:'<path d="M3 4v6h6M3.5 10a8.5 8.5 0 1 1 1 7"/>',
  rotateRight:'<path d="M21 4v6h-6m5.5 0a8.5 8.5 0 1 0-1 7"/>',
  reading: '<path d="M12 5.5c-2.6-2-6-2.1-9-1v14c3-1.1 6.4-1 9 1 2.6-2 6-2.1 9-1v-14c-3-1.1-6.4-1-9 1Zm0 0v14"/>',
  text: '<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M10 14l1-4 8-8 3 3-8 8-4 1Zm7-10 3 3"/>',
  pages: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M10 9v11"/>',
  navigation: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M7.5 10.5h6m-3-3v6"/>',
  focus: '<path d="M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4"/>',
  previous: '<path d="m14 6-6 6 6 6"/>',
  next: '<path d="m10 6 6 6-6 6"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
};

export function rotationButtons(viewOnly=false, disabled=false) {
  const button=(delta:number,label:string,icon:'rotateLeft'|'rotateRight')=>
    `<button type="button" data-rotate="${delta}" aria-label="${label}" title="${label}" ${disabled?'disabled':''}>${toolbarIcon(icon)}</button>`;
  return button(-90,viewOnly?r('rotateViewLeft'):t('ui011'),'rotateLeft')+
    button(90,viewOnly?r('rotateViewRight'):t('ui012'),'rotateRight');
}

export function toolbarIcon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
