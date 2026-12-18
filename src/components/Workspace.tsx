import { useState,useEffect,useRef,useMemo,type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FolderSearch, GitBranch, X, Terminal, Activity, Download, Pause, Play } from "lucide-react";
import {invoke} from "@tauri-apps/api/core";
import {useStore,isActive} from "../store";
import {useT} from "../lib/i18n";
import {api,pickFolder,errorMessage} from "../lib/ipc";
import type {Stack,Project,ProjectDraft,LogLine} from "../lib/types";

type Plan={services:{draft:ProjectDraft;check:string}[];stack:string|null;truncated:boolean};
type Info={branch:string;changes:number;ahead:number;last:string;remote:string|null;warnings:string[];free:number|null};
function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
 return createPortal(<dialog className="pd-dialog" ref={ref} onCancel={e=>{e.preventDefault();close()}}>
  <header><h2>{title}</h2><button className="icon-btn" aria-label="Close" onClick={close}><X size={18}/></button></header>{children}
 </dialog>,document.body)
}
const report=(e:unknown)=>useStore.getState().toast(errorMessage(e),"error");
export function ImportProjects(){
 const ru=useT().lang==="ru";
 const [plan,show]=useState<Plan|null>(null),[busy,setBusy]=useState(false),[selected,select]=useState<number[]>([]);
 const scan=async()=>{
  setBusy(true);
  try{
   const path="__TAURI_INTERNALS__" in window?await pickFolder():"demo";
   if(!path)return;
   const data=await invoke<Plan>("discover_projects",{path});
   show(data);select(data.services.map((_,i)=>i));
  }catch(e){report(e)}finally{setBusy(false)}
 };
 const save=async()=>{
  if(!plan)return;
  setBusy(true);
  try{await invoke("import_plan",{plan:{...plan,services:plan.services.filter((_,i)=>selected.includes(i))}});
   await useStore.getState().reloadProjects();show(null)
  }catch(e){window.alert(errorMessage(e))}finally{setBusy(false)}
 };
 return <><button className="btn btn-lg" disabled={busy} onClick={scan}><FolderSearch size={15}/>{busy?"…":ru?"Импорт":"Import"}</button>
 {plan&&<Dialog title={plan.stack??(ru?"Импорт проектов":"Import projects")} close={()=>!busy&&show(null)}>
 <p>{ru?"Проверь команды. Импорт ничего не запускает. Запускай только доверенные проекты.":"Review commands. Import never starts services. Only run trusted projects."}</p>
 {plan.truncated&&<p>{ru?"Поиск ограничен. Выбери папку глубже.":"Scan limit reached. Choose a smaller directory."}</p>}
 {!plan.services.length&&<p>{ru?"Новых проектов не найдено":"No new projects found"}</p>}
 {plan.services.map(({draft:d,check},i)=><label className="pd-import" key={i}>
 <input type="checkbox" disabled={!!plan.stack||busy} checked={selected.includes(i)} onChange={e=>select(e.target.checked?[...selected,i]:selected.filter(j=>j!==i))}/>
 <span><strong>{d.name} · :{d.port} · {d.kind}</strong><small>{d.path}</small><code>{d.command??(d.kind==="static"?"Static HTML":"—")}</code>{plan.stack&&<small>{check}</small>}</span>
 </label>)}
 <button className="btn btn-primary" disabled={busy||!selected.length} onClick={save}>{ru?"Импортировать":"Import"} ({selected.length})</button>
 </Dialog>}</>
}
function explain(text:string,ru:boolean){
 const rules:[RegExp,string,string][]=[
 [/EADDRINUSE|10048/i,"Порт занят. Выбери другой в настройках проекта.","Port busy. Choose a different project port."],
 [/ModuleNotFoundError|No module named/i,"Проверь интерпретатор Python и зависимости в venv.","Check the Python interpreter and venv dependencies."],
 [/ERR_MODULE_NOT_FOUND|Cannot find module/i,"Проверь путь импорта и установленные пакеты.","Check the import path and installed packages."],
 [/EBADENGINE|unsupported engine|requires Node/i,"Проверь node -v и engines в package.json.","Compare node -v with package.json engines."],
 [/is not recognized|command not found|не является внутренней/i,"Команда не найдена. Проверь PATH и рабочую папку.","Command missing. Check PATH and working directory."],
 [/Missing script/i,"Проверь scripts в package.json.","Check package.json scripts."],
 [/environment variable|missing env/i,"Проверь обязательные переменные в .env.","Review required environment variables in .env."]];
 return rules.find(([re])=>re.test(text))?.[ru?1:2]
}
export function ProjectTools({p}:{p:Project}){
 const ru=useT().lang==="ru", [info,set]=useState<Info|null>(null), [open,show]=useState(false);
 const status=useStore(s=>s.runtime[p.id]?.status);
 const logs=useStore(s=>s.logs[p.id]);
 const load=()=>invoke<Info>("inspect_project",{id:p.id}).then(set).catch(e=>{show(false);report(e)});
 useEffect(()=>{if(open)void load()},[p.id,p.port,open]);
 const hint=explain((logs??[]).slice(-35).map(l=>l.text).join("\n"),ru);
 const messages:Record<string,string>=ru?{node:"Node.js не найден в PATH.",python:"Python не найден в PATH.",envkeys:"Часть имён из .env.example отсутствует в .env.",folder:"Папка не найдена",command:"Нет команды запуска",modules:"Нет node_modules. Проверь установку пакетов.",venv:"Нет локального .venv или venv. Проверь интерпретатор.",env:"Есть .env.example, но нет .env",busy:"Порт занят"}:{node:"Node.js missing from PATH.",python:"Python missing from PATH.",envkeys:"Some example keys are missing in .env.",folder:"Missing directory",command:"No command configured",modules:"Missing node_modules. Check dependencies.",venv:"No local venv. Check interpreter.",env:".env.example found without .env",busy:"Port busy"};
 const domain=async()=>{try{const url=await invoke<string>("project_domain",{id:p.id});await navigator.clipboard.writeText(url).catch(()=>{});await api.openInBrowser(url);useStore.getState().toast(url)}catch(e){report(e)}};
 return <>
 <button className="icon-btn" title={ru?"Диагностика и Git":"Diagnostics & Git"} aria-label="Git & diagnostics" onClick={()=>show(true)}><Activity size={15}/></button>
 {open&&<Dialog title={p.name+" · "+(ru?"Диагностика":"Diagnostics")} close={()=>show(false)}>
 {info?<><p>{p.path} · :{p.port}</p><code>{p.command??p.kind}</code>
 {info.warnings.map(x=><p key={x}>{messages[x]??x}</p>)}{hint&&<p>{hint}</p>}
 {!hint&&!info.warnings.length&&<p>{ru?"Явных проблем не найдено":"No obvious issues found"}</p>}
 {info.free&&!isActive(status)&&<button className="btn" onClick={async()=>{try{await api.updateProject({...p,port:info.free!});await useStore.getState().reloadProjects();show(false)}catch(e){report(e)}}}>{ru?"Сменить порт на":"Use port"} {info.free}</button>}
 {info.branch&&<><h3><GitBranch size={16}/> {info.branch} · {info.changes} {ru?"изменений":"changed"} · ↑{info.ahead}</h3>
 <p>{info.last}</p>{info.remote&&<button className="btn" onClick={()=>api.openInBrowser(info.remote!).catch(report)}>GitHub ↗</button>}</>}
 <div className="flex flex-wrap gap-2">
 <button className="btn" onClick={()=>{show(false);useStore.getState().openConsole(p.id)}}>{ru?"Логи":"Logs"}</button>
 <button className="btn" onClick={()=>api.openInTerminal(p.path).catch(report)}>{ru?"Терминал":"Terminal"}</button>
 <button className="btn" onClick={load}>{ru?"Обновить":"Refresh"}</button>
 {status==="running"&&<button className="btn btn-primary" onClick={domain}>.localhost ↗</button>}
 </div></>:<p>…</p>}
 </Dialog>}</>
}
export function StackLogs({stack}:{stack:Stack}){
 const ru=useT().lang==="ru", [open,show]=useState(false);
 return <><button className="icon-btn" title={ru?"Общие логи":"Combined logs"} aria-label="Stack logs" onClick={()=>show(true)}><Terminal size={15}/></button>
 {open&&<LogView stack={stack} close={()=>show(false)} ru={ru}/>}</>
}
function LogView({stack,close,ru}:{stack:Stack;close:()=>void;ru:boolean}){
 const logs=useStore(s=>s.logs),projects=useStore(s=>s.projects);
 const [q,query]=useState(""),[service,select]=useState(""),[errors,filter]=useState(false),[paused,pause]=useState<LogLine[]|null>(null);
 const ref=useRef<HTMLPreElement>(null);
 const all=useMemo(()=>stack.projectIds.flatMap(id=>logs[id]??[]).sort((a,b)=>a.ts-b.ts),[logs,stack]);
 const names=new Map(projects.map(p=>[p.id,p.name]));
 const data=(paused??all).filter(l=>(!service||service===l.id)&&(!errors||l.stream==="stderr"||/error|failed|exception/i.test(l.text))&&l.text.toLowerCase().includes(q.toLowerCase())).map(l=>new Date(l.ts).toLocaleTimeString()+"  ["+names.get(l.id)+"]  "+l.text);
 useEffect(()=>{if(ref.current&&!paused)ref.current.scrollTop=ref.current.scrollHeight},[all,paused]);
 const save=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([data.join("\n")],{type:"text/plain"}));a.download="portdock.log";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
 return <Dialog title={stack.name+" · "+(ru?"Общие логи":"Combined logs")} close={close}>
 <div className="flex flex-wrap items-center gap-2">
 <select className="input" style={{width:150}} value={service} onChange={e=>select(e.target.value)}><option value="">{ru?"Все":"All"}</option>{stack.projectIds.map(id=><option key={id} value={id}>{names.get(id)}</option>)}</select>
 <input className="input" style={{width:165}} placeholder={ru?"Поиск":"Search"} value={q} onChange={e=>query(e.target.value)}/>
 <label><input type="checkbox" checked={errors} onChange={e=>filter(e.target.checked)}/> {ru?"Ошибки":"Errors"}</label>
 <button className="btn" aria-label="Pause / play" onClick={()=>pause(paused?null:all)}>{paused?<Play size={14}/>:<Pause size={14}/>}</button>
 <button className="btn" aria-label="Export log" onClick={save}><Download size={14}/></button></div>
 <pre className="pd-logs" ref={ref}>{data.slice(-1000).join("\n")||(ru?"Нет записей":"No entries")}</pre>
 <small>{data.length} · {ru?"На экране последние 1000 строк. Перед отправкой проверь лог на секреты.":"Last 1000 lines shown. Review for secrets before sharing."}</small>
 </Dialog>
}