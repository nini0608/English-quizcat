function parse(text){
 const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'))
 if(!lines.length||lines.length>60)throw Error()
 return lines.map(line=>{
  const [type,title,answer,...rest]=line.split('|').map(x=>x.trim())
  const options=rest.filter(x=>x&&!/^說明[:：]/.test(x))
  if(!['單字','文法','發音','時間'].includes(type)||!title||!answer||!options.length||options.length>3||new Set([...options,answer]).size!==options.length+1)throw Error()
  const index=randomInt(options.length+1)
  options.splice(index,0,answer)
  return [title,...options,index]
 })
}
function reveal(r){
 if(r.shown||!r.bank[r.i])return
 r.shown=true
 for(const group of r.groups){
  group.gain=group.pick===r.bank[r.i].at(-1)?r.reward+Number(group===r.first):0
  group.stars+=group.gain
 }
}
const rooms=new Map()

const randomUUID=()=>crypto.randomUUID()
function randomInt(a,b){return b===undefined?Math.floor(Math.random()*a):a+Math.floor(Math.random()*(b-a))}
function game(input){
let output
const send=x=>output=x,fail=error=>send({error})
function play(){
let {act,id,key,name,i,ans,race=true,count,team,bank,custom,seconds,names}=input
if(act==='create'){
if(!Number.isInteger(count)||count<2||count>8)return fail('請設定 2 至 8 組')
if(![0,20,30,60].includes(seconds)||!Array.isArray(names)||names.length!==count||names.some(n=>typeof n!=='string'||!n.trim()||n.length>12)||new Set(names).size!==count)return fail('請填寫不同的隊名')
let quiz
try{quiz=bank==='custom'?parse(custom):bank==='lesson'?lesson:questions}catch{return fail('請檢查題庫，每行一題，最多 60 題，須有 2 至 4 個不同選項。')}
const groups=names.map(title=>({title,stars:0}))
do{id=String(randomInt(100000,1000000))}while(rooms.has(id))
key=randomUUID()
rooms.set(id,{created:Date.now(),key,race:race===true,count,groups,seconds,bank:quiz,i:-1,people:new Map()})
}
const r=rooms.get(id)
if(!r)return fail('找不到教室，請確認房號',)
if(act==='groups'||act==='join'){
if(r.i>=0)return fail('分組已結束，請等下一場')
if(act==='groups')return send({names:r.groups.map(g=>g.title)})
if(!Number.isInteger(team)||team<1||team>r.count)return fail('請選擇組別')
name=String(name||'').trim()
if(!name||name.length>16)return fail('請輸入 1 到 16 字的暱稱')
if(r.i>=questions.length)return fail('挑戰已結束')
if([...r.people.values()].some(p=>p.name===name))return fail('暱稱已有人使用，請換一個')
key=randomUUID()
r.people.set(key,{name,team,score:0,answers:{}})
}
const teacher=key===r.key,p=r.people.get(key)
if(!teacher&&!p)return fail('請重新加入')
if(p&&act==='leave'&&r.i<0)r.people.delete(key)
if(p&&act!=='view')p.last=Date.now()
if(r.ends&&Date.now()>=r.ends)reveal(r)
if(teacher&&act==='reveal'&&i===r.i)reveal(r)
if(teacher&&act==='next'&&i===r.i&&i<r.bank.length&&(r.shown||i<0)&&r.people.size){
 r.i++
 r.shown=false
 r.ends=r.seconds?Date.now()+r.seconds*1000:0
 r.reward=(r.i+1)%5===0?2:1
 r.first=null
 for(const g of r.groups){
  delete g.pick
  delete g.gain
  delete g.removed
  delete g.retry
  delete g.miss
 }
}
const q=r.bank[r.i],group=p&&r.groups[p.team-1]
if(p&&q&&!r.shown&&i===r.i&&group.pick==null){
 const available=!group.removed&&!group.retry&&group.miss==null
 if(act==='half'&&available&&!group.halfUsed&&q.length>4){
  const wrong=q.slice(1,-1).map((_,k)=>k).filter(k=>k!==q.at(-1))
  wrong.splice(randomInt(wrong.length),1)
  group.removed=wrong
  group.halfUsed=true
 }
 if(act==='shield'&&available&&!group.shieldUsed&&q.length>4){
  group.retry=true
  group.shieldUsed=true
 }
 if(act==='answer'&&Number.isInteger(ans)&&ans>=0&&ans<q.length-2&&!group.removed?.includes(ans)&&ans!==group.miss){
  if(r.race&&!r.first)r.first=group
  if(group.retry&&ans!==q.at(-1)){
   group.retry=false
   group.miss=ans
  }else{
   group.pick=ans
   p.answers[i]=ans
  }
 }
}
const members=[...r.people.values()]
const teams=r.groups.map((g,index)=>{
 const number=index+1
 const roster=members.filter(s=>s.team===number)
 return {number,title:g.title,size:roster.length,online:roster.filter(s=>Date.now()-s.last<14000).length,
 answered:g.pick!=null,pick:r.shown?g.pick:undefined,points:g.stars,gain:g.gain,first:g===r.first}
})
send({id,key,teams,team:p?.team,teacher,i:r.i,total:r.bank.length,q:q?.slice(0,-1),correct:r.shown?q?.at(-1):undefined,
remaining:q&&!r.shown&&r.ends?Math.ceil((r.ends-Date.now())/1000):undefined,reward:r.reward,
race:r.race,help:p?{half:!group.halfUsed,shield:!group.shieldUsed,removed:group.removed,retry:group.retry,miss:group.miss}:undefined,chosen:group?.pick,name:p?.name,
people:teacher?members.map(s=>({team:s.team,name:s.name,online:Date.now()-s.last<14000,submitted:s.answers[r.i]!=null})):undefined})

}
play()
return output
}
