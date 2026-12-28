///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         RAY TRACED GRAPHICS, plain WebGL 2, no libraries
///				Only draws: rules and state are the globals of 3tris.js
//
//				The well is a small grid of cells: for each pixel the graphics card
//				follows the light from cell to cell, so shadows, reflections and
//				refractions are computed, not faked.
//
//				Coordinates are those of the game: a cell is 1 wide, x goes right,
//				y down, z into the well. The mouth is at z=0, the bottom at z=8,
//				and there are 6 more layers of cells above the mouth.

const N = window.GameCellsXY;
const D = window.GameCellsZ;
const UP = 6;
const LAYERS = D + UP;

// Same view as the classic graphics: 5 cells and a margin of 10%, eye at 1000/144 cells
const VIEW_HALF = N / 2 / 0.8;
const EYE = 1000 / (900 * 0.8 / N);

// From the lightest to the best. scale: real pixels for each page pixel, at most;
// bounce: 1 real reflections, 0 only of the studio, -1 also no shadow of the piece
const QUALITY = [
	{ scale: 0.66, bounce: -1 },
	{ scale: 1, bounce: 0 },
	{ scale: 1.25, bounce: 1 },
	{ scale: 2, bounce: 1, smooth: true }
];
const BEST = QUALITY.length - 1;
const QUALITY_ID = "ray_quality_3tris";

// Average milliseconds for a frame
const SLOW = 30, FAST = 20, HOPELESS = 45;

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;

const int N = ${N}, D = ${D}, UP = ${UP};
const float SIDE = float(N), DEPTH = float(D);
const float IOR = 1.22;
const vec3 AMBER = vec3(1., .78, .22);
const vec3 LIGHT = vec3(1.2, .9, -7.5);

uniform vec2 uRes, uView;
uniform float uPixel;				// size of a pixel, one cell away from the eye
uniform vec3 uEye;
uniform mat3 uToField;
uniform uint uLayer[${LAYERS}];		// one bit for each cell
uniform vec3 uColor[${LAYERS}];
uniform mat3 uPieceInv;
uniform vec3 uPiecePos;
uniform float uPieceScale;			// 0: no piece
uniform vec3 uCube[4];
uniform vec3 uLand[4];
uniform float uLandOn;
uniform vec2 uFlash[4];				// depth, strength
uniform int uSamples, uBounce;
out vec4 outColor;


// ---------- the grid

bool solid(ivec3 c) {
	return ((uLayer[c.z + UP] >> uint(c.y * N + c.x)) & 1u) == 1u;
}

// Also the walls, for the shade in the corners
float filled(ivec3 c) {
	if (c.z < -UP) return 0.;
	if (c.z >= D) return 1.;
	if (min(c.x, c.y) < 0 || max(c.x, c.y) >= N) return c.z < 0 ? 0. : 1.;
	return solid(c) ? 1. : 0.;
}

struct Hit { int kind; float t; vec3 n; ivec3 cell, air; };	// kind 0: nothing, 1: block, 2: wall

vec3 safeDir(vec3 d) { return mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6))); }

