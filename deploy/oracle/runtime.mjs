import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, statSync, readFileSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { SyncVault, default as worker } from './worker.mjs';

const properties = new Set(['fetch','reserve','initialize','executeMcp']);
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
function context(db) {
  return {storage: {
    sql: { exec(query, ...params) {
      let rows = [];
      if (/^\s*SELECT\b/i.test(query)) {
        rows = db.prepare(query).all(...params);
      } else if (params.length) {
        db.prepare(query).run(...params);
      } else {
        db.exec(query);
      }
      return {toArray:()=>rows, one:()=>{if(rows.length!==1) throw Error('Expected one row'); return rows[0];}, [Symbol.iterator]:()=>rows[Symbol.iterator]()};
    }},
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const result = fn(); db.exec('COMMIT'); return result; }
      catch(err) { db.exec('ROLLBACK'); throw err; }
    }
  }};
}
export function createRuntime({dataDir, assetsDir, strict=true}) {
  mkdirSync(dataDir,{recursive:true,mode:0o700});
  const root=resolve(assetsDir);
  const env={SYNC_REQUIRE_REVISION:strict?'true':'false'};
  const holders = new Map();
  function fileFor(name) {return resolve(dataDir,createHash('sha256').update(name).digest('hex')+'.sqlite');}
  function get(name,create=false) {
    if (!/^[\w-]{1,100}$/.test(name)) throw Error('Invalid vault identifier');
    if (holders.has(name)) return holders.get(name);
    if (!create && !existsSync(fileFor(name))) return null;
    const db=new DatabaseSync(fileFor(name));
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
    const holder={db, vault:new SyncVault(context(db),env), tail:Promise.resolve(),pending:0};
    holders.set(name,holder); return holder;
  }
  function proxy(name) {
    return Object.fromEntries([...properties].map(method=>[method, async (...args)=>{
      const h=get(name,method==='reserve'||method==='initialize');
      if(!h) {
        if(method==='fetch') return Response.json({error:'vault_not_found'},{status:404});
        throw Error('Vault not found');
      }
      if(h.pending>=32) {
        if(method==='fetch') return Response.json({error:'rate_limited'},{status:429,headers:{'Retry-After':'5'}});
        throw Error('Vault busy');
      }
      h.pending++;
      const result=h.tail.then(()=>h.vault[method](...args));
      h.tail=result.catch(()=>{}).finally(()=>{h.pending--;});
      return result;
    }]));
  }
  env.SYNC_VAULTS={idFromName:name=>name,get:proxy};
  env.ASSETS={async fetch(req){
    if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405});
    let pathname;
    try {pathname=decodeURIComponent(new URL(req.url).pathname);} catch{return new Response(null,{status:400});}
    const candidate=resolve(root,'.'+pathname);
    if(candidate!==root&&!candidate.startsWith(root+sep))return new Response(null,{status:404});
    const file=existsSync(candidate)&&statSync(candidate).isFile()?candidate:resolve(root,'index.html');
    const type=mime[extname(file)]??'application/octet-stream';
    return new Response(req.method==='HEAD'?null:readFileSync(file),{headers:{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':file===resolve(root,'index.html')?'no-cache':'public, max-age=300'}});
  }};
  return {
    dispatchFetch(url,init){return worker.fetch(new Request(url,init),env);},
    async dispose(){await Promise.all([...holders.values()].map(h=>h.tail));for(const h of holders.values())h.db.close();holders.clear();}
  };
}
