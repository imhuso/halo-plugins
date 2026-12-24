const {test}=require('node:test');
const assert=require('node:assert/strict');
const {WakeLeases}=require('../leases.cjs');
test('多个调用方租约隔离、续期和精确到期', () => {
  let now=0; const leases=new WakeLeases(() => now);
  const update=(owner,enabled=true) => leases.update({__callerPlugin:owner,token:'same',enabled,ttlSeconds:45});
  update('A');update('B');update('A',false);assert.equal(leases.active(),true);
  now=44000;update('B');now=45000;assert.equal(leases.active(),true);
  now=89000;assert.equal(leases.active(),false);
  assert.throws(() => leases.update({token:'same',enabled:true,ttlSeconds:45}));
});
