const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
function createRemotePromptClient(env = process.env) {
  if (env.PROMPT_AI_TRANSPORT !== 'ssh') return require('axios').create({baseURL:env.OLLAMA_URL || 'http://10.0.0.20:11434',timeout:90000,maxContentLength:1024 * 1024});
  return {
    post(url, body) {
      return new Promise((resolve, reject) => {
        const { Client } = require('ssh2');
        const connection = new Client(); let request, agent, finished = false;
        function finish(error, data) {
          if (finished) return; finished = true; clearTimeout(timer); request?.destroy(); agent?.destroy(); connection.end();
          if (error) reject(error); else resolve({data});
        }
        const timer = setTimeout(() => finish(new Error('Remote prompt generation timed out.')),90000);
        connection.on('error',error => finish(error));
        connection.on('close',() => { if (!finished) finish(new Error('The AI machine closed its SSH connection.')); });
        connection.on('ready',() => {
          connection.forwardOut('127.0.0.1',0,'127.0.0.1',11434,(error,stream) => {
            if (error) return finish(error);
            const bytes = Buffer.from(JSON.stringify(body));
            agent = new http.Agent(); agent.createConnection = () => stream;
            request = http.request({host:'127.0.0.1',port:11434,path:url,method:'POST',agent,headers:{'Content-Type':'application/json','Content-Length':bytes.length}},response => {
              const chunks = []; let length = 0;
              response.on('data',chunk => { length += chunk.length; if (length > 1024 * 1024) finish(new Error('Remote response too large.')); else chunks.push(chunk); });
              response.on('end',() => {
                try {
                  if (response.statusCode !== 200) return finish(new Error(`Remote text model HTTP ${response.statusCode}: ${JSON.parse(Buffer.concat(chunks).toString('utf8')).error || 'unavailable'}`));
                  finish(null,JSON.parse(Buffer.concat(chunks).toString('utf8')));
                } catch (error) { finish(error); }
              });
              response.on('error',error => finish(error));
              response.on('aborted',() => finish(new Error('The AI machine interrupted its response.')));
            });
            request.on('error',error => finish(error)); request.end(bytes);
          });
        });
        try {
          if (!env.PROMPT_SSH_HOST_KEY) throw new Error('Configure the remote SSH host fingerprint.');
          connection.connect({host:env.PROMPT_SSH_HOST || '10.0.0.20',port:Number(env.PROMPT_SSH_PORT || 22),username:env.PROMPT_SSH_USER,
            ...(env.PROMPT_SSH_KEY_FILE ? {privateKey:fs.readFileSync(env.PROMPT_SSH_KEY_FILE)} : {password:env.PROMPT_SSH_PASSWORD}),
            readyTimeout:10000,
            hostVerifier:key => 'SHA256:' + crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/,'') === env.PROMPT_SSH_HOST_KEY
          });
        } catch (error) { finish(error); }
      });
    }
  };
}
module.exports = { createRemotePromptClient };
