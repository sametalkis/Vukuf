import {createServer} from 'node:http';
import {createRuntime} from './runtime.mjs';
const port=Number(process.env.PORT||8080);
const publicOrigin=process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN) : null;
if(publicOrigin && (publicOrigin.protocol!=='https:' || publicOrigin.pathname!=='/' || publicOrigin.username || publicOrigin.password || publicOrigin.search || publicOrigin.hash)) throw Error('Invalid public origin');
let active=0;
const runtime=createRuntime({dataDir:process.env.DATA_DIR||'/data',assetsDir:process.env.ASSETS_DIR||'/app/dist'});
const server=createServer(async(req,res)=>{
  if(active>=64){res.writeHead(503,{'Retry-After':'5'});res.end();return;}
  active++;
  try {
    if(publicOrigin && req.headers.host!==publicOrigin.host){res.writeHead(421);res.end();return;}
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const headers=new Headers();
    for(const [key,value] of Object.entries(req.headers))if(value!==undefined&&key!=='cf-connecting-ip'&&key!=='transfer-encoding')headers.set(key,Array.isArray(value)?value.join(', '):value);
    const host=req.headers.host||'localhost';
    // This staging endpoint is not public. Do not accept forwarded identity headers.
    const url=new URL(req.url||'/', publicOrigin?.origin || 'http://'+host);
    if(publicOrigin && url.origin!==publicOrigin.origin){res.writeHead(421);res.end();return;}
    if(publicOrigin && url.pathname==='/api/sync/create'){res.writeHead(403,{'Content-Type':'application/json'});res.end('{"error":"creation_disabled"}');return;}
    if(publicOrigin && url.pathname==='/api/sync/capabilities'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({protocolVersion:1,schemaVersion:1,maxPacketBytes:524288,creationEnabled:false,serverTime:Date.now()}));return;}
    if(publicOrigin && typeof req.headers['cf-connecting-ip']==='string') headers.set('CF-Connecting-IP',req.headers['cf-connecting-ip']);
    const init={method:req.method,headers};
    if(!['GET','HEAD'].includes(req.method))init.body=Buffer.concat(chunks);
    const response=await runtime.dispatchFetch(url,init);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }catch{if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end('{"error":"server_error"}');} finally {active--;}
});
server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.maxConnections=128;
server.listen(port,'0.0.0.0',()=>console.log('Vukuf isolated staging ready'));
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(async()=>{await runtime.dispose();process.exit(0);}));
