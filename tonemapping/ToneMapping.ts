"use strict";

/**
 * ToneMapping.ts
 *
 * Renders a 3D scene to an HDR render target
 * (RGBA16F), estimates the average luminance
 * of scene using ReadPixels(), then draws
 * render target three times (using different
 * tonemapping techniques)
 *
 * Overall Rendering Pipeline Breakdown:
 * 1. Pass 1 (HDR):
 *      - Binds rtBuffer
 *      - Renders 3D world with lighting to rtColorTex (RGBA16F)
 * 2. CPU luminance estimate per 1-4 frames:
 *      - uses gl.readPixels() HDR buffer into hdrPixels (float RGBA)
 *      - computes log-average luminance, i.e., avgLuminance
 *      - computes exposure (exposure = key / avgLuminance)
 * 3. Pass 2 (LDR):
 *      - Binds default framebuffer
 *      - Draws fullscreen quad three times, into thirds
 *      - For each viewport, sets post_uToneMapMode as such:
 *          0 = no tonemapping
 *          1 = Reinhard
 *          2 = ACES (simplified)
 */

/**
 * All WebGL Global Variables
 *
 * gl : WebGL2 context
 * canvas : target canvas element
 * program : main 3D shader program (vshader.glsl, fshader.glsl)
 * bufferID : virtual GPU memory containing vertex data (i.e., position, normal, color)
 *
 * Tonemapping / HDR render target
 * toneMapMode : selected tone mapping mode (0 = none, 1 = Reinhard, 2 = ACES simplified)
 * rtBuffer : framebuffer for HDR rendering
 * rtColorTex : RGBA16F storing the HDR scene result
 * rtDepthRB : depth buffer for the HDR pass
 * RT_WIDTH/HEIGHT : resolution for HDR buffer (scaled by RT_SCALE)
 *
 * Post Processing Program (rendering quads)
 * postProgram : post shader program (post_vshader.glsl, post_fshader.glsl)
 * postQuadBuffer : GPU memory location for fullscreen quads (pos + uv)
 * post_aPos/post_aUV : attribute locations in postProgram
 * post_uSceneTex : sampler for HDR scene's texture
 * detailTexture : actual .png texture used
 * detailReady : state that turns true once detailTexture is uploaded
 * post_uAvgLum : uniform for scene's average luminance (log-average)
 * post_uToneMapMode : uniform for tone map algorithm selection
 * post_uExposure : uniform for exposure scaling (key / avgLuminance)
 * uUseDetail : uniform toggle for using details
 *
 * Mat4's:
 * umv / uproj : uniform locations for model-view & proj. matrices
 *
 * Scene & Car Transformations
 * yoffset / zoffset : world translation offsets (car's pos. uses carX + zoffset)
 * xscale / yscale / zscale : non-uniform scales for car's body
 * xrotate / zrotate : car rotation used for minor tweaks
 * cubeStart / floorStart / etc... : geometry start indices and vertex counts (from ObjectCreation.ts)
 *
 * Car Simulation Params
 * carX : car's x-position
 * carAngle : car's yaw angle (in radians)
 * carSpeed : current speed
 * turningSpeed : yaw value per update
 * acceleration : speed value per update
 * maxSpeed : clamp on variable 'carSpeed'
 *
 * Wheels
 * wheelStart / wheelCount : geometry range for wheel cylinder
 * wheelRotation : wheel spin (in radians)
 * steeringAngle : wheel steering angle (in radians)
 *
 * Head / Eyes
 * headStart / headCount, eyeStart / eyeCount : geometry ranges
 * headTilt : smoothed head tilt influenced by car's steering
 *
 * World Tuning
 * floorsize : actual size limit for the driving area (also used in wall positioning)
 * friction : speed dampening when car experiences no input
 *
 * Camera
 * activeCamera : 1 = free, 2 = POV, 3 = chase cam
 * cameraPos : free camera position in world
 * camTargetCenter : world center target when not chasing car
 * camFOV, camNear, camFar : perspective settings
 * camFollowCar : whether free camera is targeting the car
 * chaseCamPositionCurrent / chaseLookCurrent : smoothes chase camera
 * CHASE_SMOOTH : chase cam smoothing factor
 * CAM_DOLLY_* / CAM_FOV_* : constraints for dolly and zoom
 *
 * Obstacles
 * obstacleStart/obstacleCount : range for obstacle spheres
 * obstacles : list of obstacle position and radius
 *
 * Lighting Uniforms
 * uLightPosEyeLoc / uLightColorLoc / uLightOnLoc / uAmbientLoc : overhead light controls
 * uSpecularColorLoc / uShininessLoc / uLightIntensityLoc : spec. and overhead intensities
 *
 * Headlight Uniforms
 * uHeadOnLoc / uHeadColorLoc / uHeadIntensityLoc / uHeadCutoffCosLoc
 * uHeadLPosLoc / uHeadRPosLoc / uHeadLDirLoc / uHeadRDirLoc
 *
 * Siren Uniforms
 * uSirenOnLoc / uSirenIntensityLoc / uSirenCutoffCosLoc
 * uSirenLPosLoc / uSirenRPosLoc / uSirenLDirLoc / uSirenRDirLoc
 * uSirenLColLoc / uSirenRColLoc
 *
 * Texture Uniforms
 * uObjectTexLoc : sampler2D for object tex.
 * uUseObjectTexLoc : int toggle to use object tex inside shader
 *
 * HDR Readback & Exposure
 * hdrPixels : Float32Array storing readPixels() output (i.e., RGBA floats)
 * avgLuminence : log-based avg luminance estimate of pixels on screen
 * RT_SCALE : scaling factor for HDR buffer resolution
 * framecount : increments each frame to decide when to re-read luminance (increases performance)
 *
 * Light Toggles
 * headLightsOn : headlight toggle (on/off)
 * headIntensity : headlight brightness
 * sirenOn : siren toggle
 * sirenAngleDeg : siren rotation angle
 * overheadOn : toggle for overhead light
 *
 * Input Handling
 * Arrow Keys : drives car
 * Space : stops car
 * 0 : toggles overhead light
 * 8 : toggles siren
 * 9 : toggles headlights
 * 1 / 2 / 3 : toggles camera modes
 * Q / W : FOV zoom
 * A / S : dolly in/out
 * F : follows car toggle
 * R : resets free camera
 *
 * ----------|CODE CITATIONS|----------
 * all citations found in learnopengl.com source
 *
 * 1. Floating-point HDRnframebuffer (implements pipeline idea and patterm)
 *      Lines 720 - 723: checks EXT_color_buffer_float
 *      Lines 741 - 761: builds HDR render target
 * 2. Fullscreen quad for post-processing (implements pipeline idea and pattern)
 *      Lines 725 - 739: creates fullscreen quad buffer
 *      Lines 39  - 46 : pass-through fullscreen quad shader
 * 3. Two-pass render pipeline (basic implementation pattern)
 *      Lines 921, 922, 948 : HDR pass (renders scene into rtBuffer)
 *      Line 976            : renders quad to screen
 * 4. Exposure uniform tone mapping (overall pipeline idea)
 *      Lines 996 - 1002: computes, uploads exposure
 *      Lines 52 and 93 (IN POST_FSHADER.GLSL)
 *
 *  note:
 *  *all code citations above refer to 'learnopengl.com' source. No ideas above were
 *  directly implemented, i.e., no 'copied' code. all citations above reference the
 *  general pipeline ideas and procedures that I have used in my tonemapping pipeline*
 *
 *  *all code citations directly copied are cited in post_fshader.glsl*
 */
