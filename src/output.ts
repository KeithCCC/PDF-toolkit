import { t } from "./i18n/index.ts";
export type PdfSettings = { mode: "off" | "quality" | "balanced" | "small" | "target"; target_mb: string; protect: boolean; decorations?: import('./decorations').Decorations };
export type OutputReport = { original_bytes: number; final_bytes: number; target_bytes: number | null; met_target: boolean | null; attempts: number; setting: string; warnings: string[]; protected: boolean };
export type ExportResult = { token: string; names: string[]; previews: string[]; reports: OutputReport[]; pageCounts: number[] };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
export function validateOutputInput(settings: PdfSettings, password: string, confirmation: string) {
  if (settings.mode === "target" && (!/^\d+(\.\d{1,6})?$/.test(settings.target_mb.trim()) || !Number.isFinite(Number(settings.target_mb)) || Number(settings.target_mb) <= 0)) throw Error(t("ui104"));
  if (settings.protect && (!password || password !== confirmation)) throw Error(t("ui105"));
  if (settings.protect && new TextEncoder().encode(password).length > 127) throw Error(t("ui106"));
}
export function outputFields(settings: PdfSettings) {
  return t("ui107", { p0: ([['off',t("ui108")],['quality',t("ui109")],['balanced',t("ui110")],['small',t("ui111")],['target',t("ui112")]] as const).map(([v,l])=>`<option value="${v}" ${settings.mode===v?'selected':''}>${l}</option>`).join(''), p1: esc(settings.target_mb), p2: settings.protect?'checked':'' });
}
export function bindOutputFields() {
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  const secrets = [input('output-password'), input('output-password-confirm')];
  document.getElementById('dialog')!.addEventListener('close',()=>secrets.forEach(field=>{field.value='';}),{once:true});
  const refresh = () => {
    const pdf = input('format').value === 'pdf';
    document.getElementById('pdf-options')!.hidden = !pdf;
    document.getElementById('office-quality')!.hidden = pdf;
    document.getElementById('target-options')!.hidden = input('compression').value !== 'target';
    document.getElementById('password-options')!.hidden = !input('protect-pdf').checked;
  };
  for (const id of ['format','compression','protect-pdf']) input(id).addEventListener('change',refresh);
  input('show-output-password').onchange = () => {
    for(const id of ['output-password','output-password-confirm']) input(id).type = input('show-output-password').checked ? 'text' : 'password';
  };
  refresh();
}
export function readOutputFields() {
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  const settings: PdfSettings = {mode:input('compression').value as PdfSettings['mode'],target_mb:input('target-mb').value,protect:input('protect-pdf').checked};
  const password = input('output-password').value;
  validateOutputInput(settings,password,input('output-password-confirm').value);
  return { settings, password:settings.protect ? password : undefined };
}
export function outputSummary(report: OutputReport) {
  const bytes = (n: number) => `${(n/1_000_000).toFixed(3)} MB（${n.toLocaleString()} bytes）`;
  const rate = report.original_bytes ? 100 * (1-report.final_bytes/report.original_bytes) : 0;
  return t("ui113", { p0: bytes(report.original_bytes), p1: bytes(report.final_bytes), p2: rate>=0?t("ui114"):t("ui115"), p3: Math.abs(rate).toFixed(1), p4: report.target_bytes===null?'':t("ui116", { p0: bytes(report.target_bytes), p1: report.met_target?t("ui117"):t("ui118") }), p5: esc(report.setting), p6: report.attempts, p7: report.protected?t("ui119"):'', p8: report.warnings.length?t("ui120", { p0: report.warnings.map(w=>`<li>${esc(w)}</li>`).join('') }):'' });
}
