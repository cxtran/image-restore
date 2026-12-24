require('dotenv').config();
const mailer=require('../services/slideshowEmail').createSlideshowEmail();
(async()=>{
  try{await mailer.verify();console.log('SMTP connection, TLS and authentication verified. No email was sent.');}
  catch(error){console.error(error.code?`Email verification failed (${error.code}). Check the SMTP configuration.`:error.message);process.exitCode=1;}
  finally{mailer.close();}
})();