Hit march(vec3 ro, vec3 rd) {
	Hit h = Hit(0, 1e9, vec3(0.), ivec3(0), ivec3(0));
	rd = safeDir(rd);
	vec3 inv = 1. / rd, sg = sign(rd);
	vec3 a = (vec3(0., 0., -float(UP)) - ro) * inv, b = (vec3(SIDE, SIDE, DEPTH) - ro) * inv;
	vec3 lo = min(a, b), hi = max(a, b);
	float t = max(max(lo.x, lo.y), lo.z), end = min(min(hi.x, hi.y), hi.z);
	if (end <= max(t, 0.)) return h;
	vec3 n = vec3(0.);
	if (t > 0.) {
		n = -sg * (lo.x == t ? vec3(1., 0., 0.) : lo.y == t ? vec3(0., 1., 0.) : vec3(0., 0., 1.));
		// From outside one can only enter above the mouth
		if (ro.z + rd.z * t > 0.) return h;
	} else t = 0.;
	ivec3 c = clamp(ivec3(floor(ro + rd * (t + 1e-4))), ivec3(0, 0, -UP), ivec3(N - 1, N - 1, D - 1));
	ivec3 air = c + ivec3(n), st = ivec3(sg);
	vec3 next = (vec3(c) + max(sg, 0.) - ro) * inv, dt = abs(inv);
	for (int i = 0; i < ${2 * N + LAYERS + 2}; i++) {
		if (solid(c)) return Hit(1, t, n, c, air);
		air = c;
		if (next.x < next.y && next.x < next.z) { t = next.x; next.x += dt.x; c.x += st.x; n = vec3(-sg.x, 0., 0.); }
		else if (next.y < next.z) { t = next.y; next.y += dt.y; c.y += st.y; n = vec3(0., -sg.y, 0.); }
		else { t = next.z; next.z += dt.z; c.z += st.z; n = vec3(0., 0., -sg.z); }
		if (c.z < -UP) return h;
		if (c.z >= D || min(c.x, c.y) < 0 || max(c.x, c.y) >= N) {
			if (ro.z + rd.z * t < 0.) return h;
			return Hit(2, t, n, c, air);
		}
	}
	return h;
}


// ---------- the falling piece: 4 cubes joined in one solid

struct Spans { vec4 near, far; };

Spans pieceSpans(vec3 q, vec3 d) {
	Spans s;
	vec3 inv = 1. / safeDir(d);
	for (int i = 0; i < 4; i++) {
		vec3 a = (uCube[i] - .5 - q) * inv, b = (uCube[i] + .5 - q) * inv;
		vec3 lo = min(a, b), hi = max(a, b);
		s.near[i] = max(max(lo.x, lo.y), lo.z);
		s.far[i] = min(min(hi.x, hi.y), hi.z);
	}
	return s;
}

vec3 toPiece(vec3 p) { return uPieceInv * (p - uPiecePos) / uPieceScale; }

float pieceEnter(vec3 q, vec3 d, out int cube) {
	Spans s = pieceSpans(q, d);
	float t = 1e9;
	cube = 0;
	for (int i = 0; i < 4; i++)
		if (s.near[i] > 0. && s.near[i] < s.far[i] && s.near[i] < t) { t = s.near[i]; cube = i; }
	return t;
}

// From a point inside, or on the surface, to where the solid ends
float pieceLeave(vec3 q, vec3 d, out int cube) {
	Spans s = pieceSpans(q, d);
	float t = 0.;
	cube = 0;
	for (int k = 0; k < 4; k++) for (int i = 0; i < 4; i++)
		if (s.near[i] <= t + 2e-3 && s.far[i] > t + 1e-4 && s.near[i] < s.far[i]) { t = s.far[i]; cube = i; }
	return t;
}

vec3 faceNormal(vec3 local) {
	vec3 a = abs(local);
	return sign(local) * (a.x > a.y && a.x > a.z ? vec3(1., 0., 0.) : a.y > a.z ? vec3(0., 1., 0.) : vec3(0., 0., 1.));
}

// Rounds the corners by bending the normal near the edges
vec3 bevel(vec3 n, vec3 local, float width) {
	vec3 k = clamp(1. - (.5 - abs(local)) / width, 0., 1.) * (1. - abs(n));
	return normalize(n + sign(local) * k * k * .8);
}

float edgeLine(vec3 n, vec3 local, float width, float blur) {
	vec3 e = .5 - abs(local) + abs(n);
	return 1. - smoothstep(width, width + blur, min(min(e.x, e.y), e.z));
}


// ---------- light

// A dark studio with some bright panels
vec3 studio(vec3 d) {
	vec3 c = mix(vec3(.03, .035, .05), vec3(.10, .12, .16), .5 - .5 * d.z);
	if (d.z < -.05) {
		vec2 p = d.xy / -d.z;
		vec2 a = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(-.45, -.75)) - vec2(.75, .28));
		vec2 b = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(1.25, .2)) - vec2(.22, .9));
		vec2 e = smoothstep(vec2(.12), vec2(0.), abs(p - vec2(-1.6, .7)) - vec2(.3, .6));
		c += a.x * a.y * vec3(3.2) + b.x * b.y * vec3(.9, 1.3, 2.) + e.x * e.y * vec3(1.5, 1., .5);
	}
	return c;
}

