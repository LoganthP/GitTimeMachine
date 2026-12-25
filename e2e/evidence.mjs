import fs from "node:fs";
const read = name => fs.readFileSync(name,"utf8");
const suite = JSON.parse(read("test-results/results.json"));
const events=read("work/actions.jsonl").trim().split("\n").map(JSON.parse).filter(x=>x.at);
const specs=suite.suites.flatMap(s=>s.specs.map(test=>({...test,file:s.file})));
let lines=["# Browser workflow evidence","","Each row links to a test with the expected UI outcome and assertions. The event log records labels and HTTP responses in observation order. A response can arrive after another click. Background requests are included. PASS denotes the workflow outcome only. Unasserted interactions remain UNVERIFIED.","","| Scenario and assertions | Result | Observed clicks | Responses | Error responses |","|---|---|---:|---:|---|"];
let clicks=[];
for(const spec of specs){
 const evidence=events.filter(e=>e.test===spec.title);
 const errors=evidence.filter(e=>e.status>=400).map(e=>e.method+" "+e.path+" "+e.status);
 const status=spec.tests[0].results.at(-1).status==="passed"?"PASS":spec.ok?"UNVERIFIED":"FAIL";
 const source="../e2e/"+spec.file+"#L"+spec.line;
 lines.push(`| [${spec.title}](${source}) | ${status} | ${evidence.length?evidence.filter(e=>e.click).length:"—"} | ${evidence.length?evidence.filter(e=>e.method).length:"—"} | ${[...new Set(errors)].join(", ")} |`);
 let active;
 for(const e of evidence){
   if("click" in e){
     active={module:e.view,button:e.click,scenario:spec.title,assertions:source,workflow:status,followingResponses:[]};
     clicks.push(active);
   }else if(active)active.followingResponses.push([e.method,e.path,e.status]);
 }
}
fs.writeFileSync("../docs/actions.jsonl",events.map(e=>JSON.stringify(e)).join("\n")+"\n");
fs.writeFileSync("../docs/CLICK_EVIDENCE.json",JSON.stringify(clicks,null,2));
fs.writeFileSync("../docs/WORKFLOW_EVIDENCE.md",lines.join("\n")+"\n");
console.log(suite.stats,clicks.length,events.length);
