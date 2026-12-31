/*
 * Optional single-process scheduler. Node 22+, no npm dependencies.
 * Start behind a TLS reverse proxy. See REMINDERS.md for pairing.
 * Push requests have a zero-byte body. No task text or browser encryption
 * keys need to be sent to, retained by or processed by this server.
 */
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');

const routes = new Map([
  ['fcm.googleapis.com', /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:.=-]+$/],
  ['updates.push.services.mozilla.com', /^\/wpush\/v[12]\/[A-Za-z0-9_:.=-]+$/],
  ['web.push.apple.com', /^\/[A-Za-z0-9_:.=-]+$/]
]);
function validEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 4096) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && u.href === endpoint && !u.port &&
      !u.username && !u.password && !u.search && !u.hash &&
      !!routes.get(u.hostname)?.test(u.pathname);
  } catch {return false;}
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function setup() {
  const keys = crypto.generateKeyPairSync('ec', {namedCurve:'prime256v1'});
  const pub = keys.publicKey.export({format:'jwk'});
  const key = Buffer.concat([Buffer.of(4),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]);
  return {key:key.toString('base64url'), signingKey:keys.privateKey.export({type:'pkcs8', format:'pem'}), devices:{}};
}
function addDevice(state) {
  const token = crypto.randomBytes(32).toString('base64url');
  state.devices[hash(token)] = {endpoint:'', times:[]};
  return token;
}
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
function headersFor(state, endpoint, contact, now) {
  const payload = {aud:new URL(endpoint).origin, exp:Math.floor(now/1000)+3600, sub:contact};
  const text = encode({typ:'JWT',alg:'ES256'}) + '.' + encode(payload);
  const signature = crypto.sign('sha256',Buffer.from(text),{key:state.signingKey,dsaEncoding:'ieee-p1363'});
  return {
    Authorization:'vapid t='+text+'.'+signature.toString('base64url')+', k='+state.key,
    TTL:'900', Urgency:'normal', 'Content-Length':'0'
  };
}
function validate(body, now) {
  if (!body || !validEndpoint(body.endpoint) || !Array.isArray(body.times) ||
      body.times.length>4096 || Object.keys(body).some(k=>!['endpoint','times'].includes(k))) return null;
  if (body.times.some(t=>!Number.isSafeInteger(t) || t < 0 || t % 60000 !== 0 || t>8640000000000000)) return null;
  // Accept recent events to allow for a request crossing the minute boundary.
  return {endpoint:body.endpoint,times:[...new Set(body.times.filter(t=>t>=now-60000))].sort((a,b)=>a-b)};
}
function createService({state, origin, contact, save, send=fetch, clock=Date.now}) {
  if (!/^https:\/\//.test(origin) || new URL(origin).origin!==origin) throw Error('Set APP_ORIGIN to an HTTPS origin without a trailing slash');
  if (!/^mailto:[^\s@]+@[^\s@]+$/.test(contact)) throw Error('Set VAPID_CONTACT to a mailto address');
  const pending = new Set(), retry = new Map();
  function replace(id, device) {
    const old = state.devices[id];
    state.devices[id] = device;
    try { save(state); } catch (e) {state.devices[id]=old; throw e;}
  }
  async function deliver(id,device) {
    const now = clock();
    if (pending.has(id) || (retry.get(id)||0)>now || !device.times.length || device.times[0]>now) return;
    if (!validEndpoint(device.endpoint)) return;
    pending.add(id);
    try {
      const future = device.times.filter(t=>t>now);
      let result = {status:204};
      if (device.times.some(t=>t<=now && now-t<900000)) {
        result = await send(device.endpoint, {
          method:'POST', headers:headersFor(state,device.endpoint,contact,now),
          body:Buffer.alloc(0), signal:AbortSignal.timeout(10000), redirect:'error'
        });
        if (result.body) await result.body.cancel().catch(()=>{});
      }
      // A newer edit or cancellation takes priority over an in-flight delivery.
      if (state.devices[id] !== device) return;
      if ([404,410].includes(result.status)) replace(id,{endpoint:'',times:[]});
      else if (result.status>=200 && result.status<300) replace(id,{endpoint:device.endpoint,times:future});
      else throw Error();
      retry.delete(id);
    } catch {
      retry.set(id,now+60000);
      console.warn('Push delivery deferred. Check scheduler storage and VAPID configuration.');
    } finally {pending.delete(id);}
  }
  const tick = () => Promise.all(Object.entries(state.devices).map(([id,d])=>deliver(id,d)));
  async function handle(req,res) {
    function reply(code,data={}) {
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    }
    if (req.url!=='/reminders/v1') return reply(404);
    if (req.headers.origin!==origin) return reply(403);
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    if (req.method==='OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods','GET, PUT, DELETE, OPTIONS');
      return reply(204);
    }
    const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '');
    if (!token || !state.devices[hash(token[1])]) return reply(401);
    const id = hash(token[1]);
    if (req.method==='GET') return reply(200,{key:state.key});
    if (req.method==='DELETE') {
      replace(id,{endpoint:'',times:[]});
      retry.delete(id);
      return reply(200);
    }
    if (req.method!=='PUT') return reply(405);
    if ((req.headers['content-type']||'').split(';')[0]!=='application/json') return reply(415);
    const chunks = [];
    let length=0;
    for await (const chunk of req) {
      length+=chunk.byteLength;
      if(length>96*1024) return reply(413);
      chunks.push(chunk);
    }
    let body;
    try {body=JSON.parse(Buffer.concat(chunks).toString());} catch {return reply(400);}
    const next=validate(body,clock());
    if (!next) return reply(400);
    // Each pairing code has its own slot. Reuse requires disconnecting first.
    if (state.devices[id].endpoint && state.devices[id].endpoint!==next.endpoint) return reply(409);
    if (Object.entries(state.devices).some(([k,d])=>k!==id && d.endpoint===next.endpoint)) return reply(409);
    replace(id,next);
    retry.delete(id);
    return reply(200,{count:next.times.length});
  }
  const server = http.createServer({requestTimeout:15000,headersTimeout:10000},(req,res)=>{
    handle(req,res).catch(()=>{if(!res.headersSent) res.writeHead(500);res.end();});
  });
  return {server,tick};
}

