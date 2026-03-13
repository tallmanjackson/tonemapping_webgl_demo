#version 300 es

// post_vshader.glsl
//
// Post-process vertex shader (pass 2 : full-screen quad)
//
// Inputs:
//  - aPos : clip-space position for fullscreen quad vertices
//  - aUV  : texture coords matching quad
//
// Output:
//  - vUV  : interpolated UV coords passed to post_fshader.glsl

precision highp float;

in vec2 aPos; // fullscreen quad vertex pos
in vec2 aUV;  // UV for sampling textures

out vec2 vUV; // passed to frag

void main() {
    vUV = aUV;
    gl_Position = vec4(aPos, 0.0, 1.0);
}
