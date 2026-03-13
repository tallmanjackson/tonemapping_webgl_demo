#version 300 es

// fshader.glsl
//
// Implements Phong lighting in Eye Space for:
//  - stationary overhead light (uLightOn)
//  - two car headlights as spotlights
//  - two rotating siren spotlights (red/blue)
// Includes :
//  - ambient term uAmbientProduct
//  - diffuse term max(dot(N, L), 0)
//  - specular term pow(max(dot(R, V), 0), shininess)
//
// Texturing:
// If uUseObjectTex == 1, baseColor comes from texture(uObjectTex, fTexCoord).
// otherwise, baseColor uses vertex color fColor
//
// Output:
// fragColor is HDR linear (no gamma/tonemapping). Post process handles it.

precision highp float;

in vec4 fColor;       // diffused 'tint'
in vec2 ftexCoord;
in vec3 vT;
in vec3 vN;
in vec4 position;

// Ambient
uniform vec4 uAmbientProduct;

// Overhead light
uniform vec4 uLightPositionEye;   // eye-space light position
uniform vec3 uLightColor;         // rgb color of overhead light
uniform float uLightOn;           // 1.0 or 0.0

// Specular controls
uniform vec3 uSpecularColor;     // typically white
uniform float uShininess;        // specular component
uniform float uLightIntensity;   // scalar mult for overhead light 'contribution'

// Headlights
uniform float uHeadOn;            // 0.0 or 1.0
uniform vec3 uHeadColor;          // base rgb color of headlights
uniform float uHeadIntensity;     // scales headlight brightness
uniform float uHeadCutoffCos;     // cos(cutoffAngleRadians)

uniform vec4 uHeadL_PositionEye; // eye-space position
uniform vec4 uHeadR_PositionEye; // eye-space position
uniform vec3 uHeadL_DirEye;      // direction vec of headlight
uniform vec3 uHeadR_DirEye;      // direction vec of headlight

// Sirens
uniform float uSirenOn;               // 0.0 or 1.0
uniform float uSirenIntensity;        // brightness 'knob'
uniform float uSirenCutOffCos;        // cos(cutoff angle) in rads

uniform vec4 uSirenL_PositionEye;    // position of left siren
uniform vec4 uSirenR_PositionEye;    // position of right siren
uniform vec3 uSirenL_DirEye;         // direction siren is shining in eye space
uniform vec3 uSirenR_DirEye;         // direction siren is shining in eye space
uniform vec3 uSirenL_Color;          // red
uniform vec3 uSirenR_Color;          // blue

uniform float uUseFlatColor;         // 0.0 or 1.0
uniform vec3 uFlatColor;

uniform vec2 uUVScale;               // (repeatU, repeatV)

// object texture
uniform sampler2D uObjectTex;
uniform int uUseObjectTex;

out vec4 fragColor;

void main() {
    // Normalize the inputs
    vec3 N = normalize(vN);
    vec3 V = normalize(-position).xyz;  // view dir (eye at origin)

    // Start with ambient only (no material/color yet)
    vec3 totalLight = uAmbientProduct.rgb;

    // Overhead light contribution
    if (uLightOn > 0.5) {
        // vector from fragment to light
        vec3 L = normalize(uLightPositionEye.xyz - position.xyz);

        // Diffuse
        float ndotl = max(dot(N, L), 0.0);
        vec3 diffuseOverhead = uLightColor * ndotl;

        // Specular
        vec3 R = reflect(-L, N);
        float specAmtO = pow(max(dot(R, V), 0.0), uShininess);
        vec3 specOverhead = uSpecularColor * specAmtO;

        totalLight += (diffuseOverhead + specOverhead) * uLightIntensity;
    }

    if (uHeadOn > 0.5) {
        // LEFT headlight
        vec3 L_left = normalize(uHeadL_PositionEye.xyz - position.xyz); // light-to-frag
        vec3 negL_left = normalize(-L_left);
        float cosAngleLeft = dot(negL_left, normalize(uHeadL_DirEye));
        if (cosAngleLeft >= uHeadCutoffCos) {
            // Diffuse term
            float NdotL_left = max(dot(N, L_left), 0.0);
            vec3 diffuseLeft = uHeadColor * NdotL_left * uHeadIntensity;

            // Specular term
            vec3 R_left = reflect(-L_left, N);
            float specAmtLeft = pow(max(dot(R_left, V), 0.0), uShininess);
            vec3 specularLeft = uHeadColor * uSpecularColor * specAmtLeft * uHeadIntensity;

            totalLight += diffuseLeft + specularLeft;
        }

        // RIGHT headlight
        vec3 L_right = normalize(uHeadR_PositionEye - position).xyz; // light-to-frag
        vec3 negL_right = normalize(-L_right);
        float cosAngleRight = dot(negL_right, normalize(uHeadR_DirEye));
        if (cosAngleRight >= uHeadCutoffCos) {
            // Diffuse term
            float NdotL_right = max(dot(N, L_right), 0.0);
            vec3 diffuseRight = uHeadColor * NdotL_right * uHeadIntensity;

            // Specular term
            vec3 R_right = reflect(-L_right, N);
            float specAmtRight = pow(max(dot(R_right, V), 0.0), uShininess);
            vec3 specularRight = uHeadColor * uSpecularColor * specAmtRight * uHeadIntensity;

            totalLight += diffuseRight + specularRight;
        }
    }

    // SIREN

    vec3 sirenAdd = vec3(0.0);
    if (uSirenOn > 0.5) {
        // LEFT beacon
        vec3 LsL = normalize(uSirenL_PositionEye - position).xyz;
        float insideL = dot(normalize(-LsL), normalize(uSirenL_DirEye));
        if (insideL >= uSirenCutOffCos) {
            // diffuse term
            float NdotLsL = max(dot(N, LsL), 0.0);
            // specular term
            vec3 R_sL = reflect(-LsL, N);
            float specL = pow(max(dot(R_sL, V), 0.0), uShininess);

            vec3 addL = (uSirenL_Color * NdotLsL + uSpecularColor * specL * uSirenL_Color) * uSirenIntensity;
            sirenAdd += addL;
        }

        // RIGHT beacon
        vec3 LsR = normalize(uSirenR_PositionEye - position).xyz;
        float insideR = dot(normalize(-LsR), normalize(uSirenR_DirEye));
        if (insideR >= uSirenCutOffCos) {
            // diffuse term
            float NdotLsR = max(dot(N, LsR), 0.0);
            // specular term
            vec3 R_sR = reflect(-LsR, N);
            float specR = pow(max(dot(R_sR, V), 0.0), uShininess);

            vec3 addR = (uSirenR_Color * NdotLsR + uSpecularColor * specR * uSirenR_Color) * uSirenIntensity;
            sirenAdd += addR;
        }
    }

    // deciding the base material color
    vec3 baseColor = fColor.rgb;

    // determining if an objest texture is enabled, then we use it instead
    if (uUseObjectTex == 1) {
        vec2 uv = ftexCoord;
        baseColor = texture(uObjectTex, uv).rgb;
    }

    // Ligting with base color
    vec3 shadedRGB = totalLight * baseColor;

    // adding siren contribution
    vec3 finalRGB = shadedRGB + sirenAdd;

    fragColor = vec4(finalRGB, 1.0);
}
