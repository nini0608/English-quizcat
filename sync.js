// The teacher owns the game. Firebase only carries requests and filtered views.
let connection,hostRoom,guest
function connect(){
 if(!connection)connection=(async()=>{
  if(!firebase.apps.length)firebase.initializeApp(window.FIREBASE_CONFIG)
  const login=firebase.auth()
  await login.setPersistence(firebase.auth.Auth.Persistence.SESSION)
  await new Promise(resolve=>{const off=login.onAuthStateChanged(()=>{off();resolve()})})
  const uid=(login.currentUser|| (await login.signInAnonymously()).user).uid
  return {uid,db:firebase.database()}
 })().catch(e=>{connection=null;throw e})
 return connection
}
async function host(ref,uid,id){
 const r=rooms.get(id)
 const keys=new Map(r.clients||[])
 const seen=new Map(r.seen||[])
 const cache=new Map()
 const lobby=()=>JSON.stringify({names:r.groups.map(g=>g.title),closed:r.i>=0})
 const inbox=ref.child('inbox')
 let stopped=false
 function save(){
  sessionStorage.hostGame=JSON.stringify({...r,people:[...r.people],clients:[...keys],seen:[...seen],firstIndex:r.groups.indexOf(r.first)})
 }
 function update(path,value,changes){
  if(cache.get(path)!==value){changes[path]=value;cache.set(path,value)}
 }
 function publish(changes={}){
  if(stopped)return
  update('lobby',lobby(),changes)
  for(const [student,key] of keys){
   const view=game({id,key,act:'view'})
   delete view.key
   update('outbox/'+student,JSON.stringify({ack:seen.get(student),...view}),changes)
  }
  if(Object.keys(changes).length){
   save()
   ref.update(changes).catch(e=>{cache.clear();msg.textContent=e.message})
  }
 }
 function receive(snap){
  if(stopped)return
  const student=snap.key
  let request
  try{request=JSON.parse(snap.val())}catch{return}
  if(!request||typeof request.nonce!=='string'||seen.get(student)===request.nonce)return
  const {act,name,team,i,ans,nonce}=request
  if(!['join','leave','answer','half','boost','steal','pass','shield','state'].includes(act))return
  seen.set(student,nonce)
  const key=keys.get(student)
  const view=game({id,key,act:act==='join'&&key?'state':act,name,team,i,ans})
  if(view.error||act==='leave'){
   keys.delete(student)
   cache.delete('outbox/'+student)
   publish({['outbox/'+student]:JSON.stringify({ack:nonce,error:view.error||'已離開'})})
  }else{
   keys.set(student,view.key)
   publish()
  }
 }
 await ref.update({owner:uid,lobby:lobby()})
 const connected=ref.root.child('.info/connected')
 async function register(snap){
  if(!snap.val()||stopped)return
  await ref.update({owner:uid,lobby:lobby()})
  if(stopped)return
  await ref.onDisconnect().remove()
  cache.clear()
  publish()
 }
 connected.on('value',register)
 inbox.on('child_added',receive)
 inbox.on('child_changed',receive)
 save()
 return {publish,async close(){
  stopped=true
  connected.off('value',register)
  inbox.off()
  await ref.remove()
  sessionStorage.removeItem('hostGame')
 }}
}
async function remote(input){
 const {uid,db}=await connect()
 const {act}=input
 if(act==='create'){
  const result=game(input)
  if(result.error)return result
  hostRoom=await host(db.ref('quizcat/'+result.id),uid,result.id)
  return result
 }
 const id=input.id
 if(!/^\d{6}$/.test(id))return {error:'請輸入六位數房號'}
 const ref=db.ref('quizcat/'+id)
 if(input.host){
  if(!hostRoom){
   if(!sessionStorage.hostGame)return {error:'請重新建立教室'}
   const r=JSON.parse(sessionStorage.hostGame)
   r.people=new Map(r.people)
   r.first=r.groups[r.firstIndex]
   rooms.set(id,r)
   hostRoom=await host(ref,uid,id)
  }
  if(act==='leave')return hostRoom.close()
  const result=game(input)
  hostRoom.publish()
  return result
 }
 if(act==='groups'){
  const data=JSON.parse((await ref.child('lobby').get()).val())
  return !data?{error:'找不到教室，請確認房號'}:data.closed?{error:'挑戰已開始'}:data
 }
 if(!guest||guest.id!==id){
  if(guest)guest.out.off()
  const client=guest={id,out:ref.child('outbox/'+uid),sent:0}
  client.out.on('value',snap=>{
   client.value=JSON.parse(snap.val())
   if(client.value?.ack===client.nonce)client.resolve?.()
  })
 }
 const g=guest
 if(act==='state'&&!g.value){
  const lobby=await ref.child('lobby').get()
  if(!lobby.exists()){
   await new Promise(resolve=>setTimeout(resolve,2500))
   if(!(await ref.child('lobby').get()).exists())return {error:'老師已關閉教室，請重新加入'}
  }
 }
 if(act==='state'&&g.value&&!g.value.error&&Date.now()-g.sent<4000)return g.value
 const nonce=crypto.randomUUID()
 g.sent=Date.now()
 g.nonce=nonce
 const reply=new Promise(resolve=>{g.resolve=resolve;setTimeout(resolve,6500)})
 const {name,team,i,ans}=input
 try{
  await ref.child('inbox/'+uid).set(JSON.stringify({act,name,team,i,ans,nonce}))
 }catch(e){
  if(e.code==='PERMISSION_DENIED'&&!(await ref.child('lobby').get()).exists())return {error:'教室已關閉，請重新加入'}
  throw e
 }
 await reply
 if(g.value?.ack!==nonce)throw Error('請確認老師仍開著教室')
 return g.value
}
