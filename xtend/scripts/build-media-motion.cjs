const fs=require('node:fs');
const path=require('node:path');

// Both shells bundle the same lightbox code and use the compiled RMT preset.
module.exports=function buildMediaMotion(root,session){
 const filePath='frontend/standalone.rmt';
 const compiled=session.compileSource({text:fs.readFileSync(path.join(root,filePath),'utf8'),filePath});
 const preset=compiled.orchestrationArtifacts?.animationEngine?.animations.find(record=>record.id==='search.media.expand');
 if(!preset)throw Error('Compiled media animation preset missing');
 const directory=path.join(root,'.xtend-build');
 fs.mkdirSync(directory,{recursive:true});
 fs.writeFileSync(path.join(directory,'media-motion.mjs'),'export const mediaMotionPreset='+JSON.stringify(preset)+';\n');
};
