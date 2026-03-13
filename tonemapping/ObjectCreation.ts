/**
 * ObjectCreation.ts
 *
 * Purpose: Builds all geometry (car cube, wheels, head, eyes, floor, obstacles)
 *          into a single vertex array and uploads it to a single GPU mem. address
 *
 * Returns:
 *  - bufferId : vertex buffer handler
 *  - 'Start' indices and 'VertexCount' values for every object
 *  - materials : a small material table used by lighting shader
 */

import {
    vec4,
    flatten
} from './helperfunctions.js';

export type GeometryBundle = {
    bufferId: WebGLBuffer,
    cubeStart: number,
    floorStart: number,
    cubeVertexCount: number,
    floorVertexCount: number,
    wheelStart: number,
    wheelVertexCount: number,
    headStart: number,
    headVertexCount: number,
    eyeStart: number,
    eyeVertexCount: number,
    obstacleStart: number,
    obstacleVertexCount: number,
    materials: any
};

/**
 * Creates cylinders used for car wheels
 *
 * Returns: vec4[] as such: [pos, normal, color, ...]
 *
 * Notes:
 *  - Normals for caps are constant, i.e., (0, +-1)
 *  - Side normals are radial, i.e., (cos(theta), 0, sin(theta))
 *  - Colors:
 *      1. Caps are used for faceColorTop / faceColorBottom
 *      2. Sides use a fixed gray (0.3)
 */
function makeCylinder(
    radius: number,
    height: number,
    segments: number,
    faceColorTop: vec4,
    faceColorBottom: vec4
): vec4[] {
    const verts: vec4[] = [];
    const halfHeight = height / 2;
    const angleStep = (2 * Math.PI) / segments;

    // Top face
    for (let i = 0; i < segments; i++) {
        let theta1 = i * angleStep;
        let theta2 = (i + 1) * angleStep;

        let p0 = new vec4(0, -halfHeight, 0, 1);
        let p1 = new vec4(radius * Math.cos(theta2), -halfHeight, radius * Math.sin(theta2), 1);
        let p2 = new vec4(radius * Math.cos(theta1), -halfHeight, radius * Math.sin(theta1), 1);

        let nTop = new vec4(0, 1, 0, 0);

        verts.push(p0, nTop, faceColorTop, p1, nTop, faceColorTop, p2, nTop, faceColorTop);
    }

    // Bottom face
    for (let i = 0; i < segments; i++) {
        let theta1 = i * angleStep;
        let theta2 = (i + 1) * angleStep;

        let p0 = new vec4(0, -halfHeight, 0, 1);
        let p1 = new vec4(radius * Math.cos(theta2), -halfHeight, radius * Math.sin(theta2), 1);
        let p2 = new vec4(radius * Math.cos(theta1), -halfHeight, radius * Math.sin(theta2), 1);

        let nBottom = new vec4(0, -1, 0, 0);

        verts.push(p0, nBottom, faceColorBottom, p1, nBottom, faceColorBottom, p2, nBottom, faceColorBottom);
    }

    // Side walls
    for (let i = 0; i < segments; i++) {
        let theta1 = i * angleStep;
        let theta2 = (i + 1) * angleStep;

        let x1 = radius * Math.cos(theta1);
        let z1 = radius * Math.sin(theta1);
        let x2 = radius * Math.cos(theta2);
        let z2 = radius * Math.sin(theta2);

        let n1 = new vec4(Math.cos(theta1), 0, Math.sin(theta1), 0);
        let n2 = new vec4(Math.cos(theta2), 0, Math.sin(theta2), 0);


        // Triangle 1
        verts.push(
            new vec4(x1, halfHeight, z1, 1), n1, new vec4(0.3, 0.3, 0.3, 1),
            new vec4(x1, -halfHeight, z1, 1), n1, new vec4(0.3, 0.3, 0.3, 1),
            new vec4(x2, -halfHeight, z2, 1), n2, new vec4(0.3, 0.3, 0.3, 1)
        );

        // Triangle 2
        verts.push(
            new vec4(x1, halfHeight, z1, 1), n1, new vec4(0.3, 0.3, 0.3, 1),
            new vec4(x2, -halfHeight, z2, 1), n2, new vec4(0.3, 0.3, 0.3, 1),
            new vec4(x2, halfHeight, z2, 1), n2, new vec4(0.3, 0.3, 0.3, 1)
        );
    }
    return verts;
}

