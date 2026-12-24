// The existing users.email column also stores ordinary login names.
function accountName(body){
  const value=body?.username??body?.email;
  return typeof value==='string'?value.trim().toLowerCase():'';
}
function validAccountName(value){return !!value&&value.length<=255&&!/[\u0000-\u001f\u007f]/.test(value);}
module.exports={accountName,validAccountName};
