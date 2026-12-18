const fs = require('node:fs')
const path = require('node:path')
const result = require('esbuild').buildSync({
  entryPoints:['flow.jsx'], bundle:true, minify:true, metafile:true,loader:{'.woff2':'dataurl'},
  outfile:'flow.js', legalComments:'inline', define:{'process.env.NODE_ENV':'"production"'}
})
const modules = new Set()
for(const file of Object.keys(result.metafile.inputs)){
  if(!file.startsWith('node_modules/'))continue
  let dir=path.dirname(file)
  while(dir!=='.'){
    const manifest=path.join(dir,'package.json')
    if(fs.existsSync(manifest)&&JSON.parse(fs.readFileSync(manifest,'utf8')).name)break
    dir=path.dirname(dir)
  }
  if(dir!=='.')modules.add(dir)
}
let notices = fs.readFileSync('agentflow-notice.txt','utf8')
for(const dir of [...modules].sort()){
  const license=fs.readdirSync(dir).find(name=>/^licen[cs]e(?:-mit)?(\.(md|txt))?$/i.test(name))
  if(!license)throw new Error('Missing license: '+dir)
  const {name,version}=JSON.parse(fs.readFileSync(path.join(dir,'package.json')))
  notices+='\n\n'+name+' '+version+'\n'+fs.readFileSync(path.join(dir,license),'utf8')
}
for(const name of ['tree-sitter-wasms','web-tree-sitter']){
  notices+='\n\n'+name+'\n'+fs.readFileSync('node_modules/'+name+'/LICENSE','utf8')
}
fs.writeFileSync('THIRD_PARTY_NOTICES.txt',notices.replace(/\r\n/g,'\n'))
