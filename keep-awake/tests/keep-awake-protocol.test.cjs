const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {backend}=require('./rpc-harness.cjs');

test('真实防休眠后端：自动租约、手动开关互不释放，系统调用失败不谎报成功',async()=>{
 let enabled=false,fail=false;
 const child=backend(path.resolve(__dirname,'../../keep-awake/main.js'),async ({method,params})=>{
  if(method==='halo.power.set'){if(fail)throw Error('模拟系统断言失败');enabled=params.enabled;return {enabled};}
  if(method==='halo.power.info')return {enabled};
  return {ok:true};
 });
 const lease=(owner,active)=>child.request('lease',{__callerPlugin:owner,token:'same',enabled:active,ttlSeconds:45});
 try{
  child.notify('configure',{});
  assert.equal((await child.request('state')).enabled,false);
  await lease('A',true);await lease('B',true);
  await child.request('toggle',{enabled:false});assert.equal((await child.request('state')).enabled,true);
  await lease('A',false);assert.equal((await child.request('state')).enabled,true);
  await lease('B',false);assert.equal((await child.request('state')).enabled,false);
  await child.request('toggle',{enabled:true});await lease('A',true);await lease('A',false);
  const manual=await child.request('state');assert.equal(manual.manual,true);assert.equal(manual.automatic,false);assert.equal(manual.enabled,true);
  fail=true;const rejected=await child.request('toggle',{enabled:false});assert.equal(rejected.toast.style,'error');
  assert.equal((await child.request('state')).manual,true);assert.equal(enabled,true);
  fail=false;await child.request('toggle',{enabled:false});assert.equal((await child.request('state')).enabled,false);
 }finally{child.close();}
});
