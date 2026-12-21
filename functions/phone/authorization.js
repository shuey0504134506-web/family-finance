'use strict';
const {fail}=require('./core');

async function requirePhoneIdentity(auth,uid){
  const user=await auth.getUser(uid);
  if(user.disabled || user.uid!==uid)fail();
}

function checkBusinessSession(link,session){
  if((session.businesses?.length || session.business || session.draft?.businessId) &&
     link.businessAccess!==true)fail();
}

module.exports={requirePhoneIdentity,checkBusinessSession};
