'use strict';

const {HttpsError}=require('firebase-functions/v2/https');

const ACCOUNT_ID=/^[a-f0-9]{32}$/i;
const ACCOUNTS_URL='https://api.cloudflare.com/client/v4/accounts';
const DISCOVERY_LIMIT=50;

async function resolveCloudflareAccount(token,selected){
  const invalid=(reason,accounts=[])=>new HttpsError('invalid-argument',
    'לא ניתן לחבר את Cloudflare. בדקו את המפתח ואת החשבון שנבחר.',{reason,accounts});

  if(selected!==undefined&&(typeof selected!=='string'||!ACCOUNT_ID.test(selected)))throw invalid('id');
  const signal=AbortSignal.timeout(8000);
  async function read(path,reason){
    try{
      const response=await fetch(ACCOUNTS_URL+path,{
        headers:{Authorization:'Bearer '+token},
        redirect:'error',
        signal,
      });
      if(response.status===401||response.status===403)throw invalid(reason);
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!data?.success||!Array.isArray(data.result))throw Error();
      return data;
    }catch(error){
      if(error instanceof HttpsError)throw error;
      throw new HttpsError('unavailable','לא ניתן לבדוק את Cloudflare כרגע. נסו שוב בעוד רגע.');
    }
  }

  let accountId=selected;
  if(!accountId){
    const data=await read('?per_page='+DISCOVERY_LIMIT,'discovery');
    const accounts=data.result.slice(0,DISCOVERY_LIMIT)
      .filter(item=>typeof item?.id==='string'&&ACCOUNT_ID.test(item.id))
      .map(({id,name})=>({id,name:typeof name==='string'?name.slice(0,80):''}));
    if(!accounts.length)throw invalid('discovery');
    const total=data.result_info?.total_count;
    // Do not silently select a sole displayed result when discovery is incomplete.
    if(data.result.length!==1||(Number.isSafeInteger(total)&&total>1))throw invalid('choose',accounts);
    accountId=accounts[0].id;
  }

  // Validate metadata access only: no inference, account data writes or financial payload.
  await read('/'+accountId+'/ai/models/search?per_page=1','workers');
  return accountId;
}

module.exports={resolveCloudflareAccount};
