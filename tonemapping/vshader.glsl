#version 300 es

// vshader.glsl
//
// Main scene's vertex shader (Pass 1: HDR rendering)
//
// Inputs:
//  - layout(location = 0) vPosition : object-space position (vec4)
//  - layout(location = 1) vNormal   : object-space normal (vec4)
//  - layout(location = 2) vColor    : per-vertex color (vec4)
//
// Outputs (to frag shader):
//  - vN        : normalized normal in eye-space
//  - position  : fragment position in eye-space
//  - fColor    : base color
//  - ftexCoord : UVs derived from vPosition.xy (used for wall/obstacle texture)
//
// Uniforms:
//  - model_view : model * view matrix
//  - projection : perspective projection matrix
//
// notes:
// - normalMat is computed as: 'transpose(inverse(model_view))' to handle non-uniform scaling
// - eyePos is computed so lighting is in eye space for frag shader

precision mediump float;

layout(location = 0) in vec4 vPosition;
layout(location = 1) in vec4 vNormal;
layout(location = 2) in vec4 vColor;

out vec2 ftexCoord;
out vec3 vN;
out vec4 position;
out vec4 fColor;

uniform mat4 model_view;
uniform mat4 projection;
uniform vec4 light_position;

void main() {

    // setting normal for non-uniform scaling
    mat3 normalMat = mat3(transpose(inverse(model_view)));
    vN = normalize(normalMat * vNormal.xyz); // transforming normal into eye space

    // position in eye space
    vec4 eyePos = model_view * vPosition;
    position = eyePos;

    fColor = vColor;

    // calculating UVs from position
    // vPosition.x, .z are [-raidus, radius]
    // then map them into the [0, 1] range...
    vec2 uv = vPosition.xy * 0.5 + 0.5;
    ftexCoord = uv;

    gl_Position = projection * eyePos;
}
