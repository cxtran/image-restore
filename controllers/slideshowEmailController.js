const crypto=require('node:crypto');
const {createSlideshowEmail,isEmail}=require('../services/slideshowEmail');
exports.createSlideshowEmailController=({db=require('../db'),mailer=createSlideshowEmail(),now=()=>Date.now()}={})=>{
  const requests=new Map(),attempts=new Map();let globalAttempts=[];
  async function owned(req){
    const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)throw Object.assign(new Error('Invalid slideshow'),{status:400});
    const [[row]]=await db.query('SELECT id, name FROM private_slideshows WHERE id = ? AND user_id = ? LIMIT 1',[id,req.user.id]);
    if(!row)throw Object.assign(new Error('Slideshow not found'),{status:404});return row;
  }
  function fail(res,error){return res.status(error.status||500).json({message:error.status?error.message:'Email sending is unavailable. Please try again later.'});}
  return {
    async status(req,res){try{const row=await owned(req);return res.json({configured:mailer.configured(),url:mailer.link(row.id),subject:`${String(row.name||'Slideshow').replace(/[\r\n]+/g,' ')} — shared with you`});}catch(error){return fail(res,error);}},
    async send(req,res){
      try{
        const row=await owned(req),body=req.body||{};
        const to=typeof body.to==='string'?body.to.trim():'',subject=typeof body.subject==='string'?body.subject.trim():'',message=typeof body.message==='string'?body.message.trim():'',key=body.request_id;
        if(!isEmail(to)||!subject||subject.length>200||/[\u0000-\u001f\u007f]/.test(subject)||message.length>2000||(body.message!=null&&typeof body.message!=='string')||typeof key!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(key))return res.status(400).json({message:'Enter one valid email address, a subject, and a message of up to 2,000 characters.'});
        if(!mailer.configured())return res.status(503).json({message:'Email sending is not available yet. Your draft has been kept.'});
        const time=now(),hourAgo=time-3600000;
        for(const [id,entry] of requests)if(entry.expires<=time)requests.delete(id);
        for(const [id,times] of attempts){const recent=times.filter(value=>value>hourAgo);if(recent.length)attempts.set(id,recent);else attempts.delete(id);}
        const requestKey=`${req.user.id}:${key}`,fingerprint=crypto.createHash('sha256').update(JSON.stringify({id:row.id,to,subject,message})).digest('hex');
        let entry=requests.get(requestKey);
        if(entry&&entry.fingerprint!==fingerprint)return res.status(409).json({message:'This draft changed. Close and reopen it before sending again.'});
        if(!entry){
          const userAttempts=attempts.get(req.user.id)||[];globalAttempts=globalAttempts.filter(value=>value>hourAgo);
          if(userAttempts.length>=20||globalAttempts.length>=100){res.set('Retry-After','3600');return res.status(429).json({message:'The hourly email limit has been reached. Please try again later.'});}
          attempts.set(req.user.id,[...userAttempts,time]);globalAttempts.push(time);
          entry={fingerprint,expires:time+600000,promise:mailer.send({id:row.id,name:String(row.name||'Slideshow'),to,subject,message})};requests.set(requestKey,entry);
        }
        try{const sent=await entry.promise;return res.json({message:'Email submitted for delivery.',message_id:sent.messageId});}
        catch(error){return res.status(502).json({message:'Email delivery could not be confirmed. Your draft has been kept. Try again later.'});}
      }catch(error){return fail(res,error);}
    }
  };
};