let gl: WebGL2RenderingContext;
let canvas: HTMLCanvasElement;
let program: WebGLProgram;
let bufferId: WebGLBuffer;

let toneMapMode: number = 0; // 0 = none, 1 = reinhard, 2 = ACES
let rtBuffer: WebGLFramebuffer;
let rtColorTex: WebGLTexture;
let rtDepthRB: WebGLRenderbuffer;
let RT_WIDTH: number;
let RT_HEIGHT: number; // setting buffer size consts to adjust if necessary
let forceLumUpdate = false;

let umv: WebGLUniformLocation;
let uproj: WebGLUniformLocation;

// post-program and textures
let postProgram: WebGLProgram;
let postQuadBuffer: WebGLBuffer;
let post_aPos: GLint;
let post_aUV: GLint;
let post_uSceneTex: WebGLUniformLocation;
let detailTexture: WebGLTexture;
let detailReady = false;
let post_uAvgLum: WebGLUniformLocation;
let post_uToneMapMode: WebGLUniformLocation; // 0 = none, 1 = Reinhard, 2 = ACES
let post_uExposure: WebGLUniformLocation;

let uUseDetail: WebGLUniformLocation;

let yoffset = 0.0; // translation y
let zoffset = 0.0; // translation z

let xscale = 0.5; // scale x
let yscale = 0.5; // scale y
let zscale = 2.0; // scale z

let xrotate = 0.0; // rotate x
let zrotate = 0.0; // rotate y

// initializes cube, floor location
// and vertex counts of cube and floor
let cubeStart = 0;
let floorStart = 0;
let cubeVertexCount = 36;
let floorVertexCount = 6;

// car variables to track position:
let carX = 0.0;
let carAngle = 0.0;
let carSpeed = 0.0;
let turningSpeed = 0.05;
let acceleration = 0.1;
let maxSpeed = 0.35;

// wheel global vars:
let wheelStart = 0.0;
let wheelVertexCount = 0.0;
let wheelRotation = 0.0;
let steeringAngle = 0.0;

// vars for head and eyes
let headStart = 0;
let headVertexCount = 0;
let eyeStart = 0;
let eyeVertexCount = 0;
let headTilt = 0;

// tuning stuff
let floorsize = 30;
let friction = 0.96;

// locks oversteering angle and speed
let maxSteering = 50 * Math.PI / 180;
let steeringSpeed = 0.1;

// Camera variables (kept as simple objects to avoid changing other logic)
let activeCamera = 1;
let cameraPos: number[] = [0.0, 10.0, 48.0];
let camTargetCenter: number[] = [0.0, 0.0, 0.0];
let camFOV = 45.0;
let camNear = 1.0;
let camFar = 100.0;
let camFollowCar = false;
let chaseCamPositionCurrent = {x: 0.0, y: 0.0, z: 0.0};
let chaseLookCurrent = {x: 0.0, y: 0.0, z: 0.0};
const CHASE_SMOOTH = 0.20;
const CAM_DOLLY_MIN = 10.0;   // closest you can get to target
const CAM_DOLLY_MAX = 71.0; // farthest you can move back
const CAM_FOV_MIN = 10.0;  // narrowest field of view (max zoom in)
const CAM_FOV_MAX = 120.0; // widest field of view (max zoom out)

// Obstacle Sphere variables
let obstacleStart = 0;
let obstacleVertexCount = 0;
const obstacles = [
    {x: -15, y: -6, z: -8, radius: 5.2},
    {x: 16, y: -2.75, z: -12, radius: 3.9},
    {x: -6, y: -5.5, z: 10, radius: 4.5},
    {x: 10, y: -1, z: 6, radius: 1.7},
    {x: -1, y: -8, z: -12, radius: 6.0},
];

// uniform vars for overhead lighting
let uLightPosEyeLoc: WebGLUniformLocation | null;
let uLightColorLoc: WebGLUniformLocation | null;
let uLightOnLoc: WebGLUniformLocation | null;
let uAmbientLoc: WebGLUniformLocation | null;

// headlight uniform variables
let uHeadOnLoc: WebGLUniformLocation | null;
let uHeadColorLoc: WebGLUniformLocation | null;
let uHeadIntensityLoc: WebGLUniformLocation | null;
let uHeadCutoffCosLoc: WebGLUniformLocation | null;
let uHeadLPosLoc: WebGLUniformLocation | null;
let uHeadRPosLoc: WebGLUniformLocation | null;
let uHeadLDirLoc: WebGLUniformLocation | null;
let uHeadRDirLoc: WebGLUniformLocation | null;

// siren uniform variables
let uSirenOnLoc: WebGLUniformLocation | null;
let uSirenIntensityLoc: WebGLUniformLocation | null;
let uSirenCutOffCosLoc: WebGLUniformLocation | null;

let uSirenLPosLoc: WebGLUniformLocation | null;
let uSirenRPosLoc: WebGLUniformLocation | null;
let uSirenLDirLoc: WebGLUniformLocation | null;
let uSirenRDirLoc: WebGLUniformLocation | null;

let uSirenLColLoc: WebGLUniformLocation | null;
let uSirenRColLoc: WebGLUniformLocation | null;

let uUseFlatColorLoc: WebGLUniformLocation | null;
let uFlatColorLoc: WebGLUniformLocation | null;
let uObjectTexLoc: WebGLUniformLocation | null;
let uUseObjectTexLoc: WebGLUniformLocation | null;
let hdrPixels: Float32Array;
let avgLuminance: number = 1.0;
const RT_SCALE = 0.4; // used for slightly smaller HDR buffer -> more frames
let framecount = 0; // used to count frames to improve performance

// are the headlights on? If so, how bright?
let headLightsOn = true;
let headIntensity = 1.5;

// Siren light
let sirenOn = false;
let sirenAngleDeg = 0.0;
const SIREN_SPEED_DEG = 4.0;

// is the overhead light on?
let overheadOn = true; // toggle with '0' key in keyfxn

// offset used for dolly so it feels more realistic
const CAM_DOLLY_STEP = 1.0;
const CAM_FOV_STEP = 2.0; // ~ degress per press

// small local helpers (had issues with helperFunctions import)
function vlen(v: number[]) {
    return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

function vnorm(v: number[]) {
    const L = vlen(v) || 1;
    return [v[0] / L, v[1] / L, v[2] / L];
}

function vadd(a: number[], b: number[]) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vscale(s: number, v: number[]) {
    return [s * v[0], s * v[1], s * v[2]];
}

function subtract(a: number[], b: number[]) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}


function resetFreeCamera() {
    cameraPos = [0.0, 10.0, 48.0];
    camFOV = 45.0;
    camFollowCar = false;
}

// defines booleans for every used key press
let keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    space: false,
};

// Import geometry creation from the other module (only this module imports there).
import {createGeometry, GeometryBundle} from './ObjectCreation.js';
import {
    initFileShaders,
    vec4,
    mat4,
    perspective,
    translate,
    lookAt,
    rotateX,
    rotateY,
    scalem,
    rotateZ
} from './helperfunctions.js';


