const nodemailer=require('nodemailer');
const isEmail=value=>typeof value==='string'&&value.length<=254&&!/[\u0000-\u001f\u007f]/.test(value)&&/^[^\s@<>(),;]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value);
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function createSlideshowEmail({env=process.env,createTransport=nodemailer.createTransport}={}){
  let transporter;
  function configuration(){
    const host=String(env.SMTP_HOST||'').trim(),port=Number(env.SMTP_PORT||587),from=String(env.MAIL_FROM||'').trim();
    let base;try{base=new URL(env.PUBLIC_APP_URL);if(!['http:','https:'].includes(base.protocol)||base.username||base.password||(env.NODE_ENV==='production'&&base.protocol!=='https:'))return null;}catch(_){return null;}
    if(!host||!Number.isInteger(port)||port<1||port>65535||!isEmail(from)||(env.SMTP_USER&&!env.SMTP_PASSWORD))return null;
    return {host,port,from,base,secure:env.SMTP_SECURE==='true'||port===465};
  }
  function link(id){const config=configuration();return config?new URL(`/slideshow-player.html?id=${encodeURIComponent(id)}`,config.base).href:null;}
  function transport(config){
    if(!transporter)transporter=createTransport({host:config.host,port:config.port,secure:config.secure,requireTLS:!config.secure,
      ...(env.SMTP_USER?{auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}}:{}),connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000,
      disableFileAccess:true,disableUrlAccess:true,tls:{minVersion:'TLSv1.2'}});
    return transporter;
  }
  return {
    configured:()=>!!configuration(),link,
    async verify(){const config=configuration();if(!config)throw new Error('Configure SMTP_HOST, SMTP_USER/SMTP_PASSWORD, MAIL_FROM and PUBLIC_APP_URL first.');return transport(config).verify();},
    close(){transporter?.close?.();},
    async send({id,name,to,subject,message}){
      const config=configuration();if(!config)throw Object.assign(new Error('Email sending is unavailable'),{code:'MAIL_UNCONFIGURED'});
      const url=link(id),senderName=String(env.MAIL_FROM_NAME||'Photo Studio').replace(/[\r\n]+/g,' ').slice(0,100);
      const text=`${message?message+'\n\n':''}${name}\n${url}\n\nYou can watch this slideshow without signing in.`;
      const html=`<!doctype html><html><body style="font-family:Arial,sans-serif;color:#182c38;line-height:1.6"><h2>${escape(name)}</h2>${message?`<p style="white-space:pre-wrap">${escape(message)}</p>`:''}<p><a href="${escape(url)}" style="display:inline-block;background:#315f72;color:white;padding:12px 20px;border-radius:7px;text-decoration:none">Watch slideshow</a></p><p>You can watch without signing in.</p><p style="font-size:12px">${escape(url)}</p></body></html>`;
      const result=await transport(config).sendMail({from:{name:senderName,address:config.from},to,subject,text,html,disableFileAccess:true,disableUrlAccess:true});
      if(!result.accepted?.length)throw Object.assign(new Error('Recipient was not accepted'),{code:'MAIL_NOT_ACCEPTED'});
      return {messageId:result.messageId};
    }
  };
}
module.exports={createSlideshowEmail,isEmail};
