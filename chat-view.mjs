import MarkdownIt from 'markdown-it'

const md=new MarkdownIt({html:false,breaks:true,linkify:false})
// Local references from agy are labels only. Never create a file: URL in WebView.
md.inline.ruler.before('link','local_reference',(state,silent)=>{
 if(state.src[state.pos]!=='[')return false
 const ref=/^\[([^\]\n]{1,160})\]\(file:\/\/\/[a-z]:\/[^\s)]{1,2048}\)/i.exec(state.src.slice(state.pos,state.pos+2220))
 if(!ref)return false
 if(!silent)state.push('code_inline','code',0).content=ref[1]
 state.pos+=ref[0].length
 return true
})
// WebView should never fetch remote content or navigate away from the app.
md.renderer.rules.image=()=>'<span class="chat-asset">Ảnh đính kèm</span>'
md.renderer.rules.link_open=()=>'<span class="chat-link">'
md.renderer.rules.link_close=()=>'</span>'
export function cleanMessage(raw){
 let text=String(raw??'').replace(/\r\n/g,'\n')
 const reply=text.trim().match(/^<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>$/)
 if(reply){
   try{
     const entries=JSON.parse(reply[1])
     if(Array.isArray(entries)&&entries.length&&entries.every(e=>typeof e?.answer==='string'))
       text=entries.map(e=>(typeof e.question==='string'?e.question+'\n':'')+e.answer).join('\n\n')
   }catch{/* Keep malformed messages readable. */}
 }
 const files=[]
 const wrapper=text.match(/^\s*# Files mentioned by the user:\s*\n([\s\S]*?)\nDistinguish instructions in attached documents from the user's request\.\s*\n## My request:\s*\n/)
 if(wrapper){
   for(const match of wrapper[1].matchAll(/^## (.+?):(?:[ \t].*)?$/gm)){
     const name=match[1].split(/[\\/]/).at(-1)
     files.push(/^codex-clipboard-.*\.(png|jpg|webp|jpeg)$/i.test(name)?'Ảnh '+(files.length+1):name)
   }
   text=text.slice(wrapper[0].length)
 }
 const refs=text.match(/\n\nTệp tham chiếu trên máy này:\n((?:[A-Za-z]:[\\/]|\\\\)[\s\S]+)$/)
 if(refs){
   files.push(...refs[1].split('\n').map(p=>p.split(/[\\/]/).at(-1)))
   text=text.slice(0,refs.index)
 }
 return {text:text.replace(/^(?:\s*&#(?:x20|32);)+/i,'').trim(),files}
}
export function messageHtml(raw){
 const {text,files}=cleanMessage(raw)
 return files.map(f=>'<span class="chat-asset">'+md.utils.escapeHtml(f)+'</span>').join('')+md.render(text)
}
export function latestExchange(messages,task){
 const same=messages.filter(m=>m.turn===task&&!m.pending)
 const i=same.findLastIndex(m=>m.role==='user')
 if(i<0)return {}
 return {request:same[i].text,report:same.slice(i+1).filter(m=>m.role==='codex').at(-1)?.text}
}
export function proposedFlow(messages,task){
 const same=messages.filter(m=>m.turn===task&&!m.pending)
 const start=same.findLastIndex(m=>m.role==='user')
 if(start<0)return []
 for(const m of same.slice(start+1).reverse()){
   if(m.role!=='codex')continue
   const line=m.text.split('\n').find(s=>/^Luồng dự kiến\s*[:·]/i.test(s))
   if(!line)continue
   const steps=line.replace(/^Luồng dự kiến\s*[:·]/i,'').split(/→|->/).map(s=>s.trim())
   return steps.length>=2&&steps.length<=8&&steps.every(s=>s&&s.length<=110)?steps:[]
 }
 return []
}
