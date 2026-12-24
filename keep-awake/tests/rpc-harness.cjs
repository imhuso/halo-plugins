const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
function backend(file, host) {
  const child=spawn(process.execPath,[file],{env:{...process.env,NODE_PATH:path.resolve(__dirname,'../../.halo/app/sdk/node')},stdio:['pipe','pipe','pipe']});
  const pending=new Map();let next=0,stderr='';
  const send=message=>child.stdin.write(JSON.stringify(message)+'\n');
  child.stderr.on('data',data=>{stderr+=data;});
  child.on('exit',code=>{for(const request of pending.values()){clearTimeout(request.timer);request.reject(Error(`后端退出 ${code}: ${stderr}`));}pending.clear();});
  readline.createInterface({input:child.stdout}).on('line',async line=>{
    const message=JSON.parse(line);
    if(message.method){
      try{const result=await host(message);if(message.id!=null)send({jsonrpc:'2.0',id:message.id,result});}
      catch(error){if(message.id!=null)send({jsonrpc:'2.0',id:message.id,error:{code:-32000,message:error.message}});}
    }else{
      const request=pending.get(message.id);if(!request)return;
      pending.delete(message.id);clearTimeout(request.timer);
      message.error?request.reject(Error(message.error.message)):request.resolve(message.result);
    }
  });
  return {
    notify(method,params){send({jsonrpc:'2.0',method,params});},
    request(method,params={}){return new Promise((resolve,reject)=>{
      const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('请求超时：'+method));},5000);
      pending.set(id,{resolve,reject,timer});send({jsonrpc:'2.0',id,method,params});
    });},
    close(){for(const request of pending.values())clearTimeout(request.timer);child.kill();}
  };
}
module.exports={backend};
