const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const assess=vm.runInNewContext(fs.readFileSync(require.resolve('../ui/hardware.js'),'utf8')+'\nassess')
const disk={total:953,free:11,drive:'D:\\',ssd:true}
const base={cpu:'Intel(R) Core(TM) i5-14450HX',ram:16,build:26100,
 gpu:[{name:'Intel UHD Graphics',vram:.125},{name:'NVIDIA GeForce RTX 5060 Laptop GPU',vram:7.81}],
 volumes:{Enhanced:disk,Legacy:disk,default:disk}}
test('installed game does not need the installation space twice',()=>{
 const result=assess(base,'Enhanced',true)
 assert.equal(result.tier,2)
 assert.equal(result.disk.drive,'D:\\')
 assert.match(result.rows[1][2],/5060/)
 assert.equal(assess(base,'Enhanced',false).tier,0)
})
test('Legacy and Enhanced have different memory thresholds',()=>{
 for(const [ram,legacy,enhanced] of [[4,1,0],[8,2,1],[16,2,2]]){
  assert.equal(assess({...base,ram},'Legacy',true).tier,legacy)
  assert.equal(assess({...base,ram},'Enhanced',true).tier,enhanced)
 }
})
test('unknown hardware is left ungraded',()=>{
 for(const field of [{gpu:[]},{cpu:'unlisted'},{ram:0},{volumes:{}},{build:null}]){
  assert.equal(assess({...base,...field},'Enhanced',true).tier,null)
 }
})
test('Rockstar reference GPUs and CPUs',()=>{
 const config=(cpu,name,vram)=>({...base,cpu,gpu:[{name,vram}]})
 assert.equal(assess(config('i7-4770','GTX 1630',4),'Enhanced',true).tier,1)
 assert.equal(assess(config('Ryzen 5 3600','RX 6600 XT',8),'Enhanced',true).tier,2)
 assert.equal(assess(config('i5-9600K','RTX 3060',6),'Enhanced',true).tier,1)
 assert.equal(assess(config('Q6600','9800 GT',1),'Legacy',true).tier,1)
 assert.equal(assess(config('i5-3470','GTX 660',2),'Legacy',true).tier,2)
})
test('HDD below Enhanced minimum, Win10 below recommendation',()=>{
 assert.equal(assess({...base,volumes:{Enhanced:{...disk,ssd:false}}},'Enhanced',true).tier,0)
 assert.equal(assess({...base,build:19045},'Enhanced',true).tier,1)
})
