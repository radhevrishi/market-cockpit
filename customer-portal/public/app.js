'use strict';
const byId=id=>document.getElementById(id);
let invite=new URLSearchParams(location.hash.slice(1)).get('invite');
if(location.hash) history.replaceState(null,'','/');
// A replacement invite opened in the same tab may be a fragment-only navigation.
window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#invite=')) location.reload();});
let user=null, busy=false;
function message(text,error=false) {
  byId('message').className=error?'error':'';
  byId('message').textContent=text;
  if(error)byId('message').scrollIntoView({block:'nearest'});
}
function login(handle='') {
  user=null;invite=null;
  document.querySelector('main').className='';
  byId('workspace').hidden=byId('logout').hidden=byId('activate').hidden=true;
  byId('auth').hidden=byId('signin').hidden=false;
  for(const form of document.forms)form.reset();
  byId('newpw').value=byId('confirm').value=byId('pw').value='';
  byId('handle').value=handle;
  byId('symbols').replaceChildren();byId('result').textContent='';
  byId('welcome').textContent='';
  byId('heading').textContent='Customer sign-in';
}
function render(data) {
  if(user!==data.handle || !data.valuation) {
    byId('calculate').reset();byId('result').textContent='';
  }
  user=data.handle;
  byId('auth').hidden=true;
  byId('workspace').hidden=byId('logout').hidden=false;
  byId('heading').textContent='Welcome, '+user;
  byId('watchlist').hidden=!data.watchlist;
  byId('valuation').hidden=!data.valuation;
  document.querySelector('main').className=data.watchlist && data.valuation?'wide':'';
  byId('symbols').replaceChildren();
  for(const symbol of data.symbols||[]) {
    const li=document.createElement('li'), remove=document.createElement('button');
    li.textContent=symbol;
    remove.textContent='Remove';remove.className='outline';remove.setAttribute('aria-label','Remove '+symbol);
    remove.onclick=()=>task(async()=>render(await api('remove',{symbol})));
    li.append(remove);byId('symbols').append(li);
  }
}
async function api(action,fields={}) {
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...fields}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await res.json();
  if(!res.ok){
    if(res.status===401 || res.status===410) login(action==='login'?fields.handle:'');
    if(res.status===403 && user) render(await api('me'));
    throw Object.assign(Error(data.error),{status:res.status});
  }
  return data;
}
async function task(fn) {
  if(busy)return;
  message('');busy=true;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try {await fn();}
  catch(e) {message(e.status?e.message:'Could not connect. Check your connection and try again.',true);}
  finally {busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}
}
function submit(id,fn){byId(id).onsubmit=e=>{e.preventDefault();void task(fn);};}
submit('activate',async()=>{
  if(byId('newpw').value!==byId('confirm').value){message('The passwords do not match.',true);return;}
  const result=await api('activate',{token:invite,password:byId('newpw').value});
  login(result.handle);message('Password created. Sign in with your new password.');
  byId('pw').focus();
});
submit('signin',async()=>{
  const handle=byId('handle').value, password=byId('pw').value;
  byId('pw').value='';
  await api('login',{handle,password});render(await api('me'));
});
byId('logout').onclick=()=>task(async()=>{await api('logout');login();message('Signed out.');});
submit('add',async()=>{
  render(await api('add',{symbol:byId('symbol').value}));
  byId('symbol').value='';
});
byId('calculate').oninput=()=>byId('result').textContent='';
submit('calculate',async()=>{
  byId('result').textContent='';
  const values=()=>Object.fromEntries(['earnings','multiple','marketCap'].map(k=>[k,Number(byId(k).value)]));
  const inputs=values();
  const data=await api('value',inputs);
  if(JSON.stringify(values())!==JSON.stringify(inputs))return;
  const format=n=>n.toLocaleString('en-IN',{maximumFractionDigits:2});
  byId('result').textContent='Implied market cap '+format(data.target)+' · '+(data.upside>0?'+':'')+format(data.upside)+'%';
});
async function check(){
  try{render(await api('me'));}
  catch(e){login();if(e.status!==401)throw e;}
}
async function start(){
  if(!invite)return check();
  const data=await api('invite',{token:invite});
  byId('heading').textContent='Set up your account';
  byId('auth').hidden=byId('activate').hidden=false;
  byId('signin').hidden=true;
  byId('welcome').textContent='Your username is '+data.handle+'. Your tools include '+[data.watchlist?'a private watchlist':'',data.valuation?'a valuation calculator':''].filter(Boolean).join(' and ')+'.';
}
function refresh(){if(user&&!busy&&!document.hidden)void task(check);}
window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
document.addEventListener('visibilitychange',refresh);
setInterval(refresh,60000);
void task(start);