function main() {
  const [command,file] = process.argv.slice(2);
  if (!file || !['init','serve','add-device','revoke'].includes(command)) {
    throw Error('Usage: node reminder-server.cjs init|serve|add-device|revoke /private/path/devices.json');
  }
  const target = path.resolve(file);
  const dir = fs.realpathSync(path.dirname(target));
  if (dir===__dirname || dir.startsWith(__dirname+path.sep)) throw Error('Use a path outside the public app directory');
  process.umask(0o077);
  function save(state) {
    const tmp = target + '.' + crypto.randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(state),{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(tmp,target);
  }
  if(command==='init') {
    const state = setup(), token = addDevice(state);
    fs.writeFileSync(target,JSON.stringify(state),{flag:'wx',mode:0o600,flush:true});
    console.log('Device code (store privately): '+token);
    return;
  }
  const stat=fs.lstatSync(target);
  if(!stat.isFile() || (stat.mode & 0o077)) throw Error('Expected private state file with mode 0600');
  const state = JSON.parse(fs.readFileSync(target,'utf8'));
  if(command==='add-device') {
    const token=addDevice(state); save(state);
    console.log('Device code (store privately): '+token);return;
  }
  if(command==='revoke') {
    const key=hash(fs.readFileSync(0,'utf8').trim());
    if(!state.devices[key]) throw Error('Unknown device');
    delete state.devices[key]; save(state);return;
  }
  const {server,tick} = createService({state,save,origin:process.env.APP_ORIGIN,contact:process.env.VAPID_CONTACT});
  server.listen(Number(process.env.PORT||8787),'127.0.0.1',()=>{tick();setInterval(tick,15000);});
}
if(require.main===module) main();
module.exports={setup,addDevice,createService,validate,validEndpoint,hash};
