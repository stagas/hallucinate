export const backdropVertex = `#version 300 es
out vec2 screen;
void main(){
  screen = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(screen, 0., 1.);
}`

export function marquee(gl: WebGL2RenderingContext) {
  const panel = document.createElement('canvas')
  panel.width = 1024
  panel.height = 576
  const ctx = panel.getContext('2d')
  if (!ctx) throw new Error('Cannot create marquee')
  ctx.textAlign = 'center'
  ctx.fillStyle = 'white'
  ctx.font = 'italic 1000 210px Arial, sans-serif'
  ctx.letterSpacing = '-11px'
  ctx.fillText('PARTY', 494, 355)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, panel)
  gl.generateMipmap(gl.TEXTURE_2D)
  return texture
}
