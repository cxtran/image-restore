const test=require('node:test'),assert=require('node:assert/strict');
const db=require('../db'),auth=require('../controllers/authController'),admin=require('../controllers/adminController');
test('ordinary usernames register and authenticate alongside legacy email accounts',async()=>{
  const original=db.query,users=new Map();let id=1;
  const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;},cookie(){this.cookieSet=true;}});
  try{
    db.query=async(sql,args)=>{
      if(sql.startsWith('SELECT'))return [[...(users.has(args[0])?[users.get(args[0])]:[])]];
      if(sql.startsWith('INSERT INTO users ')){const user={id:id++,email:args[0],password_hash:args[1],role:args[2]};users.set(user.email,user);return [{insertId:user.id}];}
      return [{affectedRows:1}];
    };
    for(const identifier of [{username:'  Alex  '},{email:'Existing@Example.com'}]){
      const registered=response();await auth.register({body:{...identifier,password:'test-password-123'}},registered);assert.equal(registered.code,201);
      const login=response();await auth.login({body:{...identifier,password:'test-password-123'}},login);assert.equal(login.code,200);assert.equal(login.cookieSet,true);assert.equal(login.body.user.email,(identifier.username||identifier.email).trim().toLowerCase());
    }
    const duplicate=response();await auth.register({body:{username:'ALEX',password:'test-password-123'}},duplicate);assert.equal(duplicate.code,409);
    const created=response();await admin.createUser({body:{username:'Studio Operator',password:'test-password-123',role:'user'}},created);assert.equal(created.code,201);assert.equal(created.body.email,'studio operator');
    for(const username of ['', ' '.repeat(3), 'x'.repeat(256),{name:'bad'},'bad\nname']){const res=response();await auth.register({body:{username,password:'test-password-123'}},res);assert.equal(res.code,400);}
    const wrong=response();await auth.login({body:{username:'alex',password:'wrong-password'}},wrong);assert.equal(wrong.code,401);assert.equal(wrong.cookieSet,undefined);
  }finally{db.query=original;}
});
