const { createAdminCleanup } = require('../services/adminCleanup');
function createAdminCleanupController(deps={}) {
  const service=deps.service||createAdminCleanup(deps);
  const handle=fn=>async(req,res)=>{try {res.set('Cache-Control','private, no-store');return res.json(await fn(req));}catch(error){console.error('Admin cleanup failed:',error.message);return res.status(error.status||500).json({message:error.status?error.message:'Storage scan or cleanup failed. No further files were removed.'});}};
  return {
    scan:handle(req=>service.scan(req.user.id)),
    clean:handle(req=>{
      const origin=req.get?.('origin');
      if (origin && new URL(origin).host!==req.get('host')) throw Object.assign(new Error('Cleanup must be started from this site.'),{status:403});
      if (req.body?.confirm!==true) throw Object.assign(new Error('Confirm the scanned cleanup first.'),{status:422});
      return service.clean(req.user.id,req.body.token,req.body.categories);
    })
  };
}
module.exports={createAdminCleanupController};