window.onload = function init() {

    canvas = document.getElementById("gl-canvas") as HTMLCanvasElement;
    gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    if (!gl) alert("WebGL isn't available");

    // used to make my program look pretty
    fixScreen();

    // setting internal HDR resolution (slightly smaller than canvas) to save frames
    RT_WIDTH = Math.floor(gl.drawingBufferWidth * RT_SCALE);
    RT_HEIGHT = Math.floor(gl.drawingBufferHeight * RT_SCALE);

    // allocating an array for reading back RGBA float data, i.e., 4 floats per pixel
    hdrPixels = new Float32Array(RT_WIDTH * RT_HEIGHT * 4);

    // when creating rtColorTex / rtDepthRB...
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RT_WIDTH, RT_HEIGHT, 0, gl.RGBA, gl.FLOAT, null);

    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, RT_WIDTH, RT_HEIGHT);

    program = initFileShaders(gl, "vshader.glsl", "fshader.glsl");
    gl.linkProgram(program);
    gl.useProgram(program);

    postProgram = initFileShaders(gl, "post_vshader.glsl", "post_fshader.glsl");
    gl.linkProgram(postProgram);

    uUseDetail = gl.getUniformLocation(postProgram, "uUseDetail");
    post_uSceneTex = gl.getUniformLocation(postProgram, "uSceneTex");
    post_uAvgLum = gl.getUniformLocation(postProgram, "uAvgLum");
    post_uToneMapMode = gl.getUniformLocation(postProgram, "uToneMapMode");
    post_uExposure = gl.getUniformLocation(postProgram, "uExposure");

    post_aPos = gl.getAttribLocation(postProgram, "aPos");
    post_aUV = gl.getAttribLocation(postProgram, "aUV");

    // Headlight Uniform Locations
    uHeadOnLoc = gl.getUniformLocation(program, "uHeadOn");
    uHeadColorLoc = gl.getUniformLocation(program, "uHeadColor");
    uHeadIntensityLoc = gl.getUniformLocation(program, "uHeadIntensity");
    uHeadCutoffCosLoc = gl.getUniformLocation(program, "uHeadCutoffCos");
    uHeadLPosLoc = gl.getUniformLocation(program, "uHeadL_PositionEye");
    uHeadRPosLoc = gl.getUniformLocation(program, "uHeadR_PositionEye");
    uHeadLDirLoc = gl.getUniformLocation(program, "uHeadL_DirEye");
    uHeadRDirLoc = gl.getUniformLocation(program, "uHeadR_DirEye");

    // Siren Uniform Locations
    uSirenOnLoc = gl.getUniformLocation(program, "uSirenOn");
    uSirenIntensityLoc = gl.getUniformLocation(program, "uSirenIntensity");
    uSirenCutOffCosLoc = gl.getUniformLocation(program, "uSirenCutOffCos");

    uSirenLPosLoc = gl.getUniformLocation(program, "uSirenL_PositionEye");
    uSirenRPosLoc = gl.getUniformLocation(program, "uSirenR_PositionEye");
    uSirenLDirLoc = gl.getUniformLocation(program, "uSirenL_DirEye");
    uSirenRDirLoc = gl.getUniformLocation(program, "uSirenR_DirEye");
    uSirenLColLoc = gl.getUniformLocation(program, "uSirenL_Color");
    uSirenRColLoc = gl.getUniformLocation(program, "uSirenR_Color");

    if (uSirenOnLoc) {
        gl.uniform1f(uSirenOnLoc, 0.0);
    }
    if (uSirenIntensityLoc) {
        gl.uniform1f(uSirenIntensityLoc, 2.5); //acts as a brightness toggle
    }
    if (uSirenCutOffCosLoc) {
        gl.uniform1f(uSirenCutOffCosLoc, Math.cos(20 * Math.PI / 180));
    }
    if (uSirenLColLoc) {
        gl.uniform3fv(uSirenLColLoc, new Float32Array([1.0, 0.0, 0.0])); // red
    }
    if (uSirenRColLoc) {
        gl.uniform3fv(uSirenRColLoc, new Float32Array([0.0, 0.0, 1.0])); // blue
    }


    // setting initial headlight parameters
    if (uHeadOnLoc) {
        if (headLightsOn) {
            gl.uniform1f(uHeadOnLoc, 1.0);
        } else {
            gl.uniform1f(uHeadOnLoc, 0.0);
        }
    }
    if (uHeadColorLoc) {
        gl.uniform3fv(uHeadColorLoc, new Float32Array([1.0, 0.98, 0.90]));
    }
    if (uHeadIntensityLoc) {
        gl.uniform1f(uHeadIntensityLoc, headIntensity);
    }

    // 20 degree cutoff for headlights
    const cutoffCos = Math.cos(20 * Math.PI / 180);
    if (uHeadCutoffCosLoc) {
        gl.uniform1f(uHeadCutoffCosLoc, cutoffCos);
    }

    // Ambient Uniform Locations, etc
    uAmbientLoc = gl.getUniformLocation(program, "uAmbientProduct");
    uLightPosEyeLoc = gl.getUniformLocation(program, "uLightPositionEye");
    uLightColorLoc = gl.getUniformLocation(program, "uLightColor");
    uLightOnLoc = gl.getUniformLocation(program, "uLightOn");

    uUseFlatColorLoc = gl.getUniformLocation(program, "uUseFlatColor");
    uFlatColorLoc = gl.getUniformLocation(program, "uFlatColor");

    // defaults: feature off, color set to black
    if (uUseFlatColorLoc) {
        gl.uniform1f(uUseFlatColorLoc, 0.0);
    }
    if (uFlatColorLoc) {
        gl.uniform3fv(uFlatColorLoc, new Float32Array([0.0, 0.0, 0.0]));
    }

    uObjectTexLoc = gl.getUniformLocation(program, "uObjectTex");
    uUseObjectTexLoc = gl.getUniformLocation(program, "uUseObjectTex");

    if (uUseObjectTexLoc) {
        gl.uniform1i(uUseObjectTexLoc, 0);
    }

    // getting specular uniforms for highlights
    const uSpecularColorLoc = gl.getUniformLocation(program, "uSpecularColor");
    const uShininessLoc = gl.getUniformLocation(program, "uShininess");

    const uLightIntensityLoc = gl.getUniformLocation(program, "uLightIntensity");
    if (uLightIntensityLoc) {
        gl.uniform1f(uLightIntensityLoc, 0.80); // controlling this adjusts overhead intensity
    }

    // setting defaults for it
    if (uSpecularColorLoc) {
        gl.uniform3fv(uSpecularColorLoc, new Float32Array([1.0, 1.0, 1.0]));
    }
    if (uShininessLoc) {
        gl.uniform1f(uShininessLoc, 64.0);
    }

    const ambientLight = new vec4(0.07, 0.07, 0.10, 1.0);
    const materialAmbient = new vec4(1.0, 1.0, 1.0, 1.0);
    const ambientProduct = new vec4(
        ambientLight[0] * materialAmbient[0],
        ambientLight[1] * materialAmbient[1],
        ambientLight[2] * materialAmbient[2]
    );

    if (uAmbientLoc) {
        gl.uniform4fv(uAmbientLoc, ambientProduct.flatten());
    }

    if (uLightColorLoc) {
        gl.uniform3fv(uLightColorLoc, new Float32Array([1.0, 1.0, 1.0]));
    }

    if (uLightOnLoc) {
        gl.uniform1f(uLightOnLoc, 1.0);
    }

    umv = gl.getUniformLocation(program, "model_view");
    uproj = gl.getUniformLocation(program, "projection");

    /**
     * changes boolean value(s) to false when specific keys are pressed down
     */
    window.addEventListener("keydown", function (event) {
        if (event.code == "ArrowUp") {
            keys.forward = true;
        }
        if (event.code == "ArrowDown") {
            keys.backward = true;
        }
        if (event.code == "ArrowLeft") {
            keys.left = true;
        }
        if (event.code == "ArrowRight") {
            keys.right = true;
        }
        if (event.code == "Space") {
            keys.space = true;
        }
        if (event.code == "Digit0") {
            overheadOn = !overheadOn;
            forceLumUpdate = true;
            if (uLightOnLoc) {
                if (overheadOn) {
                    gl.uniform1f(uLightOnLoc, 1.0);
                } else {
                    gl.uniform1f(uLightOnLoc, 0.0);
                }
            }
        }
        if (event.code == "Digit1") {
            activeCamera = 1;
        }
        if (event.code == "Digit2") {
            activeCamera = 2;
        }
        if (event.code == "Digit3") {
            activeCamera = 3;
        }
        if (event.code == "Digit8") {
            sirenOn = !sirenOn;
            forceLumUpdate = true;
            const U = gl.getUniformLocation(program, "uSirenOn");
            if (U) {
                if (sirenOn) {
                    gl.uniform1f(U, 1.0);
                } else {
                    gl.uniform1f(U, 0.0);
                }
            }
        }
        if (event.code == "Digit9") {
            headLightsOn = !headLightsOn;
            forceLumUpdate = true;
            if (uHeadOnLoc) {
                if (headLightsOn) {
                    gl.uniform1f(uHeadOnLoc, 1.0);
                } else {
                    gl.uniform1f(uHeadOnLoc, 0.0);
                }
            }
        }

        switch (event.code) {
            // lens zoom in (Q)
            case "KeyQ":
                camFOV = Math.max(CAM_FOV_MIN, camFOV - CAM_FOV_STEP);
                break;
            // lens zoom out (W)
            case "KeyW":
                camFOV = Math.min(CAM_FOV_MAX, camFOV + CAM_FOV_STEP);
                break;
            // dolly out (A)
            case "KeyA": {
                const camTarget = camFollowCar ? [carX, yoffset + yscale, zoffset] : camTargetCenter;

                const toTarget = subtract(camTarget, cameraPos);     // target - camera
                const dist = vlen(subtract(cameraPos, camTarget)); // |camera - target|
                const viewDir = vnorm(toTarget);

                if (dist < CAM_DOLLY_MAX) {
                    const stepBack = vscale(-CAM_DOLLY_STEP, viewDir);   // move away from target
                    cameraPos = vadd(cameraPos, stepBack);
                }
                break;
            }
            // dolly in (S)
            case "KeyS": {
                let camTarget: [number, number, number];

                if (camFollowCar === true) {
                    // Build the 3 numbers one at a time
                    const tx = carX;
                    const ty = yoffset + yscale;
                    const tz = zoffset;

                    camTarget = [tx, ty, tz];
                } else {
                    // Use the center target; take its first three numbers
                    const cx = camTargetCenter[0];
                    const cy = camTargetCenter[1];
                    const cz = camTargetCenter[2];

                    camTarget = [cx, cy, cz];
                }
                const toTarget = subtract(camTarget, cameraPos);       // target - camera
                const dist = vlen(subtract(cameraPos, camTarget)); // |camera - target|
                const viewDir = vnorm(toTarget);
                if (dist > CAM_DOLLY_MIN) {
                    const stepFwd = vscale(CAM_DOLLY_STEP, viewDir);     // move toward target
                    cameraPos = vadd(cameraPos, stepFwd);
                }
                break;
            }
            // toggles follow motion (F)
            case "KeyF":
                camFollowCar = !camFollowCar;
                break;
            // reset (R)
            case "KeyR":
                resetFreeCamera();
                break;
            case "KeyB":
                toneMapMode = 0;
                break;
            case "KeyN":
                toneMapMode = 1;
                break;
            case "KeyM":
                toneMapMode = 2;
                break;
            // DEFAULT
            default:
                break;
        }

    });

    /**
     * changes boolean value(s) to true when specific keys are released
     */
    window.addEventListener("keyup", function (event) {
        if (event.code == "ArrowUp") {
            keys.forward = false;
        }
        if (event.code == "ArrowDown") {
            keys.backward = false;
        }
        if (event.code == "ArrowLeft") {
            keys.left = false;
        }
        if (event.code == "ArrowRight") {
            keys.right = false;
        }
        if (event.code == "Space") {
            keys.space = false;
        }
    });

    // create geometry (from ObjectCreation.ts) and receive buffer + offsets/counts
    const geo: GeometryBundle = createGeometry(gl, program);
    bufferId = geo.bufferId;
    cubeStart = geo.cubeStart;
    floorStart = geo.floorStart;
    cubeVertexCount = geo.cubeVertexCount;
    floorVertexCount = geo.floorVertexCount;
    wheelStart = geo.wheelStart;
    wheelVertexCount = geo.wheelVertexCount;
    headStart = geo.headStart;
    headVertexCount = geo.headVertexCount;
    eyeStart = geo.eyeStart;
    eyeVertexCount = geo.eyeVertexCount;
    obstacleStart = geo.obstacleStart;
    obstacleVertexCount = geo.obstacleVertexCount;

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.2, 0.20, 0.20, 1.0);
    gl.enable(gl.DEPTH_TEST);

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    const ext = gl.getExtension("EXT_color_buffer_float");
    if (!ext) {
        console.warn("EXT_color_buffer_float not supported - true HDR RT not available");
    }

    // Fullscreen quad for the post-process
    const quadVerts = new Float32Array([
        -1.0, -1.0, 0.0, 0.0, // triangle 1
        1.0, -1.0, 1.0, 0.0,
        -1.0, 1.0, 0.0, 1.0,

        -1.0, 1.0, 0.0, 1.0, // triangle 2
        1.0, -1.0, 1.0, 0.0,
        1.0, 1.0, 1.0, 1.0
    ]);

    postQuadBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, postQuadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    // Creating Render-Texture target
    rtBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtBuffer);

    // Color texture
    rtColorTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, rtColorTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RT_WIDTH, RT_HEIGHT, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rtColorTex, 0);

    gl.bindTexture(gl.TEXTURE_2D, null);

    // Depth buffer
    rtDepthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rtDepthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, RT_WIDTH, RT_HEIGHT);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rtDepthRB);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Load texture details
    detailTexture = gl.createTexture();
    const textureImage = new Image();
    textureImage.src = "bricks.png";

    textureImage.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, detailTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textureImage);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindTexture(gl.TEXTURE_2D, null);
        detailReady = true;
    }

    //requestAnimationFrame(render);
    window.setInterval(update, 16);
};

