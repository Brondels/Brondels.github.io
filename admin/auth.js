let mfaEnrollingId=null;
function showAuthGate(mode,message=''){
 owner=false;cloudReady=false;
 $('adminApp').hidden=true;$('authGate').hidden=false;
 $('adminLoginForm').hidden=mode!=='login';
 $('mfaForm').hidden=mode!=='mfa';
 $('deniedInfo').hidden=mode!=='denied';
 $('authDescription').textContent=mode==='mfa'?'Для доступа к коллекции нужен второй фактор.':mode==='denied'?'Доступ запрещён.':'Панель управления доступна только владельцу коллекции.';
 $('authStatus').textContent=message;
}
function unlockAdmin(){
 $('authGate').hidden=true;$('adminApp').hidden=false;
}
$('adminLoginForm').onsubmit=async e=>{
 e.preventDefault();const button=$('authLoginButton');
 if(!cloud)return showAuthGate('login','Не настроено подключение к серверу.');
 button.disabled=true;$('authStatus').textContent='Проверяем учётную запись…';
 try{
  const {error}=await cloud.auth.signInWithPassword({email:$('authEmail').value.trim(),password:$('authPassword').value});
  $('authPassword').value='';
  if(error)throw error;
  await init();
 }catch(err){showAuthGate('login','Не удалось войти. Проверь почту и пароль.');}
 finally{button.disabled=false;}
};
$('mfaForm').onsubmit=async e=>{
 e.preventDefault();const button=$('mfaVerifyButton');button.disabled=true;
 try{
  const {data,error}=await cloud.auth.mfa.listFactors();if(error)throw error;
  const factor=data.totp.find(f=>f.status==='verified');
  if(!factor)throw Error('Не найден подтверждённый второй фактор.');
  const result=await cloud.auth.mfa.challengeAndVerify({factorId:factor.id,code:$('mfaCode').value.trim()});
  if(result.error)throw result.error;
  $('mfaCode').value='';
  await init();
 }catch(err){$('authStatus').textContent='Не удалось подтвердить код. Попробуй ещё раз.';}
 finally{button.disabled=false;}
};
async function leaveGate(){if(cloud)await cloud.auth.signOut({scope:'local'});$('mfaCode').value='';showAuthGate('login');}
$('mfaCancel').onclick=leaveGate;
$('deniedLogout').onclick=leaveGate;
$('mfaSetup').onclick=async()=>{
 if(!owner)return;
 try{
  const factors=await cloud.auth.mfa.listFactors();
  if(factors.error)throw factors.error;
  if(factors.data.totp.some(f=>f.status==='verified'))return alert('2FA уже подключена. Для управления устройствами используй Supabase Auth.');
  const {data,error}=await cloud.auth.mfa.enroll({factorType:'totp',friendlyName:'Brondels Archive'});
  if(error)throw error;
  mfaEnrollingId=data.id;
  const qr=String(data.totp.qr_code||'');
  $('mfaQr').src=qr.startsWith('data:image/')?qr:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr);
  $('mfaSecret').textContent=data.totp.secret;
  $('mfaEnrollCode').value='';$('mfaEnrollStatus').textContent='';
  $('mfaSetupDialog').showModal();
 }catch(err){alert('Не удалось начать подключение 2FA: '+err.message);}
};
$('mfaEnrollForm').onsubmit=async e=>{
 e.preventDefault();if(!mfaEnrollingId)return;
 try{
  const {error}=await cloud.auth.mfa.challengeAndVerify({factorId:mfaEnrollingId,code:$('mfaEnrollCode').value.trim()});
  if(error)throw error;
  mfaEnrollingId=null;$('mfaSecret').textContent='';$('mfaQr').removeAttribute('src');
  $('mfaSetupDialog').close();
  await init();
  alert('2FA включена. При следующем входе понадобится код из приложения.');
 }catch(err){$('mfaEnrollStatus').textContent='Проверь код: '+err.message;}
};
$('mfaEnrollCancel').onclick=async()=>{
 $('mfaSetupDialog').close();
 if(mfaEnrollingId){const id=mfaEnrollingId;mfaEnrollingId=null;await cloud.auth.mfa.unenroll({factorId:id}).catch(()=>{});}
 $('mfaSecret').textContent='';$('mfaQr').removeAttribute('src');
};

$('logout').onclick=async()=>{if(publishing||running)return alert('Дождись завершения операции');if(dirty&&!confirm('Неопубликованные изменения будут удалены с этого устройства. Выйти?'))return;const {error}=await cloud.auth.signOut({scope:'local'});if(error)return alert('Не удалось выйти: '+error.message);clearDraft();for(const k of [inventoryKey,'mtg-toptrade-prices-corrected-v2','mtg-scryfall-usd-v1'])localStorage.removeItem(k);location.reload()};
$('hidevalue').onchange=()=>{hidePrices=$('hidevalue').checked;markDirty()};
let publishing=false;
$('publish').onclick=async()=>{
 if(publishing)return;
 if(!owner||running)return alert('Дождись загрузки цен');
 publishing=true;
 const button=$('publish'),app=$('adminApp');
 const oldInert=app.inert;
 button.disabled=true;app.inert=true;
 try{
  const candidate=snapshot();
  if(!validCollection(candidate))throw Error('Проверь данные коллекции перед публикацией');
  const payload=JSON.stringify(candidate);
  const {error}=await cloud.rpc('publish_collection',{p:JSON.parse(payload),expected:revision});
  if(error)throw error;
  revision++;
  if(JSON.stringify(snapshot())===payload){
   dirty=false;clearDraft();
   $('cloudstatus').textContent='Опубликовано '+new Date().toLocaleTimeString();
  }else{
   markDirty();
  }
 }catch(error){
  alert('Не опубликовано: '+(error?.message||error)+'\nЧерновик остаётся сохранённым на этом устройстве.');
 }finally{
  publishing=false;button.disabled=false;app.inert=oldInert;
 }
};

async function init(){
 try{
  const cfg=window.MTG_CONFIG;
  if(!cfg?.url||!cfg?.key)throw Error('Нет настроек Supabase.');
  cloud=cloud||supabase.createClient(cfg.url,cfg.key,{auth:{storage:sessionStorage,storageKey:'brondels-archive-admin-session',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  const {data:account,error:authError}=await cloud.auth.getUser();
  if(authError&&!account?.user){showAuthGate('login');return;}
  if(!account?.user){showAuthGate('login');return;}
  const {data:factors,error:factorsError}=await cloud.auth.mfa.listFactors();
  if(factorsError)throw factorsError;
  if(factors.totp.some(f=>f.status==='verified')){
   const {data:level,error:levelError}=await cloud.auth.mfa.getAuthenticatorAssuranceLevel();
   if(levelError)throw levelError;
   if(level.currentLevel!=='aal2'){showAuthGate('mfa');return;}
  }
  const ownership=await cloud.rpc('is_collection_owner');
  if(ownership.error)throw ownership.error;
  if(ownership.data!==true){showAuthGate('denied');return;}
  owner=true;draftOwnerId=account.user.id;ui();
  await load();cloudReady=true;unlockAdmin();
  const has2FA=factors.totp.some(f=>f.status==='verified');
  $('mfaSetup').textContent=has2FA?'✓ 2FA подключена':'⚠ Включить 2FA';
  $('mfaSetup').classList.toggle('mfa-needed',!has2FA);
  if(!maybeRecoverDraft())startAdminMetadataLoad();
 }catch(err){showAuthGate('login','Ошибка проверки доступа: '+(err?.message||'Соединение недоступно'));}
}