float cornerShade(Hit h, vec3 p) {
	ivec3 u = h.n.x != 0. ? ivec3(0, 1, 0) : ivec3(1, 0, 0);
	ivec3 v = h.n.z != 0. ? ivec3(0, 1, 0) : ivec3(0, 0, 1);
	vec3 l = p - vec3(h.air);
	vec2 f = clamp(vec2(dot(l, vec3(u)), dot(l, vec3(v))), 0., 1.);
	float s0 = filled(h.air - u), s1 = filled(h.air + u), t0 = filled(h.air - v), t1 = filled(h.air + v);
	float c00 = max(filled(h.air - u - v), s0 * t0), c10 = max(filled(h.air + u - v), s1 * t0);
	float c01 = max(filled(h.air - u + v), s0 * t1), c11 = max(filled(h.air + u + v), s1 * t1);
	float shade = mix(mix(s0 + t0 + c00, s1 + t0 + c10, f.x), mix(s0 + t1 + c01, s1 + t1 + c11, f.x), f.y) / 3.;
	return 1. - .7 * shade;
}

vec3 lightAt(vec3 p, vec3 n) {
	vec3 l = LIGHT - p;
	float r = length(l);
	l /= r;
	float k = dot(n, l);
	if (k <= 0.) return vec3(0.);
	if (march(p, l).kind == 1) return vec3(0.);
	vec3 c = vec3(1., .97, .92) * k * 2.1 / (1. + r * r / 160.);
	if (uPieceScale > 0. && uBounce >= 0) {
		int i;
		vec3 q = toPiece(p), d = uPieceInv * l / uPieceScale;
		// Colored shadow of the glass
		if (pieceEnter(q, d, i) < r) c *= vec3(.62, .43, .12);
	}
	return c;
}

// Color of a surface without reflections; gives also the bent normal and how much it reflects
vec3 surface(Hit h, vec3 p, vec3 rd, float dist, out vec3 n, out float mirror) {
	vec3 base, local = p - vec3(h.cell) - .5;
	float px = uPixel * dist;
	n = h.n;
	if (h.kind == 1) {
		n = bevel(h.n, local, .08);
		base = uColor[h.cell.z + UP] * (1. - .75 * edgeLine(h.n, local, .006, .012 + px));
		mirror = .05;
	} else {
		vec3 g = abs(fract(p + .5) - .5) + abs(h.n);
		float line = 1. - smoothstep(.006, .012 + px * 1.5, min(min(g.x, g.y), g.z));
		base = mix(vec3(.050, .058, .078), vec3(.22, .26, .33), line * .8);
		mirror = .09;
	}
	mirror += (h.kind == 1 ? .35 : .26) * pow(1. - clamp(-dot(rd, n), 0., 1.), 4.);
	vec3 q = p + h.n * 2e-3;
	vec3 c = base * (lightAt(q, n) + vec3(.32, .36, .46) * cornerShade(h, p));
	// A completed layer lights up the walls and the blocks around it, then fades
	for (int k = 0; k < 4; k++) if (uFlash[k].y > 0.) {
		float d = p.z - uFlash[k].x - .5;
		c += (base * 5. + .04) * vec3(1., .8, .4) * uFlash[k].y * uFlash[k].y * exp(-d * d * 1.2);
	}
	return c;
}

// What is seen where there is neither a block nor a wall
vec3 outside(vec3 ro, vec3 rd) {
	if (rd.z > 0. && ro.z < 0.) {
		vec2 p = abs((ro - rd * (ro.z / rd.z)).xy - SIDE / 2.) - SIDE / 2.;
		float e = max(p.x, p.y);
		if (e > .13) return vec3(0.);
		vec3 n = normalize(vec3(0., 0., -1.) + vec3(.35) * (e / .13 - .5));
		return studio(reflect(rd, n)) * .6 + .05;
	}
	return studio(rd);
}