/**
 * updates the car location and information;
 * also requests new frame to be rendered
 *
 * Update:
 *      - updates the car physics and state
 *      - moves siren rotation (independent of car motion)
 *      - requests to render a new frame
 */
function update() {
    updateCar();

    // spins sirens free of car's motion
    sirenAngleDeg = (sirenAngleDeg + SIREN_SPEED_DEG) % 360.0;

    requestAnimationFrame(render);
}

/**
 * Updates car movement, steering, wheel spin,
 * and head tilt using the current input.
 *
 * Behavior:
 * - ArrowUp / ArrowDown accelerates / brakes
 * - When no throttle inputted, applies friction to car
 * - Car can only turn while moving forward / backward
 * - Wheels spin based on distance traveled (wheel radius)
 * - Steering angle eases back to center when not turning
 * - Head tilt uses smoothed steering angle
 */
function updateCar() {
    // Sets car speed to 0 (stops movement) if space is pressed
    if (keys.space) {
        carSpeed = 0;
    }

    // Stops car if driven off 'floor' area
    // Implements a small 'margin' to help be less harsh
    const margin = 0.5;
    if (Math.abs(carX) > (floorsize - margin) || Math.abs(zoffset) > (floorsize - margin)) {
        carSpeed = 0;
    }
    // Acceleration and braking of car
    if (keys.forward) {
        carSpeed += acceleration;
    } else if (keys.backward) {
        carSpeed -= acceleration;
    } else {
        // applies friction without input
        carSpeed *= friction;
        if (Math.abs(carSpeed) < 0.001) {
            carSpeed = 0;
        }
    }

    // Caps car speed
    if (carSpeed > maxSpeed) {
        carSpeed = maxSpeed;
    }
    if (carSpeed < -maxSpeed) {
        carSpeed = -maxSpeed;
    }

    // Car ONLY turns when moving (cannot rotate car w/o moving)
    if (carSpeed !== 0) {
        if (keys.left) {
            carAngle += turningSpeed;
        }
        if (keys.right) {
            carAngle -= turningSpeed;
        }
    }

    // updates car's position
    carX += carSpeed * Math.sin(carAngle);
    zoffset += carSpeed * Math.cos(carAngle);

    // Implements wheel spin (to realistically match car's speed, and we track the wheelRotation in radians
    let wheelRadiusLocal = 0.9 * yscale;
    if (wheelRadiusLocal > 0.0001) {
        wheelRotation += (carSpeed / wheelRadiusLocal); // calculates radians per frame
    }

    // only updating steering angle while car is moving!
    if (carSpeed !== 0) {
        if (keys.left) {
            steeringAngle += steeringSpeed;
            if (steeringAngle > maxSteering) steeringAngle = maxSteering;
        } else if (keys.right) {
            steeringAngle -= steeringSpeed;
            if (steeringAngle < -maxSteering) steeringAngle = -maxSteering;
        } else {
            // wheels return to center smoothly
            if (steeringAngle > 0) {
                steeringAngle -= steeringSpeed;
                if (steeringAngle < 0) steeringAngle = 0;
            } else if (steeringAngle < 0) {
                steeringAngle += steeringSpeed;
                if (steeringAngle > 0) steeringAngle = 0;
            }
        }
    }

    // head-follow steering
    const HEAD_TILT_FACTOR = 0.3;
    const HEAD_TILT_MAX = 7 * Math.PI / 180;
    const HEAD_TILT_SMOOTH = 0.25;

    let desiredHeadTilt = steeringAngle * HEAD_TILT_FACTOR;

    // setting boundary limits to head tilt
    if (desiredHeadTilt > HEAD_TILT_MAX) {
        desiredHeadTilt = HEAD_TILT_MAX;
    }
    if (desiredHeadTilt < -HEAD_TILT_MAX) {
        desiredHeadTilt = -HEAD_TILT_MAX;
    }

    headTilt += (desiredHeadTilt - headTilt) * HEAD_TILT_SMOOTH;
}

