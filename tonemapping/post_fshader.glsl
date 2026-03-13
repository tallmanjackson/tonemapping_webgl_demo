#version 300 es

// post_fshader.glsl
//
// Post-process fragment shader
// Takes HDR scene color from uSceneTex and maps it to [0 1] LDR
//
// Controls:
//   utoneMapMode:
//      - 0 = no tonemapping
//      - 1 = Reinhard (with exposure and small brightness boost)
//      - 2 = ACES (simplified with filmic curve after exposure)
//
// Exposure:
//   uExposure is computed on CPU as key / max(avgLuminance, eps)
//   avgLuminance lig-avg luminance estimated by CPU function readPixels()
//
// notes:
//   the "detail texture" uniforms exist

precision highp float;

in vec2 vUV;

uniform sampler2D uSceneTex;// scene rendered in pass 1 (HDR)

// FROM CPU
uniform float uAvgLum;// log-avg luminance
uniform float uExposure;// precomputed exposure is key / avgLum
uniform int uToneMapMode;// 0 = none, 1 = Reinhard, 2 = ACES (simplified)

out vec4 fragColor;// Output

// luminance 'helper'
float luminance (vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// REINHARD (from 64.github.io sourse)
// Lines 42 thru 48 implemented ideas from 64.github.io, i.e.,
// implements Reinhard operator approach with exposure coeff.
vec3 reinhard(vec3 hdr, float exposure) {
    const float REINHARD_BOOST = 2.0;// boosting overall reinhard brightness
    // first scale by exposure
    vec3 mapped = hdr * exposure * REINHARD_BOOST;
    // now reinhard
    mapped = mapped / (vec3(1.0) + mapped);
    return mapped;
}

// ACES (simplified) from 64.github.io
// Lines 54 thru 61 implemented directly from 64.github.io, i.e.,
// shows simplified ACES-fitted constant - applies a filmic look
vec3 ACES(vec3 hdr) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    vec3 h = hdr;
    return clamp((h * (a * h + b)) / (h * (c * h + d) + e), 0.0, 1.0);
}

void main() {
    vec4 hdrSample = texture(uSceneTex, vUV);
    vec3 hdrColor = hdrSample.rgb;

    vec3 mapped = hdrColor;

    // Side-by-side comparison concept implementation
    // as represented in 64.github.io (lines 72 - 81)
    if (uToneMapMode == 1) { // Reinhard
        mapped = reinhard(hdrColor, uExposure);
    } else if (uToneMapMode == 2) { // ACES
        // implementing common 'expose then apply curve' workflow
        // described in HDR/tonemapping writeup in 64.github.io
        vec3 exposed = hdrColor * uExposure;
        mapped = ACES(exposed);
    } else {
        mapped = clamp(hdrColor, 0.0, 1.0);
    }

    fragColor = vec4(mapped, 1.0);
}