// Second look, for what is seen in a reflection: it does not reflect again
vec3 glance(vec3 ro, vec3 rd, float dist) {
	Hit h = march(ro, rd);
	vec3 c, n;
	float m;
	if (h.kind == 0) c = outside(ro, rd);
	else {
		c = surface(h, ro + rd * h.t, rd, dist + h.t, n, m);
		c += m * studio(reflect(rd, n)) * .35;
	}
	if (uPieceScale > 0.) {
		int i;
		vec3 q = toPiece(ro), d = uPieceInv * rd / uPieceScale;
		float t = pieceEnter(q, d, i);
		if (t < h.t) {
			vec3 l = q + d * t - uCube[i];
			c = c * vec3(.8, .66, .3) + AMBER * (.03 + .4 * edgeLine(faceNormal(l), l, .012, .02));
		}
	}
	return c;
}

vec3 look(vec3 ro, vec3 rd, Hit h, float dist) {
	if (h.kind == 0) return outside(ro, rd);
	vec3 n, p = ro + rd * h.t;
	float m;
	vec3 c = surface(h, p, rd, dist + h.t, n, m);
	vec3 r = reflect(rd, n);
	// A bent normal must not send the reflection into the block
	if (dot(r, h.n) < .02) r = normalize(r + h.n * (.02 - dot(r, h.n)));
	vec3 seen = uBounce > 0 ? glance(p + h.n * 2e-3, r, dist + h.t) : studio(r) * .5;
	return mix(c, seen, m);
}

vec3 pixel(vec2 xy) {
	vec2 s = (xy / uRes * 2. - 1.) * uView;
	vec3 ro = uEye, rd = uToField * normalize(vec3(s.x, -s.y, ${EYE.toFixed(5)}));
	Hit h = march(ro, rd);
	vec3 c;
	float tPiece = 1e9;
	int i;
	vec3 q, d;
	if (uPieceScale > 0.) {
		q = toPiece(ro);
		d = uPieceInv * rd / uPieceScale;
		tPiece = pieceEnter(q, d, i);
	}
	// The mouth frame can be in front of the piece
	if (tPiece < h.t && h.kind == 0 && rd.z > 0. && tPiece > -ro.z / rd.z) tPiece = 1e9;

	if (tPiece >= h.t || tPiece > 1e8) c = look(ro, rd, h, 0.);
	else {
		mat3 back = transpose(uPieceInv);
		vec3 p = ro + rd * tPiece;
		q = q + d * tPiece;
		vec3 l = q - uCube[i], fn = faceNormal(l);
		vec3 n = back * bevel(fn, l, .07);
		float line = edgeLine(fn, l, .008, .008 + uPixel * tPiece);
		float mirror = .04 + .7 * pow(1. - clamp(-dot(rd, n), 0., 1.), 4.);

		// Through the glass, with at most one bounce inside
		vec3 dir = refract(rd, n, 1. / IOR), o = p;
		float inside = 0.;
		for (int k = 0; k < 2; k++) {
			vec3 qo = toPiece(o), qd = uPieceInv * dir / uPieceScale;
			int j;
			float t = pieceLeave(qo, qd, j);
			inside += t;
			o += dir * t;
			vec3 lo = toPiece(o) - uCube[j], fo = faceNormal(lo);
			vec3 no = back * bevel(fo, lo, .07);
			line = max(line, .55 * edgeLine(fo, lo, .008, .008 + uPixel * tPiece));
			vec3 leave = refract(dir, -no, IOR);
			if (dot(leave, leave) > 0.) { dir = leave; break; }
			dir = k == 0 ? reflect(dir, -(back * fo)) : rd;
		}
		o = clamp(o, vec3(2e-3, 2e-3, -${UP - 0.5}), vec3(SIDE - 2e-3, SIDE - 2e-3, DEPTH - 2e-3));
		c = look(o, dir, march(o, dir), tPiece) * exp(-inside * vec3(.10, .20, .75)) + AMBER * .025;
		vec3 r = reflect(rd, n);
		c = mix(c, uBounce > 0 ? glance(p, r, tPiece) : studio(r), mirror);
		c = mix(c, AMBER * 1.3, line * .55);
	}

	// Where the piece would land: always visible, also behind the blocks
	if (uLandOn > 0.) {
		vec3 inv = 1. / safeDir(rd);
		float mark = 0., fill = 0.;
		for (int k = 0; k < 4; k++) {
			vec3 a = (uLand[k] - ro) * inv, b = (uLand[k] + 1. - ro) * inv;
			vec3 lo = min(a, b), hi = max(a, b);
			float t0 = max(max(lo.x, lo.y), lo.z), t1 = min(min(hi.x, hi.y), hi.z);
			if (t0 >= t1) continue;
			fill = 1.;
			vec3 l0 = ro + rd * t0 - uLand[k] - .5, l1 = ro + rd * t1 - uLand[k] - .5;
			mark = max(mark, max(edgeLine(faceNormal(l0), l0, .004, .008 + uPixel * t0), edgeLine(faceNormal(l1), l1, .004, .008 + uPixel * t1)));
		}
		c = mix(c, AMBER * 1.1, uLandOn * (fill * .08 + mark * .22));
	}
	return c;
}

