import { t } from "./i18n/index.ts";
import { getLocale } from './i18n/index.ts';
import { clearRecovery } from './recovery';
import { initializeSettings, applyPreferences, preferences, settingsInfo, settingsMarkup, s, type Preferences, type SettingsInfo } from './settings';
import "./style.css";
import { startMergeInbox } from './merge';
import { decorationFields, readDecorationFields, defaultDecorations } from "./decorations";
import { outputFields, bindOutputFields, readOutputFields, outputSummary, type PdfSettings, type ExportResult } from "./output";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save, confirm } from "@tauri-apps/plugin-dialog";
type Comment = {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  font_size: number;
  color: string;
  background: string;
};
type Page = {
  id: string;
  source: string;
  index: number;
  width: number;
  height: number;
  rotation: number;
  comments: Comment[];
};
type Group = { id: string; name: string; pages: Page[]; pdf_settings: PdfSettings };
type Snapshot = {
  project: { groups: Group[] };
  names: Record<string, string>;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  recoveryError?: string;
};
let state: Snapshot = {
  project: { groups: [] },
  names: {},
  canUndo: false,
  canRedo: false,
  dirty: false,
};
let selected = new Set<string>(),
  anchor = "",
  activeGroup = "",
  size = 160,
  version = 0,
  busy = false;
