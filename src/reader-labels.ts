import {getLocale} from './i18n/index';
const en={rotateViewLeft:'Rotate view left',rotateViewRight:'Rotate view right',files:'Opened files',closeTab:'Close file',navigation:'Toggle page navigation',focus:'Focus reading',exit:'Exit focus reading',more:'More actions',defaultViewer:'Set as default PDF viewer',defaultNote:'Windows Settings will open. Choose .pdf and select Koharu PDF. If it is not listed, install Koharu PDF first or use Open with → Choose another app → Choose an app on your PC.',defaultOpened:'Choose .pdf and Koharu PDF in Windows Default apps.',documents:'Documents',dismiss:'Dismiss notification',zoomIn:'Zoom in',zoomOut:'Zoom out',zoom:'Zoom',page:'Page',fit:'Page fit',theme:'Theme'};
const ja:Record<keyof typeof en,string>={rotateViewLeft:'表示を左へ回転',rotateViewRight:'表示を右へ回転',files:'開いているファイル',closeTab:'ファイルを閉じる',navigation:'ページ一覧を表示・非表示',focus:'集中して読む',exit:'集中表示を終了',more:'その他の操作',defaultViewer:'既定のPDFビューアーに設定',defaultNote:'Windowsの設定を開きます。「.pdf」を選び、Koharu PDFを指定してください。一覧にない場合はアプリをインストールするか、「プログラムから開く」→「別のプログラムを選択」→「PCでアプリを選択」を使用してください。',defaultOpened:'Windowsの「既定のアプリ」で「.pdf」とKoharu PDFを選択してください。',documents:'文書',dismiss:'通知を閉じる',zoomIn:'拡大',zoomOut:'縮小',zoom:'表示倍率',page:'ページ',fit:'ページの表示方法',theme:'テーマ'};
export const r=(key:keyof typeof en)=>(getLocale()==='ja'?ja:en)[key];

const searchEn = {
  find: 'Find in PDF', query: 'Search text', submit: 'Find',
  previous: 'Previous match', next: 'Next match', close: 'Close search',
  pending: 'Searching…', empty: 'No matches', failed: 'Search could not finish',
};
const searchJa: typeof searchEn = {
  find: 'PDF内を検索', query: '検索する文字列', submit: '検索',
  previous: '前の一致', next: '次の一致', close: '検索を閉じる',
  pending: '検索中…', empty: '一致する文字列はありません', failed: '検索を完了できませんでした',
};
export const searchLabel = (key: keyof typeof searchEn) => (getLocale() === 'ja' ? searchJa : searchEn)[key];

const navigationEn = {
  navigation: 'Page navigation', pages: 'Pages', outline: 'Bookmarks',
  loading: 'Loading bookmarks…', empty: 'No bookmarks. Use Pages to navigate.',
  failed: 'Bookmarks could not be loaded.', untitled: 'Untitled bookmark',
};
const navigationJa: typeof navigationEn = {
  navigation: 'ページ移動', pages: 'ページ', outline: 'しおり',
  loading: 'しおりを読み込み中…', empty: 'しおりはありません。「ページ」から移動できます。',
  failed: 'しおりを読み込めませんでした。', untitled: '無題のしおり',
};
export const navigationLabel = (key: keyof typeof navigationEn) =>
  (getLocale() === 'ja' ? navigationJa : navigationEn)[key];