/**
 * creates a sphere using latitude/longitude segmentation
 *
 * Parameters:
 *  - radius : sphere radius
 *  - latSegs : number of latitude 'bands'
 *  - longSegs : number of longitude 'slices'
 *  - color : color for the sphere
 *
 *  Returns: Vec4[] : [pos, normal, color] per vertex
 *
 *  note: Normals are computed as (position / radius), and each quad cell is 2 triangles (or 6 vertices)
 */
function makeSphere(radius: number, latSegs: number, longSegs: number, color: vec4): vec4[] {
    const verts: vec4[] = [];

    for (let lat = 0; lat < latSegs; lat++) {
        const theta1 = (lat / latSegs) * Math.PI;
        const theta2 = ((lat + 1) / latSegs) * Math.PI;

        for (let lon = 0; lon < longSegs; lon++) {
            const phi1 = (lon / longSegs) * 2 * Math.PI;       // use lon (j) here
            const phi2 = ((lon + 1) / longSegs) * 2 * Math.PI; // and here

            const p1 = new vec4(
                radius * Math.sin(theta1) * Math.cos(phi1),
                radius * Math.cos(theta1),
                radius * Math.sin(theta1) * Math.sin(phi1),
                1
            );
            const p2 = new vec4(
                radius * Math.sin(theta2) * Math.cos(phi1),
                radius * Math.cos(theta2),
                radius * Math.sin(theta2) * Math.sin(phi1),
                1
            );
            const p3 = new vec4(
                radius * Math.sin(theta2) * Math.cos(phi2),
                radius * Math.cos(theta2),
                radius * Math.sin(theta2) * Math.sin(phi2),
                1
            );
            const p4 = new vec4(
                radius * Math.sin(theta1) * Math.cos(phi2),
                radius * Math.cos(theta1),
                radius * Math.sin(theta1) * Math.sin(phi2),
                1
            );

            // normalized positions
            const n1 = new vec4(p1[0] / radius, p1[1] / radius, p1[2] / radius, 0.0);
            const n2 = new vec4(p2[0] / radius, p2[1] / radius, p2[2] / radius, 0.0);
            const n3 = new vec4(p3[0] / radius, p3[1] / radius, p3[2] / radius, 0.0);
            const n4 = new vec4(p4[0] / radius, p4[1] / radius, p4[2] / radius, 0.0);

            // two triangles per quad
            verts.push(p1, n1, color, p2, n2, color, p3, n3, color);
            verts.push(p1, n1, color, p3, n3, color, p4, n4, color);
        }
    }
    return verts;
}

/**
 * Main geometry creation routine:
 * creates all geometry, uploads to GL, and sets attribute pointers.
 *
 * Returns a GeometryBundle with bufferId, attrib locations and start/counts.
 */
