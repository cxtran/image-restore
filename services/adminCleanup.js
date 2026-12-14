const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const axios = require('axios');
const DAY = 86400000;
const uuid = '[a-f0-9-]{36}';
const photoName = new RegExp(`^(?:(?:thumb-)?restored-${uuid}|restoration-stage-${uuid}|${uuid})\\.(png|jpe?g|webp|tiff?)$`, 'i');
const temporaryName = new RegExp(`^(?:incoming-${uuid}\\.bin|\\d+-preview-\\d+\\.jpg)$`, 'i');
const sessionName = new RegExp(`^((?:ai-)?${uuid})\\.(json(?:\\.tmp)?|reference|render|guidance)$`, 'i');
const fail = (status, message) => Object.assign(new Error(message), {status});

function createAdminCleanup(deps = {}) {
  const db = deps.db || require('../db');
  const restoration = deps.restoration || require('../controllers/restorationController');
  const uploads = path.resolve(deps.uploads || process.env.UPLOAD_DIR || './uploads');
  const sessions = path.resolve(deps.sessions || './data/restoration-history/sessions');
  const roots = {photos:uploads, icons:path.join(uploads,'icons'), sessions};
  const now = deps.now || Date.now;
  const plans = new Map(); let running = false;
  const broker = deps.docker || (process.env.DOCKER_MAINTENANCE_URL && process.env.DOCKER_MAINTENANCE_TOKEN ? {
    scan: async () => (await axios.get(`${process.env.DOCKER_MAINTENANCE_URL}/scan`, {timeout:15000,headers:{Authorization:`Bearer ${process.env.DOCKER_MAINTENANCE_TOKEN}`}})).data,
    clean: async token => (await axios.post(`${process.env.DOCKER_MAINTENANCE_URL}/clean`, {token}, {timeout:120000,headers:{Authorization:`Bearer ${process.env.DOCKER_MAINTENANCE_TOKEN}`}})).data
  } : null);
  function parse(value) {
    if (typeof value === 'string' || Buffer.isBuffer(value)) return JSON.parse(String(value));
    return value;
  }
  async function protectedFiles() {
    const [[images],[versions],[shows],runtime] = await Promise.all([
      db.query('SELECT original_path, current_path, icon_path FROM images'),
      db.query('SELECT file_path, operations_json FROM image_versions'),
      db.query('SELECT config_json FROM private_slideshows'),
      restoration.cleanupState()
    ]);
    const names = new Set();
    function protect(value, plain = false) {
      if (typeof value !== 'string') return;
      value=value.replace(/\\/g,'/');
      let name;
      if (value.startsWith('/uploads/')) name = value.slice(9);
      else if (value.startsWith('uploads/')) name = value.slice(8);
      else if (plain) name = value.includes('/icons/') ? `icons/${path.posix.basename(value)}` : path.posix.basename(value);
      else return;
      if (!name || name.split('/').some(part => part === '..' || part === '.')) return;
      names.add(name); if (!name.includes('/')) names.add(`thumb-${name}`);
    }
    function walk(value, key = '') {
      if (typeof value === 'string') protect(value, ['source_photo','sourcePhoto','photo','file_path'].includes(key));
      else if (Array.isArray(value)) value.forEach(item => walk(item,key));
      else if (value && typeof value === 'object') Object.entries(value).forEach(([name,item]) => walk(item,name));
    }
    images.forEach(row => Object.values(row).forEach(value => protect(value,true)));
    versions.forEach(row => { protect(row.file_path,true); if (row.operations_json) walk(parse(row.operations_json)); });
    shows.forEach(row => { if (row.config_json) walk(parse(row.config_json)); });
    runtime.files.forEach(name => protect(name,true));
    return {names,runtime};
  }
  async function files(rootKey) {
    const root = roots[rootKey];
    try {
      const stat = await fs.lstat(root); if (!stat.isDirectory() || stat.isSymbolicLink()) return [];
      const result = [];
      for (const name of await fs.readdir(root)) {
        const item = await fs.lstat(path.join(root,name)).catch(()=>null);
        if (!item?.isFile() || item.isSymbolicLink() || item.mtimeMs >= now()-DAY) continue;
        result.push({rootKey,name,size:item.size,mtime:item.mtimeMs,ino:item.ino,dev:item.dev});
      }
      return result;
    } catch(error) { if (error.code === 'ENOENT') return []; throw error; }
  }
  async function candidates() {
    const {names,runtime} = await protectedFiles();
    const [photos,icons,cache] = await Promise.all([files('photos'),files('icons'),files('sessions')]);
    const entries = photos.filter(file => (photoName.test(file.name) || temporaryName.test(file.name)) && !names.has(file.name))
      .map(file => ({...file,category:temporaryName.test(file.name)?'cache':'photos'}));
    entries.push(...icons.filter(file => /^\d+-icon\.jpg$/.test(file.name) && !names.has(`icons/${file.name}`)).map(file=>({...file,category:'photos'})));
    const grouped = new Map();
    for (const file of cache) {
      const match = sessionName.exec(file.name); if (!match) continue;
      const [,id,extension] = match;
      if (runtime.expiredSessions.includes(id)) {
        if (!grouped.has(id)) grouped.set(id,[]); grouped.get(id).push(file);
      } else if (!runtime.sessions.includes(id) && (extension === 'json.tmp' || extension !== 'json' && !await fs.lstat(path.join(sessions,`${id}.json`)).catch(()=>null))) {
        entries.push({...file,category:'cache'});
      }
    }
    // Only include complete session groups whose files are all old enough.
    for (const [id,group] of grouped) {
      const allNames = (await fs.readdir(sessions)).filter(name => sessionName.exec(name)?.[1] === id);
      if (allNames.length === group.length) entries.push({category:'cache',sessionId:id,files:group,size:group.reduce((n,f)=>n+f.size,0)});
    }
    return entries;
  }
  const key = file => file.sessionId ? `session:${file.sessionId}` : `${file.rootKey}/${file.name}`;
  const same = (a,b) => a && b && a.size===b.size && a.mtime===b.mtime && a.ino===b.ino && a.dev===b.dev;
  async function scan(userId) {
    for (const [token,plan] of plans) if (plan.expires <= now()) plans.delete(token);
    if (plans.size >= 50) throw fail(429,'Too many cleanup scans. Try again shortly.');
    const entries = await candidates(); let docker = {available:false,reason:'Docker cleanup is not configured on this server.'};
    if (broker) {
      try { docker = {available:true,...await broker.scan()}; }
      catch (_) { docker = {available:false,reason:'The Docker maintenance helper is unavailable.'}; }
    }
    const token=crypto.randomUUID(), expires=now()+10*60000;
    plans.set(token,{userId,expires,entries,docker});
    const summary = category => ({count:entries.filter(e=>e.category===category).reduce((n,e)=>n+(e.files?.length||1),0),bytes:entries.filter(e=>e.category===category).reduce((n,e)=>n+e.size,0)});
    return {token,expires,minimumAgeHours:24,photos:summary('photos'),cache:summary('cache'),docker:{available:docker.available,reason:docker.reason,count:docker.images?.length||0},
      examples:entries.slice(0,12).map(e=>({category:e.category,name:e.name||`${e.sessionId} (expired session)`,bytes:e.size}))};
  }
  async function clean(userId,token,categories) {
    if (running) throw fail(409,'Cleanup is already running.');
    const plan=plans.get(token);
    if (!plan || plan.userId!==userId || plan.expires<=now()) throw fail(409,'This scan expired. Scan storage again.');
    if (!Array.isArray(categories) || !categories.length || categories.some(c=>!['photos','cache','docker'].includes(c))) throw fail(422,'Choose cleanup categories.');
    if (categories.includes('docker') && !plan.docker.available) throw fail(422,'Docker cleanup is unavailable.');
    running=true; plans.delete(token);
    const result={deletedFiles:0,reclaimedBytes:0,skipped:0,failed:[],docker:null};
    try {
      const current=new Map((await candidates()).map(e=>[key(e),e]));
      for (const entry of plan.entries.filter(e=>categories.includes(e.category))) {
        const fresh=current.get(key(entry));
        if (!fresh) { result.skipped++; continue; }
        try {
          if (entry.sessionId) {
            if (entry.files.length!==fresh.files.length || !entry.files.every(a=>fresh.files.some(b=>a.name===b.name&&same(a,b)))) { result.skipped++; continue; }
            if (!await restoration.removeExpiredSession(entry.sessionId)) { result.skipped++; continue; }
            result.deletedFiles+=entry.files.length; result.reclaimedBytes+=entry.size;
          } else {
            if (!same(entry,fresh)) { result.skipped++; continue; }
            const root=roots[entry.rootKey], target=path.join(root,entry.name);
            const rootStat=await fs.lstat(root); if (rootStat.isSymbolicLink() || path.dirname(target)!==root) { result.skipped++; continue; }
            const stat=await fs.lstat(target).catch(()=>null);
            if (!stat?.isFile() || stat.isSymbolicLink() || !same(entry,{size:stat.size,mtime:stat.mtimeMs,ino:stat.ino,dev:stat.dev})) { result.skipped++; continue; }
            await fs.unlink(target); result.deletedFiles++; result.reclaimedBytes+=entry.size;
          }
        } catch(error) { result.failed.push({name:entry.name||entry.sessionId,message:error.code||'Could not remove file'}); }
      }
      if (categories.includes('docker')) {
        try { result.docker=await broker.clean(plan.docker.token); }
        catch (_) { result.failed.push({name:'Docker',message:'Docker cleanup failed. Scan again to retry.'}); }
      }
      console.info('Admin cleanup',JSON.stringify({userId,categories,...result}));
      return result;
    } finally { running=false; }
  }
  return {scan,clean};
}
module.exports={createAdminCleanup};
