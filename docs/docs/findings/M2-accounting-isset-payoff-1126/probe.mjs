// probe.mjs <report.json> <outdir> <mongoBase> <pgBase> <mongoCompany> <pgCompany> <routeRegex>
import fs from 'node:fs';
const [,, rep, out, MB, PB, MC, PC, rx] = process.argv;
const report = JSON.parse(fs.readFileSync(rep,'utf8'));
const R = new RegExp(rx);
const norm = (p) => p.replace(/\/\d+(?=\/|$)/g, '/[]');
function rc(body){const d=body&&typeof body==='object'&&'data'in body?body.data:body;if(d==null)return 0;if(Array.isArray(d))return d.length;if(typeof d!=='object')return 1;let a=0,n=0,nz=false;const w=(x)=>{if(x==null)return;if(Array.isArray(x)){a++;n+=x.length;x.forEach(w);return}if(typeof x==='object'){Object.values(x).forEach(w);return}if((typeof x==='number'&&x!==0)||(typeof x==='string'&&x!=='')||x===true)nz=true};w(d);if(n>0)return n;if(a>0)return 0;return nz?1:0}
const nums=new Map();
function walk(n,p,route,side){if(n===null||typeof n!=='object')return;if(Array.isArray(n))return n.forEach((e,i)=>walk(e,`${p}/${i}`,route,side));for(const[k,v]of Object.entries(n)){const c=`${p}/${k}`;if(typeof v==='number'){const key=route+' '+norm(c);const e=nums.get(key)??{m:[],p:[]};e[side].push(v);nums.set(key,e)}walk(v,c,route,side)}}
const perRoute=new Map();let i=0;
for(const r of report.perRequest){if(!R.test(r.route))continue;if(/^manager/.test(r.name))continue;i++;
  const get=async(b,u,c)=>{const res=await fetch(b+u,{headers:{'x-harness-company-id':c}});const t=await res.text();let j=null;try{j=JSON.parse(t)}catch{}return{s:res.status,j,t}};
  const L=await get(MB,r.left,MC),Rr=await get(PB,r.right,PC);
  fs.writeFileSync(`${out}/${String(i).padStart(3,'0')}-mongo.json`,JSON.stringify({route:r.route,name:r.name,url:r.left,status:L.s,body:L.j},null,1));
  fs.writeFileSync(`${out}/${String(i).padStart(3,'0')}-postgres.json`,JSON.stringify({route:r.route,name:r.name,url:r.right,status:Rr.s,body:Rr.j},null,1));
  walk(L.j,'',r.route,'m');walk(Rr.j,'',r.route,'p');
  const e=perRoute.get(r.route)??[];e.push(`${L.s}/${Rr.s} rec ${rc(L.j)}/${rc(Rr.j)} diffs=${r.differences} [${r.name.slice(0,50)}]`);perRoute.set(r.route,e);
}
for(const[k,v]of[...perRoute].sort()){console.log(k);for(const x of v.slice(0,7))console.log('    '+x);if(v.length>7)console.log('    ... '+(v.length-7)+' more')}
console.log('--NUMERIC');
for(const[k,e]of[...nums].sort()){const eq=e.m.length===e.p.length&&e.m.every((x,i)=>x===e.p[i]);const sum=a=>Math.round(a.reduce((s,x)=>s+x,0)*100)/100;console.log(`${eq?'EQ  ':'DIFF'} ${k} n=${e.m.length}/${e.p.length} sum=${sum(e.m)}/${sum(e.p)} nonInt=${e.m.some(x=>!Number.isInteger(x))} sample=${e.m[0]}`)}