export function createGeometry(gl: WebGLRenderingContext, program: WebGLProgram): GeometryBundle {
    // local copies of the indices/counters (these will be returned)
    let cubeStart = 0;
    let floorStart = 0;
    let cubeVertexCount = 36;
    let floorVertexCount = 6;

    let wheelStart = 0;
    let wheelVertexCount = 0;

    let headStart = 0;
    let headVertexCount = 0;
    let eyeStart = 0;
    let eyeVertexCount = 0;

    let obstacleStart = 0;
    let obstacleVertexCount = 0;

    let allPoints: vec4[] = [];

    // assigns color vectors to be used throughout code
    let colors = {
        cyan: new vec4(0, 1, 1, 1),
        magenta: new vec4(1, 0, 1, 1),
        yellow: new vec4(1, 1, 0, 1),
        red: new vec4(1, 0, 0, 1),
        blue: new vec4(0, 0, 1, 1),
        orange: new vec4(1, 0.5, 0, 1),
        ground: new vec4(0.25, 1.0, 0.3, 1), // muted green color
    };

    // create cube (car body)
    cubeStart = allPoints.length / 3;
    let cubePoints: vec4[] = [];

    const nFront = new vec4(0, 0, 1, 0);
    const nBack = new vec4(0, 0, -1, 0);
    const nLeft = new vec4(-1, 0, 0, 0);
    const nRight = new vec4(1, 0, 0, 0);
    const nTop = new vec4(0, 1, 0, 0);
    const nBottom = new vec4(0, -1, 0, 0);
    cubePoints.push(
        // Front face
        new vec4(-1, -1, 1, 1), nFront, colors.red,
        new vec4(1, -1, 1, 1), nFront, colors.red,
        new vec4(1, 1, 1, 1), nFront, colors.red,

        new vec4(-1, -1, 1, 1), nFront, colors.red,
        new vec4(1, 1, 1, 1), nFront, colors.red,
        new vec4(-1, 1, 1, 1), nFront, colors.red,

        // Back face
        new vec4(-1, -1, -1, 1), nBack, colors.blue,
        new vec4(-1, 1, -1, 1), nBack, colors.blue,
        new vec4(1, 1, -1, 1), nBack, colors.blue,

        new vec4(-1, -1, -1, 1), nBack, colors.blue,
        new vec4(1, 1, -1, 1), nBack, colors.blue,
        new vec4(1, -1, -1, 1), nBack, colors.blue,

        // Left face
        new vec4(-1, -1, -1, 1), nLeft, colors.orange,
        new vec4(-1, -1, 1, 1), nLeft, colors.orange,
        new vec4(-1, 1, 1, 1), nLeft, colors.orange,

        new vec4(-1, -1, -1, 1), nLeft, colors.orange,
        new vec4(-1, 1, 1, 1), nLeft, colors.orange,
        new vec4(-1, 1, -1, 1), nLeft, colors.orange,

        // Right face
        new vec4(1, -1, -1, 1), nRight, colors.yellow,
        new vec4(1, 1, -1, 1), nRight, colors.yellow,
        new vec4(1, 1, 1, 1), nRight, colors.yellow,

        new vec4(1, -1, -1, 1), nRight, colors.yellow,
        new vec4(1, 1, 1, 1), nRight, colors.yellow,
        new vec4(1, -1, 1, 1), nRight, colors.yellow,

        // Top face
        new vec4(-1, 1, -1, 1), nTop, colors.cyan,
        new vec4(-1, 1, 1, 1), nTop, colors.cyan,
        new vec4(1, 1, 1, 1), nTop, colors.cyan,

        new vec4(-1, 1, -1, 1), nTop, colors.cyan,
        new vec4(1, 1, 1, 1), nTop, colors.cyan,
        new vec4(1, 1, -1, 1), nTop, colors.cyan,

        // Bottom face
        new vec4(-1, -1, -1, 1), nBottom, colors.magenta,
        new vec4(1, -1, -1, 1), nBottom, colors.magenta,
        new vec4(1, -1, 1, 1), nBottom, colors.magenta,

        new vec4(-1, -1, -1, 1), nBottom, colors.magenta,
        new vec4(1, -1, 1, 1), nBottom, colors.magenta,
        new vec4(-1, -1, 1, 1), nBottom, colors.magenta
    );

    allPoints.push(...cubePoints);
    cubeVertexCount = cubePoints.length / 3;

    // Floor creation
    floorStart = allPoints.length / 3;
    let floorSize = 30;
    const floorNormal = new vec4(0, 1, 0, 0);
    let floorpoints: vec4[] = [
        new vec4(-floorSize, 0, -floorSize, 1), floorNormal, colors.ground,
        new vec4(floorSize, 0, floorSize, 1), floorNormal, colors.ground,
        new vec4(floorSize, 0, -floorSize, 1), floorNormal, colors.ground,
        new vec4(-floorSize, 0, -floorSize, 1), floorNormal, colors.ground,
        new vec4(-floorSize, 0, floorSize, 1), floorNormal, colors.ground,
        new vec4(floorSize, 0, floorSize, 1), floorNormal, colors.ground
    ];
    allPoints.push(...floorpoints);
    floorVertexCount = floorpoints.length / 3;

    // HEAD AND EYES
    headStart = allPoints.length / 3;

    // EYE
    eyeStart = allPoints.length / 3;
    let eyeWhite = makeCylinder(0.25, 0.05, 30, new vec4(1, 1, 1, 1), new vec4(1, 1, 1, 1));
    let eyeVerts: vec4[] = [];
    eyeVerts.push(...eyeWhite);
    allPoints.push(...eyeVerts);
    eyeVertexCount = eyeVerts.length / 3;

    // HEAD (sphere)
    let headRadius = 0.9;
    let headColor = new vec4(1.0, 0.85, 0.7, 1.0);
    let headVerts: vec4[] = makeSphere(headRadius, 18, 36, headColor);
    allPoints.push(...headVerts);
    headVertexCount = headVerts.length / 3;

    // WHEELS
    wheelStart = allPoints.length / 3;
    let wheelRadiusLocal = 1.0; // placeholder for now, this will be scaled/adjusted in Car.ts
    let wheelThicknessLocal = 1.0;
    let wheelSegments = 30;
    let wheelVerts: vec4[] = makeCylinder(wheelRadiusLocal, wheelThicknessLocal, wheelSegments, new vec4(0.3, 0.3, 0.3, 1), new vec4(0.7, 0.7, 0.7, 1));
    allPoints.push(...wheelVerts);
    wheelVertexCount = wheelVerts.length / 3;

    // Obstacles
    obstacleStart = allPoints.length / 3;
    let brown = new vec4(0.45, 0.25, 0.0, 1.0);
    let baseObstacleSphere = makeSphere(1.0, 18, 36, brown);
    allPoints.push(...baseObstacleSphere);
    obstacleVertexCount = baseObstacleSphere.length / 3;

    // Upload buffer to GL and set attribute pointers (positions and colors)
    const bufferId = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(allPoints), gl.STATIC_DRAW);

    // each vertex is 12 floats, so 48 byte stride
    const stride = 12 * Float32Array.BYTES_PER_ELEMENT;

    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(0);

    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 4 * Float32Array.BYTES_PER_ELEMENT);
    gl.enableVertexAttribArray(1);

    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 8 * Float32Array.BYTES_PER_ELEMENT);
    gl.enableVertexAttribArray(2);

    // listing a "material table" for objects- used for lighting
    const materials = {
        car: {
            ambient: new vec4(0.05, 0.02, 0.02, 1.0),
            diffuse: new vec4(0.8, 0.0, 0.0, 1.0),
            specular: new vec4(0.05, 0.05, 0.05, 1.0),
            shininess: 50.0
        },
        ground: {
            ambient: new vec4(0.02, 0.04, 0.02, 1.0),
            diffuse: new vec4(0.25, 1.0, 0.3, 1.0),
            specular: new vec4(0.05, 0.05, 0.05, 1.0),
            shininess: 8.0
        },
        wheel: {
            ambient: new vec4(0.02, 0.02, 0.02, 1.0),
            diffuse: new vec4(0.2, 0.2, 0.2, 1.0),
            specular: new vec4(0.06, 0.06, 0.06, 1.0),
            shininess: 25.0
        },
        head: {
            ambient: new vec4(0.02, 0.02, 0.02, 1.0),
            diffuse: new vec4(1.0, 0.85, 0.7, 1.0),
            specular: new vec4(0.9, 0.8, 0.7, 1.0),
            shininess: 20.0
        },
        obstacle: {
            ambient: new vec4(0.03, 0.02, 0.0, 1.0),
            diffuse: new vec4(0.5, 0.25, 0.0, 1.0),
            specular: new vec4(0.1, 0.1, 0.1, 1.0),
            shininess: 8.0
        }
    };

    // Return all the information needed by Car.ts
    return {
        bufferId,
        cubeStart,
        floorStart,
        cubeVertexCount,
        floorVertexCount,
        wheelStart,
        wheelVertexCount,
        headStart,
        headVertexCount,
        eyeStart,
        eyeVertexCount,
        obstacleStart,
        obstacleVertexCount,
        materials
    };
}