let office = { word: false, excel: false };
const cache = new Map<string, string>();
let queue: Promise<unknown> = Promise.resolve();
const call = <T = any>(request: object): Promise<T> => {
  const work = queue.then(() => invoke<T>("dispatch", { request: {...request, locale:getLocale()} })).catch((error:unknown)=>{
    if(error && typeof error==='object' && 'message' in error)throw new Error(String(error.message));
    throw error;
  });
  queue = work.catch(() => {});
  return work;
};
const esc = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const $ = <T extends Element = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const allPages = () => state.project.groups.flatMap((g) => g.pages);
const pageById = (id: string) => allPages().find((p) => p.id === id)!;
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${({ file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>', plus: '<path d="M12 5v14M5 12h14"/>', save: '<path d="M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8"/>', undo: '<path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6"/>', redo: '<path d="m16 5 5 5-5 5M21 10H10a6 6 0 0 0-6 6"/>', left: '<path d="m7 3-4 4 4 4M3 7h10a8 8 0 1 1-7 12"/>', right: '<path d="m17 3 4 4-4 4M21 7H11a8 8 0 1 0 7 12"/>', trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>', export: '<path d="M12 16V3m-4 4 4-4 4 4M5 13v8h14v-8"/>', copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>', split: '<path d="M12 3v6M12 9l-7 7m7-7 7 7M5 12v4h4m6 0h4v-4"/>', comment: '<path d="M3 4h18v13H8l-5 4zM7 8h10M7 12h7"/>' } as Record<string, string>)[name] ?? ""}</svg>`;
function btn(action: string, label: string, ico?: string, disabled = false) {
  return `<button data-action="${action}" ${disabled ? "disabled" : ""}>${ico ? icon(ico) : ""}<span>${label}</span></button>`;
}
function toast(message: string, error = false) {
  $("#notice").textContent = message;
  $("#notice").classList.toggle("error", error);
  const d = $<HTMLDialogElement>("#dialog");
  if (d?.open && error) {
    let n = d.querySelector<HTMLElement>(".dialog-error");
    if (!n) {
      n = document.createElement("p");
      n.className = "dialog-error";
      n.setAttribute("role", "alert");
      d.prepend(n);
    }
    n.textContent = message;
  }
}
function shell() {
  document.querySelector("#app")!.innerHTML =
    t("ui000", { p0: localStorage.getItem("theme") ?? "light", p1: btn("open-project", t("ui001")), p2: btn("save-project", t("ui002"), "save"), p3: btn("help", t("ui003")), p4: btn("import", t("ui004"), "plus"), p5: btn("office", t("ui005"), "file"), p6: btn("merge-inbox", t("ui006"), "file", true), p7: btn("export", t("ui007"), "export"), p8: btn("cancel", t("ui008")) });
  document.querySelector('.menus')!.insertAdjacentHTML('beforeend',btn('settings',s('settings')));
  $("#theme").addEventListener("change", async (e) => {
    let t = (e.target as HTMLSelectElement).value;
    const next = {...preferences,theme:t as Preferences['theme']};
    try { if(isTauri())await call({op:'save_settings',settings:next}); applyPreferences(next); }
    catch(error) { (e.target as HTMLSelectElement).value=preferences.theme;toast(String(error),true);return; }
    $(".app-shell").setAttribute("data-theme", t);
    localStorage.setItem("theme", t);
  });
  $<HTMLSelectElement>("#theme").value =
    localStorage.getItem("theme") ?? "light";
  $("#size").addEventListener("input", (e) => {
    size = Number((e.target as HTMLInputElement).value);
    render();
  });
  document.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-action]");
    if (b && !b.hasAttribute("disabled"))
      void action(b.dataset.action!, b).catch((err) =>
        toast(String(err), true),
      );
  });
  document.addEventListener("keydown", (e) => {
    if (
      (e.target as Element).matches("input,textarea,select") ||
      $<HTMLDialogElement>("#dialog").open
    )
      return;
    if (e.ctrlKey && e.key === "a") {
      e.preventDefault();
      selected = new Set(allPages().map((p) => p.id));
      selection();
    }
    if (e.ctrlKey && e.key === "z") {
      e.preventDefault();
      void change({ op: e.shiftKey ? "redo" : "undo" });
    }
    if (e.key === "Delete") void change({ op: "delete", ids: [...selected] });
  });
}
function selection() {
  document.querySelectorAll<HTMLElement>(".page-card").forEach((el) => {
    el.classList.toggle("selected", selected.has(el.dataset.id!));
    el.setAttribute("aria-selected", String(selected.has(el.dataset.id!)));
  });
  $("#edit-toolbar").innerHTML =
    `${btn("undo", t("ui009"), "undo", !state.canUndo)}${btn("redo", t("ui010"), "redo", !state.canRedo)}<div class="separator"></div>${btn("rotate-left", t("ui011"), "left", !selected.size)}${btn("rotate-right", t("ui012"), "right", !selected.size)}${btn("transfer", t("ui013"), "copy", !selected.size)}${btn("extract", t("ui014"), "split", !selected.size)}${btn("delete", t("ui015"), "trash", !selected.size)}<div class="spacer"></div>${btn("range", t("ui016"))}`;
  $("#status").textContent =
    t("ui017", { p0: state.project.groups.length, p1: allPages().length, p2: selected.size, p3: state.dirty ? t("ui018") : "" });
}
function paper(p: Page, width: number) {
  const rot = p.rotation % 180 !== 0;
  const scale = width / (rot ? p.height : p.width);
  const w = p.width * scale,
    h = p.height * scale;
  const ow = rot ? h : w,
    oh = rot ? w : h;
  return t("ui019", { p0: ow, p1: oh, p2: w, p3: h, p4: (ow - w) / 2, p5: (oh - h) / 2, p6: p.rotation, p7: p.id, p8: p.index + 1, p9: p.comments.map((c) => `<img class="annotation" data-comment="${esc(c.id)}" data-cpage="${p.id}" style="left:${c.x * scale}px;top:${c.y * scale}px;width:${c.width * scale}px;height:${c.height * scale}px" alt="${esc(c.text)}" draggable="false">`).join("") });
}
let observer: IntersectionObserver | undefined;
let dragFinishedAt = 0;
// Native file drops stay enabled in Tauri. Internal drags use pointer events,
// avoiding competition between Windows OLE file drops and HTML drag-and-drop.
function bindInternalDragging() {
  document
    .querySelectorAll<HTMLElement>(".page-card,.group-header")
    .forEach((el) => {
      el.draggable = false;
      el.addEventListener("pointerdown", (start) => {
        if (
          start.button !== 0 ||
          busy ||
          (start.target as Element).closest("input,button")
        )
          return;
        el.setPointerCapture(start.pointerId);
        let moved = false,
          destination: HTMLElement | null = null;
        const move = (event: PointerEvent) => {
          if (
            !moved &&
            Math.hypot(
              event.clientX - start.clientX,
              event.clientY - start.clientY,
            ) < 6
          )
            return;
          if (!moved) {
            moved = true;
            if (el.dataset.id && !selected.has(el.dataset.id)) {
              selected = new Set([el.dataset.id]);
              selection();
            }
          }
          destination?.classList.remove("drop-before");
          destination =
            document
              .elementFromPoint(event.clientX, event.clientY)
              ?.closest<HTMLElement>(".page-card,.end-drop,.group-header") ??
            null;
          destination?.classList.add("drop-before");
          const bounds = $("#main").getBoundingClientRect();
          if (event.clientY > bounds.bottom - 40) $("#main").scrollTop += 16;
          if (event.clientY < bounds.top + 40) $("#main").scrollTop -= 16;
        };
        const finish = (event: PointerEvent) => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", finish);
          el.removeEventListener("pointercancel", finish);
          destination?.classList.remove("drop-before");
          if (!moved) return;
          dragFinishedAt = Date.now();
          if (event.type === "pointercancel" || !destination) return;
          const target =
            destination.dataset.group ??
            destination.dataset.target ??
            destination.dataset.dragGroup!;
          const group = state.project.groups.find((g) => g.id === target);
          if (!group) return;
          if (el.dataset.dragGroup) {
            if (el.dataset.dragGroup !== target)
              void change({
                op: "merge",
                source: el.dataset.dragGroup,
                target,
              });
          } else
            void change({
              op: "transfer",
              ids: [...selected],
              target,
              at: destination.dataset.index
                ? Number(destination.dataset.index)
                : group.pages.length,
              copy: event.ctrlKey,
            });
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", finish);
        el.addEventListener("pointercancel", finish);
      });
    });
}
function render() {
  version++;
  const current = version;
  observer?.disconnect();
  selected = new Set([...selected].filter((id) => pageById(id)));
  if (!state.project.groups.some((g) => g.id === activeGroup))
    activeGroup = state.project.groups[0]?.id ?? "";
  $("#sidebar").innerHTML =
    t("ui020", { p0: state.project.groups.length, p1: state.project.groups.map((g, i) => t("ui021", { p0: g.id === activeGroup ? "active" : "", p1: g.id, p2: icon("file"), p3: esc(g.name), p4: g.pages.length, p5: i + 1 })).join("") });
  $("#main").innerHTML =
    !allPages().length && !state.project.groups.length
      ? t("ui022", { p0: icon("file"), p1: btn("import", t("ui004"), "plus") })
      : state.project.groups
          .map(
            (g, gi) =>
              t("ui023", { p0: g.id, p1: g.id, p2: g.id, p3: String(gi + 1).padStart(2, "0"), p4: g.id, p5: esc(g.name), p6: g.pages.length, p7: g.id, p8: icon("export"), p9: g.id, p10: icon("trash"), p11: g.id, p12: g.pages.map((p, i) => t("ui024", { p0: g.id, p1: i, p2: i === 0 ? "disabled" : "", p3: esc(g.name), p4: i + 1, p5: p.id, p6: g.id, p7: i, p8: paper(p, size), p9: i + 1, p10: esc(state.names[p.source] ?? t("ui025")), p11: p.index + 1, p12: p.comments.length ? t("ui026") + p.comments.length : "" })).join(""), p13: g.id, p14: g.pages.length ? t("ui027") : t("ui028") }),
          )
          .join("");
  selection();
  document
    .querySelectorAll<HTMLInputElement>("[data-group-name]")
    .forEach((el) =>
      el.addEventListener(
        "change",
        () =>
          void change({
            op: "rename",
            id: el.dataset.groupName,
            name: el.value,
          }),
      ),
    );
  document.querySelectorAll<HTMLElement>(".page-card").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (Date.now() - dragFinishedAt < 300) return;
      activeGroup = el.dataset.group!;
      const id = el.dataset.id!;
      if (e.shiftKey && anchor) {
        const ids = allPages().map((p) => p.id),
          a = ids.indexOf(anchor),
          b = ids.indexOf(id);
        if (a >= 0)
          selected = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
      } else if (e.ctrlKey) {
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
      } else selected = new Set([id]);
      anchor = id;
      selection();
    });
    el.addEventListener("dblclick", () => void preview(el.dataset.id!));
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") void preview(el.dataset.id!);
      if(e.key===' ') {e.preventDefault();el.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true,shiftKey:e.shiftKey}));}
      const cards=[...document.querySelectorAll<HTMLElement>('.page-card')];
      const index=cards.indexOf(el);
      const direction=e.key==='ArrowRight'||e.key==='ArrowDown'?1:e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:0;
      const next=e.key==='Home'?0:e.key==='End'?cards.length-1:Math.max(0,Math.min(cards.length-1,index+direction));
      if(direction || e.key==='Home' || e.key==='End') {
        e.preventDefault();cards[next]?.focus();
        if(e.shiftKey) {
          if(!anchor)anchor=el.dataset.id!;
          const ids=cards.map(card=>card.dataset.id!),a=ids.indexOf(anchor);
          selected=new Set(ids.slice(Math.min(a,next),Math.max(a,next)+1));selection();
        }
      }
    });
    el.addEventListener("dragstart", (e) => {
      if (!selected.has(el.dataset.id!)) {
        selected = new Set([el.dataset.id!]);
        selection();
      }
      e.dataTransfer?.setData(
        "application/pdf-toolkit",
        JSON.stringify({ ids: [...selected] }),
      );
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "copyMove";
    });
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.classList.add("drop-before");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop-before"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("drop-before");
      const data = e.dataTransfer?.getData("application/pdf-toolkit");
      if (data) {
        const obj = JSON.parse(data);
        void change(
          obj.group
            ? { op: "merge", source: obj.group, target: el.dataset.group }
            : {
                op: "transfer",
                ids: obj.ids,
                target: el.dataset.group,
                at: Number(el.dataset.index),
                copy: e.ctrlKey,
              },
        );
      }
    });
  });
  document.querySelectorAll<HTMLElement>("[data-drag-group]").forEach((el) =>
    el.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(
        "application/pdf-toolkit",
        JSON.stringify({ group: el.dataset.dragGroup }),
      );
    }),
  );
  document
    .querySelectorAll<HTMLElement>(".end-drop,.group-header")
    .forEach((el) => {
      el.addEventListener("dragover", (e) => e.preventDefault());
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        const data = e.dataTransfer?.getData("application/pdf-toolkit");
        if (!data) return;
        const obj = JSON.parse(data),
          gid = el.dataset.target ?? el.dataset.dragGroup!,
          g = state.project.groups.find((g) => g.id === gid)!;
        void change(
          obj.group
            ? { op: "merge", source: obj.group, target: gid }
            : {
                op: "transfer",
                ids: obj.ids,
                target: gid,
                at: g.pages.length,
                copy: e.ctrlKey,
              },
        );
      });
    });
  bindInternalDragging();
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          observer?.unobserve(entry.target);
          void loadPaper(entry.target as HTMLElement, current);
        }
    },
    { root: $("#main"), rootMargin: "150px" },
  );
  document
    .querySelectorAll<HTMLElement>(".page-card")
    .forEach((el) => observer!.observe(el));
}
async function loadPaper(root: HTMLElement, generation?: number) {
  if (cache.size > 160) {
    for (const key of [...cache.keys()].slice(0, 80)) cache.delete(key);
  }
  for (const el of root.querySelectorAll<HTMLImageElement>(".page-image")) {
    const p = pageById(el.dataset.page!);
    if (!p) continue;
    const width = root.classList.contains("preview-paper") ? 1400 : 400,
      key = `${p.source}:${p.index}:${width}`;
    try {
      if (!cache.has(key))
        cache.set(
          key,
          await call<string>({ op: "thumbnail", id: p.id, width }),
        );
      if (generation !== undefined && generation !== version) return;
      el.src = cache.get(key)!;
    } catch (err) {
      toast(String(err), true);
    }
  }
  for (const el of root.querySelectorAll<HTMLImageElement>(".annotation")) {
    const c = pageById(el.dataset.cpage!)?.comments.find(
      (c) => c.id === el.dataset.comment,
    );
    if (!c) continue;
    const key = JSON.stringify(c);
    if (!cache.has(key))
      cache.set(key, await call<string>({ op: "comment_image", comment: c }));
    el.src = cache.get(key)!;
  }
}
async function work<T>(message: string, fn: () => Promise<T>): Promise<T> {
  if(busy) throw Error(t("ui029"));
  const busyElement = $('#busy');
  const originalParent = busyElement.parentElement!;
  const activeDialog = $<HTMLDialogElement>('#dialog');
  if(activeDialog.open) activeDialog.append(busyElement);
  busy = true;
  $("#busy").hidden = false;
  $("#busy-message").textContent = message;
  try {
    return await fn();
  } finally {
    busy = false;
    $("#busy").hidden = true;
    originalParent.append(busyElement);
  }
}
async function change(req: object) {
  try {
    const operation = req as {op?:string;source?:string;target?:string};
    if(operation.op==='merge') {
      const source=state.project.groups.find(g=>g.id===operation.source);
      const target=state.project.groups.find(g=>g.id===operation.target);
      if(source && target && JSON.stringify(source.pdf_settings)!==JSON.stringify(target.pdf_settings)) {
        const d=target.pdf_settings.decorations ?? defaultDecorations();
        const message=t("ui030", { p0: target.name, p1: d.numbering.enabled ? t("ui031", { p0: d.numbering.start }) : t("ui032"), p2: d.watermark.enabled ? d.watermark.text : t("ui032"), p3: target.pdf_settings.mode, p4: target.pdf_settings.protect ? t("ui033") : t("ui032") });
        if(!await confirm(message,{title:t("ui034"),kind:'warning'})) return false;
      }
    }
    state = await work(t("ui035"), () => call<Snapshot>(req));
    render();
    toast(
      state.recoveryError
        ? t("ui036") +
            state.recoveryError
        : preferences.autosave ? t("ui037") : s('disabled'),
      !!state.recoveryError,
    );
    return true;
  } catch (err) {
    toast(String(err), true);
    return false;
  }
}
function closeDialog() {
  const d = $<HTMLDialogElement>("#dialog");
  if (d.open) d.close();
  d.innerHTML = "";
}
function dialog(title: string, body: string, wide = false) {
  const previousFocus = document.activeElement as HTMLElement|null;
  closeDialog();
  const d = $<HTMLDialogElement>("#dialog");
  const theme = getComputedStyle($(".app-shell"));
  for (const key of [
    "bar-bg",
    "text",
    "muted",
    "strong-border",
    "border",
    "active-bg",
    "focus-ring",
  ])
    d.style.setProperty("--" + key, theme.getPropertyValue("--" + key));
  d.style.colorScheme = theme.colorScheme;
  d.className = wide ? "wide" : "";
  d.innerHTML = t("ui038", { p0: esc(title), p1: body });
  d.showModal();
  d.oncancel=(event)=>{if(busy)event.preventDefault();};
  d.addEventListener('close',()=>{if(previousFocus?.isConnected)previousFocus.focus();},{once:true});
  return d;
}
function askText(
  title: string,
  label: string,
  value = "",
  password = false,
): Promise<string | null> {
  return new Promise((resolve) => {
    const d = dialog(
      title,
      t("ui039", { p0: esc(label), p1: password ? "password" : "text", p2: esc(value) }),
    );
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      closeDialog();
      resolve(v);
    };
    $("#text-form").addEventListener("submit", (e) => {
      e.preventDefault();
      finish($<HTMLInputElement>("#text-value").value);
    });
    $("#text-cancel").onclick = () => finish(null);
    d.addEventListener("close", () => finish(null), { once: true });
  });
}
async function importPaths(paths: string[]) {
  for (const path of paths) {
    if (!path.toLowerCase().endsWith(".pdf")) {
      toast(
        t("ui040"),
        true,
      );
      continue;
    }
    try {
      state = await work(t("ui041"), () =>
        call({ op: "import", path }),
      );
    } catch (err) {
      const password = await askText(
        t("ui042"),
        t("ui043", { p0: String(err) }),
        "",
        true,
      );
      if (password !== null) {
        try {
          state = await work(t("ui041"), () =>
            call({ op: "import", path, password }),
          );
        } catch (e) {
          toast(String(e), true);
        }
      }
    }
    render();
  }
}
async function exportDialog(groups: string[] = []) {
  if (!allPages().length) return;
  await call({op:"discard_export"});
  const chosen = state.project.groups.filter(g=>!groups.length || groups.includes(g.id));
  const defaults: PdfSettings = {...(chosen[0]?.pdf_settings ?? {mode:"off",target_mb:"10",protect:false}), protect:chosen.some(g=>g.pdf_settings?.protect)};
  const decorationDefaults = defaults.decorations ?? defaultDecorations();
  const decorationSelection = [...selected];
  dialog(
    t("ui044"),
    t("ui045", { p0: groups.length ? t("ui046") : t("ui047"), p1: state.project.groups
      .filter((g) => g.pages.length)
      .map(
        (g) =>
          t("ui048", { p0: g.id, p1: !groups.length || groups.includes(g.id) ? "checked" : "", p2: esc(g.name), p3: g.pages.length }),
      )
      .join(
        "",
      ), p2: decorationFields(decorationDefaults, decorationSelection), p3: outputFields(defaults) }),
  );
  bindOutputFields();
  document.querySelectorAll('#decoration-fields input, #decoration-fields select').forEach(el=>el.addEventListener('change',()=>{$<HTMLInputElement>('#apply-decorations').checked=true;}));
  document.querySelectorAll<HTMLInputElement>('input[name="export-group"]').forEach(box=>box.addEventListener('change',()=>{
    if(box.checked && state.project.groups.find(g=>g.id===box.value)?.pdf_settings.protect) {
      const protect=$<HTMLInputElement>('#protect-pdf');
      protect.checked=true;
      protect.dispatchEvent(new Event('change'));
    }
  }));
  $("#prepare-export").onclick = async () => {
    const format = $<HTMLSelectElement>("#format").value,
      quality = $<HTMLSelectElement>("#quality").value;
    groups = [
      ...document.querySelectorAll<HTMLInputElement>(
        'input[name="export-group"]:checked',
      ),
    ].map((el) => el.value);
    if (!groups.length) {
      toast(t("ui049"), true);
      return;
    }
    let password: string | undefined;
    const applyDecorations = $<HTMLInputElement>('#apply-decorations').checked;
    let decorations;
    try { decorations = readDecorationFields(decorationDefaults, decorationSelection); }
    catch(err) { toast(String(err),true); return; }
    if(format === 'pdf') {
      try {
        const input = readOutputFields();
        input.settings.decorations = decorations;
        if(!await change({op:'set_output_settings',groups,settings:input.settings,preserveDecorations:!applyDecorations})) return;
        password = input.password;
      } catch(err) { toast(String(err),true); return; }
    }
    if(format !== 'pdf' && applyDecorations && !await change({op:'set_decorations',groups,settings:decorations})) return;
    closeDialog();
    try {
      const result = await work(t("ui050"), () =>
        call<ExportResult>({
          op: "prepare_export",
          format,
          quality,
          groups,
          password,
        }),
      );
      password = undefined;
      const unmet = result.reports.some(r=>r.met_target===false);
      const confirmDialog = dialog(
        t("ui051"),
        t("ui052", { p0: result.names.map(esc).join(" / "), p1: format==='pdf'?t("ui053", { p0: result.names.map((name,i)=>`<option value="${i}">${esc(name)}</option>`).join(''), p1: result.pageCounts[0] }):`<div class="export-previews">${result.previews.map((src,i)=>t("ui054", { p0: src, p1: i+1 })).join('')}</div>`, p2: unmet?t("ui055"):'', p3: unmet?'disabled':'' }),
        true,
      );
      confirmDialog.addEventListener('close',()=>{void call({op:'discard_export'});},{once:true});
      $('#retry-export').onclick=()=>{void exportDialog(groups);};
      if(unmet) $('#acknowledge-unmet').onchange=()=>{$<HTMLButtonElement>('#finish-export').disabled=!$<HTMLInputElement>('#acknowledge-unmet').checked;};
      if(format==='pdf') {
        let generation=0;
        const updateComparison=async()=>{
          const revision=++generation;
          const group=Number($<HTMLSelectElement>('#compare-group').value);
          const page=$<HTMLInputElement>('#compare-page');
          page.max=String(result.pageCounts[group]);
          page.value=String(Math.min(result.pageCounts[group],Math.max(1,Math.trunc(Number(page.value)||1))));
          $('#output-summary').innerHTML=outputSummary(result.reports[group]);
          const width=Number($<HTMLSelectElement>('#compare-width').value);
          try {
            const images=await call<{before:string;after:string}>({op:'output_preview',token:result.token,group,index:Number(page.value)-1,width});
            if(revision!==generation || !confirmDialog.open || !document.getElementById('compare-before')) return;
            for(const side of ['before','after'] as const) {
              const img=$<HTMLImageElement>(`#compare-${side}`); img.src=images[side]; img.style.width=`${width/2}px`;
            }
          } catch(err) {if(confirmDialog.open) toast(String(err),true);}
        };
        for(const id of ['compare-group','compare-page','compare-width']) $(`#${id}`).addEventListener('change',()=>void updateComparison());
        await updateComparison();
      }
      $("#finish-export").onclick = async () => {
        try {
          const path = await open({
            directory: true,
            multiple: false,
            title: t("ui056"),
          });
          if (!path) return;
          const conflicts = await call<string[]>({
            op: "export_conflicts",
            path,
          });
          if (
            conflicts.length &&
            !(await confirm(
              t("ui057", { p0: conflicts.join("\n") }),
              { title: t("ui058"), kind: "warning" },
            ))
          )
            return;
          await work(t("ui059"), () =>
            call({
              op: "finish_export",
              path,
              overwrite: conflicts.length > 0,
              token: result.token,
              acknowledgeUnmet: !unmet || $<HTMLInputElement>('#acknowledge-unmet').checked,
            }),
          );
          closeDialog();
          toast(t("ui060", { p0: path }));
        } catch (err) {
          toast(String(err), true);
        }
      };
    } catch (err) {
      toast(String(err), true);
    } finally {
      password = undefined;
    }
  };
}
async function preview(id: string) {
  const p = pageById(id);
  if (!p) return;
  const width = Math.min(660, p.rotation % 180 ? p.height : p.width);
  dialog(
    t("ui061", { p0: p.index + 1 }),
    t("ui062", { p0: paper(p, width), p1: p.comments.map((c, i) => `<option value="${c.id}">${i + 1}. ${esc(c.text.slice(0, 24))}</option>`).join(""), p2: [
      ["x", t("ui063"), 30],
      ["y", t("ui064"), 40],
      ["width", t("ui065"), Math.min(180, p.width - 30)],
      ["height", t("ui066"), 70],
      ["font_size", t("ui067"), 14],
    ]
      .map(
        ([k, label, value]) =>
          `<label>${label} (pt)<input id="c-${k}" type="number" min="${k === "font_size" ? 6 : 0}" value="${value}" step="1"></label>`,
      )
      .join(
        "",
      ) }),
    true,
  );
  await loadPaper($(".preview-paper"));
  const choose = (cid: string) => {
    const c = p.comments.find((c) => c.id === cid);
    $<HTMLSelectElement>("#comment-select").value = cid;
    if (c) {
      $<HTMLTextAreaElement>("#comment-text").value = c.text;
      for (const k of [
        "x",
        "y",
        "width",
        "height",
        "font_size",
        "color",
        "background",
      ] as const)
        $<HTMLInputElement>(`#c-${k}`).value = String(c[k]);
    }
  };
  $("#comment-select").addEventListener("change", () =>
    choose($<HTMLSelectElement>("#comment-select").value),
  );
  $("#comment-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const c: Comment = {
      id: $<HTMLSelectElement>("#comment-select").value,
      text: $<HTMLTextAreaElement>("#comment-text").value,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      font_size: 14,
      color: $<HTMLInputElement>("#c-color").value,
      background: $<HTMLInputElement>("#c-background").value,
    };
    for (const k of ["x", "y", "width", "height", "font_size"] as const)
      c[k] = Number($<HTMLInputElement>(`#c-${k}`).value);
    if (await change({ op: "comment", page: id, comment: c }))
      await preview(id);
  });
  $("#delete-comment").onclick = async () => {
    const cid = $<HTMLSelectElement>("#comment-select").value;
    if (cid) {
      await change({ op: "delete_comment", page: id, id: cid });
      await preview(id);
    }
  };
  document
    .querySelectorAll<HTMLElement>(".preview-paper .annotation")
    .forEach((el) => {
      el.style.cursor = "move";
      el.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        const c = p.comments.find((c) => c.id === el.dataset.comment)!;
        choose(c.id);
        const startX = ev.clientX,
          startY = ev.clientY,
          scale = width / (p.rotation % 180 ? p.height : p.width);
        el.setPointerCapture(ev.pointerId);
        let nx = c.x,
          ny = c.y;
        const move = (e: PointerEvent) => {
          const dx = (e.clientX - startX) / scale,
            dy = (e.clientY - startY) / scale;
          const angle = (-p.rotation * Math.PI) / 180;
          nx = Math.min(
            p.width - c.width,
            Math.max(0, c.x + dx * Math.cos(angle) - dy * Math.sin(angle)),
          );
          ny = Math.min(
            p.height - c.height,
            Math.max(0, c.y + dx * Math.sin(angle) + dy * Math.cos(angle)),
          );
          el.style.left = `${nx * scale}px`;
          el.style.top = `${ny * scale}px`;
        };
        el.onpointermove = move;
        el.onpointerup = async () => {
          el.onpointermove = null;
          el.onpointerup = null;
          if (
            await change({
              op: "comment",
              page: id,
              comment: { ...c, x: nx, y: ny },
            })
          )
            await preview(id);
        };
      });
    });
}
async function officeImport() {
  const extensions = [
    ...(office.word ? ["docx"] : []),
    ...(office.excel ? ["xlsx"] : []),
  ];
  if (!extensions.length) {
    toast(t("ui068"), true);
    return;
  }
  const path = await open({
    multiple: false,
    filters: [{ name: "Office", extensions }],
  });
  if (!path) return;
  let sheets: string[] = [];
  if (path.toLowerCase().endsWith(".xlsx")) {
    const list = await work(t("ui069"), () =>
      call<{ name: string; visible: boolean }[]>({ op: "sheets", path }),
    );
    const selectedSheets = await new Promise<string[] | null>((resolve) => {
      const d = dialog(
        t("ui070"),
        t("ui071", { p0: list.map((s, i) => `<label class="check"><input type="checkbox" name="sheet" value="${i}" ${s.visible ? "checked" : "disabled"}>${esc(s.name)}${s.visible ? "" : t("ui072")}</label>`).join("") }),
      );
      let done = false;
      $("#sheets-form").onsubmit = (e) => {
        e.preventDefault();
        const names = [
          ...d.querySelectorAll<HTMLInputElement>("input:checked"),
        ].map((e) => list[Number(e.value)].name);
        if (!names.length) return;
        done = true;
        closeDialog();
        resolve(names);
      };
      d.addEventListener(
        "close",
        () => {
          if (!done) resolve(null);
        },
        { once: true },
      );
    });
    if (!selectedSheets) return;
    sheets = selectedSheets;
  }
  const result = await work(t("ui073"), () =>
    call<{ preview: string; pages: number }>({
      op: "prepare_office",
      path,
      sheets,
    }),
  );
  dialog(
    t("ui074"),
    t("ui075", { p0: result.pages, p1: result.preview, p2: result.pages }),
    true,
  );
  $("#office-page").addEventListener("change", async (e) => {
    $<HTMLImageElement>("#office-preview-image").src = await call({
      op: "office_preview",
      index: Number((e.target as HTMLInputElement).value) - 1,
    });
  });
  $("#accept-office").onclick = async () => {
    closeDialog();
    await change({ op: "accept_office" });
  };
}
async function action(name: string, el: HTMLElement) {
  if(name==='settings') {
    if(busy)return;
    if(isTauri()) await initializeSettings(call,true);
    const d=dialog(s('settings'),settingsMarkup());
    $<HTMLSelectElement>('#settings-language').value=preferences.language;
    $<HTMLSelectElement>('#settings-theme').value=preferences.theme;
    $('#settings-form').addEventListener('submit',async event=>{
      event.preventDefault();
      const next:Preferences={language:$<HTMLSelectElement>('#settings-language').value as Preferences['language'],theme:$<HTMLSelectElement>('#settings-theme').value as Preferences['theme'],autosave:$<HTMLInputElement>('#settings-autosave').checked,shell_enabled:$<HTMLInputElement>('#settings-shell').checked};
      try {
        if(isTauri())await call({op:'save_settings',settings:next});
        applyPreferences(next);closeDialog();refreshLanguage();
      }catch(error){toast(String(error),true);}
    });
    $('#clear-recovery').onclick=async()=>{
      if(!await confirm(s('clearConfirm'),{title:s('confirmDelete'),kind:'warning'}))return;
      try {await clearRecovery(call,()=>initializeSettings(call,true));closeDialog();toast(s('cleared'));}catch(error){$<HTMLInputElement>('#settings-autosave').checked=preferences.autosave;toast(String(error),true);}
    };
    $('#show-licenses').onclick=async()=>{
      try {$('#license-text').textContent=await call<string>({op:'licenses'});}catch(error){toast(String(error),true);}
    };
    const migrate=d.querySelector<HTMLButtonElement>('#migrate-recovery');
    if(migrate)migrate.onclick=async()=>{try{await call({op:'migrate_recovery'});closeDialog();toast(s('migrated'));}catch(error){toast(String(error),true);}};
    return;
  }
  if (name === "cancel") {
    await invoke("cancel");
    $("#busy-message").textContent =
      t("ui076");
    return;
  }
  if (busy) return;
  switch (name) {
    case "import": {
      const paths = await open({
        multiple: true,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (paths) await importPaths(paths);
      break;
    }
    case "sample":
      await change({ op: "sample" });
      break;
    case "undo":
    case "redo":
      await change({ op: name });
      break;
    case "rotate-left":
    case "rotate-right":
      await change({
        op: "rotate",
        ids: [...selected],
        delta: name === "rotate-left" ? -90 : 90,
      });
      break;
    case "delete":
      await change({ op: "delete", ids: [...selected] });
      break;
    case "group":
      activeGroup = el.dataset.id!;
      $(`#group-${activeGroup}`).scrollIntoView({ behavior: "smooth" });
      break;
    case "group-export":
      await exportDialog([el.dataset.id!]);
      break;
    case "export":
      await exportDialog();
      break;
    case "split":
      await change({
        op: "split",
        group: el.dataset.group,
        at: Number(el.dataset.at),
      });
      break;
    case "remove-group":
      if (
        await confirm(
          t("ui077"),
          { title: t("ui078") },
        )
      )
        await change({ op: "remove_group", id: el.dataset.id });
      break;
    case "close-dialog":
      closeDialog();
      break;
    case "extract":
      dialog(
        t("ui079"),
        t("ui080", { p0: selected.size }),
      );
      for (const copy of [false, true])
        $(`#extract-${copy ? "copy" : "move"}`).onclick = async () => {
          closeDialog();
          await change({ op: "extract", ids: [...selected], copy });
        };
      break;
    case "transfer":
      dialog(
        t("ui081"),
        t("ui082", { p0: state.project.groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("") }),
      );
      for (const copy of [false, true])
        $(`#transfer-${copy ? "copy" : "move"}`).onclick = async () => {
          const target = $<HTMLSelectElement>("#transfer-target").value,
            at = state.project.groups.find((g) => g.id === target)!.pages
              .length;
          closeDialog();
          await change({
            op: "transfer",
            ids: [...selected],
            target,
            at,
            copy,
          });
        };
      break;
    case "range": {
      const g = state.project.groups.find((g) => g.id === activeGroup);
      if (!g) return;
      const value = await askText(t("ui083"), t("ui084", { p0: g.name }));
      if (value) {
        const ids = new Set<string>();
        for (const segment of value.split(",")) {
          const match = segment.trim().match(/^(\d+)(?:-(\d+))?$/);
          if (!match) throw Error(t("ui085"));
          const a = Number(match[1]),
            b = Number(match[2] ?? a);
          if (a < 1 || b < a || b > g.pages.length)
            throw Error(t("ui086"));
          for (let n = a; n <= b; n++) ids.add(g.pages[n - 1].id);
        }
        selected = ids;
        selection();
      }
      break;
    }
    case "save-project": {
      const path = await save({
        defaultPath: t("ui087"),
        filters: [{ name: t("ui088"), extensions: ["pdftk"] }],
      });
      if (path) {
        state = await work(t("ui089"), () =>
          call({ op: "save_project", path }),
        );
        selection();
        toast(t("ui090"));
      }
      break;
    }
    case "open-project": {
      if (
        state.dirty &&
        !(await confirm(t("ui091"), {
          title: t("ui001"),
        }))
      )
        return;
      const path = await open({
        multiple: false,
        filters: [{ name: t("ui088"), extensions: ["pdftk"] }],
      });
      if (path) {
        cache.clear();
        await change({ op: "open_project", path });
      }
      break;
    }
    case "office":
      await officeImport();
      break;
    case "help":
      dialog(
        t("ui092"),
        t("ui093", { p0: office.word ? t("ui094") : t("ui095"), p1: office.excel ? t("ui094") : t("ui095") }),
      );
      break;
  }
}
function refreshLanguage() {
  const translated=document.createElement('template');translated.innerHTML=t('ui000',Object.fromEntries(Array.from({length:9},(_,i)=>['p'+i,''])));
  document.querySelector('footer > span:nth-child(2)')!.textContent=translated.content.querySelector('footer > span:nth-child(2)')!.textContent;
  document.querySelector('footer label')!.firstChild!.textContent=translated.content.querySelector('footer label')!.firstChild!.textContent;
  const labels:Record<string,string>={'open-project':t('ui001'),'save-project':t('ui002'),help:t('ui003'),settings:s('settings'),import:t('ui004'),office:t('ui005'),export:t('ui007'),cancel:t('ui008')};
  for(const [action,label] of Object.entries(labels))document.querySelectorAll<HTMLElement>(`[data-action="${action}"] span`).forEach(el=>{el.textContent=label;});
  const theme=$<HTMLSelectElement>('#theme');theme.setAttribute('aria-label',s('theme'));
  for(const option of theme.options)option.textContent=s(option.value as 'light'|'dark'|'system');
  theme.value=preferences.theme;$('.app-shell').setAttribute('data-theme',preferences.theme);
  render();toast(preferences.autosave?s('settingsSaved'):s('disabled'));
}
try { await initializeSettings(call,isTauri()); } catch(error) { console.error('Settings unavailable'); }
shell();
render();
if(settingsInfo?.warning)toast(s('settingsError'),true);
if (isTauri()) {
  startMergeInbox({dialog,close:closeDialog,work,call,change,notice:toast,busy:()=>busy});
  await listen<{ message: string; percent: number }>("job-progress", (e) => {
    $("#busy-message").textContent = e.payload.message;
    $<HTMLProgressElement>("#progress").value = e.payload.percent;
  });
  await listen<string>("recovery-warning", (e) =>
    toast(t("ui096", { p0: e.payload }), true),
  );
  await getCurrentWindow().onDragDropEvent((e) => {
    if (e.payload.type === "drop" && !busy) void importPaths(e.payload.paths);
  });
  await getCurrentWindow().onCloseRequested(async (e) => {
    if (busy) {
      e.preventDefault();
      toast(t("ui097"), true);
      return;
    }
    if (state.dirty) {
      e.preventDefault();
      if (
        await confirm(
          state.recoveryError
            ? t("ui098")
            : preferences.autosave ? t("ui099") : s('exitUnsaved'),
          { title: t("ui100") },
        )
      ) {
        await getCurrentWindow().destroy();
      }
    }
  });
  try {
    office = await call({ op: "detect" });
    const button = document.querySelector<HTMLButtonElement>(
      '[data-action="office"]',
    )!;
    button.disabled = !office.word && !office.excel;
    button.title = `Word ${office.word ? t("ui094") : t("ui095")} / Excel ${office.excel ? t("ui094") : t("ui095")}`;
    if (await call<boolean>({ op: "recovery_exists" })) {
      dialog(
        t("ui101"),
        t("ui102"),
      );
      $("#recover-project").onclick = async () => {
        if (await change({ op: "recover" })) closeDialog();
      };
      $("#discard-recovery").onclick = async () => {
        await call({ op: "discard_recovery" });
        closeDialog();
      };
    }
  } catch (err) {
    toast(String(err), true);
  }
} else {
  toast(
    t("ui103"),
  );
}