/**
 * Bulk of drawing code for shapes,
 * and also calculates wheel spin.
 * Does not handle any explicit
 * object creation, i.e., ObjectCreation.ts
 *
 * Renders a new frame using two-pass -> HDR and post-processing pipeline, i.e.,
 *      Pass 1: Renders 3D scene to HDR framebuffer (rtBuffer)
 *      Pass 2: Draws a fullscreen quad to the default framebuffer in 3 viewpoints (2 tonemapping techniques)
 *
 * Note: readPixels() is expensive and slow, thus avg luminance is updated every ~4 frames.
 */
function render() {

    // Pass 1: world -> render target tex
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtBuffer);
    gl.viewport(0, 0, RT_WIDTH, RT_HEIGHT);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    const geomStride = 12 * Float32Array.BYTES_PER_ELEMENT; // 12 floats is 48 bytes

    // layout(location = 0) vec4 vPosition
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, geomStride, 0);
    // layout(location = 1) vec4 vNormal
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, geomStride, 4 * Float32Array.BYTES_PER_ELEMENT);
    // layout(location = 2) vec4 vColor
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, geomStride, 8 * Float32Array.BYTES_PER_ELEMENT);

    gl.activeTexture(gl.TEXTURE0);
    if (detailReady && uObjectTexLoc) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, detailTexture);
        gl.uniform1i(uObjectTexLoc, 0); // sampler2D uses texture 0
    }

    // draw full 3D scene
    drawScene();

    framecount++;

    const shouldUpdateLum = forceLumUpdate || (framecount % 4 == 0);
    // recalculating new luminance every four frames! Saves a lot of performance w/ readPixels bottleneck
    if (shouldUpdateLum) {
        gl.readPixels(0, 0, RT_WIDTH, RT_HEIGHT, gl.RGBA, gl.FLOAT, hdrPixels);


        let sumLogLum = 0.0;
        const EPS = 1e-4;
        const numPixels = RT_WIDTH * RT_HEIGHT;

        for (let i = 0; i < hdrPixels.length; i += 4) {
            const r = hdrPixels[i];
            const g = hdrPixels[i + 1];
            const b = hdrPixels[i + 2];

            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b; // Rec.709 luminance (recommended by ACES source)
            sumLogLum += Math.log(EPS + lum);
        }
        avgLuminance = Math.exp(sumLogLum / numPixels); // taking 'log-average' luminance

        forceLumUpdate = false; // resets after the forced refresh;
    }

    // Pass 2: texture -> screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(postProgram);

    gl.bindBuffer(gl.ARRAY_BUFFER, postQuadBuffer);
    // enable and set aPos
    gl.enableVertexAttribArray(post_aPos);
    gl.vertexAttribPointer(post_aPos, 2, gl.FLOAT, false, 16, 0);
    // enable and set aUV
    gl.enableVertexAttribArray(post_aUV);
    gl.vertexAttribPointer(post_aUV, 2, gl.FLOAT, false, 16, 8);

    // Bind the HDR scene texture once
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rtColorTex);
    if (post_uSceneTex) {
        gl.uniform1i(post_uSceneTex, 0);
    }

    if (post_uAvgLum) {
        gl.uniform1f(post_uAvgLum, avgLuminance);
    }
    if (post_uExposure) {
        const key = 0.2;
        gl.uniform1f(post_uExposure, key / Math.max(avgLuminance, 1e-4));
    }
    if (post_uToneMapMode) {
        gl.uniform1i(post_uToneMapMode, toneMapMode);
    }

    if (uUseDetail) {
        gl.uniform1i(uUseDetail, 1);
    }

    // --- Reserve bottom space for the HTML captions ---
    const reserveBottomPx = Math.floor(canvas.height * 0.45); // bigger number -> smaller height
    const sceneY = reserveBottomPx;             // viewport y is from bottom in WebGL
    const sceneH = canvas.height - reserveBottomPx;

    const totalW = canvas.width;
    const thirdW = Math.floor(totalW / 3);