vec3 film(vec3 x) {
	x = clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.);
	return pow(x, vec3(1. / 2.2));
}

void main() {
	vec3 c = vec3(0.);
	if (uSamples == 1) c = film(pixel(gl_FragCoord.xy));
	else {
		// 4 samples on a rotated square
		const vec2 at[4] = vec2[4](vec2(.125, .375), vec2(-.375, .125), vec2(.375, -.125), vec2(-.125, -.375));
		for (int i = 0; i < 4; i++) c += film(pixel(gl_FragCoord.xy + at[i]));
		c /= 4.;
	}
	outColor = vec4(c, 1.);
}`;


///////         SMALL MATH: quaternions are [x,y,z,w], matrices are by columns

function qMul(a, b) {
	return [
		a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
		a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
		a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
		a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}

function qTowards(a, b, k) {
	const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
	const q = a.map((v, i) => v + (b[i] * s - v) * k), l = Math.hypot(...q);
	return q.map(v => v / l);
}

function qMatrix([x, y, z, w]) {
	return [
		1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
		2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
		2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
}

const transpose = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

// The rotations of 3tris_draw.js, in game coordinates
const TURN = { x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] };
function turnQuaternion([axis, dir]) {
	const s = Math.SQRT1_2 * dir;
	return [...TURN[axis].map(v => v * s), Math.SQRT1_2];
}


///////         RENDERER

let renderer = null;
export function getRenderer(onFail) {
	if (!renderer) renderer = new RayTracer(onFail);
	return renderer;
}

class RayTracer {

	constructor(onFail) {
		this.onFail = onFail;
		this.canvas = document.createElement("canvas");
		this.canvas.className = "view";
		this.canvas.hidden = true;
		const gl = this.gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
		if (!gl) throw new Error("WebGL 2 not available");
		this.program = this.compile();
		document.getElementById("container").appendChild(this.canvas);
		this.canvas.addEventListener("webglcontextlost", () => {
			this.stop();
			this.canvas.remove();
			renderer = null;
			onFail("context lost");
		});
		gl.useProgram(this.program);
		gl.bindVertexArray(gl.createVertexArray());
		this.at = {};
		for (let i = 0; i < gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS); i++) {
			const name = gl.getActiveUniform(this.program, i).name;
			this.at[name.replace("[0]", "")] = gl.getUniformLocation(this.program, name);
		}

		this.tilt = [0, 0];
		this.pieceCount = -1;
		this.flash = new Float32Array(8);
		this.quality = BEST;
		try {
			const saved = parseInt(localStorage.getItem(QUALITY_ID), 10);
			if (saved >= 0 && saved < BEST) this.quality = saved;
		} catch (err) { }
		this.raiseWait = 20;	// seconds of smooth play before trying a better quality
		this.running = false;
		this.frame = this.frame.bind(this);
		this.resize = this.resize.bind(this);
		this.setColors();
		if (/[?&]fps\b/.test(location.search)) {
			this.fps = document.getElementById("fps") || document.body.appendChild(document.createElement("div"));
			this.fps.id = "fps";
		}
	}

	compile() {
		const gl = this.gl, program = gl.createProgram();
		const parts = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].map(([type, source]) => {
			const s = gl.createShader(type);
			gl.shaderSource(s, source);
			gl.compileShader(s);
			gl.attachShader(program, s);
			return s;
		});
		gl.linkProgram(program);
		if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
			throw new Error(parts.map(s => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(program));
		}
		return program;
	}

	setColors() {
		// The colors of the classic graphics, brighter; the shader wants linear light
		const colors = [];
		for (let k = -UP; k < D; k++) {
			const i = D - 1 - k;
			const c = window.Avg3Color([150, 150, 120], [40, 100, 230], [230, 30, 30], Math.max(0, D - i), D);
			colors.push(...c.map(v => Math.pow(v / 255, 2.2)));
		}
		this.gl.uniform3fv(this.at.uColor, colors);
	}

	setQuality(q) {
		this.quality = q;
		try { localStorage.setItem(QUALITY_ID, q); } catch (err) { }
		this.resize();
	}

	resize() {
		const box = document.getElementById("container"), gl = this.gl;
		const w = box.clientWidth || 1, h = box.clientHeight || 1, density = window.devicePixelRatio || 1;
		const level = QUALITY[this.quality], scale = Math.min(density, level.scale);
		this.canvas.width = Math.round(w * scale);
		this.canvas.height = Math.round(h * scale);
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		const short = Math.min(w, h), at = this.at;
		gl.uniform2f(at.uRes, this.canvas.width, this.canvas.height);
		// The short side always shows the same part of the scene
		gl.uniform2f(at.uView, VIEW_HALF * w / short, VIEW_HALF * h / short);
		gl.uniform1f(at.uPixel, 2 * VIEW_HALF / (short * scale) / EYE);
		// Screens with big pixels need more samples for smooth edges
		gl.uniform1i(at.uSamples, level.smooth && density < 1.5 ? 4 : 1);
		gl.uniform1i(at.uBounce, level.bounce);
		this.idle = 0;
		this.restartMeter(-0.5);	// the first moments are not reliable
	}

	restartMeter(time) {
		this.meterTime = time;
		this.meterFrames = 0;
	}

	// Measures the speed for about a second at a time, and adapts the quality
	meter(dt) {
		this.meterTime += dt;
		if (this.meterTime <= 0) {
			return;
		}
		this.meterFrames++;
		if (this.meterTime < 1 || this.meterFrames < 5) return;
		const time = this.meterTime, ms = time / this.meterFrames * 1000;
		if (this.fps) this.fps.textContent = Math.round(1000 / ms) + " fps - quality " + this.quality + "/" + BEST;
		this.restartMeter(0);

		if (ms > SLOW) {
			this.smoothTime = 0;
			if (this.quality > 0) {
				// A better quality just tried was too much: wait longer before the next try
				if (this.raised) this.raiseWait *= 2;
				this.raised = false;
				this.setQuality(this.quality - 1);
			} else if (ms > HOPELESS && ++this.hopeless >= 3) {
				this.stop();
				this.onFail("too slow");
			}
			return;
		}
		this.hopeless = 0;
		if (ms > FAST) {
			this.smoothTime = 0;
			return;
		}
		this.smoothTime += time;
		if (this.smoothTime > 5) this.raised = false;
		if (this.quality < BEST && this.smoothTime > this.raiseWait) {
			this.smoothTime = 0;
			this.raised = true;
			this.setQuality(this.quality + 1);
		}
	}

	start() {
		if (this.running) return;
		this.running = true;
		this.last = performance.now();
		this.hopeless = this.smoothTime = 0;
		this.raised = false;
		window.addEventListener("resize", this.resize);
		this.resize();
		requestAnimationFrame(this.frame);
	}

	stop() {
		this.running = false;
		window.removeEventListener("resize", this.resize);
	}

	frame(now) {
		if (!this.running) return;
		requestAnimationFrame(this.frame);
		const real = (now - this.last) / 1000;
		this.last = now;
		// When the game is stopped, finish the animations and then rest
		if (window.GAME_HALTED) {
			this.idle += real;
			if (this.idle > 1.5) return;
		} else {
			this.idle = 0;
			if (real > 0) this.meter(Math.min(real, 0.5));
			if (!this.running) return;
		}
		this.draw(Math.min(Math.max(real, 0), 0.1));
	}

	updateCamera(dt) {
		const k = 1 - Math.exp(-dt * 10), t = this.tilt, gl = this.gl;
		t[0] += (window.FieldRotationX - t[0]) * k;
		t[1] += (window.FieldRotationY - t[1]) * k;
		const sx = Math.sin(t[0]), cx = Math.cos(t[0]), sy = Math.sin(t[1]), cy = Math.cos(t[1]);
		// Inverse of rotateToCamera() in js_3d_engine.js
		const m = [cy, 0, -sy, -sx * sy, cx, -sx * cy, cx * sy, sx, cx * cy];
		gl.uniformMatrix3fv(this.at.uToField, false, m);
		gl.uniform3f(this.at.uEye, N / 2 - EYE * m[6], N / 2 - EYE * m[7], -EYE * m[8]);
	}

	updateGrid() {
		const bits = new Uint32Array(LAYERS), grid = window.GameGrid;
		for (let i = 0; i < Math.min(LAYERS, grid.length); i++) {
			for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
				if (grid[i][x][y] > 0) bits[LAYERS - 1 - i] |= 1 << (y * N + x);
			}
		}
		this.gl.uniform1uiv(this.at.uLayer, bits);
	}

	updatePiece(dt) {
		const w = window, gl = this.gl, at = this.at;
		if (!w.GameShape) {
			gl.uniform1f(at.uPieceScale, 0);
			gl.uniform1f(at.uLandOn, 0);
			return;
		}
		const to = [w.GameX + 0.5, w.GameY + 0.5, w.GameZ + 0.5], ease = 1 - Math.exp(-dt * 18);
		if (this.pieceCount !== w.GamePieceCount) {
			this.pieceCount = w.GamePieceCount;
			this.turns = 0;
			this.target = [0, 0, 0, 1];
			this.turn = [0, 0, 0, 1];
			this.position = to;
			this.grow = 0.3;
			this.cubes = w.Shapes[w.GameShapeId].map(c => c.slice());
			gl.uniform3fv(at.uCube, this.cubes.flat());
		}
		while (this.turns < w.GameRotations.length) {
			this.target = qMul(turnQuaternion(w.GameRotations[this.turns++]), this.target);
		}
		this.position = this.position.map((v, i) => v + (to[i] - v) * ease);
		this.turn = qTowards(this.turn, this.target, ease);
		this.grow = Math.min(1, this.grow + dt * 5);
		gl.uniformMatrix3fv(at.uPieceInv, false, transpose(qMatrix(this.turn)));
		gl.uniform3fv(at.uPiecePos, this.position);
		// A little smaller than its cells, so that it never touches walls and blocks
		gl.uniform1f(at.uPieceScale, this.grow * 0.985);

		const z = w.LandingZ();
		gl.uniform1f(at.uLandOn, z > w.GameZ && !w.GAME_HALTED ? 1 : 0);
		gl.uniform3fv(at.uLand, w.GameShape.map(c => [w.GameX + c[0], w.GameY + c[1], z + c[2]]).flat());
	}

	updateFlash(dt) {
		const f = this.flash;
		for (let k = 0; k < 4; k++) f[k * 2 + 1] = Math.max(0, f[k * 2 + 1] - dt * 2);
		for (const i of window.GameClearedLayers.splice(0)) {
			for (let k = 0; k < 4; k++) if (f[k * 2 + 1] === 0) {
				f[k * 2] = D - 1 - i;
				f[k * 2 + 1] = 1;
				break;
			}
		}
		this.gl.uniform2fv(this.at.uFlash, f);
	}

	draw(dt) {
		this.updateCamera(dt);
		this.updateGrid();
		this.updatePiece(dt);
		this.updateFlash(dt);
		this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
	}
}
