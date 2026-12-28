// Transform a user's unmodified ArtCNN GLSL locally. No network weights are bundled.
// D3D11 cannot bind the 16 inputs of the final convolution. Relocate the residual
// sum to the preceding write, preserving all coefficients and spatial offsets.
function adapt(text) {
  const raw=text.replaceAll('\r\n','\n'), blocks=raw.split('//!DESC ');
  const requireMatch=(test)=>{if(!test)throw Error('Unsupported ArtCNN shader layout')};
  requireMatch(blocks.length===51);
  for(let i=0;i<8;i++){
    const pos=41+i,block=blocks[pos],target='//!SAVE conv2d_5_'+i;
    requireMatch(block.includes(target)&&block.split('return result;').length===2);
    blocks[pos]=block.replace(target,'//!BIND conv2d_'+i+'\n'+target)
      .replace('return result;','return result + conv2d_'+i+'_texOff(vec2(0, 0));');
  }
  let binds=0,adds=0;
  requireMatch(blocks[49].includes('(Conv2D-6)'));
  blocks[49]=blocks[49].replace(/\/\/!BIND conv2d_[0-7]\n/g,()=>{binds++;return ''})
    .replace(/\((conv2d_5_([0-7])_texOff\(vec2\((-?\d, -?\d)\)\)) \+ conv2d_\2_texOff\(vec2\(\3\)\)\)/g,(_,expr)=>{adds++;return expr});
  requireMatch(binds===8&&adds===72&&blocks.every(b=>b.split('//!BIND ').length<=10));
  const result=blocks.join('//!DESC ');
  const weights=s=>s.match(/(?:mat4|vec4)\([^()\n]+\)/g)?.join('\n');
  requireMatch(weights(raw)&&weights(raw)===weights(result));
  return '// Cinema 1.5.6 D3D11 adaptation. Residual addition moved to Conv2D-5 before storage.\n'+
    '// Original weights, bias, input offsets, activation functions and scale gate retained.\n'+result;
}
module.exports={adapt};