// LEFT: No Tonemapping
    if (post_uToneMapMode) gl.uniform1i(post_uToneMapMode, 0);
    gl.viewport(0, sceneY, thirdW, sceneH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

// MIDDLE: Reinhard
    if (post_uToneMapMode) gl.uniform1i(post_uToneMapMode, 1);
    gl.viewport(thirdW, sceneY, thirdW, sceneH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

// RIGHT: ACES
    if (post_uToneMapMode) gl.uniform1i(post_uToneMapMode, 2);
    gl.viewport(thirdW * 2, sceneY, totalW - thirdW * 2, sceneH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
}

/**
 * Draws the entire 3D world into the
 * bound framebuffer using 'program'
 *
 * Main functions:
 *  - Computes projection and view (based off activeCamera)
 *  - Computes eye-space light positions/directions and uploads them as uniforms
 *  - Draws floor, car body, wall, siren dome, wheels, head and eyes, and obstacles
 *
 *  note: All light vecs are computed in eye-space using the view matrix 'mv',
 *  i.e., fragment shader calculates lighting in a consistent coordinate space.
 */
function drawScene() {
    let p: mat4 = perspective(45.0, canvas.clientWidth / canvas.clientHeight, 1.0, 100.0);
    gl.uniformMatrix4fv(uproj, false, p.flatten());

    let view: mat4;
    let mv: mat4;

// choose which camera to render from
    if (activeCamera == 1) {
        // free roaming, determine target (center or car)
        let target: number[];
        if (camFollowCar) {
            target = [carX, yoffset + yscale, zoffset];
        } else {
            target = camTargetCenter;
        }

        mv = lookAt(
            new vec4(cameraPos[0], cameraPos[1], cameraPos[2], 1),
            new vec4(target[0], target[1], target[2], 1),
            new vec4(0, 1, 0, 0)
        );

        view = lookAt(
            new vec4(cameraPos[0], cameraPos[1], cameraPos[2], 1),
            new vec4(target[0], target[1], target[2], 1),
            new vec4(0, 1, 0, 0)
        );

        mv = view;

        let pCam: mat4 = perspective(camFOV, canvas.clientWidth / canvas.clientHeight, camNear, camFar);
        gl.uniformMatrix4fv(uproj, false, pCam.flatten());
    } else if (activeCamera == 2) {
        // Camera 2 - Head tilt POV
        let headHeightOffset = yscale + 0.2;
        let headForwardOffset = zscale - 1;

        const angle = carAngle + headTilt;
        const forward = {x: Math.sin(angle), y: 0.0, z: Math.cos(angle)};

        const riderPosition = {
            x: carX + forward.x * headForwardOffset,
            y: (yoffset + yscale + 0.2) + headHeightOffset,
            z: zoffset + forward.z * headForwardOffset,
        };

        const BACK_OFFSET = 0.2; // sets camera SLIGHTLY behind driver's head
        const riderCameraPos = {
            x: riderPosition.x - forward.x * BACK_OFFSET,
            y: riderPosition.y,
            z: riderPosition.z - forward.z * BACK_OFFSET
        };

        const lookTarget = {
            x: riderCameraPos.x + forward.x,
            y: riderCameraPos.y + forward.y,
            z: riderCameraPos.z + forward.z,
        };

        mv = lookAt(
            new vec4(riderCameraPos.x, riderCameraPos.y, riderCameraPos.z, 1),
            new vec4(lookTarget.x, lookTarget.y, lookTarget.z, 1),
            new vec4(0, 1, 0, 0)
        );

        view = lookAt(
            new vec4(riderCameraPos.x, riderCameraPos.y, riderCameraPos.z, 1),
            new vec4(lookTarget.x, lookTarget.y, lookTarget.z, 1),
            new vec4(0, 1, 0, 0)
        );
        mv = view;

        let pCam: mat4 = perspective(45.0, canvas.clientWidth / canvas.clientHeight, 1.0, 100.0);
        gl.uniformMatrix4fv(uproj, false, pCam.flatten());

    } else {
        // Camera 3 CHASE CAM!

        const CHASE_BACK = 10.0; // how far behind car the camera sits
        const CHASE_UP = 6.0; // how high above the car the camera sits
        const LOOK_AHEAD = 8.0; // how far ahead of the car the camera looks
        const LOOK_DOWN = 0.25; // lowering camera view slightly

        // forward direction of the car
        const forward = {x: Math.sin(carAngle), y: 0.0, z: Math.cos(carAngle)};

        // desired world-space camera position (behind & above)
        const desiredCamPos = {
            x: carX - forward.x * CHASE_BACK,
            y: (yoffset + yscale) + CHASE_UP,
            z: zoffset - forward.z * CHASE_BACK
        };

        // desired look target: ahead of car and slightly lowered
        const desiredLook = {
            x: carX + forward.x * LOOK_AHEAD,   // + so we look forward
            y: (yoffset + yscale) - LOOK_DOWN,
            z: zoffset + forward.z * LOOK_AHEAD
        };

        // initialize smoothed values on first frame to avoid big jump
        const EPS_INIT = 0.01;
        const camCurLen = Math.sqrt(
            chaseCamPositionCurrent.x * chaseCamPositionCurrent.x +
            chaseCamPositionCurrent.y * chaseCamPositionCurrent.y +
            chaseCamPositionCurrent.z * chaseCamPositionCurrent.z
        );
        if (camCurLen < EPS_INIT) {
            chaseCamPositionCurrent.x = desiredCamPos.x;
            chaseCamPositionCurrent.y = desiredCamPos.y;
            chaseCamPositionCurrent.z = desiredCamPos.z;

            chaseLookCurrent.x = desiredLook.x;
            chaseLookCurrent.y = desiredLook.y;
            chaseLookCurrent.z = desiredLook.z;
        } else {
            // smooth toward desired
            chaseCamPositionCurrent.x += (desiredCamPos.x - chaseCamPositionCurrent.x) * CHASE_SMOOTH;
            chaseCamPositionCurrent.y += (desiredCamPos.y - chaseCamPositionCurrent.y) * CHASE_SMOOTH;
            chaseCamPositionCurrent.z += (desiredCamPos.z - chaseCamPositionCurrent.z) * CHASE_SMOOTH;

            chaseLookCurrent.x += (desiredLook.x - chaseLookCurrent.x) * CHASE_SMOOTH;
            chaseLookCurrent.y += (desiredLook.y - chaseLookCurrent.y) * CHASE_SMOOTH;
            chaseLookCurrent.z += (desiredLook.z - chaseLookCurrent.z) * CHASE_SMOOTH;
        }

        mv = lookAt(
            new vec4(chaseCamPositionCurrent.x, chaseCamPositionCurrent.y, chaseCamPositionCurrent.z, 1),
            new vec4(chaseLookCurrent.x, chaseLookCurrent.y, chaseLookCurrent.z, 1),
            new vec4(0, 1, 0, 0)
        );

        view = lookAt(
            new vec4(chaseCamPositionCurrent.x, chaseCamPositionCurrent.y, chaseCamPositionCurrent.z, 1),
            new vec4(chaseLookCurrent.x, chaseLookCurrent.y, chaseLookCurrent.z, 1),
            new vec4(0, 1, 0, 0)
        );
        mv = view;

        let pCam: mat4 = perspective(45.0, canvas.clientWidth / canvas.clientHeight, 1.0, 100.0);
        gl.uniformMatrix4fv(uproj, false, pCam.flatten());
    }

// World position of stationary overhead light
    const overheadLightWorld = new vec4(0.0, 25.0, 0.0, 1.0);

// Convert to eye space using the VIEW (mv) matrix
    const overheadLightEye = mv.mult(overheadLightWorld);

// Upload to shader
    if (uLightPosEyeLoc) {
        gl.uniform4fv(uLightPosEyeLoc, overheadLightEye.flatten());
    }

// (Re)sync the on/off variable in case it's changed
    if (uLightOnLoc) {
        if (overheadOn) {
            gl.uniform1f(uLightOnLoc, 1.0);
        } else {
            gl.uniform1f(uLightOnLoc, 0.0);
        }
    }

// Drawing the floor
    let floorMV = mv.mult(translate(0.0, 0.0, 0.0));
    gl.uniformMatrix4fv(umv, false, floorMV.flatten());
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    gl.drawArrays(gl.TRIANGLES, floorStart, floorVertexCount);

    // Wall code - drawing 'wall' in scene
    const wallWidth = 10.0;
    const wallHeight = 8.0;
    const wallThickness = 1.0;

    const wallX = 0.0;
    const wallY = wallHeight * 0.5;
    const wallZ = -floorsize + wallThickness;

    let wallMV = mv
        .mult(translate(wallX, wallY, wallZ))
        .mult(scalem(wallWidth, wallHeight, wallThickness));

    // turning on texture for wall
    if (uUseObjectTexLoc) {
        gl.uniform1i(uUseObjectTexLoc, 1);
    }

    gl.uniformMatrix4fv(umv, false, wallMV.flatten());
    gl.drawArrays(gl.TRIANGLES, cubeStart, cubeVertexCount);

    if (uUseObjectTexLoc) {
        gl.uniform1i(uUseObjectTexLoc, 0);
    }

// Re-enable culling for everything else

    let cubeMV = mv
        .mult(translate(carX, yoffset + yscale, zoffset))
        .mult(rotateX(xrotate))
        .mult(rotateY((carAngle * 180) / Math.PI))
        .mult(rotateZ(zrotate))
        .mult(scalem(xscale, yscale, zscale));

// Base car (no scale) for child attachments (wheels, lights, head, etc.)
    let baseCarMV = mv
        .mult(translate(carX, yoffset + yscale, zoffset))
        .mult(rotateY((carAngle * 180) / Math.PI));

// EMERGENCY LIGHTS
// Car-top offsets (car-local)
    const SIREN_Y_LOCAL = yscale + 0.05;   // on roof
    const SIREN_Z_LOCAL = 0.3;            // slightly forward
    const SIREN_PITCH_DEG = 0.0; // siren beam tilt (not being used right now, optional)

// One physical dome center
    const sirenCenter_local = new vec4(0.0, SIREN_Y_LOCAL, SIREN_Z_LOCAL, 1.0);
    const sirenCenter_eyePos = baseCarMV.mult(sirenCenter_local);

// Two spinning beams (same center), 180 degrees apart
    const spinA = rotateY(sirenAngleDeg);
    const spinB = rotateY(sirenAngleDeg + 180.0);

    const pitchS = rotateX(SIREN_PITCH_DEG);
    const fwdLocalS = new vec4(0.0, 0.0, 1.0, 0.0);

// Directions in eye space
    const sirenA_dir_eye4 = baseCarMV.mult(spinA.mult(pitchS).mult(fwdLocalS));
    const sirenB_dir_eye4 = baseCarMV.mult(spinB.mult(pitchS).mult(fwdLocalS));

    function norm3(v4: vec4): Float32Array {
        const len = Math.sqrt(v4[0] * v4[0] + v4[1] * v4[1] + v4[2] * v4[2]) || 1.0;
        const inv = 1.0 / len;
        return new Float32Array([v4[0] * inv, v4[1] * inv, v4[2] * inv]);
    }

    const sirenA_dir_eye = norm3(sirenA_dir_eye4);
    const sirenB_dir_eye = norm3(sirenB_dir_eye4);

    if (uSirenOnLoc) {
        if (sirenOn) {
            gl.uniform1f(uSirenOnLoc, 1.0);
        } else {
            gl.uniform1f(uSirenOnLoc, 0.0);
        }
    }
    if (uSirenLPosLoc) {
        gl.uniform4fv(uSirenLPosLoc, sirenCenter_eyePos.flatten());
    }
    if (uSirenRPosLoc) {
        gl.uniform4fv(uSirenRPosLoc, sirenCenter_eyePos.flatten());
    }
    if (uSirenLDirLoc) {
        gl.uniform3fv(uSirenLDirLoc, sirenA_dir_eye);
    }
    if (uSirenRDirLoc) {
        gl.uniform3fv(uSirenRDirLoc, sirenB_dir_eye);
    }

// creates one physical siren dome (black), behind driver's head
    const SIREN_RADIUS = 0.22;  // keep your value
    const sirenScale = scalem(SIREN_RADIUS, SIREN_RADIUS, SIREN_RADIUS);
    const siren_MV = baseCarMV
        .mult(translate(0.0, SIREN_Y_LOCAL, SIREN_Z_LOCAL))
        .mult(sirenScale);

// enable flat black just for this draw
    if (uUseFlatColorLoc) {
        gl.uniform1f(uUseFlatColorLoc, 1.0);
    }
    if (uFlatColorLoc) {
        gl.uniform3fv(uFlatColorLoc, new Float32Array([0.0, 0.0, 0.0]));
    }

    gl.uniformMatrix4fv(umv, false, siren_MV.flatten());
    gl.drawArrays(gl.TRIANGLES, headStart, headVertexCount);

    if (uUseFlatColorLoc) {
        gl.uniform1f(uUseFlatColorLoc, 0.0);
    }

// HEADLIGHTS
    {
        // Tunables!
        const HEAD_Y_LOCAL = 0.0;            // relative to car origin
        const HEAD_FWD_OFF = zscale + 0.25;  // forward of car center
        const HEAD_LAT_OFF = 0.35;           // half-width from center to each headlight
        const TOE_IN_DEGREE = 0.0;
        const PITCH_DOWN_DEG = 0.0;

        // Car-local positions
        const headL_local = new vec4(-HEAD_LAT_OFF, HEAD_Y_LOCAL, HEAD_FWD_OFF, 1.0);
        const headR_local = new vec4(+HEAD_LAT_OFF, HEAD_Y_LOCAL, HEAD_FWD_OFF, 1.0);

        // To eye space using the same baseCarMV used for car attachments
        const headL_eyePos = baseCarMV.mult(headL_local);
        const headR_eyePos = baseCarMV.mult(headR_local);

        // Car-local forward direction
        const fwdLocal = new vec4(0.0, 0.0, 1.0, 0.0);

        // Pitch then toe-in (matrices in degrees)
        const dirPitch = rotateX(PITCH_DOWN_DEG);
        const dirToeL = rotateY(+TOE_IN_DEGREE);
        const dirToeR = rotateY(-TOE_IN_DEGREE);

        // toe * pitch * forward, then transform by baseCarMV
        const headL_dir_eye4 = baseCarMV.mult(dirToeL.mult(dirPitch).mult(fwdLocal));
        const headR_dir_eye4 = baseCarMV.mult(dirToeR.mult(dirPitch).mult(fwdLocal));

        // Normalizes to vec3
        const norm3 = (v4: vec4) => {
            const len = Math.sqrt(v4[0] * v4[0] + v4[1] * v4[1] + v4[2] * v4[2]) || 1.0;
            const inv = 1.0 / len;
            return new Float32Array([v4[0] * inv, v4[1] * inv, v4[2] * inv]);
        };
        const headL_dir_eye = norm3(headL_dir_eye4);
        const headR_dir_eye = norm3(headR_dir_eye4);

        // Uploading uniforms
        if (uHeadOnLoc) {
            if (headLightsOn) {
                gl.uniform1f(uHeadOnLoc, 1.0);
            } else {
                gl.uniform1f(uHeadOnLoc, 0.0);
            }
        }
        if (uHeadLPosLoc) {
            gl.uniform4fv(uHeadLPosLoc, headL_eyePos.flatten());
        }
        if (uHeadRPosLoc) {
            gl.uniform4fv(uHeadRPosLoc, headR_eyePos.flatten());
        }
        if (uHeadLDirLoc) {
            gl.uniform3fv(uHeadLDirLoc, headL_dir_eye);
        }
        if (uHeadRDirLoc) {
            gl.uniform3fv(uHeadRDirLoc, headR_dir_eye);
        }
    }

    gl.frontFace(gl.CW);
// drawing the cube for car body
    gl.uniformMatrix4fv(umv, false, cubeMV.flatten());
    gl.drawArrays(gl.TRIANGLES, cubeStart, cubeVertexCount);
    gl.frontFace(gl.CCW);

// WHEELS
    gl.disable(gl.CULL_FACE);
    {
        let wheelRadius = 0.9 * yscale;
        let wheelThickness = 1;
        let wheelScale = scalem(wheelRadius, wheelThickness, wheelRadius);

        let wheelYOffset = -yscale + wheelRadius;
        let smallGap = -0.25;
        let lateral = xscale + wheelRadius + smallGap;

        let wheelOffsets = [
            [-lateral, wheelYOffset, zscale - wheelRadius], // front L
            [lateral, wheelYOffset, zscale - wheelRadius], // front R
            [-lateral, wheelYOffset, -zscale + wheelRadius], // back L
            [lateral, wheelYOffset, -zscale + wheelRadius], // back R
        ];

        for (let i = 0; i < 4; i++) {
            const [wx, wy, wz] = wheelOffsets[i];
            let wheelMV = baseCarMV.mult(translate(wx, wy, wz));
            if (i < 2) wheelMV = wheelMV.mult(rotateY((steeringAngle * 180) / Math.PI));
            wheelMV = wheelMV.mult(rotateZ(-90));
            wheelMV = wheelMV.mult(rotateY((wheelRotation * 180) / Math.PI));
            wheelMV = wheelMV.mult(wheelScale);

            gl.uniformMatrix4fv(umv, false, wheelMV.flatten());
            gl.drawArrays(gl.TRIANGLES, wheelStart, wheelVertexCount);
        }
    }

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);

    gl.uniformMatrix4fv(umv, false, cubeMV.flatten());
    gl.drawArrays(gl.TRIANGLES, cubeStart, cubeVertexCount);

// DRAWING THE OBSTACLES
    gl.frontFace(gl.CW);

    if (uUseObjectTexLoc) {
        // enable texture for obstacles
        gl.uniform1i(uUseObjectTexLoc, 1);
    }

    for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        let obsMV = mv
            .mult(translate(obs.x, obs.y + obs.radius, obs.z))
            .mult(scalem(obs.radius, obs.radius, obs.radius));

        gl.uniformMatrix4fv(umv, false, obsMV.flatten());
        gl.drawArrays(gl.TRIANGLES, obstacleStart, obstacleVertexCount);
    }

    if (uUseObjectTexLoc) {
        gl.uniform1i(uUseObjectTexLoc, 0);
    }

    gl.frontFace(gl.CCW);

// DRAWING THE HEAD AND EYES
// head base offsets
    let headHeightOffset = yscale + 0.2;         // vertical offset above car top
    let headForwardOffset = zscale - 1;          // forward offset from car center

// head scale used when we need to compute world-space head radius
    let headLocalScaleX = 0.5;
    let headLocalScaleY = 0.6;
    let headLocalScaleZ = 0.5;
    let headScale = scalem(headLocalScaleX, headLocalScaleY, headLocalScaleZ);

// build head MV with explicit chaining
    let headMV = baseCarMV
        .mult(translate(0.0, headHeightOffset, headForwardOffset))
        .mult(rotateY((headTilt * 180) / Math.PI))
        .mult(headScale);

    gl.frontFace(gl.CW);
    gl.uniformMatrix4fv(umv, false, headMV.flatten());
    gl.drawArrays(gl.TRIANGLES, headStart, headVertexCount);
    gl.frontFace(gl.CCW);

// compute effective head radius in local Z
    const headRadius = 0.9;
    const headRadiusWorldZ = headRadius * headLocalScaleZ;

// compute safe eye forward offset
    let eyeForward = headRadiusWorldZ + 0.5; // push 0.08 units outside the sphere surface
    let eyeVertical = 0.15;  // relative to head center
    let eyeLateral = 0.34;   // left/right offset from center

// orientation & scale for eye geometry
    let eyeOrientation = rotateX(-90);
    let eyeNormalizeScale = scalem(1.15, 1.15, 1.15); // slightly larger for visibility

    gl.frontFace(gl.CW);
// Left eye
    let leftEyeMV = headMV
        .mult(translate(-eyeLateral, eyeVertical, eyeForward))
        .mult(eyeOrientation)
        .mult(eyeNormalizeScale);
    gl.uniformMatrix4fv(umv, false, leftEyeMV.flatten());
    gl.drawArrays(gl.TRIANGLES, eyeStart, eyeVertexCount);

// Right eye
    let rightEyeMV = headMV
        .mult(translate(eyeLateral, eyeVertical, eyeForward))
        .mult(eyeOrientation)
        .mult(eyeNormalizeScale);
    gl.uniformMatrix4fv(umv, false, rightEyeMV.flatten());
    gl.drawArrays(gl.TRIANGLES, eyeStart, eyeVertexCount);
    gl.frontFace(gl.CCW);

    gl.uniformMatrix4fv(umv, false, mv.flatten());
    gl.uniformMatrix4fv(uproj, false, p.flatten());
}

/**
 * Makes the program match the user's screen
 * resolution, i.e., makes screen look pretty
 */
function fixScreen() {
    const pix = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * pix;
    canvas.height = window.innerHeight * pix;
    gl.viewport(0, 0, canvas.width, canvas.height);
}
